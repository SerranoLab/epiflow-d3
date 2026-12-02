# ============================================================================
# import.R — F4: OmiQ Import tab (replaces the Shiny "File to EpiFlow" converter)
# Serrano Lab | Boston University
#
# Inputs: a raw OmiQ CSV export (unmixed, untransformed; columns
# Orig_Row_Number, <Primary>___<Secondary> channels, filter columns such as
# OmiqFilter, OmiqFileIndex = the FCS filename), the OmiQ Scaling CSV
# (per-channel arcsinh cofactors, matched on the literal
# paste0(primary, "___", secondary)), and a REQUIRED sample sheet mapping
# every file to condition / genotype / replicate (identity from a sheet value
# or from an OmiQ filter column; one file may be the blank).
#
# F4a (this file's first half): readers, channel roles, cofactor table with
# suggestions, sample-sheet validation, group preview, scale check, inspect.
# ============================================================================

OMIQ_SEP <- "___"
OMIQ_DNA_RE  <- "fxcycle|^dna[0-9]*$|^dna$|sytox|dapi|hoechst|propidium|^pi$|7-?aad"
OMIQ_PH3_RE  <- "phs10h3|phh3|^ph3$|h3s10|h3ph|phos.*h3"
OMIQ_H3_RE   <- "^H3"
# N1: total H3 / total H4 is the staining normalizer, not a mark and not a
# phenotypic marker ("Total H3", "total_H4", "TotalH3").
OMIQ_NORM_RE <- "^total[ _-]?h[34]$"
# Roles of the measured channels: each is transformed with its own cofactor.
OMIQ_MEASURED_ROLES <- c("h3", "phenotypic", "normalizer", "dna", "ph3")
OMIQ_FILTER_RE <- "filter|gate|cluster|population|fsom|subset"
OMIQ_FILE_RE <- "omiqfileindex|file_?index|^file$|filename"
OMIQ_ROW_RE  <- "orig_row|row_?number|^rowid$|^eventid$"

# "FXCycleViolet*-A___FxCycle Violet-A" -> "FxCycle Violet"; "PE-A___Pax6 PE-A" -> "Pax6 PE"
omiq_clean_name <- function(x) {
  x2 <- sub(paste0(".*", OMIQ_SEP), "", x)
  x2 <- sub("\\|.*$", "", x2)
  x2 <- sub("-A$", "", x2)
  trimws(x2)
}
# EpiFlow column name: letters, digits, "_" only ("Pax6 PE" -> "Pax6_PE"); the
# DNA and phH3 channels get the canonical names the rest of EpiFlow expects.
omiq_column_name <- function(clean, role) {
  if (identical(role, "dna")) return("FxCycle")
  if (identical(role, "ph3")) return("phH3")
  nm <- gsub("[^A-Za-z0-9]+", "_", clean)
  gsub("^_+|_+$", "", nm)
}

omiq_role <- function(column, clean, is_numeric) {
  lc <- tolower(clean); lcol <- tolower(column)
  if (grepl(OMIQ_ROW_RE, lcol))   return("row")
  if (grepl(OMIQ_FILE_RE, lcol))  return("file")
  if (!is_numeric) return(if (grepl(OMIQ_FILTER_RE, lcol)) "filter" else "meta")
  if (grepl(OMIQ_DNA_RE, lc))     return("dna")
  if (grepl(OMIQ_PH3_RE, lc))     return("ph3")
  if (grepl(OMIQ_NORM_RE, lc))    return("normalizer")
  if (grepl(OMIQ_H3_RE, clean))   return("h3")
  "phenotypic"
}

# U3: the browser gzips the export before sending it. A gzip file (magic bytes
# 1f 8b) is decompressed to disk in 16 MB chunks, in place; any other file is
# left alone. The decompressed size is bounded (EPIFLOW_MAX_IMPORT_MB, default
# 1024) so a small crafted upload cannot fill the disk. Returns TRUE when the
# file was decompressed.
omiq_gunzip_in_place <- function(path) {
  con <- file(path, "rb"); magic <- readBin(con, "raw", 2L); close(con)
  if (length(magic) < 2L || !identical(magic, as.raw(c(0x1f, 0x8b)))) return(FALSE)
  max_bytes <- suppressWarnings(as.numeric(Sys.getenv("EPIFLOW_MAX_IMPORT_MB", "1024"))) * 1024^2
  if (!is.finite(max_bytes) || max_bytes <= 0) max_bytes <- Inf
  tmp <- paste0(path, ".unz")
  inp <- gzfile(path, "rb"); out <- file(tmp, "wb")
  total <- 0; ok <- FALSE
  on.exit({ try(close(inp), silent = TRUE); try(close(out), silent = TRUE); if (!ok) unlink(tmp) }, add = TRUE)
  repeat {
    chunk <- readBin(inp, "raw", 16L * 1024L^2)
    if (!length(chunk)) break
    total <- total + length(chunk)
    if (total > max_bytes) stop(sprintf("the export is larger than %.0f MB once decompressed", max_bytes / 1024^2))
    writeBin(chunk, out)
  }
  close(inp); close(out)
  if (!file.rename(tmp, path)) { file.copy(tmp, path, overwrite = TRUE); unlink(tmp) }
  ok <- TRUE
  TRUE
}

# U4: the export is parsed once per upload. data.table::fread when the package
# is installed (utils::read.csv otherwise, and as the fallback if fread fails);
# for a file in the session temp directory the parsed frame is cached beside
# it (<path>.parsed.rds, uncompressed) and every later step (inspect, each
# cell-cycle preview, the run) reads the cache. Files elsewhere (fixtures in
# the repo, tests) are never cached, so nothing is written next to them.
.omiq_parse_export <- function(path) {
  if (requireNamespace("data.table", quietly = TRUE)) {
    df <- tryCatch(data.table::fread(path, check.names = FALSE, stringsAsFactors = FALSE, data.table = FALSE,
                                     integer64 = "double", na.strings = "NA", showProgress = FALSE),
                   error = function(e) NULL)
    if (is.data.frame(df)) return(df)
  }
  utils::read.csv(path, check.names = FALSE, stringsAsFactors = FALSE)
}
omiq_read_export <- function(path, nrows = -1) {
  if (nrows >= 0) return(utils::read.csv(path, check.names = FALSE, stringsAsFactors = FALSE, nrows = nrows))
  in_tmp <- startsWith(normalizePath(path, mustWork = FALSE), normalizePath(tempdir(), mustWork = FALSE))
  cache <- paste0(path, ".parsed.rds")
  if (in_tmp && file.exists(cache) && isTRUE(file.mtime(cache) >= file.mtime(path))) {
    df <- tryCatch(readRDS(cache), error = function(e) NULL)
    if (is.data.frame(df)) return(df)
  }
  df <- .omiq_parse_export(path)
  if (in_tmp) tryCatch(saveRDS(df, cache, compress = FALSE), error = function(e) NULL)
  df
}

# The role overrides in force for an import: the request's `roles` when the
# body carries that key (an empty object means "no overrides"), else the roles
# the last inspect stored. Returned in one canonical form (NULL when empty,
# one string per column, sorted by column) so two equal sets compare identical.
omiq_roles_norm <- function(roles) {
  roles <- roles[!vapply(roles, is.null, logical(1))]
  if (!length(roles)) return(NULL)
  roles <- lapply(roles, function(r) as.character(r)[1])
  roles[order(names(roles))]
}
omiq_roles_for <- function(params, imp) if ("roles" %in% names(params)) omiq_roles_norm(params$roles) else imp$roles

