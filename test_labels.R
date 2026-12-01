# test_labels.R
# Static label checks for the label pass (audit/labels): every corrected
# figure label, header and doc sentence is present and every wrong one is
# absent. Runs from the repo root without the API:
#   Rscript test_labels.R
# One block per finding ID; blocks are appended as each ID is committed.

failures <- 0L
check <- function(ok, label) { ok <- isTRUE(ok); cat(sprintf("  [%s] %s\n", if (ok) "PASS" else "FAIL", label)); if (!ok) failures <<- failures + 1L; invisible(ok) }
src <- new.env()
lines_of <- function(file) { if (is.null(src[[file]])) src[[file]] <- readLines(file, warn = FALSE); src[[file]] }
has   <- function(file, s, n = 1) sum(grepl(s, lines_of(file), fixed = TRUE)) >= n
lacks <- function(file, s)        !any(grepl(s, lines_of(file), fixed = TRUE))
ver_of <- function(file) { idx <- lines_of("frontend/index.html"); m <- regmatches(idx, regexpr(paste0(file, "\\?v=[0-9.]+"), idx)); if (!length(m)) return(numeric_version("0")); numeric_version(sub(".*v=", "", m[1])) }

# ---- L1: violin y axis names the arcsinh value, not a z-score ----
cat("\n--- L1 violin y axis ---\n")
f <- "frontend/js/charts/violinPlot.js"
check(has(f, "'(arcsinh intensity)'") && has(f, "yLabel: `${p.marker} ${yUnit}`"), "violin y-axis labels read 'marker (arcsinh intensity)' (F2: one template for every panel)")
check(lacks(f, "(z-score)"), "no '(z-score)' label remains in violinPlot.js")
check(ver_of("violinPlot.js") >= "1.2.3", "violinPlot.js cache-busting bump (>= 1.2.3)")

# ---- L2: grouped violin subtitle names the Welch t on replicate means ----
cat("\n--- L2 grouped violin subtitle ---\n")
check(lacks(f, "Wilcoxon test per group"), "no fixed 'Wilcoxon test per group' subtitle in violinPlot.js")
check(has(f, "${testName} per group, BH within panel"), "subtitle is built from the payload's test_type (F2: BH within panel)")
check(has("api/R/helpers.R", 'test_type = "Welch t (replicate means)"', 2) && lacks("api/R/helpers.R", 'test_type = "t-test (replicate means)"'),
      "helpers.R test_type reads 'Welch t (replicate means)' in both violin payloads")
check(ver_of("violinPlot.js") >= "1.2.4", "violinPlot.js cache-busting bump (>= 1.2.4)")

# ---- L3: simple violin shows the replicate-level test or says it is not estimable ----
cat("\n--- L3 simple violin test subtitle ---\n")
check(has(f, "replicate-level test not estimable (fewer than 2 replicates per group)"), "simple violin has the not-estimable line")
check(has(f, "const simpleSig = ensureArray(data.significance || []);"), "renderSimple reads data.significance")
check(has("USER_GUIDE.md", "Welch t-test on replicate means"), "USER_GUIDE names the violin test")
check(ver_of("violinPlot.js") >= "1.2.5", "violinPlot.js cache-busting bump (>= 1.2.5)")

# ---- L4 + R20: volcano/forest name the LMM β in arcsinh units and the BH-adjusted p; no fold change anywhere ----
cat("\n--- L4 + R20 volcano / forest labels ---\n")
v <- "frontend/js/charts/volcanoPlot.js"; fo <- "frontend/js/charts/forestPlot.js"
check(has(v, "neg_log10_p: -Math.log10(d[pField])") && has(v, "const pField = usesAdj ? 'p_adj' : 'p.value';"), "volcano y and rule use p_adj (BH) when present")
check(has(v, "LMM β (difference vs reference, arcsinh units)") && has(fo, "LMM β (difference vs reference, arcsinh units)"), "volcano and forest x axes name β in arcsinh units")
check(lacks(v, "'Effect size (β)'") && lacks(fo, "'Effect size (β)'") && lacks(v, "'-log₁₀(p-value)'") && lacks(v, "Significant: p<0.05"), "old 'Effect size (β)', '-log₁₀(p-value)' and 'Significant: p<0.05' labels are gone")
check(has(v, "display cut, not a test"), "volcano subtitle calls |β| > 0.1 a display cut")
for (d in c("README.md", "USER_GUIDE.md", "frontend/js/app.js"))
  check(lacks(d, "fold-change") && lacks(d, "fold change") && lacks(d, "Log₂") && lacks(d, "log₂ fold"), sprintf("%s has no fold-change / log₂ wording", d))
check(has("README.md", "−log₁₀ BH-adjusted p") && has("USER_GUIDE.md", "−log₁₀ BH-adjusted p"), "README and USER_GUIDE describe the volcano as β vs −log₁₀ BH-adjusted p")
check(has("frontend/js/app.js", "The volcano plot shows β (arcsinh units) against −log₁₀ of the BH-adjusted p") && has("frontend/js/app.js", "the volcano against −log₁₀ of the BH-adjusted p"), "both Methods texts carry the volcano sentence")
check(ver_of("volcanoPlot.js") >= "1.2.6" && ver_of("forestPlot.js") >= "1.2.8", "volcanoPlot / forestPlot cache-busting bumps")

# ---- L5: overview summaries are labelled mean ± SD, not box-and-whisker ----
cat("\n--- L5 overview mean ± SD labels ---\n")
o <- "frontend/js/charts/overviewCharts.js"
# (F1 superseded the mean ± SD box: both overview axes now use OverviewCharts.BOX_AXIS_LABEL, checked in the F1 block.)
check(has(o, ".text(OverviewCharts.BOX_AXIS_LABEL)", 2), "both overview y axes use the shared box-plot label")
check(lacks(o, "'Intensity (box = mean ± SD)'") && lacks(o, "'Intensity'"), "old 'Intensity' labels are gone")
check(lacks("frontend/index.html", "not quartiles") && has("frontend/index.html", "box = Q1–Q3 · line = median · whiskers = 5th–95th percentile", 2), "overview headings describe the quantile box (the L5 caveat is retired)")
check(lacks("README.md", "box-and-whisker") && lacks("USER_GUIDE.md", "Box-and-whisker"), "README / USER_GUIDE no longer say box-and-whisker")
check(ver_of("overviewCharts.js") >= "1.2.3", "overviewCharts.js cache-busting bump (>= 1.2.3)")

