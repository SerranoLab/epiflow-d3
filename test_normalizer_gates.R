# test_normalizer_gates.R
# Run from the repo root with the local API up (LOCAL_DEV.md, T1):
#   Rscript test_normalizer_gates.R
#
# N1: total H3 / H4 has the role "normalizer": transformed with its own
#     cofactor, kept as a per-cell column, absent from the H3PTM rows and from
#     every marker list, stamped as normalizer_channel, shown by the Staining
#     QC endpoint (n, median, MAD per sample on all cells).
#
# Blocks 0x run in-process on synthetic data and always run. The HTTP blocks
# use the dTAG titration fixture (tests/fixtures/omiq/dtag_*, unpublished and
# git-ignored; built by tools/make_omiq_fixtures.R) and print [SKIP] without it.

suppressPackageStartupMessages({ library(httr); library(jsonlite); library(rlang); library(dplyr) })
BASE <- Sys.getenv("EPIFLOW_API", "http://localhost:8000")
FIX  <- "tests/fixtures/omiq"
failures <- 0L
check <- function(ok, label) { ok <- isTRUE(ok); cat(sprintf("  [%s] %s\n", if (ok) "PASS" else "FAIL", label)); if (!ok) failures <<- failures + 1L; invisible(ok) }
chr <- function(x) as.character(unlist(x)); num <- function(x) as.numeric(unlist(x))
txt <- function(r) content(r, as = "text", encoding = "UTF-8")
post_raw <- function(path, body = list()) {
  r <- tryCatch(POST(paste0(BASE, path), body = body, encode = "json", timeout(900)), error = function(e) NULL)
  if (is.null(r)) { cat("\nCannot reach the API at", BASE, "- start it first (LOCAL_DEV.md step 1).\n"); quit(status = 2) }
  txt(r)
}
post <- function(path, body = list()) fromJSON(post_raw(path, body), simplifyVector = FALSE)
upload_import <- function(raw, scaling, sheet, declared = "raw") {
  r <- POST(paste0(BASE, "/api/import/upload"),
            body = list(raw = upload_file(raw), scaling = upload_file(scaling), sample_sheet = upload_file(sheet), declared_scale = declared),
            encode = "multipart", timeout(900))
  fromJSON(txt(r), simplifyVector = FALSE)
}
run_import <- function(import_id, body = list(), timeout_s = 600) {
  st <- post(paste0("/api/import/run/", import_id), body)
  if (!is.null(st$error)) return(list(error = st$error))
  t0 <- Sys.time(); prog <- NULL
  repeat {
    prog <- fromJSON(txt(GET(paste0(BASE, "/api/import/progress/", import_id), timeout(60))), simplifyVector = FALSE)
    if (isTRUE(prog$done) || !is.null(prog$error)) break
    if (as.numeric(difftime(Sys.time(), t0, units = "secs")) > timeout_s) return(list(error = "timeout"))
    Sys.sleep(0.5)
  }
  if (!is.null(prog$error)) return(list(error = prog$error))
  post(paste0("/api/import/result/", import_id), list(action = "summary"))
}
download_rds <- function(import_id) {
  r <- POST(paste0(BASE, "/api/import/result/", import_id), body = list(action = "download"), encode = "json", timeout(600))
  f <- tempfile(fileext = ".rds"); writeBin(content(r, as = "raw"), f); readRDS(f)
}
source("api/R/helpers.R"); source("api/R/import.R")

# ================================================================== N1, in-process
cat("\n--- 01. N1 channel roles: total H3 / H4 is the normalizer ---\n")
syn <- data.frame(check.names = FALSE, stringsAsFactors = FALSE,
  Orig_Row_Number = 1:6, `Alexa 350-A___Total H3` = c(9000, 100, 5, 40, 7, 1), `X-A___total_H4` = 1:6 * 100,
  `Pacific Blue-A___H3K27me3` = 1:6 * 1000, `PE-A___Pax6` = 6:1 * 500, `FxCycleViolet-A___DNA` = 1:6 * 2000,
  `Alexa Fluor 532-A___phH3` = 1:6, OmiqFilter = "A/B", OmiqFileIndex = "f1.fcs")
ch <- omiq_channels(syn)
role_of <- function(ch, col) ch$role[ch$column == col]
check(identical(role_of(ch, "Alexa 350-A___Total H3"), "normalizer") && identical(role_of(ch, "X-A___total_H4"), "normalizer"), "'Total H3' and 'total_H4' get the role normalizer")
check(identical(role_of(ch, "Pacific Blue-A___H3K27me3"), "h3") && identical(role_of(ch, "PE-A___Pax6"), "phenotypic") &&
      identical(role_of(ch, "FxCycleViolet-A___DNA"), "dna") && identical(role_of(ch, "Alexa Fluor 532-A___phH3"), "ph3"),
      "H3K27me3 stays h3, Pax6 phenotypic, DNA dna, phH3 ph3")