# One row per column of the export: column, primary, secondary, clean_name,
# epiflow_name, role, role_auto, is_numeric.
# N1: `roles` is an optional named list (export column -> role) with the
# user's changes from the Import tab's channel table. Only a measured channel
# (numeric column) can change role, and only to another measured role; the
# EpiFlow name is recomputed from the final role (dna -> FxCycle, ph3 -> phH3).
# `role_auto` keeps what the name-based rule said.
omiq_channels <- function(df, roles = NULL) {
  cols <- names(df)
  is_num <- vapply(df, is.numeric, logical(1))
  has_sep <- grepl(OMIQ_SEP, cols, fixed = TRUE)
  primary   <- ifelse(has_sep, sub(paste0(OMIQ_SEP, ".*$"), "", cols), cols)
  secondary <- ifelse(has_sep, sub(paste0("^.*", OMIQ_SEP), "", cols), "")
  clean <- vapply(cols, omiq_clean_name, character(1))
  role <- mapply(omiq_role, cols, clean, is_num, USE.NAMES = FALSE)
  role_auto <- role
  roles <- roles[!vapply(roles, is.null, logical(1))]
  if (length(roles)) {
    unknown <- setdiff(names(roles), cols)
    if (length(unknown)) stop("role given for a column that is not in the export: ", paste(unknown, collapse = ", "))
    for (col in names(roles)) {
      new <- as.character(roles[[col]])[1]; i <- match(col, cols)
      if (!new %in% OMIQ_MEASURED_ROLES) stop("unknown role '", new, "' for ", col, " (roles: ", paste(OMIQ_MEASURED_ROLES, collapse = ", "), ")")
      if (!role[i] %in% OMIQ_MEASURED_ROLES) stop(col, " is not a measured channel (", role[i], "); its role cannot be changed")
      role[i] <- new
    }
    for (one in c("dna", "ph3")) if (sum(role == one) > 1) stop("more than one channel has the role '", one, "': ", paste(cols[role == one], collapse = ", "))
  }
  epi <- mapply(omiq_column_name, clean, role, USE.NAMES = FALSE)
  data.frame(column = cols, primary = unname(primary), secondary = unname(secondary),
             clean_name = unname(clean), epiflow_name = unname(epi), role = unname(role),
             role_auto = unname(role_auto), is_numeric = unname(is_num), stringsAsFactors = FALSE)
}

# The OmiQ Scaling CSV: Feature Name (Primary), Feature Name (Secondary),
# Scaling Type, Cofactor, Min, Max, Min Z, Max Z. Key = primary___secondary
# (bare primary when the secondary is empty).
omiq_scaling <- function(path) {
  sc <- utils::read.csv(path, check.names = FALSE, stringsAsFactors = FALSE)
  need <- c("Feature Name (Primary)", "Feature Name (Secondary)", "Scaling Type", "Cofactor")
  miss <- setdiff(need, names(sc))
  if (length(miss)) stop("Scaling CSV is missing columns: ", paste(miss, collapse = ", "))
  prim <- as.character(sc[["Feature Name (Primary)"]]); sec <- as.character(sc[["Feature Name (Secondary)"]])
  sec[is.na(sec)] <- ""
  key <- ifelse(nzchar(sec), paste0(prim, OMIQ_SEP, sec), prim)
  cof <- suppressWarnings(as.numeric(sc[["Cofactor"]]))
  data.frame(key = key, primary = prim, secondary = sec, scaling_type = as.character(sc[["Scaling Type"]]),
             cofactor = cof, stringsAsFactors = FALSE)
}

# The Scaling CSV row for one export column (D1 / R41): the literal
# Primary___Secondary key first; when that fails, the primary name alone,
# provided exactly one Scaling row carries it (OmiQ can show a different
# secondary label in the two exports, e.g. "DNA" vs "DNA Content"). No match
# returns a zero-row frame, so `nrow(sc) > 0` means what it says.
omiq_scaling_row <- function(col, scaling) {
  i <- match(col, scaling$key)
  if (is.na(i)) {
    prim <- strsplit(as.character(col), OMIQ_SEP, fixed = TRUE)[[1]][1]
    j <- which(scaling$primary == prim)
    if (length(j) == 1) i <- j
  }
  if (is.na(i)) scaling[0, , drop = FALSE] else scaling[i, , drop = FALSE]
}

# ---- density helpers (ported from the Shiny converter, with the debris guard) ----
# Prominent peaks of a density: local maxima at or above `prominence` × the
# tallest. The two TALLEST prominent peaks are returned ordered by position,
# so a sub-G1 debris peak (small, left of G1) can never become "peak 1".
# Values below the 1st percentile are ignored before the density is fit.
# Two peaks closer than `min_sep` (0.35 on the arcsinh scale; G1 and G2 sit
# ln 2 ≈ 0.69 apart) are one split peak, not G1 / G2: only the taller is kept.
OMIQ_MIN_PEAK_SEP <- 0.35
omiq_density_peaks <- function(x, prominence = 0.20, trim_low = 0.01, min_sep = OMIQ_MIN_PEAK_SEP) {
  x <- x[is.finite(x)]
  if (length(x) >= 10 && trim_low > 0) x <- x[x >= stats::quantile(x, trim_low, names = FALSE)]
  if (length(x) < 10) return(list(x = NULL, y = NULL, peaks = numeric(0), heights = numeric(0)))
  d <- tryCatch(stats::density(x, bw = "SJ", n = 2048), error = function(e) stats::density(x, n = 2048))
  n <- length(d$y)
  is_peak <- c(FALSE, d$y[2:(n - 1)] > d$y[1:(n - 2)] & d$y[2:(n - 1)] >= d$y[3:n], FALSE)
  idx <- which(is_peak)
  if (!length(idx)) idx <- which.max(d$y)
  h <- d$y[idx]
  keep <- idx[h >= prominence * max(h)]
  kh <- d$y[keep]
  top <- keep[order(kh, decreasing = TRUE)][seq_len(min(2, length(keep)))]
  top <- sort(top)
  if (length(top) == 2 && abs(d$x[top[2]] - d$x[top[1]]) < min_sep) top <- top[which.max(d$y[top])]
  list(x = d$x, y = d$y, peaks = d$x[top], heights = d$y[top], all_peaks = d$x[keep])
}

# G0/G1 mode: the lower of the two tallest prominent peaks (prominence 0.20);
# median when fewer than 10 values. `prefer_lower = FALSE` returns the tallest.
omiq_find_mode <- function(x, prefer_lower = TRUE) {
  x <- x[is.finite(x)]
  if (length(x) < 10) return(stats::median(x))
  p <- omiq_density_peaks(x, prominence = 0.20)
  if (!length(p$peaks)) return(stats::median(x))
  if (!prefer_lower || length(p$peaks) == 1) p$peaks[which.max(p$heights)] else p$peaks[1]
}

# G2/M threshold: the valley between the two tallest prominent peaks
# (prominence 0.10). Fallbacks as in the converter: < 50 values -> 75th
# percentile; one prominent peak -> 90th percentile. Returns value + rule.
omiq_find_valley <- function(x) {
  x <- x[is.finite(x)]
  if (length(x) < 50) return(list(threshold = unname(stats::quantile(x, 0.75)), rule = "percentile_75_fallback", peaks = numeric(0)))
  p <- omiq_density_peaks(x, prominence = 0.10)
  if (length(p$peaks) < 2) return(list(threshold = unname(stats::quantile(x, 0.90)), rule = "unimodal_percentile_90", peaks = p$peaks))
  i1 <- which.min(abs(p$x - p$peaks[1])); i2 <- which.min(abs(p$x - p$peaks[2]))
  seg <- i1:i2
  list(threshold = p$x[seg][which.min(p$y[seg])], rule = "valley", peaks = p$peaks)
}

