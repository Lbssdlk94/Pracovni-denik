import {normalizeMaterialCode,materialLabelCode} from './material-code-model.js?v=labels-v099';
import {mountBarcodeScanner} from './barcode-scanner.js?v=zdenek-workflows-v0915';
import {printFullMaterialLabels} from './qr-labels.js?v=zdenek-workflows-v0915';
import {MATERIAL_CODE_FORMATS,lookupMaterialCode,unwrapAppMaterialCode,codeScope} from './material-scan-ui.js?v=labels-v099';
const manager=session=>['owner','administrator','admin'].includes(session?.user?.role)&&!session?.rolePreview?.active&&!session?.rolePreview?.selectedRole;
const writer=session=>!!session?.permissions?.write&&!session?.rolePreview?.active&&!session?.rolePreview?.selectedRole;
const opts=(values,esc)=>Object.entries(values).map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join('');
const itemVersion=item=>item.itemVersion??item.version;
const body=(db,path,value)=>db.request('/api/material-codes'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
export async function printMaterialLabels(items,options){return printFullMaterialLabels(items,options);} 
export function chooseMaterialLabels(items,{showModal,modal,esc,toast,catalog,db}){
 if(!items.length){toast('Žádný materiál pro tisk štítků.',true);return;}
 showModal('Štítky materiálu','<section data-material-dialog data-print-material-labels><p>Každý štítek obsahuje název, interní kód, QR a čárový kód.</p><p data-no-i18n>'+esc(String(items.length))+' ks</p><label class="field">Velikost štítku<select data-label-format><option value="50x30" data-no-i18n>50 × 30 mm</option><option value="60x40" data-no-i18n>60 × 40 mm</option><option value="62x45" data-no-i18n>62 × 45 mm</option><option value="a4" data-no-i18n>A4 (62 × 45 mm)</option></select></label><p>Při tisku PDF zvolte skutečnou velikost (100 %), bez přizpůsobení stránky.</p><button type="button" class="btn primary" data-label-download>Stáhnout PDF štítků</button><p role="alert" data-label-message></p></section>');
 const host=modal.querySelector('[data-print-material-labels]'),button=host.querySelector('[data-label-download]'),message=host.querySelector('[data-label-message]');
 button.onclick=async()=>{button.disabled=true;try{
  const selected=new Set(items.map(i=>i.id)),aliases=new Map();
  for(const i of catalog?.items||items){const code=materialLabelCode(i.id);if(aliases.has(code)&&aliases.get(code)!==i.id&&(selected.has(i.id)||selected.has(aliases.get(code))))throw Error('Duplicitní kód štítku. Tisk byl zastaven.');aliases.set(code,i.id);}
  // An authoritative lookup detects collisions with legacy identifiers or another company.
  if(!navigator.onLine)throw Error('Tisk štítků vyžaduje ověření online.');
  const result=await db.request('/api/material-codes/labels?company=all',{forceNetwork:true,headers:{'x-work-discipline':'all'}});
  if(!host.isConnected)return;
  const verified=new Map((result.items||[]).map(i=>[i.id,i]));
  if(items.some(i=>!verified.get(i.id)?.valid||verified.get(i.id).code!==materialLabelCode(i.id)))throw Error('Kód štítku nelze bezpečně ověřit. Obnovte katalog.');
  if(host.isConnected)await printMaterialLabels(items,{format:host.querySelector('[data-label-format]').value});
 }catch(e){if(host.isConnected)message.textContent=e.message;}finally{if(host.isConnected)button.disabled=false;}};
}

export function createMaterialCodesUI({db,getSession,esc,toast,showModal,modal,getCatalog,reload=async()=>{},onOpen=()=>{}}){
 let scanner=null;
 const scope=()=>codeScope(getSession()),allowed=()=>manager(getSession()),valid=(who,host)=>scope()===who&&host?.isConnected;
 const read=()=>db.request('/api/material-codes?company=all',{forceNetwork:true,headers:{'x-work-discipline':'all'}});
 const refresh=async()=>{await db.invalidateMaterialCatalog?.();await reload();};
 const closeScanner=()=>{scanner?.destroy?.();scanner=null;};
 function bindScanner(host,onCode,continuous=false){closeScanner();const who=scope();scanner=mountBarcodeScanner(host,{continuous,onCode:p=>{if(valid(who,host))return onCode(p);},onClose:closeScanner});for(const event of ['close','dialog-view-changing'])modal.addEventListener(event,closeScanner,{once:true});return scanner;}

 async function codes(itemId,seed=null){
  const who=scope();let info;try{info=await read();}catch(e){if(navigator.onLine)throw e;info={items:getCatalog()?.items||[],canManage:false};}
  if(who!==scope())return;
  const catalog=getCatalog()||{},item=info.items?.find(i=>i.id===itemId)||catalog.items?.find(i=>i.id===itemId);
  if(!item)throw Error('Materiál není dostupný.');
  const list=(item.codes||[]).filter(c=>!c.generated),canEdit=allowed()&&info.canManage&&navigator.onLine;
  showModal('Kódy materiálu','<section data-material-dialog data-material-code-editor><h2 data-no-i18n>'+esc(item.name)+'</h2><p>Jeden materiál může mít více kódů. Vlastní QR označuje tuto existující položku.</p><article class="note-box"><h3>Vlastní QR a čárový kód</h3><p data-no-i18n>'+esc(materialLabelCode(item.id))+'</p><button class="btn" type="button" data-code-print>Vytisknout štítek / PDF</button></article><h3>Přiřazené kódy</h3>'+ (list.length?list.map((code,i)=>'<article class="note-box"><strong data-no-i18n>'+esc(code.value)+'</strong><p>'+esc(MATERIAL_CODE_FORMATS[code.type]||code.type)+'</p>'+(canEdit?'<button class="btn small" type="button" data-code-remove="'+i+'">Odebrat kód</button>':'')+'</article>').join(''):'<p>Žádné další přiřazené kódy.</p>')+
   (canEdit?'<h3>Přiřadit nový kód</h3><label class="field">Formát<select data-code-type>'+opts(MATERIAL_CODE_FORMATS,esc)+'</select></label><label class="field">Hodnota kódu<input data-code-value maxlength="200"></label><button class="btn" type="button" data-code-use-camera>Načíst fotoaparátem</button><div data-code-scan-host></div><button class="btn primary" type="button" data-code-assign>Přiřadit kód</button>':'')+
   '<p role="alert" class="form-message" data-code-message></p></section>');
  const root=modal.querySelector('[data-material-code-editor]'),message=root.querySelector('[data-code-message]');if(seed&&canEdit){root.querySelector('[data-code-value]').value=seed.value||'';root.querySelector('[data-code-type]').value=MATERIAL_CODE_FORMATS[seed.type]?seed.type:'other';}
  root.querySelector('[data-code-print]').onclick=()=>chooseMaterialLabels([item],{showModal,modal,esc,toast,catalog:getCatalog(),db});
  let busy=false,assignAttempt=null;const removeAttempts=new Map();
  root.querySelector('[data-code-use-camera]')?.addEventListener('click',()=>bindScanner(root.querySelector('[data-code-scan-host]'),({value,format})=>{root.querySelector('[data-code-value]').value=unwrapAppMaterialCode(value);try{const normalized=normalizeMaterialCode(format||'auto',unwrapAppMaterialCode(value),{strict:false});root.querySelector('[data-code-type]').value=MATERIAL_CODE_FORMATS[normalized.type]?normalized.type:'other';}catch{root.querySelector('[data-code-type]').value='other';}closeScanner();}));
  root.querySelector('[data-code-assign]')?.addEventListener('click',async e=>{
   if(!valid(who,root)||!allowed()||busy)return;const b=e.currentTarget;busy=true;b.disabled=true;try{
    const type=root.querySelector('[data-code-type]').value,value=unwrapAppMaterialCode(root.querySelector('[data-code-value]').value),code=normalizeMaterialCode(type,value),result=await lookupMaterialCode({db,catalog,raw:code.value,format:code.type});
    if(!valid(who,root)||!allowed())return;
    if(result.status==='ambiguous')throw Error('Kód odpovídá více položkám. Nejdříve vyřešte původní přiřazení.');
    let replace={};if(result.status==='found'){
     const old=result.target?.item;if(!old)throw Error('Tento kód už označuje sklad nebo vozidlo.');
     if(old.id===item.id){message.textContent='Kód už je přiřazen tomuto materiálu.';return;}
     if(!confirm('Kód již patří materiálu '+old.name+'. Opravdu jej přiřadit materiálu '+item.name+'?'))return;
     replace={replaceItemId:old.id,replaceItemVersion:itemVersion(old)};
    }
    const payload={itemId:item.id,itemVersion:itemVersion(item),type:code.type,value:code.value,...replace};
    if(!assignAttempt)assignAttempt={...payload,operationId:crypto.randomUUID()};else if(JSON.stringify({...assignAttempt,operationId:undefined})!==JSON.stringify(payload))throw Error('Výsledek předchozího uložení není jistý. Obnovte katalog.');
    await body(db,'/assign',assignAttempt);if(!valid(who,root))return;await refresh();toast('Kód přiřazen.');await codes(item.id);
   }catch(err){if(valid(who,root)){message.textContent=err.message;if(err.status&&err.status<500&&err.status!==409)assignAttempt=null;}}finally{busy=false;if(b.isConnected)b.disabled=false;}
  });
  root.querySelectorAll('[data-code-remove]').forEach(button=>button.onclick=async()=>{
   if(!valid(who,root)||!allowed()||busy)return;const code=list[Number(button.dataset.codeRemove)];if(!code||!confirm('Odebrat přiřazený kód?'))return;
   if(!removeAttempts.has(code.key||code.value))removeAttempts.set(code.key||code.value,crypto.randomUUID());busy=true;button.disabled=true;
   try{await body(db,'/remove',{operationId:removeAttempts.get(code.key||code.value),itemId:item.id,itemVersion:itemVersion(item),type:code.type,value:code.value});if(!valid(who,root))return;await refresh();toast('Kód odebrán.');await codes(item.id);}catch(e){if(valid(who,root))message.textContent=e.message;}finally{busy=false;if(button.isConnected)button.disabled=false;}
  });
 }
 async function proposals(){
  if(!allowed())return;const who=scope(),data=await read();if(who!==scope()||!allowed())return;
  const pending=(data.proposals||[]).filter(p=>['pending','open'].includes(p.status));
  showModal('Neznámé kódy k vyřešení','<section data-material-dialog data-code-proposals><p>Trvalé přiřazení provádí správce. Z návrhu nevzniká nový materiál.</p>'+ (pending.length?pending.map((p,i)=>'<article class="note-box" data-proposal="'+i+'"><strong data-no-i18n>'+esc(p.value)+'</strong><p>'+esc(MATERIAL_CODE_FORMATS[p.type]||p.type)+'</p><label class="field">Přiřadit existujícímu materiálu<select data-proposal-item><option value="">Vyberte materiál</option>'+data.items.map(item=>'<option value="'+esc(item.id)+'" '+(p.proposedItemId===item.id?'selected':'')+' data-no-i18n>'+esc(item.name)+'</option>').join('')+'</select></label><label class="field">Poznámka<textarea data-proposal-note maxlength="500"></textarea></label><div class="actions"><button class="btn primary" type="button" data-proposal-decision="assign">Schválit přiřazení</button><button class="btn" type="button" data-proposal-decision="dismiss">Zamítnout návrh</button></div><p role="alert"></p></article>').join(''):'<p>Žádné čekající návrhy přiřazení.</p>')+'</section>');
  const root=modal.querySelector('[data-code-proposals]');
  for(const article of root.querySelectorAll('[data-proposal]')){const proposal=pending[Number(article.dataset.proposal)],attempts=new Map();let busy=false;for(const b of article.querySelectorAll('[data-proposal-decision]'))b.onclick=async()=>{
   if(busy||!allowed()||!valid(who,root))return;const decision=b.dataset.proposalDecision,item=data.items.find(i=>i.id===article.querySelector('[data-proposal-item]').value),message=article.querySelector('[role=alert]');if(decision==='assign'&&!item){message.textContent='Vyberte materiál.';return;}if(!confirm(decision==='assign'?'Potvrdit trvalé přiřazení k existujícímu materiálu?':'Zamítnout tento návrh?'))return;
   const payload={decision,version:proposal.version,note:article.querySelector('[data-proposal-note]').value.trim(),...(item&&decision==='assign'?{itemId:item.id,itemVersion:itemVersion(item)}:{})},key=JSON.stringify(payload);if(!attempts.has(key))attempts.set(key,crypto.randomUUID());busy=true;b.disabled=true;
   try{await body(db,'/proposals/'+encodeURIComponent(proposal.id)+'/resolve',{...payload,operationId:attempts.get(key)});if(!valid(who,root))return;await refresh();toast('Návrh vyřešen.');await proposals();}catch(e){if(valid(who,root))message.textContent=e.message;}finally{busy=false;if(b.isConnected)b.disabled=false;}
  };}
 }
 function scanCatalog(){
  const who=scope();showModal('Skenovat kód materiálu','<section data-material-dialog data-catalog-scanner><div data-catalog-scanner-host></div><div data-catalog-scan-result></div></section>');
  const root=modal.querySelector('[data-catalog-scanner]'),host=root.querySelector('[data-catalog-scanner-host]'),result=root.querySelector('[data-catalog-scan-result]');
  bindScanner(host,async({value,format})=>{result.innerHTML='<p role="status">Hledám naskenovaný kód…</p>';try{
   const found=await lookupMaterialCode({db,catalog:getCatalog(),raw:value,format});if(!valid(who,root))return;
   if(found.status==='found'&&found.target.kind==='material'){const item=found.target.item;result.innerHTML='<p data-no-i18n>'+esc(item.name)+'</p><button class="btn primary" type="button" data-catalog-scan-open>Otevřít materiál</button>';result.querySelector('[data-catalog-scan-open]').onclick=()=>{closeScanner();onOpen(item.id);};}
   else{const code=found.code||{value,type:format},rows=(getCatalog()?.items||[]).filter(i=>i.active);result.innerHTML='<p>'+ (found.status==='ambiguous'?'Kód odpovídá více položkám':'Neznámý kód')+'</p><p data-no-i18n>'+esc(code.value)+'</p><label class="field">Najít materiál v katalogu<input data-catalog-scan-search type="search"></label><label class="field">Existující materiál<select data-catalog-scan-choice></select></label><div class="actions">'+(allowed()?'<button class="btn" type="button" data-catalog-scan-assign>Přiřadit kód</button>':writer(getSession())&&navigator.onLine?'<button class="btn" type="button" data-catalog-scan-propose>Navrhnout přiřazení kódu</button>':'')+'<button class="btn" type="button" data-catalog-scan-next>Další kód</button></div><p role="status" data-catalog-scan-message></p>';const search=result.querySelector('[data-catalog-scan-search]'),choice=result.querySelector('[data-catalog-scan-choice]'),msg=result.querySelector('[data-catalog-scan-message]'),op=crypto.randomUUID();const fill=()=>{const q=search.value.toLocaleLowerCase('cs-CZ');choice.innerHTML='<option value="">Vyberte materiál</option>'+rows.filter(i=>(i.name+' '+i.sku).toLocaleLowerCase('cs-CZ').includes(q)).slice(0,100).map(i=>'<option value="'+esc(i.id)+'" data-no-i18n>'+esc(i.name)+'</option>').join('');};search.oninput=fill;fill();result.querySelector('[data-catalog-scan-next]').onclick=()=>scanner?.resume?.();result.querySelector('[data-catalog-scan-assign]')?.addEventListener('click',()=>{if(!choice.value){msg.textContent='Vyberte materiál.';return;}closeScanner();codes(choice.value,code).catch(e=>toast(e.message,true));});result.querySelector('[data-catalog-scan-propose]')?.addEventListener('click',async e=>{const b=e.currentTarget;if(!choice.value){msg.textContent='Vyberte materiál.';return;}b.disabled=true;try{await body(db,'/proposals',{operationId:op,type:code.type||'other',value:code.value,proposedItemId:choice.value});if(valid(who,root))msg.textContent='Návrh byl uložen pro správce. Katalog se nezměnil.';}catch(e){if(valid(who,root))msg.textContent=e.message;}finally{if(b.isConnected)b.disabled=false;}});}
  }catch(e){if(valid(who,root))result.textContent=e.message;}},true);
 }
 return {codes,proposals,scanCatalog,clear:closeScanner};
}