check(identical(ch$epiflow_name[ch$role == "normalizer"], c("Total_H3", "total_H4")) && identical(ch$role, ch$role_auto), "EpiFlow names Total_H3 / total_H4; role_auto equals role without overrides")
pb <- omiq_channels(data.frame(check.names = FALSE, `mFluor UV375*-A___Total H3-A` = c(1, 2), `Alexa Fluor 488-A___H3K23ac-A` = c(1, 2), `FXCycleViolet*-A___DNA-A` = c(1, 2), OmiqFilter = "x", OmiqFileIndex = "f"))
check(identical(pb$role[1:3], c("normalizer", "h3", "dna")) && identical(pb$clean_name[1], "Total H3") && identical(pb$epiflow_name[1], "Total_H3"),
      "a secondary name ending in -A ('mFluor UV375*-A___Total H3-A', Exp 123): the clean name drops the -A and the role is normalizer")
check(all(c("normalizer") %in% OMIQ_MEASURED_ROLES) && !"normalizer" %in% ch$role[ch$column %in% c("OmiqFilter", "OmiqFileIndex", "Orig_Row_Number")], "normalizer is a measured role; structural columns keep theirs")
ch2 <- omiq_channels(syn, roles = list(`PE-A___Pax6` = "normalizer", `Alexa 350-A___Total H3` = "phenotypic"))
check(identical(role_of(ch2, "PE-A___Pax6"), "normalizer") && identical(role_of(ch2, "Alexa 350-A___Total H3"), "phenotypic") &&
      identical(ch2$role_auto[ch2$column == "PE-A___Pax6"], "phenotypic"), "a role override is applied and role_auto keeps the automatic role")
ch3 <- omiq_channels(syn, roles = list(`PE-A___Pax6` = "dna", `FxCycleViolet-A___DNA` = "phenotypic"))
check(identical(ch3$epiflow_name[ch3$column == "PE-A___Pax6"], "FxCycle") && identical(ch3$epiflow_name[ch3$column == "FxCycleViolet-A___DNA"], "DNA"), "the EpiFlow name follows the final role (dna -> FxCycle)")
err <- function(expr) tryCatch({ expr; "" }, error = function(e) conditionMessage(e))
check(grepl("not in the export", err(omiq_channels(syn, roles = list(Nope = "h3")))), "an override for an unknown column is an error")
check(grepl("unknown role", err(omiq_channels(syn, roles = list(`PE-A___Pax6` = "marker")))), "an unknown role is an error")
check(grepl("not a measured channel", err(omiq_channels(syn, roles = list(OmiqFilter = "h3")))), "a structural column cannot become a channel")
check(grepl("more than one channel has the role 'dna'", err(omiq_channels(syn, roles = list(`PE-A___Pax6` = "dna")))), "two DNA channels are refused")
imp0 <- list(roles = list(a = "h3"))
check(is.null(omiq_roles_for(list(roles = list()), imp0)) && identical(omiq_roles_for(list(), imp0), imp0$roles) &&
      identical(omiq_roles_for(list(roles = list(b = "dna", a = "h3")), imp0), list(a = "h3", b = "dna")),
      "roles in a request replace the stored ones (an empty object = none); without the key the stored roles apply; one canonical order")

cat("\n--- 02. N1 loader: the stamped normalizer is a column, not a marker ---\n")
set.seed(3)
n <- 400
wide <- data.frame(cell_id = seq_len(n), omiq_file = rep(c("a.fcs", "b.fcs", "c.fcs", "d.fcs"), each = n / 4),
                   genotype = rep(c("WT", "KO"), each = n / 2), replicate = rep(c("r1", "r2", "r1", "r2"), each = n / 4),
                   identity = "All", cell_cycle = sample(c("G0/G1", "G2"), n, TRUE),
                   Total_H3 = rnorm(n, rep(c(2.0, 2.4, 2.1, 3.0), each = n / 4), 0.3), Pax6 = rnorm(n), stringsAsFactors = FALSE)
long <- rbind(transform(wide, H3PTM = "H3K27ac", value = rnorm(n)), transform(wide, H3PTM = "H3K9me3", value = rnorm(n)))
stamped <- .epiflow_stamp_contract(long, list(epiflow_schema_version = "2", value_scale = "arcsinh", cofactors = c(Total_H3 = 9000, Pax6 = 6000, H3K27ac = 6000, H3K9me3 = 6000),
                                              cofactor_rule = c(Total_H3 = "omiq", Pax6 = "omiq", H3K27ac = "omiq", H3K9me3 = "omiq"), source = "omiq_csv", normalizer_channel = "Total_H3"))
f1 <- tempfile(fileext = ".rds"); saveRDS(stamped, f1); L1 <- load_epiflow_data(f1)
check(identical(chr(L1$normalizer_channel), "Total_H3") && identical(chr(L1$data_contract$normalizer_channel), "Total_H3"), "loader returns normalizer_channel = Total_H3 (metadata and data_contract)")
check(!"Total_H3" %in% chr(L1$phenotypic_markers) && "Pax6" %in% chr(L1$phenotypic_markers) && !"Total_H3" %in% chr(L1$h3_markers) && !"Total_H3" %in% chr(L1$available_meta),
      "Total_H3 is in no marker list and not a grouping column; Pax6 stays phenotypic")
