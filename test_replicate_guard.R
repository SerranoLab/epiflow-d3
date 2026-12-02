# test_replicate_guard.R
# Run from the repo root with the local API up (LOCAL_DEV.md, T1):
#   Rscript test_replicate_guard.R
#
# R48: a replicate-level test needs at least 2 replicates in every compared
#      group. One guard (.replicate_guard, helpers.R) serves /api/stats/lmm,
#      /api/stats/all-markers, /api/stats/marker-detail, /api/viz/cellcycle,
#      /api/viz/cellcycle-markers, /api/stats/correlation (replicate-level p)
#      and /api/ml/signatures-diagnostic (per-identity LMM), with one message. When it fails the
#      payload carries no p-value, adjusted p or confidence interval, and the
#      frontend shows the message. Found on Exp 123 (six doses, N = 1): the
#      single-marker LMM returned p-values with df 0.007 and CI of +/- 8e189.
#
# Blocks 0x run in-process; 1x need the API. Exp 123 (unpublished, git-ignored
# fixture) prints [SKIP] when absent; the NPC fixture (N = 4) is tracked.

suppressPackageStartupMessages({ library(httr); library(jsonlite); library(rlang); library(dplyr) })
BASE <- Sys.getenv("EPIFLOW_API", "http://localhost:8000")
FIX  <- "tests/fixtures/omiq"
failures <- 0L
check <- function(ok, label) { ok <- isTRUE(ok); cat(sprintf("  [%s] %s\n", if (ok) "PASS" else "FAIL", label)); if (!ok) failures <<- failures + 1L; invisible(ok) }
chr <- function(x) as.character(unlist(x)); num <- function(x) as.numeric(unlist(x))
tx <- function(r) content(r, as = "text", encoding = "UTF-8")
source("api/R/helpers.R"); source("api/R/statistics.R")

# groups x replicates x cells, two marks, two phases; one row per cell and mark
mk_data <- function(groups, n_rep, n_cell = 150, seed = 1) {
  set.seed(seed)
  cells <- do.call(rbind, lapply(seq_along(groups), function(gi) do.call(rbind, lapply(seq_len(n_rep), function(r)
    data.frame(genotype = groups[gi], replicate = paste0(groups[gi], "_r", r), identity = "All",
               cell_cycle = sample(c("G0/G1", "G2"), n_cell, TRUE, prob = c(0.7 - 0.05 * gi, 0.3 + 0.05 * gi)), shift = 0.2 * gi + rnorm(1, 0, 0.05), stringsAsFactors = FALSE)))))
  cells$cell_id <- seq_len(nrow(cells)); cells$Pax6 <- rnorm(nrow(cells))
  long <- rbind(transform(cells, H3PTM = "H3K27ac", value = rnorm(nrow(cells), 2 + shift, 0.4)), transform(cells, H3PTM = "H3K9me3", value = rnorm(nrow(cells), 1.5, 0.4)))
  long$shift <- NULL; long
}
MSG <- .replicate_guard_message(1)
P_RE <- '"(p\\.value|p_value|p_adj|p_adjusted|p_adj\\.value|ci_lo|ci_hi|conf\\.low|conf\\.high)":\\[?-?[0-9]'
has_p <- function(txt) grepl(P_RE, txt)

