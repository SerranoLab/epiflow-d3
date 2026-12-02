# test_security_upload.R
# Run from the repo root:   Rscript test_security_upload.R
# Blocks 1-6 and 8 run in-process; block 7 needs the local API (LOCAL_DEV.md)
# and prints [SKIP] without it, or with EPIFLOW_TEST_INPROCESS_ONLY=1 (S8).
#
# S1 session ids independent of R's RNG · S2 no formula built from strings ·
# U3 gzip round trip with a size bound · U4 fread = read.csv on the NPC
# fixture, parse cache · S3 evicted import directories are deleted ·
# D1/R41 Scaling CSV lookup · S1/S5 over HTTP.

suppressPackageStartupMessages({ library(jsonlite); library(rlang); library(dplyr) })
failures <- 0L
check <- function(ok, label) { ok <- isTRUE(ok); cat(sprintf("  [%s] %s\n", if (ok) "PASS" else "FAIL", label)); if (!ok) failures <<- failures + 1L; invisible(ok) }
source("api/R/helpers.R"); source("api/R/import.R")
FIX <- "tests/fixtures/omiq"

cat("\n--- 1. S1: session ids do not depend on set.seed ---\n")
set.seed(42); a <- generate_session_id("s_"); set.seed(42); b <- generate_session_id("s_")
check(!identical(a, b), "two ids drawn after the same set.seed(42) differ")
check(grepl("^s_[0-9a-f]{32}$", a) && nchar(a) == 34, sprintf("format s_ + 32 hex characters (%s...)", substr(a, 1, 8)))
ids <- replicate(2000, generate_session_id("x_")); check(length(unique(ids)) == 2000, "2,000 ids, no duplicate")
check(identical(sanitize_session_id(a), a), "sanitize_session_id leaves a fresh id unchanged")

cat("\n--- 2. S2: no formula assembled from strings in api/R ---\n")
src <- unlist(lapply(list.files("api/R", pattern = "\\.R$", full.names = TRUE), readLines, warn = FALSE))
src <- src[!grepl("^\\s*#", src)]
check(!any(grepl("as\\.formula\\s*\\(\\s*paste|reformulate\\s*\\(|eval\\s*\\(\\s*parse", src)), "no as.formula(paste(...)), reformulate() or eval(parse()) in api/R")

cat("\n--- 3. U3: gzip round trip, plain file untouched, size bound ---\n")
d <- tempfile("epiflow_import_"); dir.create(d)
plain <- file.path(d, "plain.csv"); file.copy(file.path(FIX, "npc_raw.csv"), plain)
gzp <- file.path(d, "raw.csv"); con <- gzfile(gzp, "wb"); writeBin(readBin(plain, "raw", file.size(plain)), con); close(con)
check(file.size(gzp) < file.size(plain), sprintf("fixture gzips from %d to %d bytes", file.size(plain), file.size(gzp)))
check(isTRUE(omiq_gunzip_in_place(gzp)) && identical(unname(tools::md5sum(gzp)), unname(tools::md5sum(plain))), "gzip upload decompressed in place, byte-identical to the original")
check(identical(omiq_gunzip_in_place(plain), FALSE) && file.size(plain) > 0, "a plain CSV is left alone")
con <- gzfile(gzp2 <- file.path(d, "big.csv"), "wb"); writeBin(raw(3 * 1024^2), con); close(con)
Sys.setenv(EPIFLOW_MAX_IMPORT_MB = "1")
r <- tryCatch(omiq_gunzip_in_place(gzp2), error = function(e) conditionMessage(e)); Sys.unsetenv("EPIFLOW_MAX_IMPORT_MB")
check(is.character(r) && grepl("larger than", r) && !file.exists(paste0(gzp2, ".unz")), "a file over EPIFLOW_MAX_IMPORT_MB once decompressed is refused and the partial output removed")

cat("\n--- 4. U4: fread parse equals read.csv; cache written only in the temp dir ---\n")
ref <- utils::read.csv(file.path(FIX, "npc_raw.csv"), check.names = FALSE, stringsAsFactors = FALSE)
got <- omiq_read_export(gzp)
check(identical(names(ref), names(got)) && nrow(ref) == nrow(got), "same columns and rows as read.csv")
cls <- function(x) vapply(x, function(v) if (is.numeric(v)) "numeric" else class(v)[1], character(1))
check(identical(cls(ref), cls(got)), "same column kinds (numeric / character)")
check(isTRUE(all.equal(ref, got, check.attributes = FALSE)), "same values as read.csv")
check(file.exists(paste0(gzp, ".parsed.rds")), "parsed cache written beside the uploaded file")
check(isTRUE(all.equal(got, omiq_read_export(gzp), check.attributes = FALSE)), "second read (from the cache) returns the same frame")
invisible(omiq_read_export(file.path(FIX, "npc_raw.csv")))
check(!file.exists(file.path(FIX, "npc_raw.csv.parsed.rds")), "no cache is written next to a file outside the temp dir")
cat(sprintf("  parser in use: %s\n", if (requireNamespace("data.table", quietly = TRUE)) "data.table::fread" else "utils::read.csv (install data.table for the fast path)"))