check("Total_H3" %in% names(L1$data) && is.numeric(L1$data$Total_H3), "the normalizer is still a per-cell column of the data")
f2 <- tempfile(fileext = ".rds"); saveRDS(long, f2); L2 <- suppressWarnings(load_epiflow_data(f2))
check(length(chr(L2$normalizer_channel)) == 0 && isTRUE(L2$data_contract$legacy) && "Total_H3" %in% chr(L2$phenotypic_markers),
      "a legacy file (no attributes) has normalizer = none; its columns are read as before")
check(grepl("^\\[\\]$", toJSON(L2$normalizer_channel, auto_unbox = TRUE)) && grepl("^\\[\"Total_H3\"\\]$", toJSON(L1$normalizer_channel, auto_unbox = TRUE)),
      "normalizer_channel serializes as an array: [] for none, [\"Total_H3\"] for one")

cat("\n--- 03. N1 compute_staining_qc: n, median, MAD on all cells, one value per cell ---\n")
qc <- compute_staining_qc(L1$data, "Total_H3", "genotype")
rows <- qc$rows
by_s <- function(s, rr = rows) Filter(function(r) r$sample == s, rr)[[1]]
ok <- all(vapply(unique(wide$omiq_file), function(s) { v <- wide$Total_H3[wide$omiq_file == s]; r <- by_s(s)
  r$n_cells == length(v) && isTRUE(all.equal(r$median, median(v))) && isTRUE(all.equal(r$mad, mad(v))) }, logical(1)))
check(is.null(qc$error) && length(rows) == 4 && ok, "per sample: n = cells (not long rows), median and MAD equal median() / mad() on every cell of the sample")
check(qc$n_cells == n && nrow(L1$data) == 2 * n && qc$n_samples == 4 && identical(qc$sample_col, "omiq_file"), "400 cells analysed from 800 long rows; the sample is the source file")
check(isTRUE(all.equal(qc$x_range, unname(quantile(wide$Total_H3, c(0.005, 0.995))))) && qc$x_range[1] > min(wide$Total_H3) && qc$x_range[2] < max(wide$Total_H3),
      "x range of the curves = 0.5th-99.5th percentile of all cells (narrower than the full range); the statistics above are untrimmed")
check(all(vapply(rows, function(r) length(r$density_x) == 128 && isTRUE(all.equal(range(r$density_x), qc$x_range, tolerance = 1e-3)), logical(1))), "each density has 128 points on that shared x range")
check(by_s("d.fcs")$median > by_s("c.fcs")$median + 0.5, "a sample stained brighter (d.fcs, +0.9) shows a higher median")
qc_cc <- compute_staining_qc(L1$data, "Total_H3", "cell_cycle")
check(length(qc_cc$rows) == 8 && sum(vapply(qc_cc$rows, `[[`, numeric(1), "n_cells")) == n && identical(qc_cc$reference, "G0/G1"), "a per-cell comparison variable gives one row per sample x level; the counts add up to all cells")
few <- L1$data[L1$data$cell_id %in% c(1:5, 101:200), ]
qf <- compute_staining_qc(few, "Total_H3", "genotype")
check(length(by_s("a.fcs", qf$rows)$density_x) == 0 && by_s("a.fcs", qf$rows)$n_cells == 5, "a sample with fewer than 10 cells keeps its table row and gets no curve")
noq <- L1$data; noq$omiq_file <- NULL
check(identical(compute_staining_qc(noq, "Total_H3", "genotype")$sample_col, "replicate"), "without a source-file column the sample is the replicate")
check(!is.null(compute_staining_qc(L1$data, "Nope", "genotype")$error) && !is.null(compute_staining_qc(L1$data, "Total_H3", "nope")$error), "an unknown normalizer or grouping column is an error")

cat("\n--- 04. N1 group order and the reference group (two-group file: WT / KO) ---\n")
check(identical(.natural_order(c("100nM", "0.1nM", "0nM", "0.01nM")), c("0nM", "0.01nM", "0.1nM", "100nM")), "natural order: numeric when every label is a number with the same unit (0nM, 0.01nM, 0.1nM, 100nM)")
check(identical(.natural_order(c("WT", "KO", "Het")), c("Het", "KO", "WT")) && identical(.natural_order(c("10uM", "5nM", "1mM")), c("10uM", "1mM", "5nM")) && identical(.natural_order(c("day 10", "day 2")), c("day 10", "day 2")),
      "alphabetical when the labels are not numbers, or carry different units (never compared as numbers)")
check(identical(.natural_order(c("24", "6", "0", "48")), c("0", "6", "24", "48")), "bare numbers sort numerically (0, 6, 24, 48)")
check(identical(qc$reference, "KO") && identical(qc$reference_source, "auto") && identical(chr(qc$group_levels), c("KO", "WT")) && identical(chr(lapply(rows, `[[`, "group")), c("KO", "KO", "WT", "WT")),
      "no reference given: Auto = the first level alphabetically (KO), stated as 'auto'; rows follow the group order")
qw <- compute_staining_qc(L1$data, "Total_H3", "genotype", ref_level = "WT")
check(identical(qw$reference, "WT") && identical(qw$reference_source, "sidebar") && identical(chr(qw$group_levels), c("WT", "KO")) && identical(chr(lapply(qw$rows, `[[`, "sample")), c("a.fcs", "b.fcs", "c.fcs", "d.fcs")),
      "reference WT from the sidebar: WT first, then KO; samples in natural order within a group")
