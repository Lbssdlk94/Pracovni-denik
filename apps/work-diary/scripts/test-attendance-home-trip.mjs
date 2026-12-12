import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
const workerPath=process.argv[2]||'dist/server/index.js',installation='inst-field-crews-test';
const people={
 owner:{id:'field-owner',role:'owner'},a:{id:'field-driver-a',role:'worker'},b:{id:'field-passenger',role:'worker'},
 c:{id:'field-driver-b',role:'worker'},absent:{id:'field-absent',role:'worker'},reader:{id:'field-reader',role:'reader'}
};
for(const p of Object.values(people))p.email=p.id+'@example.invalid';
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
const mf=new Miniflare({modules:true,scriptPath:workerPath,compatibilityDate:'2026-08-06',outboundService:()=>new Response('Synthetic test: network blocked',{status:503}),d1Databases:{DB:'field-test'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:people.owner.email,INSTALLATION_ID:installation}});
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

 const start=Date.now()-5*3600000,oldEnd=start+4*3600000,newEnd=Math.floor((oldEnd-2*3600000)/60000)*60000;
 const homeStart=newEnd-30*60000,local=at=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at)).replace(' ','T');
 await call(owner,'/api/jobs/home-pilot','PUT',{version:0,title:'TEST – úprava konce práce',jobType:'installation',assignedTo:a.id,status:'planned',dueDate:day});
 await call(a,'/api/attendance/punch','POST',{mutationId:'home-pilot-shift',kind:'arrival',at:start,gpsStatus:'disabled'});
 await call(a,'/api/jobs/home-pilot/time/actions','POST',{operationId:'home-pilot-work',action:'work',at:start+60000,workers:[{userId:a.id,version:0}]});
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
   await context.addInitScript(id=>localStorage.setItem('work-diary-release-notes:'+encodeURIComponent(id),'customer-communication-2026-12-11'),person.id);
   await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base);await page.locator('.shell').waitFor();
   if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
   return page;
  }

  try{
   const tech=await phone(a,360);
   const att=tech.getByRole('button',{name:'Docházka',exact:true}).filter({visible:true}).first();
   await att.click();
   // Normal clock-out must never ask about home travel.
   assert.equal(await tech.locator('#attendance-home-minutes').count(),0);
   // Seed a recorded late clock-out in the dedicated test copy.
   await call(a,'/api/attendance/punch','POST',{mutationId:'home-pilot-end',kind:'departure',at:oldEnd,shiftId:'home-pilot-shift',version:1,gpsStatus:'disabled'});
   await tech.reload();await tech.locator('.shell').waitFor();
   if(await tech.locator('#attendance').count()===0)await att.click();
   await tech.locator('#attendance-request-fix').click();
   await tech.locator('#attendance-pick-correction select[name=shift]').selectOption('home-pilot-shift');
   await tech.locator('#attendance-pick-correction button').click();
   const form=tech.locator('#attendance-correction-form');
   await form.waitFor();assert.equal(await form.locator('#attendance-home-minutes').isVisible(),false);
   await form.locator('#attendance-end').fill(local(newEnd));
   await form.getByLabel('Jak dlouho trvala cesta domů?').fill('30');
   await form.locator('#attendance-reason-code').selectOption('forgot');
   await form.getByRole('button',{name:'Odeslat ke schválení',exact:true}).click();
   await form.waitFor({state:'hidden',timeout:10000});
   const pending=await one("SELECT id,status FROM attendance_corrections WHERE shift_id='home-pilot-shift'");
   assert.equal(pending.status,'pending');
   assert.equal((await one("SELECT end_at FROM job_time_intervals WHERE job_id='home-pilot'")).end_at,oldEnd);
   const manager=await phone(owner,1280);
   await manager.getByRole('button',{name:'Docházka',exact:true}).filter({visible:true}).first().click();
   await manager.locator('[data-attendance-review="'+pending.id+'"][data-decision="approve"]').click();
   const preview=manager.locator('#attendance-review-form');
   await preview.getByText('Cesta domů',{exact:true}).waitFor();
   await preview.getByRole('checkbox').check();
   await preview.getByRole('button',{name:'Potvrdit schválení',exact:true}).click();
   await preview.waitFor({state:'hidden'});
   assert.equal((await one("SELECT end_at FROM job_time_intervals WHERE job_id='home-pilot'")).end_at,homeStart);
   assert.deepEqual(await one("SELECT job_id,start_at,end_at FROM job_time_intervals WHERE id='attendance-home-home-pilot-shift'"),{job_id:null,start_at:homeStart,end_at:newEnd});
   assert.equal((await one("SELECT end_at FROM attendance_shifts WHERE id='home-pilot-shift'")).end_at,newEnd);
   assert.deepEqual(errors,[]);
   console.log('PASS 360 px and manager browser with real isolated D1: optional correction prompt, approval preview, actual job and trip split, no client billing link.');
  }finally{await Promise.all(contexts.map(c=>c.close()));await browser.close();await new Promise(r=>server.close(r));}
 }
}finally{await mf.dispose();}
