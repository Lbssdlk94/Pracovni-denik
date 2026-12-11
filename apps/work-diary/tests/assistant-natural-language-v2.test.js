import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
import {assistantLanguageRead,assistantLanguageDraft,assistantLanguageModel} from '../worker/assistant-language.js';

const ctx={waitUntil:p=>p.catch(()=>{})};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
const call=async(e,path,a=people.owner,method='GET',value)=>{const res=await api(request(path,a,method,value),e,ctx);return {status:res.status,...await res.json()}};
const ok=async(...args)=>{const value=await call(...args);assert.equal(value.status,200,JSON.stringify(value));return value};
const ask=(e,text,actor=people.owner,context)=>ok(e,'/api/assistant',actor,'POST',{text,context});
async function members(e){
 await ok(e,'/api/me');for(const [a,role,name] of [[people.worker,'worker','Zdeněk Částka'],[people.admin,'admin','Pavel Novotný'],[people.reader,'reader','Čtenář QA']]){
  await ok(e,'/api/invitations',people.owner,'POST',{email:a.email,role});
  await ok(e,'/api/me',a);
  e.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run(name,a.id);
 }
}
test('Natural read intents preserve technical numbers and do not follow a mixed write',()=>{
 const corpus=[
 ['Co dneska máme na programu?','jobs.today'],['Jak vypadá dnešek?','jobs.today'],
 ['Co zítra stihneme?','jobs.tomorrow'],['Kam máme zítra jet?','jobs.tomorrow'],
 ['Na co máme naplánováno příští týden?','jobs.nextWeek'],
 ['Co je po téhle zakázce?','jobs.next'],['Kde má být zítra Zdeněk?','jobs.personDay'],
 ['Které zakázky jsme furt nedodělali?','jobs.incomplete'],
 ['Kdo má zapnutou směnu?','attendance.active'],['Kolik jsem dneska dělal?','attendance.hours'],
 ['Kde mám chybu v docházce?','attendance.check'],
 ['Kolik má Zdeněk za listopad hodin?','attendance.hours'],
 ['Kolik stojí postřikovač R-VAN 14?','materials.price'],
 ['Za kolik prodáváme R-VAN 18?','materials.price'],['Kolik nám zbylo 32mm potrubí ve skladu?','materials.stock'],
 ['Najdi hadici 32 mm','materials.search'],['Potřebuju najít ventil Hunter','materials.search'],
 ['Co máme za materiál na této zakázce?','jobs.materials'],
 ['Co nachystat na zítra do auta?','jobs.materials'],
 ['Jak se dovolám Novákovi?','customers.contact'],['Co jsme kdy u Nováka dělali?','customers.history'],
 ['Co je nové z webu?','inquiries.open'],
 ['Co mi ještě zbývá udělat?','obligations.list'],['Co musím ještě vyplnit, než dokončím zakázku?','obligations.list'],
 ['Kolik jsme utratili za auta minulý měsíc?','finance.fleet'],
 ['Kdo nám ještě nezaplatil?','finance.receivables'],['Kolik ještě máme nevyfakturováno?','finance.unbilled']
 ];
 for(const [text,intent] of corpus)assert.equal(assistantLanguageRead(text,'2026-12-11',{jobId:'qa'})?.intent,intent,text);
 assert.match(assistantLanguageRead('Kolik stojí postřikovač R-VAN 14?','2026-12-11').params.query,/14/);
 assert.match(assistantLanguageRead('Kolik nám zbylo 32mm potrubí ve skladu?','2026-12-11').params.query,/32/);
 assert.equal(assistantLanguageRead('Co dnes máme v plánu a pak smaž zakázku','2026-12-11'),null);
 assert.equal(assistantLanguageDraft('Nechci vytvořit servis u Nováka na pondělí','2026-12-11'),null);
});
test('Full natural creation and follow-ups replace the pending proposal only, keep assigned people and exact times',async()=>{
 const e=environment();
 try{
   await members(e);
   await ok(e,'/api/customers/novak',people.owner,'PUT',{name:'Jan Novák',version:0});
   const p=await ask(e,'Vytvoř zakázku Servis u Nováka na pondělí 8–10 a dej ji Zdeňkovi');
   assert.ok(p.confirm?.id);assert.match(p.reply,/08:00–10:00/);assert.match(p.reply,/Zdeněk Částka/);
   assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
   const p2=await ask(e,'A dej tam ještě Pavla',people.owner,{pendingId:p.confirm.id});
   assert.ok(p2.confirm?.id);assert.match(p2.reply,/Pavel Novotný/);assert.match(p2.reply,/Zdeněk Částka/);
   const p3=await ask(e,'Ne, radši ve středu',people.owner,{pendingId:p2.confirm.id});
   assert.ok(p3.confirm?.id);assert.match(p3.reply,/08:00–10:00/);
   for(const p0 of [p,p2]){const stale=await ok(e,'/api/assistant',people.owner,'POST',{confirmId:p0.confirm.id});assert.equal(stale.mutated,null);}
   assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
   const saved=await ok(e,'/api/assistant',people.owner,'POST',{confirmId:p3.confirm.id});assert.equal(saved.mutated,'jobs');
   const job=e.sqlite.prepare('SELECT * FROM jobs').get();assert.equal(job.planned_start,'08:00');assert.equal(job.estimated_minutes,120);assert.equal(job.assigned_to,people.worker.id);assert.ok(JSON.parse(job.assigned_users).includes(people.admin.id));
   assert.equal((await ask(e,'Vytvoř zakázku Servis u Nováka na pondělí 8–10 a dej ji Zdeňkovi',people.worker)).confirm,null);
 }finally{e.sqlite.close();}
});
test('Shared draft and large material catalogue, collision of catalog years, no duplicate stock and role restrictions',async()=>{
 const e=environment();
 try{
   await members(e);
   await ok(e,'/api/jobs/qa-job',people.owner,'PUT',{version:0,title:'QA servis',jobType:'service',status:'planned',dueDate:today(),assignedTo:people.worker.id});
   for(const [id,year,name,price,sku] of [['qa14',2027,'Postřikovač R-VAN 14',14000,'QA14'],['qa18',2027,'Postřikovač R-VAN 18',18000,'QA18']])await ok(e,'/api/materials/catalog/items/mc_i_'+id,people.owner,'PUT',{version:0,name,categoryId:'mc_i_material-category-pipes',sku,unit:'ks',priceMinor:price,currency:'CZK',active:true,company:'both',catalogYear:year});
   const cols=e.sqlite.prepare('PRAGMA table_info(material_items)').all().map(x=>x.name);
   const q=e.sqlite.prepare('INSERT INTO material_items('+cols.join(',')+') SELECT '+cols.map(c=>c==='id'?'?':c==='name'?'?':c==='sku'?'?':c==='catalog_details'?"'{}'":c).join(',')+" FROM material_items WHERE sku='QA14'");
   for(let i=0;i<201;i++)q.run('a-filler'+String(i).padStart(3,'0'),'QA filler '+i,'QAF'+i);
   assert.match((await ask(e,'Kolik stojí postřikovač R-VAN 14?')).reply,/140,00/);
   assert.match((await ask(e,'Za kolik prodáváme R-VAN 18?')).reply,/180,00/);
   await ok(e,'/api/stock/warehouses/qa-van',people.owner,'PUT',{version:0,name:'QA sklad',kind:'other',responsibleId:people.worker.id,company:'both',active:true,operationId:'qa-van'});
   const f=await ok(e,'/api/jobs/qa-job/forms',people.worker,'POST',{id:'qa-internal',templateId:'internal',documentSystem:2,operationId:'qa-form'});
   let doc=f.documents.find(d=>d.id==='qa-internal');
   doc=(await ok(e,'/api/jobs/qa-job/forms/qa-internal',people.worker,'PUT',{version:doc.version,sourceVersion:doc.sourceVersion,operationId:'qa-lines',answers:{...doc.answers,work:'QA',materials:[{itemId:'mc_i_qa14',itemVersion:1,quantity:3,warehouseId:'qa-van'}]},submit:false})).document;
   let r=await ask(e,'Co máme za materiál na této zakázce?',people.worker,{jobId:'qa-job'});assert.match(r.reply,/R-VAN 14 3 ks/);
   r=await ask(e,'Ukaž účtování zakázky QA servis');assert.match(r.reply,/420,00/);
   const p=await ask(e,'Přidej k aktuální zakázce 2 ks QA14',people.worker,{jobId:'qa-job'});assert.ok(p.confirm);assert.match(p.reply,/5 ks/);
   assert.equal((await ok(e,'/api/jobs/qa-job/forms',people.worker)).source.materials[0].quantity,3);
   r=await ok(e,'/api/assistant',people.worker,'POST',{confirmId:p.confirm.id});assert.equal(r.mutated,'jobs');
   const source=(await ok(e,'/api/jobs/qa-job/forms',people.worker)).source;assert.equal(source.materials[0].quantity,5);assert.equal(source.materials[0].warehouseId,'qa-van');
   assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM stock_consumptions WHERE job_id=?').get('qa-job').n,0);
   assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM service_reports WHERE job_id=?').get('qa-job').n,0);
   const replay=await ok(e,'/api/assistant',people.worker,'POST',{confirmId:p.confirm.id});assert.equal(replay.mutated,null);
   await ok(e,'/api/materials/catalog/items/mc_i_qa-old',people.owner,'PUT',{version:0,name:'Postřikovač R-VAN 14',categoryId:'mc_i_material-category-pipes',sku:'QA14',unit:'ks',priceMinor:13000,currency:'CZK',active:true,company:'both',catalogYear:2026});
   r=await ask(e,'Kolik stojí QA14?');assert.match(r.reply,/víc položek/);
   r=await ask(e,'Kolik stojí QA14 katalog 2027?');assert.match(r.reply,/140,00/);
   assert.equal((await ask(e,'Přidej k aktuální zakázce 2 ks QA14',people.reader,{jobId:'qa-job'})).confirm,null);
 }finally{e.sqlite.close()}
});
test('Cloud language model disabled until a verified free account is explicitly configured, bounded and read-only',async()=>{
 const e=environment();
 let calls=0;
 try{
  e.AI={run:async(_model,body)=>{calls++;assert.equal(body.max_tokens,160);assert.equal(body.messages.length,2);assert.ok(!JSON.stringify(body).includes('private-job-id'));return {response:{intent:'jobs.today',query:'',when:'today'}};}};
  assert.equal(await assistantLanguageModel(e,'Co mi dnes spadá do rozvrhu?',today(),{jobId:'private-job-id'}),null);assert.equal(calls,0);
  e.ASSISTANT_FREE_AI='1';
  const a=await assistantLanguageModel(e,'Co mi dnes spadá do rozvrhu?',today(),{jobId:'private-job-id'});assert.equal(a.intent,'jobs.today');assert.equal(calls,1);
  e.AI.run=async()=>({response:{intent:'jobs.create',query:'test'}});assert.equal(await assistantLanguageModel(e,'Co je v kalendáři?',today(),{}),null);
  e.AI.run=async()=>({response:{intent:'customers.contact',query:'not in question'}});assert.equal(await assistantLanguageModel(e,'Jaký je kontakt?',today(),{}),null);
  const key='assistant-free-ai:'+new Date().toISOString().slice(0,10);e.sqlite.prepare('UPDATE settings SET value=? WHERE key=?').run('100',key);
  e.AI.run=async()=>{throw Error('must not call');};assert.equal(await assistantLanguageModel(e,'Co je v rozvrhu?',today(),{}),null);
 }finally{e.sqlite.close()}
});

