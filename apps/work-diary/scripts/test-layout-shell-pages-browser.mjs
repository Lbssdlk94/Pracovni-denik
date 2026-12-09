// One-time layout sweep through actual bundled Worker, D1 and R2; synthetic data only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
import {CURRENT_RELEASE} from '../web/release-notes.js';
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
  await call('/api/jobs/job-'+i,'PUT',{version:0,title:'Zkušební realizace '+i+' se záměrně dlouhým názvem',jobType:'installation',customerId:'customer-'+i,customerAddressId:'address',assignedTo:i===0?users.worker.id:users.owner.id,status:'planned',address:'Zkušební ulice '+i,city:'Písek',dueDate:date,estimatedMinutes:120});
 }
 // Enough real, synthetic inbox records to exercise pagination (never send mail/push).
 const now=Date.now();
 await db.batch(Array.from({length:55},(_,i)=>db.prepare('INSERT INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) VALUES(?,?,?,?,?,?,?,?)').bind((i+1).toString(16).padStart(32,'0'),'browser-fixture-'+i,users.owner.id,'job_status','job-'+i%10,'Testovací oznámení '+i,'Pouze syntetický záznam',now-i*86400000)));
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const role=roles.includes(req.headers['x-layout-fixture-role'])?req.headers['x-layout-fixture-role']:'owner';const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(role)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(error){res.statusCode=500;res.end(error.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||(existsSync('/tmp/chromium')?'/tmp/chromium':'/usr/bin/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/ui-shell-pages',{recursive:true});
 const errors=[];
 async function pageFor(role){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',locale:'cs-CZ',extraHTTPHeaders:{'x-layout-fixture-role':role}});
  await context.route('**/*',r=>r.request().url().startsWith(base)||r.request().url().startsWith('blob:')?r.continue():r.abort());
  await context.addInitScript(({id,release})=>localStorage.setItem('work-diary-release-notes:'+encodeURIComponent(id),release),{id:users[role].id,release:CURRENT_RELEASE.id});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(role+': '+error.message));page.setDefaultTimeout(15000);
  await page.goto(base);await page.locator('.shell').waitFor();
  if(!await page.locator('link[href*=mobile-shell-pages-unification]').count())await page.addStyleTag({content:readFileSync('web/mobile-shell-pages-unification.css','utf8')});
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
 async function sweep(page,label,widths=[320,390,768,1024,1440,1920]){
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

 const widths=[320,390,430,1440,1920];
 const {page,context}=await pageFor('owner');
 async function capture(label,selector,currentPage=page){
  for(const width of widths){
   await currentPage.setViewportSize({width,height:900});await currentPage.waitForTimeout(160);
   const root=currentPage.locator(selector).first();await root.waitFor();
   const box=await root.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,scroll:r.width>0&&e.scrollWidth>e.clientWidth+2};});
   assert.ok(box.left>=-1&&box.right<=width+1,label+' '+width+' outside '+JSON.stringify(box));
   assert.ok(!box.scroll,label+' '+width+' horizontal overflow '+JSON.stringify(box));
   if([390,1440,1920].includes(width))await currentPage.screenshot({path:'.qa/ui-shell-pages/'+label+'-'+width+'.png'});
  }
  console.log('PASS',label);
 }
 await capture('overview','#overview');
 await page.setViewportSize({width:390,height:900});
 await page.locator('[data-field-mode=personal]').click();
 await page.locator('.overview-dashboard-primary').waitFor();
 assert.equal(await page.locator('[data-field-mode=personal]').getAttribute('aria-pressed'),'true');
 assert.ok(await page.locator('[data-field-mode=company]').evaluate(e=>e.getBoundingClientRect().top<300),'management switch remains near heading in personal mode');
 await page.locator('[data-field-mode=company]').click();
 await page.locator('.overview-dashboard-metrics').waitFor();
 await nav(page,'settings');
 assert.equal(await page.locator('.settings-v090 [data-settings-category]').count(),14);
 await capture('settings','.settings-v090');
 await page.locator('.settings-v090 [data-settings-category]').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));
 await capture('settings-expanded','.settings-v090');
 await page.locator('.settings-v090 [data-settings-category]').evaluateAll(nodes=>nodes.forEach(n=>n.open=false));
 await nav(page,'home').catch(()=>nav(page,'overview'));
 await page.locator('[data-notifications-open]:visible').first().click();
 await capture('notifications','.notifications-center[open]');
 await page.setViewportSize({width:390,height:900});
 await page.locator('[data-notification-more]').click();
 const older='00000000000000000000000000000037';
 const oldRead=page.locator('[data-notification-read="'+older+'"]');
 await oldRead.waitFor();
 await oldRead.click();
 await oldRead.waitFor({state:'detached'});
 await page.locator('[data-notification-target="'+older+'"]').waitFor();
 assert.ok(await page.locator('[data-notification-target]').count()>=55,'reading older row preserves loaded history');
 assert.ok((await db.prepare('SELECT read_at FROM notifications WHERE id=?').bind(older).first()).read_at,'read state saved before painting');
 await page.keyboard.press('Escape');
 // The job should remain navigable if recording its read marker fails.
 await page.locator('[data-notifications-open]:visible').first().click();
 await page.locator('[data-notification-target="00000000000000000000000000000001"]').waitFor();
 await page.route('**/api/notifications/read',r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic read marker unavailable'})}));
 await page.locator('[data-notification-target="00000000000000000000000000000001"]').click();
 await page.locator('#modal[open] [data-detail-job]').waitFor();
 await page.locator('#modal[open] [data-close]').first().click();
 await page.unroute('**/api/notifications/read');
 await page.locator('[data-dispatch-open]:visible').first().click();
 await capture('dispatch','#dispatch-center[open]');
 await page.setViewportSize({width:390,height:900});
 await page.locator('[data-dispatch-new]:visible').click();
 await page.locator('[data-dispatch-peer]').first().click();
 await page.locator('.dispatch-compose textarea').waitFor();
 await page.locator('[data-dispatch-tools]').click();
 await capture('dispatch-thread','#dispatch-center[open]');
 await page.setViewportSize({width:1440,height:900});
 const draft=page.locator('.dispatch-compose textarea');
 await draft.fill('Zkušební rozepsaný text bez odeslání');
 const reloaded=page.waitForResponse(r=>r.url().endsWith('/api/dispatch/conversations'));
 await page.locator('[data-dispatch-refresh]').click();
 await reloaded;await page.waitForTimeout(200);
 assert.equal(await draft.inputValue(),'Zkušební rozepsaný text bez odeslání','refresh must not discard composer draft');
 await draft.fill('');
 await page.setViewportSize({width:390,height:900});
 await page.locator('[data-dispatch-back]:visible').click();
 const search=page.locator('input[data-dispatch-search]');
 await search.fill('nenajde-se-tento-text');
 await page.locator('[data-dispatch-no-match]').waitFor();
 assert.equal(await page.locator('[data-dispatch-id]:visible').count(),0);
 await search.fill('admin');await page.locator('[data-dispatch-id]:visible').first().waitFor();
 await page.locator('[data-dispatch-no-match]').waitFor({state:'hidden'});
 await page.locator('[data-dispatch-close]:visible').first().click();
 await page.locator('#dispatch-center[open]').waitFor({state:'hidden'});
 await page.locator('[data-open-assistant]:visible').first().click();
 await capture('assistant','#assistant-page');
 await page.locator('[data-close-assistant]:visible').first().click();
 await context.setOffline(true);
 await page.locator('.top-status[data-connection=offline]').waitFor();
 assert.match(await page.locator('.top-status').getAttribute('aria-label'),/^Offline/);
 assert.equal(await page.locator('.top-status .dot').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(180, 55, 64)');
 await context.setOffline(false);
 await page.waitForFunction(()=>['online','pending'].includes(document.querySelector('.top-status')?.dataset.connection),{},{timeout:20000});
 await context.close();
 for(const role of roles.slice(1)){
  const {page,context}=await pageFor(role);
  if(role==='worker'){
   await page.locator('.overview-dashboard-primary [data-overview-quick=material]').waitFor();
   assert.ok(await page.evaluate(()=>document.querySelector('.overview-dashboard-primary').getBoundingClientRect().top<document.querySelector('.overview-quick-heading').getBoundingClientRect().top),'worker job actions precede generic shortcuts');
   assert.equal(await page.locator('[data-field-mode=company]').count(),0);
   await capture('worker-overview','#overview',page);
   // Return to a device already set up previously; fixture browser lacks push support.
   await page.evaluate(id=>localStorage.setItem('zavlahy-device-permissions-v2:'+encodeURIComponent(id),JSON.stringify({completed:true})),users.worker.id);
   await page.reload();await page.locator('#device-permissions.worker-device-compact').waitFor();
   await page.setViewportSize({width:390,height:900});
   assert.ok((await page.locator('#device-permissions').boundingBox()).height<200,'recurring permissions warning must not occupy entire mobile viewport');
   await page.locator('[data-device-expand]').click();
   await page.locator('[data-device-location]').waitFor();
   assert.equal(await page.locator('.worker-device-compact').count(),0,'full settings still accessible');
   await page.locator('[data-device-expand]').click();
   await page.locator('.worker-device-compact').waitFor();
   await page.screenshot({path:'.qa/ui-shell-pages/worker-permissions-compact-390.png'});
  }
  if(role==='reader'){assert.equal(await page.locator('[data-overview-quick],[data-field-mode=company]').count(),0);}
  await nav(page,'settings');
  await sweep(page,role+' settings',widths);
  const markup=await page.locator('.settings-v090').innerHTML();
  if(role==='worker'||role==='reader'){assert.ok(!markup.includes('data-password-policy'));assert.ok(!markup.includes('data-page="team"'));assert.equal(await page.locator('#features-form,#operations-settings,#google-drive-settings').count(),0);}
  assert.equal(await page.locator('[data-password-self]').count(),1);
  await context.close();console.log('PASS role settings',role);
 }
 assert.deepEqual(errors,[]);console.log('PASS shell pages in isolated browser');
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