smed <- tapply(wide$Total_H3, wide$omiq_file, median)
check(isTRUE(all.equal(qw$reference_median, median(smed[c("a.fcs", "b.fcs")]))) && isTRUE(all.equal(qc$reference_median, median(smed[c("c.fcs", "d.fcs")]))),
      "reference-group median = the median of that group's sample medians (the sample is the unit)")
check(all(vapply(qw$rows, function(r) isTRUE(all.equal(r$diff_from_reference, unname(smed[r$sample]) - qw$reference_median)), logical(1))), "difference from the reference-group median = sample median - reference-group median, for every sample")
gone <- compute_staining_qc(L1$data[L1$data$genotype == "KO", ], "Total_H3", "genotype", ref_level = "WT")
check(identical(gone$reference, "KO") && identical(gone$reference_source, "auto") && identical(gone$reference_requested, "WT"), "a reference filtered out of the selection falls back to Auto and says so")
check(identical(compute_staining_qc(L1$data, "Total_H3", "genotype", ref_level = "")$reference_source, "auto"), "an empty reference (the sidebar's Auto) is Auto")

cat("\n--- 05. N1 flags: a sample against the other samples of its own group (house rules) ---\n")
set.seed(5)
mk <- function(file, grp, mu, sd, k = 300) data.frame(omiq_file = file, genotype = grp, replicate = file, Total_H3 = rnorm(k, mu, sd), stringsAsFactors = FALSE)
fl <- rbind(mk("a1", "A", 1.00, 0.30), mk("a2", "A", 1.02, 0.30), mk("a3", "A", 1.50, 0.30), mk("a4", "A", 0.98, 0.75),   # a3: shifted; a4: wide
            mk("b1", "B", 3.00, 0.30), mk("b2", "B", 3.03, 0.30), mk("b3", "B", 2.97, 0.30),                                 # far from A, consistent
            mk("c1", "C", 1.00, 0.30))                                                                                      # one sample
fl$cell_id <- seq_len(nrow(fl)); fl$identity <- "All"; fl$cell_cycle <- "G0/G1"
qfl <- compute_staining_qc(fl, "Total_H3", "genotype", ref_level = "A"); fr <- qfl$rows
flag_of <- function(s, k) by_s(s, fr)[[k]]
check(identical(qfl$rules$mad_ratio, 1.3) && identical(qfl$rules$median_diff, 0.2) && identical(qfl$rules$kind, "house rule"), "the payload states the two thresholds (1.3 x, 0.2 arcsinh units) and that they are house rules")
check(identical(flag_of("a3", "median_flag"), "flag") && identical(flag_of("a1", "median_flag"), "ok") && identical(flag_of("a2", "median_flag"), "ok") && identical(flag_of("a4", "median_flag"), "ok"),
      "median flag: only the sample 0.5 away from its own group's median is flagged")
check(identical(flag_of("a4", "mad_flag"), "flag") && identical(flag_of("a1", "mad_flag"), "ok") && identical(flag_of("a3", "mad_flag"), "ok") && flag_of("a4", "mad_ratio_to_group") > 1.3,
      "MAD flag: only the sample whose MAD exceeds 1.3 x the median MAD of its own group is flagged")
smf <- tapply(fl$Total_H3, fl$omiq_file, median); mdf <- tapply(fl$Total_H3, fl$omiq_file, mad)
check(isTRUE(all.equal(flag_of("a3", "diff_from_group"), unname(smf["a3"] - median(smf[c("a1", "a2", "a3", "a4")])))) &&
      isTRUE(all.equal(flag_of("a4", "mad_ratio_to_group"), unname(mdf["a4"] / median(mdf[c("a1", "a2", "a3", "a4")])))),
      "the flags use the group's median of sample medians and median of sample MADs")
bdiff <- vapply(c("b1", "b2", "b3"), function(s) flag_of(s, "diff_from_reference"), numeric(1))
check(all(bdiff > 1.8) && all(vapply(c("b1", "b2", "b3"), function(s) flag_of(s, "median_flag") == "ok" && flag_of(s, "mad_flag") == "ok", logical(1))),
      sprintf("a group 2 units from the reference is reported (differences %s) and NOT flagged: between-group differences are never flagged", paste(sprintf("%+.2f", bdiff), collapse = ", ")))
check(identical(flag_of("c1", "median_flag"), "n/a") && identical(flag_of("c1", "mad_flag"), "n/a") && is.na(flag_of("c1", "diff_from_group")) && is.finite(flag_of("c1", "diff_from_reference")),
      "a group with one sample: both flags are n/a; its difference from the reference is still reported")
check(qfl$n_flagged == 2 && identical(chr(qfl$group_levels), c("A", "B", "C")) && identical(vapply(qfl$groups, `[[`, numeric(1), "n_samples"), c(4, 3, 1)) && isTRUE(qfl$groups[[1]]$is_reference),
      "two samples flagged in all; the group summary carries n samples and marks the reference")
check(sum(vapply(compute_staining_qc(L1$data, "Total_H3", "genotype")$rows, function(r) r$median_flag == "flag", logical(1))) == 2,
      "two-group file: c.fcs / d.fcs (medians 2.1 and 3.0 in one group) are each more than 0.2 from their group's median and are flagged")