# ---- L6: heatmap subtitles name the z of group means / the signature z ----
cat("\n--- L6 heatmap subtitles ---\n")
check(has("frontend/js/charts/heatmap.js", "with 2 groups every cell is ±0.71 — read sign, not size"), "heatmap.js subtitle explains the ±0.71 two-group case")
check(lacks("frontend/js/charts/heatmap.js", "Mean z-scores: blue = below global mean"), "old heatmap subtitle is gone")
check(has("frontend/js/app.js", "(group mean − global mean) / global cell SD per marker") && lacks("frontend/js/app.js", "Mean z-scores: blue = depleted"), "signature heatmap subtitle names its quantity")
check(has("frontend/index.html", "read the sign, not the size"), "heatmap tab help says read sign, not size")
check(ver_of("heatmap.js") >= "1.2.3" && ver_of("js/app.js") >= "1.3.12", "heatmap.js / app.js cache-busting bumps")

# ---- L7: positivity GMM curves state their visibility rescaling factor ----
cat("\n--- L7 positivity GMM legend ---\n")
check(has("api/R/phase2.R", "neg_boost_factor = neg_boost") && has("api/R/phase2.R", "pos_boost_factor = pos_boost"), "phase2.R reports the boost factors")
check(has("frontend/js/charts/positivityPlot.js", "for visibility)") && lacks("frontend/js/charts/positivityPlot.js", "' (scaled ×)'"), "legend says ×factor for visibility; old '(scaled ×)' gone")
check(has("frontend/js/charts/positivityPlot.js", "drawn taller than fitted"), "legend footnote says the component is drawn taller than fitted")
check(ver_of("positivityPlot.js") >= "1.2.3", "positivityPlot.js cache-busting bump (>= 1.2.3)")

# ---- L8: graph-clustering titles report clusters found at a resolution, not k ----
cat("\n--- L8 cluster titles ---\n")
check(has("api/R/phase3.R", "resolution = resolution,"), "phase3.R clustering payload carries resolution")
# The k-means diagnostic card legitimately says "K-Means Clustering (k=…)"; only the scatter titles are checked.
check(has("frontend/js/charts/clusterPlot.js", "clusters found (resolution") && lacks("frontend/js/charts/clusterPlot.js", "Clustering (k=${data.n_clusters})"), "clusterPlot.js scatter title: clusters found (resolution …) for graph methods")
check(has("frontend/js/app.js", "clusters found (resolution") && lacks("frontend/js/app.js", "' Clustering (k=' + data.n_clusters"), "app.js scatter title: clusters found (resolution …) for graph methods")
check(ver_of("clusterPlot.js") >= "1.2.3" && ver_of("js/app.js") >= "1.3.13", "clusterPlot.js / app.js cache-busting bumps")

# ---- L9: cluster colors are colorblind-safe and the legend says when the Tol extension is used ----
cat("\n--- L9 cluster palette ---\n")
p <- "frontend/js/utils/palettes.js"
check(has(p, "const CLUSTER_PALETTE_20 = [...OKABE_ITO, ...TOL_EXTENSION];") && has(p, "const EXTENDED_CATEGORICAL_20 = CLUSTER_PALETTE_20;"), "palettes.js defines CLUSTER_PALETTE_20 (Okabe-Ito + Tol) and aliases the extended fallback to it")
check(lacks(p, "'#ef4444'") && lacks("frontend/js/charts/clusterPlot.js", "'#ef4444'") && lacks("frontend/js/app.js", "'#ef4444'"), "no Tailwind red (#ef4444) cluster color remains")
check(has("frontend/js/charts/clusterPlot.js", "const clusterColors = CLUSTER_PALETTE_20;") && has("frontend/js/app.js", "const clusterColors = CLUSTER_PALETTE_20;"), "both cluster scatters use CLUSTER_PALETTE_20")
check(has("frontend/js/charts/clusterPlot.js", ".text(CLUSTER_PALETTE_NOTE)") && has("frontend/js/app.js", ".text(CLUSTER_PALETTE_NOTE)"), "both legends print the Tol-extension note when more than 8 clusters are drawn")
check(ver_of("palettes.js") >= "1.3.1" && ver_of("clusterPlot.js") >= "1.2.4" && ver_of("js/app.js") >= "1.3.14", "palettes / clusterPlot / app cache-busting bumps")

# ---- L10: every default palette is Okabe-Ito ----
cat("\n--- L10 Okabe-Ito defaults ---\n")
for (cf in c("api/R/helpers.R", "frontend/js/app.js", "frontend/js/charts/positivityPlot.js", "frontend/js/charts/gatingPlot.js"))
  check(lacks(cf, "#3B4CC0") && lacks(cf, "#B40426"), sprintf("%s has no coolwarm default", cf))
check(has("api/R/helpers.R", 'okabe_ito <- c("#0072B2", "#D55E00"'), "helpers.R genotype palette starts with Okabe-Ito blue / vermilion")
check(has("frontend/js/app.js", "const defaultColors = OKABE_ITO;", 3) && has("frontend/js/charts/positivityPlot.js", "const defaultColors = OKABE_ITO;") && has("frontend/js/charts/gatingPlot.js", "const defaultColors = OKABE_ITO;"), "all five defaultColors arrays use the shared OKABE_ITO export")
check(has(p, "const DEFAULT_PALETTE = 'Colorblind Safe (Wong)';") && has(p, "let activePalette = DEFAULT_PALETTE;") && has(p, "activePalette === DEFAULT_PALETTE"), "palettes.js default theme is Wong and the server-palette guard follows it")
check(has("frontend/index.html", '<option value="Colorblind Safe (Wong)" selected>'), "theme menu preselects the Okabe-Ito option")
check(ver_of("palettes.js") >= "1.3.2" && ver_of("positivityPlot.js") >= "1.2.4" && ver_of("gatingPlot.js") >= "1.3.6" && ver_of("js/app.js") >= "1.3.15", "L10 cache-busting bumps")

