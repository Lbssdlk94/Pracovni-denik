// Run from apps/work-diary. No external credentials, storage, network or live transactions.
import assert from 'node:assert/strict';
import {environment} from '../tests/fixtures.mjs';
import {handleJobPayments} from '../worker/job-payments.js';
import {eetPanel,runEet} from '../worker/eet-service.js';

const real=Date,network=globalThis.fetch,start=performance.now();
let now=Date.parse('2027-03-10T12:00:00Z'),external=0;
globalThis.Date=class extends real{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}};
globalThis.fetch=async()=>{external++;throw Error('Network disabled for company test');};
const env=environment(),db=env.sqlite;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const h={fail,json:x=>x,body:r=>r.json(),validId:v=>{assert.match(v,/^[-\w]{1,100}$/);return v;},cleanText:(x,max)=>String(x||'').trim().slice(0,max)};
const owner={user_id:'manager',role:'owner'};
const actors=Array.from({length:10},(_,i)=>({user_id:'staff-'+i,role:'worker'}));
const req=(data,path='')=>new Request('https://diary.invalid/api/job-payments'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
const post=(actor,data)=>handleJobPayments(req(data),env,actor,h);
const count=(sql,...args)=>db.prepare(sql).get(...args).n;
const remaining=()=>count("SELECT count(*) n FROM eet_submissions WHERE state!='confirmed'");
let offline=false,expired=true,attempts=0,replays=0,expected=0;
const seen=new Set(),confirmed=new Set(),repeated=new Set();
const wire={
 credentials:async()=>{if(expired)throw Error('Certificate expired');return {expires:now+86400000};},
 transmit:async(c,r)=>{
  attempts++;
  if(seen.has(r.uuid))repeated.add(r.uuid);seen.add(r.uuid);
  if(offline)throw Error('No connection');
  confirmed.add(r.seq);
  return {pok:crypto.randomUUID()+'-01',notice:null};
 }
};
const drain=async()=>{
 for(let i=0;i<100&&remaining();i++){
  now+=60000;
  await Promise.all([runEet(env,wire),runEet(env,wire)]);
 }
 assert.equal(remaining(),0);
};
try{
 for(const m of [owner,...actors])db.prepare('INSERT INTO members(user_id,email,name,role,created_at) VALUES(?,?,?,?,?)').run(m.user_id,m.user_id+'@example.invalid',m.user_id,m.role,now);
 env.EET_LIVE='1'; // Local env only, credentials and dispatch are injected stubs.
 for(const discipline of ['garden','irrigation'])env['EET_'+discipline.toUpperCase()]=JSON.stringify({discipline,installation:env.INSTALLATION_ID,enabled:true,auto:true,unit:'1',register:discipline,from:'2027-01-01T00:00:00Z',eic:'CZ12345678'});
 await Promise.all(actors.map(async(actor,i)=>{
  const discipline=i%2?'garden':'irrigation';
  for(let j=0;j<10;j++){
   const jobId='job-'+i+'-'+j;
   db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by) VALUES(?,?, '', '', ?, ?, ?, '', 'planned','confirmed',?,?,?,'manager','manager')").run(jobId,jobId,actor.user_id,actor.user_id,JSON.stringify([actor.user_id]),discipline,now,now);
   for(let k=0;k<10;k++){
    const method=['cash','cash','card','qr'][k%4],amountMinor=10000+100*i+10*j+k;
    const payment={method,amountMinor,date:'2027-03-09',paymentTime:'10:0'+k,...method==='card'?{terminalId:'T'+i}:{},...method!=='cash'?{contactMode:'onsite'}:{}};
    const payload={jobId,operationId:'op-'+i+'-'+j+'-'+k,payments:[payment],...k===0?{paymentPurpose:'deposit'}:k===1?{redeemMinor:amountMinor-1}:{}};
    const result=await post(actor,payload);
    expected+=amountMinor;
    if(k===0)assert.equal(result.depositBalanceMinor,amountMinor);
    if(k===1){
     assert.equal(result.depositBalanceMinor,0);
     assert.equal((await post(actor,payload)).replayed,true);replays++;
    }
   }
  }
 }));
 assert.equal(count('SELECT count(*) n FROM eet_outbox'),1000);
 assert.equal(remaining(),1000);
 assert.equal(count("SELECT sum(json_extract(data,'$.amountMinor')) n FROM office_records WHERE kind='money'"),expected);
 await runEet(env,wire);assert.equal(attempts,0);
 expired=false;offline=true;
 await runEet(env,wire);
 const losses=attempts;
 assert.ok(losses>0);assert.equal(count("SELECT count(*) n FROM eet_submissions WHERE state='retry'"),losses);
 offline=false;await drain();
 assert.equal(confirmed.size,1000);assert.equal(attempts,1000+losses);
 const adjust=async(op,action,amount)=>{
  const seq=count('SELECT max(seq) n FROM eet_submissions WHERE op=?',op);
  await eetPanel(req({op,seq,action,amount,confirm:true,reason:'simulation'},'/eet'),env,owner,h,wire);
  await drain();
 };
 await adjust('op-0-0-2','partial',500);
 await adjust('op-0-0-2','partial',200);
 await adjust('op-0-0-3','void');
 await adjust('op-0-0-4','correct',8000);
 await adjust('op-0-0-4','correct',9000);
 assert.equal(count('SELECT sum(amount) n FROM eet_submissions'),expected-700-10003-10004+9000);
 assert.equal(confirmed.size,1007);assert.equal(attempts,1007+losses);
 assert.equal(count('SELECT count(DISTINCT pok) n FROM eet_submissions'),1007);
 assert.equal(repeated.size,0);assert.equal(external,0);
 console.log(JSON.stringify({workers:actors.length,jobs:100,payments:1000,advances:100,settlements:100,replays,expiredBlocked:true,losses,confirmed:confirmed.size,unresolved:remaining(),external,seconds:Math.round((performance.now()-start)/100)/10}));
}finally{db.close();globalThis.fetch=network;globalThis.Date=real;}
