// ============================================================================
// api.js — Communication layer with the R Plumber backend
// ============================================================================

// Local dev serves the static frontend on :8080 and the plumber API on :8000
// (CLAUDE_CODE_RUNBOOK.md step 1), so on any loopback hostname the API base
// mirrors that host on port 8000. Everywhere else (nginx in production) /api
// is same-origin.
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const API_BASE = LOOPBACK_HOSTS.includes(window.location.hostname)
  ? `${window.location.protocol}//${window.location.hostname}:8000`
  : '';

// Global utility: always returns an array regardless of auto_unbox
function ensureArray(val) {
  if (val === null || val === undefined) return [];
  if (Array.isArray(val)) return val;
  return [val];
}

// Global utility (R14): the one way a p-value is formatted for display —
// scientific below 0.001, fixed otherwise. null / "NA" / NaN / undefined
// render as an em dash, never 0, "NaN" or a thrown TypeError. The API sends
// missing statistics as null (na = "null") and full precision (digits = NA),
// so this is where display precision is decided, nowhere else.
function fmtP(v, digits = 4) {
  if (v == null) return '—';
  const x = Number(v);
  if (!Number.isFinite(x)) return '—';
  return x < 0.001 ? x.toExponential(2) : x.toFixed(digits);
}

// Global utility (R14): significance that never treats a missing p as
// significant (null < 0.05 is true in JS because null coerces to 0).
function isSig(v, alpha = 0.05) {
  if (v == null) return false;
  const x = Number(v);
  return Number.isFinite(x) && x < alpha;
}

// Global utility: reorder a list so the reference value comes first, with the
// rest keeping their existing order. No-op when ref is absent (e.g. grouping by
// a variable that isn't the comparison variable), so it's always safe to apply.
function orderRefFirst(values, ref) {
  const arr = ensureArray(values);
  if (ref == null || !arr.includes(ref)) return arr;
  return [ref, ...arr.filter(v => v !== ref)];
}

