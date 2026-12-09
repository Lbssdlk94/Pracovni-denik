import {normalizeMaterialCode,materialCodeMatches,materialAppCode,materialCodeReserved,materialLabelCode} from '../web/material-code-model.js';
import {stockDB,stockDisciplines,stockCompany,stockWarehouse,stockJob,stockManager} from './stock-core.js';
import {stockScopeSQL} from './stock.js';
import {workspaceJobScope} from './workspace-policy.js';
import {subHash} from './subscriptions.js';

const barcodeWriters=['owner','administrator','admin','worker'];
const barcodeOne=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const barcodeAll=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results||[];
const barcodeCatalogSQL="SELECT 'mc_i_'||id ref,'irrigation' origin,* FROM material_items UNION ALL SELECT 'mc_g_'||id ref,'garden' origin,* FROM garden_material_items";
const barcodeRoleGate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ('owner','administrator','admin','worker')) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
const barcodeManagerGate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ('owner','administrator','admin')) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
function barcodeLicenseGate(company){
 const ds=company==='both'?['irrigation','garden']:[company];
 return {sql:"(NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR (SELECT COUNT(DISTINCT o.discipline) FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE o.discipline IN ("+ds.map(()=>'?').join(',')+") AND p.active=1 AND p.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000 AND json_extract(p.features,'$.materials')=1)=?)",args:[...ds,ds.length]};
}
const barcodeDetails=r=>{try{return JSON.parse(r.catalog_details||'{}');}catch{return {};}};
const barcodeItemRef=(v,fail)=>{if(typeof v!=='string'||!/^mc_[ig]_[-\w]{1,100}$/.test(v))fail(400,'Vyberte platnou položku katalogu.');return v;};
const barcodeTable=ref=>ref.startsWith('mc_g_')?'garden_material_items':'material_items';
const barcodeRevisionTable=ref=>ref.startsWith('mc_g_')?'garden_material_item_revisions':'material_item_revisions';
function barcodeCode(type,value,fail,{strict=true,reserved=false}={}){
 let c;try{c=normalizeMaterialCode(type,value,{strict});}catch(e){fail(400,e.message);}
 if(!reserved&&materialCodeReserved(c.value))fail(400,'Vlastní QR položky je pevně svázaný s katalogem.');
 return c;
}
function barcodeStoredCode(v){try{const c=normalizeMaterialCode(v?.type||'other',typeof v==='string'?v:v.value,{strict:false});return v&&typeof v==='object'&&typeof v.codeKey==='string'?{...c,key:v.codeKey}:c;}catch{return null;}}
const barcodeIdentifiers=r=>Array.isArray(barcodeDetails(r).identifiers)?barcodeDetails(r).identifiers:[];
function barcodeItemDTO(r){
 const codes=barcodeIdentifiers(r).map(barcodeStoredCode).filter(Boolean).map(c=>({...c,generated:false}));
 const virtual=normalizeMaterialCode('qr',materialAppCode(r.ref));
 if(!codes.some(c=>materialCodeMatches(c,virtual)))codes.unshift({...virtual,generated:true});
 const label=normalizeMaterialCode('code128',materialLabelCode(r.ref));
 codes.push({...label,generated:true});
 return {id:r.ref,name:r.name,sku:r.sku,unit:r.unit,itemVersion:r.version,version:r.version,priceMinor:r.price_minor,currency:r.currency,company:r.catalog_company,codes};
}
async function barcodeActor(db,m,fail){if((await barcodeOne(db,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role!==m.role)fail(403,'Oprávnění se změnila. Obnovte přístup.');}
async function barcodeItem(db,m,ref,fail,{write=false,archived=false,company=null}={}){
 barcodeItemRef(ref,fail);const allowed=await stockDisciplines(db,m),row=await barcodeOne(db,'SELECT * FROM '+barcodeTable(ref)+' WHERE id=?',ref.slice(5));
 if(!row||!archived&&(row.deleted||!row.active)||!stockCompany(row.catalog_company,allowed)||company&&company!=='all'&&company!=='both'&&row.catalog_company!=='both'&&row.catalog_company!==company)fail(404,'Materiál není dostupný.');
 if(write&&(row.catalog_company==='both'?allowed.length!==2:!allowed.includes(row.catalog_company)))fail(403,'K úpravě materiálu nemáte oprávnění obou potřebných firem.');
 const details=barcodeDetails(row),category=details.categoryRef;
 if(!archived){let cat;
  if(category&&/^mc_[ig]_/.test(category))cat=await barcodeOne(db,'SELECT active FROM '+(category.startsWith('mc_g_')?'garden_material_categories':'material_categories')+' WHERE id=?',category.slice(5));
  else cat=await barcodeOne(db,'SELECT active FROM '+(ref.startsWith('mc_g_')?'garden_material_categories':'material_categories')+' WHERE id=?',row.category_id);
  if(!cat?.active)fail(404,'Kategorie materiálu není aktivní.');
 }
 return {...row,ref};
}
async function barcodeScope(db,m,env,url,fail){
 const allowed=await stockDisciplines(db,m),jobId=url.searchParams.get('jobId')||null,job=jobId?await stockJob(db,m,jobId,fail):null;
 let company=job?(job.discipline||env.WORKSPACE_ORGANIZATION_DISCIPLINE||'irrigation'):(url.searchParams.get('company')||'all');
 if(!['all','both','irrigation','garden'].includes(company))fail(400,'Vyberte firmu katalogu.');
 if(company!=='all'&&company!=='both'&&!allowed.includes(company))fail(403,'Firma není dostupná.');
 return {allowed,company,job};
}
async function barcodeWarehouseContext(db,m,ctx,{preview=false}={}){
 const previewScope=preview?" AND (w.responsible_id=? OR EXISTS(SELECT 1 FROM vehicle_drivers d WHERE d.user_id=? AND d.enabled=1 AND d.vehicle_id=w.vehicle_id))":"";
 const rows=await barcodeAll(db,"SELECT w.*,v.name vehicle_name FROM stock_warehouses w LEFT JOIN vehicles v ON v.id=w.vehicle_id WHERE w.active=1 AND EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND "+stockScopeSQL()+")"+previewScope+" ORDER BY w.name,w.id",m.user_id,...(preview?[m.user_id,m.user_id]:[])),warehouses=rows.filter(w=>ctx.company==='all'||ctx.company==='both'||w.discipline==='both'||w.discipline===ctx.company);
 const driver=await barcodeOne(db,"SELECT d.vehicle_id FROM vehicle_drivers d JOIN vehicles v ON v.id=d.vehicle_id WHERE d.user_id=? AND d.enabled=1 AND v.archived_at IS NULL",m.user_id);
 const vehicles=stockManager(m)&&!preview?await barcodeAll(db,'SELECT id,name,plate FROM vehicles WHERE archived_at IS NULL ORDER BY name'):(driver?[await barcodeOne(db,'SELECT id,name,plate FROM vehicles WHERE id=? AND archived_at IS NULL',driver.vehicle_id)].filter(Boolean):[]);
 return {warehouses,vehicles,vehicleId:driver?.vehicle_id||null};
}
function barcodeLocationDTO(row,context){
 const warehouse=context.warehouses.find(w=>w.id===row.warehouse_id),vehicle=context.vehicles.find(v=>v.id===row.vehicle_id);
 if(row.target_kind==='vehicle'&&!vehicle||row.target_kind!=='vehicle'&&!warehouse)return null;
 const w=row.target_kind==='vehicle'?context.warehouses.find(w=>w.vehicle_id===row.vehicle_id):warehouse;
 return {id:row.id,type:row.code_type,value:row.code_value,key:row.code_key,targetKind:row.target_kind,warehouseId:w?.id||null,vehicleId:row.vehicle_id||w?.vehicle_id||null,location:row.location||'',name:row.target_kind==='vehicle'?vehicle.name:row.target_kind==='bin'?(w.name+' · '+row.location):w.name,version:row.version};
}
async function barcodeLocations(db,m,context){
 const rows=await barcodeAll(db,'SELECT * FROM material_code_locations ORDER BY id'),out=rows.map(r=>barcodeLocationDTO(r,context)).filter(Boolean);
 // Preserve pre-existing stock identifier metadata. No migration silently changes it.
 for(const w of context.warehouses){let codes=[];try{codes=JSON.parse(w.codes||'[]');}catch{}for(const [i,c] of (Array.isArray(codes)?codes:[]).entries()){const n=barcodeStoredCode(c);if(n)out.push({id:'legacy-warehouse-'+w.id+'-'+i,...n,targetKind:'warehouse',warehouseId:w.id,vehicleId:w.vehicle_id||null,location:'',name:w.name,version:w.version,legacy:true});}
  const bins=await barcodeAll(db,"SELECT item_id,location,codes,version FROM stock_item_settings WHERE warehouse_id=? AND location<>''",w.id);
  for(const b of bins){let values=[];try{values=JSON.parse(b.codes||'[]');}catch{}for(const [i,c] of (Array.isArray(values)?values:[]).entries()){const n=barcodeStoredCode(c);if(n)out.push({id:'legacy-bin-'+w.id+'-'+b.item_id+'-'+i,...n,targetKind:'bin',warehouseId:w.id,vehicleId:w.vehicle_id||null,location:b.location,name:w.name+' · '+b.location,version:b.version,legacy:true});}}
 }
 return out;
}
const barcodeProposalDTO=r=>({id:r.id,type:r.code_type,value:r.code_value,key:r.code_key,discipline:r.discipline,jobId:r.job_id,proposedItemId:r.proposed_item_id,note:r.note,status:r.status,version:r.version,createdAt:r.created_at,createdBy:r.created_by,resolvedAt:r.resolved_at,resolvedBy:r.resolved_by,resolvedItemId:r.resolved_item_id,resolutionNote:r.resolution_note});
async function barcodeView(db,m,env,url,fail,{preview=false}={}){
 const ctx=await barcodeScope(db,m,env,url,fail),warehouse=await barcodeWarehouseContext(db,m,ctx,{preview}),items=[],categories=await barcodeAll(db,"SELECT 'mc_i_'||id ref,active FROM material_categories UNION ALL SELECT 'mc_g_'||id ref,active FROM garden_material_categories"),activeCats=new Set(categories.filter(c=>c.active).map(c=>c.ref));
 for(const r of await barcodeAll(db,barcodeCatalogSQL+' ORDER BY ref')){
  if(r.deleted||!r.active||!stockCompany(r.catalog_company,ctx.allowed)||ctx.company==='both'&&r.catalog_company!=='both'||!['all','both'].includes(ctx.company)&&r.catalog_company!=='both'&&r.catalog_company!==ctx.company)continue;
  const details=barcodeDetails(r),category=details.categoryRef||(r.origin==='garden'?'mc_g_':'mc_i_')+r.category_id;
  if(!activeCats.has(category))continue;items.push(barcodeItemDTO(r));
 }
 const locations=await barcodeLocations(db,m,warehouse),manager=stockManager(m)&&!preview,proposals=(await barcodeAll(db,'SELECT * FROM material_code_proposals ORDER BY created_at DESC,id')).filter(p=>ctx.allowed.includes(p.discipline)&&(ctx.company==='all'||ctx.company==='both'||ctx.company===p.discipline)&&(manager||m.role==='worker'&&p.created_by===m.user_id)).map(barcodeProposalDTO);
 await barcodeActor(db,m,fail);if(ctx.job)await stockJob(db,m,ctx.job.id,fail);
 return {ctx,warehouse,items,locations,proposals,canManage:manager,serverAt:Date.now(),vehicleId:warehouse.vehicleId};
}
function barcodePublicView(v){return {items:v.items,locations:v.locations,proposals:v.proposals,canManage:v.canManage,serverAt:v.serverAt,vehicleId:v.vehicleId};}
function barcodeTargets(view,code){
 const targets=[];
 for(const item of view.items)if(item.codes.some(c=>materialCodeMatches(c,code)))targets.push({kind:'material',item});
 const seen=new Set();
 for(const l of view.locations)if(materialCodeMatches(l,code)){const key=JSON.stringify([l.targetKind,l.warehouseId,l.vehicleId,l.location]);if(!seen.has(key)){targets.push({kind:l.targetKind,...l});seen.add(key);}}
 return targets;
}
async function barcodeLabelConflicts(db){
 const refs=await barcodeAll(db,"SELECT 'mc_i_'||id ref,catalog_details FROM material_items UNION ALL SELECT 'mc_g_'||id ref,catalog_details FROM garden_material_items");
 const seen=new Map(),conflicts=new Set();
 for(const r of refs){
  const values=new Set([materialLabelCode(r.ref),...barcodeIdentifiers(r).map(c=>barcodeStoredCode(c)?.value).filter(v=>/^PDL\d{14}$/.test(v||''))]);
  for(const value of values){if(seen.has(value)&&seen.get(value)!==r.ref)conflicts.add(value);seen.set(value,r.ref);}
 }
 return conflicts;
}
async function barcodeLabels(db,m,env,url,fail,{preview=false}={}){
 const view=await barcodeView(db,m,env,url,fail,{preview}),conflicts=await barcodeLabelConflicts(db);
 // Do not expose inaccessible catalog data; only verify whether each visible label is safe.
 return {items:view.items.map(i=>{const code=normalizeMaterialCode('code128',materialLabelCode(i.id));return {id:i.id,code:code.value,valid:!conflicts.has(code.value)&&barcodeTargets(view,code).length===1};})};
}
async function barcodeLookup(db,m,env,url,fail,{preview=false}={}){
 const code=barcodeCode(url.searchParams.get('format')||'auto',url.searchParams.get('code'),fail,{strict:false,reserved:true}),v=await barcodeView(db,m,env,url,fail,{preview}),targets=barcodeTargets(v,code);
 if(!targets.length)return {status:'unknown',code};
 if(/^PDL\d{14}$/.test(code.value)&&(await barcodeLabelConflicts(db)).has(code.value))return {status:'ambiguous',code,matches:[]};
 if(targets.length>1)return {status:'ambiguous',code,matches:targets};
 const target=targets[0];
 if(target.kind==='material'){
  const requested=url.searchParams.get('warehouseId'),w=requested?v.warehouse.warehouses.find(w=>w.id===requested):v.warehouse.warehouses.find(w=>w.vehicle_id&&w.vehicle_id===v.vehicleId);
  if(requested&&!w)fail(403,'Sklad není dostupný pro zakázku.');
  if(w){const balance=await barcodeOne(db,'SELECT quantity_milli FROM stock_balances WHERE warehouse_id=? AND item_id=?',w.id,target.item.id),setting=await barcodeOne(db,'SELECT unlimited FROM stock_item_settings WHERE warehouse_id=? AND item_id=?',w.id,target.item.id);Object.assign(target,{warehouseId:w.id,quantity:(balance?.quantity_milli||0)/1000,unlimited:!!setting?.unlimited});}
 }
 return {status:'found',code,target};
}
async function barcodeReplay(db,m,op,kind,payload,fail){
 const hash=await subHash(JSON.stringify({kind,payload})),old=await barcodeOne(db,'SELECT * FROM material_code_actions WHERE id=?',op);
 if(old&&(old.actor_id!==m.user_id||old.kind!==kind||old.hash!==hash))fail(409,'Identifikátor už patří jiné změně kódu.');
 return {hash,replayed:!!old};
}
async function barcodeAction(db,m,op,kind,payload,guard,args,stmts,fail){
 const prior=await barcodeReplay(db,m,op,kind,payload,fail);if(prior.replayed)return true;
 try{await db.batch([db.prepare('INSERT INTO material_code_actions(id,actor_id,kind,hash,details,created_at,valid) VALUES(?,?,?,?,?,?,CASE WHEN '+guard+' THEN 1 ELSE 0 END)').bind(op,m.user_id,kind,prior.hash,JSON.stringify(payload),Date.now(),...args),...stmts]);}
 catch(e){if((await barcodeReplay(db,m,op,kind,payload,fail)).replayed)return true;if(/constraint|material_code_duplicate/i.test(String(e.message)))fail(409,'Kód už patří jiné položce, skladu či vozidlu, nebo se údaje změnily. Nic se nepřepsalo.');throw e;}
 return false;
}
function barcodeItemChange(db,row,codes,m){
 const details={...barcodeDetails(row),identifiers:codes},version=row.version+1,now=Date.now(),snapshot={itemId:row.id,itemVersion:version,categoryId:details.categoryRef||row.category_id,name:row.name,sku:row.sku,unit:row.unit,priceMinor:row.price_minor,currency:row.currency};
 return [db.prepare('UPDATE '+barcodeTable(row.ref)+' SET catalog_details=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?').bind(JSON.stringify(details),now,m.user_id,row.id,row.version),db.prepare('INSERT INTO '+barcodeRevisionTable(row.ref)+'(id,item_id,item_version,snapshot,created_at) VALUES(?,?,?,?,?)').bind(row.id+':'+version,row.id,version,JSON.stringify(snapshot),now)];
}
function barcodeItemGuard(row,{archived=false}={}){
 const license=barcodeLicenseGate(row.catalog_company),category=barcodeDetails(row).categoryRef||(row.ref.startsWith('mc_g_')?'mc_g_':'mc_i_')+row.category_id,catTable=category.startsWith('mc_g_')?'garden_material_categories':'material_categories';
 return {sql:'EXISTS(SELECT 1 FROM '+barcodeTable(row.ref)+' WHERE id=? AND version=?'+(archived?'':' AND active=1 AND deleted=0')+') AND '+license.sql+(archived?'':' AND EXISTS(SELECT 1 FROM '+catTable+' WHERE id=? AND active=1)'),args:[row.id,row.version,...license.args,...(archived?[]:[category.slice(5)])]};
}
async function barcodeAssignment(db,m,b,h,{remove=false,proposal=null,proposalNote=''}={}){
 const {fail,validId}=h,op=validId(b.operationId),itemId=barcodeItemRef(b.itemId,fail),itemVersion=b.itemVersion,code=barcodeCode(b.type,b.value,fail,{strict:!remove}),replaceItemId=b.replaceItemId?barcodeItemRef(b.replaceItemId,fail):null,replaceItemVersion=b.replaceItemVersion??null;
 if(!stockManager(m))fail(403,'Trvalé přiřazení kódu spravuje vedení.');
 if(!Number.isSafeInteger(itemVersion)||itemVersion<1||replaceItemId&&(!Number.isSafeInteger(replaceItemVersion)||replaceItemVersion<1||replaceItemId===itemId)||remove&&replaceItemId)fail(400,'Obnovte katalog.');
 const payload={itemId,itemVersion,...code,replaceItemId,replaceItemVersion,...proposal?{proposalId:proposal.id,proposalVersion:proposal.version,note:proposalNote}:{}},kind=proposal?'proposal_assign':remove?'remove':'assign',prior=await barcodeReplay(db,m,op,kind,payload,fail);
 if(prior.replayed)return {item:barcodeItemDTO(await barcodeItem(db,m,itemId,fail,{archived:true})),replayed:true};
 const row=await barcodeItem(db,m,itemId,fail,{write:true,archived:remove});if(row.version!==itemVersion)fail(409,'Materiál změnil kolega. Obnovte katalog.');
 const existing=barcodeIdentifiers(row),matches=existing.filter(c=>materialCodeMatches(barcodeStoredCode(c),code)),guard=[barcodeManagerGate],args=[m.user_id,m.role],stmts=[];
 const addGuard=g=>{guard.push('('+g.sql+')');args.push(...g.args);};
 if(remove){
  if(!matches.length)fail(404,'Položka tento kód neobsahuje.');
 }else if(matches.length&&!proposal)fail(409,'Kód už je u této položky evidovaný.');
 if(replaceItemId){
  const from=await barcodeItem(db,m,replaceItemId,fail,{write:true,archived:true});if(from.version!==replaceItemVersion)fail(409,'Původní materiál změnil kolega.');
  const values=barcodeIdentifiers(from),after=values.filter(c=>!materialCodeMatches(barcodeStoredCode(c),code));if(after.length===values.length)fail(409,'Původní položka už nemá tento kód.');
  addGuard(barcodeItemGuard(from,{archived:true}));stmts.push(...barcodeItemChange(db,from,after,m));
 }
 addGuard(barcodeItemGuard(row,{archived:remove}));
 if(!matches.length||remove){const next=remove?existing.filter(c=>!materialCodeMatches(barcodeStoredCode(c),code)):[...existing,{type:code.type,value:code.value,codeKey:code.key}];if(next.length>30)fail(400,'Položka může mít nejvýše 30 kódů.');stmts.push(...barcodeItemChange(db,row,next,m));}
 if(proposal){guard.push("EXISTS(SELECT 1 FROM material_code_proposals WHERE id=? AND version=? AND status='open')");args.push(proposal.id,proposal.version);stmts.push(db.prepare("UPDATE material_code_proposals SET status='assigned',version=version+1,resolved_at=?,resolved_by=?,resolved_item_id=?,resolution_note=? WHERE id=? AND version=? AND status='open'").bind(Date.now(),m.user_id,itemId,proposalNote,proposal.id,proposal.version));}
 const replayed=await barcodeAction(db,m,op,kind,payload,guard.join(' AND '),args,stmts,fail);
 return {item:barcodeItemDTO(await barcodeItem(db,m,itemId,fail,{archived:remove})),replayed};
}
async function barcodePropose(db,m,env,b,h){
 const {fail,validId,cleanText}=h,op=validId(b.operationId),code=barcodeCode(b.type,b.value,fail,{strict:false,reserved:false}),jobId=b.jobId?validId(b.jobId):null,proposedItemId=b.proposedItemId?barcodeItemRef(b.proposedItemId,fail):null,note=cleanText(b.note||'',1000),job=jobId?await stockJob(db,m,jobId,fail):null,allowed=await stockDisciplines(db,m),discipline=job?(job.discipline||env.WORKSPACE_ORGANIZATION_DISCIPLINE||'irrigation'):(b.company||env.WORKSPACE_ORGANIZATION_DISCIPLINE||(allowed.length===1?allowed[0]:'irrigation'));
 if(!['irrigation','garden'].includes(discipline)||!allowed.includes(discipline))fail(403,'Firma není dostupná.');
 const payload={...code,jobId,proposedItemId,note,discipline},kind='proposal',prior=await barcodeReplay(db,m,op,kind,payload,fail);if(prior.replayed)return {proposal:barcodeProposalDTO(await barcodeOne(db,'SELECT * FROM material_code_proposals WHERE id=?',op)),replayed:true};
 if(proposedItemId)await barcodeItem(db,m,proposedItemId,fail,{company:discipline});
 const url=new URL('https://local.invalid/api/material-codes');url.searchParams.set('company',discipline);if(jobId)url.searchParams.set('jobId',jobId);
 if(barcodeTargets(await barcodeView(db,m,env,url,fail),code).length)fail(409,'Kód už je v dostupném katalogu nebo skladu evidovaný.');
 const license=barcodeLicenseGate(discipline),guard=[barcodeRoleGate,license.sql],args=[m.user_id,m.role,...license.args];
 if(job){guard.push('EXISTS(SELECT 1 FROM jobs j WHERE j.id=? AND j.deleted=0 AND '+workspaceJobScope()+')');args.push(job.id,m.user_id);}
 const replayed=await barcodeAction(db,m,op,kind,payload,guard.join(' AND '),args,[db.prepare("INSERT INTO material_code_proposals(id,code_type,code_value,code_key,discipline,job_id,proposed_item_id,note,status,version,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,'open',1,?,?)").bind(op,code.type,code.value,code.key,discipline,jobId,proposedItemId,note,Date.now(),m.user_id)],fail);
 return {proposal:barcodeProposalDTO(await barcodeOne(db,'SELECT * FROM material_code_proposals WHERE id=?',op)),replayed};
}
async function barcodeResolveProposal(db,m,id,b,h){
 const {fail,validId,cleanText}=h;if(!stockManager(m))fail(403,'Neznámé kódy řeší správce.');
 const row=await barcodeOne(db,'SELECT * FROM material_code_proposals WHERE id=?',id),allowed=await stockDisciplines(db,m);if(!row||!allowed.includes(row.discipline))fail(404,'Návrh není dostupný.');
 const op=validId(b.operationId),note=cleanText(b.note||'',1000);if(!Number.isSafeInteger(b.version)||b.version<1)fail(400,'Obnovte návrh.');
 if(b.decision==='assign'){
  const requested=barcodeItemRef(b.itemId,fail);await barcodeItem(db,m,requested,fail,{write:true,company:row.discipline});
  const proposal={...row,version:b.version};
  const result=await barcodeAssignment(db,m,{...b,type:row.code_type,value:row.code_value},h,{proposal,proposalNote:note});
  return {...result,proposal:barcodeProposalDTO(await barcodeOne(db,'SELECT * FROM material_code_proposals WHERE id=?',id))};
 }
 if(b.decision!=='dismiss')fail(400,'Vyberte způsob vyřešení kódu.');
 const payload={id,version:b.version,note},kind='proposal_dismiss',prior=await barcodeReplay(db,m,op,kind,payload,fail);if(prior.replayed)return {proposal:barcodeProposalDTO(row),replayed:true};
 if(row.version!==b.version||row.status!=='open')fail(409,'Návrh už byl vyřešen nebo změněn.');
 const license=barcodeLicenseGate(row.discipline),replayed=await barcodeAction(db,m,op,kind,payload,barcodeManagerGate+' AND '+license.sql+" AND EXISTS(SELECT 1 FROM material_code_proposals WHERE id=? AND version=? AND status='open')",[m.user_id,m.role,...license.args,id,b.version],[db.prepare("UPDATE material_code_proposals SET status='dismissed',version=version+1,resolved_at=?,resolved_by=?,resolution_note=? WHERE id=? AND version=?").bind(Date.now(),m.user_id,note,id,b.version)],fail);
 return {proposal:barcodeProposalDTO(await barcodeOne(db,'SELECT * FROM material_code_proposals WHERE id=?',id)),replayed};
}
async function barcodeSaveLocation(db,m,b,h){
 const {fail,validId,cleanText}=h;if(!stockManager(m))fail(403,'Skladové kódy spravuje vedení.');
 const op=validId(b.operationId),id=b.id?validId(b.id):op,version=b.version,targetKind=b.targetKind,code=barcodeCode(b.type,b.value,fail),warehouseId=b.warehouseId?validId(b.warehouseId):null,vehicleId=b.vehicleId?validId(b.vehicleId):null,location=targetKind==='bin'?cleanText(b.location||'',200,true):'';
 if(!Number.isSafeInteger(version)||version<0||!['warehouse','bin','vehicle'].includes(targetKind)||targetKind==='vehicle'&&!vehicleId||targetKind!=='vehicle'&&!warehouseId)fail(400,'Vyberte sklad, přihrádku nebo vozidlo.');
 const payload={id,version,...code,targetKind,warehouseId,vehicleId,location},kind='location_save',prior=await barcodeReplay(db,m,op,kind,payload,fail);
 const old=await barcodeOne(db,'SELECT * FROM material_code_locations WHERE id=?',id);
 const view=async()=>{const ctx={company:'all',allowed:await stockDisciplines(db,m)},c=await barcodeWarehouseContext(db,m,ctx),row=await barcodeOne(db,'SELECT * FROM material_code_locations WHERE id=?',id);return row?barcodeLocationDTO(row,c):null;};
 if(prior.replayed)return {location:await view(),replayed:true};
 if((old?.version||0)!==version)fail(409,'Kód skladu změnil kolega.');
 let w=null,v=null;if(old?.warehouse_id)await stockWarehouse(db,m,old.warehouse_id,fail,{archived:true});
 if(warehouseId)w=await stockWarehouse(db,m,warehouseId,fail,{write:true});
 if(targetKind==='vehicle'){v=await barcodeOne(db,'SELECT id,version FROM vehicles WHERE id=? AND archived_at IS NULL',vehicleId);if(!v||w&&w.vehicle_id!==vehicleId)fail(400,'Vyberte dostupné vozidlo se správným skladem.');}
 const guard=[barcodeManagerGate,"COALESCE((SELECT version FROM material_code_locations WHERE id=?),0)=?"],args=[m.user_id,m.role,id,version];
 if(w){const l=barcodeLicenseGate(w.discipline);guard.push('EXISTS(SELECT 1 FROM stock_warehouses WHERE id=? AND version=? AND active=1)',l.sql);args.push(w.id,w.version,...l.args);}
 if(v){guard.push('EXISTS(SELECT 1 FROM vehicles WHERE id=? AND version=? AND archived_at IS NULL)');args.push(v.id,v.version);}
 const now=Date.now(),replayed=await barcodeAction(db,m,op,kind,payload,guard.join(' AND '),args,[db.prepare('INSERT INTO material_code_locations(id,code_type,code_value,code_key,target_kind,warehouse_id,vehicle_id,location,version,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,1,?,?,?) ON CONFLICT(id) DO UPDATE SET code_type=excluded.code_type,code_value=excluded.code_value,code_key=excluded.code_key,target_kind=excluded.target_kind,warehouse_id=excluded.warehouse_id,vehicle_id=excluded.vehicle_id,location=excluded.location,version=material_code_locations.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by').bind(id,code.type,code.value,code.key,targetKind,warehouseId,targetKind==='vehicle'?vehicleId:null,location,now,now,m.user_id)],fail);
 return {location:await view(),replayed};
}
async function barcodeRemoveLocation(db,m,id,b,h){
 const {fail,validId}=h;if(!stockManager(m))fail(403,'Skladové kódy spravuje vedení.');
 const op=validId(b.operationId),payload={id,version:b.version},kind='location_remove',prior=await barcodeReplay(db,m,op,kind,payload,fail);if(prior.replayed)return {removed:true,replayed:true};
 const row=await barcodeOne(db,'SELECT * FROM material_code_locations WHERE id=?',id);if(!row)fail(404,'Kód skladu nebyl nalezen.');
 const warehouse=row.warehouse_id?await stockWarehouse(db,m,row.warehouse_id,fail,{archived:true}):null;
 if(row.version!==b.version)fail(409,'Kód skladu změnil kolega.');
 const license=warehouse?barcodeLicenseGate(warehouse.discipline):{sql:'1=1',args:[]};
 const replayed=await barcodeAction(db,m,op,kind,payload,barcodeManagerGate+' AND '+license.sql+' AND EXISTS(SELECT 1 FROM material_code_locations WHERE id=? AND version=?)',[m.user_id,m.role,...license.args,id,row.version],[db.prepare('DELETE FROM material_code_locations WHERE id=? AND version=?').bind(id,row.version)],fail);
 return {removed:true,replayed};
}
export async function handleMaterialCodes(request,env,m,h){
 const {json,fail,body}=h,db=stockDB(env),url=new URL(request.url),path=url.pathname,method=request.method;
 const preview=request.headers.get('x-work-diary-preview-role');if(![...barcodeWriters,'reader'].includes(m.role)||method!=='GET'&&(preview||!barcodeWriters.includes(m.role)))fail(403,'Kódy materiálu nejsou v této roli dostupné.');
 await barcodeActor(db,m,fail);
 if(path==='/api/material-codes'&&method==='GET'){
  const full=await barcodeView(db,m,env,url,fail,{preview:!!preview}),view=barcodePublicView(full),conflicts=await barcodeLabelConflicts(db);
  for(const item of view.items)for(const code of item.codes)if(code.generated&&code.type==='code128')code.labelConflict=conflicts.has(code.value)||view.locations.some(l=>materialCodeMatches(l,code));
  if(preview){view.canManage=false;view.proposals=[];}return json(view);
 }
 if(path==='/api/material-codes/labels'&&method==='GET')return json(await barcodeLabels(db,m,env,url,fail,{preview:!!preview}));
 if(path==='/api/material-codes/lookup'&&method==='GET')return json(await barcodeLookup(db,m,env,url,fail,{preview:!!preview}));
 if(path==='/api/material-codes/proposals'&&method==='GET'){const v=await barcodeView(db,m,env,url,fail,{preview:!!preview});return json({proposals:preview||m.role==='reader'?[]:v.proposals,canManage:!preview&&v.canManage});}
 if(method!=='POST')fail(405,'Nepodporovaná operace kódu.');
 const b=await body(request,20000);if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Zkontrolujte údaje kódu.');
 if(path==='/api/material-codes/assign'||path==='/api/material-codes/remove')return json(await barcodeAssignment(db,m,b,h,{remove:path.endsWith('/remove')}));
 if(path==='/api/material-codes/proposals')return json(await barcodePropose(db,m,env,b,h));
 const proposal=path.match(/^\/api\/material-codes\/proposals\/([-\w]{1,100})\/resolve$/);if(proposal)return json(await barcodeResolveProposal(db,m,proposal[1],b,h));
 if(path==='/api/material-codes/locations')return json(await barcodeSaveLocation(db,m,b,h));
 const location=path.match(/^\/api\/material-codes\/locations\/([-\w]{1,100})\/remove$/);if(location)return json(await barcodeRemoveLocation(db,m,location[1],b,h));
 fail(404,'Operace kódu nebyla nalezena.');
}
