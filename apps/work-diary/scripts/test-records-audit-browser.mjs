// Functional records audit through actual bundled Worker, D1, R2 and Chromium; synthetic data only, outbound blocked.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;
try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const worker='dist/server/index.js',script=readFileSync(worker,'utf8');
const baked=JSON.parse(script.match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-layout-isolated';
const roles=['owner','administrator','admin','worker','reader'];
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
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false,emailNotifications:false,shafts:true,zoneManagement:true,demo:true,photoUploads:true,pictureExport:true})).run();
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
 await call('/api/customers/customer-0','PUT',{version:0,name:'Zkušební zákazník',phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Testovací záznam',city:'Testovací obec',position:{latitude:50,longitude:14}}]});
 const garden=(await call('/api/gardens')).gardens.find(g=>g.customerId==='customer-0');
 await call('/api/jobs/job-0','PUT',{version:0,title:'Zkušební realizace',jobType:'installation',customerId:'customer-0',customerAddressId:'address',gardenId:garden.id,assignedTo:users.worker.id,status:'planned',dueDate:date,estimatedMinutes:120});
 for(let i=0;i<125;i+=25)await db.batch(Array.from({length:25},(_,j)=>{const k=i+j;return db.prepare('INSERT INTO customers(id,name,created_at,updated_at,created_by,updated_by) VALUES(?,?,?,?,?,?)').bind('bulk-'+k,'Kontakt '+String(k).padStart(3,'0'),1000,1000,users.owner.id,users.owner.id);}));
 for(let i=0;i<85;i+=20)await db.batch(Array.from({length:Math.min(20,85-i)},(_,j)=>{const k=i+j;return db.prepare('INSERT INTO gardens(id,name,address,notes,created_at,updated_at,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?)').bind('garden-'+k,'Zkušební zahrada '+String(k).padStart(3,'0'),'Testovací místo '+k,'',1000,1000,users.owner.id,users.owner.id);}));
 await db.batch(Array.from({length:45},(_,k)=>db.prepare('INSERT INTO garden_defects(id,garden_id,title,description,location,priority,status,discovered_on,created_by,next_step,resolution,version,last_mutation_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind('defect-'+k,garden.id,'Závada '+String(k).padStart(2,'0'),'Syntetická závada','', 'normal','new',date,users.owner.id,'','',1,'seed-'+k,1000,1000)));
 // More than two visible pages, with equal timestamps to verify a stable cursor.
 for(let i=0;i<125;i+=25)await db.batch(Array.from({length:25},(_,j)=>{const k=i+j;return db.prepare('INSERT INTO work_inquiries(id,name,description,discipline,created_at,updated_at,created_by) VALUES(?,?,?,?,?,?,?)').bind('lead-'+k,'Poptávka '+String(k).padStart(3,'0'),'Syntetický požadavek','irrigation',2000,2000,users.owner.id);}));
 await call('/api/subscriptions/contract-0/activate','POST',{version:0,operationId:'activation',periodId:'period',customerId:'customer-0',tariffId:'tariff-low',assignedTo:users.worker.id,startDate:date,endDate:new Date(Date.parse(date+'T00:00:00Z')+364*86400000).toISOString().slice(0,10),autoConfirm:true});
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const role=roles.includes(req.headers['x-layout-fixture-role'])?req.headers['x-layout-fixture-role']:'owner';const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(role)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(error){res.statusCode=500;res.end(error.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||(existsSync('/tmp/chromium')?'/tmp/chromium':'/usr/bin/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/records-audit',{recursive:true});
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

 const {page,context}=await pageFor('owner');await page.setViewportSize({width:1440,height:900});
 await nav(page,'customers');await page.locator('#customers-more').waitFor();
 assert.equal(await page.locator('.directory-row').count(),100);await page.locator('#customers-more').click();
 await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===126);assert.equal(await page.locator('#customers-more').count(),0);
 await page.evaluate(()=>window.dispatchEvent(new Event('directory-cache-updated')));
 await page.waitForTimeout(500);assert.equal(await page.locator('.directory-row').count(),126,'refresh preserves loaded page count');
 await page.locator('#customers-query').fill('Kontakt 124');await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===1&&document.querySelector('.directory-row')?.textContent.includes('Kontakt 124'));
 await page.locator('#customers-query').fill('Zkušební zákazník');await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===1&&document.querySelector('.directory-row')?.textContent.includes('Zkušební zákazník'));
 await page.locator('[data-customer-open="customer-0"]').first().click();await page.locator('[data-customer-history]').waitFor({state:'attached'});
 await page.evaluate(()=>{window.testHistory=document.querySelector('[data-customer-history]');window.dispatchEvent(new Event('directory-cache-updated'));});
 await page.waitForTimeout(500);
 assert.equal(await page.evaluate(()=>window.testHistory===document.querySelector('[data-customer-history]')),true,'lazy history stays mounted during contact cache refresh');
 await page.locator('.customer-profile-section').filter({has:page.locator('[data-customer-history]')}).locator('summary').click();
 await page.locator('[data-history-job="job-0"]').first().waitFor();
 await page.locator('#modal [data-close]').click();console.log('PASS large customer directory, pagination, search and lazy history refresh');

 await nav(page,'home');await page.locator('[data-garden-more]').waitFor();assert.equal(await page.locator('.garden-directory [data-garden]').count(),40);await page.locator('[data-garden-more]').click();
 assert.equal(await page.locator('.garden-directory [data-garden]').count(),80);await page.locator('#garden-directory-search').fill('zkusebni zahrada 084');assert.equal(await page.locator('.garden-directory [data-garden]').count(),1);await page.locator('[data-garden="garden-84"]').click();await page.locator('.garden-title').waitFor();await page.locator('[data-action=all-gardens]').click();assert.equal(await page.locator('#garden-directory-search').inputValue(),'zkusebni zahrada 084');assert.equal(await page.locator('.garden-directory [data-garden]').count(),1);console.log('PASS large garden directory 86 records, accents, paginated cards and back navigation');

 await nav(page,'inquiries');await page.locator('#inquiries-more').waitFor();
 for(const expected of [50,100,125]){
  await page.waitForFunction(n=>document.querySelectorAll('.inquiry-table tbody tr').length===n,expected);
  const unique=await page.locator('.inquiry-table [data-inquiry-open]').evaluateAll(nodes=>new Set(nodes.map(n=>n.dataset.inquiryOpen)).size);
  assert.equal(unique,expected);assert.equal(await page.locator('.inquiry-manual-list').count(),0);
  if(expected<125)await page.locator('#inquiries-more').click();
 }
 assert.equal(await page.locator('#inquiries-more').count(),0);
 await page.locator('#inquiries [name=q]').fill('Poptávka 123');await page.locator('#inquiries .inquiry-search-row [type=submit]').click();
 await page.waitForFunction(()=>document.querySelectorAll('.inquiry-table tbody tr').length===1&&document.querySelector('.inquiry-table tbody').textContent.includes('Poptávka 123'));
 await page.locator('[data-inquiry-open="lead-123"]:visible').first().click();await page.locator('[data-inquiry-dialog]').waitFor();await page.locator('#modal [data-inquiry-claim]').click();await page.locator('#modal [data-inquiry-claim]').waitFor({state:'detached'});await page.locator('#modal [data-close]').click();
 assert.equal((await call('/api/inquiries/lead-123/workflow')).inquiry.status,'claimed');console.log('PASS inquiry pagination 125 records, full query, workflow and assignment');

 await nav(page,'defects');await page.locator('[data-defect-more]').waitFor();assert.equal(await page.locator('#defects-overview .defect-card').count(),40);await page.locator('[data-defect-more]').click();assert.equal(await page.locator('#defects-overview .defect-card').count(),45);
 await page.locator('[data-dfilter=q]').fill('zavada 44');assert.equal(await page.locator('#defects-overview .defect-card').count(),1);await page.locator('[data-defect-open="defect-44"]').first().click();await page.locator('[data-defect-form]').waitFor();
 await page.locator('[data-defect-form] [name=status]').selectOption('resolved');await page.locator('[data-defect-form] [name=resolution]').fill('Opraveno v izolovaném testu');await page.locator('[data-defect-form] [type=submit]').click();await page.locator('[data-defect-form]').waitFor({state:'detached'});await page.waitForFunction(()=>document.querySelector('#defects-overview [data-defect-results]')?.textContent.includes('Žádné závady'));
 console.log('PASS 45 defects, incremental cards, accent search and resolving through actual UI');

 let release;const delay=new Promise(resolve=>release=resolve);
 await context.route('**/api/tariffs*',async route=>{await delay;await route.continue();});
 await context.route('**/api/service-reminders/status',async route=>{await delay;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Isolated supplemental failure'})});});
 try{
  await nav(page,'subscriptions');await page.locator('[data-sub-open="contract-0"]').waitFor();
  await page.locator('#subscription-filters [name=q]').fill('rozpracovaný filtr');
  await page.locator('.subscription-advanced>summary').click();release();await page.waitForTimeout(1500);
  assert.equal(await page.locator('#subscription-filters [name=q]').inputValue(),'rozpracovaný filtr');
  assert.equal(await page.locator('.subscription-advanced').evaluate(el=>el.open),true);
  await page.locator('[data-sub-open="contract-0"]').waitFor();console.log('PASS subscription appears before delayed tariff and reminder error; draft filter remains intact');
 }finally{release();}
 await context.close();
 // Role navigation and actual available records, normal UI actions only.
 for(const role of roles.slice(1)){
  const {page,context}=await pageFor(role);await page.setViewportSize({width:1440,height:900});
  const available=await page.locator('.nav [data-page]').evaluateAll(nodes=>new Set(nodes.map(el=>el.dataset.page)).size);
  assert.ok(available>0);
  if(['administrator','admin'].includes(role)){await nav(page,'customers');await page.locator('#customers .directory-row').first().waitFor();assert.ok(await page.locator('#customers-new').isVisible());await nav(page,'inquiries');await page.locator('#inquiries .inquiry-table tbody tr').first().waitFor();}
  if(role==='worker'){assert.equal(await page.locator('.nav [data-page=customers]').count(),0);}
  if(['reader','worker'].includes(role))assert.equal(await page.locator('.nav [data-page=inquiries]').count(),0);
  await nav(page,'home');await page.locator('.garden-directory').waitFor();
  await nav(page,'defects');await page.locator('[data-defect-results]').waitFor();
  await nav(page,'subscriptions');await page.locator('#subscriptions').waitFor();
  if(['worker','reader'].includes(role)){assert.equal(await page.locator('#subscription-new').count(),0);assert.equal(await page.locator('[data-sub-tab=tariffs]').count(),0);}
  await context.close();console.log('PASS role navigation '+role);
 }
 assert.deepEqual(errors,[]);console.log('PASS actual isolated records workflow audit.');
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
