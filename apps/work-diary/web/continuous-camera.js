import {bindDialogBack} from './view-back-stack.js';
// A camera session stays open for successive captures. Each shutter adds one file.
export async function openContinuousCamera({label,onCapture,onFallback,onGallery,toast,signal}){
 const dialog=document.createElement('dialog');dialog.className='continuous-camera';dialog.setAttribute('aria-label','Fotografování · '+label);
 dialog.innerHTML='<header><strong></strong><button class="btn" type="button" data-camera-close>Zavřít fotoaparát</button></header><div class="camera-frame"><video autoplay playsinline muted></video></div><footer><button class="btn primary" type="button" data-camera-shutter disabled>Vyfotit</button><button class="btn" type="button" data-camera-native>Fotoaparát telefonu</button><button class="btn" type="button" data-camera-gallery>Vybrat z telefonu</button></footer><p role="status" data-camera-status>Spouštím fotoaparát…</p>';
 dialog.querySelector('strong').textContent=label;document.body.append(dialog);dialog.showModal();bindDialogBack(dialog,{signal});let stream=null,closed=false,taking=false,count=0;
 const gallery=dialog.querySelector('[data-camera-gallery]');gallery.hidden=!onGallery;gallery.onclick=()=>{close();onGallery?.();};
 const video=dialog.querySelector('video'),shutter=dialog.querySelector('[data-camera-shutter]'),status=dialog.querySelector('[data-camera-status]');
 const stop=()=>{closed=true;stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;dialog.remove();window.removeEventListener('pagehide',close);signal?.removeEventListener('abort',close);};
 const close=()=>{if(dialog.open)dialog.close();else stop();};
 dialog.addEventListener('close',stop,{once:true});dialog.querySelector('[data-camera-close]').onclick=close;dialog.querySelector('[data-camera-native]').onclick=()=>{close();onFallback?.();};window.addEventListener('pagehide',close);signal?.addEventListener('abort',close,{once:true});if(signal?.aborted){close();return close;}
 shutter.onclick=async()=>{if(taking||closed)return;taking=true;shutter.disabled=true;try{
  let blob;const track=stream.getVideoTracks()[0];
  if(globalThis.ImageCapture)try{blob=await new ImageCapture(track).takePhoto();}catch{/* Fall back to the full video frame. */}
  if(!blob){if(!video.videoWidth)throw Error('Fotoaparát ještě není připravený.');const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));}
  if(!blob||closed)return;await onCapture(new File([blob],'foto-'+Date.now()+'.'+(blob.type==='image/png'?'png':'jpg'),{type:blob.type||'image/jpeg'}));if(closed)return;count++;status.textContent='Pořízeno '+count+' '+(count===1?'fotka':count<5?'fotky':'fotek')+'. Nahrávání probíhá automaticky.';
 }catch(e){if(!closed)status.textContent=e.message;}finally{taking=false;if(!closed)shutter.disabled=false;}};
 try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Použijte fotoaparát telefonu.');stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});if(closed){stream.getTracks().forEach(t=>t.stop());return close;}
  video.srcObject=stream;await video.play();if(!closed){shutter.disabled=false;status.textContent='Každý snímek se automaticky přidá. Fotoaparát zůstane otevřený.';}
 }catch(e){if(!closed){status.textContent='Kameru se nepodařilo otevřít. Povolte přístup nebo použijte Fotoaparát telefonu.';toast?.(e.name==='NotAllowedError'?'Přístup ke kameře nebyl povolen.':e.message,true);}}
 return close;
}
