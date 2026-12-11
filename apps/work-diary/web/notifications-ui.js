import {acceptJobHandoff} from './job-handoffs-ui.js?v=documents-simple-v1';
import {dialogHeaderActions} from './dialog.js?v=close-controls-v57';
import {interfaceIcon as closeInterfaceIcon} from './interface-icons.js?v=close-controls-v57';
import {getLocale} from './i18n.js?v=documents-simple-v1';
import {playFeedback} from './feedback-sound.js?v=team-upgrades-v46';
const bellSVG='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>';
export function createNotificationsUI({db,esc,getSession,isOnline,onOpenTarget,toast}){
 const panel=document.createElement('dialog');panel.id='notifications-center';panel.className='notifications-center';panel.setAttribute('aria-labelledby','notifications-title');document.body.append(panel);
 let soundSeeded=false,sounded=new Set();
 let who='',generation=0,items=[],count=0,cursor=null,flight=null,error='',settings=null,subscription=null,subscribed=false,registration=null,busy=false,observer;
 const nativePush=()=>globalThis.webkit?.messageHandlers?.workDiaryPush;
 const actor=()=>getSession()?.user.id+'|'+getSession()?.user.role;
 const allowed=()=>!!getSession()&&getSession()?.features.notifications!==false;
 const online=()=>navigator.onLine&&isOnline();
 const readOnly=()=>getSession()?.workspace?.state==='read_only'||!!getSession()?.rolePreview?.active;
 const support=()=>{
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  if(ios&&!standalone)return 'Na iPhonu otevřete aplikaci ze své plochy. Pokud ji tam nemáte, v Safari zvolte Sdílet → Přidat na plochu. Je potřeba iOS 16.4 nebo novější.';
  if(!isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))return 'Tento prohlížeč push oznámení nepodporuje. Centrum upozornění v aplikaci funguje dál.';
  if(Notification.permission==='denied')return 'Oznámení jsou v zařízení zakázaná. Povolte je v nastavení oznámení telefonu nebo prohlížeče a potom se vraťte sem.';
  return '';
 };
 function bell(){return allowed()?`<button type="button" class="notification-bell pd-icon-button" data-notifications-open aria-label="Upozornění${count?' · '+count+' nepřečtených':''}" title="Upozornění">${bellSVG}<span class="notification-badge" ${count?'':'hidden'}>${count>99?'99+':count}</span></button>`:'';}
 function badges(){document.querySelectorAll('.notification-bell').forEach(button=>{button.hidden=!allowed();button.setAttribute('aria-label','Upozornění'+(count?' · '+count+' nepřečtených':''));const badge=button.querySelector('.notification-badge');badge.hidden=!count;const label=String(count>99?'99+':count);if(badge.textContent!==label)badge.textContent=label;});if(navigator.setAppBadge&&allowed()){(count?navigator.setAppBadge(count):navigator.clearAppBadge()).catch(()=>{});}}
 function decorate(){
  for(const close of document.querySelectorAll('.leaflet-popup-close-button:not(.pd-icon-button)')){close.classList.add('pd-icon-button');close.setAttribute('aria-label','Zavřít');close.innerHTML=closeInterfaceIcon('close');}

  for(const root of document.querySelectorAll('dialog[open],#assistant-page,#mobile-more-menu')){
   const headers=root.querySelectorAll(':scope > .modal-head,:scope > header,.assistant-bar,.assistant-detail > header,.more-panel-head');
   for(const header of headers){
    const close=header.querySelector('button.pd-icon-button:not([data-notifications-open]),[data-photo-viewer-close]');
    if(close)dialogHeaderActions(header,close,root===panel?'':bell());
   }
  }
  for(const close of document.querySelectorAll('[data-side-close],[data-overview-tile-close]'))dialogHeaderActions(close.closest('header,.overview-tile-editor-head'),close,bell());
  badges();
 }
 function clear(){filter='all';categoryFilter='all';expandedGroups.clear();paginated=false;soundSeeded=false;sounded.clear();generation++;who='';items=[];count=0;cursor=null;flight=null;settings=null;subscription=null;subscribed=false;registration=null;error='';busy=false;panel.close();panel.innerHTML='';document.querySelectorAll('.dialog-header-actions [data-notifications-open],.notification-dialog-bell').forEach(e=>e.remove());badges();}
 function reconcile(){if(who!==actor()){clear();who=actor();}if(!allowed()){clear();return false;}return true;}
 const send=(path,method,value)=>db.request('/api/notifications'+path,{method,headers:{'content-type':'application/json'},...(value!==undefined?{body:JSON.stringify(value)}:{})});
 let filter='all', categoryFilter='all', paginated=false, pendingRead=0; const expandedGroups=new Set();
 const dayKey=value=>new Date(value).toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
 function category(n){
  const k=String(n.kind||'');
  if(k==='dispatch_message')return ['dispatch','Dispečink','M4 4h16v12H9l-5 4z'];
  if(k==='stock_alert')return ['stock','Sklad','M3 7 12 3l9 4v13H3zM3 7l9 5 9-5M12 12v8'];
  if(/^inquiry_/.test(k))return ['inquiry','Poptávky','M3 5h18v14H3zM3 5l9 8 9-8'];
  if(/^attendance_/.test(k))return ['travel','Docházka','M3 5h12v12H3zM15 9h4l3 4v4h-7M6 17v3m13-3v3'];
  if(k==='vehicle_deadline'||/cancel|reject|urgent|overdue/i.test(k))return ['urgent','Důležité','M12 3 2 21h20L12 3zm0 6v5m0 3v1'];
  if(/approval|request|review|report|charge/i.test(k))return ['review','Ke kontrole','M5 4h14v16H5zM8 12l3 3 5-6'];
  if(/travel|vehicle|arrival|departure|attendance/i.test(k))return ['travel','Docházka','M3 5h12v12H3zM15 9h4l3 4v4h-7M6 17v3m13-3v3'];
  if(/inquiry|lead/i.test(k))return ['inquiry','Poptávky','M3 5h18v14H3zM3 5l9 8 9-8'];
  if(/finance|payment|purchase|advance/i.test(k))return ['finance','Finance','M3 5h18v14H3zM15 10h6v5h-6z'];
  return ['job',k.startsWith('job_')?'Zakázky':'Oznámení','M3 7h18v13H3zM8 7V4h8v3M3 12h18'];
 }
 const important=n=>!!n.handoffAction||['urgent','review','stock'].includes(category(n)[0])||/request|review|reminder|urgent|overdue|missing/i.test(String(n.kind||'')+' '+String(n.title||''))||n.kind==='dispatch_message'&&/urgentní/i.test(n.title||'');
 function paintList(){if(!panel.open)return;const list=panel.querySelector('[data-notification-list]');if(!list)return;
  const visible=items.filter(n=>(filter==='all'||(filter==='new'?!n.readAt:important(n)))&&(categoryFilter==='all'||category(n)[0]===categoryFilter));
  const today=dayKey(Date.now()),yesterday=dayKey(Date.parse(today+'T12:00:00Z')-86400000);
  let previous='',html='';
  const groups=new Map();
  for(const n of visible){const key=n.kind.startsWith('job_')&&n.resourceId&&!n.handoffAction?JSON.stringify([dayKey(n.createdAt),n.resourceId]):null;if(key){if(!groups.has(key))groups.set(key,[]);groups.get(key).push(n);}}
  const rendered=new Set();
  for(const n of visible){
   const day=dayKey(n.createdAt),date=new Date(n.createdAt);
   if(day!==previous){html+='<h3 class="notification-day">'+esc(day===today?'Dnes':day===yesterday?'Včera':date.toLocaleDateString(getLocale(),{timeZone:'Europe/Prague',day:'numeric',month:'long',year:'numeric'}))+'</h3>';previous=day;}
   const key=n.kind.startsWith('job_')&&n.resourceId&&!n.handoffAction?JSON.stringify([day,n.resourceId]):null;
   const group=key?groups.get(key):null;
   if(group?.length>1){
    if(rendered.has(key))continue;rendered.add(key);
    const unread=group.filter(item=>!item.readAt).length;
    html+='<details class="notification-group" data-notification-group="'+esc(key)+'" '+(expandedGroups.has(key)?'open':'')+'><summary><span class="notification-group-title">'+esc(n.title)+'</span><span class="notification-group-count">'+group.length+' ozn. '+(unread?'· '+unread+' nových':'')+'</span></summary>'+group.map(renderRow).join('')+'</details>';
   }else html+=renderRow(n);
  }
  function renderRow(n){const [kind,label,path]=category(n),date=new Date(n.createdAt);
   return '<article class="notification-item '+(n.readAt?'':'unread')+'"><button type="button" class="notification-row" data-notification-target="'+esc(n.id)+'"><span class="notification-icon notification-icon-'+kind+'"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg></span><span class="notification-copy"><span class="notification-row-head"><strong>'+esc(n.title)+'</strong><time datetime="'+date.toISOString()+'">'+esc(date.toLocaleTimeString(getLocale(),{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit'}))+'</time></span><span class="notification-kind">'+label+'</span><span class="notification-body">'+esc(n.body)+'</span></span>'+(n.readAt?'<span class="notification-chevron" aria-hidden="true">›</span>':'<span class="notification-dot" aria-label="Nepřečtené"></span>')+'</button>'+(n.readAt||readOnly()?'':'<button type="button" class="notification-read" data-notification-read="'+esc(n.id)+'" aria-label="Označit jako přečtené" title="Označit jako přečtené">✓</button>')+(n.handoffAction&&!readOnly()?'<button type="button" class="notification-accept" data-notification-accept="'+esc(n.id)+'">✓ Převzít zakázku</button>':'')+'</article>';
  }
  list.innerHTML=error?'<p class="note-box" role="alert">'+esc(error)+'</p>':html||'<div class="notification-empty">'+bellSVG+'<h3>'+(flight?'Načítám upozornění…':filter==='all'&&categoryFilter==='all'?'Máte přehled':'Žádná odpovídající upozornění')+'</h3></div>';
  panel.querySelectorAll('[data-notification-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.notificationFilter===filter)));
  panel.querySelector('[data-notification-more]').hidden=!cursor;panel.querySelector('[data-notification-all]').disabled=!count||readOnly();panel.querySelector('[data-notification-count]').textContent=error?'Přehled není dostupný':flight&&!items.length?'Načítám…':count?count+' nepřečtených':'Všechna upozornění';
 }
 async function refresh(more=false){if(!reconcile())return;if(flight)return flight;if(more&&!cursor)return;if(more)paginated=true;else paginated=false;if(!online()){items=[];count=0;cursor=null;error='Upozornění zobrazíte s připojením k internetu.';badges();paintList();return;}const ticket=generation,user=actor();
  const task=(async()=>{try{const data=await db.request('/api/notifications'+(more&&cursor?'?before='+encodeURIComponent(cursor):''));if(ticket!==generation||user!==actor()||!allowed()||!online())return;if(!more){if(soundSeeded&&data.notifications.some(n=>/^inquiry_/.test(n.kind)&&!n.readAt&&!n.read_at&&!sounded.has(n.id)))window.dispatchEvent(new Event('work-diary-inquiries-changed'));if(soundSeeded&&data.notifications.some(n=>!n.readAt&&!n.read_at&&!sounded.has(n.id)))playFeedback('notification');for(const n of data.notifications)sounded.add(n.id);soundSeeded=true;}items=more?[...items,...data.notifications.filter(n=>!items.some(old=>old.id===n.id))]:data.notifications;count=data.unread;cursor=data.nextCursor;error='';}catch(e){if(ticket!==generation)return;items=[];count=0;cursor=null;error=e.status?e.message:'Upozornění se nepodařilo načíst. Zkontrolujte internet a zkuste Obnovit.';}finally{if(ticket===generation){badges();paintList();}}})();flight=task;try{await task;}finally{if(flight===task){flight=null;paintList();}}
 }
 function paintPush(){const box=panel.querySelector('[data-notification-push]');if(!box)return;if(nativePush()){box.innerHTML='<h3>Oznámení v iPhonu</h3><p>Zapnutí, vypnutí a zkušební zprávu nastavíte přímo v nativní aplikaci.</p><button type=button class=btn data-native-push-settings>Otevřít nastavení oznámení iPhonu</button>';box.querySelector('button').onclick=()=>nativePush().postMessage({type:'push-settings'});return;}const reason=support();box.innerHTML=`<h3>Oznámení v tomto zařízení</h3><p>${esc(reason||(!settings?'Načítám nastavení…':!settings.publicKey?'Doručování push oznámení zatím není na serveru připravené.':subscribed?'Zapnuto pro váš přihlášený účet. Oznámení mohou přijít i se zavřenou aplikací.':'Zapněte si oznámení o zakázkách, vozidlech a docházce i mimo aplikaci.'))}</p><p class="mini-empty">Na zamčené obrazovce se nezobrazují jména, adresy ani GPS. Centrum v aplikaci obsahuje jen údaje, ke kterým máte přístup.</p><div class="notification-actions">${subscribed?'<button type="button" class="btn small" data-push-disable>Vypnout v zařízení</button><button type="button" class="btn small" data-push-test>Poslat zkušební oznámení</button>':`<button type="button" class="btn primary" data-push-enable ${reason||!settings?.publicKey||!registration||busy?'disabled':''}>Zapnout oznámení</button>`}</div>${settings?`<form data-notification-preferences><h3>Jaká push oznámení dostávat</h3><label><input type="checkbox" name="jobs" ${settings.preferences.jobs?'checked':''}> Moje zakázky a změny stavu pro správce</label><label><input type="checkbox" name="attendance" ${settings.preferences.attendance?'checked':''}> Žádosti a rozhodnutí o docházce</label><button class="btn small" type="submit">Uložit výběr</button><p class="mini-empty">Výběr platí pro váš účet na všech zařízeních. Historie v centru zůstává zachovaná.</p></form>`:''}`;}
 async function loadPush(){if(nativePush()){paintPush();return;}const ticket=generation,user=actor();try{const next=await db.request('/api/notifications/preferences');if(ticket!==generation||user!==actor())return;settings=next;if('serviceWorker' in navigator&&'PushManager' in window){registration=await navigator.serviceWorker.ready;const sub=globalThis.Notification?.permission==='granted'?await registration.pushManager.getSubscription():null;if(ticket!==generation||user!==actor())return;subscription=sub;if(sub){const result=await db.request('/api/notifications/subscription?endpoint='+encodeURIComponent(sub.endpoint));if(ticket!==generation||user!==actor())return;subscribed=result.subscribed;if(!subscribed){await sub.unsubscribe();subscription=null;}}}
  }catch(e){if(ticket===generation)toast(e.status?e.message:'Nastavení oznámení se nepodařilo načíst.',true);}if(ticket===generation)paintPush();}
 async function open(){if(!reconcile())return;filter='all';categoryFilter='all';expandedGroups.clear();panel.innerHTML=`<header class="notification-header"><div><h2 id="notifications-title">Upozornění</h2></div><button type="button" class="pd-icon-button round-button" data-notification-close aria-label="Zavřít upozornění">${closeInterfaceIcon('close')}</button></header><div class="notification-toolbar"><span data-notification-count></span><button type="button" class="text-link" data-notification-all>Vše přečteno</button><button type="button" class="text-link notification-retry" data-notification-refresh aria-label="Obnovit upozornění">↻</button></div><div class="notification-filters" role="group" aria-label="Filtr upozornění"><button type="button" data-notification-filter="all" aria-pressed="true">Vše</button><button type="button" data-notification-filter="new" aria-pressed="false">Nepřečtené</button><button type="button" data-notification-filter="important" aria-pressed="false">Důležité</button></div><label class="notification-category-filter">Kategorie<select data-notification-category><option value="all">Všechny</option><option value="job">Zakázky</option><option value="dispatch">Dispečink</option><option value="travel">Docházka</option><option value="inquiry">Poptávky</option><option value="finance">Finance</option><option value="stock">Sklad</option><option value="urgent">Důležité</option><option value="review">Ke kontrole</option></select></label><div data-notification-list></div><button type="button" class="btn" data-notification-more hidden>Starší upozornění</button><details class="notification-push-options"><summary>Nastavení oznámení</summary><div data-notification-push></div></details>`;if(!panel.open)panel.showModal();paintList();paintPush();refresh();loadPush();}
 async function mark(ids){if(readOnly())return false;const ticket=generation,user=actor();pendingRead++;try{await send('/read','POST',ids?{ids}:{all:true});if(ticket!==generation||user!==actor())return false;if(flight)await flight;if(ticket!==generation||user!==actor())return false;
  // Preserve an expanded history when acknowledging an older row. Only change
  // local read state once the server has confirmed the operation.
  if(panel.open&&paginated){const chosen=ids?new Set(ids):null,at=Date.now();let affected=0;items=items.map(n=>!n.readAt&&(!chosen||chosen.has(n.id))?(affected++,{...n,readAt:at}):n);count=chosen?Math.max(0,count-affected):0;badges();paintList();}
  else await refresh();
  return ticket===generation&&user===actor();
 }finally{pendingRead--;}}
 async function enable(){
  // Must call subscribe synchronously from the tap handler for iOS user activation.
  if(busy||!registration||!settings?.publicKey||support())return;busy=true;const ticket=generation,user=actor();let operation;
  try{const key=Uint8Array.from(atob(settings.publicKey.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-settings.publicKey.length%4)%4)),c=>c.charCodeAt(0));operation=registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});const sub=await operation;if(ticket!==generation||user!==actor()){await sub.unsubscribe();return;}await send('/subscription','POST',sub.toJSON());if(ticket!==generation||user!==actor()){await sub.unsubscribe();return;}subscription=sub;subscribed=true;toast('Oznámení jsou zapnutá v tomto zařízení.');}
  catch(e){toast(e.status?e.message:'Oznámení se nepodařilo zapnout. Zkontrolujte oprávnění telefonu a připojení k internetu.',true);}finally{if(ticket===generation){busy=false;paintPush();}}
 }
 async function detach({allowInvalid=false}={}){if(nativePush()&&db.session()?.user){try{await window.__workDiaryNative.execute('nativePush',{action:'detach'});}catch(e){if(!allowInvalid||![401,403].includes(e.status))throw e;}}const reg=await navigator.serviceWorker?.getRegistration().catch(()=>null),sub=await reg?.pushManager?.getSubscription();if(!sub)return;try{await send('/subscription?endpoint='+encodeURIComponent(sub.endpoint),'DELETE');}catch(e){if(!allowInvalid||![401,403].includes(e.status))throw e;}await sub.unsubscribe();for(const notification of await reg.getNotifications())notification.close();subscribed=false;subscription=null;}
 panel.addEventListener('change',e=>{if(e.target.matches('[data-notification-category]')){categoryFilter=e.target.value;paintList();}});
 panel.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.notificationFilter){filter=b.dataset.notificationFilter;paintList();return;}if(b.matches('[data-notification-close]')){panel.close();return;}if(b.matches('[data-push-enable]')){enable();return;}const run=async()=>{if(b.matches('[data-notification-refresh]'))await Promise.all([refresh(),loadPush()]);if(b.matches('[data-notification-all]'))await mark();if(b.matches('[data-notification-more]'))await refresh(true);if(b.dataset.notificationRead)await mark([b.dataset.notificationRead]);if(b.dataset.notificationAccept){const n=items.find(n=>n.id===b.dataset.notificationAccept);if(n?.handoffAction&&!readOnly()){const ticket=generation,user=actor();await acceptJobHandoff(db,n.resourceId,n.handoffAction);if(ticket===generation&&user===actor()){toast('Převzetí potvrzeno.');if(panel.open&&paginated){items=items.map(item=>item.id===n.id?{...item,handoffAction:null}:item);paintList();}if(!n.readAt)await mark([n.id]);else if(!paginated)await refresh();}}}if(b.dataset.notificationTarget){const n=items.find(n=>n.id===b.dataset.notificationTarget);if(n){const ticket=generation,user=actor();if(!n.readAt&&!readOnly()){try{await mark([n.id]);}catch(e){if(ticket===generation&&user===actor())toast('Upozornění se nepodařilo označit jako přečtené.',true);}}if(ticket===generation&&user===actor()&&allowed()&&panel.open){panel.close();await onOpenTarget(n);}}}if(b.matches('[data-push-disable]')){await detach();paintPush();toast('Oznámení jsou v tomto zařízení vypnutá.');}if(b.matches('[data-push-test]')){await send('/test','POST',{endpoint:subscription.endpoint});toast('Zkušební oznámení bylo předáno k doručení.');}};b.disabled=true;run().catch(e=>toast(e.message||'Operaci se nepodařilo dokončit.',true)).finally(()=>{if(b.isConnected)b.disabled=false;});});
 panel.addEventListener('toggle',e=>{const d=e.target;if(d.isConnected&&d.matches?.('[data-notification-group]')){if(d.open)expandedGroups.add(d.dataset.notificationGroup);else expandedGroups.delete(d.dataset.notificationGroup);}},true);
 let swipe=null,suppressClickUntil=0;
 panel.addEventListener('touchstart',e=>{const row=e.target.closest('.notification-item.unread .notification-row');if(readOnly()||e.touches.length!==1||!row){swipe=null;return;}const t=e.touches[0];swipe={row,id:row.dataset.notificationTarget,x:t.clientX,y:t.clientY};},{passive:true});
 panel.addEventListener('touchcancel',()=>{swipe=null;},{passive:true});
 panel.addEventListener('touchend',e=>{const s=swipe;swipe=null;if(!s||!s.row.isConnected||!e.changedTouches.length)return;const t=e.changedTouches[0],dx=t.clientX-s.x,dy=t.clientY-s.y;if(dx<-65&&Math.abs(dx)>Math.abs(dy)*1.5){if(e.cancelable)e.preventDefault();suppressClickUntil=Date.now()+500;mark([s.id]).catch(error=>toast(error.message||'Upozornění se nepodařilo označit.',true));}},{passive:false});
 panel.addEventListener('click',e=>{if(Date.now()<suppressClickUntil&&e.target.closest('.notification-row')){e.preventDefault();e.stopImmediatePropagation();}},true);
 panel.addEventListener('submit',e=>{if(!e.target.matches('[data-notification-preferences]'))return;e.preventDefault();const form=e.target,button=form.querySelector('button');button.disabled=true;send('/preferences','PUT',{jobs:form.elements.jobs.checked,attendance:form.elements.attendance.checked}).then(next=>{settings={...settings,preferences:next.preferences};toast('Výběr oznámení je uložený.');}).catch(e=>toast(e.message,true)).finally(()=>button.disabled=false);});
 setInterval(()=>{if(document.visibilityState==='visible'&&allowed()&&online()&&!flight&&!pendingRead&&(!panel.open||!paginated))refresh();},30000);
 panel.addEventListener('close',()=>{items=[];cursor=null;panel.innerHTML='';});
 document.addEventListener('click',e=>{if(e.target.closest('[data-notifications-open]')){e.preventDefault();open();}});
 observer=new MutationObserver(()=>{decorate();});observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
 window.addEventListener('offline',()=>{generation++;flight=null;items=[];count=0;cursor=null;error='Upozornění zobrazíte s připojením k internetu.';badges();paintList();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible'){generation++;flight=null;items=[];cursor=null;error='';paintList();}else if(allowed())refresh();});
 document.addEventListener('native-push-refresh',()=>{if(allowed())refresh();});
 navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='notifications-open')open();if(event.data?.type==='notifications-refresh')refresh();});
 function bind(){if(!reconcile())return;decorate();refresh();if(new URLSearchParams(location.search).has('notifications')){const u=new URL(location.href);u.searchParams.delete('notifications');history.replaceState(null,'',u.pathname+u.search+u.hash);open();}}
 const deviceState=()=>({enabled:subscribed&&!support()&&globalThis.Notification?.permission==='granted',ready:allowed()&&online()&&!support()&&!!settings?.publicKey&&!!registration&&!busy,reason:!allowed()?'Upozornění jsou v týmu vypnutá.':support()||(!online()?'Připojte se k internetu.':!settings?.publicKey?'Doručování push oznámení zatím není na serveru připravené.':!registration?'Připravuji aplikaci pro oznámení…':'')});
 return {bell,bind,open,refresh,clear,detach,enableDevice:enable,deviceState,prepareDevice:async()=>{if(reconcile()&&!support())await loadPush();return deviceState();},settingsMarkup:()=>allowed()?'<section class="storage-card"><h2>Upozornění</h2><p>Nové zakázky a zprávy o docházce. Push oznámení si zapíná každý kolega pro své zařízení.</p><button type="button" class="btn" data-notifications-open>'+bellSVG+' Centrum a nastavení oznámení</button></section>':''};
}
