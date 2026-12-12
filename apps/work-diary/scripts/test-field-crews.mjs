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
 for(const [id,title,workers,start] of [['one','Synthetic shared',[a,b,c,reader],'08:00'],['two','Synthetic solo',[a],'15:00'],['three','Synthetic early',[absent],'11:00']]){
  await call(owner,'/api/jobs/'+id,'PUT',{version:0,title,jobType:'installation',assignedTo:workers[0].id,assignedTos:workers.map(p=>p.id),status:'planned',dueDate:day,plannedStart:start,estimatedMinutes:60});
 }
 for(const p of [a,c]){
  await db.prepare('INSERT INTO vehicles(id,name,plate,updated_by,created_at,updated_at,version) VALUES(?,?,?,?,?,?,1)').bind(p.id+'-van',p.id+' dodávka',p.id===a.id?'TEST-A':'TEST-B',owner.id,Date.now(),Date.now()).run();
  await db.prepare('INSERT INTO vehicle_drivers(user_id,enabled,vehicle_id,version,updated_at,updated_by) VALUES(?,1,?,1,?,?)').bind(p.id,p.id+'-van',Date.now(),owner.id).run();
 }
 const punch=(p,kind,data,status)=>call(p,'/api/attendance/punch','POST',{mutationId:crypto.randomUUID(),kind,at:Date.now(),gpsStatus:'disabled',fieldShift:true,...data},status);
 const read=p=>call(p,'/api/field-crews');
 const post=(p,x,status)=>call(p,'/api/field-crews','POST',x,status);
 const command=(s,jobId,action,data={})=>({operationId:crypto.randomUUID(),day,jobId,version:s.jobs.find(j=>j.id===jobId)?.version||0,planVersion:s.jobs.find(j=>j.id===jobId)?.planVersion||0,action,...data});
 await punch(a,'arrival');const startA=(await read(a)).shift.startAt;
 const ready=await read(a);assert.equal(ready.jobs.find(j=>j.id==='one').team,true);assert.equal(ready.jobs.find(j=>j.id==='two').team,false);
 const outbound=command(ready,'one','depart',{useVehicle:true,shared:true});
 let A=await post(a,outbound),crewA=A.jobs[0].mine.id;
 await post(a,outbound);assert.equal((await one("SELECT COUNT(*) n FROM job_time_intervals WHERE user_id=?",a.id)).n,1);
 let B=await read(b);assert.equal(B.shift,null);assert.equal(B.jobs[0].options[0].id,crewA);
 await post(b,command(B,'one','join',{crewId:crewA}),409);
 await punch(b,'arrival');B=await read(b);const startB=B.shift.startAt;assert.ok(startB>startA);
 B=await post(b,command(B,'one','join',{crewId:crewA}));assert.equal(B.jobs[0].mine.phase,'travel');
 await punch(c,'arrival');let C=await post(c,command(await read(c),'one','depart',{useVehicle:true}));const crewB=C.jobs[0].mine.id;assert.notEqual(crewB,crewA);
 await post(reader,command(await read(reader),'one','arrive',{crewId:crewA}),403);
 await post(absent,command(await read(absent),'one','arrive',{crewId:crewA}),404);
 const oldB=command(await read(b),'one','arrive',{crewId:crewA});
 const currentJob=await one('SELECT version FROM jobs WHERE id=?','one');
 await call(owner,'/api/jobs/one/departure','POST',{version:currentJob.version,arrivalDate:day,arrivalTime:'23:55'},409);
 const teamTime=await call(owner,'/api/jobs/one/time');
 await call(owner,'/api/jobs/one/time/actions','POST',{operationId:crypto.randomUUID(),action:'work',at:Date.now(),workers:[{userId:c.id,version:teamTime.states.find(s=>s.userId===c.id).version}]},409);
 const tomorrow=new Date(Date.parse(day+'T12:00Z')+86400000).toISOString().slice(0,10);
 const yesterday=new Date(Date.parse(day+'T12:00Z')-86400000).toISOString().slice(0,10);
 const planned=[a,b,c,reader].map((p,i)=>({userId:p.id,date:day,start:'0'+(i+6)+':00',end:'0'+(i+6)+':30'}));
 await call(owner,'/api/jobs/one/visits','PUT',{version:currentJob.version,visits:[...planned,{userId:a.id,date:yesterday,start:'08:00',end:'09:00'},{userId:a.id,date:tomorrow,start:'09:00',end:'10:00'}]});
 await post(b,oldB,409);
 assert.equal((await read(b)).jobs[0].mine.id,crewA);assert.equal((await read(c)).jobs[0].mine.id,crewB);
 assert.equal((await read(b)).myTime.active.kind,'travel');
 B=await read(b);
 const arrival=command(B,'one','arrive',{crewId:crewA});
 B=await post(b,arrival);await post(b,arrival);assert.equal(B.jobs[0].mine.phase,'onsite');
 A=await read(a);C=await read(c);assert.equal(A.myTime.active.kind,'work');assert.equal(C.myTime.active.kind,'travel');assert.equal(A.shift.startAt,startA);assert.equal(B.shift.startAt,startB);
 assert.equal((await one("SELECT COUNT(*) n FROM attendance_shifts WHERE user_id IN (?,?)",absent.id,reader.id)).n,0);
 const punchA={shiftId:A.shift.id,version:A.shift.version};
 await punch(a,'departure',punchA,409);
 const workSince=A.myTime.active.startAt;
 A=await post(a,command(A,'one','material',{crewId:crewA}));
 assert.equal(A.jobs[0].mine.material,true);assert.equal((await read(b)).jobs[0].mine.material,false);assert.equal(A.myTime.active.startAt,workSince);
 A=await post(a,command(A,'one','return',{crewId:crewA}));
 assert.equal(A.jobs[0].mine.material,false);assert.equal(A.myTime.active.startAt,workSince);
 assert.equal((await one("SELECT COUNT(*) n FROM job_time_intervals WHERE kind='break'")).n,0);
 const finish=async (p,status)=>{
  const j=await one('SELECT version FROM jobs WHERE id=?','one');
  return call(p,'/api/jobs/one/closeout','POST',{operationId:crypto.randomUUID(),version:j.version,outcome:'continue',work:'Synthetic work',photoIds:[],crewIds:p===a?[a.id,b.id]:[c.id]},status);
 };
 await finish(a,409);
 A=await post(a,command(A,'one','leave',{crewId:crewA,scope:'crew'}));
 assert.equal((await read(b)).myTime.active,null);assert.equal(A.remaining,1);assert.equal((await read(c)).myTime.active.kind,'travel');
 B=await read(b);assert.equal(B.remaining,0);await punch(b,'departure',{shiftId:B.shift.id,version:B.shift.version});assert.equal((await read(a)).shift.id,A.shift.id);
 C=await read(c);C=await post(c,command(C,'one','arrive',{crewId:crewB}));await finish(c,200);assert.notEqual((await one('SELECT status FROM jobs WHERE id=?','one')).status,'done');assert.ok(JSON.parse((await one('SELECT visits FROM jobs WHERE id=?','one')).visits).some(v=>v.date===tomorrow));
 C=await read(c);assert.equal(C.remaining,0);assert.equal(C.myTime.active,null);assert.ok(C.shift);await punch(c,'departure',{shiftId:C.shift.id,version:C.shift.version});
 A=await read(a);await post(a,command(A,'two','depart',{useVehicle:true,shared:true}),409);A=await post(a,command(A,'two','depart',{useVehicle:true,shared:false}));A=await post(a,command(A,'two','arrive',{crewId:A.jobs.find(j=>j.id==='two').mine.id}));assert.equal(A.myTime.active.kind,'work');
 await punch(absent,'arrival');const D=await read(absent);await punch(absent,'departure',{shiftId:D.shift.id,version:D.shift.version,fieldReason:'Synthetic early exit'});assert.equal((await one("SELECT COUNT(*) n FROM attendance_review_events WHERE actor_id=? AND decision='early_departure'",absent.id)).n,1);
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
   const desktop=await phone(absent,1280);assert.equal(await desktop.locator('[data-field-shift]').count(),0);
   const section=id=>desktop.locator(`.sidebar>.nav [data-page="${id}"]`).first();
   for(const id of ["jobs","attendance"])await section(id).evaluate(el=>el.click(),undefined,{timeout:4000});
   for(const [move,id] of [["goBack","jobs"],["goForward","attendance"]]){
    await desktop[move]();
    await desktop.locator(`.sidebar>.nav [data-page="${id}"][aria-current="page"]`).waitFor({state:"attached",timeout:4000});
   }
   const admin=await phone(owner);assert.equal(await admin.locator('[data-field-shift]').count(),0);
   await admin.getByRole('button',{name:'Moje směna',exact:true}).click();
   await admin.locator('[data-field-shift]').getByText('Mimo práci',{exact:true}).waitFor();
   await admin.getByRole('button',{name:'Současný přehled',exact:true}).click();assert.equal(await admin.locator('[data-field-shift]').count(),0);
   await admin.getByRole('button',{name:'Zakázky Přehled a plánování práce'}).click();
   await admin.locator('#jobs-new').click();
   const form=admin.locator('#job-edit-form');await form.waitFor();
   await form.locator('[data-wizard-mode]').click();
   assert.equal(await form.locator('[data-team-assignees]').isVisible(),false);
   const main=form.locator('#job-assigned');
   await main.selectOption(a.id);
   await form.getByLabel('Tým',{exact:true}).check();
   assert.equal(await form.locator('[data-team-assignees]').isVisible(),true);
   assert.ok(await main.evaluate(el=>!el.validity.valid));
   await form.locator('[name=extraAssignee][value="'+b.id+'"]').check();
   assert.ok(await main.evaluate(el=>el.validity.valid));
   await form.getByLabel('Jednotlivec',{exact:true}).check();
   assert.equal(await form.locator('[data-team-assignees]').isVisible(),false);
   assert.equal(await form.locator('[data-solo-assignment-note]').isVisible(),true);
   await form.getByLabel('Tým',{exact:true}).check();
   assert.equal(await form.locator('[name=extraAssignee][value="'+b.id+'"]').isChecked(),true);
   assert.ok(await main.evaluate(el=>el.validity.valid));
   const ro=await phone(reader);await ro.locator('[data-field-shift]').getByText('Mimo práci',{exact:true}).waitFor();assert.equal(await ro.locator('[data-field-shift] [data-shift-action]:not([data-shift-action=open])').count(),0);
   await db.prepare('INSERT INTO vehicle_drivers(user_id,enabled,vehicle_id,version,updated_at,updated_by) VALUES(?,1,NULL,1,?,?)').bind(absent.id,Date.now(),owner.id).run();
   const p=await phone(absent,360),panel=p.locator('[data-field-shift]');
   let punches=0;
   p.on('request',req=>{if(req.url().endsWith('/api/attendance/punch'))punches++;});
   await panel.getByRole('button',{name:'Začít směnu',exact:true}).click();
   const driver=p.locator('.attendance-driver-dialog');
   await driver.getByRole('button',{name:'Zpět',exact:true}).click();
   await driver.waitFor({state:'hidden'});
   await panel.locator('[data-shift-saving]').waitFor({state:'detached'});
   const retryAt=await p.evaluate(()=>Date.now());
   const arrival=p.waitForRequest(r=>r.url().endsWith('/api/attendance/punch'));
   await panel.getByRole('button',{name:'Začít směnu',exact:true}).click();
   await driver.locator('select[name=driving]').selectOption('no');
   assert.ok(await panel.locator('[data-shift-saving]').isVisible());
   await driver.getByRole('button',{name:'Potvrdit a zapsat příchod'}).click();
   await panel.getByRole('button',{name:'Zapsat výjezd na zakázku',exact:true}).waitFor({timeout:8000});
   assert.equal(await driver.count(),0);
   assert.equal(punches,1);
   assert.ok((await arrival).postDataJSON().at>=retryAt);
   await panel.getByRole('button',{name:'Zapsat výjezd na zakázku',exact:true}).click();await p.getByRole('dialog',{name:'Vyrazit na zakázku'}).getByRole('button',{name:'Zapsat výjezd',exact:true}).click();
   await panel.getByText('Zapíše se příjezd a začne se počítat práce na zakázce.',{exact:true}).waitFor();await panel.getByRole('button',{name:'Jsem na místě, začít práci',exact:true}).click();
   await panel.getByRole('button',{name:'Odjet pro materiál',exact:true}).waitFor();
   assert.equal((await read(absent)).myTime.active.kind,'work');
   await panel.getByRole('button',{name:'Odjet pro materiál',exact:true}).click();
   await panel.getByRole('button',{name:'Vrátit se k práci na místě',exact:true}).click();
   await panel.getByRole('button',{name:'Otevřít výkaz k dokončení návštěvy',exact:true}).waitFor();assert.equal(await panel.getByRole('button',{name:'Ukončit směnu',exact:true}).count(),0);
   assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
   await panel.getByRole('button',{name:'Otevřít výkaz k dokončení návštěvy',exact:true}).click();
   await p.getByRole('heading',{name:'Ukončit dnešní práci',exact:true}).waitFor();
   assert.equal((await read(absent)).myTime.active.kind,'work');
   assert.notEqual((await one('SELECT status FROM jobs WHERE id=?','three')).status,'done');

   assert.deepEqual(errors,[]);
   console.log('PASS actual app in Chromium: 360 px solo lifecycle, reader no mutation controls, manager toggles both views, role-aware job entry and team validation, desktop layout unchanged.');
  }finally{await Promise.all(contexts.map(c=>c.close()));await browser.close();await new Promise(r=>server.close(r));}
 }
 console.log('PASS actual Worker/D1: isolated shifts, solo, two crews, passenger arrival + retry, scoped material travel, last report, own departure, early-departure audit, reader and assignment restrictions.');
}finally{await mf.dispose();}
