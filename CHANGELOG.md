# Changelog

Earlier release notes: `CHANGELOG_v1.2.0.md`. Finding IDs (R1 …, L1 …) refer to
the September 2026 publication audit; each has an entry in `DECISIONS.md`.

## EpiFlow D3 v1.8.0 — 2026-12-02

Total H3 becomes a normalizer with its own QC view; replicate-level tests are
guarded in one place; the Volcano tab is removed. Findings N1, R47, R48, R50a,
S8 (`DECISIONS.md`).

### Behaviour changes
- **R50a** The Volcano tab is removed, with its exports, its report section,
  its Methods wording and the |β| > 0.1 display rule. The forest plot and the
  Statistics table are the display for all-markers results.
- **R48** With fewer than 2 replicates in any compared group, no replicate-level
  p-value, adjusted p or confidence interval is returned by the single-marker
  LMM, marker detail, cell-cycle markers, cell cycle, the replicate-level
  correlation p or the per-identity consistency LMM (the all-markers LMM
  already refused). Each shows one message instead. A stratified LMM no longer
  reports a stratum in which a group has a single replicate.
- **N1** A file imported from 1.8.0 on keeps total H3 / H4 out of the marker
  lists. Files imported earlier still list it as a phenotypic marker;
  re-import to get the role.

