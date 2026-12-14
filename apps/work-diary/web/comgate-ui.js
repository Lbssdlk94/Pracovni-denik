import {receiptOptions,receiptChoices} from './receipt-tools.js?v=pay-followup-v1';
async function comgateQr(canvas,url){
 const {generateQrMatrix}=await import('./barcode-vendor.js?v=barcode-v089');
 const q=generateQrMatrix(url),ctx=canvas.getContext('2d'),scale=6;
 canvas.width=canvas.height=(q.size+8)*scale;
 ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';
 for(let i=0;i<q.data.length;i++)if(q.data[i])ctx.fillRect((4+i%q.size)*scale,(4+Math.floor(i/q.size))*scale,scale,scale);
 canvas.hidden=false;
}
export function mountComgate(root,{job,data,db,esc,signal,live,load}){
 const mode=data.comgateMode,box=document.createElement('details');
 if(!['test','live'].includes(mode))return;
 box.className='office-explanation';
 box.innerHTML='<summary class="btn">Comgate · Platba kartou online</summary><p role="status"></p><div></div>';
 const anchor=root.querySelector('[data-job-payments-new]')?.parentElement;
 if(anchor)anchor.after(box);else root.append(box);
 const msg=box.querySelector('p'),slot=box.querySelector('div');
 const active=()=>live()&&box.isConnected;
 const call=body=>db.request('/api/job-payments/comgate?jobId='+encodeURIComponent(job.id),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,mode}),signal});
 if(data.canManage&&data.gatewayPayments?.length){
  const list=document.createElement('details');
  list.className='office-explanation';
  list.innerHTML='<summary class="btn">Comgate · Vrácení platby</summary><p>Refundace sama neopraví účetnictví ani EET. Dokončení ověřte v portálu Comgate.</p>';
  box.after(list);
  for(const p of data.gatewayPayments){
   const remaining=p.amount-p.reserved,form=document.createElement('form');
   form.className='office-form';form.style.overflowWrap='anywhere';
   form.innerHTML='<strong data-no-i18n>'+esc(p.reference)+' · '+esc((p.amount/100).toFixed(2))+' Kč</strong>'+
    (p.uncertain?'<p>Výsledek není jistý. Zkontrolujte Comgate.</p>':remaining<=0?'<p>Celá částka je rezervovaná pro vrácení.</p>':
    '<label class="field">Vrátit (Kč)<input required inputmode="decimal" name="amount" value="'+(remaining/100).toFixed(2)+'"></label><label class="field">Důvod<input required maxlength="200" name="reason"></label><button type="submit" class="btn">'+(mode==='test'?'Test vrácení':'Vrátit peníze zákazníkovi')+'</button><p role="status"></p>');
   list.append(form);
   const button=form.querySelector('button');
   if(!button)continue;
   const refundId='rf-'+crypto.randomUUID();
   form.onsubmit=async e=>{
    e.preventDefault();
    if(button.disabled||!active())return;
    const value=form.elements.amount.value.trim().replace(',','.'),amountMinor=Math.round(Number(value)*100),reason=form.elements.reason.value.trim(),status=form.querySelector('[role=status]');
    if(!/^\d{1,8}(\.\d{1,2})?$/.test(value)||amountMinor<1||amountMinor>remaining||!reason){status.textContent='Neplatné údaje platby.';return;}
    if(!confirm((mode==='test'?'TEST':'Comgate')+' · '+p.reference+' · '+(amountMinor/100).toFixed(2)+' Kč\n'+(mode==='test'?'Test vrácení':'Vrátit peníze zákazníkovi')+'?'))return;
    button.disabled=true;
    let state='';
    try{state=(await call({action:'refund',id:p.id,reserved:p.reserved,refundId,amountMinor,reason,confirm:true})).state;}catch{}
    status.textContent=state==='accepted'?'Comgate přijala žádost o vrácení.':state==='rejected'?'Comgate odmítla vrácení.':'Výsledek není jistý. Zkontrolujte Comgate.';
    button.type='button';button.textContent='Obnovit platby';button.onclick=load;button.disabled=false;
   };
  }
 }
 let started=false,busy=false,timer;
 async function send(body){
  if(busy||!active())return;
  clearTimeout(timer);busy=true;msg.textContent='Ověřuji stav brány…';
  slot.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
   const r=await call(body);
   if(!active())return;
   msg.textContent=mode==='test'?'Testovací režim. Platba se nezapočítá do příjmů.':'Ostrý režim. Zákazník platí skutečné peníze.';
   if(r.state==='empty'){
    slot.innerHTML='<form class="office-form"><label class="field">Částka (Kč)<input name="price" inputmode="decimal" required></label><label class="field">E-mail plátce<input name="email" type="email" maxlength="254" required></label><label class="field">Kontakt při úhradě<select name="contact" required><option value="">Vyberte</option><option value="onsite">Osobně na místě</option><option value="remote">Na dálku</option></select></label><button class="btn primary" type="submit">Vytvořit platební odkaz</button></form>';
    const f=slot.querySelector('form'),amount=f.elements.price;
    if(mode==='live')f.querySelector('button').insertAdjacentHTML('beforebegin',receiptOptions(data));
    if(data.summary?.remainingMinor>0)amount.value=(data.summary.remainingMinor/100).toFixed(2).replace('.',',');
    f.onsubmit=e=>{
     e.preventDefault();
     const value=amount.value.trim().replace(',','.');
     if(!/^\d{1,8}(\.\d{1,2})?$/.test(value)||Number(value)<=0){msg.textContent='Neplatné údaje platby.';return;}
     send({action:'create',...receiptChoices(f,data),id:'cg-'+crypto.randomUUID(),amountMinor:Math.round(Number(value)*100),email:f.elements.email.value.trim(),contactMode:f.elements.contact.value});
    };
   }else if(r.state==='pending'){
    slot.innerHTML='<strong data-no-i18n>'+esc((r.amountMinor/100).toFixed(2)+' Kč')+'</strong><p>Čeká se na platbu. Nezapisujte ji ručně.</p><canvas hidden style="display:block;width:min(100%,280px);height:auto"></canvas><label class="field">Odkaz pro zákazníka<input readonly data-no-i18n></label><div class="actions"><button type="button" class="btn">Kopírovat odkaz</button><button type="button" class="btn primary">Ověřit platbu</button></div>';
    const [copy,check]=slot.querySelectorAll('button'),input=slot.querySelector('input');
    input.value=r.redirect;
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(r.redirect);copy.textContent='Zkopírováno';}catch{input.select();}};
    timer=setTimeout(()=>{if(active()&&box.open&&!document.hidden)send({action:'check',id:r.id});},30000);
    check.onclick=()=>send({action:'check',id:r.id});
    comgateQr(slot.querySelector('canvas'),r.redirect).catch(()=>slot.querySelector('canvas')?.remove());
   }else{
    slot.innerHTML='<p></p><button class="btn" type="button">Obnovit platby</button>';
    slot.querySelector('p').textContent=r.state==='paid'?(mode==='test'?'Testovací platba potvrzena.':'Platba byla připsána k zakázce.'):(r.state==='cancelled'?'Platba zrušena.':'Obnovte platby zakázky.');
    slot.querySelector('button').onclick=load;
   }
  }catch(error){
   if(!active())return;
   msg.textContent=error.message||'Ověření platby selhalo. Zkuste to znovu.';
   slot.innerHTML='<button class="btn" type="button">Obnovit platby</button>';
   slot.querySelector('button').onclick=load;
  }finally{busy=false;slot.querySelectorAll('button').forEach(b=>b.disabled=false);}
 }
 box.ontoggle=()=>{if(box.open&&!started){started=true;send({action:'current'});}};
}
