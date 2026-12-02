# test_titration_tab.R
# Run from the repo root (V8 package; the HTTP block needs the local API and
# prints [SKIP] without it):
#   Rscript test_titration_tab.R
#
# R47: the Titration tab showed "Controls check: Unexpected token '<',
#      "<!DOCTYPE "... is not valid JSON". titrationPanel.js had its own API
#      address rule (hostname === 'localhost'); opened at 127.0.0.1:8080 it
#      posted to the static file server, whose HTML error page was then parsed
#      as JSON. The tab now uses api.js's API_BASE, reads every answer through
#      TitrationIO.readResponse (status code + endpoint in the message), and
#      says when a file has no concentration series or no negative population.

suppressPackageStartupMessages({ library(jsonlite) })
if (!requireNamespace("V8", quietly = TRUE)) { cat("V8 package not installed: install.packages('V8')\n"); quit(status = 2) }
failures <- 0L
check <- function(ok, label) { ok <- isTRUE(ok); cat(sprintf("  [%s] %s\n", if (ok) "PASS" else "FAIL", label)); if (!ok) failures <<- failures + 1L; invisible(ok) }
rd <- function(f) readLines(f, warn = FALSE)

cat("\n--- 1. one API address for the whole frontend ---\n")
js <- c(list.files("frontend/js", pattern = "\\.js$", full.names = TRUE, recursive = TRUE))
own <- vapply(setdiff(js, "frontend/js/api.js"), function(f) { l <- rd(f); l <- l[!grepl("^\\s*//", l)]
  any(grepl("localhost:8000|127\\.0\\.0\\.1:8000|(const|let|var)\\s+API_BASE\\s*=|location\\.hostname\\s*===", l)) }, logical(1))
check(!any(own), paste0("no file other than api.js defines an API address or tests the hostname", if (any(own)) paste0(": ", paste(names(own)[own], collapse = ", ")) else ""))
api <- rd("frontend/js/api.js")
check(any(grepl("const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];", api, fixed = TRUE)) && any(grepl("const API_BASE = LOOPBACK_HOSTS.includes(window.location.hostname)", api, fixed = TRUE)),
      "api.js maps every loopback host (localhost, 127.0.0.1, [::1]) to the API port")
tp <- rd("frontend/js/charts/titrationPanel.js")
check(any(grepl("const BASE = (typeof API_BASE !== 'undefined') ? API_BASE : '';", tp, fixed = TRUE)) && any(grepl("fetch(`${BASE}${path}`", tp, fixed = TRUE)) &&
      any(grepl("return TitrationIO.readResponse(resp.status, resp.statusText, text, path);", tp, fixed = TRUE)) && !any(grepl("await resp.json()", tp, fixed = TRUE)),
      "titrationPanel.js posts to api.js's API_BASE and reads the body as text through TitrationIO.readResponse (no bare resp.json())")
ix <- rd("frontend/index.html")
pos <- function(s) grep(s, ix, fixed = TRUE)[1]
check(!is.na(pos("js/utils/titrationIO.js?v=")) && pos("js/api.js?v=") < pos("js/charts/titrationPanel.js?v=") && pos("js/utils/titrationIO.js?v=") < pos("js/charts/titrationPanel.js?v="),
      "index.html loads api.js and titrationIO.js before titrationPanel.js")
ver <- as.numeric_version(sub(".*titrationPanel\\.js\\?v=([0-9.]+).*", "\\1", ix[pos("js/charts/titrationPanel.js?v=")]))
check(ver >= "1.3.1", "titrationPanel.js cache-busting bump (>= 1.3.1)")

cat("\n--- 2. TitrationIO.readResponse: a readable message for every kind of answer ---\n")
ctx <- V8::v8(); ctx$source("frontend/js/utils/titrationIO.js")
rr <- function(status, statusText, text, path = "/api/controls/detect/s_1") {
  ctx$assign("a", list(status = status, statusText = statusText, text = text, path = path))
  ctx$eval("var out; try { out = { ok: true, data: TitrationIO.readResponse(a.status, a.statusText, a.text, a.path) }; } catch (e) { out = { ok: false, message: e.message }; }")
  ctx$get("out")
}
html <- "<!DOCTYPE HTML PUBLIC \"-//W3C//DTD HTML 4.01//EN\">\n<html><head><title>Error response</title></head><body><h1>Error response</h1><p>Error code: 501</p></body></html>"
r <- rr(501, "Unsupported method ('POST')", html)
check(!r$ok && grepl("POST /api/controls/detect/s_1 returned an HTML page (HTTP 501 Unsupported method ('POST')) instead of JSON", r$message, fixed = TRUE) && !grepl("Unexpected token|not valid JSON", r$message),
      "the static server's HTML error page (the R47 case): status code and endpoint, no JSON parse error")
