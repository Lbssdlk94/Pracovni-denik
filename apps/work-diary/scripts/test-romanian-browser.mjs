// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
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


 async function enableHeader(p){
  await p.waitForFunction(()=>document.querySelector('.topbar [data-language-picker]')?.closest('label').hidden===true);
  const locale=await p.locator('html').getAttribute('lang');
  await p.locator('.nav [data-page=settings]').evaluate(el=>el.click());
  const toggle=p.locator('[data-show-header-language]');assert.equal(await toggle.isChecked(),false);
  await toggle.check();await p.locator('.topbar [data-language-picker]').waitFor({state:'visible'});
  await toggle.uncheck();await p.locator('.topbar [data-language-picker]').waitFor({state:'hidden'});
  assert.equal(await p.locator('html').getAttribute('lang'),locale);
  await toggle.check();await p.reload();await p.locator('.topbar [data-language-picker]').waitFor({state:'visible'});
  await p.locator('.nav [data-page=overview]').evaluate(el=>el.click());await p.locator('.overview-title-row').waitFor();
  assert.equal(await p.locator('.topbar-brand-status > .top-status').count(),1);
  assert.equal(await p.locator('.topbar > .workspace-scope').count(),0);
  for(const scheme of ['light','dark'])for(const width of [360,390,430,1440]){
   await p.setViewportSize({width,height:900});await p.emulateMedia({colorScheme:scheme});
   assert.equal(await p.locator('body').evaluate(el=>el.scrollWidth>innerWidth),false);
   await p.screenshot({path:'.qa/pr47-header-'+locale+'-'+scheme+'-'+width+'.png'});
  }
 }
 await enableHeader(page);
 // The language module is shared with the bundled application; exercise its public controls.
 await page.selectOption('[data-language-picker]','ro-MD');
 await page.waitForFunction(()=>document.documentElement.lang==='ro-MD');
 await page.evaluate(()=>{const host=document.createElement('section');host.id='language-fixture';host.innerHTML='<h2>Rychlé akce</h2><p>Budeš dnes řídit?</p><select><option>Vyberte odpověď</option></select><button title="Dokončit práci">Dokončit práci</button><input placeholder="Hledat…" value="Docházka"><p data-no-i18n>Docházka</p><p class="job-full-description">Dokončit práci</p>';document.body.append(host);});
 await page.waitForFunction(()=>document.querySelector('#language-fixture h2').textContent==='Acțiuni rapide');
 assert.equal(await page.locator('#language-fixture option').textContent(),'Alegeți răspunsul');assert.equal(await page.locator('#language-fixture select').inputValue(),'Vyberte odpověď');
 assert.equal(await page.locator('#language-fixture input').inputValue(),'Docházka');
 assert.equal(await page.locator('#language-fixture [data-no-i18n]').textContent(),'Docházka');
 assert.equal(await page.locator('#language-fixture .job-full-description').textContent(),'Dokončit práci');
 await page.locator('#language-fixture button').evaluate(el=>el.title='Zavolat');
 await page.waitForFunction(()=>document.querySelector('#language-fixture button').title==='Sună');
 await page.selectOption('[data-language-picker]','cs');
 assert.equal(await page.locator('#language-fixture h2').textContent(),'Rychlé akce');
 await page.locator('#language-fixture').evaluate(el=>el.remove());
 for(const role of ['worker','reader']){
  const id='romanian-'+role,email=role+'@diary.test';
  await call('/api/invitations','POST',{email,role});
  headers['oai-authenticated-user-id']=id;headers['oai-authenticated-user-email']=email;
  await call('/api/me');await call('/api/preferences/language','PUT',{language:'ro-MD'});
  await db.prepare("UPDATE jobs SET assigned_to=?,assigned_users=? WHERE id='build'").bind(id,JSON.stringify([id])).run();
  const roleContext=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'}),p=await roleContext.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base);await p.locator('.shell').waitFor();await p.waitForFunction(()=>document.documentElement.lang==='ro-MD');
  if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();
  await enableHeader(p);
  const nav=p.locator('.nav [data-page=jobs]');if(!await nav.isVisible())await p.locator('[data-mobile-more]').click();await nav.click();await p.locator('[data-job-open=build]').first().click();await p.locator('.job-detail-refined').waitFor();
  await p.waitForFunction(()=>document.querySelector('#modal').textContent.includes('Detaliile lucrării'));
  for(const scheme of ['light','dark'])for(const width of [360,390,430,1440]){
   await p.setViewportSize({width,height:900});await p.emulateMedia({colorScheme:scheme});
   assert.equal(await p.locator('[data-language-picker]').inputValue(),'ro-MD');
   assert.equal(await p.locator('body').evaluate(el=>el.scrollWidth>innerWidth),false,role+' '+width+' overflow');
   await p.screenshot({path:'.qa/romanian-'+role+'-'+scheme+'-'+width+'.png'});
  }
  writeFileSync('.qa/romanian-'+role+'-detail.txt',await p.locator('#modal').innerText());
  await p.evaluate(()=>document.querySelector('#modal').close());
  const pages=await p.locator('.nav [data-page]').evaluateAll(nodes=>nodes.filter(n=>!n.hidden).map(n=>n.dataset.page));
  const texts={};
  for(const name of pages){await p.locator('.nav [data-page="'+name+'"]').evaluate(el=>el.click());await p.waitForTimeout(150);texts[name]=await p.locator('#app').innerText();}
  writeFileSync('.qa/romanian-'+role+'-screens.json',JSON.stringify(texts,null,2));
  // Preference persists on a real role account, including a reload from the offline cache.
  await p.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  await roleContext.setOffline(true);await p.reload();await p.locator('.shell').waitFor();
  await p.waitForFunction(()=>document.documentElement.lang==='ro-MD');
  assert.equal(await p.locator('[data-language-picker]').inputValue(),'ro-MD');
  await roleContext.setOffline(false);await roleContext.close();
  headers['oai-authenticated-user-id']=user.id;headers['oai-authenticated-user-email']=user.email;
 }
 await call('/api/companies/enable','POST',{confirm:true});
 await page.reload();await page.locator('.shell').waitFor();await page.locator('.nav [data-page=overview]').evaluate(el=>el.click());
 const company=page.locator('.overview-title-row [data-workspace-filter]');await company.waitFor();assert.equal(await page.locator('[data-workspace-filter]').count(),1);
 await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),company.selectOption('garden')]);await page.locator('.shell').waitFor();await page.locator('.nav [data-page=overview]').evaluate(el=>el.click());await page.waitForFunction(()=>document.querySelector('.overview-title-row [data-workspace-filter]')?.value==='garden');
 await page.locator('.nav [data-page=settings]').evaluate(el=>el.click());await page.locator('[data-show-header-language]').uncheck();
 await page.locator('.nav [data-page=overview]').evaluate(el=>el.click());await company.waitFor();assert.equal(await company.inputValue(),'garden');assert.equal(await page.locator('.topbar [data-language-picker]').isVisible(),false);
 for(const scheme of ['light','dark'])for(const width of [360,390,430,1440]){await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme:scheme});assert.equal(await page.locator('body').evaluate(el=>el.scrollWidth>innerWidth),false);await page.screenshot({path:'.qa/pr47-company-'+scheme+'-'+width+'.png'});}
 await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),company.selectOption('all')]);await page.locator('.shell').waitFor();await page.locator('.nav [data-page=overview]').evaluate(el=>el.click());await page.waitForFunction(()=>document.querySelector('.overview-title-row [data-workspace-filter]')?.value==='all');
 const loginContext=await browser.newContext({serviceWorkers:'block'}),loginPage=await loginContext.newPage();
 await loginPage.route('**/api/me',route=>route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:'Přihlaste se.',code:'password_login_required'})}));
 await loginPage.goto(base);await loginPage.locator('.login-page [data-language-picker]').waitFor();await loginPage.selectOption('[data-language-picker]','ro-MD');
 await loginPage.waitForFunction(()=>document.documentElement.lang==='ro-MD');
 assert.notEqual(await loginPage.locator('.login-page h2').first().textContent(),'Přihlášení');await loginContext.close();
 assert.deepEqual(errors,[]);console.log('PASS Romanian: both roles, 4 widths, 2 themes, preference reload/offline, reversible dynamic DOM and source preservation');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
