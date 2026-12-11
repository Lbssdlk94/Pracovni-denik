import {getLocale} from './i18n.js?v=customer-communication-v1';
import {showTimeConflict} from './time-conflict-ui.js?v=customer-communication-v1';
export function soloMobileArrival({role,mobile,rows,actor}){return role==='worker'&&mobile&&rows.length===1&&rows[0].userId===actor;}
export function arrivalWorkers(snapshot,actor,jobId){
 const rows=(snapshot.states||[]).filter(s=>s.assigned&&(snapshot.canManage||s.userId===actor));
 const travelling=rows.filter(s=>s.active?.jobId===jobId&&s.active.kind==='travel');
 const defaults=new Set((travelling.length?travelling:rows.filter(s=>s.userId===actor)).map(s=>s.userId));
 return {rows,defaults};
}
// Load the time snapshot before creating a command: a closed accordion has not
// populated the offline/version cache yet. Never hide a failed arrival in it.
export async function openJobArrival({job,db,getSession,showModal,modal,esc,guardDialog,bindBack,onStarted,onOpenJob}){
 const actor=getSession()?.user?.id;
 showModal('Jsem na místě',`<form data-jobs-dialog data-arrival-form><h3 data-no-i18n>${esc(job.customerName||job.title)}</h3><div data-arrival-people role="status">Načítám pracovníky…</div><p class="form-message" role="alert"></p><section data-arrival-pending hidden></section><section data-arrival-other-time hidden></section><div class="modal-actions"><button class="btn primary" type="submit" disabled>Začít práci</button><button class="btn" type="button" data-arrival-retry hidden>Zkusit znovu</button></div></form>`);
 const form=modal.querySelector('[data-arrival-form]'),guard=guardDialog(form),people=form.querySelector('[data-arrival-people]'),message=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]'),retry=form.querySelector('[data-arrival-retry]');
 modal.classList.add('job-arrival-dialog');
 const clean=()=>{modal.classList.remove('job-arrival-dialog');for(const type of ['close','dialog-view-changing'])modal.removeEventListener(type,clean);};for(const type of ['close','dialog-view-changing'])modal.addEventListener(type,clean,{once:true});
 bindBack(guard);
 const live=()=>form.isConnected&&!guard.closed()&&actor===getSession()?.user?.id;
 let snapshot=null,saving=false,pendingGeneration=0;
 const pendingHost=form.querySelector('[data-arrival-pending]'),chosen=()=>[...form.querySelectorAll('[name=worker]:checked')].map(e=>e.value),when=at=>new Date(at).toLocaleString(getLocale(),{timeZone:'Europe/Prague'}),kind=value=>({travel:'Výjezd',work:'Zahájení práce',break:'Přestávka',stop:'Ukončení práce',other:'Ostatní činnost',move:'Přesun'}[value]||value);
 async function renderPending(){
  if(!db.pendingJobTime)return;const ticket=++pendingGeneration,ids=chosen(),rows=await db.pendingJobTime(ids);if(!live()||ticket!==pendingGeneration)return;
  pendingHost.hidden=!rows.length;pendingHost.replaceChildren();if(!rows.length){submit.disabled=!snapshot;return;}
  pendingHost.innerHTML='<h4>Neodeslané změny pracovní doby</h4><p>Nejdříve vyřešte nejstarší změnu. Původní čas se při opakovaném odeslání nemění.</p>'+rows.map(r=>`<article data-pending-row="${esc(r.id)}"><strong>${esc(kind(r.payload.action))} · ${esc(when(r.payload.at))}</strong><p>${esc(r.error||'Čeká na odeslání')}</p><button class="btn" type="button" data-pending-retry="${esc(r.id)}">Znovu odeslat původní změnu</button><details><summary>Porovnat s aktuálním stavem</summary><div data-pending-comparison="${esc(r.id)}"></div><p>Při ponechání aktuálního stavu se původní záznam uloží do sekce Pracovní doba → Odložené změny k opravě. Zůstane v tomto telefonu a nebude započtený do hodin. Případné chybějící hodiny je potřeba opravit s vedoucím.</p><button class="btn" type="button" data-pending-defer="${esc(r.id)}">Uchovat k opravě a ponechat aktuální stav</button></details></article>`).join('');
  submit.disabled=rows.some(r=>r.blocked);
  for(const row of rows){const host=[...pendingHost.querySelectorAll('[data-pending-comparison]')].find(n=>n.dataset.pendingComparison===row.id);host.textContent='Načítám aktuální stav…';try{const current=await db.request('/api/jobs/'+encodeURIComponent(row.jobId)+'/time');if(!live()||ticket!==pendingGeneration)return;host.textContent=current.states.filter(state=>row.payload.workers.some(w=>w.userId===state.userId)).map(state=>state.name+': '+(state.active?kind(state.active.kind)+' od '+when(state.active.startAt):'Není spuštěná práce')).join(' · ');host.dataset.compared='yes';}catch(error){if(host.isConnected)host.textContent=error.message;}}
 }
 form.addEventListener('change',()=>renderPending().catch(error=>{if(live())message.textContent=error.message;}));
 pendingHost.addEventListener('click',async event=>{const retryButton=event.target.closest('[data-pending-retry]'),deferButton=event.target.closest('[data-pending-defer]');if(!retryButton&&!deferButton||saving)return;
  if(deferButton){const compared=deferButton.closest('article').querySelector('[data-pending-comparison]');if(compared?.dataset.compared!=='yes'){message.textContent='Nejdříve načtěte aktuální stav s připojením.';return;}if(!confirm('Ponechat aktuální serverový stav? Původní neodeslaná změna zůstane v tomto telefonu v odložených změnách k opravě a nebude započtena do hodin.'))return;}
  saving=true;guard.setSaving(true);message.textContent='Ověřuji a odesílám změnu…';try{if(retryButton)await db.retryOriginalJobTime(retryButton.dataset.pendingRetry);else await db.deferJobTime(deferButton.dataset.pendingDefer);if(live())message.textContent='Změna je vyřešená. Můžete pokračovat.';}catch(error){if(live())message.textContent=error.message;}finally{saving=false;if(live()){guard.setSaving(false);await renderPending().catch(error=>message.textContent=error.message);}}
 });
 const otherHost=form.querySelector('[data-arrival-other-time]');
 async function showOther(){if(!snapshot)return;otherHost.replaceChildren();otherHost.hidden=true;for(const state of snapshot.states.filter(s=>chosen().includes(s.userId)&&s.active?.jobId&&s.active.jobId!==job.id)){const panel=document.createElement('section');otherHost.append(panel);otherHost.hidden=false;await showTimeConflict({host:panel,db,active:state.active,userId:state.userId,esc,onOpen:id=>{guard.saved();onOpenJob?.(id);},onStopped:async()=>{snapshot=await db.jobTime(job.id,true);await showOther();message.textContent='Otevřený interval je ukončený. Můžete začít práci.';}});}}
 form.addEventListener('change',()=>showOther().catch(error=>{if(live())message.textContent=error.message;}));
 const load=async()=>{if(saving)return;submit.disabled=true;retry.hidden=true;message.textContent='';people.textContent='Načítám pracovníky…';try{
  const value=await db.jobTime(job.id,navigator.onLine);if(!live())return;snapshot=value;
  const {rows,defaults}=arrivalWorkers(value,actor,job.id);
  if(!value.canWrite||!rows.length)throw Error('K zahájení práce není přiřazený žádný dostupný pracovník. Obraťte se na vedoucího.');
  people.removeAttribute('role');const solo=soloMobileArrival({role:getSession()?.user?.role,mobile:matchMedia('(max-width:720px)').matches,rows,actor});people.innerHTML=solo?'<p>Práce bude zahájena pro vás.</p><input type="checkbox" name="worker" value="'+esc(actor)+'" checked hidden>':'<p>Kdo začíná práci na zakázce?</p>'+rows.map(s=>`<label class="arrival-worker"><input type="checkbox" name="worker" value="${esc(s.userId)}" ${defaults.has(s.userId)?'checked':''}> <span data-no-i18n>${esc(s.name)}</span></label>`).join('');submit.disabled=false;await renderPending();await showOther();
 }catch(e){if(live()){snapshot=null;people.textContent='Práci se zatím nepodařilo zahájit.';message.textContent=e.message;retry.hidden=false;}}};
 retry.onclick=load;
 form.onsubmit=async e=>{e.preventDefault();if(saving||!snapshot||!live())return;const userIds=[...form.querySelectorAll('[name=worker]:checked')].map(e=>e.value);if(!userIds.length){message.textContent='Vyberte alespoň jednoho pracovníka.';return;}saving=true;guard.setSaving(true);message.textContent='Zahajuji práci…';try{
  let result;try{result=await db.jobTimeAction(job.id,{action:'work',userIds});}catch(error){if(error.code!=='job_time_switch'||!confirm(error.message))throw error;result=await db.jobTimeAction(job.id,{action:'work',userIds,allowSwitch:true});}
  if(!live())return;guard.saved();await onStarted(result);
 }catch(error){if(live())message.textContent=error.message;}finally{saving=false;if(live()){guard.setSaving(false);await renderPending().catch(error=>message.textContent=error.message);}}};
 await load();return form;
}
