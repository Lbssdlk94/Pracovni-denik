import {attendanceHours,attendanceLocal} from './attendance-model.js?v=workspace-roles-v1';

export const attendanceIssueLabels={
 missing_departure:'Chybí odchod',missing_arrival:'Chybí příchod',long_shift:'Neobvykle dlouhá směna',overlap:'Překrývající se záznamy',
 missing_planned_day:'Chybí plánovaný pracovní den',pending_correction:'Čeká na schválení opravy',open_interval:'Nedokončený záznam práce',pending_review:'Docházka čeká na kontrolu'
};
const amount=v=>v==null?'—':new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'}).format(v/100);
const strategy=(session)=>JSON.stringify([session?.user?.id,session?.user?.role,session?.rolePreview,session?.workspace]);
const localDay=()=>attendanceLocal(Date.now()).slice(0,10);
const hasManager=session=>!!session?.permissions?.manage&&!session?.rolePreview?.active;
const name=(p,esc)=>'<span data-no-i18n>'+esc(p||'')+'</span>';
const table=(headers,rows,esc)=>'<div class="office-table-scroll office-responsive-records"><table class="office-table"><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+ (rows.length?rows.map(cells=>'<tr>'+cells.map((v,i)=>'<td data-label="'+esc(headers[i])+'">'+v+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+headers.length+'" class="office-empty">Žádné záznamy.</td></tr>')+'</tbody></table></div>';
const errorBox=msg=>'<p class="form-message" role="alert">'+msg+'</p>';

