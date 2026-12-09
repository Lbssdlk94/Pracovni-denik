import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
import {assistantOperationalCommand} from '../web/assistant-intent.js';
import {interpretAssistant} from '../web/assistant-commands.js';
import {queueOfflineWrite,answerOffline} from '../web/assistant-offline.js';
const ctx={waitUntil:p=>p.catch(()=>{})};
const call=(e,path,p=people.owner,method='GET',body,headers={})=>api(request(path,p,method,body,headers),e,ctx);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const ask=async(e,p,text,headers)=>ok(await call(e,'/api/assistant',p,'POST',{text},headers));
async function fixture(fn){
 const e=environment();
 try{
  await ok(await call(e,'/api/me'));
  for(const role of ['worker','reader','admin']){await ok(await call(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call(e,'/api/me',people[role]));}
  for(const [id,name]of [['pipe','Hadice 32 mm'],['small','Hadice 25 mm'],['empty','Položka bez skladu']])await ok(await call(e,'/api/materials/catalog/items/mc_i_'+id,people.owner,'PUT',{name,categoryId:'mc_i_material-category-pipes',unit:'m',priceMinor:100,currency:'CZK',active:true,company:'both',version:0}));
  for(const [id,responsibleId]of [['QA-VLASTNI',people.worker.id],['QA-CIZI',people.admin.id]])await ok(await call(e,'/api/stock/warehouses/'+id,people.owner,'PUT',{name:id,kind:'other',responsibleId,company:'both',active:true,version:0,operationId:'warehouse-'+id}));
  const move=async (id,kind,quantity,warehouseId)=>ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:id,kind,targetId:warehouseId,sourceId:warehouseId,items:[{itemId:'mc_i_pipe',quantity}]}));
  await move('receipt-own','receipt',12.125,'QA-VLASTNI');
  await move('receipt-other','receipt',45,'QA-CIZI');
  await fn(e,move);
 }finally{e.sqlite.close();}
}
test('Explicit stock commands preserve dimensions and never convert compound actions into reads',()=>{
 assert.deepEqual(assistantOperationalCommand('Kolik máme hadice 32 mm skladem?').params,{query:'hadice 32 mm'});
 assert.equal(assistantOperationalCommand('Ukaž firemní povinnosti.').params.mode,'company');
 assert.equal(assistantOperationalCommand('Co mám ještě splnit?').params.mode,'personal');
 assert.equal(assistantOperationalCommand('Je hadice skladem a pak ji odepiš?'),null);
 const offline=interpretAssistant('Ukaž moje povinnosti.','2026-12-09',{});
 assert.equal(offline.intent,'obligations.list');
 assert.equal(queueOfflineWrite([],offline).queued,false);
 assert.equal(answerOffline(offline,{}).missing,true);
});
test('Stock answers are scoped and distinguish tracked zero, unknown, negative and unlimited without ledger changes',()=>fixture(async(e,move)=>{
 const before=e.sqlite.prepare("SELECT COUNT(*) n FROM stock_operations").get().n;
 let r=await ask(e,people.worker,'Kolik máme hadice 32 mm skladem?');
 assert.match(r.reply,/12,125 m/);assert.match(r.reply,/QA-VLASTNI/);assert.doesNotMatch(r.reply,/QA-CIZI/);assert.equal(r.confirm,null);
 r=await ask(e,people.owner,'Je hadice 32 mm skladem?');
 assert.match(r.reply,/QA-CIZI/);assert.match(r.reply,/45 m/);assert.equal(r.confirm,null);
 r=await ask(e,people.worker,'Je položka bez skladu skladem?');
 assert.match(r.reply,/nevymýšlím/);assert.doesNotMatch(r.reply,/\b0 m\b/);
 r=await ask(e,people.reader,'Je hadice 32 mm skladem?');assert.match(r.reply,/není v této roli dostupný/);assert.doesNotMatch(r.reply,/QA-VLASTNI/);
 r=await ask(e,people.owner,'Je hadice 32 mm skladem?',{'x-work-diary-preview-role':'worker'});assert.doesNotMatch(r.reply,/QA-CIZI/);
 assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM stock_operations").get().n,before);
 await ok(await call(e,'/api/stock/settings',people.owner,'PUT',{warehouseId:'QA-VLASTNI',itemId:'mc_i_empty',version:0,minimum:0,location:'',unlimited:false,operationId:'settings-only'}));
 r=await ask(e,people.worker,'Je položka bez skladu skladem?');assert.match(r.reply,/množství není evidováno/);assert.doesNotMatch(r.reply,/\b0 m\b/);
 await move('issue-own','issue',12.125,'QA-VLASTNI');
 r=await ask(e,people.worker,'Je hadice 32 mm skladem?');assert.match(r.reply,/0 m/);
 await move('issue-negative','issue',2,'QA-VLASTNI');
 r=await ask(e,people.worker,'Je hadice 32 mm skladem?');assert.match(r.reply,/-2 m/);
 await ok(await call(e,'/api/stock/settings',people.owner,'PUT',{warehouseId:'QA-VLASTNI',itemId:'mc_i_pipe',version:0,minimum:0,location:'',unlimited:true,operationId:'unlimit'}));
 r=await ask(e,people.worker,'Je hadice 32 mm skladem?');assert.match(r.reply,/neomezený stav/);assert.doesNotMatch(r.reply,/-2 m/);
}));
test('Obligations use existing authorized queue; worker sees own purchase and not another worker',()=>fixture(async e=>{
 const db=e.sqlite,now=Date.now(),day=new Date(now).toISOString().slice(0,10);
 for(const [id,p]of [['OWN_PENDING',people.worker],['OTHER_PENDING',people.admin]])db.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,status,data,operation_id,created_at,updated_at,updated_by) VALUES(?,'purchase',?,'garden','bought',?,?,?,?,?)").run(id,p.id,JSON.stringify({title:id,paperReceiptStatus:'pending',paidOn:day}),'op-'+id,now,now,p.id);
 const r=await ask(e,people.worker,'Ukaž moje povinnosti.');
 assert.match(r.reply,/OWN_PENDING/);assert.doesNotMatch(r.reply,/OTHER_PENDING/);assert.equal(r.confirm,null);
 const company=await ask(e,people.owner,'Ukaž firemní povinnosti.');
 assert.match(company.reply,/OWN_PENDING/);assert.match(company.reply,/OTHER_PENDING/);assert.equal(company.confirm,null);
 const denied=await ask(e,people.worker,'Ukaž firemní povinnosti.');
 assert.match(denied.reply,/pouze pro správce/);assert.doesNotMatch(denied.reply,/OTHER_PENDING/);
 const reader=await ask(e,people.reader,'Ukaž moje povinnosti.');
 assert.match(reader.reply,/není v této roli dostupný/);
 assert.equal(db.prepare("SELECT count(*) n FROM office_records WHERE id LIKE '%PENDING'").get().n,2);
}));

