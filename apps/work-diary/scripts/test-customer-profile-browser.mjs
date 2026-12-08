// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];const cloud='/cloud.js?v=fast-read-v1';
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('Martin Novák',user.id).run();await call('/api/customers/customer','PUT',{version:0,name:'Pan Petřík',contacts:[{id:'person',name:'Správce zahrady',phone:'+420777222333',email:'',note:'Vstupní brána'}],phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Testovací ulice 123',city:'Písek',position:{latitude:50,longitude:14}}]});const garden=(await call('/api/gardens')).gardens[0];
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date()).slice(0,10);
 await call('/api/jobs/build','PUT',{version:0,title:'Realizace Pan Petřík',jobType:'installation',gardenId:garden.id,customerId:'customer',customerAddressId:'address',assignedTo:user.id,status:'planned',address:'Testovací ulice 123',city:'Písek',dueDate:today,plannedStart:'08:00',estimatedMinutes:120,arrivalWindowStart:'07:40',arrivalWindowEnd:'07:50'});
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(failWrites&&req.method==='PUT'&&req.url.includes('/diary/')){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:'Isolated injected 502'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());
 const photo=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false})).run();
 const uploaded=await mf.dispatchFetch('http://test.local/api/jobs/build/service/photos/diary-photo',{method:'PUT',headers:{...headers,'content-type':'image/png','x-file-name':'Realizace.png'},body:photo});assert.equal(uploaded.status,200,await uploaded.clone().text());
 await call('/api/jobs/build/diary/day1','PUT',{version:0,operationId:'create-diary',date:today,work:'Položeno potrubí',photoIds:['diary-photo']});
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();

 const open=async()=>{await page.evaluate(()=>document.dispatchEvent(new CustomEvent('open-linked-customer',{detail:{id:'customer'}})));await page.locator('.customer-profile').waitFor();};
 await open();
 for(const scheme of ['light','dark'])for(const width of [360,390,430,1440]){
  await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme:scheme});
  assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  assert.equal(await page.locator('.customer-profile-actions>*').count(),4);assert.equal(new URL(await page.locator('.customer-profile-actions a').filter({hasText:'Navigovat'}).getAttribute('href')).searchParams.get('destination'),'50, 14');
  assert.equal(await page.locator('.customer-profile-actions a[href^="tel:"]').getAttribute('href'),'tel:+420777123456');
  assert(await page.locator('.customer-profile-section>summary').filter({hasText:'Interní hodnocení'}).count());
  await page.screenshot({path:'.qa/customer-profile-'+scheme+'-'+width+'.png'});
 }
 await page.locator('.customer-profile-section>summary').filter({hasText:'Kontaktní osoby'}).click();await page.locator('.customer-phones a').first().waitFor();await page.locator('.customer-entry').filter({hasText:'Správce zahrady'}).waitFor();
 await page.locator('.customer-profile-footer [data-customer-edit]').click();await page.locator('#customer-form').waitFor();
 await page.locator('[name=reliabilityStatus]').selectOption('reliable');await page.locator('#customer-form button[type=submit]').click();await page.locator('#customer-form').waitFor({state:'detached'});
 assert.equal((await call('/api/customers/customer')).customer.reliabilityStatus,'reliable');
 await open();assert.equal(await page.locator('.customer-profile-hero .customer-reliability').getAttribute('data-status'),'reliable');
 await page.locator('.customer-profile-footer [data-customer-attach]').click();await page.locator('#customer-attach-form').waitFor();
 assert.deepEqual(errors,[]);console.log('PASS customer profile mobile/desktop light/dark, contact links, edit/save reliability, garden linking dialog');
 await context.close();
}catch(error){if(browser){for(const context of browser.contexts())for(const page of context.pages())console.log('Isolated failure:',(await page.locator('body').innerText().catch(()=>'' )).slice(-2200));}throw error;}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await mf?.dispose();}
