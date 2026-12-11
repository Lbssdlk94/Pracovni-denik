import {unzipSync} from './fflate.js?v=catalog-v082';

const MiB=1024*1024;
export const ASSET_ZIP_LIMIT=20*MiB;
const MAX_TOTAL=50*MiB,MAX_ENTRIES=800;
const PREFIX='MEANDR-2027:';
const cleanSegment=s=>s!=='.'&&s!=='..'&&!!s&&s.length<=160&&!/[\/\\\u0000-\u001f\u007f]/.test(s);

function readExternalId(segment){
 let id;try{id=decodeURIComponent(segment);}catch{throw Error('Neplatný kód položky v archivu.');}
 if(!id.startsWith(PREFIX)||!cleanSegment(id)||encodeURIComponent(id)!==segment)throw Error('Neplatný kód položky v archivu.');
 return id;
}
function assetPath(path){
 if(typeof path!=='string'||path.length>750||/[\\\u0000-\u001f\u007f]/.test(path))throw Error('Neplatná cesta v archivu.');
 const p=path.split('/');
 if(path==='photos/'||path==='docs/')return null;
 if(p[0]==='docs'&&p.length===3&&!p[2]){readExternalId(p[1]);return null;}
 if(p[0]==='photos'&&p.length===2){
  const match=p[1].match(/^(.+)\.(jpg|jpeg|png)$/i);
  if(match)return {externalId:readExternalId(match[1]),kind:'photo',type:match[2].toLowerCase()==='png'?'image/png':'image/jpeg',limit:5*MiB};
 }
 if(p[0]==='docs'&&p.length===3&&cleanSegment(p[2])&&p[2]===p[2].trim()&&/\.pdf$/i.test(p[2]))return {externalId:readExternalId(p[1]),kind:'document',name:p[2],type:'application/pdf',limit:10*MiB};
 throw Error('Archiv smí obsahovat pouze fotografie a PDF materiálu 2027.');
}
function validBytes(asset,bytes){
 if(asset.type==='application/pdf')return bytes.length>=8&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-';
 if(asset.type==='image/jpeg')return bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 return bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
}
export function readAssetZip(bytes){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>ASSET_ZIP_LIMIT)throw Error('ZIP smí mít nejvýše 20 MB.');
 let total=0,count=0;const entries=new Map();
 const extracted=unzipSync(bytes,{filter:entry=>{
  if(++count>MAX_ENTRIES||entries.has(entry.name))throw Error('Archiv obsahuje příliš mnoho nebo opakované soubory.');
  const asset=assetPath(entry.name);entries.set(entry.name,asset);
  if(!asset){if(entry.originalSize!==0)throw Error('Neplatná složka archivu.');return false;}
  if(![0,8].includes(entry.compression)||!Number.isSafeInteger(entry.originalSize)||entry.originalSize<=0||entry.originalSize>asset.limit||(total+=entry.originalSize)>MAX_TOTAL)throw Error('Překročen limit velikosti příloh.');
  asset.expectedSize=entry.originalSize;
  return true;
 }});
 const assets=[];
 for(const [path,asset] of entries){
  if(!asset)continue;const data=extracted[path];
  if(!data||data.length!==asset.expectedSize||!validBytes(asset,data))throw Error('Neplatný formát souboru: '+path);
  assets.push({...asset,path,bytes:data});
 }
 if(!assets.length)throw Error('Archiv neobsahuje žádné přílohy.');
 return assets;
}

const rowKey=asset=>asset.kind==='photo'?'photo':'document:'+asset.name.normalize('NFC').toLocaleLowerCase('cs');
export function planAssetImport(assets,items){
 const byExternal=new Map(),counts=new Map(),plan=[];
 for(const item of items)if(item.catalogYear===2027&&item.externalId?.startsWith(PREFIX)){
  if(!byExternal.has(item.externalId))byExternal.set(item.externalId,[]);
  byExternal.get(item.externalId).push(item);
 }
 for(const asset of assets){const key=asset.externalId+'\0'+rowKey(asset);counts.set(key,(counts.get(key)||0)+1);}
 const documentCounts=new Map();
 for(const asset of assets){
  const matches=byExternal.get(asset.externalId)||[],item=matches.length===1?matches[0]:null;
  let reason='';
  if(!item)reason='Položka nebyla nalezena jednoznačně v katalogu 2027.';
  else if(counts.get(asset.externalId+'\0'+rowKey(asset))>1)reason='Opakovaný soubor v archivu.';
  else if(asset.kind==='photo'&&item.hasPhoto)reason='Fotografie již existuje.';
  else if(asset.kind==='document'){
   const existing=item.documentFiles||[];
   const duplicate=existing.find(doc=>rowKey({kind:'document',name:doc.name})===rowKey(asset));
   if(duplicate)reason=duplicate.size===asset.bytes.length?'Dokument již existuje.':'Dokument stejného názvu má jinou velikost.';
   else if(existing.length+(documentCounts.get(item.id)||0)>=30)reason='Dosažen limit 30 dokumentů.';
   else documentCounts.set(item.id,(documentCounts.get(item.id)||0)+1);
  }
  plan.push({asset,item,reason});
 }
 return plan;
}

