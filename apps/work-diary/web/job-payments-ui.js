// Records money already received; never invokes a card terminal, bank or payment gateway.
const money=v=>v==null?'—':new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'}).format(v/100);
const methods={cash:'Hotově',card:'Kartou',bank:'Bankovním převodem'};
const companies={irrigation:'Dr. Závlaha',garden:'Dr. Garden'};
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
const timestamp=value=>value?new Date(value).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'}):'—';
const scope=getSession=>JSON.stringify([getSession()?.user,getSession()?.workspace,getSession()?.rolePreview]);
const manage=getSession=>!!getSession()?.permissions?.manage&&!getSession()?.rolePreview?.active;
const write=getSession=>!!(getSession()?.permissions?.write||getSession()?.permissions?.manage)&&!getSession()?.rolePreview?.active;
const visible=getSession=>write(getSession);
const submit=(db,path,body,signal)=>db.request('/api/job-payments'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal});
const safeId=(value,esc)=>esc(value||'');
const text=(value,esc)=>'<span data-no-i18n>'+esc(value||'—')+'</span>';
const company=r=>companies[r.discipline]||'—';
const dateInput=(value,esc)=>'<input type="date" name="date" value="'+esc(value)+'" required>';
const table=(headers,rows,esc)=>'<div class="office-table-scroll office-responsive-records"><table class="office-table"><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+ (rows.length?rows.map(cells=>'<tr>'+cells.map((value,i)=>'<td data-label="'+esc(headers[i])+'">'+value+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+headers.length+'" class="office-empty">Žádné záznamy.</td></tr>')+'</tbody></table></div>';

export function paymentAmountMinor(value,{allowZero=false}={}){
 const s=String(value??'').trim().replace(',','.');
 if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('Částku zadejte nejvýše se dvěma desetinnými místy.');
 const [whole,fraction='']=s.split('.'),minor=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(minor)||minor>1e12||minor<0||(!allowZero&&minor===0))throw Error('Zadejte platnou částku.');
 return minor;
}

function eetPreview(items,esc){
 const labels={cash:'—',onsite:'Na místě',remote:'Na dálku',unknown:'Kontakt nezadán'};
 return '<details data-eet-preview><summary class="btn small">EET 2.0 · kontrola údajů</summary>'+
  '<p class="office-explanation">Stav odeslání a potvrzení najdete ve Financích v části EET 2.0.</p>'+
  table(['Datum přijetí','Čas přijetí','Způsob platby','Kontakt','Částka'],items.map(row=>[
   text(row.date,esc),row.eet?.time?text(row.eet.time,esc):'Čas nezadán',
   esc(methods[row.method]||'—'),esc(labels[row.eet?.contact]||labels.unknown),money(row.amountMinor)
  ]),esc)+'</details>';
}

export function jobPaymentsMarkup(data,esc,{canWrite=false,canManage=false}={}){
 const summary=data.summary||{},invoices=data.invoices||[],items=data.items||[];
 return '<div class="finance-document-totals"><p>Částka k úhradě<strong data-job-payment-due>'+money(summary.remainingMinor)+'</strong></p><p>Sjednaná cena<strong>'+money(summary.priceMinor)+'</strong></p><p>Skutečně přijato<strong>'+money(summary.paidMinor)+'</strong></p></div>'+
 (summary.remainingMinor==null&&!canManage?'<p class="office-explanation" role="status">Částku k úhradě zatím potvrdí vedení.</p>':'')+
 '<p class="office-explanation">Platby evidujte až po skutečném přijetí. Faktura představuje očekávanou úhradu, ne přijaté peníze.</p>'+
 (canManage&&summary.reviewReason?'<p class="office-explanation office-error" role="status">'+(summary.reviewReason==='multipleWorkingReports'?'Více schválených pracovních výkazů. Cenu musí potvrdit vedení před vyúčtováním.':'Nelze spolehlivě určit cenu výkazu. Cenu musí potvrdit vedení před vyúčtováním.')+'</p>':'')+
 (!canManage||summary.unbilledMinor==null?'':'<p>Čeká na fakturaci: <strong>'+money(summary.unbilledMinor)+'</strong></p>')+
 (!canManage||summary.invoiceOutstandingMinor==null?'':'<p>Neuhrazené faktury: <strong>'+money(summary.invoiceOutstandingMinor)+'</strong></p>')+
 (canWrite?'<div class="actions"><button class="btn primary" type="button" data-job-payments-new>Zapsat přijatou platbu</button><button class="btn small" type="button" data-job-payments-refresh>Obnovit platby</button></div>':'')+
 (canManage?eetPreview(items,esc):'')+
 '<h3>Historie přijatých plateb</h3>'+table(['Datum přijetí','Zapsáno','Způsob','Technik','Částka','Terminál','Akce'],items.map((row,i)=>[text(row.date,esc),text(timestamp(row.receivedAt),esc),esc(methods[row.method]||'—'),text(row.ownerName,esc),money(row.amountMinor),text(row.terminalId,esc),canManage&&!row.financeId&&invoices.some(r=>r.remainingMinor>=row.amountMinor)?'<button type="button" class="btn small" data-job-payment-link="'+i+'">Přiřadit platbu k faktuře</button>':'—']),esc)+
 (canManage?'<h3>Očekávané úhrady faktur</h3>'+table(['Faktura','Celkem','Uhrazeno','Zbývá'],invoices.map(row=>[text(row.title,esc),money(row.amountMinor),money(row.paidMinor),money(row.remainingMinor)]),esc):'')+'<div data-job-payments-editor></div>';
}

