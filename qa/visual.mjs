import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, appendFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import pixelmatch from 'pixelmatch';
import {PNG} from 'pngjs';

const [phase, folder] = process.argv.slice(2);
const out = resolve(folder);
await mkdir(out, {recursive:true});
const game = existsSync('dist/game.js');
const scenes = game ? ['1999','2099'] : ['login'];
if (phase === 'compare') {
  const report = [];
  for (const scene of scenes) {
    const [a,b] = await Promise.all(['before','after'].map(async name =>
      PNG.sync.read(await readFile(out+'/'+scene+'-'+name+'.png'))));
    const {width,height} = a;
    const diff = new PNG({width,height});
    const pixels = pixelmatch(a.data,b.data,diff.data,width,height,{threshold:0.1});
    await writeFile(out+'/'+scene+'-diff.png',PNG.sync.write(diff));
    const percent = 100*pixels/(width*height);
    report.push({scene,width,height,pixels,percent});
    const line = 'Pixelmatch '+scene+' — rozdíl '+pixels+' px ('+percent.toFixed(3)+' %)';
    console.log(pixels ? '::notice::'+line : line);
    if(process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,line+'\n\n');
  }
  await writeFile(out+'/visual.json',JSON.stringify(report,null,2));
} else if (['before','after'].includes(phase)) {
  const origin = 'http://127.0.0.1:8901';
  const root = resolve('dist');
  let env, worker;
  if (!game) {
    process.chdir('apps/work-diary');
    worker = (await import(pathToFileURL(resolve('dist/server/index.js')))).default;
    env = (await import(pathToFileURL(resolve('tests/fixtures.mjs')))).environment();
const account='qa-startup', password='isolated-password-for-test';
env.TEAM_OWNER_EMAIL='qa-startup@example.invalid';
globalThis.fetch=async()=>{throw Error('Network disabled');};
const errors=[];
const dispatch=request=>worker.fetch(request,env,{waitUntil:p=>p.catch(e=>errors.push(e.message))});
  const headers={'x-zavlahy-request':'1','x-workspace-client-version':'shared-directory-v1',
    'oai-authenticated-user-id':account,'oai-authenticated-user-email':env.TEAM_OWNER_EMAIL,'content-type':'application/json'};
  assert.equal((await dispatch(new Request(origin+'/api/me',{headers}))).status,200);
  assert.equal((await dispatch(new Request(origin+'/api/auth/password',{headers,method:'PUT',
    body:JSON.stringify({username:account,password,version:0})}))).status,200);

  }
  const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH});
  try {
    for(const scene of scenes) {
      const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,
        locale:'cs-CZ',timezoneId:'Europe/Prague',isMobile:true,hasTouch:true,serviceWorkers:'block'});
      page.setDefaultTimeout(12000);
      await page.route('**/*',async r=>{
        const url = new URL(r.request().url());
        if(url.origin!==origin) return r.abort();
        if(game) {
          const path = resolve(root, url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
          if(!path.startsWith(root+sep)||!existsSync(path))return r.fulfill({status:404});
          return r.fulfill({path});
        }
        const res = await worker.fetch(new Request(url,{headers:r.request().headers()}),env,{waitUntil:p=>p.catch(console.error)});
        return r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
      });
      if(game) {
        await page.addInitScript(()=>{
          let seed=123;
          Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
          localStorage.setItem('bz99-quality','eco');
        });
        await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
        await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
      }
      await page.goto(origin+(game?'/?rok='+scene:'/'));
      if(game) {
        await page.clock.runFor(500);
        await page.locator('html[data-era="'+scene+'"] #world').waitFor();
        await page.locator('#speed small').filter({hasText:'KM/H'}).waitFor();
      } else {
        await page.locator('[name=password]').waitFor();
      }
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:out+'/'+scene+'-'+phase+'.png',animations:'disabled',caret:'hide'});
      await page.close();
    }
  } finally {await browser.close(); env?.sqlite.close();}
} else throw Error('Expected before, after or compare');
