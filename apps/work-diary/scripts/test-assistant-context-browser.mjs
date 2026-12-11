// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];const cloud='/cloud.js?v=fast-read-v1';
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('Luboš Test',user.id).run();await call('/api/customers/customer','PUT',{version:0,name:'Michal Kindl',contacts:[{id:'person',name:'Správce zahrady',phone:'+420777222333',email:'',note:'Vstupní brána'}],phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Testovací ulice 123',city:'Písek',position:{latitude:50,longitude:14}}]});const garden=(await call('/api/gardens')).gardens[0];
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date()).slice(0,10);
 await call('/api/jobs/build','PUT',{version:0,title:'Realizace Pan Petřík',jobType:'installation',gardenId:garden.id,customerId:'customer',customerAddressId:'address',assignedTo:user.id,status:'planned',address:'Testovací ulice 123',city:'Písek',dueDate:today,plannedStart:'08:00',estimatedMinutes:120,arrivalWindowStart:'07:40',arrivalWindowEnd:'07:50'});
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(failWrites&&req.method==='PUT'&&req.url.includes('/diary/')){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:'Isolated injected 502'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());
 const photo=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false})).run();
 const uploaded=await mf.dispatchFetch('http://test.local/api/jobs/build/service/photos/diary-photo',{method:'PUT',headers:{...headers,'content-type':'image/png','x-file-name':'Realizace.png'},body:photo});assert.equal(uploaded.status,200,await uploaded.clone().text());
 await call('/api/jobs/build/diary/day1','PUT',{version:0,operationId:'create-diary',date:today,work:'Položeno potrubí',photoIds:['diary-photo']});
 await call('/api/materials/catalog/items/mc_i_qa', 'PUT', {name:'Hadice 32 mm',categoryId:'mc_i_material-category-pipes',unit:'m',priceMinor:100,currency:'CZK',active:true,company:'both',version:0});
 await call('/api/stock/warehouses/QA', 'PUT', {name:'QA sklad',kind:'other',responsibleId:user.id,company:'both',active:true,version:0,operationId:'qa-warehouse'});
 await call('/api/stock/movements','POST',{operationId:'qa-receipt',kind:'receipt',targetId:'QA',items:[{itemId:'mc_i_qa',quantity:12.125}]});
 const ledgerBefore=(await db.prepare('SELECT COUNT(*) n FROM stock_operations').first()).n;
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();

 await page.locator('[data-open-assistant]').click();await page.locator('.assistant-composer textarea').waitFor();
 const send=async text=>{await page.locator('.assistant-composer textarea').fill(text);await page.locator('.assistant-composer').evaluate(f=>f.requestSubmit());};
 await send('Je hadice 32 mm skladem?');
 await page.waitForFunction(()=>document.querySelector('.assistant-log').textContent.includes('12,125 m'));
 assert.ok((await page.locator('.assistant-log').innerText()).includes('QA sklad'));
 await send('Ukaž moje povinnosti.');
 await page.waitForFunction(()=>/Evidované povinnosti|žádné evidované povinnosti|Přehled povinností není úplný/.test(document.querySelector('.assistant-log').textContent));
 assert.equal(await page.locator('[data-confirm]').count(),0);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM stock_operations').first()).n,ledgerBefore);
 await send('Zítra budeme dělat servis u Kindla, dej to Lubošovi Test');
 await page.waitForFunction(()=>document.querySelector('.assistant-log').textContent.includes('Michal Kindl')&&document.querySelector('.assistant-log').textContent.includes('Luboš Test')&&document.querySelectorAll('[data-confirm]').length===1);
 const oldId=await page.locator('[data-confirm]').first().getAttribute('data-confirm');
 await send('Zákazník Kindl');
 await page.waitForFunction(()=>document.querySelector('.assistant-log').textContent.includes('Našel jsem'));
 assert.equal(await page.locator('[data-confirm="'+oldId+'"]').count(),1);
 if(!(await page.locator('.assistant-composer textarea').isVisible())){const tab=page.getByRole('button',{name:'Asistent',exact:true});if(await tab.isVisible())await tab.click();}
 await send('Dej jí Luboš Test a zákazník Kindl v 8ráno');
 await page.waitForFunction(()=>document.querySelector('.assistant-log').textContent.includes('V kolik má zakázka skončit'));
 assert.equal(await page.locator('[data-confirm="'+oldId+'"]').count(),0);
 await send('Do 10');
 await page.waitForFunction(()=>document.querySelector('.assistant-log').textContent.includes('08:00–10:00')&&document.querySelectorAll('[data-confirm]').length===1);
 await page.locator('[data-confirm]').click();
 await page.waitForFunction(()=>document.querySelector('.assistant-log').textContent.includes('je založená'));
 const saved=await db.prepare("SELECT customer_id,assigned_to,planned_start,estimated_minutes FROM jobs WHERE title='Servis'").first();assert.equal(saved.customer_id,'customer');assert.equal(saved.assigned_to,user.id);assert.equal(saved.planned_start,'08:00');assert.equal(saved.estimated_minutes,120);
 assert.deepEqual(errors,[]);console.log('PASS assistant natural creation, retained proposal after lookup, invalidation, start and end times via mobile browser');
 await context.close();
}catch(error){if(browser){for(const context of browser.contexts())for(const page of context.pages())console.log('Isolated failure:',(await page.locator('body').innerText().catch(()=>'' )).slice(-2500));}throw error;}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await mf?.dispose();}