export function attendanceControlsMarkup(control,{month,monthIsPast,employees=[],esc,canManage=false,allPeople=true}){
 if(!control)return '';
 const state=control.closure?.state||'open',closed=state==='closed',issues=control.issues||[],blocking=issues.filter(i=>i.severity==='blocking'),warnings=issues.filter(i=>i.severity!=='blocking');
 const names=new Map(employees.map(e=>[e.id,e.name]));
 return '<section class="storage-card attendance-v087-card"><div class="section-head"><div><h2>Kontrola a uzavření měsíce</h2><p>'+ (closed?'Měsíc je uzavřen. Změny docházky v uzavřeném měsíci jsou zamčené.':'Měsíc je otevřený. Opravy musí být zkontrolovány před uzavřením.')+'</p></div><span class="role-pill">'+(closed?'Uzavřeno':'Otevřeno')+'</span></div>'+
 (control.closure?.reason?'<p><span>Důvod změny:</span> '+name(control.closure.reason,esc)+'</p>':'')+
 '<div class="attendance-summary-tiles"><article class="storage-card"><span>Zásadní chyby</span><strong>'+blocking.length+'</strong></article><article class="storage-card"><span>Upozornění ke kontrole</span><strong>'+warnings.length+'</strong></article></div>'+
 (issues.length?'<details class="attendance-disclosure"><summary>Chyby a upozornění</summary>'+table(['Pracovník','Den','Zjištění','Závažnost','Akce'],issues.map((i,index)=>[name(names.get(i.userId)||i.userName||'',esc),name(i.day||i.date,esc),esc(attendanceIssueLabels[i.kind]||'Záznam ke kontrole'),i.severity==='blocking'?'Brání uzavření':'Upozornění',i.day||i.date?'<button class="btn small" type="button" data-attendance-issue="'+index+'">Otevřít den</button>':'—']),esc)+'</details>':'<p>Ve vybraném měsíci nebyly zjištěny žádné kontrolované nesrovnalosti.</p>')+
 (control.history?.length&&canManage?'<details class="attendance-disclosure"><summary>Historie uzavření docházky</summary>'+table(['Datum změny','Stav','Důvod'],control.history.map(h=>[name(new Date(h.at).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'}),esc),h.state==='closed'?'Uzavřeno':'Otevřeno',name(h.reason,esc)]),esc)+'</details>':'')+
 (canManage?'<div class="actions"><button class="btn" type="button" data-attendance-policy>Nastavit pravidla kontroly</button>'+(allPeople?(closed?'<button class="btn" type="button" data-attendance-reopen>Znovu otevřít měsíc</button>':'<button class="btn primary" type="button" data-attendance-close '+(!monthIsPast||blocking.length?'disabled':'')+'>Uzavřít měsíc</button>'):'')+'</div>': '')+
 (!allPeople&&canManage?'<p class="mini-empty">Uzavření měsíce se provádí v přehledu celého týmu.</p>':'')+(!monthIsPast&&!closed&&canManage?'<p class="mini-empty">Uzavřít lze pouze již skončený měsíc.</p>':'')+'</section>';
}

export function payrollMarkup(data,{esc,canManage=false,ownUserId}){
 if(!data||(!canManage&&!data.showOwnRewards))return '';
 const people=data.people||[];
 if(!canManage){
  const p=people.find(p=>!ownUserId||p.userId===ownUserId);if(!p)return '';
  return '<section class="storage-card attendance-v087-card"><h2>Moje dosavadní odměny</h2><div class="attendance-summary-tiles"><article class="storage-card"><span>Schválená odměna včetně bonusů</span><strong>'+amount(p.totalApprovedMinor)+'</strong></article><article class="storage-card"><span>Dosud neschválené hodiny</span><strong>'+attendanceHours(p.pendingMs||0)+'</strong></article></div><p>Schválené hodiny: '+attendanceHours(p.approvedMs||0)+'</p><p>Odhad neschválené odměny: '+amount(p.pendingMinor)+'</p><p>Individuální odměny: '+amount(p.bonusMinor)+'</p>'+((p.unpricedApprovedMs||p.unpricedPendingMs)?'<p>Část hodin nemá nastavenou sazbu. Odměna zatím není kompletní.</p>':'')+'<p class="mini-empty">Jde o evidenci odměn, nikoli výplatní pásku nebo cenu práce pro zákazníka.</p></section>';
 }
 const rows=people.map((p,i)=>[name(p.name,esc),attendanceHours(p.approvedMs||0),attendanceHours(p.pendingMs||0),attendanceHours(p.breakMs||0),amount(p.approvedMinor),amount(p.pendingMinor),amount(p.bonusMinor),amount(p.totalApprovedMinor),'<button class="btn small" type="button" data-attendance-rate="'+i+'">Nastavit sazbu</button><button class="btn small" type="button" data-attendance-bonus="'+i+'">Přidat odměnu</button><button class="btn small" type="button" data-attendance-rate-history="'+i+'">Historie sazeb a odměn</button>']);
 return '<section class="storage-card attendance-v087-card"><div class="section-head"><h2>Odměny pracovníků</h2><button type="button" class="btn" data-attendance-payroll-export>Export pro mzdy (CSV)</button></div>'+
 '<p>Schválené a neschválené hodiny se počítají odděleně, po odečtení zaznamenaných přestávek. Sazby zde nesouvisí s ceníkem pro zákazníky.</p>'+
 '<label><input type="checkbox" data-attendance-show-rewards '+(data.showOwnRewards?'checked':'')+'> Pracovníci mohou vidět vlastní odměnu</label>'+
 table(['Pracovník','Schválené hodiny','Neschválené hodiny','Přestávky','Schválená odměna','Odhad neschválené odměny','Individuální odměny','Celkem schváleno','Akce'],rows,esc)+
 (people.some(p=>p.unpricedApprovedMs||p.unpricedPendingMs)?'<p class="note-box">U některých hodin není nastavená sazba. Doplňte historii sazeb; neúplná částka se nevydává za vypočtenou odměnu.</p>':'')+
 '<p class="mini-empty">Export je podklad pro mzdy, nikoli hotový výpočet čisté mzdy.</p></section>';
}

function moneyMinor(value,allowZero=true){
 const s=String(value??'').trim().replace(',','.');
 if(!/^\d+(\.\d{1,2})?$/.test(s))throw Error('Částku zadejte nejvýše se dvěma desetinnými místy.');
 const [a,b='']=s.split('.'),minor=Number(a)*100+Number(b.padEnd(2,'0'));
 if(!Number.isSafeInteger(minor)||minor>1e12||minor<0||(!allowZero&&!minor))throw Error('Zadejte platnou částku.');
 return minor;
}
export function payrollCSV(people,month){
 const cell=value=>'"'+String(value??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
 const hours=ms=>(ms/3600000).toFixed(4).replace('.',','),currency=minor=>minor==null?'':(minor/100).toFixed(2).replace('.',',');
 const rows=[['Měsíc','Pracovník','Schválené hodiny','Neschválené hodiny','Přestávky (h)','Schválená odměna (Kč)','Odhad neschválené odměny (Kč)','Individuální odměny (Kč)','Celkem schváleno (Kč)','Schválené hodiny bez sazby','Neschválené hodiny bez sazby'],...(people||[]).map(p=>[month,p.name,hours(p.approvedMs||0),hours(p.pendingMs||0),hours(p.breakMs||0),currency(p.approvedMinor),currency(p.pendingMinor),currency(p.bonusMinor),currency(p.totalApprovedMinor),hours(p.unpricedApprovedMs||0),hours(p.unpricedPendingMs||0)])];
 return '\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n');
}

export function bindAttendanceV087(root,{control,payroll,month,userId,employees=[],getSession,db,esc,showModal,closeModal,toast,load,onDay}){
 const session=getSession(),scope=strategy(session),manager=hasManager(session),live=()=>root.isConnected&&strategy(getSession())===scope;
 const request=(path,method,body)=>db.request(path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const controlPath='/api/attendance/month-control?month='+encodeURIComponent(month)+'&userId='+encodeURIComponent(userId||session.user.id);
 const rewardPath='/api/attendance-rewards';
 for(const button of root.querySelectorAll('[data-attendance-issue]'))button.onclick=()=>{const issue=control?.issues?.[Number(button.dataset.attendanceIssue)],day=issue?.day||issue?.date;if(live()&&issue&&day)onDay(issue.userId+'|'+day);};
 if(!manager)return;
 const showForm=(title,fields,action,success)=>{
  if(!live())return;
  const operationId=crypto.randomUUID();showModal(title,'<form data-attendance-v087-form class="office-form">'+fields+errorBox('')+'<button class="btn primary" type="submit">Potvrdit</button></form>');
  const form=document.querySelector('[data-attendance-v087-form]');if(!form)return;let busy=false;
  form.onsubmit=async e=>{e.preventDefault();if(busy||strategy(getSession())!==scope||!hasManager(getSession()))return;const button=form.querySelector('[type=submit]');busy=true;button.disabled=true;
   try{await action(form,operationId);if(strategy(getSession())!==scope)return;closeModal();toast(success);await load();}catch(error){if(form.isConnected&&strategy(getSession())===scope)form.querySelector('[role=alert]').textContent=error.message;}finally{busy=false;if(button.isConnected)button.disabled=false;}
  };
 };
 root.querySelector('[data-attendance-policy]')?.addEventListener('click',()=>{
  const p=control?.policy||{};
  showForm('Pravidla kontroly docházky','<label class="field">Maximální délka směny (minuty)<input name="max" type="number" min="60" max="2880" required value="'+esc(p.maxShiftMinutes||720)+'"></label><label><input type="checkbox" name="long" '+(p.checkLongShifts?'checked':'')+'> Kontrolovat dlouhé směny</label><label><input type="checkbox" name="planned" '+(p.checkMissingPlannedDays?'checked':'')+'> Kontrolovat pouze chybějící plánované pracovní dny</label><p>Volné dny bez plánované práce se nepovažují za chybu.</p>',f=>request(controlPath,'PUT',{version:p.version||0,maxShiftMinutes:Number(f.elements.max.value),checkLongShifts:f.elements.long.checked,checkMissingPlannedDays:f.elements.planned.checked}),'Pravidla kontroly uložena.');
 });
 const closeOrReopen=action=>()=>{
  if(!control?.closure)return;const reopen=action==='reopen',warnings=control.issues?.some(i=>i.severity!=='blocking');
  showForm(reopen?'Znovu otevřít docházku':'Uzavřít měsíční docházku','<p>'+ (reopen?'Znovuotevření umožní opravy. Změna zůstane v historii.':'Po uzavření budou záznamy docházky za daný měsíc chráněné proti změnám.')+'</p><label class="field">Důvod změny<textarea name="reason" maxlength="1000" '+(reopen||warnings?'required':'')+'></textarea></label>'+(warnings&&!reopen?'<label><input type="checkbox" required>Seznámil/a jsem se s upozorněními.</label>':''),(f,operationId)=>request(controlPath,'POST',{action,version:control.closure.version,operationId,reason:f.elements.reason.value.trim()}),reopen?'Měsíc znovu otevřen.':'Měsíc uzavřen.');
 };
 root.querySelector('[data-attendance-close]')?.addEventListener('click',closeOrReopen('close'));root.querySelector('[data-attendance-reopen]')?.addEventListener('click',closeOrReopen('reopen'));
 const reveal=root.querySelector('[data-attendance-show-rewards]');
 if(reveal)reveal.onchange=()=>{const enabled=reveal.checked;reveal.checked=!!payroll.showOwnRewards;showForm('Zobrazení vlastní odměny','<p>'+ (enabled?'Povolit pracovníkům zobrazení jejich vlastní odměny?':'Skrýt pracovníkům přehled vlastní odměny?')+'</p>',(_,operationId)=>request(rewardPath+'/settings','PUT',{month,version:payroll.version,operationId,showOwnRewards:enabled}),'Nastavení zobrazení odměn uloženo.');};
 const people=payroll?.people||[];
 for(const button of root.querySelectorAll('[data-attendance-rate]'))button.onclick=()=>{
  const p=people[Number(button.dataset.attendanceRate)];if(!p)return;
  showForm('Nastavit hodinovou odměnu','<p>'+name(p.name,esc)+'</p><label class="field">Platí od<input type="date" name="date" value="'+esc(localDay())+'" required></label><label class="field">Hodinová sazba pracovníka (Kč/h)<input name="amount" inputmode="decimal" required></label><label class="field">Důvod nastavení sazby<textarea name="reason" required maxlength="1000"></textarea></label><p>Toto není hodinová sazba účtovaná zákazníkovi.</p>',(f,operationId)=>request(rewardPath+'/rates','POST',{month,version:payroll.version,operationId,userId:p.userId,effectiveDate:f.elements.date.value,hourlyMinor:moneyMinor(f.elements.amount.value),reason:f.elements.reason.value.trim()}),'Hodinová sazba uložena.');
 };
 for(const button of root.querySelectorAll('[data-attendance-bonus]'))button.onclick=()=>{
  const p=people[Number(button.dataset.attendanceBonus)];if(!p)return;
  showForm('Přidat individuální odměnu','<p>'+name(p.name,esc)+'</p><label class="field">Datum odměny<input type="date" name="date" value="'+esc(month===localDay().slice(0,7)?localDay():month+'-01')+'" required></label><label class="field">Částka (Kč)<input name="amount" inputmode="decimal" required></label><label class="field">Důvod odměny<textarea name="reason" required maxlength="1000"></textarea></label>',(f,operationId)=>request(rewardPath+'/bonuses','POST',{month,version:payroll.version,operationId,userId:p.userId,date:f.elements.date.value,amountMinor:moneyMinor(f.elements.amount.value,false),reason:f.elements.reason.value.trim()}),'Individuální odměna uložena.');
 };
 for(const button of root.querySelectorAll('[data-attendance-rate-history]'))button.onclick=()=>{
  const p=people[Number(button.dataset.attendanceRateHistory)];if(!p||!live())return;
  showModal('Historie sazeb a odměn','<div><p>'+name(p.name,esc)+'</p><h3>Historie hodinových sazeb</h3>'+table(['Platí od','Sazba (Kč/h)','Důvod'],(p.rates||[]).map(r=>[name(r.effectiveDate,esc),amount(r.hourlyMinor),name(r.reason,esc)]),esc)+'<h3>Historie změn sazeb</h3>'+table(['Datum změny','Platí od','Původní sazba','Nová sazba','Důvod'],(p.rateHistory||[]).map(r=>[name(new Date(r.at).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'}),esc),name(r.effectiveDate,esc),amount(r.previousMinor),amount(r.hourlyMinor),name(r.reason,esc)]),esc)+'<h3>Individuální odměny</h3>'+table(['Datum','Částka','Důvod'],(p.bonuses||[]).map(r=>[name(r.date,esc),amount(r.amountMinor),name(r.reason,esc)]),esc)+'</div>');
 };
 root.querySelector('[data-attendance-payroll-export]')?.addEventListener('click',async()=>{
  if(!live())return;try{const result=await db.request(rewardPath+'/export?month='+encodeURIComponent(month));if(!live()||!hasManager(getSession()))return;const blob=new Blob([payrollCSV(result.people,month)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='odmeny-'+month+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){if(live())toast(e.message,true);}
 });
}
