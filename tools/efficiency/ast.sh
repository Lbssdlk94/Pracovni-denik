#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
targets=(apps/work-diary/worker)
fixture='jobs.forEach(async job => await save(job))
jobs.forEach(async function (job) { await save(job) })
jobs.forEach(job => render(job))
const complete = Promise.all(jobs.map(async job => save(job)))'
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npm install --prefix "$tmp" --ignore-scripts --no-audit --no-fund @ast-grep/cli@0.51.4
scan() {
  "$tmp/node_modules/.bin/ast-grep" scan -r tools/efficiency/ast.yml --json=compact --no-ignore vcs "$@"
}
printf '%s\n' "$fixture" > "$tmp/cases.js"
scan "$tmp/cases.js" > "$tmp/test.json"
node -e 'require("node:assert/strict").deepEqual(require(process.argv[1]).map(m=>m.range.start.line).sort(),[0,1])' "$tmp/test.json"
out="${RUNNER_TEMP:-$tmp}/report"
mkdir -p "$out"
scan "${targets[@]}" > "$tmp/scan.json"
node -e '
  const findings = require(process.argv[1])
  console.log("ast-grep – počet upozornění:", findings.length)
  for(const m of findings) console.log("%s:%d %s", m.file, m.range.start.line + 1, m.message)
' "$tmp/scan.json" | tee "$out/ast.txt"
if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
  head -n 1 "$out/ast.txt" >> "$GITHUB_STEP_SUMMARY"
fi
