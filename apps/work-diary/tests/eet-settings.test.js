import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './fixtures.mjs';
import {handleEetSettings} from '../worker/eet-settings.js';

const h={fail:(status,message)=>{throw Object.assign(Error(message),{status});},body:r=>r.json(),json:r=>r};
const owner={user_id:'u1',role:'owner'};
const user={user_id:'u2',role:'worker'};
const setup=()=>{
 const env=environment();
 for(const actor of [owner,user])env.sqlite.prepare('INSERT INTO members(user_id,email,name,role,created_at) VALUES(?,?,?,?,?)').run(actor.user_id,actor.user_id+'@example.invalid',actor.user_id,actor.role,Date.now());
 const run=(data,actor=owner,headers={})=>handleEetSettings(new Request('https://test.invalid/api/job-payments/eet/settings',{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined}),env,actor,h);
 return {env,run};
};
const assign=(version,register)=>({action:'assign',discipline:'garden',version,confirm:true,assignments:[{member:user.user_id,register}]});

test('Settings require a current manager, hide secrets and reject stale edits',async()=>{
 const {env,run}=setup();
 try{
  env.EET_GARDEN=JSON.stringify({discipline:'garden',installation:env.INSTALLATION_ID,from:'2027-01-01T10:00:00Z',key:'never-send-secret',cert:'secret-cert',pin:'secret-pin'});
  await assert.rejects(run(null,user),{status:403});
  await assert.rejects(run(null,owner,{'x-work-diary-preview-role':'admin'}),{status:403});
  const result=await run();
  assert.doesNotMatch(JSON.stringify(result),/secret/);
  assert.equal(result.profiles.find(p=>p.discipline==='garden').invalid,true);
  await assert.rejects(run(assign(0,'<invalid>')),{status:400});
  await assert.rejects(run({...assign(0,'ok'),assignments:[{member:'not-a-member',register:'ok'}]}),{status:400});
  await run(assign(0,'PD-01'));
  await assert.rejects(run(assign(0,'stale')),{status:409});
  const {profiles}=await run();
  assert.equal(profiles.find(p=>p.discipline==='garden').members.find(a=>a.id==='u2').register,'PD-01');
  assert.equal(profiles.find(p=>p.discipline==='irrigation').members.find(a=>a.id==='u2').register,'');
  env.sqlite.exec("UPDATE members SET role='reader' WHERE user_id='u1'");
  await assert.rejects(run(assign(1,'PD-02')),{status:403});
 }finally{env.sqlite.close();}
});

test('Register at first submission is immutable across reassignment',async()=>{
 const {env,run}=setup(),db=env.sqlite;
 try{
  await run(assign(0,'OLD'));
  db.exec(`INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by)
   VALUES('a','title','','','u2','u2','["u2"]','','planned','confirmed','garden',1,1,'u1','u1');
   INSERT INTO job_payment_actions(id,kind,actor_id,hash,created_at,valid) VALUES('op','payment','u2','x',1,1);
   INSERT INTO eet_outbox(operation_id,job_id,discipline,created_at,state,draft) VALUES('op','a','garden',1,'held','{}');
   INSERT INTO eet_submissions(op,kind,profile,amount,occurred,actor,reason,created,due) VALUES('op','sale','x',500,'2027-01-01T12:00:00Z','u1','test',1,1);`);
  await run(assign(1,'NEW'));
  assert.equal(db.prepare("SELECT register FROM eet_register_snapshots WHERE operation_id='op'").get().register,'OLD');
 }finally{db.close();}
});

test('Probe uses an empty fixed Playground HEAD and ignores supplied destinations',async t=>{
 const {env,run}=setup();
 try{
  const fake=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:405}));
  const r=await run({action:'probe',discipline:'garden',url:'https://test.invalid/'});
  assert.equal(r.status,405);
  const [url,opts]=fake.mock.calls[0].arguments;
  assert.equal(new URL(url).hostname,'pg.trzbyeet.gov.cz');
  assert.equal(opts.method,'HEAD');assert.equal(opts.body,undefined);
  assert.equal(opts.headers,undefined);assert.equal(opts.redirect,'error');
 }finally{env.sqlite.close();}
});
