// ============================================================================
// app.js — Main EpiFlow D3 Application Controller
// Copyright (C) 2025 Maria A. Serrano
// Serrano Lab, Center for Regenerative Medicine (CReM), Boston University
// Licensed under AGPL-3.0 — see LICENSE file
// ============================================================================

const App = {
  currentTab: 'welcome',
  allMarkersResults: null,

  init() {
    this.bindUpload();
    this.bindTabs();
    this.bindFilters();
    this.bindChartControls();
    this.bindExports();
    this.bindOptions();
    this.loadVersion();
  },

  // R10: the API's EPIFLOW_VERSION is the single source; fill the badge, the
  // About line and the page footer from it, and keep it for the report.
  version: '',
  async loadVersion() {
    try {
      const h = await EpiFlowAPI.health();
      this.version = String(h.version || '');
    } catch (e) { this.version = ''; }
    document.querySelectorAll('.app-version').forEach(el => { el.textContent = this.version ? 'v' + this.version : ''; });
    console.log('EpiFlow D3 ' + (this.version ? 'v' + this.version : '(version unknown)') + ' initialized');
  },

  // ===== DATA UPLOAD =====

  bindUpload() {
    const fileInput = document.getElementById('file-input');
    const uploadBtn = document.getElementById('upload-btn');
    const uploadArea = document.getElementById('upload-area');
    const exampleBtn = document.getElementById('example-btn');

    uploadBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) this.handleUpload(e.target.files[0]);
    });
    uploadArea.addEventListener('dragover', (e) => { e.preventDefault(); uploadArea.classList.add('dragover'); });
    uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
    uploadArea.addEventListener('drop', (e) => {
      e.preventDefault(); uploadArea.classList.remove('dragover');
      if (e.dataTransfer.files.length > 0) this.handleUpload(e.dataTransfer.files[0]);
    });

    if (exampleBtn) {
      exampleBtn.addEventListener('click', () => this.handleExample());
    }

    // Update the hint text when preset dropdown changes
    const presetSel = document.getElementById('example-preset');
    const presetHint = document.getElementById('example-preset-hint');
    if (presetSel && presetHint) {
      const hints = {
        'ipsc_npc':   'Synthetic NPC differentiation<br>(2 genotypes × 3 reps × 5 H3-PTMs)',
        'pbmc_kat6a': 'Synthetic PBMC, KAT6A haploinsufficiency<br>(2 groups × 3 reps × 5 H3-PTMs · 6 immune cell types)'
      };
      presetSel.addEventListener('change', () => {
        presetHint.innerHTML = hints[presetSel.value] || hints['ipsc_npc'];
      });
    }
  },

  async handleUpload(file) {
    if (!file.name.endsWith('.rds')) { alert('Please upload an .rds file'); return; }
    this.showLoading('Uploading and validating data...');
    try {
      const result = await EpiFlowAPI.upload(file);
      DataManager.init(result);
      this.onDataLoaded(result);
    } catch (err) {
      alert('Upload failed: ' + err.message);
      console.error(err);
    } finally {
      this.hideLoading();
    }
  },

  async handleExample() {
    const presetSel = document.getElementById('example-preset');
    const preset = presetSel ? presetSel.value : 'ipsc_npc';
    const labelMap = {
      'ipsc_npc':   'iPSC-NPC · KMT2D-KO',
      'pbmc_kat6a': 'PBMC · KAT6A haploinsufficiency'
    };
    this.showLoading(`Generating ${labelMap[preset] || 'example'} dataset...`);
    try {
      const result = await EpiFlowAPI.loadExample({ preset });
      DataManager.init(result);
      this.onDataLoaded(result);
      // Surface the demo banner so users know they're not on real data.
      const status = document.getElementById('data-status');
      if (status) {
        const badge = document.createElement('span');
        badge.style.cssText = 'margin-left:8px;padding:2px 8px;background:#fef3c7;color:#92400e;border-radius:10px;font-size:10px;font-weight:600;';
        const presetLabel = result.preset === 'pbmc_kat6a' ? 'PBMC DEMO' : 'NPC DEMO';
        badge.innerHTML = '<i class="fas fa-flask"></i> ' + presetLabel;
        status.appendChild(badge);
      }
    } catch (err) {
      alert('Failed to load example: ' + err.message);
      console.error(err);
    } finally {
      this.hideLoading();
    }
  },

  onDataLoaded(meta) {
    // Normalize ALL array fields from server (auto_unbox can turn length-1 into scalar)
    const markers = ensureArray(meta.h3_markers);
    const genoLevels = ensureArray(meta.genotype_levels);
    const identities = ensureArray(meta.identities);
    const cellCycles = ensureArray(meta.cell_cycles);
    const replicates = ensureArray(meta.replicates);
    const availMeta = ensureArray(meta.available_meta);

    const status = document.getElementById('data-status');
    status.innerHTML = `<span class="status-dot"></span>
      <span>${Number(meta.n_cells).toLocaleString()} cells · ${markers.length} H3-PTMs · ${genoLevels.length} groups</span>`;
    // F4: provenance badge — IMPORTED (built by the Import tab) or LEGACY (no data contract)
    const dc = meta.data_contract;
    if (dc && (dc.legacy || dc.source === 'omiq_csv')) {
      const b = document.createElement('span');
      const legacy = !!dc.legacy;
      b.style.cssText = `margin-left:8px;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;background:${legacy ? '#fff7ed' : '#dbeafe'};color:${legacy ? '#9a3412' : '#1e3a8a'};`;
      b.innerHTML = legacy ? '<i class="fas fa-exclamation-triangle"></i> LEGACY' : '<i class="fas fa-file-import"></i> IMPORTED';
      b.title = legacy ? (dc.warning || 'No data-contract attributes') : 'Built by the Import tab; provenance stamped on the file';
      status.appendChild(b);
    }

    const summary = document.getElementById('data-summary');
    summary.classList.remove('hidden');
    summary.innerHTML = `
      <div><span class="stat-label">Cells:</span> <span class="stat-value">${Number(meta.n_cells).toLocaleString()}</span></div>
      <div><span class="stat-label">H3-PTMs:</span> <span class="stat-value">${markers.join(', ')}</span></div>
      <div><span class="stat-label">Groups:</span> <span class="stat-value">${genoLevels.join(', ')}</span></div>
      <div><span class="stat-label">Replicates:</span> <span class="stat-value">${replicates.length}</span></div>
      ${meta.downsample_note ? `<div style="margin-top:6px;padding:6px 8px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:10px;color:#92400e;"><strong>\u26a0 Downsampled.</strong> ${meta.downsample_note}</div>` : ''}
      ${this._contractLine(meta.data_contract)}
    `;

    this.populateFilters(meta);
    const phenoMarkers = ensureArray(meta.phenotypic_markers);
    this.populateMarkerSelects([...markers, ...phenoMarkers]);
    this.populateRefLevel(genoLevels);
    this.populateCustomColors();
    this.populateFeatureSelections(markers, phenoMarkers);
    // Store original palette for reset
    if (meta.palette) {
      DataManager.metadata.palette = JSON.parse(JSON.stringify(meta.palette));
    }

    document.getElementById('filters-section').classList.remove('hidden');
    document.getElementById('analysis-options-section').classList.remove('hidden');
    document.getElementById('report-section').classList.remove('hidden');
    document.getElementById('tab-nav').classList.remove('hidden');

    this.applyPhenotypeOnlyMode(meta.phenotype_only === true);
    this.setupStainingQC(meta);   // N1: the tab exists only when the file names a normalizer
    this.switchTab('overview');
    this.loadCurrentTab();
  },

  // Hide histone-PTM-only tabs for phenotype-only datasets (no H3 markers).
  // Their analyses run on the long-format `value` column, which is empty in
  // phenotype-only mode. Everything else works on phenotypic markers + metadata.
  applyPhenotypeOnlyMode(isPhenotypeOnly) {
    // Phenotype-only datasets (no H3-PTMs) run every analysis on the phenotypic
    // markers instead. Nothing is hidden; we just note the mode.
    const summary = document.getElementById('data-summary');
    let banner = document.getElementById('phenotype-only-banner');
    if (isPhenotypeOnly && !banner && summary) {
      banner = document.createElement('div');
      banner.id = 'phenotype-only-banner';
      banner.style.cssText = 'margin-top:6px;padding:4px 8px;border-radius:4px;background:#eef4ff;color:#1b3a6b;font-size:12px;';
      banner.innerHTML = '<i class="fas fa-info-circle"></i> Phenotype-only dataset: analyses run on your phenotypic markers (no histone PTMs).';
      summary.appendChild(banner);
    } else if (!isPhenotypeOnly && banner) {
      banner.remove();
    }
  },

  // ===== FILTERS =====

  // R21: the data contract stamped on the file (scale, cofactor rule, importer)
  // or the legacy warning when the file predates the Import tab.
  _contractLine(dc) {
    if (!dc) return '';
    if (dc.legacy) {
      return `<div style="margin-top:6px;padding:6px 8px;background:#fff7ed;border-left:3px solid #fb923c;border-radius:4px;font-size:10px;color:#9a3412;"><strong>⚠ Legacy file.</strong> ${dc.warning || 'No data-contract attributes; cofactor unknown.'}</div>`;
    }
    const rule = dc.cofactor_rule && typeof dc.cofactor_rule === 'object'
      ? [...new Set(Object.values(dc.cofactor_rule))].join(', ') : (dc.cofactor_rule || '—');
    const thinned = dc.n_cells_kept && dc.n_cells_source && Number(dc.n_cells_kept) < Number(dc.n_cells_source)
      ? ` · thinned ${Number(dc.n_cells_source).toLocaleString()} → ${Number(dc.n_cells_kept).toLocaleString()} cells (seed ${dc.ingest_seed})` : '';
    return `<div style="margin-top:6px;font-size:10px;color:#475569;"><span class="stat-label">Scale:</span> ${dc.value_scale || '—'} · cofactor rule: ${rule} · source: ${dc.source || '—'} · normalizer: ${this._escHtml(ensureArray(dc.normalizer_channel).join(', ')) || 'none'}${dc.importer_version ? ` · importer ${dc.importer_version}` : ''}${thinned}</div>`;
  },

  populateFilters(meta) {
    const identities = ensureArray(meta.identities);
    const cellCycles = ensureArray(meta.cell_cycles);
    const genoLevels = ensureArray(meta.genotype_levels);
    const availMeta = ensureArray(meta.available_meta);

    this.populateCheckboxGroup('filter-identities', identities, true);
    this.populateCheckboxGroup('filter-cellcycles', cellCycles, true);
    this.populateCheckboxGroup('filter-genotypes', genoLevels, true);

    // Dynamic filter groups for any available metadata columns
    const metaFilterContainer = document.getElementById('dynamic-meta-filters');
    if (metaFilterContainer) metaFilterContainer.innerHTML = '';
    availMeta.forEach(col => {
      // Check predefined filter groups first
      const predefinedId = `filter-${col}-group`;
      const predefined = document.getElementById(predefinedId);
      if (predefined) {
        predefined.classList.remove('hidden');
        // Populate if there's a checkbox container inside
        const checkContainer = predefined.querySelector('.checkbox-group');
        if (checkContainer && meta[col + '_levels']) {
          this.populateCheckboxGroup(checkContainer.id, ensureArray(meta[col + '_levels']), true);
        }
      }
      // For unrecognized metadata columns, create dynamic filter groups
      if (!predefined && metaFilterContainer) {
        const label = col.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        const div = document.createElement('div');
        div.className = 'filter-group';
        div.innerHTML = `<label>${label}</label><div id="filter-${col}" class="checkbox-group"></div>`;
        metaFilterContainer.appendChild(div);
        // Will be populated if server sends levels
        if (meta[col + '_levels']) {
          this.populateCheckboxGroup(`filter-${col}`, ensureArray(meta[col + '_levels']), true);
        }
      }
    });

    // Populate gating filter dropdowns
    const gateIdSel = document.getElementById('gate-filter-identity');
    if (gateIdSel) {
      gateIdSel.innerHTML = '<option value="All">All identities</option>';
      identities.forEach(id => {
        gateIdSel.insertAdjacentHTML('beforeend', `<option value="${id}">${id}</option>`);
      });
    }
    const gateCycleSel = document.getElementById('gate-filter-cycle');
    if (gateCycleSel) {
      gateCycleSel.innerHTML = '<option value="All">All cell cycle</option>';
      cellCycles.forEach(c => {
        gateCycleSel.insertAdjacentHTML('beforeend', `<option value="${c}">${c}</option>`);
      });
    }

    // R34: the comparison variable select offers the shared list (genotype,
    // identity, cell_cycle, replicate, every metadata column, gate / cluster
    // while applied); it defaults to genotype on a fresh load. Every other
    // grouping control is rebuilt from that list, comparison variable first,
    // by refreshGroupingSelects().
    DataManager.extraGrouping = [];
    const compSelect = document.getElementById('filter-comparison-var');
    if (compSelect) {
      const keep = compSelect.value;
      const opts = buildGroupingOptions({ comparisonVar: null, availableMeta: availMeta, extraGrouping: [] });
      compSelect.innerHTML = opts.map(col => `<option value="${col}">${groupingLabel(col)}</option>`).join('');
      compSelect.value = opts.includes(keep) ? keep : (opts.includes('genotype') ? 'genotype' : opts[0]);
    }
    Object.keys(this.GROUPING_SELECTS).forEach(id => { const s = document.getElementById(id); if (s) delete s.dataset.userSet; });
    this.refreshGroupingSelects();
    this.syncStratifyOptions();   // R18: comparison variable is never a stratum

    // The reference-level dropdown is kept in sync with the comparison variable
    // by a single handler bound once in bindFilters() (avoids stacking listeners
    // each time filters are repopulated).

    // Phase 2: Populate H3-PTM marker selectors
    const h3Markers = ensureArray(meta.h3_markers || []);
    const phenoMarkers = ensureArray(meta.phenotypic_markers || []);
    // Phenotype-only: no H3 markers, so feed phenotypic markers into the H3
    // marker selectors (ridge/violin operate on them via the backend).
    const uiH3Markers = h3Markers.length ? h3Markers : phenoMarkers;
    const allMarkers = [...new Set([...uiH3Markers, ...phenoMarkers])];

    document.querySelectorAll('.dynamic-h3-markers').forEach(sel => {
      sel.innerHTML = '';
      uiH3Markers.forEach(mk => {
        sel.insertAdjacentHTML('beforeend', `<option value="${mk}">${mk}</option>`);
      });
    });

    document.querySelectorAll('.dynamic-all-markers').forEach(sel => {
      sel.innerHTML = '';
      allMarkers.forEach(mk => {
        sel.insertAdjacentHTML('beforeend', `<option value="${mk}">${mk}</option>`);
      });
    });

    // Set default gating markers to first two different markers
    const gateX = document.getElementById('gate-marker-x');
    const gateY = document.getElementById('gate-marker-y');
    if (gateX && gateY && allMarkers.length >= 2) {
      gateX.value = allMarkers[0];
      gateY.value = allMarkers[Math.min(1, allMarkers.length - 1)];
    }
  },

  populateRefLevel(levels) {
    const arr = ensureArray(levels);
    const refSelect = document.getElementById('filter-ref-level');
    refSelect.innerHTML = '<option value="">Auto (alphabetical)</option>';
    arr.forEach(lev => {
      const el = document.createElement('option');
      el.value = lev;
      el.textContent = lev;
      refSelect.appendChild(el);
    });
  },

  populateCheckboxGroup(containerId, values, checked = true) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const arr = ensureArray(values);
    container.innerHTML = arr.map(v => `
      <label><input type="checkbox" value="${v}" ${checked ? 'checked' : ''}> ${v}</label>
    `).join('');
  },

  bindFilters() {
    document.getElementById('apply-filters-btn').addEventListener('click', () => this.applyFilters());
    document.getElementById('reset-filters-btn').addEventListener('click', () => this.resetFilters());

    // Keep the reference (control) dropdown in sync with the comparison variable.
    // Bound once here so it survives every populateFilters() repopulation without
    // accumulating duplicate listeners.
    const compSelect = document.getElementById('filter-comparison-var');
    if (compSelect) {
      compSelect.addEventListener('change', () => {
        this.populateRefLevel(this._getLevelsForVar(compSelect.value));
        this.populateCustomColors(compSelect.value);
        this.refreshGroupingSelects();   // R34: every grouping control lists the comparison variable first
        this.syncStratifyOptions();   // R18
        this.markStatsStale();        // results were computed with the old comparison variable
        // R33/R34: view tabs follow the comparison variable; run-button tabs re-run on demand.
        if (['overview', 'stainingqc', 'ridge', 'violin', 'heatmap'].includes(this.currentTab)) this.loadCurrentTab();
      });
    }
    // Clear quadrant gate filter
    const clearQuadBtn = document.getElementById('clear-quadrant-filter');
    if (clearQuadBtn) {
      clearQuadBtn.addEventListener('click', () => {
        DataManager.gatingMetadata = null;
        const quadGroup = document.getElementById('filter-quadrant-group');
        if (quadGroup) quadGroup.classList.add('hidden');
        // Also clear the labels on the gating tab
        ['Q1', 'Q2', 'Q3', 'Q4'].forEach(q => {
          const inp = document.getElementById(`gate-label-${q}`);
          if (inp) inp.value = '';
        });
        const status = document.getElementById('gate-labels-status');
        if (status) status.innerHTML = '<i class="fas fa-info-circle" style="color:#64748b;"></i> Labels cleared.';
        const clearBtn = document.getElementById('clear-gate-labels');
        if (clearBtn) clearBtn.style.display = 'none';
        const exportBtn = document.getElementById('export-gate-labels');
        if (exportBtn) exportBtn.style.display = 'none';
      });
    }

    // Clear cluster identity filter
    const clearClusterIdBtn = document.getElementById('clear-cluster-identity-filter');
    if (clearClusterIdBtn) {
      clearClusterIdBtn.addEventListener('click', () => {
        DataManager.clusterNameMap = null;
        DataManager.clusterAssignments = null;
        const ciGroup = document.getElementById('filter-cluster-identity-group');
        if (ciGroup) ciGroup.classList.add('hidden');
        // Clear names on clustering tab
        document.querySelectorAll('.cluster-name-input').forEach(inp => { inp.value = ''; });
        const msg = document.getElementById('cluster-message');
        if (msg) {
          msg.style.display = '';
          msg.innerHTML = '<i class="fas fa-info-circle" style="color:#64748b;"></i> Cluster identities cleared.';
        }
        // Remove cluster_identity_map from backend
        EpiFlowAPI.applyClusterIdentities({}, null).catch(() => {});
      });
    }
  },

  async applyFilters() {
    this.showLoading('Applying filters...');
    try {
      const result = await DataManager.applyFilters();
      this.allMarkersResults = null;
      const summarySection = document.getElementById('filter-summary-section');
      summarySection.classList.remove('hidden');
      document.getElementById('filter-summary').innerHTML = `
        <strong>Filtered:</strong> ${Number(result.n_cells).toLocaleString()} cells<br>
        ${ensureArray(result.identities).length} identities · ${ensureArray(result.cell_cycles).length} phases · ${ensureArray(result.genotypes).length} groups
      `;

      // Update dropdowns with extra grouping options (gate_population, cluster_identity)
      this._updateExtraGroupingOptions(ensureArray(result.extra_grouping));

      await this.loadCurrentTab();
    } catch (err) {
      alert('Filter error: ' + err.message);
    } finally {
      this.hideLoading();
    }
  },

  // R34: one shared option list for every grouping control.
  // Each managed <select> has an entry here: prefix for the option text, an
  // optional "none" option, fixed extra
  // options (first: true puts them before the list), and the default — the
  // comparison variable unless the entry names another value. A select keeps
  // the user's choice (data-user-set, written by the change listener bound in
  // bindGroupingSelects) as long as that value is still offered.
  GROUPING_SELECTS: {
    'overview-split':   { prefix: 'Split by' },
    'ridge-groupby':    { prefix: 'Group by', extra: [{ value: 'marker', label: 'Group by H3-PTM' }] },
    'ridge-colorby':    { prefix: 'Color by', extra: [{ value: 'same', label: 'Color = Group', first: true }, { value: 'marker', label: 'Color by H3-PTM' }], default: 'same' },
    'violin-groupby':   { prefix: 'Group by' },
    'violin-colorby':   { prefix: 'Color by', extra: [{ value: 'same', label: 'Color = Group', first: true }], default: 'same' },
    'heatmap-groupby':  { prefix: 'Group by' },
    'stats-stratify':   { prefix: 'By', none: 'No stratification', default: 'None' },
    'forest-stratify':  { prefix: 'By', none: 'No stratification', default: 'None' },
    'diag-stratify':    { prefix: 'By', none: 'No stratification', default: 'None' },
    'ml-target':        { prefix: 'Target:' },
    'pca-color':        { prefix: 'Color:' },
    'umap-color':       { prefix: 'Color:' },   // keeps its marker <optgroup>
    'cluster-color':    { prefix: 'Color:', extra: [{ value: 'cluster', label: 'Color: Cluster', first: true }], default: 'cluster' },
    'cluster-compare-color': { prefix: '', none: '— select —', noneValue: 'none', extra: [{ value: 'cluster', label: 'Cluster' }], default: 'none' },
    // F3: gating colour dimension; the cluster-run entry needs a clustering run in this session.
    'gate-color':       { prefix: 'Color:', extra: [{ value: '__cluster_run__', label: 'Color: Cluster run (unapplied)' }] },
  },

  groupingOptions() {
    return buildGroupingOptions({
      comparisonVar: DataManager.getComparisonVar(),
      availableMeta: ensureArray(DataManager.metadata ? DataManager.metadata.available_meta : []),
      extraGrouping: ensureArray(DataManager.extraGrouping || []),
    });
  },

  fillGroupingSelect(selId, cfg) {
    const sel = document.getElementById(selId);
    if (!sel) return;
    const opts = this.groupingOptions();
    const extra = cfg.extra || [];
    const keep = sel.value;
    const optHtml = (value, label) => `<option value="${value}">${label}</option>`;
    let html = '';
    if (cfg.none) html += optHtml(cfg.noneValue || 'None', cfg.none);
    extra.filter(e => e.first).forEach(e => { html += optHtml(e.value, e.label); });
    opts.forEach(col => { html += optHtml(col, `${cfg.prefix} ${groupingLabel(col)}`.trim()); });
    extra.filter(e => !e.first).forEach(e => { html += optHtml(e.value, e.label); });
    // Keep <optgroup>s some selects carry (e.g. the UMAP marker list).
    const groups = Array.from(sel.querySelectorAll('optgroup')).map(g => g.outerHTML).join('');
    sel.innerHTML = html + groups;
    const offered = new Set(Array.from(sel.options).map(o => o.value));
    const fallback = cfg.default || DataManager.getComparisonVar();
    if (sel.dataset.userSet && offered.has(keep)) sel.value = keep;
    else sel.value = offered.has(fallback) ? fallback : (opts[0] || '');
  },

  refreshGroupingSelects() {
    Object.entries(this.GROUPING_SELECTS).forEach(([selId, cfg]) => this.fillGroupingSelect(selId, cfg));
    const lab = document.getElementById('umap-split-label');   // R34: "Split by <comparison variable>"
    if (lab) lab.textContent = groupingLabel(DataManager.getComparisonVar());
  },

  bindGroupingSelects() {
    Object.keys(this.GROUPING_SELECTS).forEach(selId => {
      const sel = document.getElementById(selId);
      if (sel) sel.addEventListener('change', () => { sel.dataset.userSet = '1'; });
    });
  },

  _updateExtraGroupingOptions(extraGrouping) {
    // gate_population / cluster_identity exist only while a gate or clustering
    // is applied; the filter response says which. Every grouping control and
    // the comparison variable select are rebuilt from the shared list.
    DataManager.extraGrouping = ensureArray(extraGrouping);
    const compSel = document.getElementById('filter-comparison-var');
    if (compSel) {
      const keep = compSel.value;
      const opts = buildGroupingOptions({
        comparisonVar: null,
        availableMeta: ensureArray(DataManager.metadata ? DataManager.metadata.available_meta : []),
        extraGrouping: DataManager.extraGrouping,
      });
      compSel.innerHTML = opts.map(col => `<option value="${col}">${groupingLabel(col)}</option>`).join('');
      compSel.value = opts.includes(keep) ? keep : (opts.includes('genotype') ? 'genotype' : opts[0]);
    }
    this.refreshGroupingSelects();
    this.syncStratifyOptions();
  },

  async resetFilters() {
    if (!DataManager.metadata) return;
    this.populateFilters(DataManager.metadata);
    this.populateRefLevel(ensureArray(DataManager.metadata.genotype_levels));
    await this.applyFilters();
  },

  // ===== OPTIONS =====

  bindOptions() {
    document.getElementById('palette-select').addEventListener('change', (e) => {
      activePalette = e.target.value;
      this.loadCurrentTab();
    });
    document.getElementById('cells-as-replicates').addEventListener('change', (e) => {
      document.getElementById('cells-replicate-warning').classList.toggle('hidden', !e.target.checked);
    });
    document.getElementById('apply-custom-colors').addEventListener('click', () => this.applyCustomColors());
    document.getElementById('reset-custom-colors').addEventListener('click', () => this.resetCustomColors());
  },

  populateCustomColors(varName) {
    varName = varName || (DataManager.getComparisonVar ? DataManager.getComparisonVar() : 'genotype') || 'genotype';
    const levels = ensureArray(this._getLevelsForVar(varName));
    const container = document.getElementById('custom-color-pickers');
    const group = document.getElementById('custom-colors-group');
    if (!container) return;
    if (!levels.length) { if (group) group.style.display = 'none'; return; }

    const pal = (DataManager.serverPalette && DataManager.serverPalette[varName]) || {};
    const defaultColors = OKABE_ITO;   // L10: Okabe-Ito default (palettes.js)

    container.dataset.var = varName;
    container.innerHTML = levels.map((lv, i) => {
      const currentColor = (typeof pal === 'object' && !Array.isArray(pal))
        ? (pal[lv] || defaultColors[i % defaultColors.length])
        : defaultColors[i % defaultColors.length];
      return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
        <input type="color" data-level="${lv}" value="${currentColor}" style="width:32px;height:24px;border:none;cursor:pointer;">
        <span style="font-size:12px;">${lv}</span>
      </div>`;
    }).join('');

    group.style.display = '';
  },

  applyCustomColors() {
    const container = document.getElementById('custom-color-pickers');
    const varName = (container && container.dataset.var) || 'genotype';
    const pickers = document.querySelectorAll('#custom-color-pickers input[type="color"]');
    const customPal = {};
    pickers.forEach(p => { customPal[p.dataset.level] = p.value; });
    if (!DataManager.serverPalette) DataManager.serverPalette = {};
    DataManager.serverPalette[varName] = customPal;
    this.loadCurrentTab();
  },

  resetCustomColors() {
    if (DataManager.metadata?.palette) {
      DataManager.serverPalette = JSON.parse(JSON.stringify(DataManager.metadata.palette));
    }
    this.populateCustomColors();
    this.loadCurrentTab();
  },

  // ===== TAB NAVIGATION =====

  bindTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.switchTab(btn.dataset.tab);
        this.loadCurrentTab();
      });
    });
    // Clickable landing cards: load the example dataset if none is loaded, then open that module.
    document.querySelectorAll('.feature[data-tab]').forEach(f => {
      f.addEventListener('click', () => this.openFeature(f.dataset.tab));
    });
  },

  async openFeature(tab) {
    if (!DataManager.metadata) { await this.handleExample(); }
    const btn = document.querySelector('.tab-btn[data-tab="' + tab + '"]');
    if (btn) btn.click();
  },

  switchTab(tab) {
    this.currentTab = tab;
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-panel').forEach(panel => {
      panel.classList.toggle('active', panel.id === `panel-${tab}`);
    });
  },

  async loadCurrentTab() {
    if (!EpiFlowAPI.sessionId) return;
    this.showLoading('Loading visualization...');
    try {
      switch (this.currentTab) {
        case 'overview':    await this.loadOverview(); break;
        case 'stainingqc':  await this.loadStainingQC(); break;   // N1
        case 'ridge':       await this.loadRidge(); break;
        case 'violin':      await this.loadViolin(); break;
        case 'heatmap':     await this.loadHeatmap(); break;
        case 'cellcycle':   break;
        case 'correlation': break;
        case 'positivity':  break;
        case 'gating':      break;
        case 'pca':         break;
        case 'umap':        break;
        case 'clustering':  break;
        case 'statistics':  break;
        case 'import':      break;   // F4: the Import tab manages itself (import.js)
        case 'volcano':     this.loadVolcano(); break;
        case 'forest':      this.loadForest(); break;
        case 'ml':          break;
      }
    } catch (err) {
      console.error('Tab load error:', err);
    } finally {
      this.hideLoading();
    }
  },

  // ===== N1: STAINING QC (the normalizer channel) =====

  // A channel name comes from the uploaded file: escape it before it goes into HTML.
  _escHtml(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); },

  // Show the tab and fill its selector when the loaded file names a normalizer
  // (total H3 / H4, stamped by the Import tab); hide it otherwise.
  setupStainingQC(meta) {
    const norm = ensureArray(meta.normalizer_channel).map(String);
    const btn = document.querySelector('.tab-btn[data-tab="stainingqc"]');
    if (btn) btn.style.display = norm.length ? '' : 'none';
    const sel = document.getElementById('stainingqc-normalizer');
    if (sel) {
      sel.innerHTML = norm.map(n => `<option value="${this._escHtml(n)}">${this._escHtml(n)}</option>`).join('');
      if (!sel.dataset.bound) { sel.dataset.bound = '1'; sel.addEventListener('change', () => { if (this.currentTab === 'stainingqc') this.loadStainingQC(); }); }
    }
    const csv = document.getElementById('stainingqc-export-csv');
    if (csv && !csv.dataset.bound) {
      csv.dataset.bound = '1';
      csv.addEventListener('click', () => { if (this._stainingQC) this._downloadCSV(StainingQC.toCSV(this._stainingQC), `epiflow-staining-qc-${this._stainingQC.normalizer}.csv`); });
    }
    this._stainingQC = null;
  },

  async loadStainingQC() {
    const sel = document.getElementById('stainingqc-normalizer');
    this.hideInlineMessage('stainingqc-message');
    try {
      const data = await EpiFlowAPI.getStainingQC({ comparison_var: DataManager.getComparisonVar(), ref_level: this.getRefLevel(), normalizer: sel && sel.value ? sel.value : undefined });
      if (data.error) throw new Error(data.error);
      this._stainingQC = data;
      StainingQC.render('stainingqc-chart', data);
      StainingQC.renderTable('stainingqc-table', data);
    } catch (err) {
      this._stainingQC = null;
      document.getElementById('stainingqc-chart').innerHTML = '';
      document.getElementById('stainingqc-table').innerHTML = '';
      this.showInlineMessage('stainingqc-message', err.message, 'error');
    }
  },

  // ===== HELPERS =====

  getRefLevel() {
    const el = document.getElementById('filter-ref-level');
    return el && el.value ? el.value : null;
  },

  // R18: the LMM stratify-by dropdowns offer every categorical column,
  // including the comparison variable itself. Stratifying by it puts one
  // group in every stratum, so that option is disabled (and the selection
  // falls back to None) whenever the comparison variable changes. The
  // diagnostic panel's dropdown is keyed to ml-target, not the sidebar
  // comparison variable, and keeps its own same-as-target handling.
  syncStratifyOptions() {
    const compVar = DataManager.getComparisonVar();
    ['stats-stratify', 'forest-stratify'].forEach(selId => {
      const sel = document.getElementById(selId);
      if (!sel) return;
      Array.from(sel.options).forEach(opt => {
        if (opt.value === 'None') return;
        const isComp = opt.value === compVar;
        opt.disabled = isComp;
        opt.textContent = opt.textContent.replace(/ \(comparison variable\)$/, '') +
          (isComp ? ' (comparison variable)' : '');
      });
      if (sel.value === compVar) sel.value = 'None';
    });
  },

  // Resolve the category levels for a given comparison variable so the reference
  // (control) dropdown can offer them. Covers the core columns, any auto-detected
  // metadata column (via `<col>_levels`), and the derived gate/cluster columns.
  _getLevelsForVar(varName) {
    const meta = DataManager.metadata || {};
    if (varName === 'genotype')   return ensureArray(meta.genotype_levels);
    if (varName === 'identity')   return ensureArray(meta.identities);
    if (varName === 'cell_cycle') return ensureArray(meta.cell_cycles);
    if (varName === 'gate_population') {
      const labels = (DataManager.gatingMetadata && DataManager.gatingMetadata.labels) || {};
      return [...new Set(Object.values(labels).filter(Boolean))];
    }
    if (varName === 'cluster_identity') {
      const nm = DataManager.clusterNameMap || {};
      return [...new Set(Object.values(nm).filter(Boolean))];
    }
    if (meta[varName + '_levels']) return ensureArray(meta[varName + '_levels']);
    return [];
  },

  getCellsAsReplicates() {
    const el = document.getElementById('cells-as-replicates');
    return el ? el.checked : false;
  },

  // ===== CHART LOADING =====

  async loadOverview() {
    try {
      // R33: every count chart groups by the sidebar comparison variable.
      const compVar = DataManager.getComparisonVar() || 'genotype';
      // F1: the marker summaries split by whichever column the Split-by select
      // names; until the user picks one, the split follows the comparison variable.
      const splitSel = document.getElementById('overview-split');
      if (splitSel && !splitSel.dataset.userSet && [...splitSel.options].some(o => o.value === compVar)) splitSel.value = compVar;
      const stratifyBy = (splitSel && splitSel.value) ? splitSel.value : compVar;
      const data = await EpiFlowAPI.getOverview({ comparison_var: compVar, stratify_by: stratifyBy });
      if (data.error) { this.showInlineMessage('overview-message', data.error, 'error'); return; }
      const condCol = data.condition_col || compVar;
      const condLabel = condCol.replace(/_/g, ' ');
      document.querySelectorAll('.overview-comp-label').forEach(el => { el.textContent = condLabel; });
      OverviewCharts.renderCards('overview-cards', data, condLabel);

      // Bar charts for cell counts
      const condCounts = ensureArray(data.condition_counts);
      const idCounts = ensureArray(data.identity_counts);
      const cycleCounts = ensureArray(data.cycle_counts);
      const repCounts = ensureArray(data.replicate_counts);

      OverviewCharts.renderBarChart('overview-condition-chart', condCounts, condCol, 'n', `Cells per ${condLabel}`);
      OverviewCharts.renderBarChart('overview-replicate-chart', repCounts, 'replicate', 'n', 'Replicates');

      // Stratified grouped bar charts (identity/cycle/replicate by condition)
      const idCondTab = ensureArray(data.identity_cond_tab);
      if (idCondTab.length) {
        OverviewCharts.renderGroupedBarChart('overview-identity-chart', idCondTab, condCol, 'identity');
      } else {
        OverviewCharts.renderBarChart('overview-identity-chart', idCounts, 'identity', 'n', 'Cells per Identity');
      }

      const cycleCondTab = ensureArray(data.cond_cycle_tab);
      if (cycleCondTab.length) {
        OverviewCharts.renderGroupedBarChart('overview-cycle-chart', cycleCondTab, condCol, 'cell_cycle');
      } else {
        OverviewCharts.renderBarChart('overview-cycle-chart', cycleCounts, 'cell_cycle', 'n', 'Cell Cycle');
      }

      const repCondTab = ensureArray(data.replicate_cond_tab);
      if (repCondTab.length) {
        OverviewCharts.renderGroupedBarChart('overview-replicate-cond-chart', repCondTab, condCol, 'replicate');
      }

      // Marker distribution (global)
      OverviewCharts.renderMarkerDistribution('overview-marker-dist',
        ensureArray(data.marker_stats), ensureArray(data.pheno_stats));

      // Marker distribution by level of the split variable (F1)
      const byLevel = ensureArray(data.marker_stats_by_level);
      const splitVar = data.stratify_by || stratifyBy;
      const levelOrder = orderRefFirst(ensureArray(data.levels).map(String), this.getRefLevel());
      const splitLabel = document.getElementById('overview-split-label');
      if (splitLabel) splitLabel.textContent = splitVar.replace(/_/g, ' ');
      if (byLevel.length) {
        OverviewCharts.renderMarkerDistByLevel('overview-marker-dist-cond', byLevel, splitVar, levelOrder);
      } else {
        document.getElementById('overview-marker-dist-cond').innerHTML =
          '<p style="padding:16px;color:#94a3b8;font-size:12px;">No level of this variable has 2 or more cells.</p>';
      }

      // Cross table
      OverviewCharts.renderCrossTable('overview-table', ensureArray(data.cross_tab), condCol);

      // Condition × Cell Cycle
      if (data.cond_cycle_tab) {
        OverviewCharts.renderCondCycleChart('overview-cond-cycle-chart', ensureArray(data.cond_cycle_tab), condCol);
      }
    } catch (err) {
      console.error('Overview load error:', err);
    }
  },

  async loadRidge() {
    const groupBy = document.getElementById('ridge-groupby').value;
    const colorBySelect = document.getElementById('ridge-colorby').value;
    const markerDim = groupBy === 'marker' || colorBySelect === 'marker';

    // Show the PTM checklist only when a marker dimension is in play
    const sel = document.getElementById('ridge-marker-select');
    if (sel) sel.style.display = markerDim ? 'flex' : 'none';

    if (markerDim) {
      const markers = Array.from(
        document.querySelectorAll('#ridge-marker-checks input:checked')
      ).map(cb => cb.value);
      if (markers.length === 0) {
        document.getElementById('ridge-chart').innerHTML =
          '<p style="padding:24px;color:#94a3b8;text-align:center;">Select at least one H3-PTM to overlay.</p>';
        return;
      }
      let colorBy;
      if (groupBy === 'marker') {
        // rows = PTM; color by a metadata variable (default genotype)
        colorBy = (colorBySelect === 'same' || colorBySelect === 'marker') ? DataManager.getComparisonVar() : colorBySelect;   // R34
      } else {
        // rows = group metadata; one colored curve per selected PTM
        colorBy = 'marker';
      }
      const scaleMode = (document.getElementById('ridge-scale') || {}).value || 'robust';
      const data = await EpiFlowAPI.getRidgeData({ markers, group_by: groupBy, color_by: colorBy, scale_mode: scaleMode });
      data.ref_level = this.getRefLevel();
      RidgePlot.render('ridge-chart', data);
      return;
    }

    // Single-marker mode (metadata × metadata) — original behavior
    const marker = document.getElementById('ridge-marker').value;
    if (!marker) return;
    const colorBy = colorBySelect === 'same' ? groupBy : colorBySelect;
    const data = await EpiFlowAPI.getRidgeData({ marker, group_by: groupBy, color_by: colorBy });
    data.ref_level = this.getRefLevel();
    RidgePlot.render('ridge-chart', data);
  },

  // F2: small multiples — one panel per ticked marker, shared group order,
  // optional standardized shared y axis (median / MAD, the ridge code).
  async loadViolin() {
    const markers = Array.from(document.querySelectorAll('#violin-marker-checks input:checked')).map(cb => cb.value);
    const groupBy = document.getElementById('violin-groupby').value;
    const colorBySelect = document.getElementById('violin-colorby').value;
    const colorBy = colorBySelect === 'same' ? null : colorBySelect;
    const scaleMode = (document.getElementById('violin-scale') || {}).value || 'raw';
    if (!markers.length) {
      document.getElementById('violin-chart').innerHTML =
        '<p style="padding:24px;color:#94a3b8;text-align:center;">Tick at least one marker.</p>';
      return;
    }
    const params = { markers, group_by: groupBy, scale_mode: scaleMode };
    if (colorBy && colorBy !== groupBy) params.color_by = colorBy;
    const data = await EpiFlowAPI.getViolinData(params);
    if (data.error) { document.getElementById('violin-chart').innerHTML = `<p style="padding:24px;color:#dc2626;">${data.error}</p>`; return; }
    data.ref_level = this.getRefLevel();
    ViolinPlot.render('violin-chart', data);
  },

  async loadHeatmap() {
    const groupBy = document.getElementById('heatmap-groupby').value;
    const includePheno = document.getElementById('heatmap-include-pheno').checked;
    const data = await EpiFlowAPI.getHeatmapData({ group_by: groupBy, include_phenotypic: includePheno });
    Heatmap.render('heatmap-chart', data, { groupBy });
  },

  loadVolcano() {
    if (this.allMarkersResults) VolcanoPlot.render('volcano-chart', this.allMarkersResults);
  },

  loadForest() {
    if (this.allMarkersResults) {
      const filterMarker = document.getElementById('forest-marker-filter').value;
      const selectedMarkers = this.getSelectedFeatures('forest-marker-checkboxes');
      const stratLabel = document.getElementById('forest-stratify')?.value || '';
      ForestPlot.render('forest-chart', this.allMarkersResults, { filterMarker, selectedMarkers, stratifyLabel: stratLabel });
    }
  },

  async runForestDirect() {
    // Run All Markers LMM with forest-specific stratification
    this.showLoading('Running LMM for forest plot...');
    this.hideInlineMessage('forest-message');
    try {
      const stratify = document.getElementById('forest-stratify').value;
      const compVar = DataManager.getComparisonVar();
      const refLevel = this.getRefLevel();
      const selectedMarkers = this.getSelectedFeatures('forest-marker-checkboxes');

      const data = await EpiFlowAPI.runAllMarkers({
        comparison_var: compVar,
        stratify_by: stratify === 'None' ? null : stratify,
        ref_level: refLevel,
        use_cells_as_replicates: this.getCellsAsReplicates(),
        selected_markers: selectedMarkers
      });

      if (data.error) {
        this.showInlineMessage('forest-message', data.error, 'error');
        return;
      }

      const results = ensureArray(data.results);
      this.allMarkersResults = results;

      // Populate marker filter dropdown
      const markers = [...new Set(results.map(r =>
        Array.isArray(r.marker) ? r.marker[0] : String(r.marker)))];
      const filterSelect = document.getElementById('forest-marker-filter');
      filterSelect.innerHTML = '<option value="all">All Markers</option>' +
        markers.map(m => `<option value="${m}">${m}</option>`).join('');

      ForestPlot.render('forest-chart', results, {
        filterMarker: 'all',
        selectedMarkers: selectedMarkers,
        stratifyLabel: stratify === 'None' ? '' : stratify
      });

      // Also update volcano
      VolcanoPlot.render('volcano-chart', results);
    } catch (err) {
      this.showInlineMessage('forest-message', err.message, 'error');
    } finally { this.hideLoading(); }
  },

  // ===== CHART CONTROLS =====

  populateMarkerSelects(markers) {
    const arr = ensureArray(markers);
    ['ridge-marker', 'stats-marker'].forEach(id => {   // F2: the violin tab uses a checklist, not a select
      const select = document.getElementById(id);
      if (select) select.innerHTML = arr.map(m => `<option value="${m}">${m}</option>`).join('');
    });
  },

  populateFeatureSelections(h3Markers, phenoMarkers) {
    const allFeatures = [...h3Markers, ...phenoMarkers];

    // ML feature selection
    const mlBar = document.getElementById('ml-feature-bar');
    const mlContainer = document.getElementById('ml-feature-checkboxes');
    if (mlBar && mlContainer) {
      mlContainer.innerHTML = allFeatures.map(f => `
        <label><input type="checkbox" value="${f}" checked> ${f}</label>
      `).join('');
      mlBar.style.display = allFeatures.length > 0 ? 'flex' : 'none';
    }

    // Stats marker selection (H3-PTMs + phenotypic)
    const statsBar = document.getElementById('stats-feature-bar');
    const statsContainer = document.getElementById('stats-marker-checkboxes');
    if (statsBar && statsContainer) {
      statsContainer.innerHTML = allFeatures.map(f => `
        <label><input type="checkbox" value="${f}" checked> ${f}</label>
      `).join('');
      statsBar.style.display = allFeatures.length > 0 ? 'flex' : 'none';
    }

    // Forest marker selection
    const forestBar = document.getElementById('forest-feature-bar');
    const forestContainer = document.getElementById('forest-marker-checkboxes');
    if (forestBar && forestContainer) {
      forestContainer.innerHTML = allFeatures.map(f => `
        <label><input type="checkbox" value="${f}" checked> ${f}</label>
      `).join('');
      forestBar.style.display = allFeatures.length > 0 ? 'flex' : 'none';
    }

    // Ridge "overlay PTMs" checklist (used when Group-by or Color-by = H3-PTM)
    const ridgeChecks = document.getElementById('ridge-marker-checks');
    if (ridgeChecks) {
      const ridgeMarkers = (h3Markers && h3Markers.length) ? h3Markers : phenoMarkers;
      ridgeChecks.innerHTML = ensureArray(ridgeMarkers).map(m =>
        `<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;">
           <input type="checkbox" value="${m}" checked> ${m}</label>`
      ).join('');
      ridgeChecks.querySelectorAll('input[type="checkbox"]').forEach(cb =>
        cb.addEventListener('change', () => { if (this.currentTab === 'ridge') this.loadRidge(); })
      );
    }

    // F2: violin marker checklist — H3 marks ticked by default, phenotypic
    // markers listed after a separator, unticked.
    const violinChecks = document.getElementById('violin-marker-checks');
    if (violinChecks) {
      const item = (m, on) => `<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;">
           <input type="checkbox" value="${m}" ${on ? 'checked' : ''}> ${m}</label>`;
      violinChecks.innerHTML = ensureArray(h3Markers).map(m => item(m, true)).join('') +
        (ensureArray(phenoMarkers).length ? '<span style="color:#cbd5e1;">|</span>' + ensureArray(phenoMarkers).map(m => item(m, false)).join('') : '');
      violinChecks.querySelectorAll('input[type="checkbox"]').forEach(cb =>
        cb.addEventListener('change', () => { if (this.currentTab === 'violin') this.loadViolin(); })
      );
    }
  },

  getSelectedFeatures(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    const checked = container.querySelectorAll('input[type="checkbox"]:checked');
    return Array.from(checked).map(cb => cb.value);
  },

  showInlineMessage(elementId, message, type = 'error') {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.className = `inline-message ${type}`;
    el.innerHTML = `<i class="fas fa-${type === 'error' ? 'exclamation-circle' : type === 'warning' ? 'exclamation-triangle' : 'info-circle'}"></i> ${message}`;
    el.style.display = 'flex';
    // Auto-hide after 15 seconds
    setTimeout(() => { el.style.display = 'none'; }, 15000);
  },

  hideInlineMessage(elementId) {
    const el = document.getElementById(elementId);
    if (el) el.style.display = 'none';
  },

  bindChartControls() {
    document.getElementById('ridge-marker').addEventListener('change', () => { if (this.currentTab === 'ridge') this.loadRidge(); });
    document.getElementById('ridge-groupby').addEventListener('change', () => { if (this.currentTab === 'ridge') this.loadRidge(); });
    document.getElementById('ridge-colorby').addEventListener('change', () => { if (this.currentTab === 'ridge') this.loadRidge(); });
    document.getElementById('ridge-scale').addEventListener('change', () => { if (this.currentTab === 'ridge') this.loadRidge(); });
    document.getElementById('violin-scale')?.addEventListener('change', () => { if (this.currentTab === 'violin') this.loadViolin(); });   // F2
    document.getElementById('violin-groupby').addEventListener('change', () => { if (this.currentTab === 'violin') this.loadViolin(); });
    document.getElementById('violin-colorby').addEventListener('change', () => { if (this.currentTab === 'violin') this.loadViolin(); });
    document.getElementById('heatmap-groupby').addEventListener('change', () => { if (this.currentTab === 'heatmap') this.loadHeatmap(); });
    document.getElementById('heatmap-include-pheno').addEventListener('change', () => { if (this.currentTab === 'heatmap') this.loadHeatmap(); });
    // Phase 3: PCA
    document.getElementById('run-pca-btn').addEventListener('click', () => this.runPCA());
    // Colour is a client-side property of the cached scores, so recolour
    // without re-running the PCA. (Toggling "+ Phenotypic" changes the feature
    // set, so that still needs Run PCA.)
    document.getElementById('pca-color').addEventListener('change', () => {
      if (this._pcaData) this._renderPCA();
    });

    // Phase 3: UMAP
    document.getElementById('run-umap-btn').addEventListener('click', () => this.runUMAP());
    document.getElementById('umap-color').addEventListener('change', () => {
      if (this._umapData) this._renderUMAP();
    });
    document.getElementById('umap-dot-size').addEventListener('change', () => {
      if (this._umapData) this._renderUMAP();
    });
    document.getElementById('umap-split').addEventListener('change', (e) => {
      document.getElementById('umap-single-panel').style.display = e.target.checked ? 'none' : '';
      document.getElementById('umap-split-panel').style.display = e.target.checked ? '' : 'none';
      if (this._umapData) this._renderUMAP();
    });

    // Phase 3: Clustering
    document.getElementById('run-cluster-btn').addEventListener('click', () => this.runClustering());
    // Re-render cluster scatter when color dropdown changes
    document.getElementById('cluster-color').addEventListener('change', () => {
      if (this._clusterData) {
        const colorBy = document.getElementById('cluster-color').value;
        this._renderClusterScatter(colorBy);
      }
    });
    // Side-by-side comparison UMAP
    document.getElementById('cluster-compare-color').addEventListener('change', () => {
      if (this._clusterData) {
        const compareBy = document.getElementById('cluster-compare-color').value;
        if (compareBy === 'none') {
          document.getElementById('cluster-compare-chart').innerHTML = '';
        } else {
          this._renderClusterScatter(compareBy, 'cluster-compare-chart');
        }
      }
    });
    document.getElementById('run-elbow-btn').addEventListener('click', () => this.runElbow());
    document.getElementById('cluster-method').addEventListener('change', (e) => {
      const isGraph = e.target.value === 'louvain' || e.target.value === 'leiden';
      document.getElementById('cluster-k-controls').style.display = isGraph ? 'none' : '';
      document.getElementById('cluster-resolution-controls').style.display = isGraph ? '' : 'none';
    });
    document.getElementById('run-lmm-btn').addEventListener('click', () => this.runLMM());
    document.getElementById('run-all-markers-btn').addEventListener('click', () => this.runAllMarkers());
    // Any setting the Statistics results depend on greys them until Run is pressed.
    ['stats-stratify', 'filter-ref-level', 'cells-as-replicates'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => this.markStatsStale());
    });
    // N1: the Staining QC view orders its groups from the reference group and measures differences from it.
    document.getElementById('filter-ref-level')?.addEventListener('change', () => { if (this.currentTab === 'stainingqc') this.loadStainingQC(); });
    document.getElementById('marker-detail-btn').addEventListener('click', () => this.loadMarkerDetail());

    // Marker heatmap metric toggle (EMD/IQR ↔ KS D-stat)
    const setMarkerHeatmapMetric = (metric) => {
      this._markerHeatmapMetric = metric;
      const emdBtn = document.getElementById('metric-emd-btn');
      const ksBtn  = document.getElementById('metric-ks-btn');
      if (emdBtn && ksBtn) {
        emdBtn.classList.toggle('btn-primary', metric === 'emd_norm');
        ksBtn.classList.toggle('btn-primary',  metric === 'ks_d');
      }
      if (this.allMarkersResults && this.allMarkersResults.length) {
        MarkerHeatmap.render('marker-heatmap-chart', this.allMarkersResults, { metric });
      }
    };
    const emdBtnEl = document.getElementById('metric-emd-btn');
    const ksBtnEl  = document.getElementById('metric-ks-btn');
    if (emdBtnEl) emdBtnEl.addEventListener('click', () => setMarkerHeatmapMetric('emd_norm'));
    if (ksBtnEl)  ksBtnEl.addEventListener('click',  () => setMarkerHeatmapMetric('ks_d'));
    document.getElementById('run-cellcycle-btn').addEventListener('click', () => this.runCellCycle());
    document.getElementById('run-correlation-btn').addEventListener('click', () => this.runCorrelation());
    document.getElementById('run-rf-btn').addEventListener('click', () => this.runRandomForest());
    document.getElementById('run-gbm-btn').addEventListener('click', () => this.runGBM());
    document.getElementById('run-groupedcv-btn').addEventListener('click', () => this.runGroupedCV());
    document.getElementById('run-signatures-btn').addEventListener('click', () => this.runSignatures());
    document.getElementById('run-all-ml-btn').addEventListener('click', () => this.runAllML());
    document.getElementById('run-diagnostic-btn').addEventListener('click', () => this.runDiagnostic());
    document.getElementById('refresh-overview-btn').addEventListener('click', () => this.loadOverview());
    document.getElementById('overview-split')?.addEventListener('change', () => { if (this.currentTab === 'overview') this.loadOverview(); });
    this.bindGroupingSelects();   // R34: remembers which grouping selects the user has set
    document.getElementById('run-forest-btn').addEventListener('click', () => this.runForestDirect());
    document.getElementById('forest-marker-filter').addEventListener('change', () => { if (this.currentTab === 'forest') this.loadForest(); });
    document.getElementById('forest-stratify').addEventListener('change', () => { /* user clicks Generate to apply */ });

    // Phase 2 listeners
    document.getElementById('run-positivity-btn').addEventListener('click', () => this.runPositivity());
    document.getElementById('run-corr-diff-btn').addEventListener('click', () => this.runCorrelationDiff());
    document.getElementById('run-gating-btn').addEventListener('click', () => this.runGating());
    // B. Density-contour toggle — flips the layer in place so dragged
    // thresholds and quadrant selection are preserved.
    const densityToggle = document.getElementById('gate-show-density');
    if (densityToggle) {
      densityToggle.addEventListener('change', (e) => GatingPlot.setDensity(e.target.checked));
    }
    // F3: the level × quadrant table is server-side (all cells), so a colour change re-gates.
    document.getElementById('gate-color')?.addEventListener('change', () => {
      if (this._gatingData) this.runGating({ threshold_x: this._gatingData.threshold_x, threshold_y: this._gatingData.threshold_y });
    });

    // About toggle
    const aboutToggle = document.getElementById('about-toggle');
    if (aboutToggle) {
      aboutToggle.addEventListener('click', () => {
        const content = document.getElementById('about-content');
        content.style.display = content.style.display === 'none' ? 'block' : 'none';
      });
    }

    // Report generator
    document.getElementById('generate-report-btn').addEventListener('click', () => this.generateReport());

    // Figure composer
    this.initFigureComposer();

    // Session save/load
    this.initSessionManager();

    // Citation helper
    const citeBtn = document.getElementById('cite-epiflow-btn');
    if (citeBtn) citeBtn.addEventListener('click', () => this.showCitation());

    // F. Custom gating labels → metadata
    document.getElementById('apply-gate-labels').addEventListener('click', () => {
      const labels = {};
      ['Q1', 'Q2', 'Q3', 'Q4'].forEach(q => {
        const val = document.getElementById(`gate-label-${q}`)?.value?.trim();
        if (val) labels[q] = val;
      });
      if (Object.keys(labels).length === 0) {
        document.getElementById('gate-labels-status').textContent = 'Please enter at least one label';
        return;
      }
      // Store on DataManager for use in filtering
      const gateThreshX = GatingPlot._threshX ? GatingPlot._threshX() : null;
      const gateThreshY = GatingPlot._threshY ? GatingPlot._threshY() : null;
      DataManager.gatingMetadata = {
        marker_x: GatingPlot._markerX,
        marker_y: GatingPlot._markerY,
        threshold_x: gateThreshX,
        threshold_y: gateThreshY,
        labels: labels
      };
      const labelStr = Object.entries(labels).map(([q, l]) => `${q}=${l}`).join(', ');
      document.getElementById('gate-labels-status').innerHTML =
        `<i class="fas fa-check" style="color:#16a34a;"></i> Labels applied: ${labelStr}. Available as "gate_population" in analysis.`;
      document.getElementById('clear-gate-labels').style.display = '';
      document.getElementById('export-gate-labels').style.display = '';

      // Show quadrant filter in sidebar
      const quadGroup = document.getElementById('filter-quadrant-group');
      const quadContainer = document.getElementById('filter-quadrants');
      if (quadGroup && quadContainer) {
        const allLabels = { Q1: labels.Q1 || 'Q1', Q2: labels.Q2 || 'Q2', Q3: labels.Q3 || 'Q3', Q4: labels.Q4 || 'Q4' };
        quadContainer.innerHTML = Object.entries(allLabels).map(([q, name]) =>
          `<label><input type="checkbox" value="${q}" checked> ${name} <span style="color:#94a3b8;font-size:9px;">(${q})</span></label>`
        ).join('');
        quadGroup.classList.remove('hidden');
      }
    });

    // F2. Clear gate labels
    document.getElementById('clear-gate-labels').addEventListener('click', () => {
      DataManager.gatingMetadata = null;
      ['Q1', 'Q2', 'Q3', 'Q4'].forEach(q => {
        const inp = document.getElementById(`gate-label-${q}`);
        if (inp) inp.value = '';
      });
      document.getElementById('gate-labels-status').innerHTML =
        '<i class="fas fa-info-circle" style="color:#64748b;"></i> Labels cleared.';
      document.getElementById('clear-gate-labels').style.display = 'none';
      document.getElementById('export-gate-labels').style.display = 'none';
      // Hide quadrant filter in sidebar
      const quadGroup = document.getElementById('filter-quadrant-group');
      if (quadGroup) quadGroup.classList.add('hidden');
    });

    // F3. Export gate assignments as CSV
    document.getElementById('export-gate-labels').addEventListener('click', async () => {
      const meta = DataManager.gatingMetadata;
      if (!meta) return;
      try {
        const resp = await EpiFlowAPI.runGating(meta);
        if (!resp?.cells) { alert('No cell data available'); return; }
        const cells = ensureArray(resp.cells);
        const tx = meta.threshold_x, ty = meta.threshold_y;
        const labels = meta.labels;
        // Build CSV
        let csv = 'cell_index,marker_x,marker_y,quadrant,gate_population\n';
        cells.forEach((c, i) => {
          const vx = Number(c.x), vy = Number(c.y);
          let q;
          // Same convention as the plot and the gate_population column:
          // positive = strictly above threshold.
          if (vx > tx && vy > ty) q = 'Q1';
          else if (vx <= tx && vy > ty) q = 'Q2';
          else if (vx <= tx && vy <= ty) q = 'Q3';
          else q = 'Q4';
          const pop = labels[q] || q;
          csv += `${i},${vx},${vy},${q},${pop}\n`;
        });
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `epiflow-gate-assignments-${meta.marker_x}-${meta.marker_y}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (e) {
        console.error('Export gate error:', e);
        alert('Failed to export gate assignments');
      }
    });
  },

  // ===== PHASE 3: PCA =====
  async runPCA() {
    this.showLoading('Computing PCA...');
    try {
      const inclPheno = document.getElementById('pca-pheno').checked;
      // R34: carry only the columns the colour control can show (not every metadata field).
      const data = await EpiFlowAPI.runPCA3D({ include_phenotypic: inclPheno, n_components: 5, meta_cols: this.groupingOptions() });
      if (data.error) throw new Error(data.error);
      this._pcaData = data;
      this._renderPCA();
    } catch (err) { alert('PCA error: ' + err.message); }
    finally { this.hideLoading(); }
  },

  // R34: the colour select lists the shared grouping options; the payload says
  // which of them it carries (meta_cols). A column the cached payload lacks
  // (e.g. a gate applied after the run) falls back to the first carried one
  // and the select follows, so the legend never shows an undefined group.
  _dimredColorBy(selId, data, extraAllowed = []) {
    const sel = document.getElementById(selId);
    const want = sel ? sel.value : DataManager.getComparisonVar();
    const carried = ensureArray(data.meta_cols);
    if (!carried.length || carried.includes(want) || extraAllowed.includes(want)) return want;
    const fallback = carried[0];
    if (sel && [...sel.options].some(o => o.value === fallback)) sel.value = fallback;
    return fallback;
  },

  /** Render PCA from cached scores (no re-run needed for colour changes) */
  _renderPCA() {
    const data = this._pcaData;
    if (!data) return;
    const colorBy = this._dimredColorBy('pca-color', data);
    PCAPlot.render('pca-chart-main', data, { colorBy, pcX: 'PC1', pcY: 'PC2' });
    PCAPlot.render('pca-chart-secondary', data, { colorBy, pcX: 'PC1', pcY: 'PC3' });
    PCAPlot.renderVariance('pca-variance-chart', data);
  },

  // ===== PHASE 3: UMAP =====
  async runUMAP() {
    const nNeighbors = parseInt(document.getElementById('umap-neighbors').value) || 15;
    const minDist = parseFloat(document.getElementById('umap-min-dist').value) || 0.1;
    const inclPheno = document.getElementById('umap-pheno').checked;

    this.showLoading('Computing UMAP...');
    try {
      const data = await EpiFlowAPI.runUMAPPhase3({
        n_neighbors: nNeighbors,
        min_dist: minDist,
        include_phenotypic: inclPheno,
        meta_cols: this.groupingOptions()   // R34: only the columns the colour / split controls can show
      });
      if (data.error) throw new Error(data.error);
      this._umapData = data;

      // Populate marker intensity options in color dropdown
      const optgroup = document.getElementById('umap-marker-options');
      optgroup.innerHTML = '';
      const allMarkers = ensureArray(data.all_markers);
      allMarkers.forEach(m => {
        const opt = document.createElement('option');
        opt.value = 'marker:' + m;
        opt.textContent = m;
        optgroup.appendChild(opt);
      });

      this._renderUMAP();
    } catch (err) { alert('UMAP error: ' + err.message); }
    finally { this.hideLoading(); }
  },

  // R34: split panels follow the comparison variable; if the cached embedding
  // does not carry it (changed after the run), fall back to the first carried
  // column so the panels still mean something, and say which in the label.
  _umapSplitVar(data) {
    const want = DataManager.getComparisonVar();
    const carried = ensureArray(data && data.meta_cols);
    const v = (!carried.length || carried.includes(want)) ? want : carried[0];
    const lab = document.getElementById('umap-split-label');
    if (lab) lab.textContent = groupingLabel(v);
    return v;
  },

  /** Render UMAP from cached data (no re-run needed for color/size/split changes) */
  _renderUMAP() {
    const data = this._umapData;
    if (!data) return;
    const colorSel = document.getElementById('umap-color').value;
    const dotSize = parseFloat(document.getElementById('umap-dot-size').value) || 2;
    const isSplit = document.getElementById('umap-split').checked;
    const emb = ensureArray(data.embedding);
    if (!emb.length) return;

    const isMarker = colorSel.startsWith('marker:');
    const colorBy = isMarker ? colorSel.replace('marker:', '') : this._dimredColorBy('umap-color', data);
    // R34: the split is by the sidebar comparison variable, whatever column that is.
    const splitVar = this._umapSplitVar(data);

    if (isSplit) {
      const genotypes = [...new Set(emb.map(d => d[splitVar]).filter(v => v !== undefined && v !== null))].sort();
      const grid = document.getElementById('umap-split-grid');
      grid.innerHTML = '';
      if (!genotypes.length) {
        grid.innerHTML = '<p style="padding:20px;color:#94a3b8;text-align:center;">No groups to display</p>';
      } else {
        // One panel per group (previously capped at the first 2). Column count
        // scales with group count so panels stay legible; all panels share the
        // full embedding as reference so axes AND colors are identical.
        const n = genotypes.length;
        const nCols = n <= 2 ? n : (n <= 6 ? 3 : 4);
        grid.style.gridTemplateColumns = 'repeat(' + nCols + ', 1fr)';
        const panelMinH = n > 4 ? '300px' : '400px';
        genotypes.forEach((gName, i) => {
          const cid = 'umap-chart-split-' + i;
          const panel = document.createElement('div');
          panel.className = 'chart-container';
          panel.id = cid;
          panel.style.minHeight = panelMinH;
          grid.appendChild(panel);
          const subset = emb.filter(d => d[splitVar] === gName);
          this._renderUMAPScatter(cid, subset, colorBy, isMarker, dotSize, `${groupingLabel(splitVar)}: ${gName}`, emb);
        });
      }
    } else {
      const umapAnalyzed = data.n_analyzed || data.n_cells || 0;
      const umapShown = data.n_cells || 0;
      const umapTitle = (umapShown < umapAnalyzed)
        ? 'UMAP (' + umapAnalyzed.toLocaleString() + ' cells · showing ' + umapShown.toLocaleString() + ')'
        : 'UMAP (' + umapAnalyzed.toLocaleString() + ' cells)';
      this._renderUMAPScatter('umap-chart-main', emb, colorBy, isMarker, dotSize,
        umapTitle);
    }
  },

  /** Generic UMAP scatter — supports categorical and continuous (marker) coloring */
  _renderUMAPScatter(containerId, points, colorBy, isMarker, dotSize, title, allPoints) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    const refPts = allPoints || points;
    const margin = { top: 40, right: isMarker ? 80 : 140, bottom: 55, left: 65 };

    // Compute data extents and equal-aspect plot dimensions. UMAP1 and UMAP2
    // are unitless coordinates with the same scale, so they must be plotted
    // with equal pixels-per-unit or cluster shapes get distorted.
    const xExt = d3.extent(refPts, d => d.UMAP1);
    const yExt = d3.extent(refPts, d => d.UMAP2);
    const xPad = (xExt[1] - xExt[0]) * 0.05 || 1;
    const yPad = (yExt[1] - yExt[0]) * 0.05 || 1;
    const xRange = (xExt[1] - xExt[0]) + 2 * xPad;
    const yRange = (yExt[1] - yExt[0]) + 2 * yPad;

    const maxW = Math.max(200, Math.min(700, container.clientWidth - margin.left - margin.right));
    const maxH = 480;  // taller cap so square-ish UMAPs aren't tiny
    const dataAspect = xRange / yRange;
    const boxAspect = maxW / maxH;
    let width, height;
    if (dataAspect > boxAspect) {
      width = maxW;
      height = Math.max(280, maxW / dataAspect);
    } else {
      height = maxH;
      width = Math.max(280, maxH * dataAspect);
    }

    const svg = d3.select('#' + containerId).append('svg')
      .attr('width', width + margin.left + margin.right)
      .attr('height', height + margin.top + margin.bottom)
      .style('display', 'block').style('margin', '0 auto');
    const g = svg.append('g').attr('transform', 'translate(' + margin.left + ',' + margin.top + ')');

    svg.append('text').attr('class', 'chart-title')
      .attr('x', (width + margin.left + margin.right) / 2).attr('y', 18)
      .attr('text-anchor', 'middle').attr('font-size', '13px').attr('font-weight', '600')
      .text(title + (isMarker ? ' \u2014 ' + colorBy : ' \u2014 by ' + colorBy));

    const xScale = d3.scaleLinear().domain([xExt[0] - xPad, xExt[1] + xPad]).range([0, width]);
    const yScale = d3.scaleLinear().domain([yExt[0] - yPad, yExt[1] + yPad]).range([height, 0]);

    g.append('g').attr('transform', 'translate(0,' + height + ')').call(d3.axisBottom(xScale).ticks(6));
    g.append('g').call(d3.axisLeft(yScale).ticks(6));
    g.append('text').attr('x', width / 2).attr('y', height + 42).attr('text-anchor', 'middle')
      .attr('font-size', '11px').attr('fill', '#64748b').text('UMAP1');
    g.append('text').attr('transform', 'rotate(-90)').attr('x', -height / 2).attr('y', -50)
      .attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#64748b').text('UMAP2');

    if (isMarker) {
      const vals = points.map(d => Number(d[colorBy]) || 0).filter(v => isFinite(v));
      vals.sort(d3.ascending);
      const vMin = d3.quantile(vals, 0.02) || 0;
      const vMax = d3.quantile(vals, 0.98) || 1;
      const colorFn = d3.scaleSequential(d3.interpolateViridis).domain([vMin, vMax]);
      const sorted = [...points].sort((a, b) => (Number(a[colorBy]) || 0) - (Number(b[colorBy]) || 0));
      g.selectAll('circle').data(sorted).join('circle')
        .attr('cx', d => xScale(d.UMAP1)).attr('cy', d => yScale(d.UMAP2))
        .attr('r', dotSize).attr('fill', d => colorFn(Number(d[colorBy]) || 0))
        .attr('fill-opacity', 0.75).attr('stroke', 'none');
      // Color bar
      const barW = 14, barH = 120;
      const legendG = svg.append('g').attr('transform',
        'translate(' + (width + margin.left + 10) + ',' + (margin.top + 10) + ')');
      legendG.append('text').attr('font-size', '10px').attr('font-weight', '600')
        .attr('fill', '#64748b').text(colorBy);
      const defs = svg.append('defs');
      const gradId = 'grad-' + containerId;
      const grad = defs.append('linearGradient').attr('id', gradId)
        .attr('x1', '0').attr('y1', '1').attr('x2', '0').attr('y2', '0');
      grad.append('stop').attr('offset', '0%').attr('stop-color', colorFn(vMin));
      grad.append('stop').attr('offset', '50%').attr('stop-color', colorFn((vMin + vMax) / 2));
      grad.append('stop').attr('offset', '100%').attr('stop-color', colorFn(vMax));
      legendG.append('rect').attr('y', 14).attr('width', barW).attr('height', barH)
        .attr('fill', 'url(#' + gradId + ')').attr('rx', 2);
      legendG.append('text').attr('x', barW + 4).attr('y', 22).attr('font-size', '9px').attr('fill', '#64748b')
        .text(vMax.toFixed(1));
      legendG.append('text').attr('x', barW + 4).attr('y', barH + 14).attr('font-size', '9px').attr('fill', '#64748b')
        .text(vMin.toFixed(1));
    } else {
       // FIX B: Use allPoints (full dataset) for color domain so split panels
       // get consistent colors — each genotype maps to its correct palette slot
       const colorRef = allPoints || points;
       const groups = [...new Set(colorRef.map(d => d[colorBy]))].filter(Boolean).sort();
       var colorScale;
       try { colorScale = getColorScale(colorBy, groups, DataManager.serverPalette); }
       catch(e) { colorScale = d3.scaleOrdinal().domain(groups).range(d3.schemeTableau10); }
      g.selectAll('circle').data(points).join('circle')
        .attr('cx', d => xScale(d.UMAP1)).attr('cy', d => yScale(d.UMAP2))
        .attr('r', dotSize).attr('fill', d => colorScale(d[colorBy]))
        .attr('fill-opacity', 0.6).attr('stroke', 'none');
      const legendG = svg.append('g').attr('transform',
        'translate(' + (width + margin.left + 10) + ',' + margin.top + ')');
      legendG.append('text').attr('font-size', '10px').attr('font-weight', '600')
        .attr('fill', '#64748b').text(colorBy);
      groups.slice(0, 15).forEach((gr, i) => {
        const lg = legendG.append('g').attr('transform', 'translate(0,' + (14 + i * 16) + ')');
        lg.append('circle').attr('cx', 6).attr('cy', 0).attr('r', 4).attr('fill', colorScale(gr));
        lg.append('text').attr('x', 14).attr('y', 4).attr('font-size', '10px').attr('fill', '#475569')
          .text(String(gr).length > 16 ? String(gr).slice(0, 14) + '\u2026' : String(gr));
      });
    }
  },

  // ===== PHASE 3: Clustering =====
  async runClustering() {
    const method = document.getElementById('cluster-method').value;
    const colorBy = document.getElementById('cluster-color').value;
    const isGraph = method === 'louvain' || method === 'leiden';
    const inclPheno = document.getElementById('cluster-pheno').checked;
    // R34: the composition table is cluster × the comparison variable; the
    // visualization carries only the columns the colour controls can show.
    const params = { method: method, include_phenotypic: inclPheno,
                     comparison_var: DataManager.getComparisonVar(), meta_cols: this.groupingOptions() };
    if (!isGraph) {
      params.n_clusters = parseInt(document.getElementById('cluster-k').value) || 5;
    } else {
      params.resolution = parseFloat(document.getElementById('cluster-resolution').value) || 1.0;
    }
    this.showLoading('Running ' + method + ' clustering...');
    try {
      const data = await EpiFlowAPI.runAdvancedClustering(params);
      if (data.error) throw new Error(data.error);
      this._clusterData = data;
      // Surface an algorithm substitution (e.g. Leiden unavailable) instead of
      // silently reporting the requested method.
      if (data.method_note) {
        this.showInlineMessage('cluster-message', data.method_note, 'warning');
      } else {
        this.hideInlineMessage('cluster-message');
      }
      this._renderClusterScatter(colorBy);
      // Signatures
      const sigs = ensureArray(data.cluster_signatures);
      const allMarkers = ensureArray(data.all_markers);
      const clusters = [...new Set(sigs.map(s =>
        String(Array.isArray(s.cluster) ? s.cluster[0] : s.cluster)))].sort(function(a, b) { return Number(a) - Number(b); });
      if (sigs.length && allMarkers.length) {
        ClusterPlot.renderSignatures('cluster-signatures-chart', sigs, allMarkers, clusters);
      }
      const crossComp = data.cross_comparison || data.cross_genotype;   // R34 (cross_genotype: alias for one release)
      if (crossComp) ClusterPlot.renderCrossTab('cluster-cross-genotype', ensureArray(crossComp), groupingLabel(data.comparison_var || DataManager.getComparisonVar()));
      if (data.cross_identity) ClusterPlot.renderCrossTab('cluster-cross-identity', ensureArray(data.cross_identity), 'Identity');
      this._showIdentityHelper(clusters);
      // Render comparison UMAP if selected
      const compareBy = document.getElementById('cluster-compare-color').value;
      if (compareBy && compareBy !== 'none') {
        this._renderClusterScatter(compareBy, 'cluster-compare-chart');
      } else {
        document.getElementById('cluster-compare-chart').innerHTML = '';
      }
    } catch (err) { alert('Clustering error: ' + err.message); }
    finally { this.hideLoading(); }
  },

  _renderClusterScatter(colorBy, containerId) {
    const data = this._clusterData;
    if (!data) return;
    const viz = ensureArray(data.visualization);
    if (!viz.length) return;
    // R34: a colour column the cached run does not carry falls back to the first carried one.
    const carried = ensureArray(data.meta_cols);
    if (colorBy !== 'cluster' && carried.length && !carried.includes(colorBy)) colorBy = carried[0];
    const targetId = containerId || 'cluster-scatter-chart';
    const container = document.getElementById(targetId);
    container.innerHTML = '';
    const margin = { top: 40, right: 140, bottom: 55, left: 65 };
    const width = Math.max(200, container.clientWidth - margin.left - margin.right);
    const height = 420;
    const svg = d3.select('#' + targetId).append('svg')
      .attr('width', width + margin.left + margin.right)
      .attr('height', height + margin.top + margin.bottom);
    const g = svg.append('g').attr('transform', 'translate(' + margin.left + ',' + margin.top + ')');
    const hasUMAP = data.has_umap !== false;
    const xKey = 'UMAP1', yKey = 'UMAP2';
    const xLabel = hasUMAP ? 'UMAP1' : 'PC1';
    const yLabel = hasUMAP ? 'UMAP2' : 'PC2';
    const colorLabel = colorBy === 'cluster_identity' ? 'named identity' : colorBy;
    // L8: Louvain/Leiden find their cluster count from the resolution; k is an input only for k-means/hierarchical.
    const isGraphMethod = /louvain|leiden/i.test(String(data.method));
    const kText = isGraphMethod
      ? data.n_clusters + ' clusters found (resolution ' + (data.resolution != null ? Number(data.resolution) : '?') + ')'
      : 'k = ' + data.n_clusters;
    svg.append('text').attr('class', 'chart-title')
      .attr('x', (width + margin.left + margin.right) / 2).attr('y', 18)
      .attr('text-anchor', 'middle').attr('font-size', '13px').attr('font-weight', '600')
      .text(data.method + ' clustering \u2014 ' + kText + ' \u2014 ' + colorLabel);
    const clAnalyzed = data.n_cells || 0;
    const clShown = data.n_displayed || clAnalyzed;
    const clCount = (clShown < clAnalyzed)
      ? clAnalyzed.toLocaleString() + ' cells · showing ' + clShown.toLocaleString()
      : clAnalyzed.toLocaleString() + ' cells';
    svg.append('text')
      .attr('x', (width + margin.left + margin.right) / 2).attr('y', 32)
      .attr('text-anchor', 'middle').attr('font-size', '10px').attr('fill', '#94a3b8')
      .text(clCount + ' \u00b7 silhouette = ' + Number(data.silhouette || 0).toFixed(3));
    const xExt = d3.extent(viz, d => d[xKey]);
    const yExt = d3.extent(viz, d => d[yKey]);
    const xPad = (xExt[1] - xExt[0]) * 0.05 || 1;
    const yPad = (yExt[1] - yExt[0]) * 0.05 || 1;
    const xScale = d3.scaleLinear().domain([xExt[0] - xPad, xExt[1] + xPad]).range([0, width]);
    const yScale = d3.scaleLinear().domain([yExt[0] - yPad, yExt[1] + yPad]).range([height, 0]);
    const groups = [...new Set(viz.map(d => String(d[colorBy] || '')))].sort(function(a, b) {
      var na = Number(a), nb = Number(b);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return a.localeCompare(b);
    });
    const clusterColors = CLUSTER_PALETTE_20;   // L9: Okabe-Ito 8 + Tol extension (palettes.js)
    var colorScale2 = colorBy === 'cluster'
      ? d3.scaleOrdinal().domain(groups).range(clusterColors)
      : (function() { try { return getColorScale(colorBy, groups, DataManager.serverPalette); }
         catch(e) { return d3.scaleOrdinal().domain(groups).range(clusterColors); }})();
    g.append('g').attr('transform', 'translate(0,' + height + ')').call(d3.axisBottom(xScale).ticks(6));
    g.append('g').call(d3.axisLeft(yScale).ticks(6));
    g.append('text').attr('x', width / 2).attr('y', height + 42).attr('text-anchor', 'middle')
      .attr('font-size', '11px').attr('fill', '#64748b').text(xLabel);
    g.append('text').attr('transform', 'rotate(-90)').attr('x', -height / 2).attr('y', -50)
      .attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#64748b').text(yLabel);
    g.selectAll('circle').data(viz).join('circle')
      .attr('cx', d => xScale(d[xKey])).attr('cy', d => yScale(d[yKey]))
      .attr('r', viz.length > 5000 ? 1.5 : 2.5)
      .attr('fill', d => colorScale2(String(d[colorBy] || '')))
      .attr('fill-opacity', 0.65).attr('stroke', 'none');
    var legendG2 = svg.append('g').attr('transform', 'translate(' + (width + margin.left + 10) + ',' + margin.top + ')');
    legendG2.append('text').attr('font-size', '10px').attr('font-weight', '600').attr('fill', '#64748b').text(colorBy);
    groups.slice(0, 20).forEach(function(gr, i) {
      var lg = legendG2.append('g').attr('transform', 'translate(0,' + (14 + i * 14) + ')');
      lg.append('circle').attr('cx', 6).attr('cy', 0).attr('r', 4).attr('fill', colorScale2(gr));
      lg.append('text').attr('x', 14).attr('y', 4).attr('font-size', '10px').attr('fill', '#475569')
        .text(String(gr).length > 16 ? String(gr).slice(0, 14) + '\u2026' : String(gr));
    });
    if (colorBy === 'cluster' && groups.length > OKABE_ITO.length) {
      legendG2.append('text').attr('x', 0).attr('y', 14 + Math.min(groups.length, 20) * 14 + 4)
        .attr('font-size', '9px').attr('fill', '#94a3b8').text(CLUSTER_PALETTE_NOTE);
    }
  },

  _showIdentityHelper(clusters) {
    var helper = document.getElementById('cluster-identity-helper');
    helper.style.display = '';
    var grid = document.getElementById('cluster-rename-grid');
    grid.innerHTML = '';
    clusters.forEach(function(cl) {
      var div = document.createElement('div');
      div.style.cssText = 'display:flex;align-items:center;gap:6px;';
      div.innerHTML = '<span style="font-weight:600;font-size:12px;min-width:70px;">Cluster ' + cl + ':</span>' +
        '<input type="text" class="select-input cluster-rename-input" data-cluster="' + cl + '"' +
        ' placeholder="e.g. NPC, IPC, Neuron..." style="flex:1;font-size:12px;">';
      grid.appendChild(div);
    });
    document.getElementById('apply-cluster-names-btn').onclick = () => this._applyClusterNames();
    document.getElementById('export-cluster-csv-btn').onclick = () => this._exportClusterCSV();
  },

  async _applyClusterNames() {
    var inputs = document.querySelectorAll('.cluster-rename-input');
    var nameMap = {};
    var hasNames = false;
    inputs.forEach(function(inp) {
      var cl = inp.dataset.cluster;
      var name = inp.value.trim();
      if (name) { nameMap[cl] = name; hasNames = true; }
      else { nameMap[cl] = 'Cluster ' + cl; }
    });
    if (!hasNames) { alert('Enter at least one cluster name.'); return; }
    this._clusterNameMap = nameMap;

    // Live update: remap cluster labels in the visualization data
    if (this._clusterData && this._clusterData.visualization) {
      const viz = ensureArray(this._clusterData.visualization);
      viz.forEach(d => {
        const cl = String(d.cluster);
        if (nameMap[cl]) d.cluster_identity = nameMap[cl];
      });

      // Add 'cluster_identity' to the color dropdown if not already there
      const colorSel = document.getElementById('cluster-color');
      if (colorSel && ![...colorSel.options].some(o => o.value === 'cluster_identity')) {
        const opt = document.createElement('option');
        opt.value = 'cluster_identity';
        opt.textContent = 'Color: Named Identity';
        colorSel.appendChild(opt);
      }
      // Also add to compare dropdown
      const compareSel = document.getElementById('cluster-compare-color');
      if (compareSel && ![...compareSel.options].some(o => o.value === 'cluster_identity')) {
        const opt2 = document.createElement('option');
        opt2.value = 'cluster_identity';
        opt2.textContent = 'Named Identity';
        compareSel.appendChild(opt2);
      }
      // Switch to named identity view and re-render
      if (colorSel) colorSel.value = 'cluster_identity';
      this._renderClusterScatter('cluster_identity');

      // Re-render signatures heatmap with new cluster names
      const sigs = ensureArray(this._clusterData.cluster_signatures);
      if (sigs.length) {
        const remappedSigs = sigs.map(s => {
          const cl = String(Array.isArray(s.cluster) ? s.cluster[0] : s.cluster);
          return { ...s, display_name: nameMap[cl] || ('Cluster ' + cl) };
        });
        const allMarkers = ensureArray(this._clusterData.all_markers);
        const clusters = [...new Set(sigs.map(s => String(Array.isArray(s.cluster) ? s.cluster[0] : s.cluster)))].sort((a, b) => Number(a) - Number(b));
        ClusterPlot.renderSignatures('cluster-signatures-chart', remappedSigs, allMarkers, clusters, nameMap);
      }
    }

    // Show success inline
    const statusEl = document.getElementById('cluster-message');
    if (statusEl) {
      statusEl.style.display = '';
      const nameStr = Object.entries(nameMap).map(([c, n]) => `${c}→${n}`).join(', ');
      statusEl.innerHTML = `<i class="fas fa-check" style="color:#16a34a;"></i> Identity names applied: ${nameStr}`;
    }

    // Store cluster assignments on DataManager for filtering
    DataManager.clusterNameMap = nameMap;
    if (this._clusterData && this._clusterData.cell_assignments) {
      // Use the full cell→cluster mapping from the R backend
      DataManager.clusterAssignments = this._clusterData.cell_assignments;
    } else if (this._clusterData && this._clusterData.visualization) {
      // Fallback: build from visualization data (may be subsampled)
      const viz = ensureArray(this._clusterData.visualization);
      DataManager.clusterAssignments = {};
      viz.forEach(d => {
        if (d.cell_id) DataManager.clusterAssignments[d.cell_id] = String(d.cluster);
      });
    }

    // Show cluster identity filter in sidebar
    const ciGroup = document.getElementById('filter-cluster-identity-group');
    const ciContainer = document.getElementById('filter-cluster-identities');
    if (ciGroup && ciContainer) {
      // Get unique named identities, sorted
      const identityNames = [...new Set(Object.values(nameMap))].sort();
      ciContainer.innerHTML = identityNames.map(name => {
        // Find which cluster numbers map to this name
        const clusters = Object.entries(nameMap).filter(([, n]) => n === name).map(([c]) => c);
        return `<label><input type="checkbox" value="${clusters.join(',')}" data-name="${name}" checked> ${name}</label>`;
      }).join('');
      ciGroup.classList.remove('hidden');
    }

    // Send cluster identity mapping to backend so it persists across tabs
    try {
      const resp = await EpiFlowAPI.applyClusterIdentities(nameMap, DataManager.clusterAssignments);
      if (statusEl) {
        statusEl.innerHTML += ' <span style="color:#0f766e;font-size:10px;">(synced to all tabs)</span>';
      }
    } catch (err) {
      console.warn('Could not sync cluster identities to backend:', err);
      if (statusEl) {
        statusEl.innerHTML += ' <span style="color:#f59e0b;font-size:10px;">(local only)</span>';
      }
    }
  },

  _exportClusterCSV() {
    var viz = ensureArray(this._clusterData && this._clusterData.visualization);
    if (!viz.length) return;
    var nameMap = this._clusterNameMap || {};
    var csv = 'cell_id,genotype,identity,cell_cycle,cluster,cluster_name\n';
    viz.forEach(function(d) {
      var cl = String(d.cluster);
      var name = nameMap[cl] || ('Cluster ' + cl);
      csv += (d.cell_id||'') + ',' + (d.genotype||'') + ',' + (d.identity||'') + ',' + (d.cell_cycle||'') + ',' + cl + ',' + name + '\n';
    });
    var blob = new Blob([csv], { type: 'text/csv' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'epiflow-cluster-assignments.csv';
    a.click();
    URL.revokeObjectURL(url);
  },

  async runElbow() {
    this.showLoading('Scanning k=2..10 for optimal cluster count...');
    try {
      var data = await EpiFlowAPI.runElbow({});
      if (data.error) throw new Error(data.error);
      ClusterPlot.renderElbow('cluster-elbow-chart', ensureArray(data.results));
    } catch (err) { alert('Elbow scan error: ' + err.message); }
    finally { this.hideLoading(); }
  },


  async runLMM() {
    this.showLoading('Fitting linear mixed model...');
    this.hideInlineMessage('stats-message');
    try {
      const marker = document.getElementById('stats-marker').value;
      const stratify = document.getElementById('stats-stratify').value;
      const compVar = DataManager.getComparisonVar();
      const refLevel = this.getRefLevel();
      const data = await EpiFlowAPI.runLMM({
        marker,
        stratify_by: stratify === 'None' ? null : stratify,
        comparison_var: compVar,
        ref_level: refLevel,
        use_cells_as_replicates: this.getCellsAsReplicates()
      });
      // R48: a refused model (fewer than 2 replicates per group, or any other reason) is a message, never an empty table.
      if (data.error) { this.showStatsRefusal(data.error); return; }
      this.renderStatsTable(ensureArray(data.results));
    } catch (err) { this.showStatsRefusal(err.message); }   // the API client throws on an error payload: same message, in the page
    finally { this.hideLoading(); }
  },

  // R48: the Statistics table when the server reports no test. The previous
  // table is removed so no earlier p-value stays on screen under the message.
  showStatsRefusal(message) {
    const esc = this._escHtml(message);
    document.getElementById('stats-results').innerHTML = `<p class="replicate-note" style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">${esc}</p>`;
    this.showInlineMessage('stats-message', esc, 'error');
  },

  async runAllMarkers() {
    this.showLoading('Running LMM on all markers — this may take a moment...');
    this.hideInlineMessage('stats-message');
    try {
      const stratify = document.getElementById('stats-stratify').value;
      const compVar = DataManager.getComparisonVar();
      const refLevel = this.getRefLevel();
      const selectedMarkers = this.getSelectedFeatures('stats-marker-checkboxes');

      const data = await EpiFlowAPI.runAllMarkers({
        comparison_var: compVar,
        stratify_by: stratify === 'None' ? null : stratify,
        ref_level: refLevel,
        use_cells_as_replicates: this.getCellsAsReplicates(),
        selected_markers: selectedMarkers
      });

      if (data.error) {
        this.showStatsRefusal(data.error);   // R48: also clears a table from an earlier run
        return;
      }

      const results = ensureArray(data.results);
      this.allMarkersResults = results;
      this.renderStatsTable(results);
      VolcanoPlot.render('volcano-chart', results);
      ForestPlot.render('forest-chart', results);

      // Render distribution-metric heatmap (EMD/IQR by default, KS toggle).
      // Only show if we have at least some valid distribution metrics.
      const hasEMD = results.some(r => r.emd_normalized != null && !isNaN(Number(r.emd_normalized)));
      const heatmapSection = document.getElementById('marker-heatmap-section');
      if (heatmapSection) {
        if (hasEMD) {
          heatmapSection.style.display = '';
          const metric = this._markerHeatmapMetric || 'emd_norm';
          MarkerHeatmap.render('marker-heatmap-chart', results, { metric });
        } else {
          heatmapSection.style.display = 'none';
        }
      }

      // Display caution notes (LMM low-replicate warning)
      if (data.caution_notes && data.caution_notes.length > 0) {
        const notesHtml = data.caution_notes.map(n =>
          `<div style="padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:11px;color:#92400e;margin-bottom:4px;">
            <strong>⚠</strong> ${n}
          </div>`
        ).join('');
        // Insert after stats-results
        let cautionEl = document.getElementById('stats-caution-notes');
        if (!cautionEl) {
          cautionEl = document.createElement('div');
          cautionEl.id = 'stats-caution-notes';
          cautionEl.style.marginTop = '8px';
          document.getElementById('stats-results')?.after(cautionEl);
        }
        cautionEl.innerHTML = notesHtml;
      }

      // Populate forest marker filter
      const markers = [...new Set(results.map(r =>
        Array.isArray(r.marker) ? r.marker[0] : String(r.marker)))];
      const filterSelect = document.getElementById('forest-marker-filter');
      filterSelect.innerHTML = '<option value="all">All Markers</option>' +
        markers.map(m => `<option value="${m}">${m}</option>`).join('');
    } catch (err) {
      this.showInlineMessage('stats-message', err.message, 'error');
    }
    finally { this.hideLoading(); }
  },

  async loadMarkerDetail() {
    const marker = document.getElementById('stats-marker').value;
    if (!marker) { alert('Select a marker first.'); return; }
    this.showLoading('Computing pairwise + EMD for ' + marker + '...');
    try {
      const stratify = document.getElementById('stats-stratify').value;
      const data = await EpiFlowAPI.runMarkerDetail({
        marker,
        stratify_by: stratify === 'None' ? null : stratify,
        comparison_var: DataManager.getComparisonVar(),
        ref_level: this.getRefLevel(),
        use_cells_as_replicates: this.getCellsAsReplicates()
      });
      if (data.error) { alert('Detail error: ' + data.error); return; }
      this.renderMarkerDetail(data);
    } catch (err) { alert('Detail error: ' + err.message); }
    finally { this.hideLoading(); }
  },

  renderMarkerDetail(data) {
    const el = document.getElementById('stats-detail');
    if (!el) return;
    this.clearStatsStale('stats-detail');   // fresh drill-down, current settings (R27)
    // fmtP is the shared p-value formatter in api.js (R14)
    const sigMark = v => isSig(v)
      ? '<span style="color:#16a34a">✓</span>' : '<span style="color:#94a3b8">ns</span>';
    let html = `<h3 style="margin:6px 0;">Marker detail: ${data.marker}</h3>`;

    // ---- All-pairwise LMM ----
    const pw = ensureArray(data.pairwise);
    if (pw.length) {
      const omni = pw[0].omnibus_p;
      html += `<div style="font-size:12px;margin-bottom:4px;"><strong>All-pairwise LMM contrasts</strong> <span style="color:#64748b;">(Satterthwaite t on each contrast's own df; BH across pairs)</span>`;
      if (omni != null && !isNaN(Number(omni)))
        html += ` &nbsp;·&nbsp; omnibus p = ${fmtP(omni)} ${sigMark(omni)}`;
      html += `</div><table class="stats-table" style="font-size:11px;"><thead><tr>
        <th>Subset</th><th>Comparison</th><th>Δβ [95% CI]</th><th>SE</th>
        <th title="Satterthwaite df; hover a value for the design df and ICC">df</th>
        <th title="⚠ = Satterthwaite df exceed the replicate-level design df (samples − groups)">Status</th>
        <th>p (t)</th><th>p.adj</th><th></th><th>Direction</th></tr></thead><tbody>`;
      const f3 = v => (v != null && Number.isFinite(Number(v)) ? Number(v).toFixed(3) : '—');
      pw.forEach(r => {
        const padj = r.p_adj;
        html += `<tr>
          <td>${Array.isArray(r.subset) ? r.subset[0] : r.subset}</td>
          <td>${r.comparison}</td>
          <td><strong>${f3(r.estimate)}</strong> <span style="color:#64748b;">[${f3(r.ci_lo)}, ${f3(r.ci_hi)}]</span></td>
          <td>${f3(r.se)}</td>
          ${this.lmmDfCell(r)}
          ${this.lmmStatusCell(r)}
          <td>${fmtP(r['p.value'])}</td>
          <td>${fmtP(padj)}</td>
          <td>${sigMark(padj)}</td>
          <td style="font-size:10px;">${Array.isArray(r.direction) ? r.direction[0] : (r.direction || '')}</td>
        </tr>`;
      });
      html += `</tbody></table>${this.lmmFlagFooter(pw)}`;
    } else if (data.pairwise_note) {
      html += `<p class="replicate-note" style="font-size:11px;color:#92400e;">${this._escHtml(data.pairwise_note)}</p>`;
    }

    // ---- Replicate-level EMD test ----
    const emd = data.emd || {};
    if (emd.error) {
      html += `<p style="font-size:11px;color:#92400e;margin-top:8px;">EMD test: ${emd.error}</p>`;
    } else if (emd.test) {
      html += `<div style="margin-top:12px;padding:10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;font-size:12px;">
        <strong>Replicate-level EMD test</strong> (ref = ${emd.ref_level})<br>
        <span style="font-size:10px;color:#64748b;">${emd.note || ''}</span><br>
        ${emd.test}: statistic = ${emd.statistic != null ? Number(emd.statistic).toFixed(2) : '-'},
        p = ${fmtP(emd.p_value)} ${sigMark(emd.p_value)}`;
      const pg = ensureArray(emd.per_group);
      if (pg.length) {
        html += `<table class="stats-table" style="font-size:11px;margin-top:6px;"><thead><tr>
          <th>Group</th><th>Mean signed EMD</th><th>EMD/IQR</th><th>Effect</th><th>n reps</th></tr></thead><tbody>`;
        pg.forEach(g => {
          html += `<tr><td>${g.group}</td>
            <td>${Number(g.mean_emd).toFixed(3)}</td>
            <td>${Number(g.mean_emd_norm).toFixed(2)}</td>
            <td>${g.effect}</td><td>${g.n_reps}</td></tr>`;
        });
        html += `</tbody></table>`;
      }
      const epw = ensureArray(emd.pairwise);
      if (epw.length) {
        html += `<div style="font-size:11px;margin-top:6px;"><strong>Pairwise (BH):</strong> ` +
          epw.map(p => `${p.comparison}: p.adj=${fmtP(p.p_adj)}`).join(' &nbsp;·&nbsp; ') + `</div>`;
      }
      html += `</div>`;
    }

    el.innerHTML = html;
    this.addCSVExportButton('stats-detail', 'epiflow-marker-detail.csv');
  },

  async runCellCycle() {
    this.showLoading('Analyzing cell cycle distribution...');
    try {
      const compVar = DataManager.getComparisonVar();
      const data = await EpiFlowAPI.getCellCycleData({ comparison_var: compVar });
      CellCyclePlot.render('cellcycle-chart', data);
      if (data.chi_square) {
        const cs = data.chi_square;
        // R48: with fewer than 2 replicates in a group the server sends no p-value; the cell says so.
        const hasP = cs.p_value !== null && cs.p_value !== undefined && Number.isFinite(Number(cs.p_value));
        const sig = hasP && Number(cs.p_value) < 0.05;
        const cramersV = cs.cramers_v ? Number(cs.cramers_v).toFixed(3) : 'N/A';
        const testNote = cs.test_note || '';
        // Cramér's V is the meaningful effect size with large N
        const effectInterpretation = cs.cramers_v 
          ? (Number(cs.cramers_v) < 0.1 ? 'negligible effect' : Number(cs.cramers_v) < 0.3 ? 'small effect' : 'moderate effect')
          : '';
        document.getElementById('cellcycle-stats').innerHTML = `
          <table class="stats-table">
            <tr><th>Test</th><th>Statistic</th><th>df</th><th>p-value</th><th>Effect Size</th><th>Interpretation</th></tr>
            <tr>
              <td>Chi-square</td>
              <td>${Number(cs.statistic).toFixed(2)}</td>
              <td>${cs.df}</td>
              <td class="${sig ? 'sig' : 'ns'}">${hasP ? fmtP(cs.p_value) : 'not reported (fewer than 2 replicates per group)'}</td>
              <td>Cramér's V = ${cramersV} <span style="font-size:9px;color:#94a3b8;">(${effectInterpretation})</span></td>
              <td style="font-size:11px;">
                ${!hasP ? 'Description only: no test is reported for this file.' : Number(cs.cramers_v) < 0.1 
                  ? '<span style="color:#16a34a;">✓ Negligible effect size — differences are statistically but not biologically meaningful with this N</span>'
                  : sig ? '<span style="color:#dc2626;">⚠ Significant — interpret H3-PTM changes with caution</span>'
                  : '<span style="color:#16a34a;">✓ No significant composition difference</span>'}
              </td>
            </tr>
          </table>
          ${testNote ? `<p style="font-size:10px;color:#64748b;margin:4px 0 0;"><i class="fas fa-info-circle"></i> ${testNote}</p>` : ''}
          ${data.replicate_note ? `<p class="replicate-note" style="margin:6px 0 0;padding:8px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">${this._escHtml(data.replicate_note)}</p>` : ''}`;
        this.addCSVExportButton('cellcycle-stats', 'epiflow-cellcycle-stats.csv');
      }

      // Render phase selector buttons
      const phases = [...new Set(ensureArray(data.proportions).map(d =>
        Array.isArray(d.phase) ? d.phase[0] : String(d.phase || '')))];
      const btnContainer = document.getElementById('cellcycle-phase-buttons');
      btnContainer.innerHTML = '<span style="font-size:12px;font-weight:600;margin-right:8px;">Select phase:</span>' +
        phases.map(ph => `<button class="btn btn-sm phase-btn" data-phase="${ph}" style="margin:2px 4px;">${ph}</button>`).join('') +
        '<button class="btn btn-sm phase-btn" data-phase="all" style="margin:2px 4px;">All Phases</button>' +
        '<button class="btn btn-sm phase-btn btn-accent" data-phase="__summary__" style="margin:2px 4px;"><i class="fas fa-th"></i> Summary Heatmap</button>';

      btnContainer.querySelectorAll('.phase-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          btnContainer.querySelectorAll('.phase-btn').forEach(b => b.classList.remove('btn-primary'));
          btn.classList.add('btn-primary');
          if (btn.dataset.phase === '__summary__') {
            this.runCellCycleSummaryHeatmap(phases);
          } else {
            this.runCellCycleMarkerAnalysis(btn.dataset.phase);
          }
        });
      });

      // Auto-run "All Phases" analysis
      this.runCellCycleMarkerAnalysis('all');
      btnContainer.querySelector('[data-phase="all"]').classList.add('btn-primary');

    } catch (err) { alert('Cell cycle error: ' + err.message); }
    finally { this.hideLoading(); }
  },

  async runCellCycleSummaryHeatmap(phases) {
    // Run per-phase analysis for all phases and build a significance heatmap
    this.showLoading('Building phase × marker significance summary...');
    try {
      const compVar = DataManager.getComparisonVar();
      const results = [];
      let noTestReason = '';   // R48

      for (const phase of phases) {
        const data = await EpiFlowAPI.getCellCycleMarkers({ phase, comparison_var: compVar });
        if (data.stats_note) noTestReason = data.stats_note;
        if (!data.error) {
          const stats = ensureArray(data.stats);
          stats.forEach(s => {
            results.push({
              phase: phase,
              marker: s.marker,
              p_value: Number(s.p_value),
              p_adjusted: Number(s.p_adjusted),
              effect_size: Number(s.effect_size || 0),
              direction: s.direction || ''
            });
          });
        }
      }

      if (!results.length) {
        document.getElementById('cellcycle-phase-stats').innerHTML = noTestReason
          ? `<p class="replicate-note" style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">${this._escHtml(noTestReason)}</p>`
          : '<p style="color:#94a3b8;padding:12px;">No statistical results available</p>';
        return;
      }

      // Build heatmap
      const markers = [...new Set(results.map(r => r.marker))];
      const container = document.getElementById('cellcycle-marker-chart');
      container.innerHTML = '';

      const leftW = Math.max(60, d3.max(phases, p => p.length) * 7 + 10);
      const margin = { top: 80, right: 30, bottom: 30, left: leftW };
      const cellW = Math.max(60, Math.min(85, Math.floor((container.clientWidth - margin.left - margin.right) / markers.length)));
      const cellH = Math.max(40, Math.min(55, Math.floor(280 / phases.length)));
      const width = markers.length * cellW;
      const height = phases.length * cellH;

      const totalW = width + margin.left + margin.right;
      const totalH = height + margin.top + margin.bottom + 50;

      const svg = d3.select(`#${container.id}`)
        .append('svg')
        .attr('width', totalW).attr('height', totalH)
        .attr('viewBox', `0 0 ${totalW} ${totalH}`)
        .attr('preserveAspectRatio', 'xMidYMin meet');

      const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

      svg.append('text').attr('class', 'chart-title')
        .attr('x', totalW / 2).attr('y', 18).attr('text-anchor', 'middle')
        .text('Cell Cycle Phase × H3-PTM Significance Summary');

      const xScale = d3.scaleBand().domain(markers).range([0, width]).padding(0.05);
      const yScale = d3.scaleBand().domain(phases).range([0, height]).padding(0.05);

      // Effect size color: diverging blue-red
      const maxEffect = Math.max(d3.max(results, d => Math.abs(d.effect_size)) || 1, 0.5);
      const colorScale = d3.scaleSequential(d3.interpolateRdBu).domain([maxEffect, -maxEffect]);

      const tooltip = d3.select('body').selectAll('.d3-tooltip').data([0])
        .join('div').attr('class', 'd3-tooltip').style('opacity', 0);

      results.forEach(d => {
        const sig = d.p_adjusted < 0.05;
        g.append('rect')
          .attr('x', xScale(d.marker)).attr('y', yScale(d.phase))
          .attr('width', xScale.bandwidth()).attr('height', yScale.bandwidth())
          .attr('fill', sig ? colorScale(d.effect_size) : '#f1f5f9')
          .attr('rx', 4)
          .attr('stroke', sig ? '#475569' : '#e2e8f0')
          .attr('stroke-width', sig ? 1.5 : 0.5)
          .style('cursor', 'pointer')
          .on('mouseover', (event) => {
            tooltip.transition().duration(100).style('opacity', 1);
            tooltip.html(`<strong>${d.marker}</strong> in <strong>${d.phase}</strong><br>Effect: ${Number.isFinite(Number(d.effect_size)) ? Number(d.effect_size).toFixed(3) : '—'}<br>p=${fmtP(d.p_value)}<br>p(adj)=${fmtP(d.p_adjusted)}<br>${d.direction}`);
          })
          .on('mousemove', (event) => {
            tooltip.style('left', (event.pageX + 12) + 'px').style('top', (event.pageY - 20) + 'px');
          })
          .on('mouseout', () => { tooltip.transition().duration(200).style('opacity', 0); });

        // Significance indicator
        if (sig) {
          const stars = d.p_adjusted < 0.001 ? '***' : d.p_adjusted < 0.01 ? '**' : '*';
          g.append('text')
            .attr('x', xScale(d.marker) + xScale.bandwidth() / 2)
            .attr('y', yScale(d.phase) + yScale.bandwidth() / 2)
            .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
            .attr('font-size', '13px').attr('font-weight', '700')
            .attr('fill', Math.abs(d.effect_size) > maxEffect * 0.4 ? '#fff' : '#1a202c')
            .attr('pointer-events', 'none')
            .text(stars);
        } else {
          g.append('text')
            .attr('x', xScale(d.marker) + xScale.bandwidth() / 2)
            .attr('y', yScale(d.phase) + yScale.bandwidth() / 2)
            .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
            .attr('font-size', '10px').attr('fill', '#cbd5e1')
            .attr('pointer-events', 'none')
            .text('ns');
        }
      });

      // Axis labels
      g.selectAll('.x-label').data(markers).join('text')
        .attr('x', m => xScale(m) + xScale.bandwidth() / 2).attr('y', -10)
        .attr('text-anchor', 'start').attr('font-size', '11px').attr('font-weight', '600')
        .attr('transform', m => `rotate(-40, ${xScale(m) + xScale.bandwidth() / 2}, -10)`)
        .text(m => m);

      g.selectAll('.y-label').data(phases).join('text')
        .attr('x', -8).attr('y', p => yScale(p) + yScale.bandwidth() / 2)
        .attr('text-anchor', 'end').attr('dominant-baseline', 'middle')
        .attr('font-size', '12px').attr('font-weight', '600')
        .text(p => p);

      // Stats table
      let html = '<h4 style="margin:8px 0;">Phase × Marker Summary (BH-adjusted p-values)</h4>';
      html += '<table class="stats-table" style="font-size:11px;"><thead><tr><th>Phase</th><th>Marker</th><th>Effect</th><th>p(adj)</th><th>Direction</th></tr></thead><tbody>';
      results.filter(r => isSig(r.p_adjusted)).sort((a, b) => a.p_adjusted - b.p_adjusted).forEach(r => {
        html += `<tr><td>${r.phase}</td><td><strong>${r.marker}</strong></td>`;
        html += `<td>${Number.isFinite(Number(r.effect_size)) ? Number(r.effect_size).toFixed(3) : '—'}</td>`;
        html += `<td class="sig">${fmtP(r.p_adjusted, 3)}</td>`;
        html += `<td style="font-size:10px;">${r.direction}</td></tr>`;
      });
      if (!results.some(r => isSig(r.p_adjusted))) html += '<tr><td colspan="5" style="color:#94a3b8;">No significant results after BH correction</td></tr>';
      html += '</tbody></table>';
      document.getElementById('cellcycle-phase-stats').innerHTML = html;

    } catch (err) {
      document.getElementById('cellcycle-phase-stats').innerHTML =
        `<p style="color:#dc2626;padding:12px;">Error: ${err.message}</p>`;
    } finally { this.hideLoading(); }
  },

  async runCellCycleMarkerAnalysis(phase) {
    this.showLoading(`Analyzing markers in ${phase === 'all' ? 'all phases' : phase}...`);
    try {
      const compVar = DataManager.getComparisonVar();
      const data = await EpiFlowAPI.getCellCycleMarkers({ phase, comparison_var: compVar });

      if (data.error) {
        document.getElementById('cellcycle-phase-stats').innerHTML =
          `<p style="color:#dc2626;padding:12px;">${data.error}</p>`;
        return;
      }

      // Render stats table
      const stats = ensureArray(data.stats);
      if (stats.length) {
        let html = `<h4 style="margin:8px 0 4px;">H3-PTM Marker Tests — ${phase === 'all' ? 'All Phases' : phase} (n=${Number(data.n_cells).toLocaleString()} cells)</h4>`;
        html += '<table class="stats-table" style="font-size:12px;"><thead><tr>';
        html += '<th>Marker</th><th>Test</th><th>Statistic</th><th>p-value</th><th>p (adj.)</th><th>Effect</th><th>Direction</th>';
        html += '</tr></thead><tbody>';
        stats.forEach(s => {
          const sig = isSig(s.p_adjusted);
          html += `<tr>
            <td><strong>${s.marker}</strong></td>
            <td>${s.test}</td>
            <td>${Number(s.statistic).toFixed(2)}</td>
            <td class="${isSig(s.p_value) ? 'sig' : 'ns'}">${fmtP(s.p_value, 3)}</td>
            <td class="${sig ? 'sig' : 'ns'}">${fmtP(s.p_adjusted, 3)}</td>
            <td>${s.effect_size != null && !isNaN(Number(s.effect_size)) ? Number(s.effect_size).toFixed(3) : '-'}</td>
            <td style="font-size:11px;">${s.direction || ''}</td>
          </tr>`;
        });
        html += '</tbody></table>';
        document.getElementById('cellcycle-phase-stats').innerHTML = html;
      } else {
        // R48: no test (fewer than 2 replicates per group, or nothing estimable): the reason replaces the table.
        document.getElementById('cellcycle-phase-stats').innerHTML = `<p class="replicate-note" style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">${this._escHtml(data.stats_note || 'No marker test could be computed for this selection.')}</p>`;
      }

      // Render mini-violins of marker distributions per condition
      const summary = ensureArray(data.summary);
      const markers = ensureArray(data.markers);
      const groups = ensureArray(data.groups);
      const violins = data.violins ? ensureArray(data.violins) : [];
      this.renderCycleMarkerChart('cellcycle-marker-chart', summary, markers, groups, phase, violins);

    } catch (err) {
      document.getElementById('cellcycle-phase-stats').innerHTML =
        `<p style="color:#dc2626;padding:12px;">Error: ${err.message}</p>`;
    } finally { this.hideLoading(); }
  },

  renderCycleMarkerChart(containerId, summary, markers, groups, phase, violins) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';

    if (!markers.length) {
      container.innerHTML = '<p style="padding:20px;color:#94a3b8;text-align:center;">No data</p>';
      return;
    }

    const hasViolins = violins && violins.length > 0;
    const nMarkers = markers.length;
    const cols = Math.min(nMarkers, 4);
    const cellW = Math.floor((container.clientWidth - 20) / cols);
    const cellH = hasViolins ? 220 : 180;

    const palette = DataManager.serverPalette?.[DataManager.getComparisonVar()] || {};   // R34: groups are levels of the comparison variable
    const defaultColors = OKABE_ITO;   // L10: Okabe-Ito default (palettes.js)
    const colorScale = d3.scaleOrdinal()
      .domain(groups)
      .range(groups.map((gr, i) => palette[gr] || defaultColors[i % defaultColors.length]));

    // Shared legend at top
    const legendDiv = document.createElement('div');
    legendDiv.style.cssText = 'text-align:center;padding:8px 0;font-size:12px;';
    legendDiv.innerHTML = `<strong>${phase === 'all' ? 'All Phases' : phase}</strong> — ` +
      groups.map(g => `<span style="display:inline-flex;align-items:center;margin:0 8px;">
        <span style="width:12px;height:12px;background:${colorScale(g)};border-radius:2px;display:inline-block;margin-right:4px;opacity:0.7;"></span>${g}
      </span>`).join('');
    container.appendChild(legendDiv);

    const gridDiv = document.createElement('div');
    gridDiv.style.cssText = `display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;`;
    container.appendChild(gridDiv);

    markers.forEach(mk => {
      const cellDiv = document.createElement('div');
      gridDiv.appendChild(cellDiv);

      const margin = { top: 24, right: 10, bottom: 35, left: 45 };
      const w = cellW - margin.left - margin.right - 16;
      const h = cellH - margin.top - margin.bottom;

      const svg = d3.select(cellDiv).append('svg')
        .attr('width', cellW - 16).attr('height', cellH);
      const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

      // Title
      svg.append('text')
        .attr('x', (cellW - 16) / 2).attr('y', 14)
        .attr('text-anchor', 'middle').attr('font-size', '11px').attr('font-weight', '600').attr('fill', '#1a202c')
        .text(mk);

      // Get violin data for this marker
      const mkViolins = hasViolins ? violins.filter(v =>
        (Array.isArray(v.marker) ? v.marker[0] : String(v.marker || '')) === mk) : [];

      if (mkViolins.length > 0) {
        // Render actual mini-violins
        const allVals = mkViolins.flatMap(v => [Number(v.min), Number(v.max)]).filter(x => !isNaN(x));
        const yMin = d3.min(allVals); const yMax = d3.max(allVals);
        const yPad = (yMax - yMin) * 0.08 || 0.5;
        const yScale = d3.scaleLinear().domain([yMin - yPad, yMax + yPad]).range([h, 0]);
        const xScale = d3.scaleBand().domain(groups).range([0, w]).padding(0.15);

        // Grid + axes
        g.append('g').attr('class', 'grid')
          .call(d3.axisLeft(yScale).ticks(4).tickSize(-w).tickFormat(''))
          .selectAll('line').attr('stroke', '#f1f5f9');
        g.append('g').call(d3.axisLeft(yScale).ticks(4).tickFormat(d3.format('.1f')))
          .selectAll('text').attr('font-size', '8px');

        const tooltip = d3.select('body').selectAll('.d3-tooltip').data([0])
          .join('div').attr('class', 'd3-tooltip').style('opacity', 0);

        mkViolins.forEach(v => {
          const gr = Array.isArray(v.group) ? v.group[0] : String(v.group || '');
          const cx = xScale(gr) + xScale.bandwidth() / 2;
          const maxW = xScale.bandwidth() * 0.85;
          const color = colorScale(gr);

          const densX = ensureArray(v.density_x).map(Number);
          const densY = ensureArray(v.density_y).map(Number);
          const maxDens = d3.max(densY) || 1;

          // Violin shape
          const points = densX.map((x, i) => ({
            x: x, y: densY[i],
            scaledX: (densY[i] / maxDens) * (maxW / 2)
          }));

          const area = d3.area()
            .x0(d => cx - d.scaledX).x1(d => cx + d.scaledX)
            .y(d => yScale(d.x)).curve(d3.curveBasis);

          g.append('path').datum(points)
            .attr('d', area)
            .attr('fill', color).attr('fill-opacity', 0.4)
            .attr('stroke', color).attr('stroke-width', 1);

          // Box overlay
          const q25 = Number(v.q25), q75 = Number(v.q75), med = Number(v.median);
          const bw = maxW * 0.2;
          g.append('rect')
            .attr('x', cx - bw / 2).attr('y', yScale(q75))
            .attr('width', bw).attr('height', Math.max(0, yScale(q25) - yScale(q75)))
            .attr('fill', color).attr('fill-opacity', 0.6)
            .attr('stroke', color).attr('stroke-width', 1);
          g.append('line')
            .attr('x1', cx - bw / 2).attr('x2', cx + bw / 2)
            .attr('y1', yScale(med)).attr('y2', yScale(med))
            .attr('stroke', '#fff').attr('stroke-width', 1.5);

          // Group label + n
          g.append('text')
            .attr('x', cx).attr('y', h + 12)
            .attr('text-anchor', 'middle').attr('font-size', '9px').attr('fill', '#475569')
            .text(gr.length > 12 ? gr.slice(0, 10) + '…' : gr);
          g.append('text')
            .attr('x', cx).attr('y', h + 22)
            .attr('text-anchor', 'middle').attr('font-size', '7px').attr('fill', '#94a3b8')
            .text(`n=${Number(v.n).toLocaleString()}`);

          // Hover
          g.append('rect')
            .attr('x', cx - maxW / 2).attr('y', 0).attr('width', maxW).attr('height', h)
            .attr('fill', 'transparent').style('cursor', 'pointer')
            .on('mouseover', (event) => {
              tooltip.transition().duration(100).style('opacity', 1);
              tooltip.html(`<strong>${mk}</strong> — ${gr}<br>Median: ${med.toFixed(3)}<br>Mean: ${Number(v.mean).toFixed(3)}<br>IQR: ${q25.toFixed(2)}–${q75.toFixed(2)}<br>n=${Number(v.n).toLocaleString()}`);
            })
            .on('mousemove', (event) => {
              tooltip.style('left', (event.pageX + 12) + 'px').style('top', (event.pageY - 20) + 'px');
            })
            .on('mouseout', () => { tooltip.transition().duration(200).style('opacity', 0); });
        });
      } else {
        // Fallback: dot-whisker from summary
        const mkData = summary.filter(d => String(d.H3PTM || d.marker || '') === mk);
        if (!mkData.length) return;
        const yMin = d3.min(mkData, d => Number(d.mean) - Number(d.sd) * 1.5);
        const yMax = d3.max(mkData, d => Number(d.mean) + Number(d.sd) * 1.5);
        const xScale = d3.scaleBand().domain(groups).range([0, w]).padding(0.25);
        const yScale = d3.scaleLinear().domain([yMin, yMax]).range([h, 0]).nice();
        g.append('g').attr('class', 'grid')
          .call(d3.axisLeft(yScale).ticks(4).tickSize(-w).tickFormat(''))
          .selectAll('line').attr('stroke', '#f1f5f9');
        g.append('g').call(d3.axisLeft(yScale).ticks(4).tickFormat(d3.format('.1f')))
          .selectAll('text').attr('font-size', '8px');
        mkData.forEach(d => {
          const gr = String(d.group || '');
          const mean = Number(d.mean), sd = Number(d.sd), n = Number(d.n);
          const cx = xScale(gr) + xScale.bandwidth() / 2;
          if (sd > 0) {
            g.append('line').attr('x1', cx).attr('x2', cx)
              .attr('y1', yScale(mean + sd)).attr('y2', yScale(mean - sd))
              .attr('stroke', colorScale(gr)).attr('stroke-width', 2).attr('opacity', 0.6);
          }
          g.append('circle').attr('cx', cx).attr('cy', yScale(mean)).attr('r', 5)
            .attr('fill', colorScale(gr)).attr('stroke', '#fff').attr('stroke-width', 1.5);
          g.append('text').attr('x', cx).attr('y', h + 15)
            .attr('text-anchor', 'middle').attr('font-size', '8px').attr('fill', '#94a3b8')
            .text(`n=${n.toLocaleString()}`);
        });
      }
    });
  },

  async runCorrelation() {
    this.showLoading('Computing correlation matrix...');
    try {
      const method = document.getElementById('corr-method').value;
      const includePheno = document.getElementById('corr-include-pheno').checked;
      const data = await EpiFlowAPI.runCorrelation({ method, include_phenotypic: includePheno, comparison_var: DataManager.getComparisonVar() });   // R34: replicate-level block is replicate × comparison variable
      // Hide diff results when showing global
      document.getElementById('corr-diff-results').style.display = 'none';
      CorrelationPlot.render('correlation-chart', data, {
        title: `Global Correlation Matrix (${method})`,
        subtitle: `All cells combined · n = ${data.n_cells ? Number(data.n_cells).toLocaleString() : '—'} · ${includePheno ? 'H3-PTM + phenotypic' : 'H3-PTM only'}`
      });
    } catch (err) { alert('Correlation error: ' + err.message); }
    finally { this.hideLoading(); }
  },

  _mlTargetBanner(data) {
    const classes = ensureArray(data.classes);
    const n = Number(data.n_classes) || classes.length;
    if (!n) return '';
    const tv = data.target_var || 'target';
    const baseline = (100 / n).toFixed(1);
    // Circularity guardrail: classifying identity from the markers that defined
    // it is tautological, so near-perfect accuracy is not evidence of anything.
    // R34: any target derived from the features (identity, cell_cycle, gate_population, cluster_identity).
    const circular = isDerivedGrouping(tv)
      ? `<div style="margin-top:6px;padding:6px 10px;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;font-size:11px;color:#9a3412;">
      <strong>⚠ Circularity:</strong> ${groupingLabel(tv)} was derived from these same markers (gated, clustered or assigned on them), so high accuracy is expected and not a finding. For a meaningful test, classify the comparison variable (e.g. genotype or condition) instead.</div>`
      : '';
    return `<div style="margin-bottom:6px;padding:6px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;font-size:11px;color:#1e3a5f;">
      <strong>Classifying ${tv}</strong> — ${n} classes${classes.length ? ` (${classes.join(', ')})` : ''}
      · chance baseline ≈ ${baseline}%</div>
      <div style="margin-top:6px;padding:6px 10px;background:#fefce8;border:1px solid #fde68a;border-radius:6px;font-size:11px;color:#854d0e;">
      <strong>Exploratory (cell-level):</strong> this split is by cell, so cells from one sample land in both train and test; accuracy can reflect batch or sample fingerprints, not generalization. For a diagnostic estimate, use the grouped-CV test (splits by biological sample).</div>${circular}`;
  },

  async runRandomForest() {
    this.showLoading('Training Random Forest — preparing data...');
    this.hideInlineMessage('ml-message');
    try {
      const target = document.getElementById('ml-target').value;
      const selectedFeatures = this.getSelectedFeatures('ml-feature-checkboxes');
      const data = await EpiFlowAPI.runRandomForest({ target_var: target, selected_features: selectedFeatures });

      if (data.error) {
        this.showInlineMessage('ml-message', data.error, 'error');
        return;
      }

      document.getElementById('ml-rf-results').innerHTML = `
        ${this._mlTargetBanner(data)}
        <table class="stats-table">
          <tr><th>Metric</th><th>Value</th></tr>
          <tr><td>Train Accuracy</td><td>${(Number(data.train_accuracy) * 100).toFixed(1)}%</td></tr>
          <tr><td>Test Accuracy</td><td><strong>${(Number(data.test_accuracy) * 100).toFixed(1)}%</strong></td></tr>
          <tr><td>OOB Error</td><td>${(Number(data.oob_error) * 100).toFixed(1)}%</td></tr>
          <tr><td>Trees</td><td>${data.n_trees}</td></tr>
          <tr><td>Predictors</td><td>${data.n_predictors}</td></tr>
          ${data.roc ? `<tr><td>AUC</td><td>${Number(data.roc.auc).toFixed(3)}</td></tr>` : ''}
        </table>
        ${data.caution_note ? '<div style="margin-top:6px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:10px;color:#92400e;"><strong>⚠</strong> ' + data.caution_note + '</div>' : ''}`;
      if (data.importance) this.renderImportanceChart('ml-rf-importance', ensureArray(data.importance));
      this.addCSVExportButton('ml-rf-results', 'epiflow-rf-results.csv');
    } catch (err) {
      this.showInlineMessage('ml-message', err.message, 'error');
    }
    finally { this.hideLoading(); }
  },

  async runGBM() {
    this.showLoading('Training Gradient Boosted Model...');
    this.hideInlineMessage('ml-message');
    try {
      const target = document.getElementById('ml-target').value;
      const selectedFeatures = this.getSelectedFeatures('ml-feature-checkboxes');
      const data = await EpiFlowAPI.runGBM({ target_var: target, selected_features: selectedFeatures });

      if (data.error) {
        this.showInlineMessage('ml-message', data.error, 'error');
        return;
      }

      document.getElementById('ml-gbm-results').innerHTML = `
        ${this._mlTargetBanner(data)}
        <table class="stats-table">
          <tr><th>Metric</th><th>Value</th></tr>
          <tr><td>Train Accuracy</td><td>${(Number(data.train_accuracy) * 100).toFixed(1)}%</td></tr>
          <tr><td>Test Accuracy</td><td><strong>${(Number(data.test_accuracy) * 100).toFixed(1)}%</strong></td></tr>
          <tr><td>Trees</td><td>${data.n_trees || '-'}</td></tr>
          <tr><td>Predictors</td><td>${data.n_predictors || '-'}</td></tr>
          ${data.roc ? `<tr><td>AUC</td><td>${Number(data.roc.auc).toFixed(3)}</td></tr>` : ''}
        </table>
        ${data.caution_note ? '<div style="margin-top:6px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:10px;color:#92400e;"><strong>⚠</strong> ' + data.caution_note + '</div>' : ''}`;
      if (data.importance) this.renderImportanceChart('ml-gbm-importance', ensureArray(data.importance));
      this.addCSVExportButton('ml-gbm-results', 'epiflow-gbm-results.csv');
    } catch (err) {
      this.showInlineMessage('ml-message', err.message, 'error');
    }
    finally { this.hideLoading(); }
  },

  async runGroupedCV() {
    const method = document.getElementById('diagcv-method').value;
    this.showLoading('Grouped sample-level CV (' + method.toUpperCase() + ')...');
    this.hideInlineMessage('groupedcv-message');
    try {
      const target = document.getElementById('ml-target').value;
      const selectedFeatures = this.getSelectedFeatures('ml-feature-checkboxes');
      const data = await EpiFlowAPI.runDiagnosticCV({ target_var: target, method: method, selected_features: selectedFeatures });
      const box = document.getElementById('ml-groupedcv-results');

      if (data.error) {
        const spc = data.samples_per_class
          ? '<div style="margin-top:6px;font-size:11px;color:#64748b;">Samples per class: ' +
            Object.entries(data.samples_per_class).map(([k, v]) => k + ' = ' + v).join(', ') + '</div>' : '';
        box.innerHTML = '<div style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">' +
          '<strong>Not reported.</strong> ' + data.error + spc + '</div>';
        document.getElementById('ml-groupedcv-importance').innerHTML = '';
        return;
      }

      const pct = x => (Number(x) * 100).toFixed(1) + '%';
      const spc = data.samples_per_class
        ? Object.entries(data.samples_per_class).map(([k, v]) => k + ' = ' + v).join(', ') : '';
      const recalls = data.per_class_recall
        ? Object.entries(data.per_class_recall).map(([k, v]) => k + ' ' + pct(v)).join(' \u00b7 ') : '';
      const classes = ensureArray(data.classes);
      const cmRows = ensureArray(data.confusion_matrix);
      let cm = '';
      if (cmRows.length) {
        cm = '<div style="font-size:11px;color:#64748b;margin:8px 0 2px;">Confusion (held-out cells) \u00b7 rows = predicted, cols = actual</div>' +
          '<table class="stats-table"><tr><th>pred \\ actual</th>' + classes.map(c => '<th>' + c + '</th>').join('') + '</tr>' +
          cmRows.map(r => '<tr><td>' + r.predicted + '</td>' + classes.map(c => '<td>' + (r[c] != null ? r[c] : 0) + '</td>').join('') + '</tr>').join('') +
          '</table>';
      }

      box.innerHTML =
        '<div style="margin-bottom:6px;padding:6px 10px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;font-size:11px;color:#065f46;">' +
        '<strong>' + String(data.method || '').toUpperCase() + '</strong> \u00b7 ' + data.cv_type + ' \u00b7 ' +
        data.n_samples + ' biological samples (' + spc + ') \u00b7 splits by sample, not cell<br>' +
        // L12: this card runs on the ticked features; the Diagnostic headline runs on all H3-PTM markers.
        'Feature set: <strong>' + (ensureArray(data.features_used).length || '?') + ' selected features</strong> \u2014 ' +
        (ensureArray(data.features_used).join(', ') || '\u2014') + ' (the Diagnostic headline above uses all H3-PTM markers with LDA, so the two can differ)</div>' +
        '<table class="stats-table">' +
        '<tr><th>Metric</th><th>Value</th></tr>' +
        '<tr><td>Sample-level accuracy (majority vote)</td><td><strong>' + pct(data.sample_accuracy) + '</strong></td></tr>' +
        '<tr><td>Held-out cell accuracy</td><td>' + pct(data.test_accuracy) + '</td></tr>' +
        '<tr><td>Balanced accuracy</td><td>' + pct(data.balanced_accuracy) + '</td></tr>' +
        '<tr><td>Macro F1</td><td>' + Number(data.macro_f1).toFixed(3) + '</td></tr>' +
        '<tr><td>Per-fold accuracy (mean \u00b1 SD)</td><td>' + pct(data.fold_accuracy_mean) + ' \u00b1 ' + (Number(data.fold_accuracy_sd) * 100).toFixed(1) + '%</td></tr>' +
        '<tr><td>Per-class recall</td><td>' + recalls + '</td></tr>' +
        '</table>' + cm +
        '<div style="margin-top:6px;padding:6px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:4px;font-size:10px;color:#1e3a5f;">' +
        'Sample-level accuracy is the diagnostic-relevant number: it asks whether a whole held-out sample is called correctly. ' +
        'With few samples this is a feasibility estimate, not validation.</div>';

      if (Array.isArray(data.importance) && data.importance.length && data.importance[0].feature !== undefined) {
        this.renderImportanceChart('ml-groupedcv-importance', data.importance);
      } else {
        document.getElementById('ml-groupedcv-importance').innerHTML = '';
      }
      this.addCSVExportButton('ml-groupedcv-results', 'epiflow-groupedcv-results.csv');
    } catch (err) {
      this.showInlineMessage('groupedcv-message', err.message, 'error');
    }
    finally { this.hideLoading(); }
  },

  async runSignatures() {
    this.showLoading('Extracting H3-PTM signatures...');
    this.hideInlineMessage('ml-message');
    try {
      const target = document.getElementById('ml-target').value;
      const selectedMarkers = this.getSelectedFeatures('ml-feature-checkboxes');
      // Filter to H3-PTMs only (signatures uses H3PTM column)
      const h3Only = selectedMarkers ? selectedMarkers.filter(m =>
        ensureArray(DataManager.metadata?.h3_markers).includes(m)
      ) : null;
      const data = await EpiFlowAPI.runSignatures({ target_var: target, selected_markers: h3Only });

      if (data.error) {
        this.showInlineMessage('ml-message', data.error, 'error');
        return;
      }

      const sigs = ensureArray(data.signatures);
      if (!sigs.length) {
        document.getElementById('ml-sig-results').innerHTML = '<p style="padding:20px;color:#94a3b8;text-align:center;">No signatures computed</p>';
        return;
      }
      const groups = [...new Set(sigs.map(s => Array.isArray(s.group) ? s.group[0] : s.group))];
      const markers = [...new Set(sigs.map(s => Array.isArray(s.marker) ? s.marker[0] : s.marker))];

      // Table
      let html = '<table class="stats-table" style="font-size:12px;"><thead><tr><th>Group</th>';
      markers.forEach(m => { html += `<th>${m}</th>`; });
      html += '</tr></thead><tbody>';
      groups.forEach(g => {
        html += `<tr><td><strong>${g}</strong></td>`;
        markers.forEach(m => {
          const entry = sigs.find(s => {
            const sg = Array.isArray(s.group) ? s.group[0] : s.group;
            const sm = Array.isArray(s.marker) ? s.marker[0] : s.marker;
            return sg === g && sm === m;
          });
          if (entry) {
            const val = Number(entry.mean_zscore || entry.mean);
            const cls = val > 0.3 ? 'style="color:#b2182b;font-weight:600"' :
                        val < -0.3 ? 'style="color:#2166ac;font-weight:600"' : '';
            html += `<td ${cls}>${val.toFixed(2)}</td>`;
          } else html += '<td>-</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table>';
      document.getElementById('ml-sig-results').innerHTML = html;

      // Visual heatmap of signatures
      this.renderSignaturesHeatmap('ml-signatures-chart', sigs, groups, markers);
    } catch (err) {
      this.showInlineMessage('ml-message', err.message, 'error');
    }
    finally { this.hideLoading(); }
  },

  async runAllML() {
    // Run RF, GBM, and Signatures in parallel for side-by-side comparison
    this.showLoading('Running all ML models — this may take a moment...');
    this.hideInlineMessage('ml-message');
    try {
      const target = document.getElementById('ml-target').value;
      const selectedFeatures = this.getSelectedFeatures('ml-feature-checkboxes');
      const h3Only = selectedFeatures ? selectedFeatures.filter(m =>
        ensureArray(DataManager.metadata?.h3_markers).includes(m)
      ) : null;

      const [rfResult, gbmResult, sigResult] = await Promise.allSettled([
        EpiFlowAPI.runRandomForest({ target_var: target, selected_features: selectedFeatures }),
        EpiFlowAPI.runGBM({ target_var: target, selected_features: selectedFeatures }),
        EpiFlowAPI.runSignatures({ target_var: target, selected_markers: h3Only })
      ]);

      this.hideLoading();

      // Process RF
      if (rfResult.status === 'fulfilled' && !rfResult.value.error) {
        const data = rfResult.value;
        document.getElementById('ml-rf-results').innerHTML = `
          ${this._mlTargetBanner(data)}
          <table class="stats-table">
            <tr><th>Metric</th><th>Value</th></tr>
            <tr><td>Test Accuracy</td><td><strong>${(Number(data.test_accuracy) * 100).toFixed(1)}%</strong></td></tr>
            <tr><td>OOB Error</td><td>${(Number(data.oob_error) * 100).toFixed(1)}%</td></tr>
            <tr><td>Predictors</td><td>${data.n_predictors}</td></tr>
            ${data.roc ? `<tr><td>AUC</td><td>${Number(data.roc.auc).toFixed(3)}</td></tr>` : ''}
          </table>
          ${data.caution_note ? '<div style="margin-top:6px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:10px;color:#92400e;"><strong>⚠</strong> ' + data.caution_note + '</div>' : ''}`;
        if (data.importance) this.renderImportanceChart('ml-rf-importance', ensureArray(data.importance));
        this.addCSVExportButton('ml-rf-results', 'epiflow-rf-results.csv');
      } else {
        const err = rfResult.status === 'rejected' ? rfResult.reason.message : rfResult.value.error;
        document.getElementById('ml-rf-results').innerHTML = `<p class="ml-placeholder" style="color:#dc2626;">${err}</p>`;
      }

      // Process GBM
      if (gbmResult.status === 'fulfilled' && !gbmResult.value.error) {
        const data = gbmResult.value;
        document.getElementById('ml-gbm-results').innerHTML = `
          ${this._mlTargetBanner(data)}
          <table class="stats-table">
            <tr><th>Metric</th><th>Value</th></tr>
            <tr><td>Test Accuracy</td><td><strong>${(Number(data.test_accuracy) * 100).toFixed(1)}%</strong></td></tr>
            <tr><td>Trees</td><td>${data.n_trees || '-'}</td></tr>
            <tr><td>Predictors</td><td>${data.n_predictors || '-'}</td></tr>
            ${data.roc ? `<tr><td>AUC</td><td>${Number(data.roc.auc).toFixed(3)}</td></tr>` : ''}
          </table>
          ${data.caution_note ? '<div style="margin-top:6px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:10px;color:#92400e;"><strong>⚠</strong> ' + data.caution_note + '</div>' : ''}`;
        if (data.importance) this.renderImportanceChart('ml-gbm-importance', ensureArray(data.importance));
        this.addCSVExportButton('ml-gbm-results', 'epiflow-gbm-results.csv');
      } else {
        const err = gbmResult.status === 'rejected' ? gbmResult.reason.message : gbmResult.value.error;
        document.getElementById('ml-gbm-results').innerHTML = `<p class="ml-placeholder" style="color:#dc2626;">${err}</p>`;
      }

      // Process Signatures — reuse runSignatures rendering logic
      if (sigResult.status === 'fulfilled' && !sigResult.value.error) {
        const data = sigResult.value;
        const sigs = ensureArray(data.signatures);
        if (sigs.length) {
          const groups = [...new Set(sigs.map(s => Array.isArray(s.group) ? s.group[0] : s.group))];
          const markers = [...new Set(sigs.map(s => Array.isArray(s.marker) ? s.marker[0] : s.marker))];
          document.getElementById('ml-sig-results').innerHTML = '<p style="color:#64748b;font-size:12px;">See heatmap below</p>';
          this.renderSignaturesHeatmap('ml-signatures-chart', sigs, groups, markers);
        }
      } else {
        const err = sigResult.status === 'rejected' ? sigResult.reason.message : sigResult.value.error;
        document.getElementById('ml-sig-results').innerHTML = `<p class="ml-placeholder" style="color:#dc2626;">${err}</p>`;
      }
    } catch (err) {
      this.showInlineMessage('ml-message', err.message, 'error');
      this.hideLoading();
    }
  },

  async runDiagnostic() {
    this.showLoading('Running diagnostic assessment (grouped CV + PERMANOVA + LDA + LMM)...');
    this.hideInlineMessage('diag-message');
    try {
      const target = document.getElementById('ml-target').value;
      const stratify = document.getElementById('diag-stratify').value;
      const kVal = parseInt(document.getElementById('diag-k').value) || 0;
      const selectedMarkers = this.getSelectedFeatures('ml-feature-checkboxes');
      const h3Only = selectedMarkers ? selectedMarkers.filter(m =>
        ensureArray(DataManager.metadata?.h3_markers).includes(m)) : null;
      // The headline grouped CV uses the same LDA on the same H3 features as the
      // exploratory cell-split card, so the two differ only by the split.
      const cvFeatures = h3Only || ensureArray(DataManager.metadata?.h3_markers);

      // R3: the grouped leave-one-sample-out CV is the headline and runs
      // alongside the signature assessment. allSettled, never all: a failed
      // or slow call must not blank the other cards; each renders its own
      // result and a failure shows inside the card that failed.
      const [sigRes, cvRes] = await Promise.allSettled([
        EpiFlowAPI.runSignaturesDiagnostic({
          target_var: target,
          selected_markers: h3Only,
          stratify_by: stratify === 'None' ? null : stratify,
          n_clusters: kVal > 0 ? kVal : null
        }),
        // R28: the same grouped CV is also run inside each stratum.
        EpiFlowAPI.runDiagnosticCV({ target_var: target, method: 'lda', selected_features: cvFeatures,
                                     stratify_by: stratify === 'None' ? null : stratify })
      ]);

      // 1. Grouped CV — the diagnostic headline
      const cv = cvRes.status === 'fulfilled' ? cvRes.value
        : { error: cvRes.reason?.message || String(cvRes.reason) };
      this.renderDiagnosticGroupedCv('diag-groupedcv', cv);

      if (sigRes.status !== 'fulfilled') {
        this.showInlineMessage('diag-message', sigRes.reason?.message || String(sigRes.reason), 'error');
        return;
      }
      const data = sigRes.value;
      if (data.error) {
        this.showInlineMessage('diag-message', data.error, 'error');
        return;
      }

      // 2. PERMANOVA on per-replicate mean profiles — R² first, p secondary
      this.renderDiagnosticPermanova('diag-permanova', data.permanova);

      // 3. Cell-split LDA — exploratory (R3): folds are drawn over cells, so
      // no colour grading and no "diagnostic" in the title.
      const lda = data.lda_diagnostic;
      if (lda && !lda.error) {
        const acc = Number(lda.cv_accuracy);
        const accColor = '#64748b';
        let html = `<h4 style="margin:12px 0 4px;"><i class="fas fa-crosshairs"></i> Cell-split ${lda.n_folds}-fold LDA — exploratory (n=${Number(lda.n_cells).toLocaleString()} cells)</h4>`;
        html += `<div style="display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;">`;

        // Accuracy card — neutral: a cell-split accuracy is not a diagnostic number
        html += `<div style="text-align:center;padding:12px 20px;background:#f8fafc;border:2px solid ${accColor};border-radius:8px;">
          <div style="font-size:28px;font-weight:700;color:${accColor};">${(acc * 100).toFixed(1)}%</div>
          <div style="font-size:11px;color:#64748b;">cell-split CV accuracy (exploratory)</div>
        </div>`;

        // Per-class metrics
        const perClass = ensureArray(lda.per_class);
        if (perClass.length) {
          html += `<div><table class="stats-table" style="font-size:12px;"><thead>
            <tr><th>Class</th><th>Precision</th><th>Recall</th><th>F1</th><th>n</th></tr>
          </thead><tbody>`;
          perClass.forEach(c => {
            html += `<tr>
              <td><strong>${c.class}</strong></td>
              <td>${(Number(c.precision) * 100).toFixed(1)}%</td>
              <td>${(Number(c.recall) * 100).toFixed(1)}%</td>
              <td>${Number(c.f1).toFixed(3)}</td>
              <td>${Number(c.n).toLocaleString()}</td>
            </tr>`;
          });
          html += '</tbody></table></div>';
        }

        // Confusion matrix
        const cm = ensureArray(lda.confusion_matrix);
        if (cm.length) {
          const allCols = Object.keys(cm[0]).filter(k => k !== 'predicted');
          html += `<div><p style="font-size:11px;font-weight:600;color:#64748b;margin-bottom:4px;">Confusion Matrix</p>`;
          html += '<table class="stats-table" style="font-size:11px;"><thead><tr><th>Pred \\ Actual</th>';
          allCols.forEach(c => { html += `<th>${c}</th>`; });
          html += '</tr></thead><tbody>';
          cm.forEach(row => {
            html += `<tr><td><strong>${row.predicted}</strong></td>`;
            allCols.forEach(c => {
              const v = Number(row[c] || 0);
              const isDiag = row.predicted === c;
              html += `<td style="${isDiag ? 'background:#dcfce7;font-weight:700;' : ''}">${v.toLocaleString()}</td>`;
            });
            html += '</tr>';
          });
          html += '</tbody></table></div>';
        }

        html += '</div>';

        // Per-stratum accuracy — check for degenerate case FIRST
        if (stratify !== 'None' && stratify === target) {
          html += `<div style="padding:12px 16px;background:#fef3c7;border:1px solid #fde68a;border-radius:8px;font-size:12px;color:#92400e;margin-top:10px;">
            <i class="fas fa-exclamation-triangle"></i> <strong>Per-stratum accuracy skipped</strong> — stratifying by "${target}" is the same variable as the classification target.
            Each stratum would contain only one ${target} level, making within-stratum accuracy degenerate.
            <br>Try stratifying by <strong>identity</strong> or <strong>cell_cycle</strong> to see which cell types/phases best preserve the ${target} signature.
          </div>`;
        } else {
          const stratAcc = ensureArray(lda.strat_accuracy);
          if (stratAcc.length) {
            html += `<h4 style="margin:12px 0 4px;">Classification Accuracy by ${stratify === 'None' ? 'Stratum' : stratify}</h4>`;
            html += '<table class="stats-table" style="font-size:12px;"><thead><tr><th>Stratum</th><th>Accuracy</th><th>n</th></tr></thead><tbody>';
            stratAcc.sort((a, b) => Number(b.accuracy) - Number(a.accuracy)).forEach(s => {
              const stratumName = Array.isArray(s.stratum) ? s.stratum[0] : String(s.stratum || '—');
              const a = Number(s.accuracy);
              const col = a > 0.8 ? '#16a34a' : a > 0.6 ? '#d97706' : '#dc2626';
              html += `<tr>
                <td><strong>${stratumName}</strong></td>
                <td style="color:${col};font-weight:600;">${isNaN(a) ? '—' : (a * 100).toFixed(1) + '%'}</td>
                <td>${isNaN(Number(s.n)) ? '—' : Number(s.n).toLocaleString()}</td>
              </tr>`;
            });
            html += '</tbody></table>';
          }
        }

        // LDA caution note (replicate leakage)
        if (lda.caution_note) {
          html += `<div style="margin-top:8px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:10px;color:#92400e;">
            <strong>⚠</strong> ${lda.caution_note}
          </div>`;
        }

        document.getElementById('diag-lda').innerHTML = html;
      } else {
        document.getElementById('diag-lda').innerHTML = lda?.error ?
          `<p style="color:#dc2626;padding:8px;">LDA error: ${lda.error}</p>` : '';
      }

      // 3. Consistency (per-identity LMM)
      const consistency = ensureArray(data.consistency);
      if (consistency.length) {
        let html = `<h4 style="margin:12px 0 4px;"><i class="fas fa-check-double"></i> Signature Consistency Across Identities (LMM per marker per identity)</h4>`;

        // Pivot: rows = identities, cols = markers
        const identities = [...new Set(consistency.map(c => c.identity))].sort();
        const cMarkers = [...new Set(consistency.map(c => c.marker))].sort();

        html += '<div style="overflow-x:auto;"><table class="stats-table" style="font-size:11px;"><thead><tr><th>Identity</th>';
        cMarkers.forEach(m => { html += `<th>${m}</th>`; });
        html += '</tr></thead><tbody>';

        identities.forEach(id => {
          html += `<tr><td><strong>${id}</strong></td>`;
          cMarkers.forEach(m => {
            const entry = consistency.find(c => c.identity === id && c.marker === m);
            if (entry) {
              const est = Number(entry.estimate);
              const sig = isSig(entry.p_value);
              const dir = est > 0 ? '↑' : '↓';
              html += `<td style="color:${sig ? (est > 0 ? '#b2182b' : '#2166ac') : '#94a3b8'};font-weight:${sig ? '700' : '400'};text-align:center;" title="β=${est.toFixed(3)}, p=${fmtP(entry.p_value)}">
                ${sig ? dir : '·'}</td>`;
            } else {
              html += '<td style="color:#e2e8f0;text-align:center;">-</td>';
            }
          });
          html += '</tr>';
        });
        html += '</tbody></table></div>';
        const targetVar = data.target_var || document.getElementById('ml-target')?.value || DataManager.getComparisonVar();   // R34
        const groups = ensureArray(data.groups);
        // In LMM: marker ~ genotype, estimate is for non-reference vs reference
        // R uses alphabetical reference by default, or user's selected reference
        const refLevel = document.getElementById('filter-ref-level')?.value || groups[0] || '';
        const nonRef = groups.find(g => g !== refLevel) || groups[1] || '';
        const refNote = refLevel && nonRef
          ? `↑ = higher in <strong>${nonRef}</strong> vs <strong>${refLevel}</strong> (reference); ↓ = lower. `
          : '';
        html += `<p style="font-size:10px;color:#94a3b8;margin-top:4px;">${refNote}LMM: marker ~ ${targetVar} + (1|replicate). Significant at BH-adjusted p<0.05. · = not significant. - = insufficient data.</p>`;

        if (data.consistency_note) html += `<p class="replicate-note" style="font-size:11px;color:#92400e;margin-top:4px;">${this._escHtml(data.consistency_note)}</p>`;
        document.getElementById('diag-consistency').innerHTML = html;
      } else if (data.consistency_note) {
        // R48: no per-identity model (fewer than 2 replicates per group): the reason, not an empty section.
        document.getElementById('diag-consistency').innerHTML = `<h4 style="margin:12px 0 4px;"><i class="fas fa-check-double"></i> Signature Consistency Across Identities</h4><p class="replicate-note" style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">${this._escHtml(data.consistency_note)}</p>`;
      }

      // 4. Stratified signatures heatmap — check degenerate case FIRST
      const stratEl = document.getElementById('diag-strat-chart');
      if (stratify !== 'None' && stratify === target) {
        // Degenerate: stratifying by same variable as target
        if (stratEl) {
          stratEl.innerHTML = `<div style="padding:16px;background:#fef3c7;border:1px solid #fde68a;border-radius:8px;font-size:12px;color:#92400e;">
            <i class="fas fa-exclamation-triangle"></i> <strong>Stratifying by "${stratify}" skipped</strong> — this is the same variable as the classification target.
            Each stratum would contain only one ${target} level, making within-stratum signatures undefined.
            <br><br>Try stratifying by <strong>identity</strong> (to see which cell types preserve the signature) or <strong>cell_cycle</strong> (to see which phases).
          </div>`;
        }
      } else {
        const stratSigs = ensureArray(data.stratified_signatures);
        if (stratSigs.length) {
          const strata = [...new Set(stratSigs.map(s => Array.isArray(s.stratum) ? s.stratum[0] : s.stratum))];
          const sGroups = ensureArray(data.groups);
          const sMarkers = ensureArray(data.markers);
          this.renderStratifiedSignaturesChart('diag-strat-chart', stratSigs, strata, sGroups, sMarkers, stratify);
        } else if (stratify !== 'None' && stratEl) {
          stratEl.innerHTML = '<p style="color:#94a3b8;font-size:12px;">No stratified signatures computed.</p>';
        }
      }

      // 5. K-means
      const km = data.kmeans;
      if (km && !km.error) {
        let html = `<h4 style="margin:12px 0 4px;"><i class="fas fa-th-large"></i> K-Means Clustering (k=${km.n_clusters}, silhouette=${Number(km.silhouette).toFixed(3)})</h4>`;
        const ct = ensureArray(km.cross_tab);
        if (ct.length) {
          const allCols = Object.keys(ct[0]).filter(k => k !== 'cluster');
          html += '<table class="stats-table" style="font-size:12px;"><thead><tr><th>Cluster</th>';
          allCols.forEach(c => { html += `<th>${c}</th>`; });
          html += '<th>Total</th></tr></thead><tbody>';
          ct.forEach(row => {
            let total = 0;
            html += `<tr><td><strong>Cluster ${row.cluster}</strong></td>`;
            allCols.forEach(c => { const v = Number(row[c] || 0); total += v; html += `<td>${v.toLocaleString()}</td>`; });
            html += `<td style="font-weight:600;">${total.toLocaleString()}</td></tr>`;
          });
          html += '</tbody></table>';
          html += `<p style="font-size:11px;color:#64748b;margin-top:4px;">Silhouette > 0.5 = good separation. If clusters align with genotype, H3-PTM profiles form distinct epigenetic states.</p>`;
        }
        document.getElementById('diag-kmeans').innerHTML = html;
      }

      // Add CSV export buttons for diagnostic tables
      this.addCSVExportButton('diag-groupedcv', 'epiflow-diagnostic-grouped-cv.csv');
      this.addCSVExportButton('diag-permanova', 'epiflow-diagnostic-permanova.csv');
      this.addCSVExportButton('diag-lda', 'epiflow-diagnostic-lda-exploratory.csv');
      this.addCSVExportButton('diag-consistency', 'epiflow-diagnostic-consistency.csv');
      this.addCSVExportButton('diag-kmeans', 'epiflow-diagnostic-kmeans.csv');

    } catch (err) {
      this.showInlineMessage('diag-message', err.message, 'error');
    } finally { this.hideLoading(); }
  },

  // R3: grouped leave-one-sample-out CV card — the diagnostic headline. The
  // number is k of n held-out biological samples called correctly with an
  // exact binomial 95% CI; no colour grading. A refusal (needs_replicates)
  // IS the headline: "not estimable" is the honest number.
  renderDiagnosticGroupedCv(containerId, cv) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const pct = x => (Number.isFinite(Number(x)) ? (Number(x) * 100).toFixed(1) + '%' : '—');
    // L11: the title follows cv_type — leave-one-sample-out up to 10 samples, grouped 5-fold above.
    const cvType = (cv && cv.cv_type) ? cv.cv_type : 'sample-level';
    const head = `<h4 style="margin:8px 0 4px;"><i class="fas fa-vials"></i> Diagnostic accuracy — grouped CV, ${cvType} (LDA)</h4>`;
    const spcOf = o => (o ? Object.entries(o).map(([g, v]) => g + ' = ' + v).join(', ') : '');

    if (!cv || cv.error) {
      const spc = cv?.samples_per_class
        ? `<div style="margin-top:6px;font-size:11px;color:#64748b;">Samples per class: ${spcOf(cv.samples_per_class)}</div>` : '';
      el.innerHTML = head + `<div style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">
        <strong>Not estimable.</strong> ${cv?.error || 'Grouped CV returned no result.'}${spc}</div>`;
      return;
    }

    const k = Number(cv.n_samples_correct), n = Number(cv.n_samples_tested);
    const ci = ensureArray(cv.sample_accuracy_ci).map(Number);
    let html = head + `<div style="display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;">`;
    html += `<div style="text-align:center;padding:12px 20px;background:#ecfdf5;border:2px solid #10b981;border-radius:8px;">
      <div style="font-size:28px;font-weight:700;color:#065f46;">${k} / ${n}</div>
      <div style="font-size:11px;color:#065f46;">held-out samples called correctly</div>
      <div style="font-size:11px;color:#64748b;margin-top:2px;">${pct(cv.sample_accuracy)} · exact 95% CI ${ci.length === 2 ? `[${pct(ci[0])}, ${pct(ci[1])}]` : '—'}</div>
    </div>`;

    const rows = ensureArray(cv.per_sample);
    if (rows.length) {
      html += `<div><table class="stats-table" style="font-size:12px;"><thead>
        <tr><th>Held-out sample</th><th>True</th><th>Predicted</th><th>Cells</th><th>Vote fraction</th><th></th></tr></thead><tbody>`;
      rows.forEach(r => {
        const ok = r.correct === true || r.correct === 'TRUE';
        html += `<tr><td>${r.sample}</td><td>${r.true}</td><td>${r.predicted}</td>
          <td>${Number(r.n_cells).toLocaleString()}</td><td>${pct(r.vote_fraction)}</td>
          <td style="color:${ok ? '#16a34a' : '#dc2626'};font-weight:700;">${ok ? '✓' : '✗'}</td></tr>`;
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';

    const recalls = cv.per_class_recall
      ? Object.entries(cv.per_class_recall).map(([g, v]) => g + ' ' + pct(v)).join(' · ') : '—';
    html += `<p style="font-size:11px;color:#64748b;margin:8px 0 0;">
      ${cv.cv_type} · ${cv.n_samples} biological samples (${spcOf(cv.samples_per_class)}) · splits by sample, never by cell ·
      held-out cell accuracy ${pct(cv.test_accuracy)} · balanced accuracy ${pct(cv.balanced_accuracy)} ·
      macro F1 ${Number.isFinite(Number(cv.macro_f1)) ? Number(cv.macro_f1).toFixed(3) : '—'} · per-class recall ${recalls}
    </p>
    <p style="font-size:11px;color:#64748b;margin:4px 0 0;">Feature set: <strong>${ensureArray(cv.features_used).length || '?'} features</strong> — ${ensureArray(cv.features_used).join(', ') || '—'} (the standalone grouped-CV card below runs on the ticked features and its own model, so its number can differ).</p>
    <p style="font-size:10px;color:#94a3b8;margin:4px 0 0;">With this few samples the interval is the finding: a feasibility estimate, not validation.</p>`;
    html += this.renderStratifiedGroupedCv(cv.stratified);
    el.innerHTML = html;
  },

  // R28: the same leave-one-sample-out CV inside each stratum. A row is k of n
  // samples correct with its own exact CI; a stratum with fewer than 2 samples
  // per class reads "not estimable" and is never dropped. Top features are
  // standardized LDA weights fit on all stratum cells — descriptive only.
  renderStratifiedGroupedCv(st) {
    if (!st) return '';
    const pct = x => (Number.isFinite(Number(x)) ? (Number(x) * 100).toFixed(1) + '%' : '—');
    const spcOf = o => (o ? Object.entries(o).map(([g, v]) => g + ' = ' + v).join(', ') : '—');
    const by = st.stratify_by || 'stratum';
    let html = `<h4 style="margin:14px 0 4px;"><i class="fas fa-layer-group"></i> Per-stratum grouped CV — by ${by} (split type per row: leave-one-sample-out up to 10 samples, grouped 5-fold above)</h4>`;
    if (st.error) {
      return html + `<div style="padding:10px 12px;background:#fef3c7;border:1px solid #fde68a;border-radius:8px;font-size:12px;color:#92400e;">
        <i class="fas fa-exclamation-triangle"></i> <strong>Per-stratum CV skipped</strong> — ${st.error}</div>`;
    }
    const rows = ensureArray(st.strata)
      .map(r => ({ ...r, estimable: r.estimable !== false }))
      .sort((a, b) => (b.estimable - a.estimable) ||
        ((Number(b.sample_accuracy) || 0) - (Number(a.sample_accuracy) || 0)));
    if (!rows.length) return html + '<p style="font-size:12px;color:#94a3b8;">No strata.</p>';
    html += `<table class="stats-table" style="font-size:12px;"><thead><tr>
      <th>Stratum</th><th>Cells</th><th>Samples per class</th><th>Correct (k / n)</th><th>Exact 95% CI</th>
      <th title="mean per-class recall on held-out cells">Balanced acc. (held-out cells)</th>
      <th title="standardized LDA weight (fit on all stratum cells; descriptive)">Top features (LDA weight, descriptive)</th><th>Status</th>
    </tr></thead><tbody>`;
    rows.forEach(r => {
      const stratum = Array.isArray(r.stratum) ? r.stratum[0] : String(r.stratum);
      if (!r.estimable) {
        html += `<tr style="color:#94a3b8;"><td><strong>${stratum}</strong></td><td>${Number(r.n_cells).toLocaleString()}</td>
          <td>${spcOf(r.samples_per_class)}</td><td>—</td><td>—</td><td>—</td><td>—</td>
          <td style="font-size:11px;color:#b45309;">not estimable: ${r.reason || ''}</td></tr>`;
        return;
      }
      const ci = ensureArray(r.sample_accuracy_ci).map(Number);
      html += `<tr><td><strong>${stratum}</strong></td><td>${Number(r.n_cells).toLocaleString()}</td>
        <td>${spcOf(r.samples_per_class)}</td>
        <td style="font-weight:700;">${Number(r.n_samples_correct)} / ${Number(r.n_samples_tested)}</td>
        <td>${ci.length === 2 ? `[${pct(ci[0])}, ${pct(ci[1])}]` : '—'}</td>
        <td>${pct(r.balanced_accuracy)}</td>
        <td style="font-size:11px;">${r.top_features || '—'}</td>
        <td style="font-size:11px;color:#15803d;">replicate-level ✓${r.cv_type ? ' · ' + r.cv_type : ''}</td></tr>`;
    });
    html += '</tbody></table>';
    html += `<p style="font-size:10px;color:#94a3b8;margin:4px 0 0;">${st.note || ''}</p>`;
    return html;
  },

  // R3: PERMANOVA on per-replicate mean profiles (Anderson 2001). R² is the
  // effect size and the headline; p is secondary and its floor at this
  // replicate count is stated. Never a verdict sentence.
  renderDiagnosticPermanova(containerId, pm) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const head = `<h4 style="margin:12px 0 4px;"><i class="fas fa-chart-bar"></i> PERMANOVA — per-replicate mean H3-PTM profiles</h4>`;
    if (!pm || pm.error) {
      el.innerHTML = head + `<div style="padding:10px 12px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:12px;color:#92400e;">
        <strong>Not estimable.</strong> ${pm?.error || 'PERMANOVA returned no result.'}</div>`;
      return;
    }
    const r2 = Number(pm.r2), p = pm.p_value, minP = pm.min_attainable_p;
    const spc = pm.samples_per_class
      ? Object.entries(pm.samples_per_class).map(([g, v]) => g + ' = ' + v).join(', ') : '';
    const pHead = pm.exact ? `p (exact, ${pm.n_arrangements} label arrangements)` : `p (${pm.n_permutations} permutations)`;
    el.innerHTML = head + `
      <div style="display:flex;gap:24px;align-items:center;flex-wrap:wrap;">
        <div style="text-align:center;padding:12px 20px;background:#f8fafc;border:2px solid #64748b;border-radius:8px;">
          <div style="font-size:28px;font-weight:700;color:#1e293b;">R² = ${Number.isFinite(r2) ? r2.toFixed(3) : '—'}</div>
          <div style="font-size:11px;color:#64748b;">share of between-sample variance explained by ${pm.target_var || 'group'}</div>
        </div>
        <table class="stats-table" style="font-size:12px;">
          <tr><th>Test</th><th>pseudo-F</th><th>df₁</th><th>df₂</th><th>${pHead}</th><th>Smallest attainable p</th></tr>
          <tr><td>${pm.test}</td><td>${Number(pm.pseudo_f).toFixed(2)}</td><td>${pm.df1}</td><td>${pm.df2}</td>
              <td>${fmtP(p, 3)}</td><td>${fmtP(minP, 3)}</td></tr>
        </table>
      </div>
      <p style="font-size:11px;color:#64748b;margin:6px 0 0;">${pm.n_samples} biological samples (${spc}); one mean profile per sample, Euclidean distance.
        At this replicate count no p below ${fmtP(minP, 3)} is possible, so R² is the number to read; p only says whether the observed partition is the most extreme one.</p>`;
  },

  renderStratifiedSignaturesChart(containerId, stratSigs, strata, groups, markers, stratifyBy) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';

    if (!stratSigs.length) return;

    // Small multiples: one heatmap per stratum
    const nStrata = strata.length;
    const cols = Math.min(nStrata, 3);
    const cellW = Math.max(40, Math.min(55, Math.floor((container.clientWidth - 20) / cols / markers.length)));
    const cellH = Math.max(28, Math.min(40, 180 / groups.length));

    const allVals = stratSigs.map(s => Number(s.mean_zscore || 0));
    const maxAbs = Math.max(Math.abs(d3.min(allVals)), Math.abs(d3.max(allVals)), 0.5);
    const colorScale = d3.scaleSequential(d3.interpolateRdBu).domain([maxAbs, -maxAbs]);

    const title = document.createElement('h4');
    title.style.cssText = 'margin:12px 0 4px;';
    title.innerHTML = `<i class="fas fa-th"></i> Stratified Signatures by ${stratifyBy || 'stratum'}`;
    container.appendChild(title);

    const gridDiv = document.createElement('div');
    gridDiv.style.cssText = `display:grid;grid-template-columns:repeat(${cols},1fr);gap:12px;`;
    container.appendChild(gridDiv);

    strata.forEach(stratum => {
      const panel = document.createElement('div');
      gridDiv.appendChild(panel);

      const margin = { top: 60, right: 10, bottom: 10, left: 80 };
      const w = markers.length * cellW;
      const h = groups.length * cellH;

      const svg = d3.select(panel).append('svg')
        .attr('width', w + margin.left + margin.right)
        .attr('height', h + margin.top + margin.bottom);

      svg.append('text')
        .attr('x', (w + margin.left + margin.right) / 2).attr('y', 14)
        .attr('text-anchor', 'middle').attr('font-size', '11px').attr('font-weight', '700').attr('fill', '#1a202c')
        .text(stratum);

      const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
      const xScale = d3.scaleBand().domain(markers).range([0, w]).padding(0.08);
      const yScale = d3.scaleBand().domain(groups).range([0, h]).padding(0.08);

      const stratData = stratSigs.filter(s => (Array.isArray(s.stratum) ? s.stratum[0] : s.stratum) === stratum);

      stratData.forEach(s => {
        const mk = Array.isArray(s.marker) ? s.marker[0] : s.marker;
        const gr = Array.isArray(s.group) ? s.group[0] : s.group;
        const val = Number(s.mean_zscore || 0);

        g.append('rect')
          .attr('x', xScale(mk)).attr('y', yScale(gr))
          .attr('width', xScale.bandwidth()).attr('height', yScale.bandwidth())
          .attr('fill', colorScale(val)).attr('rx', 2)
          .attr('stroke', '#fff').attr('stroke-width', 1);

        if (cellW > 35) {
          g.append('text')
            .attr('x', xScale(mk) + xScale.bandwidth() / 2)
            .attr('y', yScale(gr) + yScale.bandwidth() / 2)
            .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
            .attr('font-size', '9px').attr('font-weight', '600')
            .attr('fill', Math.abs(val) > 0.3 ? '#fff' : '#1a202c')
            .text(val.toFixed(1));
        }
      });

      // Labels
      g.selectAll('.x-lab').data(markers).join('text')
        .attr('x', m => xScale(m) + xScale.bandwidth() / 2).attr('y', -6)
        .attr('text-anchor', 'start').attr('font-size', '9px')
        .attr('transform', m => `rotate(-40,${xScale(m) + xScale.bandwidth() / 2},-6)`)
        .text(m => m);

      g.selectAll('.y-lab').data(groups).join('text')
        .attr('x', -6).attr('y', gr => yScale(gr) + yScale.bandwidth() / 2)
        .attr('text-anchor', 'end').attr('dominant-baseline', 'middle')
        .attr('font-size', '9px').attr('font-weight', '500')
        .text(gr => gr);
    });
  },

  renderSignaturesHeatmap(containerId, sigs, groups, markers) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';

    if (!sigs.length || !groups.length || !markers.length) {
      container.innerHTML = '<p style="padding:20px;color:#94a3b8;text-align:center;">No signature data</p>';
      return;
    }

    // Generous sizing — fill available space
    const containerW = Math.max(container.clientWidth || 600, 400);
    const leftLabelW = Math.max(100, d3.max(groups, g => g.length) * 8 + 10);
    const margin = { top: 90, right: 60, bottom: 30, left: leftLabelW };
    const availW = containerW - margin.left - margin.right;

    // Cell sizing: proportional to content with generous minimums
    const cellW = Math.max(65, Math.min(100, Math.floor(availW / markers.length)));
    const cellH = Math.max(45, Math.min(70, Math.floor(350 / groups.length)));
    const width = markers.length * cellW;
    const height = groups.length * cellH;

    // Color legend below heatmap
    const legendSpaceBelow = 55;
    const totalW = width + margin.left + margin.right;
    const totalH = height + margin.top + margin.bottom + legendSpaceBelow;

    const svg = d3.select(`#${containerId}`)
      .append('svg')
      .attr('width', totalW)
      .attr('height', totalH)
      .attr('viewBox', `0 0 ${totalW} ${totalH}`)
      .attr('preserveAspectRatio', 'xMidYMin meet');

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Title
    const targetVar = document.getElementById('ml-target')?.value || DataManager.getComparisonVar();   // R34 (groups are the target's levels)
    svg.append('text')
      .attr('class', 'chart-title')
      .attr('x', totalW / 2).attr('y', 18)
      .attr('text-anchor', 'middle')
      .text(`H3-PTM Signature Profiles — grouped by ${targetVar}`);
    svg.append('text')
      .attr('x', totalW / 2).attr('y', 33)
      .attr('text-anchor', 'middle')
      .attr('font-size', '11px').attr('fill', '#64748b')
      // L6: (group mean − global cell mean) / global cell SD per marker (statistics.R compute_signatures)
      .text('(group mean − global mean) / global cell SD per marker: blue = below the global mean, red = above');

    // Build data matrix
    const allVals = sigs.map(s => Number(s.mean_zscore || s.mean || 0));
    const maxAbs = Math.max(Math.abs(d3.min(allVals)), Math.abs(d3.max(allVals)), 0.5);

    // RdBu diverging — negative=blue (down), positive=red (up)
    const colorScale = d3.scaleSequential(d3.interpolateRdBu).domain([maxAbs, -maxAbs]);

    const xScale = d3.scaleBand().domain(markers).range([0, width]).padding(0.05);
    const yScale = d3.scaleBand().domain(groups).range([0, height]).padding(0.05);

    // Tooltip
    const tooltip = d3.select('body').selectAll('.d3-tooltip').data([0])
      .join('div').attr('class', 'd3-tooltip').style('opacity', 0);

    // Cells
    sigs.forEach(s => {
      const mk = Array.isArray(s.marker) ? s.marker[0] : s.marker;
      const gr = Array.isArray(s.group) ? s.group[0] : s.group;
      const val = Number(s.mean_zscore || s.mean || 0);
      const sd = Number(s.sd_zscore || s.sd || 0);

      g.append('rect')
        .attr('x', xScale(mk)).attr('y', yScale(gr))
        .attr('width', xScale.bandwidth()).attr('height', yScale.bandwidth())
        .attr('fill', colorScale(val))
        .attr('rx', 4)
        .attr('stroke', '#e2e8f0').attr('stroke-width', 1)
        .style('cursor', 'pointer')
        .on('mouseover', (event) => {
          d3.select(event.target).attr('stroke', '#1a202c').attr('stroke-width', 2);
          tooltip.transition().duration(100).style('opacity', 1);
          tooltip.html(`<strong>${mk}</strong> in <strong>${gr}</strong><br>Mean z-score: ${val.toFixed(3)}${sd ? '<br>SD: ' + sd.toFixed(3) : ''}<br>${val > 0 ? '↑ Enriched' : val < 0 ? '↓ Depleted' : '—'}`);
        })
        .on('mousemove', (event) => {
          tooltip.style('left', (event.pageX + 12) + 'px').style('top', (event.pageY - 20) + 'px');
        })
        .on('mouseout', (event) => {
          d3.select(event.target).attr('stroke', '#e2e8f0').attr('stroke-width', 1);
          tooltip.transition().duration(200).style('opacity', 0);
        });

      // Value text
      const fontSize = cellW > 60 ? '14px' : '11px';
      g.append('text')
        .attr('x', xScale(mk) + xScale.bandwidth() / 2)
        .attr('y', yScale(gr) + yScale.bandwidth() / 2)
        .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
        .attr('font-size', fontSize).attr('font-weight', '700')
        .attr('fill', Math.abs(val) > maxAbs * 0.35 ? '#fff' : '#1a202c')
        .attr('pointer-events', 'none')
        .text(val.toFixed(2));

      // Direction arrow for strong signals
      if (Math.abs(val) > maxAbs * 0.5 && cellH > 40) {
        g.append('text')
          .attr('x', xScale(mk) + xScale.bandwidth() / 2)
          .attr('y', yScale(gr) + yScale.bandwidth() / 2 + 14)
          .attr('text-anchor', 'middle').attr('font-size', '10px')
          .attr('fill', Math.abs(val) > maxAbs * 0.35 ? 'rgba(255,255,255,0.7)' : '#94a3b8')
          .attr('pointer-events', 'none')
          .text(val > 0 ? '↑' : '↓');
      }
    });

    // X axis labels (markers) — rotated at top
    g.selectAll('.x-label').data(markers).join('text')
      .attr('class', 'x-label')
      .attr('x', m => xScale(m) + xScale.bandwidth() / 2)
      .attr('y', -12)
      .attr('text-anchor', 'start').attr('font-size', '12px').attr('font-weight', '600')
      .attr('fill', '#1a202c')
      .attr('transform', m => `rotate(-40, ${xScale(m) + xScale.bandwidth() / 2}, -12)`)
      .text(m => m);

    // Y axis labels (groups)
    g.selectAll('.y-label').data(groups).join('text')
      .attr('class', 'y-label')
      .attr('x', -10)
      .attr('y', gr => yScale(gr) + yScale.bandwidth() / 2)
      .attr('text-anchor', 'end').attr('dominant-baseline', 'middle')
      .attr('font-size', '13px').attr('font-weight', '600')
      .attr('fill', '#1a202c')
      .text(gr => gr);

    // Color legend bar — below heatmap, centered
    const legendW = Math.min(250, width);
    const legendH = 14;
    const legendG = g.append('g')
      .attr('transform', `translate(${(width - legendW) / 2}, ${height + 18})`);

    const legendScale = d3.scaleLinear().domain([-maxAbs, maxAbs]).range([0, legendW]);
    const legendAxis = d3.axisBottom(legendScale).ticks(5).tickFormat(d3.format('.1f'));

    // Gradient
    const defs = svg.append('defs');
    const gradId = 'sig-grad-' + Math.random().toString(36).slice(2, 6);
    const grad = defs.append('linearGradient').attr('id', gradId);
    [0, 0.25, 0.5, 0.75, 1].forEach(t => {
      const val = -maxAbs + t * 2 * maxAbs;
      grad.append('stop')
        .attr('offset', `${t * 100}%`)
        .attr('stop-color', colorScale(val));
    });

    legendG.append('rect')
      .attr('width', legendW).attr('height', legendH)
      .attr('fill', `url(#${gradId})`).attr('rx', 3);
    legendG.append('g')
      .attr('transform', `translate(0, ${legendH})`)
      .call(legendAxis)
      .selectAll('text').attr('font-size', '10px');

    // Legend labels
    legendG.append('text')
      .attr('x', 0).attr('y', -4)
      .attr('text-anchor', 'start').attr('font-size', '9px').attr('fill', '#2166ac')
      .text('← Depleted');
    legendG.append('text')
      .attr('x', legendW).attr('y', -4)
      .attr('text-anchor', 'end').attr('font-size', '9px').attr('fill', '#b2182b')
      .text('Enriched →');
  },

  // R25: fit diagnostics for every LMM row. The df tooltip always shows the
  // replicate-level design df (samples − groups) and the ICC, because a
  // reader wants them regardless of the flag; the Status column is never
  // empty — ⚠ when Satterthwaite df exceed the design df (the model is
  // drawing precision from cells), the exploratory label on the
  // cells-as-replicates lm path, a replicate-level tick otherwise.
  lmmDfTitle(r) {
    const parts = [];
    if (r.df_design != null && Number.isFinite(Number(r.df_design))) parts.push(`design df = ${Number(r.df_design)}`);
    if (r.n_samples != null) parts.push(`${r.n_samples} samples`);
    if (r.icc != null && Number.isFinite(Number(r.icc)))
      parts.push(`ICC = ${Number(r.icc).toPrecision(3)} (replicate var ${Number(r.re_var).toPrecision(3)}, residual var ${Number(r.resid_var).toPrecision(3)})`);
    if (r.singular === true) parts.push('singular fit: replicate variance estimated at zero');
    return parts.join(' · ');
  },
  lmmDfCell(r) {
    const df = r.df != null && Number.isFinite(Number(r.df)) ? Number(r.df).toFixed(2) : '—';
    return `<td title="${this.lmmDfTitle(r)}">${df}</td>`;
  },
  lmmStatusCell(r) {
    const isLm = r.test === 't (residual df)' || String(r.model_type || '').startsWith('lm');
    if (r.df_beyond_design === true)
      return `<td title="${r.df_note || ''}" style="color:#b45309;font-weight:700;text-align:center;white-space:nowrap;">⚠ df &gt; design</td>`;
    if (isLm)
      return `<td style="color:#92400e;font-size:10px;text-align:center;">exploratory (cells as replicates)</td>`;
    return `<td title="Satterthwaite df within the replicate-level design df" style="color:#16a34a;font-size:10px;text-align:center;white-space:nowrap;">replicate-level ✓</td>`;
  },
  lmmFlagFooter(rows) {
    const flagged = rows.filter(r => r.df_beyond_design === true);
    if (!flagged.length) return '';
    return `<div style="margin-top:6px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:11px;color:#92400e;">
      <strong>⚠ ${flagged.length} row${flagged.length > 1 ? 's' : ''}:</strong> ${flagged[0].df_note || ''}</div>`;
  },

  // Settings the Statistics tab results were computed with. Shown as a header
  // line on the table, and used to grey the table the moment any of them
  // changes, until Run is pressed again.
  statsRunSettings() {
    const stratify = document.getElementById('stats-stratify')?.value || 'None';
    const ref = this.getRefLevel();
    return {
      comparison: DataManager.getComparisonVar(),
      reference: ref || 'auto (first level)',
      stratification: stratify === 'None' ? 'none' : stratify,
      cellsAsReplicates: this.getCellsAsReplicates() ? 'yes (exploratory)' : 'no'
    };
  },
  statsRunHeader() {
    const s = this.statsRunSettings();
    return `<div class="stats-run-header" style="font-size:11px;color:#475569;margin:0 0 6px;padding:6px 10px;background:#f8fafc;border-radius:6px;">
      Run with: comparison = <strong>${s.comparison}</strong> (reference <strong>${s.reference}</strong>) ·
      stratification = <strong>${s.stratification}</strong> · cells as replicates = <strong>${s.cellsAsReplicates}</strong>
      · ${new Date().toLocaleTimeString()}</div>`;
  },
  markStatsStale() {
    ['stats-results', 'stats-detail'].forEach(id => {
      const el = document.getElementById(id);
      if (!el || !el.innerHTML.trim() || el.querySelector('.stats-stale-badge')) return;
      el.style.opacity = '0.45';
      el.insertAdjacentHTML('afterbegin',
        `<div class="stats-stale-badge" style="opacity:1;margin:0 0 6px;padding:6px 10px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:11px;color:#92400e;">
          Settings changed — these results were computed with the settings in their header. Press Run LMM / All Markers to refresh.</div>`);
    });
  },
  clearStatsStale(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.opacity = '';
    el.querySelectorAll('.stats-stale-badge').forEach(b => b.remove());
  },

  renderStatsTable(results) {
    const arr = ensureArray(results);
    if (!arr.length) return;
    const container = document.getElementById('stats-results');
    this.clearStatsStale('stats-results');
    const rows = arr.map(r => ({
      ...r,
      estimate: Number(r.estimate),
      'std.error': Number(r['std.error']),
      'p.value': Number(r['p.value']),
      omnibus_p: r.omnibus_p != null ? Number(r.omnibus_p) : null,
      cohens_d: r.cohens_d != null ? Number(r.cohens_d) : null,
      emd_normalized: r.emd_normalized != null ? Number(r.emd_normalized) : null,
      emd_interpretation: Array.isArray(r.emd_interpretation) ? r.emd_interpretation[0] : (r.emd_interpretation || null),
      ks_d: r.ks_d != null ? Number(r.ks_d) : null,
      n_cells: r.n_cells ? Number(r.n_cells) : null,
      n_reps: r.n_reps ? Number(r.n_reps) : null,
      marker: Array.isArray(r.marker) ? r.marker[0] : (r.marker || ''),
      subset: r.subset ? (Array.isArray(r.subset) ? r.subset[0] : r.subset) : 'All',
      contrast_level: Array.isArray(r.contrast_level) ? r.contrast_level[0] : (r.contrast_level || ''),
      ref_level: Array.isArray(r.ref_level) ? r.ref_level[0] : (r.ref_level || ''),
      model_type: Array.isArray(r.model_type) ? r.model_type[0] : (r.model_type || ''),
      significant: Array.isArray(r.significant) ? r.significant[0] : (r.significant || ''),
      direction: Array.isArray(r.direction) ? r.direction[0] : (r.direction || ''),
    }));

    container.innerHTML = `${this.statsRunHeader()}
      <table class="stats-table">
        <thead><tr>
          <th>Marker</th><th>Subset</th><th>Contrast</th>
          <th>β</th><th>SE</th><th title="Satterthwaite df; hover a value for the design df and ICC">df</th><th>p-value</th>
          <th title="Overall test that the comparison variable matters across ALL groups (per marker × subset)">Omnibus p</th>
          <th title="LMM β divided by the pooled within-group SD of cells: a standardized effect in arcsinh units, descriptive, no confidence interval (the forest plot's interval is on β)">d (β / cell-level pooled SD, arcsinh units)</th>
          <th>EMD/IQR</th><th title="Kolmogorov–Smirnov D between the two groups' cell distributions: a descriptive, cell-level statistic (exploratory); no p is reported for it">KS D (cell-level, exploratory)</th>
          <th>n cells</th><th>n reps</th>
          <th title="⚠ = Satterthwaite df exceed the replicate-level design df (samples − groups)">Status</th>
          <th>Significant</th><th>Direction</th><th>Model</th>
        </tr></thead>
        <tbody>
          ${rows.map(r => {
            const pSig = r['p.value'] < 0.05;
            const sigLabel = pSig ? '✓ Yes' : '✗ No';
            const sigClass = pSig ? 'sig' : 'ns';
            const dir = r.direction || (r.estimate > 0 ? 'higher in ' + r.contrast_level : r.estimate < 0 ? 'lower in ' + r.contrast_level : '—');
            const emdCell = (r.emd_normalized != null && !isNaN(r.emd_normalized))
              ? r.emd_normalized.toFixed(3) + (r.emd_interpretation ? ` <span style="font-size:9px;color:#94a3b8;">(${r.emd_interpretation})</span>` : '')
              : '-';
            const ksCell = (r.ks_d != null && !isNaN(r.ks_d)) ? r.ks_d.toFixed(3) : '-';
            return `
            <tr>
              <td><strong>${r.marker}</strong></td>
              <td>${r.subset}</td>
              <td>${r.contrast_level} vs ${r.ref_level}</td>
              <td>${!isNaN(r.estimate) ? r.estimate.toFixed(4) : '-'}</td>
              <td>${!isNaN(r['std.error']) ? r['std.error'].toFixed(4) : '-'}</td>
              ${this.lmmDfCell(r)}
              <td class="${sigClass}">${fmtP(r['p.value'])}</td>
              <td>${fmtP(r.omnibus_p)}</td>
              <td>${r.cohens_d != null && !isNaN(r.cohens_d) ? r.cohens_d.toFixed(3) : '-'}</td>
              <td>${emdCell}</td>
              <td>${ksCell}</td>
              <td>${r.n_cells ? r.n_cells.toLocaleString() : '-'}</td>
              <td>${r.n_reps ? r.n_reps : '-'}</td>
              ${this.lmmStatusCell(r)}
              <td class="${sigClass}" style="font-weight:600;">${sigLabel}</td>
              <td style="font-size:10px;">${dir}</td>
              <td style="font-size:10px;">${r.model_type}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>${this.lmmFlagFooter(rows)}`;
    this.addCSVExportButton('stats-results', 'epiflow-lmm-statistics.csv');
  },

  renderImportanceChart(containerId, importance) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    const imp = ensureArray(importance);
    if (!imp.length) return;

    const top = imp.slice(0, 20);
    const margin = { top: 20, right: 40, bottom: 40, left: 120 };
    const width = container.clientWidth - margin.left - margin.right;
    const height = top.length * 25;

    const svg = d3.select(`#${containerId}`)
      .append('svg')
      .attr('width', width + margin.left + margin.right)
      .attr('height', height + margin.top + margin.bottom);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Handle both RF (MeanDecreaseGini) and GBM (importance/Gain) formats
    const valKey = top[0].MeanDecreaseGini !== undefined ? 'MeanDecreaseGini' :
                   top[0].importance !== undefined ? 'importance' : 'Gain';
    const xScale = d3.scaleLinear().domain([0, d3.max(top, d => Number(d[valKey]))]).range([0, width]);
    const nameKey = top[0].feature !== undefined ? 'feature' : 'variable';
    const yScale = d3.scaleBand().domain(top.map(d => d[nameKey])).range([0, height]).padding(0.2);

    g.selectAll('.bar').data(top).join('rect')
      .attr('x', 0).attr('y', d => yScale(d[nameKey]))
      .attr('width', d => Math.max(0, xScale(Number(d[valKey]))))
      .attr('height', yScale.bandwidth())
      .attr('fill', '#0084b8').attr('fill-opacity', 0.7).attr('rx', 2);

    g.selectAll('.label').data(top).join('text')
      .attr('x', -6).attr('y', d => yScale(d[nameKey]) + yScale.bandwidth() / 2)
      .attr('text-anchor', 'end').attr('dominant-baseline', 'middle')
      .attr('font-size', '11px').text(d => d[nameKey]);

    g.append('g').attr('class', 'axis').attr('transform', `translate(0,${height})`).call(d3.axisBottom(xScale).ticks(5));
    g.append('text').attr('x', width / 2).attr('y', height + 35)
      .attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#64748b')
      .text('Importance');
  },

  // ===== PHASE 2: POSITIVITY / GMM =====

  async runPositivity() {
    this.showLoading('Fitting GMM model...');
    try {
      const marker = document.getElementById('pos-marker').value;
      const threshInput = document.getElementById('pos-threshold').value;
      const params = { marker, comparison_var: DataManager.getComparisonVar() };   // R34: groups are the comparison variable's levels
      if (threshInput) params.threshold = parseFloat(threshInput);

      const data = await EpiFlowAPI.runPositivity(params);
      if (data.error) throw new Error(data.error);

      // Put the reference group first in the legend, table, and plot.
      const refLevel = this.getRefLevel();
      data.ref_level = refLevel;
      const gname = o => Array.isArray(o.group) ? o.group[0] : o.group;
      const gsArr = ensureArray(data.group_stats);
      if (refLevel && gsArr.some(o => gname(o) === refLevel)) {
        data.group_stats = [
          ...gsArr.filter(o => gname(o) === refLevel),
          ...gsArr.filter(o => gname(o) !== refLevel)
        ];
      }

      PositivityPlot.render('positivity-chart', data);

      // Stats summary
      const stats = document.getElementById('positivity-stats');
      const groupStats = ensureArray(data.group_stats);
      let html = '<table class="stats-table" style="font-size:12px;max-width:600px;">';
      html += `<thead><tr><th>${groupingLabel(data.comparison_var || DataManager.getComparisonVar())}</th><th>n</th><th>Fraction Positive</th><th>Mean</th><th>Median</th></tr></thead><tbody>`;   // R34: header names the grouping column
      groupStats.forEach(gs => {
        const gr = Array.isArray(gs.group) ? gs.group[0] : String(gs.group || '');
        html += `<tr><td>${gr}</td><td>${Number(gs.n_total).toLocaleString()}</td>
          <td><strong>${(Number(gs.fraction_positive) * 100).toFixed(1)}%</strong> (${Number(gs.n_positive).toLocaleString()})</td>
          <td>${Number(gs.mean).toFixed(3)}</td><td>${Number(gs.median).toFixed(3)}</td></tr>`;
      });
      html += '</tbody></table>';

      // Distribution tests
      if (data.ks_test) {
        const t = data.ks_test;
        // Raw p fields, not Number(): fmtP renders a null p as "—" (R14)
        const kp = t.ks_p_value;
        const wp = t.wilcoxon_p_value;
        const fp = t.fisher_p_value;
        const cd = Number(t.cliffs_delta);
        const cdInterp = Math.abs(cd) < 0.147 ? 'negligible' : Math.abs(cd) < 0.33 ? 'small' : Math.abs(cd) < 0.474 ? 'medium' : 'large';
        const groups = ensureArray(t.groups);

        if (t.multi_group) {
          // ---- 3+ groups: omnibus ANOVA + Tukey HSD pairwise ----
          const rt = t.replicate_test;
          if (rt && rt.pairwise) {
            const op = rt.omnibus_p_value;
            const kp2 = rt.kruskal_p_value;
            const osig = isSig(op);
            html += `<div style="margin-top:12px;padding:12px;background:#ecfdf5;border:1px solid #86efac;border-radius:8px;font-size:12px;">
              <strong style="font-size:13px;color:#15803d;">🧪 Multi-group replicate-level test (${groups.length} groups)</strong><br>
              <span style="font-size:10px;color:#64748b;">${rt.note || 'Biological replicates are the unit of analysis.'}</span><br><br>
              <strong>Omnibus one-way ANOVA</strong>: F(${rt.omnibus_df1}, ${rt.omnibus_df2}) = ${Number(rt.omnibus_F).toFixed(2)},
              p = ${fmtP(op)}
              ${osig ? ' <span style="color:#16a34a">✓ significant</span>' : ' <span style="color:#94a3b8">ns</span>'}<br>
              <span style="font-size:11px;color:#64748b;">Kruskal-Wallis (nonparametric backup): p = ${fmtP(kp2)}</span>
            </div>`;
            html += `<div style="margin-top:8px;font-size:12px;">
              <strong>Tukey HSD pairwise (family-wise corrected)</strong>
              <table class="stats-table" style="font-size:11px;margin-top:4px;">
              <thead><tr><th>Comparison</th><th>Δ frac (pp)</th><th>95% CI</th><th>p.adj</th><th></th></tr></thead><tbody>`;
            ensureArray(rt.pairwise).forEach(p => {
              const sig = isSig(p.p_adj);
              html += `<tr>
                <td>${p.comparison}</td>
                <td>${(Number(p.diff_frac) * 100).toFixed(1)}</td>
                <td>${(Number(p.ci_lo) * 100).toFixed(1)} to ${(Number(p.ci_hi) * 100).toFixed(1)}</td>
                <td>${fmtP(p.p_adj)}</td>
                <td>${sig ? '<span style="color:#16a34a">✓</span>' : '<span style="color:#94a3b8">ns</span>'}</td>
              </tr>`;
            });
            html += '</tbody></table></div>';
          } else if (rt) {
            html += `<div style="margin-top:12px;padding:8px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;font-size:11px;color:#92400e;">
              <strong>⚠ Replicate-level test unavailable:</strong> ${rt.note || ''}
            </div>`;
          }
          html += `<div style="margin-top:8px;font-size:10px;color:#64748b;">3+ groups: cell-level KS/Wilcoxon p-values are intentionally omitted (pseudoreplication). Inference is replicate-level.</div>`;
        } else {

        // REPLICATE-LEVEL TEST (primary inference)
        if (t.replicate_test && t.replicate_test.p_value !== undefined) {
          const rt = t.replicate_test;
          const rp = rt.p_value;
          const rsig = isSig(rp);
          html += `<div style="margin-top:12px;padding:12px;background:#ecfdf5;border:1px solid #86efac;border-radius:8px;font-size:12px;">
            <strong style="font-size:13px;color:#15803d;">🧪 Replicate-Level Test (Primary) — ${groups[0]} vs ${groups[1]}</strong><br>
            <span style="font-size:10px;color:#64748b;">${rt.note || 'Biological replicates are the unit of analysis.'}</span><br><br>
            <strong>Fraction-positive t-test</strong>: p = ${fmtP(rp)}
            ${rsig ? ' <span style="color:#16a34a">✓ significant</span>' : ' <span style="color:#94a3b8">ns</span>'}<br>
            Mean fraction positive: ${groups[0]} = ${(Number(rt.mean_frac_g1) * 100).toFixed(1)}%,
            ${groups[1]} = ${(Number(rt.mean_frac_g2) * 100).toFixed(1)}%
            (Δ = ${(Number(rt.delta_frac) * 100).toFixed(1)} pp)<br>
            <span style="font-size:10px;color:#64748b;">n replicates: ${rt.n_reps_g1} vs ${rt.n_reps_g2}</span>
          </div>`;
        } else if (t.replicate_test && t.replicate_test.test === 'insufficient replicates') {
          html += `<div style="margin-top:12px;padding:8px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;font-size:11px;color:#92400e;">
            <strong>⚠ Replicate-level test unavailable:</strong> ${t.replicate_test.note}
          </div>`;
        }

        // Replicate-level mean intensity test
        if (t.replicate_mean_test) {
          const rmt = t.replicate_mean_test;
          html += `<div style="margin-top:4px;padding:6px 12px;background:#ecfdf5;border-radius:4px;font-size:11px;">
            <strong>Replicate mean intensity t-test</strong>: p = ${fmtP(rmt.p_value)}
            (mean: ${Number(rmt.mean_g1).toFixed(3)} vs ${Number(rmt.mean_g2).toFixed(3)})
          </div>`;
        }

        // CELL-LEVEL TESTS (exploratory)
        const emd = Number(t.emd);
        const emdSigned = Number(t.emd_signed);
        const emdNorm = Number(t.emd_normalized);
        const emdInterp = t.emd_interpretation || '—';
        const emdDir = !isNaN(emdSigned) && emdSigned !== 0
          ? (emdSigned > 0 ? `${groups[1]} shifted higher` : `${groups[0]} shifted higher`)
          : '';

        html += `<div style="margin-top:12px;padding:12px;background:#f8fafc;border-radius:8px;font-size:12px;">
          <strong style="font-size:13px;">Distribution comparison (${groups[0]} vs ${groups[1]})</strong>
          <span style="font-size:10px;color:#f59e0b;margin-left:8px;">cell-level — exploratory</span><br>
          ${t.cell_level_note ? '<span style="font-size:10px;color:#64748b;">' + t.cell_level_note + '</span><br>' : ''}
          <br>
          <div style="padding:8px 10px;background:#eef2ff;border-left:3px solid #6366f1;border-radius:4px;margin-bottom:8px;">
            <strong style="color:#4338ca;">Earth Mover's Distance (Wasserstein-1)</strong>
            <span style="font-size:10px;color:#64748b;margin-left:6px;">recommended for distribution shape</span><br>
            <strong>EMD</strong> = ${!isNaN(emd) ? emd.toFixed(4) : '—'}
            ${!isNaN(emdNorm) ? '· <strong>EMD/IQR</strong> = ' + emdNorm.toFixed(3) + ' <span style="color:#64748b;">(' + emdInterp + ')</span>' : ''}
            ${emdDir ? '<br><span style="font-size:10px;color:#64748b;">' + emdDir + '</span>' : ''}
          </div>
          <strong>Wilcoxon rank-sum</strong>: W = ${Number(t.wilcoxon_statistic).toFixed(0)},
          p = ${fmtP(wp)}<br>
          <strong>KS test</strong>: D = ${Number(t.ks_statistic).toFixed(4)},
          p = ${fmtP(kp)}
          <span style="font-size:10px;color:#64748b;">(misses pure shape changes — see EMD)</span><br>
          <strong>Fisher's exact</strong>: p = ${fmtP(fp)}<br>
          <strong>Cliff's delta</strong>: δ = ${!isNaN(cd) ? cd.toFixed(3) : '—'}
          <span style="color:#64748b;">(${cdInterp}${cd > 0 ? ', ' + groups[1] + ' higher' : cd < 0 ? ', ' + groups[0] + ' higher' : ''})</span><br>
          <strong>Δ fraction positive</strong>: ${(Number(t.delta_fraction) * 100).toFixed(1)} percentage points
        </div>`;
        }  // end else (2-group distribution tests)
      }

      // GMM info
      if (data.gmm && !data.gmm.error) {
        html += `<div style="margin-top:8px;font-size:11px;color:#64748b;">
          GMM method: ${data.gmm.method} ·
          Negative component: μ=${Number(data.gmm.mean_neg).toFixed(3)}, σ=${Number(data.gmm.sd_neg).toFixed(3)} ·
          Positive component: μ=${Number(data.gmm.mean_pos).toFixed(3)}, σ=${Number(data.gmm.sd_pos).toFixed(3)}
        </div>`;
      }

      stats.innerHTML = html;
      this.addCSVExportButton('positivity-stats', 'epiflow-positivity-analysis.csv');
    } catch (err) {
      document.getElementById('positivity-stats').innerHTML =
        `<p style="color:#dc2626;padding:12px;">Error: ${err.message}</p>`;
    } finally { this.hideLoading(); }
  },

  // ===== PHASE 2: PER-GROUP + DIFFERENTIAL CORRELATION =====

  async runCorrelationDiff() {
    this.showLoading('Computing per-group correlations and differential analysis...');
    try {
      const method = document.getElementById('corr-method').value;
      const inclPheno = document.getElementById('corr-include-pheno').checked;

      // R4: replicate-level test; grouped by the active comparison variable.
      const data = await EpiFlowAPI.runCorrelationDiff({
        method,
        include_phenotypic: inclPheno,
        group_by: DataManager.getComparisonVar()
      });
      if (data.error) throw new Error(data.error);

      // Show diff results section
      document.getElementById('corr-diff-results').style.display = 'block';

      const groups = ensureArray(data.groups);
      const markers = ensureArray(data.markers);

      // Per-group heatmaps
      const pgContainer = document.getElementById('corr-per-group-charts');
      pgContainer.innerHTML = '';
      const perGroup = ensureArray(data.per_group);

      perGroup.forEach(pg => {
        const gr = Array.isArray(pg.group) ? pg.group[0] : String(pg.group || '');
        const div = document.createElement('div');
        div.id = `corr-group-${gr.replace(/\W/g, '_')}`;
        pgContainer.appendChild(div);

        CorrelationPlot.render(div.id, {
          matrix: ensureArray(pg.matrix),
          markers: ensureArray(pg.markers),
          method: data.method
        }, {
          title: `${gr} (n=${Number(pg.n_cells).toLocaleString()})`,
          subtitle: `${data.method} correlation · ${data.group_by || DataManager.getComparisonVar()}-stratified${pg.n_replicates ? ' · ' + pg.n_replicates + ' replicates' : ''}`
        });
      });

      // One Δr heatmap per group pair (all pairs, one BH family per run)
      const diffContainer = document.getElementById('corr-diff-chart');
      diffContainer.innerHTML = '';
      const contrasts = ensureArray(data.contrasts);
      contrasts.forEach(c => {
        const div = document.createElement('div');
        div.id = `corr-diff-${String(c.group1).replace(/\W/g, '_')}-${String(c.group2).replace(/\W/g, '_')}`;
        diffContainer.appendChild(div);
        this.renderDiffCorrelationHeatmap(div.id, { ...c, markers, groups: [c.group1, c.group2] });
      });

      // Per-replicate r as points (the unit of the test)
      CorrelationPlot.renderReplicateDots('corr-rep-chart', data);

      // All pairs, effect size first, p secondary
      this.renderDiffCorrelationTable('corr-diff-table', data);

    } catch (err) {
      document.getElementById('corr-diff-results').style.display = 'block';
      document.getElementById('corr-per-group-charts').innerHTML =
        `<p style="color:#dc2626;padding:12px;">Error: ${err.message}</p>`;
    } finally { this.hideLoading(); }
  },

  renderDiffCorrelationHeatmap(containerId, data) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';

    const markers = ensureArray(data.markers);
    const diffMatrix = ensureArray(data.diff_matrix);
    const pMatrix = ensureArray(data.p_matrix);
    const groups = ensureArray(data.groups);
    // R4: per-pair rows carry the replicate-level test; the heatmap reads them for tooltips.
    const rows = ensureArray(data.differential);
    const rowFor = (a, b) => rows.find(r => (r.marker1 === a && r.marker2 === b) || (r.marker1 === b && r.marker2 === a));
    const fmtReps = v => ensureArray(v).map(x => Number(x).toFixed(3)).join(', ');

    const n = markers.length;
    const cellSize = Math.min(55, Math.max(30, 450 / n));
    const margin = { top: 50, right: 60, bottom: 110, left: 110 };
    const size = n * cellSize;

    const svg = d3.select(`#${containerId}`).append('svg')
      .attr('width', size + margin.left + margin.right)
      .attr('height', size + margin.top + margin.bottom);

    // Title
    svg.append('text').attr('class', 'chart-title')
      .attr('x', (size + margin.left + margin.right) / 2).attr('y', 18)
      .attr('text-anchor', 'middle')
      .text(`Differential Correlation (Δr: ${groups[1] || 'g2'} − ${groups[0] || 'g1'}, descriptive)`);
    svg.append('text')
      .attr('x', (size + margin.left + margin.right) / 2).attr('y', 34)
      .attr('text-anchor', 'middle').attr('font-size', '10px').attr('fill', '#64748b')
      .text(`Welch t on per-replicate Fisher z · * BH p < 0.05 · ${data.n_estimable ?? rows.length} of ${data.n_total ?? rows.length} pairs estimable`);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Find max absolute delta
    const allDelta = [];
    diffMatrix.forEach(row => {
      markers.forEach(col => {
        const v = Number(row[col]);
        if (!isNaN(v) && col !== 'marker') allDelta.push(Math.abs(v));
      });
    });
    const maxDelta = Math.max(d3.max(allDelta) || 0.5, 0.1);

    const colorScale = d3.scaleLinear()
      .domain([-maxDelta, 0, maxDelta])
      .range(['#2166ac', '#f7f7f7', '#b2182b']).clamp(true);

    const xScale = d3.scaleBand().domain(markers).range([0, size]).padding(0.05);
    const yScale = d3.scaleBand().domain(markers).range([0, size]).padding(0.05);

    const tooltip = d3.select('body').selectAll('.d3-tooltip').data([0])
      .join('div').attr('class', 'd3-tooltip').style('opacity', 0);

    diffMatrix.forEach(row => {
      const rowMk = row.marker;
      markers.forEach(colMk => {
        if (colMk === 'marker' || colMk === rowMk) return;
        const delta = Number(row[colMk]);
        if (isNaN(delta)) return;

        // Get p-value
        const pRow = pMatrix.find(r => r.marker === rowMk);
        const pVal = pRow ? Number(pRow[colMk]) : 1;
        const pair = rowFor(rowMk, colMk);
        const estimable = !pair || pair.estimable !== false;

        g.append('rect')
          .attr('x', xScale(colMk)).attr('y', yScale(rowMk))
          .attr('width', xScale.bandwidth()).attr('height', yScale.bandwidth())
          .attr('fill', estimable ? colorScale(delta) : '#e2e8f0')
          .attr('stroke', '#fff')
          .attr('stroke-width', 0.5)
          .attr('rx', 2)
          .on('mouseover', (event) => {
            tooltip.transition().duration(100).style('opacity', 1);
            if (!pair) {
              tooltip.html(`<strong>${rowMk}</strong> × <strong>${colMk}</strong><br>Δr = ${delta.toFixed(3)}`);
            } else if (!estimable) {
              tooltip.html(`<strong>${rowMk}</strong> × <strong>${colMk}</strong><br>not estimable: ${pair.reason || ''}`);
            } else {
              tooltip.html(`<strong>${rowMk}</strong> × <strong>${colMk}</strong><br>
                Δz = ${Number(pair.delta_z).toFixed(3)} [${Number(pair.delta_z_lo).toFixed(3)}, ${Number(pair.delta_z_hi).toFixed(3)}] (Welch t, df ${Number(pair.df).toFixed(2)})<br>
                Δr = ${delta.toFixed(3)} (descriptive)<br>
                p = ${fmtP(pair.p_value)} · BH p = ${fmtP(pair.p_adjusted)}<br>
                r per replicate — ${pair.group1}: ${fmtReps(pair.r_reps_group1)}<br>
                r per replicate — ${pair.group2}: ${fmtReps(pair.r_reps_group2)}`);
            }
          })
          .on('mousemove', (event) => {
            tooltip.style('left', (event.pageX + 12) + 'px').style('top', (event.pageY - 20) + 'px');
          })
          .on('mouseout', () => tooltip.style('opacity', 0));

        // Asterisk for significant
        if (estimable && pVal < 0.05 && cellSize >= 25) {
          g.append('text')
            .attr('x', xScale(colMk) + xScale.bandwidth() / 2)
            .attr('y', yScale(rowMk) + yScale.bandwidth() / 2 + 4)
            .attr('text-anchor', 'middle').attr('font-size', '12px').attr('font-weight', '700')
            .attr('fill', Math.abs(delta) > maxDelta * 0.5 ? '#fff' : '#1a202c')
            .text('*');
        }
      });
    });

    // Labels
    g.selectAll('.col-label').data(markers).join('text')
      .attr('class', 'col-label')
      .attr('x', d => xScale(d) + xScale.bandwidth() / 2).attr('y', size + 10)
      .attr('text-anchor', 'start')
      .attr('transform', d => `rotate(45, ${xScale(d) + xScale.bandwidth() / 2}, ${size + 10})`)
      .attr('font-size', '11px').attr('fill', '#1a202c').text(d => d);

    g.selectAll('.row-label').data(markers).join('text')
      .attr('class', 'row-label')
      .attr('x', -8).attr('y', d => yScale(d) + yScale.bandwidth() / 2)
      .attr('text-anchor', 'end').attr('dominant-baseline', 'middle')
      .attr('font-size', '11px').attr('fill', '#1a202c').text(d => d);

    // Color legend
    const legendG = svg.append('g')
      .attr('transform', `translate(${size + margin.left + 10}, ${margin.top})`);
    const lH = 120;
    for (let i = 0; i < 50; i++) {
      const val = maxDelta - (i / 49) * 2 * maxDelta;
      legendG.append('rect').attr('x', 0).attr('y', (i / 50) * lH)
        .attr('width', 14).attr('height', lH / 50 + 1)
        .attr('fill', colorScale(val));
    }
    legendG.append('text').attr('x', 18).attr('y', 8).attr('font-size', '9px').attr('fill', '#64748b')
      .text(`+${maxDelta.toFixed(2)}`);
    legendG.append('text').attr('x', 18).attr('y', lH / 2 + 4).attr('font-size', '9px').attr('fill', '#64748b')
      .text('0');
    legendG.append('text').attr('x', 18).attr('y', lH).attr('font-size', '9px').attr('fill', '#64748b')
      .text(`-${maxDelta.toFixed(2)}`);
  },

  // R4: every pair from every group contrast; the tested effect (Δz with its
  // Welch 95% CI) leads, Δr is descriptive, p is secondary. Rows that could
  // not be estimated are listed last with their reason, never dropped.
  renderDiffCorrelationTable(containerId, data) {
    const container = document.getElementById(containerId);
    const contrasts = ensureArray(data.contrasts);
    const rows = contrasts.flatMap(c => ensureArray(c.differential))
      .map(d => ({ ...d, estimable: d.estimable !== false, delta_z: Number(d.delta_z), p_adjusted: Number(d.p_adjusted) }))
      .sort((a, b) => (b.estimable - a.estimable) || (Math.abs(b.delta_z) - Math.abs(a.delta_z)));

    if (rows.length === 0) {
      container.innerHTML = '<p style="font-size:12px;color:#94a3b8;padding:8px;">No marker pairs to compare.</p>';
      return;
    }
    const fmtReps = v => ensureArray(v).map(x => Number(x).toFixed(3)).join(', ');
    const sigMark = v => isSig(v)
      ? '<span style="color:#16a34a">✓</span>' : '<span style="color:#94a3b8">ns</span>';

    let html = `<table class="stats-table" style="font-size:12px;">
      <thead><tr><th>Marker 1</th><th>Marker 2</th><th>Groups (g1 → g2)</th>
        <th title="tanh of the mean per-replicate Fisher z">r g1</th><th title="tanh of the mean per-replicate Fisher z">r g2</th>
        <th title="Tested effect: difference of mean Fisher z (g2 − g1), Welch 95% CI across replicates">Δz [95% CI]</th>
        <th title="Descriptive: tanh(mean z g2) − tanh(mean z g1); no interval">Δr</th>
        <th>t</th><th title="Welch–Satterthwaite df">df</th><th>p</th><th>p.adj (BH)</th><th>sig</th><th>n reps</th><th>Status</th>
      </tr></thead><tbody>`;

    rows.forEach(d => {
      const nReps = ensureArray(d.n_reps);
      const grp = `${d.group1} → ${d.group2}`;
      if (!d.estimable) {
        html += `<tr style="color:#94a3b8;">
          <td>${d.marker1}</td><td>${d.marker2}</td><td>${grp}</td>
          <td title="${fmtReps(d.r_reps_group1)}">—</td><td title="${fmtReps(d.r_reps_group2)}">—</td>
          <td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>
          <td>${nReps.join(' vs ')}</td>
          <td style="font-size:11px;color:#b45309;">not estimable: ${d.reason || ''}</td>
        </tr>`;
        return;
      }
      const dr = Number(d.delta_r);
      html += `<tr>
        <td>${d.marker1}</td><td>${d.marker2}</td><td>${grp}</td>
        <td title="per replicate: ${fmtReps(d.r_reps_group1)}">${Number(d.r_group1).toFixed(3)}</td>
        <td title="per replicate: ${fmtReps(d.r_reps_group2)}">${Number(d.r_group2).toFixed(3)}</td>
        <td style="font-weight:600;">${d.delta_z > 0 ? '+' : ''}${d.delta_z.toFixed(3)} [${Number(d.delta_z_lo).toFixed(3)}, ${Number(d.delta_z_hi).toFixed(3)}]</td>
        <td style="color:${dr > 0 ? '#b2182b' : '#2166ac'}">${dr > 0 ? '+' : ''}${dr.toFixed(3)}</td>
        <td>${Number(d.t_statistic).toFixed(2)}</td>
        <td>${Number(d.df).toFixed(2)}</td>
        <td>${fmtP(d.p_value)}</td>
        <td>${fmtP(d.p_adjusted)}</td>
        <td>${sigMark(d.p_adjusted)}</td>
        <td>${nReps.join(' vs ')}</td>
        <td style="font-size:11px;color:#15803d;">replicate-level ✓</td>
      </tr>`;
    });
    html += '</tbody></table>';
    const nEst = rows.filter(r => r.estimable).length;
    const nSig = rows.filter(r => r.estimable && isSig(r.p_adjusted)).length;
    html += `<p style="font-size:11px;color:#94a3b8;margin-top:4px;">${nSig} of ${nEst} estimable pairs at BH p &lt; 0.05 (${rows.length} rows over ${contrasts.length} group pair${contrasts.length === 1 ? '' : 's'}, one BH family) · Welch t on per-replicate Fisher z · interval on the z scale; Δr descriptive.</p>`;
    container.innerHTML = html;
    this.addCSVExportButton(containerId, 'epiflow-differential-correlation.csv');
  },

  // ===== PHASE 2: QUADRANT GATING =====

  // `overrides` lets a threshold drop re-gate the same markers at the new
  // thresholds (R1: stats recompute server-side on all cells, never in JS).
  async runGating(overrides = {}) {
    this.showLoading('Computing quadrant gating...');
    try {
      const markerX = document.getElementById('gate-marker-x').value;
      const markerY = document.getElementById('gate-marker-y').value;
      const filterIdentity = document.getElementById('gate-filter-identity')?.value || 'All';
      const filterCycle = document.getElementById('gate-filter-cycle')?.value || 'All';

      if (markerX === markerY) throw new Error('Please select two different markers');

      const params = { marker_x: markerX, marker_y: markerY, comparison_var: DataManager.getComparisonVar() };   // R34: quadrant counts per level of the comparison variable
      // F3: colour dimension (independent of the statistics dimension above).
      const colorBy = document.getElementById('gate-color')?.value;
      if (colorBy === '__cluster_run__' && !this._clusterData) {
        throw new Error('Colour by cluster run: run Clustering first (the plot can then be coloured by the run before you name or apply it).');
      }
      if (colorBy) params.color_by = colorBy;
      if (filterIdentity !== 'All') params.filter_identity = filterIdentity;
      if (filterCycle !== 'All') params.filter_cycle = filterCycle;
      Object.assign(params, overrides);

      const data = await EpiFlowAPI.runGating(params);
      if (data.error) throw new Error(data.error);

      this._gatingData = data; // Store for label application

      // Show labels panel
      document.getElementById('gate-labels-panel').style.display = 'block';
      // Reset detail panel
      document.getElementById('gate-detail-panel').style.display = 'none';

      // Keep the density layer in sync with the checkbox (covers browser
      // restoring a checked box on reload without firing a change event).
      const densityOn = document.getElementById('gate-show-density')?.checked || false;
      GatingPlot._showDensity = densityOn;

      GatingPlot.render('gating-chart', data, {
        onQuadrantClick: (quadrant, threshX, threshY) => {
          this.loadQuadrantDetail(data.marker_x, data.marker_y, threshX, threshY, quadrant);
        },
        // Fired on drop after a threshold drag: recompute on all cells at the
        // new thresholds, keeping the markers this plot was drawn with.
        onThresholdCommit: (threshX, threshY) => this.runGating({
          marker_x: data.marker_x, marker_y: data.marker_y,
          threshold_x: threshX, threshold_y: threshY
        })
      });
      // CSV export for gating stats (rendered by GatingPlot)
      setTimeout(() => this.addCSVExportButton('gating-stats', 'epiflow-gating-stats.csv'), 200);
    } catch (err) {
      document.getElementById('gating-stats').innerHTML =
        `<p style="color:#dc2626;padding:12px;">Error: ${err.message}</p>`;
    } finally { this.hideLoading(); }
  },

  async loadQuadrantDetail(markerX, markerY, threshX, threshY, quadrant) {
    const panel = document.getElementById('gate-detail-panel');
    const titleEl = document.getElementById('gate-detail-title');
    const densEl = document.getElementById('gate-detail-densities');
    const cycleEl = document.getElementById('gate-detail-cycle');

    if (!quadrant) {
      panel.style.display = 'none';
      return;
    }

    panel.style.display = 'block';
    const qLabels = { Q1: `${markerX}+ / ${markerY}+`, Q2: `${markerX}− / ${markerY}+`,
                      Q3: `${markerX}− / ${markerY}−`, Q4: `${markerX}+ / ${markerY}−` };
    titleEl.innerHTML = `<i class="fas fa-search"></i> ${quadrant} — ${qLabels[quadrant]}`;
    densEl.innerHTML = '<p style="color:#94a3b8;font-size:11px;">Loading...</p>';

    try {
      const data = await EpiFlowAPI.runGatingDetail({
        marker_x: markerX, marker_y: markerY,
        threshold_x: threshX, threshold_y: threshY,
        quadrant, comparison_var: DataManager.getComparisonVar()   // R34
      });
      if (data.error) { densEl.innerHTML = `<p style="color:#dc2626;font-size:11px;">${data.error}</p>`; return; }

      const groups = ensureArray(data.groups);
      const palette = DataManager.serverPalette?.[data.comparison_var || DataManager.getComparisonVar()] || {};   // R34
      const defaultColors = OKABE_ITO;   // L10: Okabe-Ito default (palettes.js)
      const colorScale = d3.scaleOrdinal()
        .domain(groups)
        .range(groups.map((gr, i) => palette[gr] || defaultColors[i % defaultColors.length]));

      // H3-PTM mini-densities
      densEl.innerHTML = `<p style="font-size:11px;font-weight:600;margin:0 0 2px;">H3-PTM Profiles (n=${Number(data.n_cells).toLocaleString()})</p>` +
        `<p style="font-size:9px;color:#94a3b8;margin:0 0 6px;">arcsinh intensity (x-axis scaled per mark)</p>`;
      const densities = ensureArray(data.h3_densities);
      const markers = ensureArray(data.markers);

      markers.forEach(mk => {
        const mkDens = densities.filter(d => (Array.isArray(d.marker) ? d.marker[0] : String(d.marker)) === mk);
        if (!mkDens.length) return;

        const div = document.createElement('div');
        div.style.marginBottom = '6px';
        densEl.appendChild(div);

        const w = 300, h = 64, margin = { top: 12, right: 8, bottom: 18, left: 8 };
        const pw = w - margin.left - margin.right;
        const ph = h - margin.top - margin.bottom;

        const svg = d3.select(div).append('svg').attr('width', w).attr('height', h);
        const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

        svg.append('text').attr('x', 4).attr('y', 10)
          .attr('font-size', '9px').attr('font-weight', '600').attr('fill', '#475569').text(mk);

        const allX = mkDens.flatMap(d => ensureArray(d.density_x).map(Number));
        const allY = mkDens.flatMap(d => ensureArray(d.density_y).map(Number));
        const xS = d3.scaleLinear().domain(d3.extent(allX)).range([0, pw]);
        const yS = d3.scaleLinear().domain([0, d3.max(allY) * 1.1]).range([ph, 0]);

        mkDens.forEach(d => {
          const gr = Array.isArray(d.group) ? d.group[0] : String(d.group);
          const dx = ensureArray(d.density_x).map(Number);
          const dy = ensureArray(d.density_y).map(Number);
          const line = d3.line().x((_, i) => xS(dx[i])).y((_, i) => yS(dy[i])).curve(d3.curveBasis);
          const area = d3.area().x((_, i) => xS(dx[i])).y0(ph).y1((_, i) => yS(dy[i])).curve(d3.curveBasis);
          g.append('path').datum(dx).attr('d', area).attr('fill', colorScale(gr)).attr('fill-opacity', 0.15);
          g.append('path').datum(dx).attr('d', line).attr('fill', 'none').attr('stroke', colorScale(gr)).attr('stroke-width', 1.5);
        });

        // x-axis with units so the intensity scale is explicit (was previously unlabeled)
        const xAxis = g.append('g').attr('transform', `translate(0,${ph})`)
          .call(d3.axisBottom(xS).ticks(3).tickSizeOuter(0));
        xAxis.selectAll('text').attr('font-size', '7px').attr('fill', '#94a3b8');
        xAxis.selectAll('line, path').attr('stroke', '#cbd5e1');
      });

      // Legend
      const legDiv = document.createElement('div');
      legDiv.style.cssText = 'font-size:10px;margin-top:4px;';
      legDiv.innerHTML = groups.map(gr =>
        `<span style="margin-right:8px;"><span style="display:inline-block;width:8px;height:8px;background:${colorScale(gr)};border-radius:2px;margin-right:3px;"></span>${gr}</span>`
      ).join('');
      densEl.appendChild(legDiv);

      // Cell cycle distribution
      cycleEl.innerHTML = '';
      const cycleDist = data.cycle_distribution;
      if (cycleDist && cycleDist.length) {
        const cd = ensureArray(cycleDist);
        let html = '<p style="font-size:11px;font-weight:600;margin:0 0 4px;">Cell Cycle Distribution</p>';
        html += '<table style="font-size:10px;width:100%;border-collapse:collapse;">';
        const phases = [...new Set(cd.map(d => d.cell_cycle))].sort();
        html += '<thead><tr><th></th>' + groups.map(gr => `<th style="padding:2px 4px;">${gr}</th>`).join('') + '</tr></thead><tbody>';
        phases.forEach(ph => {
          html += `<tr><td style="padding:2px 4px;font-weight:600;">${ph}</td>`;
          groups.forEach(gr => {
            const entry = cd.find(d => d.group === gr && d.cell_cycle === ph);
            html += `<td style="padding:2px 4px;text-align:center;">${entry ? entry.pct + '%' : '—'} <span style="color:#94a3b8;">(${entry ? entry.n : 0})</span></td>`;
          });
          html += '</tr>';
        });
        html += '</tbody></table>';
        cycleEl.innerHTML = html;
      }
    } catch (err) {
      densEl.innerHTML = `<p style="color:#dc2626;font-size:11px;">Error: ${err.message}</p>`;
    }
  },

  // ===== EXPORTS =====

  bindExports() {
    const bindExportPair = (svgBtnId, pngBtnId, chartId, name) => {
      const svgBtn = document.getElementById(svgBtnId);
      const pngBtn = document.getElementById(pngBtnId);
      if (svgBtn) svgBtn.addEventListener('click', () => ExportUtils.downloadSVG(chartId, name));
      if (pngBtn) pngBtn.addEventListener('click', () => ExportUtils.downloadPNG(chartId, name));
    };
    bindExportPair('ridge-export-svg', 'ridge-export-png', 'ridge-chart', 'epiflow-ridge');
    bindExportPair('violin-export-svg', 'violin-export-png', 'violin-chart', 'epiflow-violin');
    bindExportPair('heatmap-export-svg', 'heatmap-export-png', 'heatmap-chart', 'epiflow-heatmap');
    bindExportPair('stainingqc-export-svg', 'stainingqc-export-png', 'stainingqc-chart', 'epiflow-staining-qc');   // N1
    bindExportPair('pca-export-svg', 'pca-export-png', 'pca-chart-main', 'epiflow-pca');
    // UMAP exports target whichever view is showing: when "split by genotype"
    // is on, export every panel as a single side-by-side comparison figure.
    const umapExportTarget = () => {
      const split = document.getElementById('umap-split');
      return (split && split.checked) ? 'umap-split-grid' : 'umap-chart-main';
    };
    const umapSvgBtn = document.getElementById('umap-export-svg');
    const umapPngBtn = document.getElementById('umap-export-png');
    if (umapSvgBtn) umapSvgBtn.addEventListener('click',
      () => ExportUtils.downloadCombinedSVG(umapExportTarget(), 'epiflow-umap'));
    if (umapPngBtn) umapPngBtn.addEventListener('click',
      () => ExportUtils.downloadCombinedPNG(umapExportTarget(), 'epiflow-umap'));
    bindExportPair('cluster-export-svg', 'cluster-export-png', 'cluster-scatter-chart', 'epiflow-clustering');
    bindExportPair('volcano-export-svg', 'volcano-export-png', 'volcano-chart', 'epiflow-volcano');
    bindExportPair('forest-export-svg', 'forest-export-png', 'forest-chart', 'epiflow-forest');
    bindExportPair('marker-heatmap-export-svg', 'marker-heatmap-export-png', 'marker-heatmap-chart', 'epiflow-marker-heatmap');
    bindExportPair('cellcycle-export-svg', 'cellcycle-export-png', 'cellcycle-chart', 'epiflow-cellcycle');
    bindExportPair('correlation-export-svg', 'correlation-export-png', 'correlation-chart', 'epiflow-correlation');
    bindExportPair('positivity-export-svg', 'positivity-export-png', 'positivity-chart', 'epiflow-positivity');
    bindExportPair('gating-export-svg', 'gating-export-png', 'gating-chart', 'epiflow-gating');

    // Overview individual chart exports (SVG only — compact buttons)
    const bindSvgOnly = (btnId, chartId, name) => {
      const btn = document.getElementById(btnId);
      if (btn) btn.addEventListener('click', () => ExportUtils.downloadSVG(chartId, name));
    };
    bindSvgOnly('ov-cond-export-svg', 'overview-condition-chart', 'epiflow-overview-condition');
    bindSvgOnly('ov-rep-export-svg', 'overview-replicate-chart', 'epiflow-overview-replicate');
    bindSvgOnly('ov-identity-export-svg', 'overview-identity-chart', 'epiflow-overview-identity');
    bindSvgOnly('ov-cycle-export-svg', 'overview-cycle-chart', 'epiflow-overview-cellcycle');
    bindSvgOnly('ov-repcond-export-svg', 'overview-replicate-cond-chart', 'epiflow-overview-rep-by-cond');
    bindSvgOnly('ov-condcycle-export-svg', 'overview-cond-cycle-chart', 'epiflow-overview-cond-cycle');
    bindSvgOnly('ov-markerdist-export-svg', 'overview-marker-dist', 'epiflow-overview-marker-dist');
    bindSvgOnly('ov-markercond-export-svg', 'overview-marker-dist-cond', 'epiflow-overview-marker-by-cond');

    // Overview "All SVGs" button
    const ovAllBtn = document.getElementById('overview-export-all-svg');
    if (ovAllBtn) {
      ovAllBtn.addEventListener('click', () => {
        const chartIds = [
          ['overview-condition-chart', 'epiflow-overview-condition'],
          ['overview-replicate-chart', 'epiflow-overview-replicate'],
          ['overview-identity-chart', 'epiflow-overview-identity'],
          ['overview-cycle-chart', 'epiflow-overview-cellcycle'],
          ['overview-replicate-cond-chart', 'epiflow-overview-rep-by-cond'],
          ['overview-cond-cycle-chart', 'epiflow-overview-cond-cycle'],
          ['overview-marker-dist', 'epiflow-overview-marker-dist'],
          ['overview-marker-dist-cond', 'epiflow-overview-marker-by-cond']
        ];
        let exported = 0;
        chartIds.forEach(([id, name]) => {
          const el = document.getElementById(id);
          if (el && el.querySelector('svg')) {
            setTimeout(() => ExportUtils.downloadSVG(id, name), exported * 300);
            exported++;
          }
        });
        if (exported === 0) alert('No overview charts to export. Click Refresh first.');
      });
    }

    // ML sub-panel exports
    bindSvgOnly('rf-imp-export-svg', 'ml-rf-importance', 'epiflow-rf-importance');
    bindSvgOnly('gbm-imp-export-svg', 'ml-gbm-importance', 'epiflow-gbm-importance');
    bindSvgOnly('sig-export-svg', 'ml-signatures-chart', 'epiflow-signatures');
    bindSvgOnly('diag-export-svg', 'diag-strat-chart', 'epiflow-diagnostic');

    // Per-group and diff correlation exports
    const corrPgBtn = document.getElementById('corr-pg-export-svg');
    if (corrPgBtn) {
      corrPgBtn.addEventListener('click', () => {
        const container = document.getElementById('corr-per-group-charts');
        if (!container) return;
        container.querySelectorAll('svg').forEach((svg, i) => {
          const cloned = svg.cloneNode(true);
          cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          const blob = new Blob([new XMLSerializer().serializeToString(cloned)], { type: 'image/svg+xml' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.download = `epiflow-correlation-group-${i + 1}.svg`;
          a.href = url; a.click(); URL.revokeObjectURL(url);
        });
      });
    }
    // R4: one Δr heatmap per group pair lives in corr-diff-chart; export each.
    const corrDiffBtn = document.getElementById('corr-diff-export-svg');
    if (corrDiffBtn) {
      corrDiffBtn.addEventListener('click', () => {
        const container = document.getElementById('corr-diff-chart');
        if (!container) return;
        container.querySelectorAll('svg').forEach((svg, i) => {
          const cloned = svg.cloneNode(true);
          cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          const blob = new Blob([new XMLSerializer().serializeToString(cloned)], { type: 'image/svg+xml' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.download = `epiflow-differential-correlation-${i + 1}.svg`;
          a.href = url; a.click(); URL.revokeObjectURL(url);
        });
      });
    }
    const corrRepBtn = document.getElementById('corr-rep-export-svg');
    if (corrRepBtn) {
      corrRepBtn.addEventListener('click', () => {
        ExportUtils.downloadSVG('corr-rep-chart', 'epiflow-correlation-per-replicate');
      });
    }

    // ML "Download All Plots" — collects all SVGs in ML panel
    const mlExportAll = document.getElementById('ml-export-all');
    if (mlExportAll) {
      mlExportAll.addEventListener('click', () => {
        const mlPanel = document.getElementById('panel-ml');
        if (!mlPanel) return;
        const svgs = mlPanel.querySelectorAll('svg');
        if (svgs.length === 0) { alert('No ML plots to export. Run analyses first.'); return; }

        const chartIds = [
          'rf-importance-chart', 'rf-confusion-chart',
          'gbm-importance-chart', 'gbm-roc-chart',
          'signatures-chart',
          'diag-manova', 'diag-lda', 'diag-consistency',
          'diag-strat-chart', 'diag-kmeans'
        ];
        const names = [
          'rf-importance', 'rf-confusion',
          'gbm-importance', 'gbm-roc',
          'signatures-heatmap',
          'diagnostic-manova', 'diagnostic-lda', 'diagnostic-consistency',
          'diagnostic-stratified', 'diagnostic-kmeans'
        ];

        let exported = 0;
        svgs.forEach((svg, i) => {
          const cloned = svg.cloneNode(true);
          cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          const blob = new Blob([new XMLSerializer().serializeToString(cloned)], { type: 'image/svg+xml' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          const name = i < names.length ? names[i] : `ml-plot-${i + 1}`;
          a.download = `epiflow-${name}.svg`;
          a.href = url;
          a.click();
          URL.revokeObjectURL(url);
          exported++;
        });
        if (exported > 0) {
          // Brief confirmation
          mlExportAll.innerHTML = `<i class="fas fa-check"></i> Downloaded ${exported} SVGs`;
          setTimeout(() => { mlExportAll.innerHTML = '<i class="fas fa-file-archive"></i> Download All Plots'; }, 2000);
        }
      });
    }
  },

  // ===== REPORT GENERATOR =====

  generateReport() {
    const btn = document.getElementById('generate-report-btn');
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating...';
    btn.disabled = true;

    // Use setTimeout to let UI update
    setTimeout(() => {
      try {
        const report = this._buildReport();
        const blob = new Blob([report], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const timestamp = new Date().toISOString().slice(0, 10);
        a.download = `EpiFlow_Report_${timestamp}.html`;
        a.href = url;
        a.click();
        URL.revokeObjectURL(url);
        btn.innerHTML = '<i class="fas fa-check"></i> Downloaded!';
        setTimeout(() => { btn.innerHTML = '<i class="fas fa-file-download"></i> Generate HTML Report'; btn.disabled = false; }, 2000);
      } catch (err) {
        console.error('Report generation failed:', err);
        btn.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Failed';
        setTimeout(() => { btn.innerHTML = '<i class="fas fa-file-download"></i> Generate HTML Report'; btn.disabled = false; }, 2000);
      }
    }, 50);
  },

  // F4: the report's "Import provenance" section, from the data contract the
  // Import tab stamped on the .rds (scale, cofactors and rules, DNA cofactors,
  // source, workflow, importer, date, instrument, panel, sample sheet, gating
  // thresholds and rules, QC). A legacy file gets one sentence.
  _provenanceSection(dc) {
    const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (!dc || dc.legacy) {
      return `<div class="report-section"><h2>Import provenance</h2><p>No provenance recorded (file predates the Import tab); the arcsinh cofactor is unknown.</p></div>`;
    }
    const row = (k, v) => `<tr><td><strong>${k}</strong></td><td>${esc(v)}</td></tr>`;
    const cof = dc.cofactors && typeof dc.cofactors === 'object' ? Object.entries(dc.cofactors).map(([ch, v]) => `${ch}: ${v} (${(dc.cofactor_rule || {})[ch] || '—'})`).join('; ') : '—';
    const g = dc.cell_cycle_gating || null;
    let html = `<div class="report-section"><h2>Import provenance</h2><table class="meta-table">` +
      row('Value scale', dc.value_scale) + row('Source', `${dc.source || '—'}${dc.source_scale ? ` (${dc.source_scale} export)` : ''}${dc.omiq_workflow_id ? ` · OmiQ workflow ${dc.omiq_workflow_id}` : ''}`) +
      row('Importer', `EpiFlow D3 ${dc.importer_version || '—'} · ${dc.import_date || '—'}`) + row('Instrument / panel', `${dc.instrument || '—'} / ${dc.panel || '—'}`) +
      row('Cofactors (rule)', cof) + row('Normalizer channel', ensureArray(dc.normalizer_channel).length ? `${ensureArray(dc.normalizer_channel).join(', ')} (a per-cell column with its own cofactor; not among the marks or the phenotypic markers; no mark is normalized to it)` : 'none') + row('DNA cofactor / gating cofactor', `${dc.dna_cofactor ?? '—'} / ${dc.dna_gating_cofactor ?? '—'}`) +
      row('Cells', `${dc.n_cells_source ?? '—'} in the file${dc.n_cells_kept && dc.n_cells_source && Number(dc.n_cells_kept) < Number(dc.n_cells_source) ? `, thinned to ${dc.n_cells_kept} at upload (seed ${dc.ingest_seed})` : ''}`);
    if (g) {
      const g2 = Array.isArray(g.g2_threshold) ? g.g2_threshold.map((v, i) => `${Number(v).toFixed(3)} (${ensureArray(g.g2_rule)[i] || ''})`).join('; ') : `${Number(g.g2_threshold).toFixed(3)} (${g.g2_rule})`;
      html += row('Cell-cycle gating', `${g.alignment || ''}; G2/M at +${g2} on the aligned scale, scope ${g.threshold_scope || 'global'}; phH3 ${Number.isFinite(Number(g.ph3_threshold)) ? `${Number(g.ph3_threshold).toFixed(2)} (${g.ph3_rule})` : 'none'}; S phase ${g.s_phase ? `on (${g.s_rule}, ${g.s_fraction})` : 'off'}; G2 peak resolved in ${g.g2_resolved_n ?? '?'} of ${g.n_samples ?? '?'} samples${g.g2_resolved === false ? ' — G2/M by the ln 2 rule, fractions approximate' : ''}`);
    }
    html += '</table>';
    const sheet = ensureArray(dc.sample_sheet);
    if (sheet.length) {
      const cols = Object.keys(sheet[0]);
      html += `<table class="meta-table"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>` + sheet.map(r => `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
    }
    const qc = g ? ensureArray(g.qc) : [];
    if (qc.length) {
      const cols = ['sample', 'n_cells', 'g1_mode', 'g1_peak_cv_pct', 'g1_peak_cv_flag', 'g2_g1_spacing', 'spacing_flag', 'g1_mode_cv_pct', 'g1_cv_flag', 'ki67_flag'].filter(c => c in qc[0]);
      html += `<table class="meta-table"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
        qc.map(r => `<tr>${cols.map(c => `<td>${typeof r[c] === 'number' ? Number(r[c]).toFixed(3) : esc(r[c])}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
    }
    return html + '</div>';
  },

  _buildReport() {
    const sections = [];
    const timestamp = new Date().toLocaleString();

    // --- Metadata ---
    const meta = DataManager.metadata || {};
    const filterSummary = document.getElementById('filter-summary')?.innerHTML || '';
    sections.push(`
      <div class="report-section">
        <h2>Dataset Summary</h2>
        <table class="meta-table">
          <tr><td><strong>File</strong></td><td>${meta.filename || 'Unknown'}</td></tr>
          <tr><td><strong>Total cells</strong></td><td>${(meta.n_cells || 0).toLocaleString()}</td></tr>
          <tr><td><strong>Groups</strong></td><td>${(meta.genotype_levels || []).join(', ')}</td></tr>
          <tr><td><strong>Identities</strong></td><td>${(meta.identities || []).join(', ')}</td></tr>
          <tr><td><strong>H3-PTM markers</strong></td><td>${(meta.h3_markers || []).join(', ')}</td></tr>
          <tr><td><strong>Phenotypic markers</strong></td><td>${(meta.phenotypic_markers || []).join(', ')}</td></tr>
          <tr><td><strong>Replicates</strong></td><td>${(meta.replicates || []).join(', ')}</td></tr>
          <tr><td><strong>Report generated</strong></td><td>${timestamp}</td></tr>
        </table>
        ${filterSummary ? '<div class="filter-note"><strong>Active filters:</strong> ' + filterSummary.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() + '</div>' : ''}
      </div>
    `);

    // --- Import provenance (F4): from the attributes stamped on the file ---
    sections.push(this._provenanceSection(meta.data_contract));

    // --- Collect charts and stats from each panel ---
    const panels = [
      { id: 'panel-overview', title: 'Data Overview', charts: [
        'overview-condition-chart', 'overview-replicate-chart',
        'overview-identity-chart', 'overview-cycle-chart',
        'overview-replicate-cond-chart', 'overview-cond-cycle-chart',
        'overview-marker-dist', 'overview-marker-dist-cond'
      ], stats: ['overview-table'] },
      { id: 'panel-ridge', title: 'Ridge Plots', charts: ['ridge-chart'] },
      { id: 'panel-violin', title: 'Violin Plots', charts: ['violin-chart'], stats: ['violin-stats'] },
      { id: 'panel-statistics', title: 'Statistical Analysis (LMM)', charts: ['forest-chart', 'volcano-chart', 'marker-heatmap-chart'], stats: ['stats-results', 'stats-caution-notes'] },
      { id: 'panel-cellcycle', title: 'Cell Cycle', charts: ['cellcycle-chart'], stats: ['cellcycle-stats'] },
      { id: 'panel-correlation', title: 'Correlation', charts: ['correlation-chart', 'corr-diff-chart', 'corr-rep-chart'], stats: ['corr-diff-table'] },
      { id: 'panel-positivity', title: 'Positivity Analysis', charts: ['positivity-chart'], stats: ['positivity-stats'] },
      { id: 'panel-gating', title: 'Quadrant Gating', charts: ['gating-chart'], stats: ['gating-stats'] },
      { id: 'panel-pca', title: 'PCA', charts: ['pca-chart-main'] },
      { id: 'panel-umap', title: 'UMAP', charts: ['umap-chart-main'] },
      { id: 'panel-clustering', title: 'Clustering', charts: ['cluster-scatter-chart'] },
      { id: 'panel-ml', title: 'Machine Learning', charts: ['ml-rf-importance', 'ml-gbm-importance', 'ml-signatures-chart'],
        stats: ['ml-rf-results', 'ml-gbm-results', 'ml-sig-results'] },
      { id: 'panel-ml', title: 'Diagnostic Assessment', charts: ['diag-strat-chart'],
        stats: ['diag-groupedcv', 'diag-permanova', 'diag-lda', 'diag-consistency'] }
    ];

    let panelCount = 0;
    panels.forEach(panel => {
      const chartSvgs = [];
      // A container may hold several charts (one differential-correlation
      // heatmap per group pair); every SVG goes into the report.
      (panel.charts || []).forEach(chartId => {
        const el = document.getElementById(chartId);
        if (!el) return;
        el.querySelectorAll('svg').forEach(svg => {
        // Clone and inline styles
        const clone = ExportUtils._inlineStyles(svg);
        // Report hygiene: interaction hints (class ui-hint) mean nothing on
        // paper; drop them. Give the clone a viewBox from its drawn size and
        // let it fill the page width, so a chart drawn in a narrow panel
        // scales up instead of cramming its ticks.
        clone.querySelectorAll('.ui-hint').forEach(n => n.remove());
        if (!clone.getAttribute('viewBox')) {
          const w = parseFloat(clone.getAttribute('width')) || svg.getBoundingClientRect().width;
          const h = parseFloat(clone.getAttribute('height')) || svg.getBoundingClientRect().height;
          if (w > 0 && h > 0) clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
        }
        clone.setAttribute('width', '100%');
        clone.removeAttribute('height');
        clone.setAttribute('preserveAspectRatio', 'xMidYMin meet');
        chartSvgs.push(new XMLSerializer().serializeToString(clone));
        });
      });

      const statsHtml = [];
      (panel.stats || []).forEach(statId => {
        const el = document.getElementById(statId);
        if (!el || !el.innerHTML.trim()) return;
        // A container that only holds its "Click … to run" placeholder was
        // never run: it contributes nothing, and a section with nothing else
        // is omitted entirely below.
        if (el.querySelector('.ml-placeholder') && !el.querySelector('table')) return;
        statsHtml.push(el.innerHTML);
      });

      if (chartSvgs.length === 0 && statsHtml.length === 0) return;

      panelCount++;
      let html = `<div class="report-section"><h2>${panelCount}. ${panel.title}</h2>`;
      chartSvgs.forEach(svg => {
        html += `<div class="chart-wrap">${svg}</div>`;
      });
      statsHtml.forEach(s => {
        html += `<div class="stats-wrap">${s}</div>`;
      });
      html += '</div>';
      sections.push(html);
    });

    if (panelCount === 0) {
      sections.push('<div class="report-section"><p style="color:#94a3b8;">No analyses have been run yet. Run some analyses before generating a report.</p></div>');
    }

    // --- Methods / About ---
    sections.push(`
      <div class="report-section methods">
        <h2>Methods</h2>
        <p>Spectral flow cytometry data were analyzed using EpiFlow D3 (Serrano Lab, Center for Regenerative Medicine (CReM), Boston University). Multiparametric histone H3 post-translational modification (PTM) profiles were measured per cell and analyzed at the biological replicate level.</p>
        <p><strong>Statistical framework:</strong> All marker intensities enter EpiFlow arcsinh-transformed (OMIQ export) and every statistic below is computed on that scale. Overview marker summaries are box plots (Q1–Q3; whiskers 5th–95th percentile; dot = mean) per marker and level of the chosen split variable, each with its n cells and n replicates. Violin plots are drawn as small multiples, one panel per marker with a shared group order, on the imported arcsinh scale or standardized per marker (median / MAD); the replicate-means Welch t runs per panel and BH correction is applied within each panel, not across panels. Linear mixed models (LMM; <code>value ~ group + (1|replicate)</code>) were used to test per-marker differences while accounting for cell-level nesting within biological replicates. An omnibus F-test assessed the overall effect of group, and all pairwise contrasts were estimated from the model with Satterthwaite degrees of freedom (emmeans), each reported with a 95% t interval on its own df. Rows whose Satterthwaite df exceed the replicate-level design df (samples − groups) are flagged: there the replicate variance is small relative to cell variance (low ICC), so the model draws precision from cells and the row should be interpreted with caution. Distribution shifts were additionally quantified by the 1D Earth Mover's Distance (Wasserstein-1, normalized to the pooled inter-quartile range; Orlova et al., PLOS ONE 2016); for replicate-level inference, per-replicate signed EMD relative to the reference group was compared by a Wilcoxon rank-sum test (two groups) or a Kruskal-Wallis test with pairwise Wilcoxon post-hoc tests (three or more groups). P-values were corrected for multiple comparisons using the Benjamini-Hochberg (BH) procedure. Effect sizes are reported as d = LMM β / cell-level pooled SD (arcsinh units) alongside p-values; no confidence interval is given for d — the interval shown on the forest plot is on β. The volcano plot shows β (arcsinh units) against −log₁₀ of the BH-adjusted p; its |β| > 0.1 line is a display cut for labelling, not a test. Cell-level tests (KS, Wilcoxon, Fisher's exact, chi-square) are provided as exploratory metrics and should not be used for inferential claims given pseudoreplication. Quadrant-gate frequencies were compared between groups by Welch t-tests on per-replicate quadrant fractions, reported as the difference in percentage points with a 95% confidence interval and BH-adjusted across the four (compositional) quadrants; the cell-level chi-square is summarized by Cramér's V only.</p>
        <p><strong>Positivity analysis:</strong> Gaussian Mixture Model (GMM) thresholding, with the number of components selected by the Bayesian Information Criterion (BIC), was used to determine marker positivity. Replicate-level fraction-positive comparisons serve as the primary inference — a t-test for two groups, or one-way ANOVA with Tukey HSD post-hoc tests for three or more groups; cell-level distribution tests are flagged as exploratory.</p>
        <p><strong>Differential correlation:</strong> Within each biological replicate, marker-pair correlations (Pearson or Spearman) were computed across cells and Fisher z-transformed (z = atanh r); groups were compared by a Welch t-test on z across replicates for every group pair. Δz with its 95% CI is the tested effect; Δr = tanh(mean z) difference is reported descriptively without an interval; p-values were BH-corrected across all group and marker pairs in one family. Groups with fewer than two replicates are not estimable. Correlations across a mixed population can reflect composition rather than co-regulation (Aarts et al. 2014) and were read within strata.</p>
        <p><strong>Machine learning and diagnostic assessment:</strong> Random Forest, Gradient Boosted Models (xgboost), and LDA were used for classification. Diagnostic accuracy was estimated by grouped cross-validation of an LDA classifier holding out whole biological samples (leave-one-sample-out up to 10 samples, grouped 5-fold above; majority vote per sample; exact binomial 95% confidence interval on the number of samples). Multivariate differences between per-replicate mean H3-PTM profiles were tested by exact PERMANOVA (Anderson 2001, Austral Ecology 26:32-46) with R² as the effect size; the smallest attainable p is 1 over the number of distinct label arrangements (0.10 for 3 vs 3 replicates). Cell-level classification accuracy and any cell-level multivariate test are exploratory: cells from one sample fall in both training and test folds, so they do not measure generalization to a new sample.</p>
        <p style="font-size:10px;color:#94a3b8;">EpiFlow D3 ${this.version ? 'v' + this.version : ''} · © 2025–2026 Serrano Lab, CReM, Boston University · AGPL-3.0 · Generated ${timestamp}</p>
      </div>
    `);

    // --- Assemble full HTML ---
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>EpiFlow Report — ${meta.filename || 'Analysis'} — ${new Date().toISOString().slice(0, 10)}</title>
<style>
  @page { size: A4 landscape; margin: 1.5cm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
         color: #1a202c; max-width: 1100px; margin: 0 auto; padding: 20px; font-size: 12px; line-height: 1.5; }
  h1 { font-size: 22px; color: #1e293b; border-bottom: 2px solid #3b82f6; padding-bottom: 8px; }
  h2 { font-size: 16px; color: #334155; margin: 24px 0 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; page-break-after: avoid; }
  .report-section { margin-bottom: 24px; page-break-inside: avoid; }
  .meta-table { border-collapse: collapse; width: 100%; margin: 8px 0; }
  .meta-table td { padding: 4px 10px; border-bottom: 1px solid #f1f5f9; font-size: 11px; }
  .meta-table td:first-child { width: 180px; color: #64748b; }
  .filter-note { margin-top: 8px; padding: 6px 10px; background: #f8fafc; border-radius: 4px; font-size: 10px; color: #64748b; }
  .chart-wrap { margin: 12px 0; text-align: center; page-break-inside: avoid; }
  .chart-wrap svg { max-width: 100%; height: auto; }
  .stats-wrap { margin: 8px 0; }
  .stats-wrap table { border-collapse: collapse; width: 100%; font-size: 11px; }
  .stats-wrap th, .stats-wrap td { padding: 4px 8px; border: 1px solid #e2e8f0; text-align: left; }
  .stats-wrap th { background: #f8fafc; font-weight: 600; }
  .stats-wrap .sig { color: #16a34a; font-weight: 600; }
  .stats-wrap .ns { color: #94a3b8; }
  .methods { background: #f8fafc; padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; }
  .methods p { margin: 6px 0; font-size: 11px; }
  .methods code { background: #e2e8f0; padding: 1px 4px; border-radius: 3px; font-size: 10px; }
  @media print { .report-section { page-break-inside: avoid; } body { padding: 0; } }
</style>
</head>
<body>
<h1>EpiFlow D3 — Analysis Report</h1>
${sections.join('\n')}
</body>
</html>`;
  },

  // ===== CSV EXPORT UTILITY =====

  _tableToCSV(container) {
    const table = container.querySelector('table');
    if (!table) return null;
    const rows = [];
    table.querySelectorAll('tr').forEach(tr => {
      const cells = [];
      tr.querySelectorAll('th, td').forEach(td => {
        let text = td.textContent.trim().replace(/"/g, '""');
        // Wrap in quotes if it contains commas or newlines
        if (text.includes(',') || text.includes('\n') || text.includes('"')) text = `"${text}"`;
        cells.push(text);
      });
      if (cells.length > 0) rows.push(cells.join(','));
    });
    return rows.join('\n');
  },

  _downloadCSV(csv, filename) {
    const bom = '\uFEFF'; // UTF-8 BOM for Excel compatibility
    const blob = new Blob([bom + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = filename;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
  },

  addCSVExportButton(containerId, filename) {
    const container = document.getElementById(containerId);
    if (!container) return;
    // Remove existing button if any
    const existing = container.parentElement?.querySelector(`.csv-export-btn[data-for="${containerId}"]`);
    if (existing) existing.remove();

    const btn = document.createElement('button');
    btn.className = 'btn btn-sm btn-outline csv-export-btn';
    btn.setAttribute('data-for', containerId);
    btn.style.cssText = 'margin:6px 0;font-size:10px;padding:3px 10px;';
    btn.innerHTML = '<i class="fas fa-file-csv"></i> Download CSV';
    btn.addEventListener('click', () => {
      const csv = this._tableToCSV(container);
      if (!csv) { alert('No table data to export.'); return; }
      this._downloadCSV(csv, filename);
      btn.innerHTML = '<i class="fas fa-check"></i> Downloaded!';
      setTimeout(() => { btn.innerHTML = '<i class="fas fa-file-csv"></i> Download CSV'; }, 2000);
    });
    // Insert after the container
    container.after(btn);
  },

  // ===== CITATION HELPER =====

  showCitation() {
    const year = new Date().getFullYear();
    const date = new Date().toISOString().slice(0, 10);
    const citation = `EpiFlow D3: A spectral flow cytometry analysis platform for multiparametric histone H3 post-translational modification profiling. Serrano Lab, Center for Regenerative Medicine (CReM), Boston University. https://serranolab.github.io/online/. Accessed ${date}.`;
    const methods = `Spectral flow cytometry data were analyzed using EpiFlow D3 ${this.version ? 'v' + this.version : ''} (Serrano Lab, Center for Regenerative Medicine, Boston University). Multiparametric histone H3 post-translational modification (PTM) profiles were measured per cell; intensities were arcsinh-transformed before import and analyzed on that scale. Marker summaries are box plots (Q1–Q3; whiskers 5th–95th percentile; dot = mean) per marker and level, with n cells and n replicates. Violin small multiples show one panel per marker; their replicate-means Welch t runs per panel with BH within panel, not across panels. Between-group comparisons used linear mixed models (LMM; value ~ group + (1|replicate)) to account for cell-level nesting within biological replicates; an omnibus F-test assessed the overall effect of group, and all pairwise contrasts were estimated from the model with Satterthwaite degrees of freedom (emmeans), each with a 95% t interval on its own df; rows whose Satterthwaite df exceed the replicate-level design df (samples − groups) are flagged. Effect sizes are reported as d = LMM β / cell-level pooled SD (arcsinh units), without a confidence interval; forest and volcano plots show β in arcsinh units, the volcano against −log₁₀ of the BH-adjusted p. Distribution shifts are quantified by the 1D Earth Mover's Distance (Wasserstein-1) normalized to the pooled inter-quartile range, following Orlova et al. (PLOS ONE 2016); for replicate-level inference, per-replicate signed EMD relative to the reference group was compared across conditions using a Wilcoxon rank-sum test (two groups) or a Kruskal-Wallis test with pairwise Wilcoxon post-hoc tests (three or more groups). Marker positivity was determined by Gaussian Mixture Model (GMM) thresholding, with the number of components selected by the Bayesian Information Criterion (BIC); fraction-positive was compared at the replicate level using a t-test (two groups) or one-way ANOVA with Tukey HSD post-hoc tests (three or more groups). Diagnostic accuracy was estimated by grouped cross-validation of an LDA classifier holding out whole biological samples (leave-one-sample-out up to 10 samples, grouped 5-fold above), scored as samples called correctly by majority vote with an exact binomial 95% confidence interval. Differential correlation was tested at the replicate level: marker-pair correlations were computed within each replicate, Fisher z-transformed, and compared between groups by a Welch t-test on z (Δz with 95% CI; Δr reported descriptively); correlations were read within strata because mixed populations can produce composition artifacts (Aarts et al. 2014). All p-values were corrected for multiple comparisons using the Benjamini-Hochberg procedure.`;

    const modal = document.createElement('div');
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.7);z-index:10000;display:flex;align-items:center;justify-content:center;';
    modal.innerHTML = `
      <div style="background:#fff;border-radius:12px;max-width:640px;width:90%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.3);">
        <h3 style="margin:0 0 12px;font-size:16px;color:#0f766e;"><i class="fas fa-quote-left"></i> Cite EpiFlow D3</h3>
        <p style="font-size:11px;color:#64748b;margin:0 0 8px;">Copy either of these into your manuscript:</p>
        <div style="margin-bottom:12px;">
          <label style="font-size:11px;font-weight:600;color:#334155;">Citation</label>
          <textarea id="cite-ref" readonly style="width:100%;height:60px;font-size:11px;border:1px solid #e2e8f0;border-radius:6px;padding:8px;resize:none;color:#334155;background:#f8fafc;">${citation}</textarea>
          <button class="btn btn-sm" id="copy-cite-ref" style="margin-top:4px;font-size:10px;"><i class="fas fa-copy"></i> Copy citation</button>
        </div>
        <div style="margin-bottom:16px;">
          <label style="font-size:11px;font-weight:600;color:#334155;">Methods paragraph</label>
          <textarea id="cite-methods" readonly style="width:100%;height:100px;font-size:11px;border:1px solid #e2e8f0;border-radius:6px;padding:8px;resize:none;color:#334155;background:#f8fafc;">${methods}</textarea>
          <button class="btn btn-sm" id="copy-cite-methods" style="margin-top:4px;font-size:10px;"><i class="fas fa-copy"></i> Copy methods</button>
        </div>
        <div style="text-align:right;">
          <button class="btn btn-sm" id="cite-close" style="padding:4px 16px;"><i class="fas fa-times"></i> Close</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    modal.querySelector('#copy-cite-ref').addEventListener('click', function() {
      navigator.clipboard.writeText(citation);
      this.innerHTML = '<i class="fas fa-check"></i> Copied!';
      setTimeout(() => { this.innerHTML = '<i class="fas fa-copy"></i> Copy citation'; }, 2000);
    });
    modal.querySelector('#copy-cite-methods').addEventListener('click', function() {
      navigator.clipboard.writeText(methods);
      this.innerHTML = '<i class="fas fa-check"></i> Copied!';
      setTimeout(() => { this.innerHTML = '<i class="fas fa-copy"></i> Copy methods'; }, 2000);
    });
    modal.querySelector('#cite-close').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
  },

  // ===== SESSION SAVE / LOAD =====

  initSessionManager() {
    const saveBtn = document.getElementById('session-save-btn');
    const loadInput = document.getElementById('session-load-input');
    if (saveBtn) saveBtn.addEventListener('click', () => this.saveSession());
    if (loadInput) loadInput.addEventListener('change', (e) => this.loadSession(e));
  },

  _getCheckboxState(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    const cbs = container.querySelectorAll('input[type="checkbox"]');
    if (cbs.length === 0) return null;
    const state = {};
    cbs.forEach(cb => { state[cb.value] = cb.checked; });
    return state;
  },

  _setCheckboxState(containerId, state) {
    if (!state) return;
    const container = document.getElementById(containerId);
    if (!container) return;
    const cbs = container.querySelectorAll('input[type="checkbox"]');
    cbs.forEach(cb => {
      if (state.hasOwnProperty(cb.value)) cb.checked = state[cb.value];
    });
  },

  saveSession() {
    if (!DataManager.metadata) {
      alert('No dataset loaded. Upload data first.');
      return;
    }

    const session = {
      _epiflow_session: true,
      version: '1.3.0',
      timestamp: new Date().toISOString(),
      dataFile: DataManager.metadata.filename || 'unknown',

      // Filters
      filters: {
        genotypes: this._getCheckboxState('filter-genotypes'),
        identities: this._getCheckboxState('filter-identities'),
        cellcycles: this._getCheckboxState('filter-cellcycles'),
      },

      // Options
      options: {
        palette: document.getElementById('palette-select')?.value || DEFAULT_PALETTE,
        refLevel: document.getElementById('filter-ref-level')?.value || '',
        cellsAsReplicates: document.getElementById('cells-as-replicates')?.checked || false,
      },

      // Active tab
      activeTab: document.querySelector('.tab-btn.active')?.dataset?.tab || 'ridge',

      // Gating metadata
      gatingMetadata: DataManager.gatingMetadata || null,

      // Gate labels
      gateLabels: (() => {
        const labels = {};
        ['Q1', 'Q2', 'Q3', 'Q4'].forEach(q => {
          const inp = document.getElementById(`gate-label-${q}`);
          if (inp && inp.value) labels[q] = inp.value;
        });
        return Object.keys(labels).length > 0 ? labels : null;
      })(),

      // Custom colors
      customColors: (() => {
        const pickers = document.getElementById('custom-color-pickers');
        if (!pickers) return null;
        const inputs = pickers.querySelectorAll('input[type="color"]');
        if (inputs.length === 0) return null;
        const colors = {};
        inputs.forEach(inp => { colors[inp.dataset.group || inp.id] = inp.value; });
        return colors;
      })(),

      // Figure composer state
      figureComposer: {
        layout: document.getElementById('fc-layout')?.value || '2x2',
        widthMM: this._fcState.widthMM,
        heightMM: this._fcState.heightMM,
        labelStyle: this._fcState.labelStyle,
        padding: this._fcState.padding,
        // Save chart IDs in slots (not SVG clones)
        slots: this._fcState.slots.map(s => s ? { chartId: s.chartId, title: s.title } : null),
      },

      // Additional custom filter columns
      customFilters: (() => {
        const customs = {};
        document.querySelectorAll('[id^="filter-custom-"]').forEach(container => {
          const col = container.id.replace('filter-custom-', '');
          customs[col] = this._getCheckboxState(container.id);
        });
        return Object.keys(customs).length > 0 ? customs : null;
      })(),
    };

    const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    const baseName = (DataManager.metadata.filename || 'session').replace(/\.[^.]+$/, '');
    a.download = `EpiFlow_Session_${baseName}_${dateStr}.json`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);

    const btn = document.getElementById('session-save-btn');
    btn.innerHTML = '<i class="fas fa-check"></i> Saved!';
    setTimeout(() => { btn.innerHTML = '<i class="fas fa-download"></i> Save'; }, 2000);
  },

  async loadSession(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const session = JSON.parse(text);

      if (!session._epiflow_session) {
        alert('Not a valid EpiFlow session file.');
        return;
      }

      if (!DataManager.metadata) {
        alert('Please upload your .rds data file first, then load the session.');
        event.target.value = '';
        return;
      }

      // Restore filters
      if (session.filters) {
        this._setCheckboxState('filter-genotypes', session.filters.genotypes);
        this._setCheckboxState('filter-identities', session.filters.identities);
        this._setCheckboxState('filter-cellcycles', session.filters.cellcycles);
      }

      // Restore custom filters
      if (session.customFilters) {
        Object.entries(session.customFilters).forEach(([col, state]) => {
          this._setCheckboxState(`filter-custom-${col}`, state);
        });
      }

      // Restore options
      if (session.options) {
        const palSel = document.getElementById('palette-select');
        if (palSel && session.options.palette) {
          palSel.value = session.options.palette;
          palSel.dispatchEvent(new Event('change'));
        }
        const refSel = document.getElementById('filter-ref-level');
        if (refSel && session.options.refLevel) refSel.value = session.options.refLevel;
        const cellsRep = document.getElementById('cells-as-replicates');
        if (cellsRep) {
          cellsRep.checked = session.options.cellsAsReplicates || false;
          cellsRep.dispatchEvent(new Event('change'));
        }
      }

      // Restore gating metadata
      if (session.gatingMetadata) {
        DataManager.gatingMetadata = session.gatingMetadata;
      }

      // Restore gate labels
      if (session.gateLabels) {
        Object.entries(session.gateLabels).forEach(([q, val]) => {
          const inp = document.getElementById(`gate-label-${q}`);
          if (inp) inp.value = val;
        });
      }

      // Restore figure composer settings (charts will re-populate after analyses run)
      if (session.figureComposer) {
        const fc = session.figureComposer;
        const layoutSel = document.getElementById('fc-layout');
        if (layoutSel && fc.layout) layoutSel.value = fc.layout;
        const [r, c] = (fc.layout || '2x2').split('x').map(Number);
        this._fcState.rows = r;
        this._fcState.cols = c;
        this._fcState.widthMM = fc.widthMM || 180;
        this._fcState.heightMM = fc.heightMM || 140;
        this._fcState.labelStyle = fc.labelStyle || 'upper';
        this._fcState.padding = fc.padding ?? 8;
        document.getElementById('fc-width').value = this._fcState.widthMM;
        document.getElementById('fc-height').value = this._fcState.heightMM;
        document.getElementById('fc-label-style').value = this._fcState.labelStyle;
        document.getElementById('fc-padding').value = this._fcState.padding;
        // Slots will be restored as empty (charts need to be re-rendered first)
        this._fcState.slots = Array(r * c).fill(null);
      }

      // Apply filters and switch to saved tab
      await this.applyFilters();

      // Switch to saved active tab
      if (session.activeTab) {
        const tabBtn = document.querySelector(`.tab-btn[data-tab="${session.activeTab}"]`);
        if (tabBtn) tabBtn.click();
      }

      const label = document.getElementById('session-load-label');
      label.innerHTML = '<i class="fas fa-check"></i> Restored! <input type="file" id="session-load-input" accept=".json" style="display:none;">';
      // Re-bind the file input
      document.getElementById('session-load-input').addEventListener('change', (e) => this.loadSession(e));
      setTimeout(() => {
        label.innerHTML = '<i class="fas fa-upload"></i> Load <input type="file" id="session-load-input" accept=".json" style="display:none;">';
        document.getElementById('session-load-input').addEventListener('change', (e) => this.loadSession(e));
      }, 2500);

    } catch (err) {
      console.error('Session load error:', err);
      alert('Failed to load session: ' + err.message);
    }

    event.target.value = '';
  },

  // ===== FIGURE COMPOSER =====

  _fcState: {
    slots: [],        // Array of { chartId, title, svgClone } or null per slot
    rows: 2,
    cols: 2,
    widthMM: 180,
    heightMM: 140,
    labelStyle: 'upper',
    padding: 8,
  },

  _fcChartSources() {
    // Discover all charts that have been rendered
    const sources = [];
    const defs = [
      { id: 'overview-condition-chart', title: 'Group distribution', icon: 'fa-chart-bar' },
      { id: 'overview-replicate-chart', title: 'Replicate distribution', icon: 'fa-chart-bar' },
      { id: 'overview-identity-chart', title: 'Identity distribution', icon: 'fa-chart-bar' },
      { id: 'overview-cycle-chart', title: 'Cell cycle distribution', icon: 'fa-chart-bar' },
      { id: 'overview-replicate-cond-chart', title: 'Replicate × Group', icon: 'fa-chart-bar' },
      { id: 'overview-cond-cycle-chart', title: 'Group × Cell cycle', icon: 'fa-chart-bar' },
      { id: 'overview-marker-dist', title: 'Marker distributions', icon: 'fa-chart-area' },
      { id: 'overview-marker-dist-cond', title: 'Marker dist (by group)', icon: 'fa-chart-area' },
      { id: 'ridge-chart', title: 'Ridge plots', icon: 'fa-chart-area' },
      { id: 'violin-chart', title: 'Violin plots', icon: 'fa-chart-bar' },
      { id: 'forest-chart', title: 'Forest plot (LMM)', icon: 'fa-chart-line' },
      { id: 'volcano-chart', title: 'Volcano plot', icon: 'fa-chart-line' },
      { id: 'cellcycle-chart', title: 'Cell cycle analysis', icon: 'fa-sync-alt' },
      { id: 'correlation-chart', title: 'Correlation heatmap', icon: 'fa-th' },
      { id: 'corr-diff-chart', title: 'Differential correlation', icon: 'fa-grip-horizontal' },
      { id: 'positivity-chart', title: 'Positivity analysis', icon: 'fa-chart-line' },
      { id: 'gating-chart', title: 'Quadrant gating', icon: 'fa-crosshairs' },
      { id: 'pca-chart-main', title: 'PCA', icon: 'fa-project-diagram' },
      { id: 'umap-chart-main', title: 'UMAP', icon: 'fa-braille' },
      { id: 'cluster-scatter-chart', title: 'Clustering', icon: 'fa-th-large' },
      { id: 'rf-importance-chart', title: 'RF importance', icon: 'fa-brain' },
      { id: 'rf-confusion-chart', title: 'RF confusion matrix', icon: 'fa-brain' },
      { id: 'gbm-importance-chart', title: 'GBM importance', icon: 'fa-brain' },
      { id: 'gbm-roc-chart', title: 'GBM ROC', icon: 'fa-brain' },
      { id: 'signatures-chart', title: 'Signatures heatmap', icon: 'fa-brain' },
      { id: 'diag-manova', title: 'MANOVA diagnostic', icon: 'fa-stethoscope' },
      { id: 'diag-lda', title: 'LDA diagnostic', icon: 'fa-stethoscope' },
      { id: 'diag-consistency', title: 'Consistency diagnostic', icon: 'fa-stethoscope' },
      { id: 'diag-strat-chart', title: 'Stratified diagnostic', icon: 'fa-stethoscope' },
      { id: 'diag-kmeans', title: 'K-means diagnostic', icon: 'fa-stethoscope' },
    ];

    defs.forEach(d => {
      const el = document.getElementById(d.id);
      if (!el) return;
      const svg = el.querySelector ? el.querySelector('svg') : el.tagName === 'svg' ? el : null;
      if (!svg || (!svg.clientWidth && !svg.childElementCount)) return;
      sources.push({ ...d, hasSvg: true });
    });
    return sources;
  },

  _fcCloneSvg(chartId) {
    const el = document.getElementById(chartId);
    if (!el) return null;
    const svg = el.querySelector ? el.querySelector('svg') : null;
    if (!svg) return null;
    try {
      const clone = ExportUtils._inlineStyles(svg);
      return clone;
    } catch (e) {
      // Fallback: simple clone
      const clone = svg.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      return clone;
    }
  },

  _fcGetLabel(index) {
    const st = this._fcState.labelStyle;
    if (st === 'none') return '';
    const letter = String.fromCharCode(65 + index);
    if (st === 'upper') return letter;
    if (st === 'lower') return letter.toLowerCase();
    if (st === 'paren') return `(${letter})`;
    return letter;
  },

  initFigureComposer() {
    const btn = document.getElementById('figure-composer-btn');
    const overlay = document.getElementById('fc-overlay');
    const closeBtn = document.getElementById('fc-close');
    if (!btn || !overlay) return;

    btn.addEventListener('click', () => this.openFigureComposer());
    closeBtn.addEventListener('click', () => this.closeFigureComposer());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) this.closeFigureComposer(); });

    document.getElementById('fc-layout').addEventListener('change', (e) => {
      const [r, c] = e.target.value.split('x').map(Number);
      this._fcState.rows = r;
      this._fcState.cols = c;
      // Preserve existing slots where possible
      const total = r * c;
      while (this._fcState.slots.length < total) this._fcState.slots.push(null);
      if (this._fcState.slots.length > total) this._fcState.slots.length = total;
      this._fcRenderCanvas();
      this._fcUpdateThumbs();
    });

    document.getElementById('fc-width').addEventListener('input', (e) => {
      this._fcState.widthMM = parseInt(e.target.value) || 180;
      this._fcRenderCanvas();
    });
    document.getElementById('fc-height').addEventListener('input', (e) => {
      this._fcState.heightMM = parseInt(e.target.value) || 140;
      this._fcRenderCanvas();
    });
    document.getElementById('fc-label-style').addEventListener('change', (e) => {
      this._fcState.labelStyle = e.target.value;
      this._fcRenderCanvas();
    });
    document.getElementById('fc-padding').addEventListener('input', (e) => {
      this._fcState.padding = parseInt(e.target.value) || 0;
      this._fcRenderCanvas();
    });

    document.getElementById('fc-clear-all').addEventListener('click', () => {
      this._fcState.slots = this._fcState.slots.map(() => null);
      this._fcRenderCanvas();
      this._fcUpdateThumbs();
      document.getElementById('fc-status').textContent = 'Cleared. Click a chart to begin.';
    });

    document.getElementById('fc-export-svg').addEventListener('click', () => this._fcExportSVG());
    document.getElementById('fc-export-png').addEventListener('click', () => this._fcExportPNG());

    // Keyboard: Escape to close
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay.classList.contains('active')) this.closeFigureComposer();
    });
  },

  openFigureComposer() {
    const sources = this._fcChartSources();
    if (sources.length === 0) {
      alert('No charts available yet. Run some analyses first.');
      return;
    }

    const overlay = document.getElementById('fc-overlay');
    overlay.classList.add('active');

    // Initialize slots
    const total = this._fcState.rows * this._fcState.cols;
    if (this._fcState.slots.length !== total) {
      this._fcState.slots = Array(total).fill(null);
    }

    this._fcRenderChartList(sources);
    this._fcRenderCanvas();
  },

  closeFigureComposer() {
    document.getElementById('fc-overlay').classList.remove('active');
  },

  _fcRenderChartList(sources) {
    const list = document.getElementById('fc-chart-list');
    if (!sources) sources = this._fcChartSources();
    const usedIds = new Set(this._fcState.slots.filter(Boolean).map(s => s.chartId));

    list.innerHTML = '';
    sources.forEach(src => {
      const div = document.createElement('div');
      div.className = 'fc-thumb' + (usedIds.has(src.id) ? ' used' : '');
      div.innerHTML = `<i class="fas ${src.icon}"></i> <span>${src.title}</span>`;
      if (!usedIds.has(src.id)) {
        div.addEventListener('click', () => this._fcAddChart(src));
      }
      list.appendChild(div);
    });
  },

  _fcUpdateThumbs() {
    this._fcRenderChartList();
  },

  _fcAddChart(src) {
    const slots = this._fcState.slots;
    const emptyIdx = slots.findIndex(s => s === null);
    if (emptyIdx === -1) {
      document.getElementById('fc-status').textContent = 'All slots filled. Remove a panel or change layout.';
      return;
    }
    const svgClone = this._fcCloneSvg(src.id);
    if (!svgClone) {
      document.getElementById('fc-status').textContent = 'Could not capture chart SVG.';
      return;
    }
    slots[emptyIdx] = { chartId: src.id, title: src.title, svgClone };
    this._fcRenderCanvas();
    this._fcUpdateThumbs();
    const filled = slots.filter(Boolean).length;
    document.getElementById('fc-status').textContent = `${filled}/${slots.length} panels filled`;
  },

  _fcRemoveSlot(idx) {
    this._fcState.slots[idx] = null;
    this._fcRenderCanvas();
    this._fcUpdateThumbs();
    const filled = this._fcState.slots.filter(Boolean).length;
    document.getElementById('fc-status').textContent = `${filled}/${this._fcState.slots.length} panels filled`;
  },

  _fcRenderCanvas() {
    const { rows, cols, widthMM, heightMM, padding } = this._fcState;
    const canvas = document.getElementById('fc-canvas');

    // Scale: 1mm ≈ 3.78px, but cap to fit viewport
    const pxPerMM = 3.78;
    let canvasW = widthMM * pxPerMM;
    let canvasH = heightMM * pxPerMM;

    // Scale to fit available area
    const area = document.querySelector('.fc-canvas-area');
    const maxW = area.clientWidth - 60;
    const maxH = area.clientHeight - 40;
    const scale = Math.min(1, maxW / canvasW, maxH / canvasH);
    canvasW *= scale;
    canvasH *= scale;

    canvas.style.width = canvasW + 'px';
    canvas.style.height = canvasH + 'px';
    canvas.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
    canvas.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    canvas.style.gap = padding * scale + 'px';
    canvas.style.padding = padding * scale + 'px';

    canvas.innerHTML = '';
    const total = rows * cols;
    for (let i = 0; i < total; i++) {
      const slot = document.createElement('div');
      slot.className = 'fc-slot' + (this._fcState.slots[i] ? ' filled' : '');

      if (this._fcState.slots[i]) {
        const label = this._fcGetLabel(i);
        if (label) {
          const lbl = document.createElement('span');
          lbl.className = 'fc-label';
          lbl.textContent = label;
          slot.appendChild(lbl);
        }
        const removeBtn = document.createElement('span');
        removeBtn.className = 'fc-remove';
        removeBtn.innerHTML = '<i class="fas fa-times"></i>';
        removeBtn.addEventListener('click', (e) => { e.stopPropagation(); this._fcRemoveSlot(i); });
        slot.appendChild(removeBtn);

        // Insert SVG clone
        const svgClone = this._fcState.slots[i].svgClone.cloneNode(true);
        svgClone.removeAttribute('width');
        svgClone.removeAttribute('height');
        svgClone.style.width = '100%';
        svgClone.style.height = '100%';
        // Ensure viewBox exists
        if (!svgClone.getAttribute('viewBox')) {
          const w = parseFloat(this._fcState.slots[i].svgClone.getAttribute('width')) || 600;
          const h = parseFloat(this._fcState.slots[i].svgClone.getAttribute('height')) || 400;
          svgClone.setAttribute('viewBox', `0 0 ${w} ${h}`);
        }
        svgClone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        slot.appendChild(svgClone);
      } else {
        const label = document.createElement('span');
        label.className = 'fc-empty-label';
        label.textContent = `Panel ${this._fcGetLabel(i) || (i + 1)}`;
        slot.appendChild(label);
      }

      // Allow clicking empty slot to highlight (visual cue)
      canvas.appendChild(slot);
    }
  },

  _fcBuildCompositeSVG() {
    const { rows, cols, widthMM, heightMM, padding, slots } = this._fcState;

    const pxPerMM = 3.78;
    const totalW = Math.round(widthMM * pxPerMM);
    const totalH = Math.round(heightMM * pxPerMM);
    const pad = padding;

    const cellW = (totalW - pad * (cols + 1)) / cols;
    const cellH = (totalH - pad * (rows + 1)) / rows;

    // Build composite SVG
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('xmlns', ns);
    svg.setAttribute('width', totalW);
    svg.setAttribute('height', totalH);
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);

    // White background
    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', totalW);
    bg.setAttribute('height', totalH);
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    for (let i = 0; i < rows * cols; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const x = pad + col * (cellW + pad);
      const y = pad + row * (cellH + pad);

      if (slots[i]) {
        const g = document.createElementNS(ns, 'g');
        g.setAttribute('transform', `translate(${x}, ${y})`);

        // Get the original SVG viewBox or dimensions
        const origSvg = slots[i].svgClone;
        let vb = origSvg.getAttribute('viewBox');
        let vbW, vbH;
        if (vb) {
          const parts = vb.split(/[\s,]+/).map(Number);
          vbW = parts[2];
          vbH = parts[3];
        } else {
          vbW = parseFloat(origSvg.getAttribute('width')) || 600;
          vbH = parseFloat(origSvg.getAttribute('height')) || 400;
        }

        // Calculate scale to fit cell, preserving aspect ratio
        const scaleX = cellW / vbW;
        const scaleY = cellH / vbH;
        const sc = Math.min(scaleX, scaleY);
        const offX = (cellW - vbW * sc) / 2;
        const offY = (cellH - vbH * sc) / 2;

        const inner = document.createElementNS(ns, 'g');
        inner.setAttribute('transform', `translate(${offX}, ${offY}) scale(${sc})`);

        // Clone content from stored SVG
        const clone = origSvg.cloneNode(true);
        // Move children from the cloned SVG into the group
        while (clone.firstChild) {
          inner.appendChild(clone.firstChild);
        }
        g.appendChild(inner);

        // Panel label
        const label = this._fcGetLabel(i);
        if (label) {
          const text = document.createElementNS(ns, 'text');
          text.setAttribute('x', 4);
          text.setAttribute('y', 16);
          text.setAttribute('font-family', 'Arial, Helvetica, sans-serif');
          text.setAttribute('font-size', '16');
          text.setAttribute('font-weight', '700');
          text.setAttribute('fill', '#1e293b');
          text.textContent = label;
          g.appendChild(text);
        }

        svg.appendChild(g);
      }
    }

    return svg;
  },

  _fcExportSVG() {
    const filled = this._fcState.slots.filter(Boolean).length;
    if (filled === 0) { document.getElementById('fc-status').textContent = 'Add at least one chart first.'; return; }

    const svg = this._fcBuildCompositeSVG();
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svg);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = `epiflow-figure-${new Date().toISOString().slice(0, 10)}.svg`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
    document.getElementById('fc-status').textContent = 'SVG downloaded!';
  },

  _fcExportPNG() {
    const filled = this._fcState.slots.filter(Boolean).length;
    if (filled === 0) { document.getElementById('fc-status').textContent = 'Add at least one chart first.'; return; }

    document.getElementById('fc-status').textContent = 'Rendering PNG...';

    const svg = this._fcBuildCompositeSVG();
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svg);
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    // Use 2x for high-DPI export
    const w = parseFloat(svg.getAttribute('width')) * 2;
    const h = parseFloat(svg.getAttribute('height')) * 2;

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);

      canvas.toBlob((blob) => {
        const a = document.createElement('a');
        a.download = `epiflow-figure-${new Date().toISOString().slice(0, 10)}.png`;
        a.href = URL.createObjectURL(blob);
        a.click();
        URL.revokeObjectURL(a.href);
        document.getElementById('fc-status').textContent = 'PNG downloaded (2× resolution)!';
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      document.getElementById('fc-status').textContent = 'PNG export failed. Try SVG instead.';
    };
    img.src = url;
  },

  // ===== LOADING =====

  showLoading(msg = 'Processing...') {
    document.getElementById('loading-message').textContent = msg;
    document.getElementById('loading').classList.remove('hidden');
  },

  hideLoading() {
    document.getElementById('loading').classList.add('hidden');
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
