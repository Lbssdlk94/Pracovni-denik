import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';import {stockPlan,stockCommit} from '../worker/stock-core.js';
const ctx={waitUntil:p=>p.catch(()=>{})},call=(e,path,p=people.owner,method='GET',b)=>api(request(path,p,method,b,{'x-work-discipline':'all'}),e,ctx),ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();},op=()=>crypto.randomUUID();
const item={name:'QA potrubí',categoryId:'mc_i_material-category-pipes',sku:'QA',unit:'m',priceMinor:2500,purchasePriceMinor:1200,currency:'CZK',active:true,company:'both',version:0};
async function setup(){const e=environment();await ok(await call(e,'/api/me'));for(const role of ['worker','reader','admin']){await ok(await call(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call(e,'/api/me',people[role]));}await ok(await call(e,'/api/materials/catalog/items/mc_i_pipe',people.owner,'PUT',item));for(const id of ['central','van'])await ok(await call(e,'/api/stock/warehouses/'+id,people.owner,'PUT',{name:id,kind:'other',responsibleId:id==='van'?people.worker.id:null,company:'both',active:true,version:0,operationId:op()}));return e;}
async function move(e,kind,quantity,extra={}){return ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind,sourceId:'central',targetId:'van',items:[{itemId:'mc_i_pipe',quantity}],...extra}));}
const balance=(e,w)=>e.sqlite.prepare("SELECT quantity_milli FROM stock_balances WHERE warehouse_id=? AND item_id='mc_i_pipe'").get(w)?.quantity_milli/1000||0;
async function job(e){await ok(await call(e,'/api/jobs/stock-job',people.owner,'PUT',{version:0,title:'QA job',assignedTo:people.worker.id,status:'planned'}));}
test('Fixed precision, negative balances, atomic multi-row transfers, idempotency and immutable corrections',async()=>{const e=await setup();try{await move(e,'receipt',100,{targetId:'central'});const b={operationId:op(),kind:'transfer',sourceId:'central',targetId:'van',items:[{itemId:'mc_i_pipe',quantity:35.125}]};await ok(await call(e,'/api/stock/movements',people.owner,'POST',b));await ok(await call(e,'/api/stock/movements',people.owner,'POST',b));assert.equal(balance(e,'central'),64.875);assert.equal(balance(e,'van'),35.125);assert.equal((await call(e,'/api/stock/movements',people.owner,'POST',{...b,note:'changed'})).status,409);const issued=await move(e,'issue',100,{sourceId:'van'});assert.equal(balance(e,'van'),-64.875);await ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'correction',correctionOf:issued.operationId,note:'QA mistake'}));assert.equal(balance(e,'van'),35.125);assert.throws(()=>e.sqlite.prepare('DELETE FROM stock_entries').run(),/immutable/);assert.equal((await call(e,'/api/stock/movements',people.owner,'POST',{...b,operationId:op(),items:[{itemId:'mc_i_pipe',quantity:0.0001}]})).status,400);assert.equal(balance(e,'central'),64.875);}finally{e.sqlite.close();}});
test('Draft inventory does not move stock; stale counts conflict; confirmed delta and correction preserve history',async()=>{const e=await setup();try{await move(e,'receipt',100);const b={operationId:op(),version:0,warehouseId:'van',lines:[{itemId:'mc_i_pipe',expected:100,actual:65.5}],confirm:false};await ok(await call(e,'/api/stock/inventories/count',people.owner,'PUT',b));assert.equal(balance(e,'van'),100);await move(e,'issue',1,{sourceId:'van'});assert.equal((await call(e,'/api/stock/inventories/count',people.owner,'PUT',{...b,version:1,operationId:op(),confirm:true})).status,409);const r=await ok(await call(e,'/api/stock/inventories/count',people.owner,'PUT',{...b,version:1,operationId:op(),lines:[{itemId:'mc_i_pipe',expected:99,actual:65.5}],confirm:true}));assert.equal(balance(e,'van'),65.5);await ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'correction',correctionOf:r.operationId,note:'recount'}));assert.equal(balance(e,'van'),99);assert.equal(e.sqlite.prepare("SELECT state FROM stock_inventories WHERE id='count'").get().state,'confirmed');}finally{e.sqlite.close();}});
test('Assigned workers, readers, companies, unit changes and unlimited policies are checked by server',async()=>{const e=await setup();try{let read=await ok(await call(e,'/api/stock',people.worker));assert.deepEqual(read.warehouses.map(w=>w.id),['van']);assert.equal(JSON.stringify(read).includes('purchase'),false);assert.equal((await call(e,'/api/stock/movements',people.worker,'POST',{operationId:op(),kind:'issue',sourceId:'central',items:[]})).status,403);assert.equal((await call(e,'/api/stock/requests',people.reader,'POST',{operationId:op()})).status,403);await ok(await call(e,'/api/stock/settings',people.owner,'PUT',{operationId:op(),warehouseId:'van',itemId:'mc_i_pipe',version:0,minimum:10,location:'A1',unlimited:true}));await move(e,'receipt',100);assert.equal(balance(e,'van'),0);assert.equal((await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'transfer',sourceId:'van',targetId:'central',items:[{itemId:'mc_i_pipe',quantity:1}]})).status,400);read=await ok(await call(e,'/api/stock',people.worker));assert.equal(read.items[0].unlimited,true);}finally{e.sqlite.close();}});
test('Form confirmation posts only deltas, replay is safe, draft cancels, missing warehouse warns and prices stay frozen',async()=>{const e=await setup();try{await job(e);await move(e,'receipt',100);await ok(await call(e,'/api/jobs/stock-job/forms',people.worker,'POST',{id:'form',templateId:'internal',operationId:op()}));const line={itemId:'mc_i_pipe',itemVersion:1,quantity:35,warehouseId:'van'},b={version:1,answers:{materials:[line]},submit:false,stockConfirmed:false,operationId:op()};await ok(await call(e,'/api/jobs/stock-job/forms/form',people.worker,'PUT',b));assert.equal(balance(e,'van'),100);const submitted={...b,version:2,submit:true,stockConfirmed:true,operationId:op()};await ok(await call(e,'/api/jobs/stock-job/forms/form',people.worker,'PUT',submitted));await ok(await call(e,'/api/jobs/stock-job/forms/form',people.worker,'PUT',submitted));assert.equal(balance(e,'van'),65);await ok(await call(e,'/api/materials/catalog/items/mc_i_pipe',people.owner,'PUT',{...item,version:1,priceMinor:9999}));let r=await ok(await call(e,'/api/jobs/stock-job/forms/form',people.owner,'PUT',{...submitted,version:3,answers:{materials:[{...line,quantity:40.25}]},operationId:op()}));assert.equal(balance(e,'van'),59.75);assert.equal(r.document.answers.materials[0].priceMinor,2500);await ok(await call(e,'/api/jobs/stock-job/forms/form',people.owner,'PUT',{...submitted,version:4,submit:false,stockConfirmed:false,operationId:op()}));assert.equal(balance(e,'van'),100);await ok(await call(e,'/api/jobs/stock-job/forms/form',people.owner,'PUT',{...submitted,version:5,answers:{materials:[{...line,warehouseId:''}]},operationId:op()}));assert.ok(e.sqlite.prepare("SELECT id FROM stock_alerts WHERE id LIKE 'missing:%' AND active=1").get());}finally{e.sqlite.close();}});
test('Service protocol uses the same stock ledger with replay-safe confirmation and return',async()=>{const e=await setup();try{await job(e);const initial=await ok(await call(e,'/api/jobs/stock-job/service',people.worker)),b={version:initial.job.version,operationId:op(),finalizeReport:true,stockConfirmed:true,report:{work:'QA',date:'2026-12-08',materialItems:[{itemId:'mc_i_pipe',itemVersion:1,quantity:3.25,warehouseId:'van'}],photoIds:[]}};let r=await ok(await call(e,'/api/jobs/stock-job/service',people.worker,'PUT',b));assert.equal(balance(e,'van'),-3.25);await ok(await call(e,'/api/jobs/stock-job/service',people.worker,'PUT',b));assert.equal(balance(e,'van'),-3.25);await ok(await call(e,'/api/jobs/stock-job/service',people.worker,'PUT',{...b,version:r.job.version,operationId:op(),report:{...b.report,materialItems:[]}}));assert.equal(balance(e,'van'),0);}finally{e.sqlite.close();}});
test('Stock alerts are deduplicated and replenishment requests have explicit resolution',async()=>{const e=await setup();try{await move(e,'issue',3,{sourceId:'van'});await ok(await call(e,'/api/stock'));const n=e.sqlite.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='stock_alert'").get().n;await ok(await call(e,'/api/stock'));assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='stock_alert'").get().n,n);const inbox=await ok(await call(e,'/api/notifications'));assert.ok(JSON.stringify(inbox).includes('Sklad vyžaduje pozornost'));const b={operationId:op(),warehouseId:'van',itemId:'mc_i_pipe',quantity:10};await ok(await call(e,'/api/stock/requests/req',people.worker,'POST',b));await ok(await call(e,'/api/stock/requests/req',people.worker,'POST',b));assert.equal((await call(e,'/api/stock/requests/req2',people.worker,'POST',{...b,operationId:op()})).status,409);await move(e,'transfer',10);await ok(await call(e,'/api/stock/requests/req',people.owner,'POST',{operationId:op(),warehouseId:'van',version:1,resolve:true}));assert.equal(e.sqlite.prepare("SELECT state FROM stock_requests WHERE id='req'").get().state,'done');}finally{e.sqlite.close();}});
test('Concurrent inventory or transfer update rejects the entire stale operation',async()=>{const e=await setup();try{await move(e,'receipt',10,{targetId:'central'});const batch=e.DB.batch;let injected=false;e.DB.batch=async statements=>{if(!injected){injected=true;e.sqlite.prepare('UPDATE stock_clock SET version=version+1,token=? WHERE id=1').run('competing-change');}return batch(statements);};const r=await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'transfer',sourceId:'central',targetId:'van',items:[{itemId:'mc_i_pipe',quantity:5}]});assert.equal(r.status,409);assert.equal(balance(e,'central'),10);assert.equal(balance(e,'van'),0);}finally{e.sqlite.close();}});
test('Vehicle warehouse reuses the existing vehicle, driver reassignment removes access and duplicate links fail',async()=>{const e=await setup();try{await ok(await call(e,'/api/vehicles/car',people.owner,'PUT',{name:'QA auto',plate:'QA',model:'',vin:'',notes:'',odometer:0,version:0,operationId:op()}));const b={name:'Vehicle stock',kind:'vehicle',vehicleId:'car',company:'both',active:true,version:0,operationId:op()};await ok(await call(e,'/api/stock/warehouses/car-stock',people.owner,'PUT',b));assert.equal((await call(e,'/api/stock/warehouses/car-copy',people.owner,'PUT',{...b,operationId:op()})).status,409);await ok(await call(e,'/api/vehicles/drivers/'+people.worker.id,people.owner,'PUT',{operationId:op(),version:0,enabled:true,vehicleId:'car'}));assert.ok((await ok(await call(e,'/api/stock',people.worker))).warehouses.some(w=>w.id==='car-stock'));await ok(await call(e,'/api/vehicles/drivers/'+people.worker.id,people.owner,'PUT',{operationId:op(),version:1,enabled:false,vehicleId:null}));assert.ok(!(await ok(await call(e,'/api/stock',people.worker))).warehouses.some(w=>w.id==='car-stock'));assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM vehicles').get().n,1);}finally{e.sqlite.close();}});
test('Garden worker sees shared materials but not irrigation-only movement or inventory data',async()=>{const e=await setup();try{await ok(await call(e,'/api/companies/enable',people.owner,'POST',{confirm:true}));await ok(await call(e,'/api/materials/catalog/items/mc_i_private',people.owner,'PUT',{...item,name:'PRIVATE IRRIGATION',company:'irrigation'}));await ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'receipt',targetId:'van',items:[{itemId:'mc_i_private',quantity:10}]}));await ok(await call(e,'/api/stock/inventories/private-count',people.owner,'PUT',{warehouseId:'van',version:0,lines:[{itemId:'mc_i_private',expected:10,actual:10}],operationId:op(),confirm:false}));e.sqlite.prepare("DELETE FROM member_disciplines WHERE user_id=? AND discipline='irrigation'").run(people.worker.id);const r=await ok(await call(e,'/api/stock',people.worker));assert.equal(JSON.stringify(r).includes('PRIVATE IRRIGATION'),false);assert.equal(JSON.stringify(r).includes('mc_i_private'),false);}finally{e.sqlite.close();}});
test('Unassigned stock is visible to managers; confirmed unlimited consumption never deducts',async()=>{const e=await setup();try{await job(e);await ok(await call(e,'/api/stock/settings',people.owner,'PUT',{operationId:op(),warehouseId:'van',itemId:'mc_i_pipe',version:0,minimum:10,unlimited:true,location:''}));await ok(await call(e,'/api/jobs/stock-job/forms',people.worker,'POST',{id:'unlimited',templateId:'internal',operationId:op()}));await ok(await call(e,'/api/jobs/stock-job/forms/unlimited',people.worker,'PUT',{version:1,answers:{materials:[{itemId:'mc_i_pipe',itemVersion:1,quantity:100,warehouseId:'van'}]},submit:true,stockConfirmed:true,operationId:op()}));assert.equal(balance(e,'van'),0);assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM stock_entries').get().n,0);assert.equal(e.sqlite.prepare("SELECT tracked FROM stock_consumptions WHERE document_id='form:stock-job:unlimited'").get().tracked,0);}finally{e.sqlite.close();}});
test('A hundred-line transfer keeps bounded SQL parameters and balances both sides atomically',async()=>{const e=await setup();try{const items=[];for(let i=0;i<100;i++){const id='bulk-'+i;e.sqlite.prepare("INSERT INTO material_items(id,category_id,name,sku,unit,price_minor,currency,active,version,created_at,updated_at,updated_by,catalog_company,catalog_details) SELECT ?,category_id,name,sku,unit,price_minor,currency,active,version,created_at,updated_at,updated_by,catalog_company,catalog_details FROM material_items WHERE id='pipe'").run(id);items.push({itemId:'mc_i_'+id,quantity:0.125});}const prepare=e.DB.prepare;e.DB.prepare=sql=>{const stmt=prepare(sql),bind=stmt.bind;stmt.bind=(...args)=>{assert.ok(args.length<=100,'D1 parameter bound');return bind(...args);};return stmt;};await ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'transfer',sourceId:'central',targetId:'van',items}));assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM stock_entries').get().n,200);assert.equal(e.sqlite.prepare('SELECT SUM(quantity_milli) n FROM stock_entries').get().n,0);}finally{e.sqlite.close();}});
test('Unlimited policy changes preserve prior confirmed deductions and only new quantity follows the new policy',async()=>{const e=await setup();try{await job(e);await move(e,'receipt',100);await ok(await call(e,'/api/jobs/stock-job/forms',people.worker,'POST',{id:'policy',templateId:'internal',operationId:op()}));const save=async(version,quantity)=>ok(await call(e,'/api/jobs/stock-job/forms/policy',people.owner,'PUT',{version,submit:true,stockConfirmed:true,answers:{materials:[{itemId:'mc_i_pipe',itemVersion:1,quantity,warehouseId:'van'}]},operationId:op()}));await save(1,35);assert.equal(balance(e,'van'),65);await ok(await call(e,'/api/stock/settings',people.owner,'PUT',{operationId:op(),warehouseId:'van',itemId:'mc_i_pipe',version:0,minimum:0,unlimited:true,location:''}));await save(2,35);assert.equal(balance(e,'van'),65);await save(3,40);assert.equal(balance(e,'van'),65);await save(4,30);assert.equal(balance(e,'van'),70);await ok(await call(e,'/api/jobs/stock-job/forms/policy',people.owner,'PUT',{version:5,submit:false,stockConfirmed:false,answers:{materials:[]},operationId:op()}));assert.equal(balance(e,'van'),100);}finally{e.sqlite.close();}});
test('Movement history pages have stable cursors and no missing or repeated rows',async()=>{const e=await setup();try{e.sqlite.prepare("INSERT INTO stock_operations(id,actor_id,hash,kind,created_at) VALUES('history',?,'qa','receipt',1)").run(people.owner.id);const insert=e.sqlite.prepare("INSERT INTO stock_entries(id,operation_id,warehouse_id,item_id,quantity_milli,unit,item_name) VALUES(?,'history','van','mc_i_pipe',1,'m','QA')");for(let i=0;i<1002;i++)insert.run('history:'+String(i).padStart(4,'0'));const first=await ok(await call(e,'/api/stock',people.worker));assert.equal(first.movements.length,1000);assert.ok(first.nextCursor);const next=await ok(await call(e,'/api/stock?cursor='+encodeURIComponent(JSON.stringify(first.nextCursor)),people.worker));assert.equal(next.movements.length,2);assert.equal(next.nextCursor,null);assert.equal(new Set([...first.movements,...next.movements].map(e=>e.id)).size,1002);}finally{e.sqlite.close();}});
test('Disabling materials also hides stock endpoints and existing stock notifications',async()=>{const e=await setup();try{await move(e,'issue',1,{sourceId:'van'});e.sqlite.prepare("INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1").run(JSON.stringify({materials:false,notifications:true}));assert.equal((await call(e,'/api/stock')).status,403);const inbox=await ok(await call(e,'/api/notifications'));assert.equal(JSON.stringify(inbox).includes('stock_alert'),false);}finally{e.sqlite.close();}});
test('Warehouse history keeps quantities but hides notes and links to jobs outside the worker scope',async()=>{const e=await setup();try{await ok(await call(e,'/api/jobs/private-job',people.owner,'PUT',{title:'Private job',version:0,status:'planned',assignedTo:people.owner.id}));await move(e,'consume',1,{sourceId:'van',jobId:'private-job',note:'Private customer note'});const stock=await ok(await call(e,'/api/stock',people.worker));assert.equal(stock.movements[0].quantity,-1);assert.equal(stock.movements[0].job_id,null);assert.equal(stock.movements[0].note,'');}finally{e.sqlite.close();}});

const replenish=(e,id,quantity)=>call(e,'/api/stock/requests/'+id,people.worker,'POST',{
 operationId:op(),warehouseId:'van',itemId:'mc_i_pipe',quantity
});
const resolveRequest=(e,id,operationId=op(),actor=people.owner)=>call(e,'/api/stock/requests/'+id,actor,'POST',{
 operationId,warehouseId:'van',version:1,resolve:true
});
async function incomplete(e,id,receivedMilli,requiredMilli=8000){
 const r=await resolveRequest(e,id);
 assert.equal(r.status,409);
 const body=await r.json();
 assert.equal(body.code,'stock_replenishment_incomplete');
 assert.equal(body.requiredMilli,requiredMilli);
 assert.equal(body.receivedMilli,receivedMilli);
 assert.equal(e.sqlite.prepare('SELECT state FROM stock_requests WHERE id=?').get(id).state,'open');
}
test('Replenishment counts only new inbound, uncorrected deliveries of the requested item, exactly once',async t=>{
 const e=await setup();t.after(()=>e.sqlite.close());
 t.mock.method(Date,'now',()=>1765560000000);
 await move(e,'receipt',100,{targetId:'central'});
 await move(e,'transfer',49);
 await ok(await replenish(e,'today',8));
 await incomplete(e,'today',0);
 await ok(await call(e,'/api/materials/catalog/items/mc_i_hose',people.owner,'PUT',{...item,name:'Hadice',sku:'hose'}));
 await move(e,'receipt',10,{items:[{itemId:'mc_i_hose',quantity:8}]});
 await move(e,'receipt',8,{targetId:'central'});
 await move(e,'transfer',8,{sourceId:'van',targetId:'central'});
 await incomplete(e,'today',0);
 const transferId=op();
 for(let i=0;i<2;i++)await move(e,'transfer',3.125,{operationId:transferId});
 await incomplete(e,'today',3125);
 await ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'correction',note:'Chybné auto',correctionOf:transferId}));
 await incomplete(e,'today',0);
 await move(e,'receipt',4.875);
 await incomplete(e,'today',4875);
 await move(e,'transfer',3.125);
 assert.equal((await resolveRequest(e,'today',op(),people.worker)).status,403);
 const before=balance(e,'van'),finish=op();
 await ok(await resolveRequest(e,'today',finish));
 await ok(await resolveRequest(e,'today',finish));
 assert.equal(balance(e,'van'),before);
 assert.equal((await resolveRequest(e,'today')).status,409);
 await ok(await replenish(e,'tomorrow',8));
 await incomplete(e,'tomorrow',0);
 await move(e,'receipt',8);
 await ok(await resolveRequest(e,'tomorrow'));
});
test('A concurrent reversal invalidates the entire replenishment confirmation and legacy requests stay actionable',async t=>{
 const e=await setup();t.after(()=>e.sqlite.close());
 await move(e,'receipt',5);
 const when=e.sqlite.prepare("SELECT MAX(created_at) at FROM stock_operations WHERE kind='receipt'").get().at;
 e.sqlite.prepare('INSERT INTO stock_requests(id,warehouse_id,item_id,quantity_milli,created_at,created_by) VALUES(?,?,?,?,?,?)').run('legacy','van','mc_i_pipe',5000,when,people.worker.id);
 await incomplete(e,'legacy',0,5000);
 t.mock.method(Date,'now',()=>when+1);
 const receipt=await move(e,'receipt',5);
 const original=e.DB.batch;
 let intervened=false;
 e.DB.batch=async statements=>{
  if(!intervened){
   intervened=true;
   await ok(await call(e,'/api/stock/movements',people.owner,'POST',{operationId:op(),kind:'correction',correctionOf:receipt.operationId,note:'Překlep'}));
  }
  return original(statements);
 };
 const stale=op();
 assert.equal((await resolveRequest(e,'legacy',stale)).status,409);
 assert.ok(intervened);
 assert.equal(e.sqlite.prepare('SELECT id FROM stock_operations WHERE id=?').get(stale),undefined);
 await incomplete(e,'legacy',0,5000);
 await move(e,'receipt',5);
 await ok(await resolveRequest(e,'legacy'));
});

