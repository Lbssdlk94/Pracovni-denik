// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];const cloud='/cloud.js?v=fast-read-v1';
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(failWrites&&req.method==='PUT'&&req.url.includes('/diary/')){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:'Isolated injected 502'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>{errors.push(e.message);console.log('Page error',e.message);});await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());






 await call('/api/jobs/qa-checklist','PUT',{version:0,title:'QA – povinné kroky',jobType:'service',assignedTo:user.id,dueDate:new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}),status:'planned'});
 await call('/api/checklists/completion-rules?discipline=irrigation&jobType=service','PUT',{version:0,required:['photos','report']});
 const initial=await call('/api/jobs/qa-checklist/checklist-completion');assert.equal(initial.canComplete,false);assert.equal(initial.requiredCount,2);
 const blocked=await mf.dispatchFetch('http://test.local/api/jobs/qa-checklist/status',{method:'PATCH',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({version:initial.jobVersion,status:'done',incompleteReason:''})});assert.equal(blocked.status,409);
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await page.setViewportSize({width:1440,height:900});
 await page.locator('[data-page="jobs"]:visible').first().click();await page.locator('[data-jobs-view="list"]:visible').first().click();
 await page.locator('[data-job="qa-checklist"]').first().waitFor();
 await page.locator('[data-job-open="qa-checklist"]').first().click();await page.waitForTimeout(500);if(await page.locator('[data-side-full]').isVisible())await page.locator('[data-side-full]').click();
 await page.locator('[data-job-checklist-progress]').waitFor();
 await page.locator('.job-checklist-progress').waitFor();await page.locator('.checklist-progress-step.is-missing').first().waitFor();
 mkdirSync('.qa/web-0.8.8',{recursive:true});
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);if(width===390||width===1440)await page.screenshot({path:'.qa/web-0.8.8/checklist-'+width+'.png',fullPage:true});}
 await page.locator('[data-job-checklist-progress] [data-checklist-remind]').click();await page.waitForFunction(()=>document.querySelector('[data-checklist-message]')?.textContent.includes('Připomenutí'));
 const notifications=await call('/api/notifications');assert.equal(notifications.notifications.filter(n=>n.kind==='job_checklist').length,1);
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS real isolated checklist completion gate, reminder, and UI four widths.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