cat("\n--- 01. the guard: at least 2 replicates in every compared group ---\n")
d1 <- mk_data(c("A", "B", "C"), 1); d2 <- mk_data(c("A", "B"), 2); d21 <- rbind(mk_data(c("A"), 2), mk_data(c("B"), 1, seed = 2))
d21$cell_id <- rep(seq_len(nrow(d21) / 2), 2)
check(identical(.replicates_per_group(d1, "genotype"), c(A = 1L, B = 1L, C = 1L)) && identical(.replicates_per_group(d2, "genotype"), c(A = 2L, B = 2L)), "replicates are counted per group as distinct replicate labels")
g1 <- .replicate_guard(d1, "genotype")
check(is.list(g1) && isTRUE(g1$needs_replicates) && identical(g1$error, MSG) && identical(unlist(g1$replicates_per_group), c(A = 1L, B = 1L, C = 1L)), "N = 1: the guard returns the message and the replicate count per group")
check(grepl("fewer than 2 biological replicates per group (minimum observed: 1)", MSG, fixed = TRUE) && grepl("no p-values are reported", MSG, fixed = TRUE), "the message is the all-markers LMM's sentence")
check(is.null(.replicate_guard(d2, "genotype")), "N = 2 in every group: the guard passes")
check(!is.null(.replicate_guard(d21, "genotype")) && identical(unlist(.replicate_guard(d21, "genotype")$replicates_per_group), c(A = 2L, B = 1L)), "one group with a single replicate is enough to fail (2 vs 1)")
check(!is.null(.replicate_guard(d2, "replicate")), "comparing by replicate itself (one replicate per level) fails the guard")
pl <- readLines("api/R/plumber.R", warn = FALSE)
check(sum(grepl(".replicate_guard(store$filtered_data", pl, fixed = TRUE)) == 3 && sum(grepl("fewer than 2 biological replicates", pl, fixed = TRUE)) == 0,
      "plumber.R calls the guard in the three LMM endpoints and no longer carries its own copy of the message")

cat("\n--- 02. cell-cycle functions: no p-value leaves when the guard fails ---\n")
m1 <- compute_cycle_marker_analysis(d1, phase = "all", comparison_var = "genotype")
check(length(m1$stats) == 0 && identical(m1$stats_note, MSG) && isTRUE(m1$needs_replicates) && nrow(m1$summary) == 6 && length(m1$violins) == 6,
      "cell-cycle markers, 3 groups x 1 replicate: no test (Kruskal-Wallis ran before), the message instead, summaries and violins kept")
m1b <- compute_cycle_marker_analysis(mk_data(c("A", "B"), 1), phase = "all", comparison_var = "genotype")
check(length(m1b$stats) == 0 && identical(m1b$stats_note, MSG), "cell-cycle markers, 2 groups x 1 replicate: no test, and now the message (the table was silently empty before)")
m2 <- compute_cycle_marker_analysis(d2, phase = "all", comparison_var = "genotype")
check(is.data.frame(m2$stats) && nrow(m2$stats) == 2 && all(is.finite(m2$stats$p_value)) && all(is.finite(m2$stats$p_adjusted)) && is.null(m2$stats_note), "cell-cycle markers, 2 x 2 replicates: tests reported as before")
c1 <- compute_cycle_distribution(d1, "genotype")
check(is.null(c1$chi_square$p_value) && is.null(c1$chi_square$phase_tests) && is.finite(c1$chi_square$cramers_v) && identical(c1$replicate_note, MSG) && nrow(c1$proportions) == 6,
      "cell cycle, N = 1: no p-value and no per-phase tests; Cramer's V and the proportions stay as description, with the message")
c2 <- compute_cycle_distribution(d2, "genotype")
check(is.finite(c2$chi_square$p_value) && length(c2$chi_square$phase_tests) == 2 && is.null(c2$replicate_note), "cell cycle, 2 x 2 replicates: unchanged")

