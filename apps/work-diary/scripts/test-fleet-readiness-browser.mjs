// One-time vehicle readiness test: actual bundled Worker, isolated D1/R2, synthetic roles only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;
try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const worker='dist/server/index.js',script=readFileSync(worker,'utf8');
const baked=JSON.parse(script.match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-layout-isolated';
const roles=['owner','worker'];
const users=Object.fromEntries(roles.map(role=>[role,{id:'layout-'+role,email:role+'@diary.test'}]));
const identity=role=>({'oai-authenticated-user-id':users[role].id,'oai-authenticated-user-email':users[role].email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'});
let mf,server,browser;
try{
 mf=new Miniflare({modules:true,scriptPath:worker,compatibilityDate:'2026-08-06',d1Databases:{DB:'layout-isolated'},r2Buckets:['BUCKET'],outboundService:()=>new Response('Synthetic browser fixture: outbound disabled',{status:503}),bindings:{TEAM_OWNER_EMAIL:users.owner.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,37).toString('base64url')}});
 const db=await mf.getD1Database('DB');
 for(const entry of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+entry.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value,role='owner'){const r=await mf.dispatchFetch('http://layout.test'+path,{method,headers:{...identity(role),'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');for(const role of roles.slice(1)){await call('/api/invitations','POST',{email:users[role].email,role});await call('/api/me','GET',undefined,role);}
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false,emailNotifications:false})).run();
 await call('/api/vehicles/car-qa','PUT',{operationId:'car-qa-op',version:0,name:'Zkušební dodávka',plate:'1A1 1234',odometer:1000,leadDays:30});
 await call('/api/vehicles/drivers/'+users.worker.id,'PUT',{operationId:'driver-qa-op',version:0,enabled:true,vehicleId:'car-qa'});
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const role=roles.includes(req.headers['x-layout-fixture-role'])?req.headers['x-layout-fixture-role']:'owner';const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(role)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(error){res.statusCode=500;res.end(error.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||(existsSync('/tmp/chromium')?'/tmp/chromium':'/usr/bin/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const errors=[];
 async function pageFor(role){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',locale:'cs-CZ',extraHTTPHeaders:{'x-layout-fixture-role':role}});
  await context.route('**/*',r=>r.request().url().startsWith(base)||r.request().url().startsWith('blob:')?r.continue():r.abort());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(role+': '+error.message));page.setDefaultTimeout(15000);
  await page.goto(base);await page.locator('.shell').waitFor();
  if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
  await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
  return {context,page};
 }
 async function nav(page,id){
  if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
  const selector='.nav [data-page="'+id+'"]:visible';
  if(!await page.locator(selector).count())await page.locator('[data-mobile-more]').click();
  await page.locator(selector).first().click();
  await page.locator('.nav [data-page="'+id+'"][aria-current=page]').waitFor({state:'attached'});
  await page.waitForTimeout(220);
 }
 const {page,context}=await pageFor('owner');
 let releaseGps,receivedGps=0;const gateGps=new Promise(resolve=>{releaseGps=resolve;});
 await page.route('**/api/vehicles/gps',async route=>{receivedGps++;await gateGps;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({configured:false,vehicles:[]})});});
 await nav(page,'vehicles');
 await page.locator('.fleet-overview-identity').waitFor({timeout:10000});
 assert.match(await page.locator('.fleet-overview-identity').textContent(),/Zkušební dodávka/);
 const gpsCard=page.locator('details[data-fleet-gps]'),summary=gpsCard.locator('summary');
 assert.equal(await gpsCard.evaluate(el=>el.open),false);assert.equal(await gpsCard.locator('[data-fleet-gps-refresh]').isVisible(),false);assert.equal(receivedGps,0,'GPS is not fetched before opening the card');
 assert.match(await summary.innerText(),/Auta na mapě/);await summary.focus();await page.keyboard.press('Enter');
 for(let i=0;i<20&&!receivedGps;i++)await page.waitForTimeout(50);assert.ok(receivedGps,'Optional GPS call starts only on opening');await page.locator('[data-fleet-entry="fuel"]').waitFor();
 assert.match(await page.locator('.fleet-gps').textContent(),/Načítám GPS/);
 // A delayed optional service must not prevent opening/filling the form.
 await page.locator('[data-fleet-entry="fuel"]').click();const form=page.locator('#modal .fleet-form');await form.waitFor();await form.locator('input[name=odometer]').fill('1100');
 releaseGps();await page.getByText('GPS Dozor zatím není připojený.').waitFor();assert.equal(await form.locator('input[name=odometer]').inputValue(),'1100');await page.on('dialog',d=>d.accept());await form.locator('[data-fleet-cancel]').click();
 await summary.click();assert.equal(await gpsCard.evaluate(el=>el.open),false);assert.equal(await gpsCard.locator('[data-fleet-gps-refresh]').isVisible(),false);
 await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(200);assert.equal(await gpsCard.evaluate(el=>el.open),false);await summary.click();assert.equal(await gpsCard.evaluate(el=>el.open),true);await page.getByText('GPS Dozor zatím není připojený.').waitFor();assert.equal(receivedGps,1,'Reopening uses the loaded GPS result');await context.close();
 const personal=await pageFor('worker');await nav(personal.page,'vehicles');await personal.page.locator('.fleet-overview-identity').waitFor();assert.match(await personal.page.locator('.fleet-overview-identity').textContent(),/Zkušební dodávka/);assert.equal(await personal.page.locator('.fleet-gps').count(),0);assert.equal(await personal.page.locator('[data-fleet-new]').count(),0);await personal.context.close();
 assert.deepEqual(errors,[]);console.log('PASS mobile/desktop collapsed GPS card, lazy request, keyboard, cached reopening; owner fleet selection and fuel form stay available while optional GPS is delayed; worker assigned vehicle and no manager controls. Synthetic only.');
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
