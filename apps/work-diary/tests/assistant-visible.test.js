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
const snapJobs=e=>JSON.stringify(e.sqlite.prepare('SELECT * FROM jobs ORDER BY id').all());
function noWrite(r){
 assert.equal(r.confirm,null);
 assert.equal(r.mutated,null);
}
test('visible reads reuse the web route’s assigned-job and role permissions',async()=>{
 const e=await ready();
 for(const [id,title,actor] of [['owned','QA Visible pump',people.worker],['private','QA Other crew secret',people.admin]]){
  await ok(e,'/api/jobs/'+id,people.owner,'PUT',{title,jobType:'service',status:'planned',assignedTo:actor.id,dueDate:'2026-12-14',version:0});
 }
 const before=snapJobs(e);
 const owner=await ask(e,people.owner,'Vypiš aktuální zakázky');
 assert.match(owner.reply,/QA Visible pump/);
 assert.equal(owner.transientRead,true);
 assert.match(owner.reply,/QA Other crew secret/);
 const worker=await ask(e,people.worker,'Ukaž mi aktuální zakázky');
 assert.match(worker.reply,/QA Visible pump/);
 assert.doesNotMatch(worker.reply,/QA Other crew secret/);
 const reader=await ask(e,people.reader,'Ukaž seznam týmu');
 assert.match(reader.reply,/oprávněním/);
 const noExternal=await ask(e,people.worker,'Ukaž dokumenty této zakázky',{jobId:'../me'},{path:'/api/local-accounts'});
 assert.match(noExternal.reply,/konkrétní zakázku/);
 const allowed=await ask(e,people.worker,'Ukaž dokumenty této zakázky',{jobId:'owned'});
 assert.match(allowed.reply,/Dokumenty zakázky/);
 const forbidden=await ask(e,people.worker,'Ukaž dokumenty této zakázky',{jobId:'private',role:'owner'});
 assert.match(forbidden.reply,/oprávněním/);
 assert.doesNotMatch(forbidden.reply,/QA Other crew secret/);
 const preview=await ok(e,'/api/assistant',people.owner,'POST',{text:'Ukaž finanční záznamy'},{'x-work-diary-preview-role':'worker'});
 assert.match(preview.reply,/oprávněním/);
 for(const r of [owner,worker,reader,noExternal,allowed,forbidden,preview])noWrite(r);
 assert.equal(snapJobs(e),before);
});

test('visible communication is confined to the same web role and customer record',async()=>{
 const e=await ready();
 const customer='qa-cust';
 await ok(e,'/api/customers/'+customer,people.owner,'PUT',{version:0,name:'QA Customer',addresses:[]});
 const path='/api/customers/'+customer+'/communication';
 await ok(e,path+'/safe-event',people.owner,'PUT',{version:0,operationId:'create-event',kind:'note',discipline:'irrigation',state:'completed',occurredAt:Date.now()-1,subject:'QA Visit planning',content:'QA Private field not projected'});
 const web=await ok(e,path);
 assert.ok(web.events.some(x=>x.title==='QA Visit planning'));
 const manager=await ask(e,people.owner,'Ukaž historii komunikace s tímto zákazníkem',{customerId:customer});
 assert.match(manager.reply,/QA Visit planning/);
 assert.doesNotMatch(manager.reply,/QA Private field not projected/);
 for(const person of [people.worker,people.reader]){
  assert.equal((await call(e,path,person)).status,403);
  const denied=await ask(e,person,'Přečti historii komunikace tohoto zákazníka',{customerId:customer});
  assert.match(denied.reply,/oprávněním/);
  assert.doesNotMatch(denied.reply,/QA Visit planning/);
 }
 assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM customer_activities').get().n,1);
});

test('visible reads honor disabled features and ignore an arbitrary endpoint',async()=>{
 const e=await ready();
 const settings=await ok(e,'/api/me');
 await ok(e,'/api/features',people.owner,'PUT',{features:{...settings.features,vehicles:false},version:settings.featuresVersion});
 const forbidden=await ask(e,people.owner,'Ukaž přehled vozidel',{}, {path:'/api/access-sessions'});
 assert.match(forbidden.reply,/oprávněním/);
 noWrite(forbidden);
});

test('Ukaž and Najdi share the scoped read result without opening profiles or changing data',async()=>{
 const e=await ready();
 const customer='qa-pair-contact',job='qa-pair-job';
 await ok(e,'/api/customers/'+customer,people.owner,'PUT',{version:0,name:'Jiří Sova',addresses:[]});
 await ok(e,'/api/jobs/'+job,people.owner,'PUT',{title:'Zkouška čerpadla',jobType:'service',status:'planned',assignedTo:people.worker.id,dueDate:'2026-12-14',version:0});
 await ok(e,'/api/materials/catalog/items/mc_i_qa95',people.owner,'PUT',{version:0,name:'QA Zkušební spojka',categoryId:'mc_i_material-category-pipes',sku:'QA95',unit:'ks',priceMinor:9000,currency:'CZK',active:true,company:'both',catalogYear:2027});
 const counts=()=>JSON.stringify([snapJobs(e),e.sqlite.prepare('SELECT COUNT(*) n FROM material_items').get(),e.sqlite.prepare('SELECT COUNT(*) n FROM customers').get()]);
 const before=counts();
 for(const [actor,phrase,expected] of [
  [people.owner,'dostupné sklady',/Dostupné sklady/],
  [people.owner,'adresář zákazníků',/Jiří Sova/],
  [people.owner,'zákazníka Jiřího Sovu',/Jiří Sova/],
  [people.worker,'zakázku Zkouška čerpadla',/Zkouška čerpadla/],
  [people.worker,'materiál s kódem QA95',/QA Zkušební spojka/],
  [people.reader,'finanční záznamy',/oprávněním/],
 ]){
   const show=await ask(e,actor,'Ukaž '+phrase);
   const find=await ask(e,actor,'Najdi '+phrase);
   assert.match(show.reply,expected,phrase);
   assert.equal(show.reply,find.reply,phrase);
   assert.deepEqual(show.cards,find.cards,phrase);
   for(const r of [show,find]){
     noWrite(r);
     assert.equal(r.focusCustomerId,undefined,phrase);
   }
 }
 const opened=await ask(e,people.owner,'Otevři kartu Jiřího Sovy');
 assert.equal(opened.focusCustomerId,customer,opened.reply);
 assert.equal(counts(),before);
});