cat("\n--- 03. LMM functions: a stratum with one replicate of a group is not fit ---\n")
ds <- mk_data(c("A", "B"), 2, n_cell = 300); ds$identity <- ifelse(ds$replicate == "B_r2", "X", sample(c("X", "Y"), nrow(ds), TRUE))   # stratum Y has B_r1 only
ds$identity <- ave(ds$identity, ds$cell_id, FUN = function(v) v[1])
st <- fit_stratified_lmm(ds, "H3K27ac", stratify_by = "identity", comparison_var = "genotype")
check(is.data.frame(st) && nrow(st) > 0 && all(st$subset == "X") && all(is.finite(st$p.value)), "stratified LMM: the stratum with 2 replicates per group is fit; the stratum with 1 replicate of B is not")
only_y <- fit_stratified_lmm(ds[ds$identity == "Y", ], "H3K27ac", comparison_var = "genotype")
check(nrow(only_y) == 0 && grepl("fewer than 2 replicates in group(s) B (1)", .lmm_reason(only_y), fixed = TRUE), "the reason names the group and its replicate count")
pw <- lmm_pairwise(ds, "H3K27ac", stratify_by = "identity", comparison_var = "genotype")
check(is.data.frame(pw) && nrow(pw) >= 1 && all(pw$subset == "X"), "pairwise contrasts follow the same rule per stratum")
ex <- fit_stratified_lmm(d1, "H3K27ac", comparison_var = "genotype", use_cells_as_replicates = TRUE)
check(nrow(ex) > 0 && all(grepl("exploratory", ex$model_type)), "'cells as replicates' is a separate, exploratory model and is not blocked by the guard")

cat("\n--- 04. the two remaining replicate-level p-values: correlation and per-identity consistency ---\n")
k1 <- compute_correlations(d1, c("H3K27ac", "H3K9me3"), comparison_var = "genotype")
check(is.null(k1$replicate_p_values) && identical(k1$replicate_note, MSG) && isTRUE(k1$needs_replicates) && !is.null(k1$replicate_matrix),
      "correlation, 3 groups x 1 replicate: no replicate-level p matrix, the message; the replicate-level r matrix stays as description")
k3 <- compute_correlations(mk_data(c("A", "B", "C", "D"), 1), c("H3K27ac", "H3K9me3"), comparison_var = "genotype")
check(is.null(k3$replicate_p_values) && identical(k3$replicate_note, MSG), "correlation, 4 groups x 1 replicate (4 rows: a p was computed here before): no p")
k2 <- compute_correlations(d2, c("H3K27ac", "H3K9me3"), comparison_var = "genotype")
check(is.data.frame(k2$replicate_p_values) && is.finite(k2$replicate_p_values$H3K9me3[1]) && is.null(k2$needs_replicates), "correlation, 2 x 2 replicates: the replicate-level p is reported as before")
dg <- function(d) compute_signatures_diagnostic(d, target_var = "genotype", h3_markers = c("H3K27ac", "H3K9me3"))
s1 <- dg(mk_data(c("A", "B"), 1))
check(length(s1$consistency) == 0 && identical(s1$consistency_note, MSG) && isTRUE(s1$consistency_needs_replicates), "signatures-diagnostic, N = 1: no per-identity LMM, the message")
s2 <- dg(d2)
check(length(s2$consistency) == 2 && all(vapply(s2$consistency, function(x) is.finite(x$p_value), logical(1))) && is.null(s2$consistency_note), "signatures-diagnostic, 2 x 2: the per-identity LMMs are reported as before")
s3 <- dg(ds)
check(setequal(vapply(s3$consistency, `[[`, "", "identity"), "X") && grepl("Not tested (fewer than 2 replicates in a compared group within the identity): Y", s3$consistency_note, fixed = TRUE),
      "signatures-diagnostic: an identity with one replicate of a group is skipped and named; the other identity is tested")

