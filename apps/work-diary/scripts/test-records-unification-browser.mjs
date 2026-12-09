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
const roles=['owner'];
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
 await db.prepare("UPDATE settings SET value=? WHERE key='features'").bind(JSON.stringify({googleDrive:false,emailNotifications:false,shafts:true,zoneManagement:true,demo:true,photoUploads:true,pictureExport:true})).run();
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
 for(let i=0;i<10;i++){
  await call('/api/customers/customer-'+i,'PUT',{version:0,name:'Zkušební zákazník '+i+' s dlouhým názvem pro kontrolu zobrazení',phones:[{id:'phone',label:'Mobil',number:'+420777123456'}],addresses:[{id:'address',address:'Zkušební ulice s dlouhým názvem '+i,city:'Písek'}]});
  await call('/api/jobs/job-'+i,'PUT',{version:0,title:'Zkušební realizace '+i+' se záměrně dlouhým názvem',jobType:'installation',customerId:'customer-'+i,customerAddressId:'address',assignedTo:users.owner.id,status:'planned',address:'Zkušební ulice '+i,city:'Písek',dueDate:date,estimatedMinutes:120});
 }
 await call('/api/inquiries/preview-lead','PUT',{name:'Test dlouhého názvu zákazníka pro zobrazení',phone:'+420777123456',email:'test@example.test',address:'Dlouhá zkušební adresa 12, Praha',description:'Servis zavlažování zahrady',discipline:'irrigation',version:0});
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const role=roles.includes(req.headers['x-layout-fixture-role'])?req.headers['x-layout-fixture-role']:'owner';const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(role)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(error){res.statusCode=500;res.end(error.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||(existsSync('/tmp/chromium')?'/tmp/chromium':'/usr/bin/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/records-unification',{recursive:true});
 const errors=[];
 async function pageFor(role){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',locale:'cs-CZ',extraHTTPHeaders:{'x-layout-fixture-role':role}});
  await context.route('**/*',r=>r.request().url().startsWith(base)||r.request().url().startsWith('blob:')?r.continue():r.abort());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(role+': '+error.message));page.setDefaultTimeout(15000);
  await page.goto(base);await page.locator('.shell').waitFor();if(!await page.evaluate(()=>[...document.styleSheets].some(s=>s.href?.includes('mobile-records-unification.css'))))await page.addStyleTag({content:readFileSync('web/mobile-records-unification.css','utf8')});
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
 async function sweep(page,label,selector){
  for(const width of [320,390,430,1440,1920]){
   await page.setViewportSize({width,height:900});await page.waitForTimeout(200);
   const root=page.locator(selector).first();await root.waitFor();
   const issues=await root.evaluate(root=>{
    const errors=[], rect=root.getBoundingClientRect();
    if(rect.left<-1||rect.right>innerWidth+1)errors.push('root overflow '+JSON.stringify({left:rect.left,right:rect.right}));
    if(document.documentElement.scrollWidth>innerWidth+1)errors.push('document overflow '+document.documentElement.scrollWidth);
    for(const element of root.querySelectorAll('input:not([type=hidden]),select,button,a.btn,summary')){
     const r=element.getBoundingClientRect();if(!r.width||!r.height||!element.getClientRects().length)continue;
     let scrollable=false; for(let p=element.parentElement;p&&p!==root;p=p.parentElement){if(['auto','scroll'].includes(getComputedStyle(p).overflowX)){scrollable=true;break;}}
     if(!scrollable&&(r.right>rect.right+2||r.left<rect.left-2))errors.push('control overflow '+element.textContent.trim().slice(0,50)+' '+element.className+' '+r.right);
    }
    return errors;
   });assert.deepEqual(issues,[],label+' on '+width+' px');
   await page.screenshot({path:'.qa/records-unification/'+label+'-'+width+'.png',fullPage:true});
  }
  console.log('PASS',label);
 }
 const {page,context}=await pageFor('owner');
 const sections=await page.locator('.nav [data-page]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.page))]);console.log('nav',sections);
 for(const [id,sel] of [['customers','#customers'],['inquiries','#inquiries'],['home','.garden-directory'],['defects','#defects-overview'],['subscriptions','#subscriptions']]){
  if(!sections.includes(id)){console.log('UNAVAILABLE',id);continue;}
  await page.setViewportSize({width:1440,height:900});await nav(page,id);await sweep(page,id,sel);
  if(id==='customers'){
   await page.evaluate(()=>document.dispatchEvent(new CustomEvent('open-linked-customer',{detail:{id:'customer-0'}})));await page.locator('.customer-profile').waitFor();await sweep(page,'customer-profile','#modal');await page.locator('#modal [data-close]').click();
  }
  if(id==='home'&&await page.locator('[data-garden]:visible').count()){
   await page.locator('[data-garden]:visible').first().click();await page.locator('.garden-tabs').waitFor();await sweep(page,'garden-detail','.main');
   const shafts=page.locator('[data-garden-tab=shafts]');await shafts.waitFor();await shafts.click();
   await sweep(page,'garden-shafts','.shaft-section');
   await page.locator('[data-action=add-shaft]:visible').first().click();await page.locator('#add-shaft-photo').waitFor();await sweep(page,'shaft-photo-choice','#modal');
   // Synthetic file uses a local browser canvas; no production record or external request.
   const photo=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=400;c.height=250;const ctx=c.getContext('2d');ctx.fillStyle='#173F3A';ctx.fillRect(0,0,400,250);return c.toDataURL('image/png').split(',')[1];});
   const chooser=page.waitForEvent('filechooser');await page.locator('#add-shaft-photo').click();await (await chooser).setFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
   await page.locator('#photo-wrap img').waitFor();await sweep(page,'shaft-editor','.main');
   await page.locator('#photo-wrap').click({position:{x:100,y:70}});await page.locator('#valve-label-form').waitFor();await sweep(page,'shaft-marker-form','#modal');await page.locator('#modal [data-close]').click();
   page.once('dialog',d=>d.accept());await page.locator('.editor-head [data-action=back]').click();

  }
  if(id==='inquiries'){
   await page.locator('[data-inquiry-open="preview-lead"]:visible').first().click();await page.locator('[data-inquiry-dialog]').waitFor();await sweep(page,'inquiry-dialog','#modal');await page.locator('#modal [data-close]').click();
  }
 }
 assert.deepEqual(errors,[]);await context.close();console.log('PASS actual isolated records layout.');
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