# ================================================================== N1 over HTTP, dTAG fixture
have_dtag <- all(file.exists(file.path(FIX, c("dtag_raw.csv", "dtag_scaling.csv", "dtag_sample_sheet.csv"))))
if (!have_dtag) cat("\n--- 1x. dTAG fixture ---\n  [SKIP] tests/fixtures/omiq/dtag_* not found (unpublished, git-ignored; build with tools/make_omiq_fixtures.R)\n") else {
  DR <- file.path(FIX, "dtag_raw.csv"); DS <- file.path(FIX, "dtag_scaling.csv"); DSH <- file.path(FIX, "dtag_sample_sheet.csv")
  raw <- read.csv(DR, check.names = FALSE, stringsAsFactors = FALSE)

  cat("\n--- 11. N1 inspect on the dTAG export ---\n")
  up <- upload_import(DR, DS, DSH)
  ins <- post(paste0("/api/import/inspect/", up$import_id))
  check(is.null(ins$error), paste("inspect returns no error", ins$error %||% ""))
  roles <- setNames(chr(lapply(ins$channels, `[[`, "role")), chr(lapply(ins$channels, `[[`, "column")))
  check(identical(unname(roles["Alexa 350-A___Total H3"]), "normalizer") && identical(chr(ins$normalizer_channel), "Total_H3"), "Total H3 is the normalizer; inspect names it (Total_H3)")
  check(sum(roles == "h3") == 6 && sum(roles == "phenotypic") == 4 && sum(roles == "dna") == 1 && sum(roles == "ph3") == 1 && sum(roles == "normalizer") == 1,
        "13 channels: 6 H3 marks, 4 phenotypic, DNA, phH3, 1 normalizer")
  cofn <- Filter(function(r) chr(r$epiflow_name) == "Total_H3", ins$cofactors)
  check(length(cofn) == 1 && identical(chr(cofn[[1]]$role), "normalizer") && num(cofn[[1]]$omiq_cofactor) == 9000, "the normalizer has its own row in the cofactor table: OmiQ cofactor 9000")

  cat("\n--- 12. N1 run: Total_H3 is a column, not a mark, and is stamped ---\n")
  res <- run_import(up$import_id, list(dna_cofactor = 600))
  check(is.null(res$error), paste("run finishes", res$error %||% ""))
  check(identical(chr(res$normalizer_channel), "Total_H3") && !"Total_H3" %in% chr(res$h3_markers) && !"Total_H3" %in% chr(res$phenotypic_markers) && num(res$n_h3) == 6 &&
        num(res$n_rows) == 6 * num(res$n_cells), "summary: normalizer Total_H3; six H3 marks, six long rows per cell; Total_H3 in neither marker list")
  rds <- download_rds(up$import_id)
  dc <- .epiflow_read_contract(rds)
  check(identical(as.character(dc$normalizer_channel), "Total_H3") && identical(attr(rds, "normalizer_channel"), "Total_H3") && num(dc$cofactors$Total_H3) == 9000 && identical(dc$cofactor_rule$Total_H3, "omiq"),
        "stamped: normalizer_channel = Total_H3, its cofactor 9000 (rule omiq)")
  check(!"Total_H3" %in% unique(rds$H3PTM) && setequal(unique(rds$H3PTM), c("H3K27me3", "H3K23ac", "H3K27ac", "H3K4me3", "H3K9ac", "H3K9me3")), "H3PTM rows hold the six marks; Total_H3 is not one of them")
  cells <- rds[!duplicated(rds$cell_id), ]
  m <- match(paste(cells$omiq_file, cells$orig_row_number), paste(raw$OmiqFileIndex, raw$Orig_Row_Number))
  check(!anyNA(m) && nrow(cells) == nrow(raw) && max(abs(cells$Total_H3 - asinh(raw[["Alexa 350-A___Total H3"]][m] / 9000))) < 1e-12,
        "Total_H3 is a per-cell column equal to asinh(raw / 9000) for every cell")
  lg <- chr(post(paste0("/api/import/result/", up$import_id), list(action = "log"))$log)
  check(grepl("- normalizer channel: Total_H3", lg, fixed = TRUE) && grepl("| Total_H3 | 9000 | omiq | normalizer |", lg, fixed = TRUE), "the import log names the normalizer and its cofactor row carries the role")

  cat("\n--- 13. N1 loaded session: marker lists, metadata, test and plot payloads ---\n")
  ld <- post(paste0("/api/import/result/", up$import_id), list(action = "load"))
  sid <- chr(ld$session_id)
  check(is.null(ld$error) && identical(chr(ld$normalizer_channel), "Total_H3") && !"Total_H3" %in% chr(ld$phenotypic_markers) && !"Total_H3" %in% chr(ld$h3_markers) && !"Total_H3" %in% chr(ld$available_meta),
        "load response: normalizer_channel = Total_H3, absent from h3_markers, phenotypic_markers and available_meta")
  md <- fromJSON(txt(GET(paste0(BASE, "/api/metadata/", sid))), simplifyVector = FALSE)
  check(identical(chr(md$normalizer_channel), "Total_H3") && identical(chr(md$data_contract$normalizer_channel), "Total_H3") && !"Total_H3" %in% chr(md$phenotypic_markers), "/api/metadata returns the normalizer and keeps it out of the marker lists")
  lmm <- post_raw(paste0("/api/stats/all-markers/", sid), list(comparison_var = "genotype"))
  check(!grepl("\"error\"", substr(lmm, 1, 40)) && grepl("H3K27me3", lmm, fixed = TRUE) && !grepl("Total_H3", lmm, fixed = TRUE), "all-markers LMM: six marks tested, Total_H3 is not among them")
  hm <- post_raw(paste0("/api/viz/heatmap/", sid), list(group_by = "genotype", include_phenotypic = TRUE))
  check(grepl("Pax6", hm, fixed = TRUE) && !grepl("Total_H3", hm, fixed = TRUE), "heatmap with phenotypic markers: Pax6 present, Total_H3 absent")
  ov <- post_raw(paste0("/api/data/overview/", sid), list(comparison_var = "genotype"))
  check(grepl("H3K27me3", ov, fixed = TRUE) && !grepl("Total_H3", ov, fixed = TRUE), "overview payload does not carry Total_H3")

  cat("\n--- 14. N1 /api/qc/staining: the normalizer stays viewable ---\n")
  q <- post(paste0("/api/qc/staining/", sid), list(comparison_var = "genotype"))
  check(is.null(q$error) && identical(chr(q$normalizer), "Total_H3") && identical(chr(q$comparison_var), "genotype") && num(q$cofactor) == 9000 && identical(chr(q$value_scale), "arcsinh"),
        "payload names the normalizer, the comparison variable, the cofactor (9000) and the scale (arcsinh)")
  check(length(q$rows) == 12 && num(q$n_cells) == nrow(cells) && num(q$n_samples) == 12 && setequal(chr(q$group_levels), unique(cells$genotype)), "12 samples, every cell analysed, 4 dose groups")
  check(identical(chr(q$reference), "0.01nM") && identical(chr(q$reference_source), "auto") && identical(chr(q$group_levels), c("0.01nM", "0nM", "0.1nM", "100nM")),
        "Auto reference = first level alphabetically (0.01nM), stated as auto; the rest in numeric order")
  q0 <- post(paste0("/api/qc/staining/", sid), list(comparison_var = "genotype", ref_level = "0nM"))
  smd <- tapply(cells$Total_H3, cells$omiq_file, median); f0 <- unique(cells$omiq_file[cells$genotype == "0nM"])
  check(identical(chr(q0$reference), "0nM") && identical(chr(q0$reference_source), "sidebar") && identical(chr(q0$group_levels), c("0nM", "0.01nM", "0.1nM", "100nM")) &&
        identical(unique(chr(lapply(q0$rows, `[[`, "group"))), c("0nM", "0.01nM", "0.1nM", "100nM")),
        "reference 0nM from the sidebar: groups and rows ordered 0nM, 0.01nM, 0.1nM, 100nM")
  check(abs(num(q0$reference_median) - median(smd[f0])) < 1e-9 && all(vapply(q0$rows, function(r) abs(num(r$diff_from_reference) - (smd[[chr(r$sample)]] - median(smd[f0]))) < 1e-9, logical(1))),
        "reference-group median and every sample's difference from it equal the values computed on the .rds")
  check(all(abs(num(q0$x_range) - quantile(cells$Total_H3, c(0.005, 0.995))) < 1e-9) && all(vapply(q0$rows, function(r) chr(r$median_flag) %in% c("ok", "flag") && chr(r$mad_flag) %in% c("ok", "flag"), logical(1))) &&
        num(q0$rules$mad_ratio) == 1.3 && num(q0$rules$median_diff) == 0.2,
        "x range = 0.5th-99.5th percentile of all cells; three samples per dose, so every flag is ok or flag (none n/a); thresholds 1.3 and 0.2")
  okq <- all(vapply(q$rows, function(r) { v <- cells$Total_H3[cells$omiq_file == chr(r$sample)]
    num(r$n_cells) == length(v) && abs(num(r$median) - median(v)) < 1e-9 && abs(num(r$mad) - mad(v)) < 1e-9 && identical(chr(r$group), unique(cells$genotype[cells$omiq_file == chr(r$sample)])) }, logical(1)))
  check(okq, "per sample: n, median and MAD equal the values computed on the .rds (all cells of the file)")
  check(all(vapply(q$rows, function(r) length(r$density_x) == 128 && length(r$density_y) == 128, logical(1))), "every sample carries a 128-point density")
  ids <- chr(ld$identities)
  fl <- post(paste0("/api/filter/", sid), list(identities = list(ids[1])))
  q2 <- post(paste0("/api/qc/staining/", sid), list(comparison_var = "genotype"))
  check(is.null(q2$error) && num(q2$n_cells) == sum(cells$identity == ids[1]) && num(q2$n_cells) < num(q$n_cells), sprintf("the view follows the sidebar filters (identity %s: %d cells)", ids[1], num(q2$n_cells)))
  invisible(post(paste0("/api/filter/", sid), list()))
  qb <- post(paste0("/api/qc/staining/", sid), list(comparison_var = "nope"))
  check(!is.null(qb$error) && grepl("comparison_var column not found", chr(qb$error), fixed = TRUE), "an unknown comparison variable is refused by .resolve_grouping")

  cat("\n--- 15. N1 the user changes a role in the channel table ---\n")
  upR <- upload_import(DR, DS, DSH)
  insR <- post(paste0("/api/import/inspect/", upR$import_id), list(roles = setNames(list("phenotypic"), "Alexa 350-A___Total H3")))
  rolesR <- setNames(chr(lapply(insR$channels, `[[`, "role")), chr(lapply(insR$channels, `[[`, "column")))
  check(is.null(insR$error) && identical(unname(rolesR["Alexa 350-A___Total H3"]), "phenotypic") && length(chr(insR$normalizer_channel)) == 0, "inspect with roles: Total H3 set to phenotypic, normalizer none")
  resR <- run_import(upR$import_id, list(dna_cofactor = 600))   # no roles in the body: the run uses the roles inspect stored
  check(is.null(resR$error) && length(chr(resR$normalizer_channel)) == 0 && "Total_H3" %in% chr(resR$phenotypic_markers) && any(grepl("Total_H3: normalizer -> phenotypic", chr(resR$roles_changed), fixed = TRUE)),
        "the run uses the stored roles: Total_H3 is a phenotypic marker, and the change is recorded")
  ldR <- post(paste0("/api/import/result/", upR$import_id), list(action = "load"))
  check(length(chr(ldR$normalizer_channel)) == 0 && "Total_H3" %in% chr(ldR$phenotypic_markers), "loaded: normalizer none, Total_H3 among the phenotypic markers")
  insB <- post(paste0("/api/import/inspect/", upR$import_id), list(roles = setNames(list("h3"), "OmiqFilter")))
  check(!is.null(insB$error) && grepl("not a measured channel", chr(insB$error), fixed = TRUE), "a role for a structural column is refused")
  upM <- upload_import(DR, DS, DSH)
  resM <- run_import(upM$import_id, list(dna_cofactor = 600, roles = setNames(list("normalizer"), "PE-A___Pax6")))
  check(is.null(resM$error) && setequal(chr(resM$normalizer_channel), c("Total_H3", "Pax6")) && !"Pax6" %in% chr(resM$phenotypic_markers), "roles in the run body: a second channel made normalizer leaves the phenotypic list")
}