# ================================================================== over HTTP
up_rds <- function(df) { f <- tempfile(fileext = ".rds"); saveRDS(df, f); fromJSON(tx(POST(paste0(BASE, "/api/upload"), body = list(file = upload_file(f)), encode = "multipart", timeout(300))), simplifyVector = FALSE)$session_id }
raw_post <- function(path, body = list()) {
  r <- tryCatch(POST(paste0(BASE, path), body = body, encode = "json", timeout(900)), error = function(e) NULL)
  if (is.null(r)) { cat("\nCannot reach the API at", BASE, "- start it first (LOCAL_DEV.md step 1).\n"); quit(status = 2) }
  tx(r)
}
endpoints <- function(sid, cv, marker, extra = list()) {
  b <- c(list(comparison_var = cv), extra)
  out <- list(lmm = raw_post(paste0("/api/stats/lmm/", sid), c(b, list(marker = marker))), all = raw_post(paste0("/api/stats/all-markers/", sid), b),
              detail = raw_post(paste0("/api/stats/marker-detail/", sid), c(b, list(marker = marker))), cc = raw_post(paste0("/api/viz/cellcycle/", sid), b),
              ccm = raw_post(paste0("/api/viz/cellcycle-markers/", sid), b))
  c(out, list(json = lapply(out, fromJSON, simplifyVector = FALSE)))
}
expect_refused <- function(e, label) {
  j <- e$json
  check(identical(chr(j$lmm$error), MSG) && identical(chr(j$all$error), MSG) && isTRUE(j$lmm$needs_replicates) && is.null(j$lmm$results),
        paste0(label, ": /api/stats/lmm and /api/stats/all-markers both answer the one message, with no results"))
  check(length(j$detail$pairwise) == 0 && identical(chr(j$detail$pairwise_note), MSG) && isTRUE(j$detail$needs_replicates) && grepl("insufficient replicates", chr(j$detail$emd$test)),
        paste0(label, ": /api/stats/marker-detail has no contrasts, the message as its note, and the EMD test says 'insufficient replicates'"))
  check(length(j$ccm$stats) == 0 && identical(chr(j$ccm$stats_note), MSG) && length(j$ccm$summary) > 0, paste0(label, ": /api/viz/cellcycle-markers has no tests, the message, and still its summaries"))
  check(is.null(j$cc$chi_square$p_value) && identical(chr(j$cc$replicate_note), MSG) && length(j$cc$proportions) > 0, paste0(label, ": /api/viz/cellcycle has no p-value, the message, and still its proportions"))
  where <- names(Filter(isTRUE, lapply(e[c("lmm", "all", "detail", "cc", "ccm")], has_p)))
  check(length(where) == 0, paste0(label, ": no p-value, adjusted p or confidence interval anywhere in the five payloads", if (length(where)) paste0(" (found in: ", paste(where, collapse = ", "), ")") else ""))
}

cat("\n--- 11. synthetic N = 1 over HTTP (3 groups, then 2 groups) ---\n")
expect_refused(endpoints(up_rds(d1), "genotype", "H3K27ac"), "3 groups x 1 replicate")
expect_refused(endpoints(up_rds(mk_data(c("A", "B"), 1)), "genotype", "H3K27ac"), "2 groups x 1 replicate")
expect_refused(endpoints(up_rds(d21), "genotype", "H3K27ac"), "2 vs 1 replicates")
ec <- fromJSON(raw_post(paste0("/api/stats/lmm/", up_rds(d1)), list(comparison_var = "genotype", marker = "H3K27ac", use_cells_as_replicates = TRUE)), simplifyVector = FALSE)
check(is.null(ec$error) && length(ec$results) > 0 && grepl("exploratory", chr(ec$results[[1]]$model_type)), "'Use cells as replicates' still returns its model, labelled exploratory")

cat("\n--- 12. synthetic N = 2 over HTTP: the tests run ---\n")
e2 <- endpoints(up_rds(d2), "genotype", "H3K27ac"); j2 <- e2$json
check(is.null(j2$lmm$error) && is.finite(num(j2$lmm$results[[1]]$p.value)) && is.null(j2$all$error) && length(j2$detail$pairwise) >= 1 && length(chr(j2$detail$pairwise_note)) == 0 && !isTRUE(j2$detail$needs_replicates) &&
      length(j2$ccm$stats) == 2 && is.null(j2$ccm$stats_note) && is.finite(num(j2$cc$chi_square$p_value)) && is.null(j2$cc$replicate_note),
      "2 x 2 replicates: LMM, all-markers, pairwise, cell-cycle markers and cell cycle all report, with no guard note")