# ---- sample sheet -----------------------------------------------------------
# Required: file, condition, genotype, replicate. Optional: identity (a value,
# or the name of an export column such as OmiqFilter), role ("blank" marks
# the one blank file), any extra column (carried through as metadata).
omiq_sample_sheet <- function(path, files, export_cols = character(0)) {
  sh <- utils::read.csv(path, check.names = FALSE, stringsAsFactors = FALSE, na.strings = c("NA"))
  names(sh) <- trimws(names(sh))
  for (nm in names(sh)) if (is.character(sh[[nm]])) sh[[nm]] <- trimws(sh[[nm]])
  errors <- character(0); warnings <- character(0)
  need <- c("file", "condition", "genotype", "replicate")
  miss <- setdiff(need, names(sh))
  if (length(miss)) return(list(sheet = sh, errors = paste0("sample sheet is missing required column(s): ", paste(miss, collapse = ", ")), warnings = warnings))
  if (!"role" %in% names(sh)) sh$role <- ""
  if (!"identity" %in% names(sh)) sh$identity <- ""
  sh$role[is.na(sh$role)] <- ""; sh$identity[is.na(sh$identity)] <- ""
  sh$role <- tolower(sh$role)
  blank <- sh$file[sh$role == "blank"]
  if (length(blank) > 1) errors <- c(errors, paste0("more than one file is marked role = blank: ", paste(blank, collapse = ", ")))
  dup <- sh$file[duplicated(sh$file)]
  if (length(dup)) errors <- c(errors, paste0("file listed more than once in the sample sheet: ", paste(unique(dup), collapse = ", ")))
  unknown <- setdiff(sh$file, files)
  if (length(unknown)) errors <- c(errors, paste0("sample-sheet file(s) not in the export: ", paste(unknown, collapse = ", ")))
  unmapped <- setdiff(files, sh$file)
  if (length(unmapped)) errors <- c(errors, paste0("export file(s) missing from the sample sheet: ", paste(unmapped, collapse = ", ")))
  stained <- sh[sh$role != "blank", , drop = FALSE]
  for (nm in need[-1]) {
    bad <- stained$file[is.na(stained[[nm]]) | !nzchar(as.character(stained[[nm]]))]
    if (length(bad)) errors <- c(errors, paste0("empty '", nm, "' for: ", paste(bad, collapse = ", ")))
  }
  # identity source: a per-file value, or an export column name (per cell)
  id_vals <- unique(stained$identity[nzchar(stained$identity)])
  identity_source <- if (!length(id_vals)) "All" else if (length(id_vals) == 1 && id_vals %in% export_cols) id_vals else "sheet"
  extras <- setdiff(names(sh), c(need, "identity", "role"))
  # group preview: samples per condition × genotype (blank excluded)
  groups <- NULL
  if (nrow(stained)) {
    g <- stained %>% dplyr::group_by(condition, genotype) %>%
      dplyr::summarise(n_replicates = dplyr::n_distinct(replicate), n_files = dplyr::n(),
                       replicates = paste(sort(unique(as.character(replicate))), collapse = ", "), .groups = "drop") %>%
      dplyr::mutate(single_replicate = n_replicates < 2) %>% as.data.frame()
    groups <- g
  }
  list(sheet = sh, errors = errors, warnings = warnings, blank_file = if (length(blank) == 1) blank else NULL,
       identity_source = identity_source, extras = extras, groups = groups,
       single_replicate_groups = if (!is.null(groups)) groups[groups$single_replicate, c("condition", "genotype"), drop = FALSE] else NULL)
}

# ---- scale check ------------------------------------------------------------
# A raw (unmixed, untransformed) export has channel values in the thousands;
# a scaled export never leaves roughly [-5, 15]. A declared-raw file whose
# channels all stay below 50 in absolute value is refused as already
# transformed; a declared-scaled file with values above 500 is refused as raw.
omiq_scale_check <- function(df, channels, declared = "raw") {
  chan <- channels$column[channels$role %in% OMIQ_MEASURED_ROLES]
  mx <- vapply(chan, function(c) max(abs(df[[c]]), na.rm = TRUE), numeric(1))
  if (identical(declared, "raw") && all(mx < 50)) {
    return(list(ok = FALSE, max_abs = max(mx), message = sprintf(
      "This file looks already transformed (largest |value| across channels = %.3g); the Import tab needs the raw, unmixed export (Scaling: none). Upload the raw export, or declare this file as scaled.", max(mx))))
  }
  if (identical(declared, "scaled") && any(mx > 500)) {
    return(list(ok = FALSE, max_abs = max(mx), message = sprintf(
      "This file looks untransformed (largest |value| = %.3g) but was declared scaled.", max(mx))))
  }
  list(ok = TRUE, max_abs = max(mx), message = NULL)
}

# ---- cofactors --------------------------------------------------------------
# Per channel: the OmiQ cofactor (Scaling CSV, exact key match) beside a
# data-driven suggestion — 1.4826 × MAD of the blank file's raw values
# (rule "blank_mad"; stats::mad already carries the 1.4826 constant). DNA
# channels get no suggestion. Without a blank: 1.4826 × MAD of the stained
# values below the lowest density mode (rule "negative_mode", weaker = TRUE).
omiq_cofactor_table <- function(df, channels, scaling, blank_file = NULL, file_col = NULL) {
  ch <- channels[channels$role %in% OMIQ_MEASURED_ROLES, , drop = FALSE]
  blank_rows <- if (!is.null(blank_file) && !is.null(file_col)) df[[file_col]] == blank_file else rep(FALSE, nrow(df))
  rows <- lapply(seq_len(nrow(ch)), function(i) {
    col <- ch$column[i]; role <- ch$role[i]
    sc <- omiq_scaling_row(col, scaling)
    omiq_cof <- if (nrow(sc) && identical(sc$scaling_type, "Arcsinh") && is.finite(sc$cofactor)) sc$cofactor else NA_real_
    sug <- NA_real_; rule <- NA_character_; weaker <- FALSE
    if (role != "dna") {
      if (any(blank_rows)) {
        v <- df[[col]][blank_rows]; v <- v[is.finite(v)]
        if (length(v) >= 20) { sug <- stats::mad(v); rule <- "blank_mad" }
      } else {
        v <- df[[col]][!blank_rows]; v <- v[is.finite(v)]
        if (length(v) >= 50) {
          m <- omiq_find_mode(v, prefer_lower = TRUE)
          neg <- v[v < m]
          if (length(neg) >= 20) { sug <- stats::mad(neg); rule <- "negative_mode"; weaker <- TRUE }
        }
      }
      if (is.finite(sug) && sug <= 0) { sug <- NA_real_; rule <- NA_character_ }
    }
    list(column = col, channel = ch$clean_name[i], epiflow_name = ch$epiflow_name[i], role = role,
         omiq_cofactor = omiq_cof, in_scaling_csv = nrow(sc) > 0,
         suggested_cofactor = if (is.finite(sug)) signif(sug, 3) else NA_real_, suggestion_rule = rule, weaker = weaker,
         default_cofactor = if (is.finite(omiq_cof)) omiq_cof else if (is.finite(sug)) signif(sug, 3) else NA_real_,
         default_rule = if (is.finite(omiq_cof)) "omiq" else if (is.finite(sug)) rule else NA_character_)
  })
  rows
}

