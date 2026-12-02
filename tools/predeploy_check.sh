#!/usr/bin/env bash
# tools/predeploy_check.sh — S8: test the API image before it serves anyone.
#
# Run on the droplet from the repo root, after `git pull --ff-only origin main`
# and BEFORE `docker compose up -d --build`:
#
#     bash tools/predeploy_check.sh
#
# It builds the api image, then, inside that image and as the container's
# unprivileged user (uid 10001):
#   1. sources helpers.R and import.R from the image's own copy (/app/R),
#   2. calls generate_session_id() twice and checks format and inequality,
#   3. runs the in-process blocks of test_security_upload.R (the repo is
#      mounted read-only at /repo; the HTTP block is skipped).
# Exit status is non-zero when any step fails, with the step named. The
# running container is not touched: nothing is restarted here.
#
# Why: release 1.7.1 passed every test on macOS and could not create a session
# in the Linux container (DECISIONS.md, "S1 follow-up").
set -euo pipefail

cd "$(dirname "$0")/.."
SERVICE="${EPIFLOW_API_SERVICE:-api}"
RUN_UID="${EPIFLOW_API_UID:-10001}"
RUN=(docker compose run --rm --no-deps -T --user "$RUN_UID" -e EXPECT_UID="$RUN_UID" -v "$PWD":/repo:ro "$SERVICE")

step() { printf '\n== predeploy %s ==\n' "$1"; }
fail() { printf '\nPREDEPLOY CHECK FAILED at step: %s\nDo not run "docker compose up". Fix the cause and run this script again.\n' "$1" >&2; exit 1; }

step "1/4 build the image"
docker compose build "$SERVICE" || fail "build"

step "2/4 source helpers.R and import.R in the image as uid $RUN_UID"
"${RUN[@]}" Rscript -e 'setwd("/app/R"); source("helpers.R"); source("import.R"); cat("sourced as uid", system("id -u", intern = TRUE), "\n"); stopifnot(identical(system("id -u", intern = TRUE), Sys.getenv("EXPECT_UID", "10001")))' \
  || fail "source helpers.R / import.R"

step "3/4 generate_session_id() in the image"
"${RUN[@]}" Rscript -e 'setwd("/app/R"); source("helpers.R"); a <- generate_session_id("s_"); b <- generate_session_id("s_"); cat(substr(a, 1, 10), "...", substr(b, 1, 10), "...\n"); stopifnot(grepl("^s_[0-9a-f]{32}$", a), grepl("^s_[0-9a-f]{32}$", b), !identical(a, b))' \
  || fail "generate_session_id()"

step "4/4 test_security_upload.R, in-process blocks"
"${RUN[@]}" sh -c 'cd /repo && EPIFLOW_TEST_INPROCESS_ONLY=1 Rscript test_security_upload.R' \
  || fail "test_security_upload.R (in-process blocks)"

printf '\nPREDEPLOY CHECK PASSED. Next: docker compose up -d --build\n'
