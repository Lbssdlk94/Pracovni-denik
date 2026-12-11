import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment,people,request} from './fixtures.mjs';
import {normalizeFeatures} from '../web/features.js';
const ctx={waitUntil:p=>Promise.resolve(p).catch(()=>{})};
const call=(env,path,user=people.owner,method='GET',value)=>api(request(path,user,method,value),env,ctx);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const id=()=>crypto.randomUUID();
async function setup(){
 const e=environment();await ok(await call(e,'/api/me'));
 for(const role of ['worker','admin','reader']){await ok(await call(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call(e,'/api/me',people[role]));}
 for(const car of ['car-a','car-b'])await ok(await call(e,'/api/vehicles/'+car,people.owner,'PUT',{operationId:id(),version:0,name:car,odometer:1000}));
 await ok(await call(e,'/api/vehicles/drivers/'+people.worker.id,people.owner,'PUT',{operationId:id(),version:0,enabled:true,vehicleId:'car-a'}));
 return e;
}
const diesel=vehicleId=>({type:'diesel',target:'vehicle',litersMilli:23456,vehicleId,odometer:1100,full:true});
const purchase=()=>({id:id(),operationId:id(),kind:'purchase',title:'Test tankování',quantity:1,unit:'ks',estimatedMinor:80000,category:'other',discipline:'irrigation'});
const action=(e,row,user,action,extra={})=>call(e,'/api/team-office/'+row.id+'/action',user,'POST',{operationId:id(),version:row.version,action,...extra});
const manual=(e,car,km,l,full=true)=>call(e,'/api/vehicles/'+car+'/entries/'+id(),people.owner,'PUT',{operationId:id(),version:0,kind:'fuel',date:'2026-11-20',odometer:km,costMinor:10000,litersMilli:l,full});
test('fuel expense is one authoritative purchase, snapshot target, and pending never books consumption or financial totals',async()=>{
 const e=await setup();try{
  const o=await ok(await call(e,'/api/team-office/options',people.worker));assert.deepEqual(o.fuelVehicles,[{userId:people.worker.id,vehicleId:'car-a',vehicleName:'car-a'}]);
  assert.equal((await ok(await call(e,'/api/team-office/options',people.reader))).fuelVehicles.length,0);
  await ok(await manual(e,'car-a',1000,10000));
  let p=(await ok(await call(e,'/api/team-office',people.worker,'POST',purchase()))).record;
  p=(await ok(await action(e,p,people.owner,'approve'))).record;
  for(const fuel of [diesel('car-b'),{type:'gasoline',target:'vehicle',vehicleId:'car-a',litersMilli:1000},{type:'diesel',target:'machine',vehicleId:'car-a',litersMilli:1000},{type:'diesel',target:'machine',litersMilli:1.5}]){
   assert.ok([400,409].includes((await action(e,p,people.worker,'submit_expense',{actualMinor:80000,date:'2026-11-21',fuel})).status));
  }
  p=(await ok(await action(e,p,people.worker,'submit_expense',{actualMinor:80000,date:'2026-11-21',fuel:diesel('car-a')}))).record;
  assert.equal(p.data.fuel.litersMilli,23456);assert.equal(p.data.fuel.vehicleName,'car-a');
  let a=await ok(await call(e,'/api/vehicles/car-a',people.worker));
  assert.equal(a.entries.find(x=>x.sourcePurchaseId===p.id).pending,true);assert.equal(a.consumption,null);assert.equal(e.sqlite.prepare("SELECT count(*) n FROM vehicle_entries").get().n,1);
  assert.equal((await ok(await call(e,'/api/team-office/summary?month=2026-11'))).expense,0);
  // Switch vehicles after submission. The purchase remains recorded against car-a.
  await ok(await call(e,'/api/vehicles/selection',people.worker,'PUT',{operationId:id(),version:1,vehicleId:'car-b'}));
  assert.equal((await call(e,'/api/vehicles/car-a',people.worker)).status,403);
  assert.equal((await ok(await call(e,'/api/vehicles/car-b',people.worker))).entries.length,0);
  const op=id(),approval={action:'buy',version:p.version,operationId:op,actualMinor:81000,fuel:{...diesel('car-a'),litersMilli:24000}};
  p=(await ok(await call(e,'/api/team-office/'+p.id+'/action',people.owner,'POST',approval))).record;
  assert.equal(p.status,'bought');
  assert.equal((await ok(await call(e,'/api/team-office/'+p.id+'/action',people.owner,'POST',approval))).replayed,true);
  a=await ok(await call(e,'/api/vehicles/car-a'));
  const f=a.entries.find(x=>x.sourcePurchaseId===p.id);assert.equal(f.pending,false);assert.equal(f.costMinor,81000);assert.equal(f.litersMilli,24000);assert.equal(a.consumption,24);
  assert.equal((await ok(await call(e,'/api/team-office/summary?month=2026-11'))).expense,81000);
  assert.equal(e.sqlite.prepare("SELECT count(*) n FROM office_records WHERE kind='money'").get().n,1);
  assert.equal(e.sqlite.prepare("SELECT count(*) n FROM vehicle_entries").get().n,1);
  assert.equal((await call(e,'/api/vehicles/car-a/entries/'+encodeURIComponent(f.id),people.owner,'PUT',{operationId:id(),version:0,kind:'fuel',date:'2026-11-21',odometer:1100,costMinor:81000,litersMilli:24000,full:true})).status,404);
  assert.equal((await action(e,p,people.owner,'buy',{actualMinor:81000})).status,409);
  assert.equal((await call(e,'/api/vehicles/car-a',people.reader)).status,403);
 }finally{e.sqlite.close();}
});
test('machine diesel and gasoline never create a fleet row; rejected entries disappear; missing mileage is not invented',async()=>{
 const e=await setup();try{
  for(const fuel of [{type:'diesel',target:'machine',litersMilli:1550},{type:'gasoline',target:'machine',litersMilli:2500}]){
   let p=(await ok(await call(e,'/api/team-office',people.worker,'POST',purchase()))).record;p=(await ok(await action(e,p,people.owner,'approve'))).record;
   p=(await ok(await action(e,p,people.worker,'submit_expense',{actualMinor:8000,date:'2026-11-21',fuel}))).record;
   p=(await ok(await action(e,p,people.owner,'buy'))).record;assert.equal(p.data.category,'tools');assert.equal(p.data.fuel.target,'machine');
  }
  assert.equal((await ok(await call(e,'/api/vehicles/car-a',people.worker))).entries.length,0);
  let r=(await ok(await call(e,'/api/team-office',people.worker,'POST',purchase()))).record;r=(await ok(await action(e,r,people.owner,'approve'))).record;
  r=(await ok(await action(e,r,people.worker,'submit_expense',{actualMinor:8000,date:'2026-11-21',fuel:{...diesel('car-a'),full:false,odometer:null}}))).record;
  assert.equal((await ok(await call(e,'/api/vehicles/car-a',people.worker))).entries[0].odometer,null);
  await ok(await action(e,r,people.owner,'reject',{reason:'Oprava účtenky'}));assert.equal((await ok(await call(e,'/api/vehicles/car-a',people.worker))).entries.length,0);
  await ok(await call(e,'/api/vehicles/selection',people.worker,'PUT',{operationId:id(),version:1,vehicleId:null}));
  let q=(await ok(await call(e,'/api/team-office',people.worker,'POST',purchase()))).record;q=(await ok(await action(e,q,people.owner,'approve'))).record;
  assert.equal((await action(e,q,people.worker,'submit_expense',{actualMinor:8000,date:'2026-11-21',fuel:diesel('car-a')})).status,409);
 }finally{e.sqlite.close();}
});
test('advance expense submission and manager direct purchase preserve canonical fuel history on exact retry',async()=>{
 const e=await setup();try{
  const advance=(await ok(await call(e,'/api/office-finance',people.owner,'POST',{id:id(),operationId:id(),kind:'advance',discipline:'irrigation',title:'Záloha tankování',beneficiaryId:people.worker.id,amountMinor:100000,date:'2026-11-20'}))).item;
  const payload={id:id(),operationId:id(),advanceId:advance.id,title:'Nafta',actualMinor:25000,date:'2026-11-21',fuel:diesel('car-a')};
  assert.equal((await call(e,'/api/team-office/report-expense',people.reader,'POST',payload)).status,403);
  let p=(await ok(await call(e,'/api/team-office/report-expense',people.worker,'POST',payload))).record;
  assert.equal((await ok(await call(e,'/api/team-office/report-expense',people.worker,'POST',payload))).record.id,p.id);
  let a=await ok(await call(e,'/api/vehicles/car-a',people.worker));assert.equal(a.entries.length,1);assert.equal(a.entries[0].pending,true);
  await ok(await call(e,'/api/vehicles/selection',people.worker,'PUT',{operationId:id(),version:1,vehicleId:'car-b'}));
  // A transport retry does not fail just because the current vehicle changed.
  assert.equal((await ok(await call(e,'/api/team-office/report-expense',people.worker,'POST',payload))).record.id,p.id);
  p=(await ok(await action(e,p,people.admin,'buy'))).record;assert.equal(p.status,'bought');assert.equal((await ok(await call(e,'/api/vehicles/car-a'))).entries.length,1);
  const direct={...payload,id:id(),operationId:id(),fuel:diesel('car-b'),actualMinor:15000};
  const d=await ok(await call(e,'/api/team-office/advance-purchase',people.admin,'POST',direct));
  assert.equal(d.record.ownerId,people.worker.id);assert.equal((await ok(await call(e,'/api/team-office/advance-purchase',people.admin,'POST',direct))).replayed,true);
  assert.equal((await ok(await call(e,'/api/vehicles/car-b'))).entries.length,1);
  assert.equal(e.sqlite.prepare("SELECT count(*) n FROM office_records WHERE kind='money'").get().n,2);
  assert.equal(e.sqlite.prepare("SELECT count(*) n FROM office_advance_purchases").get().n,2);
  assert.equal(e.sqlite.prepare("SELECT count(*) n FROM vehicle_entries").get().n,0);
  await ok(await call(e,'/api/features',people.owner,'PUT',{version:0,features:normalizeFeatures({fleetFuel:false})}));
  assert.equal((await ok(await call(e,'/api/team-office/options',people.worker))).fuelVehicles.length,0);
 }finally{e.sqlite.close();}
});
test('assistant fleet aggregate counts only approved vehicle diesel once, including mirrored receipt status',async()=>{
 const e=await setup();try{
  await ok(await manual(e,'car-a',1000,10000));
  async function add(fuel,amount,status){
   let p=(await ok(await call(e,'/api/team-office',people.worker,'POST',purchase()))).record;p=(await ok(await action(e,p,people.owner,'approve'))).record;
   p=(await ok(await action(e,p,people.worker,'submit_expense',{actualMinor:amount,date:'2026-11-21',fuel}))).record;
   if(status==='bought')p=(await ok(await action(e,p,people.owner,'buy'))).record;
   if(status==='rejected')p=(await ok(await action(e,p,people.owner,'reject',{reason:'Test'}))).record;
   return p;
  }
  const linked=await add(diesel('car-a'),45000,'bought');
  await add(diesel('car-a'),32000,'pending');
  await add(diesel('car-a'),12000,'rejected');
  await add({type:'gasoline',target:'machine',litersMilli:5000},8000,'bought');
  await add({type:'diesel',target:'machine',litersMilli:10000},11000,'bought');
  const receiptReq=new Request('https://zavlahy.test/api/team-office/'+linked.id+'/receipts/'+id(),{method:'PUT',headers:{'content-type':'image/jpeg','x-file-name':'test.jpg','x-zavlahy-request':'1','oai-authenticated-user-id':people.worker.id,'oai-authenticated-user-email':people.worker.email},body:new Uint8Array([255,216,255,1,2,3])});
  await ok(await api(receiptReq,e,ctx));
  const reply=(await ok(await call(e,'/api/assistant',people.owner,'POST',{text:'Ukaž výdaje vozidel 2026-11'}))).reply;
  assert.match(reply,/Palivo: 550,00\s*Kč/);assert.match(reply,/Celkem: 550,00\s*Kč/);assert.match(reply,/1 z 2/);
  assert.match((await ok(await call(e,'/api/assistant',people.worker,'POST',{text:'Ukaž výdaje vozidel 2026-11'}))).reply,/pouze správci/);
  assert.equal((await ok(await call(e,'/api/team-office/summary?month=2026-11'))).expense,64000);
 }finally{e.sqlite.close();}
});