r <- rr(200, "OK", html)
check(!r$ok && grepl("returned an HTML page (HTTP 200 OK)", r$message, fixed = TRUE), "an HTML page with status 200 (a proxy's fallback page) is reported too")
r <- rr(502, "Bad Gateway", "")
check(!r$ok && grepl("returned an empty response (HTTP 502 Bad Gateway)", r$message, fixed = TRUE), "an empty 502 from the proxy names the status and the endpoint")
r <- rr(429, "", "Too Many Requests")
check(!r$ok && grepl("returned a response that is not JSON (HTTP 429)", r$message, fixed = TRUE), "plain text (a 429 from the rate limit) is reported with its status")
r <- rr(200, "OK", "{\"error\":\"No 'condition' column; not a titration dataset.\"}")
check(!r$ok && identical(r$message, "No 'condition' column; not a titration dataset."), "a JSON error with status 200 passes the server's own sentence through unchanged")
r <- rr(500, "Internal Server Error", "{\"error\":\"500 - Internal server error\"}", "/api/titration/sweep/s_1")
check(!r$ok && identical(r$message, "500 - Internal server error (HTTP 500 Internal Server Error, POST /api/titration/sweep/s_1)"), "a JSON error with a non-2xx status adds the status and the endpoint")
r <- rr(200, "OK", "{\"error\":[\"Session not found\"]}")
check(!r$ok && identical(r$message, "Session not found"), "an error boxed as a one-element array is unboxed")
r <- rr(404, "Not Found", "{\"x\":1}")
check(!r$ok && identical(r$message, "POST /api/controls/detect/s_1 failed (HTTP 404 Not Found)."), "a non-2xx JSON answer without an error field is still a failure")
r <- rr(200, "OK", "{\"controls\":{\"blank\":true},\"doses\":[\"1\",\"2\"]}")
check(isTRUE(r$ok) && isTRUE(r$data$controls$blank), "a normal JSON answer is returned as the payload")
ctx$eval("var ne = TitrationIO.networkError('/api/controls/detect/s_1', 'http://127.0.0.1:8000', new Error('Failed to fetch')).message;")
check(identical(ctx$get("ne"), "POST /api/controls/detect/s_1 got no answer from the EpiFlow API at http://127.0.0.1:8000 (Failed to fetch). Check that the API is running."), "no answer at all (API down): endpoint, address and cause")

cat("\n--- 3. TitrationIO.controlsStatus: what applies to this file ---\n")
cs <- function(json) { ctx$eval(paste0("var cs = TitrationIO.controlsStatus(", json, ");")); ctx$get("cs") }
full <- cs('{"controls":{"blank":true,"fmo":false},"recommended_negative":{"type":"blank"},"quality":{"verdict":"good"},"doses":["0.25","0.5","1","2"]}')
check(identical(full$text, "Blank floor: yes  ·  FMO: no  ·  auto-negative: blank (good)") && length(full$notes) == 0, "a titration file with a blank: the status line, no note")
dt <- cs('{"controls":{"blank":false,"fmo":false,"unstained":false,"apoptotic":false},"recommended_negative":{"type":"none"},"quality":{},"doses":["NPC"]}')
check(length(dt$notes) == 2 && grepl("No concentration series: this file has one level of \"condition\" (NPC), so a titer cannot be recommended.", dt$notes[1], fixed = TRUE) &&
      grepl("No negative population found", dt$notes[2], fixed = TRUE) && grepl("switch Reference to \"Cell cycle\", which needs no control", dt$notes[2], fixed = TRUE),
      "the dTAG answer (one condition, no control): two notes, no concentration series and no negative population")
bx <- cs('{"controls":{"blank":[false],"fmo":[false]},"recommended_negative":{"type":["apoptotic"]},"quality":{"verdict":["weak"]},"doses":"NPC"}')
check(identical(bx$text, "Blank floor: no  ·  FMO: no  ·  auto-negative: apoptotic (weak)") && length(bx$notes) == 1, "boxed values and a scalar dose are read the same way; a negative exists, so only the series note")
ctx$eval("var na = [TitrationIO.notApplicable(\"No 'condition' column; not a titration dataset.\"), TitrationIO.notApplicable('Session not found')];")
check(identical(as.logical(ctx$get("na")), c(TRUE, FALSE)) && any(grepl("The titration sweep does not apply to this file: ${err.message}", tp, fixed = TRUE)),
      "the server's 'not a titration dataset' answer is shown as a statement about the file, not as a failed check")