### Added
- **N1** Channel role "normalizer" for total H3 / H4: transformed with its own
  cofactor, stored as a per-cell column, stamped as `normalizer_channel`, never
  among the H3 marks or phenotypic markers. The Import tab's channel table lets
  the user change any measured channel's role. New "Staining QC" tab: density
  per sample, one dot per sample at its median against the reference-group
  median, and a table (n cells, median, MAD, difference from the reference
  group, two house-rule flags against the sample's own group). No mark is
  normalized to the channel.
- **S8** `tools/predeploy_check.sh`: builds the image and tests it as uid 10001
  before `docker compose up` (deploy flow in HANDOFF.md).
- Tests: `test_normalizer_gates.R`, `test_titration_tab.R`,
  `test_replicate_guard.R`.

### Fixed
- **R47** The Titration tab posted to the static file server when the page was
  opened at 127.0.0.1 and showed a JSON parse error. It now uses the shared API
  address, reports a non-JSON or non-2xx answer with its status and endpoint,
  and says when a file has no concentration series or no negative population.
- The import result card printed "blank excluded: [object Object]" for an
  export without a blank.

### Not in this release
R49 (replicate-level cell-cycle fractions replacing the pooled-cell chi-square,
which is still shown when every group has 2 or more replicates), R50b
(violins), N2 (gate paths as columns), S7, S6b, L18: see HANDOFF.md.

## EpiFlow D3 v1.7.2 — 2026-12-01

Hotfix. 1.7.1 on the droplet could not create a session: every upload and
the demo returned "500 - Internal server error".

### Fixed
- **S1 (follow-up)** `generate_session_id()` opened `/dev/urandom` with a plain
  `file()` connection. That worked on macOS (where the tests ran) and failed in
  the Linux container, and neither fallback package is in the image. It now
  opens the device with `raw = TRUE`, then tries `readBin()` on the path, then
  the kernel's random UUID, then sodium / openssl. Lesson recorded in
  DECISIONS.md: the test suite must run inside the built image before a deploy.

## EpiFlow D3 v1.7.1 — 2026-12-01

Security and upload pass (findings S1–S5, U1–U5, D1; `DECISIONS.md`). No
statistic changes. Not yet run against R when committed: run
`Rscript test_security_upload.R` and `Rscript test_omiq_import.R` before merging.

### Security
- **S1** Session ids come from the OS entropy pool. They were drawn with
  `sample()` after fixed `set.seed()` calls: every demo call returned the same
  id, and an upload above the ingest cap got a computable one.
- **S2** The signature-consistency LMM is fit on fixed column names; marker and
  column names from an uploaded file are no longer pasted into a formula.
- **S3** Upload temp files are deleted; evicting an import deletes its directory.
- **S4** The API container runs as user `epiflow`, not root.
- **S5** nginx sends HSTS, nosniff, frame and referrer headers and rate-limits
  each client (20 requests / s on the API, 12 uploads / min). `/api/health`
  no longer reports the R version.

### Import upload
- **U1–U5** The export is gzipped in the browser (about 4x smaller) with a
  progress readout, decompressed on the server with a size bound, parsed once
  (`data.table::fread`, cached) instead of on every step, and the tab states
  the 500,000-cell ingest cap with the per-file count that fits.
- **D1 / R41** Scaling CSV rows are matched on the primary name when the
  secondary label differs; `in_scaling_csv` now reports a real match.

## EpiFlow D3 v1.7.0 — 2026-10-02

The Import tab (F4): EpiFlow builds its own `.rds` from an OmiQ export and
replaces the Shiny converter.

### Added
- **F4 — Import tab.** Inputs: the raw OmiQ export (a scaled export is
  back-transformed with the Scaling CSV, or kept with cofactor "unknown"),
  the OmiQ Scaling CSV, and a required sample sheet (file → condition,
  genotype, replicate; identity from a value or a filter column; one blank).
  Per-channel `asinh(x / cofactor)` with the cofactor matched on the literal
  `Primary___Secondary` name; cofactor panel with the OmiQ value beside the
  blank-spread suggestion (1.4826 × MAD of the blank's raw values; stained
  negative mode, flagged weaker, without a blank); DNA stored at its own
  cofactor and gated at `dna_gating_cofactor`; cell-cycle gating ported from
  the converter (per-sample G0/G1 alignment, G2/M by the valley between the
  G1 and G2 peaks with the ln 2 midpoint as the fallback, explicit percentile
  or manual; data-driven phH3 threshold; optional S phase); per-sample QC
  (G1 peak CV, G2−G1 spacing vs ln 2, G1-mode CV, Ki67 check); the blank
  excluded from groups; a one-replicate group blocks export unless
  confirmed; progress endpoint; result card; download `.rds` and
  `<name>_import_log.md`; load into EpiFlow. Help text "Before you import:
  unmixing and scaling" (R32).
- **R21 — Data contract.** Attributes stamped on the `.rds` (schema version,
  value scale, cofactors and rules, DNA cofactors, source, workflow,
  importer version, import date, instrument, panel, sample sheet,
  cell-cycle gating with QC, n_cells_source / n_cells_kept / ingest_seed)
  are read before any dplyr step and echoed in every ingest response and
  `/api/metadata`; legacy files load with a warning and cofactor "unknown";
  `.cofactor_required()` guards cofactor-dependent features. The HTML
  report gains "Import provenance"; loaded files are badged IMPORTED or
  LEGACY.
- Fixtures: `tests/fixtures/omiq/` (2,000-row subsamples of OmiQ workflow
  183012389097095 tasks 38 / 39 / 42 / 43 and the task-29 Scaling CSV, with
  a sample sheet); full exports under `OMIQ/` (`EPIFLOW_OMIQ_FIXTURES`).

### Tests
`test_data_contract.R`, `test_omiq_import.R` (90 checks; full export when
available), `test_import_headless.R` (real Chrome over DevTools,
`tools/cdp_smoke.py`), `test_grouping_options.R` extended, F4 / R21 blocks in
`test_labels.R`.

### Still open
R32 (3) the c/2–2c sensitivity check; R8, R11, R12, R15, R16, R19, R22–R24,
R26, R29, R30; L17; cross_genotype alias removal (one release after 1.6.0).

## EpiFlow D3 v1.6.1 — 2026-10-02

- **F3** — Gating plot coloured by any label: the comparison variable
  (default), a metadata column, a gate population, a named cluster identity,
  or the last unapplied clustering run (`color_by` on `/api/phase2/gating`;
  the clustering endpoint stores its run in the session). Density contours
  are drawn per colour level; on-plot percentages for up to 3 levels. New
  level × quadrant table with % of level (yield) and % of quadrant (purity),
  computed on all cells. Statistics stay on the comparison variable.
- Tests: `test_gating_color.R`; F3 block in `test_labels.R`.

## EpiFlow D3 v1.6.0 — 2026-10-02

- **R34** — Every grouping, colour-by, stratify-by, split-by and ML-target
  control is built from one shared list (`frontend/js/utils/grouping.js`):
  the sidebar comparison variable first, then genotype, identity, cell_cycle,
  replicate, every metadata column, and gate_population / cluster_identity
  while applied. Every endpoint that groups cells takes the column from the
  request (its own key, else `comparison_var`, else the genotype column),
  validates it and echoes it; nothing defaults to genotype silently. Tabs:
  Ridge, Violin, Heatmap, Cell Cycle, Correlation (replicate-level block is
  replicate × comparison variable), Positivity, Gating, PCA / UMAP /
  Clustering (`meta_cols`: only the columns the colour controls can show;
  UMAP split and the clustering composition table follow the comparison
  variable — `cross_comparison`, with `cross_genotype` kept as an alias for
  one release), Statistics / Forest / Diagnostic, ML (target defaults to the
  comparison variable; circularity warning for every feature-derived target).
  Volcano re-renders the last Statistics run; Titration groups by dose and
  identity by design — unchanged.
- Tests: `test_grouping_options.R` (V8 + static), `test_comparison_var_everywhere.R`
  (one block per tab on a fixture whose `condition` column crosses genotype).

## EpiFlow D3 v1.5.1 — 2026-10-01

- **R33** — Overview count charts, cross table, "levels" card and the default
  marker-distribution split group by the sidebar comparison variable
  (`comparison_var` on `/api/data/overview`; headings name the variable); they
  grouped by genotype regardless.

## EpiFlow D3 v1.5.0 — 2026-10-01

The first feature release after the audit (branch `features/overview-violin`):
the two "usefulness" features from the audit doc, a parallel all-markers LMM,
and the axis-label convention written into CLAUDE.md.

### Added
- **F1 — Overview marker summaries as box plots.** `/api/data/overview` takes
  `stratify_by` (genotype, identity, cell cycle, replicate, any metadata
  column, gate population / cluster while applied) and returns, per marker ×
  level, q05 / q25 / median / q75 / q95 / mean / n cells / n replicates at
  full precision. Both overview charts draw box = Q1–Q3, line = median,
  whiskers = 5th–95th percentile, dot = mean, with a tooltip giving the
  quantiles, n cells and n replicates (a single-replicate level is flagged);
  a "Split by" select drives the second chart. The mean ± SD box (L5) is
  retired. The y axis reads "arcsinh intensity"; the encoding is in the
  legend and heading. Never called a Tukey box: these whiskers are
  percentiles, not 1.5 × IQR.
- **F2 — Violin small multiples.** The Violin tab draws one panel per ticked
  marker into a single SVG (lettered, ≤ 3 columns), all panels sharing the
  group order and, in grouped mode, the colour levels and one legend. The y
  axis is the imported arcsinh intensity per panel, or — "shared,
  standardized per marker (median / MAD)" — one axis over the 1st–99th
  percentile of the pooled standardized values with the tails clipped (the
  label says so). Each panel's Welch t on replicate means runs per panel;
  **BH is within panel, never across panels** (subtitle and Methods say so).
  Grouped panels print one n label per group. Help text notes that median /
  MAD on a mostly-negative marker (Caspase3) is the negative population's
  width, so standardized values are not comparable across such markers.
- **R31 — Parallel all-markers LMM.** `run_all_markers_lmm` fits markers
  across `EPIFLOW_CORES` workers (`parallel::mclapply`; default
  `detectCores() − 1`; 1 = serial / Windows). Results are identical to the
  serial run to 1e-12; 416k cells × 5 markers: 10.3 s → 4.1 s on 4 workers.
  Production is pinned at `EPIFLOW_CORES=1` until per-worker memory is
  checked on the droplet.

### Changed
- CLAUDE.md: every plot axis names the quantity **and its scale**;
  `test_labels.R` gets a check for each new chart.
- `/api/viz/violin` accepts `markers` (vector) and `scale_mode`; a single
  `marker` still works. `/api/data/overview` serializes at full precision and
  no longer returns `marker_stats_by_cond`.
- The ridge overlay's median / MAD standardization is now
  `.robust_standardize_long()`, shared with the violin tab (ridge output unchanged).

### Logged (open)
- **L17** — gating plot axes name the marker only; add "(arcsinh intensity)".
- **R32** — Import tab: per-channel arcsinh cofactor suggestions (logicle-style,
  flowVS), stamped into the `.rds` with the rule name, plus a c/2 – 2c
  sensitivity check; manual lists which statistics are cofactor-invariant.
- **R21 validation note** — OmiQ's scaled export is reproduced by
  `asinh(raw / cofactor)` with per-channel cofactors from the Scaling CSV
  (max |diff| 9e-5); cofactors differ by channel (6000 / 600 / 1000 / 400).
- Gate Finder design note: CellCnn, citrus and MASC deferred until a patient
  cohort exists (they need tens of samples).

### Tests
New: `test_overview_quantiles.R`, `test_violin_panels.R`, `test_lmm_parallel.R`.
All eleven audit suites (the `test_*.R` scripts with a PASS/FAIL verdict) pass
against the local API; the older informational scripts run clean, except
`test_ridge_all_markers.R`, which still calls the pre-1.2 name
`compute_ridge_all_markers()` (renamed to `compute_ridge_overlay()`) and has
been stale since v1.2.0 — logged under open items, not touched here.

## EpiFlow D3 v1.4.2 — 2026-09-25

Two ridge-plot label findings from the v1.4.1 browser check (branch
`fix/ridge-labels`).

- **L14** — The ridge scale toggle, its axis label and the tab help read
  "arcsinh intensity (as imported)" and "standardized per marker (median /
  MAD; MAD = median absolute deviation)" (were "raw (arcsinh)" and
  "per-marker (median/MAD)").
