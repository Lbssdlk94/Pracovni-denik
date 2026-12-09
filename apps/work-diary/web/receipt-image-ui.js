import {receiptCorners,rectifyReceiptRGBA,validateReceiptCorners} from './receipt-image-model.js?v=finance-v086';

async function decodeReceipt(file){
 if(file.size>100*1024*1024)throw Error('Vyberte fotografii do 100 MB.');
 let image,url;
 try{
  if(globalThis.createImageBitmap)try{image=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{}
  if(!image){url=URL.createObjectURL(file);image=new Image();image.src=url;await image.decode();}
  const naturalWidth=image.naturalWidth||image.width,naturalHeight=image.naturalHeight||image.height,scale=Math.min(1,2400/Math.max(naturalWidth,naturalHeight));
  const canvas=document.createElement('canvas');canvas.width=Math.max(2,Math.round(naturalWidth*scale));canvas.height=Math.max(2,Math.round(naturalHeight*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);return canvas;
 }catch{throw Error('Fotografii účtenky nelze načíst. Zkuste formát JPG.');}finally{image?.close?.();if(url)URL.revokeObjectURL(url);}
}
function renderRectified(source,points,contrast,max){
 const input=source.getContext('2d').getImageData(0,0,source.width,source.height),result=rectifyReceiptRGBA(input,points,{contrast,max}),canvas=document.createElement('canvas');
 canvas.width=result.width;canvas.height=result.height;canvas.getContext('2d').putImageData(new ImageData(result.data,result.width,result.height),0,0);return canvas;
}
async function encodeReceipt(canvas,file){
 for(const quality of [.88,.76,.64,.50]){const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=4*1024*1024)return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'});}
 throw Error('Doklad může mít nejvýše 4 MB.');
}
// Never uploads or stores original photos itself. The caller receives a JPEG only
// after the user confirms the locally adjusted image; PDF files bypass the editor.
export async function editReceiptPhoto(host,file,{onConfirm,onCancel=()=>{}}){
 if(!host?.isConnected)return;
 const source=await decodeReceipt(file);if(!host.isConnected){source.width=source.height=1;return;}
 let points=receiptCorners(),contrast=1,drag=-1,selected=0,busy=false,disposed=false;
 host.innerHTML='<h3>Upravit fotografii účtenky</h3><p>Přetáhněte čtyři rohy na okraje účtenky. Použijte náhled vyrovnání a kontrast.</p><canvas data-receipt-corners style="display:block;margin:auto;width:100%;max-width:480px;height:auto;touch-action:none" aria-label="Rohy účtenky"></canvas><div class="office-actions"><button type="button" class="btn" data-receipt-original>Použít celou fotografii</button></div><label class="field">Roh<select data-receipt-corner><option value="0">Levý horní</option><option value="1">Pravý horní</option><option value="2">Pravý dolní</option><option value="3">Levý dolní</option></select></label><div class="office-form-grid"><label class="field">Vodorovná poloha (%)<input data-receipt-x type="number" min="0" max="100" step="1"></label><label class="field">Svislá poloha (%)<input data-receipt-y type="number" min="0" max="100" step="1"></label></div><label class="field">Kontrast<input data-receipt-contrast type="range" min=".5" max="2.5" step=".1" value="1"></label><div class="office-actions"><button type="button" class="btn" data-receipt-reset>Obnovit rohy</button><button type="button" class="btn" data-receipt-preview>Vyrovnat náhled</button></div><div data-receipt-result></div><p role="alert"></p><div class="office-actions"><button type="button" class="btn" data-receipt-cancel>Zrušit</button><button type="button" class="btn primary" data-receipt-confirm>Uložit upravenou účtenku</button></div>';
 const canvas=host.querySelector('[data-receipt-corners]'),ctx=canvas.getContext('2d'),xField=host.querySelector('[data-receipt-x]'),yField=host.querySelector('[data-receipt-y]'),corner=host.querySelector('[data-receipt-corner]'),result=host.querySelector('[data-receipt-result]'),alert=host.querySelector('[role=alert]'),confirm=host.querySelector('[data-receipt-confirm]'),original=host.querySelector('[data-receipt-original]');
 const scale=Math.min(1,800/Math.max(source.width,source.height));canvas.width=Math.round(source.width*scale);canvas.height=Math.round(source.height*scale);
 const refreshFields=()=>{corner.value=String(selected);xField.value=Math.round(points[selected].x*100);yField.value=Math.round(points[selected].y*100);};
 function paint(){ctx.drawImage(source,0,0,canvas.width,canvas.height);ctx.strokeStyle='#08e6a4';ctx.lineWidth=3;ctx.beginPath();for(const [i,p] of points.entries())ctx[i===0?'moveTo':'lineTo'](p.x*(canvas.width-1),p.y*(canvas.height-1));ctx.closePath();ctx.stroke();for(const [i,p] of points.entries()){ctx.fillStyle=i===selected?'#ffbb46':'#08e6a4';ctx.beginPath();ctx.arc(Math.max(7,Math.min(canvas.width-7,p.x*canvas.width)),Math.max(7,Math.min(canvas.height-7,p.y*canvas.height)),7,0,Math.PI*2);ctx.fill();}refreshFields();}
 function point(e){const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};}
 function update(index,p){const next=points.map((old,i)=>i===index?p:old);try{validateReceiptCorners(next);points=next;alert.textContent='';result.replaceChildren();paint();}catch(e){alert.textContent=e.message;}}
 canvas.onpointerdown=e=>{const p=point(e);selected=points.reduce((best,c,i)=>Math.hypot(c.x-p.x,c.y-p.y)<Math.hypot(points[best].x-p.x,points[best].y-p.y)?i:best,0);drag=selected;canvas.setPointerCapture(e.pointerId);update(drag,p);paint();};
 canvas.onpointermove=e=>{if(drag>=0)update(drag,point(e));};canvas.onpointerup=canvas.onpointercancel=()=>{drag=-1;};
 corner.onchange=()=>{selected=Number(corner.value);paint();};
 const numeric=()=>update(selected,{x:Math.max(0,Math.min(100,Number(xField.value)))/100,y:Math.max(0,Math.min(100,Number(yField.value)))/100});xField.onchange=yField.onchange=numeric;
 host.querySelector('[data-receipt-contrast]').oninput=e=>{contrast=Number(e.target.value);result.replaceChildren();};
 host.querySelector('[data-receipt-reset]').onclick=()=>{points=receiptCorners();selected=0;paint();result.replaceChildren();alert.textContent='';};
 host.querySelector('[data-receipt-preview]').onclick=()=>{try{const preview=renderRectified(source,points,contrast,600);preview.style.maxWidth='100%';preview.style.height='auto';result.replaceChildren(preview);alert.textContent='';}catch(e){alert.textContent=e.message;}};
 function dispose(){if(disposed)return;disposed=true;source.width=source.height=canvas.width=canvas.height=1;host.replaceChildren();}
 host.querySelector('[data-receipt-cancel]').onclick=()=>{if(!busy){dispose();onCancel();}};
 async function finish(useOriginal=false){if(busy||disposed)return;busy=true;confirm.disabled=original.disabled=true;try{const adjusted=await encodeReceipt(useOriginal?source:renderRectified(source,points,contrast,1800),file);if(!host.isConnected)return;await onConfirm(adjusted);if(host.isConnected)dispose();}catch(e){if(host.isConnected)alert.textContent=e.message;}finally{busy=false;confirm.disabled=original.disabled=false;}}
 confirm.onclick=()=>finish();original.onclick=()=>finish(true);
 paint();return dispose;
}

export const receiptPayLabels={unknown:'Nezadáno',cash:'Hotově',card:'Kartou',bank_transfer:'Bankovní převod',advance:'Ze zálohy',other:'Jiný způsob'};
export const receiptPaperLabels={unknown:'Neověřeno',pending:'Papírová účtenka neodevzdána',handed_over:'Papírová účtenka odevzdána',electronic_only:'Pouze elektronický doklad'};
export function receiptMetadataMarkup(data={},esc=String){
 const options=(labels,current)=>Object.entries(labels).map(([value,label])=>'<option value="'+esc(value)+'" '+(value===(current||'unknown')?'selected':'')+'>'+esc(label)+'</option>').join('');
 return '<label class="field">Způsob platby<select name="paymentMethod">'+options(receiptPayLabels,data.paymentMethod)+'</select></label><label class="field">Papírová účtenka<select name="paperReceiptStatus">'+options(receiptPaperLabels,data.paperReceiptStatus)+'</select></label>';
}
