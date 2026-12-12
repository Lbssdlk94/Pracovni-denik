// From apps/work-diary run node scripts/build.mjs then node scripts/test-company-month.mjs.
// Historical shifts use approved corrections. Job terms are in November 2026.
// Inventory events and review timestamps use the actual server clock.
// The in-memory Worker cannot send mail, contact providers or access remote bindings.
import {attendanceInstant as at} from '../web/attendance-model.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
async function setup(){
const script='const fetch=async()=>new Response("Offline",{status:503});\n'+readFileSync('dist/server/index.js','utf8');
const installation='inst-field-crews-test';
const people={
 admin:{id:'sim-lucie',role:'admin'},administrator:{id:'sim-karel',role:'administrator'},owner:{id:'field-owner',role:'owner'},a:{id:'field-driver-a',role:'worker'},b:{id:'field-passenger',role:'worker'},
 c:{id:'field-driver-b',role:'worker'},absent:{id:'field-absent',role:'worker'},reader:{id:'field-reader',role:'reader'}
};
for(const p of Object.values(people))p.email=p.id+'@example.invalid';
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
const mf=new Miniflare({cf:false,modules:true,script,compatibilityDate:'2026-08-06',outboundService:()=>new Response('Synthetic test: network blocked',{status:503}),d1Databases:{DB:'field-test'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:people.owner.email,INSTALLATION_ID:installation}});
const db=await mf.getD1Database('DB');
const one=(sql,...p)=>db.prepare(sql).bind(...p).first();
const log=[];async function call(actor,path,method='GET',body,status=200){
 const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{'oai-authenticated-user-id':actor.id,'oai-authenticated-user-email':actor.email,'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const raw=await r.text();log.push([actor.id,method,path,r.status]);assert.equal(r.status,status,`${actor.id} ${method} ${path}: ${raw}`);return JSON.parse(raw);
}
const {owner,a,b,c,absent,reader}=people;
try{
 for(const entry of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+entry.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 await call(owner,'/api/me');
 for(const p of [people.administrator,people.admin,a,b,c,absent,reader]){await call(owner,'/api/invitations','POST',{email:p.email,role:p.role});await call(p,'/api/me');}
 const feature={emailNotifications:false,googleDrive:false,drivePhotos:false,jobTravel:true,location:false};await db.prepare("INSERT INTO settings VALUES ('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(feature)).run();

 return {...people,db,one,call,day,mf,log};
 }catch(e){await mf.dispose();throw e}
}

const month='2026-11',ctl='/api/attendance/month-control?month='+month, corr='/api/attendance/corrections', date=n=>month+'-'+String(n).padStart(2,'0'), when=(n,t)=>at(date(n)+'T'+t), uid=()=>crypto.randomUUID();
const closePayload=(reason='')=>({action:'close',version:0,operationId:uid(),reason});
const finalCorrection={id:'nov-locked-request',shiftId:'nov-2-0',version:1,startAt:when(2,'07:00'),endAt:when(2,'15:15'),reason:'Pozdní podání'};
async function close({call,admin,a}){
 const r=await call(admin,ctl);
 console.log('PRE CLOSE',r.issues);
 assert.equal(r.issues.filter(i=>i.severity==='blocking').length,0);
 assert(r.issues.some(i=>i.kind==='long_shift'&&i.durationMinutes===780));
 await call(a,ctl,'POST',closePayload(),403);
 await call(admin,ctl,'POST',closePayload(),400);
 const payload=closePayload('Ověřený delší výjezd 12. listopadu');
 const lock=await call(admin,ctl,'POST',payload);
 assert.equal(lock.closure.state,'closed');
 assert.equal(lock.history.length,1);
 assert.equal((await call(admin,ctl,'POST',payload)).replayed,true);
 assert.equal((await call(a,corr,'POST',finalCorrection,409)).code,'attendance_month_locked');
 await call(admin,'/api/team-office/nov-volno/action','POST',{operationId:uid(),version:2,action:'revoke',reason:'Otestovat uzávěrku'},409);
 const own=await call(a,ctl);assert.equal(own.closure.state,'closed');assert.equal(own.history,undefined);
 assert.equal((await call(admin,ctl)).history.length,1);
 console.log('PASS November: closed once, duplicate close replayed, blocked correction and revoking leave, no worker access to history.');
 return lock;
}
async function attendanceMonth(ctx,{close:doClose=true}={}){
 const {a,b,c,absent,owner,admin,call,log}=ctx, startLog=log.length;
 const workers=[a,b,c,absent];
 for(const name of ['radek','dana']){
  const p={id:'sim-'+name,email:'sim-'+name+'@example.invalid',role:'worker'};
  await call(owner,'/api/invitations','POST',{email:p.email,role:p.role});await call(p,'/api/me'); workers.push(p);
 }
 const leave=async(w,id,type,first,last,reason)=>{
  const body={id,kind:'leave',operationId:uid(),type,startAt:when(first,'00:00'),endAt:when(last+1,'00:00'),reason};
  let r;
  try {r=await call(w,'/api/team-office','POST',body)}
  catch(e){if(type!=='sick'||e.actual!==400||!e.message.includes('druh nepřítomnosti'))throw e;
   console.log('WARN sick not supported. Using other with reason.');body.type='other';body.operationId=uid();r=await call(w,'/api/team-office','POST',body)}
  const result=await call(admin,'/api/team-office/'+id+'/action','POST',{operationId:uid(),version:r.record.version,action:'approve',acknowledgeConflicts:true});
  assert.equal(result.record.status,'approved');return body.type;
 };
 await leave(absent,'nov-volno','holiday',4,6,'Volno');
 const sickType=await leave(workers[5],'nov-nemoc','sick',25,26,'Nemoc');
 const recorded=(await call(admin,'/api/team-office/availability?from=2026-11-01&to=2026-11-30')).absences;
 assert.equal(recorded.filter(v=>v.id.startsWith('nov-')&&v.status==='approved').length,2);
 const totals=workers.map(()=>0),days=workers.map(()=>0),jobIds=[];let overtime=0,late=0,shifts=0,intervals=0;
 const schedule=[2,3,4,5,6,9,10,11,12,13,16,18,19,20,23,24,25,26,27,30];
 for(const n of schedule){
  const monday=[2,9,16,23,30].includes(n);
  if(monday)for(const t of [0,1]){
    const team=workers.slice(3*t,3*t+3).map(w=>w.id),id='nov-team-'+n+'-'+t;
    await call(admin,'/api/jobs/'+id,'PUT',{title:(t?'Servis čerpadel ':'Zazimování rozvodů ')+n,version:0,status:'planned',assignedTo:team[0],assignedTos:team,jobType:'service',dueDate:date(n),plannedStart:'07:00',estimatedMinutes:300});
    jobIds.push(id);
  }
  for(const [i,w] of workers.entries()){
   if((i===3&&n>=4&&n<=6)||(i===5&&n>=25&&n<=26))continue;
   const shiftId='nov-'+n+'-'+i,id='request-'+shiftId;
   const plus=(i===1&&n===12)?300:(i===0&&n===5||i===4&&n===19)?120:0,delay=i===2&&n===13?15:0;
   const from=when(n,'07:00')+delay*60000,to=when(n,'15:00')+plus*60000;
   await call(w,corr,'POST',{id,shiftId,version:0,startAt:from,endAt:to,reason:'Doplnění listopadové směny'});
   if(n===30&&i===5){
    const held=await call(admin,ctl,'POST',closePayload('Kontrola před uzávěrkou'),409);
    assert.equal(held.code,'attendance_month_unresolved');
    assert(held.issues.some(x=>x.kind==='pending_correction'&&x.correctionId===id));
    console.log('PASS pending correction blocks closing.');
   }
   await call(admin,corr+'/'+id+'/review','POST',{decision:'approve'});
   totals[i]+=480+plus-delay;days[i]++;overtime+=plus;late+=delay;shifts++;
   if(monday){
    const path='/api/jobs/nov-team-'+n+'-'+Math.floor(i/3)+'/time',operationId=uid();
    await call(w,path+'/proposals','POST',{operationId,intervalId:'interval-'+shiftId,userId:w.id,version:0,kind:'work',startAt:from,endAt:when(n,'12:00'),reason:'Montáž dle výjezdu'});
    await call(admin,path+'/reviews/'+operationId,'POST',{operationId:uid(),decision:'approve'});intervals++;
   }
  }
  if(monday)console.log('Monday',n,shifts,intervals);
 }
 const all=await call(admin,'/api/attendance?month='+month+'&userId=all');
 const rows=workers.map((w,i)=>{
  const row=all.summary.find(s=>s.userId===w.id);assert.equal(row.durationMs,totals[i]*60000);assert.equal(row.closedShifts,days[i]);assert.equal(row.openShifts,0);
  return [w.id,row.closedShifts,row.durationMs/3600000];
 });
 const sum=rows.reduce((s,r)=>s+r[2],0);
 assert.equal(sum,928.75);assert.equal(shifts,115);assert.equal(overtime,540);assert.equal(late,15);
 assert.equal(all.shifts.filter(s=>s.id.startsWith('nov-')).length,115);
 let worked=0;
 for(const id of jobIds){
  const {intervals:ints}=await call(admin,'/api/jobs/'+id+'/time');assert.equal(ints.length,3);
  assert(ints.every(i=>i.approval==='approved'&&i.kind==='work'&&i.endAt-i.startAt===18000000));
  worked+=ints.reduce((s,i)=>s+(i.endAt-i.startAt)/3600000,0);
 }
 assert.equal(worked,150);
 const result={rows,shifts,sum,overtime,late,jobCount:jobIds.length,intervals,worked,sickType,calls:log.length-startLog};
 console.log('PASS November totals',JSON.stringify(result));
 if(doClose)await close(ctx);
 return result;
}

const op=()=>crypto.randomUUID();
async function weeklyJobs({a,b,c,admin,call,log}){
 const start=log.length;
 const jobs=[
 ['03','Březnice – oprava hlavního řadu',100,10,60,6,43.5,4],
 ['10','Blatná – výměna rozdělovače',50,8,35,6,32,5],
 ['18','Rožmitál – oprava přípojky',60,8,55,7,60,6],
 ['24','Příbram – rozšíření závlahy',40,4,50,5,45,5]
 ];
 const sku=['mc_i_novpipe','mc_i_novvalve'],hub='novhub',van='novvan',stock='/api/stock';
 const lines=(p,v)=>sku.map((itemId,i)=>({itemId,quantity:i?v:p}));
 const balances=async()=>{const r=await call(admin,stock);return [hub,van].flatMap(w=>sku.map(id=>r.items.find(x=>x.warehouseId===w&&x.itemId===id)?.quantity??0))};
 const movement=async(kind,p,v,params)=>{const body={kind,items:lines(p,v),operationId:op(),...params};await call(admin,stock+'/movements','POST',body);await call(admin,stock+'/movements','POST',body)};
 for(const [id,name,code,unit,priceMinor,purchasePriceMinor] of [[sku[0],'Potrubí 32 mm','NOV-PE32','m',2500,1200],[sku[1],'Ventil 32 mm','NOV-V32','ks',32000,17000]]){
  await call(admin,'/api/materials/catalog/items/'+id,'PUT',{name,categoryId:'mc_i_material-category-pipes',sku:code,unit,priceMinor,purchasePriceMinor,currency:'CZK',active:true,company:'irrigation',version:0});
 }
 await call(admin,'/api/vehicles/novcar','PUT',{name:'Dodávka listopad',plate:'1TS 0088',odometer:38100,leadDays:30,operationId:op(),version:0});
 await call(admin,'/api/vehicles/drivers/'+a.id,'PUT',{enabled:true,vehicleId:'novcar',version:0,operationId:op()});
 for(const [id,name,kind,vehicleId] of [[hub,'Centrála listopad','central',null],[van,'Dodávka listopad','vehicle','novcar']]){
  await call(admin,stock+'/warehouses/'+id,'PUT',{name,kind,vehicleId,company:'irrigation',active:true,version:0,operationId:op()});
 }
 const conv='/api/dispatch/conversations', room=conv+'/novdispatch',msgs=room+'/messages';
 await call(admin,conv,'POST',{id:'novdispatch',title:'Výjezdy listopad',memberIds:[a.id,b.id]});
 await call(c,msgs,'GET',undefined,404);
 let hp=0,hv=0,vp=0,vv=0,summary=[];
 for(const [day,title,rp,rv,tp,tv,up,uv] of jobs){
  const jobId='novstock'+day,path='/api/jobs/'+jobId,forms=path+'/forms',docId='novdoc'+day,docPath=forms+'/'+docId;
  const job=async()=>(await call(a,path)).job;
  const dueDate='2026-11-'+day;
  await call(admin,path,'PUT',{version:0,title,jobType:'installation',assignedTo:a.id,assignedTos:[a.id,b.id],status:'planned',dueDate,plannedStart:'08:00',estimatedMinutes:180});
  await movement('receipt',rp,rv,{targetId:hub});hp+=rp;hv+=rv;
  assert.deepEqual(await balances(),[hp,hv,vp,vv]);
  const requestId='novreq'+day;
  await call(a,stock+'/requests/'+requestId,'POST',{warehouseId:van,itemId:sku[0],quantity:tp,note:title,operationId:op()});
  await movement('transfer',tp,tv,{sourceId:hub,targetId:van});hp-=tp;hv-=tv;vp+=tp;vv+=tv;
  await call(admin,stock+'/requests/'+requestId,'POST',{resolve:true,warehouseId:van,version:1,operationId:op()});
  assert.deepEqual(await balances(),[hp,hv,vp,vv]);
  const msgID='novmsg'+day;
  await call(admin,msgs,'POST',{id:msgID,text:'Výjezd '+day+'. 11. platí, materiál je v autě.',jobId,jobDecision:'confirmed'});
  for(const u of [a,b]){
   await call(u,room+'/read','POST',{messageIds:[msgID]});
   await call(u,msgs+'/'+msgID+'/acknowledge','POST',{});
  }
  const msg=(await call(admin,msgs)).messages.find(x=>x.id===msgID);
  assert.equal(msg.acknowledgements.filter(x=>x.acknowledgedAt).length,2);
  let d=(await call(a,forms,'POST',{id:docId,templateId:'working',documentSystem:2,operationId:op()})).documents.find(x=>x.id===docId);
  const put=async(u,change)=>{const value={version:d.version,sourceVersion:d.sourceVersion,operationId:op(),answers:d.answers,submit:false,...change};const result=await call(u,docPath,'PUT',value);if(value.submit)await call(u,docPath,'PUT',value);d=result.document};
  const submit=async p=>put(a,{answers:{...d.answers,work:title,materials:lines(p,uv).map(x=>({...x,itemVersion:1,warehouseId:van}))},submit:true});
  if(day==='18'){
   await submit(up-5);
   assert.deepEqual(await balances(),[hp,hv,vp-up+5,vv-uv]);
   await put(admin,{documentAction:'return',reviewReason:'Doplň posledních 5 m potrubí.'});
  }
  await submit(up);assert.equal(d.reviewState,'submitted');
  await put(admin,{documentAction:'approve'});assert.equal(d.reviewState,'approved');
  vp-=up;vv-=uv;
  assert.deepEqual(await balances(),[hp,hv,vp,vv]);
  const entries=(await call(admin,stock)).movements.filter(x=>x.job_id===jobId);
  assert.deepEqual(sku.map(id=>entries.filter(x=>x.item_id===id).reduce((s,x)=>s+x.quantity,0)),[-up,-uv]);
  const report={version:(await job()).version,operationId:op(),outcome:'finished',work:title,photoIds:[]};
  await call(a,path+'/closeout','POST',report);
  await call(admin,path+'/closeout','PATCH',{id:report.operationId,operationId:op(),state:'approved',version:1});
  await call(admin,path+'/status','PATCH',{version:(await job()).version,status:'done'});
  assert.equal((await job()).status,'done');
  const row={dueDate,title,receipt:[rp,rv],transfer:[tp,tv],used:[up,uv],central:[hp,hv],van:[vp,vv],approved:d.reviewState};
  summary.push(row);console.log('WEEK',JSON.stringify(row));
 }
 assert.deepEqual(await balances(),[50,6,19.5,4]);
 const result={summary,events:log.length-start};
 console.log('PASS month-jobs',result.events);
 return result;
}

const ctx=await setup();
try{
 await attendanceMonth(ctx,{close:false});
 await weeklyJobs(ctx);
 await close(ctx);
 assert.deepEqual((await ctx.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 console.log('MONTH PASS',ctx.log.length);
}finally{await ctx.mf.dispose()}
