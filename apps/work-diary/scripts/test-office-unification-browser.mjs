// One-time layout sweep through actual bundled Worker, D1 and R2; synthetic data only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;
try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const worker='dist/server/index.js',script=readFileSync(worker,'utf8');
const baked=JSON.parse(script.match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-layout-isolated';
const roles=['owner','worker','reader'];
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
 await call('/api/vehicles/car-layout','PUT',{operationId:'car-layout-op',version:0,name:'Zkušební vozidlo',plate:'1A1 1234',odometer:1000,leadDays:30});
 await call('/api/vehicles/car-layout/entries/fuel-layout','PUT',{operationId:'fuel-layout-op',version:0,kind:'fuel',date:'2026-12-01',odometer:1100,costMinor:175000,litersMilli:50000,full:true});
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
 for(let i=0;i<10;i++){
  await call('/api/customers/customer-'+i,'PUT',{version:0,name:'Zkušební zákazník '+i+' s dlouhým názvem pro kontrolu zobrazení',phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Zkušební ulice s dlouhým názvem '+i,city:'Písek'}]});
  await call('/api/jobs/job-'+i,'PUT',{version:0,title:'Zkušební realizace '+i+' se záměrně dlouhým názvem',jobType:'installation',customerId:'customer-'+i,customerAddressId:'address',assignedTo:users.worker.id,status:'planned',address:'Zkušební ulice '+i,city:'Písek',dueDate:date,estimatedMinutes:120});
 }
 server=createServer(async(req,res)=>{try{if(req.url==='/office-layout-test.css'){res.setHeader('Content-Type','text/css');res.end(readFileSync('web/mobile-office-unification.css'));return;}const chunks=[];for await(const c of req)chunks.push(c);const role=roles.includes(req.headers['x-layout-fixture-role'])?req.headers['x-layout-fixture-role']:'owner';const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(role)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});const headers=Object.fromEntries(r.headers);if(headers['content-type']?.includes('text/html')){let html=await r.text();if(!html.includes('mobile-office-unification.css'))html=html.replace('</head>','<link rel="stylesheet" href="/office-layout-test.css"></head>');delete headers['content-length'];res.writeHead(r.status,headers);res.end(html);}else{res.writeHead(r.status,headers);res.end(Buffer.from(await r.arrayBuffer()));}}catch(error){res.statusCode=500;res.end(error.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||(existsSync('/tmp/chromium')?'/tmp/chromium':'/usr/bin/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/office-unification',{recursive:true});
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
 async function sweep(page,label,widths=[320,390,430,1440,1920]){
  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await page.waitForTimeout(90);
   const issues=await page.evaluate(()=>{
    const issues=[];const main=document.querySelector('.main'),mr=main.getBoundingClientRect();
    if(document.documentElement.scrollWidth>innerWidth+1)issues.push('document overflow '+document.documentElement.scrollWidth);
    if(mr.x<0||mr.right>innerWidth+1)issues.push('workspace outside viewport '+JSON.stringify({left:mr.x,right:mr.right}));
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
 async function capture(label){await sweep(page,label);for(const width of [390,1920]){await page.setViewportSize({width,height:900});await page.screenshot({path:'.qa/office-unification/'+label+'-'+width+'.png',fullPage:true});} console.log('PASS',label);}
 await nav(page,'office');await page.locator('.finance-subnav').waitFor();await capture('finance-overview');
 const views=await page.locator('[data-finance-view]').evaluateAll(nodes=>nodes.map(n=>n.dataset.financeView));
 for(const view of views){await page.locator('[data-finance-view="'+view+'"]').click();await page.waitForTimeout(350);await sweep(page,'finance '+view);}
 const tabs=await page.locator('[data-office-tab]').evaluateAll(nodes=>nodes.map(n=>n.dataset.officeTab));
 for(const tab of tabs){await page.locator('[data-office-tab="'+tab+'"]').click();await page.waitForTimeout(500);await sweep(page,'office '+tab);}
 await nav(page,'attendance');await page.locator('.attendance-matrix').waitFor();await capture('attendance');
 await nav(page,'vehicles');await page.locator('.fleet-overview-identity').waitFor();await page.locator('[data-fleet-details] > summary').click();await capture('vehicles');
 await page.locator('[data-fleet-new]').click();const dialog=page.locator('#modal[open]');await dialog.waitFor();for(const width of [320,390,430,1440,1920]){await page.setViewportSize({width,height:900});const fits=await dialog.evaluate(d=>{const r=d.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&d.querySelector('[type=submit]').getBoundingClientRect().height>=44});assert.ok(fits,'vehicle dialog '+width);}await dialog.locator('[data-close]').click();
 await nav(page,'team');await capture('team');await context.close();
 const workerPage=await pageFor('worker');await nav(workerPage.page,'attendance');await captureWorker(workerPage.page,'personal-attendance');await nav(workerPage.page,'office');await captureWorker(workerPage.page,'personal-office');await workerPage.context.close();
 async function captureWorker(page,label){await sweep(page,label);console.log('PASS',label);}
 assert.deepEqual(errors,[]);console.log('PASS finance tabs, attendance, vehicles and team actual isolated UI across 320/390/430/1440/1920.');
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
