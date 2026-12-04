const dispatchIcon='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 1-8 8H5l2-4a8 8 0 1 1 13-4Z"/><path d="M9 10h6M9 13h4"/></svg>';
export function createDispatchUI({db,getSession,esc,onOpenJob}){
 const panel=document.createElement('dialog');panel.id='dispatch-center';panel.className='dispatch-center';panel.setAttribute('aria-labelledby','dispatch-title');document.body.append(panel);
 let attachedJob=null;let generation=0,selected=null,items=[],messages=[],cursor=null,pending=null,busy=false,peopleMode=false,pollTimer=null,polling=false,badgeCount=0,badgeEpoch=0,badgeFlight=false,readSent=new Set();
 const actor=()=>getSession()?.user?.id;
 const allowed=()=>!!actor()&&getSession()?.features?.dispatch===true&&!getSession()?.rolePreview?.active;
 const canSend=()=>allowed()&&getSession()?.workspace?.state!=='read_only'&&(selected?.kind!=='announcement'||['owner','administrator','admin'].includes(getSession()?.user?.role));
 const manager=()=>allowed()&&getSession()?.workspace?.state!=='read_only'&&['owner','administrator','admin'].includes(getSession()?.user?.role);
 const request=(path,options={})=>db.request('/api/dispatch/conversations'+path,options);
 const live=(ticket,user)=>panel.open&&generation===ticket&&actor()===user&&allowed();
 function paintBadge(){for(const b of document.querySelectorAll('[data-dispatch-badge]')){b.hidden=!badgeCount;b.textContent=badgeCount>99?'99+':String(badgeCount);b.parentElement.setAttribute('aria-label','Dispečink'+(badgeCount?' · '+badgeCount+' nepřečtených':''));}}
 async function refreshBadge(){if(!allowed()||document.hidden||!navigator.onLine||badgeFlight){if(!allowed()){badgeCount=0;paintBadge();}return;}const epoch=badgeEpoch,user=actor();badgeFlight=true;try{const data=await request('/unread');if(epoch===badgeEpoch&&user===actor()&&allowed()){badgeCount=Number(data.unreadCount)||0;paintBadge();}}catch(e){if(epoch===badgeEpoch&&[401,403,404].includes(e.status)){badgeCount=0;paintBadge();}}finally{if(epoch===badgeEpoch)badgeFlight=false;}}
 setInterval(()=>void refreshBadge(),15000);
 function acknowledgeVisible(){
  if(!panel.open||document.hidden||!selected||!allowed()||getSession()?.workspace?.state==='read_only')return;
  const history=panel.querySelector('.dispatch-history');if(!history)return;const bounds=history.getBoundingClientRect();
  const ids=[...history.querySelectorAll('[data-dispatch-message]')].filter(el=>{const r=el.getBoundingClientRect();return r.bottom>bounds.top&&r.top<bounds.bottom&&el.dataset.incoming==='true'&&!readSent.has(el.dataset.dispatchMessage);}).map(el=>el.dataset.dispatchMessage).slice(0,50);
  if(!ids.length)return;const id=selected.id,epoch=badgeEpoch,user=actor();ids.forEach(x=>readSent.add(x));
  void request('/'+encodeURIComponent(id)+'/read',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messageIds:ids})}).then(data=>{if(epoch!==badgeEpoch||user!==actor()||!allowed())return;const item=items.find(c=>c.id===id);if(item){item.unreadCount=data.unreadCount;if(!panel.querySelector('.dispatch-people-form'))list();}void refreshBadge();}).catch(()=>{if(epoch===badgeEpoch)ids.forEach(x=>readSent.delete(x));});
 }
 panel.addEventListener('scroll',e=>{if(e.target.matches?.('.dispatch-history'))acknowledgeVisible();},true);
 const button=()=>allowed()?'<button type="button" class="dispatch-trigger" data-dispatch-open aria-label="Dispečink" title="Dispečink">'+dispatchIcon+'<span class="dispatch-unread" data-dispatch-badge '+(badgeCount?'':'hidden')+'>'+(badgeCount>99?'99+':badgeCount)+'</span></button>':'';
 function clear(){attachedJob=null;badgeEpoch++;badgeCount=0;badgeFlight=false;readSent.clear();paintBadge();clearTimeout(pollTimer);pollTimer=null;polling=false;generation++;selected=null;items=[];messages=[];cursor=null;pending=null;busy=false;peopleMode=false;if(panel.open)panel.close();panel.replaceChildren();panel.classList.remove('has-thread');}
 panel.addEventListener('close',()=>{if(!panel.open)clear();});
 function shell(){panel.innerHTML='<header class="dispatch-header"><div><h2 id="dispatch-title">Dispečink</h2><p>Pracovní komunikace</p></div><button type="button" class="btn small" data-dispatch-close aria-label="Zavřít Dispečink">Zavřít</button></header><div class="dispatch-layout"><aside class="dispatch-list" aria-label="Konverzace"></aside><section class="dispatch-thread" aria-label="Zprávy"></section></div><p class="dispatch-status" role="status" aria-live="polite"></p>';}
 const status=text=>{const el=panel.querySelector('.dispatch-status');if(el)el.textContent=text;};
 function list(){const el=panel.querySelector('.dispatch-list');if(!el)return;el.innerHTML='<div class="dispatch-list-head"><strong>Konverzace</strong><button type="button" class="btn small" data-dispatch-new>Nová zpráva</button>'+(manager()?'<button type="button" class="btn small" data-dispatch-group>Nová skupina</button>':'')+'<button type="button" class="btn small" data-dispatch-refresh>Obnovit</button></div>'+(items.length?items.map(c=>'<button type="button" class="dispatch-conversation" aria-pressed="'+(selected?.id===c.id)+'" data-dispatch-id="'+esc(c.id)+'">'+dispatchIcon+'<span><strong>'+esc(c.title||'Konverzace')+'</strong><small>'+esc(({irrigation:'Závlaha',garden:'Garden',local:'Tým'})[c.discipline]||'')+'</small></span>'+(c.unreadCount?'<span class="dispatch-count">'+esc(c.unreadCount>99?'99+':c.unreadCount)+'</span>':'')+'</button>').join(''):'<p class="dispatch-empty">Zatím nemáte žádné konverzace.</p>');}
 function jobCard(m){return m.job?'<button type="button" class="dispatch-job-card" data-dispatch-job-open="'+esc(m.job.id)+'"><strong>Zakázka · '+esc(m.job.title)+'</strong><small>'+esc([m.job.dueDate,m.job.plannedStart].filter(Boolean).join(' · ')||'Bez termínu')+'</small><span>Otevřít zakázku</span></button>':m.jobUnavailable?'<small>Zakázka není dostupná.</small>':'';}
 function thread(){const el=panel.querySelector('.dispatch-thread');if(!el)return;if(!selected){panel.classList.remove('has-thread');el.innerHTML='<p class="dispatch-empty">Vyberte konverzaci.</p>';return;}
 el.innerHTML='<div class="dispatch-thread-head"><button type="button" class="btn small dispatch-back" data-dispatch-back>Zpět</button><strong>'+esc(selected.title||'Konverzace')+'</strong><button type="button" class="btn small" data-dispatch-reload>Obnovit</button></div><div class="dispatch-history" tabindex="0" aria-label="Historie zpráv">'+(cursor?'<button type="button" class="btn small" data-dispatch-older>Starší zprávy</button>':'')+(messages.length?[...messages].reverse().map(m=>'<article data-dispatch-message="'+esc(m.id)+'" data-incoming="'+(m.authorId!==actor())+'" class="dispatch-message '+(m.authorId===actor()?'own':'')+'"><small>'+esc(m.authorId===actor()?'Vy':m.authorName||'Člen týmu')+'</small><p>'+esc(m.text)+'</p>'+jobCard(m)+'<time>'+esc(new Date(m.createdAt).toLocaleString('cs-CZ',{timeZone:'Europe/Prague',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}))+'</time>'+(m.authorId===actor()&&m.readCount?'<small class="dispatch-read">✓✓ '+(selected.kind==='direct'?'Přečteno':'Přečetlo '+esc(m.readCount))+'</small>':'')+'</article>').join(''):'<p class="dispatch-empty">Zatím žádné zprávy.</p>')+'</div>'+(canSend()?'<form class="dispatch-compose"><label class="dispatch-visually-hidden" for="dispatch-text">Zpráva</label><textarea id="dispatch-text" maxlength="4000" rows="2" placeholder="Napsat zprávu…" required></textarea>'+(getSession()?.features?.jobs!==false?'<button type="button" class="btn small" data-dispatch-attach>Zakázka</button>':'')+'<button type="submit" class="btn primary">Odeslat</button><div class="dispatch-attachment"></div></form>':'<p class="dispatch-empty">Tato konverzace je pouze ke čtení.</p>');panel.classList.toggle('has-thread',true);paintAttachment();}
 function paintAttachment(){const el=panel.querySelector('.dispatch-attachment');if(el)el.innerHTML=attachedJob?'<span>'+esc(attachedJob.title)+'</span> <button type="button" class="btn small" data-dispatch-detach>Odebrat</button>':'';}
 async function chooseJob(){
  if(!selected||busy||!canSend()||getSession()?.features?.jobs===false)return;
  const ticket=generation,user=actor(),id=selected.id,box=panel.querySelector('.dispatch-attachment');if(!box)return;
  box.innerHTML='<label>Vyhledat zakázku <input type="search" data-dispatch-job-search maxlength="100"></label><div data-dispatch-job-results></div>';
  const input=box.querySelector('input'),results=box.querySelector('[data-dispatch-job-results]');let serial=0;
  async function search(){const n=++serial;try{const data=await request('/'+encodeURIComponent(id)+'/jobs?q='+encodeURIComponent(input.value));if(!live(ticket,user)||selected?.id!==id||n!==serial||!results.isConnected)return;results.replaceChildren();for(const job of data.jobs||[]){const b=document.createElement('button');b.type='button';b.className='btn small';b.textContent=job.title+(job.dueDate?' · '+job.dueDate:'');b.onclick=()=>{attachedJob=job;paintAttachment();};results.append(b);}if(!results.children.length)results.textContent='Žádné dostupné zakázky.';}catch{if(results.isConnected)results.textContent='Zakázky se nepodařilo načíst.';}}
  input.oninput=()=>void search();await search();input.focus();
 }
 async function loadList(){const ticket=++generation,user=actor();status('Načítám konverzace…');try{const data=await request('');if(!live(ticket,user))return;items=data.conversations||[];peopleMode=false;attachedJob=null;selected=null;messages=[];cursor=null;pending=null;panel.classList.remove('has-thread');list();thread();status('');}catch(e){if(live(ticket,user)){items=[];selected=null;messages=[];pending=null;list();thread();status('Konverzace se nepodařilo načíst. Zkontrolujte připojení nebo dostupnost Dispečinku.');}}}
 async function group(){
  if(!manager()||busy)return;peopleMode=false;selected=null;messages=[];cursor=null;pending=null;thread();
  const el=panel.querySelector('.dispatch-list'),workspace=getSession()?.workspace,disciplines=workspace?.disciplines||[];
  el.innerHTML='<div class="dispatch-list-head"><strong>Nová skupina</strong><button type="button" class="btn small" data-dispatch-refresh>Zpět</button></div><form class="dispatch-group-form dispatch-people-form">'+(workspace?'<label>Obor <select name="discipline">'+disciplines.map(d=>'<option value="'+esc(d)+'">'+esc(d==='garden'?'Garden':'Závlaha')+'</option>').join('')+'</select></label>':'')+'<button type="button" class="btn" data-dispatch-team>Aktivovat skupinu celého týmu</button><label>Název vlastní skupiny<input name="title" maxlength="120" required></label><p>Vyberte účastníky (nejvýše 50).</p><div class="dispatch-group-members"></div><button type="submit" class="btn primary">Vytvořit skupinu</button></form>';
  if(workspace&&disciplines.includes(workspace.selectedDiscipline))el.querySelector('select').value=workspace.selectedDiscipline;
  await groupPeople();
 }
 async function groupPeople(){
  const form=panel.querySelector('.dispatch-group-form');if(!form||busy)return;
  const ticket=++generation,user=actor(),discipline=new FormData(form).get('discipline'),query=discipline?'?discipline='+encodeURIComponent(discipline):'';busy=true;status('Načítám účastníky…');
  const box=form.querySelector('.dispatch-group-members');box.replaceChildren();const select=form.querySelector('select');if(select)select.disabled=true;
  try{const data=await request('/people'+query);if(!live(ticket,user))return;box.innerHTML=(data.people||[]).map(p=>'<label class="dispatch-member-check"><input type="checkbox" name="member" value="'+esc(p.id)+'"><span>'+esc(p.name)+'</span></label>').join('')||'<p>Žádní dostupní kolegové.</p>';status('');}catch(e){if(live(ticket,user))status('Účastníky nelze načíst.');}finally{if(generation===ticket){busy=false;if(select)select.disabled=false;}}
 }
 async function createGroup(team=false){
  const form=panel.querySelector('.dispatch-group-form');if(!form||busy||!manager())return;
  const data=new FormData(form),discipline=data.get('discipline'),query=discipline?'?discipline='+encodeURIComponent(discipline):'',title=String(data.get('title')||'').trim(),memberIds=data.getAll('member');
  if(!team&&(!title||!memberIds.length||memberIds.length>50)){status('Zadejte název a vyberte 1 až 50 kolegů.');return;}
  const ticket=++generation,user=actor();busy=true;status('Vytvářím skupinu…');
  try{const result=await request(team?'/team'+query:'',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(team?{}:{id:crypto.randomUUID(),title,discipline,memberIds})});if(!live(ticket,user))return;attachedJob=null;selected=result.conversation;items=[selected,...items.filter(c=>c.id!==selected.id)];messages=[];cursor=null;pending=null;list();thread();busy=false;await loadMessages();}catch(e){if(live(ticket,user))status('Skupinu nelze vytvořit.');}finally{if(generation===ticket)busy=false;}
 }
 async function people(){
  if(busy)return;peopleMode=true;attachedJob=null;selected=null;messages=[];cursor=null;pending=null;panel.classList.remove('has-thread');thread();
  const el=panel.querySelector('.dispatch-list'),workspace=getSession()?.workspace,disciplines=workspace?.disciplines||[];
  el.innerHTML='<div class="dispatch-list-head"><strong>Nová zpráva</strong><button type="button" class="btn small" data-dispatch-refresh>Zpět</button></div><form class="dispatch-people-form">'+(workspace?'<label>Obor <select name="discipline">'+disciplines.map(d=>'<option value="'+esc(d)+'">'+esc(d==='garden'?'Garden':'Závlaha')+'</option>').join('')+'</select></label>':'')+'<label>Hledat kolegu <input name="q" maxlength="100" type="search" placeholder="Jméno"></label><button class="btn small" type="submit">Hledat</button></form><div class="dispatch-people-results"></div>';
  if(workspace&&disciplines.includes(workspace.selectedDiscipline))el.querySelector('select').value=workspace.selectedDiscipline;
  await findPeople();
 }
 async function findPeople(){
  if(busy||!peopleMode)return;const form=panel.querySelector('.dispatch-people-form');if(!form)return;const params=new URLSearchParams(new FormData(form)),ticket=++generation,user=actor();busy=true;status('Načítám kolegy…');
  try{const data=await request('/people?'+params);if(!live(ticket,user))return;const el=panel.querySelector('.dispatch-people-results');el.innerHTML=(data.people||[]).map(p=>'<button type="button" class="dispatch-conversation" data-dispatch-peer="'+esc(p.id)+'">'+dispatchIcon+'<span><strong>'+esc(p.name)+'</strong></span></button>').join('')||'<p class="dispatch-empty">Žádný dostupný kolega.</p>';status('');}catch(e){if(live(ticket,user))status('Seznam kolegů nelze načíst.');}finally{if(generation===ticket)busy=false;}
 }
 async function startDirect(peerId){
  const form=panel.querySelector('.dispatch-people-form');if(!form||busy)return;const discipline=new FormData(form).get('discipline'),query=discipline?'?discipline='+encodeURIComponent(discipline):'',ticket=++generation,user=actor();busy=true;status('Otevírám konverzaci…');
  try{const data=await request('/direct'+query,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({peerId})});if(!live(ticket,user))return;attachedJob=null;selected=data.conversation;items=[selected,...items.filter(c=>c.id!==selected.id)];peopleMode=false;messages=[];cursor=null;pending=null;list();thread();busy=false;await loadMessages();}catch(e){if(live(ticket,user))status('Konverzaci nelze otevřít.');}finally{if(generation===ticket)busy=false;}
 }
 async function open(){if(!allowed()||panel.open)return;clear();panel.classList.remove('has-thread');shell();panel.showModal();list();thread();await loadList();schedulePoll();}
 function schedulePoll(){clearTimeout(pollTimer);if(panel.open&&allowed())pollTimer=setTimeout(()=>void poll(),5000);}
 async function poll(){
  if(!panel.open||!allowed())return;
  if(document.hidden||!navigator.onLine||busy||polling||panel.querySelector('.dispatch-people-form')){schedulePoll();return;}
  const ticket=generation,user=actor(),id=selected?.id;polling=true;
  try{
   const data=await request('');
   if(!live(ticket,user)||busy||selected?.id!==id||panel.querySelector('.dispatch-people-form'))return;
   const next=data.conversations||[];
   if(JSON.stringify(next)!==JSON.stringify(items)){items=next;list();}
   if(!id)return;
   const page=await request('/'+encodeURIComponent(id)+'/messages');
   if(!live(ticket,user)||busy||selected?.id!==id)return;
   const incoming=page.messages||[];
   if(!incoming.length)return;
   const known=new Set(messages.map(m=>m.id));
   const added=incoming.filter(m=>!known.has(m.id));const changed=incoming.some(m=>messages.some(old=>old.id===m.id&&(old.readCount!==m.readCount||JSON.stringify(old.job)!==JSON.stringify(m.job)||old.jobUnavailable!==m.jobUnavailable)));if(!added.length&&!changed){acknowledgeVisible();return;}const byId=new Map(incoming.map(m=>[m.id,m]));messages=messages.map(m=>byId.get(m.id)||m);
   const history=panel.querySelector('.dispatch-history'),atBottom=history&&history.scrollHeight-history.scrollTop-history.clientHeight<60;
   const oldTop=history?.scrollTop||0,oldHeight=history?.scrollHeight||0;
   // If more than one page arrived, reconnect the timeline at the newest page; older history remains reachable.
   const overlap=incoming.some(m=>known.has(m.id));
   if(messages.length&&!overlap&&page.nextCursor){messages=incoming;cursor=page.nextCursor;}
   else{if(!messages.length)cursor=page.nextCursor;messages=[...added,...messages];}
   const composer=panel.querySelector('.dispatch-compose');const focused=document.activeElement,wasFocused=composer?.contains(focused);
   thread();const replacement=panel.querySelector('.dispatch-compose');if(composer&&replacement)replacement.replaceWith(composer);
   const fresh=panel.querySelector('.dispatch-history');if(fresh)fresh.scrollTop=atBottom?fresh.scrollHeight:Math.max(0,oldTop);
   if(wasFocused&&focused?.isConnected)focused.focus({preventScroll:true});acknowledgeVisible();
  }catch(e){if(live(ticket,user)&&[401,403,404].includes(e.status)){clear();return;}}
  finally{polling=false;schedulePoll();}
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshBadge();if(!document.hidden&&panel.open){clearTimeout(pollTimer);void poll();}});
 window.addEventListener('online',()=>{if(panel.open){clearTimeout(pollTimer);void poll();}});
 async function loadMessages(older=false){if(!selected||busy)return;const ticket=++generation,user=actor(),id=selected.id,oldDraft=panel.querySelector('textarea')?.value||'',path='/'+encodeURIComponent(id)+'/messages';busy=true;status('Načítám zprávy…');try{const data=await request(path+(older&&cursor?'?cursor='+encodeURIComponent(cursor):''));if(!live(ticket,user))return;messages=older?[...new Map([...messages,...data.messages].map(m=>[m.id,m])).values()]:data.messages;cursor=data.nextCursor;thread();const input=panel.querySelector('textarea');if(input)input.value=oldDraft;const history=panel.querySelector('.dispatch-history');if(history&&!older)history.scrollTop=history.scrollHeight;acknowledgeVisible();status('');}catch(e){if(live(ticket,user)){if([401,403,404].includes(e.status)){selected=null;messages=[];cursor=null;pending=null;panel.classList.remove('has-thread');list();thread();}status('Zprávy nelze načíst. Zkuste obnovit konverzaci.');}}finally{if(generation===ticket)busy=false;}}
 panel.addEventListener('click',async e=>{const target=e.target.closest('button');if(!target)return;if(target.matches('[data-dispatch-close]')){clear();return;}if(busy)return;if(target.matches('[data-dispatch-job-open]')){const job=target.dataset.dispatchJobOpen;clear();await onOpenJob?.(job);return;}if(target.matches('[data-dispatch-attach]')){await chooseJob();return;}if(target.matches('[data-dispatch-detach]')){attachedJob=null;paintAttachment();return;}if(target.matches('[data-dispatch-group]')){await group();return;}if(target.matches('[data-dispatch-team]')){await createGroup(true);return;}if(target.matches('[data-dispatch-new]')){await people();return;}if(target.matches('[data-dispatch-peer]')){await startDirect(target.dataset.dispatchPeer);return;}if(target.matches('[data-dispatch-refresh]')){await loadList();return;}if(target.matches('[data-dispatch-back]')){attachedJob=null;selected=null;messages=[];cursor=null;pending=null;generation++;panel.classList.remove('has-thread');list();thread();return;}if(target.matches('[data-dispatch-id]')){attachedJob=null;selected=items.find(c=>c.id===target.dataset.dispatchId);messages=[];cursor=null;pending=null;list();thread();await loadMessages();return;}if(target.matches('[data-dispatch-reload]'))await loadMessages();if(target.matches('[data-dispatch-older]'))await loadMessages(true);});
 panel.addEventListener('change',e=>{if(e.target.matches('.dispatch-group-form select'))void groupPeople();else if(e.target.matches('.dispatch-people-form select'))void findPeople();});
 panel.addEventListener('submit',async e=>{if(e.target.matches('.dispatch-group-form')){e.preventDefault();await createGroup();return;}if(e.target.matches('.dispatch-people-form')){e.preventDefault();await findPeople();return;}if(!e.target.matches('.dispatch-compose'))return;e.preventDefault();if(busy||!selected||!canSend())return;const input=e.target.querySelector('textarea'),send=e.target.querySelector('button[type=submit]'),value=input.value.trim();if(!value)return;const ticket=++generation,user=actor(),id=selected.id;const payload=pending?.text===value&&pending?.jobId===(attachedJob?.id||null)?pending:{id:crypto.randomUUID(),text:value,jobId:attachedJob?.id||null};pending=payload;busy=true;send.disabled=true;input.disabled=true;status('Odesílám…');try{const data=await request('/'+encodeURIComponent(id)+'/messages',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});if(!live(ticket,user))return;pending=null;attachedJob=null;messages=[data.message,...messages.filter(m=>m.id!==data.message.id)];thread();const history=panel.querySelector('.dispatch-history');if(history)history.scrollTop=history.scrollHeight;status('Zpráva odeslána.');}catch(e){if(live(ticket,user)){if([401,403,404].includes(e.status)){selected=null;messages=[];cursor=null;pending=null;panel.classList.remove('has-thread');list();thread();}status('Zprávu se nepodařilo odeslat. Pokud je přístup stále povolen, zkuste to znovu.');}}finally{if(generation===ticket){busy=false;send.disabled=false;input.disabled=false;}}});
 document.addEventListener('click',e=>{if(e.target.closest('[data-dispatch-open]'))void open();});
 return {button,clear,refreshBadge};
}