cat("\n--- 13. Exp 123 PBMC titration fixture (six doses, N = 1) ---\n")
imp <- function(pre, sheet, scaling, body) {
  u <- fromJSON(tx(POST(paste0(BASE, "/api/import/upload"), body = list(raw = upload_file(file.path(FIX, pre)), scaling = upload_file(file.path(FIX, scaling)), sample_sheet = upload_file(file.path(FIX, sheet))), encode = "multipart", timeout(300))))
  invisible(raw_post(paste0("/api/import/inspect/", u$import_id))); invisible(raw_post(paste0("/api/import/run/", u$import_id), body))
  repeat { p <- fromJSON(tx(GET(paste0(BASE, "/api/import/progress/", u$import_id), timeout(60)))); if (isTRUE(p$done) || !is.null(p$error)) break; Sys.sleep(0.3) }
  fromJSON(raw_post(paste0("/api/import/result/", u$import_id), list(action = "load")), simplifyVector = FALSE)
}
if (!file.exists(file.path(FIX, "exp123_raw.csv"))) cat("  [SKIP] tests/fixtures/omiq/exp123_* not found (unpublished, git-ignored)\n") else {
  lx <- imp("exp123_raw.csv", "exp123_sample_sheet.csv", "exp123_scaling.csv", list(dna_cofactor = 600, confirm_single_replicate = TRUE))
  check(is.null(lx$error) && length(chr(lx$replicates)) == 1 && length(chr(lx$condition_levels)) == 6, "imported: six dose levels, one replicate")
  expect_refused(endpoints(chr(lx$session_id), "condition", "H3K27ac"), "Exp 123 by dose")
  invisible(raw_post(paste0("/api/filter/", chr(lx$session_id)), list(conditions = list("1.00x", "0.125x"))))
  expect_refused(endpoints(chr(lx$session_id), "condition", "H3K27ac"), "Exp 123, two doses")
}

cat("\n--- 14. NPC fixture (2 genotypes x 4 replicates): the tests run ---\n")
ln <- imp("npc_blank_raw.csv", "npc_sample_sheet.csv", "npc_scaling.csv", list())
en <- endpoints(chr(ln$session_id), "genotype", "H3K27ac"); jn <- en$json
check(is.null(jn$lmm$error) && is.finite(num(jn$lmm$results[[1]]$p.value)) && is.finite(num(jn$lmm$results[[1]]$ci_lo)) && is.null(jn$lmm$needs_replicates), "N = 4: /api/stats/lmm reports its estimate, CI and p")
check(is.null(jn$all$error) && length(jn$all$results) == 6, "N = 4: /api/stats/all-markers reports six marks")
check(length(jn$detail$pairwise) == 1 && is.finite(num(jn$detail$pairwise[[1]]$p.value)) && !isTRUE(jn$detail$needs_replicates), "N = 4: /api/stats/marker-detail reports the contrast")
check(length(jn$ccm$stats) == 6 && all(grepl("t-test (n=4+4 replicates)", chr(lapply(jn$ccm$stats, `[[`, "test")), fixed = TRUE)) && is.null(jn$ccm$stats_note), "N = 4: /api/viz/cellcycle-markers runs its replicate-level t-tests (4 + 4)")
check(is.finite(num(jn$cc$chi_square$p_value)) && length(jn$cc$chi_square$phase_tests) >= 2 && is.null(jn$cc$replicate_note), "N = 4: /api/viz/cellcycle unchanged")