# ---- declared-scaled exports -------------------------------------------------
# A scaled export (OmiQ's "Export Data") is accepted when the Scaling CSV is
# present: raw = c × sinh(x) per channel, then the identical path (cofactor
# panel, suggestions, transform, stamps) with source_scale = "scaled".
# Channels absent from the Scaling CSV cannot be back-transformed and are
# reported. Without a Scaling CSV the values are kept as they are and the
# cofactor rule is "unknown" (the caller warns).
omiq_back_transform <- function(df, channels, scaling) {
  chan <- channels$column[channels$role %in% OMIQ_MEASURED_ROLES]
  missing <- character(0)
  for (col in chan) {
    sc <- omiq_scaling_row(col, scaling)
    if (nrow(sc) && identical(sc$scaling_type, "Arcsinh") && is.finite(sc$cofactor) && sc$cofactor > 0) {
      df[[col]] <- sc$cofactor * sinh(df[[col]])
    } else missing <- c(missing, col)
  }
  list(df = df, missing = missing)
}

# ---- inspect ----------------------------------------------------------------
# Everything the Import tab's preview needs, from the uploaded files.
# scaling_path may be NULL only for a declared-scaled export.
omiq_inspect <- function(raw_path, scaling_path, sheet_path, declared = "raw", roles = NULL) {
  df <- omiq_read_export(raw_path)
  channels <- omiq_channels(df, roles)
  file_col <- channels$column[channels$role == "file"][1]
  row_col  <- channels$column[channels$role == "row"][1]
  if (is.na(file_col)) return(list(error = "No OmiqFileIndex column: the export must carry the source file per cell."))
  scale <- omiq_scale_check(df, channels, declared)
  if (!scale$ok) return(list(error = scale$message, scale_check = scale))
  files <- sort(unique(as.character(df[[file_col]])))
  counts <- as.data.frame(table(df[[file_col]]), stringsAsFactors = FALSE); names(counts) <- c("file", "n_cells")
  scaling <- if (!is.null(scaling_path) && file.exists(scaling_path) && file.size(scaling_path) > 0)
    tryCatch(omiq_scaling(scaling_path), error = function(e) NULL) else NULL
  if (is.null(scaling) && identical(declared, "raw")) return(list(error = "Scaling CSV could not be read (expected the OmiQ 'Scaling-<workflow>-<task>.csv'); it is required for a raw export."))
  warnings <- character(0); back_transformed <- FALSE; not_back_transformed <- character(0)
  if (identical(declared, "scaled")) {
    if (!is.null(scaling)) {
      bt <- omiq_back_transform(df, channels, scaling)
      df <- bt$df; back_transformed <- TRUE; not_back_transformed <- bt$missing
      if (length(bt$missing)) warnings <- c(warnings, paste0("channels not in the Scaling CSV were left on the scaled axis: ", paste(bt$missing, collapse = ", ")))
    } else {
      warnings <- c(warnings, paste("Scaled export without a Scaling CSV: values are kept as they are (cofactor unknown, rule 'unknown');",
                                    "no cofactor suggestion is possible and cofactor-dependent features will refuse this file."))
    }
  }
  filter_cols <- channels$column[channels$role == "filter"]
  sheet <- tryCatch(omiq_sample_sheet(sheet_path, files, export_cols = filter_cols), error = function(e) list(errors = paste("sample sheet could not be read:", e$message)))
  if (length(sheet$errors)) return(list(error = paste(sheet$errors, collapse = " | "), sheet_errors = sheet$errors, files = counts))
  cof <- if (!is.null(scaling)) omiq_cofactor_table(df, channels, scaling, blank_file = sheet$blank_file, file_col = file_col) else
    lapply(which(channels$role %in% OMIQ_MEASURED_ROLES), function(i) list(
      column = channels$column[i], channel = channels$clean_name[i], epiflow_name = channels$epiflow_name[i], role = channels$role[i],
      omiq_cofactor = NA_real_, in_scaling_csv = FALSE, suggested_cofactor = NA_real_, suggestion_rule = NA_character_, weaker = FALSE,
      default_cofactor = NA_real_, default_rule = "unknown"))
  missing_scaling <- vapply(cof, function(r) !isTRUE(r$in_scaling_csv), logical(1))
  filter_levels <- lapply(filter_cols, function(c) sort(unique(as.character(df[[c]])))); names(filter_levels) <- filter_cols
  list(
    n_rows = nrow(df), n_files = length(files), files = counts,
    channels = channels, filter_columns = safe_I(filter_cols), filter_levels = filter_levels,
    normalizer_channel = safe_I(channels$epiflow_name[channels$role == "normalizer"]),   # N1
    row_column = row_col, file_column = file_col,
    scale_check = scale,
    sample_sheet = sheet$sheet, blank_file = sheet$blank_file, identity_source = sheet$identity_source,
    sheet_extras = safe_I(sheet$extras), groups = sheet$groups,
    single_replicate_groups = sheet$single_replicate_groups,
    any_single_replicate = !is.null(sheet$single_replicate_groups) && nrow(sheet$single_replicate_groups) > 0,
    cofactors = cof,
    channels_missing_from_scaling = safe_I(vapply(cof[missing_scaling], function(r) r$channel, character(1))),
    has_blank = !is.null(sheet$blank_file),
    suggestion_rule = if (is.null(scaling)) "none (no Scaling CSV)" else if (!is.null(sheet$blank_file)) "blank_mad" else "negative_mode (no blank marked; weaker)",
    source_scale = declared, has_scaling_csv = !is.null(scaling), back_transformed = back_transformed,
    channels_not_back_transformed = safe_I(not_back_transformed),
    warnings = safe_I(warnings)
  )
}

# Sample-sheet template: one row per export file, blank columns to fill.
omiq_sheet_template <- function(files) {
  tpl <- data.frame(file = files, condition = "", genotype = "", replicate = "", identity = "", role = "", stringsAsFactors = FALSE)
  tc <- textConnection("out", "w", local = TRUE); utils::write.csv(tpl, tc, row.names = FALSE); close(tc)
  paste(out, collapse = "\n")
}

# ============================================================================
# F4b: transform, cell-cycle gating (ported from the Shiny converter), long
# format, stamped attributes, and the run job.
# ============================================================================

# Shared loader for inspect and run: the export as RAW values (back-transformed
# when declared scaled and a Scaling CSV exists), channels, scaling, flags.
omiq_load_prepared <- function(raw_path, scaling_path, declared = "raw", roles = NULL) {
  df <- omiq_read_export(raw_path)
  channels <- omiq_channels(df, roles)
  scaling <- if (!is.null(scaling_path) && file.exists(scaling_path) && file.size(scaling_path) > 0)
    tryCatch(omiq_scaling(scaling_path), error = function(e) NULL) else NULL
  back_transformed <- FALSE; not_bt <- character(0)
  if (identical(declared, "scaled") && !is.null(scaling)) {
    bt <- omiq_back_transform(df, channels, scaling); df <- bt$df; back_transformed <- TRUE; not_bt <- bt$missing
  }
  list(df = df, channels = channels, scaling = scaling, back_transformed = back_transformed,
       not_back_transformed = not_bt, values_are_raw = identical(declared, "raw") || back_transformed)
}