export async function uploadAssetPlan(rows,{request,allowed=()=>true,onProgress=()=>{},concurrency=3,uuid=()=>crypto.randomUUID()}){
 const groups=new Map();let total=0;
 for(const row of rows){if(row.reason||!row.item)continue;
  if(row.item.catalogYear!==2027||row.item.externalId!==row.asset.externalId||!row.item.externalId.startsWith(PREFIX))throw Error('Příloha neodpovídá katalogu 2027.');
  if(!groups.has(row.item.id))groups.set(row.item.id,[]);
  groups.get(row.item.id).push(row);total++;
 }
 const queue=[...groups.values()];let done=0,succeeded=0,stopped=false;const failures=[];
 async function runner(){
  for(;;){
   if(stopped||!allowed()){stopped=true;return;}
   const group=queue.shift();if(!group)return;
   let version=group[0].item.version;
   for(const row of group){
    if(stopped||!allowed()){stopped=true;return;}
    const {asset,item}=row;
    try{
     const headers={'content-type':asset.type,'x-material-version':String(version)};
     const path='/api/materials/catalog/items/'+encodeURIComponent(item.id)+(asset.kind==='photo'?'/photo':'/documents/'+uuid());
     if(asset.kind==='document')headers['x-material-document-name']=encodeURIComponent(asset.name);
     const result=await request(path,{method:'PUT',headers,body:asset.bytes});
     if(!Number.isInteger(result?.version)||result.version!==version+1)throw Error('Server nepotvrdil novou verzi položky.');
     version=result.version;succeeded++;done++;onProgress({done,total,succeeded,failures:failures.length});
    }catch(error){
     const remaining=group.slice(group.indexOf(row));
     for(const failed of remaining)failures.push({path:failed.asset.path,error:String(error.message||error)});
     done+=remaining.length;onProgress({done,total,succeeded,failures:failures.length});
     if(!error.status||[401,403,429,500,502,503,504].includes(error.status))stopped=true;
     break;
    }
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(queue.length,Math.max(1,Math.min(4,concurrency)))},runner));
 return {done,total,succeeded,failures,stopped,remaining:total-done};
}

export function createMaterialAssetImporter({db,esc,showModal,modal,toast,manager,getSession,reload}){
 function open(){
  if(!manager()||!navigator.onLine)return toast('Import příloh vyžaduje připojení a oprávnění správce.',true);
  const user=getSession()?.user?.id;
  showModal('Import příloh materiálu 2027',`<div data-material-dialog><p>Vyberte ZIP s fotografiemi a PDF (nejvýše 20 MB). Existující fotografie a dokumenty stejného názvu budou přeskočeny. Katalog 2026 a ceny se nemění.</p><input type="file" accept=".zip,application/zip" data-asset-zip><p data-asset-status role="status"></p></div>`);
  const root=modal.querySelector('[data-material-dialog]'),live=()=>manager()&&getSession()?.user?.id===user&&navigator.onLine&&root.isConnected&&modal.open;
  const status=root.querySelector('[data-asset-status]');
  root.querySelector('input').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;
   e.target.disabled=true;
   try{
    if(file.size>ASSET_ZIP_LIMIT)throw Error('ZIP smí mít nejvýše 20 MB.');
    status.textContent='Kontroluji přílohy…';
    const assets=readAssetZip(new Uint8Array(await file.arrayBuffer()));
    if(!live())return;
    await db.invalidateMaterialCatalog();
    const catalog=await db.materialCatalog(true,'all');
    if(!live())return;
    if(catalog.offline)throw Error('Aktuální katalog není dostupný.');
    const plan=planAssetImport(assets,catalog.items),selected=plan.filter(r=>!r.reason);
    status.textContent='';
    root.insertAdjacentHTML('beforeend',`<p><strong>${selected.length} / ${plan.length}</strong> · ${esc('Přílohy připravené k importu')}</p>
      <div style="max-height:40vh;overflow:auto">${plan.map(r=>`<p><strong data-no-i18n>${esc(r.item?.name||r.asset.externalId)}</strong> · <span data-no-i18n>${esc(r.asset.name||'')}</span><span>${r.asset.name?'':'Foto'}</span> · <span>${esc(r.reason||'Připraveno')}</span></p>`).join('')}</div>
      <button type="button" class="btn primary" data-asset-confirm ${selected.length?'':'disabled'}>Potvrdit import příloh</button><button type="button" class="btn" data-asset-cancel hidden>Zastavit import</button><div data-asset-result role="status"></div>`);
    const confirm=root.querySelector('[data-asset-confirm]'),cancel=root.querySelector('[data-asset-cancel]'),result=root.querySelector('[data-asset-result]');
    let cancelled=false;
    cancel.onclick=()=>{cancelled=true;cancel.disabled=true;};
    confirm.onclick=async()=>{
     confirm.disabled=true;cancel.hidden=false;
     try{
      const outcome=await uploadAssetPlan(selected,{request:db.request,allowed:()=>live()&&!cancelled,onProgress:p=>{result.textContent=p.done+' / '+p.total+' · '+p.succeeded+' ✓ · '+p.failures+' ✕';}});
      cancel.hidden=true;
      const summary=`Uloženo: ${outcome.succeeded} / ${outcome.total}. Zbývá: ${outcome.remaining}. Chyby: ${outcome.failures.length}.`;
      result.innerHTML=`<p>${esc(summary)}</p>${outcome.failures.map(f=>`<p data-no-i18n>${esc(f.path)} · ${esc(f.error)}</p>`).join('')}`;
      if(outcome.stopped)result.insertAdjacentHTML('beforeend','<p>Import zastaven. Znovu načtěte ZIP pro kontrolu zbývajících souborů.</p>');
      if(!manager()||getSession()?.user?.id!==user)return;
      await db.invalidateMaterialCatalog();
      await reload();
      toast(summary,!!outcome.failures.length||!!outcome.remaining);
     }catch(error){toast(error.message,true);}
    };
   }catch(error){status.textContent=error.message;e.target.disabled=false;}
  };
 }
 return {open};
}