- **L15** — The ridge "n" counts distinct cells per group and is labelled
  "n = … cells"; it counted long-format rows (cells × markers: 693,570 shown
  for 138,714 HBVP cells).
- Logged open: **R31** — `run_all_markers_lmm` fits markers sequentially on
  one core; parallelize across markers (`parallel::mclapply`, cores from
  `EPIFLOW_CORES`, default `detectCores() − 1`) keeping order and seeds
  identical. To be planned with the F1/F2 session.

## EpiFlow D3 v1.4.1 — 2026-09-25

The publication-audit release. No `v1.4.0` tag exists in this repository; the
previously deployed build was 1.3.4, and everything below is what changed
since it (branches `audit/gating`, `audit/diagnostic`, `audit/contrasts`,
`audit/stratified-cv`, `audit/labels`). The biological replicate is the unit
of inference everywhere a p-value is shown; every axis, subtitle and header
names the quantity actually plotted and the test actually computed.

### Rigor — findings closed
- **R1 + R2** — Quadrant gating: statistics run on all cells (subsample only
  the displayed points; thresholds quantized to 4 dp so the wire value is the
  gating value, R13); the replicate-level quadrant tests (Welch t on
  per-replicate fractions, Δ pp with 95% CI, BH across quadrants) are the
  primary result, the cell-level chi-square is summarized by Cramér's V only.