test('Stock assistant honors the active company and company access',()=>fixture(async(e,move)=>{
 const d=e.sqlite;
 await ok(await call(e,'/api/companies/enable',people.owner,'POST',{confirm:true}));
 await ok(await call(e,'/api/materials/catalog/items/mc_i_private',people.owner,'PUT',{name:'Soukroma hadice',categoryId:'mc_i_material-category-pipes',unit:'m',priceMinor:100,currency:'CZK',active:true,company:'irrigation',version:0},{'x-work-discipline':'all'}));
 d.prepare("DELETE FROM member_disciplines WHERE user_id=? AND discipline='irrigation'").run(people.worker.id);
 let r=await ask(e,people.worker,'Je soukroma hadice skladem?',{'x-work-discipline':'garden'});
 assert.match(r.reply,/nevidím/);assert.doesNotMatch(r.reply,/QA-CIZI|Soukroma hadice/);
 r=await ask(e,people.worker,'Je hadice 32 mm skladem?',{'x-work-discipline':'garden'});
 assert.match(r.reply,/12,125 m/);assert.doesNotMatch(r.reply,/QA-CIZI/);
}));

test('Disabled material feature refuses stock read instead of returning a quantity',()=>fixture(async e=>{
 e.sqlite.prepare("INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1").run(JSON.stringify({materials:false}));
 const r=await ask(e,people.worker,'Je hadice 32 mm skladem?');assert.match(r.reply,/Materiál je v nastavení firmy vypnutý/);assert.doesNotMatch(r.reply,/12,125/);
}));
