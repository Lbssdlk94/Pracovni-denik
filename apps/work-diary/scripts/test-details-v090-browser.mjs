// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);const {nav}=require('../tests/browser-nav.cjs');let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>{errors.push(e.message);console.log('Page error',e.message);});await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());








 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
 await call('/api/customers/qa-profile','PUT',{version:0,name:'QA profil zákazníka',phones:[{id:'qa-phone',label:'Mobil',number:'+420 111 222 333'}],addresses:[],billing:{name:'QA fakturační údaje'}});
 await call('/api/jobs/qa-profile-job','PUT',{version:0,title:'QA historie zákazníka',jobType:'service',assignedTo:user.id,customerId:'qa-profile',dueDate:today,status:'planned'});
 await call('/api/job-payments','POST',{jobId:'qa-profile-job',operationId:'qa-profile-payment',payments:[{method:'cash',amountMinor:20000,date:today}]});
 await call('/api/jobs/qa-profile-job/completion','PATCH',{operationId:'qa-profile-completion',version:0,percent:20,note:'QA zaznamenaná změna'});
 const now=Date.now();await db.prepare("INSERT INTO work_inquiries(id,name,description,discipline,status,created_at,updated_at,created_by,customer_id,service_type) VALUES('qa-profile-inquiry','QA propojená poptávka','QA','irrigation','new',?,?,?,'qa-profile','service')").bind(now,now,user.id).run();
 page.on('request',r=>requests.push(new URL(r.url()).pathname));
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 mkdirSync('.qa/web-0.9.0',{recursive:true});
 await page.setViewportSize({width:1440,height:900});await nav(page,'customers');
 await page.locator('[data-customer-open="qa-profile"]').first().click();await page.locator('[data-customer-view="qa-profile"]').waitFor();
 assert.equal(requests.filter(x=>x==='/api/customers/qa-profile/history').length,0,'history must load on demand');
 await page.locator('details:has([data-customer-history]) > summary').click();await page.locator('[data-history-job="qa-profile-job"][data-history-view="payments"]').waitFor();
 await page.locator('.customer-history-finance').scrollIntoViewIfNeeded();await page.screenshot({path:'.qa/web-0.9.0/customer-history-1440.png',fullPage:true});
 assert.ok((await page.locator('.customer-history-finance').innerText()).includes('200'));
 const oldPayments=requests.filter(x=>x==='/api/job-payments').length;
 await page.locator('[data-history-job="qa-profile-job"][data-history-view="overview"]').click();await page.locator('[data-detail-job="qa-profile-job"]').waitFor();await page.locator('[data-job-section="payments"]').waitFor();
 assert.equal(requests.filter(x=>x==='/api/job-payments').length,oldPayments,'closed payments accordion must not fetch');
 await page.locator('[data-job-section="payments"]').click();await page.locator('[data-job-payments-new]').waitFor();
 await page.setViewportSize({width:390,height:844});await page.locator('[data-job-section="attendance"]').click();await page.locator('#modal').evaluate(el=>el.scrollTop=0);await page.screenshot({path:'.qa/web-0.9.0/job-detail-390.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.locator('[data-job-section="payments"]').click();assert.ok(await page.locator('[data-job-payments-new]').isVisible());
 assert.equal(requests.filter(x=>x==='/api/jobs/qa-profile-job/history').length,0,'job history must load only on opening');
 await page.locator('[data-job-section="history"]').click();await page.locator('.job-history-event').filter({hasText:'QA zaznamenaná změna'}).waitFor();
 await page.locator('[data-job-section="customer"]').click();await page.locator('[data-customer-view="qa-profile"]').waitFor();await page.locator('details:has([data-customer-history]) > summary').click();await page.locator('[data-history-inquiry="qa-profile-inquiry"]').click();await page.locator('[data-inquiry-dialog]').waitFor();

 assert.deepEqual(errors,[]);console.log('PASS actual Worker: lazy customer history, linked job, separate canonical payment, lazy finance, mobile job shortcuts, screenshot at desktop and mobile.');
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));if(mf)await mf.dispose();}
