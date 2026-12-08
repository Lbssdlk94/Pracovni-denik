import {attendanceLocal} from './attendance-model.js?v=attendance-controls-v1';
export async function attendanceBeforeTravel({db,getSession,showModal,modal,onContinue}){
 if(getSession()?.features?.attendance===false)return true;
 const month=attendanceLocal(Date.now()).slice(0,7),data=await db.request('/api/attendance?month='+month);
 if(data.activeShift)return true;
 showModal('Nejdříve zaznamenejte příchod',`<form id="travel-attendance"><p>Než vyjedete na zakázku, zapněte docházku.</p><p class="mini-empty">Pokud poloha není dostupná, příchod se uloží ke kontrole vedoucímu.</p><p role="alert" class="form-message"></p><button class="btn primary" type="submit">Zaznamenat příchod a pokračovat</button></form>`);
 const form=modal.querySelector('#travel-attendance'),actor=getSession()?.user.id,mutationId=crypto.randomUUID();let location=null;
 form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button'),status=form.querySelector('[role=alert]');button.disabled=true;try{
  if(!navigator.onLine)throw Error('Pro zaznamenání příchodu se připojte k internetu.');status.textContent='Zjišťuji polohu…';
  if(!location)location=await new Promise(resolve=>{if(getSession()?.features?.location===false||!navigator.geolocation){resolve({gpsStatus:getSession()?.features?.location===false?'disabled':'unavailable'});return;}let done=false;const finish=value=>{if(done)return;done=true;clearTimeout(timer);resolve(value);},timer=setTimeout(()=>finish({gpsStatus:'timeout'}),11000);navigator.geolocation.getCurrentPosition(p=>finish({gpsStatus:'captured',position:{latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy}}),e=>finish({gpsStatus:e.code===1?'denied':e.code===3?'timeout':'unavailable'}),{enableHighAccuracy:true,maximumAge:0,timeout:10000});});
  if(getSession()?.user.id!==actor)return;status.textContent='Ukládám příchod…';await db.request('/api/attendance/punch',{method:'POST',body:JSON.stringify({kind:'arrival',mutationId,...location})});if(getSession()?.user.id!==actor)return;await onContinue();
 }catch(error){if(form.isConnected)status.textContent=error.message;}finally{button.disabled=false;}};
 return false;
}
