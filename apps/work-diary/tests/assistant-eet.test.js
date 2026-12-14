import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';

const ctx={waitUntil:p=>p.catch(()=>{})};
const call=async(e,path,actor=people.owner,method='GET',body,headers)=>{
 const r=await api(request(path,actor,method,body,headers),e,ctx);
 return {status:r.status,...await r.json()};
};
async function ok(...args){
 const r=await call(...args);assert.equal(r.status,200,JSON.stringify(r));return r;
}
const ask=(e,actor,text,context={},options={})=>ok(e,'/api/assistant',actor,'POST',{text,context,...options});
async function ready(){
 const e=environment();
 await ok(e,'/api/me');
 for(const role of ['worker','reader','admin']){
  await ok(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role});
  await ok(e,'/api/me',people[role]);
 }
 return e;
}
test('Assistant cash, EET and accountant reports are transient scoped GETs',async()=>{
 const e=await ready();
 try{
  const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
  await ok(e,'/api/jobs/ea',people.owner,'PUT',{title:'Payment',jobType:'service',status:'planned',assignedTo:people.owner.id,dueDate:date,version:0});
  e.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Luboš Test',people.owner.id);
  await ok(e,'/api/job-payments',people.owner,'POST',{operationId:'ea1',jobId:'ea',payments:[{method:'cash',amountMinor:12345,date}]});
  const queries=['Kolik jsme dnes přijali v hotovosti?','Má někdo neodeslané tržby?','Kolik peněz má Luboš u sebe?','Připrav měsíční přehled pro účetní.','Zkontroluj stav EET.'];
  for(const [i,text] of queries.entries()){
   const a=await ask(e,people.owner,text);
   assert.equal(a.transientRead,true,text);assert.equal(a.confirm,null);
   assert.match(a.reply,[1,4].includes(i)?/EET 2.0/:/123,45/,a.reply);
   assert.equal(a.eetMonth,i===3?date.slice(0,7):undefined);
   for(const role of ['reader','worker']){
    const b=await ask(e,people[role],text);assert.match(b.reply,/není ve vaší roli/);assert.equal(b.eetMonth,undefined);
   }
  }
  assert.equal((await ask(e,people.owner,'Připrav podklady pro účetní za 2025-03')).eetMonth,'2025-03');
  assert.equal(e.sqlite.prepare('SELECT count(*) n FROM eet_outbox').get().n,1);
 }finally{e.sqlite.close();}
});
