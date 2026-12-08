import {interfaceIcon} from './interface-icons.js?v=close-controls-v57';
import {bindDialogBack} from './view-back-stack.js';
export function mountJobVisits({root,job,db,esc,getSession,modal,showModal,toast,onSaved,canLeave}){
 if(job.jobType!=='installation')return;
 const section=document.createElement('details');section.className='job-document-section';
 const visits=job.visits||[];
 section.innerHTML='<summary>'+interfaceIcon('calendar')+'<span><strong>Plánované návštěvy</strong><small>'+esc(visits.length?'Návštěvy · '+visits.length:'Vícedenní práce a přiřazení technici')+'</small></span>'+interfaceIcon('chevron')+'</summary><div data-visit-summary></div>';
 root.querySelector('.job-documentation')?.append(section);
 const content=section.querySelector('[data-visit-summary]');
 content.innerHTML=visits.length?visits.map(v=>'<p>'+esc(v.date+' · '+v.start+'–'+v.end)+'</p>').join(''):'<p class="mini-empty">Samostatný plán návštěv zatím není vyplněný.</p>';
 const mayManage=()=>getSession()?.permissions.manage&&!getSession()?.rolePreview?.active;
 if(!mayManage())return;
 const edit=document.createElement('button');edit.type='button';edit.className='btn';edit.dataset.editVisits='';edit.textContent='Upravit návštěvy';content.append(edit);
 edit.onclick=async()=>{
  if(!canLeave())return;
  try{
   const who=getSession()?.user.id;
   const {people}=await db.request('/api/jobs/people');if(!section.isConnected||who!==getSession()?.user.id||!mayManage())return;
   const team=people.filter(p=>(job.assignedTos||[job.assignedTo]).includes(p.id));
   if(!team.length){toast('Nejprve přiřaďte k zakázce pracovníky.',true);return;}
   const rows=visits.length?visits:[{date:job.dueDate||'',start:job.plannedStart||'08:00',end:'16:00',userId:team[0].id}];
   const row=v=>'<fieldset data-visit-row><label class="field">Datum<input type="date" name="date" required value="'+esc(v.date)+'"></label><div class="actions"><label class="field">Od<input type="time" name="start" required value="'+esc(v.start)+'"></label><label class="field">Do<input type="time" name="end" required value="'+esc(v.end)+'"></label></div><label class="field">Pracovník<select name="userId">'+team.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===v.userId?'selected':'')+' data-no-i18n>'+esc(p.name)+'</option>').join('')+'</select></label><button class="text-link" type="button" data-remove-visit>Odebrat návštěvu</button></fieldset>';
   showModal('Plán návštěv','<form id="visit-plan"><p>Jedna zakázka, samostatné termíny a pracovníci. Návštěvy nepočítají odpracované hodiny.</p><div data-visit-rows>'+rows.map(row).join('')+'</div><button type="button" class="btn" data-add-visit>Přidat návštěvu</button><p class="form-message" role="alert"></p><div class="actions"><button type="button" class="btn" data-visit-back>Zpět</button><button type="submit" class="btn primary">Uložit plán</button></div></form>');
   const form=modal.querySelector('#visit-plan'),controller=new AbortController();let dirty=false,saving=false;
   bindDialogBack(modal,{signal:controller.signal});modal.addEventListener('close',()=>controller.abort(),{once:true});modal.addEventListener('dialog-view-changing',()=>controller.abort(),{once:true});
   const leave=()=>!saving&&(!dirty||confirm('Opustit neuložený plán návštěv?'));
   form.addEventListener('input',()=>dirty=true);
   form.onclick=e=>{if(e.target.closest('[data-add-visit]')){form.querySelector('[data-visit-rows]').insertAdjacentHTML('beforeend',row({date:job.dueDate||'',start:'08:00',end:'16:00',userId:team[0].id}));dirty=true;}if(e.target.closest('[data-remove-visit]')){e.target.closest('[data-visit-row]').remove();dirty=true;}};
   modal.querySelector('[data-close]')?.addEventListener('click',e=>{if(!leave()){e.preventDefault();e.stopImmediatePropagation();}},{capture:true,signal:controller.signal});
   modal.addEventListener('cancel',e=>{if(!leave())e.preventDefault();},{signal:controller.signal});
   form.querySelector('[data-visit-back]').onclick=()=>{if(leave())onSaved();};
   form.onsubmit=async e=>{e.preventDefault();if(saving)return;const next=[...form.querySelectorAll('[data-visit-row]')].map(r=>Object.fromEntries(['date','start','end','userId'].map(k=>[k,r.querySelector('[name='+k+']').value])));saving=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);try{await db.request('/api/jobs/'+encodeURIComponent(job.id)+'/visits',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({version:job.version,visits:next})});dirty=false;await onSaved();}catch(e){if(form.isConnected)form.querySelector('.form-message').textContent=e.message;}finally{saving=false;if(form.isConnected)form.querySelectorAll('button').forEach(b=>b.disabled=false);}};
  }catch(e){toast(e.message,true);}
 };
}
