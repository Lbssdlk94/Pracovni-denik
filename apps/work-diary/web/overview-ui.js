import {createFieldShiftUI} from './field-shift-ui.js?v=attendance-gps-v2';
import {dashboardMarkup,dashboardScope} from './overview-dashboard.js?v=desktop-layout-v0921';
import {interfaceIcon as closeInterfaceIcon} from './interface-icons.js?v=close-controls-v57';
import {workspaceFilterMarkup} from './workspace-ui.js?v=company-reports-v41';
import {ownCloseoutPending} from './job-travel.js?v=editable-forms-v28';
import {jobNavigationLink} from './map-links.js?v=workspace-roles-v1';
import {inquiryAlertMarkup} from './inquiry-alert.js?v=contacts-v081';
import {interfaceIcon as icon} from './interface-icons.js?v=close-controls-v57';
import {navigationIcon} from './navigation-icons.js?v=workspace-controls-v1';
import {pragueToday,jobDayLabel,jobTimeLabel,scheduledJobTitle} from './job-schedule.js?v=audit-v0917';
import {shortJobAddress} from './job-mobile-model.js?v=technician-v26';
import {compareWorkJobs} from './job-workflow-model.js?v=audit-v0917';


export function overviewVisitMarkup(job,esc,today=pragueToday(),{mobile=false}={}){
 const percent=Number.isInteger(job.completionPercent)&&job.completionPercent>=0&&job.completionPercent<=100?job.completionPercent:null;
 const completion=mobile?`<span class="overview-visit-progress"><span class="overview-progress-label"><span>Odhad dokončení</span><strong>${percent===null?'Nezadán':percent+' %'}</strong></span>${percent===null?'':`<span class="overview-progress-track" role="progressbar" aria-label="Odhad dokončení zakázky" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></span>`}</span>`:'';
 return `<button type="button" class="overview-visit" data-overview-job="${esc(job.id)}"><span class="overview-visit-time">${esc(job.plannedStart||job.startTime||'—')}</span><span class="overview-visit-line"></span><span class="overview-visit-content"><strong>${esc(job.customerName||job.customerContact?.name||job.title)}</strong><span>${esc([job.gardenName,shortJobAddress(job.address||'')].filter(Boolean).join(' · '))}</span><small>${esc(scheduledJobTitle(job))}${job.dueDate&&job.dueDate!==today?' · '+esc(jobDayLabel(job.dueDate)):''}</small>${completion}</span>${icon('chevron')}</button>`;
}

