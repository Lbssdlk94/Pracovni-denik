import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})},rules='/api/checklists/completion-rules?discipline=irrigation&jobType=service';
const jobPath='/api/jobs/check',progressPath=jobPath+'/checklist-completion';
const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
async function scenario(fn){
 const env=environment(),originalFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('External network disabled in isolated tests');};
 const call=async(path,p=people.owner,method='GET',b)=>{const r=await api(request(path,p,method,b),env,ctx);return {http:r.status,...await r.json()};};
 const getJob=async()=>{const r=await call(jobPath);ok(r);return r.job;};
 try{ok(await call('/api/me'));for(const role of ['worker','admin','reader']){ok(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role}));ok(await call('/api/me',people[role]));}ok(await call(jobPath,people.owner,'PUT',{version:0,title:'Test job',jobType:'service',assignedTo:people.worker.id,status:'planned'}));await fn({env,call,getJob});}
 finally{env.sqlite.close();globalThis.fetch=originalFetch;}
}
test('Legacy jobs unchanged; configured mandatory steps block every final entry point and not ending incomplete',()=>scenario(async({env,call,getJob})=>{
 let p=await call(progressPath,people.worker);ok(p);assert.equal(p.requiredCount,0);assert.equal(p.canComplete,true);
 assert.equal((await call(rules,people.worker,'PUT',{version:0,required:['time','photos']})).http,403);
 ok(await call(rules,people.owner,'PUT',{version:0,required:['time','photos','report']}));
 const j=await getJob();p=await call(progressPath,people.worker);ok(p);assert.equal(p.percent,0);assert.deepEqual(p.missing.map(x=>x.id),['time','photos','report']);
 for(const [path,method,body] of [[jobPath+'/status','PATCH',{version:j.version,status:'done'}],[jobPath,'PUT',{version:j.version,title:'Test job',status:'done'}],[jobPath+'/service','PUT',{version:j.version,operationId:'direct-service',complete:true,report:{date:new Date(Date.now()-86400000).toISOString().slice(0,10),work:'Test done'}}],['/api/jobs/new-done','PUT',{version:0,title:'New done',jobType:'service',assignedTo:people.worker.id,status:'done'}]]){
  const r=await call(path,people.owner,method,body);assert.equal(r.http,409,JSON.stringify(r));assert.equal(r.code,'checklist_completion_required',JSON.stringify(r));
 }
 assert.throws(()=>env.sqlite.prepare("UPDATE jobs SET status='done' WHERE id='check'").run(),/checklist_completion_required/);
 ok(await call(jobPath+'/closeout',people.worker,'POST',{version:(await getJob()).version,operationId:'partial',outcome:'continue',work:'Partly complete',photoIds:[]}));
 assert.notEqual((await getJob()).status,'done');
}));
test('Manager exceptions require an audit reason, exact scope, allowed missing step and job revision, then consumed pass',()=>scenario(async({env,call,getJob})=>{
 ok(await call(rules,people.owner,'PUT',{version:0,required:['photos','time']}));
 let p=await call(progressPath);ok(p);const input={operationId:'waive',reason:'Fixture exception',stepIds:['photos','time'],jobVersion:p.jobVersion,policyVersion:p.policyVersion};
 assert.equal((await call(progressPath+'/exception',people.worker,'POST',input)).http,403);
 assert.equal((await call(progressPath+'/exception',people.owner,'POST',{...input,reason:''})).http,400);
 assert.equal((await call(progressPath+'/exception',people.owner,'POST',{...input,stepIds:['bad']})).http,409);
 p=await call(progressPath+'/exception',people.owner,'POST',input);ok(p);assert.equal(p.canComplete,true);assert.equal(p.exceptions[0].reason,'Fixture exception');assert.equal(p.completedCount,2);
 assert.equal((await call(progressPath+'/exception',people.owner,'POST',input)).replayed,true);
 assert.equal((await call(progressPath+'/exception',people.owner,'POST',{...input,reason:'different'})).http,409);
 let done=await call(jobPath+'/status',people.owner,'PATCH',{version:p.jobVersion,status:'done'});ok(done);assert.equal(done.job.status,'done');
 assert.equal(env.sqlite.prepare("SELECT count(*) n FROM settings WHERE key='checklist-final-pass:check'").get().n,0);
 const history=env.sqlite.prepare("SELECT value FROM settings WHERE key='checklist-exception:check:waive'").get();assert.equal(JSON.parse(history.value).by,people.owner.id);
 // Reopening/any new job revision invalidates prior exception, without deleting audit history.
 ok(await call(jobPath,people.owner,'PUT',{version:done.job.version,title:'Test job',status:'planned'}));
 p=await call(progressPath);ok(p);assert.equal(p.canComplete,false);
}));
test('Published, applicable checklist proof and notifications are scoped and deduplicated; concurrent evidence revocation fails atomically',()=>scenario(async({env,call,getJob})=>{
 const template={id:'required-check',version:0,name:'Kontrola',kind:'checklist',active:true,required:true,automatic:false,stage:'finish',company:'irrigation',jobTypes:['service'],questions:[{id:'inspection',label:'Kontrola provedena',type:'yesno',required:true,completion:'yes',proof:'inspection'}]};
 ok(await call('/api/forms/templates',people.owner,'PUT',template));ok(await call(rules,people.owner,'PUT',{version:0,required:['inspection']}));
 let p=await call(progressPath,people.worker);ok(p);assert.equal(p.requiredCount,2);
 ok(await call(progressPath+'/remind',people.worker,'POST',{}));ok(await call(progressPath+'/remind',people.worker,'POST',{}));
 assert.equal(env.sqlite.prepare("SELECT count(*) n FROM notifications WHERE kind='job_checklist'").get().n,1);
 const made=await call(jobPath+'/forms',people.worker,'POST',{action:'create',templateId:'required-check',operationId:'create-check'});ok(made);const d=made.documents.find(x=>x.templateId==='required-check');
 const incomplete=await call(jobPath+'/forms/'+d.id,people.worker,'PUT',{version:d.version,submit:true,answers:{inspection:'no'},operationId:'not-done'});ok(incomplete);assert.equal((await call(progressPath,people.worker)).canComplete,false);
 const submitted=await call(jobPath+'/forms/'+d.id,people.worker,'PUT',{version:incomplete.document.version,submit:true,answers:{inspection:'yes'},operationId:'done-check'});ok(submitted);
 p=await call(progressPath,people.worker);ok(p);assert.equal(p.canComplete,true);
 const batch=env.DB.batch.bind(env.DB);let changed=false;env.DB.batch=async stmts=>{if(!changed){changed=true;env.sqlite.prepare("UPDATE settings SET value=json_set(value,'$.state','draft'),version=version+1 WHERE key=?").run('job-form:check:'+d.id);}return batch(stmts);};
 const r=await call(jobPath+'/status',people.owner,'PATCH',{version:(await getJob()).version,status:'done'});assert.equal(r.http,409,JSON.stringify(r));assert.equal((await getJob()).status,'planned');assert.equal(env.sqlite.prepare("SELECT count(*) n FROM settings WHERE key='checklist-final-pass:check'").get().n,0);
}));
test('Ready service report can satisfy report and signature in the same final transaction; unrelated company unaffected',()=>scenario(async({env,call,getJob})=>{
 ok(await call(rules,people.owner,'PUT',{version:0,required:['report','signature']}));
 const png='data:image/png;base64,'+Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1]).toString('base64');
 const j=await getJob(),date=new Date(Date.now()-86400000).toISOString().slice(0,10);
 const result=await call(jobPath+'/service',people.owner,'PUT',{version:j.version,operationId:'ready-service',complete:true,report:{date,work:'Synthetic report',customerSignature:png}});
 ok(result);assert.equal(result.job.status,'done');assert.equal(env.sqlite.prepare("SELECT count(*) n FROM settings WHERE key='checklist-final-pass:check'").get().n,0);
 // Enabling a policy for irrigation must not change a garden job or existing completed edit.
 ok(await call(jobPath,people.owner,'PUT',{version:result.job.version,title:'Edited done',status:'done'}));
 ok(await call('/api/jobs/garden',people.owner,'PUT',{version:0,title:'Garden test',jobType:'service',discipline:'garden',assignedTo:people.worker.id,status:'planned'}));
 // Legacy isolated fixture has no active workspace and deliberately leaves discipline null; seed the persisted shared-workspace value.
 env.sqlite.prepare("UPDATE jobs SET discipline='garden' WHERE id='garden'").run();
 const garden=(await call('/api/jobs/garden')).job;
 ok(await call('/api/jobs/garden/status',people.owner,'PATCH',{version:garden.version,status:'done'}));
}));
test('Explicitly recorded work, stock, photo, and canonical payment satisfy configured obligations',()=>scenario(async({env,call,getJob})=>{
 ok(await call(rules,people.owner,'PUT',{version:0,required:['time','materials','photos','payment']}));
 const now=Date.now(),at=now-3600000;
 const shift='shift-check';env.sqlite.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,review_state,created_at,updated_at) VALUES(?,?,?, ?,?,'captured','captured','approved',?,?)").run(shift,people.worker.id,'Fixture',at,now-1000,at,now);
 env.sqlite.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,approval,created_by,created_at,updated_by,updated_at) VALUES('time-check','check',?,?, 'work',?,?,?,'approved',?,?,?,?)").run(people.worker.id,'Fixture',at,now-1000,shift,people.owner.id,at,people.owner.id,now);
 env.sqlite.prepare("INSERT INTO stock_consumptions(document_id,line_key,job_id,item_id,warehouse_id,quantity_milli,tracked,tracked_milli,unit,item_name) VALUES('service:check','0','check','synthetic','',1000,0,0,'ks','Fixture')").run();
 env.sqlite.prepare("INSERT INTO service_photos(id,job_id,object_key,mime_type,size,name,sha256,status,created_at,created_by) VALUES('photo-check','check','fixture-photo','image/jpeg',4,'Fixture','sha','ready',?,?)").run(at,people.owner.id);
 ok(await call('/api/job-payments',people.worker,'POST',{operationId:'pay-check',jobId:'check',payments:[{method:'cash',amountMinor:1,date:new Date(Date.now()-86400000).toISOString().slice(0,10)}]}));
 const p=await call(progressPath,people.worker);ok(p);assert.equal(p.canComplete,true,JSON.stringify(p));
 ok(await call(jobPath+'/status',people.owner,'PATCH',{version:(await getJob()).version,status:'done'}));
}));