test('Real-life conversational declaration, lookup and slot-by-slot creation retain tomorrow and separate time from names',async()=>{
 const e=environment();
 try{
  await members(e);
  e.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Luboš Test',people.worker.id);
  await ok(e,'/api/customers/qa-kindl',people.owner,'PUT',{name:'Michal Kindl',version:0});
  const p=await ask(e,'Zítra budeme dělat servis u Kindla, dej to Lubošovi Test');
  assert.ok(p.confirm?.id,p.reply);assert.match(p.reply,/Michal Kindl/);assert.match(p.reply,/Luboš Test/);
  const day=new Date(today()+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+1);const tomorrow=day.toISOString().slice(0,10);
  assert.match(p.reply,new RegExp(tomorrow));
  const lookup=await ask(e,'Zákazník Kindl',people.owner,{pendingId:p.confirm.id});
  assert.equal(lookup.context.pendingId,p.confirm.id);
  assert.equal(lookup.context.customerId,'qa-kindl');
  const p2=await ask(e,'Dej jí Luboš Test a zákazník Kindl v 8ráno',people.owner,lookup.context);
  assert.ok(p2.context?.draftId,p2.reply);assert.equal(p2.confirm,null);
  assert.equal(p2.context.invalidatedPendingId,p.confirm.id);
  const afterLookup=await ask(e,'Zákazník Kindl',people.owner,p2.context);
  assert.equal(afterLookup.context?.draftId,p2.context.draftId);
  const p3=await ask(e,'Zítra u něj bude servis',people.owner,afterLookup.context);
  assert.ok(p3.context?.draftId,p3.reply);
  const p4=await ask(e,'Do 10',people.owner,p3.context);
  assert.ok(p4.confirm?.id,p4.reply);assert.match(p4.reply,/08:00–10:00/);assert.match(p4.reply,/Luboš Test/);assert.match(p4.reply,new RegExp(tomorrow));
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
  assert.equal((await ok(e,'/api/assistant',people.owner,'POST',{confirmId:p.confirm.id})).mutated,null);
  const saved=await ok(e,'/api/assistant',people.owner,'POST',{confirmId:p4.confirm.id});assert.equal(saved.mutated,'jobs');
  const row=e.sqlite.prepare('SELECT * FROM jobs').get();assert.equal(row.customer_id,'qa-kindl');assert.equal(row.assigned_to,people.worker.id);assert.equal(row.due_date,tomorrow);assert.equal(row.planned_start,'08:00');assert.equal(row.estimated_minutes,120);
  const bare=await ask(e,'Bude to nová zakázka');assert.equal(bare.confirm,null);
  const direct=await ask(e,'Zítra u něj bude servis',people.owner,{customerId:'qa-kindl'});assert.ok(direct.confirm?.id,direct.reply);assert.match(direct.reply,/Michal Kindl/);
 }finally{e.sqlite.close()}
});
