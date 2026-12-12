import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
import {attendanceInstant} from '../web/attendance-model.js';
const ctx={waitUntil:p=>p.catch(()=>{})},monthPath='/api/attendance/month-control?month=2026-11',at=attendanceInstant;
async function scenario(fn){
 const real=Date.now;Date.now=()=>at('2026-12-08T12:00');const env=environment();
 const call=async(path,who=people.owner,method='GET',value)=>{const r=await api(request(path,who,method,value),env,ctx);return {http:r.status,...await r.json()};};
 const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
 try{
  ok(await call('/api/me'));for(const role of ['worker','reader','admin']){ok(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role:role==='admin'?'administrator':role}));ok(await call('/api/me',people[role]));}
  const manual=async(id,start,end,userId=people.worker.id)=>{ok(await call('/api/attendance/corrections',people.owner,'POST',{id:'correction-'+id,shiftId:id,userId,version:0,startAt:at(start),endAt:at(end),reason:'Syntetická zkouška'}));ok(await call('/api/attendance/corrections/correction-'+id+'/review',people.owner,'POST',{decision:'approve'}));};
  await fn({env,call,ok,manual});
 }finally{Date.now=real;env.sqlite.close();}
}
test('Monthly checks respect actual plans, leave, past days, configurable limits and user access',()=>scenario(async({env,call,ok,manual})=>{
 await manual('long','2026-11-03T06:00','2026-11-03T20:00');
 ok(await call('/api/jobs/planned',people.owner,'PUT',{version:0,title:'Ukázka',jobType:'installation',status:'planned',assignedTo:people.worker.id,dueDate:'2026-11-04',dueEndDate:'2026-11-08'}));
 ok(await call('/api/jobs/leave-day',people.owner,'PUT',{version:0,title:'Dovolená',status:'planned',assignedTo:people.worker.id,dueDate:'2026-11-05'}));
 const leave=await call('/api/team-office',people.worker,'POST',{id:'leave',operationId:'leave-op',kind:'leave',type:'holiday',startAt:at('2026-11-05T00:00'),endAt:at('2026-11-06T00:00')});ok(leave);
 ok(await call('/api/team-office/leave/action',people.owner,'POST',{action:'approve',operationId:'leave-approve',version:leave.record.version,acknowledgeConflicts:true}));
 let r=await call(monthPath);ok(r);assert.equal(r.issues.find(i=>i.kind==='long_shift').durationMinutes,840);assert.deepEqual(r.issues.filter(i=>i.kind==='missing_planned_day').map(i=>i.day),['2026-11-04']);
 const own=await call(monthPath,people.worker);ok(own);assert.ok(own.issues.every(i=>i.userId===people.worker.id));
 assert.equal((await call(monthPath+'&userId=all',people.worker)).http,403);
 assert.equal((await call(monthPath,people.worker,'PUT',{version:0,maxShiftMinutes:1000,checkLongShifts:true,checkMissingPlannedDays:false})).http,403);
 r=await call(monthPath,people.owner,'PUT',{version:0,maxShiftMinutes:1000,checkLongShifts:true,checkMissingPlannedDays:false});ok(r);assert.equal(r.policy.version,1);assert.equal(r.issues.length,0);
 assert.equal((await call(monthPath,people.owner,'PUT',{version:0,maxShiftMinutes:1000,checkLongShifts:true,checkMissingPlannedDays:false})).http,409);
}));
test('Closure and controlled reopen freeze historical shifts, corrections, job intervals and absence; preserve month boundary and immutable audit',()=>scenario(async({env,call,ok,manual})=>{
 await manual('overnight','2026-11-30T23:30','2026-12-01T01:00');
 const leave=await call('/api/team-office',people.worker,'POST',{id:'leave',operationId:'leave-new',kind:'leave',type:'holiday',startAt:at('2026-11-25T00:00'),endAt:at('2026-11-26T00:00')});ok(leave);
 ok(await call('/api/team-office/leave/action',people.owner,'POST',{action:'approve',operationId:'leave-ok',version:1,acknowledgeConflicts:true}));
 const close={action:'close',version:0,operationId:'close-nov',reason:''};
 assert.equal((await call(monthPath,people.worker,'POST',close)).http,403);
 assert.equal((await call('/api/attendance/month-control?month=2026-12',people.owner,'POST',close)).http,400);
 let r=await call(monthPath,people.owner,'POST',close);ok(r);assert.equal(r.closure.state,'closed');assert.equal(r.closure.version,1);assert.equal(r.history.length,1);
 r=await call(monthPath,people.owner,'POST',close);ok(r);assert.equal(r.replayed,true);assert.equal(r.history.length,1);
 const own=await call(monthPath,people.worker);ok(own);assert.equal(own.closure.state,'closed');assert.ok(!Object.hasOwn(own.closure,'reason'));assert.ok(!Object.hasOwn(own,'history'));
 const proposal={id:'closed-edit',shiftId:'overnight',version:1,startAt:at('2026-12-01T00:00'),endAt:at('2026-12-01T01:00'),reason:'Pokus o změnu uzavřeného měsíce'};
 const denied=await call('/api/attendance/corrections',people.worker,'POST',proposal);assert.equal(denied.http,409);assert.equal(denied.code,'attendance_month_locked');
 assert.throws(()=>env.sqlite.prepare("UPDATE attendance_shifts SET start_at=? WHERE id='overnight'").run(at('2026-12-01T00:00')),/attendance_month_locked/);
 assert.throws(()=>env.sqlite.prepare("DELETE FROM attendance_shifts WHERE id='overnight'").run(),/attendance_month_locked/);
 assert.throws(()=>env.sqlite.prepare("INSERT INTO job_time_intervals(id,user_id,user_name,kind,start_at,end_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES('interval',?,?, 'break',?,?,'overnight',?,?,?,?)").run(people.worker.id,'Test',at('2026-11-30T23:35'),at('2026-11-30T23:45'),people.worker.id,Date.now(),people.worker.id,Date.now()),/attendance_month_locked/);
 const blockedLeave=await call('/api/team-office/leave/action',people.owner,'POST',{action:'revoke',operationId:'leave-revoke',version:2,reason:'Test'});assert.equal(blockedLeave.http,409);
 const future=await call('/api/team-office',people.worker,'POST',{id:'future',operationId:'future-op',kind:'leave',type:'holiday',startAt:at('2026-12-10T00:00'),endAt:at('2026-12-11T00:00')});ok(future);ok(await call('/api/team-office/future/action',people.owner,'POST',{action:'approve',operationId:'future-approve',version:1,acknowledgeConflicts:true}));
 await manual('december','2026-12-01T08:00','2026-12-01T10:00');
 assert.equal((await call(monthPath,people.owner,'POST',{action:'reopen',version:1,operationId:'no-reason'})).http,400);
 r=await call(monthPath,people.owner,'POST',{action:'reopen',version:1,operationId:'reopen-nov',reason:'Doplnění záznamu'});ok(r);assert.equal(r.closure.state,'open');assert.equal(r.closure.version,2);assert.deepEqual(r.history.map(e=>e.state),['open','closed']);
 ok(await call('/api/attendance/corrections',people.worker,'POST',{...proposal,id:'open-edit'}));
}));
test('Close refuses pending correction/open shift/open time and race-time SQL guard blocks an unresolved month',()=>scenario(async({env,call,ok,manual})=>{
 await manual('shift','2026-11-03T06:00','2026-11-03T14:00');
 ok(await call('/api/attendance/corrections',people.worker,'POST',{id:'pending',shiftId:'shift',version:1,startAt:at('2026-11-03T07:00'),endAt:at('2026-11-03T14:00'),reason:'Oprava'}));
 let r=await call(monthPath);ok(r);assert.ok(r.issues.some(i=>i.kind==='pending_correction'));
 assert.equal((await call(monthPath,people.owner,'POST',{action:'close',version:0,operationId:'blocked',reason:'Nepomůže'})).code,'attendance_month_unresolved');
 assert.throws(()=>env.sqlite.prepare("INSERT INTO attendance_month_locks VALUES('2026-11',?,?,'closed',1,?,?,?,'db-guard')").run(at('2026-11-01T00:00'),at('2026-12-01T00:00'),people.owner.id,Date.now(),'Race test'),/attendance_month_unresolved/);
 ok(await call('/api/attendance/corrections/pending/review',people.owner,'POST',{decision:'reject'}));
 const insert=env.sqlite.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,created_at,updated_at) VALUES(?,?,?,?,?,'captured','captured',?,?)");
 insert.run('open',people.admin.id,'Test',at('2026-11-10T08:00'),null,Date.now(),Date.now());
 env.sqlite.prepare("INSERT INTO job_time_intervals(id,user_id,user_name,kind,start_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES('open-time',?,?, 'break',?,'open',?,?,?,?)").run(people.admin.id,'Test',at('2026-11-10T08:10'),people.admin.id,Date.now(),people.admin.id,Date.now());
 r=await call(monthPath);ok(r);assert.ok(r.issues.some(i=>i.kind==='missing_departure'));assert.ok(r.issues.some(i=>i.kind==='open_interval'));
 assert.equal((await call(monthPath,people.owner,'POST',{action:'close',version:0,operationId:'blocked-open',reason:'Nepomůže'})).code,'attendance_month_unresolved');
}));
test('Transfer fence covers newly introduced month and payment evidence tables',()=>scenario(async({env})=>{
 const db=env.sqlite,before=db.prepare("SELECT generation FROM workspace_transfer_control WHERE singleton='primary'").get().generation;
 db.prepare("INSERT INTO job_payment_actions(id,kind,actor_id,hash,created_at,valid) VALUES('a','test',?,'hash',?,1)").run(people.owner.id,Date.now());
 assert.equal(db.prepare("SELECT generation FROM workspace_transfer_control WHERE singleton='primary'").get().generation,before+1);
 db.prepare("UPDATE workspace_transfer_control SET freeze_id='fixture-frozen' WHERE singleton='primary'").run();
 assert.throws(()=>db.prepare("INSERT INTO job_payment_actions(id,kind,actor_id,hash,created_at,valid) VALUES('b','test',?,'hash',?,1)").run(people.owner.id,Date.now()),/workspace_transfer_frozen/);
 assert.throws(()=>db.prepare("INSERT INTO attendance_month_locks VALUES('2026-11',?,?,'closed',1,?,?,?,'frozen-close')").run(at('2026-11-01T00:00'),at('2026-12-01T00:00'),people.owner.id,Date.now(),'Fixture'),/workspace_transfer_frozen/);
 assert.equal(db.prepare('SELECT count(*) n FROM attendance_month_events').get().n,0);
}));
test('Missing plans require approved leave covering every slot, including terms, daily rows and visits',()=>scenario(async({call,ok})=>{
 const userId=people.worker.id,date=n=>'2026-11-'+n;
 const job=async(id,n,more={})=>ok(await call('/api/jobs/'+id,people.owner,'PUT',{title:id,version:0,jobType:'installation',assignedTo:userId,status:'planned',dueDate:date(n),...more}));
 const leave=async(n,start,end)=>{
  const id='day-'+n+'-'+start.replace(':','');
  ok(await call('/api/team-office',people.worker,'POST',{id,operationId:id+'-new',kind:'leave',type:'holiday',startAt:at(date(n)+'T'+start),endAt:at(date(n)+'T'+end)}));
  ok(await call('/api/team-office/'+id+'/action',people.owner,'POST',{operationId:id+'-approved',version:1,action:'approve',acknowledgeConflicts:true}));
 };
 const missing=async(who=people.owner)=>{const r=await call(monthPath,who);ok(r);return r.issues.filter(i=>i.kind==='missing_planned_day').map(i=>i.day);};
 await job('afternoon',10,{plannedStart:'14:00',estimatedMinutes:90});
 await job('unspecified',11);
 await job('repeat',12);
 ok(await call('/api/jobs/repeat/visits',people.owner,'PUT',{version:1,visits:[{date:date(12),userId,start:'08:00',end:'09:00'},{date:date(12),userId,start:'13:00',end:'14:00'}]}));
 await job('daily',13,{dailySchedule:[{date:date(13),userId,startTime:'08:00',endTime:'10:00'}]});
 await job('terms',14,{terms:[{date:date(14),start:'08:00',end:'10:00',people:[userId]}]});
 for(const n of [10,11,12,13,14])await leave(n,'08:00','09:00');
 assert.deepEqual(await missing(),[10,11,12,13,14].map(date));
 await leave(10,'14:00','15:29');
 await leave(12,'13:00','14:00');
 await leave(13,'09:00','10:00');
 await leave(14,'09:00','10:00');
 assert.deepEqual(await missing(people.worker),[10,11].map(date));
 await leave(10,'15:29','15:30');
 assert.deepEqual(await missing(),[date(11)]);
}));
