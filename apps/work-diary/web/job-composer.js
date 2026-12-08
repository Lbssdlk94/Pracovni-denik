import {gardenChoiceLabel} from './garden-choice.js?v=workspace-roles-v1';
import {planMinute} from './planning-model.js?v=workspace-roles-v1';
// Rearranges the existing job form; no second customer/job evidence or save path.
export function enhanceJobComposer({form,db,esc,gardens,contacts,customerSelect,autoFill,desktop}){
 const gardenSelect=form.elements.gardenId;let searchToken=0,syncChosen=()=>{};
 const refreshGardenRequirement=()=>{const choices=gardens.filter(g=>g.customerId===customerSelect?.value),selected=gardens.find(g=>g.id===gardenSelect.value);gardenSelect.required=choices.length>1&&gardenSelect.dataset.manualAddress!=='1';if(choices.length>1&&(!selected||selected.customerId!==customerSelect.value))gardenSelect.value='';for(const option of gardenSelect.options)if(option.value){const g=gardens.find(g=>g.id===option.value);option.hidden=!!customerSelect?.value&&choices.length>1&&g?.customerId!==customerSelect.value;}gardenSelect.closest('label').querySelector('[data-multi-garden]')?.remove();if(choices.length>1)gardenSelect.closest('label').insertAdjacentHTML('beforeend','<small data-multi-garden>Vyberte konkrétní zahradu tohoto zákazníka.</small>');syncChosen();};
 customerSelect?.addEventListener('change',()=>{delete gardenSelect.dataset.manualAddress;const selected=gardens.find(g=>g.id===gardenSelect.value);if(selected&&selected.customerId!==customerSelect.value){gardenSelect.value='';gardenSelect.dispatchEvent(new Event('change'));}refreshGardenRequirement();});gardenSelect.addEventListener('change',()=>{const g=gardens.find(g=>g.id===gardenSelect.value),note=form.querySelector('[data-garden-known]');if(note)note.textContent=g?[g.addressDetails?.city,g.address,g.notes,g.pumpType?'Čerpadlo: '+g.pumpType:''].filter(Boolean).join(' · '):'';});refreshGardenRequirement();
 const existingLegacy=form.querySelector('.job-time-fields');if(existingLegacy){const legacy=document.createElement('details');legacy.className='job-legacy-times';legacy.innerHTML='<summary>Původní časy – význam neupřesněn</summary><p class="mini-empty">Původní údaje zůstávají zachované. Rozdíl časů automaticky nepovažujeme za délku práce.</p>';existingLegacy.before(legacy);legacy.append(existingLegacy);if(form.elements.startTime.value)legacy.open=true;const use=document.createElement('button');use.type='button';use.className='btn small';use.textContent='Použít původní časy jako plán práce';legacy.append(use);use.onclick=()=>{const start=planMinute(form.elements.startTime.value),end=planMinute(form.elements.endTime.value);if(start===null||end===null||end<=start){form.querySelector('.form-message').textContent='Doplňte oba původní časy ve správném pořadí.';return;}if(!confirm('Potvrzujete, že původní rozmezí je plánovaná práce, nikoliv domluvený příjezd? Původní údaje se nezmění.'))return;autoFill({plannedStart:form.elements.startTime.value,estimatedMinutes:end-start,legacyTimeMeaning:'work'});form.dispatchEvent(new Event('input',{bubbles:true}));};}
 // Reuse the same compact composer on phones and desktop.

 form.classList.add('compact-job-composer');const main=document.createElement('div');main.className='composer-main';main.innerHTML='<label class="field">Najít zahradu nebo zákazníka<input id="job-place-search" type="search" placeholder="Jméno, zahrada nebo adresa" autocomplete="off"></label><div id="job-place-results" class="composer-place-results" role="status"></div><p class="mini-empty" data-garden-known></p><div class="composer-presets" role="group" aria-label="Předvolby práce"></div>';form.prepend(main);
 const extra=document.createElement('details');extra.className='composer-extra';extra.innerHTML='<summary>Doplňující údaje</summary>';form.querySelector('.modal-actions').before(extra);
 const primarySelectors=['[name=discipline]','.job-customer-picker','#job-garden','#job-title','#job-type','#job-description','#job-due','.job-requested-windows','.explicit-planning','.arrival-window-fields','#job-assigned','.job-extra-assignees','#job-defect-picker'];for(const selector of primarySelectors){const el=form.querySelector(selector);if(el)main.append(el.matches('input,select,textarea')?el.closest('label'):el);}
 for(const el of [...form.children])if(el!==main&&el!==extra&&!el.matches('.modal-actions,.form-message,.form-draft-status'))extra.append(el);
 // The customer list remains available for manual/new customer entry.
 const picker=form.querySelector('.job-customer-picker');if(picker){const expand=document.createElement('details');expand.className='composer-contact-picker';expand.innerHTML='<summary>Vybrat ze seznamu / nový zákazník</summary>';picker.before(expand);expand.append(picker);}
 const manual=document.createElement('button');manual.type='button';manual.className='text-link';manual.textContent='Nový zákazník / ruční zadání';main.querySelector('#job-place-results').after(manual);manual.onclick=()=>{if(customerSelect){customerSelect.value='';customerSelect.dispatchEvent(new Event('change'));}gardenSelect.value='';gardenSelect.required=false;syncChosen();extra.open=true;form.elements.customerName.focus();};
 const presets=[['Zazimování','service'],['Jarní spuštění','service'],['Servis','service'],['Realizace','installation'],['Zaměření','survey']],presetButtons=[];
 const refreshSelection=()=>{
  const type=form.elements.jobType.value,title=form.elements.title.value.trim().toLocaleLowerCase('cs'),exact=presets.findIndex(([label,kind])=>kind===type&&label.toLocaleLowerCase('cs')===title),selected=exact>=0?exact:presets.findIndex(([label,kind])=>kind===type&&['Servis','Realizace','Zaměření'].includes(label));
  presetButtons.forEach((button,index)=>button.setAttribute('aria-pressed',String(index===selected)));
 };
 for(const [title,type]of presets){const b=document.createElement('button');b.type='button';b.className='btn small';b.dataset.workPreset=type+':'+title;const mark=document.createElement('span');mark.className='composer-selection-mark';mark.setAttribute('aria-hidden','true');mark.textContent='✓';b.append(mark,document.createTextNode(title));b.setAttribute('aria-pressed','false');b.onclick=()=>{autoFill({title,jobType:type});form.dispatchEvent(new Event('input',{bubbles:true}));};presetButtons.push(b);main.querySelector('.composer-presets').append(b);}
 // Derive selection from actual controls, including restored drafts and declined autofill.
 form.addEventListener('input',refreshSelection);form.addEventListener('change',refreshSelection);form.addEventListener('reset',()=>queueMicrotask(refreshSelection));refreshSelection();
 const input=main.querySelector('#job-place-search'),results=main.querySelector('#job-place-results');let timer;
 const chosenLabel=()=>{const customer=contacts.find(c=>c.id===customerSelect?.value),garden=gardens.find(g=>g.id===gardenSelect.value);return customer?.name||(garden?gardenChoiceLabel(garden):'');};
 const cancelSearch=()=>{clearTimeout(timer);searchToken++;results.replaceChildren();};
 syncChosen=()=>{cancelSearch();input.value=chosenLabel();input.setCustomValidity('');const nameField=form.elements.customerName?.closest('label');if(nameField)nameField.hidden=!!customerSelect?.value;form.dispatchEvent(new Event('input',{bubbles:true}));};
 customerSelect?.addEventListener('change',syncChosen);gardenSelect.addEventListener('change',syncChosen);
 const replaceSelection=()=>{if(input.value&&input.value===chosenLabel())input.select();};input.addEventListener('focus',replaceSelection);input.addEventListener('click',replaceSelection);
 input.oninput=()=>{
  cancelSearch();const ticket=searchToken,q=input.value.trim(),selected=chosenLabel();
  input.setCustomValidity(q!==selected&&(q||selected)?'Vyberte zákazníka z nabídky, nebo použijte ruční zadání.':'');
  if(!q||q===selected)return;
  timer=setTimeout(async()=>{
   let customers=[];
   try{if(customerSelect)customers=(await db.request('/api/customers?q='+encodeURIComponent(q))).customers;}
   catch(e){if(ticket===searchToken&&form.isConnected)results.textContent=e.message;return;}
   if(ticket!==searchToken||!form.isConnected)return;
   for(const c of customers)if(!contacts.some(v=>v.id===c.id)){contacts.push(c);customerSelect.insertAdjacentHTML('beforeend',`<option value="${esc(c.id)}" data-no-i18n>${esc(c.name)}</option>`);}
   const text=q.toLocaleLowerCase('cs'),gs=gardens.filter(g=>[g.name,g.address,contacts.find(c=>c.id===g.customerId)?.name||''].join(' ').toLocaleLowerCase('cs').includes(text)).slice(0,12);
   results.innerHTML=gs.map(g=>`<button type="button" class="composer-result" data-pick-garden="${esc(g.id)}"><strong>${esc(gardenChoiceLabel(g))}</strong><span data-no-i18n>${esc(g.address)}</span></button>`).join('')+customers.slice(0,8).map(c=>`<button type="button" class="composer-result" data-pick-customer="${esc(c.id)}"><strong data-no-i18n>${esc(c.name)}</strong><span>${esc(c.addresses.map(a=>[a.address,a.city].filter(Boolean).join(', ')).join(' · '))}</span></button>`).join('')||'<p>Nenalezeno. Můžete zadat nového zákazníka ručně.</p>';
   for(const b of results.querySelectorAll('[data-pick-garden]'))b.onclick=()=>{gardenSelect.value=b.dataset.pickGarden;gardenSelect.dispatchEvent(new Event('change'));syncChosen();};
   for(const b of results.querySelectorAll('[data-pick-customer]'))b.onclick=()=>{customerSelect.value=b.dataset.pickCustomer;customerSelect.dispatchEvent(new Event('change'));refreshGardenRequirement();syncChosen();};
  },200);
 };
 syncChosen();
 return {refreshGardenRequirement};
}
