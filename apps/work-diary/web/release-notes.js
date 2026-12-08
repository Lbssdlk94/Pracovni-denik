import {interfaceIcon as closeInterfaceIcon} from './interface-icons.js?v=close-controls-v57';
// Add a new ID only when there are user-facing changes worth announcing.
// Keep descriptions short, factual and covered by the shared translation catalog.
export const CURRENT_RELEASE={"id": "web-0.8.2", "date": "8. 12. 2026", "items": [{"title": "Přehledný katalog materiálu", "text": "Na počítači můžete označit více položek a před potvrzením zkontrolovat změny cen, kategorií nebo firmy."}, {"title": "Import a export materiálu", "text": "Excel a CSV mají mapování sloupců a náhled. Původní výkazy a jejich ceny zůstávají zachované."}, {"title": "Rychlejší výběr do výkazu", "text": "Materiál najdete také mezi oblíbenými a naposledy použitými položkami. Množství zadáte rovnou při přidání."}]};
export function releaseNotesAllowed(session){return !!session?.user?.id&&!session.rolePreview?.active&&['owner','administrator','admin'].includes(session.user.role);}
export function releaseNotesKey(session){return releaseNotesAllowed(session)?'work-diary-release-notes:'+encodeURIComponent(session.user.id):null;}
export function createReleaseNotes({getSession,canAutoOpen,esc,storage={getItem:k=>globalThis.localStorage.getItem(k),setItem:(k,v)=>globalThis.localStorage.setItem(k,v)},release=CURRENT_RELEASE}){
 let timer=null,dialog=null,dialogActor=null;const seen=new Set();
 const key=()=>releaseNotesKey(getSession());
 function wasRead(){const k=key();if(!k)return true;if(seen.has(k+'|'+release.id))return true;try{return storage.getItem(k)===release.id;}catch{return false;}}
 function acknowledge(k){if(!k)return;seen.add(k+'|'+release.id);try{storage.setItem(k,release.id);}catch{/* In-memory acknowledgement still prevents repeated prompts this session. */}}
 function clear(){clearTimeout(timer);timer=null;if(dialog){const previous=dialog;dialog=null;dialogActor=null;previous.remove();}}
 function open(){
  const actor=key();if(!actor||dialog?.open||document.querySelector('dialog[open]'))return false;
  clearTimeout(timer);timer=null;
  const node=document.createElement('dialog');dialog=node;dialogActor=actor;node.id='release-notes';node.setAttribute('aria-labelledby','release-notes-title');
  node.innerHTML=`<header><div><span class="eyebrow">Novinky v aplikaci</span><h2 id="release-notes-title">Co je nového</h2><time data-no-i18n>${esc(release.date)}</time></div><button type="button" class="pd-icon-button release-notes-close" data-release-close aria-label="Zavřít">${closeInterfaceIcon('close')}</button></header><div class="release-notes-items">${release.items.map((item,i)=>`<article><span class="release-notes-number" aria-hidden="true">${i+1}</span><div><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></div></article>`).join('')}</div><footer><button type="button" class="btn primary" data-release-close autofocus>Rozumím</button></footer>`;
  node.addEventListener('close',()=>{if(dialog!==node)return;acknowledge(actor);dialog=null;dialogActor=null;node.remove();});
  node.addEventListener('cancel',()=>acknowledge(actor));
  for(const button of node.querySelectorAll('[data-release-close]'))button.onclick=()=>{acknowledge(actor);node.close();};
  document.body.append(node);node.showModal();return true;
 }
 function schedule(){clearTimeout(timer);timer=null;if(wasRead())return;const actor=key();function attempt(){timer=null;if(key()!==actor||wasRead())return;if(document.visibilityState==='visible'&&canAutoOpen()&&!document.querySelector('dialog[open]')&&!document.activeElement?.matches('input,textarea,select,[contenteditable=true]')){open();return;}timer=setTimeout(attempt,1500);}timer=setTimeout(attempt,1000);}
 function reconcile(){if(dialogActor&&dialogActor!==key())clear();if(!key()){clearTimeout(timer);timer=null;}}
 window.addEventListener('storage',event=>{if(event.key===key()&&event.newValue===release.id){clearTimeout(timer);timer=null;if(dialog)clear();}});
 return {open,schedule,clear,reconcile,settingsMarkup:()=>releaseNotesAllowed(getSession())?'<section class="storage-card"><h2>Novinky v aplikaci</h2><p>Stručný přehled posledních změn a nových funkcí.</p><button type="button" class="btn" data-release-notes-open>Co je nového</button></section>':''};
}
