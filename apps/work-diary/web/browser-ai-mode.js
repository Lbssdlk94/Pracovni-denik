// Optional accessible browser presentation. No API, additional data access,
// automated submission, or changes to user/server permissions.
const priorities=['jobs','materials','stock','attendance','customers'];
const actions={
 jobs:[
  ['job-list','Seznam zakázek','view','list'],
  ['job-search','Hledat zakázku','focus','#jobs-query'],
  ['job-new','Nová zakázka','click','#jobs-new'],
  ['job-filters','Filtry','open','#jobs-filter-panel>summary']
 ],
 materials:[
  ['material-search','Hledat materiál','focus','#material-search'],
  ['material-new','Nový materiál','click','#material-new'],
  ['material-filters','Filtry a správa katalogu','open-button','#material-filter-toggle']
 ],
 stock:[
  ['stock-balances','Zásoby','click','[data-stock-tab="balances"]'],
  ['stock-search','Hledat materiál ve skladu','focus','[data-stock-search]'],
  ['stock-warehouse','Vybrat sklad','focus','[data-stock-filter]'],
  ['stock-movements','Pohyby','click','[data-stock-tab="movements"]'],
  ['stock-inventories','Inventury','click','[data-stock-tab="inventories"]'],
  ['stock-operations','Správa skladu','open','.stock-more>summary']
 ],
 attendance:[
  ['attendance-records','Záznamy a měsíční výkazy','open','[data-attendance-panel="records"]>summary'],
  ['attendance-month','Vybrat měsíc','focus','#attendance-month'],
  ['attendance-user','Docházka kolegy','focus','#attendance-user'],
  ['attendance-new','Doplnit zapomenutou směnu','click','#attendance-new']
 ],
 customers:[
  ['customer-search','Hledat zákazníka','focus','#customers-query'],
  ['customer-new','Nový zákazník','click','#customers-new'],
  ['customer-filters','Pokročilé filtry','open-button','#directory-filter-toggle']
 ]
};
const preferenceKey=session=>session?.user?.id?'pd-browser-ai-mode-v1:'+JSON.stringify([session.installation?.id||'',session.workspace?.workspaceId||session.workspace?.id||'',session.user.id]):'';
const scopeKey=session=>JSON.stringify([preferenceKey(session),session?.user?.role,session?.workspace?.selectedDiscipline,session?.workspace?.authorizationVersion,session?.rolePreview]);
const visible=node=>!!node&&node.isConnected&&!node.closest('[hidden],[inert]')&&node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden'&&!node.disabled&&node.getAttribute('aria-disabled')!=='true';
export function createBrowserAiMode({root,getSession,getPage,navigationItems,esc}){
 let panel=null,shell=null,observer=null,frame=0,scope='',status=null;const volatile=new Map();
 const enabled=()=>{const key=preferenceKey(getSession());if(!key)return false;try{return localStorage.getItem(key)==='true';}catch{return volatile.get(key)===true;}};
 function setMode(value){const key=preferenceKey(getSession());if(!key)return;volatile.set(key,value);try{localStorage.setItem(key,String(value));}catch{}if(!value)status=null;mount();}
 function settingsMarkup(){return '<section class="storage-card"><h2>AI režim</h2><p>Zjednodušené ovládání webu pro externí AI v přihlášeném prohlížeči. Oprávnění ani data se nemění.</p><label class="browser-ai-setting"><input type="checkbox" data-browser-ai-toggle '+(enabled()?'checked':'')+'> Zapnout AI režim</label><p class="mini-empty">Platí jen pro tento účet a prohlížeč. Vypnout jej lze kdykoli.</p></section>';}
 function pick(selector){return [...(shell?.querySelectorAll(selector)||[])].find(n=>!n.closest('[data-browser-ai-panel]')&&visible(n));}
 function resolve(action){
  if(!action)return null;
  if(action[2]!=='view')return pick(action[3]);
  const picker=pick('#jobs select.map-desktop-view');return picker&&[...picker.options].some(o=>o.value===action[3]&&!o.disabled)?picker:pick('#jobs [data-jobs-view="'+action[3]+'"]');
 }
 function refresh(){
  if(!panel?.isConnected||!enabled())return;
  for(const button of panel.querySelectorAll('[data-browser-ai-action]')){
   const item=actions[getPage()]?.find(x=>x[0]===button.dataset.browserAiAction);
   const available=!!resolve(item);
   if(button.hidden===available)button.hidden=!available;
  }
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;refresh();});}
 function dispose(){observer?.disconnect();observer=null;if(frame)cancelAnimationFrame(frame);frame=0;panel?.remove();panel=null;shell?.removeAttribute('data-browser-ai-mode');shell=null;}
 function mount(){
  const oldScope=scope,newScope=scopeKey(getSession());if(oldScope!==newScope)status=null;scope=newScope;dispose();
  const checkbox=root.querySelector('[data-browser-ai-toggle]');if(checkbox)checkbox.checked=enabled();
  shell=root.querySelector('.shell');if(!shell||!enabled())return;
  const bar=shell.querySelector('.main>.topbar');if(!bar)return;
  shell.dataset.browserAiMode='true';
  const allowed=navigationItems(),byPage=new Map(allowed.map(item=>[item[0],item[2]]));
  const page=getPage(),current=byPage.get(page)||'Pracovní prostor';
  const links=[...priorities,'overview','settings'].filter(id=>byPage.has(id));
  panel=document.createElement('section');panel.dataset.browserAiPanel='';panel.className='browser-ai-panel';panel.setAttribute('aria-label','AI režim');
  panel.innerHTML='<div class="browser-ai-heading"><strong>AI režim</strong><span class="browser-ai-current">'+esc(current)+'</span><button type="button" class="btn small" data-browser-ai-exit>Vypnout AI režim</button></div><nav class="browser-ai-nav" aria-label="Rychlé přechody">'+links.map(id=>'<button type="button" class="btn small" data-page="'+id+'" '+(id===page?'aria-current="page"':'')+'>'+esc(byPage.get(id))+'</button>').join('')+'</nav><div class="browser-ai-actions" role="group" aria-label="Rychlé akce">'+(actions[page]||[]).map(([id,label])=>'<button type="button" class="btn small" data-browser-ai-action="'+id+'" hidden>'+esc(label)+'</button>').join('')+'</div><div class="browser-ai-result"><strong>Poslední zpráva:</strong> <span data-browser-ai-result role="status" aria-live="polite"></span></div>';
  bar.after(panel);paintStatus();
  observer=new MutationObserver(schedule);
  observer.observe(shell,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled','open','aria-expanded','aria-disabled','class']});
  refresh();schedule();
 }
 function paintStatus(){const node=panel?.querySelector('[data-browser-ai-result]');if(!node)return;node.textContent=status?.text||'—';node.classList.toggle('error',!!status?.error);}
 function note(message,error=false){if(!enabled()||!panel?.isConnected)return;if(scope!==scopeKey(getSession()))return;status={text:String(message),error};paintStatus();}
 function clear(){status=null;scope='';dispose();}
 root.addEventListener('change',e=>{if(e.target.matches('[data-browser-ai-toggle]'))setMode(e.target.checked);});
 root.addEventListener('click',e=>{
  if(e.target.closest('[data-browser-ai-exit]')){setMode(false);return;}
  const button=e.target.closest('[data-browser-ai-action]');if(!button||!enabled()||!panel?.contains(button))return;
  const item=actions[getPage()]?.find(x=>x[0]===button.dataset.browserAiAction),target=resolve(item);if(!target)return;
  if(item[2]==='focus'){target.scrollIntoView({block:'nearest'});target.focus();}
  else if(item[2]==='view'&&target.tagName==='SELECT'){target.value=item[3];target.dispatchEvent(new Event('change',{bubbles:true}));}
  else if(item[2]==='open'){if(!target.closest('details')?.open)target.click();}
  else if(item[2]==='open-button'){if(target.getAttribute('aria-expanded')!=='true')target.click();}
  else target.click();
 });
 return {mount,enabled,settingsMarkup,note,clear};
}
