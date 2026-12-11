import {getLocale} from './i18n.js?v=customer-mail-storage-v1';
import {attendanceInstant,attendanceLocal} from './attendance-model.js?v=workspace-roles-v1';
import {workspaceBadge} from './workspace-ui.js?v=company-reports-v41';

const kinds={call:'Telefonát',meeting:'Schůzka',note:'Interní poznámka',task:'Další krok',offer:'Nabídka',email_draft:'Koncept e-mailu',inquiry:'Poptávka',job:'Založení zakázky',planned_visit:'Plánovaná návštěva',work:'Provedená práce',document:'Dokument',invoice:'Faktura a pohledávka',payment:'Úhrada',service:'Servisní historie',system_email:'Systémový e-mail',mail_in:'Příchozí e-mail',mail_out:'Odchozí e-mail'};
const states={planned:'Plánováno',completed:'Provedeno',draft:'Koncept',recorded_sent:'Evidováno jako odeslané',accepted:'Přijato',rejected:'Odmítnuto',provider_accepted:'Poskytovatel přijal zprávu',paid:'Zaplaceno',open:'Otevřeno',void:'Stornováno',in_progress:'Probíhá',approved:'Schváleno',submitted:'Předáno',sent:'Odesláno',archived:'Archivováno',new:'Nová',quote_prep:'Příprava nabídky',quote_sent:'Nabídka odeslána',awaiting:'Čeká na odpověď'};
const companies={irrigation:'Závlaha',garden:'Garden',both:'Obojí'};
const actions={call:'Zapsat telefonát',meeting:'Zapsat schůzku',note:'Interní poznámka',task:'Naplánovat další krok',offer:'Evidovat nabídku',email_draft:'Napsat e-mail'};
const manual=Object.keys(actions);
const editStates={call:['completed'],meeting:['planned','completed'],note:['completed'],task:['planned','completed'],offer:['draft','recorded_sent','accepted','rejected'],email_draft:['draft']};
const ccDate=(at,dateOnly=false)=>new Intl.DateTimeFormat(getLocale(),{timeZone:'Europe/Prague',dateStyle:'medium',...(dateOnly?{}:{timeStyle:'short'})}).format(new Date(at));
const ccMoney=minor=>new Intl.NumberFormat(getLocale(),{style:'currency',currency:'CZK'}).format(minor/100);
function ccOptions(items,esc,selected){return items.map(([value,label])=>`<option value="${esc(value)}"${selected===value?' selected':''}>${esc(label)}</option>`).join('');}
function ccSourceOptions(items,esc){return items.map(x=>`<option data-no-i18n value="${esc(x.id)}">${esc(x.title||x.number||x.name||x.id)}</option>`).join('');}
export function customerCommunicationMarkup(){return '<div class="customer-communication" data-customer-communication><p class="mini-empty">Historie a komunikace se načtou po otevření.</p></div>';}
export function communicationEventsMarkup(events,esc){
 return events.length?events.map(e=>{
  const extra=e.extra||{},button=(kind,id,label)=>`<button type="button" class="btn small" data-cc-link="${kind}" data-id="${esc(id)}">${label}</button>`;
  const displayState=states[e.state]||'';
  const links=(e.jobId?button(e.type==='payment'?'payments':e.type==='invoice'?'invoices':'job',e.jobId,'Otevřít zakázku'):'')+(e.inquiryId?button('inquiry',e.inquiryId,'Otevřít poptávku'):'')+(e.type==='document'&&e.jobId&&e.eventId.startsWith('form:')?button('document',e.jobId,'Otevřít dokumenty'):'')+(e.type==='system_email'&&e.jobId?button('protocol-email',e.sourceId,'Otevřít PDF'):'')+(e.type==='invoice'&&extra.invoiceFile?button('invoice-file',e.sourceId,'Otevřít PDF'):'')+(e.gardenId&&!e.jobId&&!e.inquiryId?button('garden',e.gardenId,'Otevřít zahradu'):'')+(extra.mailboxId?button('customer-mail',e.sourceId,'Otevřít e-mail'):'')+(manual.includes(e.type)?button('edit',e.sourceId,'Upravit záznam'):'');
  return `<article class="cc-row" data-cc-event="${esc(e.eventId)}"><div class="cc-meta"><strong>${esc(kinds[e.type]||'Událost')}</strong>${workspaceBadge(e.discipline==='both'?['irrigation','garden']:['irrigation','garden'].includes(e.discipline)?e.discipline:null,esc)}<time data-no-i18n datetime="${new Date(e.at).toISOString()}">${esc(ccDate(e.at,e.dateOnly))}</time></div><h4 data-no-i18n>${esc(e.title)}</h4>${displayState?'<span class="role-pill">'+esc(displayState)+'</span>':''}${e.actor?'<small data-no-i18n>'+esc(e.actor)+'</small>':''}${e.content?'<p data-no-i18n class="cc-content">'+esc(e.content)+'</p>':''}${extra.participants?'<p>Účastníci: <span data-no-i18n>'+esc(extra.participants)+'</span></p>':''}${extra.recipients?.length?'<p>Příjemci: <span data-no-i18n>'+esc(extra.recipients.join(', '))+'</span></p>':''}${extra.cc?.length?'<p>Kopie: <span data-no-i18n>'+esc(extra.cc.join(', '))+'</span></p>':''}${extra.assignee?'<p>Odpovídá: <span data-no-i18n>'+esc(extra.assignee)+'</span></p>':''}${extra.nextDueAt!=null?'<p>Termín dalšího kroku: <span data-no-i18n>'+esc(ccDate(extra.nextDueAt))+'</span></p>':''}${Number.isSafeInteger(extra.amountMinor)?'<p>Částka: <strong data-no-i18n>'+esc(ccMoney(extra.amountMinor))+'</strong></p>':''}${Number.isSafeInteger(extra.paidMinor)?'<p>Uhrazeno: <span data-no-i18n>'+esc(ccMoney(extra.paidMinor))+'</span></p>':''}${extra.endAt?'<p>Konec práce: <span data-no-i18n>'+esc(ccDate(extra.endAt))+'</span></p>':''}${links?'<div class="actions cc-source-actions">'+links+'</div>':''}</article>`;
 }).join(''):'<p class="mini-empty">Žádná komunikace ani události v tomto výběru.</p>';
}
export function bindCustomerCommunication({host,customerId,db,esc,modal,actor,getSession,toast}){
 if(!host||host.dataset.ccBound)return;
 host.dataset.ccBound='1';
 const section=host.closest('details'),who=actor(),controller=new AbortController(),signal=controller.signal;
 const live=()=>host.isConnected&&!signal.aborted&&actor()===who&&getSession()?.permissions.manage&&!getSession()?.rolePreview?.active;
 const base='/api/customers/'+encodeURIComponent(customerId)+'/communication';
 let loaded=false,loading=false,choices=null,events=[],nextCursor=null,composeId=null,composeOp=null,composeVersion=0,changed=false,saving=false;
 function clearSensitive(){if(host.isConnected)host.replaceChildren();controller.abort();}
 for(const ev of ['close','dialog-view-changing'])modal.addEventListener(ev,()=>controller.abort(),{once:true,signal});
 // Never keep this data in the offline directory cache or after a role/session change.
 window.addEventListener('offline',()=>{if(host.isConnected){host.querySelector('[data-cc-items]')?.replaceChildren();host.querySelector('[data-cc-mail]')?.replaceChildren();const status=host.querySelector('[data-cc-status]');if(status)status.textContent='Komunikace vyžaduje internet.';loaded=false;}},{signal});
 window.addEventListener('online',()=>{if(live()&&section?.open)load(false);},{signal});
 const field=(label,inner)=>'<label class="field">'+label+inner+'</label>';
 const filterMarkup=()=>`<details class="cc-filter"><summary>Filtry historie</summary><form data-cc-filters class="cc-grid">${field('Druh události','<select name="type">'+ccOptions([['all','Všechny události'],...Object.entries(kinds)],esc)+'</select>')}${field('Firma','<select name="company">'+ccOptions([['all','Všechny firmy'],...Object.entries(companies)],esc)+'</select>')}${field('Zakázka','<select name="job"><option value="">Všechny zakázky</option>'+ccSourceOptions(choices.jobs,esc)+'</select>')}${field('Poptávka','<select name="inquiry"><option value="">Všechny poptávky</option>'+ccSourceOptions(choices.inquiries,esc)+'</select>')}${field('Místo','<select name="garden"><option value="">Všechna místa</option>'+ccSourceOptions(choices.gardens,esc)+'</select>')}${field('Od','<input type="date" name="from">')}${field('Do','<input type="date" name="through">')}<button class="btn primary" type="submit">Použít filtry</button></form></details>`;
 function initMarkup(){
  host.innerHTML='<div class="cc-actions">'+Object.entries(actions).map(([kind,label])=>`<button type="button" class="btn ${kind==='email_draft'?'primary':''}" data-cc-new="${kind}">${esc(label)}</button>`).join('')+'</div><div data-cc-compose hidden></div><div data-cc-mail hidden></div>'+filterMarkup()+'<p class="mini-empty" role="status" data-cc-status></p><div class="cc-items" data-cc-items></div><button type="button" class="btn small" data-cc-more hidden>Načíst další události</button>';
  host.querySelector('[data-cc-filters]').onsubmit=e=>{e.preventDefault();load(false);};
 }
 function paint(){
  if(!live())return;
  host.querySelector('[data-cc-items]').innerHTML=communicationEventsMarkup(events,esc);
  host.querySelector('[data-cc-more]').hidden=!nextCursor;
  host.querySelector('[data-cc-status]').textContent='';
 }
 async function load(more=false){
  if(!live()||loading)return;
  if(!navigator.onLine){
   if(!loaded)host.innerHTML='<p class="mini-empty">Komunikace vyžaduje internet.</p><button type="button" class="btn" data-cc-refresh>Obnovit</button>';
   return;
  }
  loading=true;
  const params=new URLSearchParams();if(!choices)params.set('choices','1');
  const filters=host.querySelector('[data-cc-filters]');if(filters)for(const [key,value]of new FormData(filters))if(value&&value!=='all')params.set(key,String(value));
  if(more&&nextCursor)params.set('after',nextCursor);
  if(!choices)host.innerHTML='<p role="status" class="mini-empty">Načítám historii komunikace…</p>';
  else host.querySelector('[data-cc-status]').textContent='Načítám historii komunikace…';
  try{
   const data=await db.request(base+'?'+params,{forceNetwork:true,signal});if(!live())return;
   if(!choices){choices=data.choices;initMarkup();}
   events=more?[...events,...data.events.filter(e=>!events.some(p=>p.eventId===e.eventId))]:data.events;nextCursor=data.nextCursor;loaded=true;paint();
  }catch(error){
   if(!live())return;
   if([401,403,404,409].includes(error.status)){clearSensitive();return;}
   let status=host.querySelector('[data-cc-status]');if(!status){host.innerHTML='<p role="alert" data-cc-status></p><button type="button" class="btn" data-cc-refresh>Obnovit</button>';status=host.querySelector('[data-cc-status]');}
   status.textContent=error.message;
  }finally{loading=false;}
 }
 function keepComposer(){return !changed&&!saving||!saving&&confirm('Zahodit neuložený záznam komunikace?');}
 function hideComposer(){const c=host.querySelector('[data-cc-compose]');c.hidden=true;c.replaceChildren();changed=false;composeId=null;}
 function chooseMarkup(name,label,items,selected){
  return field(label,'<select name="'+name+'"><option value="">Bez vazby</option>'+items.map(x=>`<option data-no-i18n value="${esc(x.id)}"${selected===x.id?' selected':''}>${esc(x.title||x.number||x.name||x.id)}</option>`).join('')+'</select>');
 }
 function openComposer(kind,existing=null){
  if(!live()||!choices||!manual.includes(kind)||!keepComposer())return;
  const c=host.querySelector('[data-cc-compose]'),now=attendanceLocal(Date.now()),state=existing?.state||editStates[kind][0],preferred=getSession()?.workspace?.selectedDiscipline;
  const discipline=existing?.discipline||choices.companies.includes(preferred)&&preferred||choices.companies[0]||'irrigation';
  composeId=existing?.id||crypto.randomUUID();composeOp=crypto.randomUUID();composeVersion=existing?.version||0;
  const date=existing?attendanceLocal(existing.occurredAt):now;
  const senderHint=kind==='email_draft'?'<p class="note-box">E-mailová schránka zatím není připojena. Uloží se pouze váš soukromý koncept, žádný e-mail se neodešle.</p>':'';
  c.innerHTML=`<form data-cc-form><h3>${esc(actions[kind])}</h3>${senderHint}<div class="cc-grid">${field('Firma','<select required name="discipline">'+ccOptions(choices.companies.map(key=>[key,companies[key]]),esc,discipline)+'</select>')}${field('Datum a čas','<input type="datetime-local" required name="occurredAt" value="'+esc(date)+'">')}${field('Stav','<select name="state">'+ccOptions(editStates[kind].map(key=>[key,states[key]]),esc,state)+'</select>')}</div>${kind==='email_draft'?field('Příjemci (oddělení čárkou)','<input type="text" name="recipients" maxlength="1000" value="'+esc(existing?.recipients?.join(', ')||choices.customerEmail||'')+'">')+field('Kopie','<input type="text" name="cc" maxlength="1000" value="'+esc(existing?.cc?.join(', ')||'')+'">'):''}${field(kind==='email_draft'?'Předmět':'Název záznamu','<input required name="subject" maxlength="200" value="'+esc(existing?.subject||'')+'">')}${field(kind==='email_draft'?'Text e-mailu':'Obsah a výsledek','<textarea name="content" rows="4" maxlength="12000">'+esc(existing?.content||'')+'</textarea>')}${kind==='call'||kind==='meeting'?field('Účastníci','<input name="participants" maxlength="500" value="'+esc(existing?.participants||'')+'">'):''}<details ${existing?.assigneeId||kind==='task'?'open':''}><summary>Vazby a odpovědnost</summary><div class="cc-grid">${chooseMarkup('jobId','Zakázka',choices.jobs,existing?.jobId)}${chooseMarkup('inquiryId','Poptávka',choices.inquiries,existing?.inquiryId)}${chooseMarkup('gardenId','Místo',choices.gardens,existing?.gardenId)}${chooseMarkup('contactId','Kontaktní osoba',choices.contacts,existing?.contactId)}${chooseMarkup('assigneeId','Odpovědná osoba',choices.members,existing?.assigneeId)}${field('Termín dalšího kroku','<input type="datetime-local" name="nextDueAt" value="'+esc(existing?.nextDueAt?attendanceLocal(existing.nextDueAt):'')+'">')}</div></details><p class="form-message" role="alert" data-cc-message></p><div class="actions cc-compose-buttons"><button type="button" class="btn" data-cc-cancel>Zrušit</button><button class="btn primary" type="submit">${kind==='email_draft'?'Uložit koncept':'Uložit záznam'}</button></div></form>`;
  c.hidden=false;const form=c.querySelector('form');changed=false;
  form.addEventListener('input',()=>{changed=true;},{signal});
  form.onsubmit=async e=>{
   e.preventDefault();if(!live()||saving)return;
   const get=n=>form.elements[n]?.value||'',message=form.querySelector('[data-cc-message]'),freeze=v=>{saving=v;for(const el of form.elements)el.disabled=v;};
   const list=n=>get(n).split(/[;,]/).map(v=>v.trim()).filter(Boolean);
   let value;try{value={version:composeVersion,operationId:composeOp,kind,discipline:get('discipline'),occurredAt:attendanceInstant(get('occurredAt')),state:get('state'),subject:get('subject'),content:get('content'),participants:get('participants'),recipients:list('recipients'),cc:list('cc'),contactId:get('contactId')||null,gardenId:get('gardenId')||null,inquiryId:get('inquiryId')||null,jobId:get('jobId')||null,assigneeId:get('assigneeId')||null,nextDueAt:get('nextDueAt')?attendanceInstant(get('nextDueAt')):null};}catch(error){message.textContent=error.message;return;}
   freeze(true);message.textContent='';
   try{
    await db.request(base+'/'+encodeURIComponent(composeId),{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(value),forceNetwork:true,signal});if(!live())return;
    changed=false;hideComposer();toast(kind==='email_draft'?'Koncept byl uložen.':'Komunikace je uložená.');await load(false);
   }catch(error){
    if(!live())return;
    if([401,403].includes(error.status)){clearSensitive();return;}
    // Keep the same ID and operation after an ambiguous failure. No auto retry.
    message.textContent=error.status?error.message:'Uložení se nepodařilo. Rozepsaný text zůstal ve formuláři.';
   }finally{if(form.isConnected)freeze(false);else saving=false;}
  };
  form.elements.subject.focus({preventScroll:true});c.scrollIntoView({block:'nearest'});
 }
 modal.querySelector('[data-close]')?.addEventListener('click',e=>{if(live()&&!keepComposer()){e.preventDefault();e.stopImmediatePropagation();}},{capture:true,signal});
 modal.addEventListener('cancel',e=>{if(live()&&!keepComposer())e.preventDefault();},{signal});
 host.addEventListener('click',async e=>{
  if(!live())return;const target=e.target.closest('button');if(!target)return;
  if(target.hasAttribute('data-cc-refresh'))return load();
  if(target.hasAttribute('data-cc-more'))return load(true);
  if(target.dataset.ccNew)return openComposer(target.dataset.ccNew);
  if(target.hasAttribute('data-cc-cancel')){if(keepComposer())hideComposer();return;}
  const link=target.dataset.ccLink,id=target.dataset.id;
  if(!link||!id)return;
  if(link!=='edit'&&!keepComposer())return;
  if(link==='edit'){
   try{const result=await db.request(base+'/'+encodeURIComponent(id),{forceNetwork:true,signal});if(live())openComposer(result.activity.kind,result.activity);}catch(err){if(live())toast(err.message,true);}
   return;
  }
  if(link==='customer-mail'){
   const event=events.find(item=>item.sourceId===id&&item.extra?.mailboxId);
   if(!event)return;
   const panel=host.querySelector('[data-cc-mail]');
   try{
    const detail=await db.request('/api/customer-mailboxes/'+encodeURIComponent(event.extra.mailboxId)+'/messages/'+encodeURIComponent(id),{forceNetwork:true,signal});
    if(!live()||!navigator.onLine||detail.message.customerId!==customerId)return;
    const {message,attachments}=detail;
    panel.innerHTML='<section class="cc-row"><button type="button" class="btn" data-cc-mail-close>Zavřít</button><h4 data-no-i18n>'+esc(message.subject)+'</h4><p>Odesílatel: <span data-no-i18n>'+esc(message.from)+'</span></p><p>Příjemci: <span data-no-i18n>'+esc(message.to.join(', '))+'</span></p><p data-no-i18n class="cc-content">'+esc(message.text)+'</p>'+attachments.map(a=>'<p data-no-i18n>'+esc(a.name)+'</p>').join('')+'</section>';
    if(detail.canSendPilot){
     const path='/api/customer-mailboxes/'+encodeURIComponent(event.extra.mailboxId)+'/messages/'+encodeURIComponent(id)+'/pilot-reply';
     const section=panel.querySelector('section');
     section.insertAdjacentHTML('beforeend','<form data-cc-test-reply><label class="field">Testovací odpověď<textarea name="text" required maxlength="4000" rows="3"></textarea></label><p role="status"></p><button class="btn primary" type="submit">Odeslat testovací odpověď</button></form>');
     const form=section.querySelector('form'),operationId=crypto.randomUUID();
     form.onsubmit=async ev=>{
      ev.preventDefault();if(!live()||!navigator.onLine||form.dataset.sent||!form.elements.text.value.trim())return;
      if(!confirm('Odeslat odpověď na schválenou testovací adresu?'))return;
      form.dataset.sent='1';const text=form.elements.text.value;for(const el of form.elements)el.disabled=true;
      const status=form.querySelector('[role=status]');
      try{
       const sent=await db.request(path,{forceNetwork:true,signal,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({operationId,text,confirm:true})});
       if(live()&&form.isConnected)status.textContent=sent.state==='archive_pending'?'Poštovní server zprávu přijal. Uložení do odeslané pošty se zatím nepodařilo.':'Poštovní server přijal testovací zprávu.';
      }catch(error){if(live()&&form.isConnected)status.textContent=error.message;}
     };
    }
    panel.hidden=false;panel.querySelector('[data-cc-mail-close]').onclick=()=>{panel.replaceChildren();panel.hidden=true;target.focus();};
    panel.querySelector('[data-cc-mail-close]').focus();
   }catch(error){panel.replaceChildren();panel.hidden=true;if(live())toast(error.message,true);}
   return;
  }
  if(link==='inquiry')document.dispatchEvent(new CustomEvent('open-linked-inquiry',{detail:{id}}));
  else if(link==='garden')document.dispatchEvent(new CustomEvent('open-linked-garden',{detail:{id}}));
  else if(link==='document')document.dispatchEvent(new CustomEvent('open-documents',{detail:{jobId:id}}));
  else if(link==='protocol-email'){const event=events.find(item=>item.type==='system_email'&&item.sourceId===id);if(event?.jobId)document.dispatchEvent(new CustomEvent('open-attachment-preview',{detail:{url:'/api/jobs/'+encodeURIComponent(event.jobId)+'/protocol-emails/'+encodeURIComponent(id)+'/pdf',filename:event.title,trigger:target}}));}
  else if(link==='invoice-file')document.dispatchEvent(new CustomEvent('open-attachment-preview',{detail:{url:'/api/office-finance/'+encodeURIComponent(id)+'/invoice-file',filename:'Faktura',trigger:target}}));
  else document.dispatchEvent(new CustomEvent('open-linked-job',{detail:{id,view:link==='job'?'overview':link}}));
 },{signal});
 section?.addEventListener('toggle',()=>{if(section.open&&!loaded&&!loading)load();},{signal});
 if(section?.open)load();
}
