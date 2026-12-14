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

test('Job advances and balance deductions record exactly the actual incoming cash and preserve idempotency',async()=>{
 const f=setup();
 try{
  const post=(operationId,amountMinor,params={})=>f.call('',tech,'POST',{jobId:'job',operationId,payments:[{method:'cash',date,paymentTime:'11:05',amountMinor}],...params});
  const first=await post('a',50000,{paymentPurpose:'deposit'});
  assert.equal(first.depositBalanceMinor,50000);
  assert.equal(first.summary.remainingMinor,50000);
  await assert.rejects(post('a',50000),{status:409});
  await assert.rejects(post('b',50000,{redeemMinor:50001}),{status:409});
  assert.equal((await f.call('?jobId=job')).summary.paidMinor,50000);
  await Promise.all([post('b',50000,{redeemMinor:50000}),post('b',50000,{redeemMinor:50000})]);
  assert.equal((await post('b',50000,{redeemMinor:50000})).replayed,true);
  const completed=await f.call('?jobId=job');
  assert.equal(completed.summary.remainingMinor,0);
  assert.equal(completed.depositBalanceMinor,0);
  assert.equal(completed.summary.paidMinor,100000);
  assert.equal(completed.eetDrafts.length,2);
  for(const entry of completed.eetDrafts){
   assert.equal(entry.candidate.celk_trzba,'500.00');
   assert.equal(entry.candidate.cerp_zuct,undefined);
   assert.equal(entry.candidate.urceno_cerp_zuct,undefined);
  }
  const displayed=await f.call('/eet?month='+date.slice(0,7));
  assert.equal(displayed.items.find(r=>r.op==='a').depositMinor,50000);
  assert.equal(displayed.items.find(r=>r.op==='b').redeemMinor,50000);
  await assert.rejects(post('x',100,{paymentPurpose:'deposit',redeemMinor:5}),{status:400});
 }finally{f.db.close();}
});

test('Two partial cancellations, repeat corrections, delayed replacement, stale version checks and audit access',async()=>{
 const {runEet,eetPanel}=await import('../worker/eet-service.js');
 const f=setup(),real=Date;
 const now=Date.parse('2027-03-10T12:00:00Z');
 globalThis.Date=class extends real{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}};
 try{
  f.env.EET_LIVE='1';f.env.EET_GARDEN=JSON.stringify({discipline:'garden',installation:f.env.INSTALLATION_ID,enabled:true,auto:true,unit:'1',register:'A',from:'2027-01-01T00:00:00Z',eic:'CZ12345678'});
  const sent=[],wire={credentials:async()=>({expires:now+86400000}),transmit:async(c,r)=>{sent.push(r);return {pok:crypto.randomUUID()+'-01',notice:null};}};
  const op='modify';
  await f.call('',tech,'POST',{jobId:'job',operationId:op,payments:[{method:'cash',amountMinor:10000,date:'2027-03-09',paymentTime:'10:00'}]});
  const run=()=>runEet(f.env,wire);
  const act=(action,amount,seq=sent.at(-1).seq)=>eetPanel(req('/api/job-payments/eet','POST',{op,seq,action,amount,confirm:true,reason:'t'}),f.env,owner,h,wire);
  await run();
  for(const invalid of [0,-5,1.1,10000,10001])await assert.rejects(act('partial',invalid),{status:400});
  await act('partial',1000);
  await assert.rejects(act('partial',1000),{status:409});
  await run();await act('partial',1500);await run();
  const panel=await f.call('/eet?month=2027-03');
  assert.equal(panel.items.filter(r=>r.canAdjust).length,1);
  assert.equal(panel.items.find(r=>r.canAdjust).remainingMinor,7500);
  await act('correct',5100);await run();
  assert.equal(sent.at(-1).amount,-7500);
  await assert.rejects(act('void'),{status:409});
  await run();await act('correct',800);await run();await run();await act('void');await run();
  assert.deepEqual(sent.map(r=>r.amount),[10000,-1000,-1500,-7500,5100,-5100,800,-800]);
  await assert.rejects(act('correct',500),{status:409});
  const url='/eet?month=2027-03&history='+sent.at(-1).seq;
  assert.deepEqual((await f.call(url)).history.map(r=>r.state),['confirmed','sending','pending']);
  await assert.rejects(f.call(url,tech),{status:403});
  assert.deepEqual((await f.call(url,{...owner,_workspace:{disciplines:['irrigation']}})).history,[]);
  assert.equal((await f.call('?jobId=job')).summary.paidMinor,10000);
 }finally{globalThis.Date=real;f.db.close();}
});
