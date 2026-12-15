#!/usr/bin/env bash
# Build from tracked source files only, including local edits.
set -euo pipefail
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
stage="$scratch/Pracovni-denik"
trap 'rm -rf "$scratch"' EXIT
git ls-files -z -- apps/work-diary/{web,worker,drizzle,db,dispatch} apps/super-admin/{web,worker} apps/iphone packages db drizzle web |
while IFS= read -r -d '' file; do
  [[ -f "$file" && ! -L "$file" ]] || continue
  case "$file" in
    */Tests/*|*/UITests/*|*/vendor/*|*.min.js|*/leaflet.js|*/barcode-vendor.js|*/invoice-pdf.js|*/invoice-pdf-worker.js|*/invoice-tesseract-worker.js) continue ;;
    *.js|*.mjs|*.ts|*.swift|*.sql)
      mkdir -p "$stage/${file%/*}"
      cp "$file" "$stage/$file" ;;
  esac
done
(
  cd "$stage"
  graphify update .
)
python - "$stage/graphify-out/graph.json" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    graph = json.load(f)
files = {node.get("source_file") or "" for node in graph["nodes"]}
for folder in ("apps/work-diary/web/", "apps/work-diary/worker/", "apps/iphone/", "apps/super-admin/", "apps/work-diary/drizzle/"):
    if not any(folder in path for path in files):
        sys.exit(f"Graphify: missing sources in {folder}")
if not graph["links"]:
    sys.exit("Graphify: no edges")
PY
mkdir -p graphify-out
cp "$stage"/graphify-out/{graph.json,graph.html,GRAPH_REPORT.md} graphify-out/
git rev-parse HEAD >graphify-out/revision.txt