const EpiFlowAPI = {
  sessionId: null,

  async upload(file) {
    const formData = new FormData();
    formData.append('file', file);

    const resp = await fetch(`${API_BASE}/api/upload`, {
      method: 'POST',
      body: formData
    });

    if (!resp.ok) throw new Error(`Upload failed: ${resp.statusText}`);
    const data = await resp.json();
    if (data.error) throw new Error(data.error);

    this.sessionId = data.session_id;
    return data;
  },

  // F4: OmiQ import (multipart upload; JSON thereafter; download as a blob)
  // U3: XMLHttpRequest (fetch has no upload progress); onProgress(bytesSent, bytesTotal).
  importUpload(formData, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/api/import/upload`);
      xhr.upload.onprogress = (e) => { if (onProgress && e.lengthComputable) onProgress(e.loaded, e.total); };
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); }
        catch (_) {
          data = { error: xhr.status === 413 ? 'The export is larger than the server accepts (200 MB after compression). Export fewer cells per file from OmiQ.'
                        : xhr.status === 429 ? 'Too many uploads in a short time. Wait a minute and try again.'
                        : (xhr.statusText || `HTTP ${xhr.status}`) };
        }
        if (xhr.status < 200 || xhr.status >= 300 || data.error) reject(new Error(data.error || `Upload failed: ${xhr.statusText}`));
        else resolve(data);
      };
      xhr.onerror = () => reject(new Error('Upload failed: the connection was interrupted.'));
      xhr.send(formData);
    });
  },
  async importInspect(importId, b)    { return this._postNoSession(`/api/import/inspect/${importId}`, b || {}); },   // N1: b.roles
  async importCcPreview(importId, b)  { return this._postNoSession(`/api/import/cc-preview/${importId}`, b || {}); },
  async importRun(importId, body)     { return this._postNoSession(`/api/import/run/${importId}`, body || {}); },
  async importProgress(importId) {
    const resp = await fetch(`${API_BASE}/api/import/progress/${importId}`);
    const data = await resp.json(); if (!resp.ok) throw new Error(data.error || resp.statusText); return data;
  },
  async importResult(importId, action = 'summary') { return this._postNoSession(`/api/import/result/${importId}`, { action }); },
  async importDownload(importId) {
    const resp = await fetch(`${API_BASE}/api/import/result/${importId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'download' }) });
    if (!resp.ok) throw new Error(`Download failed: ${resp.statusText}`);
    return await resp.blob();
  },
  // The import endpoints run before any data session exists.
  async _postNoSession(endpoint, body = {}) {
    const resp = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await resp.json().catch(() => ({ error: resp.statusText }));
    if (!resp.ok) throw new Error(data.error || `API error: ${resp.statusText}`);
    if (data.error) throw new Error(data.error);
    return data;
  },

  async loadExample(opts = {}) {
    const resp = await fetch(`${API_BASE}/api/example`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts)
    });
    if (!resp.ok) throw new Error(`Example load failed: ${resp.statusText}`);
    const data = await resp.json();
    if (data.error) throw new Error(data.error);
    this.sessionId = data.session_id;
    return data;
  },

  async filter(params) {
    return this._post(`/api/filter/${this.sessionId}`, params);
  },

  // ---- Visualization endpoints ----
  // These are pure reads of the current filtered dataset, so they are served from
  // DataManager.cache when the same parameters recur within a filter state. The
  // cache is cleared on every applyFilters(), so a stale result can never outlive
  // a filter change. This removes a backend round-trip on every tab switch and
  // option toggle (a major source of perceived sluggishness).
  async getRidgeData(params) { return this._cachedPost(`/api/viz/ridge/${this.sessionId}`, params); },
  async getViolinData(params) { return this._cachedPost(`/api/viz/violin/${this.sessionId}`, params); },
  async getHeatmapData(params) { return this._cachedPost(`/api/viz/heatmap/${this.sessionId}`, params); },
  async getCellCycleData(params) { return this._post(`/api/viz/cellcycle/${this.sessionId}`, params); },
  async getCellCycleMarkers(params) { return this._post(`/api/viz/cellcycle-markers/${this.sessionId}`, params); },
  async getOverview(params) { return this._cachedPost(`/api/data/overview/${this.sessionId}`, params || {}); },
  async getStainingQC(params) { return this._post(`/api/qc/staining/${this.sessionId}`, params || {}); },   // N1

  // ---- Statistics endpoints ----
  async runLMM(params) { return this._post(`/api/stats/lmm/${this.sessionId}`, params); },
  async runAllMarkers(params) { return this._post(`/api/stats/all-markers/${this.sessionId}`, params); },
  async runMarkerDetail(params) { return this._post(`/api/stats/marker-detail/${this.sessionId}`, params); },
  async runCorrelation(params) { return this._post(`/api/stats/correlation/${this.sessionId}`, params); },

  // ---- Dimensionality reduction ----
  async runPCA(params) { return this._post(`/api/dimred/pca/${this.sessionId}`, params); },
  // R10: the legacy dimred UMAP wrapper and its unseeded endpoint are gone; runUMAPPhase3 is the seeded one.

  // ---- Machine learning ----
  async runRandomForest(params) { return this._post(`/api/ml/randomforest/${this.sessionId}`, params); },
  async runClustering(params) { return this._post(`/api/ml/clustering/${this.sessionId}`, params); },
  async runGBM(params) { return this._post(`/api/ml/gbm/${this.sessionId}`, params); },
  async runDiagnosticCV(params) { return this._post(`/api/ml/diagnostic/${this.sessionId}`, params); },
  async runSignatures(params) { return this._post(`/api/ml/signatures/${this.sessionId}`, params); },
  async runSignaturesDiagnostic(params) { return this._post(`/api/ml/signatures-diagnostic/${this.sessionId}`, params); },

  // Phase 2
  async runPositivity(params) { return this._post(`/api/phase2/positivity/${this.sessionId}`, params); },
  async runCorrelationDiff(params) { return this._post(`/api/phase2/correlation-diff/${this.sessionId}`, params); },
  async runGating(params) { return this._post(`/api/phase2/gating/${this.sessionId}`, params); },
  async runGatingDetail(params) { return this._post(`/api/phase2/gating-detail/${this.sessionId}`, params); },

  // Phase 3
  async runUMAPPhase3(params) { return this._post(`/api/phase3/umap/${this.sessionId}`, params); },
  async runPCA3D(params) { return this._post(`/api/phase3/pca/${this.sessionId}`, params); },
  async runAdvancedClustering(params) { return this._post(`/api/phase3/clustering/${this.sessionId}`, params); },
  async runElbow(params) { return this._post(`/api/phase3/elbow/${this.sessionId}`, params); },
  async applyClusterIdentities(nameMap, cellAssignments) { return this._post(`/api/cluster-identities/${this.sessionId}`, { name_map: nameMap, cell_assignments: cellAssignments || null }); },

  // ---- Health check ----
  async health() { return (await fetch(`${API_BASE}/api/health`)).json(); },

  // ---- Public alias for _post (used by dynamic endpoint calls) ----
  async post(endpoint, body = {}) { return this._post(endpoint, body); },

  // ---- Internal helpers ----
  // Cache-backed POST for pure read endpoints. Entries live in DataManager.cache,
  // which is reset on every applyFilters(), so they are only reused within the
  // current filter state. A shallow copy is returned so callers can annotate the
  // result (e.g. setting data.ref_level for render-time ordering) without mutating
  // the cached object.
  async _cachedPost(endpoint, body = {}) {
    const store = (typeof DataManager !== 'undefined') ? DataManager.cache : null;
    const key = endpoint + '|' + JSON.stringify(body || {});
    if (store && Object.prototype.hasOwnProperty.call(store, key)) {
      return { ...store[key] };
    }
    const result = await this._post(endpoint, body);
    if (store) store[key] = result;
    return { ...result };
  },

  async _post(endpoint, body = {}) {
    if (!this.sessionId && !endpoint.includes('/upload') && !endpoint.includes('/example') && !endpoint.includes('/health')) {
      throw new Error('No data loaded. Upload a file first.');
    }

    const resp = await fetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!resp.ok) throw new Error(`API error: ${resp.statusText}`);
    const data = await resp.json();
    if (data.error) throw new Error(data.error);
    return data;
  }
};