cat("\n--- 14b. correlation and signatures-diagnostic over HTTP ---\n")
more <- function(sid, cv) list(cor = raw_post(paste0("/api/stats/correlation/", sid), list(comparison_var = cv)), sig = raw_post(paste0("/api/ml/signatures-diagnostic/", sid), list(target_var = cv, comparison_var = cv)))
m1h <- more(up_rds(d1), "genotype"); jc <- fromJSON(m1h$cor, simplifyVector = FALSE); js <- fromJSON(m1h$sig, simplifyVector = FALSE)
check(is.null(jc$replicate_p_values) && identical(chr(jc$replicate_note), MSG) && length(js$consistency) == 0 && identical(chr(js$consistency_note), MSG) && !grepl('"p_value":-?[0-9]', m1h$sig),
      "synthetic N = 1: /api/stats/correlation has no replicate-level p and /api/ml/signatures-diagnostic has no p at all; both carry the message")
if (file.exists(file.path(FIX, "exp123_raw.csv"))) {
  invisible(raw_post(paste0("/api/filter/", chr(lx$session_id)), list()))
  mx <- more(chr(lx$session_id), "condition"); jcx <- fromJSON(mx$cor, simplifyVector = FALSE); jsx <- fromJSON(mx$sig, simplifyVector = FALSE)
  check(is.null(jcx$replicate_p_values) && identical(chr(jcx$replicate_note), MSG) && length(jsx$consistency) == 0 && identical(chr(jsx$consistency_note), MSG) && !grepl('"p_value":-?[0-9]', mx$sig),
        "Exp 123 (6 doses x 1): the same on both endpoints")
}
mn <- more(chr(ln$session_id), "genotype"); jcn <- fromJSON(mn$cor, simplifyVector = FALSE); jsn <- fromJSON(mn$sig, simplifyVector = FALSE)
check(length(jcn$replicate_p_values) > 0 && !identical(chr(jcn$replicate_note), MSG) && length(jsn$consistency) > 0 && !isTRUE(jsn$consistency_needs_replicates), "NPC (2 x 4): replicate-level correlation p and per-identity LMMs are reported")

cat("\n--- 15. the frontend shows the message ---\n")
a <- readLines("frontend/js/app.js", warn = FALSE); has <- function(s) any(grepl(s, a, fixed = TRUE))
check(has("if (data.error) { this.showStatsRefusal(data.error); return; }") && has("} catch (err) { this.showStatsRefusal(err.message); }") && !has("alert('LMM error: '") && has("this.showStatsRefusal(data.error);   // R48") && has("document.getElementById('stats-results').innerHTML = `<p class=\"replicate-note\""),
      "Statistics tab: a refused LMM (single or all markers) replaces the table with the message")
check(has("${this._escHtml(data.stats_note || 'No marker test could be computed for this selection.')}") && has("if (data.stats_note) noTestReason = data.stats_note;"), "Cell Cycle tab: the marker table and the summary heatmap show the reason when there is no test")
check(has("hasP ? fmtP(cs.p_value) : 'not reported (fewer than 2 replicates per group)'") && has("${this._escHtml(data.replicate_note)}"), "Cell Cycle tab: the p cell says 'not reported' and the message is shown (no empty or NaN cell)")
check(has("<p class=\"replicate-note\" style=\"font-size:11px;color:#92400e;\">${this._escHtml(data.pairwise_note)}</p>"), "Marker detail: the note is shown, escaped")
check(has("} else if (data.consistency_note) {") && has("${this._escHtml(data.consistency_note)}"), "Diagnostic tab: the consistency section shows the note instead of staying empty")
ix <- readLines("frontend/index.html", warn = FALSE)
check(as.numeric_version(sub(".*js/app\\.js\\?v=([0-9.]+).*", "\\1", ix[grep("js/app.js?v=", ix, fixed = TRUE)[1]])) >= "1.3.39", "app.js cache-busting bump (>= 1.3.39)")

cat(sprintf("\n%s: %d failure(s)\n", if (failures == 0) "ALL PASS" else "FAILURES", failures))
quit(status = if (failures == 0) 0 else 1)
