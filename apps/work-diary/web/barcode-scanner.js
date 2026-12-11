import {translate} from './i18n.js?v=customer-communication-v1';

const scannerNativeFormats={qr_code:'qr',ean_8:'ean8',ean_13:'ean13',upc_a:'upca',upc_e:'upce',code_128:'code128'};
export function createBarcodeScanGate({absenceFrames=3}={}){
 let pending=false,last='',absent=0;
 return {
  consider(code,{manual=false}={}){
   if(pending)return false;
   if(!code){if(++absent>=absenceFrames)last='';return false;}
   absent=0;
   if(!manual&&code.value===last)return false;
   last=code.value;pending=true;return true;
  },
  resume(){pending=false;},
  get pending(){return pending;}
 };
}
export function mountBarcodeScanner(host,{onCode,onClose=()=>{},continuous=true}={}){
 if(!host)throw Error('Chybí prostor skeneru.');
 const tr=v=>translate(v),gate=createBarcodeScanGate();
 host.innerHTML='<div data-camera-panel><video muted playsinline style="width:100%;max-height:250px;object-fit:contain;background:#111;border-radius:12px;display:none"></video><p data-camera-status role="status" aria-live="polite"></p><div data-camera-controls style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" data-camera-start></button><button type="button" class="btn" data-camera-stop hidden></button><button type="button" class="btn" data-camera-close></button></div><div data-camera-manual style="margin-top:10px"><label class="field"><span></span><input type="text" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button class="btn primary" type="button"></button></div></div>';
 const video=host.querySelector('video'),status=host.querySelector('[data-camera-status]'),startButton=host.querySelector('[data-camera-start]'),stopButton=host.querySelector('[data-camera-stop]'),closeButton=host.querySelector('[data-camera-close]'),form=host.querySelector('[data-camera-manual]'),input=form.querySelector('input'),submit=form.querySelector('button');
 const msg=v=>{status.textContent=tr(v);};
 startButton.textContent=tr('Spustit fotoaparát');stopButton.textContent=tr('Zastavit fotoaparát');closeButton.textContent=tr('Zavřít skener');form.querySelector('span').textContent=tr('Zadat kód ručně');submit.textContent=tr('Vyhledat kód');
 msg('Namiřte fotoaparát na kód nebo jej zadejte ručně.');
 let stream=null,timer=null,session=0,destroyed=false,starting=false,detector=null,decodePixels=null,nativeComplete=false;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 function stop(){
  ++session;starting=false;clearTimeout(timer);timer=null;
  stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;video.style.display='none';
  startButton.hidden=false;startButton.disabled=false;stopButton.hidden=true;
 }
 function resume(){if(destroyed)return;gate.resume();input.disabled=false;submit.disabled=false;msg('Namiřte fotoaparát na kód nebo jej zadejte ručně.');}
 async function accept(code,manual=false){
  if(!code||!code.value||!gate.consider(code,{manual}))return false;
  input.disabled=true;submit.disabled=true;msg('Kód načten. Potvrďte položku.');
  try{await onCode?.(code);if(!continuous)stop();}catch{resume();msg('Kód se nepodařilo zpracovat. Zkuste to znovu.');}
  return true;
 }
 async function tick(id){
  if(destroyed||!stream||id!==session)return;
  if(!host.isConnected||!video.isConnected){destroy();return;}
  try{
   if(!gate.pending&&video.readyState>=2&&video.videoWidth&&video.videoHeight){
    let found=null;
    if(detector){try{const result=await detector.detect(video);const entry=result.find(r=>scannerNativeFormats[r.format]&&r.rawValue);if(entry)found={value:entry.rawValue,format:scannerNativeFormats[entry.format]};}catch{detector=null;nativeComplete=false;}}
    if(!found&&(!nativeComplete||!detector)){
     if(!decodePixels)decodePixels=(await import('./barcode-vendor.js?v=barcode-v089')).decodeBarcodePixels;
     const ratio=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));
     canvas.width=Math.max(1,Math.round(video.videoWidth*ratio));canvas.height=Math.max(1,Math.round(video.videoHeight*ratio));
     ctx.drawImage(video,0,0,canvas.width,canvas.height);
     found=decodePixels(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
    }
    if(destroyed||id!==session)return;
    if(found)await accept(found);else gate.consider(null);
   }
  }catch{if(id===session)msg('Kód nelze načíst. Můžete jej zadat ručně.');}
  if(!destroyed&&id===session&&stream)timer=setTimeout(()=>tick(id),160);
 }
 async function start(){
  if(destroyed||starting||stream)return;
  if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia){msg('Fotoaparát vyžaduje zabezpečené připojení HTTPS. Zadejte kód ručně.');return;}
  starting=true;startButton.disabled=true;const id=++session;
  msg('Povolte přístup k fotoaparátu.');
  try{
   const camera=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
   if(destroyed||id!==session){camera.getTracks().forEach(t=>t.stop());return;}
   stream=camera;video.srcObject=stream;video.style.display='block';await video.play();
   if(destroyed||id!==session)return;
   if(globalThis.BarcodeDetector){try{const wanted=Object.keys(scannerNativeFormats),formats=(await BarcodeDetector.getSupportedFormats()).filter(f=>wanted.includes(f));if(formats.length)detector=new BarcodeDetector({formats});nativeComplete=formats.length===wanted.length;}catch{detector=null;nativeComplete=false;}}
   if(!nativeComplete)decodePixels=(await import('./barcode-vendor.js?v=barcode-v089')).decodeBarcodePixels;
   if(destroyed||id!==session)return;
   startButton.hidden=true;stopButton.hidden=false;starting=false;
   camera.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>{if(id===session){stop();msg('Fotoaparát byl odpojen. Zadejte kód ručně.');}},{once:true}));
   msg('Namiřte fotoaparát na kód nebo jej zadejte ručně.');tick(id);
  }catch(e){if(destroyed||id!==session)return;stop();msg(e?.name==='NotAllowedError'?'Přístup k fotoaparátu nebyl povolen. Zadejte kód ručně.':'Fotoaparát není dostupný. Zadejte kód ručně.');}
 }
 const onPageHide=()=>stop(),onVisibility=()=>{if(document.hidden)stop();};
 const observer=typeof MutationObserver==='function'?new MutationObserver(()=>{if(!host.isConnected||!video.isConnected)destroy();}):null;
 observer?.observe(document.documentElement,{childList:true,subtree:true});
 globalThis.addEventListener('pagehide',onPageHide);document.addEventListener('visibilitychange',onVisibility);
 function destroy(){if(destroyed)return;destroyed=true;stop();observer?.disconnect();globalThis.removeEventListener('pagehide',onPageHide);document.removeEventListener('visibilitychange',onVisibility);if(host.contains(video))host.replaceChildren();}
 startButton.onclick=start;stopButton.onclick=()=>{stop();msg('Fotoaparát zastaven.');};closeButton.onclick=()=>{destroy();onClose();};
 const manual=async e=>{e.preventDefault();const value=input.value.trim();if(value&&await accept({value,format:'auto'},true))input.value='';};submit.onclick=manual;input.onkeydown=e=>{if(e.key==='Enter')manual(e);};
 return {start,stop,resume,destroy};
}