# ---- L11: grouped-CV titles and Methods follow cv_type ----
cat("\n--- L11 grouped-CV split type ---\n")
a <- "frontend/js/app.js"
check(has(a, "Diagnostic accuracy — grouped CV, ${cvType} (LDA)") && lacks(a, "grouped leave-one-sample-out CV (LDA)"), "headline title is built from cv_type")
check(has(a, "leave-one-sample-out up to 10 samples, grouped 5-fold above", 3), "per-stratum heading and both Methods texts state the split rule")
check(has("api/R/statistics.R", "cv_type = r$cv_type,"), "per-stratum rows carry cv_type")
check(has(a, "' · ' + r.cv_type"), "per-stratum Status cell shows the row's cv_type")
check(lacks("frontend/index.html", "grouped CV (leave-one-sample-out)") && has("frontend/index.html", "leave-one-sample-out up to 10 samples, grouped 5-fold above"), "index.html standalone title and help follow the rule")
check(has("USER_GUIDE.md", "leave-one-sample-out up to 10 samples, grouped 5-fold above") && has("README.md", "leave-one-sample-out up to 10 samples, grouped 5-fold above"), "USER_GUIDE and README state the split rule")
check(ver_of("js/app.js") >= "1.3.16", "app.js cache-busting bump (>= 1.3.16)")

# ---- L12: both grouped-CV cards state their feature set ----
cat("\n--- L12 grouped-CV feature set ---\n")
check(has("api/R/statistics.R", "features_used = safe_I(predictor_cols), n_features = length(predictor_cols)"), "run_diagnostic_cv returns features_used / n_features")
check(has("api/R/statistics.R", "level, on the same \","), "per-stratum note names the feature set")
check(has(a, "Feature set: <strong>${ensureArray(cv.features_used).length || '?'} features</strong>"), "headline footer prints the feature set")
check(has(a, "' selected features</strong>"), "standalone card prints its own feature set")
check(has("frontend/index.html", "each result states its feature set"), "standalone help says why the two numbers can differ")
check(ver_of("js/app.js") >= "1.3.17", "app.js cache-busting bump (>= 1.3.17)")

# ---- L13: intensity labels name the arcsinh scale ----
cat("\n--- L13 arcsinh intensity labels ---\n")
check(has("frontend/js/charts/ridgePlot.js", "data.marker + ' (arcsinh intensity)'") && lacks("frontend/js/charts/ridgePlot.js", "data.marker + ' intensity'"), "ridge x-axis fallback names the arcsinh scale")
check(has("frontend/index.html", "<h2>Marker Distributions (arcsinh intensity)</h2>") && lacks("frontend/index.html", "<h2>Marker Expression</h2>"), "violin heading names the arcsinh intensity")
check(has("frontend/index.html", "── Marker (arcsinh intensity) ──") && lacks("frontend/index.html", "fluorescence intensity (FeaturePlot)"), "UMAP colour menu and help name the arcsinh intensity")
check(has("README.md", "arcsinh-transformed fluorescence intensity") && has("USER_GUIDE.md", "arcsinh-transformed fluorescence intensity") && lacks("README.md", "| Fluorescence intensity |") && lacks("USER_GUIDE.md", "| Fluorescence intensity |"), "schema tables say arcsinh-transformed fluorescence intensity")
check(lacks("README.md", "mean-expression heatmap"), "README heatmap line no longer says mean-expression")
check(has(a, "All marker intensities enter EpiFlow arcsinh-transformed") && has(a, "intensities were arcsinh-transformed before import"), "both Methods texts open with the scale sentence")
check(lacks("api/R/plumber.R", "Raw phase-resolved intensity"), "plumber.R comment no longer calls arcsinh values raw")
check(ver_of("ridgePlot.js") >= "1.2.4" && ver_of("js/app.js") >= "1.3.18", "ridgePlot / app cache-busting bumps")

# ---- R6: KS D stays; KS p and BH-adjusted KS p leave the all-markers payload ----
cat("\n--- R6 KS p ---\n")
check(has("api/R/statistics.R", "lmm_results$ks_d               <- ks_d_v") && lacks("api/R/statistics.R", "ks_p_value") && lacks("api/R/statistics.R", "ks_p_v"), "statistics.R keeps ks_d and no longer builds ks_p_value")
check(lacks("api/R/plumber.R", "ks_p_adj"), "plumber.R no longer BH-adjusts a KS p")
check(has(a, "KS D (cell-level, exploratory)"), "all-markers table header labels KS D as cell-level, exploratory")
mh <- "frontend/js/charts/markerHeatmap.js"
check(lacks(mh, "ks_p_adj") && lacks(mh, "ks_p_value") && has(mh, "getSig = () => false;"), "marker heatmap KS view reads no KS p and draws no stars")
check(has(mh, "no significance marks: KS D is a cell-level, descriptive statistic"), "marker heatmap KS legend says no significance marks")
check(lacks("test_serializer_precision.R", "ks_p_value"), "serializer test no longer expects a KS p field")
check(ver_of("markerHeatmap.js") >= "1.2.5", "markerHeatmap.js cache-busting bump (>= 1.2.5)")
check(ver_of("js/app.js") >= "1.3.19", "app.js cache-busting bump (>= 1.3.19)")

# ---- R9: Cliff's delta subsample is seeded ----
cat("\n--- R9 Cliff's delta seed ---\n")
p2 <- lines_of("api/R/phase2.R")
i_s1 <- grep("s1 <- if (n1 > 3000) sample(g1, 3000) else g1", p2, fixed = TRUE)
check(length(i_s1) == 1 && any(grepl("set.seed(42)", p2[max(1, i_s1 - 3):i_s1], fixed = TRUE)), "set.seed(42) within 3 lines before the Cliff's delta sample()")

