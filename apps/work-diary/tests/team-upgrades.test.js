import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
import {customerVCards} from '../web/contact-export.js';
import {StatusBadge} from '../web/field-components.js';
async function setup(){const env=environment();const call=async(path,actor=people.owner,method='GET',b)=>{const r=await api(request(path,actor,method,b),env,{waitUntil:p=>p.catch(()=>{})});return {http:r.status,...await r.json()};};await call('/api/me');await call('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});await call('/api/me',people.worker);return {env,call};}
test('working functions are multiple, versioned, audited and do not grant manager rights',async()=>{const {env,call}=await setup();try{let r=await call('/api/member-functions/worker-id',people.owner,'PUT',{version:0,functions:['technician','gardener','driver']});assert.equal(r.http,200,JSON.stringify(r));assert.equal(r.functions.length,3);assert.equal(env.sqlite.prepare('SELECT role FROM members WHERE user_id=?').get(people.worker.id).role,'worker');assert.equal(env.sqlite.prepare('SELECT enabled FROM vehicle_drivers WHERE user_id=?').get(people.worker.id).enabled,1);assert.equal((await call('/api/member-functions/worker-id',people.worker,'PUT',{version:1,functions:['lead']})).http,403);assert.equal((await call('/api/member-functions/worker-id',people.owner,'PUT',{version:0,functions:[]})).http,409);assert.equal((await call('/api/member-functions/worker-id',people.owner,'PUT',{version:1,functions:['invalid']})).http,400);assert.equal((await call('/api/member-functions/worker-id',people.owner,'PUT',{version:1,functions:['gardener']})).http,200);assert.equal(env.sqlite.prepare('SELECT enabled FROM vehicle_drivers WHERE user_id=?').get(people.worker.id).enabled,0);}finally{env.sqlite.close();}});
test('finished closeout rejects a lower percentage and defaults old clients to 100 percent',async()=>{const {env,call}=await setup();try{let j=await call('/api/jobs/finished-job',people.owner,'PUT',{version:0,title:'Isolated',status:'planned',assignedTo:people.worker.id});const submit=b=>call('/api/jobs/finished-job/closeout',people.worker,'POST',{version:j.job.version,operationId:'finished-report',outcome:'finished',photoIds:[],...b});assert.equal((await submit({percent:70,completionVersion:0})).http,400);const r=await submit({});assert.equal(r.http,200,JSON.stringify(r));assert.equal(r.entries[0].percent,100);assert.equal((await submit({})).replayed,true);}finally{env.sqlite.close();}});
test('submitted worker sees waiting approval while an active colleague keeps working status',()=>{assert.match(StatusBadge({id:'j',status:'in_progress',myCloseout:{state:'pending'},myTime:{active:null}},x=>x),/Čeká na schválení/);assert.match(StatusBadge({id:'j',status:'in_progress',myCloseout:{state:'pending'},myTime:{active:{jobId:'j'}}},x=>x),/Probíhá/);});
test('attendance correction previews and repairs active work, keeps original audit and rejects stale preview atomically',async()=>{const {env,call}=await setup();try{await call('/api/jobs/repair-job',people.owner,'PUT',{version:0,title:'Isolated repair',status:'planned',assignedTo:people.worker.id});const now=Date.now(),start=now-3600000;let r=await call('/api/jobs/repair-job/time/actions',people.owner,'POST',{operationId:'repair-start',action:'work',at:start,workers:[{userId:people.worker.id,version:0}]});assert.equal(r.http,200,JSON.stringify(r));const shift=env.sqlite.prepare('SELECT * FROM attendance_shifts WHERE user_id=?').get(people.worker.id);const end=now-600000;r=await call('/api/attendance/corrections',people.worker,'POST',{id:'repair-request',shiftId:shift.id,version:shift.version,userId:people.worker.id,startAt:start+60000,endAt:end,reasonCode:'forgot',reason:'Zapomněl jsem ukončit práci'});assert.equal(r.http,200,JSON.stringify(r));const preview=await call('/api/attendance/corrections/repair-request/preview');assert.equal(preview.changes.length,1);assert.equal(preview.changes[0].after.endAt,end);assert.equal((await call('/api/attendance/corrections/repair-request/review',people.owner,'POST',{decision:'approve'})).http,409);assert.equal((await call('/api/attendance/corrections/repair-request/review',people.owner,'POST',{decision:'approve',adjustActivities:true,repairToken:'stale'})).http,409);assert.equal(env.sqlite.prepare('SELECT end_at FROM job_time_intervals WHERE job_id=?').get('repair-job').end_at,null);r=await call('/api/attendance/corrections/repair-request/review',people.owner,'POST',{decision:'approve',adjustActivities:true,repairToken:preview.token});assert.equal(r.http,200,JSON.stringify(r));const interval=env.sqlite.prepare('SELECT * FROM job_time_intervals WHERE job_id=?').get('repair-job');assert.equal(interval.start_at,start+60000);assert.equal(interval.end_at,end);const audit=env.sqlite.prepare("SELECT * FROM job_time_events WHERE operation_id='attendance-repair:repair-request'").get();assert.equal(JSON.parse(audit.before_value).endAt,null);assert.equal(JSON.parse(audit.after_value).endAt,end);assert.equal(env.sqlite.prepare('SELECT end_at FROM attendance_shifts WHERE id=?').get(shift.id).end_at,end);}finally{env.sqlite.close();}});
test('vCard export escapes control delimiters, keeps Czech and folds UTF8 within 75 bytes',()=>{const text=customerVCards([{id:'one',name:'Zdeněk '+ 'Částka '.repeat(30)+'\nBEGIN:VCARD',email:'one@example.com',phones:[{number:'+420123456789'}],addresses:[{address:'Ulice 1; Vrané'}]}]);assert.equal((text.match(/\r\nBEGIN:VCARD/g)||[]).length,0);assert.ok(text.includes('\\nBEGIN:VCARD'));assert.ok(text.includes('Ulice 1\\; Vrané'));for(const line of text.split('\r\n'))assert.ok(Buffer.byteLength(line)<=75);});
test('attendance shrink can explicitly exclude an entire out-of-shift interval without losing audit',async()=>{const {env,call}=await setup();try{await call('/api/jobs/excluded-job',people.owner,'PUT',{version:0,title:'Isolated excluded',status:'planned',assignedTo:people.worker.id});const now=Date.now(),start=now-3600000;await call('/api/jobs/excluded-job/time/actions',people.owner,'POST',{operationId:'excluded-start',action:'work',at:start,workers:[{userId:people.worker.id,version:0}]});let shift=env.sqlite.prepare('SELECT * FROM attendance_shifts WHERE user_id=?').get(people.worker.id);const r=await call('/api/attendance/corrections',people.worker,'POST',{id:'excluded-request',shiftId:shift.id,version:shift.version,userId:people.worker.id,startAt:start-600000,endAt:start-300000,reasonCode:'other',reason:'Chybně zapnutá práce po skutečném odchodu'});assert.equal(r.http,200,JSON.stringify(r));const preview=await call('/api/attendance/corrections/excluded-request/preview');assert.equal(preview.changes[0].after,null);const reviewed=await call('/api/attendance/corrections/excluded-request/review',people.owner,'POST',{decision:'approve',adjustActivities:true,repairToken:preview.token});assert.equal(reviewed.http,200,JSON.stringify(reviewed));assert.equal(env.sqlite.prepare('SELECT count(*) n FROM job_time_intervals WHERE job_id=?').get('excluded-job').n,0);assert.ok(env.sqlite.prepare("SELECT before_value FROM job_time_events WHERE operation_id='attendance-repair:excluded-request'").get());}finally{env.sqlite.close();}});
test('driver shared vehicle warns on another active driver and supports explicit confirmation',async()=>{const {env,call}=await setup();try{await call('/api/vehicles/car',people.owner,'PUT',{operationId:'create-shared-car',version:0,name:'Auto',plate:'TEST',odometer:0,leadDays:30});for(const id of [people.worker.id,people.owner.id])assert.equal((await call('/api/vehicles/drivers/'+id,people.owner,'PUT',{operationId:'driver-'+id,version:0,enabled:true,vehicleId:'car'})).http,200);await call('/api/attendance/punch',people.owner,'POST',{kind:'arrival',mutationId:'owner-car-shift',gpsStatus:'denied'});const body={operationId:'take-shared-car',version:1,vehicleId:'car'};const r=await call('/api/vehicles/selection',people.worker,'PUT',body);assert.equal(r.code,'vehicle_in_use',JSON.stringify(r));assert.equal((await call('/api/vehicles/selection',people.worker,'PUT',{...body,confirmShared:true})).http,200);assert.equal((await call('/api/vehicles/selection',people.worker,'PUT',{...body,confirmShared:true})).replayed,true);}finally{env.sqlite.close();}});

test('attendance expands the time of a job only at provably shared boundaries',async()=>{
 const {env,call}=await setup();
 const own=people.worker,now=Date.now(),base=now-4*3600000,job='/api/jobs/linked-job',shiftSQL='SELECT * FROM attendance_shifts WHERE user_id=?',run=(at,action,version)=>call(job+'/time/actions',people.owner,'POST',{operationId:'linked-'+action+'-'+version,action,at,workers:[{userId:own.id,version}]});
 const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
 const correct=async(id,startAt,endAt)=>{
  const shift=env.sqlite.prepare(shiftSQL).get(own.id);
  ok(await call('/api/attendance/corrections',own,'POST',{id,shiftId:shift.id,version:shift.version,userId:own.id,startAt,endAt,reasonCode:'forgot'}));
  const preview=await call('/api/attendance/corrections/'+id+'/preview');
  ok(preview);
  return {preview,approve:()=>call('/api/attendance/corrections/'+id+'/review',people.owner,'POST',{decision:'approve',adjustActivities:true,repairToken:preview.token})};
 };
 try{
  ok(await call(job,people.owner,'PUT',{version:0,title:'První zakázka',status:'planned',assignedTo:own.id}));
  ok(await run(base,'work',0));
  const earlier=await correct('linked-earlier',base-600000,null);
  assert.equal(earlier.preview.changes[0].boundStart,true);
  assert.equal(earlier.preview.changes[0].after.startAt,base-600000);
  ok(await earlier.approve());
  assert.equal(env.sqlite.prepare('SELECT start_at FROM job_time_intervals WHERE job_id=?').get('linked-job').start_at,base-600000);
  const old=env.sqlite.prepare(shiftSQL).get(own.id),end=base+3600000;
  ok(await call('/api/attendance/punch',own,'POST',{kind:'departure',mutationId:'linked-punch-end',shiftId:old.id,version:old.version,at:end,gpsStatus:'disabled'}));
  const later=await correct('linked-later',base-600000,end+600000);
  assert.equal(later.preview.changes[0].boundEnd,true);
  assert.equal(later.preview.changes[0].after.endAt,end+600000);
  ok(await later.approve());
  const repeated=await correct('linked-repeated',base-600000,end+900000);
  assert.equal(repeated.preview.changes[0].boundEnd,true);
  ok(await repeated.approve());
  assert.equal(env.sqlite.prepare('SELECT end_at FROM job_time_intervals WHERE job_id=?').get('linked-job').end_at,end+900000);
  assert.equal(env.sqlite.prepare('SELECT end_at FROM attendance_shifts WHERE id=?').get(old.id).end_at,end+900000);
  assert.equal(env.sqlite.prepare("SELECT COUNT(*) n FROM job_time_events WHERE operation_id LIKE 'attendance-repair:linked-%'").get().n,3);
 }finally{env.sqlite.close();}
});

test('moving an independent clock-out later does not invent time after a separately stopped job',async()=>{
 const {env,call}=await setup(),own=people.worker,base=Date.now()-3*3600000,job='/api/jobs/independent-job';
 const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
 try{
  ok(await call(job,people.owner,'PUT',{version:0,title:'Zakázka s vlastním časem',status:'planned',assignedTo:own.id}));
  ok(await call(job+'/time/actions',people.owner,'POST',{operationId:'independent-work',action:'work',at:base,workers:[{userId:own.id,version:0}]}));
  const end=base+1800000;
  ok(await call(job+'/time/actions',people.owner,'POST',{operationId:'independent-stop',action:'stop',at:end,workers:[{userId:own.id,version:1}]}));
  const old=env.sqlite.prepare('SELECT * FROM attendance_shifts WHERE user_id=?').get(own.id);
  // Same minute is not evidence that the shift ended the job.
  ok(await call('/api/attendance/punch',own,'POST',{kind:'departure',mutationId:'independent-punch',shiftId:old.id,version:old.version,at:end,gpsStatus:'disabled'}));
  ok(await call('/api/attendance/corrections',own,'POST',{id:'independent-later',shiftId:old.id,version:old.version+1,startAt:base,endAt:end+600000,reasonCode:'forgot'}));
  const preview=await call('/api/attendance/corrections/independent-later/preview');
  ok(preview);assert.deepEqual(preview.changes,[]);
  ok(await call('/api/attendance/corrections/independent-later/review',people.owner,'POST',{decision:'approve'}));
  assert.equal(env.sqlite.prepare('SELECT end_at FROM job_time_intervals WHERE job_id=?').get('independent-job').end_at,end);
 }finally{env.sqlite.close();}
});

test('a late clock-out correction splits only this worker’s work and home trip',async()=>{
 const {env,call}=await setup(),own=people.worker,now=Date.now(),start=now-5*3600000,late=start+4*3600000,corrected=late-2*3600000,tripStart=corrected-30*60000,job='/api/jobs/home-trip-example';
 const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
 const rows=()=>env.sqlite.prepare('SELECT * FROM job_time_intervals WHERE user_id=? ORDER BY start_at').all(own.id);
 try{
  ok(await call(job,people.owner,'PUT',{version:0,title:'Příklad návratu domů',status:'planned',assignedTo:own.id}));
  ok(await call(job+'/time/actions',people.owner,'POST',{operationId:'home-trip-work',action:'work',at:start,workers:[{userId:own.id,version:0}]}));
  const shift=env.sqlite.prepare('SELECT * FROM attendance_shifts WHERE user_id=?').get(own.id);
  ok(await call('/api/attendance/punch',own,'POST',{kind:'departure',mutationId:'home-trip-late-punch',shiftId:shift.id,version:shift.version,at:late,gpsStatus:'disabled'}));
  assert.equal(rows().length,1);assert.equal(rows()[0].end_at,late);
  const input={id:'home-trip-correction',shiftId:shift.id,version:shift.version+1,startAt:start,endAt:corrected,homeTripMinutes:30,reasonCode:'forgot'};
  assert.equal((await call('/api/attendance/corrections',own,'POST',{...input,homeTripMinutes:180})).http,400);
  ok(await call('/api/attendance/corrections',own,'POST',input));
  assert.equal((await call('/api/attendance/corrections',own,'POST',input)).replayed,true);
  assert.equal((await call('/api/attendance/corrections',own,'POST',{...input,homeTripMinutes:31})).http,409);
  const before=await call('/api/attendance/corrections/home-trip-correction/preview');
  ok(before);assert.deepEqual(before.changes.map(x=>[x.kind,x.after.startAt,x.after.endAt]),[['work',start,tripStart],['homeTrip',tripStart,corrected]]);
  const url='/api/attendance/corrections/home-trip-correction/review';
  assert.equal((await call(url,people.owner,'POST',{decision:'approve'})).http,409);
  assert.equal(rows()[0].end_at,late);
  ok(await call(url,people.owner,'POST',{decision:'approve',adjustActivities:true,repairToken:before.token}));
  assert.deepEqual(rows().map(x=>[x.job_id,x.kind,x.start_at,x.end_at]),[['home-trip-example','work',start,tripStart],[null,'other',tripStart,corrected]]);
  const saved=env.sqlite.prepare('SELECT * FROM attendance_shifts WHERE id=?').get(shift.id);
  assert.equal(saved.end_at,corrected);
  assert.equal((await call(url,people.owner,'POST',{decision:'approve',adjustActivities:true,repairToken:before.token})).http,409);
  assert.equal(rows().length,2);
  assert.equal(env.sqlite.prepare("SELECT COUNT(*) n FROM job_time_events WHERE operation_id='attendance-repair:home-trip-correction'").get().n,2);
  const jobRows=await call(job+'/time');
  assert.equal(jobRows.intervals.filter(x=>x.userId===own.id).length,1);
  assert.equal(jobRows.intervals.find(x=>x.userId===own.id).endAt,tripStart);
  const attendMonth=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date(start)).slice(0,7);
  const attendance=await call('/api/attendance?detail=1&month='+attendMonth+'&userId='+own.id,own);ok(attendance);
  assert.equal(attendance.detail.intervals.find(x=>x.homeTrip)?.jobId,null);
 }finally{env.sqlite.close();}
});
