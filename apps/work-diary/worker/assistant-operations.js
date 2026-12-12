import {foldCzech,matchProtocolQuery} from '../web/assistant-commands.js';
import {featureEnabled} from '../web/features.js';
import {handleMaterialCatalog} from './material-catalog.js';
import {stockDB,stockRows} from './stock-core.js';
import {stockScopeSQL} from './stock.js';
import {handleObligations} from './obligations.js';

const assistantOpsManagers=['owner','administrator','admin'];
const assistantOpsDiscipline=(env,m)=>m._workspace?.selectedDiscipline||env.WORKSPACE_ORGANIZATION_DISCIPLINE||'all';
const assistantOpsRequest=(path,h)=>new Request('https://diary.internal'+path,{headers:h._headers,method:'GET'});

function assistantOpsErrorText(result,fallback){return result?.data?.error||fallback;}
async function assistantOpsReadResponse(callback){
 try{const response=await callback();return {ok:response.ok,data:await response.json()};}
 catch(error){if(error?.status)return {ok:false,data:{error:error.message}};throw error;}
}
async function assistantOpsSameActor(env,m){
 const live=await env.DB.prepare('SELECT role FROM members WHERE user_id=?').bind(m.user_id).first();
 if(!live||live.role!==m.role)return false;
 if(m._workspace){
  const auth=await env.DB.prepare("SELECT authorization_revision FROM workspaces WHERE id=? AND state IN ('active','read_only')").bind(m._workspace.workspaceId).first();
  if(!auth||auth.authorization_revision!==m._workspace.authorizationVersion)return false;
 }
 return true;
}
async function assistantOpsCatalogLookup(env,m,h,query,company){
 const items=[];
 let cursor=null;
 for(let page=0;page<20;page++){
  const response=await assistantOpsReadResponse(()=>handleMaterialCatalog(assistantOpsRequest('/api/materials/catalog?company='+encodeURIComponent(company)+(cursor?'&after='+encodeURIComponent(cursor):''),h),env,m,h));
  if(!response.ok)return {error:assistantOpsErrorText(response,'Katalog se nepodařilo načíst.')};
  items.push(...(response.data.items||[]));
  cursor=response.data.nextCursor;
  if(!cursor){
   const key=foldCzech(query),exact=items.filter(i=>i.active!==false&&(foldCzech(i.name)===key||i.sku&&foldCzech(i.sku)===key||/^r van \d+$/.test(key)&&foldCzech(i.name).endsWith(' '+key)));
   return exact.length===1?{item:exact[0]}:exact.length>1?{choices:exact.slice(0,6)}:matchProtocolQuery(query,items);
  }
 }
 return {error:'Katalog je příliš rozsáhlý. Použijte evidenci materiálu.'};
}
const assistantOpsNumber=n=>Number(n).toLocaleString('cs-CZ',{maximumFractionDigits:3});
export async function assistantStock(env,m,h,query,preview,vehicle){
 if(preview||!['owner','administrator','admin','worker'].includes(m.role))return {reply:'Skladový přehled není v této roli dostupný.'};
 if(!featureEnabled('materials',h.features))return {reply:'Materiál je v nastavení firmy vypnutý.'};
 if(!String(query||'').trim())return {reply:'O kterou položku jde? Název ani množství jsem si nevymyslel.'};
 const company=assistantOpsDiscipline(env,m),found=await assistantOpsCatalogLookup(env,m,h,query,company);
 if(!await assistantOpsSameActor(env,m))return {reply:'Oprávnění se změnila. Obnovte přihlášení.'};
 if(found.error)return {reply:found.error};
 if(found.choices)return {reply:'Název odpovídá více položkám. Vyberte přesný název nebo kód SKU.\n'+found.choices.map(i=>'• '+i.name+(i.sku?' ('+i.sku+')':'')).join('\n')};
 if(!found.item)return {reply:'Položku v dostupném katalogu nevidím. Množství si nevymýšlím.'};
 const item=found.item,db=stockDB(env);
 if(vehicle==='assigned'){
  const own=await stockRows(db,`SELECT w.name,v.name vehicle_name,b.quantity_milli,b.unit balance_unit,p.unlimited,p.unit setting_unit
    FROM stock_warehouses w JOIN vehicles v ON v.id=w.vehicle_id AND v.archived_at IS NULL
    JOIN vehicle_drivers d ON d.vehicle_id=v.id AND d.user_id=? AND d.enabled=1
    LEFT JOIN stock_balances b ON b.warehouse_id=w.id AND b.item_id=?
    LEFT JOIN stock_item_settings p ON p.warehouse_id=w.id AND p.item_id=?
    WHERE w.active=1 AND w.kind='vehicle' AND (?='all' OR w.discipline IN (?,'both'))
    AND EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND ${stockScopeSQL()})
    ORDER BY w.id LIMIT 2`,m.user_id,item.id,item.id,company,company,m.user_id);
  if(!await assistantOpsSameActor(env,m))return {reply:'Oprávnění se změnila. Obnovte přihlášení.'};
  if(own.length!==1)return {reply:'Nevidím jednoznačný dostupný sklad vašeho přiřazeného vozidla. Ukažte prosím konkrétní sklad v aplikaci; množství z jiného skladu nepoužiju.'};
  const row=own[0],unit=row.balance_unit||row.setting_unit||item.unit||'';
  const amount=row.unlimited?'neomezený stav':row.quantity_milli==null?'množství není evidováno':assistantOpsNumber(row.quantity_milli/1000)+' '+unit;
  return {reply:'Sklad vozidla '+row.vehicle_name+' ('+row.name+'): '+item.name+' — '+amount+'. Jde o evidovaný stav.'};
 }

 // The existing warehouse scope is evaluated in the database against the live
 // actor. No stock GET handler is invoked because it can refresh stock alerts.
 const rows=await stockRows(db,`SELECT w.name,b.quantity_milli,b.unit balance_unit,p.unlimited,p.unit setting_unit
   FROM stock_warehouses w
   LEFT JOIN stock_balances b ON b.warehouse_id=w.id AND b.item_id=?
   LEFT JOIN stock_item_settings p ON p.warehouse_id=w.id AND p.item_id=?
   WHERE w.active=1 AND (?='all' OR w.discipline IN (?,'both'))
   AND (b.warehouse_id IS NOT NULL OR p.warehouse_id IS NOT NULL)
   AND EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND ${stockScopeSQL()})
   ORDER BY w.name,w.id LIMIT 101`,item.id,item.id,company,company,m.user_id);
 if(!await assistantOpsSameActor(env,m))return {reply:'Oprávnění se změnila. Obnovte přihlášení.'};
 if(!rows.length)return {reply:'U této položky nevidím žádný skladový záznam, který je pro vás dostupný. Množství si nevymýšlím.'};
 const visible=rows.slice(0,10).map(row=>{
  const unit=row.balance_unit||row.setting_unit||item.unit||'';
  const amount=row.unlimited?'neomezený stav':row.quantity_milli==null?'množství není evidováno':assistantOpsNumber(row.quantity_milli/1000)+' '+unit;
  return '• '+row.name+': '+amount;
 });
 return {reply:'Skladový stav z dostupných aktivních skladů: '+item.name+'\n'+visible.join('\n')+(rows.length>10?'\nZobrazeno pouze prvních 10 skladů. Další najdete ve skladu.':'')+'\nJde o evidovaný stav; fyzické zásoby se mohou lišit.'};
}