export function mountJobPayments(root,{job,db,getSession,esc,toast=()=>{},onChanged=()=>{},signal}){
 if(!root)return;
 root.classList?.add('job-payments-panel');
 const who=scope(getSession);
 let data=null,generation=0,loading=false;
 const live=()=>{if(scope(getSession)!==who||!visible(getSession)){if(root.isConnected)root.replaceChildren();return false;}return root.isConnected&&!signal?.aborted;};
 if(!live())return;
 const render=()=>{
  if(!live())return;
  root.innerHTML=data?jobPaymentsMarkup(data,esc,{canWrite:write(getSession),canManage:manage(getSession)&&data.canManage}):'<p role="status">Načítám platby zakázky…</p>';
  root.querySelector('[data-job-payments-new]')?.addEventListener('click',editor);
  root.querySelector('[data-job-payments-refresh]')?.addEventListener('click',load);
  root.querySelectorAll('[data-job-payment-link]').forEach(button=>button.onclick=()=>linkInvoice(data.items[Number(button.dataset.jobPaymentLink)]));
 };
 async function load(){
  if(!live()||loading)return;const ticket=++generation;loading=true;data=null;render();
  try{
   const pending=db.waitingPayment?await db.waitingPayment(job.id):null;
   if(!live()||ticket!==generation)return;
   if(pending){
    root.innerHTML='<p class="office-explanation" role="status">'+(pending.blocked?'Server platbu nepotvrdil. Před vyřazením místní kopie zkontrolujte historii plateb.':'Platba čeká v tomto zařízení na synchronizaci. Nezadávejte ji znovu.')+'</p><strong>'+money(pending.payload.payments.reduce((n,p)=>n+p.amountMinor,0))+'</strong><p data-no-i18n>'+esc(timestamp(pending.created))+'</p><button class="btn primary" data-send-local>Zkusit synchronizaci</button>'+(pending.blocked?'<button class="btn" data-clear-local>Vyřadit místní kopii</button>':'');
    const retry=async discard=>{
     if(!live()||discard&&!confirm('Ověřili jste stav platby na serveru a chcete odstranit jen místní kopii?'))return;
     try{await db.reconcilePayment(job.id,pending.payload.operationId,discard);}catch(e){toast(e.message,true);}
     await load();
    };
    root.querySelector('[data-send-local]').onclick=()=>retry(false);
    root.querySelector('[data-clear-local]')?.addEventListener('click',()=>retry(true));
    return;
   }
   if(db.saveJobPayment&&!navigator.onLine){
    data={items:[],summary:{},canManage:false};render();
    root.insertAdjacentHTML('afterbegin','<p class="office-explanation">Bez připojení. Historie a zůstatek nejsou dostupné. Zápis zůstane v zařízení do synchronizace.</p>');
    return;
   }
   const result=await db.request('/api/job-payments?jobId='+encodeURIComponent(job.id),{signal});if(!live()||ticket!==generation)return;data=result;render();}
  catch(e){if(live()&&ticket===generation){root.innerHTML='<p class="office-error" role="alert">'+esc(e.message)+'</p><button type="button" class="btn" data-job-payments-retry>Obnovit platby</button>';root.querySelector('[data-job-payments-retry]').onclick=load;}}
  finally{if(ticket===generation)loading=false;}
 }
 function editor(){
  if(!live()||!data||!write(getSession))return;
  const slot=root.querySelector('[data-job-payments-editor]');if(!slot)return;
  const invoices=manage(getSession)&&data.canManage?(data.invoices||[]).filter(r=>r.remainingMinor>0):[],forms=data.forms||[];
  slot.innerHTML='<form class="office-form"><h3>Nová přijatá platba</h3><p>Kombinovanou platbu rozdělte do více řádků. Samotné vystavení faktury zde nezapisujte.</p><label class="field">Datum přijetí'+dateInput(today(),esc)+'</label><label class="field">Pracovní výkaz<select name="formId"><option value="">Bez výkazu</option>'+forms.map(r=>'<option value="'+safeId(r.id,esc)+'" data-no-i18n>'+esc(r.title)+'</option>').join('')+'</select></label><div data-job-payment-lines></div><button class="btn" type="button" data-job-payment-add>Přidat další způsob platby</button><label><input type="checkbox" name="confirmed" required>Potvrzuji skutečné přijetí uvedených plateb.</label><p role="alert" class="office-error"></p><div class="actions"><button type="submit" class="btn primary">Uložit přijaté platby</button><button type="button" class="btn" data-job-payment-cancel>Zrušit</button></div></form>';
  const form=slot.querySelector('form'),list=form.querySelector('[data-job-payment-lines]'),operationId=crypto.randomUUID();let busy=false,sent=null;
  const add=()=>{
   if(list.children.length>=12)return;
   const row=document.createElement('fieldset');
   row.innerHTML='<legend>Část platby</legend><label class="field">Způsob platby<select data-payment-method>'+Object.entries(methods).filter(([id])=>id!=='bank'||manage(getSession)).map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')+'</select></label><label class="field">Částka (Kč)<input data-payment-amount inputmode="decimal" required></label><label class="field">Čas přijetí v ČR (volitelný)<input type="time" step="1" data-payment-time></label><label class="field" data-payment-contact-field hidden>Kontakt při platbě<select data-payment-contact><option value="">Kontakt nezadán</option><option value="onsite">Na místě</option><option value="remote">Na dálku</option></select></label><label class="field" data-payment-terminal-field hidden>Terminál<input data-payment-terminal maxlength="80"></label>'+ (invoices.length?'<label class="field">Úhrada existující faktury<select data-payment-invoice><option value="">Bez faktury</option>'+invoices.map(r=>'<option value="'+safeId(r.id,esc)+'" data-no-i18n>'+esc(r.title)+' · '+money(r.remainingMinor)+'</option>').join('')+'</select></label>':'')+'<button type="button" class="btn small" data-payment-remove>Odebrat část platby</button>';
   list.append(row);const method=row.querySelector('[data-payment-method]'),terminal=row.querySelector('[data-payment-terminal]');
   method.onchange=()=>{const card=method.value==='card';row.querySelector('[data-payment-terminal-field]').hidden=!card;terminal.required=card;row.querySelector('[data-payment-contact-field]').hidden=method.value==='cash';row.querySelector('[data-payment-contact]').value='';};
   row.querySelector('[data-payment-remove]').onclick=()=>{if(list.children.length>1)row.remove();};method.onchange();
  };
  add();
  if(data.summary?.remainingMinor>0)list.querySelector('[data-payment-amount]').value=(data.summary.remainingMinor/100).toFixed(2).replace('.',',');
  form.querySelector('[data-job-payment-add]').onclick=add;
  form.querySelector('[data-job-payment-cancel]').onclick=()=>{if(!busy)slot.replaceChildren();};
  form.onsubmit=async event=>{
   event.preventDefault();if(busy||!live()||!write(getSession))return;
   const alert=form.querySelector('[role=alert]'),button=form.querySelector('[type=submit]');
   try{
    const rows=[...list.children],date=form.elements.date.value,formId=form.elements.formId.value;
    const payments=rows.map(row=>{
     const paymentTime=row.querySelector('[data-payment-time]').value;
     const contactMode=row.querySelector('[data-payment-method]').value==='cash'?'':row.querySelector('[data-payment-contact]').value;
     return {...(paymentTime?{paymentTime}:{}),...(contactMode?{contactMode}:{}),method:row.querySelector('[data-payment-method]').value,amountMinor:paymentAmountMinor(row.querySelector('[data-payment-amount]').value),date,...(formId?{formId}:{}),...(row.querySelector('[data-payment-invoice]')?.value?{invoiceId:row.querySelector('[data-payment-invoice]').value}:{}),...(row.querySelector('[data-payment-method]').value==='card'?{terminalId:row.querySelector('[data-payment-terminal]').value.trim()}: {})};});
    if(!form.elements.confirmed.checked||!payments.length||payments.some(p=>p.method==='card'&&!p.terminalId))throw Error('Potvrďte přijetí plateb a u karty vyplňte terminál.');
    const payload={operationId,jobId:job.id,payments};
    if(sent&&JSON.stringify(sent)!==JSON.stringify(payload))throw Error('Výsledek předchozího uložení není jistý. Zopakujte stejné údaje nebo obnovte platby.');
    sent=payload;busy=true;button.disabled=true;alert.textContent='';
    const saved=db.saveJobPayment?await db.saveJobPayment(payload):await submit(db,'',payload,signal);
    if(!live())return;
    if(saved===false){await load();return;}
    toast('Přijaté platby uloženy.');await load();await onChanged();
   }catch(e){if(live()&&form.isConnected){if(db.waitingPayment&&await db.waitingPayment(job.id).catch(()=>null)){toast(e.message,true);await load();return;}alert.textContent=e.message;if(e.status>=400&&e.status<500&&e.status!==409)sent=null;}}
   finally{busy=false;if(button.isConnected)button.disabled=false;}
  };
 }
 function linkInvoice(row){
  if(!row||row.financeId||!manage(getSession)||!data.canManage||!live())return;
  const invoices=(data.invoices||[]).filter(r=>r.remainingMinor>=row.amountMinor),slot=root.querySelector('[data-job-payments-editor]');
  if(!invoices.length||!slot)return;
  slot.innerHTML='<form class="office-form"><h3>Přiřadit uloženou platbu k faktuře</h3><p>Platba již byla přijata. Přiřazení k faktuře nevytvoří další příjem.</p><p>'+money(row.amountMinor)+'</p><label class="field">Faktura<select name="invoiceId" required>'+invoices.map(i=>'<option value="'+safeId(i.id,esc)+'" data-no-i18n>'+esc(i.title)+' · '+money(i.remainingMinor)+'</option>').join('')+'</select></label><p role="alert" class="office-error"></p><div class="actions"><button type="submit" class="btn primary">Přiřadit platbu</button><button type="button" class="btn" data-payment-link-cancel>Zrušit</button></div></form>';
  const form=slot.querySelector('form'),operationId=crypto.randomUUID();let linked=null,busy=false;
  form.querySelector('[data-payment-link-cancel]').onclick=()=>{if(!busy)slot.replaceChildren();};
  form.onsubmit=async e=>{e.preventDefault();if(!live()||busy||!manage(getSession))return;const button=form.querySelector('[type=submit]');try{const invoice=invoices.find(i=>i.id===form.elements.invoiceId.value);if(!invoice)throw Error('Vyberte fakturu.');if(linked&&linked!==invoice.id)throw Error('Výsledek předchozího uložení není jistý. Zopakujte stejné údaje nebo obnovte platby.');linked=invoice.id;busy=true;button.disabled=true;await db.request('/api/office-finance/'+encodeURIComponent(invoice.id)+'/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'pay',paymentId:row.id,version:invoice.version,operationId}),signal});if(!live())return;toast('Platba přiřazena k faktuře.');await load();await onChanged();}catch(error){if(live()&&form.isConnected){form.querySelector('[role=alert]').textContent=error.message;if(error.status>=400&&error.status<500&&error.status!==409)linked=null;}}finally{busy=false;if(button.isConnected)button.disabled=false;}};
 }
 load();return {refresh:load};
}

export function cashPaymentsMarkup(data,esc,{canWrite=true}={}){
 const balances=data.balances||[],handover=data.handover||[];
 const pending=canWrite?handover.map((r,i)=>({r,i})).filter(({r})=>r.status==='pending'&&r.canConfirm):[];
 return '<p class="office-explanation">Hotovost u techniků jsou přijaté peníze zákazníků. Předání firmě je interní přesun a nezvyšuje příjmy.</p><p class="office-explanation">Nepotvrzené předání zůstává v hotovosti technika.</p>'+
 (pending.length?'<section class="finance-attention"><h3>Předání k potvrzení</h3>'+pending.map(({r,i})=>'<article class="note-box"><p><strong>'+money(r.amountMinor)+'</strong> · '+text(r.ownerName,esc)+'</p><p>'+company(r)+' · '+(r.confirmationParty==='technician'?'Čeká na potvrzení technika':'Čeká na převzetí vedením')+'</p><button type="button" class="btn primary" data-cash-confirm="'+i+'">'+(r.confirmationParty==='technician'?'Potvrdit předání':'Potvrdit převzetí')+'</button></article>').join('')+'</section>':'')+
 '<div data-cash-editor></div><h3>Aktuální hotovost u techniků</h3>'+table(['Technik','Firma','Přijatá hotovost','Předáno firmě','Čeká na převzetí','Hotovost u technika','Akce'],balances.map((r,i)=>['<span data-no-i18n data-cash-user="'+esc(r.ownerId)+'" data-cash-discipline="'+esc(r.discipline)+'">'+text(r.ownerName,esc)+'</span>',company(r),money(r.receivedMinor),money(r.confirmedMinor),money(r.pendingMinor),money(r.balanceMinor),canWrite&&r.availableMinor>0?'<button type="button" class="btn small" data-cash-handover="'+i+'">Zapsat předání</button>':'—']),esc)+
 '<h3>Historie předání hotovosti</h3>'+table(['Datum předání','Technik','Firma','Částka','Stav','Zapsal','Potvrdil','Datum převzetí','Poznámka'],handover.map((r,i)=>[text(timestamp(r.createdAt),esc),text(r.ownerName,esc),company(r),money(r.amountMinor),r.status==='confirmed'?'Předáno firmě':r.confirmationParty==='technician'?'Čeká na potvrzení technika':'Čeká na převzetí vedením',text(r.createdByName,esc),text(r.confirmedByName,esc),r.status==='confirmed'?text(timestamp(r.confirmedAt),esc):'—',text(r.note,esc)]),esc);
}
export function terminalPaymentsMarkup(data,esc,{canManage=false}={}){
 const groups=data.groups||[],history=data.history||[];
 return '<p class="office-explanation">Porovnejte evidované platby kartou se skutečnou denní uzávěrkou terminálu. Aplikace karetní transakce nezpracovává.</p>'+
 '<h3>Platby terminálem za zvolený den</h3>'+table(['Technik','Firma','Terminál','Evidováno','Skutečně','Rozdíl','Stav','Akce'],groups.map((r,i)=>[text(r.ownerName,esc),company(r),text(r.terminalId,esc),money(r.expectedMinor),money(r.actualMinor),money(r.differenceMinor),r.status==='confirmed'?'Potvrzeno':'Neuzavřeno',canManage&&r.status!=='confirmed'?'<button type="button" class="btn small" data-terminal-confirm="'+i+'">Potvrdit uzávěrku</button>':'—']),esc)+
 '<h3>Historie uzávěrek terminálů</h3>'+table(['Datum','Technik','Firma','Terminál','Evidováno','Skutečně','Rozdíl','Poznámka'],history.map(r=>[text(r.date,esc),text(r.ownerName,esc),company(r),text(r.terminalId,esc),money(r.expectedMinor),money(r.actualMinor),money(r.differenceMinor),text(r.note,esc)]),esc)+'<div data-terminal-editor></div>';
}

// This view uses the server's assigned-user and company scopes. Switching account,
// workspace or role discards the asynchronous result before it can reveal balances.
export function mountCashAndTerminals(root,{db,getSession,esc,toast=()=>{},getMonth=()=>today().slice(0,7),onChanged=()=>{},signal,personal=false,focusTarget=null}){
 if(!root)return;
 const who=scope(getSession),canManage=()=>manage(getSession)&&!personal;
 const live=()=>{if(who!==scope(getSession)||!visible(getSession)||(!personal&&!canManage())){if(root.isConnected)root.replaceChildren();return false;}return root.isConnected&&!signal?.aborted;};
 if(!live())return;
 const permittedDisciplines=new Set(getSession()?.workspace?.disciplines||[]);
 let cash=null,terminal=null,generation=0,focusPending=focusTarget,selectedCompany='all',date=getMonth()===today().slice(0,7)?today():getMonth()+'-01';
 root.innerHTML='<section><h2>Pokladna technika</h2><p role="status" data-cash-note></p><div data-cash-body></div></section>'+ (canManage()?'<section><h2>Uzávěrka platebního terminálu</h2><label class="field">Den uzávěrky'+dateInput(date,esc)+'</label><p role="status" data-terminal-note></p><div data-terminal-body></div></section>':'')+
 '<button class="btn small" type="button" data-payments-reload>Obnovit pokladnu</button>';
 if(canManage()){
  const selected=getSession()?.workspace?.selectedDiscipline;
  const choices=Object.entries(companies).filter(([d])=>(!selected||selected==='all'||selected===d)&&(!permittedDisciplines.size||permittedDisciplines.has(d)));
  if(choices.length>1){const filter=document.createElement('label');filter.className='field';filter.innerHTML='Firma<select data-payments-company><option value="all">Obě firmy</option>'+choices.map(([d,label])=>'<option value="'+d+'">'+label+'</option>').join('')+'</select>';root.prepend(filter);filter.querySelector('select').onchange=e=>{selectedCompany=e.target.value;paintCash();paintTerminals();};}
 }
 const cashHost=root.querySelector('[data-cash-body]'),terminalHost=root.querySelector('[data-terminal-body]');
 const filterRows=rows=>(rows||[]).filter(r=>(!personal||r.ownerId===getSession()?.user?.id)&&(selectedCompany==='all'||r.discipline===selectedCompany));
 const paintCash=()=>{
  if(!live()||!cash)return;
  const data={...cash,balances:filterRows(cash.balances),handover:filterRows(cash.handover).sort((a,b)=>Number(b.canConfirm)-Number(a.canConfirm))};cashHost.innerHTML=cashPaymentsMarkup(data,esc,{canWrite:write(getSession)});
  if(focusPending){const target=[...cashHost.querySelectorAll('[data-cash-user]')].find(v=>v.dataset.cashUser===focusPending.userId&&(!focusPending.discipline||v.dataset.cashDiscipline===focusPending.discipline));if(target)target.closest('tr')?.scrollIntoView({block:'center'});focusPending=null;}
  cashHost.querySelectorAll('[data-cash-handover]').forEach(b=>b.onclick=()=>cashEditor(data.balances[Number(b.dataset.cashHandover)]));
  cashHost.querySelectorAll('[data-cash-confirm]').forEach(b=>b.onclick=()=>confirmCash(data.handover[Number(b.dataset.cashConfirm)]));
 };
 const paintTerminals=()=>{
  if(!live()||!terminalHost||!terminal)return;
  const data={...terminal,groups:filterRows(terminal.groups),history:filterRows(terminal.history)};terminalHost.innerHTML=terminalPaymentsMarkup(data,esc,{canManage:canManage()&&terminal.canManage});
  terminalHost.querySelectorAll('[data-terminal-confirm]').forEach(b=>b.onclick=()=>terminalEditor(data.groups[Number(b.dataset.terminalConfirm)]));
 };
 async function load(){
  if(!live())return;const ticket=++generation,cashNote=root.querySelector('[data-cash-note]'),terminalNote=root.querySelector('[data-terminal-note]');
  cashNote.textContent='Načítám pokladnu…';cashHost.replaceChildren();if(terminalNote){terminalNote.textContent='Načítám uzávěrku…';terminalHost.replaceChildren();}
  cash=null;terminal=null;
  const result=await Promise.allSettled([db.request('/api/job-payments/cash',{signal}),...(canManage()?[db.request('/api/job-payments/terminals?date='+encodeURIComponent(date),{signal})]:[])]);
  if(!live()||ticket!==generation)return;
  if(result[0].status==='fulfilled'){cash=result[0].value;cashNote.textContent='';paintCash();}else cashNote.textContent=result[0].reason.message||'Pokladna není dostupná.';
  if(terminalNote){if(result[1]?.status==='fulfilled'){terminal=result[1].value;terminalNote.textContent='';paintTerminals();}else terminalNote.textContent=result[1]?.reason?.message||'Uzávěrka není dostupná.';}
 }
 function actionEditor(slot,markup,path,body,success){
  if(!slot||!live())return;const operationId=crypto.randomUUID();slot.innerHTML='<form class="office-form">'+markup+'<p class="office-error" role="alert"></p><div class="actions"><button class="btn primary" type="submit">Potvrdit</button><button class="btn" type="button" data-cash-editor-close>Zrušit</button></div></form>';
  const form=slot.querySelector('form');slot.scrollIntoView?.({block:'nearest'});let busy=false,sent=null;
  form.querySelector('[data-cash-editor-close]').onclick=()=>{if(!busy)slot.replaceChildren();};
  form.onsubmit=async e=>{e.preventDefault();if(!live()||busy)return;const button=form.querySelector('[type=submit]'),alert=form.querySelector('[role=alert]');try{const payload={operationId,...body(form)};if(sent&&JSON.stringify(sent)!==JSON.stringify(payload))throw Error('Výsledek předchozího uložení není jistý. Zopakujte stejné údaje nebo obnovte platby.');sent=payload;busy=true;button.disabled=true;await submit(db,path,payload,signal);if(!live())return;toast(success);await load();await onChanged();}catch(error){if(live()&&form.isConnected){alert.textContent=error.message;if(error.status>=400&&error.status<500&&error.status!==409)sent=null;}}finally{busy=false;if(button.isConnected)button.disabled=false;}};
 }
 function cashEditor(row){
  if(!row)return;actionEditor(cashHost.querySelector('[data-cash-editor]'),'<h3>Zapsat předání hotovosti</h3><p>Technik: '+text(row.ownerName,esc)+'</p><p>Hotovost k předání: '+money(row.availableMinor)+'</p><label class="field">Částka (Kč)<input name="amount" inputmode="decimal" required></label><label class="field">Poznámka<textarea name="note" maxlength="500"></textarea></label>'+(row.ownerId===getSession()?.user?.id?'<p>Převzetí musí potvrdit vedení.</p>':'<p>Předání musí potvrdit technik.</p>')+'','/cash',form=>{const amountMinor=paymentAmountMinor(form.elements.amount.value);if(amountMinor>row.availableMinor)throw Error('Částka přesahuje hotovost k předání.');return {ownerId:row.ownerId,discipline:row.discipline,amountMinor,note:form.elements.note.value.trim()};},'Předání hotovosti zapsáno.');
 }
 function confirmCash(row){
  if(!row||!row.canConfirm||!write(getSession)||!live())return;
  const technician=row.confirmationParty==='technician';
  actionEditor(cashHost.querySelector('[data-cash-editor]'),(technician?'<h3>Potvrdit předání hotovosti</h3>':'<h3>Potvrdit převzetí hotovosti</h3>')+'<p>'+text(row.ownerName,esc)+' · '+money(row.amountMinor)+'</p><p>'+ (technician?'Potvrďte pouze skutečně předané peníze.':'Potvrďte pouze skutečně převzaté peníze.')+'</p><label><input type="checkbox" required>'+ (technician?'Hotovost jsem předal/a.':'Hotovost jsem převzal/a.')+'</label>','/cash/'+encodeURIComponent(row.id)+'/confirm',()=>({}),technician?'Předání hotovosti potvrzeno.':'Převzetí hotovosti potvrzeno.');
 }
 function terminalEditor(row){
  if(!row||!canManage())return;actionEditor(terminalHost.querySelector('[data-terminal-editor]'),'<h3>Uzávěrka terminálu</h3><p>'+text(row.ownerName,esc)+' · '+text(row.terminalId,esc)+'</p><p>Evidovaná částka: '+money(row.expectedMinor)+'</p><label class="field">Skutečná částka uzávěrky (Kč)<input name="amount" inputmode="decimal" required></label><label class="field">Poznámka k rozdílu<textarea name="note" maxlength="500"></textarea></label><label><input type="checkbox" required>Zkontroloval/a jsem uzávěrku terminálu.</label>','/terminals',form=>{const actualMinor=paymentAmountMinor(form.elements.amount.value,{allowZero:true}),note=form.elements.note.value.trim();if(actualMinor!==row.expectedMinor&&!note)throw Error('Uveďte důvod rozdílu v uzávěrce.');return {ownerId:row.ownerId,discipline:row.discipline,terminalId:row.terminalId,date,actualMinor,note};},'Uzávěrka terminálu potvrzena.');
 }
 root.querySelector('[name=date]')?.addEventListener('change',e=>{if(e.target.value){date=e.target.value;load();}});
 root.querySelector('[data-payments-reload]').onclick=load;
 load();return {refresh:load};
}
