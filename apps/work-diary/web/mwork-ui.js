const states={active:'V záruce',expired:'Po záruce',missing:'Ověřit podpis',cancel:'Zrušený výjezd',future:'Před předáním'};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
const signed=w=>['ok','different'].includes(w.kind)&&w.sig&&w.signedEnd;
export function warrantyState(w,day=today()){
 if(w.kind==='cancel')return 'cancel';
 if(!signed(w))return 'missing';
 return day<w.sig?'future':day<=w.signedEnd?'active':'expired';
}
const fold=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const date=value=>value?String(value).slice(0,10).split('-').reverse().join('. '):'—';
const stamp=value=>value?date(value)+' '+String(value).slice(11,16):'—';
const loading='<p role="status">Načítám…</p>';
const failure='<p role="alert">Historii mWork se nepodařilo načíst.</p>';
const summaryStyle='style="cursor:pointer;min-height:44px;padding-block:10px;overflow-wrap:anywhere"';

export function createMworkUI({db,getSession,esc,showModal,modal,actor,detail,toast}){
 const enabled=()=>getSession()?.user?.role==='owner'&&!getSession()?.rolePreview?.active&&getSession()?.features?.customers!==false&&getSession()?.features?.jobs!==false;
 const request=options=>db.request('/api/mwork',{forceNetwork:true,cache:'no-store',...options});
 const value=v=>`<span data-no-i18n>${esc(String(v??''))}</span>`;
 function record(person,files,archive){
  const day=today(),seen=new Set();
  function link([title,url]){
   const id=/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)(?:\/|$)/.exec(url)?.[1];
   if(!id)return '';
   if(files.has(id))return `<p><button type="button" class="btn small" data-attachment-photo="/api/mwork/files/${id}">${title?value(title):'Předávací protokol PDF'}</button></p>`;
   const href='https://drive.google.com/file/d/'+id+'/view';
   return `<p><a target="_blank" rel="noopener noreferrer" href="${href}">${title?value(title):'Předávací protokol PDF'} ↗</a></p>`;
  }
  const attachments=rows=>rows.length?`<details><summary ${summaryStyle}><span>Přílohy</span> ${value(rows.length)}</summary>${rows.map(link).join('')}</details>`:'';
  function warranty(w){
   return `<article class="customer-history-row"><strong>${states[warrantyState(w,day)]}</strong> · ${value('#'+w.num)}
    ${signed(w)?`<p>Záruka od podpisu · 24 měsíců<br><strong>${value(date(w.sig)+' – '+date(w.signedEnd))}</strong></p>`:''}
    <details><summary ${summaryStyle}>${value(w.where||w.num)}</summary>
    <p><span>Datum protokolu</span> ${value(date(w.doc))}</p><p><span>Podpis zákazníka</span> ${value(date(w.sig))}</p>
    <p>${value(w.condition)}</p>${link([null,w.url])}</details></article>`;
  }
  function visit(v){
   const order=person.orders[v.n],first=!seen.has(v.n);
   seen.add(v.n);
   const items=first&&order.items.length?`<details><summary ${summaryStyle}>Práce a materiál za zakázku</summary><ul data-no-i18n>${order.items.map(([t,n,u])=>`<li>${esc([t,n,u].join(' · '))}</li>`).join('')}</ul></details>`:'';
   return `<details class="customer-history-row"><summary ${summaryStyle}>${value(date(v.date)+' · #'+v.n+' · '+order.name)}<br><small>${value([v.type,v.state].filter(Boolean).join(' · '))}</small></summary>
    <p>${value(order.address)}</p>
    ${v.date0?`<p><span>Termín</span> ${value(date(v.date0))}</p><p><span>Technik</span> ${value(v.by)}</p>`:''}
    ${v.at?`<p><span>Příjezd</span> ${value(stamp(v.at))}</p>`:''}${v.finish?`<p><span>Ukončení</span> ${value(stamp(v.finish))}</p>`:''}
    ${order.brief?`<p style="white-space:pre-wrap">${value(order.brief)}</p>`:''}
    ${v.note?`<p style="white-space:pre-wrap">${value(v.note)}</p>`:''}
    ${v.docs.map(link).join('')}${items}${first?attachments(order.files):''}</details>`;
  }
  return `<section style="min-width:0;overflow-wrap:anywhere"><h3>${archive?value(person.name):'Historie mWork'}</h3>
   ${archive&&person.customerId?`<button type="button" class="btn small" data-mwork-profile="${esc(person.customerId)}">Otevřít zákazníka</button>`:''}
   ${person.w.map(warranty).join('')||'<p>Bez předávacího protokolu</p>'}
   ${attachments(person.files)}
   <details ${archive?'open':''}><summary ${summaryStyle}><span>Zakázky a výjezdy</span> ${value(Object.keys(person.orders).length+' / '+person.events.filter(v=>v.date0).length)}</summary>
   ${person.events.map(visit).join('')}</details></section>`;
 }
 async function profile(id){
  const host=modal.querySelector('[data-mwork-profile-history]'),who=actor();
  if(!host||!enabled())return;
  const live=()=>host.isConnected&&enabled()&&actor()===who;
  host.innerHTML=loading;
  try{
   const {people,files}=await request();
   if(!live())return;
   const linked=people.filter(p=>p.customerId===id),stored=new Set(files);
   host.innerHTML=linked.map(p=>record(p,stored,false)).join('');
   host.hidden=!linked.length;
  }catch{if(live())host.innerHTML=failure;}
 }
 function open(){
  if(!enabled())return;
  const who=actor();
  showModal('Historie mWork',`<section data-customer-dialog id="mwork-archive" style="min-width:0;overflow-wrap:anywhere">
   <details class="customer-history-row"><summary ${summaryStyle}>Import mWork</summary>
   <label class="field">JSON<textarea id="mwork-input" data-no-i18n autocomplete="off" spellcheck="false" rows="3" style="max-width:100%;width:100%"></textarea></label>
   <button class="btn primary" type="button" id="mwork-submit">Importovat</button>
   <button class="btn" type="button" id="mwork-copy">Kopírovat přílohy z Disku</button>
   <p role="status" id="mwork-result"></p></details>
   <details><summary ${summaryStyle}>Novější export mWork</summary><div id="mwork-v2" role="region" aria-label="Novější export mWork"></div></details>
   <label class="field">Hledat zákazníka<input type="search" id="mwork-search" placeholder="Jméno, adresa nebo číslo zakázky"></label>
   <label class="field">Záruka<select id="mwork-filter"><option value="">Všichni</option>${Object.entries(states).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}<option value="different">Odlišné datum podpisu</option><option value="none">Bez předávacího protokolu</option></select></label>
   <label class="field">Zákazník<select id="mwork-person" data-no-i18n style="max-width:100%;width:100%"></select></label>
   <p id="mwork-count"></p><details><summary style="cursor:pointer;min-height:44px">Nepřiřazeno</summary><div id="mwork-unlinked"></div></details><div id="mwork-card">${loading}</div></section>`);
  const host=modal.querySelector('#mwork-archive'),get=id=>host.querySelector('#mwork-'+id);
  const live=()=>host.isConnected&&enabled()&&actor()===who;
  const picker=get('person'),search=get('search'),filter=get('filter'),card=get('card');
  let entries=[],files=new Set(),revision=0;
  function paint(){
   if(!live())return;
   const p=entries[Number(picker.value)]?.person;
   card.innerHTML=picker.value&&p?record(p,files,true):'<p>Žádná shoda.</p>';
   const button=card.querySelector('[data-mwork-profile]');
   if(button)button.onclick=()=>{if(live())detail(button.dataset.mworkProfile).catch(e=>toast(e.message,true));};
  }
  function update(){
   if(!live())return;
   const term=fold(search.value),choice=filter.value,day=today(),previous=picker.value;
   const matches=entries.filter(({person:p,key})=>key.includes(term)&&(!choice||(choice==='none'?!p.w.length:p.w.some(w=>choice==='different'?w.kind===choice:warrantyState(w,day)===choice))));
   picker.innerHTML=matches.map(({index,person:p})=>`<option value="${index}" ${String(index)===previous?'selected':''}>${esc(p.name)}</option>`).join('');
   paint();
  }
  async function load(){
   const version=++revision;
   try{
    const data=await request();
    if(!live()||revision!==version)return;
    files=new Set(data.files);
    get('count').innerHTML=`<span>Zákazníci</span> ${value(data.people.length)} · <span>Propojeno</span> ${value(data.linked)} · <span>Přílohy</span> ${value(files.size)}`;
    get('unlinked').innerHTML=data.people.filter(p=>!p.customerId).map(p=>'<p>'+value([p.name,...new Set(Object.values(p.orders).map(o=>o.address))].join(' · '))+'</p>').join('');
    entries=data.people.map(p=>({person:p,key:fold([p.name,...Object.entries(p.orders).flatMap(([n,j])=>[n,j.address,j.name])].join(' '))})).sort((a,b)=>a.person.name.localeCompare(b.person.name,'cs'));
    entries.forEach((v,i)=>v.index=i);
    search.oninput=filter.onchange=update;
    picker.onchange=paint;
    update();
   }catch{if(live()&&revision===version)card.innerHTML=failure;}
  }
  const newer=get('v2');
  newer.parentElement.addEventListener('toggle',async()=>{
   if(!newer.parentElement.open||!live()||newer.dataset.loaded)return;
   newer.dataset.loaded='loading';newer.innerHTML=loading;
   try{
    const view=await db.request('/api/mwork/v2',{forceNetwork:true,cache:'no-store'});
    if(!live())return;
    if(!Array.isArray(view.customers))throw Error();
    const name=p=>String(p.record?.['Název']||p.baseline?.name||'').trim();
    const customers=view.customers.filter(p=>p.orders.length).sort((a,b)=>name(a).localeCompare(name(b),'cs'));
    newer.innerHTML=`<p>Zákazníci ${value(view.counts.customers)} · Zakázky ${value(view.counts.orders)} · Výjezdy ${value(view.counts.visits)} · Nepřiřazené výjezdy ${value(view.counts.heldVisits)}</p><label class="field">Zákazník <select data-v2-pick data-no-i18n></select></label><div data-v2-orders></div>`;
    const pick=newer.querySelector('[data-v2-pick]'), out=newer.querySelector('[data-v2-orders]');
    customers.forEach((p,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=name(p)||'—';pick.append(option);});
    const statuses={Completed:'Dokončený',Cancelled:'Zrušený',Planned:'Naplánovaný',WaitingToConfirm:'Čeká na potvrzení',Open:'Otevřená'};
    const paint=()=>{
     if(!live())return;
     const p=customers[Number(pick.value)];
     out.innerHTML=p?p.orders.map(o=>{
      const x=o.latest||{}, old=o.baseline||{};
      return `<details class="customer-history-row"><summary ${summaryStyle}>${value('#'+String(x['Číslo zakázky']??old.code??'—'))} · ${value(x['Název zakázky']||old.name||'—')}</summary><p>${value(statuses[x.Stav]||x.Stav||statuses[old.state]||old.state)}</p>${o.visits.map(v=>{const a=v.latest||{};return `<p>${value(date(a.Datum))} · ${value(a.Kategorie)} · ${value(statuses[a.Stav]||a.Stav)}</p>`}).join('')}</details>`;
     }).join(''):'';
    };
    pick.onchange=paint;paint();newer.dataset.loaded='ready';
   }catch{if(live()){newer.innerHTML='<p role="status">Novější export zatím není dostupný.</p>';delete newer.dataset.loaded;}}
  });
  const input=get('input'),submit=get('submit'),result=get('result');
  const copy=get('copy');
  copy.onclick=async()=>{
   if(!live()||copy.disabled)return;
   copy.disabled=submit.disabled=true;
   result.innerHTML=loading;
   let offset=0,saved=0,failed=0;
   try{
    while(live()&&modal.open){
     const batch=await request({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({copy:true,offset})});
     if(!live())return;
     saved+=batch.saved;
     failed+=batch.failed;
     result.innerHTML=`<span>Uloženo</span> ${value(saved+' / '+batch.total)} · <span>Chyby</span> ${value(failed)}`;
     if(batch.next===null||(offset===0&&failed>=8&&!saved))break;
     if(!Number.isInteger(batch.next)||batch.next<=offset)throw Error();
     offset=batch.next;
    }
   }catch(e){if(live())result.textContent=e.status?e.message:'Import se nezdařil.';}
   finally{
    copy.disabled=submit.disabled=false;
    if(saved&&live()&&modal.open)void load();
   }
  };
  submit.onclick=async()=>{
   if(!live()||submit.disabled)return;
   copy.disabled=submit.disabled=input.readOnly=true;
   result.innerHTML=loading;
   try{
    const raw=input.value.trim();
    const data=JSON.parse(raw.startsWith('gz:')?await new Response(new Blob([Uint8Array.from(atob(raw.slice(3)),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text():raw);
    if(Array.isArray(data?.people)===Array.isArray(data?.files))throw Error();
    const groups=data.people?[{people:data.people}]:Array.from({length:Math.ceil(data.files.length/12)},(_,i)=>({files:data.files.slice(i*12,i*12+12)}));
    let saved=0;
    const failed=[];
    input.value='';
    for(const group of groups){
     if(!live()||!modal.open)return;
     const batch=await request({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(group)});
     saved+=batch.saved;
     failed.push(...(batch.failed||[]));
     result.innerHTML='<span>Uloženo</span> '+value(saved)+' · <span>Chyby</span> '+value(failed.length);
     if(!saved&&failed.length>=12)break;
    }
    if(!live())return;
    input.value='';
    result.innerHTML=`<span>Uloženo</span> ${value(saved)}`+(failed?.length?'<br><span>Chyby</span> '+value(failed.join(' ')):'');
    void load();
   }catch(e){if(live()){result.textContent=e.status?e.message:'Import se nezdařil.';}}
   finally{copy.disabled=submit.disabled=input.readOnly=false;}
  };
  void load();
 }
 return {enabled,open,profile};
}

