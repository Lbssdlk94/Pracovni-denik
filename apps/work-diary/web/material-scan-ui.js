import {normalizeMaterialCode,materialCodeMatches,materialLabelCode} from './material-code-model.js?v=labels-v099';
import {materialQuantity} from './material-model.js?v=catalog-v082';

export const MATERIAL_CODE_FORMATS={ean8:'EAN-8',ean13:'EAN-13',qr:'QR',code128:'Code128',upca:'UPC-A',upce:'UPC-E',barcode:'Čárový kód',other:'Jiný kód'};
export const meterUnit=unit=>['m','metr','metry','metru','metrů'].includes(String(unit||'').toLowerCase().trim());
export const codeScope=session=>JSON.stringify([session?.user?.id,session?.user?.role,session?.workspace,session?.rolePreview]);
const cleanCode=value=>String(value??'').trim();
export function ownQrValue(itemId){return 'PD1:ITEM:'+itemId;}
export function appMaterialQr(itemId,base=globalThis.location?.href){
 const raw=ownQrValue(itemId);if(!base)return raw;const url=new URL(base);url.search='';url.hash='';url.searchParams.set('materialCode',raw);return url.href;
}
export function unwrapAppMaterialCode(raw,base=globalThis.location?.href){
 const value=cleanCode(raw);if(!base)return value;
 try{const link=new URL(value),app=new URL(base);if(link.origin===app.origin&&link.pathname===app.pathname&&link.searchParams.has('materialCode')&&!link.hash){const own=link.searchParams.get('materialCode');if(/^PD1:ITEM:[-\w]{1,110}$/.test(own||''))return own;}}catch{}
 return value;
}
function parsedCode(type,value){try{return normalizeMaterialCode(type||'other',value,{strict:false});}catch{return null;}}
function match(a,b){return !!a&&!!b&&materialCodeMatches(a,b);}
export function catalogCodeSearchText(item){
 let label='';try{label=materialLabelCode(item.id);}catch{/* Older fixture/local rows may not have a scoped label ID. */}
 return [...(item.codes||[]).map(c=>c.value),...(item.identifiers||[]).map(c=>c.value),ownQrValue(item.id),label].join(' ');
}
// Build the catalogue search text only when a catalogue snapshot changes. In
// the field the same hundreds of items are searched after each keystroke.
export const materialSearchFold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('cs-CZ').trim();
export function materialSearchIndex(catalog){
 const categories=new Map((catalog?.categories||[]).map(c=>[c.id,c]));
 return {categories,items:new Map((catalog?.items||[]).map(item=>[item.id,{
  item,name:materialSearchFold(item.name),
  text:materialSearchFold([item.name,item.sku,item.manufacturer,item.variant,categories.get(item.categoryId)?.name,catalogCodeSearchText(item)].filter(Boolean).join(' '))
 }]))};
}
export function cachedMaterialCode(catalog,value,format,{warehouseId='',stock=null}={}){
 value=unwrapAppMaterialCode(value);const code=parsedCode(format,value);if(!code)return {status:'unknown',code:{value,type:format||'other'}};
 const activeCategories=catalog?.categories?new Set(catalog.categories.filter(c=>c.active!==false).map(c=>c.id)):null;
 const items=(catalog?.items||[]).filter(i=>i.active!==false&&(!activeCategories||activeCategories.has(i.categoryId)));
 const matches=[];
 // A label known to conflict on the last authoritative refresh must not bind offline.
 if(/^PDL\d{14}$/.test(value)&&items.some(i=>(i.codes||[]).some(c=>c.generated&&c.value===value&&c.labelConflict)))return {status:'ambiguous',code,matches:[],offline:true};
 for(const item of items){
  const candidates=[{type:'qr',value:ownQrValue(item.id)},{type:'code128',value:materialLabelCode(item.id)},...(item.codes||[]),...(item.identifiers||[])];
  if(candidates.some(c=>match(code,parsedCode(c.type,c.value)))){
   const balance=stock?.items?.find(i=>i.itemId===item.id&&i.warehouseId===warehouseId);
   matches.push({kind:'material',item,warehouseId:warehouseId||null,quantity:balance?balance.quantity:null,unlimited:!!balance?.unlimited});
  }
 }
 for(const loc of catalog?.codeLocations||[]){
  if(match(code,parsedCode(loc.type,loc.value)))matches.push({kind:loc.targetKind,...loc});
 }
 if(matches.length===1)return {status:'found',code,target:matches[0],offline:true};
 if(matches.length>1)return {status:'ambiguous',code,matches,offline:true};
 return {status:'unknown',code,offline:true};
}
export async function lookupMaterialCode({db,catalog,raw,format='other',jobId,warehouseId,stock,online=globalThis.navigator?.onLine!==false,signal}){
 const value=unwrapAppMaterialCode(raw);
 if(!value)throw Error('Zadejte nebo naskenujte kód.');
 if(!online)return cachedMaterialCode(catalog,value,format,{warehouseId,stock});
 const query=new URLSearchParams({code:value,format,...(jobId?{jobId}:{}),...(warehouseId?{warehouseId}:{})});
 try{return await db.request('/api/material-codes/lookup?'+query,{forceNetwork:true,signal});}
 catch(e){if(e.status&&e.status<500)throw e;return cachedMaterialCode(catalog,value,format,{warehouseId,stock});}
}
export function preferredMaterialWarehouse(warehouses=[],scope={}){
 const rows=warehouses.filter(w=>w.active&&(!scope.discipline||['both',scope.discipline].includes(w.discipline)));
 if(scope.vehicleId){const own=rows.find(w=>w.vehicle_id===scope.vehicleId);if(own)return own.id;}
 if(scope.userId){const responsible=rows.filter(w=>w.responsible_id===scope.userId);if(responsible.length===1)return responsible[0].id;}
 return rows.length===1?rows[0].id:'';
}
// A report opened by management belongs to the assigned crew, not the editor.
export function preferredJobMaterialWarehouse(warehouses=[],job=null,sessionUser={},catalogVehicleId=''){
 if(!job?.id&&!job?.jobId)return preferredMaterialWarehouse(warehouses,{discipline:job?.discipline,vehicleId:catalogVehicleId,userId:sessionUser.id});
 const rows=warehouses.filter(w=>w.active&&(!job.discipline||['both',job.discipline].includes(w.discipline)));
 const assigned=[...new Set([job.assignedTo,...(Array.isArray(job.assignedTos)?job.assignedTos:[])].filter(Boolean))];
 const explicitVehicle=job.vehicleId;
 if(explicitVehicle){const matching=rows.filter(w=>w.vehicle_id===explicitVehicle);return matching.length===1?matching[0].id:'';}
 const userId=assigned.length===1?assigned[0]:assigned.includes(sessionUser.id)&&['worker','reader'].includes(sessionUser.role)?sessionUser.id:'';
 if(!userId)return '';
 const matching=rows.filter(w=>w.responsible_id===userId&&w.vehicle_id);
 return matching.length===1?matching[0].id:'';
}
export function availableMaterialBalance(stock,itemId,warehouseId){
 if(!stock||!warehouseId)return {known:false,quantity:null,unlimited:false};
 const row=(stock.items||[]).find(i=>i.itemId===itemId&&i.warehouseId===warehouseId);
 return {known:true,quantity:row?.quantity??0,unlimited:!!row?.unlimited,offline:!!stock.offline};
}
export function addScannedMaterialLine(lines,item,quantity,warehouseId=''){
 const added=materialQuantity(quantity),next=lines.map(l=>({...l})),old=next.find(l=>l.itemId===item.id),version=item.version??item.itemVersion;
 if(old){
  if(old.itemVersion!==version)throw Error('Tato položka už má v protokolu původní cenu. Pro výběr nové ceny ji nejdříve odeberte.');
  if(warehouseId&&old.warehouseId&&warehouseId!==old.warehouseId)throw Error('Materiál již má ve výkazu zvolený jiný sklad. Zkontrolujte zdroj před změnou.');
  old.quantity=materialQuantity(materialQuantity(old.quantity)+added);if(!old.warehouseId&&warehouseId)old.warehouseId=warehouseId;
 }else{
  if(next.length>=100)throw Error('Do protokolu můžete vybrat nejvýše 100 položek.');
  next.push({itemId:item.id,itemVersion:version,categoryId:item.categoryId,name:item.name,sku:item.sku,unit:item.unit,priceMinor:item.priceMinor,currency:item.currency,quantity:added,warehouseId});
 }
 return next;
}
