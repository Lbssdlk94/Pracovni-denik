import {getLanguage} from './i18n.js?v=customer-communication-v1';
import {FEATURE_OPTIONS,DEFAULT_FEATURES,featureEnabled,FEATURE_GROUPS,featureGroup,PROFESSION_SECTIONS,professionFeatureKeys,licensedFeature} from './features.js?v=fleet-photo-v1';
export function settingsPage(session,{embedded=false}={}){
 const editable=session.permissions.manage;
 if(session.license)return embedded?'<p class="note-box">Moduly a jednotlivé funkce této firmy spravuje pouze provozovatel v Super Adminu. Firemní role je nemohou měnit.</p>':`<div class="page-title"><div><span class="eyebrow">Nastavení firmy</span><h1>Nastavení</h1><p class="note-box">Moduly a jednotlivé funkce této firmy spravuje pouze provozovatel v Super Adminu. Firemní role je nemohou měnit.</p></div></div>`;
 if(!editable)return embedded?'':`<div class="page-title"><div><span class="eyebrow">Vaše nastavení</span><h1>Nastavení upozornění</h1><p>Vyberte si oznámení pro svůj účet a toto zařízení.</p></div></div>`;
 return `${embedded?'':`<div class="page-title"><div><span class="eyebrow">Podle vaší práce</span><h1>Nastavení funkcí</h1>${session.license?'<p class="note-box">Licence platformy: '+(session.license.active?'aktivní':'pozastavená / mimo platnost')+' · nejvýše '+session.license.maxUsers+' uživatelů. Zapnout lze pouze licencované funkce.</p>':''}<p>Společné nastavení pro celý tým. Jednotlivé části můžete kdykoli skrýt a znovu zapnout.</p></div><button type="button" class="btn" data-open-drive>Nastavení Google Disku</button></div>`}<details class="storage-card feature-settings" id="application-features"><summary class="btn">Funkce aplikace · zapnout / vypnout</summary><h2>Co chcete v aplikaci používat?</h2><p>Vypnutí funkce skryje její nabídky. Uložené fotografie, polohy, plány ani servisní historie se nemažou. Vypnout můžete i šachty. Nastavení a přístup k účtu zůstávají dostupné.</p>${!editable?'<div class="note-box">Nastavení může měnit vlastník nebo správce týmu.</div>':''}<form id="features-form"><label class="field">Obor / sekce<select id="features-profession">${PROFESSION_SECTIONS.map(p=>'<option value="'+p.key+'">'+p.label+'</option>').join('')}</select></label><p class="mini-empty" id="features-profession-description">${PROFESSION_SECTIONS[0].description}</p><label class="field">Najít funkci<input id="features-search" type="search" placeholder="Například kalendář, šachty nebo materiál"></label><button class="btn" type="button" id="features-apply-profession" hidden>Připravit zapnutí podle oboru</button><p class="mini-empty">Výběr sekce pouze filtruje přehled. Tlačítko oboru připraví nastavení; změny se projeví až po uložení týmu.</p>${FEATURE_GROUPS.map(group=>{const options=FEATURE_OPTIONS.filter(f=>f.key!=='dispatch'&&featureGroup(f.key)===group.key&&(!f.ownerOnly||['owner','administrator'].includes(session.user.role)));return `<details class="feature-group" data-feature-group="${group.key}" open><summary><strong>${group.label}</strong> <span data-feature-count></span></summary><div class="actions"><button class="btn small" type="button" data-feature-group-switch="${group.key}" data-on="true">Zapnout sekci</button><button class="btn small" type="button" data-feature-group-switch="${group.key}" data-on="false">Vypnout sekci</button></div><div class="feature-list">${options.map(f=>`<label class="feature-row" for="feature-${f.key}" data-feature-row="${f.key}"><span><strong>${f.label}</strong><small>${f.description}</small><small class="feature-dependency" data-dependency="${f.key}"></small></span><input type="checkbox" role="switch" id="feature-${f.key}" data-feature="${f.key}" ${session.features?.[f.key]!==false?'checked':''} ${editable?'':'disabled'}></label>`).join('')}</div></details>`;}).join('')}<p class="mini-empty">Funkce zahrady vyžadují zapnuté zahrady. Mapa šachet vyžaduje také šachty a polohu. Jejich vlastní volba se zachová při vypnutí nadřazené funkce.</p><div id="features-error" class="form-message" role="alert"></div>${editable?'<div class="actions"><button class="btn primary" type="submit">Uložit nastavení týmu</button><button class="btn" type="button" id="features-enable-all">Zapnout všechny funkce</button><button class="btn" type="button" id="features-disable-all">Vypnout všechny funkce</button><button class="btn" type="button" id="features-minimal">Jen šachty a popisky</button></div><p class="mini-empty">Změnu nastavení ukládejte s připojením k internetu.</p>':''}</form></details>`;
}
// Categorize existing settings without duplicating forms, subscriptions or permissions.
export function settingsDirectoryMarkup(session,slots={}){
 const manager=!!session?.permissions?.manage,role=session?.user?.role;
 const pages=new Set(slots.pages||[]);
 const link=(id,label)=>pages.has(id)?'<button type="button" class="btn settings-page-link" data-page="'+id+'">'+label+'</button>':'';
 const links=(...items)=>items.filter(Boolean).length?'<div class="settings-links">'+items.filter(Boolean).join('')+'</div>':'';
 const innerLink=(id,label)=>'<button type="button" class="btn settings-page-link" data-settings-open="'+id+'">'+label+'</button>';
 const language='<label class="field settings-language" data-no-i18n>Jazyk / Limbă<select data-language-picker aria-label="Jazyk / Limbă"><option value="cs" '+(getLanguage()==='cs'?'selected':'')+'>Čeština</option><option value="ro-MD" '+(getLanguage()==='ro-MD'?'selected':'')+'>Română</option></select></label>';
 const categories=[
  ['account','Můj účet','<button type="button" class="btn" data-password-self>Moje přihlášení</button>',true],
  ['appearance','Vzhled a jazyk',language+(slots.language||'')],
  ['companies','Firmy',manager?settingsPage(session,{embedded:true})+(slots.operations?innerLink('backup-security','Otevřít správu firmy a zabezpečení'):''):''],
  ['roles','Uživatelské role a oprávnění',(slots.roles||'')+(manager?links(link('team','Otevřít správu týmu'))+(role==='owner'?'<button type="button" class="btn" data-password-policy>Způsob přihlašování firmy</button>':''):'') ,!!slots.roles],
  ['planning','Zakázky a plánování',manager?links(link('jobs','Otevřít plánování zakázek'),link('inquiries','Otevřít poptávky')):''],
  ['attendance','Docházka a odměny',manager?links(link('attendance','Otevřít docházku')):''],
  ['stock','Materiál a sklad',manager?links(link('materials','Otevřít katalog materiálu'),link('stock','Otevřít sklad'))+(slots.reminders||''):''],
  ['prices','Ceníky',manager?links(link('pricing','Otevřít ceníky')):''],
  ['finance','Finance',manager?links(link('office','Otevřít finance'))+(slots.invoice||''):''],
  ['documents','Dokumenty a checklisty',manager?links(link('forms','Otevřít výkazy a protokoly')):''],
  ['notifications','Upozornění',slots.notifications||''],
  ['integrations','Integrace',manager?(slots.drive||'')+(slots.email||''):''],
  ['backup-security','Zálohy a zabezpečení',(manager?(slots.operations||'')+(slots.backup||''):'')+(slots.recovery||'')],
  ['about','Informace o aplikaci',(slots.release||'')+'<p class="mini-empty">Pracovní deník · Web 0.9.0</p><p>Rozhraní je přizpůsobeno telefonu i počítači.</p>']
 ];
 return '<div class="settings-workspace settings-directory settings-v090"><div class="page-title"><div><h1>Nastavení</h1><p>Vyberte kategorii. Dostupné změny závisí na vašich oprávněních.</p></div></div>'+categories.filter(([,label,content])=>content).map(([id,label,content,open])=>'<details class="storage-card settings-category" data-settings-category="'+id+'" '+(open?'open':'')+'><summary><span>'+label+'</span></summary><div class="settings-category-body">'+content+'</div></details>').join('')+'</div>';
}
export function bindSettings(session,{save,reload,success}){
 const directory=document.querySelector('.settings-v090');
 if(directory)for(const button of directory.querySelectorAll('[data-settings-open]'))button.onclick=()=>{const category=[...directory.querySelectorAll('[data-settings-category]')].find(item=>item.dataset.settingsCategory===button.dataset.settingsOpen);if(category){category.open=true;category.querySelector('summary')?.focus({preventScroll:true});category.scrollIntoView({block:'start',behavior:'auto'});}};
 const form=document.querySelector('#features-form');if(!form)return;
 const values=()=>Object.fromEntries(FEATURE_OPTIONS.map(f=>[f.key,f.key==='dispatch'?true:session.license&&!licensedFeature(f.key,session.license.modules,session.license.featureOverrides)?false:form.querySelector('#feature-'+f.key)?.checked??(session.features?.[f.key]!==false)]));
 function update(){const flags=values();for(const f of FEATURE_OPTIONS){const missing=(f.requires||[]).filter(key=>!featureEnabled(key,flags)),input=form.querySelector('#feature-'+f.key),note=form.querySelector('[data-dependency="'+f.key+'"]');if(!input)continue;const unlicensed=session.license&&!licensedFeature(f.key,session.license.modules,session.license.featureOverrides);input.disabled=!session.permissions.manage||missing.length>0||unlicensed;if(unlicensed)input.checked=false;note.textContent=unlicensed?'Není součástí licence firmy.':missing.length?'Nyní skryté. Zapněte: '+missing.map(key=>FEATURE_OPTIONS.find(v=>v.key===key).label).join(', ')+'.':'';}}
 function filter(){const key=form.querySelector('#features-profession').value,keys=new Set(professionFeatureKeys(key)),query=form.querySelector('#features-search').value.trim().toLocaleLowerCase('cs');form.querySelector('#features-profession-description').textContent=PROFESSION_SECTIONS.find(p=>p.key===key).description;form.querySelector('#features-apply-profession').hidden=key==='all';for(const group of form.querySelectorAll('[data-feature-group]')){let visible=0,on=0;for(const row of group.querySelectorAll('[data-feature-row]')){const f=FEATURE_OPTIONS.find(f=>f.key===row.dataset.featureRow);row.hidden=!keys.has(f.key)||query&&!`${f.label} ${f.description}`.toLocaleLowerCase('cs').includes(query);if(!row.hidden){visible++;if(featureEnabled(f.key,values()))on++;}}group.hidden=!visible;group.querySelector('[data-feature-count]').textContent=`· ${on}/${visible}`;}}
 form.addEventListener('change',()=>{update();filter();});form.querySelector('#features-search').oninput=filter;update();filter();if(!session.permissions.manage)return;
 for(const [id,on] of [['features-enable-all',true],['features-disable-all',false],['features-minimal',false]])form.querySelector('#'+id).onclick=()=>{for(const key of Object.keys(DEFAULT_FEATURES)){const input=form.querySelector('#feature-'+key);if(input)input.checked=on||id==='features-minimal'&&key==='shafts';}update();filter();};
 for(const button of form.querySelectorAll('[data-feature-group-switch]'))button.onclick=()=>{for(const row of button.closest('[data-feature-group]').querySelectorAll('[data-feature-row]')){if(row.hidden)continue;const input=row.querySelector('input');input.checked=button.dataset.on==='true';}update();filter();};
 form.querySelector('#features-apply-profession').onclick=()=>{const keys=new Set(professionFeatureKeys(form.querySelector('#features-profession').value));for(const input of form.querySelectorAll('[data-feature]'))input.checked=keys.has(input.dataset.feature);update();filter();};
 const version=session.featuresVersion||0;
 form.onsubmit=async e=>{e.preventDefault();const buttons=[...form.querySelectorAll('button')],inputs=[...form.querySelectorAll('input')],error=form.querySelector('#features-error'),flags=values();buttons.forEach(b=>b.disabled=true);inputs.forEach(i=>i.disabled=true);error.textContent='';try{await save(flags,version);success();}catch(e){error.textContent=e.message;if(e.status===409){const button=document.createElement('button');button.type='button';button.className='btn small';button.textContent='Načíst aktuální nastavení';button.onclick=reload;error.append(document.createElement('br'),button);}}finally{buttons.forEach(b=>b.disabled=false);update();}};
}

