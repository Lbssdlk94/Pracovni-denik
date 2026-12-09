import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';
import {normalizeMaterialCode,materialAppCode,materialCodeMatches} from '../web/material-code-model.js';
const ctx={waitUntil:p=>p.catch(()=>{})},root='/api/material-codes',body={name:'Fixture pipe',categoryId:'mc_i_material-category-pipes',sku:'PIPE',unit:'m',priceMinor:1500,purchasePriceMinor:750,currency:'CZK',active:true,company:'both',version:0};
const ok=r=>assert.equal(r.http,200,JSON.stringify(r));
async function scenario(fn,through=Infinity){
 const env=environment(':memory:',through),original=globalThis.fetch;globalThis.fetch=async()=>{throw Error('External network disabled in synthetic barcode test');};
 const call=async(path,p=people.owner,method='GET',b,headers={'x-work-discipline':'all'})=>{const r=await api(request(path,p,method,b,headers),env,ctx);return {http:r.status,...await r.json()};};
 const create=async(id,extra={})=>{const r=await call('/api/materials/catalog/items/'+id,people.owner,'PUT',{...body,...extra});ok(r);return r.item;};
 try{ok(await call('/api/me'));for(const role of ['worker','admin','reader']){ok(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role}));ok(await call('/api/me',people[role]));}await fn({env,call,create});}finally{env.sqlite.close();globalThis.fetch=original;}
}
test('Retail formats preserve leading zeroes and unify UPC/EAN/UPC-E; generated QR exact and strict malformed codes rejected',()=>{
 const upc=normalizeMaterialCode('upc_a','036000291452'),ean=normalizeMaterialCode('ean_13','0036000291452');
 assert.equal(upc.key,ean.key);assert.equal(normalizeMaterialCode('ean8','96385074').type,'ean8');
 assert.equal(normalizeMaterialCode('upce','04252614').key,normalizeMaterialCode('upca','042100005264').key);
 assert.equal(materialAppCode('mc_i_pipe'),'PD1:ITEM:mc_i_pipe');assert.ok(materialCodeMatches(normalizeMaterialCode('code_128','007'),normalizeMaterialCode('qr','007')));
 assert.throws(()=>normalizeMaterialCode('ean13','4006381333930'));assert.throws(()=>normalizeMaterialCode('ean8','123456'));
 assert.equal(normalizeMaterialCode('ean','1234567890123',{strict:false}).value,'1234567890123');
});
test('Real authenticated catalog code assignments reuse price revisions, reject duplicates and replay, explicitly reassign atomically',()=>scenario(async({env,call,create})=>{
 const a=await create('mc_i_a'),b=await create('mc_i_b');
 let list=await call(root,people.worker);ok(list);assert.equal(list.items.find(i=>i.id===a.id).codes[0].value,materialAppCode(a.id));assert.ok(!JSON.stringify(list).includes('purchasePriceMinor'));
 const reader=await call(root,people.reader);ok(reader);assert.ok(reader.items.some(i=>i.id===a.id));assert.deepEqual(reader.proposals,[]);assert.equal(reader.canManage,false);
 const preview=await call(root,people.owner,'GET',undefined,{'x-work-diary-preview-role':'reader','x-work-discipline':'all'});ok(preview);assert.equal(preview.canManage,false);assert.deepEqual(preview.proposals,[]);
 const assign={operationId:'assign1',itemId:a.id,itemVersion:a.version,type:'upca',value:'036000291452'};
 assert.equal((await call(root+'/assign',people.worker,'POST',assign)).http,403);assert.equal((await call(root+'/assign',people.reader,'POST',assign)).http,403);assert.equal((await call(root+'/assign',people.owner,'POST',assign,{'x-work-diary-preview-role':'reader'})).http,403);
 let r=await call(root+'/assign',people.owner,'POST',assign);ok(r);assert.equal(r.item.itemVersion,2);assert.equal((await call(root+'/assign',people.owner,'POST',assign)).replayed,true);
 assert.equal((await call(root+'/assign',people.owner,'POST',{...assign,value:'042100005264'})).http,409);
 const target=await call(root+'/lookup?code=0036000291452&format=ean_13',people.worker);ok(target);assert.equal(target.target.item.id,a.id);assert.equal(target.target.item.priceMinor,1500);
 assert.equal((await call(root+'/assign',people.owner,'POST',{operationId:'dup',itemId:b.id,itemVersion:1,type:'ean13',value:'0036000291452'})).http,409);
 assert.equal((await call('/api/materials/catalog/items/mc_i_c',people.owner,'PUT',{...body,identifiers:[{type:'ean',value:'0036000291452'}]})).http,409);
 r=await call(root+'/assign',people.owner,'POST',{operationId:'move',itemId:b.id,itemVersion:1,type:'ean13',value:'0036000291452',replaceItemId:a.id,replaceItemVersion:2});ok(r);assert.equal(r.item.id,b.id);
 assert.equal((await call(root+'/lookup?code=036000291452&format=upca',people.worker)).target.item.id,b.id);
 assert.equal(JSON.parse(env.sqlite.prepare("SELECT snapshot FROM material_item_revisions WHERE item_id='a' AND item_version=3").get().snapshot).priceMinor,1500);
 assert.equal((await call(root+'/assign',people.owner,'POST',{operationId:'reserved',itemId:a.id,itemVersion:3,type:'qr',value:materialAppCode(b.id)})).http,400);
 r=await call(root+'/remove',people.owner,'POST',{operationId:'remove',itemId:b.id,itemVersion:2,type:'ean13',value:'0036000291452'});ok(r);
 assert.equal((await call(root+'/lookup?code=036000291452&format=upca')).status,'unknown');
 assert.equal((await call(root+'/lookup?code='+encodeURIComponent(materialAppCode(a.id))+'&format=qr')).target.item.id,a.id);
}));
test('Legacy duplicate codes survive additive migration and unrelated edits; visible ambiguity is resolved only explicitly',()=>scenario(async({env,call,create})=>{
 const a=await create('mc_i_a',{identifiers:[{type:'ean',value:'1234567890123'}]}),b=await create('mc_i_b',{identifiers:[{type:'ean',value:'1234567890123'}]});
 env.sqlite.exec(readFileSync('drizzle/0089_material_codes.sql','utf8'));
 let r=await call(root+'/lookup?code=1234567890123&format=ean13',people.worker);ok(r);assert.equal(r.status,'ambiguous');
 r=await call('/api/materials/catalog/items/mc_i_a',people.owner,'PUT',{...body,version:1,name:'Renamed',identifiers:a.identifiers});ok(r);
 assert.equal((await call(root+'/lookup?code=1234567890123&format=ean13')).status,'ambiguous');
 r=await call(root+'/remove',people.owner,'POST',{operationId:'resolve-legacy',itemId:b.id,itemVersion:1,type:'ean13',value:'1234567890123'});ok(r);
 assert.equal((await call(root+'/lookup?code=1234567890123&format=ean13')).target.item.id,a.id);
},88));
test('Unknown code proposal stays separate from catalog and resolves only with explicit management choice; scoped stock codes and balance lookup',()=>scenario(async({env,call,create})=>{
 const a=await create('mc_i_a');ok(await call('/api/jobs/job-code',people.owner,'PUT',{title:'Fixture job',assignedTo:people.worker.id,status:'planned',version:0}));
 const p={operationId:'unknown',type:'code128',value:'CODE-NEVER-SEEN',jobId:'job-code',proposedItemId:a.id,note:'Fixture proposal'};
 let r=await call(root+'/proposals',people.worker,'POST',p);ok(r);assert.equal(r.proposal.status,'open');assert.equal((await call(root+'/proposals',people.worker,'POST',p)).replayed,true);
 assert.equal((await call(root+'/lookup?code=CODE-NEVER-SEEN&jobId=job-code',people.worker)).status,'unknown');
 const resolve={operationId:'resolve',version:1,itemId:a.id,itemVersion:1,decision:'assign'};
 assert.equal((await call(root+'/proposals/unknown/resolve',people.worker,'POST',resolve)).http,403);
 r=await call(root+'/proposals/unknown/resolve',people.owner,'POST',resolve);ok(r);assert.equal(r.proposal.status,'assigned');assert.equal((await call(root+'/proposals/unknown/resolve',people.owner,'POST',resolve)).replayed,true);
 assert.equal((await call(root+'/lookup?code=CODE-NEVER-SEEN&jobId=job-code',people.worker)).target.item.id,a.id);
 ok(await call('/api/stock/warehouses/van',people.owner,'PUT',{name:'Fixture warehouse',kind:'other',responsibleId:people.worker.id,company:'both',active:true,version:0,operationId:'warehouse'}));
 const location={operationId:'bin-code',version:0,type:'qr',value:'BIN-1',targetKind:'bin',warehouseId:'van',location:'A-1'};
 r=await call(root+'/locations',people.owner,'POST',location);ok(r);assert.equal(r.location.name,'Fixture warehouse · A-1');
 assert.equal((await call(root+'/lookup?code=BIN-1&format=qr&jobId=job-code',people.worker)).target.warehouseId,'van');
 assert.equal((await call(root+'/locations',people.owner,'POST',{...location,operationId:'dup-bin',value:'CODE-NEVER-SEEN'})).http,409);
 assert.equal((await call(root+'/assign',people.owner,'POST',{operationId:'dup-from-bin',itemId:a.id,itemVersion:2,type:'qr',value:'BIN-1'})).http,409);
 ok(await call('/api/stock/movements',people.owner,'POST',{operationId:'negative',kind:'issue',sourceId:'van',items:[{itemId:a.id,quantity:2.125}]}));
 r=await call(root+'/lookup?code=CODE-NEVER-SEEN&jobId=job-code&warehouseId=van',people.worker);ok(r);assert.equal(r.target.quantity,-2.125);
 assert.equal(env.sqlite.prepare("SELECT quantity_milli FROM stock_balances WHERE warehouse_id='van' AND item_id='mc_i_a'").get().quantity_milli,-2125);
 ok(await call(root+'/locations/bin-code/remove',people.owner,'POST',{operationId:'remove-bin',version:1}));
 assert.equal((await call(root+'/lookup?code=BIN-1&format=qr',people.worker)).status,'unknown');
}));
test('Company grants and vehicle assignment scope lookups, proposals and read-only preview without exposing hidden data',()=>scenario(async({env,call,create})=>{
 ok(await call('/api/companies/enable',people.owner,'POST',{confirm:true}));
 const shared=await create('mc_i_shared',{identifiers:[{type:'code128',value:'SHARED-KEY'}]}),privateItem=await create('mc_i_private',{company:'irrigation',identifiers:[{type:'code128',value:'IRRIGATION-PRIVATE'}]});
 ok(await call('/api/materials/catalog/categories/mc_g_cat',people.owner,'PUT',{version:0,name:'Garden fixture',sortOrder:0,active:true}));
 const garden=await create('mc_g_item',{categoryId:'mc_g_cat',company:'garden',identifiers:[{type:'qr',value:'GARDEN-KEY'}]});
 env.sqlite.prepare("DELETE FROM member_disciplines WHERE user_id=? AND discipline='irrigation'").run(people.worker.id);
 const headers={'x-work-discipline':'garden'},view=await call(root+'?company=all',people.worker,'GET',undefined,headers);ok(view);
 assert.ok(view.items.some(i=>i.id===shared.id));assert.ok(view.items.some(i=>i.id===garden.id));assert.ok(!view.items.some(i=>i.id===privateItem.id));
 assert.equal((await call(root+'/lookup?code=IRRIGATION-PRIVATE',people.worker,'GET',undefined,headers)).status,'unknown');
 assert.equal((await call(root+'?company=irrigation',people.worker,'GET',undefined,headers)).http,403);
 ok(await call('/api/jobs/garden-scan',people.owner,'PUT',{title:'Garden fixture',assignedTo:people.worker.id,status:'planned',version:0,discipline:'garden'},headers));
 const proposal={operationId:'garden-proposal',type:'qr',value:'GARDEN-NEW',jobId:'garden-scan',proposedItemId:privateItem.id};
 assert.equal((await call(root+'/proposals',people.worker,'POST',proposal,headers)).http,404);
 ok(await call(root+'/proposals',people.worker,'POST',{...proposal,proposedItemId:garden.id},headers));
 const resolve={operationId:'resolve-garden',version:1,itemId:privateItem.id,itemVersion:1,decision:'assign'};
 assert.equal((await call(root+'/proposals/garden-proposal/resolve',people.owner,'POST',resolve,headers)).http,404);
 ok(await call('/api/vehicles/car',people.owner,'PUT',{name:'Synthetic car',plate:'FIXTURE',model:'',vin:'',notes:'',odometer:0,version:0,operationId:'car'}));
 ok(await call('/api/stock/warehouses/car-stock',people.owner,'PUT',{name:'Car stock',kind:'vehicle',vehicleId:'car',company:'garden',active:true,version:0,operationId:'car-stock'},headers));
 ok(await call(root+'/locations',people.owner,'POST',{operationId:'car-code',version:0,type:'qr',value:'PD1:VEHICLE:car',targetKind:'vehicle',vehicleId:'car'},headers));
 const uri=root+'/lookup?code='+encodeURIComponent('PD1:VEHICLE:car')+'&format=qr&jobId=garden-scan';
 assert.equal((await call(uri,people.worker,'GET',undefined,headers)).status,'unknown');
 ok(await call('/api/vehicles/drivers/'+people.worker.id,people.owner,'PUT',{operationId:'driver',version:0,enabled:true,vehicleId:'car'},headers));
 const workerView=await call(root+'?jobId=garden-scan',people.worker,'GET',undefined,headers);ok(workerView);assert.equal(workerView.vehicleId,'car');assert.equal((await call(uri,people.worker,'GET',undefined,headers)).target.warehouseId,'car-stock');
 const ownerView=await call(root+'?company=garden',people.owner,'GET',undefined,headers);assert.ok(ownerView.locations.some(l=>l.id==='car-code'));
 const readerPreview=await call(root+'?company=garden',people.owner,'GET',undefined,{...headers,'x-work-diary-preview-role':'reader'});ok(readerPreview);assert.ok(!readerPreview.locations.some(l=>l.id==='car-code'));assert.deepEqual(readerPreview.proposals,[]);
 ok(await call('/api/vehicles/drivers/'+people.worker.id,people.owner,'PUT',{operationId:'driver-off',version:1,enabled:false,vehicleId:null},headers));
 assert.equal((await call(uri,people.worker,'GET',undefined,headers)).status,'unknown');
}));