# Per-sample DNA alignment and cell-cycle assignment. `dna_g` is the DNA on
# the GATING scale (asinh(raw / dna_gating_cofactor)); `sample` the file per
# cell; `ph3` the transformed phH3 or NULL; `group` the per-cell genotype
# (for threshold_scope = "per_group").
# G1 peak width: full width at half maximum of the G0/G1 peak on the gating
# scale, expressed as a % CV (FWHM / 2.3548 = the SD of a Gaussian peak,
# divided by the mode). Flagged above 10 %.
omiq_g1_peak_cv <- function(x, g1_mode) {
  x <- x[is.finite(x)]
  if (length(x) < 10 || !is.finite(g1_mode) || g1_mode == 0) return(NA_real_)
  d <- tryCatch(stats::density(x[x >= stats::quantile(x, 0.01)], bw = "SJ", n = 2048), error = function(e) stats::density(x, n = 2048))
  i <- which.min(abs(d$x - g1_mode)); h <- d$y[i]; n <- length(d$y)
  lo <- i; while (lo > 1 && d$y[lo - 1] >= 0.5 * h) lo <- lo - 1
  hi <- i; while (hi < n && d$y[hi + 1] >= 0.5 * h) hi <- hi + 1
  fwhm <- d$x[hi] - d$x[lo]
  100 * (fwhm / 2.3548) / abs(g1_mode)
}

# `support` is an optional named list of per-cell vectors (Ki67 on the
# arcsinh scale) used ONLY for QC after assignment, never as an input.
omiq_cell_cycle <- function(dna_g, sample, ph3 = NULL, group = NULL, opts = list(), support = list()) {
  method <- opts$method %||% "valley"            # valley | percentile | ln2 | manual
  scope  <- opts$threshold_scope %||% "global"   # global | per_group
  s_on   <- isTRUE(opts$s_phase)
  s_fraction <- as.numeric(opts$s_fraction %||% 0.4)
  pct    <- as.numeric(opts$percentile %||% 0.75)   # for method = "percentile" (0.75 or 0.90, explicit)
  n <- length(dna_g)
  samples <- sort(unique(as.character(sample)))
  # 1. align each sample's G0/G1 mode to zero; a sample with fewer than 10
  #    finite DNA values has no mode: its cells stay "Unassigned".
  g1_mode <- vapply(samples, function(s) { v <- dna_g[sample == s]; v <- v[is.finite(v)]; if (length(v) < 10) NA_real_ else omiq_find_mode(v, prefer_lower = TRUE) }, numeric(1))
  aligned <- dna_g - unname(g1_mode[as.character(sample)])
  # 2. G2/M threshold on the aligned scale.
  # "valley": the valley between the two prominent peaks; when no second peak
  # exists the rule falls back to "ln2_midpoint" — the G2 population sits at
  # +ln 2 above the aligned G0/G1 mode (twice the DNA), so the threshold is
  # +ln(2)/2. The percentile rules are explicit methods only, never fallbacks.
  ln2_rule <- list(threshold = log(2) / 2, rule = "ln2_midpoint", peaks = numeric(0))
  thr_one <- function(x) switch(method,
    manual = list(threshold = as.numeric(opts$g2_threshold), rule = "manual", peaks = numeric(0)),
    percentile = list(threshold = unname(stats::quantile(x, pct, na.rm = TRUE)), rule = paste0("percentile_", round(100 * pct)), peaks = numeric(0)),
    ln2 = ln2_rule,
    { v <- omiq_find_valley(x[is.finite(x)]); if (identical(v$rule, "valley")) v else c(ln2_rule, list(valley_attempt = v$rule)) })
  if (identical(scope, "per_group") && !is.null(group)) {
    groups <- sort(unique(as.character(group)))
    per <- lapply(groups, function(g) thr_one(aligned[group == g])); names(per) <- groups
    g2_threshold <- vapply(per, function(p) p$threshold, numeric(1)); g2_rule <- vapply(per, function(p) p$rule, character(1))
    row_thr <- unname(g2_threshold[as.character(group)])
  } else {
    one <- thr_one(aligned); g2_threshold <- one$threshold; g2_rule <- one$rule; row_thr <- rep(one$threshold, n)
  }
  # 3. phH3 threshold (M phase): valley on the stained phH3; 2.5 only when unimodal; manual override
  ph3_threshold <- NA_real_; ph3_rule <- NA_character_
  if (!is.null(ph3)) {
    if (!is.null(opts$ph3_threshold) && is.finite(as.numeric(opts$ph3_threshold))) { ph3_threshold <- as.numeric(opts$ph3_threshold); ph3_rule <- "manual" }
    else { v <- omiq_find_valley(ph3); if (identical(v$rule, "valley")) { ph3_threshold <- v$threshold; ph3_rule <- "valley" } else { ph3_threshold <- 2.5; ph3_rule <- "unimodal_default" } }
  }
  # 4. S boundary = fraction of the G2/M threshold (rescaled per group)
  row_s <- if (s_on) row_thr * s_fraction else NULL
  # 5. assignment (the converter's four branches)
  above <- aligned > row_thr
  mitotic <- if (!is.null(ph3)) ph3 > ph3_threshold else NULL
  cc <- if (s_on && !is.null(ph3)) ifelse(aligned <= row_s, "G0/G1", ifelse(!above, "S", ifelse(mitotic, "M", "G2")))
    else if (s_on) ifelse(aligned <= row_s, "G0/G1", ifelse(!above, "S", "G2/M"))
    else if (!is.null(ph3)) ifelse(!above, "G0/G1", ifelse(mitotic, "M", "G2"))
    else ifelse(!above, "G0/G1", "G2/M")
  cc[is.na(cc)] <- "Unassigned"
  # 6. QC per sample: G1 mode (gating scale), G2-G1 peak spacing (expected ln 2), CV of G1 modes
  spacing <- vapply(samples, function(s) { v <- dna_g[sample == s]; v <- v[is.finite(v)]; if (length(v) < 10) return(NA_real_); p <- omiq_density_peaks(v, prominence = 0.10); if (length(p$peaks) == 2) diff(p$peaks) else NA_real_ }, numeric(1))
  qc <- data.frame(sample = samples, g1_mode = unname(g1_mode), g2_g1_spacing = unname(spacing),
                   spacing_flag = ifelse(is.na(g1_mode), "no G1 mode (Unassigned)", ifelse(is.na(spacing), "no second peak", ifelse(spacing < 0.55 | spacing > 0.85, "OUT OF RANGE", "OK"))),
                   n_cells = as.integer(table(factor(sample, levels = samples))), stringsAsFactors = FALSE)
  cv <- function(v) { v <- v[is.finite(v)]; if (length(v) >= 2 && mean(v) != 0) 100 * stats::sd(v) / abs(mean(v)) else NA_real_ }
  cv_all <- cv(g1_mode)
  qc$g1_mode_cv_pct <- cv_all
  qc$g1_cv_flag <- if (is.na(cv_all)) "n/a" else if (cv_all > 15) "HIGH" else if (cv_all > 8) "MODERATE" else "OK"
  # G1 peak CV per sample (FWHM of the G0/G1 peak on the gating scale, as % CV; flagged above 10 %)
  qc$g1_peak_cv_pct <- vapply(samples, function(s) omiq_g1_peak_cv(dna_g[sample == s], g1_mode[[s]]), numeric(1))
  qc$g1_peak_cv_flag <- ifelse(is.na(qc$g1_peak_cv_pct), "n/a", ifelse(qc$g1_peak_cv_pct > 10, "HIGH", "OK"))
  g2_resolved <- sum(!is.na(spacing))
  # 7. support-marker QC (optional, never an input to the assignment): Ki67
  #    should be higher in assigned G2/M than in G0/G1. Absent → no columns.
  g2m <- cc %in% c("G2", "M", "G2/M"); g1c <- cc == "G0/G1"
  med_by <- function(v, sel) vapply(samples, function(s) { w <- v[sample == s & sel]; if (sum(is.finite(w)) >= 5) stats::median(w, na.rm = TRUE) else NA_real_ }, numeric(1))
  if (!is.null(support$Ki67)) {
    qc$ki67_median_g1 <- unname(med_by(support$Ki67, g1c)); qc$ki67_median_g2m <- unname(med_by(support$Ki67, g2m))
    qc$ki67_flag <- ifelse(is.na(qc$ki67_median_g1) | is.na(qc$ki67_median_g2m), "n/a", ifelse(qc$ki67_median_g2m > qc$ki67_median_g1, "OK", "NOT HIGHER in G2/M"))
  }
  list(cell_cycle = cc, aligned = aligned,
       gating = list(method = method, threshold_scope = scope, g2_threshold = g2_threshold, g2_rule = g2_rule,
                     s_phase = s_on, s_rule = "fraction_of_g2_threshold", s_fraction = s_fraction,
                     ph3_threshold = ph3_threshold, ph3_rule = ph3_rule, alignment = "per sample (G0/G1 mode subtracted)",
                     support_markers = names(support), phases = sort(unique(cc)),
                     n_samples = length(samples), g2_resolved_n = g2_resolved,
                     g2_resolved = g2_resolved > length(samples) / 2,   # most samples show a G2 peak
                     g1_peak_cv_mean = mean(qc$g1_peak_cv_pct, na.rm = TRUE), qc = qc))
}

