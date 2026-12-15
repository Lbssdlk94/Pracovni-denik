import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const workflow = readFileSync(new URL('../../.github/workflows/error-report.yml', import.meta.url), 'utf8')
const script = workflow.split("<<'JS'\n")[1].split('\n          JS')[0]
const job = { id: 21, name: 'QA](https://bad) <script>', conclusion: 'failure', steps: [
  { number: 1, name: 'passed', conclusion: 'success' },
  { number: 2, name: 'test', conclusion: 'failure' }
] }

function render(pages, status = 0) {
  const dir = mkdtempSync(tmpdir() + '/report-')
  try {
    writeFileSync(dir + '/event', JSON.stringify({workflow_run: { id: 15, run_attempt: 2, name: 'QA', conclusion: 'failure' }}))
    const result = spawnSync(process.execPath, ['--input-type=module'], {
      env: {
        GH_TOKEN: 'dummy', GITHUB_EVENT_PATH: dir + '/event', GITHUB_STEP_SUMMARY: dir + '/summary',
        GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'test/repo', GITHUB_API_URL: 'https://api.github.com'
      },
      input: `
        const pages = ${JSON.stringify(pages)}
        globalThis.fetch = async (url, opts) => {
          if (!url.includes('/runs/15/attempts/2/jobs?per_page=100&page=') || opts.headers.Authorization !== 'Bearer dummy') throw Error()
          const page = pages[Number(url.split('=').pop()) - 1]
          return {ok: !!page, json: async () => page}
        }
        ${script}`,
      encoding: 'utf8'
    })
    assert.equal(result.status, status, result.stderr)
    return readFileSync(dir + '/summary', 'utf8')
  } finally { rmSync(dir, {recursive: true, force: true}) }
}

test('reports only failures, sanitizes labels and links steps on later pages', () => {
  const out = render([{jobs: Array(100).fill({conclusion:'success'}), total_count:101}, {jobs:[job], total_count:101}])
  assert.match(out, /runs\/15\/job\/21#step:2:1/)
  assert.doesNotMatch(out, /passed|dummy|https:\/\/bad|<script>/)
})
test('links the run when no steps are available', () => {
  assert.match(render([{jobs:[],total_count:0}]), /Bez podrobností/)
})
test('API failure is visible and preserves the run link', () => {
  const out = render([], 1)
  assert.match(out, /Nepodařilo/)
  assert.match(out, /runs\/15\/attempts\/2/)
})
