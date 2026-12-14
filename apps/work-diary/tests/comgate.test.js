import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './fixtures.mjs';
import {comgateMode,handleComgate,comgateWebhook} from '../worker/comgate.js';

function setup(t,mode){
 const env=environment(),db=env.sqlite;
 t.after(()=>db.close());
 assert.equal(comgateMode(env,'garden'),null);
 Object.assign(env,{COMGATE_GARDEN_MERCHANT:'111',COMGATE_GARDEN_SECRET:'mock',COMGATE_GARDEN_MODE:mode});
 assert.equal(comgateMode(env,'irrigation'),null);
 const tech={role:'worker',user_id:'tech'},job={id:'job',discipline:'garden'};
 db.prepare("INSERT INTO members(user_id,email,name,role,created_at) VALUES('tech','tech@example.test','Test','worker',1)").run();
 db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by) VALUES('job','job','','','tech','Test','[]','','planned','confirmed','garden',1,1,'tech','tech')").run();
 const id='cg-'+crypto.randomUUID(),create={action:'create',id,amountMinor:345000,email:'test@example.test',contactMode:'onsite',mode};
 const h={json:x=>x,body:async x=>x,fail:(status,message)=>{throw Object.assign(Error(message),{status});}};
 const send=(b,m=tech)=>handleComgate(b,env,m,h,job);
 const status={code:0,status:'PENDING',transId:'AB12-CD34-EF56',curr:'CZK',price:345000,test:mode==='test',refId:id};
 const notify=(extra={})=>comgateWebhook(new Request('https://example.test/api/comgate/notify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...status,status:'PAID',merchant:'111',secret:'mock',...extra})}),env);
 const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(options.headers.Authorization,'Basic '+btoa('111:mock'));
  if(options.method==='POST'){
   assert.equal(url,'https://payments.comgate.cz/v2.0/payment.json');
   assert.equal(JSON.parse(options.body).test,mode==='test');
   return Response.json({code:0,transId:status.transId,redirect:'https://payments.comgate.cz/mock'});
  }
  assert.equal(url,'https://payments.comgate.cz/v2.0/payment/transId/'+status.transId+'.json');
  return Response.json(status);
 });
 const count=table=>db.prepare('SELECT count(*) n FROM '+table).get().n;
 return {env,db,send,create,notify,status,mock,count};
}
test('Comgate test mode never populates income or EET, duplicate links and permission changes blocked',async t=>{
 const {send,create,notify,status,mock,count}=setup(t,'test');
 await assert.rejects(send(create,{role:'reader'}),{status:403});
 await assert.rejects(send({...create,mode:'live'}),{status:409});
 assert.equal((await send(create)).state,'pending');
 assert.equal((await send(create)).state,'pending');
 await assert.rejects(send({...create,id:'cg-'+crypto.randomUUID()}),{status:409});
 await assert.rejects(send(create,{role:'worker',user_id:'other'}),{status:409});
 assert.equal(mock.mock.callCount(),1);
 status.status='PAID';
 assert.equal((await notify()).status,200);
 assert.equal((await send({...create,action:'check'})).state,'paid');
 assert.equal(count('office_records'),0);
 assert.equal(count('eet_outbox'),0);
});
test('Comgate rejects forged status, checks merchant, mode, amount, reference and currency before a single atomic ledger write',async t=>{
 const {db,send,create,notify,status,count}=setup(t,'live');
 await send(create);
 assert.equal((await notify({secret:'bad'})).status,403);
 assert.equal((await notify({merchant:'222'})).status,403);
 assert.equal((await notify()).status,503);
 status.status='PAID';
 for(const [key,value] of Object.entries({test:true,curr:'EUR',price:10,refId:'other',transId:'OTHER'})){
  const original=status[key];status[key]=value;
  assert.equal((await notify({transId:'AB12-CD34-EF56',refId:create.id})).status,503);
  status[key]=original;
 }
 assert.equal(count('office_records'),0);
 db.exec("CREATE TRIGGER broken BEFORE INSERT ON eet_outbox BEGIN SELECT RAISE(ABORT,'rollback'); END");
 assert.equal((await notify()).status,503);
 assert.equal(count('office_records'),0);
 db.exec('DROP TRIGGER broken');
 for(const res of await Promise.all([notify(),notify()]))assert.equal(res.status,200);
 assert.equal(count('office_records'),1);
 assert.equal(count('eet_outbox'),1);
 assert.equal(db.prepare('SELECT state FROM eet_outbox').get().state,'review');
 const entry=JSON.parse(db.prepare('SELECT data FROM office_records').get().data);
 assert.equal(entry.amountMinor,345000);
 assert.equal(entry.method,'gateway');
 assert.equal(entry.paidAt,null);
});
test('A crashed create expires without exposing a link or changing pending payments',async t=>{
 const {db,send,create}=setup(t,'test');
 db.prepare("INSERT INTO comgate_payments(id,job_id,owner_id,discipline,merchant,mode,amount_minor,contact_mode,state,created_at) VALUES('stale','job','tech','garden','111','test',100,'onsite','creating',1)").run();
 assert.equal((await send(create)).state,'pending');
 assert.equal(db.prepare("SELECT state FROM comgate_payments WHERE id='stale'").get().state,'failed');
 db.exec("UPDATE comgate_payments SET created_at=1");
 assert.equal((await send({action:'current',mode:'test'})).state,'pending');
});
test('Only the precise push endpoint accepts a public POST for validation',async t=>{
 const {api}=await import('../worker/api.js'),env=environment();
 t.after(()=>env.sqlite.close());
 const post=path=>api(new Request('https://zavlahy.test/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),env,{});
 assert.equal((await post('comgate/notify')).status,400);
 assert.equal((await post('job-payments')).status,403);
});
test('Scheduled check recovers missing notification once, refunds reserve amounts and never retry uncertainty',async t=>{
 const {env,db,send,create,status,mock,count}=setup(t,'live');
 const {pollComgate,cgPaid}=await import('../worker/comgate.js');
 await send(create);db.exec("UPDATE comgate_payments SET created_at=1");
 status.status='PAID';
 await Promise.all([pollComgate(env),pollComgate(env)]);
 assert.equal(count('office_records'),1);
 assert.equal(mock.mock.callCount(),2);
 const request={action:'refund',reserved:0,id:create.id,refundId:'rf-'+crypto.randomUUID(),mode:'live',amountMinor:4000,reason:'demo',confirm:true};
 await assert.rejects(send(request),{status:403});
 const boss={user_id:'manager',role:'owner'};
 db.exec("INSERT INTO members(user_id,email,name,role,created_at) VALUES('manager','manager@example.test','Test','owner',1)");
 mock.mock.mockImplementation(async(url,opts)=>{
  assert.equal(url,'https://payments.comgate.cz/v2.0/refund.json');
  assert.deepEqual(JSON.parse(opts.body),{test:false,amount:4000,transId:status.transId,refId:request.refundId});
  return Response.json({code:0});
 });
 assert.equal((await send(request,boss)).state,'accepted');
 await assert.rejects(send(request,boss),{status:409});
 await assert.rejects(send({...request,reserved:4000,refundId:'rf-'+crypto.randomUUID(),amountMinor:create.amountMinor},boss),{status:409});
 mock.mock.mockImplementation(async()=>{throw Error('timeout');});
 await assert.rejects(send({...request,refundId:'rf-'+crypto.randomUUID()},boss),{status:409});
 const another=()=>send({...request,reserved:4000,refundId:'rf-'+crypto.randomUUID()},boss);
 assert.equal((await another()).state,'unknown');
 await assert.rejects(another(),{status:409});
 const [row]=await cgPaid(env,{id:'job',discipline:'garden'});
 assert.equal(row.reserved,8000);assert.equal(row.uncertain,1);
 assert.equal(mock.mock.callCount(),4);
});
