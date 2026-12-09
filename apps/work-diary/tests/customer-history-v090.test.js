import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';
import {customerHistoryMarkup} from '../web/customers-ui.js';
const ctx={waitUntil:p=>p.catch(()=>{})};
const call=(e,path,p=people.owner,method='GET',data,headers={})=>api(request(path,p,method,data,headers),e,ctx);
const get=async(e,path,p=people.owner,headers={})=>{const r=await call(e,path,p,'GET',undefined,headers);assert.equal(r.status,200,await r.clone().text());return r.json();};
const customer={version:0,name:'QA customer',phones:[],addresses:[],billing:{name:'QA customer'}};
async function setup(){
 const e=environment();await get(e,'/api/me');
 for(const role of ['worker','reader','admin']){const r=await call(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role});assert.equal(r.status,200,await r.text());await get(e,'/api/me',people[role]);}
 for(const id of ['c1','c2']){const r=await call(e,'/api/customers/'+id,people.owner,'PUT',{...customer,name:'QA '+id});assert.equal(r.status,200,await r.text());}
 const db=e.sqlite,now=Date.now();
 const job=(id,who,customerId='c1',updated=now,disc='irrigation')=>db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,customer_id,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by) VALUES(?,?, '', '', ?, ?, ?, ?, '', 'planned','confirmed',?,?,?,'owner-id','owner-id')").run(id,id,who,who,JSON.stringify([who]),customerId,disc,now,updated);
 job('own-job',people.worker.id,'c1',now,null);job('other-job',people.admin.id);job('private-customer',people.admin.id,'c2');
 const bill={title:'QA Faktura',direction:'income',amountMinor:60000,paidMinor:20000,dueDate:'2026-12-08',counterparty:'QA',reference:'F1'};
 db.prepare("INSERT INTO office_finance(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at) VALUES('qa-bill','bill','owner-id','irrigation','own-job','open',?,'qa-bill-op',?,?)").run(JSON.stringify(bill),now,now);
 // Canonical received payment only; an issued open invoice is not a second receipt.
 const response=await call(e,'/api/job-payments',people.worker,'POST',{jobId:'own-job',operationId:'qa-payment',payments:[{method:'cash',amountMinor:20000,date:'2026-12-08'}]});assert.equal(response.status,200,await response.text());
 return {e,job};
}
test('customer history links only accessible jobs and keeps canonical payments separate from expected revenue',async()=>{const {e}=await setup();try{
 const owner=await get(e,'/api/customers/c1/history');assert.equal(owner.jobs.length,2);const own=owner.jobs.find(j=>j.id==='own-job');assert.equal(own.receivedMinor,20000);assert.equal(own.outstandingMinor,40000);
 assert.equal(owner.hasInquiries,true);assert.equal(owner.hasFinancialHistory,true);
 const worker=await get(e,'/api/customers/c1/history',people.worker);assert.deepEqual(worker.jobs.map(j=>j.id),['own-job']);assert.equal(worker.hasFinancialHistory,false);assert.equal(worker.hasInquiries,false);assert.ok(!Object.hasOwn(worker.jobs[0],'receivedMinor'));assert.deepEqual(worker.inquiries,[]);
 assert.equal((await call(e,'/api/customers/c2/history',people.worker)).status,404);assert.equal((await call(e,'/api/customers/c1/history',people.reader)).status,404);
 const preview=await get(e,'/api/customers/c1/history',people.owner,{'x-work-diary-preview-role':'worker'});assert.deepEqual(preview.jobs,[]);assert.equal(preview.hasFinancialHistory,false);
}finally{e.sqlite.close();}});
test('customer history uses bounded stable cursor and never includes another customer',async()=>{const {e,job}=await setup();try{
 for(let i=0;i<45;i++)job('qa-job-'+String(i).padStart(2,'0'),people.worker.id);
 const first=await get(e,'/api/customers/c1/history');assert.equal(first.jobs.length,40);assert.ok(first.nextCursor);
 const last=await get(e,'/api/customers/c1/history?after='+encodeURIComponent(first.nextCursor));assert.equal(last.jobs.length,7);assert.equal(last.nextCursor,null);
 const ids=[...first.jobs,...last.jobs].map(x=>x.id);assert.equal(new Set(ids).size,47);assert.ok(!ids.includes('private-customer'));
 assert.equal((await call(e,'/api/customers/c1/history?after=not-json')).status,400);
}finally{e.sqlite.close();}});
test('customer history UI escapes names, presents own linked actions, and hides management money',()=>{
 const history={jobs:[{id:'job-1',title:'<script>unsafe</script>',status:'done',discipline:'irrigation',dueDate:'2026-12-08',serviceDate:'2026-12-08',photoCount:2,receivedMinor:20000,outstandingMinor:40000}],inquiries:[{id:'inquiry-1',number:'M-1',status:'new',serviceType:'service'}],hasInquiries:true,nextCursor:'more'};
 const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const manager=customerHistoryMarkup(history,esc,{canManage:true});assert.ok(manager.includes('&lt;script&gt;'));assert.ok(manager.includes('data-history-view="photos"'));assert.ok(manager.includes('data-history-view="payments"'));assert.ok(manager.includes('data-history-inquiry="inquiry-1"'));assert.ok(manager.includes('data-history-more="jobs"'));
 const worker=customerHistoryMarkup(history,esc,{canManage:false});assert.ok(worker.includes('data-history-view="overview"'));assert.ok(!worker.includes('data-history-view="payments"'));assert.ok(!worker.includes('data-history-inquiry'));
});

