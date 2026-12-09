import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
test('Multi-day visits share one job, appear on separate calendar dates and reject conflicts',async()=>{
 const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
 const call=(path,method='GET',value,person=people.owner)=>api(request(path,person,method,value),env,ctx);
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));
  await ok(await call('/api/jobs/multi','PUT',{version:0,title:'Realizace',jobType:'installation',status:'planned',dueDate:'2026-12-14',assignedTo:people.owner.id}));
  const visits=[{date:'2026-12-14',start:'07:00',end:'16:00',userId:people.owner.id},{date:'2026-12-15',start:'08:00',end:'12:00',userId:people.owner.id}];
  await ok(await call('/api/jobs/multi/visits','PUT',{version:1,visits}));
  const job=await ok(await call('/api/jobs/multi'));
  assert.deepEqual(job.job.visits,visits);
  const calendar=await ok(await call('/api/jobs?state=all&order=schedule&month=2026-12&day=2026-12-15&includeVisits=1'));
  assert.equal(calendar.jobs[0].id,'multi');
  assert.ok(calendar.calendar.days.some(d=>d.date==='2026-12-15'&&d.count===1));
  const week=await ok(await call('/api/jobs?state=all&order=schedule&from=2026-12-15&to=2026-12-21&includeVisits=1'));
  assert.deepEqual(week.jobs.map(j=>j.id),['multi']);
  const legacy=await ok(await call('/api/jobs?state=all&order=schedule&month=2026-12&day=2026-12-15'));
  assert.equal(legacy.jobs.length,0);
  const conflict=await call('/api/jobs/other','PUT',{version:0,title:'Kolize',status:'planned',dueDate:'2026-12-15',assignedTo:people.owner.id,plannedStart:'09:00',estimatedMinutes:60});
  assert.equal(conflict.status,409,await conflict.clone().text());
  const overlap=await call('/api/jobs/multi/visits','PUT',{version:2,visits:[...visits,{date:'2026-12-15',start:'10:00',end:'11:00',userId:people.owner.id}]});
  assert.equal(overlap.status,409);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM jobs').get().n,1);
 }finally{env.sqlite.close();}
});

test('Assistant prepares named multi-day visits and stores them only on confirmation',async()=>{
 const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
 const call=(path,method='GET',value)=>api(request(path,people.owner,method,value),env,ctx);
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));
  env.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Marek',people.owner.id);
  await ok(await call('/api/jobs/realizace','PUT',{version:0,title:'Realizace Alfa',jobType:'installation',status:'planned',dueDate:'2026-12-14',assignedTo:people.owner.id}));
  const proposal=await ok(await call('/api/assistant','POST',{text:'Naplánuj návštěvy Alfa; 2026-12-14 07:00-16:00 Marek; 2026-12-15 08:00-12:00 Marek'}));
  assert.ok(proposal.confirm?.id,proposal.reply);
  assert.equal((await ok(await call('/api/jobs/realizace'))).job.visits.length,0);
  const done=await ok(await call('/api/assistant','POST',{confirmId:proposal.confirm.id}));
  assert.equal(done.mutated,'jobs',done.reply);
  assert.equal((await ok(await call('/api/jobs/realizace'))).job.visits.length,2);
 }finally{env.sqlite.close();}
});

test('Actual work is explicitly linked to closed attendance, not inferred from visits',async()=>{
 const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
 const call=(path,method='GET',value)=>api(request(path,people.owner,method,value),env,ctx);
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));
  env.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Marek',people.owner.id);
  const {attendanceInstant}=await import('../web/attendance-model.js');
  const start=attendanceInstant('2026-12-01T07:00'),end=attendanceInstant('2026-12-01T16:00');
  env.sqlite.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,version,created_at,updated_at) VALUES(?,?,?,?,?,'manual','manual',1,?,?)").run('shift',people.owner.id,'Marek',start,end,start,end);
  await ok(await call('/api/jobs/actual','PUT',{version:0,title:'Realizace Alfa',jobType:'installation',status:'planned',dueDate:'2026-12-01',assignedTo:people.owner.id}));
  const first=await ok(await call('/api/jobs/actual/actual-work'));
  assert.equal(first.records.length,0);
  const value={version:1,userId:people.owner.id,start:'2026-12-01T08:00',end:'2026-12-01T11:00'};
  await ok(await call('/api/jobs/actual/actual-work','POST',value));
  const result=await ok(await call('/api/jobs/actual/actual-work'));
  assert.equal(result.records[0].valid,true);
  assert.equal(result.records[0].shiftId,'shift');
  assert.equal((await call('/api/jobs/actual/actual-work','POST',{...value,version:2})).status,409);
  const answer=await ok(await call('/api/assistant','POST',{text:'Kolik hodin strávil Marek na zakázce Alfa?'}));
  assert.match(answer.reply,/3 h 00 min/);
  assert.throws(()=>env.sqlite.prepare('UPDATE attendance_shifts SET end_at=? WHERE id=?').run(start+3600000,'shift'),/job_time_attendance_has_allocations/);
  assert.equal((await ok(await call('/api/jobs/actual/actual-work'))).records[0].valid,true);
 }finally{env.sqlite.close();}
});

