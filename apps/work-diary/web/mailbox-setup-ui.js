export function mailboxSetupMarkup(session){
 return session?.user?.role==='owner'&&!session?.rolePreview?.active?'<details class="storage-card" data-mailbox-setup><summary>Firemní pošta</summary><div data-mailbox-content></div></details>':'';
}
export function bindMailboxSetup({db,esc,getSession}){
 const section=document.querySelector('[data-mailbox-setup]');
 if(!section||section.dataset.bound)return;
 section.dataset.bound='1';
 const actor=getSession()?.user?.id, host=section.querySelector('[data-mailbox-content]');
 const live=()=>section.isConnected&&section.open&&getSession()?.user?.id===actor&&getSession()?.user?.role==='owner'&&!getSession()?.rolePreview?.active;
 let selected='',person='',epoch=0;
 const base='/api/customer-mailboxes';
 const request=(path,method='GET',value)=>db.request(base+path,{forceNetwork:true,method,...(value===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(value)})});
 const opt=(value,name,selection)=>'<option data-no-i18n value="'+esc(value)+'"'+(value===selection?' selected':'')+'>'+esc(name)+'</option>';
 const message=e=>{const el=host.querySelector('[data-mailbox-status]');if(el&&live())el.textContent=String(e?.message||e);};
 async function load(){
  const mine=++epoch;if(!live())return;
  host.innerHTML='<p role="status" data-mailbox-status>Načítám nastavení…</p>';
  try{
   const data=await request('/manage');if(!live()||epoch!==mine)return;
   const box=data.mailboxes.find(b=>b.id===selected)||(selected==='new'?null:data.mailboxes[0]);
   selected=box?.id||'new';
   const member=data.members.find(m=>m.id===person)||data.members.find(m=>m.id===actor)||data.members[0];
   person=member?.id||'';
   const g=data.grants.find(r=>r.mailboxId===box?.id&&r.userId===person);
   let sync=null;if(box&&g?.canRead&&g?.canManage&&person===actor)sync=await request('/'+encodeURIComponent(box.id)+'/sync').catch(()=>null);
   if(!live()||epoch!==mine)return;
   host.innerHTML='<p>Připojení pošty vyžaduje nastavení na serveru. Heslo se tady nezadává. Odesílání běžné pošty je zatím vypnuté.</p>'+
    '<label class="field">Schránka<select data-mailbox-select>'+opt('new','Nová schránka',selected)+data.mailboxes.map(b=>opt(b.id,b.label,selected)).join('')+'</select></label>'+
    (!box?'<form data-mailbox-create><label class="field">E-mail<input type="email" name="address" required maxlength="254"></label><label class="field">Název<input name="label" required maxlength="100"></label><label class="field">Firma<select name="discipline"><option value="irrigation">Závlaha</option><option value="garden">Garden</option></select></label><button class="btn primary" type="submit">Přidat schránku</button></form>':
    '<p data-no-i18n>'+esc(box.address)+'</p><form data-mailbox-grant><label class="field">Uživatel<select name="member">'+data.members.map(m=>opt(m.id,m.name||m.id,person)).join('')+'</select></label><label><input name="read" type="checkbox" '+(g?.canRead?'checked':'')+'> Čtení pošty</label><label><input name="manage" type="checkbox" '+(g?.canManage?'checked':'')+'> Správa pošty</label><button class="btn primary" type="submit">Uložit přístup</button></form>'+
    (sync?.enabled?'<div class="actions">'+[['incoming','Příjem'],['outgoing','Odeslaná pošta']].map(([d,title])=>{const state=sync.checkpoints.find(c=>c.direction===d);return '<button class="btn" type="button" data-mailbox-sync="'+d+'" data-initial="'+(!state)+'">'+title+': '+(state?'Načíst novou poštu':'Začít bez staré pošty')+'</button>';}).join('')+'</div>':''))+
    '<p role="status" data-mailbox-status></p>';
   host.querySelector('[data-mailbox-select]').onchange=e=>{selected=e.target.value;void load();};
   const create=host.querySelector('[data-mailbox-create]');
   if(create)create.onsubmit=async e=>{
    e.preventDefault();if(!live()||create.dataset.busy)return;create.dataset.busy='1';const id=data.bridgeMailboxId&&!data.mailboxes.some(b=>b.id===data.bridgeMailboxId)?data.bridgeMailboxId:crypto.randomUUID();
    try{const fields=create.elements;await request('/'+encodeURIComponent(id),'PUT',{version:0,address:fields.address.value.trim(),label:fields.label.value.trim(),discipline:fields.discipline.value});selected=id;await load();}catch(e){message(e);}finally{delete create.dataset.busy;}
   };
   const grants=host.querySelector('[data-mailbox-grant]');
   if(grants){
    grants.elements.member.onchange=e=>{person=e.target.value;void load();};
    grants.onsubmit=async e=>{
     e.preventDefault();if(!live()||grants.dataset.busy)return;grants.dataset.busy='1';
     try{await request('/'+encodeURIComponent(box.id)+'/grants/'+encodeURIComponent(person),'PUT',{version:g?.version||0,canRead:grants.elements.read.checked||grants.elements.manage.checked,canManage:grants.elements.manage.checked,canDraft:!!g?.canDraft});await load();}catch(e){message(e);}finally{delete grants.dataset.busy;}
    };
   }
   for(const button of host.querySelectorAll('[data-mailbox-sync]'))button.onclick=async()=>{
    if(!live()||button.disabled)return;
    const initial=button.dataset.initial==='true';
    if(initial&&!confirm('Začít načítat pouze novou poštu od této chvíle?'))return;
    host.querySelectorAll('[data-mailbox-sync]').forEach(x=>x.disabled=true);
    try{const result=await request('/'+encodeURIComponent(box.id)+'/sync','POST',{direction:button.dataset.mailboxSync,mode:initial?'baseline':'next'});await load();message(result.baseline?'Schránka je připravena načíst novou poštu.':'Načteno e-mailů: '+result.imported);}catch(e){message(e);host.querySelectorAll('[data-mailbox-sync]').forEach(x=>x.disabled=false);}
   };
  }catch(e){message(e);}
 }
 section.ontoggle=()=>{if(section.open)void load();else{epoch++;host.replaceChildren();}};
 if(section.open)void load();
}