cat("\n--- 4. over HTTP: the endpoints answer JSON ---\n")
BASE <- Sys.getenv("EPIFLOW_API", "http://localhost:8000")
up <- requireNamespace("httr", quietly = TRUE) && !inherits(try(httr::GET(paste0(BASE, "/api/health"), httr::timeout(3)), silent = TRUE), "try-error")
if (!up) cat("  [SKIP] API not reachable at", BASE, "\n") else {
  suppressPackageStartupMessages(library(httr))
  tx <- function(r) content(r, as = "text", encoding = "UTF-8")
  ask <- function(path, body = list()) { r <- POST(paste0(BASE, path), body = body, encode = "json", timeout(300))
    ctx$assign("a", list(status = status_code(r), statusText = "", text = tx(r), path = path))
    ctx$eval("var out; try { out = { ok: true, data: TitrationIO.readResponse(a.status, a.statusText, a.text, a.path) }; } catch (e) { out = { ok: false, message: e.message }; }")
    c(ctx$get("out"), list(type = headers(r)[["content-type"]])) }
  ex <- fromJSON(tx(POST(paste0(BASE, "/api/example"), body = list(preset = "ipsc_npc"), encode = "json", timeout(120))))
  a1 <- ask(paste0("/api/controls/detect/", ex$session_id), list(pos_ids = list("PAX6+")))
  check(grepl("json", a1$type) && (isTRUE(a1$ok) || isTRUE(ctx$call("TitrationIO.notApplicable", a1$message))), sprintf("demo data: /api/controls/detect answers JSON (%s)", if (isTRUE(a1$ok)) "controls payload" else a1$message))
  a2 <- ask("/api/controls/detect/no_such_session")
  check(grepl("json", a2$type) && !a2$ok && identical(a2$message, "Session not found"), "an unknown session answers JSON: 'Session not found'")
  FIX <- "tests/fixtures/omiq"
  if (!all(file.exists(file.path(FIX, c("dtag_raw.csv", "dtag_scaling.csv", "dtag_sample_sheet.csv"))))) cat("  [SKIP] dTAG fixture not found (unpublished, git-ignored)\n") else {
    u <- fromJSON(tx(POST(paste0(BASE, "/api/import/upload"), body = list(raw = upload_file(file.path(FIX, "dtag_raw.csv")), scaling = upload_file(file.path(FIX, "dtag_scaling.csv")), sample_sheet = upload_file(file.path(FIX, "dtag_sample_sheet.csv"))), encode = "multipart", timeout(300))))
    invisible(POST(paste0(BASE, "/api/import/inspect/", u$import_id), body = list(), encode = "json", timeout(300)))
    invisible(POST(paste0(BASE, "/api/import/run/", u$import_id), body = list(dna_cofactor = 600), encode = "json", timeout(300)))
    repeat { p <- fromJSON(tx(GET(paste0(BASE, "/api/import/progress/", u$import_id)))); if (isTRUE(p$done) || !is.null(p$error)) break; Sys.sleep(0.3) }
    ld <- fromJSON(tx(POST(paste0(BASE, "/api/import/result/", u$import_id), body = list(action = "load"), encode = "json", timeout(300))))
    a3 <- ask(paste0("/api/controls/detect/", ld$session_id), list(pos_ids = list("PAX6+", "PAX6-")))
    check(grepl("json", a3$type) && isTRUE(a3$ok) && length(a3$data$doses) == 1, "imported dTAG file: /api/controls/detect answers JSON, one condition level")
    ctx$assign("res", a3$data); st <- ctx$get("TitrationIO.controlsStatus(res)")
    check(length(st$notes) == 2, "imported dTAG file: the tab would show both notes (no concentration series, no negative population)")
  }
}