test('Visit-aware calendar retains legacy multi-day jobs and denies worker planning',async()=>{
 const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
 const call=(path,method='GET',value,person=people.owner)=>api(request(path,person,method,value),env,ctx);
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));
  await ok(await call('/api/invitations','POST',{email:people.worker.email,role:'worker'}));
  await ok(await call('/api/me','GET',undefined,people.worker));
  await ok(await call('/api/jobs/legacy-days','PUT',{version:0,title:'Původní vícedenní plán',jobType:'installation',status:'planned',dueDate:'2026-12-14',dueEndDate:'2026-12-16',plannedStart:'08:00',estimatedMinutes:60,assignedTo:people.worker.id}));
  const calendar=await ok(await call('/api/jobs?state=all&order=schedule&month=2026-12&day=2026-12-15&includeVisits=1'));
  assert.ok(calendar.jobs.some(j=>j.id==='legacy-days'));
  assert.ok(calendar.calendar.days.some(d=>d.date==='2026-12-15'&&d.count===1));
  const visits=[{date:'2026-12-15',start:'08:00',end:'09:00',userId:people.worker.id}];
  assert.equal((await call('/api/jobs/legacy-days/visits','PUT',{version:1,visits},people.worker)).status,403);
  await ok(await call('/api/jobs/other-visit','PUT',{version:0,title:'Jiná návštěva',jobType:'installation',status:'planned',dueDate:'2026-12-18',assignedTo:people.worker.id}));
  assert.equal((await call('/api/jobs/other-visit/visits','PUT',{version:1,visits})).status,409);
 }finally{env.sqlite.close();}
});

test('Visit-aware calendar does not count gaps in the daily shift plan and returns old individual terms',async()=>{
 const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
 const call=(path,method='GET',value)=>api(request(path,people.owner,method,value),env,ctx);
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));
  await ok(await call('/api/jobs/daily','PUT',{version:0,title:'Rozpis',jobType:'installation',status:'planned',dueDate:'2026-12-09',dueEndDate:'2026-12-11',assignedTo:people.owner.id,dailySchedule:[{date:'2026-12-09',userId:people.owner.id,startTime:'12:00',endTime:'14:00'},{date:'2026-12-11',userId:people.owner.id,startTime:'08:00',endTime:'10:00'}]}));
  const calendar=await ok(await call('/api/jobs?state=all&order=schedule&month=2026-12&day=2026-12-10&includeVisits=1'));
  assert.equal(calendar.jobs.length,0);assert.ok(!calendar.calendar.days.some(d=>d.date==='2026-12-10'));
  await ok(await call('/api/jobs/terms','PUT',{version:0,title:'Termíny',jobType:'installation',status:'planned',dueDate:'2026-12-08',dueEndDate:'2026-12-10',assignedTo:people.owner.id,terms:[{date:'2026-12-10',start:'08:00',end:'09:00',people:[people.owner.id]}]}));
  const terms=await ok(await call('/api/jobs?state=all&order=schedule&month=2026-12&day=2026-12-10&includeVisits=1'));
  assert.ok(!terms.calendar.days.some(d=>d.date==='2026-12-08'));
  assert.deepEqual(terms.jobs.map(j=>j.id),['terms']);assert.equal(terms.jobs[0].terms[0].start,'08:00');assert.deepEqual(terms.jobs[0].terms[0].people,[people.owner.id]);
 }finally{env.sqlite.close();}
});
