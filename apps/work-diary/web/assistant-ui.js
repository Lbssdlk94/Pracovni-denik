import {ASSISTANT_MODES, assistantSuggestions, parseAssistantCommand, splitAssistantRequests} from './assistant-commands.js?v=assistant-065-v1';
import {answerOffline} from './assistant-offline.js?v=integration-20261206-v1';
import {peekCachedJobs} from './cloud.js?v=assistant-v2';

function historyKey(session){
  const user = session?.user?.id || 'anonymous';
  const company = [session?.installation?.id||'company',session?.workspace?.workspaceId||'workspace',session?.rolePreview?.active?session.rolePreview.role||'preview':'normal'].join(':');
  return `pd-assistant-history-v2:${company}:${user}`;
}
const esc = value => String(value??'').replace(/[&<>"']/g, char=>({'&':'&','<':'<','>':'>','"':'"',"'":'&#39;'}[char]));

function loadHistory(session){
  try{const value = JSON.parse(localStorage.getItem(historyKey(session))||'[]');return Array.isArray(value)?value.slice(-40):[];}
  catch{return [];}
}
function saveHistory(session, items){
  try{localStorage.setItem(historyKey(session), JSON.stringify(items.slice(-40)));}catch{/* soukromý režim */ }
}

const emptyContext=()=>({jobId:null,customerId:null,pendingId:null,draftId:null,page:0,lastText:''});
function loadContext(scope){
  try{
    const saved=JSON.parse(sessionStorage.getItem(scope+':context')||'null');
    if(saved&&Date.now()-saved.at<30*60*1000) return {...emptyContext(),jobId:saved.jobId||null,customerId:saved.customerId||null,draftId:saved.draftId||null};
  }catch{}
  return emptyContext();
}
function saveContext(scope,context){
  try{sessionStorage.setItem(scope+':context',JSON.stringify({at:Date.now(),jobId:context.jobId,customerId:context.customerId,draftId:context.draftId}));}catch{}
}
export function mountWorkAssistant({db, getSession, onChanged}={}){
  const existing = document.querySelector('#assistant-root');
  if(!getSession?.()?.user){existing?.remove();return;}
  if(existing) return;
  const root = document.createElement('div');
  root.id = 'assistant-root';
  document.body.appendChild(root);
  const state = {open:false, mode:'basic', busy:false, listening:false, items:[], recognition:null, scope:'', draft:'', toolsOpen:false, context:emptyContext()};
  const remember = ()=>{
    const session = getSession();
    const scope = historyKey(session);
    if(scope!==state.scope){state.scope=scope;state.items=loadHistory(session);state.mode='basic';state.draft='';state.toolsOpen=false;state.context=loadContext(scope);}
  };
  const Speech = window.SpeechRecognition||window.webkitSpeechRecognition;
  const paint = ()=>{
    remember();
    const session = getSession();
    if(!session?.user){root.replaceChildren();return;}
    const mode = ASSISTANT_MODES.find(item=>item.id===state.mode)||ASSISTANT_MODES[0];
    if(!state.open){
      root.innerHTML = `<button type="button" class="assistant-launch" aria-label="Otevřít pracovního asistenta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.6 4.8L18 9.5l-4.4 1.6L12 16l-1.6-4.9L6 9.5l4.4-1.7L12 3zM18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8L18 14z"/></svg></button>`;
      root.querySelector('button').onclick = ()=>{state.open=true;paint();};
      return;
    }
    const quick = assistantSuggestions().map(text=>`<button type="button" data-quick="${esc(text)}">${esc(text)}</button>`).join('');
    const messages = state.items.map(item=>`<div class="assistant-bubble ${item.role}">${esc(item.text)}${item.confirm&&item.role==='assistant'?`<div class="assistant-confirm"><button type="button" class="yes" data-confirm="${esc(item.confirm.id)}">Potvrdit</button><button type="button" data-cancel="${esc(item.confirm.id)}">Zrušit</button></div>`:''}${item.more&&item.role==='assistant'?`<div class="assistant-confirm"><button type="button" data-more="1">Načíst dalších 8</button></div>`:''}${item.suggestions?.length?item.suggestions.map(text=>`<button type="button" data-quick="${esc(text)}">${esc(text)}</button>`).join(''):''}</div>`).join('');
    root.innerHTML = `<section class="assistant-panel" role="dialog" aria-label="Pracovní asistent">
      <header class="assistant-head"><span class="assistant-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3l1.6 4.8L18 9.5l-4.4 1.6L12 16l-1.6-4.9L6 9.5l4.4-1.7L12 3zM18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8L18 14z"/></svg></span><div><strong>Pracovní asistent</strong><p class="assistant-mode">${esc(mode.label)}. ${esc(mode.detail)}</p></div><button type="button" class="assistant-close" data-close aria-label="Zavřít">×</button></header>
      <div class="assistant-log" aria-live="polite">${messages||'<div class="assistant-bubble assistant">Napište běžný příkaz, nebo klepněte na rychlou akci. Změny se neuloží, dokud je nepotvrdíte.</div>'}</div>
      <details class="assistant-tools" ${state.toolsOpen?'open':''}><summary>Režim a rychlé příkazy</summary><div class="assistant-modes" aria-label="Režim">${ASSISTANT_MODES.map(item=>`<button type="button" data-mode="${item.id}" aria-pressed="${item.id===mode.id}" ${item.available?'':'disabled'}>${esc(item.label)}${item.available?'':' · nedostupné'}</button>`).join('')}</div>
      <div class="assistant-quick">${quick}</div></details>
      <form class="assistant-form"><textarea rows="1" maxlength="500" aria-label="Příkaz" placeholder="Příkaz, nebo přiložte CSV se zákazníky či materiálem."></textarea><label class="file" title="Přiložit soubor" aria-label="Přiložit soubor">+<input data-file type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" aria-label="Vložit tabulku CSV"></label>${Speech?`<button type="button" class="voice" data-voice aria-pressed="${state.listening}" aria-label="Hlasové zadání">🎙</button>`:''}<button type="submit" ${state.busy?'disabled':''} aria-label="Odeslat příkaz">↑</button></form>
    </section>`;
    const log = root.querySelector('.assistant-log');
    log.scrollTop = log.scrollHeight;
    root.querySelector('[data-close]').onclick = ()=>{stop();state.open=false;paint();};
    root.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{const next=ASSISTANT_MODES.find(item=>item.id===button.dataset.mode);if(!next?.available){push('assistant', next?.detail||'Tento režim je nedostupný.');return;}state.mode=next.id;paint();});
    root.querySelectorAll('[data-quick]').forEach(button=>button.onclick=()=>ask(button.dataset.quick));
    root.querySelector('[data-more]')?.addEventListener('click', ()=>{const last=[...state.items].reverse().find(item=>item.more);if(last)ask(last.more.text,null,null,null,true);});
    root.querySelectorAll('[data-cancel]').forEach(button=>button.addEventListener('click',event=>ask('', '', event.currentTarget.dataset.cancel)));
    root.querySelectorAll('[data-confirm]').forEach(button=>button.addEventListener('click',event=>ask('',event.currentTarget.dataset.confirm)));
    const form = root.querySelector('form'), field = form.querySelector('textarea');
    field.value=state.draft;field.oninput=()=>{state.draft=field.value;};root.querySelector('.assistant-tools').ontoggle=e=>{if(e.currentTarget.isConnected)state.toolsOpen=e.currentTarget.open;};form.onsubmit = event=>{event.preventDefault();ask(field.value);};
    root.querySelector('[data-file]').onchange = event=>{
      const file = event.target.files?.[0];
      event.target.value = '';
      if(file) readImportFile(file, field.value);
    };
    root.querySelector('[data-voice]')?.addEventListener('click', ()=>toggleVoice(field));
    if(!state.busy&&document.activeElement?.closest?.('#assistant-root .assistant-form'))field.focus({preventScroll:true});
  };
  function push(role, text, extra={}){
    state.items.push({role, text, ...extra});
    state.items = state.items.slice(-40);
    saveHistory(getSession(), state.items.map(({role,text})=>({role,text})));
    paint();
  }
  function stop(){state.recognition?.stop();state.listening=false;}
  function toggleVoice(field){
    if(!Speech) return;
    if(state.listening){stop();paint();return;}
    const recognition = new Speech();
    recognition.lang = 'cs-CZ';
    recognition.interimResults = false;
    recognition.onresult = event=>{field.value = event.results[0][0].transcript;ask(field.value);};
    recognition.onerror = ()=>push('assistant','Hlasové zadání teď není dostupné. Příkaz napište.');
    recognition.onend = ()=>{state.listening=false;if(state.open)paint();};
    state.recognition = recognition;
    state.listening = true;
    paint();
    try{recognition.start();}catch{state.listening=false;push('assistant','Mikrofon se nepodařilo zapnout.');}
  }
  async function readImportFile(file, hint){
    const name = file.name||'soubor';
    if(/\.(pdf|xlsx|xls|doc|docx|png|jpe?g)$/i.test(name)){push('assistant','PDF, Excel a fotky zatím nečtu. Uložte tabulku jako CSV. Nic jsem neuložil.');return;}
    if(file.size>100000){push('assistant','Soubor je větší než 100 kB. Rozdělte tabulku. Nic jsem neuložil.');return;}
    let text = '';
    try{text = await file.text();}catch{push('assistant','Soubor se nepodařilo přečíst.');return;}
    ask(hint||'Načti tento soubor.', null, null, {name, text});
  }
  async function ask(text, confirmId, cancelId, file, more){
    const clean = String(text||'').trim();
    if(!confirmId&&!cancelId&&!clean&&!file||state.busy) return;
    if(!confirmId&&!cancelId) state.draft='';
    if(!confirmId&&!cancelId) push('user', file?`Soubor ${file.name}${clean?': '+clean:''}`:clean);
    const selected = ASSISTANT_MODES.find(item=>item.id===state.mode)||ASSISTANT_MODES[0];
    if(!selected.available){push('assistant', selected.detail);return;}
    state.busy = true; paint();
    const session = getSession();
    const requestScope = historyKey(session);
    try{
      if(session?.rolePreview?.active&&(confirmId||cancelId)){push('assistant','V náhledu role změny neukládám.');return;}
      if(!navigator.onLine && !confirmId && !cancelId){
        if(file){push('assistant','Soubor bez připojení neukládám. Až budete online, vložte ho znovu. Nic se teď nezměnilo.');return;}
        const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
        const command = parseAssistantCommand(clean, today);
        const multiple=splitAssistantRequests(clean,today);
        state.context=emptyContext();saveContext(requestScope,state.context);
        if(command.intent==='context.reset'){push('assistant','Kontext rozhovoru jsem vymazal.');return;}
        let jobs = null;
        try{const cached = await peekCachedJobs(`/api/jobs?state=all&order=schedule&month=${today.slice(0,7)}`);jobs = cached?.jobs ?? null;}catch{jobs = null;}
        const tomorrowDate = new Date(today+'T12:00:00Z');tomorrowDate.setUTCDate(tomorrowDate.getUTCDate()+1);
        const snapshot={jobs,today,tomorrow:tomorrowDate.toISOString().slice(0,10)};
        if(multiple){
          const supported=new Set(['jobs.today','jobs.tomorrow','jobs.incomplete','customers.waitingService','jobs.plannedServices','jobs.search','customers.search']);
          if(multiple.error||multiple.commands.some(c=>!supported.has(c.intent)||c.params.current)){push('assistant','Tuto kombinaci bez připojení nezpracuji. Připojte se a příkaz zopakujte. Nic se neuložilo.');return;}
          for(const c of multiple.commands)push('assistant',answerOffline(c,snapshot).reply);
          return;
        }
        const local = answerOffline(command, snapshot);
        push('assistant', local.reply);
        return;
      }
      if(!navigator.onLine){push('assistant','Potvrzení bez připojení neodešlu. Nic se neuložilo.');return;}
      const cont = more||parseAssistantCommand(clean,'2026-01-01').intent==='more';
      if(!confirmId&&!cancelId&&!cont){state.context.lastText=clean;state.context.page=0;}
      const context = confirmId||cancelId?null:{...(state.context.jobId?{jobId:state.context.jobId}:{}), ...(state.context.customerId?{customerId:state.context.customerId}:{}), ...(state.context.pendingId?{pendingId:state.context.pendingId}:{}), ...(state.context.draftId?{draftId:state.context.draftId}:{}), ...(cont?{page:more?state.context.page+1:state.context.page}:{}), ...(state.context.lastText?{lastText:state.context.lastText}:{})};
      const data = await db.request('/api/assistant',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:clean, mode:state.mode, ...(file?{file}:{}), ...(confirmId?{confirmId}:{}), ...(cancelId?{cancelId}:{}), ...(context?{context}:{})})});
      if(historyKey(getSession())!==requestScope) return;
      if(data.context){state.context.jobId=data.context.jobId||null;state.context.customerId=data.context.customerId||null;state.context.draftId=data.context.draftId||null;}
      else if(confirmId||cancelId){state.context.draftId=null;}
      if(!data.context&&data.job?.id){state.context.jobId=data.job.id;state.context.customerId=null;}
      if(parseAssistantCommand(clean,'2026-01-01').intent==='context.reset'){state.context.page=0;state.context.lastText='';}
      if(data.confirm?.id) state.context.pendingId=data.confirm.id;
      else if(confirmId||cancelId||parseAssistantCommand(clean,'2026-01-01').intent!=='context.correctDate') state.context.pendingId=null;
      saveContext(requestScope,state.context);
      if(!confirmId&&!cancelId) state.context.page = cont?state.context.page+1:0;
      if(confirmId||cancelId)state.items=state.items.map(item=>item.confirm?.id===(confirmId||cancelId)?{...item,confirm:null}:item);
      if(Array.isArray(data.parts)){
        state.context.pendingId=null;
        for(const part of data.parts)push('assistant',part.reply+(part.hasMore?'\nDalší výsledky zobrazíte samostatným dotazem.':''),{confirm:part.confirm});
      }else push('assistant', data.reply||'Hotovo.', {confirm:data.confirm, suggestions:data.suggestions, ...(data.hasMore?{more:{text:state.context.lastText||clean}}:{})});
      if(data.mutated) onChanged?.(data.mutated);
    }catch(error){
      if(historyKey(getSession())!==requestScope) return;
      state.context=emptyContext();saveContext(requestScope,state.context);
      const offline = !navigator.onLine||error?.status===0||/fetch|network|Failed/i.test(error?.message||'');
      push('assistant', offline?'Potřebná data nejsou v zařízení. Připojte se a příkaz zopakujte. Rozpracované změny deníku zůstávají beze změny.':(error?.message||'Asistent teď neodpověděl.'));
    }finally{state.busy=false;paint();}
  }
  paint();
}
