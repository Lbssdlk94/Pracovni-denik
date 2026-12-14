import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './fixtures.mjs';
import {handleJobPayments} from '../worker/job-payments.js';
import {handleOfficeFinance} from '../worker/office-finance.js';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const h={fail,json:x=>x,body:r=>r.json(),validId:v=>{if(typeof v!=='string'||!/^[-\w]{1,100}$/.test(v))fail(400,'bad id');return v;},cleanText:(x,max,required)=>{if(typeof x!=='string'||x.length>max||required&&!x.trim())fail(400,'bad text');return x.trim();}};
const actor=(id,role)=>({user_id:id,role,name:id});
const owner=actor('manager','owner'),lead=actor('lead','admin'),tech=actor('tech','worker'),other=actor('other','worker'),reader=actor('reader','reader');
const date=new Date(Date.now()-86400000).toISOString().slice(0,10),req=(path,method='GET',b)=>new Request('https://test.invalid'+path,{method,headers:b?{'content-type':'application/json'}:{},body:b?JSON.stringify(b):undefined});
function setup(){
 const env=environment(),db=env.sqlite,now=Date.now();
 for(const m of [owner,lead,tech,other,reader])db.prepare('INSERT INTO members(user_id,email,name,role,created_at) VALUES(?,?,?,?,?)').run(m.user_id,m.user_id+'@example.test',m.name,m.role,now);
 for(const [id,who,discipline] of [['job','tech','garden'],['else','other','irrigation']])db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by) VALUES(?,?, '', '', ?, ?, ?, '', 'planned','confirmed',?,?,?,'manager','manager')").run(id,id,who,who,JSON.stringify([who]),discipline,now,now);
 const contract={title:'Cena',note:'',priceMinor:100000,depositMinor:0,extras:[]};
 const bill={title:'Faktura',direction:'income',amountMinor:60000,paidMinor:0,dueDate:date,counterparty:'Test',reference:'F1'};
 for(const [id,kind,status,d] of [['contract','contract','active',contract],['bill','bill','open',bill]])db.prepare("INSERT INTO office_finance(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at) VALUES(?,?,'manager','garden','job',?,?,?,?,?)").run(id,kind,status,JSON.stringify(d),'seed-'+id,now,now);
 db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)').run('job-form:job:report',JSON.stringify({id:'report',jobId:'job',template:{kind:'working',name:'Pracovní výkaz',questions:[]},answers:{},reviewState:'approved'}));
 const call=(p,m=owner,method='GET',b)=>handleJobPayments(req('/api/job-payments'+p,method,b),env,m,h);
 const finance=(p,m=owner,method='GET',b)=>handleOfficeFinance(req('/api/office-finance'+p,method,b),env,m,h);
 return {env,db,call,finance};
}
test('Combined job payments are canonical ledger entries once, invoices expected until linked, role scope and replay intact',async()=>{
 const f=setup();try{
  const before=await f.call('?jobId=job');assert.equal(before.summary.priceMinor,100000);assert.equal(before.summary.paidMinor,0);assert.equal(before.summary.invoiceOutstandingMinor,60000);
  await assert.rejects(f.call('?jobId=job',other),{status:404});
  await assert.rejects(f.call('?jobId=job',reader),{status:403});
  const payload={jobId:'job',operationId:'pay1',payments:[{method:'cash',amountMinor:10000,date,formId:'report'},{method:'card',amountMinor:20000,date,terminalId:'T1',formId:'report'}]};
  let r=await f.call('',tech,'POST',payload);assert.equal(r.items.length,2);assert.equal(r.summary.paidMinor,30000);assert.equal(r.summary.priceMinor,100000);assert.equal(r.summary.remainingMinor,70000);assert.equal(r.summary.unbilledMinor,null);assert.deepEqual(r.invoices,[]);
  r=await f.call('',tech,'POST',payload);assert.equal(r.replayed,true);assert.equal(r.items.length,2);
  await assert.rejects(f.call('',tech,'POST',{...payload,payments:[{...payload.payments[0],amountMinor:10001}]}),{status:409});
  await assert.rejects(f.call('',tech,'POST',{...payload,operationId:'bad-invoice',payments:[{...payload.payments[0],invoiceId:'bill'}]}),{status:403});
  await assert.rejects(f.call('',tech,'POST',{...payload,operationId:'bad-form',payments:[{...payload.payments[0],formId:'not-existing'}]}),{status:404});
  r=await f.call('',owner,'POST',{jobId:'job',operationId:'pay2',payments:[{method:'bank',amountMinor:20000,date,invoiceId:'bill'},{method:'cash',amountMinor:10000,date,invoiceId:'bill'}]});
  assert.equal(r.summary.paidMinor,60000);assert.equal(r.summary.remainingMinor,40000);assert.equal(r.summary.invoiceOutstandingMinor,30000);assert.equal(r.summary.unbilledMinor,10000);assert.equal(r.invoices[0].paidMinor,30000);
  const workerView=await f.call('?jobId=job',tech);assert.equal(workerView.summary.priceMinor,100000);assert.equal(workerView.summary.paidMinor,60000);assert.equal(workerView.summary.remainingMinor,40000);assert.equal(workerView.summary.invoiceOutstandingMinor,null);assert.equal(workerView.items.length,2);assert.ok(workerView.items.every(x=>x.ownerId==='tech'));assert.deepEqual(workerView.invoices,[]);
  const id=r.items.find(p=>p.ownerId==='tech'&&p.method==='card').id;
  await f.finance('/bill/action',owner,'POST',{operationId:'associate-card',action:'pay',paymentId:id,version:r.invoices[0].version});
  r=await f.call('?jobId=job');assert.equal(r.summary.paidMinor,60000);assert.equal(r.summary.invoiceOutstandingMinor,10000);assert.equal(r.items.find(p=>p.id===id).financeId,'bill');
  await assert.rejects(f.call('',owner,'POST',{jobId:'job',operationId:'over',payments:[{method:'bank',amountMinor:10001,date,invoiceId:'bill'}]}),{status:400});
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM office_records WHERE kind='money'").get().n,4);
  assert.equal((await f.finance('?month='+date.slice(0,7))).report.monthly[date.slice(0,7)].income,60000);
 }finally{f.db.close();}
});
test('Cash handovers reserve and reduce custody but never duplicate revenue; confirmation by the opposite side is idempotent',async()=>{
 const f=setup();try{
  await f.call('',tech,'POST',{jobId:'job',operationId:'cash',payments:[{method:'cash',amountMinor:50000,date}]});
  let r=await f.call('/cash',tech);assert.equal(r.balances[0].balanceMinor,50000);
  assert.equal((await f.call('/cash',other)).balances.length,0);
  const input={operationId:'hand',discipline:'garden',amountMinor:30000,note:'Předání pokladny'};
  r=await f.call('/cash',tech,'POST',input);assert.equal(r.balances[0].balanceMinor,50000);assert.equal(r.balances[0].availableMinor,20000);assert.equal(r.balances[0].pendingMinor,30000);assert.equal(r.handover[0].createdBy,'tech');assert.equal(r.handover[0].canConfirm,false);assert.equal((await f.call('/cash',owner)).handover[0].canConfirm,true);
  assert.equal((await f.call('/cash',tech,'POST',input)).replayed,true);
  await assert.rejects(f.call('/cash',tech,'POST',{...input,operationId:'too-much',amountMinor:20001}),{status:409});
  await assert.rejects(f.call('/cash/hand/confirm',tech,'POST',{operationId:'bad-confirm'}),{status:403});
  r=await f.call('/cash/hand/confirm',owner,'POST',{operationId:'confirm'});assert.equal(r.balances[0].balanceMinor,20000);assert.equal(r.balances[0].availableMinor,20000);assert.equal(r.balances[0].confirmedMinor,30000);assert.equal(r.handover[0].confirmedBy,'manager');
  assert.equal((await f.call('/cash/hand/confirm',owner,'POST',{operationId:'confirm'})).replayed,true);
  await assert.rejects(f.call('/cash/hand/confirm',owner,'POST',{operationId:'again'}),{status:409});
  assert.equal((await f.call('?jobId=job')).summary.paidMinor,50000);
  const managerInput={operationId:'manager-hand',ownerId:'tech',discipline:'garden',amountMinor:15000,note:'Převzal vedoucí'};
  r=await f.call('/cash',owner,'POST',managerInput);
  const pending=r.handover.find(h=>h.id==='manager-hand');assert.equal(pending.confirmationParty,'technician');assert.equal(pending.createdBy,'manager');assert.equal(pending.canConfirm,false);
  assert.equal(r.balances[0].balanceMinor,20000);assert.equal(r.balances[0].pendingMinor,15000);
  await assert.rejects(f.call('/cash/manager-hand/confirm',owner,'POST',{operationId:'manager-self'}),{status:403});
  await assert.rejects(f.call('/cash/manager-hand/confirm',lead,'POST',{operationId:'manager-other'}),{status:403});
  await assert.rejects(f.call('/cash/manager-hand/confirm',other,'POST',{operationId:'other-confirm'}),{status:404});
  r=await f.call('/cash',tech);assert.equal(r.handover.find(h=>h.id==='manager-hand').canConfirm,true);
  r=await f.call('/cash/manager-hand/confirm',tech,'POST',{operationId:'tech-confirm'});assert.equal(r.balances[0].balanceMinor,5000);assert.equal(r.balances[0].pendingMinor,0);
  assert.equal(r.balances[0].confirmedMinor,45000);assert.equal(r.handover.find(h=>h.id==='manager-hand').confirmedBy,'tech');
  assert.equal((await f.call('/cash/manager-hand/confirm',tech,'POST',{operationId:'tech-confirm'})).replayed,true);
  assert.equal((await f.finance('?month='+date.slice(0,7))).report.monthly[date.slice(0,7)].income,50000);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM office_records WHERE kind='money'").get().n,1);
  // Pending records from older versions already contain creator/owner columns.
  f.db.prepare("INSERT INTO job_cash_handovers(id,owner_id,discipline,amount_minor,status,created_at,created_by) VALUES('legacy-pending','tech','garden',1000,'pending',?,'manager')").run(Date.now());
  assert.equal((await f.call('/cash',tech)).handover.find(h=>h.id==='legacy-pending').canConfirm,true);
  assert.throws(()=>f.db.prepare("UPDATE office_records SET status='void' WHERE kind='money'").run(),/job payment ledger immutable/);
 }finally{f.db.close();}
});
test('Daily terminal closure captures difference, refuses late duplicate card records, and preserves canonical revenue',async()=>{
 const f=setup();try{
  await f.call('',tech,'POST',{jobId:'job',operationId:'card',payments:[{method:'card',amountMinor:30000,date,terminalId:'T1'}]});
  const p={operationId:'close',ownerId:'tech',discipline:'garden',terminalId:'T1',date,actualMinor:29990};
  assert.equal((await f.call('/terminals?date='+date,tech)).groups[0].expectedMinor,30000);
  assert.equal((await f.call('/terminals?date='+date,other)).groups.length,0);
  await assert.rejects(f.call('/terminals',tech,'POST',{...p,note:'Rozdíl'}),{status:403});
  await assert.rejects(f.call('/terminals',owner,'POST',p),{status:400});
  const r=await f.call('/terminals',owner,'POST',{...p,note:'Rozdíl 0,10 Kč'});assert.equal(r.groups[0].differenceMinor,-10);assert.equal(r.history[0].date,date);
  assert.equal((await f.call('/terminals',owner,'POST',{...p,note:'Rozdíl 0,10 Kč'})).replayed,true);
  await assert.rejects(f.call('/terminals',owner,'POST',{...p,operationId:'again',note:'Rozdíl'}),{status:409});
  await assert.rejects(f.call('',tech,'POST',{jobId:'job',operationId:'late',payments:[{method:'card',amountMinor:1,date,terminalId:'T1'}]}),{status:409});
  assert.equal((await f.call('?jobId=job')).summary.paidMinor,30000);
 }finally{f.db.close();}
});
test('Actual authenticated worker route records payments without permitting anonymous or reader access',async()=>{
 const {api}=await import('../worker/api.js'),{people,request}=await import('./fixtures.mjs'),env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
 const fetchOriginal=globalThis.fetch;globalThis.fetch=async()=>{throw Error('External network disabled in local payment test');};
 const call=(path,actor=people.owner,method='GET',body)=>api(request(path,actor,method,body),env,ctx);
 try{
  const good=async p=>{const r=await p;assert.equal(r.status,200,await r.clone().text());return r.json();};
  await good(call('/api/me'));for(const role of ['worker','reader']){await good(call('/api/invitations',people.owner,'POST',{email:people[role].email,role}));await good(call('/api/me',people[role]));}
  await good(call('/api/jobs/pay-job',people.owner,'PUT',{version:0,title:'Test evidence',assignedTo:people.worker.id,assignedTos:[people.worker.id,people.reader.id],status:'planned'}));
  await good(call('/api/jobs/pay-job',people.reader));
  const p={operationId:'route-payment',jobId:'pay-job',payments:[{method:'cash',amountMinor:15000,date}]};
  const r=await good(call('/api/job-payments',people.worker,'POST',p));assert.equal(r.summary.paidMinor,15000);assert.equal(r.items[0].method,'cash');
  assert.equal((await call('/api/job-payments?jobId=pay-job',people.reader)).status,403);
  const denied=await call('/api/job-payments',people.reader,'POST',{...p,operationId:'reader-payment'});
  assert.equal(denied.status,403);
  const after=await good(call('/api/job-payments?jobId=pay-job'));
  assert.equal(after.summary.paidMinor,15000);
  assert.equal(after.items.length,1);
  assert.equal(after.items[0].id,r.items[0].id);
  assert.equal((await call('/api/job-payments?jobId=pay-job',null)).status,401);
 }finally{env.sqlite.close();globalThis.fetch=fetchOriginal;}
});