export async function assistantObligations(env,m,h,mode,preview){
 if(preview||m.role==='reader')return {reply:'Přehled povinností není v této roli dostupný.'};
 if(mode==='company'&&!assistantOpsManagers.includes(m.role))return {reply:'Firemní přehled je pouze pro správce.'};
 const found=await assistantOpsReadResponse(()=>handleObligations(assistantOpsRequest('/api/obligations?mode='+mode+'&discipline='+encodeURIComponent(assistantOpsDiscipline(env,m)),h),env,m,h));
 if(!found.ok)return {reply:assistantOpsErrorText(found,'Přehled povinností se nepodařilo načíst.')};
 const data=found.data;
 if(!data.items?.length)return {reply:data.complete===true?'V dostupném přehledu nejsou žádné evidované povinnosti.':'Přehled povinností není úplný. Z dostupných údajů nelze potvrdit, že je vše hotové.'};
 const visible=data.items.slice(0,8).map(item=>'• '+item.label+(item.title?': '+item.title:''));
 return {reply:'Evidované povinnosti v dostupném přehledu: '+data.total+'\n'+visible.join('\n')+
  (data.complete!==true?'\nPřehled není úplný. Uvedený počet je pouze z načtených údajů.':'')+
  (data.total>visible.length?'\nDalší povinnosti najdete v přehledu Dnes.':'')};
}
