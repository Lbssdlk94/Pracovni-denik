import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})};
const call=(env,path,person=people.owner,method='GET',data)=>api(request(path,person,method,data),env,ctx);
async function setup(){const env=environment();await call(env,'/api/me');for(const role of ['worker','admin','reader']){await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role});await call(env,'/api/me',people[role]);}return env;}
test('Inquiry conversion creates exactly one unscheduled job and preserves contact details',async()=>{
 const env=await setup();
 const data={version:0,name:'Jan Novák',phone:'123456789',email:'jan@example.cz',address:'Plzeň',description:'Závlaha zahrady'};
 assert.equal((await call(env,'/api/inquiries/inquiry-one',people.worker,'PUT',data)).status,403);
 assert.equal((await call(env,'/api/inquiries/inquiry-one',people.owner,'PUT',data)).status,200);
 assert.equal((await call(env,'/api/inquiries',people.reader)).status,403);
 const conversion={version:1,jobType:'installation'};
 const first=await call(env,'/api/inquiries/inquiry-one',people.owner,'POST',conversion);
 assert.equal(first.status,200,await first.clone().text());
 const item=(await first.json()).item;assert.equal(item.status,'converted');assert.ok(item.jobId);
 const again=await call(env,'/api/inquiries/inquiry-one',people.admin,'POST',conversion);assert.equal(again.status,200);assert.equal((await again.json()).item.jobId,item.jobId);
 const jobs=await(await call(env,'/api/jobs?state=all')).json();
 assert.equal(jobs.jobs.length,1);const job=jobs.jobs[0];
 assert.equal(job.id,item.jobId);assert.equal(job.jobType,'installation');assert.equal(job.dueDate,'');assert.equal(job.customerName,data.name);assert.equal(job.assignedTo,'');assert.ok(job.description.includes(data.phone));
 env.sqlite.close();
});
test('Finance writes are role-scoped, worker purchases pending and approvals versioned',async()=>{
 const env=await setup(),base={version:0,date:'2026-12-01',title:'Materiál',amountMinor:12345};
 assert.equal((await call(env,'/api/finances/purchase-1',people.worker,'PUT',{...base,kind:'purchase'})).status,200);
 assert.equal((await call(env,'/api/finances/income-1',people.worker,'PUT',{...base,kind:'income'})).status,403);
 assert.equal((await call(env,'/api/finances/income-1',people.owner,'PUT',{...base,kind:'income'})).status,200);
 assert.equal((await call(env,'/api/finances/advance-1',people.admin,'PUT',{...base,kind:'advance',userId:people.worker.id})).status,200);
 assert.equal((await call(env,'/api/finances/bad',people.owner,'PUT',{...base,kind:'expense',amountMinor:-1})).status,400);
 assert.equal((await call(env,'/api/finances',people.reader)).status,403);
 assert.equal((await call(env,'/api/finances/income-1',people.worker)).status,404);
 let own=(await(await call(env,'/api/finances?month=2026-12',people.worker)).json()).items;assert.equal(own.length,2);assert.equal(own.find(x=>x.kind==='purchase').status,'pending');
 assert.equal((await call(env,'/api/finances/purchase-1',people.worker,'PATCH',{version:1,status:'approved'})).status,403);
 assert.equal((await call(env,'/api/finances/purchase-1',people.admin,'PATCH',{version:1,status:'approved'})).status,200);
 assert.equal((await call(env,'/api/finances/purchase-1',people.owner,'PATCH',{version:1,status:'rejected'})).status,409);
 own=(await(await call(env,'/api/finances?month=2026-12',people.worker)).json()).items;assert.equal(own.find(x=>x.kind==='purchase').status,'approved');
 env.sqlite.close();
});
