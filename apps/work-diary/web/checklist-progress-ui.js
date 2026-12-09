// Checklist progress is based on server-confirmed evidence, never the worker's
// subjective percentage estimate. A display does not write completion state.
import {BUILTIN_JOB_KINDS} from './job-selection.js';
const jobPath=id=>'/api/jobs/'+encodeURIComponent(id)+'/checklist-completion';
const viewer=getSession=>JSON.stringify([getSession()?.user?.id,getSession()?.user?.role,getSession()?.workspace,getSession()?.rolePreview]);
const canManage=getSession=>!!getSession()?.permissions?.manage&&!getSession()?.rolePreview?.active&&!getSession()?.rolePreview?.selectedRole;
const canWrite=getSession=>!!(getSession()?.permissions?.write||getSession()?.permissions?.manage)&&!getSession()?.rolePreview?.active&&!getSession()?.rolePreview?.selectedRole;
const known=new Set(['time','materials','photos','report','inspection','cleanup','signature','payment','defects','receipt']);
export const checklistReminderLabels={
 time:'Zapsal/a jste pracovní čas?',materials:'Zapsal/a jste použitý materiál?',photos:'Doplnil/a jste fotografie?',report:'Vyplnil/a jste pracovní výkaz?',
 inspection:'Zkontroloval/a jste provedenou práci?',cleanup:'Je pracoviště uklizené?',signature:'Podepsal zákazník protokol?',payment:'Zapsal/a jste způsob platby?',
 defects:'Zapsal/a jste všechny závady a nedokončenou práci?',receipt:'Vyfotil/a jste účtenku?'
};
function stepLabel(step,esc){return '<span '+(known.has(step.id)?'':'data-no-i18n ' )+'>'+esc(step.label)+'</span>';}
export function workerChecklistStatus(step,{job={},duringCloseout=false}={}){
 if(step.waived||step.done)return null;
 const pending=job.myCloseout?.state==='pending';
 if(step.id==='report'&&pending)return 'Čeká na schválení';
 const active=job.myTime?.active,working=active?.jobId===job.id&&['work','break'].includes(active?.kind);
 if(working&&step.id==='time')return 'Čas se právě zaznamenává';
 if(step.id==='report'&&duringCloseout)return 'Výkaz právě vyplňujete';
 if(working&&step.id==='report')return 'Výkaz vyplníte při dokončení práce';
 if((step.id==='time'||step.id==='report')&&['planned','on_way'].includes(job.status))return 'Doplní se při práci';
 return null;
}
export function checklistProgressMarkup(data,esc,{manage=false,write=false,compact=false,allowConfigure=false,workerMobile=false,job={},duringCloseout=false}={}){
 if(!data)return '<p role="status">Načítám povinné kroky…</p>';
 const count=Number(data.requiredCount)||0,completed=Math.max(0,Math.min(count,Number(data.completedCount)||0)),percent=Math.max(0,Math.min(100,Number(data.percent)||0)),items=data.items||[],missing=data.missing||items.filter(i=>i.required&&!i.done&&!i.waived),required=items.filter(i=>i.required),waived=required.filter(i=>i.waived);
 const contextual=step=>workerMobile?workerChecklistStatus(step,{job,duringCloseout}):null;
 const actionable=missing.filter(s=>!contextual(s));
 const row=(step,index)=>'<li class="checklist-progress-step '+(step.waived?'is-waived':step.done?'is-done':contextual(step)?'is-in-progress':'is-missing')+'"><span class="checklist-step-icon" aria-hidden="true">'+(step.waived?'↪':step.done?'✓':contextual(step)?'…':'!')+'</span><div>'+stepLabel(step,esc)+'<small>'+ (step.waived?'Výjimka správce':step.done?'Splněno':contextual(step)||'Chybí povinný krok')+'</small></div>'+(write&&!step.done&&!step.waived&&!contextual(step)?'<button class="btn small" type="button" data-checklist-step="'+index+'">Doplnit</button>':'')+'</li>';
 return '<div class="job-checklist-progress'+(compact?' is-compact':'')+'"><div class="job-completion-heading"><div><h3>Povinné kroky zakázky</h3><p>Ověřené podklady k dokončení, nikoli odhad pracovníka.</p></div><strong>'+ (count?percent+' %':'—')+'</strong></div>'+
 (count?'<div class="job-completion-track" role="progressbar" aria-label="Splněné povinné kroky" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'"><span style="width:'+percent+'%"></span></div><p>Splněno '+completed+' z '+count+' povinných kroků.</p>':'<p>Pro tento druh zakázky zatím nejsou nastavené povinné kroky.</p>')+
 (waived.length?'<p>Povinné kroky s výjimkou: '+waived.length+'</p>':'')+
 (missing.length?(workerMobile&&!actionable.length?'<p class="note-box">Zbývající povinné kroky ještě čekají na dokončení nebo schválení.</p>':'<p class="note-box">Před finálním dokončením zakázky doplňte chybějící povinné kroky. Nedokončenou práci můžete předat.</p>'):count?'<p class="note-box">Všechny povinné kroky jsou splněné nebo mají oprávněnou výjimku.</p>':'')+
 (required.length?'<ul class="checklist-progress-list">'+required.map(row).join('')+'</ul>':'')+
 (missing.some(s=>checklistReminderLabels[s.id])?'<details class="checklist-reminders"><summary>Na co nezapomenout</summary>'+missing.filter(s=>checklistReminderLabels[s.id]).map(s=>'<p>'+esc(checklistReminderLabels[s.id])+'</p>').join('')+'</details>':'')+
 (manage&&data.exceptions?.length?'<details class="checklist-reminders"><summary>Historie výjimek</summary>'+data.exceptions.map(e=>'<article class="note-box"><p><strong>'+esc(new Date(e.at).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'}))+'</strong></p><p data-no-i18n>'+esc(e.reason)+'</p><p>'+e.stepIds.map(id=>esc(items.find(i=>i.id===id)?.label||id)).join(' · ')+'</p></article>').join('')+'</details>':'')+
 '<div class="actions"><button class="btn small" type="button" data-checklist-refresh>Obnovit kontrolu</button>'+
 (write&&missing.length?'<button class="btn small" type="button" data-checklist-remind>Přidat připomenutí</button>':'')+
 (manage&&data.canOverride&&missing.length?'<button class="btn small" type="button" data-checklist-exception>Udělit odůvodněnou výjimku</button>':'')+
 (manage&&allowConfigure?'<button class="btn small" type="button" data-checklist-configure>Nastavit povinné kroky</button>':'')+
 '</div><p role="status" data-checklist-message></p><div data-checklist-editor></div></div>';
}
export function checklistMayFinish(progress){return !!progress?.canComplete;}
export async function readChecklistProgress(db,job,{signal}={}){return db.request(jobPath(job.id),{forceNetwork:true,signal});}

export function mountChecklistProgress(root,{job,db,getSession,esc,toast=()=>{},signal,onNavigate=()=>{},onProgress=()=>{},allowConfigure=false,compact=false,initial=null,autoRemind=false,duringCloseout=false}){
 if(!root)return;
 const who=viewer(getSession),manage=()=>canManage(getSession),write=()=>canWrite(getSession);
 let progress=initial,generation=0,saving=false,reminded=false;
 const live=()=>{if(viewer(getSession)!==who||signal?.aborted){if(root.isConnected)root.replaceChildren();return false;}return root.isConnected;};
 const request=(path,method,body)=>db.request(path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body),signal});
 const showMessage=(message,problem=false)=>{const host=root.querySelector('[data-checklist-message]');if(host){host.textContent=message;host.className=problem?'form-message':'';}};
 function render(){
  if(!live())return;root.innerHTML=checklistProgressMarkup(progress,esc,{manage:manage(),write:write(),allowConfigure,compact,job,duringCloseout,workerMobile:!manage()&&getSession()?.user?.role==='worker'&&typeof matchMedia==='function'&&matchMedia('(max-width:720px)').matches});
  if(!progress)return;onProgress(progress);if(autoRemind&&write()&&progress.missing?.length&&!reminded){reminded=true;request(jobPath(job.id)+'/remind','POST',{operationId:crypto.randomUUID()}).catch(()=>{});}
  root.querySelector('[data-checklist-refresh]')?.addEventListener('click',load);
  root.querySelectorAll('[data-checklist-step]').forEach(b=>{b.onclick=()=>{const step=(progress.items||[]).filter(i=>i.required)[Number(b.dataset.checklistStep)];if(step&&live())Promise.resolve(onNavigate(step)).catch(e=>showMessage(e.message,true));};});
  root.querySelector('[data-checklist-remind]')?.addEventListener('click',remind);
  root.querySelector('[data-checklist-exception]')?.addEventListener('click',exceptionEditor);
  root.querySelector('[data-checklist-configure]')?.addEventListener('click',rulesEditor);
 }
 async function load(){
  if(!live()||saving)return;const ticket=++generation;
  if(!progress)render();
  try{const next=await readChecklistProgress(db,job,{signal});if(!live()||ticket!==generation)return;progress=next;render();}
  catch(e){if(!live()||ticket!==generation)return;progress=null;onProgress(null);root.innerHTML='<p role="alert" class="form-message">'+esc(e.message)+'</p><button type="button" class="btn small" data-checklist-retry>Obnovit kontrolu</button>';root.querySelector('[data-checklist-retry]').onclick=load;}
 }
 async function remind(){
  if(!write()||!live()||saving)return;
  const button=root.querySelector('[data-checklist-remind]');saving=true;button.disabled=true;
  try{await request(jobPath(job.id)+'/remind','POST',{operationId:crypto.randomUUID()});if(live())showMessage('Připomenutí je v upozorněních. Stejný den se nevytvoří podruhé.');}
  catch(e){if(live())showMessage(e.message,true);}finally{saving=false;if(button.isConnected)button.disabled=false;}
 }
 function exceptionEditor(){
  if(!manage()||!progress?.canOverride||saving)return;
  const host=root.querySelector('[data-checklist-editor]'),missing=progress.missing||[],operationId=crypto.randomUUID();
  host.innerHTML='<section class="note-box"><h4>Odůvodněná výjimka správce</h4><p>Vyberte pouze kroky, které skutečně nelze splnit. Výjimka se zapíše do historie této revize zakázky.</p>'+
   missing.map((s,i)=>'<label class="field"><span><input type="checkbox" data-waive-step="'+i+'"> '+stepLabel(s,esc)+'</span></label>').join('')+
   '<label class="field">Důvod výjimky<textarea data-waive-reason maxlength="1000"></textarea></label><p data-editor-message role="alert" class="form-message"></p><div class="actions"><button class="btn primary" type="button" data-waive-save>Zapsat výjimku</button><button class="btn" type="button" data-editor-cancel>Zrušit</button></div></section>';
  const button=host.querySelector('[data-waive-save]');let attempted=null;
  host.querySelector('[data-editor-cancel]').onclick=()=>{if(!saving)host.replaceChildren();};
  button.onclick=async()=>{if(!live()||!manage()||saving)return;const reason=host.querySelector('[data-waive-reason]').value.trim(),stepIds=[...host.querySelectorAll('[data-waive-step]:checked')].map(e=>missing[Number(e.dataset.waiveStep)]?.id).filter(Boolean),msg=host.querySelector('[data-editor-message]');
   if(!reason||!stepIds.length){msg.textContent='Vyberte kroky a uveďte důvod výjimky.';return;}const payload={operationId,reason,stepIds,jobVersion:progress.jobVersion,policyVersion:progress.policyVersion};if(attempted&&JSON.stringify(attempted)!==JSON.stringify(payload)){msg.textContent='Výsledek předchozího uložení není jistý. Obnovte kontrolu před další výjimkou.';return;}attempted=payload;saving=true;button.disabled=true;
   try{progress=await request(jobPath(job.id)+'/exception','POST',payload);if(!live())return;render();showMessage('Výjimka byla zaznamenána.');}
   catch(e){if(live()&&host.isConnected){msg.textContent=e.message;if(e.status>=400&&e.status<500&&e.status!==409)attempted=null;}}finally{saving=false;if(button.isConnected)button.disabled=false;}
  };
 }
 async function rulesEditor(){
  if(!manage()||!allowConfigure||saving||!live())return;
  const host=root.querySelector('[data-checklist-editor]'),route='/api/checklists/completion-rules?discipline='+encodeURIComponent(job.discipline||'irrigation')+'&jobType='+encodeURIComponent(job.jobType||'service');
  host.innerHTML='<p role="status">Načítám pravidla dokončení…</p>';
  try{
   const rules=await db.request(route,{forceNetwork:true,signal});if(!live()||!host.isConnected)return;
   host.innerHTML='<section class="note-box"><h4>Povinné kroky podle firmy a druhu zakázky</h4><p>Změna pravidel platí pro všechny zakázky stejné firmy a druhu. Zkontrolujte požadavky před uložením.</p>'+
    (rules.options||[]).map((s,i)=>'<label class="field"><span><input type="checkbox" data-rule-option="'+i+'" '+(rules.required.includes(s.id)?'checked':'')+'> '+stepLabel(s,esc)+'</span></label>').join('')+
    '<p role="alert" class="form-message" data-editor-message></p><div class="actions"><button type="button" class="btn primary" data-rule-save>Uložit povinné kroky</button><button class="btn" type="button" data-editor-cancel>Zrušit</button></div></section>';
   host.querySelector('[data-editor-cancel]').onclick=()=>{if(!saving)host.replaceChildren();};
   const btn=host.querySelector('[data-rule-save]');btn.onclick=async()=>{if(!live()||!manage()||saving)return;saving=true;btn.disabled=true;try{await request(route,'PUT',{version:rules.version,required:[...host.querySelectorAll('[data-rule-option]:checked')].map(e=>rules.options[Number(e.dataset.ruleOption)].id)});saving=false;await load();if(live())showMessage('Povinné kroky uloženy.');}catch(e){if(live()&&host.isConnected)host.querySelector('[data-editor-message]').textContent=e.message;}finally{saving=false;if(btn.isConnected)btn.disabled=false;}};
  }catch(e){if(live()&&host.isConnected)host.textContent=e.message;}
 }
 if(initial)render();else load();
 return {refresh:load,get value(){return progress;},mayFinish:()=>checklistMayFinish(progress)};
}

export function mountChecklistRuleSettings(root,{db,getSession,esc,toast=()=>{},jobTypes=[]}){
 if(!root||!canManage(getSession))return;
 const who=viewer(getSession),live=()=>root.isConnected&&viewer(getSession)===who&&canManage(getSession),companies={irrigation:'Dr. Závlaha',garden:'Dr. Garden'},declared=getSession()?.workspace?.disciplines||[],permitted=Array.isArray(declared)&&declared.length?declared:Object.keys(companies),selected=getSession()?.workspace?.selectedDiscipline;
 const types=[...BUILTIN_JOB_KINDS,...jobTypes.filter(k=>!BUILTIN_JOB_KINDS.some(t=>t.id===k.id))];
 let generation=0,busy=false;
 root.innerHTML='<details class="storage-card"><summary>Povinné kroky k dokončení zakázky</summary><p>Pravidla jsou oddělená podle firmy a druhu zakázky. Nezaškrtnuté kroky nebrání dokončení.</p><label class="field">Firma<select data-rules-company>'+Object.entries(companies).filter(([id])=>permitted.includes(id)).map(([id,label])=>'<option value="'+id+'" '+(selected===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label class="field">Druh zakázky<select data-rules-kind>'+types.map(k=>'<option value="'+esc(k.id)+'">'+esc(k.label)+'</option>').join('')+'<option value="custom">Vlastní druh zakázky</option></select></label><label class="field" data-rules-custom-label hidden>Identifikátor vlastního druhu<input data-rules-custom maxlength="41" pattern="[a-z][a-z0-9\-]*"></label><button class="btn" type="button" data-rules-load>Načíst povinné kroky</button><div data-rules-result></div></details>';
 const company=root.querySelector('[data-rules-company]'),kind=root.querySelector('[data-rules-kind]'),custom=root.querySelector('[data-rules-custom]'),host=root.querySelector('[data-rules-result]');
 const selection=()=>[company.value,kind.value==='custom'?custom.value.trim():kind.value];
 const clear=()=>{generation++;host.replaceChildren();};
 kind.onchange=()=>{root.querySelector('[data-rules-custom-label]').hidden=kind.value!=='custom';clear();};company.onchange=custom.oninput=clear;
 root.querySelector('[data-rules-load]').onclick=async()=>{
  if(!live()||busy)return;const ticket=++generation,[discipline,jobType]=selection(),path='/api/checklists/completion-rules?discipline='+encodeURIComponent(discipline)+'&jobType='+encodeURIComponent(jobType);
  if(!discipline||!jobType){host.textContent='Vyberte firmu a druh zakázky.';return;}
  host.innerHTML='<p role="status">Načítám pravidla dokončení…</p>';
  try{
   const rules=await db.request(path,{forceNetwork:true});if(!live()||ticket!==generation)return;
   host.innerHTML=(rules.options||[]).map((s,i)=>'<label class="field"><span><input type="checkbox" data-global-rule="'+i+'" '+(rules.required.includes(s.id)?'checked':'')+'> '+stepLabel(s,esc)+'</span></label>').join('')+'<p role="alert" class="form-message" data-global-rules-message></p><button type="button" class="btn primary" data-global-rules-save>Uložit povinné kroky</button>';
   const button=host.querySelector('[data-global-rules-save]');button.onclick=async()=>{if(!live()||busy||ticket!==generation)return;busy=true;button.disabled=true;try{await db.request(path,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({version:rules.version,required:[...host.querySelectorAll('[data-global-rule]:checked')].map(e=>rules.options[Number(e.dataset.globalRule)].id)})});if(live()&&ticket===generation){toast('Povinné kroky uloženy.');busy=false;root.querySelector('[data-rules-load]').click();}}catch(e){if(live()&&ticket===generation)host.querySelector('[data-global-rules-message]').textContent=e.message;}finally{busy=false;if(button.isConnected)button.disabled=false;}};
  }catch(e){if(live()&&ticket===generation)host.textContent=e.message;}
 };
}