test('Internal label aliases verified by authenticated read, resolve without catalog writes, and never replace supplier codes',()=>scenario(async({env,call,create})=>{
 const {materialLabelCode}=await import('../web/material-code-model.js');
 const a=await create('mc_i_label_fixture',{identifiers:[{type:'code128',value:'SUPPLIER-42'}]});
 const b=await create('mc_i_label_fixture_second');
 const label=materialLabelCode(a.id),url=root+'/lookup?format=code128&code='+label;
 let r=await call(url,people.worker);ok(r);assert.equal(r.target.item.id,a.id);
 r=await call(root+'/labels?company=all',people.owner);ok(r);assert.deepEqual(r.items.find(i=>i.id===a.id),{id:a.id,code:label,valid:true});
 assert.equal((await call(root+'/lookup?code=SUPPLIER-42',people.worker)).target.item.id,a.id);
 assert.equal((await call(root+'/assign',people.owner,'POST',{operationId:'reserve-label',itemId:b.id,itemVersion:b.version,type:'code128',value:label})).http,400);
 assert.equal((await call(root+'/lookup?code='+encodeURIComponent(materialAppCode(a.id))+'&format=qr',people.worker)).target.item.id,a.id);
 assert.equal(env.sqlite.prepare("SELECT version FROM material_items WHERE id='label_fixture'").get().version,1);
 // Simulate a historical saved identifier that predates reservation. The new alias must not choose one of two materials.
 const old=JSON.parse(env.sqlite.prepare("SELECT catalog_details FROM material_items WHERE id='label_fixture_second'").get().catalog_details);old.identifiers=[{type:'code128',value:label}];
 // Update through the legacy fixture DB only, not the live catalogue endpoint.
 env.sqlite.prepare("UPDATE material_items SET catalog_details=? WHERE id='label_fixture_second'").run(JSON.stringify(old));
 assert.equal((await call(url,people.worker)).status,'ambiguous');
 r=await call(root+'/labels?company=all');ok(r);assert.equal(r.items.find(i=>i.id===a.id).valid,false);
 r=await call(root);ok(r);assert.equal(r.items.find(i=>i.id===a.id).codes.find(c=>c.generated&&c.value===label).labelConflict,true);
}));
