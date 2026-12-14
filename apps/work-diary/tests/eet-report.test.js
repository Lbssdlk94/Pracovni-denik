import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './fixtures.mjs';
import {handleJobPayments} from '../worker/job-payments.js';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const h={fail,json:x=>x,body:r=>r.json(),validId:v=>{if(typeof v!=='string'||!/^[-\w]{1,100}$/.test(v))fail(400,'bad id');return v;},cleanText:(x,max,required)=>{if(typeof x!=='string'||x.length>max||required&&!x.trim())fail(400,'bad text');return x.trim();}};
const actor=(id,role)=>({user_id:id,role,name:id});
const owner=actor('manager','owner'),lead=actor('lead','admin'),tech=actor('tech','worker'),other=actor('other','worker'),reader=actor('reader','reader');
const date=new Date(Date.now()-86400000).toISOString().slice(0,10),req=(path,method='GET',b)=>new Request('https://test.invalid'+path,{method,headers:b?{'content-type':'application/json'}:{},body:b?JSON.stringify(b):undefined});
function setup(){
 const env=environment(),db=env.sqlite,now=Date.now();
 for(const m of [owner,lead,tech,other,reader])db.prepare('INSERT INTO members(user_id,email,name,role,created_at) VALUES(?,?,?,?,?)').run(m.user_id,m.user_id+'@example.test',m.name,m.role,now);
 for(const [id,who,discipline] of [['job','tech','garden'],['else','other','irrigation']])db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by) VALUES(?,?, '', '', ?, ?, ?, '', 'planned','confirmed',?,?,?,'manager','manager')").run(id,id,who,who,JSON.stringify([who]),discipline,now,now);
 const call=(path,m=owner,b)=>handleJobPayments(req('/api/job-payments'+path,b?'POST':'GET',b),env,m,h);
 return {db,call};
}
test('EET income totals, per-worker split, date filtering, scopes and immutable close revisions',async()=>{
 const {db,call}=setup();
 try{
  db.prepare("UPDATE jobs SET title='=123+456' WHERE id='job'").run();
  const cash={method:'cash',amountMinor:3400,date},card={method:'card',amountMinor:8500,date,terminalId:'test'};
  await call('',tech,{operationId:'first',jobId:'job',payments:[cash,card]});
  await call('',owner,{operationId:'second',jobId:'job',payments:[cash]});
  const path='/eet-report?period='+date;
  const report=await call(path+'&export=1');
  assert.equal(report.total,15300);assert.equal(report.workers.length,2);
  assert.equal(report.workers[0].name,tech.name);assert.equal(report.workers[0].total,11900);
  assert.deepEqual(report.days,[{date,total:15300}]);assert.equal(report.methods.cash,6800);
  assert.match(report.csv,/'=123\+456/);assert.match(report.csv,/85,00/);
  assert.equal((await call('/eet-report?period='+date.slice(0,7))).total,15300);
  assert.equal((await call('/eet-report?period=2020-12')).total,0);
  await assert.rejects(call('/eet-report?period=2025-02-31'),{status:400});
  for(const u of [tech,reader])await assert.rejects(call(path,u),{status:403});
  assert.equal((await call(path,{...owner,_workspace:{disciplines:['irrigation']}})).total,0);
  const close=r=>call('/eet-report',lead,{period:date,discipline:'garden',confirm:true,fingerprint:r.closures[0].fingerprint});
  const saved=await close(report);assert.deepEqual(saved,await close(report));
  assert.equal((await call(path)).closures[0].closed,true);
  await call('',tech,{operationId:'third',jobId:'job',payments:[cash]});
  await assert.rejects(close(report),{status:409});
  const next=await call(path);assert.equal(next.closures[0].closed,false);await close(next);
  assert.deepEqual((await call(path)).closures[0].history.map(h=>h.total),[18700,15300]);
 }finally{db.close();}
});
