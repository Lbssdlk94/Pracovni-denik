// Fresh local database, synthetic user, real password cookie and offline cache.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import worker from '../../apps/work-diary/dist/server/index.js';
import {environment} from '../../apps/work-diary/tests/fixtures.mjs';

import {fileURLToPath} from "node:url";
const output=fileURLToPath(new URL("../../.qa/browser/chromium/",import.meta.url));
process.chdir(fileURLToPath(new URL("../../apps/work-diary/",import.meta.url)));
const env=environment();
const account='qa-startup', password='isolated-password-for-test';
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
let origin,browser,page;
try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  origin='http://127.0.0.1:'+server.address().port;
  const headers={'x-zavlahy-request':'1','x-workspace-client-version':'shared-directory-v1',
    'oai-authenticated-user-id':account,'oai-authenticated-user-email':env.TEAM_OWNER_EMAIL,'content-type':'application/json'};
  assert.equal((await dispatch(new Request(origin+'/api/me',{headers}))).status,200);
  assert.equal((await dispatch(new Request(origin+'/api/auth/password',{headers,method:'PUT',
    body:JSON.stringify({username:account,password,version:0})}))).status,200);
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  const requests=[];
  page.on('request',req=>requests.push(new URL(req.url()).pathname));
  await page.goto(origin);
  const title=text=>page.getByRole('heading',{name:text,exact:true}).waitFor();
  await title('Přihlášení');
  assert(!requests.includes('/app.js')&&!requests.includes('/leaflet.js'),'Sign-in should not load the workspace');
  assert.equal(requests.filter(path=>path.endsWith('.css')).length,1);
  assert.equal(await page.locator('[name=password]').getAttribute('autocomplete'),'current-password');
  const picker=page.locator('[data-language-picker]');
  await picker.selectOption('ro-MD');
  await title('Autentificare');
  await picker.selectOption('cs');
  await title('Přihlášení');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('[name=username]').fill(account);
  await page.locator('[name=password]').fill(password);
  await page.getByRole('button',{name:'Přihlásit se',exact:true}).tap();
  await page.locator('.shell').waitFor();
  const me=await page.evaluate(()=>fetch('/api/me').then(r=>r.json()));
  assert.equal(me.user.id,account);
  assert.equal(me.user.authMethod,'password');
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:60000});
  const paths=await page.evaluate(async()=>{
    const names=await caches.keys();
    const cache=await caches.open(names.find(name=>name.startsWith('work-diary-')));
    return (await cache.keys()).map(r=>new URL(r.url).pathname);
  });
  assert(paths.includes('/workspace.css')&&paths.includes('/startup.js')&&paths.some(path=>path.startsWith('/part-')));
  assert(!paths.some(path=>path.startsWith('/api/')));
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.shell').waitFor();
  await context.setOffline(false);
  await page.reload();
  await page.locator('.shell').waitFor();
  await page.goto(origin+'/?login=1');
  await page.getByRole('button',{name:'Zapomenuté heslo'}).click();
  await title('Zapomenuté heslo');
  assert.deepEqual(errors,[]);
  console.log('PASS mobile sign-in, cs/ro, authenticated offline reload, reconnection and recovery');
}catch(error){
  if(page){
    await mkdir(output,{recursive:true});
    await page.screenshot({path:output+'failure-startup.png',timeout:3000}).catch(()=>{});
    console.log(errors,await page.locator('body').innerText({timeout:2000}).catch(()=>'' ).then(s=>s.slice(0,200)));
  }
  throw error;
}finally{
  await browser?.close();
  server.closeAllConnections();
  server.close();
  env.sqlite.close();
}