# ---- R10: reachable 400, one version source, no unseeded legacy UMAP ----
cat("\n--- R10 ---\n")
pl <- lines_of("api/R/plumber.R")
i_up <- grep("@post /api/upload", pl, fixed = TRUE)
check(length(i_up) == 1 && any(startsWith(pl[i_up:(i_up + 4)], "function(req, res)")), "upload endpoint signature is function(req, res)")
check(has("api/R/plumber.R", 'EPIFLOW_VERSION <- "') && has("api/R/plumber.R", "version = EPIFLOW_VERSION") && lacks("api/R/plumber.R", 'version = "1.1.0"'), "health reports EPIFLOW_VERSION (no literal)")
check(has("api/R/plumber.R", "app_version = EPIFLOW_VERSION"), "/api/metadata echoes app_version")
check(lacks("api/R/plumber.R", "@post /api/dimred/umap") && lacks("frontend/js/api.js", "dimred/umap"), "legacy /api/dimred/umap endpoint and wrapper are gone")
ver_lit <- "[0-9]+\\.[0-9]+\\.[0-9]+"
check(!any(grepl(paste0("EpiFlow D3 v", ver_lit), lines_of("frontend/index.html"))) && !any(grepl(paste0("D3 v", ver_lit), lines_of("frontend/js/app.js"))) && !any(grepl(paste0("EpiFlow D3 v", ver_lit), lines_of("frontend/js/app.js"))),
      "no app-version literal in index.html or app.js")
check(has(a, "async loadVersion()") && has(a, "querySelectorAll('.app-version')") && has("frontend/index.html", 'class="app-version"', 3), "frontend fills badge, About line and footer from health.version")
# API-side: when the local API is up, its health version equals EPIFLOW_VERSION in plumber.R — never a literal.
ver_src <- sub('.*EPIFLOW_VERSION <- "([^"]+)".*', "\\1", grep('^EPIFLOW_VERSION <- "', pl, value = TRUE)[1])
hv <- tryCatch({ con <- url(paste0(Sys.getenv("EPIFLOW_API", "http://127.0.0.1:8000"), "/api/health")); on.exit(close(con)); j <- paste(readLines(con, warn = FALSE), collapse = "")
  # The health serializer unboxes (R10): version must arrive as a scalar string, not a one-element array.
  m <- regmatches(j, regexpr('"version":"[0-9.]+"', j)); if (!length(m)) NA_character_ else gsub('[^0-9.]', "", sub('"version":', "", m)) }, error = function(e) NA_character_)
if (is.na(hv)) cat("  [SKIP] API not reachable; health-version check skipped\n") else check(identical(hv, ver_src), sprintf("/api/health version (%s) equals EPIFLOW_VERSION in plumber.R (%s)", hv, ver_src))
check(ver_of("js/api.js") >= "1.2.5" && ver_of("js/app.js") >= "1.3.20", "api.js / app.js cache-busting bumps")

# ---- L14: ridge scale toggle, axis label and help text use one wording ----
cat("\n--- L14 ridge scale wording ---\n")
s_std <- "standardized per marker (median / MAD; MAD = median absolute deviation)"; s_raw <- "arcsinh intensity (as imported)"
check(has("frontend/index.html", s_std, 2) && has("frontend/index.html", s_raw, 2), "toggle options and help text carry both scale labels")
check(has("api/R/helpers.R", paste0('"', s_std, '"')) && has("api/R/helpers.R", paste0('"', s_raw, '"')), "helpers.R x_label strings match the toggle")
check(lacks("frontend/index.html", "raw (arcsinh)") && lacks("frontend/index.html", "per-marker (median/MAD)") && lacks("api/R/helpers.R", "Standardized intensity (per-marker, median/MAD)"), "old 'raw (arcsinh)' / 'per-marker (median/MAD)' labels are gone")

# ---- L15: ridge n counts distinct cells, labelled "n = … cells" ----
cat("\n--- L15 ridge n ---\n")
rp <- "frontend/js/charts/ridgePlot.js"
check(has(rp, "n = ${Number(dens.n).toLocaleString()} cells") && has(rp, "n = ${Number(sc.n).toLocaleString()} cells") && lacks(rp, "n=${"), "ridge labels read 'n = … cells' (row label, tooltip, sub-curves)")
check(has("api/R/helpers.R", "row_entry(mk, md$value, subs, dplyr::n_distinct(md$cell_id))") && has("api/R/helpers.R", "row_entry(gr, gd$value, subs, dplyr::n_distinct(gd$cell_id))") && has("api/R/helpers.R", "n = dplyr::n_distinct(s$cell_id)", 2),
      "compute_ridge_overlay counts distinct cell_id for group rows and sub-curves")
check(ver_of("ridgePlot.js") >= "1.2.5", "ridgePlot.js cache-busting bump (>= 1.2.5)")
# Live: on the example (2 genotypes x 3 replicates x 600 cells x 5 markers) every ridge n is a cell count (1,800), not 9,000 rows.
api_base <- Sys.getenv("EPIFLOW_API", "http://127.0.0.1:8000")
live <- tryCatch({ suppressPackageStartupMessages({ library(httr); library(jsonlite) })
  ex <- fromJSON(content(POST(paste0(api_base, "/api/example"), body = list(preset = "ipsc_npc", cells_per_rep = 600, seed = 4242L), encode = "json", timeout(120)), as = "text", encoding = "UTF-8"), simplifyVector = FALSE)
  md <- fromJSON(content(GET(paste0(api_base, "/api/metadata/", ex$session_id)), as = "text", encoding = "UTF-8"), simplifyVector = FALSE)
  ov <- fromJSON(content(POST(paste0(api_base, "/api/viz/ridge/", ex$session_id), body = list(markers = as.list(unlist(ex$h3_markers)), group_by = "genotype", color_by = "marker", scale_mode = "raw"), encode = "json", timeout(120)), as = "text", encoding = "UTF-8"), simplifyVector = FALSE)
  sg <- fromJSON(content(POST(paste0(api_base, "/api/viz/ridge/", ex$session_id), body = list(marker = unlist(ex$h3_markers)[1], group_by = "genotype", color_by = "genotype"), encode = "json", timeout(120)), as = "text", encoding = "UTF-8"), simplifyVector = FALSE)
  list(md = md, ov = ov, sg = sg) }, error = function(e) NULL)