test('Approved work report without a contract appears in the invoice queue',async()=>{
 const f=setup();try{
  const report={id:'ready',jobId:'else',reviewState:'approved',template:{kind:'working',name:'QA report',questions:[{id:'labor',type:'labor'}]},answers:{labor:[{name:'QA work',quantity:2,priceMinor:10000,unit:'hod'}]}};
  f.env.sqlite.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)').run('job-form:else:ready',JSON.stringify(report));
  const view=await handleOfficeFinance(req('/api/office-finance?month='+date.slice(0,7)),f.env,owner,h);
  assert.equal(view.report.reportInvoiceQueue.find(r=>r.jobId==='else').unbilledMinor,20000);
  const worker=await f.call('?jobId=else',other);assert.equal(worker.summary.priceMinor,20000);assert.equal(worker.summary.remainingMinor,20000);
  await f.call('',other,'POST',{jobId:'else',operationId:'report-cash',payments:[{method:'cash',amountMinor:5000,date}]});
  const next=await handleOfficeFinance(req('/api/office-finance?month='+date.slice(0,7)),f.env,owner,h);
  assert.equal(next.report.reportInvoiceQueue.find(r=>r.jobId==='else').unbilledMinor,15000);
 }finally{f.env.sqlite.close();}
});

test('Ambiguous final reports need management review, preserve payments, and clear review after authoritative contract',async()=>{
 const f=setup();try{
  const insert=f.db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)');
  for(const [id,state] of [['a','approved'],['b','sent'],['draft','draft']]){
   const d={id,jobId:'else',reviewState:state,template:{kind:'working',name:'Report',questions:[{id:'labor',type:'labor'}]},answers:{labor:[{name:'Work',quantity:2,priceMinor:10000,unit:'hod'}]}};
   insert.run('job-form:else:'+id,JSON.stringify(d));
  }
  await f.call('',other,'POST',{jobId:'else',operationId:'multi-cash',payments:[{method:'cash',amountMinor:5000,date}]});
  let view=await f.finance('?month='+date.slice(0,7));
  assert.deepEqual(view.report.reportInvoiceReview,[{jobId:'else',title:'else',discipline:'irrigation',reviewReason:'multipleWorkingReports'}]);
  assert.ok(!view.report.reportInvoiceQueue.some(r=>r.jobId==='else'));
  let job=await f.call('?jobId=else');
  assert.equal(job.summary.reviewReason,'multipleWorkingReports');assert.equal(job.summary.priceMinor,null);assert.equal(job.summary.unbilledMinor,null);assert.equal(job.summary.paidMinor,5000);
  assert.equal((await f.call('?jobId=else',other)).summary.reviewReason,null);
  assert.equal((await f.call('?jobId=else',other)).summary.remainingMinor,null);
  const before=f.db.prepare("SELECT COUNT(*) n FROM office_records").get().n;
  await f.finance('',owner,'POST',{id:'review-contract',operationId:'review-contract-op',jobId:'else',discipline:'irrigation',kind:'contract',title:'Confirmed',priceMinor:25000});
  view=await f.finance('?month='+date.slice(0,7));
  assert.equal(view.report.reportInvoiceReview.length,0);assert.equal(view.report.jobResults.find(r=>r.jobId==='else').unbilledMinor,20000);
  job=await f.call('?jobId=else');assert.equal(job.summary.priceSource,'contract');assert.equal(job.summary.reviewReason,null);assert.equal(job.summary.paidMinor,5000);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM office_records").get().n,before);
 }finally{f.db.close();}
});
test('Final but malformed working report is not hidden or assigned an invented amount',async()=>{
 const f=setup();try{
  const d={id:'invalid',jobId:'else',reviewState:'approved',template:{kind:'working',name:'Report',questions:null},answers:{}};
  f.db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)').run('job-form:else:invalid',JSON.stringify(d));
  const view=await f.finance('?month='+date.slice(0,7));
  assert.equal(view.report.reportInvoiceReview.find(r=>r.jobId==='else').reviewReason,'unreadableWorkingReport');
  assert.equal((await f.call('?jobId=else')).summary.unbilledMinor,null);
 }finally{f.db.close();}
});

