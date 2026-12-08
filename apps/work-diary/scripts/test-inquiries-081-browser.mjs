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
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());

 await call('/api/inquiries/preview-lead','PUT',{name:'Petra Zahradníková',phone:'+420777123456',email:'petra@example.test',address:'Zahradní 12, Praha',description:'Servis zavlažování zahrady',discipline:'irrigation',version:0});
 await db.prepare("UPDATE work_inquiries SET created_at=? WHERE id='preview-lead'").bind(Date.now()-80*60000).run();
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await page.locator('.nav [data-page="inquiries"]').evaluate(e=>e.click());
 await page.locator('[data-inquiry-claim]:visible').first().waitFor();
 mkdirSync('.qa/web-0.8.1',{recursive:true});
 for(const width of [360,390,430,1440]){
  await page.setViewportSize({width,height:900});await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);
  await page.screenshot({path:'.qa/web-0.8.1/inquiries-'+width+'.png',fullPage:true});
 }
 await page.locator('[data-inquiry-open="preview-lead"]:visible').first().click();
 await page.locator('#modal [data-inquiry-claim]').click();
 await page.locator('#modal [data-inquiry-claim]').waitFor({state:'detached'});
 assert.equal((await call('/api/inquiries/preview-lead/workflow')).inquiry.status,'claimed');
 await page.locator('#inquiry-edit [name=serviceType]').selectOption('service');
 await page.locator('#inquiry-edit [name=internalNote]').fill('Telefonicky domluven termín.');
 await page.locator('#inquiry-edit [type=submit]').click();
 await page.waitForTimeout(500);assert.equal((await call('/api/inquiries/preview-lead/workflow')).inquiry.serviceType,'service');
 await page.screenshot({path:'.qa/web-0.8.1/detail-desktop.png'});
 await page.setViewportSize({width:390,height:900});await page.screenshot({path:'.qa/web-0.8.1/detail-mobile.png'});
 const current=(await call('/api/inquiries/preview-lead/workflow')).inquiry;
 assert.equal(current.assigneeId,user.id);
 await call('/api/inquiries/race-test','PUT',{name:'Souběžné převzetí',phone:'777123456',description:'Servisní požadavek',version:0});
 const race=await Promise.all([1,2].map(()=>mf.dispatchFetch('http://test.local/api/inquiries/race-test/claim',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({version:1})})));assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 assert.deepEqual(errors,[]);console.log('PASS actual Worker, manual inquiry claim, mobile widths 360/390/430 and desktop 1440, screenshots');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