# ---- Exp 123 PBMC titration (unpublished, git-ignored): six doses, N = 1 ----
if (!all(file.exists(file.path(FIX, c("exp123_raw.csv", "exp123_scaling.csv", "exp123_sample_sheet.csv"))))) cat("\n--- 15a. Exp 123 fixture ---\n  [SKIP] tests/fixtures/omiq/exp123_* not found (unpublished, git-ignored; build with tools/make_omiq_fixtures.R)\n") else {
  cat("\n--- 15a. N1 on the Exp 123 PBMC titration: normalizer role, and the single-replicate guard (N = 1) ---\n")
  upE <- upload_import(file.path(FIX, "exp123_raw.csv"), file.path(FIX, "exp123_scaling.csv"), file.path(FIX, "exp123_sample_sheet.csv"))
  insE <- post(paste0("/api/import/inspect/", upE$import_id))
  rolesE <- setNames(chr(lapply(insE$channels, `[[`, "role")), chr(lapply(insE$channels, `[[`, "column")))
  check(is.null(insE$error) && identical(unname(rolesE["mFluor UV375*-A___Total H3-A"]), "normalizer") && identical(chr(insE$normalizer_channel), "Total_H3"), "'mFluor UV375*-A___Total H3-A' is the normalizer (Total_H3)")
  cofE <- Filter(function(r) chr(r$epiflow_name) == "Total_H3", insE$cofactors)[[1]]
  check(num(cofE$omiq_cofactor) == 3252 && sum(rolesE == "h3") == 7 && sum(rolesE == "normalizer") == 1 && sum(rolesE == "dna") == 1 && sum(rolesE == "ph3") == 1,
        "its own cofactor (3252); seven H3 marks, one normalizer, DNA, phH3")
  check(isTRUE(insE$any_single_replicate) && length(insE$single_replicate_groups) == 6 && all(num(lapply(insE$groups, `[[`, "n_replicates")) == 1),
        "N = 1: all six dose groups are flagged as single-replicate in the preview")
  resE0 <- run_import(upE$import_id, list(dna_cofactor = 600))
  check(!is.null(resE0$error) && grepl("single replicate", chr(resE0$error), fixed = TRUE) && grepl("1.00x / WT", chr(resE0$error), fixed = TRUE), "the run is refused without the single-replicate confirmation, naming the groups")
  resE <- run_import(upE$import_id, list(dna_cofactor = 600, confirm_single_replicate = TRUE))
  check(is.null(resE$error) && identical(chr(resE$normalizer_channel), "Total_H3") && num(resE$n_h3) == 7 && !"Total_H3" %in% chr(resE$phenotypic_markers), "with the confirmation it runs: seven marks, Total_H3 is the normalizer and not a phenotypic marker")
  ldE <- post(paste0("/api/import/result/", upE$import_id), list(action = "load"))
  lmE <- post(paste0("/api/stats/all-markers/", chr(ldE$session_id)), list(comparison_var = "condition"))
  check(!is.null(lmE$error) && grepl("fewer than 2 biological replicates per group", chr(lmE$error), fixed = TRUE), "loaded with N = 1: the all-markers LMM refuses and reports no p-value")
  qE <- post(paste0("/api/qc/staining/", chr(ldE$session_id)), list(comparison_var = "condition", ref_level = "1.00x"))
  check(is.null(qE$error) && identical(chr(qE$group_levels), c("1.00x", "0.125x", "0.19x", "0.29x", "0.44x", "0.66x")) && all(chr(lapply(qE$rows, `[[`, "median_flag")) == "n/a") && all(chr(lapply(qE$rows, `[[`, "mad_flag")) == "n/a") &&
        all(is.finite(num(lapply(qE$rows, `[[`, "diff_from_reference")))),
        "Staining QC by dose: reference 1.00x first, the rest in numeric order; one sample per group, so both flags are n/a and the differences from the reference are still reported")
}

