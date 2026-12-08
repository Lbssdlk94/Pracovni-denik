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
 const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S0AAAAASUVORK5CYII=','base64');
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false})).run();
 const uploaded=await mf.dispatchFetch('http://test.local/api/jobs/build/service/photos/diary-photo',{method:'PUT',headers:{...headers,'content-type':'image/png','x-file-name':'Realizace.png'},body:photo});assert.equal(uploaded.status,200,await uploaded.clone().text());
 await call('/api/jobs/build/diary/day1','PUT',{version:0,operationId:'create-diary',date:today,work:'Položeno potrubí',photoIds:['diary-photo']});
 await call('/api/materials/categories/close-test','PUT',{version:0,name:'Materiál',active:true,sortOrder:0});
 for(const role of ['worker','reader'])await call('/api/invitations','POST',{email:role+'@diary.test',role});
 const challenge=await call('/api/inquiries/public/challenge');await db.prepare('UPDATE inquiry_challenges SET issued_at=? WHERE id=?').bind(Date.now()-5000,challenge.challenge).run();
 await call('/api/inquiries/public','POST',{challenge:challenge.challenge,clientToken:crypto.randomUUID(),firstName:'Jan',lastName:'Novák',phone:'+420777111222',email:'jan@example.com',street:'Zahradní 12',city:'Praha',zip:'11000',category:'irrigation',serviceType:'service',description:'Kontrola ventilů na zahradě.',consent:true,website:''});
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();



 mkdirSync('.qa/close57',{recursive:true});
 async function sweep(root,name){
  await root.locator('.dialog-header-actions').first().waitFor();
  for(const theme of (process.env.CLOSE_FAST?['light']:['light','dark']))for(const width of (process.env.CLOSE_FAST?[390]:[320,375,390,430,768,1024,1440])){
   await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme:theme});await page.mouse.move(0,0);await page.waitForTimeout(160);
   const issues=await root.evaluate(root=>{
    const issues=[];if(document.documentElement.dataset.theme==='light'&&getComputedStyle(document.documentElement).colorScheme!=='light')issues.push('light scheme not enforced');const buttons=[...root.querySelectorAll('button.pd-icon-button')].filter(e=>e.getClientRects().length&&!e.closest('[hidden]'));
    for(const e of buttons){const r=e.getBoundingClientRect(),s=getComputedStyle(e),svg=e.querySelector('svg'),sr=svg?.getBoundingClientRect();if(r.width<44||r.height<44||!svg||sr.width!==21||sr.height!==21||getComputedStyle(svg).visibility==='hidden'||s.color===s.backgroundColor||getComputedStyle(e,'::before').content!=='none'||getComputedStyle(e,'::after').content!=='none')issues.push('button '+e.outerHTML.slice(0,160)+' '+JSON.stringify({w:r.width,h:r.height,sw:sr?.width,sh:sr?.height,color:s.color,bg:s.backgroundColor}));}
    for(const a of root.querySelectorAll('.dialog-header-actions')){if(!a.getClientRects().length)continue;const b=a.querySelector('[data-notifications-open]'),c=a.querySelector('button:not([data-notifications-open])');if(!c)issues.push('missing close');if(b&&!b.hidden){const br=b.getBoundingClientRect(),cr=c.getBoundingClientRect();if(Math.abs(cr.left-br.right-8)>.5||Math.abs(cr.top-br.top)>.5)issues.push('alignment '+JSON.stringify({bell:br.toJSON(),close:cr.toJSON()}));for(const key of ['backgroundColor','color','border','borderRadius'])if(getComputedStyle(b)[key]!==getComputedStyle(c)[key])issues.push('different '+key);}}
    if(root.scrollWidth>root.clientWidth+1)issues.push('root overflow '+root.scrollWidth+'/'+root.clientWidth);if(document.body.scrollWidth>innerWidth+1)issues.push('page overflow');return issues;
   });assert.deepEqual(issues,[],name+' '+theme+' '+width);
   if([320,390,1440].includes(width))await page.screenshot({path:'.qa/close57/'+name+'-'+theme+'-'+width+'.png'});
  }
  console.log('PASS',name,process.env.CLOSE_FAST?'smoke':'14 width/theme combinations');
 }
 async function nav(name){await page.locator('.nav [data-page="'+name+'"]').evaluate(e=>e.click());}
 if(!process.env.CLOSE_ROLES_ONLY){
 await sweep(page.locator('#release-notes'),'release');await page.locator('#release-notes footer button').click();
 if(process.env.STABILITY_AUDIT){
  const pages=await page.locator('.nav [data-page]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.page))]);
  for(const name of pages){await nav(name);await page.waitForTimeout(300);
   for(const width of [320,375,390,430,768,1024,1440]){
    await page.setViewportSize({width,height:900});let light;
    for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await page.waitForTimeout(80);
     const style=await page.evaluate(()=>({scheme:getComputedStyle(document.documentElement).colorScheme,bg:getComputedStyle(document.body).backgroundColor,ink:getComputedStyle(document.body).color,overflow:document.body.scrollWidth>innerWidth+1,controls:[...document.querySelectorAll('.topbar > :is(.dispatch-trigger,.notification-bell)')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})}));
     assert.equal(style.scheme,'light');assert.equal(style.overflow,false,name+' page overflow '+width);if(theme==='light')light=style;else assert.deepEqual(style,light,name+' follows system dark');
     if(style.controls.length===2){const [a,b]=style.controls.sort((a,b)=>a.x-b.x);assert.equal(a.w,44);assert.equal(b.w,44);assert.equal(a.y,b.y);assert.equal(b.x-a.x-a.w,8);}
     if([390,1440].includes(width))await page.screenshot({path:'.qa/close57/page-'+name+'-'+theme+'-'+width+'.png'});
    }
   }console.log('PASS page light appearance/header/overflow',name);
  }
  await nav('overview');
 }
 await page.setViewportSize({width:390,height:900});await page.locator('[data-overview-tile-settings]').click();await sweep(page.locator('#overview-tile-editor'),'tile-settings');await page.locator('[data-overview-tile-close].pd-icon-button').click();
 await page.setViewportSize({width:390,height:900});await page.locator('[data-mobile-more]').click();
 // The More sheet exists only at mobile/tablet widths.
 for(const theme of ['light','dark'])for(const width of [320,375,390,430]){await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme:theme});await page.waitForTimeout(180);const c=page.locator('[data-mobile-more-close]');if(!await c.isVisible())await page.locator('[data-mobile-more]').click();await c.waitFor();assert.equal((await c.boundingBox()).width,44);assert.equal(await c.locator('svg').count(),1);await page.screenshot({path:'.qa/close57/more-'+theme+'-'+width+'.png'});}await page.locator('[data-mobile-more-close]').click();
 for(const width of [768,1024,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.locator('[data-mobile-more-close]').isVisible(),false);}
 await page.locator('.dispatch-trigger').first().click();await sweep(page.locator('#dispatch-center'),'dispatch');
 for(let i=0;i<3;i++){await page.locator('#dispatch-center [data-notifications-open]').click();await sweep(page.locator('#notifications-center'),'notifications');assert.equal(await page.locator('#notifications-center [data-notifications-open]').count(),0);await page.locator('[data-notification-close]').click();assert.equal(await page.locator('#dispatch-center').evaluate(e=>e.open),true);assert.equal(await page.locator('#dispatch-center [data-notifications-open]').count(),1);}
 await page.locator('[data-dispatch-close]').click();await page.locator('#dispatch-center[open]').waitFor({state:'hidden'});
 async function modalTest(name,selector){await page.locator(selector+':visible').first().click();await sweep(page.locator('#modal'),name);await page.locator('#modal [data-close]').click();await page.locator('#modal[open]').waitFor({state:'hidden'});}
 await nav('customers');await modalTest('customer','[data-customer-open=customer]');
 await nav('jobs');await modalTest('job','[data-job=build]');
 await nav('materials');await page.waitForFunction(()=>document.querySelector('#materials-status')?.textContent.includes('Katalog je dostupný'));await modalTest('material','#material-new');
 await nav('home');await modalTest('garden','[data-action=new-garden]');
 await nav('inquiries');await modalTest('inquiry','[data-inquiry-open]');
 await nav('vehicles');await page.locator('#vehicles .fleet-selection').waitFor();await modalTest('vehicle','[data-fleet-new]');
 await nav('office');await page.locator('[data-finance-view=advances]').click();await modalTest('finance','[data-finance-new=advance]');
 await nav('materials');await page.waitForFunction(()=>document.querySelector('#materials-status')?.textContent.includes('Katalog je dostupný'));await page.locator('#material-new').click();await page.locator('#material-edit-form [name=name]').fill('Rozepsaná položka');await page.locator('#modal [data-close]').click();assert.equal(await page.locator('#modal').evaluate(e=>e.open),true);assert.equal(await page.locator('#material-edit-form [name=name]').inputValue(),'Rozepsaná položka');acceptConfirm=true;await page.locator('#modal [data-close]').click();acceptConfirm=false;console.log('PASS unsaved form guard retained');
 await nav('settings');await page.locator('[data-password-self]').evaluate(e=>{for(let a=e.parentElement;a;a=a.parentElement)if(a.tagName==='DETAILS')a.open=true;});await page.locator('[data-password-self]').click();await sweep(page.locator('#modal'),'settings');
 await page.setViewportSize({width:375,height:420});await page.locator('#modal input').first().focus();await page.locator('#modal [data-close]').click();await page.locator('#modal[open]').waitFor({state:'hidden'});console.log('PASS reduced visual area with focused input');
 await page.setViewportSize({width:390,height:900});await page.evaluate(()=>document.dispatchEvent(new CustomEvent('open-work-assistant')));await sweep(page.locator('#assistant-page'),'assistant');await page.setViewportSize({width:390,height:900});const assistantClose=await page.locator('[data-close-assistant]').boundingBox();for(const box of await page.locator('.assistant-bar > button').evaluateAll(nodes=>nodes.map(e=>e.getBoundingClientRect().toJSON())))assert.ok(box.y>=assistantClose.y+assistantClose.height||box.x+box.width<=assistantClose.x,'Close stays last in its row');await page.locator('[data-close-assistant]').click();
 }else{await page.locator('#release-notes footer button').click();await nav('office');await page.locator('[data-finance-view=advances]').click();await page.locator('[data-finance-new=advance]').click();await sweep(page.locator('#modal'),'finance');await page.locator('#modal [data-close]').click();}
 for(const role of ['worker','reader']){
  headers['oai-authenticated-user-id']='close-'+role;headers['oai-authenticated-user-email']=role+'@diary.test';await page.reload();await page.locator('.shell').waitFor();await nav('attendance');await page.locator('[data-attendance-leave-request]').click();await sweep(page.locator('#modal'),role+'-attendance');await page.locator('#modal [data-close]').click();
  const denied=await mf.dispatchFetch('http://test.local/api/team-office/advance-purchase',{method:'POST',headers:{...headers,'content-type':'application/json'},body:'{}'});assert.equal(denied.status,403);
 }
 assert.deepEqual(errors,[]);console.log('PASS real app close controls, nested notifications, functional closing, no JavaScript errors');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
