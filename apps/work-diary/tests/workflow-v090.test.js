import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})},op=()=>crypto.randomUUID();
test('Inquiry through scheduled work, time, shared stock, report, completion, payment and customer history; replay stays single',async()=>{
 const e=environment();const call=(path,p=people.owner,method='GET',body)=>api(request(path,p,method,body),e,ctx);
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));for(const role of ['worker','reader']){await ok(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call('/api/me',people[role]));}
  await ok(await call('/api/inquiries/qa-flow',people.owner,'PUT',{name:'QA zákazník',phone:'777111333',description:'QA servis',discipline:'irrigation',version:0}));
  let inquiry=(await ok(await call('/api/inquiries'))).inquiries.find(r=>r.id==='qa-flow');
  inquiry=(await ok(await call('/api/inquiries/qa-flow/claim',people.owner,'POST',{version:inquiry.version}))).inquiry;
  const input={version:inquiry.version,mode:'new',job:{title:'QA servis',jobType:'service',assignedTo:people.worker.id}};
  const converted=await ok(await call('/api/inquiries/qa-flow/convert',people.owner,'POST',input));
  const jobId=converted.inquiry.jobId,customerId=converted.inquiry.customerId,jp='/api/jobs/'+jobId;
  assert.ok(jobId&&customerId);assert.equal((await call('/api/inquiries/qa-flow/convert',people.owner,'POST',input)).status,409);
  let job=(await ok(await call(jp))).job;
  const day='2026-12-08',changes=[{id:jobId,version:job.version,dueDate:day,plannedStart:'09:00',estimatedMinutes:60}],schedule=await ok(await call('/api/jobs/schedule',people.owner,'POST',{operationId:op(),changes}));
  await ok(await call('/api/jobs/schedule',people.owner,'POST',{operationId:op(),changes,commit:true,previewRevision:schedule.revision}));
  job=(await ok(await call(jp))).job;assert.equal(job.dueDate,day);assert.equal(job.customerId,customerId);
  // Synthetic historical measured work; never use actual employee data.
  const start=Date.UTC(2026,11,8,8);
  e.sqlite.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,created_at,updated_at) VALUES(?,?,?,?,?,'manual',?,?)").run('shift-flow',people.worker.id,'QA technician',start,start+120*60000,start,start);
  e.sqlite.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES(?,?,?,?,'work',?,?,?,?,?,?,?)").run('work-flow',jobId,people.worker.id,'QA technician',start,start+75*60000,'shift-flow',people.owner.id,start,people.owner.id,start);
  await ok(await call('/api/materials/catalog/items/mc_i_flow',people.owner,'PUT',{version:0,name:'QA potrubí',categoryId:'mc_i_material-category-pipes',sku:'QA-FLOW',unit:'m',priceMinor:1000,purchasePriceMinor:500,currency:'CZK',active:true,company:'both'}));
  await ok(await call('/api/stock/warehouses/flow-van',people.owner,'PUT',{version:0,name:'QA vozidlo',kind:'other',responsibleId:people.worker.id,company:'both',active:true,operationId:op()}));
  await ok(await call('/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'receipt',targetId:'flow-van',items:[{itemId:'mc_i_flow',quantity:10}]}));
  await ok(await call('/api/pricing',people.owner,'PUT',{version:0,items:[],levels:[{id:'qa-level',name:'QA sleva',company:'irrigation',discounts:{material:1000},active:true}]}));
  await ok(await call('/api/pricing/customers/'+customerId,people.owner,'PUT',{version:0,company:'irrigation',levelId:'qa-level'}));
  await ok(await call('/api/checklists/completion-rules?discipline=irrigation&jobType=service',people.owner,'PUT',{version:0,required:['time','materials','report']}));
  const form=async (id,templateId)=>(await ok(await call(jp+'/forms',people.worker,'POST',{id,templateId,documentSystem:2,operationId:op()}))).documents.find(d=>d.id===id);
  let a=await form('flow-internal','internal'),b=await form('flow-working','working');
  assert.deepEqual(a.time.filter(t=>t.actualMinutes).map(t=>[t.actualMinutes,t.billedMinutes]),[[75,90]]);
  const body={version:a.version,sourceVersion:a.sourceVersion,operationId:op(),answers:{...a.answers,work:'QA hotovo',materials:[{itemId:'mc_i_flow',itemVersion:1,quantity:2.125,warehouseId:'flow-van'}]},submit:true};
  await ok(await call(jp+'/forms/'+a.id,people.worker,'PUT',body));await ok(await call(jp+'/forms/'+a.id,people.worker,'PUT',body));
  b=(await ok(await call(jp+'/forms',people.worker))).documents.find(d=>d.id===b.id);
  assert.equal(b.answers.materials[0].quantity,2.125);assert.equal(b.answers.materials[0].priceMinor,900);
  b=(await ok(await call(jp+'/forms/'+b.id,people.worker,'PUT',{version:b.version,sourceVersion:b.sourceVersion,operationId:op(),answers:b.answers,submit:true}))).document;
  b=(await ok(await call(jp+'/forms/'+b.id,people.owner,'PUT',{version:b.version,sourceVersion:b.sourceVersion,operationId:op(),answers:b.answers,documentAction:'approve'}))).document;
  assert.equal(b.reviewState,'approved');
  const balance=(await ok(await call('/api/stock',people.worker))).items.find(r=>r.warehouseId==='flow-van'&&r.itemId==='mc_i_flow');
  assert.equal(balance.quantity,7.875);
  const p=await ok(await call(jp+'/checklist-completion',people.worker));assert.equal(p.canComplete,true,JSON.stringify(p.missing));
  job=(await ok(await call(jp))).job;await ok(await call(jp+'/status',people.worker,'PATCH',{version:job.version,status:'done'}));
  const payment={jobId,operationId:op(),payments:[{method:'cash',amountMinor:1900,date:day,formId:b.id}]};
  await ok(await call('/api/job-payments',people.worker,'POST',payment));await ok(await call('/api/job-payments',people.worker,'POST',payment));
  const h=await ok(await call('/api/customers/'+customerId+'/history'));assert.equal(h.jobs.length,1);assert.equal(h.jobs[0].id,jobId);assert.equal(h.jobs[0].receivedMinor,1900);assert.equal(h.inquiries[0].id,'qa-flow');
  const hw=await ok(await call('/api/customers/'+customerId+'/history',people.worker));assert.equal(hw.jobs[0].id,jobId);assert.equal(Object.hasOwn(hw.jobs[0],'receivedMinor'),false);assert.deepEqual(hw.inquiries,[]);
  assert.equal((await call('/api/customers/'+customerId+'/history',people.reader)).status,404);
 }finally{e.sqlite.close();}
});