if (is.null(live)) cat("  [SKIP] API not reachable; live ridge-n check skipped\n") else {
  n_total <- as.integer(live$md$n_cells); n_groups <- length(live$ov$densities)
  ov_n <- vapply(live$ov$densities, function(d) as.integer(unlist(d$n)), integer(1))
  sub_n <- unlist(lapply(live$ov$densities, function(d) vapply(d$sub_colors, function(s) as.integer(unlist(s$n)), integer(1))))
  check(n_groups == 2 && all(ov_n == n_total / n_groups) && sum(ov_n) == n_total, sprintf("overlay ridge: n per genotype = %s = metadata n_cells / 2 (rows would be 5x)", paste(ov_n, collapse = ", ")))
  check(all(sub_n == n_total / n_groups), "overlay sub-curves (one per marker): n = cells of that genotype")
  check(identical(live$ov$x_label, "arcsinh intensity (as imported)"), "overlay x_label carries the L14 wording")
  sg_n <- vapply(live$sg$densities, function(d) as.integer(unlist(d$n)), integer(1))
  check(length(sg_n) == 2 && all(sg_n == n_total / n_groups), sprintf("single-marker ridge: n per genotype = %s", paste(sg_n, collapse = ", ")))
}

# ---- L16: per-cell mark intensity, not "epigenetic shifts / signatures"; no "WT vs mutant" in generic text ----
cat("\n--- L16 per-cell mark intensity wording ---\n")
for (d in c("frontend/index.html", "README.md", "USER_GUIDE.md")) {
  dl <- tolower(lines_of(d))
  check(!any(grepl("epigenetic shift", dl, fixed = TRUE)) && !any(grepl("epigenetic signature", dl, fixed = TRUE)) && !any(grepl("wt vs mutant", dl, fixed = TRUE)) && !any(grepl("mutant", dl, fixed = TRUE)),
        sprintf("%s: no 'epigenetic shift/signature', 'WT vs mutant' or 'mutant'", d))
}
check(has("frontend/index.html", "overlapping curves show the between-group difference in per-cell mark intensity for that population"), "ridge tip names per-cell mark intensity")
check(has("README.md", "mean per-cell mark intensity") && has("USER_GUIDE.md", "mean per-cell mark intensity"), "README and USER_GUIDE signatures lines say mean per-cell mark intensity")
check(lacks("USER_GUIDE.md", "epigenetic landscape") && lacks("USER_GUIDE.md", "mean-expression heatmap"), "USER_GUIDE heatmap line no longer says mean-expression / epigenetic landscape")

# ---- F1: overview box plots (Q1–Q3; whiskers 5th–95th percentile) — never "Tukey", never mean ± SD ----
cat("\n--- F1 overview box-plot labels ---\n")
oc <- "frontend/js/charts/overviewCharts.js"
check(has(oc, "BOX_AXIS_LABEL: 'arcsinh intensity'"), "overview y-axis label is 'arcsinh intensity' (quantity + scale; the box encoding is in the legend and heading)")
check(has(oc, ".text('Q1–Q3')") && has(oc, ".text('5th–95th pct')") && has(oc, "['rect', 'Q1–Q3'], ['line', 'Median'], ['whisker', '5th–95th pct'], ['dot', 'Mean']"), "both overview legends spell out the box encoding")
check(lacks(oc, "mean ± 1 SD") && lacks("frontend/index.html", "mean ± 1 SD") && lacks(oc, "renderMarkerDistByCond"), "no mean ± SD box or by-condition renderer remains")
check(has("frontend/index.html", "Marker distribution (all cells)") && has("frontend/index.html", 'id="overview-split"') && has("frontend/index.html", "hover for n cells and n replicates"), "overview headings, Split-by select and n-cells/n-replicates hint present")
# "Tukey HSD" (the positivity post-hoc test) is a real Tukey procedure and may appear; the box plot never may.
no_tukey_box <- function(f_) { l <- lines_of(f_); !any(grepl("Tukey", l, fixed = TRUE) & !grepl("Tukey HSD", l, fixed = TRUE)) }
for (f_ in c("frontend/index.html", oc, "README.md", "USER_GUIDE.md", "DECISIONS.md", "frontend/js/app.js"))
  check(no_tukey_box(f_), sprintf("%s never calls the box plot Tukey (only 'Tukey HSD' allowed)", f_))
check(has(a, "Overview marker summaries are box plots (Q1–Q3; whiskers 5th–95th percentile; dot = mean)") && has(a, "Marker summaries are box plots (Q1–Q3; whiskers 5th–95th percentile; dot = mean)"), "both Methods texts describe the overview box plots")
check(has(a, "'overview-marker-dist', 'overview-marker-dist-cond'"), "HTML report includes the split marker-distribution chart")
check(ver_of("overviewCharts.js") >= "1.3.1" && ver_of("js/app.js") >= "1.3.21", "overviewCharts / app cache-busting bumps")

# ---- F2: violin small multiples — labels name quantity + scale; BH within panel ----
cat("\n--- F2 violin small multiples ---\n")
vp <- "frontend/js/charts/violinPlot.js"
check(has(vp, "? (sa ? '(standardized, median / MAD; axis truncated at 1st–99th pct)' : '(standardized, median / MAD)')") && has(vp, ": '(arcsinh intensity)';") && has(vp, "yLabel: `${p.marker} ${yUnit}`"), "violin y label = marker + scale, and names the 1st–99th pct truncation on the shared axis")
# F2 follow-up: shared axis truncation, the median/MAD caveat, grouped n labels, grouped subtitle
check(has(vp, "sharedDomain = [q01, q99 + r * 0.12];") && has(vp, ".attr('width', width).attr('height', height);", 2), "shared axis uses the pooled 1st–99th pct and both panel clips cut the tails")
check(has("frontend/index.html", "1st–99th percentile of the pooled standardized values") && has("frontend/index.html", "mostly-negative marker such as Caspase3"), "help text states the truncation and the median/MAD caveat for mostly-negative markers")
check(has(vp, "n per group = cells per ${geom.colorType || 'colour level'}, in legend order") && has(vp, "`n = ${parts.join(' · ')}`"), "grouped panels: one n label per group plus a legend line (no colliding per-violin labels)")
check(has(vp, ".attr('class', 'violin-panel-subtitle')") && has(vp, "sigList.forEach(st => {"), "grouped panel renders the BH-within-panel subtitle and the per-group significance brackets")
check(has(vp, "per group, BH within panel: * p<0.05, ** p<0.01, *** p<0.001") && lacks(vp, "BH across groups"), "grouped subtitle says BH within panel")
check(has("frontend/index.html", "y: independent per panel (arcsinh intensity)") && has("frontend/index.html", "y: shared, standardized per marker (median / MAD; MAD = median absolute deviation)"), "violin scale select options name both scales")
check(has("frontend/index.html", 'id="violin-marker-checks"') && lacks("frontend/index.html", 'id="violin-marker"') && has("frontend/index.html", "BH is applied <strong>within the panel</strong>"), "violin checklist present, single select gone, help text says BH within panel")
check(has(a, "BH correction is applied within each panel, not across panels") && has(a, "BH within panel, not across panels"), "both Methods texts state BH within panel")
check(lacks(a, "'violin-marker'") && has(a, "#violin-marker-checks input:checked"), "app.js reads the violin checklist")
check(ver_of("violinPlot.js") >= "1.3.0" && ver_of("js/app.js") >= "1.3.22", "violinPlot / app cache-busting bumps")

