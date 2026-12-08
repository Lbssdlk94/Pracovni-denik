// Additive fields: public product metadata never contains purchase prices.
export function materialCatalogFields(input,old,company,clean,fail,categoryRef){
 const prior=JSON.parse(old?.catalog_details||'{}'),details={};
 for(const [key,max] of [['externalId',160],['manufacturer',120],['variant',120],['note',2000]])details[key]=Object.hasOwn(input,key)?clean(input[key],max):prior[key]||'';
 details.identifiers=Object.hasOwn(input,'identifiers')?input.identifiers:prior.identifiers||[];
 if(!Array.isArray(details.identifiers)||details.identifiers.length>30||details.identifiers.some(c=>!c||!['ean','qr','code128','barcode','other'].includes(c.type)||typeof c.value!=='string'||!c.value.trim()||c.value.length>200))fail(400,'Zkontrolujte identifikátory materiálu.');
 if(new Set(details.identifiers.map(c=>c.type+':'+c.value.trim())).size!==details.identifiers.length)fail(400,'Identifikátory položky se nesmí opakovat.');
 details.identifiers=details.identifiers.map(c=>({type:c.type,value:c.value.trim()}));
 // A photo is an authenticated application resource; arbitrary URLs are not accepted.
 details.photoKey=prior.photoKey||null;details.photoType=prior.photoType||null;details.categoryRef=categoryRef===undefined?prior.categoryRef||null:categoryRef;
 const purchase=Object.hasOwn(input,'purchasePriceMinor')?input.purchasePriceMinor:old?.purchase_price_minor??null;
 if(purchase!==null&&(!Number.isSafeInteger(purchase)||purchase<0||purchase>100000000))fail(400,'Zadejte platnou nákupní cenu.');
 const catalogCompany=input.company||old?.catalog_company||company;
 if(!['irrigation','garden','both'].includes(catalogCompany))fail(400,'Vyberte firmu materiálu.');
 return {details,purchase,catalogCompany};
}
export function materialPublicDetails(row){const d=JSON.parse(row.catalog_details||'{}');return {externalId:d.externalId||'',manufacturer:d.manufacturer||'',variant:d.variant||'',note:d.note||'',identifiers:d.identifiers||[],hasPhoto:!!d.photoKey,company:row.catalog_company};}
