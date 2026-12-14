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
 let started=false,busy=false;
 async function send(body){
  if(busy||!active())return;
  busy=true;msg.textContent='Ověřuji stav brány…';
  slot.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
   const r=await call(body);
   if(!active())return;
   msg.textContent=mode==='test'?'Testovací režim. Platba se nezapočítá do příjmů.':'Ostrý režim. Zákazník platí skutečné peníze.';
   if(r.state==='empty'){
    slot.innerHTML='<form class="office-form"><label class="field">Částka (Kč)<input name="price" inputmode="decimal" required></label><label class="field">E-mail plátce<input name="email" type="email" maxlength="254" required></label><label class="field">Kontakt při úhradě<select name="contact" required><option value="">Vyberte</option><option value="onsite">Osobně na místě</option><option value="remote">Na dálku</option></select></label><button class="btn primary" type="submit">Vytvořit platební odkaz</button></form>';
    const f=slot.querySelector('form'),amount=f.elements.price;
    if(data.summary?.remainingMinor>0)amount.value=(data.summary.remainingMinor/100).toFixed(2).replace('.',',');
    f.onsubmit=e=>{
     e.preventDefault();
     const value=amount.value.trim().replace(',','.');
     if(!/^\d{1,8}(\.\d{1,2})?$/.test(value)||Number(value)<=0){msg.textContent='Neplatné údaje platby.';return;}
     send({action:'create',id:'cg-'+crypto.randomUUID(),amountMinor:Math.round(Number(value)*100),email:f.elements.email.value.trim(),contactMode:f.elements.contact.value});
    };
   }else if(r.state==='pending'){
    slot.innerHTML='<strong data-no-i18n>'+esc((r.amountMinor/100).toFixed(2)+' Kč')+'</strong><p>Čeká se na platbu. Nezapisujte ji ručně.</p><canvas hidden style="display:block;width:min(100%,280px);height:auto"></canvas><label class="field">Odkaz pro zákazníka<input readonly data-no-i18n></label><div class="actions"><button type="button" class="btn">Kopírovat odkaz</button><button type="button" class="btn primary">Ověřit platbu</button></div>';
    const [copy,check]=slot.querySelectorAll('button'),input=slot.querySelector('input');
    input.value=r.redirect;
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(r.redirect);copy.textContent='Zkopírováno';}catch{input.select();}};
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