cat("\n--- 5. Exp 123 PBMC titration (condition = dose): the design the tab was built for ---\n")
# The tab reports the per-dose median of the positive population (median_a,
# arcsinh). It does not print a log-log slope; the slope is derived here from
# that trajectory, raw = cofactor x sinh(median), and compared with the
# project's own table (05_analysis/results/03_titration_by_mark_population.csv,
# slope of log10 raw median on log10 dose over the six tubes).
# EPIFLOW_EXP123_DIR = the "PBMC Analysis MAS NOV2026" folder (unpublished); [SKIP] without it.
X <- Sys.getenv("EPIFLOW_EXP123_DIR", "")
if (!up || !nzchar(X) || !dir.exists(X)) cat("  [SKIP] API not reachable or EPIFLOW_EXP123_DIR not set\n") else {
  u <- fromJSON(tx(POST(paste0(BASE, "/api/import/upload"), body = list(raw = upload_file(file.path(X, "01_data files/Subset Features/Exp123_CD45pos_nonapoptotic_6files_concat.csv")),
        scaling = upload_file(file.path(X, "01_data files/Scaling MAS Analysis-199373023306459-6.csv")), sample_sheet = upload_file(file.path(X, "01_data files/Subset Features/epiflow_sample_sheet.csv"))), encode = "multipart", timeout(1800))))
  ins <- fromJSON(tx(POST(paste0(BASE, "/api/import/inspect/", u$import_id), body = list(), encode = "json", timeout(1800))), simplifyVector = FALSE)
  cof <- setNames(vapply(ins$cofactors, function(r) { v <- r$default_cofactor; if (is.null(v)) NA_real_ else as.numeric(v) }, numeric(1)), vapply(ins$cofactors, function(r) r$epiflow_name, ""))
  invisible(POST(paste0(BASE, "/api/import/run/", u$import_id), body = list(dna_cofactor = 600, identity_full_path = TRUE, confirm_single_replicate = TRUE), encode = "json", timeout(1800)))
  repeat { p <- fromJSON(tx(GET(paste0(BASE, "/api/import/progress/", u$import_id), timeout(120)))); if (isTRUE(p$done) || !is.null(p$error)) break; Sys.sleep(1) }
  ld <- fromJSON(tx(POST(paste0(BASE, "/api/import/result/", u$import_id), body = list(action = "load"), encode = "json", timeout(1800))), simplifyVector = FALSE)
  check(is.null(p$error) && is.null(ld$error) && ld$n_cells == 354029 && length(unlist(ld$condition_levels)) == 6, "the full export imports: 354,029 cells, six dose levels of 'condition'")
  a5 <- ask(paste0("/api/controls/detect/", ld$session_id), list(pos_ids = list("Monocytes")))
  ctx$assign("res", a5$data); st5 <- ctx$get("TitrationIO.controlsStatus(res)")
  check(isTRUE(a5$ok) && length(a5$data$doses) == 6 && !any(grepl("No concentration series", unlist(st5$notes))) && any(grepl("No negative population found", unlist(st5$notes))),
        "controls check answers JSON: six doses (a concentration series), and no negative population, which the tab states")
  pops <- list(Monocytes = c("Monocytes", "CD33 Low", "CD14+ CD3- Monocytes"), B = "B cells", NK = "NK cells", NKT_like = "CD56+ NKT-like",
               CD4_T = c("CD4+ T/RA+ RO- naive-like", "CD4+ T/RO+ RA- memory", "CD4+ T/RO RA in transition", "CD4+ T"),
               CD4neg_T = c("CD4- T/RA+ RO- naive-like", "CD4- T/RO+ RA- memory", "CD4- T/RO RA in transition", "CD4- T"))
  ref <- read.csv(file.path(X, "05_analysis/results/03_titration_by_mark_population.csv"), stringsAsFactors = FALSE)
  got <- do.call(rbind, lapply(names(pops), function(pn) {
    j <- fromJSON(tx(POST(paste0(BASE, "/api/titration/sweep/", ld$session_id), body = list(pos_ids = as.list(pops[[pn]]), neg_ids = list(if (pn == "B") "Monocytes" else "B cells")), encode = "json", timeout(1800))), simplifyVector = FALSE)
    do.call(rbind, lapply(names(j$results), function(m) { tr <- j$results[[m]]$trajectory
      dose <- vapply(tr, function(x) as.numeric(x$dose), numeric(1)); raw <- cof[[m]] * sinh(vapply(tr, function(x) as.numeric(x$median_a), numeric(1)))
      data.frame(mark = m, population = pn, n_doses = length(dose), tab_slope = if (all(raw > 0)) unname(coef(lm(log10(raw) ~ log10(dose)))[2]) else NA_real_, stringsAsFactors = FALSE) })) }))
  mm <- merge(got, ref[!is.na(ref$loglog_slope), c("mark", "population", "loglog_slope")], by = c("mark", "population"))
  mm$diff <- mm$tab_slope - mm$loglog_slope
  check(nrow(mm) == sum(!is.na(ref$loglog_slope)) && all(mm$n_doses == 6), sprintf("every mark x population with a reference slope has a six-dose trajectory from the tab (%d)", nrow(mm)))
  bad <- mm[!is.finite(mm$diff) | abs(mm$diff) > 0.05, ]
  check(nrow(bad) == 0, sprintf("log-log slopes derived from the tab's medians agree with the reference table within 0.05 (max |difference| %.2g)%s", max(abs(mm$diff)),
                                if (nrow(bad)) paste0("; disagree: ", paste(bad$mark, bad$population, sprintf("%+.3f", bad$diff), collapse = "; ")) else ""))
}

cat(sprintf("\n%s: %d failure(s)\n", if (failures == 0) "ALL PASS" else "FAILURES", failures))
quit(status = if (failures == 0) 0 else 1)
