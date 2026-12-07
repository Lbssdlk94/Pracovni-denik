import {bindDialogBack} from './view-back-stack.js';
import {attachFormDraft} from './form-drafts.js?v=draft-recovery-v1';
import {subToday} from './subscription-model.js?v=workspace-roles-v1';
// A short field form uses the same service report, sync queue and version checks.
export async function openQuickJobNote({id,db,esc,getSession,showModal,modal,toast,onSaved,onFull}){
 const who=getSession()?.user.id,entry=await db.serviceWork(id);if(who!==getSession()?.user.id)return;
 if(!entry?.snapshot||entry.conflict||entry.blocked){await onFull?.();return;}
 const report=entry.payload?.report||entry.snapshot.report||{},job=entry.snapshot.job;
 showModal('Zapsat práci a materiál',`<form data-jobs-dialog id="job-quick-note"><h3 data-no-i18n>${esc(job.title)}</h3><label class="field">Co jste udělali / poznámka k práci<textarea name="work" rows="5" maxlength="8000">${esc(report.work||'')}</textarea></label><label class="field">Spotřebovaný materiál<textarea name="material" rows="3" maxlength="4000">${esc(report.material||'')}</textarea></label><p class="mini-empty">Průběžný zápis. Závěrečný výkaz projdete při ukončení dnešní práce.</p><p class="form-message" role="alert"></p><div class="modal-actions"><button class="btn primary" type="submit">Uložit zápis</button><button class="btn" type="button" data-note-full>Další údaje a protokol</button></div></form>`);
 const form=modal.querySelector('form'),controller=new AbortController(),signal=controller.signal;let saving=false,dirty=false,closed=false;
 const draft=attachFormDraft({db,form,key:'quick-note:'+id,version:job.version,onRestored:()=>dirty=true});
 bindDialogBack(modal,{signal});
 const current=()=>!closed&&who===getSession()?.user.id&&form.isConnected;
 form.addEventListener('input',()=>dirty=true);const prevent=e=>{if(saving||dirty&&!confirm('Zavřít zápis? Rozepsané údaje zůstanou v zařízení.')){e.preventDefault();e.stopImmediatePropagation();}};
 modal.querySelector('[data-close]').addEventListener('click',prevent,{capture:true,signal});modal.addEventListener('cancel',prevent,{signal});for(const name of ['close','dialog-view-changing'])modal.addEventListener(name,()=>{closed=true;controller.abort();},{once:true,signal});
 form.querySelector('[data-note-full]').onclick=async()=>{if(dirty){toast('Nejdříve uložte rozepsaný zápis.');return;}await onFull?.();};
 form.onsubmit=async e=>{e.preventDefault();if(saving)return;saving=true;form.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=true);try{
  const saved=await db.saveServiceWork(id,{version:job.version,complete:false,finalizeReport:false,report:{...report,date:subToday(),work:form.elements.work.value,material:form.elements.material.value}},entry.photos||[]);
  if(!current())return;dirty=false;await draft.saved();modal.close();toast(saved?.pending?'Zápis uložený v telefonu, čeká na sdílení.':'Průběžný zápis uložen.');await onSaved?.();
 }catch(error){if(current())form.querySelector('.form-message').textContent=error.message;}finally{saving=false;if(current())form.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=false);}};
}