cat("\n--- 15b. N1 Staining QC over HTTP on a two-group file (WT / KO, not a dose series) ---\n")
up2 <- fromJSON(txt(POST(paste0(BASE, "/api/upload"), body = list(file = upload_file(f1)), encode = "multipart", timeout(300))), simplifyVector = FALSE)
sid2 <- chr(up2$session_id)
check(is.null(up2$error) && identical(chr(up2$normalizer_channel), "Total_H3") && setequal(chr(up2$genotype_levels), c("WT", "KO")), "the synthetic WT / KO file with a stamped normalizer uploads; normalizer Total_H3")
qa <- post(paste0("/api/qc/staining/", sid2), list(comparison_var = "genotype", ref_level = ""))
qb <- post(paste0("/api/qc/staining/", sid2), list(comparison_var = "genotype", ref_level = "WT"))
check(identical(chr(qa$reference), "KO") && identical(chr(qa$reference_source), "auto") && identical(chr(qa$group_levels), c("KO", "WT")) &&
      identical(chr(qb$reference), "WT") && identical(chr(qb$reference_source), "sidebar") && identical(chr(qb$group_levels), c("WT", "KO")),
      "two groups: Auto gives KO (alphabetical) and says auto; WT from the sidebar puts WT first")
check(length(qb$rows) == 4 && abs(num(qb$reference_median) - median(smed[c("a.fcs", "b.fcs")])) < 1e-9 &&
      all(vapply(qb$rows, function(r) abs(num(r$diff_from_reference) - (smed[[chr(r$sample)]] - median(smed[c("a.fcs", "b.fcs")]))) < 1e-9, logical(1))),
      "two groups: four rows; reference-group median and the differences equal the values computed from the data")