# The whole import: returns list(data, summary, contract) or stops with a message.
# `progress(stage, pct, message)` is called at each step.
omiq_run <- function(imp, params, progress = function(...) NULL) {
  progress("read", 5, "Reading the export")
  roles <- omiq_roles_for(params, imp)   # N1: the user's role changes (run body, else what inspect stored)
  prep <- omiq_load_prepared(imp$paths$raw, imp$paths$scaling, imp$declared_scale, roles = roles)
  df <- prep$df; channels <- prep$channels
  ins <- omiq_inspect(imp$paths$raw, imp$paths$scaling, imp$paths$sample_sheet, declared = imp$declared_scale, roles = roles)
  if (!is.null(ins$error)) stop(ins$error)
  file_col <- ins$file_column; row_col <- ins$row_column
  sheet <- ins$sample_sheet
  # single-replicate guard
  if (isTRUE(ins$any_single_replicate) && !isTRUE(params$confirm_single_replicate)) {
    srg <- ins$single_replicate_groups
    stop("Group(s) with a single replicate: ", paste(paste(srg$condition, srg$genotype, sep = " / "), collapse = "; "),
         ". Replicate-level tests will not be estimable for them; set confirm_single_replicate = TRUE to export anyway.")
  }
  # blank out; per-file metadata in
  blank_file <- ins$blank_file
  keep <- if (!is.null(blank_file)) df[[file_col]] != blank_file else rep(TRUE, nrow(df))
  df <- df[keep, , drop = FALSE]
  stained <- sheet[sheet$role != "blank", , drop = FALSE]
  m <- match(as.character(df[[file_col]]), stained$file)
  if (anyNA(m)) stop("cells from a file that is not in the sample sheet: ", paste(unique(df[[file_col]][is.na(m)]), collapse = ", "))
  progress("metadata", 20, "Joining the sample sheet")
  extras <- setdiff(names(stained), c("file", "condition", "genotype", "replicate", "identity", "role"))
  cells <- data.frame(cell_id = seq_len(nrow(df)), orig_row_number = if (!is.na(row_col)) df[[row_col]] else NA_integer_,
                      omiq_file = as.character(df[[file_col]]),
                      condition = as.character(stained$condition[m]), genotype = as.character(stained$genotype[m]),
                      replicate = as.character(stained$replicate[m]), stringsAsFactors = FALSE)
  for (e in extras) cells[[e]] <- stained[[e]][m]
  # identity: a filter column (per cell; last path segment unless asked otherwise), the sheet value, or "All"
  id_src <- params$identity_source %||% ins$identity_source
  filter_cols <- channels$column[channels$role == "filter"]
  if (id_src %in% filter_cols) {
    idv <- as.character(df[[id_src]])
    if (!isTRUE(params$identity_full_path)) idv <- sub("^.*/", "", idv)
    cells$identity <- idv
  } else if (identical(id_src, "sheet")) cells$identity <- as.character(stained$identity[m])
  else cells$identity <- "All"
  cells$identity[is.na(cells$identity) | !nzchar(cells$identity)] <- "Unassigned"
  # cofactors: chosen per channel (named by EpiFlow name), else the inspect defaults
  cof_tbl <- ins$cofactors
  chosen <- list(); rules <- list()
  for (r in cof_tbl) {
    nm <- r$epiflow_name
    v <- params$cofactors[[nm]]; rl <- params$cofactor_rule[[nm]]
    if (is.null(v) || !is.finite(as.numeric(v))) { v <- r$default_cofactor; rl <- r$default_rule }
    chosen[[nm]] <- as.numeric(v); rules[[nm]] <- if (is.null(rl)) "manual" else as.character(rl)
  }
  dna_name <- channels$epiflow_name[channels$role == "dna"][1]
  dna_cof <- if (!is.na(dna_name)) (if (!is.null(params$dna_cofactor)) as.numeric(params$dna_cofactor) else chosen[[dna_name]]) else NA_real_
  if (!is.na(dna_name) && is.finite(dna_cof)) { chosen[[dna_name]] <- dna_cof; if (!is.null(params$dna_cofactor)) rules[[dna_name]] <- "manual" }
  dna_gating_cof <- if (!is.na(dna_name)) (if (!is.null(params$dna_gating_cofactor)) as.numeric(params$dna_gating_cofactor) else dna_cof) else NA_real_
  unknown <- vapply(chosen, function(v) !is.finite(v) || v <= 0, logical(1))   # U6: 0 is not a cofactor
  if (any(unknown) && prep$values_are_raw) stop("No cofactor for channel(s): ", paste(names(chosen)[unknown], collapse = ", "), " — set one in the cofactor panel.")
  # transform
  progress("transform", 35, "Applying asinh(x / cofactor) per channel")
  chan <- channels[channels$role %in% OMIQ_MEASURED_ROLES, , drop = FALSE]
  wide <- cells
  for (i in seq_len(nrow(chan))) {
    nm <- chan$epiflow_name[i]; x <- df[[chan$column[i]]]
    wide[[nm]] <- if (prep$values_are_raw && is.finite(chosen[[nm]])) asinh(x / chosen[[nm]]) else x
  }
  # cell cycle
  progress("cellcycle", 55, "Gating the cell cycle (per-sample G0/G1 alignment)")
  gating <- NULL
  if (!is.na(dna_name)) {
    raw_dna <- df[[chan$column[chan$role == "dna"][1]]]
    if (isTRUE(params$outliers)) {
      lo <- as.numeric(params$outlier_low_pct %||% 1); hi <- as.numeric(params$outlier_high_pct %||% 99)
      b <- stats::quantile(raw_dna, c(lo, hi) / 100, na.rm = TRUE)
      ok <- raw_dna >= b[1] & raw_dna <= b[2]
      df <- df[ok, , drop = FALSE]; wide <- wide[ok, , drop = FALSE]; raw_dna <- raw_dna[ok]; wide$cell_id <- seq_len(nrow(wide))
    }
    dna_g <- if (prep$values_are_raw) asinh(raw_dna / dna_gating_cof) else raw_dna
    ph3 <- if ("phH3" %in% names(wide)) wide$phH3 else NULL
    # support marker for QC only: a Ki67 channel, when present
    support <- list()
    ki <- grep("^ki67$", names(wide), ignore.case = TRUE, value = TRUE); if (length(ki)) support$Ki67 <- wide[[ki[1]]]
    cc <- omiq_cell_cycle(dna_g, wide$omiq_file, ph3 = ph3, group = wide$genotype, opts = params$cell_cycle %||% list(), support = support)
    wide$cell_cycle <- cc$cell_cycle; wide$FxCycle_aligned <- cc$aligned
    gating <- cc$gating
    gating$outliers <- if (isTRUE(params$outliers)) list(low_pct = lo, high_pct = hi, removed = sum(!ok)) else list(removed = 0L)
  } else wide$cell_cycle <- "Unassigned"
  # long format
  progress("long", 80, "Writing the long format")
  h3 <- chan$epiflow_name[chan$role == "h3"]
  # N1: the normalizer (total H3 / H4) is a per-cell column like a phenotypic
  # marker, but it is named in the contract so the loader keeps it out of the
  # marker lists. It never enters the H3PTM rows (only role "h3" is pivoted).
  normalizer <- chan$epiflow_name[chan$role == "normalizer"]
  phenotype_only <- length(h3) == 0
  long <- if (phenotype_only) { wide$H3PTM <- "none"; wide$value <- NA_real_; wide } else
    tidyr::pivot_longer(wide, cols = dplyr::all_of(h3), names_to = "H3PTM", values_to = "value") %>% as.data.frame()
  # stamps
  contract <- list(
    epiflow_schema_version = "2", value_scale = if (prep$values_are_raw) "arcsinh" else "arcsinh (as exported; cofactor unknown)",
    cofactors = unlist(chosen), cofactor_rule = unlist(rules),
    dna_cofactor = dna_cof, dna_gating_cofactor = dna_gating_cof,
    source = "omiq_csv", source_scale = imp$declared_scale,
    omiq_workflow_id = params$omiq_workflow_id %||% NA_character_,
    importer_version = getOption("epiflow.version", if (exists("EPIFLOW_VERSION")) EPIFLOW_VERSION else NA_character_),
    import_date = format(Sys.time(), "%Y-%m-%dT%H:%M:%S%z"),
    instrument = params$instrument %||% NA_character_, panel = params$panel %||% NA_character_,
    sample_sheet = sheet, cell_cycle_gating = gating,
    normalizer_channel = as.character(normalizer),
    channel_roles = stats::setNames(chan$role, chan$epiflow_name),
    n_cells_source = nrow(wide), epiflow_mode = if (phenotype_only) "phenotype_only" else "standard")
  long <- .epiflow_stamp_contract(long, contract)
  attr(long, "source_scale") <- imp$declared_scale
  # summary for the result card
  per_group <- wide %>% dplyr::count(condition, genotype, replicate, omiq_file, name = "n_cells") %>% as.data.frame()
  cc_frac <- if (!is.null(gating)) wide %>% dplyr::count(omiq_file, cell_cycle) %>% dplyr::group_by(omiq_file) %>%
    dplyr::mutate(fraction = n / sum(n)) %>% dplyr::ungroup() %>% as.data.frame() else NULL
  summary <- list(n_cells = nrow(wide), n_rows = nrow(long), n_h3 = length(h3), h3_markers = h3,
                  phenotypic_markers = safe_I(chan$epiflow_name[chan$role == "phenotypic"]), phenotype_only = phenotype_only,
                  normalizer_channel = safe_I(normalizer),
                  roles_changed = safe_I(sprintf("%s: %s -> %s", chan$epiflow_name, chan$role_auto, chan$role)[chan$role != chan$role_auto]),
                  blank_excluded = blank_file, per_sample = per_group, cell_cycle_fractions = cc_frac,
                  gating = gating, cofactors = chosen, cofactor_rule = rules, dna_cofactor = dna_cof, dna_gating_cofactor = dna_gating_cof,
                  identity_source = id_src, identity_levels = sort(unique(wide$identity)), extras = extras)
  progress("done", 100, "Done")
  list(data = long, summary = summary, contract = contract)
}


