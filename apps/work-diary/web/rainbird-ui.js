const IQ4_PORTAL='https://iq4.rainbird.com/';
const requestPath='/api/irrigation-units';
const fields=[['name','Název jednotky',120],['model','Model',120],['serial','Sériové číslo',120],['externalId','Identifikátor IQ4',120],['wifi','Wi-Fi modul',120],['address','Adresa',300]];
export function rainBirdAllowed(session,manager=false){
 if(!session?.user||session.features?.customers===false||session.features?.jobs===false)return false;
 const work=session.workspace;
 if(work?.selectedDiscipline==='garden'||Array.isArray(work?.disciplines)&&!work.disciplines.includes('irrigation'))return false;
 return !manager||['owner','administrator','admin'].includes(session.user.role);
}
export function createRainBirdUI({db,esc,getSession,modal,showModal,closeModal,toast,onJob}){
 let epoch=0, markerMap=null;
 const clearMap=()=>{markerMap?.remove();markerMap=null;};
 const portal=()=>`<a class="btn" href="${IQ4_PORTAL}" target="_blank" rel="noopener noreferrer">Otevřít portál IQ4</a>`;
 const post=(path,b)=>db.request(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
 const stamp=()=>JSON.stringify([getSession()?.user?.id,getSession()?.user?.role,getSession()?.workspace]);
 const guarded=(fn)=>async(event)=>{try{await fn(event);}catch(e){toast(e.message,true);}};
 const nav=(opts,search='')=>new URLSearchParams({...opts,q:search});
 function card(u){return `<article class="card"><h3 data-no-i18n>${esc(u.name)}</h3><p data-no-i18n>${esc([u.model,u.customerName,u.address].filter(Boolean).join(' · '))}</p><p data-no-i18n>${esc(u.sections.join(' · '))}</p>${u.latitude!==null?`<a class="btn" href="https://www.openstreetmap.org/?mlat=${u.latitude}&mlon=${u.longitude}#map=17/${u.latitude}/${u.longitude}" target="_blank" rel="noopener noreferrer">Poloha na mapě</a>`:''}</article>`;}
 function frame(title,html,back,mount=null){
  const content=`<div data-rainbird><div class="actions">${back?'<button type="button" class="btn" data-rb-back>Zpět</button>':''}${portal()}</div>${html}</div>`;
  if(mount)mount.innerHTML=content;else showModal(title,content);
  const root=(mount||modal).querySelector('[data-rainbird]');if(back)root.querySelector('[data-rb-back]').onclick=guarded(back);return root;
 }
 async function open(opts={},back=null,mount=null){
  if(!rainBirdAllowed(getSession(),!opts.jobId))return;
  clearMap();const ticket=++epoch,who=stamp(),job=!!opts.jobId,until=()=>epoch===ticket&&who===stamp()&&root.isConnected&&(mount||modal.open);
  const reopen=async()=>{if(mount&&modal.open)await closeModal();await open(opts,back,mount);};
  const root=frame('Závlahové systémy',`${job?'':`<form data-rb-search class="card"><label class="field">Hledat jednotku<input name="q" maxlength="100"></label>${opts.customerId?'':'<label class="field"><input type="checkbox" name="unassigned"> Pouze nepřiřazené jednotky</label>'}<button class="btn" type="submit">Hledat</button></form><button class="btn primary" data-rb-new type="button">Přidat jednotku</button>`}<p>Portál IQ4 otevře seznam jednotek. Údaje v Deníku se vedou ručně.</p><div data-rb-records aria-live="polite"></div><div data-rb-link></div>`,back,mount);
  const records=root.querySelector('[data-rb-records]'),link=root.querySelector('[data-rb-link]');
  let drawEpoch=0;
  const draw=async(q='',unassigned=false,offset=0)=>{
   const searchTicket=++drawEpoch,current=()=>until()&&searchTicket===drawEpoch;
   clearMap();records.innerHTML='<p>Načítám…</p>';const query=nav({...opts,...(unassigned?{unassigned:'1'}:{}),offset},q);
   let data;
   try{data=await db.request(requestPath+(job?'/job':'')+'?'+query,{cache:'no-store'});}catch(e){if(current()){records.textContent=e.message;records.setAttribute('role','alert');}return;}
   if(!current())return;
   records.innerHTML=data.units.length?data.units.map(u=>card(u).replace('</article>',data.canEdit?'<button class="btn" type="button" data-rb-edit="'+esc(u.id)+'">Detail jednotky</button>'+(job?'<button class="btn" type="button" data-rb-unlink="'+esc(u.id)+'">Odpojit jednotku</button>':'')+'</article>':'</article>')).join(''):'<p>Žádné jednotky.</p>';
   if(data.next!==null&&data.next!==undefined)records.insertAdjacentHTML('beforeend','<button type="button" class="btn" data-rb-next>Další jednotky</button>');
   if(offset)records.insertAdjacentHTML('beforeend','<button type="button" class="btn" data-rb-prev>Předchozí jednotky</button>');
   records.querySelector('[data-rb-next]')?.addEventListener('click',guarded(()=>draw(q,unassigned,data.next)));
   records.querySelector('[data-rb-prev]')?.addEventListener('click',guarded(()=>draw(q,unassigned,Math.max(0,offset-100))));
   records.querySelectorAll('[data-rb-edit]').forEach(button=>button.onclick=guarded(()=>edit(data.units.find(u=>u.id===button.dataset.rbEdit),opts,reopen)));
   records.querySelectorAll('[data-rb-unlink]').forEach(button=>button.onclick=guarded(async()=>{
    if(!until()||!confirm('Odpojit jednotku od zakázky?'))return;
    button.disabled=true;try{await db.request(requestPath+'/job',{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({jobId:opts.jobId,unitId:button.dataset.rbUnlink})});if(until()){link.replaceChildren();await draw();}}finally{button.disabled=false;}
   }));
   const positioned=data.units.filter(u=>Number.isFinite(u.latitude)&&Number.isFinite(u.longitude));
   if(!job&&positioned.length&&globalThis.L){
    records.insertAdjacentHTML('afterbegin','<details data-rb-map><summary>Mapa zobrazených jednotek</summary><div data-rb-map-pins style="height:min(380px,55vh)"></div></details>');
    const details=records.querySelector('[data-rb-map]');
    details.addEventListener('toggle',()=>{
     if(!current())return;
     if(!details.open){clearMap();return;}
     clearMap();
     const maps=globalThis.L;
     markerMap=maps.map(details.querySelector('[data-rb-map-pins]'),{scrollWheelZoom:false}).fitBounds(positioned.map(u=>[u.latitude,u.longitude]),{padding:[24,24],maxZoom:17});
     maps.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(markerMap);
     for(const u of positioned){const label=document.createElement('span');label.textContent=u.name;label.dataset.noI18n='';maps.circleMarker([u.latitude,u.longitude],{radius:6}).addTo(markerMap).bindTooltip(label);}
    });
   }
   if(job&&data.canEdit){
    const choices=data.available.filter(u=>!data.units.some(row=>row.id===u.id));
    if(choices.length){
     link.innerHTML=`<form data-rb-assign><label class="field">Propojit jednotku<select name="unitId" required>${choices.map(u=>`<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></label><button class="btn primary" type="submit">Propojit se zakázkou</button></form>`;
     link.querySelector('form').onsubmit=guarded(async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await post(requestPath+'/job',{jobId:opts.jobId,unitId:new FormData(e.target).get('unitId')});if(until()){link.replaceChildren();await draw();}}finally{button.disabled=false;}});
    }
   }
  };
  root.querySelector('[data-rb-search]')?.addEventListener('submit',guarded(e=>{e.preventDefault();const data=new FormData(e.target);return draw(data.get('q'),data.has('unassigned'));}));
  root.querySelector('[data-rb-new]')?.addEventListener('click',guarded(()=>edit(null,opts,()=>open(opts,back))));
  await draw();
 }
 async function edit(unit,opts,back){
  if(!rainBirdAllowed(getSession(),true))return;
  clearMap();const ticket=++epoch,who=stamp(),same=()=>ticket===epoch&&who===stamp()&&root.isConnected&&modal.open;
  const root=frame('Detail jednotky',`<form data-rb-form><div class="form-grid">
  ${fields.map(([name,label,len])=>`<label class="field">${label}<input name="${name}" maxlength="${len}" ${name==='name'?'required':''} value="${esc(unit?.[name]??'')}"></label>`).join('')}
  <label class="field">Datum instalace<input type="date" name="installed" value="${esc(unit?.installed??'')}"></label>
  <label class="field">Zeměpisná šířka<input type="number" step="any" name="latitude" min="-90" max="90" value="${esc(unit?.latitude??'')}"></label>
  <label class="field">Zeměpisná délka<input type="number" step="any" name="longitude" min="-180" max="180" value="${esc(unit?.longitude??'')}"></label>
  <label class="field">Zavlažovací sekce (jedna na řádek)<textarea name="sections" maxlength="10100">${esc(unit?.sections?.join('\n')??'')}</textarea></label>
  <label class="field">Poznámky<textarea name="notes" maxlength="2000">${esc(unit?.notes??'')}</textarea></label>
  <div data-rb-customer>${!opts.customerId&&!opts.jobId?'<label class="field">Hledat zákazníka<input name="customerSearch" type="search" maxlength="100"></label><button class="btn" type="button" data-rb-find>Najít zákazníka</button><label class="field">Zákazník<select name="customerId"></select></label>':''}</div>
  </div><button class="btn primary" type="submit">Uložit</button>
  </form>${unit?'<section><h3>Související zakázky</h3><div data-rb-history></div></section>':''}`,back);
  const form=root.querySelector('form'),select=form.elements.customerId;
  let picked=opts.customerId??unit?.customerId??null;
  if(select){const none=new Option('', '');none.textContent='Bez přiřazeného zákazníka';select.add(none);if(picked){const existing=new Option(unit?.customerName||unit?.customerId,picked);existing.dataset.noI18n='';select.add(existing);select.value=picked;}select.onchange=()=>{picked=select.value||null;};}
  root.querySelector('[data-rb-find]')?.addEventListener('click',guarded(async()=>{
   const q=form.elements.customerSearch.value.trim();if(!q)return;
   const data=await db.request('/api/customers?'+new URLSearchParams({q,discipline:'irrigation'}),{cache:'no-store'});if(!same())return;
   select.length=1;
   for(const c of data.customers){const choice=new Option(c.name,c.id);choice.dataset.noI18n='';select.add(choice);}
   if(picked&&![...select.options].some(o=>o.value===picked))select.add(new Option(picked,picked));select.value=picked||'';
  }));
  form.onsubmit=guarded(async e=>{
   e.preventDefault();if(!same())return;const button=form.querySelector('button[type="submit"]');if(button.disabled)return;button.disabled=true;
   const b=Object.fromEntries(new FormData(form));delete b.customerSearch;delete b.customerId;
   b.latitude=b.latitude===''?null:Number(b.latitude);b.longitude=b.longitude===''?null:Number(b.longitude);b.sections=b.sections.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);b.customerId=picked;
   if(unit){b.id=unit.id;b.version=unit.version;}
   try{await post(requestPath,b);if(same())await back();}finally{button.disabled=false;}
  });
  if(unit){const history=root.querySelector('[data-rb-history]');try{
   const {jobs,milestones}=await db.request(requestPath+'/history?'+new URLSearchParams({unitId:unit.id}),{cache:'no-store'});if(!same())return;
   const stats=[['Poslední servis',milestones?.lastService],['Poslední zazimování',milestones?.lastWinter],['Poslední jarní spuštění',milestones?.lastSpring]];
   history.innerHTML=`<dl>${stats.map(([label,day])=>`<dt>${label}</dt><dd>${day?'<time datetime="'+esc(day)+'" data-no-i18n>'+esc(day)+'</time>':'Nedoloženo'}</dd>`).join('')}</dl>`+(jobs.map(j=>`<p><button class="btn" type="button" data-rb-job="${esc(j.id)}" data-no-i18n>${esc(j.title)}</button>${j.observed_date?'<time datetime="'+esc(j.observed_date)+'" data-no-i18n> '+esc(j.observed_date)+'</time>':''}${j.has_protocols?'<button class="btn" type="button" data-rb-protocols="'+esc(j.id)+'">Výkazy a protokoly</button>':''}</p>`).join('')||'<p>Žádné související zakázky.</p>');
   history.querySelectorAll('[data-rb-protocols]').forEach(x=>x.onclick=()=>document.dispatchEvent(new CustomEvent('open-documents',{detail:{jobId:x.dataset.rbProtocols}})));
   history.querySelectorAll('[data-rb-job]').forEach(x=>x.onclick=guarded(()=>onJob(x.dataset.rbJob)));
  }catch(e){if(same())history.textContent=e.message;}}
 }
 return {open, clear:clearMap, settingsMarkup:()=>rainBirdAllowed(getSession(),true)?'<section class="card"><h3>Závlahové systémy</h3><p>Evidence jednotek Rain Bird a přístup do IQ4.</p><button class="btn" type="button" data-rb-settings>Závlahové systémy</button></section>':''};
}