fb <- setNames(chr(lapply(qb$rows, `[[`, "median_flag")), chr(lapply(qb$rows, `[[`, "sample")))
check(identical(unname(fb[c("c.fcs", "d.fcs")]), c("flag", "flag")) && all(chr(lapply(qb$rows, `[[`, "mad_flag")) == "ok") && all(fb[c("a.fcs", "b.fcs")] %in% c("ok", "flag")),
      "two groups: the KO samples 0.9 apart are flagged against their own group; no MAD flag (equal spreads)")
qcc <- post(paste0("/api/qc/staining/", sid2), list(comparison_var = "cell_cycle"))
check(is.null(qcc$error) && identical(chr(qcc$comparison_var), "cell_cycle") && length(qcc$rows) == 8 && identical(chr(qcc$group_levels), c("G0/G1", "G2")), "another comparison variable (cell_cycle): 4 samples x 2 phases, reference G0/G1 (auto)")
qrep <- post(paste0("/api/qc/staining/", sid2), list(comparison_var = "replicate"))
check(is.null(qrep$error) && length(qrep$rows) == 4 && all(chr(lapply(qrep$rows, `[[`, "median_flag")) %in% c("ok", "flag")), "comparison variable replicate (2 files per level): rows and flags are produced")

cat("\n--- 16. N1 legacy file over HTTP: normalizer none ---\n")
upl <- fromJSON(txt(POST(paste0(BASE, "/api/upload"), body = list(file = upload_file("test_condition.rds")), encode = "multipart", timeout(300))), simplifyVector = FALSE)
check(is.null(upl$error) && length(chr(upl$normalizer_channel)) == 0 && isTRUE(upl$data_contract$legacy), "legacy upload: normalizer_channel is empty")
ql <- post(paste0("/api/qc/staining/", chr(upl$session_id)), list())
check(!is.null(ql$error) && grepl("No normalizer channel is stamped on this file", chr(ql$error), fixed = TRUE), "Staining QC on a file without a normalizer says so")
ex <- post("/api/example", list(preset = "ipsc_npc"))
check(is.null(ex$error) && length(chr(ex$normalizer_channel)) == 0, "demo dataset: normalizer_channel is empty")

cat(sprintf("\n%s: %d failure(s)\n", if (failures == 0) "ALL PASS" else "FAILURES", failures))
quit(status = if (failures == 0) 0 else 1)
