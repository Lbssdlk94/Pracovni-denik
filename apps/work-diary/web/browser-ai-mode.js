// Optional accessible browser presentation. No API, additional data access,
// automated submission, or changes to user/server permissions.
const priorities=['jobs','materials','stock','attendance','customers','overview','home','inquiries','forms','subscriptions','pricing','defects','vehicles','team','office','settings'];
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
export function createBrowserAiMode({root,getSession,getPage,navigationItems,esc,openWorkspace,leaveWorkspace,modules,onModuleMounted=()=>{},canLeaveWorkspace=()=>true}){
 let panel=null,shell=null,observer=null,frame=0,scope='',status=null;const volatile=new Map();
 const eligible=()=>!!getSession()?.permissions?.manage&&['owner','administrator','admin'].includes(getSession()?.user?.role)&&!getSession()?.rolePreview?.active;
 const enabled=()=>{if(!eligible())return false;const key=preferenceKey(getSession());if(!key)return false;try{return localStorage.getItem(key)==='true';}catch{return volatile.get(key)===true;}};
 function setMode(value){if(!eligible())return;const key=preferenceKey(getSession());if(!key)return;if(!value&&getPage()==='ai'&&!canLeaveWorkspace())return;volatile.set(key,value);try{localStorage.setItem(key,String(value));}catch{}if(!value){status=null;if(getPage()==='ai'){leaveWorkspace();return;}}else if(getPage()!=='ai'){openWorkspace();return;}mount();}
 function settingsMarkup(){if(!eligible())return '';return '<section class="storage-card"><h2>AI režim</h2><p>Zjednodušené ovládání webu pro externí AI v přihlášeném prohlížeči. Oprávnění ani data se nemění.</p><label class="browser-ai-setting"><input type="checkbox" data-browser-ai-toggle '+(enabled()?'checked':'')+'> Zapnout AI režim</label><p class="mini-empty">Platí jen pro tento účet a prohlížeč. Vypnout jej lze kdykoli.</p></section>';}
 const allowed=()=>new Map(navigationItems().map(item=>[item[0],item[2]]));
 const workspace=()=>getPage()==='ai';
 const supported=id=>!!modules[id]&&allowed().has(id);
 function pick(selector,section){const base=workspace()?shell?.querySelector('[data-ai-section="'+section+'"]'):shell;return [...(base?.querySelectorAll(selector)||[])].find(n=>!n.closest('[data-browser-ai-panel]')&&visible(n));}
 function resolve(action,section){if(!action)return null;if(action[2]!=='view')return pick(action[3],section);const picker=pick('#jobs select.map-desktop-view',section);return picker&&[...picker.options].some(o=>o.value===action[3]&&!o.disabled)?picker:pick('#jobs [data-jobs-view="'+action[3]+'"]',section);}
 function refresh(){if(!panel?.isConnected||!enabled())return;for(const button of shell.querySelectorAll('[data-browser-ai-action]')){const section=button.dataset.aiModule||getPage(),item=actions[section]?.find(x=>x[0]===button.dataset.browserAiAction),available=!!resolve(item,section);if(button.hidden===available)button.hidden=!available;}}
 function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;refresh();});}
 function dispose(){observer?.disconnect();observer=null;if(frame)cancelAnimationFrame(frame);frame=0;panel?.remove();panel=null;shell?.removeAttribute('data-browser-ai-mode');shell=null;}
 function moduleActions(id){return '<div class="browser-ai-actions" role="group" aria-label="Rychlé akce">'+(actions[id]||[]).map(([action,label])=>'<button type="button" class="btn small" data-ai-module="'+id+'" data-browser-ai-action="'+action+'" hidden>'+esc(label)+'</button>').join('')+'</div>';}
 function workspaceMarkup(){if(!eligible())return '';const permit=allowed(),opened=scope===scopeKey(getSession())?new Set([...root.querySelectorAll('[data-ai-section][open]')].map(x=>x.dataset.aiSection)):new Set();return '<section id="ai-workspace" aria-label="Pracoviště AI"><h1>Pracoviště AI</h1><p>Otevřete potřebné sekce. Vše zůstává na jedné stránce.</p><div class="browser-ai-actions"><button type="button" class="btn small" data-ai-expand-all>Rozbalit vše</button><button type="button" class="btn small" data-ai-collapse-all>Sbalit vše</button></div>'+priorities.filter(id=>permit.has(id)&&modules[id]).map(id=>'<details class="browser-ai-section" data-ai-section="'+id+'" '+(opened.has(id)?'open':'')+'><summary>'+esc(permit.get(id))+'</summary><div data-ai-body>'+moduleActions(id)+'<div data-ai-module-host></div></div></details>').join('')+'</section>';}
 function openSection(id){if(!workspace()||!enabled()||!allowed().has(id))return;const section=shell?.querySelector('[data-ai-section="'+id+'"]');if(!section)return;section.open=true;mountSection(section);section.scrollIntoView({block:'start'});}
 function mountSection(section){const id=section.dataset.aiSection,host=section.querySelector('[data-ai-module-host]');if(!section.open||!host||host.dataset.mounted||!enabled()||!workspace()||!supported(id))return;host.dataset.mounted='true';const who=scopeKey(getSession()),finish=()=>{if(!host.isConnected||who!==scopeKey(getSession())||!enabled()||!workspace()||!supported(id))return;host.innerHTML=modules[id].markup();onModuleMounted(host);modules[id].bind?.(host);schedule();};try{const ready=modules[id].prepare?.();if(ready?.then){host.textContent='Načítám…';ready.then(finish).catch(error=>{if(host.isConnected){host.textContent=String(error.message||error);delete host.dataset.mounted;}});}else finish();}catch(error){host.textContent=String(error.message||error);delete host.dataset.mounted;}}
 function bindWorkspace(){for(const section of shell.querySelectorAll('[data-ai-section]')){section.addEventListener('toggle',()=>{if(section.isConnected&&section.open)mountSection(section);schedule();});if(section.open)mountSection(section);}}
 function mount(){const newScope=scopeKey(getSession());if(scope!==newScope)status=null;scope=newScope;dispose();const checkbox=root.querySelector('[data-browser-ai-toggle]');if(checkbox)checkbox.checked=enabled();shell=root.querySelector('.shell');if(!shell||!enabled())return;const bar=shell.querySelector('.main>.topbar');if(!bar)return;
  shell.dataset.browserAiMode='true';const permit=allowed(),page=getPage(),links=priorities.filter(id=>permit.has(id));
  const nav=workspace()?links.filter(supported).map(id=>'<button type="button" class="btn small" data-ai-jump="'+id+'">'+esc(permit.get(id))+'</button>').join(''):'<button type="button" class="btn small" data-ai-workspace>Pracoviště AI</button>'+links.map(id=>'<button type="button" class="btn small" data-page="'+id+'" '+(id===page?'aria-current="page"':'')+'>'+esc(permit.get(id))+'</button>').join('');
  panel=document.createElement('section');panel.dataset.browserAiPanel='';panel.className='browser-ai-panel';panel.setAttribute('aria-label','AI režim');
  panel.innerHTML='<div class="browser-ai-heading"><strong>AI režim</strong><span class="browser-ai-current">'+esc(workspace()?'Pracoviště AI':permit.get(page)||'Pracovní prostor')+'</span><button type="button" class="btn small" data-browser-ai-exit>Vypnout AI režim</button></div><nav class="browser-ai-nav" aria-label="Rychlé přechody">'+nav+'</nav>'+(workspace()?'':moduleActions(page))+'<div class="browser-ai-result"><strong>Poslední zpráva:</strong> <span data-browser-ai-result role="status" aria-live="polite"></span></div>';
  bar.after(panel);paintStatus();observer=new MutationObserver(schedule);observer.observe(shell,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled','open','aria-expanded','aria-disabled','class']});if(workspace())bindWorkspace();refresh();schedule();
 }
 function paintStatus(){const node=panel?.querySelector('[data-browser-ai-result]');if(!node)return;node.textContent=status?.text||'—';node.classList.toggle('error',!!status?.error);}
 function note(message,error=false){if(!enabled()||!panel?.isConnected||scope!==scopeKey(getSession()))return;status={text:String(message),error};paintStatus();}
 function clear(){status=null;scope='';dispose();}
 root.addEventListener('change',e=>{if(e.target.matches('[data-browser-ai-toggle]'))setMode(e.target.checked);});
 root.addEventListener('click',e=>{
  if(e.target.closest('[data-browser-ai-exit]')){setMode(false);return;}
  if(e.target.closest('[data-ai-workspace]')&&enabled()){openWorkspace();return;}
  if(workspace()&&enabled()&&(e.target.closest('[data-ai-expand-all]')||e.target.closest('[data-ai-collapse-all]'))){const open=!!e.target.closest('[data-ai-expand-all]');for(const section of shell.querySelectorAll('[data-ai-section]')){section.open=open;if(open)mountSection(section);}schedule();return;}
  const jump=e.target.closest('[data-ai-jump]');if(jump){openSection(jump.dataset.aiJump);return;}
  const button=e.target.closest('[data-browser-ai-action]');if(!button||!enabled()||!shell?.contains(button))return;const section=button.dataset.aiModule||getPage(),item=actions[section]?.find(x=>x[0]===button.dataset.browserAiAction),target=resolve(item,section);if(!target)return;
  if(item[2]==='focus'){target.scrollIntoView({block:'nearest'});target.focus();}else if(item[2]==='view'&&target.tagName==='SELECT'){target.value=item[3];target.dispatchEvent(new Event('change',{bubbles:true}));}else if(item[2]==='open'){if(!target.closest('details')?.open)target.click();}else if(item[2]==='open-button'){if(target.getAttribute('aria-expanded')!=='true')target.click();}else target.click();
 });
 return {mount,enabled,settingsMarkup,note,clear,workspaceMarkup,openSection,supported};
}
