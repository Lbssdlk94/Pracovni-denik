import {getLanguage,translate} from './i18n.js?v=customer-communication-v1';
export function mountJobTranslation({root,job,db,getSession,signal}){
 const host=root.querySelector('.job-work-brief'),original=host?.querySelector('.job-full-description');if(!host||!original)return;
 original.dataset.noI18n='';const actor=getSession()?.user?.id,box=document.createElement('section');box.className='job-translation';box.dataset.noI18n='';original.before(box);let generation=0,flight=null;
 async function render(){const token=++generation;if(getLanguage()!=='ro-MD'){box.replaceChildren();original.hidden=false;return;}
  box.replaceChildren();original.hidden=false;const status=document.createElement('p');status.setAttribute('role','status');status.textContent=translate('Překládám zadání…');box.append(status);
  try{const task=flight||db.jobTranslation(job);flight=task;let value;try{value=await task;}finally{if(flight===task)flight=null;}
   if(token!==generation||signal?.aborted||!box.isConnected||actor!==getSession()?.user?.id||getLanguage()!=='ro-MD')return;
   const caption=document.createElement('small'),text=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),source=document.createElement('p');caption.textContent=translate('Automatický překlad · rumunština');text.className=source.className='job-full-description';text.textContent=value.text;summary.textContent=translate('Český originál');source.textContent=job.description;details.append(summary,source);box.replaceChildren(caption,text,details);original.hidden=true;
  }catch(error){if(token!==generation||signal?.aborted||!box.isConnected)return;status.textContent=translate(error.message);const retry=document.createElement('button');retry.type='button';retry.className='btn small';retry.textContent=translate('Zkusit znovu');retry.onclick=render;box.append(retry);original.hidden=false;}
 }
 window.addEventListener('app-language-changed',render,{signal});render();
}
