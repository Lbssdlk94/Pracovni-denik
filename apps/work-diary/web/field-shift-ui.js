import {addressNavigationLink} from './map-links.js?v=workspace-roles-v1';
import {validCoordinates,distanceMeters} from './nearby.js?v=workspace-roles-v1';
import {bindDialogBack} from './view-back-stack.js';

const formatShiftClock=ms=>new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit'}).format(ms);
const shiftGps=async enabled=>{
 if(!enabled)return {gpsStatus:'disabled'};
 if(!navigator.geolocation)return {gpsStatus:'unavailable'};
 return new Promise(resolve=>{
  let done=false;const finish=value=>{if(done)return;done=true;clearTimeout(timer);resolve(value);};
  const timer=setTimeout(()=>finish({gpsStatus:'timeout'}),2200);
  try{navigator.geolocation.getCurrentPosition(p=>finish({position:{latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy},gpsStatus:'captured'}),e=>finish({gpsStatus:e.code===1?'denied':e.code===3?'timeout':'unavailable'}),{timeout:2000,maximumAge:20000,enableHighAccuracy:false});}catch{finish({gpsStatus:'unavailable'});}
 });
};
function shiftDialog(title,markup,submitLabel='Potvrdit'){
 return new Promise(resolve=>{
  const d=document.createElement('dialog'),controller=new AbortController();d.className='attendance-driver-dialog';
  d.setAttribute('aria-label',title);d.innerHTML='<form><h2>'+title+'</h2>'+markup+'<div class="modal-actions"><button type="button" class="btn" data-no>Zpět</button><button type="submit" class="btn primary">'+submitLabel+'</button></div></form>';
  document.body.append(d);d.showModal();bindDialogBack(d,{signal:controller.signal});
  d.addEventListener('close',()=>{controller.abort();d.remove();resolve(null);},{once:true});d.querySelector('[data-no]').onclick=()=>d.close();
  d.querySelector('form').onsubmit=e=>{e.preventDefault();const result=Object.fromEntries(new FormData(e.currentTarget));d.close();resolve(result);};
 });
}
export function createFieldShiftUI({db,esc,getSession,scope,toast,onQuick,onJob}){
 let revision=0;
 let data=null,selected='',key='',busy=false,flight=null,pending=null,pendingPunch=null,error='',watch=null,watchKey='',hint='';
 const root=()=>document.querySelector('[data-field-shift]');
 const live=()=>root()&&document.visibilityState==='visible';
 const write=()=>getSession()?.permissions?.write&&getSession()?.user.role!=='reader';
 const sel=()=>data?.jobs.find(j=>j.id===selected&&!j.finished)||data?.jobs.find(j=>j.mine)||data?.jobs.find(j=>!j.finished)||null;
 const request=(path,body)=>db.request(path,body?{method:'POST',forceNetwork:true,headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{forceNetwork:true});
 function stopGps(){if(watch!=null)navigator.geolocation.clearWatch(watch);watch=null;watchKey='';hint='';}
 function location(j){
  const k=live()&&write()&&getSession()?.features?.location!==false&&navigator.onLine&&navigator.geolocation&&j?.mine?.phase==='travel'&&validCoordinates(j.position)?[key,j.id,j.mine.id].join('|'):'';
  if(k===watchKey)return;
  stopGps();if(!k)return;watchKey=k;
  try{watch=navigator.geolocation.watchPosition(({coords})=>{
   if(watchKey!==k||key!==scope()||!live())return;
   const distance=distanceMeters(coords,j.position);
   const next=Number.isFinite(distance)&&coords.accuracy<=60&&distance+coords.accuracy<=130?'Vypadá to, že jste na místě. Klepněte na tlačítko a spusťte práci.':'';
   if(hint!==next){hint=next;const el=root()?.querySelector('[data-shift-gps]');if(el)el.textContent=hint;}
  },()=>{hint='';const el=root()?.querySelector('[data-shift-gps]');if(el)el.textContent='';},{maximumAge:15000,timeout:6000});}catch{}
 }
 const button=(action,label,primary=false)=>'<button type="button" class="btn '+(primary?'primary':'')+'" data-shift-action="'+action+'">'+esc(label)+'</button>';
 function paint(){
  const el=root();if(!el){stopGps();return;}
  if(key!==scope()){data=null;selected='';stopGps();}
  const j=sel(),shift=data?.shift,c=j?.mine,w=write();location(j);
  const title='<h2>Moje směna</h2>'+(busy?'<p role="status" data-shift-saving>Ukládám změnu…</p>':'');
  if(!navigator.onLine||!data){el.innerHTML=title+'<p role="status">'+esc(!navigator.onLine?'Jste offline. Změny posádky se neukládají bez připojení.':error||'Načítám směnu…')+'</p>'+button('reload','Obnovit');bind(el);return;}
  const options=data.jobs.filter(x=>!x.finished);
  const picker=options.length>1?'<label class="field">Dnešní návštěva<select data-shift-job>'+options.map(x=>'<option value="'+esc(x.id)+'" '+(x===j?'selected':'')+'>'+esc([x.startTime,x.customerName||x.title].filter(Boolean).join(' · '))+'</option>').join('')+'</select></label>':'';
  const navigation=j?addressNavigationLink(j.address,j.city,undefined,j.position):null;
  const nav=navigation?'<a class="btn" href="'+esc(navigation)+'" target="_blank" rel="noopener noreferrer">Otevřít navigaci</a>':'';
  const earlier=j&&data.myTime?.active?.jobId===j.id&&!c;
  let actions='',hintText='';
  if(w){
   if(!shift){
    actions=j?.options.length?j.options.map((x,i)=>button('join:'+i,'Začít směnu · '+x.name,true)).join('')+button('start','Začít směnu bez posádky'):button('start','Začít směnu',true);
    if(j?.options.length)hintText='Vyberte své auto. Zapíše se váš začátek směny a připojíte se k jízdě.';
   }else if(j?.approval==='confirmed'){
    if(c?.phase==='travel'){
     actions=button('arrive','Jsem na místě, začít práci',true)+nav;
     hintText=c.members.length>1?'Příjezd zapíše jeden člověk. Práce se spustí celé této posádce.':'Zapíše se příjezd a začne se počítat práce na zakázce.';
    }else if(c?.phase==='onsite'){
     actions=(c.material?button('return','Vrátit se k práci na místě',true):button('material','Odjet pro materiál')+(j.other?button('leave','Ukončit naši práci na místě',true):button('finish','Otevřít výkaz k dokončení návštěvy',true)))+(c.members.some(p=>p.material)&&!c.material&&c.members.length>1?button('return','Zapsat návrat posádky'):'')+button('add-material','Zapsat materiál')+button('photo','Přidat fotku')+button('report','Otevřít výkaz');
     hintText=c.material?'Cesta pro materiál se stále počítá jako práce.':j.other?'Tlačítko ukončí práci jen vám nebo vaší posádce. Druhá parta pokračuje.':'Návštěvu předáte ke kontrole až po odeslání výkazu.';
    }else if(earlier)actions=button('open','Otevřít rozpracovanou zakázku',true);
    else{
     actions=j.options.map((x,i)=>button('join:'+i,'Připojit se k jízdě · '+x.name,true)).join('')+(j.team&&data.driver?button('depart-shared','Zapsat výjezd s posádkou',!j.options.length):'')+button('depart',j.team?'Zapsat vlastní výjezd':'Zapsat výjezd na zakázku',!j.options.length&&!(j.team&&data.driver))+nav;
     if(j.options.length)hintText='Pokud už vaše auto vyrazilo, stačí se připojit k jeho jízdě.';
    }
   }
   if(shift&&data.remaining===0&&!data.myTime?.active){actions+=button('end','Ukončit směnu',true);hintText='Ukončí se jen vaše směna. Kolegové ji ukončí sami.';}
   if(shift&&data.remaining>0)actions+='<details><summary>Předčasný odchod ze směny</summary>'+button('early','Ukončit směnu s důvodem')+'</details>';
  }
  const clock=shift?'<strong>V práci od '+esc(formatShiftClock(shift.startAt))+'</strong>':'<strong>Mimo práci</strong>';
  const job=j?'<div class="field-shift-visit"><strong>'+esc(j.customerName||j.title)+'</strong><span>'+esc([j.startTime,j.address].filter(Boolean).join(' · '))+'</span></div>':'';
  const status=c?'<p>'+esc(c.material?'Cesta pro materiál':c.phase==='travel'?'Na cestě':'Práce na místě')+esc(c.car?' · '+c.car:'')+(c.eta&&c.phase==='travel'?' · '+esc(c.eta):'')+'</p>':'';
  el.innerHTML=title+'<p>'+clock+'</p>'+picker+job+status+'<p data-shift-gps aria-live="polite">'+esc(hint)+'</p>'+(hintText?'<p class="field-shift-explanation">'+esc(hintText)+'</p>':'')+(error?'<p role="alert">'+esc(error)+'</p>':'')+'<div class="field-shift-actions">'+actions+'</div>';
  if(!w&&j)el.querySelector('.field-shift-actions').innerHTML=button('open','Otevřít zakázku');
  bind(el);
 }
 async function refresh(force=false){
  if(!live()||!navigator.onLine){stopGps();if(root()&&!navigator.onLine)paint();return;}
  const who=scope();
  if(key!==who){key=who;data=null;selected='';pending=null;pendingPunch=null;error='';stopGps();}
  if(!force&&flight?.who===who)return flight.promise;
  if(!force&&(busy||document.activeElement?.closest?.('[data-field-shift]')))return;
  const ticket=++revision;
  const promise=(async()=>{try{const next=await request('/api/field-crews');if(ticket!==revision||who!==scope()||!root()||key!==who)return;const changed=JSON.stringify(next)!==JSON.stringify(data);data=next;if(changed||force)paint();}catch(e){if(ticket!==revision||who!==scope()||key!==who)return;if(!data||[401,403].includes(e.status)){data=null;error=e.message;paint();}}})();
  const task={who,promise};flight=task;try{await promise;}finally{if(flight===task)flight=null;}
 }
 async function punch(kind,reason,who){
  if(!pendingPunch||pendingPunch.kind!==kind||pendingPunch.fieldReason!==reason){
   const at=Date.now(),gps=await shiftGps(getSession()?.features?.location!==false);
   if(scope()!==who)throw Error('Přihlášení se změnilo.');pendingPunch={kind,at,mutationId:crypto.randomUUID(),...gps,fieldShift:true,fieldReason:reason,...(kind==='departure'?{shiftId:data.shift.id,version:data.shift.version}:{})};
  }
  try{await request('/api/attendance/punch',pendingPunch);}
  catch(e){
   // A lost response must retain the original mutation id for an idempotent retry.
   if(who===scope()&&(e.punchNotSent||e.status>=400&&e.status<500&&e.status!==408))pendingPunch=null;
   throw e;
  }
  if(scope()===who){pendingPunch=null;await refresh(true);}
 }
 async function dispatch(name){
  if(name==='reload')return refresh(true);
  const j=sel();if(name==='open'&&j)return onJob(j.id,j);
  if(!write()||busy||!data||!navigator.onLine)return;
  const who=scope();revision++;flight=null;busy=true;error='';paint();root()?.querySelectorAll('button,select').forEach(el=>el.disabled=true);
  try{
   if(['add-material','photo','report','finish'].includes(name))return await onQuick({action:name==='add-material'?'material':name,jobId:j.id});
   if(name==='start'){
    // The shared attendance request handles driver selection once.
    if(who===scope())await punch('arrival',undefined,who);return;
   }
   if(name==='end'||name==='early'){
    const form=name==='early'?await shiftDialog('Ukončit směnu s důvodem','<label class="field">Důvod předčasného odchodu<textarea name="reason" required maxlength="250"></textarea></label>','Ukončit vlastní směnu'):{};
    if(form&&who===scope())await punch('departure',form.reason?.trim(),who);return;
   }
   if(!j)return;
   let action=name,crewId=j.mine?.id,opts={};
   if(name.startsWith('join:')){
    action='join';crewId=j.options[Number(name.split(':')[1])]?.id;if(!crewId)return;
    if(!data.shift){await punch('arrival',undefined,who);if(who!==scope())return;}
   }else if(name==='depart'||name==='depart-shared'){
    const shared=name==='depart-shared';action='depart';
    const form=await shiftDialog(shared?'Vyrazit s posádkou':'Vyrazit na zakázku','<label class="field">Odhad příjezdu (nepovinný)<input type="time" name="eta"></label>'+(shared?'<p>'+esc(data.driver.name)+'</p>':data.driver?'<label><input type="checkbox" name="car" checked> '+esc(data.driver.name)+'</label>':''),'Zapsat výjezd');
    if(!form||scope()!==who)return;
    opts={eta:form.eta||null,useVehicle:shared||form.car==='on',shared};
   }else if(['material','return','leave'].includes(name)&&j.mine?.members.length>1){
    const val=await shiftDialog(name==='leave'?'Kdo končí práci na místě?':name==='return'?'Kdo se vrátil na místo?':'Kdo jede pro materiál?','<label class="field">Koho se změna týká?<select name="scope">'+(name==='return'&&!j.mine.material?'':'<option value="self">Jen já</option>')+'<option value="crew">Celá naše posádka</option></select></label>',name==='leave'?'Ukončit práci na místě':name==='return'?'Zapsat návrat na místo':'Zapsat cestu pro materiál');if(!val||who!==scope())return;opts.scope=val.scope;
   }
   const current=data.jobs.find(x=>x.id===j.id);
   if(!current||who!==scope())return;
   const value={jobId:j.id,day:data.day,version:j.version,planVersion:j.planVersion,action,...(crewId?{crewId}:{}),...opts};
   const stamp=JSON.stringify(value);
   if(pending?.stamp!==stamp)pending={stamp,value:{...value,operationId:crypto.randomUUID()}};
   const next=await request('/api/field-crews',pending.value);if(who!==scope())return;
   revision++;flight=null;pending=null;data=next;
  }catch(e){if(who===scope()){if(e.status)pending=null;await refresh(true);error=e.message;toast(e.message,true);}}
  finally{if(who===scope()){busy=false;paint();}}
 }
 function bind(el){
  el.querySelector('[data-shift-job]')?.addEventListener('change',e=>{selected=e.target.value;paint();el.querySelector('[data-shift-job]')?.focus();});
  for(const b of el.querySelectorAll('[data-shift-action]')){b.disabled=busy;b.onclick=()=>dispatch(b.dataset.shiftAction);}
 }
 function mount(){if(!root()){stopGps();return;}paint();void refresh();}
 function clear(){revision++;flight=null;key='';data=null;selected='';pending=null;pendingPunch=null;busy=false;error='';stopGps();}
 window.setInterval?.(()=>{if(live())void refresh();else stopGps();},4500);
 window.addEventListener('online',()=>{if(!busy)void refresh(true);});
 window.addEventListener('offline',()=>{stopGps();if(root())paint();});
 document.addEventListener('visibilitychange',()=>{if(live()&&!busy)void refresh(true);else stopGps();});
 return {mount,clear};
}