test('shared customer history separates Dr. Závlaha and Dr. Garden and only managers see linked inquiries',async()=>{const {e,job}=await setup();try{
 const db=e.sqlite,now=Date.now();
 db.exec("UPDATE jobs SET discipline='irrigation' WHERE id='own-job'");
 job('garden-job',people.worker.id,'c1',now,'garden');
 const inquiry=db.prepare("INSERT INTO work_inquiries(id,name,description,discipline,status,created_at,updated_at,created_by,customer_id,service_type) VALUES(?,?,'QA',?,'new',?,?,'owner-id','c1','service')");
 inquiry.run('irr-inquiry','QA irrigation','irrigation',now,now);inquiry.run('garden-inquiry','QA garden','garden',now,now);inquiry.run('both-inquiry','QA both','both',now,now);
 db.exec("INSERT INTO workspaces VALUES('pair','preparing',1,1,1)");
 const installation=db.prepare("SELECT instance_id FROM installation_state WHERE singleton='primary'").get().instance_id;
 db.prepare("INSERT INTO workspace_organizations VALUES('source-org','pair',?,'irrigation','QA irrigation')").run(installation);
 db.prepare("INSERT INTO workspace_organizations VALUES('garden-org','pair','inst-garden-isolated-test','garden','QA garden')").run();
 for(const role of ['owner','admin','worker','reader']){
  const p=db.prepare('SELECT * FROM members WHERE user_id=?').get(people[role].id);
  db.prepare("INSERT INTO workspace_identity_aliases VALUES(?,?,?,?,?,?,?,?, 'original')").run(installation,p.user_id,p.user_id,p.role,p.email,p.name,people.owner.id,1);
  db.prepare('INSERT INTO workspace_member_grants VALUES(?,?,?)').run(p.user_id,'source-org',p.role);
  db.prepare('INSERT INTO member_disciplines VALUES(?,?)').run(p.user_id,role==='reader'?'garden':'irrigation');
  db.prepare("INSERT INTO workspace_entity_versions(entity,entity_id) VALUES('member',?)").run(p.user_id);
 }
 for(const disc of ['irrigation','garden'])db.prepare('INSERT INTO customer_disciplines VALUES(?,?)').run('c1',disc);
 db.prepare("INSERT INTO workspace_entity_versions(entity,entity_id) VALUES('customer','c1')").run();
 db.exec("UPDATE workspaces SET state='active'");
 const manager=await get(e,'/api/customers/c1/history',people.owner,{'x-work-discipline':'garden'});assert.deepEqual(manager.jobs.map(j=>j.id),['garden-job']);assert.deepEqual(manager.inquiries.map(i=>i.id).sort(),['both-inquiry','garden-inquiry']);
 const worker=await get(e,'/api/customers/c1/history',people.worker,{'x-work-discipline':'all'});assert.deepEqual(worker.jobs.map(j=>j.id),['own-job']);assert.deepEqual(worker.inquiries,[]);assert.equal(worker.hasInquiries,false);
 assert.equal((await call(e,'/api/customers/c1/history',people.worker,'GET',undefined,{'x-work-discipline':'garden'})).status,403);
}finally{e.sqlite.close();}});

test('job history reuses actual event sources, scopes completion and handoff history, and hides unrelated jobs',async()=>{const {e}=await setup();try{
 const db=e.sqlite,now=Date.now();
 const completion=db.prepare("INSERT INTO job_completion_events(id,job_id,actor_id,actor_name,at,day,kind,base_version,before_value,value,note,request_hash,valid) VALUES(?,?,?, ?,?,'2026-12-08','estimate',0,NULL,20,?,'qa',1)");
 completion.run('own-estimate','own-job',people.worker.id,'QA worker',now,'vlastní test');completion.run('manager-estimate','own-job',people.admin.id,'QA manager',now+1,'interní hodnotící poznámka');completion.run('other-estimate','other-job',people.admin.id,'QA manager',now+2,'mimo zakázku');
 db.prepare("INSERT INTO job_handoff_events(id,job_id,user_id,revision,status,note,kind,actor_id,actor_name,at) VALUES('own-handoff','own-job',?,1,'accepted','','response',?,'QA worker',?)").run(people.worker.id,people.worker.id,now+3);
 const owner=await get(e,'/api/jobs/own-job/history');assert.deepEqual(owner.items.map(i=>i.id),['handoff:own-handoff','completion:manager-estimate','completion:own-estimate']);assert.ok(owner.job.version>=1);
 const worker=await get(e,'/api/jobs/own-job/history',people.worker);assert.deepEqual(worker.items.map(i=>i.id),['handoff:own-handoff','completion:own-estimate']);assert.ok(!JSON.stringify(worker).includes('interní hodnotící poznámka'));
 assert.equal((await call(e,'/api/jobs/other-job/history',people.worker)).status,404);
 assert.equal((await call(e,'/api/jobs/own-job/history?after=broken')).status,400);
}finally{e.sqlite.close();}});
