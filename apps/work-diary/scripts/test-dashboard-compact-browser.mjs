// Responsive acceptance gate (manual, one-time suite) – layout sweep through actual bundled Worker, D1 and R2; synthetic data only.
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
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',locale:'cs-CZ'});
 await context.route('**/*',async r=>{
  const url=r.request().url();if(!url.startsWith(base)&&!url.startsWith('blob:'))return r.abort();
  if(url.includes('/api/obligations?')){
   const items=Array.from({length:29},(_,i)=>({id:'test-obligation-'+i,title:'Zkušební povinnost '+i,label:'Test',kind:i<20?'document':'receipt',discipline:'irrigation'}));
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items,total:29,counts:{document:20,receipt:9},complete:true})});
  }
  if(url.includes('/api/overview?')){
   const response=await r.fetch();const data=await response.json();data.todayJobs=Array.from({length:12},(_,i)=>({id:'job-'+i,title:'Zkušební zakázka '+i,customerName:'Test zákazník',address:'Testovací adresa'}));data.activeJobs=data.todayJobs.slice(0,6);data.people=Array.from({length:9},(_,i)=>({name:'Test pracovník '+i,state:'off',workMs:0}));data.attention=['closeoutReview','approval','material','protocol','overdue','incomplete','photos','defects'].map(id=>({id,count:1}));return r.fulfill({response,json:data});
  }
  return r.continue();
 });
 const page=await context.newPage();page.on('pageerror',error=>console.error('browser error',error.message));page.setDefaultTimeout(20000);
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 const obligations=page.locator('#overview-obligations'),toggle=obligations.locator('[data-dashboard-expand]');await toggle.waitFor();
 const count=()=>obligations.locator('[data-overview-obligation]:visible').count();
 assert.equal(await count(),2);assert.equal(await obligations.locator('[data-overview-obligation]').count(),29);assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.match(await toggle.innerText(),/27/);
 const desktopHeight=(await obligations.boundingBox()).height;
 const team=page.locator('.overview-dashboard-compact').filter({has:page.locator('[data-dashboard-expand="people"]')});
 for(const key of ['jobs','active','attention']){const card=page.locator('.overview-dashboard-compact').filter({has:page.locator('[data-dashboard-expand="'+key+'"]')});assert.equal(await card.locator('.overview-dashboard-row:visible').count(),3);assert.ok((await card.boundingBox()).height<=300);}
 assert.equal(await team.locator('.overview-dashboard-person:visible').count(),3);assert.ok(desktopHeight<=Math.max(290,(await team.boundingBox()).height),'compact obligations height '+desktopHeight);
 await toggle.focus();await page.keyboard.press('Enter');assert.equal(await count(),29);assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.ok(await toggle.evaluate(el=>document.activeElement===el));
 await page.keyboard.press('Enter');assert.equal(await count(),2);
 await obligations.locator('[data-obligation-filter]').selectOption('receipt');assert.equal(await count(),2);assert.equal(await obligations.locator('[data-overview-obligation]').count(),9);
 await obligations.locator('[data-obligation-filter]').selectOption('all');
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:844});await page.waitForTimeout(300);
  assert.equal(await count(),2);assert.equal(await toggle.isVisible(),true);assert.ok((await toggle.boundingBox()).height>=44);
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();assert.equal(await count(),29);assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await toggle.click();assert.equal(await count(),2);assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await obligations.locator('[data-obligation-filter]').selectOption('receipt');assert.equal(await count(),2);
  await toggle.click();assert.equal(await count(),9);await toggle.click();
  await obligations.locator('[data-obligation-filter]').selectOption('all');
  for(const key of ['jobs','active','people','attention']){
   const control=page.locator('[data-dashboard-expand="'+key+'"]'),card=page.locator('.overview-dashboard-compact').filter({has:control});
   const selector=key==='people'?'.overview-dashboard-person':'.overview-dashboard-row';
   const total=await card.locator(selector).count();
   assert.equal(await card.locator(selector+':visible').count(),3);
   await control.click();assert.equal(await card.locator(selector+':visible').count(),total);
   await control.click();assert.equal(await card.locator(selector+':visible').count(),3);
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(300);assert.equal(await count(),2);
 const teamHeight=(await team.boundingBox()).height;
 await page.setViewportSize({width:390,height:844});
 await page.locator('[data-field-mode="personal"]').click();
 const personalJobs=page.locator('[data-dashboard-expand="jobs"]');
 await personalJobs.waitFor();
 assert.equal(await page.locator('[data-dashboard-expand="people"]').count(),0);
 assert.equal(await page.locator('[data-dashboard-expand="active"]').count(),0);
 const personalCard=page.locator('.overview-dashboard-compact').filter({has:personalJobs});
 assert.equal(await personalCard.locator('.overview-dashboard-row:visible').count(),3);
 await personalJobs.click();assert.equal(await personalCard.locator('.overview-dashboard-row:visible').count(),12);
 await personalJobs.click();assert.equal(await personalCard.locator('.overview-dashboard-row:visible').count(),3);
 mkdirSync('.qa/dashboard-compact',{recursive:true});await page.screenshot({path:'.qa/dashboard-compact/mobile-personal.png',fullPage:true});
 console.log('Desktop compact lists, all 29 obligations, keyboard toggle, filter, mobile collapsed and expandable at 320/390/430; default obligations height '+desktopHeight+'px; team '+(await teamHeight)+'px');
 await context.close();
} finally{await browser?.close();server?.close();await mf?.dispose();}
