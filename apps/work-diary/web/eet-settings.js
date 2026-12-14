const eetSettingsPath='/api/job-payments/eet/settings';
export function mountEetSettings(host,{db,getSession,esc}){
 if(!host)return;
 const current=()=>JSON.stringify([getSession()?.user?.id,getSession()?.user?.role,getSession()?.workspace]);
 const initial=current();
 const live=()=>host.isConnected&&initial===current()&&getSession()?.permissions?.manage&&!getSession()?.rolePreview?.active;
 if(!live())return;
 host.innerHTML='<details><summary class="btn">Nastavení EET a diagnostika</summary><div data-setup></div></details>';
 const details=host.querySelector('details'),panel=host.querySelector('[data-setup]');
 const post=data=>db.request(eetSettingsPath,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
 const value=s=>'<span data-no-i18n>'+esc(String(s))+'</span>';
 let started=false;
 async function load(){
  if(!live())return;
  started=true;
  panel.innerHTML='<p role="status">Načítám přehled EET…</p>';
  try{
   const {profiles}=await db.request(eetSettingsPath);
   if(!live())return;
   panel.innerHTML=profiles.map(p=>{
    const title=p.discipline==='garden'?'Dr. Garden':'Dr. Závlaha';
    const mode=p.enabled?(p.auto?'Automatické odesílání':'Ruční odesílání'):'Odesílání vypnuto';
    return '<section class="finance-attention"><h3>'+value(title)+'</h3><h4>1. Ověření firmy a certifikátu</h4><p><strong>'+mode+'</strong></p>'+
     (p.configured?'<p>Evidenční jednotka '+value(p.unit)+'</p><p>Výchozí pokladna '+value(p.register)+'</p><p>Platnost certifikátu '+value(new Date(p.expires).toLocaleDateString())+'</p><p>Plánované zahájení '+value(new Date(p.from).toLocaleString())+'</p>':
     '<p role="status">'+(p.invalid?'Zkontrolujte certifikát a nastavení.':'Certifikát není nastaven.')+'</p>')+
     '<p class="office-explanation">Certifikát a režim mění správce serveru. Soukromý klíč ani heslo sem nevkládejte.</p>'+
     '<h4>2. Test připojení</h4><p>Test ověří dostupnost Playgroundu bez odeslání platby.</p><button class="btn" type="button" data-probe>Ověřit spojení</button><p role="status" data-probe-status></p>'+
     '<h4>3. Pokladny pracovníků</h4><form class="office-form"><p>Pro výchozí pokladnu nechte pole prázdné. Použijte až 20 písmen bez diakritiky, číslic, pomlček nebo podtržítek.</p>'+
     p.members.map(u=>'<label class="field">'+value(u.name||u.id)+'<input autocomplete="off" data-register maxlength="20" pattern="[A-Za-z0-9_\\-]{1,20}" value="'+esc(u.register)+'"></label>').join('')+
     '<label><input type="checkbox" required> Potvrzuji přiřazení pro nové tržby.</label><button class="btn primary" type="submit">Uložit pokladny</button><p role="status" data-result></p></form></section>';
   }).join('')||'<p>Žádné záznamy.</p>';
   panel.querySelectorAll('section').forEach((section,i)=>{
    const p=profiles[i],probe=section.querySelector('[data-probe]'),form=section.querySelector('form');
    probe.onclick=async()=>{
     if(!live())return;
     const output=section.querySelector('[data-probe-status]');
     probe.disabled=true;output.textContent='Ověřuji spojení…';
     try{
      const result=await post({action:'probe',discipline:p.discipline});
      if(!live())return;
      output.innerHTML=result.reachable?'Odpověď testovacího serveru '+value('HTTP '+result.status+' · '+result.elapsed+' ms'):'Testovací server není dostupný.';
     }catch(e){if(live())output.textContent=e.message;}finally{probe.disabled=false;}
    };
    form.onsubmit=async e=>{
     e.preventDefault();if(!live())return;
     const output=form.querySelector('[data-result]'),button=form.querySelector('button');
     const assignments=Array.from(form.querySelectorAll('[data-register]'),(el,j)=>({member:p.members[j].id,register:el.value})).filter(a=>a.register);
     const fields=form.querySelectorAll('input,button');
     fields.forEach(x=>x.disabled=true);
     try{
      await post({action:'assign',discipline:p.discipline,version:p.version,confirm:true,assignments});
      if(!live())return;
      p.version++;form.querySelector('[type=checkbox]').checked=false;
      output.textContent='Přiřazení pokladen uloženo.';
     }catch(err){if(live())output.textContent=err.message;}finally{fields.forEach(x=>x.disabled=false);}
    };
   });
  }catch(e){
   if(!live())return;
   panel.innerHTML='<p role="alert">'+esc(e.message)+'</p><button class="btn" type="button">Opakovat</button>';
   panel.querySelector('button').onclick=load;
  }
 }
 details.ontoggle=()=>{if(details.open&&!started)load();};
}
