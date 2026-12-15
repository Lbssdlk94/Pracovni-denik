set -euo pipefail
out="$RUNNER_TEMP/report"
repo="$RUNNER_TEMP/source"
mkdir -p "$out" "$repo"
if [[ ! "$BASE" =~ ^[0-9a-f]{40}$ ]] || ! git cat-file -e "$BASE^{commit}" 2>/dev/null; then
  BASE=$(git rev-parse HEAD^)
fi
git diff --name-status "$BASE" HEAD > "$out/changes.txt"
git rev-parse "$BASE" HEAD > "$out/revisions.txt"
git init -q "$repo"
for ref in "$BASE" HEAD; do
  git -C "$repo" rm -qr --ignore-unmatch .
  python tools/quality/snapshot.py "$ref" "$repo"
  git -C "$repo" add .
  git -C "$repo" -c user.name=Audit -c user.email=audit@localhost commit -q --allow-empty -m "$ref"
done
cd "$repo"
echo '### Dopad změn' >> "$GITHUB_STEP_SUMMARY"
code-review-graph build > "$out/build.txt"
code-review-graph detect-changes --base HEAD^ --details all > "$out/impact.txt"
code-review-graph detect-changes --base HEAD^ --brief | tee "$out/brief.txt"
sed -n '1,5s/^/    /p' "$out/brief.txt" >> "$GITHUB_STEP_SUMMARY"
if [[ "$NEXUS" == true ]]; then
  npx --yes gitnexus@1.6.12 analyze --index-only
  npx --yes gitnexus@1.6.12 detect-changes --scope compare --base-ref HEAD^ > "$out/gitnexus.txt"
fi
if [[ -d game ]]; then
  graphify update .
  jq -e '(.nodes|length)>0 and (.links|length)>0' graphify-out/graph.json
  cp graphify-out/{graph.json,graph.html,GRAPH_REPORT.md} "$out/"
  roots=(game)
else
  roots=(apps packages scripts)
fi
if [[ -d game ]]; then
  echo '{"entry":["game/game.js","game/sw.js","tests/*.mjs"],"project":["game/**/*.js","tests/**/*.mjs"]}' > knip.json
else
  cat > knip.json <<'JSON'
{
  "entry": [
    "apps/*/web/{admin,app,sw}.js", "apps/*/worker/api.js",
    "apps/*/tests/**/*.{js,mjs,cjs}", "scripts/*.mjs", "apps/*/scripts/*.mjs",
    "apps/*/web/*worker*.js",
    "apps/work-diary/web/{startup,poptavka}.js",
    "apps/work-diary/{drizzle.config,db/schema,scripts/barcode-vendor-entry}.js",
    "apps/iphone/Resources/{NativeFixture,NativeScreensFixture}.js",
    "apps/work-diary/deployments/dr-garden/web/{access-ui,app-brand,features}.js"
  ],
  "project": ["apps/**/*.{js,mjs,cjs,ts}", "packages/**/*.{js,mjs,cjs,ts}", "scripts/*.mjs"],
  "ignoreIssues": {
    "apps/work-diary/web/fflate.js": ["exports"],
    "apps/work-diary/web/invoice-pdf.js": ["exports"]
  }
}
JSON
fi
echo "module.exports={forbidden:[{name:'cycles',severity:'warn',from:{},to:{circular:true}}]}" > rules.cjs
npx --yes knip@6.41.0 --config knip.json --reporter json --no-progress --no-exit-code > "$out/knip.json"
npx --yes --package=dependency-cruiser@18.3.1 depcruise --config rules.cjs --output-type json "${roots[@]}" > "$out/dependencies.json"
jq -e '.summary.totalCruised > 0' "$out/dependencies.json"
info="SUMMARY: moduly $(jq .summary.totalCruised "$out/dependencies.json"), varování závislostí $(jq .summary.warn "$out/dependencies.json"), soubory s nálezy Knip $(jq '.issues | length' "$out/knip.json")"
echo "$info" | tee -a "$GITHUB_STEP_SUMMARY"
