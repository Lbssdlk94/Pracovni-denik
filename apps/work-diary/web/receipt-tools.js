const czk=n=>new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'}).format(n/100);
export function receiptOptions(data){
 return (data.receiptToken?'<label><input type="checkbox" name="sendReceipt"> Odeslat potvrzení na e-mail zákazníka po přijetí platby</label>':'')+
 (data.canManage&&data.invoices?.filter(i=>i.status==='open').length===1&&data.invoices.some(i=>i.status==='open'&&i.issued)?'<label><input type="checkbox" name="matchBill"> Automaticky spárovat při přesné shodě s jedinou otevřenou fakturou</label>':'');
}
export function receiptChoices(form,data){
 return {...(form.elements.sendReceipt?.checked?{receiptToken:data.receiptToken}:{}),...(form.elements.matchBill?.checked?{matchBill:true}:{})};
}

export function printSlip(lines){
 const page=window.open('','_blank');
 if(!page)throw Error('Povolte otevření okna pro tisk.');
 page.opener=null;
 const doc=page.document,pre=doc.createElement('pre');
 doc.title=lines[0];pre.style.cssText='max-width:48mm;white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.5 monospace';
 pre.textContent=lines.join('\n');doc.body.append(pre);
 page.onafterprint=()=>page.close();
 page.print();
}

// ESC/POS over the 18f0/2af1 BLE printer service. ASCII avoids printer-specific code pages.
export async function bleSlip(lines){
 const device=await navigator.bluetooth.requestDevice({filters:[{services:[0x18f0]}]});
 try{
  const printer=await device.gatt.connect(),service=await printer.getPrimaryService(0x18f0),ch=await service.getCharacteristic(0x2af1);
  const bytes=new TextEncoder().encode(lines.join('\n').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e\n]/g,' ')+'\n\n\n');
  for(let i=0;i<bytes.length;i+=20){
   const part=bytes.slice(i,i+20);
   if(ch.properties.write)await ch.writeValueWithResponse(part);
   else await ch.writeValueWithoutResponse(part);
  }
 }finally{if(device.gatt.connected)device.gatt.disconnect();}
}
export function addPrintButtons(host,lines){
 for(const [label,fn] of [['Tisk',printSlip],['Bluetooth',bleSlip]]){
  if(fn===bleSlip&&!navigator.bluetooth?.requestDevice)continue;
  const b=document.createElement('button');b.type='button';b.className='btn small';b.textContent=label;
  b.onclick=async()=>{b.disabled=true;try{await fn(lines);}catch{alert('Tisk se nezdařil. Zkontrolujte tiskárnu nebo použijte systémový tisk.');}finally{b.disabled=false;}};
  host.append(b);
 }
}

// Standalone sandbox: no request client, persistent state, job data or payment link.
export function mountPractice(host){
 const box=document.createElement('details');
 box.className='office-explanation';
 box.innerHTML='<summary class="btn">Cvičná pokladna</summary><p>TEST · Bez zápisu do financí, EET a platební brány.</p><div class="office-form"><label class="field">Cena (Kč)<input inputmode="decimal" value="1000"></label><label class="field">Kartou nebo QR (Kč)<input inputmode="decimal" value="0"></label><label class="field">Přijatá hotovost (Kč)<input inputmode="decimal" value="1000"></label><p role="status"></p><div class="actions"><button type="button" class="btn">Vyzkoušet platbu</button><button type="button" class="btn">Vymazat zkoušku</button></div><div data-trial></div></div>';
 host.append(box);
 const fields=[...box.querySelectorAll('input')],msg=box.querySelector('[role=status]'),actions=box.querySelector('[data-trial]'),[pay,clear]=box.querySelectorAll('button');
 function reset(){actions.replaceChildren();msg.textContent='';}
 box.oninput=reset;
 clear.onclick=()=>{reset();fields.forEach(f=>f.value='0');};
 pay.onclick=()=>{
  reset();
  const [price,card,cash]=fields.map(f=>/^\d{1,8}([.,]\d{1,2})?$/.test(f.value.trim())?Math.round(Number(f.value.replace(',','.'))*100):NaN);
  if(!price||![price,card,cash].every(Number.isSafeInteger)||card>price){msg.textContent='Neplatné údaje platby.';return;}
  const due=price-card-cash;
  msg.textContent=(due>0?'Zbývá doplatit':'Vrátit zákazníkovi')+' '+czk(Math.abs(due));
  if(due<=0)addPrintButtons(actions,['TEST · Cvičná pokladna','Cena '+czk(price),'Kartou / QR '+czk(card),'Hotovost '+czk(cash),msg.textContent,'TEST']);
 };
}