- **R3** — Diagnostic panel headlines the grouped leave-one-sample-out CV
  (LDA; k of n samples correct with an exact binomial CI, per-sample table);
  cell-level MANOVA replaced by an exact PERMANOVA on per-replicate mean
  profiles (Anderson 2001; R² first; smallest attainable p stated); the
  cell-split LDA is labelled exploratory.
- **R4** — Differential correlation is a Welch t on per-replicate Fisher z
  for every group pair (one BH family); Δz with 95% CI is the tested effect,
  Δr is descriptive; per-replicate r drawn as points; composition caveat
  (Aarts et al. 2014). The pooled-cell r with replicate-N Fisher SE is gone.
- **R5** — All pairwise LMM contrasts use Satterthwaite t via emmeans (with
  `lmerTest.limit` raised, so no silent z fallback above 3,000 cells); every
  contrast carries a 95% t interval on its own df.
- **R6** — The cell-level KS p and its BH adjustment no longer travel with
  the all-markers table; KS D stays, labelled cell-level/exploratory.
- **R7** — The phantom "Cohen's d CI" caution note is gone; d is labelled
  β / cell-level pooled SD (arcsinh units), no interval.
- **R9** — Cliff's delta subsample is seeded.
- **R10** — Empty upload returns 400; `EPIFLOW_VERSION` is the single version
  source (health, metadata, badge, footers, report); the unseeded legacy
  `/api/dimred/umap` endpoint is removed.
