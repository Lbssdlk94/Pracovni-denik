import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
const workerPath=process.argv[2]||'dist/server/index.js',installation='inst-field-crews-test';
const people={
 owner:{id:'field-owner',role:'owner'},a:{id:'field-driver-a',role:'worker'},b:{id:'field-passenger',role:'worker'},
 c:{id:'field-administrator',role:'administrator'},absent:{id:'field-admin',role:'admin'},reader:{id:'field-reader',role:'reader'}
};
for(const p of Object.values(people))p.email=p.id+'@example.invalid';
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
const mf=new Miniflare({cf:false,modules:true,scriptPath:workerPath,compatibilityDate:'2026-08-06',outboundService:()=>new Response('Synthetic test: network blocked',{status:503}),d1Databases:{DB:'field-test'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:people.owner.email,INSTALLATION_ID:installation}});
const db=await mf.getD1Database('DB');
const one=(sql,...p)=>db.prepare(sql).bind(...p).first();
async function call(actor,path,method='GET',body,status=200){
 const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{'oai-authenticated-user-id':actor.id,'oai-authenticated-user-email':actor.email,'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const raw=await r.text();assert.equal(r.status,status,`${actor.id} ${method} ${path}: ${raw}`);return JSON.parse(raw);
}
const {owner,a,b,c,absent,reader}=people;
try{
 for(const entry of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+entry.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 await call(owner,'/api/me');
 for(const p of [a,b,c,absent,reader]){await call(owner,'/api/invitations','POST',{email:p.email,role:p.role});await call(p,'/api/me');}
 const feature={googleDrive:false,drivePhotos:false,jobTravel:true,location:false};await db.prepare("INSERT INTO settings VALUES ('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(feature)).run();


 if(process.argv.includes('--browser')){
  const require=createRequire(import.meta.url);let chromium;
  try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
  const server=createServer(async(req,res)=>{try{
   const p=Object.values(people).find(person=>person.id===req.headers['x-test-actor']);if(!p){res.writeHead(401).end();return;}
   const buffers=[];for await(const chunk of req)buffers.push(chunk);
   const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,'oai-authenticated-user-id':p.id,'oai-authenticated-user-email':p.email},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(buffers)})});
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500).end(e.message);}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const contexts=[],errors=[];
  async function phone(person,width=390){
   const context=await browser.newContext({viewport:{width,height:844},extraHTTPHeaders:{'x-test-actor':person.id},serviceWorkers:'block'});contexts.push(context);
   await context.addInitScript(id=>localStorage.setItem('work-diary-release-notes:'+encodeURIComponent(id),'company-dec12-v5'),person.id);
   await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base);await page.locator('.shell').waitFor();
   if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
   return page;
  }

  try{

   const tech=await phone(a,360);
   await tech.getByRole('button',{name:'Docházka',exact:true}).filter({visible:true}).first().click();
   const form=tech.locator('[data-office-dialog]'),open=()=>tech.getByRole('button',{name:'Požádat o volno',exact:true}).first().click();
   await open();await form.waitFor();
   await form.locator('[name=type]').selectOption('sickness');
   assert.equal(await form.locator('[name=range]').inputValue(),'days');
   assert.equal(await form.locator('[name=reason]').isVisible(),false);
   assert.equal(await form.locator('[name=start]').isEnabled(),false);
   await form.getByRole('button',{name:'Odeslat',exact:true}).click();
   await form.waitFor({state:'hidden',timeout:10000});
   await open();await form.waitFor();
   await form.locator('[name=type]').selectOption('doctor');
   assert.equal(await form.locator('[name=range]').inputValue(),'hours');
   assert.equal(await form.locator('[name=reason]').isVisible(),false);
   assert.equal(await form.locator('[name=firstDay]').isVisible(),false);
   const otherDay=new Date(Date.parse(day+'T12:00Z')+2*86400000).toISOString().slice(0,10);
   await form.locator('[name=start]').fill(otherDay+'T08:00');
   await form.locator('[name=end]').fill(otherDay+'T09:00');
   assert.equal(await tech.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await form.getByRole('button',{name:'Odeslat',exact:true}).click();
   await form.waitFor({state:'hidden',timeout:10000});
   const list=await call(a,'/api/team-office?kind=leave');
   assert.equal(list.records.length,2);
   const sick=list.records.find(r=>r.data.type==='sickness'),doc=list.records.find(r=>r.data.type==='doctor');
   assert.equal(sick.status,'pending');assert.equal(doc.status,'pending');
   assert.equal(doc.data.endAt-doc.data.startAt,3600000);
   assert.equal(doc.data.reason,'');
   const manager=await phone(owner,1280);
   await manager.getByRole('button',{name:'Docházka',exact:true}).filter({visible:true}).first().click();
   const docApproval=manager.locator('#attendance-leave tr').filter({hasText:'Návštěva lékaře'}).getByRole('button',{name:'Schválit',exact:true});
   await docApproval.click();
   const managerForm=manager.locator('[data-office-dialog]');
   await managerForm.locator('[type=submit]').click();
   await managerForm.waitFor({state:'hidden',timeout:10000});
   const updated=await call(a,'/api/team-office/'+doc.id);
   assert.equal(updated.record.status,'approved');
   const available=await call(owner,'/api/team-office/availability?from='+otherDay+'&to='+otherDay);
   assert.equal(available.absences.find(r=>r.id===doc.id).label,'Nepřítomnost');
   // Every real role can submit its own leave. The worker did so above.
   for(const [person,page] of [[owner,manager],[c,await phone(c,1280)],[absent,await phone(absent,360)],[reader,await phone(reader,360)]]){
    if(!(await page.locator('#attendance').count())){
     const nav=page.getByRole('button',{name:'Docházka',exact:true}).filter({visible:true}).first();
     if(!await nav.isVisible()&&await page.locator('[data-mobile-more]').isVisible())await page.locator('[data-mobile-more]').click();
     await nav.click({timeout:8000});
    }
    await page.getByRole('button',{name:'Požádat o volno',exact:true}).click();
    const ownForm=page.locator('[data-office-dialog]');
    await ownForm.locator('[name=type]').selectOption('unpaid');
    await ownForm.getByRole('button',{name:'Odeslat',exact:true}).click();
    await ownForm.waitFor({state:'hidden',timeout:10000});
    const rows=(await call(person,'/api/team-office?kind=leave')).records;
    const own=rows.find(r=>r.ownerId===person.id&&r.data.type==='unpaid');
    assert.ok(own,person.role+' own request missing');
    assert.equal(own.status,'pending');
   }
   console.log('PASS all five actual roles: own leave form submits pending records.');
   assert.deepEqual(errors,[]);
   console.log('PASS 360 px worker form and manager approval in isolated Worker/D1. Sickness uses dates, doctor time interval; shared planner keeps the reason private.');
  }finally{await Promise.all(contexts.map(c=>c.close()));await browser.close();await new Promise(r=>server.close(r));}
 }
}finally{await mf.dispose();}
