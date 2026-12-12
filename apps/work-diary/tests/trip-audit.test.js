import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,request} from './fixtures.mjs';
import {handleAttendance} from '../worker/attendance.js';
const hour=3600000;
function setup(travel=false){
 const env=environment(),db=env.sqlite,now=Date.now(),base=Math.floor(now/86400000)*86400000-86400000;
 const manager={user_id:'manager',role:'owner'},worker={user_id:'tech',role:'worker'};
 for(const m of [manager,worker])db.prepare('INSERT INTO members(user_id,email,name,role,created_at) VALUES(?,?,?,?,?)').run(m.user_id,m.user_id+'@example.test',m.user_id,m.role,now);
 db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by) VALUES('job','Test','','','tech','tech','[]','','planned','confirmed','garden',?,?,'manager','manager')").run(now,now);
 db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,version,created_at,updated_at) VALUES('s','tech','tech',?,?,'manual','manual',1,?,?)").run(base+8*hour,null,now,now);
 const interval=db.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES(?,'job','tech','tech',?,?,?,'s','tech',?,'tech',?)");
 interval.run('w','work',base+8*hour,travel?base+18.5*hour:null,now,now);
 if(travel)db.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES('attendance-home-s',NULL,'tech','tech','other',?,?,'s','tech',?,'tech',?)").run(base+18.5*hour,base+19*hour,now,now);
 db.prepare("UPDATE attendance_shifts SET end_at=?,end_mutation_id='end' WHERE id='s'").run(base+19*hour);
 const helpers={fail:(status,msg)=>{throw Object.assign(Error(msg),{status})},one:(d,q,...a)=>d.prepare(q).bind(...a).first(),json:x=>x,body:r=>r.json(),validId:v=>v,cleanText:v=>v};
 const call=(path='',body)=>handleAttendance(request('/api/attendance/corrections'+path,null,body?'POST':'GET',body),env,path?manager:worker,helpers,{});
 const propose=homeMinutes=>call('',{id:'fix',shiftId:'s',version:1,startAt:base+8*hour,endAt:base+17*hour,...(homeMinutes?{homeTripMinutes:homeMinutes}:{}),reason:'Oprava'});
 const rows=()=>db.prepare('SELECT kind,start_at,end_at FROM job_time_intervals ORDER BY start_at').all().map(r=>[r.kind,(r.start_at-base)/hour,(r.end_at-base)/hour]);
 return {call,propose,rows,db,base};
}
for(const travel of [true,false])test('Oprava odchodu '+(travel?'přesune existující cestu':'doplní cestu'),async()=>{
 const {propose,call,rows,db}=setup(travel);
 await propose(30);assert.equal((await propose(30)).replayed,true);
 const preview=await call('/fix/preview');
 assert.equal(preview.changes.length,2);
 await assert.rejects(call('/fix/review',{decision:'approve',adjustActivities:true,repairToken:'stale'}),{status:409});
 assert.equal(rows().at(-1)[2],19);
 await call('/fix/review',{decision:'approve',adjustActivities:true,repairToken:preview.token});
 assert.deepEqual(rows(),[['work',8,16.5],['other',16.5,17]]);
 assert.equal(db.prepare("SELECT job_id FROM job_time_intervals WHERE id='attendance-home-s'").get().job_id,null);
 assert.equal(db.prepare("SELECT status FROM attendance_corrections WHERE id='fix'").get().status,'approved');
});
test('Neplatné trvání a nulová cesta',async()=>{
 const {propose,call,rows}=setup();
 for(const n of [-1,0.5,540,601])await assert.rejects(propose(n),{status:400});
 await propose(0);
 const preview=await call('/fix/preview');
 await call('/fix/review',{decision:'approve',adjustActivities:true,repairToken:preview.token});
 assert.deepEqual(rows(),[['work',8,17]]);
});
test('Opakované posuny cesty zachovají hranici práce v obou směrech',async()=>{
 const {call,rows,db,base}=setup();
 for(const [id,end,minutes] of [['one',17,30],['two',18,30],['three',17,30],['four',17.25,10]]){
  const {version}=db.prepare("SELECT version FROM attendance_shifts WHERE id='s'").get();
  await call('',{id,shiftId:'s',version,startAt:base+8*hour,endAt:base+end*hour,homeTripMinutes:minutes,reason:'Oprava'});
  const preview=await call('/'+id+'/preview');
  const boundary=base+end*hour-minutes*60000;
  assert.equal(preview.changes.find(x=>x.kind==='work').after.endAt,boundary);
  await call('/'+id+'/review',{decision:'approve',adjustActivities:true,repairToken:preview.token});
  assert.deepEqual(rows(),[['work',8,end-minutes/60],['other',end-minutes/60,end]]);
 }
});
for(const [a,b,secondEnd=18] of [[30,0,16.5],[30,0],[0,30],[0,0],[30,30]])test('Změna cesty domů '+a+' → '+b+' min, odchod '+secondEnd,async()=>{
 const {call,rows,db,base}=setup();
 for(const [id,end,minutes,existing] of [['a',17,a,false],['b',secondEnd,b,a>0],['c',17,15,b>0]]){
  const {version}=db.prepare("SELECT version FROM attendance_shifts WHERE id='s'").get();
  const old=rows();
  await call('',{id,shiftId:'s',version,startAt:base+8*hour,endAt:base+end*hour,...(existing||minutes?{homeTripMinutes:minutes}:{}),reason:'Oprava'});
  const preview=await call('/'+id+'/preview');
  assert.deepEqual(rows(),old);
  if(existing&&!minutes)assert.equal(preview.changes.find(r=>r.kind==='homeTrip').after,null);
  await call('/'+id+'/review',{decision:'approve',adjustActivities:true,repairToken:preview.token});
  const stop=end-minutes/60;
  assert.deepEqual(rows(),[['work',8,stop],...(minutes?[['other',stop,end]]:[])]);
 }
 db.close();
});
test('Ruční ukončení práce se při prodloužení směny neposune',async()=>{
 const {call,rows,db,base}=setup();
 db.exec("DELETE FROM job_time_events WHERE interval_id='w'");
 await call('',{id:'later',shiftId:'s',version:1,startAt:base+8*hour,endAt:base+20*hour,reason:'Oprava'});
 assert.deepEqual((await call('/later/preview')).changes,[]);
 db.close();
});