test('EET preparation records actual Prague payment time, protects retries and keeps preview private',async()=>{
 const f=setup();
 try{
  const payment={method:'card',terminalId:'T2',amountMinor:1099,date:'2026-07-14',paymentTime:'10:15',contactMode:'onsite',eet:{mode:'sent'},paidAt:123};
  const payload={jobId:'job',operationId:'eet-check',payments:[payment]};
  const submit=p=>f.call('',tech,'POST',p);
  const first=await submit(payload);
  assert.equal(first.items[0].eet,undefined);
  assert.equal((await submit(payload)).replayed,true);
  await assert.rejects(submit({...payload,payments:[{...payment,contactMode:'remote'}]}),{status:409});
  const stored=JSON.parse(f.db.prepare("SELECT data FROM office_records WHERE id='jobpay-eet-check-0'").get().data);
  assert.equal(stored.paidAt,Date.parse('2026-07-14T08:15:00Z'));
  assert.equal(stored.eet,undefined);
  const result=await f.call('?jobId=job');
  assert.deepEqual(result.items[0].eet,{mode:'preview',time:'10:15:00',contact:'onsite'});
  assert.equal(result.summary.paidMinor,1099);
  const extra=await f.call('',owner,'POST',{jobId:'job',operationId:'extra',payments:[
   {method:'cash',amountMinor:120,date},{method:'bank',amountMinor:200,date,contactMode:'remote'},{method:'bank',amountMinor:300,date}
  ]});
  assert.deepEqual(extra.items.filter(x=>x.method==='bank').map(x=>x.eet.contact).sort(),['remote','unknown']);
  assert.deepEqual(extra.items.find(x=>x.method==='cash').eet,{mode:'preview',contact:'cash',time:null});
 }finally{f.db.close();}
});

