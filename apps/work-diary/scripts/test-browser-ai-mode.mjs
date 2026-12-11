// Browser AI mode; actual authenticated app on isolated D1/R2; no production or external requests.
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
 for(let i=0;i<2;i++){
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
 async function enable(page){
  await nav(page,'settings');await page.locator('[data-settings-category=appearance] summary').click();
  const check=page.locator('[data-browser-ai-toggle]');assert.equal(await check.isChecked(),false);await check.click();
  await page.locator('[data-browser-ai-panel]').waitFor();assert.equal(await page.locator('.shell').getAttribute('data-browser-ai-mode'),'true');
 }
 const panel=page=>page.locator('[data-browser-ai-panel]');
 const openPage=async(page,id)=>{await panel(page).locator('[data-ai-jump="'+id+'"]').click();await page.locator('[data-ai-section="'+id+'"][open] [data-ai-module-host][data-mounted=true]').waitFor();};
 const action=async(page,id)=>{const b=page.locator('[data-browser-ai-action="'+id+'"]');await b.waitFor();await b.click();};
 const focus=async(page,id,target)=>{await action(page,id);assert.equal(await page.locator(target).evaluate(e=>document.activeElement===e),true);};
 const {context,page}=await pageFor('owner');await page.setViewportSize({width:1440,height:900});
 assert.equal(await panel(page).count(),0);await enable(page);
 await openPage(page,'jobs');await action(page,'job-list');await page.locator('#jobs[data-active-view=list]').waitFor();
 await focus(page,'job-search','#jobs-query');await action(page,'job-filters');assert.ok(await page.locator('#jobs-filter-panel').evaluate(e=>e.open));
 await action(page,'job-new');
 const form=page.locator('#job-edit-form');await form.waitFor();assert.ok(await form.locator('#job-title').isVisible());assert.ok(await form.locator('#job-customer-select').isVisible());
 // Fill the original existing validated form: the shortcut opens it but never saves.
 const before=await db.prepare('SELECT count(*) n FROM jobs').first();
 assert.equal(before.n,2);
 await form.locator('#job-title').fill('AI režim – izolovaná testovací zakázka');
 await form.locator('#job-customer-select').selectOption('customer-0');
 await form.locator('#job-customer-address').selectOption('address');
 await form.locator('#job-assigned').selectOption(users.worker.id);
 await form.locator('#job-due').fill(date);
 await form.locator('[type=submit]').click();await form.waitFor({state:'hidden'});
 const after=await db.prepare("SELECT count(*) n FROM jobs WHERE title='AI režim – izolovaná testovací zakázka'").first();assert.equal(after.n,1);
 await page.waitForFunction(()=>document.querySelector('[data-browser-ai-result]')?.textContent.trim()!=='—');
 assert.ok((await panel(page).locator('[data-browser-ai-result]').innerText()).trim());
 await openPage(page,'materials');await focus(page,'material-search','#material-search');await action(page,'material-filters');
 assert.ok(await page.locator('#material-filter-toggle').getAttribute('aria-expanded')==='true');
 await action(page,'material-new');await page.locator('#modal[open]').waitFor();await page.locator('#modal [data-close]').click();
 await openPage(page,'stock');await action(page,'stock-balances');await focus(page,'stock-search','[data-stock-search]');
 await action(page,'stock-movements');assert.equal(await page.locator('[data-stock-tab=movements]').getAttribute('aria-pressed'),'true');
 await action(page,'stock-inventories');assert.equal(await page.locator('[data-stock-tab=inventories]').getAttribute('aria-pressed'),'true');
 await openPage(page,'attendance');await action(page,'attendance-records');
 await focus(page,'attendance-month','#attendance-month');await focus(page,'attendance-user','#attendance-user');
 await openPage(page,'customers');await focus(page,'customer-search','#customers-query');await action(page,'customer-filters');
 assert.equal(await page.locator('#directory-filter-toggle').getAttribute('aria-expanded'),'true');
 await action(page,'customer-new');await page.locator('#customer-form').waitFor();await page.locator('#modal [data-close]').click();
 // Everything stays mounted, including auxiliary modules and settings.
 const expected=await page.locator('.nav [data-page]').evaluateAll(ns=>[...new Set(ns.map(n=>n.dataset.page))]);
 const sections=await page.locator('[data-ai-section]').evaluateAll(ns=>ns.map(n=>n.dataset.aiSection));
 assert.deepEqual(new Set(sections),new Set(expected));
 assert.equal(await page.locator('[data-ai-section][open]').count(),5);
 await page.locator('[data-ai-expand-all]').click();for(const id of sections)await page.locator('[data-ai-section="'+id+'"] [data-ai-module-host][data-mounted=true]').waitFor();
 await page.waitForTimeout(1200);
 assert.equal(await page.locator('[data-ai-section][open]').count(),sections.length);
 assert.equal(await page.locator('#jobs').count(),1);
 assert.equal(await page.locator('#materials').count(),1);
 assert.equal(await page.locator('#customers').count(),1);
 const duplicates=await page.locator('#ai-workspace [id]').evaluateAll(ns=>ns.map(n=>n.id).filter((id,i,a)=>a.indexOf(id)!==i));
 assert.deepEqual(duplicates,[]);
 // On the long workspace the AI exit must not sit underneath the original
 // sticky topbar or share a click target with sign-out.
 const exit=panel(page).locator('[data-browser-ai-exit]');
 for(const y of [0,280,1000,2200]){
  await page.evaluate(y=>scrollTo(0,y),y);await page.waitForTimeout(50);
  assert.equal(await exit.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit)}),true,'AI exit obscured at '+y);
 }
 for(const id of sections){const host=page.locator('[data-ai-section="'+id+'"] [data-ai-module-host]');assert.ok(await host.locator('h1,h2').count(),id+' did not render its original UI');}await page.locator('[data-ai-collapse-all]').click();assert.equal(await page.locator('[data-ai-section][open]').count(),0);await openPage(page,'customers');assert.equal(await page.locator('#customers').count(),1);
 mkdirSync('.qa/browser-ai-mode',{recursive:true});await page.screenshot({path:'.qa/browser-ai-mode/customers.png'});
 await page.reload();await page.locator('.shell').waitFor();await panel(page).waitFor();
 await panel(page).locator('[data-browser-ai-exit]').click();assert.equal(await panel(page).count(),0);
 await page.reload();await page.locator('.shell').waitFor();assert.equal(await panel(page).count(),0);
 await context.close();
 for(const role of ['administrator','admin','worker','reader']){
  const {context,page}=await pageFor(role);await page.setViewportSize({width:1440,height:900});assert.equal(await panel(page).count(),0);
  if(['administrator','admin'].includes(role)){await enable(page);assert.ok(await page.locator('#ai-workspace').isVisible());await openPage(page,'jobs');await action(page,'job-list');await panel(page).locator('[data-browser-ai-exit]').click();assert.equal(await panel(page).count(),0);}
  else {await nav(page,'settings');assert.equal(await page.locator('[data-browser-ai-toggle]').count(),0);assert.equal(await page.locator('#ai-workspace').count(),0);}
  await context.close();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS opt-in/out and reload, 16 simultaneous modules, existing form saves exactly one isolated job, visible save feedback, manager-only access, normal UI restored.');
}finally{await browser?.close();server?.close();await mf?.dispose();}
