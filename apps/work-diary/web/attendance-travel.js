import {attendanceLocation} from './attendance-location.js?v=attendance-gps-v2';
import {attendanceLocal} from './attendance-model.js?v=attendance-controls-v1';
export async function attendanceBeforeTravel({db,getSession,showModal,modal,onContinue}){
 if(getSession()?.features?.attendance===false)return true;
 const month=attendanceLocal(Date.now()).slice(0,7),data=await db.request('/api/attendance?month='+month);
 if(data.activeShift)return true;
 showModal('Nejdříve zaznamenejte příchod',`<form id="travel-attendance"><p>Než vyjedete na zakázku, zapněte docházku.</p><p class="mini-empty">K zápisu příchodu je potřeba aktuální poloha.</p><p role="alert" class="form-message"></p><button class="btn primary" type="submit">Zaznamenat příchod a pokračovat</button></form>`);
 const form=modal.querySelector('#travel-attendance'),actor=getSession()?.user.id,mutationId=crypto.randomUUID();let location=null;
 form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button'),status=form.querySelector('[role=alert]');if(button.disabled)return;button.disabled=true;try{
  if(!navigator.onLine)throw Error('Pro zaznamenání příchodu se připojte k internetu.');status.textContent='Zjišťuji polohu…';
  if(!location)location=await attendanceLocation(getSession());
  if(getSession()?.user.id!==actor)return;status.textContent='Ukládám příchod…';await db.request('/api/attendance/punch',{method:'POST',body:JSON.stringify({kind:'arrival',mutationId,...location})});if(getSession()?.user.id!==actor)return;await onContinue();
 }catch(error){if(error.punchNotSent||error.status>=400&&error.status<500&&error.status!==408)location=null;if(form.isConnected)status.textContent=error.message;}finally{button.disabled=false;}};
 return false;
}
