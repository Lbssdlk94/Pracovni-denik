import {normalizeMaterialCode,materialCodeMatches,materialCodeReserved} from '../web/material-code-model.js';
// Additive fields: public product metadata never contains purchase prices.
export function materialCatalogFields(input,old,company,clean,fail,categoryRef){
 const prior=JSON.parse(old?.catalog_details||'{}'),details={};
 for(const [key,max] of [['externalId',160],['manufacturer',120],['variant',120],['note',2000]])details[key]=Object.hasOwn(input,key)?clean(input[key],max):prior[key]||'';
 const year=Object.hasOwn(input,'catalogYear')?input.catalogYear:prior.catalogYear??2026;
 if(!Number.isInteger(year)||year<2000||year>2100)fail(400,'Vyberte platný rok katalogu.');
 details.catalogYear=year;
 const docs=Object.hasOwn(input,'documentation')?input.documentation:(prior.documentation||[]);
 if(!Array.isArray(docs)||docs.length>30)fail(400,'Nejvýše 30 dokumentů k materiálu.');
 const urls=new Set();details.documentation=docs.map(doc=>{
  if(!doc||typeof doc.name!=='string'||typeof doc.url!=='string'||!doc.name.trim()||doc.url.length>1500)fail(400,'Vyplňte název a bezpečný odkaz dokumentu.');
  let url;try{url=new URL(doc.url);}catch{fail(400,'Neplatný odkaz dokumentu.');}
  if(url.protocol!=='https:'||url.username||url.password||urls.has(url.href))fail(400,'Dokument musí mít jedinečný HTTPS odkaz bez přihlašovacích údajů.');
  urls.add(url.href);return {name:clean(doc.name,160),url:url.href};
 });
 const previous=Array.isArray(prior.identifiers)?prior.identifiers:[],inputCodes=Object.hasOwn(input,'identifiers')?input.identifiers:previous;
 if(!Array.isArray(inputCodes)||inputCodes.length>30||inputCodes.some(c=>!c||!['ean','ean8','ean13','upca','upce','qr','code128','barcode','other'].includes(c.type)||typeof c.value!=='string'||!c.value.trim()||c.value.length>200))fail(400,'Zkontrolujte identifikátory materiálu.');
 const semantic=values=>JSON.stringify(values.map(c=>({type:c.type,value:c.value.trim()})));
 // Preserve unchanged imported/legacy identifiers verbatim, including ambiguous
 // historic collisions. New identifiers are normalized and fenced by D1 triggers.
 if(semantic(inputCodes)===semantic(previous))details.identifiers=previous;
 else{
  const codes=[];
  for(const c of inputCodes){
   const value=c.value.trim(),existing=previous.find(p=>p.type===c.type&&p.value.trim()===value);let normalized;
   try{normalized=normalizeMaterialCode(c.type,value,{strict:!['ean','barcode','other'].includes(c.type)&&!existing});}catch(e){fail(400,e.message);}
   if(!existing&&materialCodeReserved(value))fail(400,'Vlastní QR položky se generuje automaticky.');
   if(codes.some(p=>materialCodeMatches(p.normalized,normalized)))fail(400,'Identifikátory položky se nesmí opakovat.');
   codes.push({normalized,record:existing||{type:c.type,value,codeKey:normalized.key}});
  }
  details.identifiers=codes.map(v=>v.record);
 }
 // A photo is an authenticated application resource; arbitrary URLs are not accepted.
 details.documentFiles=Array.isArray(prior.documentFiles)?prior.documentFiles:[];details.photoKey=prior.photoKey||null;details.photoType=prior.photoType||null;details.categoryRef=categoryRef===undefined?prior.categoryRef||null:categoryRef;
 const purchase=Object.hasOwn(input,'purchasePriceMinor')?input.purchasePriceMinor:old?.purchase_price_minor??null;
 if(purchase!==null&&(!Number.isSafeInteger(purchase)||purchase<0||purchase>100000000))fail(400,'Zadejte platnou nákupní cenu.');
 const catalogCompany=input.company||old?.catalog_company||company;
 if(!['irrigation','garden','both'].includes(catalogCompany))fail(400,'Vyberte firmu materiálu.');
 return {details,purchase,catalogCompany};
}
export function materialPublicDetails(row){const d=JSON.parse(row.catalog_details||'{}');return {externalId:d.externalId||'',manufacturer:d.manufacturer||'',variant:d.variant||'',note:d.note||'',identifiers:d.identifiers||[],hasPhoto:!!d.photoKey,catalogYear:d.catalogYear??2026,documentation:d.documentation||[],documentFiles:(d.documentFiles||[]).map(({id,name,size})=>({id,name,size})),company:row.catalog_company};}