cat("\n--- 5. S3: evicting an import deletes its directory ---\n")
pl <- readLines("api/R/plumber.R", warn = FALSE)
i0 <- grep("^\\.drop_sessions <- function", pl); i1 <- i0 + which(pl[i0:length(pl)] == "}")[1] - 1
data_store <- new.env(parent = emptyenv()); eval(parse(text = pl[i0:i1]))
data_store[["imp_test"]] <- list(kind = "import", dir = d); data_store[["s_test"]] <- list(kind = "data")
.drop_sessions(c("imp_test", "s_test"))
check(!dir.exists(d) && length(ls(data_store)) == 0, "import directory removed and both sessions dropped")

cat("\n--- 6. D1 / R41: Scaling CSV lookup ---\n")
sc <- data.frame(key = c("PE-A___Pax6", "FxCycleViolet-A___DNA Content", "X-A___a", "X-A___b"),
                 primary = c("PE-A", "FxCycleViolet-A", "X-A", "X-A"), secondary = c("Pax6", "DNA Content", "a", "b"),
                 scaling_type = c("Arcsinh", "None (linear)", "Arcsinh", "Arcsinh"), cofactor = c(1000, NA, 1, 2), stringsAsFactors = FALSE)
check(omiq_scaling_row("PE-A___Pax6", sc)$cofactor == 1000, "literal Primary___Secondary match")
r <- omiq_scaling_row("FxCycleViolet-A___DNA", sc); check(nrow(r) == 1 && r$secondary == "DNA Content", "secondary label differs: matched on the primary name")
check(nrow(omiq_scaling_row("X-A___c", sc)) == 0, "ambiguous primary (two rows) is not matched")
check(nrow(omiq_scaling_row("Nope-A___Z", sc)) == 0, "absent channel returns zero rows (in_scaling_csv FALSE)")
real <- omiq_scaling(file.path(FIX, "npc_scaling.csv"))   # named: the folder can also hold the git-ignored dTAG fixture
ch <- omiq_channels(ref); ch <- ch[ch$role %in% c("h3", "phenotypic", "dna", "ph3"), ]
check(all(vapply(ch$column, function(co) nrow(omiq_scaling_row(co, real)) == 1, logical(1))), "every NPC fixture channel still finds its Scaling row")

cat("\n--- 7. over HTTP (local API) ---\n")
BASE <- Sys.getenv("EPIFLOW_API", "http://localhost:8000")
# S8: tools/predeploy_check.sh runs blocks 1-6 inside the built image, where no API is listening.
inproc_only <- identical(Sys.getenv("EPIFLOW_TEST_INPROCESS_ONLY"), "1")
up <- !inproc_only && requireNamespace("httr", quietly = TRUE) && !inherits(try(httr::GET(paste0(BASE, "/api/health"), httr::timeout(3)), silent = TRUE), "try-error")
if (inproc_only) cat("  [SKIP] EPIFLOW_TEST_INPROCESS_ONLY=1 (pre-deploy check inside the image)\n") else if (!up) cat("  [SKIP] API not reachable at", BASE, "\n") else {
  h <- httr::content(httr::GET(paste0(BASE, "/api/health")))
  check(is.null(h$r_version) && identical(h$status, "ok"), sprintf("health answers (version %s) without the R version", h$version))
  ex <- function() httr::content(httr::POST(paste0(BASE, "/api/example"), body = list(preset = "ipsc_npc"), encode = "json", httr::timeout(120)))$session_id
  e1 <- ex(); e2 <- ex()
  check(is.character(e1) && !identical(e1, e2) && grepl("^ex_[0-9a-f]{32}$", e1), "two demo sessions get different ids")
}

cat("\n--- 8. S8: the pre-deploy check script ---\n")
sh <- readLines("tools/predeploy_check.sh", warn = FALSE)
hs <- function(s) any(grepl(s, sh, fixed = TRUE))
check(hs("set -euo pipefail") && hs('docker compose build "$SERVICE" || fail "build"') && hs('RUN_UID="${EPIFLOW_API_UID:-10001}"') && hs('--user "$RUN_UID"'),
      "predeploy_check.sh: fails fast, builds the image, runs as uid 10001")
check(hs('source("helpers.R"); source("import.R")') && hs('generate_session_id("s_")') && hs("EPIFLOW_TEST_INPROCESS_ONLY=1 Rscript test_security_upload.R") && sum(grepl("|| fail ", sh, fixed = TRUE)) == 4 && hs("exit 1"),
      "it sources helpers.R and import.R, calls generate_session_id(), runs this script's in-process blocks, and every step exits non-zero on failure")
check(!hs("compose up") || all(grepl("^#|printf|Do not run", sh[grepl("compose up", sh, fixed = TRUE)])), "it never starts or restarts the service itself")
check(identical(unname(Sys.which("bash")) == "", FALSE) && system2("bash", c("-n", "tools/predeploy_check.sh")) == 0, "bash -n: the script parses")
ho <- readLines("HANDOFF.md", warn = FALSE); i1 <- grep("git pull --ff-only origin main", ho, fixed = TRUE)[1]; i2 <- grep("bash tools/predeploy_check.sh", ho, fixed = TRUE)[1]; i3 <- grep("docker compose up -d --build", ho, fixed = TRUE)
check(!is.na(i2) && i1 < i2 && any(i3 > i2 & i3 < i2 + 3), "HANDOFF.md deploy flow: pull, then predeploy_check.sh, then docker compose up")

cat(sprintf("\n%s\n", if (failures == 0) "ALL PASS" else sprintf("%d FAILURE(S)", failures)))
quit(status = if (failures == 0) 0 else 1)
