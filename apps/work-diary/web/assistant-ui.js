import {assistantOperationalCommand} from './assistant-intent.js?v=release-v093';
import {interfaceIcon as closeInterfaceIcon} from './interface-icons.js?v=close-controls-v57';
import {getLocale} from './i18n.js?v=pay-followup-v1';
import {interpretAssistant} from './assistant-commands.js?v=release-v093';
import {answerOffline, queueOfflineWrite} from './assistant-offline.js?v=release-v093';
import {peekCachedJobs} from './cloud.js?v=eet-dispatch-v2';
import {extractLocalCommand, extractLocalUnderstanding, localMinistral, desktopCanRunMinistral} from './assistant-local.js?v=release-v093';
import {durationPickerMarkup, refreshDurationTotals} from './planning-fields.js?v=planning-v24';


function esc(value){
  return String(value??'').replace(/[&<>"']/g, char=>'&#'+char.codePointAt(0)+';');
}
const spark = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.4 4.2L17.5 8.6 13.4 10 12 14.2 10.6 10 6.5 8.6l4.1-1.4L12 3z"/></svg>';
const STATUS = {planned:'Naplánováno', on_way:'Na cestě', in_progress:'Probíhá', done:'Hotovo', incomplete:'Nedokončeno'};

function scopeOf(session){
  const user = session?.user?.id || 'anonymous';
  const company = [session?.installation?.id||'company',session?.workspace?.workspaceId||'workspace',session?.rolePreview?.active?session.rolePreview.role||'preview':'normal',session?.user?.role||'',session?.workspace?.authorizationVersion??0,session?.workspace?.selectedDiscipline||''].join(':');
  return `${company}:${user}`;
}
function threadsKey(session){return `pd-assistant-threads-v1:${scopeOf(session)}`;}
function themeKey(){return 'pd-assistant-theme';}
function modeKey(){return 'pd-assistant-runtime';}
function loadThreads(session){
  try{const value = JSON.parse(localStorage.getItem(threadsKey(session))||'[]');return Array.isArray(value)?value:[];}
  catch{return [];}
}
function saveThreads(session, threads){
  try{localStorage.setItem(threadsKey(session), JSON.stringify(threads.slice(0,30).map(thread=>({...thread,items:(thread.items||[]).filter(item=>!item.transientRead)}))));}catch{/* soukromý režim */ }
}
function greeting(name){
  const hour = Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',hour:'numeric',hourCycle:'h23'}).format(new Date()));
  const hello = hour<11?'Dobré ráno':hour<18?'Dobrý den':'Dobrý večer';
  const first = String(name||'').trim().split(/\s+/)[0]||'';
  return first?`${hello}, ${first}`:hello;
}
function clock(value){
  try{return new Intl.DateTimeFormat(getLocale(),{hour:'2-digit',minute:'2-digit'}).format(value?new Date(value):new Date());}
  catch{return '';}
}
function dayLabel(value){
  const date = new Date(value), now = new Date();
  if(date.toDateString()===now.toDateString()) return clock(value);
  const yesterday = new Date(now);yesterday.setDate(now.getDate()-1);
  if(date.toDateString()===yesterday.toDateString()) return 'Včera';
  return new Intl.DateTimeFormat(getLocale(),{day:'numeric',month:'numeric'}).format(date);
}

const runtime = {scope:'', threadId:'', threads:[], busy:false, listening:false, recognition:null, detail:null, historyOpen:false, query:'', theme:'system', open:false, mode:'basic', split:45, chatHidden:false, menuOpen:false, mobileTab:'chat', resultFresh:false, generation:0};
let repaint = ()=>{};
localMinistral().subscribe(()=>repaint());

export function mountWorkAssistant({db, getSession, onChanged, openCustomer, openJob, openMaterial}={}){
  const session = getSession?.();
  const existingRoot = document.querySelector('#assistant-root');
  if(!session?.user){existingRoot?.remove(); document.body.classList.remove('assistant-open'); lockAssistantPage(false); runtime.scope=''; return;}
  const embedded = [...document.querySelectorAll('#assistant-page')].find(node=>!node.closest('#assistant-root'));
  let bubble = existingRoot;
  let host = embedded;
  if(!host){
    if(!bubble){
      bubble = document.createElement('div');
      bubble.id = 'assistant-root';
      bubble.innerHTML = `<button type="button" class="assistant-launch" aria-label="Pracovní asistent" aria-expanded="false">${spark}</button><div id="assistant-page"></div>`;
      document.body.appendChild(bubble);
      bubble.querySelector('.assistant-launch').addEventListener('click', ()=>{runtime.open=!runtime.open; applyBubble(bubble); if(runtime.open) bubble.querySelector('textarea')?.focus();});
    }
    host = bubble.querySelector('#assistant-page');
  }
  const scope = scopeOf(session);
  if(runtime.scope!==scope){
    runtime.scope = scope;
    runtime.threads = loadThreads(session);
    runtime.threadId = runtime.threads[0]?.id || '';
    runtime.detail = null;
    runtime.historyOpen = false;
  }
  if(!runtime.theme) runtime.theme = localStorage.getItem(themeKey()) || 'system';
  runtime.mode = localStorage.getItem(modeKey())==='local' && desktopCanRunMinistral() ? 'local' : 'basic';
  const thread = current();
  const paint = ()=>render(host, session, paint, {db, getSession, onChanged, openCustomer, openJob, openMaterial});
  if(host.dataset.mounted!==scope){
    paint();
    host.dataset.mounted = scope;
    if(runtime.mode==='local' && desktopCanRunMinistral()) localMinistral().refresh();
    const field = host.querySelector('textarea');
    if(field && document.activeElement!==field) field.value = thread?.draft||'';
  }
  if(bubble) applyBubble(bubble);
}
function mobileAssistant(){
  return window.matchMedia('(max-width:760px)').matches;
}
function lockAssistantPage(open){
  const body = document.body;
  const html = document.documentElement;
  if(open && mobileAssistant()){
    if(body.dataset.scrollLock==null){
      const y = window.scrollY || html.scrollTop || 0;
      body.dataset.scrollLock = String(y);
      body.style.position = 'fixed';
      body.style.top = `-${y}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
    }
    return;
  }
  if(body.dataset.scrollLock==null) return;
  const y = Number(body.dataset.scrollLock)||0;
  delete body.dataset.scrollLock;
  body.style.position = '';
  body.style.top = '';
  body.style.left = '';
  body.style.right = '';
  body.style.width = '';
  body.style.overflow = '';
  html.style.overflow = '';
  window.scrollTo(0, y);
}
let assistantGuard = false;
let assistantTouchY = 0;
function ensureAssistantScrollGuard(){
  if(assistantGuard) return;
  assistantGuard = true;
  window.matchMedia('(max-width:760px)').addEventListener('change', ()=>{
    const saved = localStorage.getItem(modeKey())==='local';
    runtime.mode = saved && desktopCanRunMinistral() ? 'local' : 'basic';
    if(runtime.mode==='local') localMinistral().refresh();
    repaint();
    const root = document.querySelector('#assistant-root');
    if(root) applyBubble(root);
  });
  document.addEventListener('touchstart', event=>{assistantTouchY = event.touches?.[0]?.clientY||0;}, {passive:true});
  document.addEventListener('touchmove', event=>{
    if(!document.body.classList.contains('assistant-open')||!mobileAssistant()) return;
    const scroller = event.target.closest?.('.assistant-concept-scroll, .assistant-log, .assistant-detail, .assistant-stage, .assistant-popover');
    const view = window.visualViewport;
    if(view && view.offsetTop>1) return;
    if(!scroller){event.preventDefault(); return;}
    if(scroller.scrollHeight<=scroller.clientHeight+1) return;
    const dy = (event.touches?.[0]?.clientY||0) - assistantTouchY;
    const atTop = scroller.scrollTop<=0;
    const atBottom = scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-1;
    if((dy>0&&atTop)||(dy<0&&atBottom)) event.preventDefault();
  }, {passive:false});
}
function applyBubble(root){
  root.classList.toggle('is-open', !!runtime.open);
  root.querySelector('.assistant-launch')?.setAttribute('aria-expanded', runtime.open?'true':'false');
  document.body.classList.toggle('assistant-open', !!runtime.open);
  lockAssistantPage(!!runtime.open);
  ensureAssistantScrollGuard();
}
export function openWorkAssistant(context={}){
  const onScreen = typeof document==='undefined' ? '' : document.querySelector('#modal[open] [data-detail-job], [data-jobs-dialog][data-detail-job]')?.dataset.detailJob || '';
  const jobId = context.jobId || onScreen;
  if(jobId) runtime.pendingJobId=String(jobId);
  runtime.open=true;
  runtime.minimized=false;
  const bubble=document.querySelector('#assistant-root');
  if(bubble) applyBubble(bubble);
  repaint();
  queueMicrotask(()=>document.querySelector('#assistant-page textarea')?.focus());
}

function bindKeyboard(host){
  const root = host.closest('#assistant-root')||host;
  if(root.dataset.viewport==='1'||!window.visualViewport) return;
  root.dataset.viewport='1';
  let frame = 0, seenHeight = -1;
  const apply = ()=>{
    const view = window.visualViewport;
    const focused = document.activeElement;
    const editing = !!focused && root.contains(focused) && focused.matches('textarea, input, select');
    const keyboard = !!document.body.classList.contains('assistant-open') && editing && window.innerHeight - view.height - view.offsetTop > 80;
    const height = Math.round(view.height);
    const resized = height!==seenHeight;
    seenHeight = height;
    root.classList.toggle('keyboard-open', keyboard);
    if(!keyboard){
      root.style.setProperty('--vv-height', '100%');
      root.style.setProperty('--vv-top', '0px');
      root.style.setProperty('--kb-pad', 'env(safe-area-inset-bottom)');
      // iOS pans the visual viewport for the keyboard and then leaves it there.
      if(mobileAssistant() && document.body.classList.contains('assistant-open') && (view.offsetTop>1 || window.scrollY>1) && root.dataset.vvReset!=='1'){
        root.dataset.vvReset='1';
        window.scrollTo(0, 0);
        setTimeout(()=>{delete root.dataset.vvReset;}, 500);
      }
      return;
    }
    root.style.setProperty('--vv-height', height+'px');
    root.style.setProperty('--vv-top', Math.round(Math.max(0, view.offsetTop))+'px');
    root.style.setProperty('--kb-pad', '0px');
    const field = host.querySelector('textarea');
    const log = host.querySelector('.assistant-log');
    if(resized && field && document.activeElement===field && log) log.scrollTop = log.scrollHeight;

  };
  const settle = ()=>{cancelAnimationFrame(frame); frame = requestAnimationFrame(()=>{apply(); setTimeout(apply, 80); setTimeout(apply, 350);});};
  window.visualViewport.addEventListener('resize', apply);
  window.visualViewport.addEventListener('scroll', apply);
  host.addEventListener('focusin', settle);
  host.addEventListener('focusout', settle);
  window.addEventListener('touchend', ()=>{if(document.body.classList.contains('assistant-open')) settle();}, {passive:true});
  apply();
}
function current(){
  return runtime.threads.find(item=>item.id===runtime.threadId) || null;
}
function persist(session){saveThreads(session, runtime.threads);}
function ensureThread(session){
  let thread = current();
  if(thread) return thread;
  thread = {id:crypto.randomUUID(), title:'Nový chat', updatedAt:Date.now(), items:[], context:null, draft:''};
  runtime.threads.unshift(thread);
  runtime.threadId = thread.id;
  persist(session);
  return thread;
}
function resolvedTheme(){
  const root = document.documentElement;
  const explicit = root.dataset.theme || root.dataset.colorScheme || document.body?.dataset?.theme;
  if(explicit==='light'||explicit==='dark') return explicit;
  if(root.classList.contains('dark')||document.body.classList.contains('dark')) return 'dark';
  return matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';
}

function rememberOpenedJob(api, session, id){
  if(!id||!api?.db?.request) return;
  api.db.request('/api/jobs/'+encodeURIComponent(id)).then(data=>{
    const job = data?.job;
    const thread = current();
    if(!job||!thread||thread.context?.jobId!==id) return;
    thread.context = {...thread.context, jobId:id, jobTitle:job.title||'', customerName:thread.context.customerName||job.customerName||'', address:job.address||'', city:job.city||''};
    persist(session);
    if(repaint) repaint();
  }).catch(()=>{});
}

function render(host, session, paint, api){
  if(runtime.pendingJobId){
    const pending=ensureThread(session);
    pending.context={...(pending.context||{}), jobId:runtime.pendingJobId};
    if(pending.draftConcept&&!pending.draftConcept.jobId) pending.draftConcept.jobId=runtime.pendingJobId;
    runtime.pendingJobId='';
    persist(session);
    rememberOpenedJob(api, session, pending.context.jobId);
  }
  const thread = ensureDraft(current());
  if(thread?.context?.jobId && !thread.context.jobTitle && runtime.jobLookup!==thread.context.jobId){
    runtime.jobLookup = thread.context.jobId;
    rememberOpenedJob(api, session, thread.context.jobId);
  }
  const items = thread?.items||[];
  host.dataset.theme = resolvedTheme();
  bindKeyboard(host);
  bindOnline(api, paint);
  const scroll = runtime.keepScroll;
  host.innerHTML = page(session, thread, items);
  const log = host.querySelector('.assistant-log');
  if(log) log.scrollTop = scroll??log.scrollHeight;
  runtime.keepScroll = null;
  repaint = ()=>{if(host.isConnected) paint();};
  const remember = ()=>{const live=host.querySelector('.assistant-log'); if(live) runtime.keepScroll=live.scrollTop;};
  host.querySelector('[data-new]')?.addEventListener('click', ()=>{remember(); runtime.threadId='';runtime.detail=null;runtime.historyOpen=false;runtime.menuOpen=false;runtime.mobileTab='chat';runtime.resultFresh=false;ensureThread(session);paint();});
  host.querySelector('[data-history]')?.addEventListener('click', ()=>{runtime.historyOpen=!runtime.historyOpen;runtime.menuOpen=false;paint();});
  host.querySelector('[data-query]')?.addEventListener('input', event=>{runtime.query=event.target.value;paint();host.querySelector('[data-query]')?.focus();});
  host.querySelectorAll('[data-thread]').forEach(button=>button.onclick=()=>{runtime.threadId=button.dataset.thread;runtime.detail=null;runtime.historyOpen=false;runtime.mobileTab='chat';paint();});
  host.querySelectorAll('[data-rename]').forEach(button=>button.onclick=event=>{
    event.stopPropagation();
    const row = runtime.threads.find(item=>item.id===button.dataset.rename);
    const title = prompt('Název konverzace', row?.title||'');
    if(!row||title==null) return;
    const clean = title.trim().slice(0,80);
    if(!clean) return;
    row.title = clean;row.updatedAt=Date.now();persist(session);paint();
  });
  host.querySelectorAll('[data-delete]').forEach(button=>button.onclick=event=>{
    event.stopPropagation();
    const row = runtime.threads.find(item=>item.id===button.dataset.delete);
    if(!row||!confirm(`Smazat konverzaci „${row.title}“? Zprávy v tomto zařízení zmizí.`)) return;
    runtime.threads = runtime.threads.filter(item=>item.id!==row.id);
    if(runtime.threadId===row.id){runtime.threadId=runtime.threads[0]?.id||'';runtime.detail=null;}
    persist(session);paint();
  });
  host.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{if(!desktopCanRunMinistral()) return; runtime.mode=button.dataset.mode==='local'?'local':'basic';localStorage.setItem(modeKey(), runtime.mode);runtime.menuOpen=false;if(runtime.mode==='local') localMinistral().refresh();paint();});
  host.querySelector('[data-menu]')?.addEventListener('click', ()=>{runtime.menuOpen=!runtime.menuOpen;runtime.historyOpen=false;paint();});
  host.querySelector('[data-hide-chat]')?.addEventListener('click', ()=>{runtime.chatHidden=!runtime.chatHidden;runtime.menuOpen=false;paint();});
  host.querySelector('.assistant-tabs')?.addEventListener('click', event=>{const tab=event.target.closest('[data-tab]');if(!tab)return;runtime.mobileTab=tab.dataset.tab;if(runtime.mobileTab==='result')runtime.resultFresh=false;paint();});
  host.querySelector('[data-model-download]')?.addEventListener('click', ()=>localMinistral().start());
  host.querySelector('[data-model-cancel]')?.addEventListener('click', ()=>localMinistral().cancel());
  host.querySelector('[data-model-delete]')?.addEventListener('click', ()=>{if(confirm('Smazat Ministral 3B z prohlížeče?')) localMinistral().remove();});
  host.querySelectorAll('[data-assistant-eet]').forEach(button=>button.onclick=async()=>{
    const month=button.dataset.assistantEet;
    const live=()=>button.isConnected&&scopeOf(api.getSession())===scopeOf(session)&&api.getSession()?.user?.id===session.user.id&&!api.getSession()?.rolePreview?.active;
    if(!live()||!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))return;
    button.disabled=true;
    try{
      const data=await api.db.request('/api/job-payments/eet-report?period='+month+'&export=1');
      if(!live())return;
      if(typeof data.csv!=='string')throw Error('Finance nelze načíst.');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([data.csv],{type:'text/csv;charset=utf-8'}));
      link.download='EET-'+month+'.csv';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }catch(error){if(live())button.nextElementSibling.textContent=error.message;}
    finally{button.disabled=false;}
  });
  host.querySelectorAll('[data-quick]').forEach(button=>button.onclick=()=>ask(button.dataset.quick, api, paint));
  host.querySelectorAll('[data-fill]').forEach(button=>button.onclick=()=>{const field=host.querySelector('textarea');if(!field)return;field.value=button.dataset.fill;field.focus();const live=current();if(live)live.draft=field.value;});
  host.querySelectorAll('[data-open-type]').forEach(button=>button.onclick=()=>{
    const type = button.dataset.openType;
    const id = button.dataset.openId;
    if(!id||!['customer','job','material'].includes(type)) return;
    const known = findCard(type, id);
    activate({type, id, title:known.title||button.querySelector('strong')?.textContent||'', openLabel:known.openLabel}, false, api, paint);
  });
  const collapse = minimized=>()=>{remember(); runtime.open=false; runtime.minimized=minimized; runtime.mobileTab='chat'; runtime.menuOpen=false; runtime.historyOpen=false; const bubble=host.closest('#assistant-root'); if(bubble) applyBubble(bubble); else document.body.classList.remove('assistant-open');};
  host.querySelector('[data-close-assistant]')?.addEventListener('click', collapse(false));
  host.querySelector('[data-minimize]')?.addEventListener('click', collapse(true));
  host.querySelector('[data-back-result]')?.addEventListener('click', ()=>{runtime.detail=null;paint();});
  host.querySelector('[data-back-chat]')?.addEventListener('click', ()=>{runtime.mobileTab='chat';paint();});
  host.querySelector('[data-show-result]')?.addEventListener('click', ()=>{runtime.mobileTab='result';runtime.resultFresh=false;paint();});
  host.querySelector('[data-close-detail]')?.addEventListener('click', ()=>{runtime.detail=null;paint();});
  host.querySelector('[data-full-profile]')?.addEventListener('click', ()=>{const card=runtime.detail?.card;if(card) activate(card, true, api, paint);});
  host.querySelectorAll('[data-confirm]').forEach(button=>button.onclick=()=>ask('', api, paint, button.dataset.confirm, null, null, conceptPayload(current())));
  host.querySelectorAll('[data-discard-concept]').forEach(button=>button.onclick=()=>dropConcept(api, paint, button.dataset.discardConcept||''));
  host.querySelectorAll('[data-cancel]').forEach(button=>button.onclick=()=>dropConcept(api, paint, button.dataset.cancel||''));
  host.querySelector('[data-stop]')?.addEventListener('click', ()=>{runtime.generation+=1;runtime.busy=false;localMinistral().cancel();paint();});
  bindConcept(host, session, paint);
  const split = host.querySelector('[data-split]');
  if(split){
    split.addEventListener('pointerdown', event=>{
      const body = host.querySelector('.assistant-body');
      split.setPointerCapture(event.pointerId);
      const move = ev=>{
        const rect = body.getBoundingClientRect();
        runtime.split = Math.min(72, Math.max(28, ((ev.clientX-rect.left)/rect.width)*100));
        host.querySelector('.assistant-workspace')?.style.setProperty('--split', runtime.split+'%');
      };
      split.addEventListener('pointermove', move);
      split.addEventListener('pointerup', ()=>split.removeEventListener('pointermove', move), {once:true});
    });
  }
  const form = host.querySelector('form'), field = form?.querySelector('textarea');
  if(form&&field){
    field.oninput = ()=>{const live=current();if(live){live.draft=field.value;persist(session);}};
    field.value = thread?.draft||'';
    field.addEventListener('keydown', event=>{
      if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();if(!runtime.busy) form.requestSubmit();}
    });
    form.onsubmit = event=>{event.preventDefault();ask(field.value, api, paint);};
    host.querySelector('[data-file]')?.addEventListener('change', event=>{
      const file = event.target.files?.[0];event.target.value='';
      if(file) readImportFile(file, field.value, api, paint);
    });
    host.querySelector('[data-capture]')?.addEventListener('change', event=>{
      const file = event.target.files?.[0];event.target.value='';
      if(file) readImportFile(file, '', api, paint);
    });
    host.querySelector('[data-voice]')?.addEventListener('click', ()=>toggleVoice(field, api, paint));
  }
  host.addEventListener('keydown', event=>{
    if(event.key!=='Escape') return;
    if(runtime.historyOpen||runtime.menuOpen){runtime.historyOpen=false;runtime.menuOpen=false;paint();return;}
    collapse(false)();
  });
}

function page(session, thread, items){
  const name = session?.user?.name||'';
  const history = runtime.threads.filter(item=>!runtime.query||item.title.toLocaleLowerCase('cs').includes(runtime.query.toLocaleLowerCase('cs')));
  const shown = history.slice(0,12);
  const messages = messageLog(items);
  const welcome = !items.length;
  const tiles = welcomeTiles(session);
  const fresh = runtime.resultFresh?' is-fresh':'';
  return `<div class="assistant-workspace ${runtime.chatHidden?'chat-hidden':''} ${runtime.mobileTab==='result'?'show-result':''} ${runtime.detail?'detail-open':''}" style="--split:${runtime.split}%">
    <header class="assistant-bar">
      <button type="button" class="pd-icon-button assistant-icon-button" data-close-assistant aria-label="Zavřít asistenta">${closeInterfaceIcon('close')}</button>
      <span class="assistant-brand-mark" aria-hidden="true">${spark}</span>
      <div class="assistant-brand"><strong>Pracovní asistent</strong><small><i class="assistant-live"></i>${esc(statusLabel())}</small></div>
      <button type="button" class="assistant-icon-button" data-history aria-pressed="${runtime.historyOpen}" aria-label="Historie konverzací">${clockIcon()}</button>
      <button type="button" class="assistant-icon-button" data-new aria-label="Nový chat">${chatIcon()}</button>
      <button type="button" class="assistant-icon-button" data-hide-chat aria-pressed="${runtime.chatHidden}" aria-label="${runtime.chatHidden?'Zobrazit konverzaci':'Skrýt konverzaci'}">${eyeIcon()}</button>
      <button type="button" class="assistant-icon-button" data-minimize aria-label="Minimalizovat">${minus()}</button>
      <button type="button" class="assistant-icon-button" data-menu aria-pressed="${runtime.menuOpen}" aria-label="Další možnosti">${moreIcon()}</button>
    </header>
    <div class="assistant-tabs" role="tablist" aria-label="Asistent a výsledek">
      <button type="button" data-tab="chat" aria-selected="${runtime.mobileTab!=='result'}">Asistent</button>
      <button type="button" data-tab="result" aria-selected="${runtime.mobileTab==='result'}">Výsledek${fresh?' <span class="assistant-dot"></span>':''}</button>
    </div>
    ${runtime.historyOpen?historyPopover(shown, history.length, thread):''}
    ${runtime.menuOpen?menuPopover():''}
    <div class="assistant-body">
      <section class="assistant-chat" aria-label="Pracovní asistent">
        <div class="assistant-log">${welcome?welcomeBlock(name, tiles):messages}</div>
        <form class="assistant-composer">
          <label class="assistant-clip" aria-label="Přidat přílohu">${clip()}<input data-file type="file" accept=".csv,.txt,.tsv,text/csv,text/plain,image/jpeg,image/png,image/heic,image/heif,.jpg,.jpeg,.png,.heic,.heif"></label>
          <textarea rows="1" maxlength="500" aria-label="Příkaz" placeholder="Napište příkaz..."></textarea>
          <button type="button" data-voice aria-label="Hlasové zadání" aria-pressed="${runtime.listening}">${mic()}</button>
          ${runtime.busy?`<button type="button" data-stop aria-label="Zastavit">■</button>`:`<button type="submit" aria-label="Odeslat">${send()}</button>`}
        </form>
      </section>
      <div class="assistant-split" data-split role="separator" aria-orientation="vertical" aria-label="Šířka panelů" tabindex="0"></div>
      <section class="assistant-stage" aria-label="Výsledek">${stage(thread)}</section>
    </div>
  </div>`;
}
function messageLog(items){
  let previous = '';
  let liveAt = -1;
  if(current()?.draftConcept){
    for(let index=items.length-1;index>=0;index-=1) if(items[index].concept){liveAt=index;break;}
  }
  return items.map((item,index)=>{
    const heading = dayHeading(item.at);
    const mark = heading===previous?'':`<p class="assistant-day">${esc(heading)}</p>`;
    previous = heading;
    return mark+bubble(item, index===liveAt);
  }).join('');
}
function dayHeading(value){
  const date = new Date(value), now = new Date();
  if(date.toDateString()===now.toDateString()) return 'Dnes';
  const yesterday = new Date(now); yesterday.setDate(now.getDate()-1);
  if(date.toDateString()===yesterday.toDateString()) return 'Včera';
  return new Intl.DateTimeFormat(getLocale(),{day:'numeric', month:'numeric'}).format(date);
}
function ensureDraft(thread){
  if(!thread||thread.draftConcept||thread.conceptDismissed) return thread;
  const last = [...(thread.items||[])].reverse().find(item=>item.concept);
  if(last?.concept) thread.draftConcept = JSON.parse(JSON.stringify(last.concept));
  thread.conceptTouched = thread.conceptTouched||{};
  return thread;
}
function clearConcept(thread,confirmationId){
  if(!thread) return;
  thread.draftConcept = null;
  thread.conceptTouched = {};
  thread.conceptDismissed = true;
  thread.resultNotice = '';
  for(const item of thread.items||[]){
    if(item.concept) delete item.concept;
    if(item.confirm&&(!confirmationId||item.confirm.id===confirmationId)) delete item.confirm;
  }
  runtime.mobileTab = 'chat';
  runtime.resultFresh = false;
  runtime.detail = null;
}
function discardConcept(thread,confirmationId){
  clearConcept(thread,confirmationId);
  if(thread?.context&&typeof thread.context==='object'){
    const next = {...thread.context};
    delete next.protocol;
    thread.context = next;
  }
}
function dropConcept(api, paint, cancelId){
  const session = api.getSession();
  discardConcept(current());
  persist(session);
  const id = String(cancelId||'');
  if(id && navigator.onLine!==false){ask('', api, paint, null, id); return;}
  push(session, 'assistant', 'Koncept je zahozený. Nic se neuložilo.');
  paint();
}
function conceptTitle(title, confirm){
  return `<header class="assistant-sheet-title"><h2>${esc(title)}</h2><span class="assistant-pill is-concept">Koncept</span><button type="button" class="assistant-discard" data-discard-concept="${esc(confirm?.id||'')}">Zahodit</button></header>`;
}
function conceptActions(confirm, saveLabel){
  const id = esc(confirm?.id||'');
  return `<div class="assistant-concept-actions"><button type="button" data-discard-concept="${id}">Zahodit</button><button type="button" class="yes" data-confirm="${id}" ${confirm?'':'disabled'}>${saveLabel}</button></div>`;
}
function protocolPlace(concept){
  const title = String(concept?.jobTitle||'').trim();
  const customer = String(concept?.customerName||'').trim();
  const address = String(concept?.address||'').trim();
  const city = String(concept?.city||'').trim();
  const status = STATUS[concept?.status] || concept?.statusLabel || '';
  const fold = value=>value.toLocaleLowerCase('cs');
  const parts = [];
  if(title) parts.push(title);
  else if(customer) parts.push(customer);
  if(customer && customer!==title && !(title && fold(title).includes(fold(customer)))) parts.push(customer);
  let place = address;
  if(place && city && fold(place).includes(fold(city))){
    const escaped = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    place = place.replace(new RegExp('[,\\s]*'+escaped+'\\s*$','i'), '').replace(/,\s*$/,'').trim();
  }
  if(place) parts.push(place);
  else if(city && !(title && fold(title).includes(fold(city)))) parts.push(city);
  if(status && !parts.some(part=>fold(part).includes(fold(status)))) parts.push(status);
  return parts.filter(Boolean).join(' · ') || 'Zakázka není vybraná';
}
function materialSentence(item){
  const name = String((item?.status==='matched' ? item?.name||item?.label : item?.label||item?.name) || 'položka').trim();
  const unit = item?.unit || (item?.status==='missing' ? 'ks' : '');
  const qty = item?.quantity===''||item?.quantity==null ? '' : String(item.quantity);
  const head = [qty, unit, name].filter(Boolean).join(' ');
  if(item?.status==='missing') return `${head}, v katalogu nejsou, nezakládám`;
  if(item?.status==='unquantified') return `${name}, množství chybí`;
  if(item?.status==='choices') return `${head}, v katalogu je víc položek`;
  return head;
}
function conceptPayload(thread){
  if(!thread?.draftConcept) return null;
  const concept = thread.draftConcept;
  if(concept.kind==='protocol') return {kind:'protocol', jobId:concept.jobId||'', work:concept.work||'', materials:(concept.materials||[]).map(item=>({key:item.key||'', label:item.label||'', quantity:item.quantity??'', unit:item.unit||'', itemId:item.itemId||'', choiceId:item.choiceId||''}))};
  if(['defect','diary','followup','complete','photo','dictionary'].includes(concept.kind)) return {kind:concept.kind};
  return {title:concept.title||'', notes:concept.notes||'', customerName:concept.customerName||'', address:concept.address||'', city:concept.city||'', terms:concept.terms||[], materials:concept.materials||[]};
}
function stage(thread){
  if(runtime.detail) return detailPanel();
  if(thread?.draftConcept?.kind==='protocol') return `<div class="assistant-empty-stage"><strong>Návrh je v rozhovoru</strong><p>${esc(protocolPlace(thread.draftConcept))}. Text, materiál a tlačítka Zahodit a Uložit jsou u poslední zprávy.</p><button type="button" data-back-chat>Zpět do rozhovoru</button></div>`;
  if(['defect','diary','followup','complete','photo','dictionary'].includes(thread?.draftConcept?.kind)) return noteStage(thread);
  if(thread?.draftConcept) return conceptStage(thread);
  // Mobile automatically selects this tab after a card result. Render the
  // latest result here too, rather than hiding it in the inactive chat panel.
  const latest=[...(thread?.items||[])].reverse().find(item=>item.role==='assistant');
  if(latest?.cards?.length)return '<div class="assistant-empty-stage"><strong>Výsledek</strong>'+latest.cards.map(cardView).join('')+'</div>';
  const opened = thread?.context?.jobTitle?`<p>Otevřeno ze zakázky „${esc(thread.context.jobTitle)}“${thread.context.customerName?' · '+esc(thread.context.customerName):''}. Protokol tím ještě nevznikl.</p>`:'<p>Po příkazu se tady otevře zákazník, zakázka, kalendář nebo koncept. Nic se neuloží bez potvrzení.</p>';
  return `<aside class="assistant-detail" hidden></aside><div class="assistant-empty-stage"><strong>Výsledek</strong>${opened}</div>`;
}
function noteStage(thread){
  const concept = thread.draftConcept;
  const confirm = [...(thread.items||[])].reverse().find(item=>item.confirm)?.confirm;
  const lines = (concept.lines||[]).map(item=>`<li>${esc(item)}</li>`).join('');
  return `<div class="assistant-concept-sheet"><div class="assistant-concept-scroll">
    ${conceptTitle(concept.title||'Návrh', confirm)}
    <p>${esc(concept.summary||'')}</p>
    ${lines?`<ul>${lines}</ul>`:''}
    ${concept.capture?`<label class="assistant-clip">Fotoaparát nebo galerie<input data-capture type="file" accept="image/jpeg,image/png,image/heic,image/heif,.jpg,.jpeg,.png,.heic,.heif"></label><p>Snímek se nahraje k zakázce. Co je na něm, neposuzuji. K protokolu se připojí až po dalším potvrzení.</p>`:''}
  </div>${conceptActions(confirm, 'Uložit návrh')}</div>`;
}
function protocolCard(thread){
  const concept = thread.draftConcept;
  const confirm = [...(thread.items||[])].reverse().find(item=>item.confirm)?.confirm;
  const materials = (concept.materials||[]).map((item,index)=>{
    const choices = item.status==='choices' ? item.choices||[] : [];
    const select = choices.length?`<label class="assistant-choice"><span>Katalog</span><select data-concept-field="material:${index}:choiceId" aria-label="Položka katalogu"><option value="">Nevybráno</option>${choices.map(choice=>`<option value="${esc(choice.id)}" ${choice.id===(item.choiceId||item.itemId)?'selected':''}>${esc(choice.name)}</option>`).join('')}</select></label>`:'';
    return `<li>${esc(materialSentence(item))}${select}</li>`;
  }).join('');
  const required = (concept.questions||[])[0] || '';
  const question = required || (concept.optionalQuestions||[])[0] || '';
  const key = !required && /těsnosti/.test(question)?'kontrolu těsnosti':!required && /funkční/.test(question)?'funkčnost systému':!required && /návštěva/.test(question)?'další návštěvu':!required && /závady/.test(question)?'další závady':'';
  const answers = key?`<span class="assistant-next"><button type="button" data-quick="Odpověď na ${key}: ano">Ano</button><button type="button" data-quick="Odpověď na ${key}: ne">Ne</button><button type="button" data-quick="Odpověď na ${key}: přeskočit">Přeskočit</button></span>`:'';
  return `<article class="assistant-concept assistant-protocol-card">
    <header class="assistant-sheet-title"><h2>Servisní protokol</h2><span class="assistant-pill is-concept">Návrh</span></header>
    <p class="assistant-place">${esc(protocolPlace(concept))}</p>
    ${concept.work?`<p>${esc(concept.work)}</p>`:''}
    <ul class="assistant-material-list">${materials||'<li>Z diktátu nevidím materiál.</li>'}</ul>
    ${question?`<p class="assistant-warning">${esc(question)}</p>${answers}`:''}
    ${thread.resultNotice?`<p class="assistant-warning">${esc(thread.resultNotice)}</p>`:''}
    <p class="assistant-muted">Nic se nezapíše, dokud neklepnete na Uložit.</p>
    ${conceptActions(confirm, 'Uložit')}
  </article>`;
}
function conceptStage(thread){
  const concept = thread.draftConcept;
  const confirm = [...(thread.items||[])].reverse().find(item=>item.confirm)?.confirm;
  const terms = (concept.terms||[]).map((term,index)=>`<article class="assistant-term">
      <label class="assistant-date"><input data-concept-field="term:${index}:date" type="date" value="${esc(term.date||'')}" aria-label="Den"><span>${esc(termDateLabel(term.date))}${chevron()}</span></label>
      <label class="assistant-time">${clockIcon()}<input data-concept-field="term:${index}:start" data-duration-start-input inputmode="numeric" maxlength="5" value="${esc(shortTime(term.start||'07:00'))}" aria-label="Od"></label>
      <div class="assistant-people">${(term.people||[]).map((person,personIndex)=>`<span class="assistant-chip">${esc(personName(person))}<button class="pd-icon-button" type="button" data-drop-person="${index}:${personIndex}" aria-label="Odebrat ${esc(personName(person))}">${closeInterfaceIcon('close')}</button></span>`).join('')}<input data-add-person="${index}" aria-label="Přidat pracovníka" placeholder="+"></div>
      <button type="button" class="assistant-trash" data-drop-term="${index}" aria-label="Odebrat den">${trash()}</button>
      ${durationPickerMarkup({prefix:'concept-'+index, start:term.start||'07:00', end:term.end||'15:00', esc, term:true, endField:'term:'+index+':end'})}
      <input class="assistant-day-note" data-concept-field="term:${index}:note" value="${esc(term.note||'')}" placeholder="Poznámka k dni" aria-label="Poznámka k dni">
    </article>`).join('');
  const materials = (concept.materials||[]).map((item,index)=>`<div class="assistant-material">
      <label><span>Položka *</span><span class="assistant-control">${layers()}${materialField(index,'name',item.name,'Materiál')}</span></label>
      <label><span>Množství *</span><span class="assistant-qty"><input data-concept-field="material:${index}:quantity" inputmode="decimal" value="${esc(item.quantity??'')}" aria-label="Množství">${unitSelect(index,item.unit)}</span></label>
      <label><span>Stav</span><select data-concept-field="material:${index}:readiness" aria-label="Stav"><option value="to_buy" ${item.readiness==='on_hand'?'':'selected'}>K nákupu</option><option value="on_hand" ${item.readiness==='on_hand'?'selected':''}>Máme</option></select></label>
      <button type="button" class="assistant-trash" data-drop-material="${index}" aria-label="Odebrat materiál">${trash()}</button>
    </div>`).join('');
  const warning = thread.resultNotice||'';
  return `<div class="assistant-concept-sheet"><div class="assistant-concept-scroll">
    ${conceptTitle('Nová zakázka', confirm)}
    <div class="assistant-concept-grid">
      <label>Zákazník *<span class="assistant-control">${personIcon()}<input data-concept-field="customerName" value="${esc(concept.customerName||'')}" aria-label="Zákazník"></span></label>
      <label>Adresa<span class="assistant-control"><input data-concept-field="address" value="${esc(concept.address||'')}" aria-label="Adresa"></span></label>
      <label>Město<span class="assistant-control"><input data-concept-field="city" value="${esc(concept.city||'')}" aria-label="Město"></span></label>
      <label>Typ zakázky *<span class="assistant-control">${sprinkler()}<input data-concept-field="title" value="${esc(concept.title||'')}" aria-label="Typ zakázky"></span></label>
    </div>
    <section><h3>${calendar()} Harmonogram realizace</h3>${terms}<p class="assistant-duration-total" data-duration-total></p><button type="button" class="assistant-add" data-add-term>${plus()} Přidat den</button></section>
    <section><h3>${layers()} Materiál</h3>${materials}<button type="button" class="assistant-add" data-add-material>${plus()} Přidat materiál</button></section>
    <label class="assistant-notes">Poznámky<textarea data-concept-field="notes" placeholder="Doplňující poznámka">${esc(concept.notes||'')}</textarea></label>
    ${warning?`<p class="assistant-warning">${esc(warning)}</p>`:''}
  </div>${conceptActions(confirm, 'Uložit zakázku')}</div>`;
}
function personName(value){return typeof value==='string'?value:value?.name||'';}
function clockValue(value){
  const match = String(value||'').trim().match(/^(\d{1,2}):(\d{2})$/);
  if(!match) return value;
  const hour = Number(match[1]);
  return hour>=0&&hour<24?String(hour).padStart(2,'0')+':'+match[2]:value;
}
function shortTime(value){
  const normal = clockValue(value);
  return normal.replace(/^0(\d:)/,'$1');
}
function termDateLabel(iso){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||'')) return 'Vyberte den';
  const text = new Intl.DateTimeFormat(getLocale(),{weekday:'short',day:'numeric',month:'numeric',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));
  return text.charAt(0).toLocaleUpperCase('cs')+text.slice(1);
}
function materialField(index, field, value, label){
  return `<input data-concept-field="material:${index}:${field}" value="${esc(value||'')}" aria-label="${esc(label)}">`;
}
function unitSelect(index, unit){
  const current = String(unit||'ks');
  const units = ['m','ks','bm','kg','bal','l'];
  if(!units.includes(current)) units.push(current);
  return `<select data-concept-field="material:${index}:unit" aria-label="Jednotka">${units.map(item=>`<option value="${esc(item)}" ${item===current?'selected':''}>${esc(item)}</option>`).join('')}</select>`;
}
function bindConcept(host, session, paint){
  const thread = current();
  if(!thread?.draftConcept) return;
  host.querySelectorAll('[data-concept-field]').forEach(input=>input.addEventListener('input', ()=>{
    const key = input.dataset.conceptField;
    thread.conceptTouched = thread.conceptTouched||{};
    thread.conceptTouched[key] = true;
    applyConceptField(thread, key, input.value);
    persist(session);
  }));
  host.querySelector('[data-add-term]')?.addEventListener('click', ()=>{
    const last = thread.draftConcept.terms?.at(-1)?.date||'';
    thread.draftConcept.terms = [...(thread.draftConcept.terms||[]), {date:last, start:'07:00', end:'15:00', people:[], note:''}];
    thread.conceptTouched['term:'+(thread.draftConcept.terms.length-1)+':date'] = true;
    syncPlan(thread);persist(session);paint();
  });
  host.querySelectorAll('[data-drop-term]').forEach(button=>button.onclick=()=>{
    thread.draftConcept.terms = thread.draftConcept.terms.filter((_,index)=>index!==Number(button.dataset.dropTerm));
    syncPlan(thread);persist(session);paint();
  });
  host.querySelectorAll('[data-drop-person]').forEach(button=>button.onclick=()=>{
    const [index, personIndex] = button.dataset.dropPerson.split(':').map(Number);
    const term = thread.draftConcept.terms?.[index];
    if(!term) return;
    term.people = (term.people||[]).filter((_,at)=>at!==personIndex);
    thread.conceptTouched['term:'+index+':people'] = true;
    syncPlan(thread);persist(session);paint();
  });
  host.querySelectorAll('[data-add-person]').forEach(input=>{
    const add = ()=>{
      const name = input.value.trim();
      const index = Number(input.dataset.addPerson);
      const term = thread.draftConcept.terms?.[index];
      if(!name||!term) return;
      term.people = [...(term.people||[]), name];
      thread.conceptTouched['term:'+index+':people'] = true;
      syncPlan(thread);persist(session);paint();
    };
    input.addEventListener('keydown', event=>{if(event.key==='Enter'){event.preventDefault();add();}});
    input.addEventListener('change', add);
  });
  host.querySelectorAll('[data-drop-material]').forEach(button=>button.onclick=()=>{
    thread.draftConcept.materials = (thread.draftConcept.materials||[]).filter((_,index)=>index!==Number(button.dataset.dropMaterial));
    syncPlan(thread);persist(session);paint();
  });
  host.querySelector('[data-add-material]')?.addEventListener('click', ()=>{
    thread.draftConcept.materials = [...(thread.draftConcept.materials||[]), {name:'', quantity:'1', unit:'ks', readiness:'to_buy'}];
    syncPlan(thread);persist(session);paint();
  });
  refreshDurationTotals(host);
}
function applyConceptField(thread, key, value){
  const concept = thread.draftConcept;
  if(concept?.kind==='protocol'){
    if(key==='work') concept.work = value;
    else {
      const [group, index, field] = key.split(':');
      if(group==='material'&&concept.materials?.[index]&&(field==='quantity'||field==='choiceId')) concept.materials[index][field] = value;
    }
    syncProtocol(thread);
    return;
  }
  const [group, index, field] = key.split(':');
  if(group==='title') concept.title = value;
  else if(group==='notes') concept.notes = value;
  else if(group==='customerName') concept.customerName = value;
  else if(group==='address') concept.address = value;
  else if(group==='city') concept.city = value;
  else if(group==='term'&&concept.terms?.[index]){
    if(field==='people') concept.terms[index].people = value.split(',').map(item=>item.trim()).filter(Boolean);
    else if(field==='start'||field==='end') concept.terms[index][field] = clockValue(value);
    else concept.terms[index][field] = value;
  }else if(group==='material'&&concept.materials?.[index]) concept.materials[index][field] = value;
  syncPlan(thread);
}
function syncPlan(thread){
  const concept = thread.draftConcept;
  if(!concept) return;
  if(concept.kind==='protocol') return syncProtocol(thread);
  thread.context = {...(thread.context||{}), plan:{...(thread.context?.plan||{}), title:concept.title, customer:concept.customerName||thread.context?.plan?.customer||'', customerName:concept.customerName||thread.context?.plan?.customerName||'', address:concept.address||'', city:concept.city||'', terms:concept.terms, materials:concept.materials||[]}};
}
function syncProtocol(thread){
  const concept = thread.draftConcept;
  if(!concept) return;
  const previous = thread.context?.protocol||{};
  thread.context = {...(thread.context||{}), jobId:concept.jobId||thread.context?.jobId||'', protocol:{
    jobId:concept.jobId||'',
    work:concept.work||'',
    asked:previous.asked||[],
    history:previous.history||[],
    materials:(concept.materials||[]).map(item=>({key:item.key, label:item.label, query:item.query, quantity:item.quantity===''||item.quantity==null?null:Number(String(item.quantity).replace(',','.')), unit:item.unit||'', generic:item.generic!==false, status:item.status||'', itemId:item.choiceId||item.itemId||'', choices:item.choices||[]}))
  }};
}
function adoptConcept(thread, concept){
  if(!concept) return;
  thread.conceptDismissed = false;
  const touched = thread.conceptTouched||{};
  const sameKind = (thread.draftConcept?.kind||'')===(concept.kind||'');
  if(thread.draftConcept&&sameKind&&Object.keys(touched).length){
    thread.draftConcept = concept.kind==='protocol'?mergeProtocol(thread.draftConcept, concept, touched):mergeConcept(thread.draftConcept, concept, touched);
    thread.resultNotice = 'Ruční úpravy jsem nechal. Zkontrolujte je před uložením.';
  }else{
    thread.draftConcept = JSON.parse(JSON.stringify(concept));
    thread.conceptTouched = {};
    thread.resultNotice = '';
  }
  runtime.detail = null;
  if(concept.kind==='protocol'){runtime.mobileTab = 'chat'; runtime.resultFresh = false;}
  else {runtime.mobileTab = 'result'; runtime.resultFresh = true;}
  if(concept.kind==='protocol') syncProtocol(thread);
  else syncPlan(thread);
}
function mergeProtocol(local, incoming, touched){
  const next = JSON.parse(JSON.stringify(incoming));
  if(touched.work) next.work = local.work;
  next.materials = (incoming.materials||[]).map((item,index)=>{
    const kept = local.materials?.[index];
    if(!kept) return item;
    const copy = {...item};
    if(touched[`material:${index}:quantity`]) copy.quantity = kept.quantity;
    if(touched[`material:${index}:choiceId`]) copy.choiceId = kept.choiceId;
    return copy;
  });
  return next;
}
function mergeConcept(local, incoming, touched){
  const next = JSON.parse(JSON.stringify(incoming));
  if(touched.title) next.title = local.title;
  if(touched.notes) next.notes = local.notes;
  if(touched.customerName) next.customerName = local.customerName;
  if(touched.address) next.address = local.address;
  if(touched.city) next.city = local.city;
  next.terms = (incoming.terms||[]).map((term,index)=>{
    const kept = local.terms?.[index];
    if(!kept) return term;
    const copy = {...term};
    for(const field of ['date','start','end','people','note']) if(touched[`term:${index}:${field}`]) copy[field] = kept[field];
    return copy;
  });
  if((local.terms||[]).length>(incoming.terms||[]).length) next.terms.push(...local.terms.slice(incoming.terms.length));
  return next;
}
function pendingCount(){return (current()?.pending||[]).length;}
function statusLabel(){
  const waiting = pendingCount();
  const offline = typeof navigator!=='undefined' && navigator.onLine===false;
  if(runtime.busy) return 'Pracuji';
  if(offline) return waiting?`Offline · ${waiting} čeká`:'Offline';
  return waiting?`Připraven k práci · ${waiting} čeká`:'Připraven k práci';
}
function historyPopover(shown, total, thread){
  return `<div class="assistant-popover assistant-history" aria-label="Historie konverzací"><label class="assistant-search">Hledat<input data-query value="${esc(runtime.query)}" placeholder="Hledat konverzaci"></label><div class="assistant-thread-list">${shown.map(item=>`<div class="assistant-thread ${item.id===thread?.id?'is-current':''}"><button type="button" data-thread="${esc(item.id)}"><span>${esc(item.title)}</span><small>${esc(dayLabel(item.updatedAt))}</small></button><button type="button" data-rename="${esc(item.id)}" aria-label="Přejmenovat">✎</button><button class="pd-icon-button" type="button" data-delete="${esc(item.id)}" aria-label="Smazat konverzaci">${closeInterfaceIcon('close')}</button></div>`).join('')||'<p class="assistant-empty">Zatím tu žádný chat není.</p>'}${total>shown.length?`<p class="assistant-more">Dalších ${total-shown.length} je v zařízení.</p>`:''}</div></div>`;
}
function menuPopover(){
  if(!desktopCanRunMinistral()) return `<div class="assistant-popover assistant-menu" aria-label="Možnosti asistenta"><p>Režim</p><p class="assistant-empty">Na mobilu je Ministral 3B jen v aplikaci. Tady zůstává základní asistent. Data bere z evidence a zápis neuloží bez potvrzení.</p></div>`;
  return `<div class="assistant-popover assistant-menu" aria-label="Možnosti asistenta"><p>Režim</p><div class="assistant-modes"><button type="button" data-mode="basic" aria-pressed="${runtime.mode!=='local'}">Základní</button><button type="button" data-mode="local" aria-pressed="${runtime.mode==='local'}">Ministral 3B</button></div>${runtime.mode==='local'?localCard():'<p class="assistant-empty">Základní režim nepotřebuje stažený model. Ministral 3B jen přepíše větu, evidenci čte stávající asistent.</p>'}</div>`;
}
function welcomeTiles(session){
  const role = session?.user?.role;
  const manager = ['owner','administrator','admin'].includes(role);
  const tiles = [
    ['Co mě dnes čeká?','Co máme dnes za práci?'],
    ['Najít zákazníka',''],
    ['Moje zakázky','Ukaž nedokončené zakázky.'],
    ['Docházka','Kolik hodin jsem dnes odpracoval?']
  ];
  if(manager) tiles.push(['Vytvořit zakázku','Vytvoř zakázku ']);
  tiles.push(['Zkontrolovat materiál','Jaký materiál potřebujeme na zítřek?']);
  return tiles;
}
function welcomeBlock(name, tiles){
  return `<div class="assistant-welcome"><span class="assistant-spark">${spark}</span><div><strong>${esc(greeting(name))}</strong><p>S čím vám dnes mohu pomoct?</p></div></div>
    <div class="assistant-tiles">${tiles.map(([label, command])=>command&&!command.endsWith(' ')?`<button type="button" data-quick="${esc(command)}"><span>${esc(label)}</span><small>›</small></button>`:`<button type="button" data-fill="${esc(command||'Najdi zákazníka ')}"><span>${esc(label)}</span><small>›</small></button>`).join('')}</div>`;
}
function bubble(item, liveConcept){
  if(item.role==='user') return `<div class="assistant-row mine"><div class="assistant-user">${esc(item.text)}<time>${esc(clock(item.at))}</time></div><span class="assistant-avatar" aria-hidden="true">${personIcon()}</span></div>`;
  const cards = (item.cards||[]).map(card=>cardView(card)).join('');
  const csv=item.transientRead&&/^20\d\d-(0[1-9]|1[0-2])$/.test(item.eetMonth)?`<button type="button" data-assistant-eet="${item.eetMonth}">Export pro účetní (CSV)</button><span role="alert"></span>`:'';
  const suggestions = csv+(item.suggestions||[]).map(text=>`<button type="button" data-quick="${esc(text)}">${esc(suggestionLabel(text))}</button>`).join('');
  const concept = liveConcept ? inlineConcept(current()) : '';
  const confirmLabel = item.concept?.kind==='protocol'?'Uložit':item.confirm?.title==='Pokračovat v importu'?'Pokračovat v importu':'Potvrdit a vytvořit';
  const confirm = !liveConcept && item.confirm?`<div class="assistant-confirm"><p>${esc(item.confirm.detail||item.text)}</p><div><button type="button" class="yes" data-confirm="${esc(item.confirm.id)}">${confirmLabel}</button><button type="button" data-cancel="${esc(item.confirm.id)}">Zahodit</button></div></div>`:'';
  return `<div class="assistant-row"><span class="assistant-spark">${spark}</span><div class="assistant-answer"><div class="assistant-said"><p>${esc(item.text)}</p><time>${esc(clock(item.at))}</time></div>${cards}${concept}${confirm}${suggestions?`<p class="assistant-next-label">Co chcete udělat dál?</p><div class="assistant-next">${suggestions}</div>`:''}</div></div>`;
}
function suggestionLabel(text){
  if(text==='Zobraz jeho zakázky') return 'Zobrazit zakázky';
  return text;
}
function inlineConcept(thread){
  if(thread?.draftConcept?.kind==='protocol') return protocolCard(thread);
  if(thread?.draftConcept) return '<article class="assistant-concept"><p>Návrh je v panelu Výsledek. Nic se neuloží, dokud ho nepotvrdíte.</p><button type="button" data-show-result>Otevřít návrh</button></article>';
  return '';
}
function localCard(){
  const model = localMinistral().snapshot();
  const action = model.downloading
    ? `<progress max="1" value="${model.progress}"></progress><button type="button" data-model-cancel>Zrušit stahování</button>`
    : model.installed
      ? `<button type="button" data-model-delete>Smazat model z prohlížeče</button>`
      : `<button type="button" data-model-download>Stáhnout Ministral 3B</button>`;
  return `<div class="assistant-local"><p>${esc(model.message)}</p>${action}</div>`;
}
function findCard(type, id){
  for(const item of current()?.items||[]){
    const card = (item.cards||[]).find(entry=>entry&&entry.type===type&&entry.id===id);
    if(card) return card;
  }
  return runtime.detail?.card?.type===type&&runtime.detail.card.id===id?runtime.detail.card:{};
}
function openAttrs(type, id){
  return `data-open-type="${esc(type)}" data-open-id="${esc(id)}"`;
}
function safeActionHref(value){
  const href = String(value||'');
  if(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/.test(href)) return href;
  if(/^tel:\+?\d{6,15}$/.test(href)) return href;
  return '';
}
function cardView(card){
  const count = card.countLabel?`<small>${esc(card.countLabel)}</small>`:'';
  const status = card.statusLabel?`<em class="is-${esc(card.status)}">${esc(card.statusLabel)}</em>`:'';
  const action = card.id&&['customer','job','material'].includes(card.type)?`<button type="button" ${openAttrs(card.type, card.id)}>${esc(card.openLabel||'Otevřít')}</button>`:'';
  const href = safeActionHref(card.href);
  const link = href?`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${href.startsWith('tel:')?'Zavolat':'Navigovat'}</a>`:'';
  const pick = card.pickLabel?`<button type="button" data-quick="${esc('Zakázka '+(card.title||''))}">${esc(card.pickLabel)}</button>`:'';
  return `<article class="assistant-card"><span class="assistant-card-mark">${spark}</span><div><strong>${esc(card.title)}</strong>${card.subtitle?`<p>${esc(card.subtitle)}</p>`:''}${count}</div>${status}${link}${pick}${action}</article>`;
}
function detailPanel(){
  const detail = runtime.detail;
  if(!detail) return '<aside class="assistant-detail" hidden></aside>';
  const kind = detail.card.type==='job'?'Zakázka':detail.card.type==='material'?'Materiál':'Zákazník';
  const body = detail.loading?'<p>Načítám údaje z evidence…</p>':detail.error?`<p>${esc(detail.error)}</p>`:detailBody(detail);
  return `<aside class="assistant-detail" aria-label="Detail záznamu">
    <header><span class="assistant-card-mark">${spark}</span><div><strong>${esc(detail.card.title||kind)}</strong><p>${kind}</p></div>${current()?.draftConcept?'<button type="button" data-back-result>Zpět ke konceptu</button>':''}<button class="pd-icon-button" type="button" data-close-detail aria-label="Zavřít panel">${closeInterfaceIcon('close')}</button></header>
    ${body}
    <button type="button" class="assistant-profile" data-full-profile>Otevřít celý profil</button>
  </aside>`;
}
function detailBody(detail){
  if(detail.card.type==='job'){
    const job = detail.record||{};
    const rows = [job.customerName, [job.dueDate, job.startTime].filter(Boolean).join(' '), job.assignedName, [job.address, job.city].filter(Boolean).join(', '), job.status?STATUS[job.status]||job.status:''].filter(Boolean);
    return `<h3>Zakázka</h3><ul>${rows.map(row=>`<li>${esc(row)}</li>`).join('')||'<li>Další údaje v evidenci nejsou.</li>'}</ul>`;
  }
  if(detail.card.type==='material'){
    const item = detail.record||{};
    const rows = [item.categoryName, item.sku, item.unit, item.priceLabel].filter(Boolean);
    return `<h3>Materiál</h3><ul>${rows.map(row=>`<li>${esc(row)}</li>`).join('')||'<li>Další údaje v katalogu nejsou.</li>'}</ul>`;
  }
  const record = detail.record;
  const phones = (record?.phones||[]).map(item=>item.number).filter(Boolean);
  const address = (record?.addresses||[]).map(item=>[item.address, item.city].filter(Boolean).join(', ')).filter(Boolean);
  const jobs = (detail.jobs||[]).slice(0,6);
  return `<h3>Kontaktní údaje</h3><ul>${phones.map(phone=>`<li>${esc(phone)}</li>`).join('')||'<li>Telefon v evidenci není.</li>'}${record?.email?`<li>${esc(record.email)}</li>`:''}${address.map(line=>`<li>${esc(line)}</li>`).join('')||'<li>Adresa v evidenci není.</li>'}</ul>
    <h3>Aktivní zakázky <span>${jobs.length}</span></h3>${jobs.map(job=>`<button type="button" class="assistant-side-job" ${openAttrs('job', job.id)}><strong>${esc(job.title)}</strong><small>${esc([job.dueDate, job.city].filter(Boolean).join(' · '))}</small><em class="is-${esc(job.status)}">${esc(STATUS[job.status]||job.status||'')}</em></button>`).join('')||'<p>Aktivní zakázku k tomuto zákazníkovi nevidím.</p>'}`;
}
function activate(card, full, api, paint){
  if(!card?.id||!['customer','job','material'].includes(card.type)) return;
  if(full){
    if(card.type==='customer') api.openCustomer?.(card.id);
    if(card.type==='job') api.openJob?.(card.id);
    if(card.type==='material') api.openMaterial?.(card.id);
    return;
  }
  runtime.detail = {card, loading:true, record:null, jobs:[], error:''};
  runtime.mobileTab = 'result';
  runtime.resultFresh = true;
  paint();
  loadDetail(card, api, paint);
}
async function loadDetail(card, api, paint){
  try{
    if(card.type==='job'){
      const data = await api.db.request('/api/jobs/'+encodeURIComponent(card.id));
      if(runtime.detail?.card?.id!==card.id) return;
      if(!data?.job) throw Error('Zakázku se nepodařilo načíst.');
      runtime.detail = {card:{...card, title:data.job.title||card.title}, loading:false, record:data.job, jobs:[], error:''};
    }else if(card.type==='material'){
      const data = await api.db.request('/api/materials');
      if(runtime.detail?.card?.id!==card.id) return;
      const item = (data.items||[]).find(entry=>entry.id===card.id);
      if(!item) throw Error('Materiál v načteném katalogu nevidím.');
      const category = (data.categories||[]).find(entry=>entry.id===item.categoryId);
      let priceLabel = '';
      if(Number.isSafeInteger(item.priceMinor)&&/^[A-Z]{3}$/.test(item.currency||'')){
        try{priceLabel = new Intl.NumberFormat('cs-CZ',{style:'currency',currency:item.currency}).format(item.priceMinor/100);}catch{priceLabel='';}
      }
      runtime.detail = {card:{...card, title:item.name||card.title}, loading:false, record:{...item, categoryName:category?.name||'', priceLabel}, jobs:[], error:''};
    }else{
      // The assistant just resolved this ID against the server. When online,
      // use the live single-record read instead of an older directory snapshot.
      const customer = await api.db.request('/api/customers/'+encodeURIComponent(card.id),navigator.onLine?{headers:{}}:{});
      const jobs = await api.db.request('/api/jobs?state=active&q='+encodeURIComponent(String(card.title||'').slice(0,80)));
      if(runtime.detail?.card?.id!==card.id) return;
      const list = (jobs.jobs||[]).filter(job=>job.customerId===card.id);
      runtime.detail = {card:{...card, title:customer.customer?.name||card.title}, loading:false, record:customer.customer, jobs:list, error:''};
    }
  }catch(error){
    if(runtime.detail?.card?.id!==card.id) return;
    runtime.detail = {card, loading:false, record:null, jobs:[], error:error?.message||'Detail se nepodařilo načíst. Nic jsem nedoplnil.'};
  }
  paint();
}
function push(session, role, text, extra={}){
  const thread = ensureThread(session);
  thread.items.push({role, text, at:Date.now(), ...extra});
  thread.items = thread.items.slice(-40);
  if(role==='user'&&thread.title==='Nový chat') thread.title = text.replace(/^Soubor\s+/,'').slice(0,42);
  if(extra.context) thread.context = extra.context;
  thread.updatedAt = Date.now();
  thread.draft = '';
  runtime.threads = [thread, ...runtime.threads.filter(item=>item.id!==thread.id)];
  persist(session);
}
async function ask(text, api, paint, confirmId, cancelId, file, concept){
  const session = api.getSession();
  const clean = String(text||'').trim();
  if((!confirmId&&!cancelId&&!clean&&!file)||runtime.busy) return false;
  const thread = ensureThread(session);
  if(!confirmId&&!cancelId) push(session, 'user', file?`Soubor ${file.name}${clean?': '+clean:''}`:clean);
  const generation = ++runtime.generation;
  runtime.busy = true; paint();
  let commandText = clean;
  const alive = ()=>generation===runtime.generation;
  try{
    if(session?.rolePreview?.active&&(confirmId||cancelId)){if(alive()) push(session,'assistant','V náhledu role změny neukládám.');return false;}
    if(!confirmId&&!cancelId&&!file&&!assistantOperationalCommand(clean)&&runtime.mode==='local'&&desktopCanRunMinistral()){
      const model = localMinistral();
      if(!model.snapshot().installed){if(alive()) push(session,'assistant','Ministral 3B v prohlížeči není. Používám základní režim, který bere jen data z evidence.');}
      else{
        let answer = '';
        try{answer = await model.answer(clean);}catch(error){if(alive()) push(session,'assistant', (error?.message||'Ministral teď neodpověděl.')+' Pokračuji základním režimem.');answer='';}
        if(!alive()) return false;
        const understood = answer?extractLocalUnderstanding(answer):null;
        const command = understood?.command || (answer?extractLocalCommand(answer):'');
        if(understood?.intent==='assistant.clarify' && understood.read?.params?.reply){push(session,'assistant', understood.read.params.reply);return false;}
        if(answer&&!command&&!understood?.read){push(session,'assistant', `${answer}\n\nTohle není údaj z deníku. Jména, hodiny a ceny beru jen z evidence.`);return false;}
        if(command){push(session,'assistant', `Rozumím tomu jako: ${command}`);commandText = command;}
        else if(understood?.read) thread.understanding = understood.read;
      }
    }
    if(!alive()) return false;
    if(!navigator.onLine && !confirmId && !cancelId){
      if(file){push(session,'assistant','Soubor bez připojení neukládám. Až budete online, vložte ho znovu. Nic se teď nezměnilo.');return false;}
      const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const command = interpretAssistant(commandText, today, thread.context);
      const queued = queueOfflineWrite(thread.pending||[], {...command, text:commandText});
      if(queued.queued||queued.duplicate){
        thread.pending = queued.queue;
        if(alive()) push(session,'assistant', queued.reply);
        return false;
      }
      let jobs = null;
      try{const cached = await peekCachedJobs(`/api/jobs?state=all&order=schedule&month=${today.slice(0,7)}`);jobs = cached?.jobs ?? null;}catch{jobs = null;}
      const tomorrowDate = new Date(today+'T12:00:00Z');tomorrowDate.setUTCDate(tomorrowDate.getUTCDate()+1);
      const local = answerOffline(command, {jobs, today, tomorrow:tomorrowDate.toISOString().slice(0,10)});
      if(alive()) push(session,'assistant', local.missing?local.reply+' Údaje jsou z poslední uložené kopie.':local.reply);
      return false;
    }
    if(!navigator.onLine){if(alive()) push(session,'assistant','Potvrzení bez připojení neodešlu. Nic jsem nezapsal. Návrh zůstává v telefonu.');return false;}
    const understanding = thread.understanding||null;
    thread.understanding = null;
    const follow= /^(další|dalsi|pokračuj|pokracuj)[.!?]?$/i.test(commandText.trim());thread.context={...(thread.context||{}),page:follow?(thread.context?.page||0)+1:0,lastText:follow?thread.context?.lastText||'':commandText};
    const data = await api.db.request('/api/assistant',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:commandText, mode:runtime.mode==='local'?'local':'basic', ...(understanding?{understanding}:{}), ...(thread.context?{context:thread.context}:{}), ...(file?{file}:{}), ...(confirmId?{confirmId}:{}), ...(cancelId?{cancelId}:{}), ...(concept?{concept}:{})})});
    if(!alive()) return false;
    let reply = data.parts?.length?'Výsledky jednotlivých požadavků:':data.reply||'Hotovo.';
    if(confirmId && !data.mutated && !data.concept && current()?.draftConcept && !/zůstává|nezapsal|neuložil|nepodařilo/i.test(reply)) reply += ' Návrh zůstává. Nic dalšího jsem nezapsal.';
    // A read or clarification does not discard a still-valid server proposal.
    // The server explicitly identifies invalidated proposals after a revision.
    const invalidated=data.context?.invalidatedPendingId;
    if(invalidated)for(const item of thread.items||[])if(item.confirm?.id===invalidated)delete item.confirm;
    push(session,'assistant', reply, {transientRead:data.transientRead===true,eetMonth:data.eetMonth,confirm:data.parts?.length?null:data.confirm||null, suggestions:[...(data.suggestions||[]),...(data.hasMore?['Další']:[])], cards:data.cards||[], concept:data.concept||null, context:{...(data.context||thread.context),page:thread.context.page,lastText:thread.context.lastText,pendingId:data.confirm?.id||(!confirmId&&!cancelId?data.context?.pendingId:null)||null}});
    for(const part of data.parts||[])push(session,'assistant',part.reply||'',{confirm:part.confirm||null,cards:part.cards||[],context:thread.context});
    if(cancelId){discardConcept(current(),cancelId); persist(session);}
    else if(data.concept) adoptConcept(current(), data.concept);
    if(!cancelId&&data.cards?.length&&!data.concept&&!thread.draftConcept){
      runtime.detail=null;
      runtime.mobileTab='result';runtime.resultFresh=true;
      const one=data.cards.length===1?data.cards[0]:null;
      if(one?.type==='customer'&&one.id===data.focusCustomerId&&!data.confirm)activate(one,false,api,paint);
    }else if(data.customerLookup&&!data.concept&&!thread.draftConcept){
      runtime.detail=null;
      runtime.mobileTab='chat';runtime.resultFresh=false;
    }
    if(data.mutated){clearConcept(current(),confirmId);if(data.importProgress&&data.confirm&&current()?.items?.length)current().items.at(-1).confirm=data.confirm;persist(session);api.onChanged?.(data.mutated);}
    if(confirmId&&data.continueImport===true&&data.importProgress&&!data.importProgress.done&&data.confirm?.id){
      // The first confirmation authorized this exact server-owned list. Stop
      // continuation if the actor, thread, or generation changes.
      const next=data.confirm.id,actor=session?.user?.id,role=session?.user?.role;
      setTimeout(()=>{const fresh=api.getSession();if(alive()&&current()===thread&&fresh?.user?.id===actor&&fresh?.user?.role===role&&scopeOf(fresh)===scopeOf(session)&&navigator.onLine)ask('',api,paint,next);},0);
    }
    return true;
  }catch(error){
    if(!alive()) return false;
    if(cancelId){discardConcept(current(),cancelId); push(session,'assistant','Koncept je zahozený. Nic se neuložilo.'); return false;}
    const offline = !navigator.onLine||error?.status===0||/fetch|network|Failed/i.test(error?.message||'');
    const kept = confirmId && current()?.draftConcept ? ' Návrh zůstává. Nic dalšího jsem nezapsal.' : '';
    push(session,'assistant', (offline?'Odpověď se nepodařilo získat. Stav uložení není potvrzený. Zkuste stejné potvrzení znovu.':(error?.message||'Asistent teď neodpověděl.'))+kept);
    return false;
  }finally{if(alive()){runtime.busy=false;paint();}}
}
function bindOnline(api, paint){
  runtime.api = api;
  runtime.paint = paint;
  if(runtime.onlineBound || typeof window==='undefined') return;
  runtime.onlineBound = true;
  window.addEventListener('online', ()=>{flushPending();});
}
async function flushPending(){
  if(runtime.flushing || runtime.busy || typeof navigator==='undefined' || !navigator.onLine) return;
  const thread = current();
  const next = thread?.pending?.[0];
  if(!next || !runtime.api || !runtime.paint) return;
  runtime.flushing = true;
  thread.pending = thread.pending.slice(1);
  persist(runtime.api.getSession());
  let ok = false;
  try{ok = await ask(next.text, runtime.api, runtime.paint);}
  finally{
    runtime.flushing = false;
    if(!ok){
      const live = current();
      if(live){live.pending = queueOfflineWrite(live.pending||[], next, {front:true}).queue; persist(runtime.api.getSession());}
    }else if(navigator.onLine && current()?.pending?.length) flushPending();

  }
}
function stop(){runtime.recognition?.stop();runtime.listening=false;}
function toggleVoice(field, api, paint){
  const Speech = window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Speech) {push(api.getSession(),'assistant','Hlasové zadání v tomto prohlížeči není. Příkaz napište.');paint();return;}
  if(runtime.listening){stop();paint();return;}
  const recognition = new Speech();
  recognition.lang = 'cs-CZ';
  recognition.interimResults = false;
  recognition.onresult = event=>{field.value = event.results[0][0].transcript;ask(field.value, api, paint);};
  recognition.onerror = ()=>{push(api.getSession(),'assistant','Hlasové zadání teď není dostupné. Příkaz napište.');paint();};
  recognition.onend = ()=>{runtime.listening=false;paint();};
  runtime.recognition = recognition;
  runtime.listening = true;
  paint();
  try{recognition.start();}catch{runtime.listening=false;push(api.getSession(),'assistant','Mikrofon se nepodařilo zapnout.');paint();}
}
async function readImportFile(file, hint, api, paint){
  const name = file.name||'soubor';
  if(/^image\//.test(file.type)||/\.(png|jpe?g|heic|heif)$/i.test(name)) return uploadAssistantPhoto(file, api, paint);
  if(/\.(pdf|xlsx|xls|doc|docx)$/i.test(name)){push(api.getSession(),'assistant','PDF a Excel nečtu. Uložte tabulku jako CSV. Fotografii vyberte jako obrázek, obsah snímku neposuzuji. Nic jsem neuložil.');paint();return;}
  if(file.size>1000000){push(api.getSession(),'assistant','Soubor je větší než 1 MB. Rozdělte tabulku. Nic jsem neuložil.');paint();return;}
  let text = '';
  try{text = await file.text();}catch{push(api.getSession(),'assistant','Soubor se nepodařilo přečíst.');paint();return;}
  ask(hint||'Načti tento soubor.', api, paint, null, null, {name, text});
}
async function uploadAssistantPhoto(file, api, paint){
  const session = api.getSession();
  const live = current();
  const jobId = live?.context?.jobId || live?.draftConcept?.jobId || '';
  if(!jobId){push(session,'assistant','Nemám vybranou zakázku. Fotografii nikam neukládám a nepopisuji, co je na ní.');paint();return;}
  if(typeof navigator!=='undefined' && navigator.onLine===false){push(session,'assistant','Fotografii bez připojení nenahrávám. Nic jsem nepřipojil a obsah snímku neposuzuji.');paint();return;}
  const id = 'photo-'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
  const type = file.type==='image/png'?'image/png':file.type==='image/heic'||file.type==='image/heif'?file.type:'image/jpeg';
  const capture = live?.draftConcept?.capture;
  try{
    await api.db.request('/api/jobs/'+encodeURIComponent(jobId)+'/service/photos/'+encodeURIComponent(id), {method:'PUT', headers:{'content-type':type, 'x-file-name':encodeURIComponent(file.name||'fotografie.jpg')}, body:file});
    if(capture==='before'||capture==='after'){
      try{await api.db.request('/api/jobs/'+encodeURIComponent(jobId)+'/photos/'+encodeURIComponent(id), {method:'PATCH', headers:{'content-type':'application/json'}, body:JSON.stringify({category:capture, note:'', version:1})});}catch{/* protokol se připojí i bez galerijní fáze */}
    }
    await ask('Připoj poslední fotografii k protokolu.', api, paint);
  }catch(error){
    push(session,'assistant', (error?.message||'Fotografii se nepodařilo nahrát.')+' Nic jsem nepřipojil a obsah snímku neposuzuji.');
    paint();
  }
}
function plus(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';}
function chatIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H10l-4 3v-3H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/></svg>';}
function eyeIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.4"/></svg>';}
function personIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3"/><path d="M5.5 19c1.2-2.6 3.4-4 6.5-4s5.3 1.4 6.5 4"/></svg>';}
function chevron(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';}
function trash(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12"/></svg>';}
function calendar(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>';}
function layers(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 4 8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/></svg>';}
function sprinkler(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v9M8 20h8M7 8c1.5 1 2.5 1 4 0s2.5-1 4 0M5 5c2 1.2 3.2 1.2 5 0"/></svg>';}
function minus(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>';}
function clockIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v5l3 2"/></svg>';}
function panelIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10 5v14"/></svg>';}
function moreIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/></svg>';}
function clip(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 8-6.5 6.5a2 2 0 0 1-3-3L13 5a3.5 3.5 0 0 1 5 5l-7 7a5 5 0 0 1-7-7L12 2"/></svg>';}
function mic(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/></svg>';}
function send(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 14-7-4 14-3-5-7-2z"/></svg>';}
