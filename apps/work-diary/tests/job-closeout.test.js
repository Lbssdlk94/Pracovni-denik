import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
async function setup(){
 const env=environment(),call=async(path,person=people.owner,method='GET',data)=>{const r=await api(request(path,person,method,data),env,{waitUntil:p=>p.catch(()=>{})});return {http:r.status,...await r.json()};};
 await call('/api/me');for(const role of ['worker','admin','reader']){await call('/api/invitations',people.owner,'POST',{email:people[role].email,role});await call('/api/me',people[role]);}
 await call('/api/jobs/a',people.owner,'PUT',{version:0,title:'Vícedenní realizace',assignedTo:people.worker.id,assignedTos:[people.worker.id,people.admin.id],status:'planned'});
 const current=async()=>(await call('/api/jobs/a',people.worker)).job;
 const submit=async(operationId,extra={})=>call('/api/jobs/a/closeout',people.worker,'POST',{operationId,version:(await current()).version,outcome:'continue',work:'Položeny rozvody',material:'PE potrubí',extra:'',remaining:'Zítra zapojit ventily',photoIds:[],...extra});
 return {env,call,current,submit};
}
test('Ending today saves a reviewable report, stops only its author, keeps attendance and the whole job open, and retries once',async()=>{
 const f=await setup();let r=await f.call('/api/jobs/a/time/actions',people.owner,'POST',{operationId:'start-team',action:'work',at:Date.now()-60000,workers:[{userId:people.worker.id,version:0},{userId:people.admin.id,version:0}]});assert.equal(r.http,200,JSON.stringify(r));
 const payload={operationId:'daily-one',version:(await f.current()).version,outcome:'continue',work:'Rozvody',remaining:'Ventily zítra',photoIds:[]};
 r=await f.call('/api/jobs/a/closeout',people.worker,'POST',payload);assert.equal(r.http,200,JSON.stringify(r));assert.equal(r.entries[0].state,'pending');
 const job=await f.current();assert.equal(job.status,'in_progress');assert.equal(job.closeoutPending,1);assert.equal(job.myTime.active,null);assert.equal(job.myCloseout.state,'pending');assert.equal((await f.call('/api/jobs/a',people.admin)).job.myCloseout,null);
 assert.equal(f.env.sqlite.prepare('SELECT user_id FROM job_time_intervals WHERE end_at IS NULL').get().user_id,people.admin.id);
 assert.equal(f.env.sqlite.prepare('SELECT count(*) n FROM attendance_shifts WHERE end_at IS NULL').get().n,2);
 const again=await f.call('/api/jobs/a/closeout',people.worker,'POST',payload);assert.equal(again.replayed,true);assert.equal(again.entries.length,1);
 assert.equal((await f.call('/api/jobs/a/closeout',people.worker,'POST',{...payload,work:'Jiný obsah'})).http,409);
 assert.equal((await f.call('/api/jobs/a/status',people.owner,'PATCH',{version:job.version,status:'done'})).http,409);
 assert.ok((await f.call('/api/notifications')).notifications.some(n=>n.title==='Výkaz práce ke kontrole'));
 f.env.sqlite.close();
});
test('Manager returns a report, author corrects it, review permits final closure, and workers cannot approve',async()=>{
 const f=await setup();let r=await f.submit('first');assert.equal(r.http,200,JSON.stringify(r));
 const review={id:'first',operationId:'return',version:1,state:'returned',note:'Doplňte vícepráce'};
 assert.equal((await f.call('/api/jobs/a/closeout',people.worker,'PATCH',review)).http,403);
 r=await f.call('/api/jobs/a/closeout',people.owner,'PATCH',review);assert.equal(r.http,200,JSON.stringify(r));
 assert.equal((await f.call('/api/jobs/a/closeout',people.owner,'PATCH',review)).replayed,true);
 assert.ok((await f.call('/api/notifications',people.worker)).notifications.some(n=>n.kind==='job_closeout_review'));
 r=await f.submit('corrected',{replacesId:'first',outcome:'finished',remaining:'',extra:'Doplněn kohout'});assert.equal(r.http,200,JSON.stringify(r));assert.equal(r.entries.find(e=>e.id==='first').state,'superseded');
 r=await f.call('/api/jobs/a/closeout',people.admin,'PATCH',{id:'corrected',operationId:'approve',version:1,state:'approved'});assert.equal(r.http,200,JSON.stringify(r));
 const job=await f.current();assert.equal(job.closeoutPending,0);assert.equal(job.status,'planned');
 assert.equal((await f.call('/api/jobs/a/status',people.worker,'PATCH',{version:job.version,status:'done'})).http,409);
 assert.equal((await f.call('/api/jobs/a/status',people.owner,'PATCH',{version:job.version,status:'done'})).http,200);
 f.env.sqlite.close();
});
test('Access, required outcome, stale job versions and foreign photos are rejected without partial writes',async()=>{
 const f=await setup();assert.equal((await f.call('/api/jobs/a/closeout',people.reader)).http,404);
 assert.equal((await f.submit('empty',{outcome:''})).http,400);
 assert.equal((await f.submit('photo',{photoIds:['other-job-photo']})).http,400);
 assert.equal((await f.submit('stale',{version:0})).http,409);
 assert.equal((await f.call('/api/jobs/a/closeout',people.worker)).entries.length,0);
 const batch=f.env.DB.batch;f.env.DB.batch=async stmts=>{f.env.sqlite.exec("UPDATE jobs SET assigned_to='reader-id',assigned_users='[]',version=version+1 WHERE id='a'");f.env.DB.batch=batch;return batch(stmts);};
 assert.equal((await f.submit('race')).http,409);assert.equal(f.env.sqlite.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'job-closeout:%'").get().n,0);
 f.env.sqlite.close();
});
test('Concurrent assignment change rolls back the author time stop and the report together',async()=>{
 const f=await setup();assert.equal((await f.call('/api/jobs/a/time/actions',people.worker,'POST',{operationId:'start',action:'work',at:Date.now()-60000,workers:[{userId:people.worker.id,version:0}]})).http,200);
 const batch=f.env.DB.batch;f.env.DB.batch=async stmts=>{f.env.sqlite.exec("UPDATE jobs SET assigned_to='reader-id',assigned_users='[]',version=version+1 WHERE id='a'");f.env.DB.batch=batch;return batch(stmts);};
 const r=await f.submit('race-active');assert.equal(r.http,409,JSON.stringify(r));assert.equal(f.env.sqlite.prepare('SELECT count(*) n FROM job_time_intervals WHERE end_at IS NULL').get().n,1);assert.equal(f.env.sqlite.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'job-closeout:%'").get().n,0);f.env.sqlite.close();
});
test('Guided closeout updates the existing completion estimate atomically and never closes a 100% job',async()=>{
 const f=await setup();let r=await f.submit('with-percent',{percent:65,completionVersion:0});assert.equal(r.http,200,JSON.stringify(r));let job=await f.current();assert.equal(job.completionPercent,65);assert.equal(job.completionVersion,1);assert.equal(r.entries[0].percent,65);
 r=await f.submit('stale-percent',{percent:75,completionVersion:0});assert.equal(r.http,409);assert.equal((await f.current()).completionPercent,65);
 r=await f.submit('hundred',{percent:100,completionVersion:1,outcome:'finished',remaining:''});assert.equal(r.http,200,JSON.stringify(r));job=await f.current();assert.equal(job.completionPercent,100);assert.equal(job.status,'planned');assert.equal(r.entries[0].previousPercent,65);assert.equal(f.env.sqlite.prepare('SELECT count(*) n FROM job_completion_events').get().n,2);f.env.sqlite.close();
});

test('Text descriptions are optional; versioned questionnaires require all selection answers and preserve yes without detail',async()=>{
 const f=await setup(),answers={material:'yes',extra:'yes',next:'yes'};
 for(const a of [{},{...answers,next:''},{...answers,material:'maybe'}])assert.equal((await f.submit('invalid-'+crypto.randomUUID(),{questionnaireVersion:2,answers:a,work:'',material:'',extra:'',remaining:''})).http,400);
 let result=await f.submit('optional-text',{questionnaireVersion:2,answers,work:'',material:'',extra:'',remaining:''});assert.equal(result.http,200,JSON.stringify(result));assert.deepEqual(result.entries[0].answers,answers);assert.equal(result.entries[0].work,'');assert.equal(result.entries[0].remaining,'');
 result=await f.submit('explicit-no',{questionnaireVersion:2,answers:{material:'no',extra:'no',next:'no'},work:'',material:'old material',extra:'old extra',remaining:'old next step'});assert.equal(result.http,200,JSON.stringify(result));const entry=result.entries.find(e=>e.id==='explicit-no');assert.equal(entry.material,'');assert.equal(entry.extra,'');assert.equal(entry.remaining,'');assert.equal((await f.current()).status,'planned');f.env.sqlite.close();
});
test('Short questionnaire keeps recorded material, accepts optional blocked reason and defaults next preparation to no',async()=>{
 const f=await setup();let r=await f.submit('short-no-extra',{questionnaireVersion:3,answers:{},outcome:'blocked',work:'',remaining:''});assert.equal(r.http,400);
 r=await f.submit('short-blocked',{questionnaireVersion:3,answers:{extra:'yes'},outcome:'blocked',reason:'Chyběl přístup na zahradu',work:'',material:'PE potrubí z průběžného zápisu',extra:'',remaining:'old next'});assert.equal(r.http,200,JSON.stringify(r));let entry=r.entries.find(e=>e.id==='short-blocked');assert.equal(entry.reason,'Chyběl přístup na zahradu');assert.equal(entry.material,'PE potrubí z průběžného zápisu');assert.deepEqual(entry.answers,{extra:'yes',next:'no'});assert.equal(entry.remaining,'');
 r=await f.submit('short-optional-reason',{questionnaireVersion:3,answers:{extra:'no',next:'yes'},outcome:'blocked',reason:'',work:'',remaining:''});assert.equal(r.http,200,JSON.stringify(r));entry=r.entries.find(e=>e.id==='short-optional-reason');assert.equal(entry.reason,'');assert.equal(entry.answers.next,'yes');assert.equal(entry.remaining,'');f.env.sqlite.close();
});

test('Manager review queue includes pending and returned reports, then 100% work until completion',async()=>{
 const f=await setup();try{
  const queue=()=>f.call('/api/jobs?state=all&attention=closeoutReview');
  assert.deepEqual((await queue()).jobs,[]);
  assert.equal((await f.call('/api/jobs?state=all&attention=closeoutReview',people.worker)).http,403);
  let r=await f.call('/api/jobs/a/time/actions',people.owner,'POST',{operationId:'queue-start',action:'work',at:Date.now()-60000,workers:[{userId:people.worker.id,version:0}]});assert.equal(r.http,200,JSON.stringify(r));
  r=await f.submit('queue-submit',{percent:100,completionVersion:0,outcome:'finished',remaining:''});assert.equal(r.http,200,JSON.stringify(r));assert.deepEqual((await queue()).jobs.map(j=>j.id),['a']);
  assert.equal((await f.call('/api/jobs/a/status',people.owner,'PATCH',{version:(await f.current()).version,status:'done'})).http,409);
  r=await f.call('/api/jobs/a/closeout',people.owner,'PATCH',{id:'queue-submit',operationId:'queue-return',version:1,state:'returned',note:'Doplnění'});assert.equal(r.http,200);assert.deepEqual((await queue()).jobs.map(j=>j.id),['a']);
  r=await f.submit('queue-correct',{replacesId:'queue-submit',outcome:'finished',remaining:''});assert.equal(r.http,200,JSON.stringify(r));
  r=await f.call('/api/jobs/a/closeout',people.owner,'PATCH',{id:'queue-correct',operationId:'queue-approve',version:1,state:'approved'});assert.equal(r.http,200);
  assert.deepEqual((await queue()).jobs.map(j=>j.id),['a']);assert.equal((await f.current()).closeoutPending,0);
  assert.equal((await f.call('/api/jobs/a/status',people.owner,'PATCH',{version:(await f.current()).version,status:'done'})).http,200);
  assert.deepEqual((await queue()).jobs,[]);
 }finally{f.env.sqlite.close();}
});

test('Daily closeout captures the common material summary once, preserves prior reports, and creates no consumption',async()=>{
 const f=await setup();
 try{
  const source={stockDocumentId:'service:a',materials:[{name:'QA potrubí',quantity:5,unit:'m'}],confirmed:false};
  f.env.sqlite.prepare("INSERT INTO settings(key,value,version) VALUES('document-source:a',?,1)").run(JSON.stringify(source));
  let current=await f.call('/api/jobs/a/closeout',people.worker);
  assert.deepEqual(current.materialSummary,{text:'QA potrubí 5 m',count:1});
  let saved=await f.submit('summary-one',{questionnaireVersion:3,answers:{extra:'no'},material:'stale local data'});
  assert.equal(saved.http,200,JSON.stringify(saved));assert.equal(saved.entries[0].material,'QA potrubí 5 m');assert.equal(saved.entries[0].materialScope,'job-summary');
  const dates=(await f.current()).closeoutPendingDays;assert.deepEqual(dates,[saved.entries[0].date]);
  f.env.sqlite.prepare("UPDATE settings SET value=?,version=2 WHERE key='document-source:a'").run(JSON.stringify({...source,materials:[{name:'QA potrubí',quantity:7,unit:'m'}]}));
  current=await f.call('/api/jobs/a/closeout',people.worker);
  assert.equal(current.materialSummary.text,'QA potrubí 7 m');assert.equal(current.entries[0].material,'QA potrubí 5 m');
  assert.equal(f.env.sqlite.prepare('SELECT count(*) n FROM stock_consumptions').get().n,0);
 }finally{f.env.sqlite.close();}
});
