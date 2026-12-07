import {workspaceFilterMarkup} from './workspace-ui.js?v=header-overview-v2';
import {addressNavigationLink} from './map-links.js?v=workspace-roles-v1';
import {interfaceIcon as icon} from './interface-icons.js?v=home-redesign-v1';
import {navigationIcon} from './navigation-icons.js?v=home-redesign-v1';
import {pragueToday,jobDayLabel,jobTimeLabel,scheduledJobTitle} from './job-schedule.js?v=workspace-roles-v1';
import {shortJobAddress} from './job-mobile-model.js?v=workspace-roles-v1';
import {compareWorkJobs} from './job-workflow-model.js?v=workspace-roles-v1';

export function overviewVisits(jobs){return jobs.filter(j=>!['done','incomplete'].includes(j.status)).slice().sort(compareWorkJobs);}
export function createOverviewUI({db,esc,getSession,enabled,getGardenCount,onToday,onCalendar=onToday,onProtocols,onJob,onDepart,toast,onAttendancePaint=()=>{}}){
 let rows=null,nearest=null,partial=false,error='',loading=false,epoch=0,actor='',flight=null,tiles=null,tileFlight=null,editingTiles=false;
 const key=()=>getSession()?.user.id+'|'+getSession()?.user.role;
 const online=()=>navigator.onLine;
 function clear(){editingTiles=false;epoch++;rows=null;nearest=null;partial=false;error='';loading=false;actor='';flight=null;tiles=null;tileFlight=null;}
 function tile(title,sub,art,attrs,first=false){return `<button type="button" class="overview-link ${first?'overview-link-first':''}" ${attrs}><span class="overview-tile-icon">${art}</span><span><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>${icon('chevron')}</button>`;}

 const tileKey=()=> 'diary-overview-tiles-v1:'+key();
 const sliderIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h7m4 0h5M4 12h3m4 0h9M4 18h11m4 0h1"/><circle cx="13" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>';
 function tilePrefs(keys){
  try{const p=JSON.parse(localStorage.getItem(tileKey())||'null');const order=[...new Set((Array.isArray(p?.order)?p.order:[]).filter(k=>keys.includes(k)))];return {order:[...order,...keys.filter(k=>!order.includes(k))],hidden:(Array.isArray(p?.hidden)?p.hidden:[]).filter(k=>keys.includes(k))};}
  catch{return {order:[...keys],hidden:[]};}
 }
 function saveTiles(p){try{localStorage.setItem(tileKey(),JSON.stringify(p));}catch{toast('Nastavení nelze uložit.',true);return;}paint();}
 function tileSettingsMarkup(defs,keys){const p=tilePrefs(keys);return '<section id="overview-tile-editor" class="overview-tile-editor" aria-label="Nastavení dlaždic"><div class="overview-tile-editor-head"><div><strong>Rozložení dlaždic</strong><small>Vyberte viditelnost a pořadí.</small></div><button type="button" class="overview-tile-settings-button" data-overview-tile-close aria-label="Zavřít nastavení">×</button></div>'+p.order.map((k,i)=>'<div class="overview-tile-editor-row"><label><input type="checkbox" data-overview-tile-visible="'+esc(k)+'" '+(!p.hidden.includes(k)?'checked':'')+'> <span>'+esc(defs[k][1])+'</span></label><div class="overview-tile-moves"><button type="button" data-overview-tile-move="'+esc(k)+'" data-direction="-1" '+(i===0?'disabled':'')+' aria-label="Posunout nahoru">↑</button><button type="button" data-overview-tile-move="'+esc(k)+'" data-direction="1" '+(i===p.order.length-1?'disabled':'')+' aria-label="Posunout dolů">↓</button></div></div>').join('')+'<div class="overview-tile-editor-footer"><button type="button" class="btn small" data-overview-tile-reset>Výchozí rozložení</button><button type="button" class="btn small primary" data-overview-tile-close>Hotovo</button></div></section>';}
 function quickTileDefinitions(count){
  const manager=['owner','administrator','admin'].includes(getSession()?.user.role);
  const defs={
   today:['jobs','Dnešní návštěvy',count,icon('calendar'),'data-overview-today'],
   jobs:['jobs','Zakázky','Přehled a plánování práce',navigationIcon('jobs'),'data-page="jobs"'],
   attendance:['attendance','Docházka','Pracovní doba',icon('clock'),'data-page="attendance"'],
   calendar:['jobs','Kalendář','Plán návštěv a termínů',icon('calendar'),'data-overview-calendar'],
   customers:['customers','Zákazníci','Kontakty a jejich zahrady',navigationIcon('customers'),'data-page="customers"'],
   materials:['materials','Materiál','Přehled materiálu',icon('record'),'data-page="materials"'],
   gardens:['gardens','Zahrady','Přehled zahrad',navigationIcon('home'),'data-page="home"'],
   vehicles:['vehicles','Vozidla','Přehled vozidel',navigationIcon('vehicles'),'data-page="vehicles"'],
   defects:['defects','Závady','Přehled závad',icon('record'),'data-page="defects"'],
   protocols:['jobs','Servisní protokoly','Servisní historie',icon('record'),'data-overview-protocols'],
   subscriptions:['subscriptions','Předplatné','Přehled předplatného',icon('record'),'data-page="subscriptions"']
  };
  const defaults=['today','jobs','attendance',manager&&enabled('customers')?'customers':'calendar'];
  const selected=getSession()?.user.role==='worker'&&Array.isArray(tiles)?tiles:defaults;
  const keys=[...new Set(selected.filter(k=>Object.hasOwn(defs,k)&&enabled(defs[k][0])&&(k!=='customers'||manager)&&(k!=='calendar'||enabled('jobCalendar'))))].slice(0,4);return {defs,keys};
 }
 function quickTiles(count){const {defs,keys}=quickTileDefinitions(count),p=tilePrefs(keys);return p.order.filter(k=>!p.hidden.includes(k)).map((k,i)=>{const [,title,sub,art,attrs]=defs[k];return tile(title,sub,art,attrs,i===0);}).join('');
 }
 async function refreshTiles(){
  if(getSession()?.user.role!=='worker'||!online()||tileFlight)return;
  const who=key(),ticket=epoch;
  const task=(async()=>{try{const result=await db.request('/api/dashboard-tiles');if(ticket!==epoch||who!==key())return;tiles=Array.isArray(result.tiles)?result.tiles:null;paint();}catch{}})();
  tileFlight=task;try{await task;}finally{if(tileFlight===task)tileFlight=null;}
 }
 function markup(){
  if(actor&&actor!==key())clear();
  const active=overviewVisits(rows||[]),done=(rows||[]).filter(j=>j.status==='done').length,today=pragueToday(),next=active[0]||nearest;
  const navigation=next?addressNavigationLink(next.address):null;
  const canDepart=next&&online()&&enabled('jobTravel')&&getSession()?.permissions?.write&&next.serviceApproval==='confirmed'&&typeof onDepart==='function';
  const count=rows?`${active.length}${partial?'+':''} ${active.length>=1&&active.length<=4?'aktivní':'aktivních'} · ${done}${partial?'+':''} ${done===1?'dokončená':done>=2&&done<=4?'dokončené':'dokončených'}`:'Dnešní plán podle času';
  return `<section id="overview" aria-label="Pracovní přehled"><div class="overview-brand"><div class="overview-brand-title"><div class="overview-title-row"><h1>Dnes</h1>${workspaceFilterMarkup(getSession(),esc,'Obě firmy')}</div><p>${icon('calendar')} ${esc(jobDayLabel(today))}</p></div><svg class="overview-sprinkler" viewBox="0 0 180 85" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 6"><path d="M90 59Q48 0 5 35M90 59Q62 12 35 14M90 59Q132 0 175 35M90 59Q118 12 145 14"/></g><g fill="currentColor"><rect x="85" y="58" width="10" height="24" rx="3"/><rect x="78" y="53" width="24" height="8" rx="3"/></g></svg></div>${enabled('attendance')?'<div id="overview-attendance-slot"></div>':''}<div class="overview-quick-heading"><h2>Rychlé akce</h2><button type="button" class="overview-tile-settings-button" data-overview-tile-settings aria-label="Upravit dlaždice" title="Upravit dlaždice" aria-expanded="${editingTiles}" aria-controls="overview-tile-editor">${sliderIcon}</button></div><div class="overview-links">${quickTiles(count)}</div>${editingTiles?(()=>{const {defs,keys}=quickTileDefinitions(count);return tileSettingsMarkup(defs,keys);})():''}${enabled('jobs')?`<div class="overview-next-heading"><h2>${active.length?'Další návštěva':'Nejbližší návštěva'}</h2><button type="button" class="text-link" data-overview-today>Zobrazit vše</button></div><div id="overview-visits" aria-live="polite">${!online()&&!rows?'<p class="mini-empty">Jste offline. Zahrady a uložené pracovní zápisy zůstávají dostupné; aktuální plán návštěv načtete po připojení.</p>':error?'<p class="mini-empty" role="alert">'+esc(error)+'</p><button type="button" class="btn small" data-overview-retry>Zkusit znovu</button>':loading&&!rows?'<p class="mini-empty" role="status">Načítám dnešní návštěvy…</p>':next?`<button type="button" class="overview-visit" data-overview-job="${esc(next.id)}"><span class="overview-visit-time">${esc(next.plannedStart||next.startTime||'—')}</span><span class="overview-visit-line"></span><span class="overview-visit-content"><strong>${esc(next.customerName||next.customerContact?.name||next.title)}</strong><span>${esc([next.gardenName,shortJobAddress(next.address||'')].filter(Boolean).join(' · '))}</span><small>${esc(scheduledJobTitle(next))}${next.dueDate!==today?' · '+esc(jobDayLabel(next.dueDate)):''}</small></span>${icon('chevron')}</button><div class="overview-visit-actions">${canDepart?`<button type="button" class="btn primary" data-overview-depart="${esc(next.id)}">${icon('sprinter')}${next.status==='on_way'?'Upravit příjezd':'Vyrazit na zakázku'}</button>`:''}${navigation?`<a class="btn soft" href="${esc(navigation)}" target="_blank" rel="noopener noreferrer">${icon('navigate')}Navigace</a>`:''}</div>${!active.length&&rows?'<p class="mini-empty">Na dnešek nemáte další aktivní návštěvu.</p>':''}`:rows?'<p class="mini-empty">Na dnešek ani další dny zatím není naplánovaná aktivní návštěva.</p>':''}</div>`:''}<div class="overview-more-links">${enabled('gardens')?tile(getSession()?.license?.labels?.sites||'Zahrady',`${getGardenCount()} uložených míst`,navigationIcon('home'),'data-page="home"'):''}${enabled('vehicles')?tile('Vozidla','Vybrané auto a tankování',navigationIcon('vehicles'),'data-page="vehicles"'):''}</div></section>`;
 }
 function paint(){const root=document.querySelector('#overview');if(!root)return;const holder=document.createElement('div');holder.innerHTML=markup();root.replaceWith(holder.firstElementChild);bind(false);onAttendancePaint();}
 async function refresh(){
  if(flight)return flight;if(!enabled('jobs')){rows=null;nearest=null;paint();return;}
  actor=key();const who=actor,ticket=epoch,day=pragueToday();loading=true;error='';paint();
  const task=(async()=>{try{
   const params=new URLSearchParams({state:'all',order:'schedule',month:day.slice(0,7),day});const all=[];let cursor=null;
   do{if(cursor)params.set('cursor',cursor);const result=await db.request('/api/jobs?'+params);if(ticket!==epoch||who!==key())return;all.push(...result.jobs.filter(j=>!all.some(a=>a.id===j.id)));cursor=result.nextCursor;}while(cursor&&all.length<500);
   let next=null;if(online()&&!overviewVisits(all).length){const result=await db.request('/api/jobs?'+new URLSearchParams({state:'active',order:'schedule',after:day}));if(ticket!==epoch||who!==key())return;next=overviewVisits(result.jobs)[0]||null;}
   if(ticket!==epoch||who!==key())return;rows=all;partial=!!cursor;nearest=next;
  }catch(e){if(ticket!==epoch||who!==key())return;rows=null;nearest=null;error=e.message||'Přehled se nepodařilo načíst.';}
  finally{if(ticket===epoch&&who===key()){loading=false;paint();}}})();flight=task;try{await task;}finally{if(flight===task)flight=null;}
 }
 function bind(load=true){const root=document.querySelector('#overview');if(!root)return;root.querySelector('[data-overview-tile-settings]')?.addEventListener('click',()=>{editingTiles=!editingTiles;paint();document.querySelector('[data-overview-tile-settings]')?.focus({preventScroll:true});});root.querySelectorAll('[data-overview-tile-close]').forEach(b=>b.onclick=()=>{editingTiles=false;paint();document.querySelector('[data-overview-tile-settings]')?.focus({preventScroll:true});});root.querySelectorAll('[data-overview-tile-visible]').forEach(b=>b.onchange=()=>{const {keys}=quickTileDefinitions(''),p=tilePrefs(keys),k=b.dataset.overviewTileVisible;p.hidden=p.hidden.filter(x=>x!==k);if(!b.checked)p.hidden.push(k);saveTiles(p);});root.querySelectorAll('[data-overview-tile-move]').forEach(b=>b.onclick=()=>{const {keys}=quickTileDefinitions(''),p=tilePrefs(keys),i=p.order.indexOf(b.dataset.overviewTileMove),j=i+Number(b.dataset.direction);if(i>=0&&j>=0&&j<p.order.length){[p.order[i],p.order[j]]=[p.order[j],p.order[i]];saveTiles(p);}});root.querySelector('[data-overview-tile-reset]')?.addEventListener('click',()=>saveTiles({order:quickTileDefinitions('').keys,hidden:[]}));for(const b of root.querySelectorAll('[data-overview-today]'))b.onclick=()=>onToday();root.querySelector('[data-overview-calendar]')?.addEventListener('click',onCalendar);root.querySelector('[data-overview-protocols]')?.addEventListener('click',onProtocols);root.querySelector('[data-overview-job]')?.addEventListener('click',e=>onJob(e.currentTarget.dataset.overviewJob).catch(err=>toast(err.message,true)));root.querySelector('[data-overview-depart]')?.addEventListener('click',e=>onDepart(e.currentTarget.dataset.overviewDepart).catch(err=>toast(err.message,true)));root.querySelector('[data-overview-retry]')?.addEventListener('click',refresh);if(load){refresh();refreshTiles();}}
 window.addEventListener('offline',()=>{epoch++;rows=null;nearest=null;loading=false;flight=null;paint();if(document.querySelector('#overview'))refresh();});
 window.addEventListener('job-cache-updated',()=>{if(document.querySelector('#overview'))refresh();});
 window.addEventListener('job-cache-denied',()=>{epoch++;rows=null;nearest=null;error='Přístup k uloženému plánu je potřeba znovu ověřit.';paint();});window.addEventListener('online',()=>{if(document.querySelector('#overview'))refresh();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible'){epoch++;rows=null;nearest=null;flight=null;loading=false;paint();}else if(document.querySelector('#overview')){refresh();refreshTiles();}});
 return {markup,bind,clear,refresh};
}