test('Unlimited supplies require a new receipt without changing the untracked balance',async t=>{
 const e=await setup();t.after(()=>e.sqlite.close());
 await ok(await call(e,'/api/stock/settings',people.owner,'PUT',{operationId:op(),warehouseId:'van',itemId:'mc_i_pipe',version:0,minimum:0,unlimited:true}));
 await move(e,'receipt',10);
 await ok(await replenish(e,'unlimited',8));
 await incomplete(e,'unlimited',0);
 await move(e,'receipt',3);
 await incomplete(e,'unlimited',3000);
 await move(e,'receipt',5);
 await ok(await resolveRequest(e,'unlimited'));
 assert.equal(balance(e,'van'),0);
});

test('A manager clears a warehouse assignee without detaching its archived vehicle', async () => {
 const e=await setup();
 try {
  await ok(await call(e,'/api/vehicles/test-car',people.owner,'PUT',{name:'Test car',plate:'TESTCAR',model:'',vin:'',notes:'',odometer:0,version:0,operationId:op()}));
  const stock={name:'Test vehicle stock',kind:'vehicle',vehicleId:'test-car',responsibleId:people.reader.id,company:'irrigation',active:true,version:0,operationId:op()};
  await ok(await call(e,'/api/stock/warehouses/test-car-stock',people.admin,'PUT',stock));
  await ok(await call(e,'/api/vehicles/test-car',people.owner,'DELETE',{version:1,operationId:op()}));
  const member='/api/members/'+people.reader.id;
  assert.equal((await call(e,member,people.admin,'DELETE')).status,409);
  assert.equal((await call(e,'/api/stock/warehouses/new-stock',people.admin,'PUT',{...stock,operationId:op()})).status,400);
  const edit={...stock,responsibleId:'',version:1,operationId:op()};
  assert.equal((await call(e,'/api/stock/warehouses/test-car-stock',people.worker,'PUT',edit)).status,403);
  await ok(await call(e,'/api/stock/warehouses/test-car-stock',people.admin,'PUT',edit));
  await ok(await call(e,member,people.admin,'DELETE'));
  assert.deepEqual({...e.sqlite.prepare("SELECT vehicle_id,responsible_id,active FROM stock_warehouses WHERE id='test-car-stock'").get()},{vehicle_id:'test-car',responsible_id:null,active:1});
  assert.ok(e.sqlite.prepare("SELECT archived_at FROM vehicles WHERE id='test-car'").get().archived_at);
 } finally {e.sqlite.close();}
});