- **R14** — Statistics endpoints serialize at full precision with NA → null;
  p-values render through one `fmtP` (no more `0` for p ≈ 2e-5).
- **R17 + R18** — LMM endpoints report the underlying fit reason;
  stratifying by the comparison variable is a clear error and the dropdowns
  prevent it.
- **R20** — Volcano plots LMM β (arcsinh units) against −log₁₀ BH-adjusted p;
  forest and volcano axes and the docs name the quantity (no fold change is
  computed).
- **R25** — Every LMM row reports Satterthwaite df, design df
  (samples − groups), singularity and ICC; rows whose df exceed the design df
  by more than 0.5 are flagged.
- **R27** — Statistics results carry the settings they were run with and grey
  out when a setting changes; the HTML report drops UI hints and unrun
  sections and scales charts to full width.
- **R28** — The grouped CV runs per stratum (identity, cell cycle, gate,
  cluster) with a not-estimable guard and per-stratum exact CIs.

### Labels — findings closed (L1–L13)
Violin y axis is the arcsinh intensity (L1); grouped-violin subtitle names the
Welch t on replicate means (L2); the simple violin shows its replicate-level
test (L3); volcano docs and axes (L4); overview summaries are mean ± SD, not
box-and-whisker (L5); heatmap subtitles name the z of group means (L6);
positivity GMM legend states the visibility rescaling factor (L7); Louvain /
Leiden titles report clusters found at a resolution (L8); cluster colours are
Okabe-Ito plus the Tol extension (L9); every default palette is Okabe-Ito
(L10); grouped-CV titles follow `cv_type` (L11); both grouped-CV cards state
their feature set (L12); every intensity axis, heading and schema line says
"arcsinh intensity" (L13).

### Release prep
- `EPIFLOW_VERSION` 1.4.1; CORS allowlist defaults to
  `https://epiflow.serranolab.org` (`*` only when set explicitly for local
  dev); `deploy/` files reconciled with the root Dockerfile and compose
  (emmeans, igraph, leiden, viridisLite, libglpk-dev, CORS env).
- New test suites: `test_gating_subsample.R`, `test_diagnostic_cv.R`,
  `test_serializer_precision.R`, `test_lmm_errors.R`, `test_lmm_contrasts.R`,
  `test_corr_diff.R`, `test_diagnostic_stratified.R`, `test_labels.R`.

### Still open (see DECISIONS.md)
R8, R11, R12, R15, R16, R19, R21, R22, R23, R24, R26, R29, R30.
