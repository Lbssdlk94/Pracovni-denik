// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];const cloud='/cloud.js?v=fast-read-v1';
try{
 mf=new Miniflare({outboundService:()=>new Response("Synthetic fixture outbound disabled",{status:503}),modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(failWrites&&req.method==='PUT'&&req.url.includes('/diary/')){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:'Isolated injected 502'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>{errors.push(e.message);console.log('Page error',e.message);});await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());





 await call('/api/jobs/qa-finance','PUT',{version:0,title:'QA platby – testovací zakázka',assignedTo:user.id,status:'planned'});
 await page.goto(base);await page.locator('.shell').waitFor();
 if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await page.evaluate(async()=>{
  const db=await import('/cloud.js?v=eet-dispatch-v2');await db.connect();
  const session=await db.request('/api/me'),{mountJobPayments}=await import('/job-payments-ui.js?v=pay-followup-v1');
  const host=document.createElement('section');host.id='qa-payment-host';host.className='office-detail';const heading=document.createElement('h2');heading.textContent='QA – testovací zakázka (syntetické údaje)';document.body.replaceChildren(heading,host);
  const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
  mountJobPayments(host,{job:{id:'qa-finance'},db,getSession:()=>session,esc,toast:()=>{}});
 });
 await page.locator('[data-job-payments-new]').waitFor();await page.locator('[data-job-payments-new]').click();
 await page.locator('[data-payment-amount]').first().fill('30');await page.locator('[data-job-payment-add]').click();
 await page.locator('[data-payment-method]').nth(1).selectOption('card');await page.locator('[data-payment-terminal]').nth(1).fill('QA terminal');
 await page.locator('[data-payment-amount]').nth(1).fill('20');
 await page.locator('#qa-payment-host [name=date]').fill(new Date(Date.now()-86400000).toISOString().slice(0,10));
 await page.locator('[data-payment-time]').nth(1).fill('12:15:00');
 await page.locator('[data-payment-contact]').nth(1).selectOption('onsite');
 mkdirSync('.qa/web-0.8.6',{recursive:true});await page.screenshot({path:'.qa/web-0.8.6/job-payment-edit-390.png',fullPage:true});
 await page.locator('[name=confirmed]').check();await page.locator('#qa-payment-host button[type=submit]').click();
 await page.locator('[data-eet-preview] tbody tr:nth-child(2)').waitFor({state:'attached',timeout:8000});
 const result=await call('/api/job-payments?jobId=qa-finance');
 assert.equal(result.items.length,2);assert.equal(result.items.reduce((n,p)=>n+p.amountMinor,0),5000);
 assert.deepEqual(result.items.find(p=>p.method==='card').eet,{mode:'preview',time:'12:15:00',contact:'onsite'});
 await page.locator('[data-eet-preview] summary').focus();
 await page.keyboard.press('Enter');
 await page.locator('[data-eet-preview] table').waitFor();
 for(const lang of ['ro-MD','cs']){
 await page.evaluate(async lang=>(await import('/i18n.js?v=pay-followup-v1')).setLanguage(lang),lang);
 assert.match(await page.locator('[data-eet-preview]').innerText(),lang==='cs'?/Na místě/:/La fața locului/i);
 for(const width of [320,390,430,768,1440,1920]){await page.setViewportSize({width,height:900});await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);if(width===390||width===1440)await page.screenshot({path:'.qa/web-0.8.6/job-payments-'+width+'.png',fullPage:true});}
 }
 await context.setOffline(true);
 await page.locator('[data-job-payments-new]').click();
 await page.locator('[data-payment-amount]').first().fill('45');
 await page.locator('[data-payment-time]').first().fill('00:00:00');
 await page.locator('[name=confirmed]').check();
 await page.locator('#qa-payment-host button[type=submit]').click();
 await page.locator('[data-send-local]').waitFor({timeout:5000});
 assert.equal((await call('/api/job-payments?jobId=qa-finance')).items.length,2);
 await page.goto('about:blank');
 await context.setOffline(false);
 await page.goto(base);await page.locator('.shell').waitFor();
 await page.waitForTimeout(1700);
 await page.evaluate(()=>{const host=document.createElement('section');host.id='qa-payment-host';host.className='office-detail';document.body.replaceChildren(host);});
 await page.evaluate(async()=>{const db=await import('/cloud.js?v=eet-dispatch-v2');await db.connect();await db.syncPendingChanges();await db.syncPendingChanges();});
 assert.equal((await call('/api/job-payments?jobId=qa-finance')).items.length,3);
 await page.evaluate(async()=>{
  const db=await import('/cloud.js?v=eet-dispatch-v2'),{createOfficeFinanceUI}=await import('/office-finance-ui.js?v=pay-followup-v1');
  const host=document.querySelector('#qa-payment-host'),session=await db.request('/api/me');
  const ui=createOfficeFinanceUI({db,getSession:()=>session,getData:()=>({items:[],report:{}}),getMonth:()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}).slice(0,7),
   esc:v=>String(v??'').replaceAll('<','&lt;'),onPaint:()=>{host.innerHTML=ui.markup();ui.bind(host);}});
  host.innerHTML=ui.markup();ui.bind(host);
 });
 await page.locator('[data-finance-view=eet]').click();
 await page.locator('[data-eet-refresh]').waitFor({timeout:5000});
 assert.equal(await page.locator('[data-eet-action=detail]').count()>0,true);
 for(const lang of ['ro-MD','cs']){
  await page.evaluate(async lang=>(await import('/i18n.js?v=pay-followup-v1')).setLanguage(lang),lang);
  assert.match(await page.locator('[data-eet-panel]').innerText(),lang==='cs'?/Odesílání vypnuto/:/Transmitere dezactivată/);
  for(const width of [320,390,430,768,1440,1920]){
   await page.setViewportSize({width,height:900});await page.waitForTimeout(80);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'EET overflow '+width);
   if(lang==='cs'&&[390,1440].includes(width))await page.screenshot({path:'.qa/web-0.8.6/eet-'+width+'.png',fullPage:true});
  }
 }
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS payment editor with synthetic cash/card and real isolated Worker; 6 widths, cs and ro.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
