// Isolated Worker, SQLite-compatible D1 and browser; all records are synthetic.
import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const user={id:'review-owner',email:'owner@example.test'};
const headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test';
let mf,server,browser;
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'v093-workflow-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');
 for(const entry of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+entry.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://isolated.test'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 await call('/api/jobs/review-job','PUT',{version:0,title:'QA job with two reports',assignedTo:user.id,status:'planned'});
 for(const id of ['report-a','report-b']){
  const d={id,jobId:'review-job',reviewState:'approved',template:{kind:'working',name:'QA',questions:[{id:'labor',type:'labor'}]},answers:{labor:[{name:'QA work',quantity:1,priceMinor:10000,unit:'hod'}]}};
  await db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)').bind('job-form:review-job:'+id,JSON.stringify(d)).run();
 }
 await call('/api/inquiries/fixture-lead','PUT',{version:0,name:'Testovací Fiktivní',description:'Pouze izolovaný test',phone:'777000000',discipline:'irrigation'});
 const review=(await call('/api/office-finance')).report.reportInvoiceReview;
 assert.ok(review.some(r=>r.jobId==='review-job'&&r.reviewReason==='multipleWorkingReports'));
 server=createServer(async(req,res)=>{try{
  const chunks=[];for await(const c of req)chunks.push(c);
  const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){res.statusCode=500;res.end(e.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.dismiss());
 await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
 await page.goto(base);await page.locator('.shell').waitFor();
 if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 await page.waitForTimeout(1500);
 if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await page.locator('.nav [data-page=office]').evaluate(e=>e.click());
 const warning=page.getByText('Zakázky k ručnímu ověření ceny',{exact:true});
 await warning.waitFor();
 await page.getByText('Více schválených pracovních výkazů',{exact:true}).waitFor();
 await page.locator('[data-finance-price-job=review-job]').waitFor();
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 // Simulate a temporary optional stats endpoint failure, without touching real connections.
 await page.route('**/api/inquiries/stats?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Isolated unavailable'})}));
 await page.locator('.nav [data-page=inquiries]').evaluate(e=>e.click());
 await page.getByText('Doplňující údaje poptávek se nepodařilo načíst. Seznam poptávek je dostupný.',{exact:true}).waitFor();
 await page.locator('[data-inquiry-open=fixture-lead]:visible').first().waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS isolated browser: ambiguous pricing review visible; optional inquiry statistics outage does not remove loaded list.');
}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await mf?.dispose();}
