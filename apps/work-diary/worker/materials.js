import {handleStoredMaterials,matOne} from './material-storage.js';
import {handleMaterialCatalog,resolveCatalogMaterial} from './material-catalog.js';
import {materialQuantity,materialTotals} from '../web/material-model.js';
export async function resolveMaterialLines(env,m,input,previous,fail){
 if(input===undefined)return previous;
 if(!['owner','administrator','admin','worker'].includes(m.role))fail(403,'Materiál do protokolu může zapisovat pracovník přiřazený k zakázce.');
 if(!Array.isArray(input)||input.length>100)fail(400,'Do protokolu vyberte nejvýše 100 položek materiálu.');
 const result=[],keys=new Set();
 for(const value of input){
  if(!value||typeof value.itemId!=='string'||!/^[-\w]{1,110}$/.test(value.itemId)||!Number.isSafeInteger(value.itemVersion)||value.itemVersion<1||keys.has(value.itemId))fail(400,'Vyberte platné a neopakující se položky materiálu.');keys.add(value.itemId);
  let quantity;try{quantity=materialQuantity(value.quantity);}catch(e){fail(400,e.message);}
  const warehouseId=value.warehouseId===undefined?(previous.find(p=>p.itemId===value.itemId)?.warehouseId||''):value.warehouseId;if(typeof warehouseId!=='string'||warehouseId&&!/^[-\w]{1,100}$/.test(warehouseId))fail(400,'Vyberte sklad.');
  const frozen=previous.find(p=>p.itemId===value.itemId&&p.itemVersion===value.itemVersion);
  if(frozen){result.push({...frozen,quantity,warehouseId});continue;}
  if(/^mc_[ig]_/.test(value.itemId)){result.push({...await resolveCatalogMaterial(env,m,value,fail),quantity,warehouseId});continue;}
  const row=await matOne(env.DB,'SELECT r.snapshot,i.active,i.deleted,i.catalog_company,c.active category_active FROM material_item_revisions r JOIN material_items i ON i.id=r.item_id JOIN material_categories c ON c.id=i.category_id WHERE r.item_id=? AND r.item_version=?',value.itemId,value.itemVersion);
  if(!row||row.deleted||!row.active||!row.category_active||(row.catalog_company!=='both'&&row.catalog_company!==(env.WORKSPACE_ORGANIZATION_DISCIPLINE||'irrigation')))fail(409,'Některý vybraný materiál už není dostupný. Obnovte katalog a výběr upravte.',{code:'material_unavailable'});
  result.push({...JSON.parse(row.snapshot),quantity,warehouseId});
 }
 try{materialTotals(result);}catch(e){fail(400,e.message);}return result;
}
export async function handleMaterials(request,env,m,h){
 if(new URL(request.url).pathname.startsWith('/api/materials/catalog'))return handleMaterialCatalog(request,env,m,h);
 return handleStoredMaterials(request,env,m,h);
}
