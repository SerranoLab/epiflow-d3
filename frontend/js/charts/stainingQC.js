// ============================================================================
// stainingQC.js — N1: Staining QC, the normalizer channel (total H3 / H4).
// Panel A: one density ridge per sample (per sample × level when the
// comparison variable varies within a sample). Panel B: one dot per sample at
// its median, by group, with the reference group's median drawn as a line.
// Groups are ordered by the server: the reference group first, then natural
// order. A table gives n cells, median, MAD, the difference from the
// reference-group median and two flags per sample. Every number comes from
// /api/qc/staining, computed on all cells of the current selection.
// Descriptive only: no test, and no mark is normalized to this channel.
// ============================================================================

const StainingQC = {
  SCALE: 'arcsinh intensity',
  UNITS: 'arcsinh units',
  MAD_NOTE: '1.4826 × median absolute deviation',
  SUBTITLE_TAIL: 'each ridge scaled to its own maximum; tick = median.',
  X_RANGE_NOTE: 'x axis limited to the 0.5th–99.5th percentile of all cells; n, median and MAD use all cells. Marks are not normalized to this channel.',
  PANEL_B_TITLE: 'Sample medians by group',
  REF_LINE_LABEL: 'reference-group median',
  FLAG_MEDIAN: 'median differs from the other samples of its group',
  FLAG_MAD: 'spread (MAD) differs from the other samples of its group',
  FLAG_LEGEND: 'differs from the other samples of its group (house rule)',
  NA_ONE_SAMPLE: 'n/a',

  _esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
  // "Total_H3 (arcsinh intensity, cofactor 9000)": the quantity and its scale.
  xLabel(data) {
    const c = Number(data.cofactor);
    return `${data.normalizer} (${this.SCALE}${Number.isFinite(c) && c > 0 ? `, cofactor ${c}` : ''})`;
  },
  yLabel(data) {
    const sample = data.sample_col === 'omiq_file' ? 'Sample (source file)' : 'Sample (replicate)';
    return `${sample}, grouped by ${groupingLabel(data.comparison_var)}`;
  },
  medianAxisLabel(data) { return `Sample median of ${this.xLabel(data)}`; },
  subtitle(data) {
    const rows = ensureArray(data.rows);
    const unit = rows.length > Number(data.n_samples) ? `sample × ${groupingLabel(data.comparison_var)} level` : 'sample';
    return `Density of all ${Number(data.n_cells).toLocaleString()} cells in the current selection, one ridge per ${unit}; ${this.SUBTITLE_TAIL}`;
  },
  // Which group is the reference, and where that choice came from.
  referenceText(data) {
    return data.reference_source === 'sidebar'
      ? `Reference group: ${data.reference} (set in the sidebar).`
      : `Reference group: ${data.reference} (Auto: the first level alphabetically; choose the reference group in the sidebar).`;
  },
  rulesText(data) {
    const r = data.rules || {};
    return `Flags are house rules, not tests: a sample is flagged when its median is more than ${r.median_diff} ${this.UNITS} from its own group's median, or its MAD is more than ${r.mad_ratio} × the median MAD of its own group. A group with one sample shows "${this.NA_ONE_SAMPLE}". A difference between groups is reported (difference from the reference-group median) and never flagged: it can be biology.`;
  },
  _short(s, n = 40) { s = String(s); return s.length <= n ? s : `${s.slice(0, Math.floor(n / 2) - 1)}…${s.slice(s.length - Math.ceil(n / 2) + 1)}`; },
  // Sample names from one experiment usually share a long prefix and suffix
  // ("[NPC Day7 P0 - dTag] [Full Stain] A3 0nM dTag n1_NPC Day7 P0 - dTag.fcs");
  // the axis shows the part that differs. The full name is in the tooltip and the table.
  _distinctNames(names) {
    names = names.map(String);
    const uniq = [...new Set(names)];
    if (uniq.length < 2) return names;
    let p = 0; while (uniq.every(n => p < n.length && n[p] === uniq[0][p])) p++;
    let q = 0; while (uniq.every(n => q < n.length - p && n[n.length - 1 - q] === uniq[0][uniq[0].length - 1 - q])) q++;
    return names.map(n => n.slice(p, n.length - q) || n);
  },
  _color(data, level, i) { return getColor(data.comparison_var, level, i, DataManager.serverPalette); },
  _flagged(r) { return r.median_flag === 'flag' || r.mad_flag === 'flag'; },

  render(containerId, data) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    const rows = ensureArray(data && data.rows);
    if (!rows.length) {
      container.innerHTML = '<p class="text-center" style="padding:40px;color:#94a3b8;">No normalizer values in the current selection</p>';
      return;
    }
    const levels = ensureArray(data.group_levels).map(String);
    const ref = String(data.reference);
    const rowH = 30, ridgeH = 44;
    const margin = { top: 90, right: 230, bottom: 48, left: 300 };
    const width = 520, height = rows.length * rowH + 12;
    const gapB = 86, heightB = 230;
    const svg = d3.select(`#${containerId}`).append('svg')
      .attr('width', width + margin.left + margin.right)
      .attr('height', margin.top + height + margin.bottom + gapB + heightB + 56);
    const note = (y, t) => svg.append('text').attr('x', margin.left).attr('y', y).attr('font-size', '10px').attr('fill', '#64748b').text(t);

    svg.append('text').attr('class', 'chart-title').attr('x', margin.left).attr('y', 18)
      .attr('font-size', '14px').attr('font-weight', '600').attr('fill', '#1e293b')
      .text(`Staining QC: ${data.normalizer} per sample`);
    note(34, this.subtitle(data));
    note(47, this.X_RANGE_NOTE);
    svg.append('text').attr('class', 'sqc-reference').attr('x', margin.left).attr('y', 60).attr('font-size', '10px').attr('font-weight', '600').attr('fill', '#334155').text(this.referenceText(data));

    // ---------------- Panel A: ridges ----------------
    const g = svg.append('g').attr('class', 'sqc-ridges').attr('transform', `translate(${margin.left},${margin.top})`);
    const xr = ensureArray(data.x_range).map(Number);
    const x = d3.scaleLinear().domain(xr[0] === xr[1] ? [xr[0] - 1, xr[1] + 1] : xr).range([0, width]);
    g.append('g').attr('transform', `translate(0,${height})`).call(d3.axisBottom(x).ticks(7)).selectAll('text').attr('font-size', '10px');
    g.append('text').attr('x', width / 2).attr('y', height + 36).attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#334155').text(this.xLabel(data));
    svg.append('text').attr('transform', 'rotate(-90)').attr('x', -(margin.top + height / 2)).attr('y', 14)
      .attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#334155').text(this.yLabel(data));

    // group bands: a bracket and the level name left of each block of samples, so colour is not the only cue
    let start = 0;
    while (start < rows.length) {
      let end = start; while (end + 1 < rows.length && String(rows[end + 1].group) === String(rows[start].group)) end++;
      const lev = String(rows[start].group), col = this._color(data, lev, levels.indexOf(lev));
      const y0 = start * rowH + 14, y1 = (end + 1) * rowH + 8;
      g.append('line').attr('x1', -margin.left + 96).attr('x2', -margin.left + 96).attr('y1', y0).attr('y2', y1).attr('stroke', col).attr('stroke-width', 3);
      const lab = g.append('text').attr('x', -margin.left + 90).attr('y', (y0 + y1) / 2 + (lev === ref ? -2 : 3)).attr('text-anchor', 'end').attr('font-size', '10px').attr('font-weight', '600').attr('fill', '#1e293b').text(this._short(lev, 12));
      lab.append('title').text(lev);
      if (lev === ref) g.append('text').attr('x', -margin.left + 90).attr('y', (y0 + y1) / 2 + 10).attr('text-anchor', 'end').attr('font-size', '9px').attr('fill', '#64748b').text('(reference)');
      if (start > 0) g.append('line').attr('x1', -margin.left + 96).attr('x2', width).attr('y1', start * rowH + 11).attr('y2', start * rowH + 11).attr('stroke', '#e2e8f0');
      start = end + 1;
    }

    const shortNames = this._distinctNames(rows.map(r => r.sample));
    const clip = v => Math.max(x.range()[0], Math.min(x.range()[1], x(v)));
    rows.forEach((r, i) => {
      const lev = String(r.group), col = this._color(data, lev, levels.indexOf(lev));
      const base = (i + 1) * rowH + 8;
      const xs = ensureArray(r.density_x).map(Number), ys = ensureArray(r.density_y).map(Number);
      const label = g.append('text').attr('x', -8).attr('y', base - 4).attr('text-anchor', 'end').attr('font-size', '10px').attr('fill', '#334155').text(this._short(shortNames[i], 34) + (this._flagged(r) ? ' ◆' : ''));
      label.append('title').text(`${r.sample} · ${groupingLabel(data.comparison_var)}: ${lev} · n = ${Number(r.n_cells).toLocaleString()}`);
      g.append('line').attr('x1', 0).attr('x2', width).attr('y1', base).attr('y2', base).attr('stroke', '#cbd5e1').attr('stroke-width', 0.5);
      if (!xs.length) {
        g.append('text').attr('x', 4).attr('y', base - 4).attr('font-size', '9px').attr('fill', '#94a3b8').text(`n = ${r.n_cells}: too few cells for a density (fewer than 10)`);
        return;
      }
      const ymax = d3.max(ys) || 1;
      const y = d3.scaleLinear().domain([0, ymax]).range([base, base - ridgeH]);
      g.append('path').datum(xs.map((v, k) => [v, ys[k]]))
        .attr('d', d3.area().x(d => x(d[0])).y0(base).y1(d => y(d[1])).curve(d3.curveBasis))
        .attr('fill', col).attr('fill-opacity', 0.45).attr('stroke', col).attr('stroke-width', 1.2);
      const med = Number(r.median);
      if (Number.isFinite(med)) {
        g.append('line').attr('class', 'sqc-median').attr('x1', clip(med)).attr('x2', clip(med)).attr('y1', base).attr('y2', base - ridgeH * 0.75)
          .attr('stroke', '#0f172a').attr('stroke-width', 1.5)
          .append('title').text(`median ${med.toFixed(3)} · MAD ${Number(r.mad).toFixed(3)} (${this.SCALE})`);
      }
    });

    // legend: the comparison variable's levels (server order), the median tick, the markers of panel B
    const leg = svg.append('g').attr('transform', `translate(${margin.left + width + 18},${margin.top})`);
    leg.append('text').attr('font-size', '10px').attr('font-weight', '600').attr('fill', '#1e293b').text(groupingLabel(data.comparison_var));
    const shown = levels.slice(0, 12);
    shown.forEach((lev, i) => {
      leg.append('rect').attr('x', 0).attr('y', 8 + i * 15).attr('width', 11).attr('height', 11).attr('fill', this._color(data, lev, i)).attr('fill-opacity', 0.45).attr('stroke', this._color(data, lev, i));
      leg.append('text').attr('x', 16).attr('y', 17 + i * 15).attr('font-size', '10px').attr('fill', '#334155').text(this._short(lev, 22) + (lev === ref ? ' (reference)' : ''));
    });
    let ly = 8 + shown.length * 15 + (levels.length > shown.length ? 15 : 0);
    if (levels.length > shown.length) leg.append('text').attr('x', 0).attr('y', ly - 4).attr('font-size', '9px').attr('fill', '#64748b').text(`+ ${levels.length - shown.length} more levels`);
    leg.append('line').attr('x1', 5).attr('x2', 5).attr('y1', ly + 4).attr('y2', ly + 16).attr('stroke', '#0f172a').attr('stroke-width', 1.5);
    leg.append('text').attr('x', 16).attr('y', ly + 14).attr('font-size', '10px').attr('fill', '#334155').text('median of the sample');
    ly += 20;
    leg.append('circle').attr('cx', 5).attr('cy', ly + 9).attr('r', 4).attr('fill', '#64748b');
    leg.append('text').attr('x', 16).attr('y', ly + 13).attr('font-size', '10px').attr('fill', '#334155').text('sample median (lower panel)');
    ly += 16;
    leg.append('path').attr('transform', `translate(5,${ly + 9})`).attr('d', d3.symbol().type(d3.symbolDiamond).size(70)()).attr('fill', '#fff').attr('stroke', '#0f172a').attr('stroke-width', 1.5);
    leg.append('text').attr('x', 16).attr('y', ly + 13).attr('font-size', '10px').attr('fill', '#334155').text('◆ ' + this.FLAG_LEGEND.slice(0, 34));
    leg.append('text').attr('x', 16).attr('y', ly + 25).attr('font-size', '10px').attr('fill', '#334155').text(this.FLAG_LEGEND.slice(34).trim());
    ly += 30;
    leg.append('line').attr('x1', 0).attr('x2', 11).attr('y1', ly + 9).attr('y2', ly + 9).attr('stroke', '#0f172a').attr('stroke-width', 1.2).attr('stroke-dasharray', '5,3');
    leg.append('text').attr('x', 16).attr('y', ly + 13).attr('font-size', '10px').attr('fill', '#334155').text(this.REF_LINE_LABEL);

    // ---------------- Panel B: one dot per sample at its median ----------------
    const topB = margin.top + height + margin.bottom + gapB - 30;
    svg.append('text').attr('class', 'chart-title').attr('x', margin.left).attr('y', topB - 26)
      .attr('font-size', '13px').attr('font-weight', '600').attr('fill', '#1e293b').text(this.PANEL_B_TITLE);
    note(topB - 12, `One dot per ${rows.length > Number(data.n_samples) ? 'sample × level' : 'sample'} at its median (all cells); dashed line = ${this.REF_LINE_LABEL} (${ref}: median of its samples' medians).`);
    const b = svg.append('g').attr('class', 'sqc-medians').attr('transform', `translate(${margin.left},${topB})`);
    const refMed = Number(data.reference_median);
    const meds = rows.map(r => Number(r.median)).concat(Number.isFinite(refMed) ? [refMed] : []);
    let lo = d3.min(meds), hi = d3.max(meds); const pad = Math.max(0.05, (hi - lo) * 0.15); lo -= pad; hi += pad;
    const yb = d3.scaleLinear().domain([lo, hi]).range([heightB, 0]);
    const xb = d3.scalePoint().domain(levels).range([0, width]).padding(0.5);
    b.append('g').call(d3.axisLeft(yb).ticks(6)).selectAll('text').attr('font-size', '10px');
    b.append('g').attr('transform', `translate(0,${heightB})`).call(d3.axisBottom(xb).tickFormat(l => this._short(l, 14) + (l === ref ? ' (reference)' : ''))).selectAll('text').attr('font-size', '10px');
    b.append('text').attr('transform', 'rotate(-90)').attr('x', -heightB / 2).attr('y', -44).attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#334155').text(this.medianAxisLabel(data));
    b.append('text').attr('x', width / 2).attr('y', heightB + 36).attr('text-anchor', 'middle').attr('font-size', '11px').attr('fill', '#334155').text(`${groupingLabel(data.comparison_var)} (reference first)`);
    if (Number.isFinite(refMed)) {
      b.append('line').attr('class', 'sqc-refline').attr('x1', 0).attr('x2', width).attr('y1', yb(refMed)).attr('y2', yb(refMed)).attr('stroke', '#0f172a').attr('stroke-width', 1.2).attr('stroke-dasharray', '5,3');
      b.append('text').attr('x', width + 6).attr('y', yb(refMed) + 3).attr('font-size', '10px').attr('fill', '#0f172a').text(`${this.REF_LINE_LABEL} (${this._short(ref, 12)}): ${refMed.toFixed(3)}`);
    }
    const step = levels.length > 1 ? xb.step() : width;
    levels.forEach((lev, li) => {
      const inG = rows.map((r, i) => ({ r, i })).filter(o => String(o.r.group) === lev);
      const spread = Math.min(step * 0.6, 16 * Math.max(1, inG.length - 1));
      inG.forEach((o, k) => {
        const cx = xb(lev) + (inG.length > 1 ? -spread / 2 + spread * k / (inG.length - 1) : 0), cy = yb(Number(o.r.median));
        const col = this._color(data, lev, li), flagged = this._flagged(o.r);
        const mark = flagged
          ? b.append('path').attr('class', 'sqc-dot sqc-dot-flag').attr('transform', `translate(${cx},${cy})`).attr('d', d3.symbol().type(d3.symbolDiamond).size(90)()).attr('fill', col).attr('stroke', '#0f172a').attr('stroke-width', 1.5)
          : b.append('circle').attr('class', 'sqc-dot').attr('cx', cx).attr('cy', cy).attr('r', 4.5).attr('fill', col).attr('stroke', '#fff').attr('stroke-width', 0.8);
        mark.append('title').text(`${o.r.sample} · median ${Number(o.r.median).toFixed(3)} · difference from the reference-group median ${this._signed(o.r.diff_from_reference)} ${this.UNITS}${flagged ? ' · ' + [o.r.median_flag === 'flag' ? this.FLAG_MEDIAN : '', o.r.mad_flag === 'flag' ? this.FLAG_MAD : ''].filter(Boolean).join('; ') : ''}`);
      });
    });
  },

  _signed(v, d = 3) { const n = Number(v); return Number.isFinite(n) ? (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(d) : '—'; },

  columns(data) {
    return [
      { key: 'sample', head: data.sample_col === 'omiq_file' ? 'Sample (source file)' : 'Sample (replicate)' },
      { key: 'group', head: groupingLabel(data.comparison_var) },
      { key: 'replicate', head: 'Replicate' },
      { key: 'n_cells', head: 'n cells' },
      { key: 'median', head: `Median (${this.SCALE})` },
      { key: 'mad', head: `MAD (${this.SCALE}; ${this.MAD_NOTE})` },
      { key: 'diff_from_reference', head: `Difference from the reference-group median (${this.UNITS})` },
      { key: 'median_flag', head: `Median vs its own group (flag above ${(data.rules || {}).median_diff} ${this.UNITS}; house rule)` },
      { key: 'mad_flag', head: `MAD vs its own group (flag above ${(data.rules || {}).mad_ratio} × the group's median MAD; house rule)` },
    ];
  },
  // The words shown for a flag value ("flag" / "ok" / "n/a").
  flagText(r, key) {
    const v = r[key];
    if (v === 'n/a') return `${this.NA_ONE_SAMPLE} (one sample in the group)`;
    if (key === 'median_flag') return v === 'flag' ? `${this.FLAG_MEDIAN} (${this._signed(r.diff_from_group)})` : `within ${this._signed(r.diff_from_group)} of its group`;
    const ratio = Number(r.mad_ratio_to_group);
    return v === 'flag' ? `${this.FLAG_MAD} (${ratio.toFixed(2)} ×)` : `${Number.isFinite(ratio) ? ratio.toFixed(2) + ' × its group' : '—'}`;
  },

  renderTable(containerId, data) {
    const el = document.getElementById(containerId);
    const rows = ensureArray(data && data.rows);
    if (!rows.length) { el.innerHTML = ''; return; }
    const esc = this._esc;
    const cols = this.columns(data);
    const cell = (r, c) => {
      if (c.key === 'median' || c.key === 'mad') return Number(r[c.key]).toFixed(3);
      if (c.key === 'n_cells') return Number(r.n_cells).toLocaleString();
      if (c.key === 'diff_from_reference') return String(r.group) === String(data.reference) ? `${this._signed(r.diff_from_reference)} (reference group)` : this._signed(r.diff_from_reference);
      if (c.key === 'median_flag' || c.key === 'mad_flag') return esc(this.flagText(r, c.key));
      return esc(r[c.key]);
    };
    const cls = (r, c) => ((c.key === 'median_flag' || c.key === 'mad_flag') && r[c.key] === 'flag') ? ' class="sqc-flag" style="background:#fffbeb;color:#92400e;font-weight:600;"' : '';
    el.innerHTML = `<p style="font-size:11px;color:#64748b;margin:8px 0 4px;">${esc(data.normalizer)} per sample, all ${Number(data.n_cells).toLocaleString()} cells of the current selection (one value per cell). Descriptive: no test is run. ${esc(this.referenceText(data))} The reference-group median is the median of that group's sample medians (${Number(data.reference_median).toFixed(3)}).</p>
      <table class="stats-table" style="font-size:11px;"><thead><tr>${cols.map(c => `<th>${esc(c.head)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${cols.map(c => `<td${cls(r, c)}>${cell(r, c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <p class="sqc-rules" style="font-size:11px;color:#64748b;margin:6px 0;">${esc(this.rulesText(data))}</p>`;
  },

  // CSV: column names carry the quantity and the scale.
  toCSV(data) {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['sample', data.comparison_var, 'replicate', 'n_cells', `${data.normalizer}_median_arcsinh`, `${data.normalizer}_mad_arcsinh_1.4826xMAD`,
      'diff_from_reference_group_median_arcsinh_units', 'diff_from_own_group_median_arcsinh_units', 'mad_ratio_to_own_group_median_mad',
      'median_flag_house_rule', 'mad_flag_house_rule', 'reference_group', 'reference_source', 'normalizer', 'cofactor'];
    const lines = ensureArray(data.rows).map(r => [q(r.sample), q(r.group), q(r.replicate), r.n_cells, r.median, r.mad, r.diff_from_reference, r.diff_from_group ?? '', r.mad_ratio_to_group ?? '',
      q(r.median_flag), q(r.mad_flag), q(data.reference), q(data.reference_source), q(data.normalizer), data.cofactor ?? ''].join(','));
    return [head.map(q).join(','), ...lines].join('\n');
  },
};