# ---- R33: overview count charts group by, and are labelled with, the sidebar comparison variable ----
cat("\n--- R33 overview count charts follow the comparison variable ---\n")
ix <- "frontend/index.html"
check(has(ix, 'class="overview-comp-label"', 5), "five overview headings carry the comparison-variable span")
check(lacks(ix, "Cells per Condition") && lacks(ix, "(by condition)") && lacks(ix, "Condition × Cell Cycle"), "no fixed 'Condition' wording remains in the overview headings")
check(has(a, "EpiFlowAPI.getOverview({ comparison_var: compVar, stratify_by: stratifyBy })"), "loadOverview sends the sidebar comparison variable")
check(has(a, "`Cells per ${condLabel}`") && has(a, "document.querySelectorAll('.overview-comp-label')"), "bar-chart title and heading spans name the variable")
check(has("api/R/plumber.R", 'comp_var <- g$col') && has("api/R/plumber.R", 'dplyr::count(.data[[comp_var]]', 5) && lacks("api/R/plumber.R", 'dplyr::count(.data[[geno_col]]'), "overview endpoint groups every count by comparison_var (R34: resolved through .resolve_grouping)")
check(has(oc, "getColorScale(condCol || 'genotype', conditions") && has(oc, "`${compLabel} levels`"), "grouped bars coloured by the comparison variable; the levels card names it")
check(has("USER_GUIDE.md", "Cell counts by the comparison variable") && has("README.md", "cell counts by the comparison variable"), "USER_GUIDE and README say 'by the comparison variable'")
check(ver_of("overviewCharts.js") >= "1.3.2" && ver_of("js/app.js") >= "1.3.23", "overviewCharts / app cache-busting bumps")

# ---- F3: gating colour dimension, contours per level, level × quadrant purity table ----
cat("\n--- F3 gating colour labels ---\n")
gp <- "frontend/js/charts/gatingPlot.js"
check(has("frontend/index.html", 'id="gate-color"') && has("frontend/js/app.js", "'gate-color':       { prefix: 'Color:'"), "gating has a Color-by select built from the shared list")
check(has(gp, ".text(`colour: ${colorLabel}`)") && has(gp, "· colour = ${colorLabel} ·"), "legend is titled with the colour variable and the subtitle names it")
check(has(gp, "% of level (row) · % of quadrant = purity (column)") && has(gp, "% of quadrant is the purity of that level in that gate; % of level is its yield from that level."), "level × quadrant table heading and note say yield vs purity")
check(has(gp, "if (colorStats.length && colorStats.length <= 3) {"), "on-plot percentages only up to 3 colour levels")
check(has("frontend/index.html", "% of quadrant, the purity a sorter would see") && has("USER_GUIDE.md", "% of quadrant (purity)"), "help text and USER_GUIDE describe purity")
check(ver_of("gatingPlot.js") >= "1.3.8" && ver_of("js/app.js") >= "1.3.34", "gatingPlot / app cache-busting bumps")
# F3 follow-up: legend outside the plot (right, inside the SVG), capped at 12; quadrant labels in the corners
check(has(gp, ".attr('class', 'gate-legend')") && has(gp, ".attr('transform', `translate(${margin.left + size + 20}, ${margin.top})`);") && has(gp, "const totalW = size + margin.left + margin.right + legendW;"),
      "gating legend is a gate-legend group to the right of the plot; the SVG widens by the legend")
check(has(gp, "const LEGEND_MAX = 12;") && has(gp, ".text(`+ ${legendMore} more (see table)`);"), "legend capped at 12 entries with '+ n more (see table)'")
check(has(gp, "Q1: [size - PAD, 18, 'end'],") && has(gp, "Q2: [PAD, 18, 'start'],") && has(gp, "Q3: [PAD, size - PAD, 'start'],") && has(gp, "Q4: [size - PAD, size - PAD, 'end']"),
      "quadrant labels pinned to the four plot corners")
check(ver_of("gatingPlot.js") >= "1.3.9", "gatingPlot.js cache-busting bump (>= 1.3.9)")

# ---- R21: data contract — legacy warning and contract line in the data summary ----
cat("\n--- R21 data contract labels ---\n")
check(has("api/R/helpers.R", 'EPIFLOW_LEGACY_WARNING <- paste(') && has("api/R/helpers.R", '"No data-contract attributes: this file predates the Import tab (converter v5.1 or earlier),"'),
      "loader defines the legacy warning naming the Import tab and the converter version")
check(has(a, "_contractLine(dc) {") && has(a, "Legacy file.</strong>") && has(a, '<span class="stat-label">Scale:</span> ${dc.value_scale'),
      "data summary shows the legacy warning or the scale / cofactor-rule / source line")
check(has(a, "${this._contractLine(meta.data_contract)}") && ver_of("js/app.js") >= "1.3.35", "data summary renders the contract line; app.js bumped")

# ---- F4: Import tab — help text, DNA histogram axis, QC wording, docs ----
cat("\n--- F4 Import tab labels ---\n")
im <- "frontend/js/import.js"
check(has("frontend/index.html", 'src="js/import.js?v=') && has("frontend/index.html", "import an OmiQ export (CSV) from the sidebar"), "index.html loads import.js and the welcome text names the Import tab")
check(has(im, "Before you import: unmixing and scaling") && has(im, "(Nguyen 2013)") && has(im, "(Parks 2006)") && has(im, "(Roederer 2001)") && has(im, "(Ferrer-Font 2020)"),
      "the R32 help text 'Before you import: unmixing and scaling' with its four references is on the tab")
