import test from 'node:test';import assert from 'node:assert/strict';
import {ownQrValue,appMaterialQr,unwrapAppMaterialCode,cachedMaterialCode,lookupMaterialCode,materialSearchFold,materialSearchIndex,meterUnit,preferredMaterialWarehouse,preferredJobMaterialWarehouse,availableMaterialBalance,addScannedMaterialLine} from '../web/material-scan-ui.js';
const item={id:'mc_i_pipe',version:2,categoryId:'cat',active:true,name:'Potrubí',sku:'PIPE',unit:'m',priceMinor:10000,currency:'CZK',codes:[{type:'ean13',value:'0036000291452',key:'gtin:00036000291452'}]};
const catalog={items:[item],categories:[{id:'cat',active:true}],codeLocations:[{id:'bin',type:'qr',value:'PD1:BIN:warehouse:bin',targetKind:'bin',warehouseId:'warehouse'}]};
test('Stable app QR is intentional same-origin navigation; other URLs are only code text',()=>{
 const base='https://example.test/app?job=foo#x',link=appMaterialQr(item.id,base);
 assert.equal(new URL(link).searchParams.get('materialCode'),ownQrValue(item.id));
 assert.equal(unwrapAppMaterialCode(link,base),ownQrValue(item.id));
 assert.equal(unwrapAppMaterialCode(link,'https://elsewhere.test/app'),link);
});
test('Offline recognition uses the active cached catalog, equivalent GTIN and location codes without mutation',()=>{
 const stock={items:[{itemId:item.id,warehouseId:'warehouse',quantity:-3.25,unlimited:false}],offline:true};
 const result=cachedMaterialCode(catalog,'036000291452','upca',{warehouseId:'warehouse',stock});
 assert.equal(result.status,'found');assert.equal(result.target.item.id,item.id);assert.equal(result.target.quantity,-3.25);
 assert.equal(cachedMaterialCode(catalog,ownQrValue(item.id),'qr').status,'found');
 assert.equal(cachedMaterialCode(catalog,'PD1:BIN:warehouse:bin','qr').target.kind,'bin');
 assert.equal(cachedMaterialCode(catalog,'invalid','qr').status,'unknown');
 const duplicate={...catalog,items:[item,{...item,id:'mc_i_duplicate'}]};
 assert.equal(cachedMaterialCode(duplicate,'036000291452','upca').status,'ambiguous');
 assert.equal(cachedMaterialCode({...catalog,items:[{...item,active:false}]},ownQrValue(item.id),'qr').status,'unknown');
});
test('Online lookup does not bypass forbidden access or server unknown with stale cache',async()=>{
 const online={async request(){return {status:'unknown'};}};
 assert.equal((await lookupMaterialCode({db:online,catalog,raw:ownQrValue(item.id),format:'qr',online:true})).status,'unknown');
 const forbidden={async request(){throw Object.assign(Error('Forbidden'),{status:403});}};
 await assert.rejects(()=>lookupMaterialCode({db:forbidden,catalog,raw:ownQrValue(item.id),format:'qr',online:true}));
 const offline={async request(){throw Error('No connection');}};
 assert.equal((await lookupMaterialCode({db:offline,catalog,raw:ownQrValue(item.id),format:'qr',online:true})).status,'found');
});
test('Vehicle source prioritizes current authorized active warehouse and negative stock never blocks quantities',()=>{
 const warehouses=[{id:'central',active:1,discipline:'both'},{id:'vehicle',active:1,discipline:'irrigation',vehicle_id:'car'},{id:'garden',active:1,discipline:'garden',vehicle_id:'car'}];
 assert.equal(preferredMaterialWarehouse(warehouses,{discipline:'irrigation',vehicleId:'car'}),'vehicle');
 assert.equal(preferredMaterialWarehouse(warehouses,{discipline:'irrigation'}),'');
 const stock={items:[{itemId:item.id,warehouseId:'vehicle',quantity:-1.5}],offline:true};assert.equal(availableMaterialBalance(stock,item.id,'vehicle').quantity,-1.5);
 assert.equal(availableMaterialBalance({items:[{itemId:item.id,warehouseId:'vehicle',unlimited:true}]},item.id,'vehicle').unlimited,true);
 assert.equal(meterUnit('m'),true);assert.equal(meterUnit('ks'),false);
 let lines=addScannedMaterialLine([],item,'10,250','vehicle');assert.equal(lines[0].quantity,10.25);assert.equal(lines[0].warehouseId,'vehicle');
 lines=addScannedMaterialLine(lines,item,5,'vehicle');assert.equal(lines[0].quantity,15.25);
 assert.throws(()=>addScannedMaterialLine(lines,item,1,'central'));assert.throws(()=>addScannedMaterialLine(lines,{...item,version:3},1,'vehicle'));
 assert.throws(()=>addScannedMaterialLine(lines,item,1.0001,'vehicle'));
});

test('Catalogue search index matches Czech diacritics, manufacturer, category, identifiers and generated labels',()=>{
 const input={categories:[{id:'cat',name:'Čerpací technika',active:true}],items:[{...item,name:'Přípojka závlahy',manufacturer:'Výrobce',variant:'32 mm'},{id:'legacy',categoryId:'cat',name:'Starší položka'}]};
 const index=materialSearchIndex(input),text=index.items.get(item.id).text;
 for(const term of ['pripojka','cerpaci','vyrobce','32 mm','0036000291452',ownQrValue(item.id)])assert.ok(text.includes(materialSearchFold(term)),term);
 assert.equal(index.categories.get('cat').active,true);assert.ok(index.items.get('legacy').text.includes('starsi polozka'));
});


test('Job material defaults to assigned crew, not the unrelated editing manager',()=>{
 const rows=[{id:'manager',active:1,discipline:'irrigation',vehicle_id:'manager-car',responsible_id:'manager'},{id:'tech',active:1,discipline:'irrigation',vehicle_id:'tech-car',responsible_id:'tech'},{id:'other',active:1,discipline:'irrigation',vehicle_id:'other-car',responsible_id:'other'}];
 const job={id:'job',discipline:'irrigation',assignedTo:'tech',assignedTos:['tech']},manager={id:'manager',role:'manager'};
 assert.equal(preferredJobMaterialWarehouse(rows,job,manager,'manager-car'),'tech');
 assert.equal(preferredJobMaterialWarehouse(rows,{...job,assignedTos:['tech','other']},manager,'manager-car'),'');
 assert.equal(preferredJobMaterialWarehouse(rows,{...job,assignedTos:['tech','other']},{id:'tech',role:'worker'},'manager-car'),'tech');
 assert.equal(preferredJobMaterialWarehouse(rows,{...job,vehicleId:'other-car'},manager,'manager-car'),'other');
 assert.equal(preferredJobMaterialWarehouse(rows,{id:'job',discipline:'irrigation'},manager,'manager-car'),'');
 assert.equal(preferredJobMaterialWarehouse([...rows,{...rows[1],id:'another-tech-stock'}],job,manager,'manager-car'),'');
});
