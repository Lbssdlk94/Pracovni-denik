const fs = require('node:fs');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const cli = require.resolve('@lhci/cli/src/cli.js');

async function lhci(...args) {
  const cmd = spawn(process.execPath, [cli, ...args], {stdio: 'inherit'});
  const [code] = await once(cmd, 'exit');
  if (code !== 0) throw new Error('Lighthouse CI failed: ' + args[0]);
}

function summarize() {
  const reports = fs.readdirSync('.lighthouseci').filter(f => /^lhr-.*\.json$/.test(f));
  const rows = reports.map(f => {
    const {categories, audits} = JSON.parse(fs.readFileSync('.lighthouseci/' + f));
    return {
      performance: categories.performance.score * 100,
      accessibility: categories.accessibility.score * 100,
      LCP_ms: audits['largest-contentful-paint'].numericValue,
      TBT_ms: audits['total-blocking-time'].numericValue,
      CLS: audits['cumulative-layout-shift'].numericValue,
      total_bytes: audits['total-byte-weight'].numericValue,
      JS_bytes: audits['resource-summary'].details.items.find(item => item.resourceType === 'script').transferSize,
    };
  });
  const metrics = Object.keys(rows[0]);
  const median = metrics.map(key => {
    const values = rows.map(row => row[key]).sort((a,b) => a-b);
    if (!values.every(Number.isFinite)) throw new Error('Missing metric: ' + key);
    return +values[Math.floor(values.length / 2)].toFixed(3);
  });
  fs.mkdirSync('results', {recursive:true});
  fs.writeFileSync('results/mobile.json', JSON.stringify({revision: process.env.GITHUB_SHA, rows}, null, 2));
  const baseline = require('./baseline.json');
  const summary = ['### Lighthouse mobile · median (' + rows.length + ')', '',
    'Metric | Current | Initial baseline | Change', '--- | --- | --- | ---',
    ...metrics.map((key,i) => [key, median[i], baseline[key], +(median[i]-baseline[key]).toFixed(3)].join(' | ')),
    ''].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}

async function main() {
  const preview = spawn(process.execPath, ['preview.mjs'], {stdio:['ignore', 'pipe', 'inherit']});
  try {
    const lines = require('node:readline').createInterface({input: preview.stdout});
    for await (const line of lines) {
      if (!/^READY \d+$/.test(line)) continue;
      await lhci('collect', '--url=http://127.0.0.1:' + line.split(' ')[1] + '/');
      summarize();
      await lhci('assert');
      return;
    }
    throw new Error('Preview did not start');
  } finally { preview.kill(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
