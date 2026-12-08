// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];const cloud='/cloud.js?v=fast-read-v1';
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('Martin Novák',user.id).run();await call('/api/customers/customer','PUT',{version:0,name:'Pan Petřík',phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Testovací ulice 123',city:'Písek'}]});const garden=(await call('/api/gardens')).gardens[0];
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date()).slice(0,10);
 await call('/api/jobs/build','PUT',{version:0,title:'Realizace Pan Petřík',jobType:'installation',gardenId:garden.id,customerId:'customer',customerAddressId:'address',assignedTo:user.id,status:'planned',address:'Testovací ulice 123',city:'Písek',dueDate:today,plannedStart:'08:00',estimatedMinutes:120,arrivalWindowStart:'07:40',arrivalWindowEnd:'07:50'});
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(failWrites&&req.method==='PUT'&&req.url.includes('/diary/')){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:'Isolated injected 502'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());
 const photo=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false})).run();
 const uploaded=await mf.dispatchFetch('http://test.local/api/jobs/build/service/photos/diary-photo',{method:'PUT',headers:{...headers,'content-type':'image/png','x-file-name':'Realizace.png'},body:photo});assert.equal(uploaded.status,200,await uploaded.clone().text());
 await call('/api/jobs/build/diary/day1','PUT',{version:0,operationId:'create-diary',date:today,work:'Položeno potrubí',photoIds:['diary-photo']});
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();

 const nav=async()=>{
  const target=page.locator('.nav [data-page=jobs]');
  if(!await target.isVisible())await page.locator('[data-mobile-more]').click();
  await target.click();await page.locator('[data-job-open=build]').first().click();await page.locator('.job-detail-refined').waitFor();
 };
 await nav();await page.locator('[data-detail-call]').waitFor();
 for(const scheme of ['light','dark'])for(const width of [360,390,430,1440]){
  await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme:scheme});
  assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  assert.equal(await page.locator('.job-detail-quick-actions>*').count(),4);
  const links=await page.locator('.job-detail-quick-actions>*').all();
  const rects=await Promise.all(links.map(e=>e.boundingBox()));assert(rects.every(r=>Math.abs(r.y-rects[0].y)<2&&r.width>=44&&r.height>=44));
  const headings=await page.locator('.job-documentation>.job-document-section>summary strong').allTextContents();
  assert.deepEqual(headings.slice(0,5),['Pracovní doba','Deník realizace','Formuláře a protokoly','Fotodokumentace','Výkazy a kontrola práce']);
  const footer=await page.locator('.sticky-action-bar').boundingBox();assert(footer&&footer.y>=0&&footer.y+footer.height<=900,'Action bar must remain visible at '+width);
  await page.screenshot({path:'.qa/detail-'+scheme+'-'+width+'.png'});
 }
 await page.locator('.job-document-section>summary').filter({hasText:'Plánované návštěvy'}).click();await page.locator('[data-edit-visits]').click();await page.locator('#visit-plan').waitFor();
 await page.locator('#visit-plan [name=start]').fill('08:00');await page.locator('#visit-plan [name=end]').fill('10:00');
 await page.locator('[data-add-visit]').click();const visitRows=page.locator('[data-visit-row]');await visitRows.nth(1).locator('[name=date]').fill(new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10));
 await page.locator('#visit-plan button[type=submit]').click();await page.locator('.job-detail-refined').waitFor();assert.equal((await call('/api/jobs/build')).job.visits.length,2);
 await page.locator('#modal [data-close]').click();await page.setViewportSize({width:1440,height:900});await nav();assert.equal(await page.locator('#job-side-panel').count(),0);
 await page.setViewportSize({width:390,height:844});
 await page.locator('[data-technician-photo]').click();await page.locator('#job-photos-panel:not([hidden])').waitFor();await page.locator('#job-photos-back').click();
 await call('/api/attendance/punch','POST',{mutationId:'design-arrival',kind:'arrival',gpsStatus:'unavailable'});
 await page.locator('.sticky-action-bar [data-job-depart]').click();await page.locator('#job-departure-form').waitFor();await page.locator('#modal [data-close]').click();await page.locator('.job-detail-refined').waitFor();
 await page.locator('.job-detail-menu>summary').click();await page.locator('.job-detail-menu [data-job-edit]').click();await page.locator('#job-edit-form').waitFor();acceptConfirm=true;await page.locator('#modal [data-close]').click();acceptConfirm=false;await page.locator('.job-detail-refined').waitFor();
 await page.locator('#modal [data-close]').click();
 const members=[['owner',user.id,user.email],['administrator','administrator-id','administrator@test.local'],['admin','admin-id','admin@test.local'],['worker','worker-id','worker@test.local'],['reader','reader-id','reader@test.local']];
 for(const [role,id,email] of members.slice(1)){
  await call('/api/invitations','POST',{email,role});
  const response=await mf.dispatchFetch('http://test.local/api/me',{headers:{...headers,'oai-authenticated-user-id':id,'oai-authenticated-user-email':email}});assert.equal(response.status,200);
 }
 for(const [role,id,email] of members){
  headers['oai-authenticated-user-id']=id;headers['oai-authenticated-user-email']=email;
  await db.prepare("UPDATE jobs SET assigned_to=?,assigned_name=?,service_approval='confirmed' WHERE id='build'").bind(id,role).run();
  console.log('Checking role',role);
  for(const state of ['planned','on_way','in_progress','done','incomplete']){
   await db.prepare("UPDATE jobs SET status=?,version=version+1 WHERE id='build'").bind(state).run();
   await page.goto(base);await page.locator('.shell').waitFor();
   if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
   await nav();
   if(role==='reader'){
    assert.equal(await page.locator('[data-technician-note]').count(),0);
    assert.equal(await page.locator('.sticky-action-bar button').count(),0);
   }
   assert.equal(await page.locator('.sticky-action-bar [data-reopen-team]').count(),0);
   assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false);
   await page.locator('#modal [data-close]').click();
  }
 }
 assert.deepEqual(errors,[]);
 console.log('PASS detail layout 360/390/430/1440 light/dark; photos/back, departure/edit dialogs; five states and five roles');
 await context.close();
}catch(error){if(browser){for(const context of browser.contexts())for(const page of context.pages())console.log('Isolated failure:',(await page.locator('body').innerText().catch(()=>'' )).slice(-2200));}throw error;}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await mf?.dispose();}