check(has(im, "`FxCycle (arcsinh intensity, cofactor ${c})`") && has(im, "`phH3 (arcsinh intensity, cofactor ${cph})`"), "DNA and phH3 histogram axes name the quantity and its scale with the cofactor")
check(has(im, "'FxCycle aligned (arcsinh, G0/G1 mode = 0)'") && has(im, "'phH3 (arcsinh intensity)'"), "pooled scatter axes name quantity and scale")
check(has(im, "G1 peak CV (FWHM; flagged above 10 %)") && has(im, "G2−G1 peak spacing (expected ln 2 ≈ 0.69; flagged outside 0.55–0.85)") && has(im, "CV of G1 modes across samples (> 8 % MODERATE, > 15 % HIGH)") &&
      has(im, "Ki67 median in G2/M vs G0/G1 (should be higher)") && lacks(im, "CyclinD1") && lacks("api/R/import.R", "CyclinD1"), "QC table header states every check and its rule; CyclinD1 is gone")
check(has(im, "G2/M assigned by the ln 2 rule; G2 not resolved as a peak in") && has(im, "treat fractions as approximate"), "the result card carries the ln 2 / G2-not-resolved caveat with the G1 CV")
check(has(im, "Drag the G2/M (dashed) or phH3 (dotted) line to set a manual threshold; the rule switches to manual."), "scatter note explains the draggable thresholds and the manual rule")
# F4c follow-up 2: banner, legend, line styles, scatter title, phH3 auto placeholder, landing order, badges, provenance
check(has(im, "<strong>G2/M applied: ${esc(applied)}</strong>") && has(im, "mean G1 peak CV <strong>${fmt(prev.g1_peak_cv_mean, 1)} %</strong>") && has(im, "(valley requested; no G2 peak to find)"),
      "the step-4 banner names the rule actually applied and the G1 CV (never a fixed string)")
check(has(im, "g1: { color: '#0072B2', dash: null, label: 'G0/G1 mode (solid)' }") && has(im, "g2: { color: '#D55E00', dash: '6,3', label: 'G2/M threshold (dashed)' }") && has(im, "ph3: { color: '#CC79A7', dash: '2,3', label: 'phH3 threshold (dotted)' }") && has(im, "function legendStrip(id = 'imp-cc-legend')") && has(im, "legendStrip('imp-result-legend')"),
      "one legend strip per view (distinct ids): Okabe-Ito lines, solid / dashed / dotted")
check(has(im, ".text('DNA aligned per sample (G0/G1 mode = 0) vs phH3')") && has(im, "// G1 mode = 0 (solid)"), "scatter title and the solid G1 line at x = 0")
check(has(im, "ph3Field.placeholder = `auto ${Number(prev.ph3_threshold).toFixed(2)}`"), "phH3 field shows the valley rule's value as 'auto 5.xx' until edited")
check(has(im, "upload.insertAdjacentElement('beforebegin', div);") && has(im, "Import OmiQ export (CSV)"), "landing: the Import card is inserted before 'Upload .rds'")
check(has(im, "class=\"imp-row\"") || has(im, "row.className = 'imp-row'"), "per-sample rows (DNA and phH3 side by side, badges at the row end)")
check(has(a, "'<i class=\"fas fa-file-import\"></i> IMPORTED'") && has(a, "'<i class=\"fas fa-exclamation-triangle\"></i> LEGACY'"), "IMPORTED / LEGACY badge after load")
check(has(a, "<h2>Import provenance</h2>", 2) && has(a, "No provenance recorded (file predates the Import tab)") && has(a, "sections.push(this._provenanceSection(meta.data_contract));"),
      "HTML report has an Import provenance section (legacy sentence when no contract)")
check(has("api/R/import.R", "omiq_import_log <- function(contract, summary)") && has("api/R/plumber.R", 'file.path(dir, "result_import_log.md")') && has(im, "_import_log.md"),
      "the run writes <name>_import_log.md beside the .rds and the tab offers it")
check(ver_of("js/import.js") >= "1.2.1" && ver_of("js/app.js") >= "1.3.37", "import / app cache-busting bumps")
check(lacks(im, "getElementById('imp-dna-hist')") && file.exists("test_import_headless.R") && file.exists("tools/cdp_smoke.py"), "no write to the retired #imp-dna-hist container; the headless browser test exists")
check(has(im, "1.4826 × MAD of the blank's raw values") && has(im, "ln 2 midpoint when no G2 peak") && has(im, "single replicate"), "cofactor, G2/M and single-replicate wording present")
check(has("USER_GUIDE.md", "### Preparing Your Data: the Import tab") && has("USER_GUIDE.md", "ln 2 midpoint") && has("README.md", "**Import tab**") && has("LOCAL_DEV.md", "EPIFLOW_OMIQ_FIXTURES"),
      "USER_GUIDE, README and LOCAL_DEV describe the Import tab and the fixture variable")
check(ver_of("js/api.js") >= "1.3.0" && ver_of("js/app.js") >= "1.3.36", "api / app cache-busting bumps")

# ---- N1: Staining QC (the normalizer channel) ----
cat("\n--- N1 Staining QC labels ---\n")
q <- "frontend/js/charts/stainingQC.js"
check(has(q, "SCALE: 'arcsinh intensity'") && has(q, "return `${data.normalizer} (${this.SCALE}${Number.isFinite(c) && c > 0 ? `, cofactor ${c}` : ''})`;"),
      "panel A x axis names the quantity and its scale: '<normalizer> (arcsinh intensity, cofactor <c>)'")
check(has(q, "return `${sample}, grouped by ${groupingLabel(data.comparison_var)}`;") && has(q, "'Sample (source file)'", 2) && has(q, "'Sample (replicate)'", 2),
      "panel A y axis names what a row is (sample = source file or replicate) and the comparison variable")
check(has(q, "Density of all ${Number(data.n_cells).toLocaleString()} cells in the current selection, one ridge per ${unit}; ${this.SUBTITLE_TAIL}") &&
      has(q, "SUBTITLE_TAIL: 'each ridge scaled to its own maximum; tick = median.'") &&
      has(q, "X_RANGE_NOTE: 'x axis limited to the 0.5th–99.5th percentile of all cells; n, median and MAD use all cells. Marks are not normalized to this channel.'"),
      "subtitle: all cells, what a ridge is, its scaling, the median tick, the percentile x range, and that no mark is normalized")
