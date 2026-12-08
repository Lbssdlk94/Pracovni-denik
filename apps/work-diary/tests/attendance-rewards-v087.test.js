import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,people,request} from './fixtures.mjs';
import {attendanceInstant,attendanceMonthBounds} from '../web/attendance-model.js';
import {calculateAttendanceRewards,handleAttendanceRewards} from '../worker/attendance-rewards.js';

const hours=3600000,month='2026-10',instant=s=>attendanceInstant('2026-10-'+s),now=Date.UTC(2026,11,1),rate=(effectiveDate,hourlyMinor)=>({effectiveDate,hourlyMinor});
const shift=(id,start_at,end_at,review_state='approved',other={})=>({id,user_id:'employee',start_at,end_at,review_state,...other});
test('Approved and pending remuneration uses actual closed attendance net of unioned breaks, effective rate changes and no guessed end',()=>{
 const s1=shift('a',instant('01T08:00'),instant('01T16:00')),s2=shift('b',instant('02T08:00'),instant('02T12:00'),'pending'),s3=shift('c',instant('03T08:00'),null,'pending',{suspended_at:instant('04T00:00')});
 const breaks=[{shift_id:'a',user_id:'employee',start_at:instant('01T12:00'),end_at:instant('01T12:30')},{shift_id:'a',user_id:'employee',start_at:instant('01T12:15'),end_at:instant('01T12:45')}];
 const result=calculateAttendanceRewards({month,shifts:[s1,s2,s3],breaks,rates:[rate('2026-10-01',10000),rate('2026-10-02',20000)],bonuses:[{date:'2026-10-01',amountMinor:2500}],now});
 assert.equal(result.approvedMs,7.25*hours);assert.equal(result.pendingMs,4*hours);assert.equal(result.breakMs,.75*hours);assert.equal(result.openCount,1);
 assert.equal(result.approvedMinor,72500);assert.equal(result.pendingMinor,80000);assert.equal(result.totalApprovedMinor,75000);
 const missing=calculateAttendanceRewards({month,shifts:[s1,s2],breaks,rates:[rate('2026-10-02',20000)],now});assert.equal(missing.approvedMinor,null);assert.equal(missing.unpricedApprovedMs,7.25*hours);assert.equal(missing.pendingMinor,80000);
 const review=calculateAttendanceRewards({month,shifts:[s1],pendingCorrections:['a'],rates:[rate('2026-10-01',10000)],now});assert.equal(review.approvedMs,0);assert.equal(review.pendingMs,8*hours);
});
test('Midnight/DST uses local dates and exact fractional hour prices; overlapping shifts never multiply pay',()=>{
 const crossing=shift('night',instant('01T22:00'),instant('02T02:00'));
 let r=calculateAttendanceRewards({month,shifts:[crossing],rates:[rate('2026-10-01',10001),rate('2026-10-02',20001)],now});assert.equal(r.approvedMs,4*hours);assert.equal(r.approvedMinor,60004);
 const dst=shift('dst',instant('25T00:00'),instant('26T00:00'));r=calculateAttendanceRewards({month,shifts:[dst],rates:[rate('2026-10-01',10000)],now});assert.equal(r.approvedMs,25*hours);
 const overlapA=shift('x',instant('01T08:00'),instant('01T12:00')),overlapB=shift('y',instant('01T10:00'),instant('01T14:00'));
 r=calculateAttendanceRewards({month,shifts:[overlapA,overlapB],rates:[rate('2026-10-01',10000)],now});assert.equal(r.approvedMs,0);assert.equal(r.pendingMs,6*hours);assert.equal(r.conflictCount,2);assert.equal(r.pendingMinor,60000);
});
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const h={fail,json:x=>x,body:r=>r.json(),validId:v=>{if(typeof v!=='string'||!/^[-\w]{1,100}$/.test(v))fail(400,'bad id');return v;},cleanText:(v,n,required)=>{if(typeof v!=='string'||v.length>n||required&&!v.trim())fail(400,'bad text');return v.trim();}};
const actor=(id,role)=>({user_id:id,role,name:id});
const owner=actor('manager','owner'),tech=actor('employee','worker'),other=actor('other','worker'),reader=actor('reader','reader');
function setup(){
 const env=environment(),db=env.sqlite;
 for(const m of [owner,tech,other,reader])db.prepare('INSERT INTO members(user_id,email,name,role,created_at) VALUES(?,?,?,?,?)').run(m.user_id,m.user_id+'@example.test',m.name,m.role,1);
 const i=db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,review_state,version,created_at,updated_at) VALUES(?,?,?,?,?,'captured','captured',?,1,1,1)");
 i.run('a','employee','Employee',instant('01T08:00'),instant('01T16:00'),'approved');i.run('b','employee','Employee',instant('02T08:00'),instant('02T12:00'),'pending');i.run('c','other','Other',instant('02T08:00'),instant('02T12:00'),'approved');
 const call=(p,m=owner,method='GET',data)=>handleAttendanceRewards(new Request('https://test.invalid/api/attendance-rewards'+p,{method,headers:data?{'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined}),env,m,h);
 return {env,db,call};
}
test('Payroll history, corrections, bonuses and visibility are scoped and CAS audited; closed months reject retroactive changes',async()=>{
 const f=setup();try{
  let r=await f.call('?month='+month);assert.equal(r.version,0);assert.equal(r.people.find(p=>p.userId==='employee').approvedMinor,null);
  assert.deepEqual((await f.call('?month='+month,tech)).people,[]);
  await assert.rejects(f.call('/export?month='+month,tech),{status:403});await assert.rejects(f.call('?month='+month,reader),{status:403});
  const r1={operationId:'rate-1',version:0,userId:'employee',effectiveDate:'2026-10-01',hourlyMinor:10000,reason:'Test rate',month};
  await assert.rejects(f.call('/rates',tech,'POST',r1),{status:403});
  r=await f.call('/rates',owner,'POST',r1);assert.equal(r.version,1);assert.equal(r.people.find(p=>p.userId==='employee').approvedMinor,80000);
  assert.equal((await f.call('/rates',owner,'POST',r1)).replayed,true);
  await assert.rejects(f.call('/rates',owner,'POST',{...r1,hourlyMinor:1}),{status:409});
  await assert.rejects(f.call('/rates',owner,'POST',{...r1,operationId:'stale'}),{status:409});
  r=await f.call('/rates',owner,'POST',{...r1,operationId:'rate-2',version:1,effectiveDate:'2026-10-02',hourlyMinor:20000});
  assert.equal(r.people.find(p=>p.userId==='employee').pendingMinor,80000);
  r=await f.call('/rates',owner,'POST',{...r1,operationId:'rate-correct',version:2,hourlyMinor:15000});
  assert.equal(r.people.find(p=>p.userId==='employee').approvedMinor,120000);assert.ok(r.people.find(p=>p.userId==='employee').rateHistory.some(a=>a.previousMinor===10000));
  r=await f.call('/bonuses',owner,'POST',{operationId:'bonus1',version:3,userId:'employee',date:'2026-10-03',amountMinor:5000,reason:'Test bonus',month});
  assert.equal(r.people.find(p=>p.userId==='employee').totalApprovedMinor,125000);
  r=await f.call('/settings',owner,'PUT',{operationId:'show-own',version:4,showOwnRewards:true,month});
  const worker=await f.call('?month='+month,tech);assert.deepEqual(worker.people.map(p=>p.userId),['employee']);assert.equal(worker.people[0].totalApprovedMinor,125000);assert.equal(worker.people[0].rates[0].createdBy,undefined);assert.equal(worker.people[0].bonuses[0].reason,undefined);
  assert.equal((await f.call('?month='+month,other)).people[0].approvedMinor,null);
  const bounds=attendanceMonthBounds(month);
  f.db.prepare("UPDATE attendance_shifts SET review_state='approved' WHERE id='b'").run();
  f.db.prepare("INSERT INTO attendance_month_locks(month,start_at,end_at,state,version,changed_by,changed_at,reason,operation_id) VALUES(?,?,?,'closed',1,'manager',1,'Test close','test-close')").run(month,bounds.start,bounds.end);
  await assert.rejects(f.call('/rates',owner,'POST',{...r1,operationId:'closed-rate',version:5}),{status:409});
  await assert.rejects(f.call('/bonuses',owner,'POST',{operationId:'closed-bonus',version:5,userId:'employee',date:'2026-10-01',amountMinor:1,reason:'Test',month}),{status:409});
  r=await f.call('/rates',owner,'POST',{...r1,operationId:'next-rate',effectiveDate:'2026-11-01',version:5});
  assert.equal(r.people.find(p=>p.userId==='employee').totalApprovedMinor,205000);
  assert.equal((await f.call('/export?month='+month)).people.find(p=>p.userId==='employee').totalApprovedMinor,205000);
  assert.equal(f.db.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'attendance-rewards:audit:%'").get().n,6);
 }finally{f.db.close();}
});
test('Actual authenticated API routes keep employee data private and manager mutation authorized',async()=>{
 const {api}=await import('../worker/api.js'),env=environment(),ctx={waitUntil:p=>p.catch(()=>{})},fetchOriginal=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('External network disabled for local payroll tests');};
 const call=(p,m=people.owner,method='GET',b)=>api(request('/api/attendance-rewards'+p,m,method,b),env,ctx);
 try{
  const good=async p=>assert.equal((await p).status,200);
  await good(api(request('/api/me',people.owner),env,ctx));await good(api(request('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'}),env,ctx));await good(api(request('/api/me',people.worker),env,ctx));
  let res=await call('?month='+month,people.worker);assert.equal(res.status,200);assert.deepEqual((await res.json()).people,[]);
  await good(call('/rates',people.owner,'POST',{operationId:'route-rate',version:0,userId:people.worker.id,effectiveDate:'2026-10-01',hourlyMinor:12345,reason:'Fixture',month}));
  await good(call('/settings',people.owner,'PUT',{operationId:'route-show',version:1,showOwnRewards:true,month}));
  res=await call('?month='+month,people.worker);assert.equal(res.status,200);const body=await res.json();assert.equal(body.people.length,1);assert.equal(body.people[0].rates[0].hourlyMinor,12345);
  assert.equal((await call('/export?month='+month,people.worker)).status,403);assert.equal((await call('?month='+month,null)).status,401);
 }finally{env.sqlite.close();globalThis.fetch=fetchOriginal;}
});
