import {interfaceIcon} from './interface-icons.js?v=close-controls-v57';
import {bindDialogBack} from './view-back-stack.js';
import {readFromServer} from './io.js?v=connection-recovery-v1';

// Only the existing authenticated, same-origin file endpoints may be opened
// here. Never embed a remote site or navigate the app away from its dialog.
export function attachmentRoute(value,origin){
 try{const url=new URL(value,origin);if(url.origin!==origin||url.search||url.hash)return null;
  if(/^\/api\/mwork\/files\/[-\w]{15,100}$/.test(url.pathname))return {url:url.pathname,type:''};
  if(/^\/api\/jobs\/[-\w]+\/protocol-emails\/[-\w]+\/pdf$/.test(url.pathname)||/^\/api\/office-finance\/[-\w]+\/invoice-file$/.test(url.pathname))return {url:url.pathname,type:'pdf'};
  if(/^\/api\/materials\/catalog\/items\/[-\w]+\/documents\/[-\w]+$/.test(url.pathname))return {url:url.pathname,type:'pdf'};
  if(/^\/api\/materials\/catalog\/items\/[-\w]+\/photo$/.test(url.pathname)||/^\/api\/jobs\/[-\w]+\/(?:service\/photos\/[-\w]+|photos\/[-\w]+\/content)$/.test(url.pathname))return {url:url.pathname,type:'image'};
  if(/^\/api\/jobs\/[-\w]+\/attachments\/[-\w]+$/.test(url.pathname))return {url:url.pathname,type:''};
 }catch{}return null;
}
const picture=new Set(['image/jpeg','image/png','image/webp','image/gif','image/avif','image/bmp','image/heic','image/heif']);
const LIMIT=25*1024*1024;
const actorKey=s=>JSON.stringify([s?.user?.id,s?.user?.role,s?.rolePreview?.selectedRole,s?.workspace?.selectedDiscipline,s?.workspace?.authorizationVersion,s?.workspace?.state]);
export function createAttachmentViewer({getSession}){
 let active=null;
 const clear=()=>{if(active?.dialog.open)active.dialog.close();};
 async function load(url,signal){
  const session=getSession(),headers=new Headers({'x-workspace-client-version':'shared-directory-v1'});
  if(session?.workspace?.selectedDiscipline)headers.set('x-work-discipline',session.workspace.selectedDiscipline);
  if(session?.rolePreview?.active&&session.rolePreview.selectedRole)headers.set('x-work-diary-preview-role',session.rolePreview.selectedRole);
  return readFromServer(url,{headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal},async r=>{
   if(!r.ok)throw Error('Soubor nelze načíst.');
   if(Number(r.headers.get('content-length'))>LIMIT)throw Error('Soubor nelze načíst.');
   const blob=await r.blob();if(!blob.size||blob.size>LIMIT)throw Error('Soubor nelze načíst.');return blob;
  },60000);
 }
 function open({url,blob,filename='',trigger=document.activeElement,decorate}={}){
  if(!getSession()?.user?.id)return null;
  const route=url?attachmentRoute(url,location.origin):null;
  if(route?.url.startsWith('/api/mwork/files/')){
   const s=getSession();
   if(s.user.role!=='owner'||s.rolePreview?.active||s.features?.customers===false||s.features?.jobs===false)return null;
  }
  if(!route&&!(blob instanceof Blob))return null;
  clear();const scope=actorKey(getSession()),parent=trigger instanceof Element?trigger.closest('dialog[open]'):null;
  const dialog=document.createElement('dialog'),controller=new AbortController(),signal=controller.signal;
  dialog.className='attachment-viewer';dialog.setAttribute('aria-label','Náhled dokumentu');
  dialog.innerHTML='<header><div><strong>Náhled dokumentu</strong><small data-attachment-title data-no-i18n></small></div><button type="button" class="pd-icon-button" data-attachment-close aria-label="Zavřít">'+interfaceIcon('close')+'</button></header><div class="attachment-viewer-body"><p role="status">Načítám dokumenty…</p></div><footer><nav aria-label="PDF" hidden data-attachment-nav><button type="button" class="btn" data-attachment-prev aria-label="Zpět">←</button><span data-attachment-page data-no-i18n aria-live="polite"></span><button type="button" class="btn" data-attachment-next aria-label="Další">→</button></nav><button class="btn" data-attachment-download type="button" hidden>Stáhnout originál</button></footer><section data-attachment-extra></section>';
  dialog.querySelector('[data-attachment-title]').textContent=filename;
  const body=dialog.querySelector('.attachment-viewer-body'),download=dialog.querySelector('[data-attachment-download]'),nav=dialog.querySelector('[data-attachment-nav]');
  const prev=dialog.querySelector('[data-attachment-prev]'),next=dialog.querySelector('[data-attachment-next]');
  let objectURL='',task=null,pdf=null,pageRender=null,cleanup=null,displayTicket=0,file=null;
  const state={dialog,scope};active=state;
  const current=()=>active===state&&dialog.open&&!signal.aborted&&scope===actorKey(getSession())&&(!parent||parent.open);
  const error=e=>{if(!current())return;body.replaceChildren();const p=document.createElement('p');p.className='note-box';p.setAttribute('role','alert');p.textContent=e;body.append(p);nav.hidden=!pdf;};
  const close=()=>{if(dialog.open)dialog.close();};
  dialog.querySelector('[data-attachment-close]').onclick=close;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  parent?.addEventListener('close',close,{once:true,signal});parent?.addEventListener('dialog-view-changing',close,{once:true,signal});
  dialog.addEventListener('close',()=>{controller.abort();displayTicket++;try{pageRender?.cancel();}catch{}void task?.destroy().catch(()=>{});if(objectURL)URL.revokeObjectURL(objectURL);cleanup?.();dialog.remove();if(active===state)active=null;if(trigger instanceof HTMLElement&&trigger.isConnected&&(!parent||parent.open))trigger.focus({preventScroll:true});},{once:true});
  document.body.append(dialog);dialog.showModal();bindDialogBack(dialog);dialog.querySelector('[data-attachment-close]').focus({preventScroll:true});
  let pageIndex=1;
  async function showPage(index){
   if(!current()||!pdf)return;index=Math.max(1,Math.min(pdf.numPages,index));pageIndex=index;const ticket=++displayTicket;try{pageRender?.cancel();}catch{}
   prev.disabled=index<=1;next.disabled=index>=pdf.numPages;dialog.querySelector('[data-attachment-page]').textContent=index+' / '+pdf.numPages;
   body.replaceChildren();const status=document.createElement('p');status.textContent='Načítám dokumenty…';status.setAttribute('role','status');body.append(status);
   let page=null;try{page=await pdf.getPage(index);if(!current()||ticket!==displayTicket)return;
    const natural=page.getViewport({scale:1}),width=Math.max(220,Math.min(1100,body.clientWidth-24)),displayScale=Math.min(2,width/natural.width),density=Math.min(2,devicePixelRatio||1),scale=Math.min(displayScale*density,Math.sqrt(3500000/(natural.width*natural.height)),2500/Math.max(natural.width,natural.height)),viewport=page.getViewport({scale});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=Math.ceil(natural.width*displayScale)+'px';canvas.style.height='auto';canvas.className='attachment-pdf-page';canvas.dataset.pdfSource=objectURL;canvas.setAttribute('aria-label','PDF');
    pageRender=page.render({canvasContext:canvas.getContext('2d'),viewport});await pageRender.promise;
    if(!current()||ticket!==displayTicket)return;body.replaceChildren(canvas);body.scrollTop=0;body.scrollLeft=0;
   }catch(e){if(ticket===displayTicket)error('Tento prohlížeč neumí originál zobrazit. Stáhněte jej v původním formátu.');}finally{if(ticket===displayTicket){pageRender=null;page?.cleanup();}}
  }
  prev.onclick=()=>void showPage(pageIndex-1);next.onclick=()=>void showPage(pageIndex+1);
  dialog.addEventListener('keydown',e=>{if(nav.hidden||e.target.closest('input,textarea,select,[contenteditable=true]'))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();void showPage(pageIndex+(e.key==='ArrowRight'?1:-1));}});
  download.onclick=()=>{if(!objectURL||!current())return;const link=document.createElement('a');link.href=objectURL;link.download=filename||'attachment';document.body.append(link);link.click();link.remove();};
  void (async()=>{
   try{
    file=blob||await load(route.url,signal);if(!current())return;
    if(file.size>LIMIT||!file.size)throw Error('Soubor nelze načíst.');
    const type=(file.type||'').split(';')[0].toLowerCase(),pdfHeader=new Uint8Array(await file.slice(0,5).arrayBuffer()),isPDF=type==='application/pdf'||pdfHeader[0]===37&&pdfHeader[1]===80&&pdfHeader[2]===68&&pdfHeader[3]===70&&pdfHeader[4]===45;
    if(!current())return;
    objectURL=URL.createObjectURL(file);download.hidden=false;
    if(decorate){cleanup=decorate(dialog.querySelector('[data-attachment-extra]'))||null;}
    if(isPDF){const library=await import('./invoice-pdf.js');if(!current())return;library.GlobalWorkerOptions.workerSrc=new URL('./invoice-pdf-worker.js',import.meta.url).href;
     task=library.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWasm:false,disableAutoFetch:true,verbosity:0});
     pdf=await task.promise;if(!current())return;nav.hidden=false;await showPage(1);
    }else if(picture.has(type)){const img=document.createElement('img');img.alt=filename||'Fotografie';img.draggable=false;img.onload=()=>{if(current())body.replaceChildren(img);};img.onerror=()=>error('Tento prohlížeč neumí originál zobrazit. Stáhněte jej v původním formátu.');img.src=objectURL;
    }else error('Tento prohlížeč neumí originál zobrazit. Stáhněte jej v původním formátu.');
   }catch(e){if(e.name!=='AbortError')error(objectURL?'Tento prohlížeč neumí originál zobrazit. Stáhněte jej v původním formátu.':'Soubor nelze načíst.');}
  })();
  return dialog;
 }
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const target=event.target.closest?.('a[href],[data-attachment-photo]');if(!target)return;
  const route=attachmentRoute(target.dataset.attachmentPhoto||target.href,location.origin);if(!route)return;
  event.preventDefault();event.stopImmediatePropagation();const filename=target.dataset.attachmentName||target.textContent.trim().replace(/ · PDF$/,'')||target.querySelector('img')?.alt||'';
  open({...route,filename,trigger:target});
 },true);
 document.addEventListener('open-attachment-preview',e=>open(e.detail));
 window.addEventListener('workspace-access-reset',clear);window.addEventListener('service-work-access-revoked',clear);
 return {open,clear,reconcile:()=>{if(active&&active.scope!==actorKey(getSession()))clear();}};
}