check(has(q, "`Reference group: ${data.reference} (set in the sidebar).`") && has(q, "`Reference group: ${data.reference} (Auto: the first level alphabetically; choose the reference group in the sidebar).`") && has(q, ".text(this.referenceText(data));"),
      "the plot states which group is the reference and whether it came from the sidebar or from Auto")
check(has(q, "PANEL_B_TITLE: 'Sample medians by group'") && has(q, "medianAxisLabel(data) { return `Sample median of ${this.xLabel(data)}`; }") && has(q, ".text(this.medianAxisLabel(data));") &&
      has(q, ".text(`${groupingLabel(data.comparison_var)} (reference first)`);") && has(q, "REF_LINE_LABEL: 'reference-group median'") && has(q, "dashed line = ${this.REF_LINE_LABEL}"),
      "panel B: title, y axis 'Sample median of <normalizer> (arcsinh intensity, cofactor <c>)', x axis names the comparison variable, the reference line is named")
check(has(q, ".text(groupingLabel(data.comparison_var));") && has(q, ".text('median of the sample');") && has(q, ".text('sample median (lower panel)');") && has(q, ".text(this.REF_LINE_LABEL);") &&
      has(q, "FLAG_LEGEND: 'differs from the other samples of its group (house rule)'"),
      "legend: comparison variable, median tick, dot, flagged marker (worded neutrally, house rule), reference line")
check(has(q, "{ key: 'median', head: `Median (${this.SCALE})` }") && has(q, "{ key: 'mad', head: `MAD (${this.SCALE}; ${this.MAD_NOTE})` }") && has(q, "MAD_NOTE: '1.4826 × median absolute deviation'") && has(q, "{ key: 'n_cells', head: 'n cells' }") &&
      has(q, "{ key: 'diff_from_reference', head: `Difference from the reference-group median (${this.UNITS})` }") && has(q, "UNITS: 'arcsinh units'"),
      "table headers: n cells, Median, MAD (with its definition), Difference from the reference-group median (arcsinh units)")
check(has(q, "FLAG_MEDIAN: 'median differs from the other samples of its group'") && has(q, "FLAG_MAD: 'spread (MAD) differs from the other samples of its group'") && has(q, "house rule)` }", 2) && has(q, "NA_ONE_SAMPLE: 'n/a'") &&
      has(q, "Flags are house rules, not tests:") && has(q, "A difference between groups is reported (difference from the reference-group median) and never flagged: it can be biology."),
      "flags: neutral wording, labelled house rules, n/a for a one-sample group, and the between-group statement")
check(lacks(q, "outlier") && lacks(q, "bad sample") && lacks(q, "failed") && lacks(q, "abnormal"), "no judgemental flag wording (outlier / bad / failed / abnormal)")
check(has(q, "`${data.normalizer}_median_arcsinh`") && has(q, "`${data.normalizer}_mad_arcsinh_1.4826xMAD`") && has(q, "'diff_from_reference_group_median_arcsinh_units'") && has(q, "'median_flag_house_rule', 'mad_flag_house_rule', 'reference_group', 'reference_source'"),
      "CSV column names carry the quantity, the scale, the house-rule label and the reference")
check(lacks(q, "p-value") && lacks(q, "p_value") && lacks(q, "p.value") && has(q, "Descriptive: no test is run."), "the view shows no p-value and says it is descriptive")
h <- lines_of("api/R/helpers.R"); i0 <- grep("^compute_staining_qc <- function", h); i1 <- i0 + which(h[i0:length(h)] == "}")[1] - 1
body <- h[i0:i1]
check(length(i0) == 1 && !any(grepl("sample\\(|sample\\.int|slice_sample|sample_n", body)) && any(grepl("stats::median(d$value[sel_of(i)])", body, fixed = TRUE)) && any(grepl("stats::mad(d$value[sel_of(i)])", body, fixed = TRUE)),
      "compute_staining_qc draws no subsample: n, median and MAD on every cell of the row")
check(has("api/R/helpers.R", "STAINING_QC_MAD_RATIO <- 1.3") && has("api/R/helpers.R", "STAINING_QC_MEDIAN_DIFF <- 0.2") && has("api/R/helpers.R", "stats::quantile(d$value, c(0.005, 0.995))") &&
      has("DECISIONS.md", "house rules") && has("DECISIONS.md", "1.3 × the median MAD of its own group"),
      "the two thresholds are named constants, the x range is the 0.5th-99.5th percentile, and DECISIONS.md records the house rules")
ix <- "frontend/index.html"
check(has(ix, '<button class="tab-btn" data-tab="stainingqc" style="display:none;">') && has(ix, 'id="panel-stainingqc"') && has(ix, "no mark is normalized to it") && has(ix, "MAD (1.4826 × median absolute deviation)") &&
      has(ix, "house rules") && has(ix, "never flagged"),
      "index.html: the Staining QC tab (hidden without a normalizer) and its help text, including the flag rules")
check(has("frontend/js/import.js", "normalizer: 'normalizer (total H3 / H4)'") && has("frontend/js/import.js", "kept out of every marker list"), "Import tab: the role list names the normalizer and what it means")
a <- "frontend/js/app.js"
check(has(a, "row('Normalizer channel', ") && has(a, "· normalizer: ${this._escHtml(ensureArray(dc.normalizer_channel).join(', ')) || 'none'}"), "sidebar line and report name the normalizer, or 'none'")
check(has(a, "`<option value=\"${this._escHtml(n)}\">${this._escHtml(n)}</option>`") && has(a, "const row = (k, v) => `<tr><td><strong>${k}</strong></td><td>${esc(v)}</td></tr>`;") && lacks(a, "`<option value=\"${n}\">${n}</option>`"),
      "the normalizer name is escaped wherever app.js writes it into HTML (option tags, sidebar line, report row)")
check(ver_of("stainingQC.js") >= "1.0.0" && ver_of("import.js") >= "1.2.4" && ver_of("app.js") >= "1.3.38" && ver_of("api.js") >= "1.3.3", "cache-busting: stainingQC.js present, import.js / app.js / api.js bumped")

cat(sprintf("\n%s: %d failure(s)\n", if (failures == 0) "ALL PASS" else "FAILURES", failures))
quit(status = if (failures == 0) 0 else 1)
