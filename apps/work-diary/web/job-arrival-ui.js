export function arrivalWorkers(snapshot,actor,jobId){
 const rows=(snapshot.states||[]).filter(s=>s.assigned&&(snapshot.canManage||s.userId===actor));
 const travelling=rows.filter(s=>s.active?.jobId===jobId&&s.active.kind==='travel');
 const defaults=new Set((travelling.length?travelling:rows.filter(s=>s.userId===actor)).map(s=>s.userId));
 return {rows,defaults};
}
// Load the time snapshot before creating a command: a closed accordion has not
// populated the offline/version cache yet. Never hide a failed arrival in it.
export async function openJobArrival({job,db,getSession,showModal,modal,esc,guardDialog,bindBack,onStarted}){
 const actor=getSession()?.user?.id;
 showModal('Jsem na místě',`<form data-jobs-dialog data-arrival-form><h3 data-no-i18n>${esc(job.customerName||job.title)}</h3><div data-arrival-people role="status">Načítám pracovníky…</div><p class="form-message" role="alert"></p><div class="modal-actions"><button class="btn primary" type="submit" disabled>Začít práci</button><button class="btn" type="button" data-arrival-retry hidden>Zkusit znovu</button></div></form>`);
 const form=modal.querySelector('[data-arrival-form]'),guard=guardDialog(form),people=form.querySelector('[data-arrival-people]'),message=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]'),retry=form.querySelector('[data-arrival-retry]');
 bindBack(guard);
 const live=()=>form.isConnected&&!guard.closed()&&actor===getSession()?.user?.id;
 let snapshot=null,saving=false;
 const load=async()=>{if(saving)return;submit.disabled=true;retry.hidden=true;message.textContent='';people.textContent='Načítám pracovníky…';try{
  const value=await db.jobTime(job.id,navigator.onLine);if(!live())return;snapshot=value;
  const {rows,defaults}=arrivalWorkers(value,actor,job.id);
  if(!value.canWrite||!rows.length)throw Error('K zahájení práce není přiřazený žádný dostupný pracovník. Obraťte se na vedoucího.');
  people.removeAttribute('role');people.innerHTML='<p>Kdo začíná práci na zakázce?</p>'+rows.map(s=>`<label class="field"><span><input type="checkbox" name="worker" value="${esc(s.userId)}" ${defaults.has(s.userId)?'checked':''}> <span data-no-i18n>${esc(s.name)}</span></span></label>`).join('');submit.disabled=false;
 }catch(e){if(live()){snapshot=null;people.textContent='Práci se zatím nepodařilo zahájit.';message.textContent=e.message;retry.hidden=false;}}};
 retry.onclick=load;
 form.onsubmit=async e=>{e.preventDefault();if(saving||!snapshot||!live())return;const userIds=[...form.querySelectorAll('[name=worker]:checked')].map(e=>e.value);if(!userIds.length){message.textContent='Vyberte alespoň jednoho pracovníka.';return;}saving=true;guard.setSaving(true);message.textContent='Zahajuji práci…';try{
  let result;try{result=await db.jobTimeAction(job.id,{action:'work',userIds});}catch(error){if(error.code!=='job_time_switch'||!confirm(error.message))throw error;result=await db.jobTimeAction(job.id,{action:'work',userIds,allowSwitch:true});}
  if(!live())return;guard.saved();await onStarted(result);
 }catch(error){if(live())message.textContent=error.message;}finally{saving=false;if(live())guard.setSaving(false);}};
 await load();return form;
}