// Language UI can be supplied by the deployed shell. Target only an explicitly
// labelled language control, or a native select containing known language choices.
// Never hide the workspace/company selector or change the selected language.
const languageKey=session=>'pd-header-language-v1:'+JSON.stringify([session?.installation?.id||'installation',session?.workspace?.workspaceId||'',session?.user?.id||'anonymous']);
const foldedLanguage=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
function languageStorage(){try{return globalThis.localStorage;}catch{return null;}}
export function showHeaderLanguage(session,storage=languageStorage()){
 try{return storage?.getItem(languageKey(session))==='true';}catch{return false;}
}
export function languageHeaderSettingsMarkup(session){
 return '<section class="storage-card"><h2>Horní lišta</h2><label class="header-language-setting"><span>Zobrazovat výběr jazyka v horní liště</span><input type="checkbox" data-show-header-language '+(showHeaderLanguage(session)?'checked':'')+'></label><p class="note-box">Vypnutím se skryje rychlý přepínač jazyka (pokud je dostupný). Zvolený jazyk se nemění. Přepínač zde můžete kdykoli znovu zapnout. Nastavení platí pro váš účet na tomto zařízení.</p></section>';
}
export function isHeaderLanguageSelect(select){
 if(!select||select.matches('[data-workspace-filter]'))return false;
 const label=foldedLanguage(select.getAttribute('aria-label')||select.getAttribute('title')||'');
 if(select.matches('[data-language-picker],[data-language-switcher],[data-language-select],[data-locale-select]')||['jazyk','jazyk aplikace','vyber jazyka','language','app language','select language'].includes(label))return true;
 const labels=Array.from(select.options||[],o=>foldedLanguage(o.textContent));
 const languages=['cestina','cesky','slovencina','slovensky','english','anglictina','romana','rumunstina','moldavstina','ukrajinstina','українська','polski','deutsch','nemcina'];
 return labels.some(l=>l==='cestina'||l==='cesky')&&labels.filter(l=>languages.includes(l)).length>=2;
}
export function installLanguageHeaderPreference(root,getSession,storage=languageStorage()){
 const hiddenByPreference=new Set();
 function apply(){
  const session=getSession();
  if(!session?.user?.id)return;
  const show=showHeaderLanguage(session,storage);
  for(const element of hiddenByPreference){
   if(!root.contains(element)||show){if(root.contains(element))element.hidden=false;hiddenByPreference.delete(element);}
  }
  if(show)return;
  for(const select of root.querySelectorAll('.topbar select')){
   if(!isHeaderLanguageSelect(select))continue;
   const label=select.closest('label');
   const element=label&&label.closest('.topbar')&&label.querySelectorAll('select,button,input').length===1?label:select;
   if(!element.hidden){element.hidden=true;hiddenByPreference.add(element);}
  }
 }
 root.addEventListener('change',event=>{
  if(!event.target.matches('[data-show-header-language]'))return;
  const session=getSession();
  if(!session?.user?.id)return;
  try{storage?.setItem(languageKey(session),String(event.target.checked));}catch{event.target.checked=showHeaderLanguage(session,storage);}
  apply();
 });
 const observer=new MutationObserver(apply);
 observer.observe(root,{childList:true,subtree:true});
 apply();
 return {apply,disconnect:()=>observer.disconnect()};
}
