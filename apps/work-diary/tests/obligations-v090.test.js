import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})};
const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
async function fixture(fn){
 const env=environment(),db=env.sqlite,now=Date.now(),day=new Date(now).toISOString().slice(0,10),original=globalThis.fetch;globalThis.fetch=async()=>{throw Error('External network disabled in obligations fixture');};
 const call=async(path,p=people.owner,method='GET',b,headers={})=>{const r=await api(request(path,p,method,b,headers),env,ctx);return {http:r.status,...await r.json()};};
 try{ok(await call('/api/me'));for(const role of ['worker','admin','reader']){ok(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role}));ok(await call('/api/me',people[role]));}
  for(const [id,p,discipline] of [['mine',people.worker,'garden'],['theirs',people.admin,'irrigation']]){
   ok(await call('/api/jobs/'+id,people.owner,'PUT',{version:0,title:id,jobType:'installation',assignedTo:p.id,assignedTos:[p.id],status:'planned',discipline}));
   db.prepare("UPDATE jobs SET discipline=?,service_approval='confirmed' WHERE id=?").run(discipline,id);
   db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)').run('job-form:'+id+':draft',JSON.stringify({id:'draft',jobId:id,authorId:p.id,state:'draft',reviewState:'signature',template:{kind:'working',questions:[]}}));
   const purchase={title:id+' purchase',paperReceiptStatus:'pending',paidOn:day};
   db.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at,updated_by) VALUES(?,'purchase',?,?,?,'bought',?,?,?,?,?)").run('p-'+id,p.id,discipline,id,JSON.stringify(purchase),'op-p-'+id,now,now,p.id);
   const cash={title:id+' cash',direction:'income',method:'cash',jobPayment:true,amountMinor:12345,date:day};
   db.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at,updated_by) VALUES(?,'money',?,?,?,'paid',?,?,?,?,?)").run('c-'+id,p.id,discipline,id,JSON.stringify(cash),'op-c-'+id,now,now,p.id);
   db.prepare("INSERT INTO office_finance(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at) VALUES(?,'contract',?,?,?,'active',?,?,?,?)").run('f-'+id,p.id,discipline,id,JSON.stringify({title:'Fixture',priceMinor:20000,extras:[]}),'op-f-'+id,now,now);
   db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)').run('checklist-completion-policy:'+discipline+':installation',JSON.stringify({required:['signature','photos']}));
  }
  await fn({env,db,call,now,day});
 }finally{globalThis.fetch=original;db.close();}
}
test('Authenticated overview derives live obligations without writes; worker sees only own, reader empty and preview empty',()=>fixture(async({db,call,now})=>{
 db.prepare("INSERT INTO work_inquiries(id,name,description,discipline,created_at,updated_at,created_by) VALUES('lead','Fixture lead','fixture','garden',?,?,?)").run(now,now,people.owner.id);
 const before=db.prepare('SELECT count(*) n FROM settings').get().n;
 const r=await call('/api/obligations?mode=company');ok(r);const q=r;
 assert.equal(q.counts.inquiry,1);assert.equal(q.counts.signature,2);assert.equal(q.counts.checklist,2);assert.equal(q.counts.cash,2);assert.equal(q.counts.receipt,2);assert.equal(q.counts.invoice,2);assert.equal(q.items.length,q.total);assert.deepEqual(q.metrics,{unpaidJobs:2,cashAtTechniciansMinor:24690});
 assert.equal(db.prepare('SELECT count(*) n FROM settings').get().n,before);
 const personal=await call('/api/obligations?mode=personal',people.worker);ok(personal);
 assert.equal(personal.counts.signature,1);assert.equal(personal.counts.checklist,1);assert.equal(personal.counts.receipt,1);assert.equal(personal.counts.cash,1);
 assert.equal(personal.metrics,null);assert.equal(personal.counts.inquiry,undefined);assert.equal(personal.counts.invoice,undefined);assert.ok(!JSON.stringify(personal).includes('theirs'));
 assert.equal((await call('/api/obligations?mode=company',people.worker)).http,403);
 const reader=await call('/api/obligations?mode=personal',people.reader);ok(reader);assert.deepEqual(reader.items,[]);assert.equal(reader.metrics,null);
 const preview=await call('/api/obligations?mode=personal',people.owner,'GET',undefined,{'x-work-diary-preview-role':'reader'});ok(preview);assert.deepEqual(preview.items,[]);assert.equal(preview.metrics,null);
 assert.ok(!JSON.stringify(q).includes('12345'));assert.ok(!JSON.stringify(q).includes('priceMinor'));
}));
test('Canonical updates resolve obligations and company filters separate Garden from irrigation',()=>fixture(async({db,call,now})=>{
 let q=(await call('/api/obligations?mode=company&discipline=garden'));assert.equal(q.counts.receipt,1);assert.deepEqual(q.metrics,{unpaidJobs:1,cashAtTechniciansMinor:12345});assert.ok(!JSON.stringify(q).includes('theirs'));
 db.prepare("UPDATE settings SET value=json_set(value,'$.reviewState','approved'),version=version+1 WHERE key='job-form:mine:draft'").run();
 db.prepare("UPDATE settings SET value=json_set(value,'$.required',json('[]')),version=version+1 WHERE key='checklist-completion-policy:garden:installation'").run();
 db.prepare("INSERT INTO job_cash_handovers(id,owner_id,discipline,amount_minor,status,created_at,created_by,confirmed_by,confirmed_at) VALUES('handover',?,'garden',12345,'confirmed',?,?,?,?)").run(people.worker.id,now,people.worker.id,people.owner.id,now);
 q=(await call('/api/obligations?mode=company&discipline=garden'));assert.equal(q.counts.signature,undefined);assert.equal(q.counts.checklist,undefined);assert.equal(q.counts.cash,undefined);assert.equal(q.counts.receipt,1);assert.deepEqual(q.metrics,{unpaidJobs:1,cashAtTechniciansMinor:0});
}));
test('Negative stock is restricted to the responsible worker and attendance issues remain private',()=>fixture(async({db,call,now})=>{
 const item={name:'Fixture pipe',categoryId:'mc_i_material-category-pipes',sku:'PIPE',unit:'m',priceMinor:1500,purchasePriceMinor:750,currency:'CZK',active:true,company:'both',version:0};
 ok(await call('/api/materials/catalog/items/mc_i_pipe',people.owner,'PUT',item));
 for(const [id,user] of [['own-van',people.worker],['other-van',people.admin]]){
  ok(await call('/api/stock/warehouses/'+id,people.owner,'PUT',{name:id,kind:'other',responsibleId:user.id,company:'both',active:true,version:0,operationId:'wh-'+id}));
  ok(await call('/api/stock/movements',people.owner,'POST',{kind:'issue',sourceId:id,items:[{itemId:'mc_i_pipe',quantity:2}],operationId:'issue-'+id}));
 }
 const start=now-15*60*60*1000;
 db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,created_at,updated_at) VALUES(?,?,?,?,?,'captured','captured',?,?)").run('long',people.admin.id,'other worker',start,now,start,now);
 const r=await call('/api/obligations?mode=company');ok(r);assert.equal(r.counts.stock,2);assert.ok(r.items.some(i=>i.kind==='attendance'&&i.route.userId===people.admin.id));
 const own=await call('/api/obligations?mode=personal',people.worker);ok(own);assert.equal(own.counts.stock,1);assert.equal(own.items.find(i=>i.kind==='stock').route.warehouseId,'own-van');assert.ok(!own.items.some(i=>i.kind==='attendance'&&i.route.userId!==people.worker.id));
 ok(await call('/api/stock/settings',people.owner,'PUT',{warehouseId:'own-van',itemId:'mc_i_pipe',version:0,minimum:0,location:'',unlimited:true,operationId:'unlimited-fixture'}));
 const next=await call('/api/obligations?mode=personal',people.worker);ok(next);assert.equal(next.counts.stock,undefined);
}));
test('Workspace membership and feature scope; capped configured jobs never slow or misstate startup overview',()=>fixture(async({env,db,call})=>{
 ok(await call('/api/companies/enable',people.owner,'POST',{confirm:true}));
 db.prepare("DELETE FROM member_disciplines WHERE user_id=? AND discipline='irrigation'").run(people.worker.id);
 const own=await call('/api/obligations?mode=personal&discipline=garden',people.worker);ok(own);assert.ok(own.items.every(i=>!i.discipline||i.discipline==='garden'||i.discipline==='both'));
 assert.equal((await call('/api/obligations?mode=personal&discipline=irrigation',people.worker)).http,403);
 for(let i=0;i<18;i++)ok(await call('/api/jobs/capped-'+i,people.owner,'PUT',{version:0,title:'Capped fixture '+i,jobType:'installation',assignedTo:people.worker.id,assignedTos:[people.worker.id],status:'planned',discipline:'garden'}));
 db.prepare("UPDATE jobs SET discipline='garden',service_approval='confirmed' WHERE id LIKE 'capped-%'").run();
 const prepare=env.DB.prepare;let count=0;env.DB.prepare=sql=>{count++;return prepare(sql);};
 const capped=await call('/api/obligations?mode=company&discipline=garden');ok(capped);assert.equal(capped.complete,false);assert.equal(capped.truncated,true);assert.ok(capped.counts.checklist<=15);
 const obligationReads=count;count=0;
 const startup=await call('/api/overview?mode=company&discipline=garden');ok(startup);assert.equal(startup.obligations,null);assert.ok(count<obligationReads);
}));
test('Manager metrics distinguish unpaid job price from unbilled balance and internal cash handover',()=>fixture(async({db,call,now,day})=>{
 const bill={title:'Expected invoice',direction:'income',amountMinor:7655,paidMinor:0,dueDate:day};
 db.prepare("INSERT INTO office_finance(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at) VALUES('expected','bill',?,'garden','mine','open',?,'exp',?,?)").run(people.owner.id,JSON.stringify(bill),now,now);
 let r=await call('/api/obligations?mode=company&discipline=garden');ok(r);
 assert.equal(r.metrics.unpaidJobs,1);assert.equal(r.counts.invoice,undefined);assert.equal(r.metrics.cashAtTechniciansMinor,12345);
 const posted={title:'External settled payment',direction:'income',method:'card',jobPayment:true,amountMinor:7655,date:day};
 db.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,job_id,status,data,operation_id,created_at,updated_at,updated_by) VALUES('card','money',?,'garden','mine','paid',?,'card',?,?,?)").run(people.worker.id,JSON.stringify(posted),now,now,people.worker.id);
 r=await call('/api/obligations?mode=company&discipline=garden');ok(r);
 assert.equal(r.metrics.unpaidJobs,0);assert.equal(r.metrics.cashAtTechniciansMinor,12345);
 assert.equal((await call('/api/obligations?mode=personal',people.owner)).metrics,null);
}));

test('Overview flags ambiguous report pricing without claiming complete unpaid-job count',()=>fixture(async({db,call})=>{
 db.prepare("DELETE FROM office_finance WHERE id='f-mine'").run();
 const insert=db.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1)');
 for(const id of ['approved1','approved2'])insert.run('job-form:mine:'+id,JSON.stringify({id,jobId:'mine',reviewState:'approved',template:{kind:'working',questions:[]}}));
 const manager=await call('/api/obligations?mode=company&discipline=garden');ok(manager);
 assert.equal(manager.metrics.unpaidJobs,null);assert.equal(manager.counts.invoice,1);
 const review=manager.items.find(x=>x.kind==='invoice');assert.equal(review.route.jobId,'mine');assert.equal(review.route.filter,'invoiceReview');assert.equal(review.label,'Cena výkazu vyžaduje kontrolu');
 const own=await call('/api/obligations?mode=personal&discipline=garden',people.worker);ok(own);assert.equal(own.counts.invoice,undefined);
}));
