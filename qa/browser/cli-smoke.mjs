// Run from the repository root with Node 24 after the workflow's build steps.
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, rm, appendFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'

// Use the same CLI and browser revision as the lockfile, no global installation.
const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('playwright-core/package.json')), 'lib/tools/cli-client/cli.js')
const execute = promisify(execFile)
const session = 'qa-' + process.pid
const temp = await mkdtemp(join(tmpdir(), 'qa-cli-'))
async function run(...args) {
  const { stdout } = await execute(process.execPath, [cli, '-s='+session, ...args],
    { cwd:temp, timeout:60000, maxBuffer:4*1024*1024 })
  if (/^### Error/m.test(stdout)) throw Error(stdout)
  return stdout
}
import worker from '../../apps/work-diary/dist/server/index.js';
import {environment} from '../../apps/work-diary/tests/fixtures.mjs';

import {fileURLToPath} from "node:url";

process.chdir(fileURLToPath(new URL("../../apps/work-diary/",import.meta.url)));
const env=environment();
env.TEAM_OWNER_EMAIL='qa-startup@example.invalid';
globalThis.fetch=async()=>{throw Error('Network disabled');};
const errors=[];
const dispatch=request=>worker.fetch(request,env,{waitUntil:p=>p.catch(e=>errors.push(e.message))});
const server=createServer(async(req,res)=>{
  try{
    const body=[];
    for await(const chunk of req)body.push(chunk);
    const headers=new Headers(req.headers);
    for(const key of [...headers.keys()])if(key.startsWith('oai-authenticated-'))headers.delete(key);
    const response=await dispatch(new Request(origin+req.url,{method:req.method,headers,body:body.length?Buffer.concat(body):undefined}));
    const output=Object.fromEntries(response.headers);
    if(response.headers.has('set-cookie'))output['set-cookie']=response.headers.getSetCookie();
    res.writeHead(response.status,output);
    res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){errors.push(error.message);res.writeHead(500).end();}
});

async function scenario(page,origin) {
  await page.setViewportSize({width:390,height:844})
  await page.goto(origin)
  const title=name=>page.getByRole('heading',{name,exact:true}).waitFor()
  await title('Přihlášení')
  const picker=page.locator('[data-language-picker]')
  await picker.selectOption('ro-MD')
  await title('Autentificare')
  await picker.selectOption('cs')
  await title('Přihlášení')
  return 'SCENARIO_OK'
}
const probe = "()=>document.querySelector('[name=password]')?.autocomplete==='current-password' && document.documentElement.scrollWidth<=innerWidth+1 ? 'CHECK_OK':'FAIL'"
let origin
try {
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
  origin = 'http://127.0.0.1:' + server.address().port
  const account='qa-startup', password='isolated-password-for-test';
  const headers={'x-zavlahy-request':'1','x-workspace-client-version':'shared-directory-v1',
    'oai-authenticated-user-id':account,'oai-authenticated-user-email':env.TEAM_OWNER_EMAIL,'content-type':'application/json'};
  assert.equal((await dispatch(new Request(origin+'/api/me',{headers}))).status,200);
  assert.equal((await dispatch(new Request(origin+'/api/auth/password',{headers,method:'PUT',
    body:JSON.stringify({username:account,password,version:0})}))).status,200);
  const config = { browser:{ browserName:'chromium',
    launchOptions:{ headless:true, executablePath:process.env.QA_CHROMIUM_PATH },
    contextOptions:{ serviceWorkers:'block' } } }
  await writeFile(join(temp,'config.json'), JSON.stringify(config))
  await run('open','--config=config.json')
  const code = 'async page => { const origin = '+JSON.stringify(origin)+'; '+
    'await page.route("**/*",r=>r.request().url().startsWith(origin+"/")?r.continue():r.abort());'+
    'return ('+scenario.toString()+')(page,origin) }'
  const result = await run('--raw','run-code',code)
  assert.deepEqual(errors,[])
  assert(result.includes('SCENARIO_OK'),result)
  // Two identical, read-only probes on the same page. Measure stdout, never API cost.
  const verbose = await run('eval',probe)
  const raw = await run('--raw','eval',probe)
  assert.equal(raw.trim().replace(/^"|"$/g,''),'CHECK_OK')
  assert(verbose.includes(raw.trim()))
  const before = Buffer.byteLength(verbose), after = Buffer.byteLength(raw)
  const report = 'Playwright CLI • kontrola prošla. Stejný dotaz eval, výstup v bajtech: '+
    before+' → '+after+' (--raw), změna '+((after/before-1)*100).toFixed(1)+' %.'
  console.log(report)
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report+'\n')
} finally {
  await run('close').catch(()=>{})
  server.close()
  server.closeAllConnections()
  await rm(temp,{recursive:true,force:true})
}
