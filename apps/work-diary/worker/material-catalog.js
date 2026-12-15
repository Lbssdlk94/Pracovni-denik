import {handleStoredMaterials} from './material-storage.js';
import {companyMaterialDatabase} from './companies.js';
import {workspaceActor} from './workspace-policy.js';
import {materialPublicDetails} from './material-catalog-fields.js';
const mcManager=m=>['owner','administrator','admin'].includes(m.role);
const mcRaw=env=>env.MATERIAL_BASE_DB||env.DB;
const mcPrefix=origin=>origin==='garden'?'garden_':'';
const mcRef=(origin,id)=>'mc_'+(origin==='garden'?'g':'i')+'_'+id;
function mcParse(ref,fail){const m=String(ref).match(/^mc_([ig])_([-\w]{1,100})$/);if(!m)fail(400,'Neplatný identifikátor katalogu.');return {origin:m[1]==='g'?'garden':'irrigation',id:m[2]};}
async function mcAllowed(env,m){const live=await workspaceActor(mcRaw(env),m.user_id);if(!live)return ['irrigation','garden'];const policies=(await mcRaw(env).prepare("SELECT o.discipline FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE p.active=1 AND p.expires_at>? AND json_extract(p.features,'$.materials')=1").bind(Date.now()).all()).results;return live.disciplines.filter(d=>policies.some(p=>p.discipline===d));}
const mcReadable=(row,allowed)=>row.catalog_company==='both'?allowed.length>0:allowed.includes(row.catalog_company);
const mcWritable=(company,allowed)=>company==='both'?allowed.includes('irrigation')&&allowed.includes('garden'):allowed.includes(company);
function mcItem(row,origin,manager){return {id:mcRef(origin,row.id),categoryId:JSON.parse(row.catalog_details||'{}').categoryRef||mcRef(origin,row.category_id),origin,originalId:row.id,name:row.name,sku:row.sku,unit:row.unit,priceMinor:row.price_minor,currency:row.currency,active:!!row.active,version:row.version,...materialPublicDetails(row),...(manager?{purchasePriceMinor:row.purchase_price_minor??null}:{})};}
export async function resolveCatalogMaterial(env,m,value,fail){
 const {origin,id}=mcParse(value.itemId,fail),prefix=mcPrefix(origin),db=mcRaw(env);
 const row=await db.prepare(`SELECT r.snapshot,i.catalog_company,i.catalog_details,i.active,i.deleted,c.active category_active FROM ${prefix}material_item_revisions r JOIN ${prefix}material_items i ON i.id=r.item_id JOIN ${prefix}material_categories c ON c.id=i.category_id WHERE r.item_id=? AND r.item_version=?`).bind(id,value.itemVersion).first();
 if(row){const ref=JSON.parse(row.catalog_details||'{}').categoryRef;if(ref){const category=mcParse(ref,fail);row.category_active=(await db.prepare('SELECT active FROM '+mcPrefix(category.origin)+'material_categories WHERE id=?').bind(category.id).first())?.active||0;}}
 const allowed=await mcAllowed(env,m),jobCompany=env.WORKSPACE_ORGANIZATION_DISCIPLINE;
 if(!row||row.deleted||!row.active||!row.category_active||!mcReadable(row,allowed)||jobCompany&&row.catalog_company!=='both'&&row.catalog_company!==jobCompany)fail(409,'Materiál není dostupný pro tuto firmu.');
 return {...JSON.parse(row.snapshot),itemId:value.itemId};
}
async function mcWrite(request,env,m,h,kind,ref,input){
 const {origin,id}=mcParse(ref,h.fail),db=mcRaw(env),allowed=await mcAllowed(env,m),prefix=mcPrefix(origin),table=prefix+'material_'+(kind==='items'?'items':'categories'),old=await db.prepare('SELECT * FROM '+table+' WHERE id=?').bind(id).first();
 if(!mcManager(m)||!mcWritable(kind==='items'?(old?.catalog_company||input.company||origin):origin,allowed)||kind==='items'&&!mcWritable(input.company||old?.catalog_company||origin,allowed))h.fail(403,'K úpravě tohoto materiálu nemáte oprávnění.');
 let categoryRef;const value={...input};if(kind==='items'&&request.method!=='DELETE'){const cat=mcParse(value.categoryId,h.fail);if(!allowed.includes(cat.origin))h.fail(403,'K úpravě tohoto materiálu nemáte oprávnění.');const target=await db.prepare('SELECT active FROM '+mcPrefix(cat.origin)+'material_categories WHERE id=?').bind(cat.id).first();if(!target?.active)h.fail(400,'Vyberte aktivní kategorii.');if(cat.origin!==origin){if(!old)h.fail(400,'Vyberte kategorii stejného katalogu.');categoryRef=value.categoryId;value.categoryId=old.category_id;}else{value.categoryId=cat.id;categoryRef=null;}}else if(value.parentId){const parent=mcParse(value.parentId,h.fail);if(parent.origin!==origin)h.fail(400,'Vyberte kategorii stejného katalogu.');value.parentId=parent.id;}
 const target=new URL(request.url);target.pathname='/api/materials/'+kind+'/'+id;
 const response=await handleStoredMaterials(new Request(target,{method:request.method==='DELETE'?'DELETE':'PUT',headers:request.headers,body:JSON.stringify(value)}),{...env,DB:companyMaterialDatabase(db,origin),MATERIAL_BASE_DB:db,_catalogCategoryRef:categoryRef,WORKSPACE_ORGANIZATION_DISCIPLINE:origin},m,h);
 const result=await response.json();if(!response.ok)return h.json(result,response.status);if(request.method==='DELETE')return h.json(result);return h.json(kind==='items'?{item:{...result.item,id:ref,categoryId:categoryRef||mcRef(origin,result.item.categoryId),origin}}:{category:{...result.category,id:ref,origin,parentId:result.category.parentId?mcRef(origin,result.category.parentId):null}});
}
export async function handleMaterialCatalog(request,env,m,h){
 const url=new URL(request.url),path=url.pathname,db=mcRaw(env),allowed=await mcAllowed(env,m),manager=mcManager(m);
 if(request.method==='GET'&&path==='/api/materials/catalog'){
  const after=url.searchParams.get('after')||'',company=url.searchParams.get('company')||'all';if(!['all','irrigation','garden','both'].includes(company))h.fail(400,'Vyberte firmu materiálu.');
  const items=[],categories=[];
  for(const origin of ['irrigation','garden']){const prefix=mcPrefix(origin),refPrefix=mcRef(origin,''),cursor=after.startsWith(refPrefix)?after.slice(refPrefix.length):after>refPrefix?'~':'';
   const rows=(await db.prepare(`SELECT * FROM ${prefix}material_items WHERE deleted=0 AND id>? AND (catalog_company='both' OR catalog_company IN (${allowed.map(()=>'?').join(',')||"''"})) AND (?='all' OR catalog_company=? OR (?<>'both' AND catalog_company='both')) ORDER BY id LIMIT 201`).bind(cursor,...allowed,company,company,company).all()).results;
   items.push(...rows.filter(r=>mcReadable(r,allowed)).map(r=>mcItem(r,origin,manager)));
   const cats=(await db.prepare(`SELECT * FROM ${prefix}material_categories ORDER BY sort_order,name,id`).all()).results;
   categories.push(...cats.map(c=>({id:mcRef(origin,c.id),origin,name:c.name,active:!!c.active,sortOrder:c.sort_order,version:c.version,parentId:c.parent_id?mcRef(origin,c.parent_id):null})));
  }
  items.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);return h.json({items:items.slice(0,200),categories:categories.filter(c=>allowed.includes(c.origin)||items.some(i=>i.categoryId===c.id)),nextCursor:items.length>200?items[199].id:null});
 }
 const attachment=path.match(/^\/api\/materials\/catalog\/items\/([-\w]{1,110})\/documents\/([-\w]{1,80})$/);
 if(attachment){
  const {origin,id}=mcParse(attachment[1],h.fail),documentId=attachment[2],prefix=mcPrefix(origin);
  const row=await db.prepare('SELECT * FROM '+prefix+'material_items WHERE id=? AND deleted=0').bind(id).first();
  if(!row||!mcReadable(row,allowed))h.fail(404,'Materiál nebyl nalezen.');
  const details=JSON.parse(row.catalog_details||'{}'),files=Array.isArray(details.documentFiles)?details.documentFiles:[],previous=files.find(f=>f.id===documentId);
  if(request.method==='GET'){
   if(!previous)h.fail(404,'Dokument nebyl nalezen.');
   const object=await env.BUCKET.get(previous.key);if(!object)h.fail(404,'Dokument nebyl nalezen.');
   return new Response(object.body,{headers:{'content-type':'application/pdf','content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(previous.name),'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  }
  if(request.method!=='PUT'||!manager||!mcWritable(row.catalog_company,allowed))h.fail(403,'Dokumenty materiálu upravuje správce.');
  const version=Number(request.headers.get('x-material-version'));if(version!==row.version)h.fail(409,'Katalog se změnil. Obnovte položku.');
  if(previous||files.length>=30)h.fail(409,'Dokument již existuje nebo je dosažen limit příloh.');
  let name;try{name=decodeURIComponent(request.headers.get('x-material-document-name')||'').trim();}catch{h.fail(400,'Neplatný název dokumentu.');}
  if(!name||name.length>160||/[\s\S]*[\r\n\u0000]/.test(name)||!name.toLowerCase().endsWith('.pdf'))h.fail(400,'Vyberte PDF s platným názvem.');
  const chunks=[],reader=request.body?.getReader();let size=0;if(!reader)h.fail(400,'Vyberte PDF.');
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>10*1024*1024){await reader.cancel();h.fail(413,'Dokument smí mít nejvýše 10 MB.');}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  if(size<8||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')h.fail(400,'Vyberte platný soubor PDF.');
  const key='material-catalog/'+origin+'/'+id+'/documents/'+crypto.randomUUID(),next={...details,documentFiles:[...files,{id:documentId,name,size,key}]},now=Date.now(),snapshot={itemId:id,itemVersion:version+1,categoryId:details.categoryRef||row.category_id,name:row.name,sku:row.sku,unit:row.unit,priceMinor:row.price_minor,currency:row.currency};
  await env.BUCKET.put(key,bytes);
  const result=await db.batch([db.prepare(`UPDATE ${prefix}material_items SET catalog_details=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))`).bind(JSON.stringify(next),now,m.user_id,id,version,m.user_id),db.prepare(`INSERT OR IGNORE INTO ${prefix}material_item_revisions(id,item_id,item_version,snapshot,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ${prefix}material_items WHERE id=? AND version=? AND catalog_details=?)`).bind(id+':'+(version+1),id,version+1,JSON.stringify(snapshot),now,id,version+1,JSON.stringify(next))]);
  if(!result[0].meta.changes){await env.BUCKET.delete(key);h.fail(409,'Katalog se změnil. Obnovte položku.');}
  return h.json({ok:true,version:version+1,document:{id:documentId,name,size}});
 }
 const photo=path.match(/^\/api\/materials\/catalog\/items\/([-\w]{1,110})\/photo$/);
 if(photo){const {origin,id}=mcParse(photo[1],h.fail),prefix=mcPrefix(origin),row=await db.prepare('SELECT * FROM '+prefix+'material_items WHERE id=? AND deleted=0').bind(id).first();if(!row||!mcReadable(row,allowed))h.fail(404,'Materiál nebyl nalezen.');const details=JSON.parse(row.catalog_details||'{}');
  if(request.method==='GET'){if(!details.photoKey)h.fail(404,'Fotografie nebyla nalezena.');const object=await env.BUCKET.get(details.photoKey);if(!object)h.fail(404,'Fotografie nebyla nalezena.');return new Response(object.body,{headers:{'content-type':details.photoType,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});}
  if(request.method!=='PUT'||!manager||!mcWritable(row.catalog_company,allowed))h.fail(403,'Fotografii materiálu upravuje správce.');
  const version=Number(request.headers.get('x-material-version'));if(version!==row.version)h.fail(409,'Katalog se změnil. Obnovte položku.');
  const chunks=[],reader=request.body?.getReader();let size=0;if(!reader)h.fail(400,'Vyberte fotografii JPEG nebo PNG.');for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5*1024*1024){await reader.cancel();h.fail(413,'Fotografie materiálu smí mít nejvýše 5 MB.');}chunks.push(value);}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const type=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71?'image/png':null;if(!type)h.fail(400,'Vyberte fotografii JPEG nebo PNG.');
  const key='material-catalog/'+origin+'/'+id+'/'+crypto.randomUUID();await env.BUCKET.put(key,bytes);const next={...details,photoKey:key,photoType:type},now=Date.now(),snapshot={itemId:id,itemVersion:version+1,categoryId:details.categoryRef||row.category_id,name:row.name,sku:row.sku,unit:row.unit,priceMinor:row.price_minor,currency:row.currency};
  const result=await db.batch([db.prepare(`UPDATE ${prefix}material_items SET catalog_details=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))`).bind(JSON.stringify(next),now,m.user_id,id,version,m.user_id),db.prepare(`INSERT OR IGNORE INTO ${prefix}material_item_revisions(id,item_id,item_version,snapshot,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ${prefix}material_items WHERE id=? AND version=? AND catalog_details=?)`).bind(id+':'+(version+1),id,version+1,JSON.stringify(snapshot),now,id,version+1,JSON.stringify(next))]);if(!result[0].meta.changes){await env.BUCKET.delete(key);h.fail(409,'Katalog se změnil. Obnovte položku.');}return h.json({ok:true,version:version+1});
 }
 if(!manager)h.fail(403,'Katalog a ceny může upravovat pouze správce.');
 const single=path.match(/^\/api\/materials\/catalog\/(items|categories)\/([-\w]{1,110})$/);
 if(single&&['PUT','DELETE'].includes(request.method))return mcWrite(request,env,m,h,single[1],single[2],await h.body(request,20000));
 if(path==='/api/materials/catalog/batch'&&request.method==='POST'){
  const input=await h.body(request,1000000);if(!Array.isArray(input.items)||!input.items.length||input.items.length>200)h.fail(400,'Potvrďte nejvýše 200 položek najednou.');
  if(new Set(input.items.map(i=>i.id)).size!==input.items.length)h.fail(400,'Položky dávky se nesmí opakovat.');
  // Each existing version is checked by the same writer. Report partial success explicitly.
  const results=[];for(const entry of input.items){try{const response=await mcWrite(request,env,m,h,'items',entry.id,entry);const result=await response.json();results.push({id:entry.id,ok:response.ok,...(response.ok?{version:result.item.version}:{error:result.error})});}catch(error){results.push({id:entry.id,ok:false,error:error.message});}}
  return h.json({results,complete:results.every(r=>r.ok)});
 }
 h.fail(404,'Operace katalogu nebyla nalezena.');
}