test('Invalid or ambiguous payment context does not write any part of the payment',async()=>{
 const f=setup();
 try{
  for(const patch of [{paymentTime:'25:00'},{paymentTime:'02:10',date:'2025-03-30'},{paymentTime:'02:10',date:'2025-10-26'},{contactMode:'remote'},{method:'bank',contactMode:'other'}]){
   const cash={method:'cash',date,amountMinor:100};
   await assert.rejects(f.call('',owner,'POST',{jobId:'job',operationId:'invalid',payments:[cash,{...cash,...patch}]}),{status:400});
  }
  assert.equal((await f.call('?jobId=job')).items.length,0);
 }finally{f.db.close();}
});

test('EET draft groups only matching parts in one operation and never exposes a draft to technicians',async()=>{
 const f=setup();
 try{
  const cash={method:'cash',amountMinor:10000,date:'2025-12-01',paymentTime:'10:00'};
  const card={...cash,method:'card',terminalId:'term-test',amountMinor:2345,contactMode:'onsite'};
  const post=(operationId,payments)=>f.call('',tech,'POST',{jobId:'job',operationId,payments});
  const first=await post('split',[cash,card]);
  assert.equal(first.eetDrafts,undefined);
  assert.equal((await post('split',[cash,card])).replayed,true);
  await post('unknown',[cash,{...card,contactMode:undefined}]);
  await post('different',[cash,{...card,paymentTime:'10:01'}]);
  await post('remote',[{...card,contactMode:'remote'}]);
  await post('late',[{...cash,paymentTime:undefined}]);
  await post('separate',[{...cash,amountMinor:1}]);
  const result=await f.call('?jobId=job',lead);
  assert.equal(result.eetDrafts.length,6);
  const by=id=>result.eetDrafts.find(x=>x.operationId==='jobpay-'+id);
  assert.equal(by('split').paymentIds.length,2);
  assert.deepEqual(by('split').candidate,{dat_trzby:'2025-12-01T09:00:00Z',celk_trzba:'123.45'});
  assert.equal(by('separate').candidate.celk_trzba,'0.01');
  for(const [id,issue] of Object.entries({unknown:'contact',different:'different_times',remote:'remote_review',late:'time'})){
   assert.equal(by(id).candidate,null);
   assert.deepEqual(by(id).issues,[issue]);
  }
  assert.doesNotMatch(JSON.stringify(result.eetDrafts),/term-test|manager@example|<soap|CZ00000019/);
  assert.deepEqual((await f.call('?jobId=else')).eetDrafts,[]);
 }finally{f.db.close();}
});