export function overviewVisits(jobs){return jobs.filter(j=>!['done','incomplete'].includes(j.status)).slice().sort(compareWorkJobs);}
export function createOverviewUI({db,esc,getSession,enabled,getGardenCount,onToday,onCalendar=onToday,onAttendancePaint=()=>{},onProtocols,onJob,onAdvance,onDepart,onAssistant,onPhoto,onInquiry,onInquiries,onObligation,onAttention,onQuickAction,toast}){
 const expandedDashboardLists=new Set();
 let rows=null,nearest=null,partial=false,error='',loading=false,epoch=0,actor='',flight=null,field=null,fieldError='',fieldMode=getSession()?.permissions?.manage?'company':'personal',obligationFilter='all',obligationError='',obligationLoading=false,tiles=null,tileFlight=null,inquiryFlight=null,obligationSerial=0,fieldSerial=0;
 const key=()=>getSession()?.user.id+'|'+getSession()?.user.role;
 const scope=()=>dashboardScope(getSession());
 const online=()=>navigator.onLine;
 const mobileField=()=>typeof matchMedia==='function'&&matchMedia('(max-width:760px)').matches;
 let wasMobile=mobileField(),crewPreview=false;
 const crewUI=createFieldShiftUI({db,esc,getSession,scope,toast,onQuick:onQuickAction,onJob});
 const crewAvailable=()=>mobileField()&&enabled('attendance')&&enabled('jobs')&&enabled('jobTravel');
 const crewVisible=()=>crewAvailable()&&(['worker','reader'].includes(getSession()?.user?.role)||getSession()?.permissions?.manage&&crewPreview);
 window.addEventListener('resize',()=>{const next=mobileField();if(next===wasMobile)return;wasMobile=next;if(document.querySelector('#overview'))paint();});
 function clear(){crewUI.clear();crewPreview=false;expandedDashboardLists.clear();editingTiles=false;epoch++;rows=null;nearest=null;partial=false;error='';loading=false;actor='';flight=null;field=null;fieldError='';fieldMode=getSession()?.permissions?.manage?'company':'personal';obligationFilter='all';obligationError='';obligationLoading=false;tiles=null;tileFlight=null;inquiryFlight=null;}
 function tile(title,sub,art,attrs,first=false){return `<button type="button" class="overview-link ${first?'overview-link-first':''}" ${attrs}><span class="overview-tile-icon">${art}</span><span><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>${icon('chevron')}</button>`;}
 let editingTiles=false;
 let tileDefaults=[];const tileNames={"today":"Dnešní návštěvy","jobs":"Zakázky","attendance":"Docházka","customers":"Zákazníci"};
 const tileKey=()=> 'diary-overview-tiles-v1:'+key();
 function tilePrefs(){try{const p=JSON.parse(localStorage.getItem(tileKey())||'null');const order=[...new Set((Array.isArray(p?.order)?p.order:[]).filter(k=>tileDefaults.includes(k)))];return {order:[...order,...tileDefaults.filter(k=>!order.includes(k))],hidden:(Array.isArray(p?.hidden)?p.hidden:[]).filter(k=>tileDefaults.includes(k))};}catch{return {order:[...tileDefaults],hidden:[]};}}
 const sliderIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h7m4 0h5M4 12h3m4 0h9M4 18h11m4 0h1"/><circle cx="13" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>';
 function tileSettingsMarkup(){const p=tilePrefs();return '<section id="overview-tile-editor" class="overview-tile-editor" aria-label="Nastavení dlaždic"><div class="overview-tile-editor-head"><div><strong>Rozložení dlaždic</strong><small>Vyberte viditelnost a pořadí.</small></div><button type="button" class="pd-icon-button overview-tile-settings-button" data-overview-tile-close aria-label="Zavřít nastavení">'+closeInterfaceIcon('close')+'</button></div>'+p.order.map((k,i)=>'<div class="overview-tile-editor-row"><label><input type="checkbox" data-overview-tile-visible="'+esc(k)+'" '+(!p.hidden.includes(k)?'checked':'')+'> <span>'+esc(tileNames[k]||names[k]||k)+'</span></label><div class="overview-tile-moves"><button type="button" data-overview-tile-move="'+esc(k)+'" data-direction="-1" '+(i===0?'disabled':'')+' aria-label="Posunout nahoru">↑</button><button type="button" data-overview-tile-move="'+esc(k)+'" data-direction="1" '+(i===p.order.length-1?'disabled':'')+' aria-label="Posunout dolů">↓</button></div></div>').join('')+'<div class="overview-tile-editor-footer"><button type="button" class="btn small" data-overview-tile-reset>Výchozí rozložení</button><button type="button" class="btn small primary" data-overview-tile-close>Hotovo</button></div></section>';}
 function saveTiles(p){try{localStorage.setItem(tileKey(),JSON.stringify(p));}catch{toast('Nastavení nelze uložit.',true);return;}paint();}
 let names={};
 function quickTiles(count){
  const manager=!!getSession()?.permissions?.manage&&['owner','administrator','admin'].includes(getSession()?.user.role);
  const defs={
   today:['jobs','Dnešní návštěvy',count,navigationIcon('today'),'data-overview-today'],
   jobs:['jobs','Zakázky','Přehled a plánování práce',navigationIcon('jobs'),'data-page="jobs"'],
   attendance:['attendance','Docházka',manager?'Přítomnost týmu a žádosti o volno':'Pracovní doba',icon('clock'),'data-page="attendance"'],
   calendar:['jobs','Kalendář','Plán návštěv a termínů',navigationIcon('calendar'),'data-overview-calendar'],
   customers:['customers','Zákazníci','Kontakty a jejich zahrady',navigationIcon('customers'),'data-page="customers"'],
   materials:['materials','Materiál','Přehled materiálu',navigationIcon('materials'),'data-page="materials"'],
   gardens:['gardens','Zahrady','Přehled zahrad',navigationIcon('home'),'data-page="home"'],
   vehicles:['vehicles','Vozidla','Přehled vozidel',navigationIcon('vehicles'),'data-page="vehicles"'],
   defects:['defects','Závady','Přehled závad',navigationIcon('defects'),'data-page="defects"'],
   protocols:['jobs','Servisní protokoly','Servisní historie',navigationIcon('protocols'),'data-overview-protocols'],
   subscriptions:['subscriptions','Předplatné','Přehled předplatného',navigationIcon('subscriptions'),'data-page="subscriptions"']
  };
  const defaults=['today','jobs','attendance',manager&&enabled('customers')?'customers':'calendar'];
  const selected=getSession()?.user.role==='worker'&&Array.isArray(tiles)?tiles:defaults;
  tileDefaults=selected.filter(k=>Object.hasOwn(defs,k)&&enabled(defs[k][0])&&(k!=='customers'||manager)&&(k!=='calendar'||enabled('jobCalendar'))) .slice(0,4);
  names=Object.fromEntries(tileDefaults.map(k=>[k,defs[k][1]]));
  const prefs=tilePrefs();
  return prefs.order.filter(k=>!prefs.hidden.includes(k)).map((k,i)=>{const [,title,sub,art,attrs]=defs[k];return tile(title,sub,art,attrs,i===0);}).join('');
 }
 async function refreshTiles(){
  if(getSession()?.user.role!=='worker'||!online()||tileFlight)return;
  const who=key(),ticket=epoch;
  const task=(async()=>{try{const result=await db.request('/api/dashboard-tiles');if(ticket!==epoch||who!==key())return;tiles=Array.isArray(result.tiles)?result.tiles:null;paint();}catch{}})();
  tileFlight=task;try{await task;}finally{if(tileFlight===task)tileFlight=null;}
 }
 function markup(){
  if(actor&&actor!==scope())clear();
  const personalManager=!!getSession()?.permissions?.manage&&fieldMode==='personal';const shown=field?.todayJobs||(personalManager?[]:rows)||[];const active=overviewVisits(shown),done=shown.filter(j=>j.status==='done').length,today=pragueToday(),next=field?field.nextJob:personalManager?null:active[0]||nearest;
  const navigation=next?jobNavigationLink(next):null;
  const canDepart=next&&!!field&&(!getSession()?.permissions?.manage||fieldMode==='personal')&&!ownCloseoutPending(next)&&['planned','on_way'].includes(next.status)&&online()&&enabled('jobTravel')&&getSession()?.permissions?.write&&next.serviceApproval==='confirmed'&&typeof onDepart==='function';
  const count=rows||field?`${active.length}${partial?'+':''} ${active.length>=1&&active.length<=4?'aktivní':'aktivních'} · ${done}${partial?'+':''} ${done===1?'dokončená':done>=2&&done<=4?'dokončené':'dokončených'}`:'Dnešní plán podle času';
  const showCrew=crewVisible(),companyMode=!!getSession()?.permissions?.manage&&fieldMode==='company',dashboardOptions={data:field,mode:fieldMode,manage:!!getSession()?.permissions?.manage,enabled,esc,error:fieldError,online:online(),filter:obligationFilter,expanded:expandedDashboardLists,obligationError,obligationLoading,canWrite:!!getSession()?.permissions?.write,loading},dashboard=companyMode?dashboardMarkup(dashboardOptions):'',modeDashboard=companyMode?'':dashboardMarkup({...dashboardOptions,segment:'mode'}),primaryDashboard=companyMode?'':dashboardMarkup({...dashboardOptions,segment:'primary'}),secondaryDashboard=companyMode&&!showCrew?'':dashboardMarkup({...dashboardOptions,data:field&&showCrew?{...field,todayJobs:null}:field,segment:'secondary'});
  return `<section id="overview" aria-label="Pracovní přehled"><div class="overview-brand"><div class="overview-brand-title"><div class="overview-title-row"><h1>Dnes</h1>${workspaceFilterMarkup(getSession(),esc)}</div><p>${icon('calendar')} ${esc(jobDayLabel(today))}</p></div><svg class="overview-sprinkler" viewBox="0 0 180 85" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 6"><path d="M90 59Q48 0 5 35M90 59Q62 12 35 14M90 59Q132 0 175 35M90 59Q118 12 145 14"/></g><g fill="currentColor"><rect x="85" y="58" width="10" height="24" rx="3"/><rect x="78" y="53" width="24" height="8" rx="3"/></g></svg></div><section class="inquiry-alert" data-overview-inquiries aria-label="Nové poptávky" aria-live="polite" hidden></section>${crewAvailable()&&getSession()?.permissions?.manage?'<button class="btn" type="button" data-crew-preview>'+(showCrew?'Současný přehled':'Moje směna')+'</button>':''}${showCrew?'<section class="overview-dashboard-card field-shift-card" data-field-shift aria-label="Moje směna"></section>':companyMode?dashboard:modeDashboard}${!showCrew&&enabled('attendance')?'<div id="overview-attendance-slot"></div>':''}${showCrew?'':primaryDashboard}<div class="overview-quick-heading"><h2>Rychlé akce</h2><button type="button" class="overview-tile-settings-button" data-overview-tile-settings aria-label="Upravit dlaždice" title="Upravit dlaždice" aria-expanded="${editingTiles}" aria-controls="overview-tile-editor">${sliderIcon}</button></div><div class="overview-links">${quickTiles(count)}</div>${editingTiles?tileSettingsMarkup():''}${!showCrew&&enabled('jobs')?`<div class="overview-next-heading"><h2>${mobileField()?'Nejbližší návštěva':active.length?'Další návštěva':'Nejbližší návštěva'}</h2><button type="button" class="text-link" data-overview-today>Zobrazit vše</button></div><div id="overview-visits" aria-live="polite">${!online()&&!rows?'<p class="mini-empty">Jste offline. Zahrady a uložené pracovní zápisy zůstávají dostupné; aktuální plán návštěv načtete po připojení.</p>':(error&&!field)?'<p class="mini-empty" role="alert">'+esc(error)+'</p><button type="button" class="btn small" data-overview-retry>Zkusit znovu</button>':loading&&!rows?'<p class="mini-empty" role="status">Načítám dnešní návštěvy…</p>':next?`${overviewVisitMarkup(next,esc,today,{mobile:mobileField()})}<div class="overview-visit-actions">${canDepart?`<button type="button" class="btn primary" data-overview-depart="${esc(next.id)}">${icon('sprinter')}${next.status==='on_way'?'Upravit příjezd':'Vyrazit na zakázku'}</button>`:''}${navigation?`<a class="btn soft" href="${esc(navigation)}" target="_blank" rel="noopener noreferrer">${icon('navigate')}Navigace</a>`:''}</div>${!active.length&&rows?'<p class="mini-empty">Na dnešek nemáte další aktivní návštěvu.</p>':''}`:rows?'<p class="mini-empty">Na dnešek ani další dny zatím není naplánovaná aktivní návštěva.</p>':''}</div>`:''}<div class="overview-more-links">${enabled('gardens')?tile(getSession()?.license?.labels?.sites||'Zahrady',`${getGardenCount()} uložených míst`,navigationIcon('home'),'data-page="home"'):''}${enabled('vehicles')?tile('Vozidla','Vybrané auto a tankování',navigationIcon('vehicles'),'data-page="vehicles"'):''}</div>${secondaryDashboard}</section>`;
 }
 function paint(){const root=document.querySelector('#overview');if(!root)return;const hint=root.querySelector('[data-overview-inquiries]'),reuse=hint&&hint.dataset.scope===scope()&&online()&&getSession()?.permissions?.manage;const holder=document.createElement('div');holder.innerHTML=markup();if(reuse)holder.querySelector('[data-overview-inquiries]')?.replaceWith(hint);const next=holder.firstElementChild;root.replaceChildren(...next.childNodes);bind(false);onAttendancePaint();}
 async function refresh(){
  if(flight&&actor===scope())return flight;if(actor&&actor!==scope())clear();if(!actor)fieldMode=getSession()?.permissions?.manage?'company':'personal';
  actor=scope();const who=actor,ticket=epoch,day=pragueToday();loading=true;error='';paint();void loadInquiryHint();
  const fieldTask=loadField(who,ticket).then(()=>{if(ticket===epoch&&who===scope())paint();});
  const task=(async()=>{try{
   if(!enabled('jobs')){rows=null;nearest=null;return;}
   const params=new URLSearchParams({state:'all',order:'schedule',month:day.slice(0,7),day});const all=[];let cursor=null;
   do{if(cursor)params.set('cursor',cursor);const result=await db.request('/api/jobs?'+params,{jobCacheRefresh:true});if(ticket!==epoch||who!==scope())return;all.push(...result.jobs.filter(j=>!all.some(a=>a.id===j.id)));cursor=result.nextCursor;}while(cursor&&all.length<500);
   let next=null;if(online()&&!overviewVisits(all).length){const result=await db.request('/api/jobs?'+new URLSearchParams({state:'active',order:'schedule',after:day}));if(ticket!==epoch||who!==scope())return;next=overviewVisits(result.jobs)[0]||null;}
   if(ticket!==epoch||who!==scope())return;rows=all;partial=!!cursor;nearest=next;
  }catch(e){if(ticket!==epoch||who!==scope())return;rows=null;nearest=null;error=e.message||'Přehled se nepodařilo načíst.';}
  finally{if(ticket===epoch&&who===scope()){await fieldTask;if(ticket!==epoch||who!==scope())return;loading=false;paint();}}})();flight=task;try{await task;}finally{if(flight===task)flight=null;}
 }
 async function loadField(who,ticket){
  const serial=++fieldSerial;
  if(!online()){field=null;fieldError='';return;}
  try{const mode=fieldMode==='company'&&getSession()?.permissions?.manage?'company':'personal';const data=await db.request('/api/overview?'+new URLSearchParams({mode,discipline:getSession()?.workspace?.selectedDiscipline||'all'}));if(ticket!==epoch||who!==scope()||serial!==fieldSerial)return;const previous=field?.mode===data.mode?field.obligations:null;field={...data,obligations:previous||data.obligations};fieldError='';void loadObligations(who,ticket,mode);}
  catch(e){if(ticket!==epoch||who!==scope()||serial!==fieldSerial)return;field=null;fieldError=e.message||'Dnešní přehled se nepodařilo načíst.';}
 }
 async function loadObligations(who,ticket,mode){
  if(!online()||!(getSession()?.permissions?.manage||getSession()?.permissions?.write))return;
  const serial=++obligationSerial;obligationLoading=true;obligationError='';paint();
  try{const obligations=await db.request('/api/obligations?'+new URLSearchParams({mode,discipline:getSession()?.workspace?.selectedDiscipline||'all'}));if(ticket!==epoch||who!==scope()||serial!==obligationSerial||!field)return;field={...field,obligations};if(obligationFilter!=='all'&&!obligations.counts?.[obligationFilter])obligationFilter='all';}
  catch(e){if(ticket!==epoch||who!==scope()||serial!==obligationSerial||!field)return;obligationError=e.message||'Povinnosti se nepodařilo načíst.';}
  finally{if(ticket===epoch&&who===scope()&&serial===obligationSerial){obligationLoading=false;paint();}}
 }
 function bind(load=true){const root=document.querySelector('#overview');if(!root)return;crewUI.mount();root.querySelector('[data-crew-preview]')?.addEventListener('click',()=>{crewPreview=!crewPreview;paint();});root.querySelector('[data-overview-tile-settings]')?.addEventListener('click',()=>{editingTiles=!editingTiles;paint();document.querySelector('[data-overview-tile-settings]')?.focus({preventScroll:true});});root.querySelectorAll('[data-overview-tile-close]').forEach(b=>b.onclick=()=>{editingTiles=false;paint();document.querySelector('[data-overview-tile-settings]')?.focus({preventScroll:true});});root.querySelectorAll('[data-overview-tile-visible]').forEach(b=>b.onchange=()=>{const p=tilePrefs(),k=b.dataset.overviewTileVisible;p.hidden=p.hidden.filter(x=>x!==k);if(!b.checked)p.hidden.push(k);saveTiles(p);});root.querySelectorAll('[data-overview-tile-move]').forEach(b=>b.onclick=()=>{const p=tilePrefs(),i=p.order.indexOf(b.dataset.overviewTileMove),j=i+Number(b.dataset.direction);if(i>=0&&j>=0&&j<p.order.length){[p.order[i],p.order[j]]=[p.order[j],p.order[i]];saveTiles(p);}});root.querySelector('[data-overview-tile-reset]')?.addEventListener('click',()=>saveTiles({order:[...tileDefaults],hidden:[]}));for(const b of root.querySelectorAll('[data-overview-today]'))b.onclick=()=>onToday();root.querySelector('[data-overview-calendar]')?.addEventListener('click',onCalendar);root.querySelector('[data-overview-depart]')?.addEventListener('click',e=>onDepart(e.currentTarget.dataset.overviewDepart).catch(err=>toast(err.message,true)));root.querySelector('[data-overview-protocols]')?.addEventListener('click',onProtocols);root.querySelectorAll('[data-overview-job]').forEach(button=>button.addEventListener('click',e=>{e.preventDefault();const id=e.currentTarget.dataset.overviewJob;onJob(id,overviewVisits(rows||[]).find(job=>job.id===id)||(field?.todayJobs||[]).find(job=>job.id===id)||field?.activeJobs?.find(job=>job.id===id)||(field?.currentJob?.id===id?field.currentJob:null)||(field?.nextJob?.id===id?field.nextJob:null)||(nearest?.id===id?nearest:null)).catch(err=>toast(err.message,true));}));root.querySelectorAll('[data-overview-retry]').forEach(b=>b.addEventListener('click',refresh));root.querySelector('[data-obligations-retry]')?.addEventListener('click',()=>loadObligations(scope(),epoch,fieldMode));const run=fn=>()=>{Promise.resolve().then(fn).catch(err=>toast(err.message,true));};root.querySelectorAll('[data-field-mode]').forEach(button=>button.onclick=()=>{if(button.dataset.fieldMode===fieldMode)return;fieldMode=button.dataset.fieldMode;field=null;fieldError='';obligationFilter='all';obligationError='';obligationLoading=false;epoch++;flight=null;refresh();});root.querySelectorAll('[data-field-advance]').forEach(button=>button.onclick=run(()=>onAdvance?.(button.dataset.fieldAdvance,button.dataset.fieldFrom)));root.querySelectorAll('[data-field-depart]').forEach(button=>button.onclick=run(()=>onDepart?.(button.dataset.fieldDepart)));root.querySelectorAll('[data-field-assistant]').forEach(button=>button.onclick=run(()=>onAssistant?.(button.dataset.fieldAssistant)));root.querySelectorAll('[data-field-photo]').forEach(button=>button.onclick=run(()=>onPhoto?.(button.dataset.fieldPhoto)));root.querySelectorAll('[data-overview-quick]').forEach(button=>button.onclick=run(()=>{if(actor!==scope()||!getSession()?.permissions?.write)return;const {overviewQuick:action,jobId}=button.dataset;return onQuickAction?.({action,jobId});}));root.querySelectorAll('[data-dashboard-expand]').forEach(button=>button.onclick=()=>{const key=button.dataset.dashboardExpand;if(expandedDashboardLists.has(key))expandedDashboardLists.delete(key);else expandedDashboardLists.add(key);paint();document.querySelector('[data-dashboard-expand="'+key+'"]')?.focus({preventScroll:true});});root.querySelector('[data-obligation-filter]')?.addEventListener('change',event=>{expandedDashboardLists.delete('obligations');obligationFilter=event.target.value;paint();document.querySelector('[data-obligation-filter]')?.focus();});root.querySelectorAll('[data-overview-obligation]').forEach(button=>button.onclick=run(()=>{if(actor!==scope())return;const item=field?.obligations?.items?.find(i=>i.id===button.dataset.overviewObligation);if(item)return onObligation?.(item);}));root.querySelectorAll('[data-dashboard-attention]').forEach(button=>button.onclick=run(()=>{if(actor!==scope())return;const item=field?.attention?.find(i=>i.id===button.dataset.dashboardAttention);if(item)return onAttention?.(item);}));loadInquiryHint();if(load){refresh();refreshTiles();}}
 async function loadInquiryHint(){
  const node=document.querySelector('#overview [data-overview-inquiries]'),session=getSession(),ticket=epoch;

  const who=scope();
  if(!node)return;
  if(!session?.permissions?.manage||!['owner','administrator','admin'].includes(session?.user?.role)||!online()){node.hidden=true;node.innerHTML='';delete node.dataset.scope;return;}
  if(inquiryFlight?.who===who)return;const token={who};inquiryFlight=token;
  try{
   const data=await db.request('/api/inquiries/summary');
   if(who!==scope()||!online()||inquiryFlight!==token)return;
   const node=document.querySelector('#overview [data-overview-inquiries]');if(!node)return;node.dataset.scope=who;
   node.innerHTML=inquiryAlertMarkup(data);node.hidden=!node.innerHTML;
   node.querySelector('[data-overview-inquiry-claim]')?.addEventListener('click',async event=>{if(!getSession()?.permissions?.manage||who!==scope())return;const button=event.currentTarget;button.disabled=true;try{await db.request('/api/inquiries/'+encodeURIComponent(button.dataset.overviewInquiryClaim)+'/claim',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({version:Number(button.dataset.version)})});node.hidden=true;node.innerHTML='';toast('Poptávka převzata.');await refresh();}catch(error){toast(error.message,true);if(button.isConnected)button.disabled=false;}});
   node.querySelector('[data-overview-inquiry-list]')?.addEventListener('click',()=>{if(getSession()?.permissions?.manage&&who===scope())onInquiries?.();});
   node.querySelector('[data-overview-inquiry]')?.addEventListener('click',event=>{
    if(!getSession()?.permissions?.manage||who!==scope())return;
    const button=event.currentTarget;button.disabled=true;
    Promise.resolve().then(()=>onInquiry?.(button.dataset.overviewInquiry)).catch(error=>toast(error.message,true)).finally(()=>{if(button.isConnected)button.disabled=false;});
   });
  }catch(e){if([401,403].includes(e?.status)&&who===scope()){const active=document.querySelector('#overview [data-overview-inquiries]');if(active){active.hidden=true;active.innerHTML='';delete active.dataset.scope;}}}finally{if(inquiryFlight===token)inquiryFlight=null;}
 }
 window.addEventListener('offline',()=>{epoch++;rows=null;nearest=null;field=null;fieldError='';loading=false;flight=null;paint();if(document.querySelector('#overview'))refresh();});
 window.addEventListener('attendance-punched',async()=>{
  if(!document.querySelector('#overview')||actor!==scope())return;
  const who=actor,ticket=epoch;
  if(field){field={...field,attendance:null};paint();}
  await loadField(who,ticket);
  if(who===scope()&&ticket===epoch)paint();
 });
 window.addEventListener('job-cache-updated',()=>{if(document.querySelector('#overview'))refresh();});
 window.addEventListener('job-cache-denied',()=>{epoch++;rows=null;nearest=null;field=null;fieldError='';error='Přístup k uloženému plánu je potřeba znovu ověřit.';paint();});window.addEventListener('online',()=>{if(document.querySelector('#overview'))refresh();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible'){epoch++;rows=null;nearest=null;field=null;fieldError='';flight=null;loading=false;paint();}else if(document.querySelector('#overview'))refresh();});
 return {markup,bind,clear,refresh};
}