# ---- cell-cycle preview (the Import tab's step 4, before the run) -----------
# Runs the same preparation and omiq_cell_cycle() as the run would, with the
# current controls, and returns per-sample DNA densities on the gating scale
# with the G0/G1 mode and the absolute G2/M threshold, per-sample phH3
# densities with the phH3 threshold, a pooled (aligned DNA, phH3) sample of
# cells for the scatter, and the overall phase fractions. Nothing here is a
# reported statistic: it is the preview of what the run will stamp.
omiq_cc_preview <- function(imp, params, n_points = 6000) {
  roles <- omiq_roles_for(params, imp)
  prep <- omiq_load_prepared(imp$paths$raw, imp$paths$scaling, imp$declared_scale, roles = roles)
  # the stored inspect is reused only when it was computed with the same roles
  ins <- if (!is.null(imp$inspect) && identical(roles, imp$roles)) imp$inspect else
    omiq_inspect(imp$paths$raw, imp$paths$scaling, imp$paths$sample_sheet, declared = imp$declared_scale, roles = roles)
  if (!is.null(ins$error)) stop(ins$error)
  df <- prep$df; ch <- prep$channels
  file_col <- ins$file_column
  if (!is.null(ins$blank_file)) df <- df[df[[file_col]] != ins$blank_file, , drop = FALSE]
  dna_col <- ch$column[ch$role == "dna"][1]; ph3_col <- ch$column[ch$role == "ph3"][1]
  if (is.na(dna_col)) stop("No DNA channel in this export.")
  cof_default <- function(nm) { r <- Filter(function(x) identical(x$epiflow_name, nm), ins$cofactors); if (length(r)) r[[1]]$default_cofactor else NA_real_ }
  dna_cof <- as.numeric(params$dna_cofactor %||% params$cofactors[["FxCycle"]] %||% cof_default("FxCycle"))
  dna_gating_cof <- as.numeric(params$dna_gating_cofactor %||% dna_cof)
  if (!is.finite(dna_gating_cof) || dna_gating_cof <= 0) stop("No DNA cofactor: set a positive DNA cofactor (the DNA row of the cofactor table) or a DNA gating cofactor. A DNA channel that is linear in OmiQ has none in the Scaling CSV.")
  raw_dna <- df[[dna_col]]
  keep <- rep(TRUE, nrow(df))
  if (isTRUE(params$outliers)) {
    b <- stats::quantile(raw_dna, c(as.numeric(params$outlier_low_pct %||% 1), as.numeric(params$outlier_high_pct %||% 99)) / 100, na.rm = TRUE)
    keep <- raw_dna >= b[1] & raw_dna <= b[2]
  }
  df <- df[keep, , drop = FALSE]; raw_dna <- raw_dna[keep]
  dna_g <- if (prep$values_are_raw) asinh(raw_dna / dna_gating_cof) else raw_dna
  ph3 <- NULL; ph3_cof <- NA_real_
  if (!is.na(ph3_col)) {
    ph3_cof <- as.numeric(params$cofactors[["phH3"]] %||% cof_default("phH3"))
    ph3 <- if (prep$values_are_raw && is.finite(ph3_cof)) asinh(df[[ph3_col]] / ph3_cof) else df[[ph3_col]]
  }
  smp <- as.character(df[[file_col]])
  sheet <- ins$sample_sheet; geno <- sheet$genotype[match(smp, sheet$file)]
  cc <- omiq_cell_cycle(dna_g, smp, ph3 = ph3, group = geno, opts = params$cell_cycle %||% list())
  g <- cc$gating; qc <- g$qc
  dens <- function(v) { v <- v[is.finite(v)]; if (length(v) < 10) return(list(x = numeric(0), y = numeric(0))); d <- stats::density(v[v >= stats::quantile(v, 0.01)], n = 128); list(x = round(d$x, 4), y = round(d$y, 5)) }
  thr_for <- function(s) { if (is.list(g$g2_threshold) || length(g$g2_threshold) > 1) { gs <- geno[match(s, smp)]; unname(g$g2_threshold[[gs]]) } else g$g2_threshold }
  samples <- lapply(qc$sample, function(s) {
    v <- dna_g[smp == s]; d <- dens(v); thr <- thr_for(s); m <- qc$g1_mode[qc$sample == s]
    out <- list(sample = s, n = sum(smp == s), x = d$x, y = d$y, g1_mode = m, g2_threshold_aligned = thr, g2_threshold_abs = if (is.finite(m)) m + thr else NA_real_,
                g1_peak_cv_pct = qc$g1_peak_cv_pct[qc$sample == s], spacing_flag = qc$spacing_flag[qc$sample == s])
    if (!is.null(ph3)) { dp <- dens(ph3[smp == s]); out$ph3_x <- dp$x; out$ph3_y <- dp$y }
    out
  })
  set.seed(42)
  idx <- if (length(dna_g) > n_points) sample(length(dna_g), n_points) else seq_along(dna_g)
  pts <- data.frame(x = round(cc$aligned[idx], 4), y = if (!is.null(ph3)) round(ph3[idx], 4) else NA_real_, phase = cc$cell_cycle[idx], sample = smp[idx], stringsAsFactors = FALSE)
  pts <- pts[is.finite(pts$x), , drop = FALSE]
  frac <- as.list(round(100 * prop.table(table(cc$cell_cycle)), 1))
  list(dna_gating_cofactor = dna_gating_cof, dna_cofactor = dna_cof, ph3_cofactor = ph3_cof, has_ph3 = !is.null(ph3),
       samples = samples, points = pts, n_points = nrow(pts), n_cells = length(dna_g),
       g2_threshold = g$g2_threshold, g2_rule = g$g2_rule, ph3_threshold = g$ph3_threshold, ph3_rule = g$ph3_rule,
       s_phase = g$s_phase, s_fraction = g$s_fraction, phases = g$phases, fractions = frac,
       g2_resolved = g$g2_resolved, g2_resolved_n = g$g2_resolved_n, n_samples = g$n_samples, g1_peak_cv_mean = g$g1_peak_cv_mean)
}


