#!/usr/bin/env bash
# S6: subresource-integrity hashes for the three cdnjs assets in frontend/index.html.
# Run once from the repo root on a machine with internet access:
#     bash tools/sri_hashes.sh
# It downloads each file, computes its SHA-384, and writes
#     integrity="sha384-..." crossorigin="anonymous"
# after the URL in index.html (skipped when already present). The browser then
# refuses the file if the CDN ever serves different bytes. Re-run after changing
# a library version. Review `git diff frontend/index.html` before committing.
set -euo pipefail
HTML="frontend/index.html"
[ -f "$HTML" ] || { echo "run from the repo root"; exit 1; }
URLS=(
  "https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js"
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"
  "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css"
)
for url in "${URLS[@]}"; do
  hash="$(curl -fsSL "$url" | openssl dgst -sha384 -binary | openssl base64 -A)"
  [ -n "$hash" ] || { echo "could not hash $url"; exit 1; }
  python3 - "$HTML" "$url" "$hash" <<'PY'
import sys
path, url, h = sys.argv[1:4]
s = open(path, encoding="utf-8").read()
quoted = '"' + url + '"'
if s.count(quoted) != 1:
    sys.exit(f"expected exactly one reference to {url}")
if quoted + " integrity=" in s:
    print("already has integrity:", url)
else:
    s = s.replace(quoted, f'{quoted} integrity="sha384-{h}" crossorigin="anonymous"')
    open(path, "w", encoding="utf-8").write(s)
    print("added sha384-" + h[:16] + "...  ", url)
PY
done
