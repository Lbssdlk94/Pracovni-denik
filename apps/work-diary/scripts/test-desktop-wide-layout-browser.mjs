// Desktop density regression: authenticated app, isolated D1/R2 fixtures, no outbound side effects.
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
 async function sweep(page,label,widths=[320,390,430,768,1024,1440,1920,2560]){
  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await page.waitForTimeout(90);
   const issues=await page.evaluate(()=>{
    const issues=[];const main=document.querySelector('.main'),mr=main.getBoundingClientRect();
    if(document.documentElement.scrollWidth>innerWidth+1)issues.push('document overflow '+document.documentElement.scrollWidth);
    if(mr.x<0||mr.right>innerWidth+1)issues.push('workspace outside viewport '+JSON.stringify({left:mr.x,right:mr.right}));
    if(innerWidth>=1440&&Math.abs(innerWidth-mr.right)>3)issues.push('unused desktop main width '+(innerWidth-mr.right));
    if(innerWidth<=760){
      const jobs=document.querySelector('#jobs');if(jobs&&['timeline','week','table','workload'].includes(jobs.dataset.activeView))issues.push('desktop-only view persists on mobile');
      for(const e of main.querySelectorAll(':scope > :not(.topbar,.role-preview,.job-side-panel)')){
       if(!e.getClientRects().length)continue;const r=e.getBoundingClientRect();
       if(r.left<mr.left-1||r.right>mr.right+1)issues.push('page child exceeds workspace '+(e.id||e.className));
      }
      const nav=document.querySelector('.sidebar'),nr=nav.getBoundingClientRect();
      if(nr.left<-1||nr.right>innerWidth+1||nr.bottom>innerHeight+1)issues.push('bottom navigation outside viewport');
    }
    for(const e of main.querySelectorAll('.stock-table-scroll,.catalog-desktop,.office-table-scroll,.job-table-scroll,.jobs-week-scroll,.jobs-timeline-scroll,.attendance-matrix-scroll')){
     if(!e.getClientRects().length)continue;const r=e.getBoundingClientRect();
     if(r.left<mr.left-1||r.right>mr.right+1)issues.push('scrollport exceeds workspace: '+e.className);
    }
    const style=getComputedStyle(document.documentElement);if(style.colorScheme!=='light')issues.push('light mode not enforced');
    return issues;
   });
   assert.deepEqual(issues,[],label+' on '+width+' px');
  }
 }


 const {page,context}=await pageFor('owner');
 await page.setViewportSize({width:1920,height:900});
 const sections=await page.locator('.nav [data-page]').evaluateAll(ns=>[...new Set(ns.map(n=>n.dataset.page))]);
 for(const id of sections){
  if(id==='attendance')continue; // attendance has a dedicated desktop test
  await nav(page,id);await sweep(page,id,[1440,1920,2560]);console.log('PASS wide module',id);
  if(id==='overview'){
   await page.setViewportSize({width:1920,height:900});
   const metrics=page.locator('.overview-dashboard-metrics');
   await metrics.waitFor({state:'visible'});
   assert.equal(await metrics.evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),6);
   assert.ok((await metrics.boundingBox()).height<200,'12 dashboard metrics should fit in two compact rows');
  }
  if(id==='forms'){
   await page.setViewportSize({width:1920,height:900});
   const toolbar=page.locator('#document-page .document-toolbar');
   await toolbar.waitFor({state:'visible'});
   assert.equal(await toolbar.locator('.document-search-row').evaluate(e=>getComputedStyle(e).gridRowStart),'1');
   assert.equal(await toolbar.locator('.document-extra-filters').evaluate(e=>getComputedStyle(e).gridRowStart),'1');
  }
 }
 await page.setViewportSize({width:1920,height:900});
 await nav(page,'home');await page.locator('[data-garden]').first().click();
 for(const id of await page.locator('.garden-tabs>[role=tab]').evaluateAll(ns=>ns.map(n=>n.id.replace('garden-tab-','')))){
  await page.locator('#garden-tab-'+id).click();
  await page.locator('#garden-panel-'+id).waitFor({state:'visible'});await sweep(page,'garden '+id,[1440,1920,2560]);console.log('PASS garden',id);
  if(id==='service'){
   assert.equal(await page.locator('#garden-panel-service').evaluate(e=>getComputedStyle(e).display),'grid');
   assert.equal(await page.locator('#garden-panel-service').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),2);
   await page.setViewportSize({width:390,height:844});
   assert.notEqual(await page.locator('#garden-panel-service').evaluate(e=>getComputedStyle(e).display),'grid');await sweep(page,'garden service mobile',[390]);
   await page.setViewportSize({width:1920,height:900});
  }
 }
 await nav(page,'office');
 const financeViews=await page.locator('[data-finance-view]').evaluateAll(ns=>ns.map(n=>n.dataset.financeView));
 for(const id of financeViews){
  await page.locator('[data-finance-view="'+id+'"]').click();await page.waitForTimeout(400);await sweep(page,'finance '+id,[1440,1920,2560]);console.log('PASS finance',id);
 }
 await nav(page,'stock');
 for(const id of await page.locator('[data-stock-tab]').evaluateAll(ns=>ns.map(n=>n.dataset.stockTab))){
  await page.locator('[data-stock-tab="'+id+'"]').click();await page.waitForTimeout(300);await sweep(page,'stock '+id,[1440,1920,2560]);console.log('PASS stock',id);
 }
 await nav(page,'pricing');
 for(const id of await page.locator('[data-price-tab]').evaluateAll(ns=>ns.map(n=>n.dataset.priceTab))){
  await page.locator('[data-price-tab="'+id+'"]').click();await page.waitForTimeout(300);await sweep(page,'pricing '+id,[1440,1920,2560]);console.log('PASS pricing',id);
 }
 await nav(page,'settings');
 for(const id of await page.locator('[data-settings-category]').evaluateAll(ns=>ns.map(n=>n.dataset.settingsCategory))){
  await page.locator('[data-settings-category="'+id+'"] summary').first().click();await sweep(page,'settings '+id,[1440,1920,2560]);await page.locator('[data-settings-category="'+id+'"] summary').first().click();console.log('PASS settings',id);
 }
 await nav(page,'team');
 const before=await page.locator('.team-role-guide').boundingBox();const create=await page.locator('.team-create').boundingBox();assert.ok(create.x>before.x&&Math.abs(create.y-before.y)<2);await sweep(page,'team',[390,1440,1920,2560]);console.log('PASS team management side by side + mobile');
 await context.close();
 assert.deepEqual(errors,[]);
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
