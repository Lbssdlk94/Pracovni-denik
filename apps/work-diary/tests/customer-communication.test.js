import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
import {communicationEventsMarkup} from '../web/customer-communication-ui.js';
const ctx={waitUntil:p=>p.catch(()=>{})};
const call=(e,path,actor=people.owner,method='GET',data,headers={})=>api(request(path,actor,method,data,headers),e,ctx);
const ok=async(...args)=>{const r=await call(...args);assert.equal(r.status,200,await r.clone().text());return r.json();};
const base='/api/customers/c1/communication';
const now=()=>Date.now()-60_000;
const activity=(kind,other={})=>({version:0,operationId:'op-'+kind,kind,discipline:'irrigation',occurredAt:now(),state:kind==='email_draft'?'draft':kind==='task'?'planned':'completed',subject:'QA '+kind,content:'synthetic only',...other});
async function setup(){
 const e=environment();await ok(e,'/api/me');
 for(const role of ['worker','reader','admin']){await ok(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role});await ok(e,'/api/me',people[role]);}
 for(const id of ['c1','c2'])await ok(e,'/api/customers/'+id,people.owner,'PUT',{version:0,name:'QA '+id,email:id+'@example.invalid',phones:[],addresses:[],contacts:[{id:'contact-'+id,name:'QA Contact '+id,email:'contact-'+id+'@example.invalid'}]});
 let garden=e.sqlite.prepare("SELECT id FROM gardens WHERE customer_id='c1'").get().id;
 const job=(id,customer,disc,at)=>e.sqlite.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,customer_id,garden_id,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by,planned_start) VALUES(?,?,'','',?,?,?,?,?,?,?,'confirmed',?,?,?,'owner-id','owner-id','08:00')").run(id,id,people.worker.id,'QA',JSON.stringify([people.worker.id]),customer,customer==='c1'?garden:null,'2026-12-11','planned',disc,at,at+1000);
 // These records are local in-memory synthetic data. No geocoding, email or outside service calls.
 job('job-irrigation','c1','irrigation',Date.parse('2026-10-02T12:00:00Z'));job('job-garden','c1','garden',Date.parse('2026-10-03T12:00:00Z'));job('other-job','c2','irrigation',now());
 return {e,garden};
}
test('Canonical timeline has chronological company/type filters, source links and stable paging',async()=>{const {e,garden}=await setup();try{
 const at=Date.parse('2026-10-04T09:00:00Z');
 e.sqlite.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,created_at,updated_at) VALUES('shift','owner-id','QA',?,?, 'unavailable',?,?)").run(at-3600000,at+7200000,at,at);
 e.sqlite.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,version,approval,created_by,created_at,updated_by,updated_at) VALUES('interval','job-irrigation','owner-id','QA person','work',?,?,'shift',1,'approved','owner-id',?,'owner-id',?)").run(at,at+3600000,at,at);
 const invoice={title:'QA faktura',reference:'QA-1',direction:'income',amountMinor:123400,paidMinor:1200,invoice:{number:'QA-1'}};
 e.sqlite.prepare("INSERT INTO office_finance(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at) VALUES('qa-bill','bill','owner-id','irrigation','job-irrigation','open',?,'bill-op',?,?)").run(JSON.stringify(invoice),at,at);
 const p={title:'QA platba',date:'2026-10-04',direction:'income',amountMinor:1200,method:'cash'};
 e.sqlite.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,job_id,status,data,version,created_at,updated_at,updated_by,operation_id) VALUES('payment','money','owner-id','irrigation','job-irrigation','paid',?,1,?,?,'owner-id','payment-op')").run(JSON.stringify(p),at,at);
 const doc={id:'form1',jobId:'job-irrigation',template:{kind:'protocol',name:'QA servisní doklad'},createdAt:at,updatedAt:at+1000,authorName:'QA'};
 e.sqlite.prepare("INSERT INTO settings(key,value,version) VALUES('job-form:job-irrigation:form1',?,1)").run(JSON.stringify(doc));
 e.sqlite.prepare("INSERT INTO work_inquiries(id,name,phone,email,address,description,status,discipline,customer_id,garden_id,job_id,created_at,updated_at,version,created_by) VALUES('inq','QA inquiry','','','','QA description','new','irrigation','c1',?,'job-irrigation',?,?,1,'owner-id')").run(garden,at,at);
 e.sqlite.prepare("INSERT INTO work_inquiry_events(id,inquiry_id,kind,actor_id,summary,created_at) VALUES('evt','inq','status','owner-id','Stav: QA.',?)").run(at+1);
 await ok(e,base+'/call',people.owner,'PUT',activity('call',{jobId:'job-irrigation',gardenId:garden,inquiryId:'inq'}));
 for(let i=0;i<42;i++)await ok(e,base+'/note-'+i,people.owner,'PUT',activity('note',{operationId:'note-op-'+i,occurredAt:at}));
 const first=await ok(e,base+'?choices=1');assert.equal(first.events.length,40);assert(first.nextCursor);assert.equal(first.choices.jobs.length,2);
 const second=await ok(e,base+'?after='+encodeURIComponent(first.nextCursor));const combined=[...first.events,...second.events];
 assert.equal(new Set(combined.map(r=>r.eventId)).size,combined.length);assert.equal(combined.some(r=>r.jobId==='other-job'),false);
 for(let i=1;i<combined.length;i++)assert(combined[i-1].at>=combined[i].at);
 for(const type of ['job','planned_visit','work','invoice','payment','document','inquiry','call'])assert(combined.some(r=>r.type===type),type);
 assert.equal(combined.find(r=>r.eventId==='payment:payment').extra.amountMinor,1200);
 assert.equal(combined.find(r=>r.eventId==='job:job-irrigation').at,Date.parse('2026-10-02T12:00:00Z'));
 const gardenOnly=await ok(e,base+'?company=garden');assert(gardenOnly.events.every(r=>r.discipline==='garden'));
 const period=await ok(e,base+'?type=payment&from=2026-10-04&through=2026-10-04&job=job-irrigation');assert.equal(period.events.length,1);
 const filtered=await ok(e,base+'?inquiry=inq&garden='+encodeURIComponent(garden));assert(filtered.events.every(r=>r.inquiryId==='inq'&&r.gardenId===garden));
 }finally{e.sqlite.close();}
});
test('Manual activities idempotent, links and completion are validated, edits audited',async()=>{const {e}=await setup();try{
 const b=activity('task',{jobId:'job-garden',discipline:'garden',assigneeId:people.worker.id,nextDueAt:Date.now()+86400000});
 const first=await ok(e,base+'/task',people.owner,'PUT',b);assert.equal(first.activity.version,1);
 assert.equal((await ok(e,base+'/task',people.owner,'PUT',b)).replayed,true);
 assert.equal((await call(e,base+'/task',people.owner,'PUT',{...b,content:'different'})).status,409);
 const completed=await ok(e,base+'/task',people.owner,'PUT',{...b,state:'completed',version:1,operationId:'task-complete'});assert.equal(completed.activity.version,2);
 assert.equal(e.sqlite.prepare("SELECT count(*) n FROM customer_activity_audit WHERE activity_id='task'").get().n,2);
 assert.equal((await call(e,base+'/task',people.owner,'PUT',{...b,state:'planned',version:1,operationId:'old-version'})).status,409);
 assert.equal((await call(e,base+'/different-customer',people.owner,'PUT',activity('note',{jobId:'other-job'}))).status,400);
 assert.equal((await call(e,base+'/cross-company',people.owner,'PUT',activity('call',{jobId:'job-garden'}))).status,400);
 assert.equal((await call(e,base+'/future-call',people.owner,'PUT',activity('call',{occurredAt:Date.now()+86400000}))).status,400);
 assert.equal((await call(e,base+'/no-assignee',people.owner,'PUT',activity('task'))).status,400);
 const both=await ok(e,base+'/shared',people.owner,'PUT',activity('note',{discipline:'both',jobId:'job-garden'}));assert.equal(both.activity.discipline,'both');assert.match(communicationEventsMarkup((await ok(e,base+'?company=both')).events,String),/Obojí/);
 }finally{e.sqlite.close();}
});
test('Private drafts and role previews do not broaden existing access; email content requires explicit future transport',async()=>{const {e}=await setup();try{
 const draft=activity('email_draft',{recipients:['qa@example.invalid'],cc:['copy@example.invalid'],content:'<script>synthetic plain text</script>'});
 const first=await ok(e,base+'/mail',people.owner,'PUT',draft);
 assert.equal(first.activity.state,'draft');
 assert.equal((await ok(e,base,people.admin)).events.some(r=>r.type==='email_draft'),false);
 assert.equal((await call(e,base+'/mail',people.admin)).status,404);
 assert.equal((await call(e,base+'/mail',people.admin,'PUT',{...draft,operationId:'admin-op'})).status,409);
 assert.equal((await call(e,base,people.reader)).status,403);
 assert.equal((await call(e,base,people.worker)).status,403);
 assert.equal((await call(e,base,people.owner,'GET',undefined,{'x-work-diary-preview-role':'worker'})).status,403);
 assert.equal((await call(e,base+'/mail',people.owner,'PUT',{...draft,version:1,state:'recorded_sent',operationId:'send-attempt'})).status,400);
 assert.equal((await call(e,base+'/mail',people.owner,'POST',{})).status,405);
 const data=await ok(e,base+'?type=email_draft');assert.equal(data.events.length,1);
 const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const markup=communicationEventsMarkup(data.events,escape);assert(markup.includes('&lt;script&gt;'));assert(!markup.includes('<script>'));
 }finally{e.sqlite.close();}
});
