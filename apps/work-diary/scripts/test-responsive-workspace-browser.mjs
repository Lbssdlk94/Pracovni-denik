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
  await page.locator(selector).first().click();
  await page.locator('.nav [data-page="'+id+'"][aria-current=page]').waitFor({state:'attached'});
  await page.waitForTimeout(220);
  if(await page.evaluate(()=>innerWidth>=761)){
   const bar=page.locator('.shell>.sidebar'),toggle=bar.locator('.desktop-nav-toggle');
   await page.mouse.move(700,200);
   await page.waitForTimeout(50);
   assert.equal(await toggle.count(),1,'one shared desktop navigation on '+id);
   const before=await page.locator('.shell>.main').boundingBox();
   await bar.hover({position:{x:22,y:12}});
   assert.equal(await toggle.getAttribute('aria-expanded'),'true','hover expands on '+id);
   assert.equal((await page.locator('.shell>.main').boundingBox()).x,before.x,'hover does not shift layout on '+id);
   const borders=await bar.locator('.nav button[data-page]').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>({id:n.dataset.page,border:getComputedStyle(n).borderTopWidth,style:getComputedStyle(n).borderTopStyle})));
   assert.ok(borders.length&&borders.every(b=>b.border==='1px'&&b.style==='solid'),JSON.stringify(borders));
   await page.mouse.move(700,200);
   assert.equal(await toggle.getAttribute('aria-expanded'),'false','leaving collapses on '+id);
  }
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
 const sections=await page.locator('.nav [data-page]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.page))]);
 for(const id of sections){
  await page.setViewportSize({width:1440,height:900});await nav(page,id);
  await sweep(page,id);
  for(const width of [390,1920]){await page.setViewportSize({width,height:900});await page.waitForTimeout(100);await page.screenshot({path:'.qa/responsive-workspace/'+id+'-'+width+'.png'});}
  console.log('PASS responsive module',id);
 }
 await page.setViewportSize({width:1440,height:900});await nav(page,'settings');
 assert.equal(await page.locator('.settings-v090 [data-settings-category]').count(),14);
 // All forms are mounted only once, and expanded sections remain width-constrained.
 await page.locator('.settings-v090 [data-settings-category]').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));
 await sweep(page,'expanded settings');
 assert.equal(await page.locator('#features-form').count(),1);
 assert.equal(await page.locator('#operations-settings').count(),1);
 await page.locator('.settings-v090 [data-settings-category]').evaluateAll(nodes=>nodes.forEach(n=>n.open=false));
 await page.setViewportSize({width:1440,height:900});await page.screenshot({path:'.qa/responsive-workspace/settings-1440.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.locator('[data-settings-category=appearance] summary').click();await page.screenshot({path:'.qa/responsive-workspace/settings-390.png'});
 const language=page.locator('[data-settings-category=appearance] [data-language-picker]');
 await language.selectOption('ro-MD');await page.waitForFunction(()=>document.documentElement.lang==='ro-MD');
 await page.getByRole('heading',{name:'Setări',exact:true}).waitFor();
 await language.selectOption('cs');await page.waitForFunction(()=>document.documentElement.lang==='cs');
 // Audit actual management forms and original close controls, without saving.
 async function auditDialog(label,wide=false){
  const dialog=page.locator('#modal[open]');await dialog.waitFor();
  for(const width of [320,390,430,768,1440,1920]){
   await page.setViewportSize({width,height:900});await page.waitForTimeout(90);
   const result=await dialog.evaluate(root=>{const r=root.getBoundingClientRect(),close=root.querySelector('[data-close]'),c=close?.getBoundingClientRect();return {outside:r.left<-1||r.right>innerWidth+1,dialogWidth:r.width,close:!!c&&c.width>=44&&c.height>=44};});
   assert.equal(result.outside,false,label+' width '+width);assert.equal(result.close,true,label+' close control '+width);
   if(wide&&width===1440)assert.ok(result.dialogWidth>=700,label+' desktop form should use available width');
  }
  await dialog.locator('[data-close]').click();await dialog.waitFor({state:'hidden'});console.log('PASS actual dialog',label);
 }
 await page.locator('[data-settings-category=account] summary').click();await page.locator('[data-password-self]').click();await auditDialog('account');
 await nav(page,'stock');const warehouseAction=page.locator('[data-stock-new]');if(!await warehouseAction.isVisible())await page.locator('.stock-more summary').click();await warehouseAction.click();await auditDialog('warehouse',true);
 await nav(page,'pricing');const priceAction=page.locator('[data-price-new]');if(!await priceAction.isVisible())await page.locator('[data-price-new]').evaluate(e=>e.closest('details').open=true);await priceAction.click();await auditDialog('price',true);
 await nav(page,'jobs');const jobsPicker=page.locator('#jobs select.map-desktop-view:visible').first();if(await jobsPicker.isVisible())await jobsPicker.selectOption('list');else await page.locator('[data-jobs-view=list]:visible').first().click();await sweep(page,'long job list');
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,Math.max(0,document.documentElement.scrollHeight-innerHeight)));
 assert.equal(await page.evaluate(()=>{const bar=document.querySelector('.topbar');const r=bar.getBoundingClientRect();return r.bottom>0&&r.top<=1&&bar.contains(document.elementFromPoint(r.left+5,Math.max(1,r.top+5)));}),true,'sticky header must stay over scrolled rows');
 await context.close();
 for(const role of roles.slice(1)){
  const {page,context}=await pageFor(role);const allowedPages=await page.locator('.nav [data-page]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.page))]);
  for(const id of allowedPages){await page.setViewportSize({width:1440,height:900});await nav(page,id);await sweep(page,role+' '+id,[320,390,430,1440,1920]);console.log('PASS responsive role/module',role,id);}
  await page.setViewportSize({width:1440,height:900});await nav(page,'settings');await sweep(page,role+' settings',[320,390,430,1440]);
  const markup=await page.locator('.settings-v090').innerHTML();
  if(role==='worker'||role==='reader'){assert.ok(!markup.includes('data-password-policy'));assert.ok(!markup.includes('data-page="team"'));assert.equal(await page.locator('#features-form,#operations-settings,#google-drive-settings').count(),0);}
  assert.equal(await page.locator('[data-password-self]').count(),1);await context.close();console.log('PASS role settings',role);
 }
 assert.deepEqual(errors,[]);console.log('PASS actual web layout, role settings, localization, scroll containment and light theme.');
}finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(mf)await mf.dispose();}
