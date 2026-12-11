// Job toolbar acceptance: isolated actual app; synthetic data and no outbound requests.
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
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false,emailNotifications:false})).run();
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
 for(let i=0;i<10;i++){
  await call('/api/customers/customer-'+i,'PUT',{version:0,name:'Zkušební zákazník '+i+' s dlouhým názvem pro kontrolu zobrazení',phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Zkušební ulice s dlouhým názvem '+i,city:'Písek'}]});
  await call('/api/jobs/job-'+i,'PUT',{version:0,title:'Zkušební realizace '+i+' se záměrně dlouhým názvem',jobType:'installation',customerId:'customer-'+i,customerAddressId:'address',assignedTo:users.worker.id,status:'planned',address:'Zkušební ulice '+i,city:'Písek',dueDate:date,estimatedMinutes:120});
 }
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const role=roles.includes(req.headers['x-layout-fixture-role'])?req.headers['x-layout-fixture-role']:'owner';const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(role)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(error){res.statusCode=500;res.end(error.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||(existsSync('/tmp/chromium')?'/tmp/chromium':'/usr/bin/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/responsive-workspace',{recursive:true});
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
  if(await page.locator('.desktop-nav-toggle').isVisible().catch(()=>false))await page.locator('.sidebar').hover({position:{x:20,y:12}});
  await page.locator(selector).first().click();
  await page.mouse.move(Math.min(900,(await page.viewportSize()).width-10),48);
  await page.locator('.nav [data-page="'+id+'"][aria-current=page]').waitFor({state:'attached'});
  await page.waitForTimeout(220);
 }
 const picker=page=>page.locator('#jobs select.map-desktop-view:visible');
 const selectView=async(page,view)=>{
  await picker(page).first().selectOption(view);
  await page.locator('#jobs[data-active-view="'+view+'"]').waitFor();
  await page.waitForTimeout(300);
 };
 const verify=async(page,view)=>{
  const control=picker(page);assert.equal(await control.count(),1,view+' single picker');
  assert.equal(await control.inputValue(),view);
  assert.equal(await page.locator('#jobs .jobs-view-switch:visible').count(),0);
  assert.ok(await page.locator('#jobs-filter-panel>summary').isVisible());
  assert.ok(await page.locator('#jobs-query').isVisible());
  assert.ok(await page.locator('#jobs .jobs-scope-segment:visible').count());
  const rect=await control.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=page.viewportSize().width+1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),view+' overflow');
 };
 const {context,page}=await pageFor('owner');
 await page.setViewportSize({width:1440,height:900});await nav(page,'jobs');
 await picker(page).first().waitFor();
 const views=await picker(page).first().locator('option').evaluateAll(options=>options.map(o=>o.value));
 assert.deepEqual(views,['day','calendar','map','list','timeline','week','table','workload']);
 for(const view of views){await selectView(page,view);await verify(page,view);}
 await selectView(page,'list');
 for(const width of [768,1024,1280,1920]){
  await page.setViewportSize({width,height:900});await page.waitForTimeout(250);await verify(page,'list');
  const summary=page.locator('#jobs-filter-panel>summary');
  if(!await page.locator('#jobs-filter-panel').evaluate(e=>e.open))await summary.click();
  await page.locator('#jobs-state').waitFor();
  const box=await page.locator('.jobs-filter-fields').boundingBox();
  assert.ok(box.x>=0&&box.x+box.width<=width+1,'filters outside '+width+' '+JSON.stringify(box));
  await summary.click();
 }
 await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(250);
 await page.locator('#jobs-filter-panel>summary').click();await page.locator('#jobs-state').selectOption('all');
 await page.waitForTimeout(300);assert.equal(await page.locator('#jobs-state').inputValue(),'all');
 if(await page.locator('#jobs-filter-panel').evaluate(e=>e.open))await page.locator('#jobs-filter-panel>summary').click();
 await page.locator('#jobs-query').fill('Zkušební');await page.locator('#jobs-filters button[type=submit]').click();await page.waitForTimeout(500);
 assert.equal(await page.locator('#jobs-query').inputValue(),'Zkušební');
 await page.locator('#jobs-query').fill('');await page.locator('#jobs-filters button[type=submit]').click();await page.waitForTimeout(500);
 mkdirSync('.qa/jobs-toolbar',{recursive:true});await page.screenshot({path:'.qa/jobs-toolbar/list-desktop.png'});
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(400);
 assert.equal(await picker(page).count(),0);assert.ok(await page.locator('#jobs .jobs-view-switch').isVisible());
 await page.locator('[data-jobs-view=day]').click();await page.locator('#jobs[data-active-view=day]').waitFor();
 await context.close();
 for(const role of ['worker','reader']){
  const {context,page}=await pageFor(role);await page.setViewportSize({width:1440,height:900});await nav(page,'jobs');await picker(page).first().waitFor();
  const options=await picker(page).first().locator('option').evaluateAll(options=>options.map(o=>o.value));
  assert.ok(!options.includes('map')&&!options.includes('workload'));
  assert.equal(await page.locator('#jobs-new').count(),0);
  await selectView(page,'list');await verify(page,'list');await context.close();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS 8 desktop views, 768/1024/1280/1440/1920, filter bounds, search, mobile tabs and worker/reader options.');
}finally{await browser?.close();server?.close();await mf?.dispose();}
