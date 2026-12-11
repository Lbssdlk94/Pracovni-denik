import {getLocale} from './i18n.js?v=customer-communication-v1';
// A timer is global per worker. Show its actual job rather than a dead-end error.
export async function showTimeConflict({host,db,active,userId,esc,onOpen,onStopped}){
 if(!host||!active?.jobId)return;host.hidden=false;host.replaceChildren();
 const message=document.createElement('p');message.textContent='Pracovník má otevřenou činnost na jiné zakázce.';host.append(message);
 if(active.jobId==='unavailable'){message.textContent='Otevřená činnost patří k zakázce, ke které nemáte přístup. Ukončení musí provést vedoucí.';return;}
 const id=active.jobId,expectedId=active.id;let previous;
 try{previous=(await db.request('/api/jobs/'+encodeURIComponent(id))).job;}catch(error){message.textContent=error.message;return;}if(!host.isConnected)return;
 const title=document.createElement('strong');title.dataset.noI18n='';title.textContent=previous.customerName||previous.title;const at=document.createElement('p');at.textContent='Spuštěno '+new Date(active.startAt).toLocaleString(getLocale(),{timeZone:'Europe/Prague'});
 const open=document.createElement('button');open.type='button';open.className='btn';open.textContent='Otevřít zakázku s běžící činností';open.onclick=()=>onOpen(id);
 const stop=document.createElement('button');stop.type='button';stop.className='btn';stop.textContent='Ukončit otevřený interval';
 const errorBox=document.createElement('p');errorBox.setAttribute('role','alert');
 stop.onclick=async()=>{if(!confirm('Ukončit nyní otevřený interval tohoto pracovníka na zakázce „'+(previous.customerName||previous.title)+'“? Historie zůstane uložená.'))return;open.disabled=stop.disabled=true;errorBox.textContent='Ukončuji otevřený interval…';try{const current=await db.jobTime(id,true),state=current.states.find(s=>s.userId===userId);if(!state?.active||state.active.id!==expectedId)throw Error('Otevřená činnost se mezitím změnila. Obnovte zakázku.');await db.jobTimeAction(id,{action:'stop',userIds:[userId]});if(host.isConnected){host.hidden=true;await onStopped();}}catch(error){if(host.isConnected)errorBox.textContent=error.message;}finally{if(host.isConnected)open.disabled=stop.disabled=false;}};
 host.append(title,at,open,stop,errorBox);
}