# ---- provenance log (Markdown) written beside the .rds by the run job ----------
omiq_import_log <- function(contract, summary) {
  md_table <- function(df, cols = names(df), digits = 3) {
    if (is.null(df) || !nrow(df)) return("(none)")
    cols <- intersect(cols, names(df))
    fmtv <- function(v) if (is.numeric(v)) ifelse(is.na(v), "", format(signif(v, digits), trim = TRUE)) else ifelse(is.na(v), "", as.character(v))
    body <- apply(as.data.frame(lapply(df[cols], fmtv), stringsAsFactors = FALSE), 1, function(r) paste0("| ", paste(r, collapse = " | "), " |"))
    paste(c(paste0("| ", paste(cols, collapse = " | "), " |"), paste0("|", paste(rep("---", length(cols)), collapse = "|"), "|"), body), collapse = "\n")
  }
  g <- contract$cell_cycle_gating
  cof <- data.frame(channel = names(contract$cofactors), cofactor = unlist(contract$cofactors),
                    rule = unlist(contract$cofactor_rule)[names(contract$cofactors)], stringsAsFactors = FALSE)
  if (!is.null(contract$channel_roles)) cof$role <- unname(unlist(contract$channel_roles)[cof$channel])   # N1
  norm <- as.character(contract$normalizer_channel)
  thr <- if (!is.null(g)) {
    g2 <- g$g2_threshold; g2r <- g$g2_rule
    g2_txt <- if (length(g2) > 1) paste(sprintf("%s: %.4f (%s)", names(g2), g2, g2r), collapse = "; ") else sprintf("%.4f (%s)", g2, g2r)
    paste0("- G2/M threshold on the aligned scale: ", g2_txt, " — scope ", g$threshold_scope, "\n",
           "- phH3 threshold: ", if (is.finite(g$ph3_threshold)) sprintf("%.4f (%s)", g$ph3_threshold, g$ph3_rule) else "none (no phH3 channel)", "\n",
           "- S phase: ", if (isTRUE(g$s_phase)) sprintf("on (%s, fraction %.2f)", g$s_rule, g$s_fraction) else "off", "\n",
           "- alignment: ", g$alignment, "\n",
           "- G2 resolved as a peak in ", g$g2_resolved_n, " of ", g$n_samples, " samples",
           if (isFALSE(g$g2_resolved)) sprintf(" — G2/M assigned by the ln 2 rule; treat fractions as approximate (mean G1 peak CV %.1f %%)", g$g1_peak_cv_mean) else "", "\n",
           "- outliers: ", if (!is.null(g$outliers$low_pct)) sprintf("%s–%s percentile of raw DNA, %d cells removed", g$outliers$low_pct, g$outliers$high_pct, g$outliers$removed) else "none removed")
  } else "- no DNA channel: cell_cycle = Unassigned"
  qc_cols <- c("sample", "n_cells", "g1_mode", "g1_peak_cv_pct", "g1_peak_cv_flag", "g2_g1_spacing", "spacing_flag", "g1_mode_cv_pct", "g1_cv_flag", "ki67_median_g1", "ki67_median_g2m", "ki67_flag")
  paste0(
    "# EpiFlow import log\n\n",
    "- importer: EpiFlow D3 ", contract$importer_version %||% "?", " (Import tab, F4)\n",
    "- import date: ", contract$import_date, "\n",
    "- source: ", contract$source, " (", contract$source_scale %||% "raw", " export)", if (!is.na(contract$omiq_workflow_id %||% NA)) paste0("; OmiQ workflow ", contract$omiq_workflow_id) else "", "\n",
    "- instrument: ", contract$instrument %||% "", "; panel: ", contract$panel %||% "", "\n",
    "- cells: ", summary$n_cells, " (", summary$n_rows, " long rows; ", summary$n_h3, " H3 marks: ", paste(summary$h3_markers, collapse = ", "), ")",
    if (!is.null(summary$blank_excluded)) paste0("; blank excluded: ", summary$blank_excluded) else "", "\n",
    "- value scale: ", contract$value_scale, "; DNA cofactor ", contract$dna_cofactor, ", DNA gating cofactor ", contract$dna_gating_cofactor, "\n",
    "- normalizer channel: ", if (length(norm)) paste0(paste(norm, collapse = ", "), " (a per-cell column, transformed with its own cofactor; not among the H3 marks or the phenotypic markers; no mark is normalized to it)") else "none", "\n",
    if (length(summary$roles_changed)) paste0("- channel roles changed by hand: ", paste(summary$roles_changed, collapse = "; "), "\n") else "",
    "\n",
    "## Sample sheet\n\n", md_table(contract$sample_sheet), "\n\n",
    "## Cofactors and rules\n\n", md_table(cof), "\n\n",
    "## Cell-cycle gating\n\n", thr, "\n\n",
    "## Per-sample QC\n\n", if (!is.null(g)) md_table(g$qc, qc_cols) else "(no DNA channel)", "\n")
}
