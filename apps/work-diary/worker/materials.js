import {materialCatalogFields,materialPublicDetails} from './material-catalog-fields.js';
import {handleMaterialCatalog,resolveCatalogMaterial} from './material-catalog.js';
import {materialQuantity,materialTotals} from '../web/material-model.js';
const matOne=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const matAll=(db,sql,...args)=>db.prepare(sql).bind(...args).all().then(r=>r.results);
const matManager="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))";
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
 const {json,body,fail,cleanText,validId,expectedVersion}=h;
 if(new URL(request.url).pathname.startsWith('/api/materials/catalog'))return handleMaterialCatalog(request,env,m,h);
 const manager=['owner','administrator','admin'].includes(m.role);
 const url=new URL(request.url),path=url.pathname,method=request.method;
 const categoryDTO=r=>({id:r.id,name:r.name,sortOrder:r.sort_order,active:!!r.active,version:r.version,parentId:r.parent_id||null});
 const itemDTO=r=>({id:r.id,categoryId:r.category_id,name:r.name,sku:r.sku,unit:r.unit,priceMinor:r.price_minor,currency:r.currency,active:!!r.active,version:r.version,...materialPublicDetails(r),...(manager?{purchasePriceMinor:r.purchase_price_minor??null}:{})});
 if(path==='/api/materials'&&method==='GET'){
  const after=url.searchParams.get('after')||'';if(after)validId(after);
  const rows=await matAll(env.DB,"SELECT * FROM material_items WHERE deleted=0 AND id>? AND catalog_company IN (?,'both') ORDER BY id LIMIT 201",after,env.WORKSPACE_ORGANIZATION_DISCIPLINE||'irrigation');
  return json({categories:(await matAll(env.DB,'SELECT * FROM material_categories ORDER BY sort_order,name,id')).map(categoryDTO),items:rows.slice(0,200).map(itemDTO),nextCursor:rows.length>200?rows[199].id:null});
 }
 if(!['owner','administrator','admin'].includes(m.role))fail(403,'Katalog a ceny může upravovat pouze správce.');
 if(path==='/api/materials/preferred'&&method==='POST'){
  const b=await body(request,15000),primaryId=validId(b.primaryId);if(!Array.isArray(b.items)||b.items.length<2||b.items.length>50)fail(400,'Vyberte 2 až 50 položek ke kontrole.');
  const versions=new Map();
  for(const entry of b.items){
   const id=validId(entry?.id),version=expectedVersion(entry.version);
   if(versions.has(id))fail(400,'Položky se nesmí opakovat.');
   versions.set(id,version);
  }
  if(!versions.has(primaryId))fail(400,'Vyberte hlavní položku z kontrolované skupiny.');
  // Pass the reviewed [id, version] pairs as one parameter, even for 50 rows.
  const pairs=JSON.stringify([...versions]);
  const reviewed=`SELECT i.id,i.name,i.price_minor,i.currency,i.unit FROM json_each(?) p
   JOIN material_items i ON i.id=json_extract(p.value,'$[0]') AND i.version=json_extract(p.value,'$[1]')
   WHERE i.deleted=0 AND i.active=1`;
  const rows=await matAll(env.DB,reviewed,pairs);
  if(rows.length!==versions.size)fail(409,'Katalog se změnil. Obnovte kontrolu položek.');
  const key=r=>JSON.stringify([r.name.normalize('NFC').trim().toLocaleLowerCase('cs'),r.price_minor,r.currency,r.unit]);
  if(rows.some(r=>key(r)!==key(rows[0])))fail(400,'Položky nemají shodný název, cenu, měnu a jednotku.');
  const placeholders=rows.map(()=>'?').join(',');
  // Recheck the whole group and manager role atomically, including the primary row.
  const now=Date.now(),r=await env.DB.prepare(`UPDATE material_items SET active=0,version=version+1,updated_at=?,updated_by=?
   WHERE id IN (${placeholders}) AND id<>? AND ${matManager}
   AND (SELECT COUNT(*) FROM (${reviewed}))=?`).bind(now,m.user_id,...rows.map(r=>r.id),primaryId,m.user_id,pairs,versions.size).run();
  // D1 changes can include the transfer-generation triggers. Check the reviewed
  // rows themselves rather than equating that counter with the business rows.
  if(!r.meta.changes)fail(409,'Katalog nebo oprávnění se změnily. Obnovte kontrolu.');
  const hidden=await matAll(env.DB,`SELECT id,version,active,updated_at,updated_by FROM material_items WHERE id IN (${placeholders}) AND id<>?`,...rows.map(row=>row.id),primaryId);
  if(hidden.length!==rows.length-1||hidden.some(row=>row.active!==0||row.version!==versions.get(row.id)+1||row.updated_at!==now||row.updated_by!==m.user_id))fail(409,'Katalog nebo oprávnění se změnily. Obnovte kontrolu.');
  return json({ok:true,primaryId,hidden:hidden.length});
 }
 const match=path.match(/^\/api\/materials\/(categories|items)\/([-\w]{1,100})$/);if(!match)fail(404,'Položka nebyla nalezena.');
 if(!['PUT','DELETE'].includes(method))fail(405,'Nepodporovaná operace.');
 const kind=match[1],id=validId(match[2]),table=kind==='categories'?'material_categories':'material_items',b=await body(request,10000),version=expectedVersion(b.version),old=await matOne(env.DB,'SELECT * FROM '+table+' WHERE id=?',id),now=Date.now();
 if(b.remove!==undefined&&typeof b.remove!=='boolean')fail(400,'Neplatné potvrzení smazání.');if(b.remove===true&&(kind!=='items'||method!=='DELETE'))fail(400,'Tímto způsobem lze smazat pouze materiál.');
 if(old?.deleted){if(method==='DELETE'&&b.remove===true&&version===old.version-1)return json({ok:true,deleted:true});fail(404,'Materiál byl smazán. Obnovte katalog.');}
 if((old?.version||0)!==version)fail(409,'Katalog byl mezitím změněn. Obnovte jej před další úpravou.');
 if(method==='DELETE'){
  if(!old)fail(404,'Položka nebyla nalezena.');const remove=kind==='items'&&b.remove===true;const r=await env.DB.prepare('UPDATE '+table+' SET active=0,'+(remove?'deleted=1,':'')+'version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND '+matManager).bind(now,m.user_id,id,version,m.user_id).run();
  if(!r.meta.changes)fail(409,'Položka se změnila. Obnovte katalog.');return json({ok:true,...(remove?{deleted:true}:{})});
 }
 const name=cleanText(b.name,160,true);if(typeof b.active!=='boolean')fail(400,'Vyberte platný stav položky.');
 if(kind==='categories'){
  const parent=Object.hasOwn(b,'parentId')?(b.parentId||null):old?.parent_id||null;if(parent){validId(parent);if(parent===id)fail(400,'Kategorie nemůže být sama sobě nadřazená.');let next=parent,seen=new Set([id]);while(next){if(seen.has(next))fail(400,'Kategorie nesmí vytvořit cyklus.');seen.add(next);const row=await matOne(env.DB,'SELECT parent_id FROM material_categories WHERE id=?',next);if(!row)fail(400,'Vyberte existující nadřazenou kategorii.');next=row.parent_id;}}
  if(!Number.isSafeInteger(b.sortOrder)||Math.abs(b.sortOrder)>10000)fail(400,'Neplatné pořadí kategorie.');
  const r=await env.DB.prepare(`INSERT INTO material_categories(id,name,sort_order,active,version,created_at,updated_at,updated_by,parent_id) SELECT ?,?,?,?,1,?,?,?,? WHERE ${matManager} ON CONFLICT(id) DO UPDATE SET name=excluded.name,sort_order=excluded.sort_order,active=excluded.active,parent_id=excluded.parent_id,version=material_categories.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE material_categories.version=? AND ${matManager}`).bind(id,name,b.sortOrder,Number(b.active),now,now,m.user_id,parent,m.user_id,version,m.user_id).run();
  if(!r.meta.changes)fail(409,'Kategorie se změnila. Obnovte katalog.');return json({category:categoryDTO(await matOne(env.DB,'SELECT * FROM material_categories WHERE id=?',id))});
 }
 const categoryId=validId(b.categoryId),category=await matOne(env.DB,'SELECT * FROM material_categories WHERE id=?',categoryId),unit=cleanText(b.unit,20,true),sku=cleanText(b.sku||'',80),currency=cleanText(b.currency||'CZK',3,true).toUpperCase();
 if(!category||!category.active&&!env._catalogCategoryRef)fail(400,'Vyberte aktivní kategorii.');if(!Number.isSafeInteger(b.priceMinor)||b.priceMinor<0||b.priceMinor>100000000)fail(400,'Zadejte platnou jednotkovou cenu.');
 if(!/^[A-Z]{3}$/.test(currency))fail(400,'Zadejte třípísmennou měnu.');try{new Intl.NumberFormat('cs-CZ',{style:'currency',currency}).format(0);}catch{fail(400,'Neplatná měna.');}
 const extra=materialCatalogFields(b,old,env.WORKSPACE_ORGANIZATION_DISCIPLINE||'irrigation',cleanText,fail,env._catalogCategoryRef);
 if(m._workspace&&(extra.catalogCompany==='both'?m._workspace.disciplines.length<2:!m._workspace.disciplines.includes(extra.catalogCompany)))fail(403,'K oběma firmám nemáte přístup.');
 if(extra.details.externalId){const duplicate=await matOne(env.DB,"SELECT id FROM material_items WHERE json_extract(catalog_details,'$.externalId')=? AND deleted=0 AND id<>?",extra.details.externalId,id);if(duplicate)fail(409,'ID mWork365 už patří jiné položce. Obnovte náhled importu.');}
 const snapshot={itemId:id,itemVersion:version+1,categoryId:env._catalogCategoryRef||categoryId,name,sku,unit,priceMinor:b.priceMinor,currency};
 let result;try{result=await env.DB.batch([
  env.DB.prepare(`INSERT INTO material_items(id,category_id,name,sku,unit,price_minor,currency,active,version,created_at,updated_at,updated_by,purchase_price_minor,catalog_company,catalog_details) SELECT ?,?,?,?,?,?,?,?,1,?,?,?,?,?,? WHERE ${matManager} AND EXISTS(SELECT 1 FROM material_categories WHERE id=? AND (active=1 OR ?=1)) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,name=excluded.name,sku=excluded.sku,unit=excluded.unit,price_minor=excluded.price_minor,currency=excluded.currency,active=excluded.active,purchase_price_minor=excluded.purchase_price_minor,catalog_company=excluded.catalog_company,catalog_details=excluded.catalog_details,version=material_items.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE material_items.version=? AND material_items.deleted=0 AND ${matManager}`).bind(id,categoryId,name,sku,unit,b.priceMinor,currency,Number(b.active),now,now,m.user_id,extra.purchase,extra.catalogCompany,JSON.stringify(extra.details),m.user_id,categoryId,Number(!!env._catalogCategoryRef),version,m.user_id),
  env.DB.prepare(`INSERT OR IGNORE INTO material_item_revisions(id,item_id,item_version,snapshot,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM material_items WHERE id=? AND version=? AND updated_at=? AND updated_by=?) AND ${matManager}`).bind(id+':'+(version+1),id,version+1,JSON.stringify(snapshot),now,id,version+1,now,m.user_id,m.user_id)
 ]);}catch(e){if(/material_code_duplicate/.test(String(e.message)))fail(409,'Kód už patří jiné položce, skladu nebo vozidlu.');throw e;}
 if(!result[0].meta.changes)fail(409,'Materiál se změnil. Obnovte katalog.');return json({item:itemDTO(await matOne(env.DB,'SELECT * FROM material_items WHERE id=?',id))});
}