test('EET queue is atomic with payment and invoice and survives a lost response',async()=>{
 const f=setup();
 try{
  const payload={jobId:'job',operationId:'queue-test',payments:[
   {method:'cash',amountMinor:1000,invoiceId:'bill',date,paymentTime:'09:16'}]};
  const post=()=>f.call('',owner,'POST',payload);
  f.db.exec("CREATE TRIGGER test_fail BEFORE INSERT ON eet_outbox BEGIN SELECT RAISE(ABORT,'outbox unavailable'); END");
  await assert.rejects(post(),/outbox unavailable/);
  const empty=await f.call('?jobId=job');
  assert.equal(empty.summary.paidMinor,0);
  assert.equal(empty.invoices[0].paidMinor,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM job_payment_actions').get().n,0);
  f.db.exec('DROP TRIGGER test_fail');
  await post();
  const response=await post();
  assert.equal(response.replayed,true);
  assert.equal(response.summary.paidMinor,1000);
  assert.equal(response.invoices[0].paidMinor,1000);
  assert.equal(response.eetDrafts[0].queueState,'held');
  const rows=f.db.prepare('SELECT * FROM eet_outbox').all();
  assert.equal(rows.length,1);
  assert.equal(rows[0].attempts,0);
  assert.equal(JSON.parse(rows[0].draft).candidate.celk_trzba,'10.00');
  assert.doesNotMatch(rows[0].draft,/bill|example|terminalId|title/);
 }finally{f.db.close();}
});

test('Isolated test queue handles a race, outage, lost lease, stale UUID and duplicate POK',async()=>{
 const {claimEetTest,retryEetTest,finishEetTest}=await import('../worker/eet-test-queue.js');
 const f=setup(),db=f.env.DB;
 try{
  const save=(operationId,paymentTime)=>f.call('',tech,'POST',{jobId:'job',operationId,payments:[
   {method:'cash',amountMinor:1100,date,paymentTime}]});
  await save('missing');
  assert.equal(await claimEetTest(db,'missing',0),null);
  await save('normal','12:00');
  const claim=t=>claimEetTest(db,'normal',t);
  const [a,b]=await Promise.all([claim(0),claim(0)]);
  assert.equal(a.first,true);assert.equal(b,null);
  assert.equal(await retryEetTest(db,a,100),true);
  assert.equal(await claim(5099),null);
  const c=await claim(5100);
  assert.equal(c.first,false);assert.notEqual(c.messageId,a.messageId);
  assert.equal(await claim(65099),null);
  const d=await claim(65100);
  assert.equal(d.attempts,3);
  const pok=crypto.randomUUID()+'-ff';
  assert.equal(await finishEetTest(db,c,{test:true,uuid:c.messageId,pok}),false);
  assert.equal(await retryEetTest(db,c,65200),false);
  for(const bad of [{uuid:a.messageId},{test:false},{pok:'bad'}]){
   assert.equal(await finishEetTest(db,d,{test:true,uuid:d.messageId,pok,...bad}),false);
  }
  const done=()=>finishEetTest(db,d,{test:true,uuid:d.messageId,pok});
  assert.equal(await done(),true);assert.equal(await done(),false);
  assert.equal(await claim(999999),null);
  assert.equal(f.db.prepare("SELECT test_pok FROM eet_outbox WHERE operation_id='normal'").get().test_pok,pok);
 }finally{f.db.close();}
});

test('Finance EET scope, disabled defaults, missing time, actor binding and preview restrictions',async()=>{
 const f=setup(),path='/eet?month='+date.slice(0,7);
 try{
  const b={jobId:'job',operationId:'report-test',payments:[{method:'cash',amountMinor:1000,date}]};
  await assert.rejects(f.call('',tech,'POST',{...b,paymentActor:'other'}),{status:403});
  await assert.rejects(f.call('',tech,'POST',{...b,paymentInstallation:'elsewhere'}),{status:403});
  await f.call('',tech,'POST',b);
  for(const user of [tech,reader])await assert.rejects(f.call(path,user),{status:403});
  const data=await f.call(path);
  assert.equal(data.stats.n,1);assert.equal(data.unresolved,1);
  assert.equal(data.items[0].total,1000);assert.equal(data.items[0].active,false);
  assert.deepEqual(data.items[0].issues,['time']);
  await assert.rejects(f.call('/eet',owner,'POST',{op:'report-test',action:'release',confirm:true,reason:'demo'}),{status:409});
  assert.equal(f.db.prepare('select count(*) n from eet_submissions').get().n,0);
  assert.equal((await f.call(path,{...owner,_workspace:{disciplines:['irrigation']}})).items.length,0);
 }finally{f.db.close();}
});

test('Dispatch retries with a new UUID, preserves receipt number, cancels before replacement and binds the profile',async()=>{
 const {runEet,eetPanel}=await import('../worker/eet-service.js');
 const f=setup(),real=Date;
 let now=Date.parse('2027-03-10T12:00:00Z');
 globalThis.Date=class extends real{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}};
 try{
  const config={discipline:'garden',installation:f.env.INSTALLATION_ID,enabled:true,auto:true,unit:'1',register:'A',from:'2027-01-01T00:00:00Z',eic:'CZ12345678'};
  f.env.EET_LIVE='1';f.env.EET_GARDEN=JSON.stringify(config);
  const sent=[],wire={credentials:async()=>({expires:now+86400000}),transmit:async(c,r)=>{
   sent.push(r);if(sent.length===1)throw Error('timeout');
   return {pok:crypto.randomUUID()+'-01',notice:null};
  }};
  const op='correct-me';
  const save={jobId:'job',operationId:op,payments:[{method:'cash',amountMinor:12345,date:'2027-03-09',paymentTime:'10:00'}]};
  await f.call('',tech,'POST',save);
  await f.call('',tech,'POST',save);
  const run=()=>runEet(f.env,wire);
  await Promise.all([run(),run()]);assert.equal(sent.length,1);
  await run();assert.equal(sent.length,1);
  now+=60000;
  f.env.EET_GARDEN=JSON.stringify({...config,register:'B'});
  await run();assert.equal(sent.length,1);
  f.env.EET_GARDEN=JSON.stringify(config);
  await run();assert.equal(sent.length,2);
  assert.equal(sent[0].seq,sent[1].seq);assert.notEqual(sent[0].uuid,sent[1].uuid);
  const correct=()=>eetPanel(req('/api/job-payments/eet','POST',{op,seq:sent[0].seq,action:'correct',amount:7500,confirm:true,reason:'wrong amount'}),f.env,owner,h,wire);
  await correct();await assert.rejects(correct(),{status:409});
  await run();assert.equal(sent.length,3);assert.equal(sent[2].amount,-12345);
  await run();assert.equal(sent.length,4);assert.equal(sent[3].amount,7500);
  await run();assert.equal(sent.length,4);
  assert.equal(f.db.prepare("select count(*) n from eet_submissions where state='confirmed'").get().n,3);
  assert.equal((await f.call('?jobId=job')).summary.paidMinor,12345);
 }finally{globalThis.Date=real;f.db.close();}
});
test('Receipt delivery validates contact on send and matches a single exact invoice atomically',async t=>{
 const {env,db,call}=setup();t.after(()=>db.close());
 const {deliverReceipts}=await import('../worker/receipt-service.js');
 Object.assign(env,{RESEND_API_KEY:'fake',SERVICE_EMAIL_FROM:'sender@example.test'});
 db.exec(`INSERT INTO customers(id,name,email,phones,addresses,version,created_at,updated_at,created_by,updated_by)
  VALUES('client','Client','client@example.test','[]','[]',1,1,1,'manager','manager');
  UPDATE jobs SET customer_id='client' WHERE id='job';
  UPDATE office_finance SET data=json_set(data,'$.invoice.currency','CZK') WHERE id='bill'`);
 const {receiptToken}=await call('?jobId=job');assert.ok(receiptToken);
 const payment={jobId:'job',operationId:'mail96',receiptToken,matchBill:true,payments:[{method:'cash',amountMinor:25000,date},{method:'qr',amountMinor:35000,date}]};
 const result=await call('',owner,'POST',payment);
 assert.equal(result.summary.invoiceOutstandingMinor,0);
 assert.ok(result.items.every(r=>r.financeId==='bill'&&r.mail==='pending'));
 assert.equal((await call('',owner,'POST',payment)).replayed,true);
 let calls=0;
 const send=async(url,input)=>{
  calls++;
  assert.equal(url,'https://api.resend.com/emails');assert.deepEqual(JSON.parse(input.body).to,['client@example.test']);
  assert.match(JSON.parse(input.body).text,/600,00 Kč/);
  return Response.json({id:'demo'});
 };
 await Promise.all([deliverReceipts(env,send),deliverReceipts(env,send)]);
 assert.equal(calls,1);assert.equal(db.prepare("SELECT state FROM receipt_deliveries").get().state,'sent');
 await call('',owner,'POST',{...payment,operationId:'mail97'});
 db.exec("UPDATE customers SET email='changed@example.test'");
 await deliverReceipts(env,send);
 assert.equal(calls,1);assert.equal(db.prepare("SELECT state FROM receipt_deliveries WHERE op='mail97'").get().state,'failed');
 const report=await call('/eet-report?period='+date);
 assert.equal(report.reconciliation.awaiting,2);assert.equal(report.reconciliation.discrepancies.length,0);
 db.exec("INSERT INTO eet_submissions(op,kind,profile,amount,occurred,actor,reason,created,due,state,pok,confirmed) VALUES('mail96','sale','fake',1000,'2026-01-03T10:00:00+01:00','manager','demo',1,1,'confirmed','sample',1)");
 assert.deepEqual((await call('/eet-report?period='+date)).reconciliation.discrepancies[0].reasons,['fiscal']);
});
test('Ambiguous invoices are never matched',async t=>{
 const {db,call}=setup();t.after(()=>db.close());
 db.exec(`UPDATE office_finance SET data=json_set(data,'$.invoice.currency','CZK') WHERE id='bill';
 INSERT INTO office_finance(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at)
 SELECT 'bill2',kind,owner_id,discipline,job_id,status,json_set(data,'$.reference','F2'),'other',1,1 FROM office_finance WHERE id='bill'`);
 const result=await call('',owner,'POST',{operationId:'exact96',jobId:'job',matchBill:true,payments:[{method:'cash',amountMinor:60000,date}]});
 assert.equal(result.items[0].financeId,null);assert.equal(result.summary.invoiceOutstandingMinor,120000);
});
