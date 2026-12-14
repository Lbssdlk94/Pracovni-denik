import {visibleReadIntent,visibleRead} from './assistant-visible.js';
import {flexibleDate, foldCzech, splitAssistantRequests, parseAssistantCommand, matchAssistantNames, interpretAssistant, assistantModeInfo, assistantSuggestions, ASSISTANT_PROVIDERS, KNOWLEDGE_KINDS, planMaterialLines, parseServiceDictation, reviseServiceDraft, annotateProtocolMaterials, serviceDraftQuestions, parseDictionaryCommand, applyAssistantDictionary, matchProtocolQuery} from '../web/assistant-commands.js';
import {formatSelectionReply, selectionCards} from '../web/job-selection.js';
import {readJobKinds} from './job-kinds.js';
import {modelReadCommand, pickNextWork, assistantOperationalCommand} from '../web/assistant-intent.js';
import {planWork, revisePlan, matchPeople, planCollisions, planSummary, nameStem, customerHit} from '../web/job-plan.js';
import {workspaceJobScope} from './workspace-policy.js';

import {featureEnabled} from '../web/features.js';
import {attendanceHours, attendanceInstant} from '../web/attendance-model.js';
import {readImportSheet, customerImportConflict} from '../web/assistant-import.js';
import {materialMoney, materialSummary, materialTotals} from '../web/material-model.js';
import {installationInfo} from './installation.js';
import {handleJobs} from './jobs.js';
import {handleAttendance} from './attendance.js';
import {handleCustomers} from './customers.js';
import {handleMaterials} from './materials.js';
import {handleServiceWork} from './service-work.js';
import {handleJobDiary} from './job-diary.js';
import {handleJobTime} from './job-time.js';
import {handleGardenHistory} from './garden-history.js';
import {handleSubscriptions} from './subscriptions.js';
import {inquiryCommand} from './inquiries.js';
import {assistantStock,assistantObligations} from './assistant-operations.js';
import {officeScope} from './team-office.js';
import {assistantLanguageRead,assistantLanguageDraft,assistantCreationFields,assistantLanguageModel,assistantCzechGuard,assistantCzechReadFocus,assistantCzechIntentGuard,assistantCzechReadAfterRefusal,assistantCsSpokenTimeSuffix} from './assistant-language.js';
import {handleForms} from './forms.js';
import {handleOfficeFinance} from './office-finance.js';
import {handleMaterialCatalog} from './material-catalog.js';
import {chargeTotal} from '../web/form-charge-model.js';
import {checklistProgress} from '../web/form-schema.js';

const MANAGERS = ['owner','administrator','admin'];
const STATUS = {planned:'plánovaná', on_way:'na cestě', in_progress:'probíhá', done:'hotová', incomplete:'nedokončená'};
let auditReady = new WeakMap();

function pragueDate(now){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
function addDays(iso, days){
  const date = new Date(iso+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
function weekRange(today){
  const day = new Date(today+'T12:00:00Z').getUTCDay()||7;
  const start = addDays(today, 1-day);
  return {start, end:addDays(start, 6)};
}
function manager(member){return MANAGERS.includes(member.role);}
function writer(member){return manager(member)||member.role==='worker';}
function on(features, key){return featureEnabled(key, features);}
function lines(items, render, empty, offset=0){
  if(!items.length) return empty;
  const shown = items.slice(offset,offset+8).map(render);
  return shown.join('\n')+(items.length>offset+8?`\n…a dalších ${items.length-offset-8}.`: '');
}
function jobLine(job){
  const when = [job.dueDate, job.startTime&&job.endTime?job.startTime+'–'+job.endTime:job.startTime].filter(Boolean).join(' ');
  const who = [job.customerName, job.assignedName].filter(Boolean).join(' · ');
  return `• ${when?when+' · ':''}${job.title}${who?' · '+who:''} (${STATUS[job.status]||job.status})`;
}
function jobCountLabel(count){
  if(count==null) return '';
  if(count===1) return '1 aktivní zakázka';
  if(count>1 && count<5) return `${count} aktivní zakázky`;
  return `${count} aktivních zakázek`;
}
function jobCards(jobs){
  return (jobs||[]).filter(job=>job?.id).slice(0,8).map(job=>({
    type:'job', id:job.id, title:job.title||'Zakázka',
    subtitle:[job.customerName, job.startTime&&job.endTime?job.startTime+'–'+job.endTime:'', job.city||job.address].filter(Boolean).join(' · '),
    meta:job.dueDate||'', status:job.status||'', statusLabel:STATUS[job.status]||job.status||'',
    openLabel:'Otevřít zakázku',
    href:mapsHref(job)
  }));
}
function mapsHref(job){
  const query = [job?.address, job?.city].filter(Boolean).join(', ');
  return query ? 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query) : '';
}
function optionalPending(question){
  if(/těsnosti/.test(question)) return 'tightness';
  if(/funkční/.test(question)) return 'functional';
  if(/návštěva/.test(question)) return 'next';
  if(/závady/.test(question)) return 'defects';
  return '';
}
function occurrenceLine(row){
  const place = [row.job.customerName, row.job.address, row.job.city].filter(Boolean).join(' · ');
  const when = row.timed ? `${row.date} ${row.time}` : `${row.date}, bez času výjezdu`;
  return `• ${row.job.title}${place?' · '+place:''} · ${when}`;
}
async function assignedWindow(env, m, h, today){
  const jobs = [];
  for(let week=0; week<3; week++){
    const start = addDays(today, week*7);
    const end = addDays(start, 6);
    const result = await jobsGet(env, m, h, `/api/jobs?state=active&order=schedule&from=${start}&to=${end}&assignee=${encodeURIComponent(m.user_id)}`);
    if(!result.ok) return {error:blocked(result)||'Rozvrh se nepodařilo načíst. Pořadí neodhaduji.'};
    if(result.data.nextCursor) return {error:'Zakázek je víc, než můžu bezpečně seřadit. Pořadí neodhaduji.'};
    jobs.push(...(result.data.jobs||[]));
  }
  const unique = [];
  const seen = new Set();
  for(const job of jobs){if(job?.id&&!seen.has(job.id)){seen.add(job.id); unique.push(job);}}
  return {jobs:unique};
}
async function nextWork(env, m, h, params, today, options){
  const loaded = await assignedWindow(env, m, h, today);
  if(loaded.error) return {reply:loaded.error};
  const current = params.currentJobId || options.context?.jobId || '';
  const picked = pickNextWork(loaded.jobs, today, current);
  if(picked.choices){
    return {reply:'Na stejný termín vidím víc zakázek a nehádám pořadí. Vyberte jednu. Cestu jsem nezahájil.\n'+picked.choices.map(occurrenceLine).join('\n'), cards:jobCards(picked.choices.map(row=>row.job))};
  }
  if(!picked.next) return {reply:'Další přiřazenou práci v rozvrhu nevidím. Pořadí jsem si nevymyslel.'};
  const row = picked.next;
  const lead = row.date===today ? 'Další práce dnes' : 'Dnes už nic dalšího nemáte. Nejbližší další práce';
  const time = row.timed ? ` v ${row.time}` : ', bez určeného času výjezdu';
  const place = [row.job.customerName, row.job.address, row.job.city].filter(Boolean).join(' · ');
  return {reply:`${lead}: „${row.job.title}“${place?' · '+place:''}, ${row.date}${time}. Cestu ani stav zakázky jsem nezměnil.`, cards:jobCards([row.job])};
}
async function navigationAddress(env, m, h, params, today, options){
  const wanted = String(params.query||'').trim();
  if(wanted){
    const found = await findJobs(env, m, h, wanted);
    if(found.error) return {reply:found.error};
    if(found.jobs.length===1){
      const job = found.jobs[0];
      if(!mapsHref(job)) return {reply:`U „${job.title}“ adresa v evidenci není. Mapu jsem neotevřel a adresu jsem si nevymyslel.`, cards:jobCards([job])};
      return {reply:`Adresa „${job.title}“: ${[job.address, job.city].filter(Boolean).join(', ')}. Tlačítko jen otevře mapu. Cestu jsem nezahájil.`, cards:jobCards([job])};
    }else if(found.jobs.length>1){
      return {reply:`Našel jsem víc zakázek pro „${wanted}“. Upřesněte, kam mám navigovat. Mapu jsem neotevřel.\n`+lines(found.jobs, jobLine, ''), cards:jobCards(found.jobs)};
    }
    const customers = await customersGet(env, m, h, '/api/customers?q='+encodeURIComponent(wanted.slice(0,100)));
    const customerError = blocked(customers);
    if(customerError) return {reply:customerError};
    const list = customers.data.customers||[];
    if(list.length>1) return {reply:`Vyhovuje víc zákazníků. Mapu jsem neotevřel.\n`+lines(list, customer=>`• ${customer.name}`, '')};
    if(list.length===1){
      const address = (list[0].addresses||[])[0]||{};
      const place = [address.address, address.city].filter(Boolean).join(', ');
      const href = place ? 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(place) : '';
      if(!href) return {reply:`U „${list[0].name}“ adresa v evidenci není. Mapu jsem neotevřel a adresu jsem si nevymyslel.`};
      return {reply:`Adresa „${list[0].name}“: ${place}. Tlačítko jen otevře mapu. Cestu jsem nezahájil.`, cards:[{type:'customer', id:list[0].id, title:list[0].name, subtitle:place, href, openLabel:'Otevřít zákazníka'}]};
    }
    return {reply:`Místo „${wanted}“ v zakázkách ani u zákazníků nevidím. Mapu jsem neotevřel a adresu jsem si nevymyslel.`};
  }
  const currentId = params.currentJobId || options.context?.jobId || '';
  let job = null;
  if(currentId){
    const loaded = await jobsGet(env, m, h, '/api/jobs/'+encodeURIComponent(currentId));
    if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku se nepodařilo načíst. Adresu jsem si nevymyslel.'};
    job = loaded.data.job;
  }else{
    const found = await nextWork(env, m, h, params, today, options);
    if(!found.cards?.length) return {reply:(found.reply||'Adresu nemám.')+' Mapu jsem neotevřel.'};
    return {reply:found.reply+' Tlačítko jen otevře mapu se skutečnou adresou. Cestu jsem nezahájil.', cards:found.cards};
  }
  const href = mapsHref(job);
  if(!href) return {reply:`U „${job.title}“ adresa v evidenci není. Mapu jsem neotevřel a adresu jsem si nevymyslel.`, cards:jobCards([job])};
  return {reply:`Adresa „${job.title}“: ${[job.address, job.city].filter(Boolean).join(', ')}. Tlačítko jen otevře mapu. Cestu jsem nezahájil.`, cards:jobCards([job])};
}
async function assistantModernCatalog(env,m,h,company){
  const items=[],categories=new Map();let cursor='';
  for(let page=0;page<20;page++){
    const response=await callJson(()=>handleMaterialCatalog(get('/api/materials/catalog?company='+encodeURIComponent(company||m._workspace?.selectedDiscipline||env.WORKSPACE_ORGANIZATION_DISCIPLINE||'all')+(cursor?'&after='+encodeURIComponent(cursor):''),h._headers),env,m,h));
    if(!response.ok)return {error:blocked(response)||'Katalog nelze načíst.'};
    for(const c of response.data.categories||[])categories.set(c.id,c);
    items.push(...(response.data.items||[]));
    cursor=response.data.nextCursor;if(!cursor)return {items:items.filter(i=>categories.get(i.categoryId)?.active!==false).map(i=>({...i,categoryName:categories.get(i.categoryId)?.name||''}))};
  }
  return {error:'Katalog je příliš rozsáhlý. Použijte evidenci materiálu.'};
}
function assistantMaterialIdentity(query,items){
  const year=String(query).match(/\b(?:(?:z|v)\s+)?(?:katalog(?:u|em)?|rok(?:u|em)?|materi[aá]l(?:u)?)\s+(20\d{2})\b/iu);
  const wanted=year?String(query).replace(year[0],'').trim():String(query).trim();
  const pool=items.filter(i=>i.active!==false&&(!year||i.catalogYear===Number(year[1])));
  const needle=foldCzech(wanted);
  const exact=pool.filter(i=>[i.name,i.sku,...(i.identifiers||[]).map(c=>c.value)].some(v=>v&&foldCzech(v)===needle));
  if(exact.length===1)return {item:exact[0]};
  if(exact.length>1)return {choices:exact.slice(0,8)};
  if(/\d/.test(wanted)&&/^[\p{L}\d /_.-]{4,80}$/u.test(wanted)){
   const compact=value=>foldCzech(value).replace(/[ /_.-]+/g,'');
   const codes=pool.filter(i=>i.sku&&compact(i.sku)===compact(wanted));
   if(codes.length===1)return {item:codes[0]};
   if(codes.length>1)return {choices:codes.slice(0,8)};
  }
  // A partial product code can suggest variants, but must never choose
  // a price (or consumable) from a partial code.
  if(needle.length>=4){
   const codeVariants=pool.filter(i=>i.sku&&foldCzech(i.sku).startsWith(needle+' '));
   if(codeVariants.length)return {choices:codeVariants.slice(0,8)};
  }
  const found=matchProtocolQuery(wanted,pool);
  if(found.choices?.length===1&&needle.split(' ').filter(t=>/^\d+$/.test(t)).every(t=>foldCzech(found.choices[0].name+' '+found.choices[0].sku).split(' ').includes(t)))return {item:found.choices[0]};
  return found;
}
async function catalogLookup(env, m, h, query){
  const wanted = String(query||'').trim();
  if(!wanted) return {reply:'O kterou položku jde? Název ani cenu jsem si nevymyslel.'};
  const catalog=await assistantModernCatalog(env,m,h);
  if(catalog.error)return {reply:catalog.error};
  const found=assistantMaterialIdentity(wanted,catalog.items);
  if(found.missing) return {reply:`Položku „${wanted}“ v katalogu nevidím. Novou nezakládám a cenu nevymýšlím.`};
  if(found.choices) return {choices:found.choices, reply:`„${wanted}“ sedí na víc položek: ${found.choices.map(item=>item.name+' ('+(item.catalogYear||2026)+', '+(item.sku||'')+')').join(', ')}. Jednu jsem nevybral.`};
  return {item:found.item};
}
function materialCards(items){
  return (items||[]).filter(item=>item?.id).slice(0,8).map(item=>({
    type:'material', id:item.id, title:item.name, subtitle:[item.categoryName, item.unit].filter(Boolean).join(' · '),
    meta:item.sku||'', openLabel:'Otevřít materiál'
  }));
}
function reply(mode, text, extra={}){
  const info = assistantModeInfo(mode);
  return {...(extra.parts?{parts:extra.parts}:{}),...(extra.focusCustomerId?{focusCustomerId:extra.focusCustomerId}:{}),...(extra.customerLookup?{customerLookup:true}:{}),...(extra.transientRead?{transientRead:true}:{}),hasMore:extra.hasMore===true,job:extra.job||null,customer:extra.customer||null,mode:info.id, modeLabel:info.label, modeNote:info.detail, available:info.available===true, reply:text, suggestions:extra.suggestions||[], cards:extra.cards||[], concept:extra.concept||null, context:extra.context||null, confirm:extra.confirm||null, mutated:extra.mutated||null, unavailable:extra.unavailable===true||info.available!==true, ...(extra.importProgress?{importProgress:extra.importProgress,continueImport:extra.continueImport===true}: {})};

}
async function assistantRate(env, m, h){
  const now = Date.now(), windowMs = 60000, limit = 30, key = 'assistant-rate:'+String(m?.user_id||'').slice(0,100);
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  const [since, count] = String(row?.value||'0:0').split(':').map(Number);
  const write = value=>env.DB.prepare("INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1").bind(key, value).run();
  if(!since||now-since>windowMs){await write(String(now)+':1');return;}
  if(count>=limit) h.fail(429,'Příkazy posíláte příliš rychle. Chvíli počkejte a zkuste to znovu.',{code:'assistant_rate',retryAfterMs:since+windowMs-now});
  await write(String(since)+':'+(count+1));
}

async function companyOf(env, m){
  const installation = await installationInfo(env);
  const workspace = m?._workspace?.workspaceId || '';
  return String(`${installation.id}:${workspace}`).slice(0, 120);
}
async function ensureAudit(env){
  if(!auditReady.has(env)){
    auditReady.set(env, (async()=>{
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS assistant_events (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    company_id TEXT NOT NULL DEFAULT 'installation',
    kind TEXT NOT NULL,
    action TEXT NOT NULL,
    payload TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    committed_at INTEGER
  )`).run();
      await env.DB.prepare('ALTER TABLE assistant_events ADD COLUMN company_id TEXT').run().catch(()=>{});
    })().catch(error=>{auditReady.delete(env);throw error;}));
  }
  await auditReady.get(env);
}
async function callJson(run){
  try{
    const response = await run();
    const data = await response.json().catch(()=>({}));
    return {ok:response.ok, status:response.status, data};
  }catch(error){
    if(error?.status) return {ok:false, status:error.status, data:{error:error.message, ...(error.extra||{})}};
    throw error;
  }
}
function get(path, headers){return new Request('https://diary.internal'+path,{method:'GET',headers});}
function write(path, method, body, headers){
  return new Request('https://diary.internal'+path,{method,headers:{...Object.fromEntries(headers.entries()),'content-type':'application/json'},body:JSON.stringify(body)});
}

async function jobsGet(env, m, h, path){return callJson(()=>handleJobs(get(path, h._headers), env, m, h));}
async function customersGet(env, m, h, path){return callJson(()=>handleCustomers(get(path, h._headers), env, m, h));}
async function attendanceGet(env, m, h, path){return callJson(()=>handleAttendance(get(path, h._headers), env, m, h, h.features));}
async function materialsGet(env, m, h){return callJson(()=>handleMaterials(get('/api/materials', h._headers), env, m, h));}
async function allAssistantMaterials(env,m,h){
  let cursor=null,items=[];
  for(let page=0;page<20;page++){
    const result=await callJson(()=>handleMaterials(get('/api/materials'+(cursor?'?after='+encodeURIComponent(cursor):''),h._headers),env,m,h));
    if(!result.ok) return {error:blocked(result)||'Katalog nelze načíst.'};
    items.push(...(result.data.items||[]));
    cursor=result.data.nextCursor;
    if(!cursor) return {items};
  }
  return {error:'Katalog je příliš rozsáhlý. Použijte evidenci materiálu.'};
}
async function serviceGet(env, ctx, m, h, id){return callJson(()=>handleServiceWork(get('/api/jobs/'+encodeURIComponent(id)+'/service', h._headers), env, ctx, m, h));}
async function assistantFormsGet(env,m,h,id){return callJson(()=>handleForms(get('/api/jobs/'+encodeURIComponent(id)+'/forms',h._headers),env,m,h));}
function assistantModernForms(result){
  if(!result.ok)return false;
  return !!result.data.source?.version||(result.data.documents||[]).some(d=>d.documentSystem===2&&d.template?.documentType!=='consent');
}
function assistantEditableInternal(data){
  if(data.source?.ambiguous||data.source?.confirmed)return null;
  return (data.documents||[]).filter(d=>d.documentSystem===2&&d.template?.kind==='internal'&&['draft','returned'].includes(d.reviewState)&&!Object.keys(d.signatures||{}).length&&d.template.questions.filter(q=>q.type==='materials').length===1).sort((a,b)=>b.updatedAt-a.updatedAt)[0]||null;
}
async function assistantFormMaterials(env,m,h,id){
  const forms=await assistantFormsGet(env,m,h,id);
  return {forms,modern:assistantModernForms(forms),items:forms.ok?forms.data.source?.materials||[]:[]};
}
async function diaryGet(env, m, h, id){return callJson(()=>handleJobDiary(get('/api/jobs/'+encodeURIComponent(id)+'/diary', h._headers), env, m, h));}
async function subscriptionsGet(env, m, h, path){return callJson(()=>handleSubscriptions(get(path, h._headers), env, m, h));}

function blocked(result, fallback){
  if(result.ok) return null;
  if(result.status===403) return result.data.error||'K těmto údajům nemáte oprávnění.';
  if(result.status===404) return fallback;
  return result.data.error||'Údaje se nepodařilo načíst.';
}
function oneJob(list, label){
  if(!list.length) return {error:`Zakázku${label?' „'+label+'“':''} jsem nenašel, nebo k ní nemáte přístup.`};
  if(list.length>1) return {choices:list};
  return {job:list[0]};
}

async function propose(env, m, action, summary){
  await ensureAudit(env);
  const id = crypto.randomUUID(), now = Date.now(), company = await companyOf(env, m);
  await env.DB.prepare('INSERT INTO assistant_events(id,actor_id,company_id,kind,action,payload,summary,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(id, m.user_id, company, 'proposal', action.intent, JSON.stringify(action), summary.slice(0,500), now, now+10*60*1000).run();
  return {id, title:'Potvrdit akci', detail:summary};
}
async function ownEvent(env, id, m){
  return env.DB.prepare('SELECT * FROM assistant_events WHERE id=? AND actor_id=? AND company_id=?').bind(id, m.user_id, await companyOf(env, m)).first();
}
async function auditCommit(env, row, summary, h){
  const result = await env.DB.prepare("UPDATE assistant_events SET kind='committed', summary=?, committed_at=? WHERE id=? AND actor_id=? AND kind='committing'")
    .bind(summary.slice(0,500), Date.now(), row.id, row.actor_id).run();
  if(!result.meta.changes) h.fail(409,'Tohle potvrzení už není rozpracované. Zadejte příkaz znovu.');
}

// Fixed GET routes only. Do not retain financial results in chat history or
// forward names, generated text, or financial data to a language provider.
function assistantEetQuery(raw,today){
 const s=foldCzech(raw).replace(/^prosim /,'').replace(/ prosim$/,'');
 if(/^(?:(?:zkontroluj|ukaz|zobraz|over|jaky je|jak vypada)(?: mi)? )?(?:stav |prehled )?eet(?: 2(?: 0)?)?$/.test(s)||
    /^(?:(?:ma nekdo|mame|jsou|ukaz|zobraz|vypis)(?: mi)? (?:nejake )?(?:neodeslane|cekajici|nepotvrzene) (?:trzby|platby)(?: v eet)?|kdo ma neodeslane trzby)$/.test(s))return {type:'status'};
 const custody=s.match(/^kolik (?:penez |hotovosti )?ma ([a-z ]{2,64}?) (?:u sebe|v pokladne|v hotovosti)$/);
 if(custody||/^(?:ukaz|zobraz|vypis)(?: mi)? (?:pokladny|hotovost u) (?:pracovniku|techniku)$/.test(s))return {type:'custody',person:custody?.[1]};
 const selected=s.match(/ (?:za )?(20\d\d) (0[1-9]|1[0-2])$/);
 const last=/ minuly mesic$/.test(s);
 const month=selected?selected[1]+'-'+selected[2]:last?addDays(today.slice(0,7)+'-01',-1).slice(0,7):today.slice(0,7);
 const phrase=s.replace(/ (?:za )?(?:tento mesic|minuly mesic|20\d\d (?:0[1-9]|1[0-2]))$/,'');
 if(/^(?:priprav|ukaz|zobraz|vypis)(?: mi)? (?:mesicni )?(?:prehled|podklady|souhrn)(?: trzeb| eet)? pro ucetni$/.test(phrase))return {type:'accounting',period:month};
 const day=/\bvcera\b/.test(phrase)?addDays(today,-1):today;
 const base=phrase.replace(/\b(?:dnes|vcera|dnesni|vcerejsi)\b/g,'').replace(/ +/g,' ').trim();
 if(phrase!==s&&base!==phrase)return null;
 const period=phrase===s?day:month;
 if(/^(?:kolik (?:jsme )?(?:prijali|vybrali|inkasovali) (?:v hotovosti|hotove)|kolik hotovosti jsme prijali)$/.test(base))return {type:'cash',period};
 if(/^(?:kolik (?:jsme )?(?:prijali|utrzili|vybrali)|(?:ukaz|zobraz|spocitej|jake jsou|jake byly)(?: mi)? (?:prehled trzeb|trzby))$/.test(base))return {type:'sales',period};
 return null;
}
async function assistantEetRead(q,m,h,preview,today){
 const denied='Tento finanční přehled není ve vaší roli dostupný.';
 if(!manager(m)||preview!==null||!on(h.features,'finances')||!on(h.features,'jobs')||!h.readVisible)return denied;
 const route=q.type==='custody'?'cash':q.type==='status'?'eet?month='+today.slice(0,7):'eet-report?period='+q.period;
 const r=await callJson(()=>h.readVisible('/api/job-payments/'+route));
 if(!r.ok)return [401,403,404].includes(r.status)?denied:'Finance nelze načíst.';
 const data=r.data;
 if(q.type==='status'){
  const lines=data.profiles.map(p=>[p.discipline==='garden'?'Dr. Garden':'Dr. Závlaha',p.invalid?'Zkontrolujte certifikát a nastavení.':!p.configured?'Certifikát není nastaven.':p.enabled?'Odesílání zapnuto':'Odesílání vypnuto'].join(' · '));
  return ['EET 2.0',...lines,'Čekající a problémové záznamy ze všech období'+' · '+data.unresolved,
   today.slice(0,7)+' · '+'Potvrzeno'+' '+(data.stats.ok||0)+' / '+data.stats.n+' · '+'Ke kontrole'+' '+(data.stats.attention||0),
   'Platby v zařízeních bez připojení zatím nejsou v přehledu.'].join('\n');
 }
 if(q.type==='custody'){
  const owners=new Map();
  for(const item of data.balances){
   const name=String(item.ownerName||'').replace(/[\r\n]/g,' ').trim();
   if(q.person&&!(' '+foldCzech(name)+' ').includes(' '+q.person+' '))continue;
   const owner=owners.get(item.ownerId)||{name,total:0,pending:0};
   owner.total+=item.balanceMinor;owner.pending+=item.pendingMinor;owners.set(item.ownerId,owner);
  }
  if(!owners.size)return 'Pro tento dotaz nemám žádný záznam o hotovosti.';
  if(q.person&&owners.size>1)return 'Upřesněte celé jméno pracovníka. Shoduje se více pokladen.';
  const rows=[...owners.values()].map(o=>o.name+' · '+materialMoney(o.total)+(o.pending?' · '+'Čeká na předání'+' '+materialMoney(o.pending):''));
  return ['Hotovost u techniků',...rows.slice(0,30),...(rows.length>30?['Celý přehled najdete ve Financích.']:[])].join('\n');
 }
 if(!Number.isSafeInteger(data.total)||!data.methods)return 'Finance nelze načíst.';
 const amount=key=>materialMoney(data.methods[key]??0);
 if(q.type==='cash')return q.period+' · '+'Přijatá hotovost'+' · '+amount('cash');
 const summary=[q.period+' · '+'Přijaté platby zakázek'+' · '+materialMoney(data.total),
  'Hotově'+' · '+amount('cash'),'Kartou'+' · '+amount('card'),'QR'+' · '+amount('qr'),
  'Bankovním převodem'+' · '+amount('bank'),'Comgate'+' · '+amount('gateway'),
  ...(data.methods.other?['Ostatní'+' · '+amount('other')]:[])].join('\n');
 return q.type==='accounting'?{summary,exportMonth:q.period}:summary;
}

export async function handleAssistant(request, env, ctx, m, h){
  const body = await h.body(request, 2200000);
  if(!body||typeof body!=='object'||Array.isArray(body)) h.fail(400,'Neplatný příkaz.');
  const mode = assistantModeInfo(typeof body.mode==='string'?body.mode:'basic').id;
  const info = assistantModeInfo(mode);
  if(body.catalog===true) return h.json({mode:info.id, modeLabel:info.label, modeNote:info.detail, available:info.available===true, providers:ASSISTANT_PROVIDERS, knowledge:KNOWLEDGE_KINDS, reply:'Katalog režimů a znalostí. Modely ani manuály se nestahují.'});
  if(info.available!==true) return h.json(reply(mode, info.detail, {unavailable:true}));
  const preview = request.headers.get('x-work-diary-preview-role');
  h._headers = request.headers;
  if(body.cancelId) return h.json(await cancel(env, m, h, body.cancelId, mode));
  if(body.confirmId) return h.json(await confirm(env, ctx, m, h, body.confirmId, mode, preview, body.concept));
  if(body.file){
    const answer = await fileImport(env, m, h, body, preview);
    return h.json(reply(mode, answer.reply, answer));
  }
  const today = pragueDate(new Date());
  const context = body.context&&typeof body.context==='object'&&!Array.isArray(body.context)?body.context:null;
  const rawText = typeof body.text==='string'?body.text:'';
  // The explicit prohibition on sending is compatible with a draft-only
  // protocol proposal. Strip only this exact suffix, and never broaden to
  // other operations or accept a second action as part of the title.
  const draftWithoutSend=rawText.match(/^((?:rozpracuj|vytvo[řr]|p[řr]iprav|zalo[žz]|nachystej)\s+(?:mi\s+)?(?:(?:n[aá]vrh|koncept)\s+)?servisn[ií](?:ho)?\s+protokol(?:u)?\s+(?:u|k|pro)\s+[^,;.!?]{2,100}),?\s+(?:ale\s+)?(?:nepos[ií]lej(?:\s+(?:ho|jej))?|bez odesl[aá]n[ií])[.!?]?$/iu);
  const unsentProtocol=draftWithoutSend&&!context?.draftId&&!context?.plan&&!context?.protocol&&!assistantCzechGuard(draftWithoutSend[1])?assistantLanguageDraft(draftWithoutSend[1],today,context):null;
  const draftOnly=unsentProtocol?.intent==='protocol.draft'?unsentProtocol:null;
  const eetQuery=!context?.draftId&&!context?.plan&&!context?.protocol&&assistantEetQuery(rawText,today);
  if(eetQuery){
    const value=await assistantEetRead(eetQuery,m,h,preview,today);
    return h.json({...reply(mode,value.summary||value,{context,transientRead:true}),...(value.exportMonth?{eetMonth:value.exportMonth}:{})});
  }
  const guard=draftOnly?null:assistantCzechGuard(rawText);
  const readAfterRefusal=guard?.intent==='assistant.refuse'&&!context?.draftId?assistantCzechReadAfterRefusal(rawText,today,context):null;
  if(guard&&!readAfterRefusal)return h.json(reply(mode,guard.params.reply,{context:{...context,readFocus:null}}));
  const visible=!readAfterRefusal&&visibleReadIntent(rawText);
  if(visible){
    const answer=await visibleRead(visible,{context,features:h.features,read:h.readVisible,today});
    return h.json(reply(mode,answer.reply,{context,transientRead:true}));
  }
  const entries = await dictionaryEntries(env);
  const text = parseDictionaryCommand(rawText)?rawText:applyAssistantDictionary(rawText, entries);
  const kinds = await readJobKinds(env);
  let command = interpretAssistant(text,today,context,kinds);
  const operational=assistantOperationalCommand(rawText);
  if(operational&&['unknown','materials.stock','assistant.clarify'].includes(command.intent))command=operational;
  const conversational=draftOnly||assistantLanguageDraft(rawText,today,context);
  const readSynonym=assistantReadSynonym(rawText,today,context,kinds);
  const natural=readSynonym||assistantLanguageRead(rawText,today,context,command);
  if(natural&&!context?.draftId&&!context?.plan&&!context?.protocol&&!['refused.destructive','assistant.refuse','assistant.explain','assistant.batch','context.reset'].includes(command.intent))command=natural;
  if(conversational&&(!['jobs.plan','jobs.multidayUnavailable'].includes(command.intent)||conversational.intent==='jobs.create'&&conversational.params.singleVisit===true&&conversational.params.startTime&&conversational.params.endTime||conversational.intent==='materials.add'&&conversational.params.explicitSingleLine===true)&&!context?.draftId&&!context?.plan&&!context?.protocol&&!['refused.destructive','assistant.refuse','assistant.explain','assistant.batch','jobs.visits','context.reset'].includes(command.intent))command=conversational;
  const learning=parseLearningCommand(typeof body.text==='string'?body.text:'',today);
  if(learning)command=learning;
  else if(command.intent==='unknown'&&!preview&&!body.context?.draftId){
    const learned=await lookupAlias(env,m,command.text);
    if(learned)command={...parseAssistantCommand(learned,today),text:command.text};
  }
  if(readAfterRefusal)command=readAfterRefusal;
  const intentGuard=assistantCzechIntentGuard(rawText,command);
  if(intentGuard)return h.json(reply(mode,intentGuard.params.reply,{context:{...context,readFocus:null}}));
  const multiple=readAfterRefusal||natural?.params?.compoundRead||learning||conversational||(context?.plan&&command.intent==='jobs.plan')||(context?.protocol&&command.intent==='protocol.report')?null:splitAssistantRequests(typeof body.text==='string'?body.text:'',today);
  if(multiple){
    if(context?.draftId)await resumeDraft(env,ctx,m,h,{intent:'clarify',params:{},text:''},context,today,preview);
    const answer=await runMultiple(env,ctx,m,h,multiple,today,preview);
    return h.json(reply(mode,answer.reply,{...answer,context:{jobId:null,customerId:null}}));
  }
  let answer;
  // Drafts are actor/company scoped server records, not client-supplied parameters.
  if(context?.draftId){
    answer=await resumeDraft(env,ctx,m,h,command,context,today,preview);
  }
  if(!answer&&['unknown','assistant.clarify'].includes(command.intent)&&!preview&&!context?.draftId&&!context?.pendingId){const inferred=await assistantLanguageModel(env,rawText,today,context);if(inferred)command=inferred;}
  if(!answer&&command.intent==='context.reviseCreation')answer=await assistantRevisePendingFields(env,m,h,command,context,today,preview);
  if(!answer&&command.intent==='context.addPerson')answer=await assistantAddPendingPerson(env,m,h,command,context,today,preview);
  if(!answer)answer=command.intent==='context.correctDate'?await correctDate(env,m,h,command,context,today,preview):await run(env, ctx, m, h, command.intent==='unknown'?(modelReadCommand(body.understanding)||command):command, today, {propose:true, preview, context});
  if(command.intent==='clarify'&&command.params.draft&&manager(m)&&!preview&&on(h.features,'jobs')&&!answer.draftId){
    const kind=command.params.reason;
    const params=command.params.draft;
    answer.draftId=await storeDraft(env,m,kind,kind==='jobTitle'?{...params,dueDate:params.dueDate||(params.when==='tomorrow'?addDays(today,1):today)}:params);
  }

  if(command.intent==='customers.search') answer.customerLookup=true;
  const explicitCustomerOpen=/^(?:(?:prosim|rovnou) )?otevri(?: mi)? (?:zakaznickou )?(?:kartu|profil|detail|zakaznik[ay])\b/i.test(foldCzech(rawText));
  if(explicitCustomerOpen&&command.intent==='customers.search'&&answer.customer?.id&&answer.cards?.length===1&&answer.cards[0].type==='customer'&&answer.cards[0].id===answer.customer.id&&!answer.confirm)
    answer.focusCustomerId=answer.customer.id;
  if(!answer.context){if(answer.job?.id)answer.context={...context,jobId:answer.job.id,customerId:null};else if(answer.customer?.id)answer.context={...context,customerId:answer.customer.id,customerName:answer.customer.name,jobId:null};else if(command.intent==='context.reset'||command.intent==='clarify'||['jobs.search','customers.search'].includes(command.intent))answer.context={jobId:null,customerId:null};}
  const readFocus=assistantCzechReadFocus(command);
  if(readFocus||context?.readFocus&&command.intent!=='more')answer.context={...(answer.context||context),readFocus};
  if(answer.draftId)answer.context={...(answer.context||context),draftId:answer.draftId};
  else if(context?.draftId){
    const old=await ownEvent(env,context.draftId,m);
    answer.context={...(answer.context||{})};
    if(old?.kind==='draft'&&old.action==='jobNatural'&&old.expires_at>=Date.now()&&!answer.confirm)answer.context.draftId=old.id;
    else delete answer.context.draftId;
  }
  if(context?.pendingId&&!preview){
    const previous=await ownEvent(env,context.pendingId,m);
    const valid=previous?.kind==='proposal'&&previous.expires_at>=Date.now();
    if(!valid||(!answer.confirm&&!answer.draftId&&previous?.action==='jobs.create'&&command.intent!=='context.reset')){
      answer.context={...(answer.context||context),pendingId:valid?previous.id:null,...(!valid?{invalidatedPendingId:context.pendingId}:{})};
    }
  }
  return h.json(reply(mode, answer.reply, answer));

}

// Explicit, exact personal aliases, not free-form training. Only generic
// read-only commands can be learned; names, IDs and mutation payloads cannot.
const LEARNABLE=new Set(['jobs.today','jobs.tomorrow','jobs.week','jobs.upcoming','jobs.incomplete','jobs.plannedServices','customers.waitingService','attendance.active']);
function parseLearningCommand(raw,today){
 const text=String(raw||'').trim();
 if(text.length>500)return null;
 if(/^uk[aá][žz] nau[čc]en[eé] p[řr][ií]kazy$/iu.test(text))return {intent:'learning.list',params:{},text};
 const forget=text.match(/^zapome[ňn] p[řr][ií]kaz\s+(.+)$/iu);
 if(forget)return {intent:'learning.forget',params:{alias:forget[1].trim()},text};
 const teach=text.match(/^zapamatuj (?:si )?p[řr][ií]kaz\s+([^;]+);\s*(.+)$/iu);
 if(!teach)return /^zapamatuj (?:si )?p[řr][ií]kaz\b/iu.test(text)?{intent:'learning.invalid',params:{},text}:null;
 return {intent:'learning.teach',params:{alias:teach[1].trim(),target:teach[2].trim()},text};
}
function safeAlias(value,today){
 return typeof value==='string'&&value.length>=3&&value.length<=60&&/^[\p{L} ]+$/u.test(value)&&! /\b(?:ne|nechci|nevim|nevytvarej|zrus|smaz|odstran|vytvor|zaloz|pridej|uprav|prirad|presun|ukonci|zacni|zapis|naplanuj|zapamatuj|zapomen)\b/.test(foldCzech(value))&&parseAssistantCommand(value,today).intent==='unknown';
}
async function aliasPrefix(env,m){
 const scope=await companyOf(env,m);
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scope,m.user_id])));
 return 'assistant-alias:'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')+':';
}
async function lookupAlias(env,m,phrase){
 if(!safeAlias(phrase,pragueDate(new Date())))return null;
 const key=await aliasPrefix(env,m)+foldCzech(phrase);
 const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
 if(!row)return null;
 try{const target=JSON.parse(row.value).target;return LEARNABLE.has(parseAssistantCommand(target,pragueDate(new Date())).intent)?target:null;}catch{return null;}
}
async function learningCommand(env,m,h,intent,params,today,options){
 if(options.preview||!manager(m))return {reply:'Učení vlastních příkazů je dostupné pouze správci mimo náhled role.'};
 if(intent==='learning.invalid')return {reply:'Použijte „Zapamatuj příkaz Ranní přehled; Co máme dnes za práci?“. Učím se jen obecné dotazy, nikoli změny záznamů.'};
 const prefix=await aliasPrefix(env,m);
 if(intent==='learning.list'){
   const rows=(await env.DB.prepare('SELECT value FROM settings WHERE key LIKE ? ORDER BY key LIMIT 30').bind(prefix+'%').all()).results||[];
   return {reply:rows.length?'Naučené osobní příkazy:\n'+rows.map(row=>{try{const a=JSON.parse(row.value);return '• '+a.alias+' → '+a.target;}catch{return '';}}).filter(Boolean).join('\n'):'Zatím nemáte naučený žádný příkaz.'};
 }
 const alias=String(params.alias||'').trim(),key=prefix+foldCzech(alias);
 if(!safeAlias(alias,today))return {reply:'Zkratka musí být neznámá krátká fráze pouze z písmen a mezer. Existující příkazy ani změny záznamů nepřepisuji.'};
 if(intent==='learning.forget'){
   const existing=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
   if(!existing)return {reply:'Tuto vlastní zkratku nemáte uloženou.'};
   if(options.propose){const summary='Zapomenout vlastní příkaz „'+alias+'“?';return {reply:summary,confirm:await propose(env,m,{intent,params:{alias}},summary)};}
   await env.DB.prepare('DELETE FROM settings WHERE key=?').bind(key).run();
   return {reply:'Vlastní příkaz jsem zapomněl.'};
 }
 const target=String(params.target||'').trim(), parsed=parseAssistantCommand(target,today);
 if(target.length>100||!LEARNABLE.has(parsed.intent)||splitAssistantRequests(target,today)||Object.keys(parsed.params).length)return {reply:'Tuto formulaci se neučím. Povolené jsou jen obecné dotazy na přehled zakázek a aktivní docházku, bez osobních údajů a změn záznamů.'};
 // Store a canonical generic phrase, never the user-entered target text.
 const canonical={'jobs.today':'Co máme dnes za práci?','jobs.tomorrow':'Co máme zítra za práci?','jobs.week':'Co máme tento týden za práci?','jobs.upcoming':'Budoucí zakázky','jobs.incomplete':'Ukaž nedokončené zakázky','jobs.plannedServices':'Ukaž plánované servisy','customers.waitingService':'Kteří zákazníci čekají na servis?','attendance.active':'Kdo má aktivní docházku?'}[parsed.intent];
 if(!canonical||parseAssistantCommand(canonical,today).intent!==parsed.intent)return {reply:'Tento dotaz zatím nelze naučit.'};
 const existing=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
 const count=await env.DB.prepare('SELECT count(*) n FROM settings WHERE key LIKE ?').bind(prefix+'%').first();
 if(!existing&&Number(count?.n)>=30)return {reply:'Máte 30 vlastních příkazů. Nejprve některý zapomeňte.'};
 if(options.propose){const summary=(existing?'Nahradit':'Zapamatovat')+' vlastní příkaz „'+alias+'“ → '+canonical;return {reply:summary,confirm:await propose(env,m,{intent,params:{alias,target:canonical}},summary)};}
 await env.DB.prepare("INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1").bind(key,JSON.stringify({alias,target:canonical})).run();
 return {reply:'Zapamatováno: „'+alias+'“ → '+canonical+'. Platí jen pro váš účet.'};
}
// Explicit allowlists: no attendance punches, destructive requests, dependent
// references or protocol writes are silently executed as part of a batch.
const BATCH_READ=new Set(['jobs.today','jobs.tomorrow','jobs.upcoming','jobs.week','jobs.plannedServices','jobs.incomplete','jobs.search','jobs.history','jobs.hours','jobs.realizationHours','customers.waitingService','customers.search','customers.contact','customers.history','customers.tariffs','attendance.active','attendance.hours','attendance.report','attendance.check','attendance.corrections','materials.search','materials.quote','materials.shopping','materials.price','materials.readiness','jobs.materials','finance.job','finance.period','finance.fleet','finance.subscriptions']);
// Both words are the same read instruction; keep the original spelling of
// the subject. Consider only known read intents, never a legacy write parser.
const SYNONYM_READ=new Set([...BATCH_READ,'jobs.selection','jobs.next','jobs.nextWeek','jobs.unplanned','jobs.personDay','jobs.crew','jobs.route','jobs.map','customers.serviceHistory','attendance.mine','materials.stock','obligations.list','inquiries.open','inquiries.count','inquiries.detail','inquiries.list','finance.cashflow','finance.receivables','finance.unbilled']);
function assistantReadSynonym(raw,today,context,kinds){
 const match=String(raw||'').trim().match(/^(?:pros[ií]m[, :]\s*)?(?:uka[žz]|najdi)\s+(.+)$/iu);
 if(!match||splitAssistantRequests(raw,today)||/\b(?:a pak|potom|zaroven|a jeste (?:zaloz|vytvor|zapis|pridej|ukonci)|pokud|jestli|kdyby)\b/.test(foldCzech(match[1])))return null;
 const subjects=['Ukaž '+match[1],'Najdi '+match[1]];
 const readers=[value=>assistantLanguageRead(value,today,context),assistantOperationalCommand,value=>interpretAssistant(value,today,context,kinds)];
 for(const read of readers)for(const value of subjects){
   const command=read(value);
   if(command&&SYNONYM_READ.has(command.intent))return {...command,text:raw,params:{...command.params,compoundRead:true}};
 }
 return null;
}
const BATCH_WRITE=new Set(['jobs.create','customers.create','jobs.reschedule','jobs.assign','jobs.update','customers.update','jobs.status','materials.add']);
async function runMultiple(env,ctx,m,h,batch,today,preview){
 const invalid=reason=>({reply:reason+' Nic jsem nezměnil. Upřesněte požadavky samostatnými příkazy.'});
 if(batch.error)return invalid(batch.error);
 const commands=batch.commands;
 if(commands.some(c=>/^(?:nechci|nepotrebuji|nevim|nevytvarej|nedelej|pokud|jestli|kdyby|jak vytvorit)\b/.test(foldCzech(c.text))))return invalid('Zadání obsahuje podmínku nebo záporný požadavek.');
 if(commands.some(c=>!BATCH_READ.has(c.intent)&&!BATCH_WRITE.has(c.intent)))return invalid('Některému požadavku nerozumím nebo ho nelze bezpečně kombinovat.');
 if(commands.some(c=>c.params.current||c.params.currentCustomer||/\b(?:ji|jej|jemu|ni|nemu|tohle|tuto|teto|aktualni|nove vytvorene)\b/.test(foldCzech(c.text))))return invalid('Požadavky odkazují na předchozí výsledek.');
 const writes=commands.filter(c=>BATCH_WRITE.has(c.intent));
 if(writes.length>1&&(writes.some(c=>c.intent!=='jobs.create')||new Set(writes.map(c=>foldCzech(c.params.title))).size!==writes.length))return invalid('Více změn může být vzájemně závislých.');
 const parts=[];
 for(const command of commands){
   const answer=await run(env,ctx,m,h,command,today,{propose:true,preview,context:null,batch:true});
   // An incomplete write never becomes a batch confirmation. Individual
   // proposals remain independent and are passed through the existing API.
   parts.push({text:command.text,reply:answer.reply,confirm:answer.confirm||null,hasMore:answer.hasMore===true});
 }
 const count=parts.filter(p=>p.confirm).length;
 const summary=parts.map((p,i)=>(i+1)+'. '+p.reply+(p.hasMore?' (Další výsledky zobrazíte samostatným dotazem.)':'')).join('\n\n');
 return {reply:summary+(count?'\n\nKaždou změnu potvrďte samostatně. Nic se zatím neuložilo.':''),parts,confirm:count===1?parts.find(p=>p.confirm).confirm:null};
}
async function storeDraft(env,m,kind,params){
  await ensureAudit(env);
  const now=Date.now(),company=await companyOf(env,m),id=crypto.randomUUID();
  await env.DB.prepare("DELETE FROM assistant_events WHERE kind='draft' AND expires_at<?").bind(now).run();
  await env.DB.prepare('INSERT INTO assistant_events(id,actor_id,company_id,kind,action,payload,summary,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,m.user_id,company,'draft',kind,JSON.stringify(params),'Rozpracované zadání',now,now+10*60*1000).run();
  return id;
}
async function resumeDraft(env,ctx,m,h,command,context,today,preview){
  if(preview||!manager(m)||!on(h.features,'jobs'))return null;
  await ensureAudit(env);
  const row=await ownEvent(env,context.draftId,m);
  const claim=()=>env.DB.prepare("UPDATE assistant_events SET kind='cancelled' WHERE id=? AND actor_id=? AND company_id=? AND kind='draft' AND expires_at>=?").bind(context.draftId,m.user_id,row.company_id,Date.now()).run();
  if(!row||row.kind!=='draft'||row.expires_at<Date.now()){
    return command.intent==='unknown'?{reply:'Rozpracované zadání už není platné. Zadejte nový příkaz.'}:null;
  }
  if(command.intent==='context.reset'){
    await claim();
    return {reply:'Rozpracované zadání jsem zrušil. Nic jsem neuložil.'};
  }
  const raw=command.text.trim(), folded=foldCzech(raw);
  if(/^(?:zrus|ne|nech to|zapomen)$/.test(folded)){
    await claim();return {reply:'Rozpracované zadání jsem zrušil. Nic jsem neuložil.'};
  }
  if(row.action==='jobNatural'){
    const params=JSON.parse(row.payload);
    let end=assistantCsSpokenTimeSuffix(raw).match(/^(?:do |konec (?:v )?|skonci (?:v )?)?(\d{1,2})(?::(\d{2}))?\s*(?:hodin|hod|h)?$/iu);
    const fields=assistantCreationFields(raw,today);
    const declarative=assistantLanguageDraft(raw,today,context);
    if(!fields&&!end&&declarative?.intent!=='jobs.create'&&['customers.search','customers.contact','customers.history','jobs.today','jobs.tomorrow','jobs.search','materials.search','materials.price','materials.stock','obligations.list'].includes(command.intent))return null;
    let patch=fields?{...fields}:{};
    if(end){
      const hour=Number(end[1]),minute=Number(end[2]||0);
      if(hour>=0&&hour<=23&&minute>=0&&minute<=59)patch.endTime=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
    }
    if(declarative?.intent==='jobs.create'&&declarative.params.naturalDraft){
      Object.assign(patch,declarative.params);
      if(patch.currentCustomer&&context?.customerId){patch.customerId=context.customerId;patch.currentCustomer=false;delete params.customerQuery;delete params.gardenId;delete params.customerAddressId;}
    }
    if(patch.startTime&&!patch.endTime)patch.endTime='';
    if(!Object.keys(patch).length)return {reply:'V kolik má zakázka skončit? Doplňte konec, aby šlo zkontrolovat souběh zakázek.',draftId:row.id};
    if(patch.customerQuery){delete params.customerId;delete params.gardenId;delete params.customerAddressId;params.currentCustomer=false;}
    if(patch.person&&!patch.appendPerson){params.assignedTos=[];params.assignedNames=[];}
    if(patch.endTime&&patch.endTime<=(patch.startTime||params.startTime))return {reply:'V kolik má zakázka skončit? Doplňte konec, aby šlo zkontrolovat souběh zakázek.',draftId:row.id};
    const answer=await createJob(env,m,h,{...params,...patch,naturalDraft:true},today,addDays(today,1),{propose:true,preview,context});
    if(answer.confirm||answer.draftId){if(!(await claim()).meta.changes){if(answer.confirm)await cancel(env,m,h,answer.confirm.id,'basic');return {reply:'Rozpracované zadání už není platné. Zadejte nový příkaz.'};}return answer;}
    return {...answer,draftId:row.id};
  }
  if(command.intent!=='unknown'){await claim();return null;}
  const params=JSON.parse(row.payload);
  let next;
  if(row.action==='jobTitle'){
    const title=raw.replace(/^(?:n[aá]zev|jmenuje se|bude se jmenovat)\s*:?\s+/iu,'').replace(/[.!?]+$/,'').trim();
    if(!title||title.length>120||/^(?:ano|jo|ok|dobre|nevim|nechci|mozna)$/.test(foldCzech(title))||flexibleDate(title,today)||/[?;]/.test(raw)||/^(?:co|kdo|kdy|jak|kolik|proc|ukaz|najdi|zobraz)\b/.test(folded))return {reply:'Napište samotný název zakázky, nebo „Zruš“.',draftId:row.id};
    next={...params,title};
  }else if(row.action==='jobDate'){
    const date=flexibleDate(raw.replace(/^(?:na|dne|term[ií]n[: ]*)\s*/iu,'').replace(/[?!]+$/,'').trim(),today);
    if(!date)return {reply:'Napište jeden platný termín, například 15. dubna nebo zítra. Případně napište „Zruš“.',draftId:row.id};
    next={...params,dueDate:date==='tomorrow'?addDays(today,1):date};
  }else if(row.action==='jobCustomer'){
    const number=/^\d{1,2}$/.test(folded)?Number(folded):0;
    const choices=params.choices||[];
    const matches=number?[choices[number-1]].filter(Boolean):choices.filter(c=>foldCzech(c.name)===folded);
    if(matches.length!==1)return {reply:'Vyberte zákazníka číslem nebo přesným jménem: '+choices.map((c,i)=>(i+1)+'. '+c.name).join(', '),draftId:row.id};
    next={...params.job,customerId:matches[0].id,currentCustomer:false,customerQuery:''};
  }else return null;
  if(!(await claim()).meta.changes)return {reply:'Rozpracované zadání už není platné. Zadejte nový příkaz.'};
  return run(env,ctx,m,h,{intent:'jobs.create',params:next},today,{propose:true,preview,context});
}
async function correctDate(env,m,h,command,context,today,preview){
  if(preview||!manager(m)) return {reply:'Termín může upravit pouze správce mimo náhled role.'};
  if(!command.params.dueDate) return {reply:'Upřesněte nový termín. Nic jsem nezměnil.'};
  if(!context?.pendingId) return {reply:'Nemám nepotvrzený přesun zakázky. Zadejte celý příkaz.'};
  await ensureAudit(env);
  const row=await ownEvent(env,context.pendingId,m);
  if(!row||row.kind!=='proposal'||row.expires_at<Date.now()||!['jobs.reschedule','jobs.create'].includes(row.action)) return {reply:'Předchozí termín už není platný. Zadejte celý příkaz.'};
  const old=JSON.parse(row.payload);
  if(row.action==='jobs.create'){
    const dueDate=command.params.dueDate==='tomorrow'?addDays(today,1):command.params.dueDate;
    return assistantReviseCreation(env,m,h,row,{...old.params,dueDate},today,preview);
  }
  const loaded=await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(old.params.jobId));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku už nelze načíst.'};
  const dueDate=command.params.dueDate==='tomorrow'?addDays(today,1):command.params.dueDate;
  const cancelled=await env.DB.prepare("UPDATE assistant_events SET kind='cancelled',summary=? WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal' AND expires_at>=?").bind('Nahrazeno opraveným termínem.',row.id,m.user_id,await companyOf(env,m),Date.now()).run();
  if(!cancelled.meta.changes) return {reply:'Předchozí přesun již není rozpracovaný. Zadejte celý příkaz.'};
  const job=loaded.data.job;
  const summary=`Opravený termín: přesunout zakázku „${job.title}“ na ${dueDate}? Původní návrh byl zrušen. Čas návštěvy zůstane ${job.startTime||'bez času'}.`;
  return {reply:summary,job:{id:job.id,title:job.title},confirm:await propose(env,m,{intent:'jobs.reschedule',params:{jobId:job.id,dueDate}},summary)};
}

function assistantNameParts(value){
 return foldCzech(value).split(' ').filter(Boolean).map(token=>{
  const stem=nameStem(token);
  return new Set([token,stem,
   ...(/^jiri(?:ho|mu)$/.test(token)?['jiri']:[]),
   ...(token.length>=4&&/[bcdfghjklmnpqrstvwxz][auy]$/.test(token)?[token.slice(0,-1)]:[]),
   ...(Object.hasOwn({pavla:'pavel',pavlovi:'pavel',pavlem:'pavel'},token)?[{pavla:'pavel',pavlovi:'pavel',pavlem:'pavel'}[token]]:[]),
   ...(/^[a-z]{3,}(?:eho|emu)$/.test(token)?[token.slice(0,-3)+'y']:[]),
   ...(stem.length>=4&&/[bcdfghjklmnpqrstvwxz]e$/.test(stem)?[stem.slice(0,-1)]:[]),
   ...(/^[a-z]{4,}(?:ovi|emu)$/.test(token)?[token.slice(0,-3)]:[]),
   ...(/^[a-z]{4,}[bcdfghjklmnpqrstvwxz]u$/.test(token)?[token.slice(0,-1)]:[]),
   ...(/e[kl]$/.test(stem)?[stem.replace(/e([kl])$/,'$1')]:[]),
   ...(stem.length>=4&&/[bcdfghjklmnpqrstvwxz][ay]$/.test(stem)?[stem.slice(0,-1)]:[]),
  ]);
 });
}
function assistantGrammaticalNames(query,rows){
 const wanted=assistantNameParts(query);
 if(!wanted.length)return [];
 return rows.filter(row=>{
  const known=assistantNameParts(row.name);
  return wanted.length<=known.length&&wanted.every((aliases,index)=>known.some(tokens=>[...aliases].some(alias=>tokens.has(alias))));
 });
}
function assistantPersonMatches(query,people){
  const exact=people.filter(p=>foldCzech(p.name)===foldCzech(query));if(exact.length)return exact;
  const normal=foldCzech(query).split(' ').map(nameStem).join(' ');
  const direct=matchAssistantNames(normal,people).matches;
  if(direct.length)return direct;
  const contracted=value=>foldCzech(value).replace(/e([kl])$/,'$1');
  const needle=contracted(normal);
  const short=people.filter(p=>foldCzech(p.name).split(' ').some(token=>contracted(token)===needle));
  return short.length?short:assistantGrammaticalNames(query,people);
}
async function assistantReviseCreation(env,m,h,row,params,today,preview){
  const answer=await createJob(env,m,h,params,today,addDays(today,1),{propose:true,preview,context:{}});
  if(!answer.confirm&&!answer.draftId)return answer;
  const cancelled=await env.DB.prepare("UPDATE assistant_events SET kind='cancelled',summary=? WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal' AND expires_at>=?").bind('Nahrazeno novým návrhem.',row.id,m.user_id,row.company_id,Date.now()).run();
  if(!cancelled.meta.changes){if(answer.confirm)await cancel(env,m,h,answer.confirm.id,'basic');return {reply:'Původní návrh už není platný. Zadejte celý příkaz.'};}
  return answer;
}
async function assistantRevisePendingFields(env,m,h,command,context,today,preview){
  if(preview||!manager(m)||!context?.pendingId)return {reply:'Nejdříve připravte návrh zakázky.'};
  await ensureAudit(env);
  const row=await ownEvent(env,context.pendingId,m);
  if(!row||row.kind!=='proposal'||row.expires_at<Date.now()||row.action!=='jobs.create')return {reply:'Nejdříve připravte návrh nové zakázky.'};
  const params=JSON.parse(row.payload).params,patch=command.params;
  if(patch.customerQuery){delete params.customerId;delete params.gardenId;delete params.customerAddressId;params.currentCustomer=false;}
  if(patch.person&&!patch.appendPerson){params.assignedTos=[];params.assignedNames=[];}
  if(patch.startTime&&!patch.endTime)params.endTime='';
  return assistantReviseCreation(env,m,h,row,{...params,...patch,naturalDraft:true},today,preview);
}
async function assistantAddPendingPerson(env,m,h,command,context,today,preview){
  if(preview||!manager(m)||!context?.pendingId)return {reply:'Nejdříve připravte návrh zakázky.'};
  await ensureAudit(env);
  const row=await ownEvent(env,context.pendingId,m);
  if(!row||row.kind!=='proposal'||row.expires_at<Date.now()||row.action!=='jobs.create')return {reply:'Nejdříve připravte návrh nové zakázky.'};
  const params=JSON.parse(row.payload).params;
  return assistantReviseCreation(env,m,h,row,{...params,person:command.params.person},today,preview);
}
function contextOf(value){
  if(!value||typeof value!=='object'||Array.isArray(value)) return null;
  const context = {};
  if(typeof value.jobId==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value.jobId)) context.jobId=value.jobId;
  if(typeof value.draftId==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value.draftId)) context.draftId=value.draftId;
  if(typeof value.pendingId==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value.pendingId)) context.pendingId=value.pendingId;
  if(typeof value.customerId==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value.customerId)) context.customerId=value.customerId;
  if(Number.isInteger(value.page)&&value.page>=0&&value.page<=50) context.page=value.page;
  if(typeof value.lastText==='string'&&value.lastText.trim()) context.lastText=value.lastText.trim().slice(0,500);
  return Object.keys(context).length?context:null;
}

async function cancel(env, m, h, id, mode){
  if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(id)) h.fail(400,'Neplatné potvrzení.');
  await ensureAudit(env);
  const company=await companyOf(env,m),previous=await ownEvent(env,id,m);
  const payload=previous?JSON.parse(previous.payload):null;
  const message=payload?.intent==='import.customers'&&payload.params?.processed
    ?`Zbytek importu je zrušený. Již uložených ${payload.params.saved||0} zákazníků zůstává zachováno.`
    :'Potvrzení je zrušené. Nic jsem neuložil.';
  const result=await env.DB.prepare("UPDATE assistant_events SET kind='cancelled', summary=? WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal'")
    .bind(message,id,m.user_id,company).run();
  if(result.meta.changes)return reply(mode,message);
  const row=await ownEvent(env,id,m);
  if(row?.kind==='committed')return reply(mode,'Tato akce už byla provedena. '+row.summary);
  if(row?.kind==='cancelled')return reply(mode,row.summary);
  h.fail(404,'Potvrzení už není platné. Zadejte příkaz znovu.');
}

async function applyConceptEdit(env, m, h, action, concept){
  if(!concept||typeof concept!=='object'||Array.isArray(concept)||!action?.params) return;
  if(action.intent==='protocol.report') return applyProtocolConceptEdit(action, concept);
  if(action.intent!=='jobs.plan') return;
  if(typeof concept.title==='string'&&concept.title.trim()) action.params.title = concept.title.trim().slice(0,120);
  if(typeof concept.notes==='string') action.params.description = concept.notes.trim().slice(0,2000);
  if(typeof concept.customerName==='string' && concept.customerName.trim() && concept.customerName.trim()!==action.params.customerName){
    const found = await findPlannedCustomer(env, m, h, {customer:concept.customerName.trim(), customerStem:nameStem(concept.customerName)});
    if(found.error) h.fail(400, found.error);
    action.params.customerId = found.customerId;
    action.params.customerName = found.customerName;
    action.params.customerAddressId = found.customerAddressId;
    if(typeof concept.address!=='string' || !concept.address.trim()) action.params.address = found.address;
    if(typeof concept.city!=='string' || !concept.city.trim()) action.params.city = found.city;
  }
  if(typeof concept.address==='string') action.params.address = concept.address.trim().slice(0,500);
  if(typeof concept.city==='string') action.params.city = concept.city.trim().slice(0,120);
  if(Array.isArray(concept.materials)) action.params.materials = concept.materials.slice(0,20).map(item=>({name:String(item?.name||'').slice(0,120), quantity:String(item?.quantity||'').slice(0,20), unit:String(item?.unit||'').slice(0,20), readiness:item?.readiness==='on_hand'?'on_hand':'to_buy'})).filter(item=>item.name);
  if(!Array.isArray(concept.terms)) return;
  const members = await env.DB.prepare("SELECT user_id AS id, name FROM members WHERE EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin'))").bind(m.user_id).all();
  const terms = [];
  const seen = new Set();
  for(const term of concept.terms.slice(0,14)){
    const date = String(term?.date||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||seen.has(date)) h.fail(400,'Každý den konceptu musí mít vlastní platné datum. Nic jsem neuložil.');
    seen.add(date);
    const start = /^\d{2}:\d{2}$/.test(term?.start)?term.start:'07:00';
    const end = /^\d{2}:\d{2}$/.test(term?.end)?term.end:'15:00';
    if(end<=start) h.fail(400,'Konec dne musí být po začátku. Nic jsem neuložil.');
    const names = (Array.isArray(term.people)?term.people:[String(term.people||'')]).flatMap(name=>String(name).split(',')).map(name=>name.trim()).filter(Boolean);
    const matched = matchPeople(names, members.results||[]);
    if(!names.length) h.fail(400,'Doplňte pracovníka ke každému dni. Nic jsem neuložil.');
    if(matched.ambiguous.length||matched.resolved.length!==names.length) h.fail(400,'Pracovníka z konceptu nevidím v týmu. Nic jsem neuložil.');
    terms.push({date, start, end, note:String(term.note||'').slice(0,300), names, people:matched.resolved.map(person=>person.id), status:term.status==='done'?'done':'planned'});
  }
  if(!terms.length) h.fail(400,'Koncept nemá žádný den. Nic jsem neuložil.');
  action.params.terms = terms.sort((a,b)=>a.date.localeCompare(b.date));
}
async function confirm(env, ctx, m, h, id, mode, preview, concept){
  if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(id)) h.fail(400,'Neplatné potvrzení.');
  if(preview) h.fail(403,'V náhledu role nelze ukládat změny. Nejdříve se vraťte ke své roli.',{code:'role_preview_readonly'});
  await ensureAudit(env);
  const company = await companyOf(env, m), now = Date.now();
  const claimed = await env.DB.prepare("UPDATE assistant_events SET kind='committing' WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal' AND expires_at>=?")
    .bind(id, m.user_id, company, now).run();
  const row = await ownEvent(env, id, m);
  if(!row) h.fail(404,'Potvrzení už není platné. Zadejte příkaz znovu.');
  if(!claimed.meta.changes){
    if(row.kind==='committed'){const prior=JSON.parse(row.payload).importResult;return prior?reply(mode,prior.reply,prior):reply(mode,'Tato akce už byla provedena. '+row.summary);}
    if(row.kind==='cancelled') return reply(mode, 'Potvrzení je zrušené. Nic jsem neuložil.');
    if(row.kind==='committing') return reply(mode, 'Toto potvrzení se právě zpracovává. Znovu ho nespouštím.');
    h.fail(409,'Potvrzení vypršelo. Zadejte příkaz znovu.');
  }
  let action, done;
  try{
    action = JSON.parse(row.payload);
    if(concept) await applyConceptEdit(env, m, h, action, concept);
    done = await run(env, ctx, m, h, action, pragueDate(new Date()), {propose:false, preview});
  }catch(error){
    await env.DB.prepare("UPDATE assistant_events SET kind='proposal' WHERE id=? AND actor_id=? AND company_id=? AND kind='committing'").bind(id, m.user_id, company).run();
    throw error;
  }
  // Persist the continuation with its parent receipt: retrying a lost response
  // returns the same next chunk, never a second import with new customer IDs.
  if(done.importProgress){
    await env.DB.prepare("UPDATE assistant_events SET payload=? WHERE id=? AND actor_id=? AND kind='committing'")
      .bind(JSON.stringify({...action,importResult:done}),row.id,m.user_id).run();
    await auditCommit(env,row,done.reply,h);
    return reply(mode,done.reply,done);
  }
  if(done.confirm){
    await auditCommit(env, row, 'Vyžaduje další potvrzení. '+done.reply, h);
    return reply(mode, done.reply, {confirm:done.confirm});
  }
  await auditCommit(env, row, done.reply, h);
  return reply(mode, done.reply, {mutated:done.mutated||null, context:done.context||(done.customer?{customerId:done.customer.id,jobId:null}:done.job?{jobId:done.job.id,customerId:null}:null), concept:done.concept||null,job:done.job||null,customer:done.customer||null,cards:done.cards||[]});
}

async function run(env, ctx, m, h, command, today, options){
  const {intent, params} = command;
  const tomorrow = addDays(today, 1);
  if(String(intent||'').startsWith('inquiries.')){
    const answer = await inquiryCommand(env, m, h, intent, params||{}, options);
    if(answer.proposal && options.propose) return {reply:answer.reply, confirm:await propose(env, m, {intent, params:answer.proposal.params, text:command.text||''}, answer.proposal.summary)};
    return answer;
  }
  if(intent.startsWith('learning.'))return learningCommand(env,m,h,intent,params,today,options);

  if(!options.propose&&intent==='protocol.draft'&&params.jobId) return protocolDraft(env, ctx, m, h, {id:params.jobId, title:params.title, description:params.description||'', dueDate:params.dueDate||''}, options);
  if(intent==='attendance.correction') return assistantCorrection(env,m,h,params,options);
  if(intent==='attendance.check') return assistantAttendanceCheck(env,m,h,today);
  if(intent==='attendance.corrections') return assistantCorrections(env,m,h,today);
  if(intent==='finance.profitUnavailable'||intent==='finance.purchasesUnavailable'){
    if(!manager(m)||options.preview)return {reply:'Tento finanční přehled není ve vaší roli dostupný.'};
    return {reply:intent==='finance.profitUnavailable'?'Skutečnou ziskovost ani náklady zakázky nelze určit: účtování v protokolu není evidence skutečných nákladů a přijatých plateb.':'Přehled nákupů a záloh zatím v asistentovi není dostupný; otevřete Finance. Účtenky vozidel lze zkontrolovat příkazem „Ukaž výdaje vozidel“.',suggestions:['Ukaž finanční přehled','Ukaž výdaje vozidel']};
  }
  if(['finance.cashflow','finance.receivables','finance.unbilled'].includes(intent)){
    if(!manager(m)||options.preview||!on(h.features,'finances'))return {reply:'Tento finanční přehled není ve vaší roli dostupný.'};
    const month=params.month||today.slice(0,7);
    const r=await callJson(()=>handleOfficeFinance(get('/api/office-finance?month='+encodeURIComponent(month),h._headers),env,m,h));
    if(!r.ok)return {reply:blocked(r)||'Finance nelze načíst.'};
    const report=r.data.report;
    if(intent==='finance.receivables'){
      const bills=(r.data.items||[]).filter(b=>b.kind==='bill'&&b.status!=='void'&&b.data.direction==='income'&&b.data.amountMinor>b.data.paidMinor);
      return {reply:'Evidované pohledávky: '+materialMoney(report.receivables)+'\n'+lines(bills,b=>`• ${b.jobTitle||b.data.title||'Faktura'} · ${materialMoney(b.data.amountMinor-b.data.paidMinor)}`,'Žádná neuhrazená vydaná faktura.')+'\nSoučet zahrnuje také očekávané příjmy.'};
    }
    if(intent==='finance.unbilled'){
      const rows=report.reportInvoiceQueue||[],reviews=report.reportInvoiceReview||[];
      return {reply:'Výkazy čekající na fakturaci: '+materialMoney(rows.reduce((n,x)=>n+x.unbilledMinor,0))+'\n'+lines(rows,x=>`• ${x.title} · ${materialMoney(x.unbilledMinor)}`,'Nic k fakturaci v ověřených výkazech.')+(reviews.length?'\nVýkazy k ruční kontrole: '+reviews.length: '')};
    }
    const data=report.monthly?.[month]||{income:0,expense:0};
    return {reply:`Evidované skutečné platby za ${month}:\nPříjmy: ${materialMoney(data.income)}\nVýdaje: ${materialMoney(data.expense)}. Nejde o účetní zisk.`};
  }
  if(intent==='finance.job'||intent==='finance.subscriptions'||intent==='finance.period'||intent==='finance.fleet') return assistantFinance(env,ctx,m,h,intent,params,options);
  if(intent==='jobs.visits') return planVisits(env,m,h,params,options);
  if(intent==='jobs.multidayUnavailable') return {reply:'Nejdříve vytvořte jednu zakázku typu realizace. Poté použijte „Naplánuj návštěvy tuto; 2026-12-14 07:00-16:00 Marek“. Samostatné zakázky jsem nevytvořil.'};
  if(intent==='inquiries.unavailable') return {reply:'Evidence poptávek není v této verzi deníku zapojená. Poptávku jsem nepřevedl ani nevytvořil zakázku.'};
  if(!options.propose&&intent==='jobs.update') return updateJob(env,m,h,params,options);
  if(intent==='customers.update') return updateCustomer(env,m,h,params,options);
  if(intent==='customers.create') return createCustomer(env,m,h,params,options);
  if(!options.propose&&intent==='jobs.create'&&params.dueDate) return createJob(env, m, h, params, today, tomorrow, options);
  if(!options.propose&&intent==='jobs.plan') return planJob(env, m, h, params, today, options);
  if(!options.propose&&intent==='customers.create'&&params.name) return createCustomer(env, m, h, params, options);
  if(!options.propose&&intent==='jobs.reschedule'&&params.jobId) return applyJobChange(env, m, h, params);
  if(!options.propose&&intent==='jobs.assign'&&params.jobId) return applyJobChange(env, m, h, params);
  if(!options.propose&&intent==='jobs.status'&&params.jobId) return applyStatus(env, m, h, params);
  if(!options.propose&&intent==='jobs.depart'&&params.jobId) return applyDeparture(env, m, h, params);
  if(!options.propose&&intent==='jobs.work'&&params.jobId) return applyWork(env, m, h, params);
  if(!options.propose&&intent==='attendance.arrive') return applyPunch(env, m, h, 'arrival', params);
  if(!options.propose&&intent==='attendance.leave') return applyPunch(env, m, h, 'departure', params);
  if(!options.propose&&intent==='materials.add'&&params.jobId) return applyMaterialLines(env, ctx, m, h, params);
  if(!options.propose&&intent==='protocol.note'&&params.jobId) return applyProtocolNote(env, ctx, m, h, params);
  if(!options.propose&&intent==='protocol.report'&&params.jobId&&typeof params.work==='string') return commitProtocolReport(env, ctx, m, h, params);
  if(!options.propose&&intent==='defects.track'&&params.jobId) return commitDefect(env, ctx, m, h, params);
  if(!options.propose&&intent==='jobs.followup'&&params.sourceJobId) return commitFollowUp(env, m, h, params);
  if(!options.propose&&intent==='jobs.complete'&&params.jobId) return commitComplete(env, m, h, params);
  if(!options.propose&&intent==='protocol.photo'&&params.jobId&&params.photoId) return commitPhoto(env, ctx, m, h, params);
  if(!options.propose&&intent==='diary.day'&&params.jobId&&Array.isArray(params.days)) return commitDiary(env, ctx, m, h, params);
  if(!options.propose&&intent==='dictionary.add'&&params.phrase) return commitDictionary(env, m, params);
  if(intent==='dictionary.list') return listDictionary(env);
  if(intent==='assistant.clarify'||intent==='assistant.explain'||intent==='assistant.refuse'||intent==='assistant.batch'||intent==='materials.plan'){
    return {reply:params.reply||'Potřebuji upřesnit. Nic jsem nezměnil.'};
  }
  if(intent==='jobs.next') return nextWork(env, m, h, params, today, options);
  if(intent==='navigation.address') return navigationAddress(env, m, h, params, today, options);
  if(intent==='materials.stock') return assistantStock(env,m,h,params.query||'',options.preview,params.vehicle);
  if(intent==='obligations.list') return assistantObligations(env,m,h,params.mode||'personal',options.preview);
  if(!options.propose&&intent==='import.customers') return applyCustomerImport(env, m, h, params);
  if(!options.propose&&intent==='import.materials') return applyMaterialImport(env, m, h, params);
  if(intent==='unknown') return {reply:'Tomuhle příkazu nerozumím. Můžete zkusit některou z dostupných akcí.', suggestions:assistantSuggestions()};
  if(intent==='more'){
    const last=options.context?.lastText;
    let base=typeof last==='string'?(assistantLanguageRead(last,today,null)||parseAssistantCommand(last,today)):null;
    if(base?.intent==='unknown'&&!options.preview){const learned=await lookupAlias(env,m,base.text);if(learned)base=parseAssistantCommand(learned,today);}
    if(!base||!LIST_INTENTS.has(base.intent)) return {reply:'Není nad čím pokračovat. Zadejte nejdřív příkaz, například „Co máme dnes za práci?".', suggestions:assistantSuggestions()};
    return run(env, ctx, m, h, base, today, {...options, context:{...(options.context||{}), page:pageOf(options)}});
  }
  if(intent==='clarify') return {reply:({jobTitle:'Jak se má zakázka jmenovat? Doplňte název a případně zákazníka a datum. Nic jsem nezměnil.',jobDate:'Upřesněte jeden platný termín zakázky. Pokud potřebujete zadat čas nebo více návštěv, použijte plánování návštěv. Nic jsem nezměnil.',jobAmbiguous:'Rozumím, že jde o založení zakázky, ale zadání není jednoznačné. Zadejte jeden název, jeden termín a případně zákazníka. Nic jsem nezměnil.'}[params.reason]||'Příkaz není jednoznačný nebo obsahuje více akcí. Zadejte prosím jednu konkrétní akci. Nic jsem nezměnil.')};
  if(intent==='context.reset')return {reply:'Kontext rozhovoru byl vymazán.',context:{jobId:null,customerId:null}};
  if(intent==='help') return {reply:'Umím zakázky, docházku, hodiny na zakázce z evidence, zákazníky, materiál, poptávky a přípravu servisního protokolu. Zákazníka, zakázku i převod poptávky přidám jen tehdy, když to smí vaše role, a zápis nejdřív potvrdíte. Mazání nechávám na stávajících obrazovkách.', suggestions:assistantSuggestions()};

  if(intent==='refused.destructive') return {reply:'Smazání nebo zrušení tady nespouštím, aby se nic omylem neztratilo. Použijte stávající obrazovku záznamu.'};

  if(intent.startsWith('jobs.')||intent.startsWith('protocol.')){
    if(!on(h.features,'jobs')) return {reply:'Zakázky jsou v nastavení firmy vypnuté.'};
  }
  if(intent.startsWith('attendance.')&&!on(h.features,'attendance')) return {reply:'Docházka je v nastavení firmy vypnutá.'};
  if(intent.startsWith('customers.')&&!on(h.features,'customers')) return {reply:'Zákazníci jsou v nastavení firmy vypnutí.'};
  if(intent.startsWith('materials.')&&!on(h.features,'materials')) return {reply:'Materiál je v nastavení firmy vypnutý.'};
  if(intent==='jobs.selection'||intent==='customers.waitingService'||intent==='jobs.plannedServices'){
    const mapped = intent==='customers.waitingService'?{matched:true, ask:false, kind:'service', phase:'open'}
      : intent==='jobs.plannedServices'?{matched:true, ask:false, kind:'service', phase:'scheduled'}
      : params;
    return jobSelection(env, m, h, mapped);
  }

  if(intent==='jobs.today'||intent==='jobs.tomorrow'){
    const day = intent==='jobs.today'?today:tomorrow;
    const result = await jobsGet(env,m,h,`/api/jobs?state=all&order=schedule&includeVisits=1&month=${day.slice(0,7)}&day=${day}`);
    const error = blocked(result,'Zakázky se nepodařilo načíst.');
    if(error) return {reply:error};
    const label = intent==='jobs.today'?'Dnes':'Zítra';
    const jobs = result.data.jobs||[];
    const offset=pageOf(options)*8;return {...listAnswer(`${label} (${day}):\n`+lines(jobs,jobLine,'Žádná návštěva v tento den není.',offset),jobs,offset),cards:jobCards(jobs.slice(offset,offset+8))};
  }
  if(intent==='jobs.upcoming'||intent==='jobs.plannedServices'||intent==='jobs.week'||intent==='jobs.nextWeek'){
    const type = intent==='jobs.plannedServices'?'&type=service':'';
    const range = weekRange(intent==='jobs.nextWeek'?addDays(today,7):today);
    const span = ['jobs.week','jobs.nextWeek'].includes(intent)?`&from=${range.start}&to=${range.end}`:`&after=${today}`;
    const result = await jobsGet(env,m,h,`/api/jobs?state=active&order=schedule${['jobs.week','jobs.nextWeek'].includes(intent)?span:'&after='+today}${type}`);
    const error = blocked(result);
    if(error) return {reply:error};
    const title = intent==='jobs.plannedServices'?'Plánované servisy':['jobs.week','jobs.nextWeek'].includes(intent)?`${intent==='jobs.nextWeek'?'Příští týden':'Tento týden'} (${range.start} až ${range.end})`:'Nadcházející zakázky';
    return {reply:`${title}:\n`+lines(result.data.jobs||[], jobLine, 'Nic dalšího v plánu není.'), cards:jobCards(result.data.jobs)};
  }
  if(intent==='jobs.incomplete'){
    const result = await jobsGet(env,m,h,'/api/jobs?state=incomplete&order=schedule');
    const error = blocked(result);
    if(error) return {reply:error};
    return {reply:'Nedokončené zakázky:\n'+lines(result.data.jobs||[], jobLine, 'Nedokončená zakázka tu není.'), cards:jobCards(result.data.jobs)};
  }
  if(intent==='jobs.realizationHours') return realizationHours(env, m, h);
  if(intent==='jobs.crew') return crewOnRealization(env, m, h, today);
  if(intent==='defects.track') return proposeDefect(env, ctx, m, h, params, options);
  if(intent==='jobs.followup') return proposeFollowUp(env, m, h, params, today, options);
  if(intent==='jobs.complete') return proposeComplete(env, ctx, m, h, params, options);
  if(intent==='protocol.photo') return proposePhoto(env, ctx, m, h, params, options);
  if(intent==='diary.day') return proposeDiary(env, m, h, params, options);
  if(intent==='dictionary.add') return proposeDictionary(env, m, params, options);
  if(intent==='jobs.reschedule'||intent==='jobs.assign'||intent==='jobs.depart'||intent==='jobs.status') return prepareJobCommand(env, m, h, intent, params, today, tomorrow, options);
  if(intent==='jobs.work') return prepareWork(env, m, h, params, today, options);
  if(intent==='jobs.unplanned') return unplannedJobs(env, m, h, params, today);
  if(intent==='jobs.personDay') return personDay(env, m, h, params, today);
  if(intent==='attendance.active'||intent==='attendance.arrive'||intent==='attendance.leave') return attendanceCommand(env, m, h, intent, params, today, options);
  if(intent==='jobs.search'||intent==='jobs.history'||intent==='jobs.hours'||intent==='jobs.materials'||intent==='protocol.draft'){
    return jobIntent(env, ctx, m, h, intent, params, today, tomorrow, options);
  }
  if(intent==='jobs.update') return updateJob(env,m,h,params,options);
  if(intent==='jobs.create') return createJob(env, m, h, params, today, tomorrow, options);
  if(intent==='jobs.plan') return planJob(env, m, h, params, today, options);
  if(intent==='customers.create') return createCustomer(env, m, h, params, options);
  if(intent==='attendance.hours'||intent==='attendance.report') return attendanceIntent(env, m, h, intent, params, today);
  if(intent==='customers.contact' && !params.query && options.context?.customerName) params.query = String(options.context.customerName).slice(0,160);
  if(intent==='customers.search'||intent==='customers.contact'||intent==='customers.history'||intent==='customers.tariffs') return customerIntent(env, m, h, intent, params, options);
  if(intent==='materials.quote'){
    const catalog=await assistantModernCatalog(env,m,h);
    if(catalog.error)return {reply:catalog.error};
    const plan=planMaterialLines(params.lines,catalog.items);
    if(plan.error)return {reply:plan.error};
    const totals=materialTotals(plan.lines).map(row=>materialMoney(row.amount,row.currency)).join(', ');
    return {reply:'Katalogová cena: '+totals+'.\n'+plan.lines.map(materialSummary).join('\n')+'\nNic jsem neuložil.'};
  }
  if(intent==='materials.search') return materialSearch(env, m, h, params.query||'', options);
  if(intent==='materials.add'||intent==='materials.price'||intent==='materials.readiness'||intent==='materials.shopping') return materialCommand(env, ctx, m, h, intent, params, today, tomorrow, options);
  if(intent==='protocol.report') return protocolReport(env, ctx, m, h, params, options);
  if(intent==='protocol.check'||intent==='protocol.note') return protocolCommand(env, ctx, m, h, intent, params, options);
  return {reply:'Tomuhle příkazu nerozumím.', suggestions:assistantSuggestions()};
}

async function jobSelection(env, m, h, params){
  if(!on(h.features,'jobs')) return {reply:'Zakázky jsou v nastavení firmy vypnuté.'};
  const kinds = await readJobKinds(env);
  if(!params || params.ask){
    const choices = (params?.choices?.length?params.choices:kinds.map(kind=>kind.label)).slice(0,8);
    const reason = params?.reason==='irrigation'
      ? 'Samotné slovo závlaha neurčuje druh práce. Může jít o realizaci, servis i zazimování.'
      : 'V příkazu není jednoznačný druh práce.';
    return {reply:reason+' Upřesněte ho. Nic jsem nehledal v poznámkách jiných zakázek.', suggestions:choices.map(label=>'Kdo čeká na '+label+'?'), cards:[]};
  }
  const kind = kinds.find(item=>item.id===params.kind);
  if(!kind) return {reply:'Tento druh práce v číselníku zakázek není. Nic jsem nedohledával podle poznámek.'};
  const phase = params.phase||'open';
  const result = await jobsGet(env,m,h,`/api/jobs?phase=${encodeURIComponent(phase)}&type=${encodeURIComponent(kind.id)}&order=schedule&state=all`);
  const error = blocked(result,'Zakázky se nepodařilo načíst.');
  if(error) return {reply:error};
  const jobs = result.data.jobs||[];
  const selection = result.data.selection||{total:jobs.length, customers:0, counts:{waiting:0,scheduled:0,active:0,done:0}};
  const meta = {...selection, total:selection.total, kindLabel:kind.label, phase, kinds};
  return {reply:formatSelectionReply(jobs, meta), cards:selectionCards(jobs, kinds), suggestions:[]};
}
async function findJobs(env, m, h, query){
  const q = query?`&q=${encodeURIComponent(query.slice(0,100))}`:'';
  const result = await jobsGet(env,m,h,`/api/jobs?state=all${q}`);
  const error = blocked(result);
  if(error) return {error};
  return {jobs:result.data.jobs||[], more:!!result.data.nextCursor};
}

function jobBody(job, patch){
  const assignedTo = patch.assignedTo??job.assignedTo??'';
  const body = {
    version:job.version, title:patch.title??job.title, jobType:job.jobType||'service', customerId:job.customerId??null, customerAddressId:job.customerAddressId??null,
    customerName:job.customerName||'', city:job.city||'', description:(patch.description??job.description)||'', address:job.address||'', gardenId:job.gardenId??null,
    assignedTo, assignedTos:patch.assignedTos??job.assignedTos??(assignedTo?[assignedTo]:[]), dueDate:(patch.dueDate??job.dueDate)||'', startTime:job.startTime||'', endTime:job.endTime||'',
    status:patch.status||job.status, incompleteReason:(patch.incompleteReason??job.incompleteReason)||''
  };
  if(job.discipline) body.discipline = job.discipline;
  if(job.plannedStart){body.plannedStart=job.plannedStart; body.estimatedMinutes=job.estimatedMinutes; body.arrivalWindowStart=job.arrivalWindowStart||''; body.arrivalWindowEnd=job.arrivalWindowEnd||''; body.legacyTimeMeaning=job.legacyTimeMeaning||'unknown';}
  if(patch.allowOverlaps){body.allowOverlaps=true; body.previewRevision=patch.previewRevision;}
  return body;
}
function arrivalPlan(now=new Date()){
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(part=>[part.type,part.value]));
  let hour = Number(parts.hour)+1, day = `${parts.year}-${parts.month}-${parts.day}`;
  if(hour>23){hour=8; day=addDays(day,1);}
  return {arrivalDate:day, arrivalTime:`${String(hour).padStart(2,'0')}:${parts.minute}`};
}
async function prepareJobCommand(env, m, h, intent, params, today, tomorrow, options){
  if((intent==='jobs.reschedule'||intent==='jobs.assign')&&!manager(m)) return {reply:'Termín a přiřazení mění vlastník nebo správce.'};
  if(intent==='jobs.status'&&!params.status) return {reply:'Řekněte, jaký stav mám nastavit: plánovaná, probíhá, hotová nebo nedokončená.'};
  if(intent==='jobs.reschedule'&&!params.dueDate) return {reply:'Řekněte den, třeba pátek nebo zítra. Termín jsem nezměnil.'};
  if(intent==='jobs.reschedule'&&params.current&&!params.query&&!options.context?.jobId) return {reply:'Kterou zakázku mám přesunout? Řekněte jméno zákazníka. Termín jsem nezměnil.'};
  if(intent==='jobs.depart'&&params.next){
    const loaded = await assignedWindow(env, m, h, today);
    if(loaded.error) return {reply:loaded.error};
    const picked = pickNextWork(loaded.jobs, today, options.context?.jobId||'');
    if(picked.choices) return {reply:'Na stejný termín vidím víc zakázek a nehádám, ke které vyjet. Vyberte jednu. Cestu jsem nezahájil.\n'+picked.choices.map(occurrenceLine).join('\n'), cards:jobCards(picked.choices.map(row=>row.job))};
    if(!picked.next) return {reply:'Další přiřazenou práci v rozvrhu nevidím. Odjezd jsem nezapsal.'};
    const nextJob = picked.next.job;
    const plan = arrivalPlan();
    const summary = `Vyjet na další práci „${nextJob.title}“ a označit ji jako na cestě, příjezd ${plan.arrivalDate} v ${plan.arrivalTime}? Stav se změní jen když jste k zakázce přiřazený.`;
    if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{jobId:nextJob.id, version:nextJob.version, ...plan}}, summary)};
    return applyDeparture(env, m, h, {jobId:nextJob.id, ...plan});
  }
  const dueDate = params.dueDate==='tomorrow'?tomorrow:params.dueDate;
  if(!params.query&&!options.context?.jobId) return {reply:'Upřesněte název zakázky. Nic jsem nezměnil.'};
  let found;
  if(params.current&&!params.query&&options.context?.jobId) found = {jobs:[]};
  else found = await findJobs(env, m, h, params.query||'');
  if(found.error) return {reply:found.error};
  let job;
  if(params.current&&options.context?.jobId){
    const loaded = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(options.context.jobId));
    if(!loaded.ok) return {reply:blocked(loaded)||'Otevřenou zakázku se nepodařilo načíst.'};
    job = loaded.data.job;
  }else{
    const picked = oneJob(found.jobs, params.query);
    if(picked.error) return {reply:picked.error};
    if(picked.choices) return {reply:'Našel jsem víc zakázek. Upřesněte název:\n'+lines(picked.choices, jobLine, '')};
    job = picked.job;
  }
  if(intent==='jobs.assign'){
    const people = await attendanceGet(env, m, h, `/api/attendance?month=${today.slice(0,7)}`+(manager(m)?'&userId=all':''));
    if(!people.ok) return {reply:blocked(people)||'Kolegy se nepodařilo načíst.'};
    const selected=[];
    for(const name of params.persons||[params.person]){
      const hits=assistantPersonMatches(name,people.data.employees||[]),{suggestions}=matchAssistantNames(name,people.data.employees||[]);
      if(!hits.length&&suggestions.length) return {reply:'Myslíte '+suggestions.map(person=>person.name).slice(0,8).join(', ')+'? Zadejte přesné jméno. Nic jsem nezměnil.'};
      if(hits.length!==1) return {reply:hits.length?'Vyhovuje víc lidí: '+hits.map(person=>person.name).join(', ')+'.':`Pracovníka „${name||''}“ v týmu nevidím. Nic jsem nezměnil.`};
      if(!selected.some(p=>p.id===hits[0].id)) selected.push(hits[0]);
    }
    const summary = `Přiřadit ${selected.map(p=>p.name).join(', ')} k zakázce „${job.title}“? Dosavadní přiřazení se nahradí tímto seznamem.`;
    if(options.propose) return {reply:summary,job:{id:job.id,title:job.title},confirm:await propose(env,m,{intent,params:{jobId:job.id,version:job.version,assignedTo:selected[0].id,assignedTos:selected.map(p=>p.id)}},summary)};
  }
  if(intent==='jobs.reschedule'){
    const summary = `Přesunout zakázku „${job.title}“ z ${job.dueDate||'bez termínu'} na ${dueDate}? Čas návštěvy zůstane ${job.startTime||'bez času'}.`;
    if(options.propose) return {reply:summary, job:{id:job.id, title:job.title}, confirm:await propose(env, m, {intent, params:{jobId:job.id, version:job.version, dueDate}}, summary)};
  }
  if(intent==='jobs.status'){
    const summary = `Změnit stav zakázky „${job.title}“ na ${STATUS[params.status]||params.status}?`;
    if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{jobId:job.id, status:params.status, version:job.version}}, summary)};
  }
  if(intent==='jobs.depart'){
    const plan = arrivalPlan();
    const summary = `Označit „${job.title}“ jako na cestě a příjezd ${plan.arrivalDate} v ${plan.arrivalTime}? Stav se změní jen když jste k zakázce přiřazený.`;
    if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{jobId:job.id, version:job.version, ...plan}}, summary)};
  }
  return applyStored(env, m, h, intent, {...params, jobId:job.id, dueDate});
}
async function applyStored(env, m, h, intent, params){
  if(intent==='jobs.reschedule'||intent==='jobs.assign') return applyJobChange(env, m, h, params);
  if(intent==='jobs.status') return applyStatus(env, m, h, params);
  return applyDeparture(env, m, h, params);
}
async function planVisits(env,m,h,params,options){
  if(!manager(m)||options.preview||!on(h.features,'jobs')) return {reply:'Návštěvy plánuje správce mimo náhled role.'};
  let id=params.jobId||(params.current?options.context?.jobId:'');
  if(!id&&params.query){
    const found=await findJobs(env,m,h,params.query);
    if(found.error)return {reply:found.error};
    const picked=oneJob(found.jobs,params.query);
    if(!picked.job)return {reply:picked.error||'Upřesněte zakázku.'};
    id=picked.job.id;
  }
  if(!id)return {reply:'Nejdříve vyhledejte realizaci.'};
  const loaded=await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(id));
  if(!loaded.ok)return {reply:blocked(loaded)||'Zakázka není dostupná.'};
  const job=loaded.data.job;
  if(job.jobType!=='installation')return {reply:'Plán návštěv je určen pro realizace.'};
  if(!options.propose){
    const result=await callJson(()=>handleJobs(write('/api/jobs/'+id+'/visits','PUT',{version:params.version,visits:params.visits},h._headers),env,m,h));
    if(!result.ok)return {reply:result.data.error||'Návštěvy se nepodařilo uložit.'};
    return {reply:'Plán návštěv byl uložen.',mutated:'jobs',job:{id,title:job.title}};
  }
  const team=await jobsGet(env,m,h,'/api/jobs/people');
  if(!team.ok)return {reply:blocked(team)||'Pracovníky nelze načíst.'};
  const visits=[];
  for(const row of params.visits){
    const {matches}=matchAssistantNames(row.person,team.data.people||[]);
    if(matches.length!==1||!job.assignedTos.includes(matches[0].id))return {reply:'Pracovníka „'+row.person+'“ nelze jednoznačně vybrat mezi přiřazenými pracovníky.'};
    visits.push({date:row.date,start:row.start,end:row.end,userId:matches[0].id});
  }
  const summary='Nahradit plán návštěv realizace „'+job.title+'“?\n'+params.visits.map(v=>[v.date,v.start+'–'+v.end,v.person].join(' · ')).join('\n')+'\nZakázka a evidence zůstávají společné.';
  return {reply:summary,job:{id,title:job.title},confirm:await propose(env,m,{intent:'jobs.visits',params:{jobId:id,version:job.version,visits}},summary)};
}
async function updateJob(env,m,h,params,options){
  if(!manager(m)||options.preview||!on(h.features,'jobs')) return {reply:'Zakázku může upravit správce mimo náhled role.'};
  let id=params.jobId||(params.current?options.context?.jobId:'');
  if(!id&&!params.current&&params.query){
    const found=await findJobs(env,m,h,params.query);
    if(found.error) return {reply:found.error};
    const picked=oneJob(found.jobs,params.query);
    if(picked.error||picked.choices) return {reply:picked.error||'Našel jsem více zakázek. Upřesněte název.'};
    id=picked.job.id;
  }
  if(!id) return {reply:'Nejdříve vyhledejte konkrétní zakázku.'};
  const loaded=await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(id));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku nelze načíst.'};
  const job=loaded.data.job;
  if(!options.propose&&job.version!==params.version) return {reply:'Zakázku mezitím někdo změnil. Zadejte úpravu znovu.'};
  const patch=params.patch||{};
  if(patch.title&&patch.title.length>120||patch.description&&patch.description.length>4000) return {reply:'Název nebo popis je příliš dlouhý. Nic jsem nezměnil.'};
  const changes=[];
  if(patch.title&&patch.title!==job.title) changes.push('název: '+job.title+' → '+patch.title);
  if(patch.description&&patch.description!==job.description) changes.push('popis: '+patch.description);
  if(!changes.length) return {reply:'Zakázka už má tyto údaje.',job:{id,title:job.title}};
  const summary=`Upravit zakázku „${job.title}“: ${changes.join('; ')}? Ostatní údaje zůstanou beze změny.`;
  if(options.propose) return {reply:summary,job:{id,title:job.title},confirm:await propose(env,m,{intent:'jobs.update',params:{jobId:id,version:job.version,patch}},summary)};
  const result=await callJson(()=>handleJobs(write('/api/jobs/'+id,'PUT',jobBody(job,patch),h._headers),env,m,h));
  if(!result.ok) return {reply:result.data.error||'Zakázku se nepodařilo upravit.'};
  return {reply:`Zakázka „${result.data.job?.title||job.title}“ byla upravena.`,mutated:'jobs',job:{id,title:result.data.job?.title||job.title}};
}
async function applyJobChange(env, m, h, params){
  if(!manager(m)) return {reply:'Termín a přiřazení mění vlastník nebo správce.'};
  const loaded = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(params.jobId));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku se nepodařilo načíst.'};
  const job = loaded.data.job;
  if(params.version!=null&&params.version!==job.version) return {reply:'Zakázka se mezitím změnila. Zadejte plán znovu.'};
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+encodeURIComponent(job.id),'PUT', jobBody(job, params), h._headers), env, m, h));
  if(!result.ok&&result.data.code==='job_schedule_warning'){
    const summary = `V plánu je kolize. Uložit „${job.title}“ přesto? ${result.data.error||''}`;
    const confirm = await propose(env, m, {intent:params.assignedTo?'jobs.assign':'jobs.reschedule', params:{...params, allowOverlaps:true, previewRevision:result.data.preview?.revision}}, summary);
    return {reply:summary, confirm};
  }
  if(!result.ok) return {reply:result.data.error||'Zakázku se nepodařilo změnit.'};
  return {reply:`Zakázka „${result.data.job?.title||job.title}“ je uložená${params.dueDate?' na '+params.dueDate:''}.`, mutated:'jobs'};
}
async function applyStatus(env, m, h, params){
  const loaded = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(params.jobId));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku se nepodařilo načíst.'};
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/status','PATCH',{version:loaded.data.job.version, status:params.status, incompleteReason:params.status==='incomplete'?'Označeno asistentem po potvrzení.':''}, h._headers), env, m, h));
  if(!result.ok) return {reply:result.data.error||'Stav se nepodařilo změnit.'};
  return {reply:`Zakázka „${result.data.job?.title||''}“ je teď ${STATUS[result.data.job?.status]||params.status}.`, mutated:'jobs'};
}
async function applyDeparture(env, m, h, params){
  const loaded = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(params.jobId));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku se nepodařilo načíst.'};
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/departure','POST',{version:loaded.data.job.version, arrivalDate:params.arrivalDate, arrivalTime:params.arrivalTime}, h._headers), env, m, h));
  if(!result.ok) return {reply:result.data.error||'Odjezd se nepodařilo zapsat.'};
  return {reply:`U zakázky „${result.data.job?.title||''}“ je stav na cestě, příjezd ${params.arrivalDate} v ${params.arrivalTime}.`, mutated:'jobs'};
}
async function readJobTime(env, m, h, jobId){
  const result = await callJson(()=>handleJobTime(get('/api/jobs/'+encodeURIComponent(jobId)+'/time', h._headers), env, m, h));
  if(!result.ok) return {error:blocked(result)||result.data?.error||'Pracovní dobu se nepodařilo načíst. Nic jsem nezapsal.'};
  return {data:result.data, jobTime:handleJobTime};
}
async function spokenJob(env, m, h, params, options){
  if(params.query){
    const found = await findJobs(env, m, h, params.query);
    if(found.error) return {error:found.error};
    return oneJob(found.jobs, params.query);
  }
  const id = options.context?.jobId||'';
  if(!id) return {error:params.action==='stop'
    ?'Na které zakázce mám ukončit práci? Otevřete ji, nebo řekněte u koho. Docházku ani zakázku jsem nezavřel.'
    :'Na které zakázce mám práci zahájit? Otevřete ji, nebo řekněte u koho. Nic jsem nezapsal.'};
  const loaded = await jobsGet(env, m, h, '/api/jobs/'+encodeURIComponent(id));
  if(!loaded.ok) return {error:blocked(loaded)||'Otevřenou zakázku se nepodařilo načíst. Nic jsem nezapsal.'};
  return {job:loaded.data.job};
}
async function prepareWork(env, m, h, params, today, options){
  if(!on(h.features,'attendance')) return {reply:'Pracovní interval potřebuje zapnutou docházku. Nic jsem nezapsal.'};
  if(options.preview) return {reply:'V náhledu role práci nezapisuji.'};
  const picked = await spokenJob(env, m, h, params, options);
  if(picked.error) return {reply:picked.error};
  if(picked.choices) return {reply:'Našel jsem víc zakázek. Upřesněte název. Interval jsem nezapsal.\n'+lines(picked.choices, jobLine, '')};
  const job = picked.job;
  const time = await readJobTime(env, m, h, job.id);
  if(time.error) return {reply:time.error};
  const mine = time.data.job?.myTime;
  if(!mine) return {reply:'Váš pracovní interval nevidím. Nic jsem nezapsal.'};
  const active = mine.active||null;
  const same = active && active.jobId===job.id;
  if(params.action==='stop'){
    if(!same) return {reply:active?`Na „${job.title}“ nemáte otevřený interval. Práce běží jinde. Docházku ani zakázku jsem nezavřel.`:`Na „${job.title}“ nemáte otevřený interval. Docházku ani zakázku jsem nezavřel.`};
    const summary = `Ukončit jen vaši práci na „${job.title}“? Docházka zůstane otevřená a zakázka se neoznačí jako hotová.`;
    if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent:'jobs.work', params:{jobId:job.id, action:'stop'}}, summary)};
    return applyWork(env, m, h, {jobId:job.id, action:'stop'});
  }
  if(same && active.kind==='work') return {reply:`Na „${job.title}“ už práci máte otevřenou. Nový interval jsem nezaložil.`};
  let arrival = '';
  const people = await attendanceGet(env, m, h, `/api/attendance?month=${today.slice(0,7)}`);
  if(people.ok && !people.data.activeShift) arrival = ' Docházka není otevřená, takže se s intervalem zapíše i příchod.';
  const summary = (active && !same
    ? `Ukončit váš interval jinde a zahájit práci na „${job.title}“?`
    : `Zahájit vaši práci na „${job.title}“?`)
    + ' Odchod z docházky nezapíšu a zakázku neoznačím jako hotovou.'+arrival;
  if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent:'jobs.work', params:{jobId:job.id, action:'start'}}, summary)};
  return applyWork(env, m, h, {jobId:job.id, action:'start'});
}
async function applyWork(env, m, h, params){
  const loaded = await jobsGet(env, m, h, '/api/jobs/'+encodeURIComponent(params.jobId));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku se nepodařilo načíst. Interval jsem nezapsal.'};
  const time = await readJobTime(env, m, h, params.jobId);
  if(time.error) return {reply:time.error};
  const mine = time.data.job?.myTime;
  if(!mine) return {reply:'Váš pracovní interval nevidím. Nic jsem nezapsal.'};
  const action = params.action==='stop'?'stop':'work';
  if(action==='stop' && mine.active?.jobId!==params.jobId) return {reply:'Otevřený interval na téhle zakázce už nevidím. Docházku ani zakázku jsem nezavřel.'};
  const body = {operationId:crypto.randomUUID(), action, at:Date.now(), workers:[{userId:m.user_id, version:mine.version}], ...(action==='work'?{allowSwitch:true}:{})};
  const result = await callJson(()=>time.jobTime(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/time/actions','POST', body, h._headers), env, m, h));
  if(!result.ok) return {reply:result.data?.error||'Interval se nepodařilo zapsat. Docházku ani celou zakázku jsem kvůli tomu nezavřel.'};
  const title = result.data.job?.title || loaded.data.job?.title || '';
  if(action==='stop') return {reply:`Ukončil jsem jen váš interval na „${title}“. Docházka běží dál a zakázka není hotová.`, mutated:'jobs'};
  return {reply:`Zahájil jsem vaši práci na „${title}“. Odchod z docházky jsem nezapsal a zakázku jsem neoznačil jako hotovou.`, mutated:'jobs'};
}
function datedVisit(job){
  if(job?.dueDate) return true;
  return (job?.schedule?.dates||[]).some(date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date||''))) || (job?.terms||[]).some(term=>/^\d{4}-\d{2}-\d{2}$/.test(String(term?.date||'')));
}
async function unplannedJobs(env, m, h, params, today){
  const kinds=await readJobKinds(env),kind=params.type?kinds.find(item=>item.id===params.type):null;
  if(params.type&&!kind)return {reply:'Tento druh práce v číselníku zakázek není.'};
  const result=await jobsGet(env,m,h,'/api/jobs?phase=waiting&order=schedule'+(kind?'&type='+encodeURIComponent(kind.id):''));
  const error=blocked(result,'Zakázky bez termínu se nepodařilo načíst.');
  if(error)return {reply:error};
  const jobs=result.data.jobs||[],selection=result.data.selection||{total:jobs.length,customers:0,counts:{waiting:jobs.length}};
  return {reply:formatSelectionReply(jobs,{...selection,phase:'waiting',kindLabel:kind?.label||'zakázky',kinds}),cards:selectionCards(jobs,kinds)};
}
// Czech names used as read filters. Full exact name first, then only
// inflected equivalents. Ambiguous names must still be disambiguated.
function assistantReadPerson(query,people){
 const direct=assistantPersonMatches(query,people);
 if(direct.length)return direct;
 const key=value=>nameStem(value).replace(/e([kl])$/,'$1').replace(/([a-z]{3,})[ay]$/,'$1');
 const needle=foldCzech(query).split(' ').map(key);
 return people.filter(person=>{
  const candidate=foldCzech(person.name).split(' ').map(key);
  return needle.length===candidate.length&&needle.every((part,index)=>part===candidate[index]);
 });
}
async function personDay(env, m, h, params, today){
  const when = params.when==='tomorrow'?addDays(today,1):today;
  const person = String(params.person||'').trim();
  if(!person) return {reply:'Řekněte jméno. Den jsem si nevymyslel.'};
  let assignee = '', who = person;
  if(manager(m)){
    const people = await attendanceGet(env, m, h, `/api/attendance?month=${when.slice(0,7)}&userId=all`);
    if(!people.ok) return {reply:blocked(people)||'Tým se nepodařilo načíst. Den jsem nevypsal.'};
    const hits = assistantReadPerson(person,people.data.employees||[]);
    if(!hits.length) return {reply:`Pracovníka „${person}“ v týmu nevidím. Den jsem si nevymyslel.`};
    if(hits.length>1) return {reply:'Vyhovuje víc lidí: '+hits.map(item=>item.name).join(', ')+'. Upřesněte jméno.'};
    assignee = hits[0].id;
    who = hits[0].name;
  }else if(assistantPersonMatches(person,[{name:m.name}]).length){
    assignee = m.user_id;
    who = m.name;
  }else return {reply:'Den kolegy vidí správce. Vám ukážu jen vlastní zakázky, když řeknete své jméno. Nic jsem si nevymyslel.'};
  const result = await jobsGet(env, m, h, `/api/jobs?state=all&order=schedule&month=${when.slice(0,7)}&day=${when}&assignee=${encodeURIComponent(assignee)}`);
  const error = blocked(result, 'Zakázky se nepodařilo načíst.');
  if(error) return {reply:error};
  const jobs = result.data.jobs||[];
  const label = params.when==='tomorrow'?'Zítra':'Dnes';
  return {reply:jobs.length?`${label} má ${who}:\n`+lines(jobs, jobLine, ''):`${label} pro ${who} žádnou zakázku nevidím.`, cards:jobCards(jobs)};
}
async function attendanceCommand(env, m, h, intent, params, today, options){
  if(!on(h.features,'attendance')) return {reply:'Docházka je v nastavení firmy vypnutá.'};
  const month = today.slice(0,7);
  const people = await attendanceGet(env, m, h, `/api/attendance?month=${month}`+(manager(m)&&intent==='attendance.active'?'&userId=all':''));
  if(!people.ok) return {reply:blocked(people)||'Docházku se nepodařilo načíst.'};
  if(intent==='attendance.active'){
    const open = (people.data.shifts||[]).filter(shift=>shift.endAt==null&&shift.suspendedAt==null);
    return {reply:open.length?('Otevřená docházka:\n'+open.map(shift=>`• ${shift.userName}`).join('\n')):'Nikdo nemá otevřenou docházku.'};
  }
  if(options.preview) return {reply:'V náhledu role docházku nezapisuji.'};
  if(intent==='attendance.arrive'){
    if(people.data.activeShift) return {reply:'Příchod už máte zaznamenaný. Nejdříve zapište odchod.'};
    const summary = 'Zapsat váš příchod teď? Poloha se neukládá, GPS stav bude nedostupný.';
    if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{}}, summary)};
  }
  if(intent==='attendance.leave'){
    const shift = people.data.activeShift;
    if(!shift) return {reply:'Nemáte otevřenou docházku, odchod není kam zapsat.'};
    const summary = 'Zapsat váš odchod teď?';
    if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{shiftId:shift.id, version:shift.version}}, summary)};
  }
  return applyPunch(env, m, h, intent==='attendance.arrive'?'arrival':'departure', params);
}
async function applyPunch(env, m, h, kind, params){
  const body = {mutationId:crypto.randomUUID(), kind, gpsStatus:'unavailable', ...(kind==='departure'?{shiftId:params.shiftId, version:params.version}:{})};
  const result = await callJson(()=>handleAttendance(write('/api/attendance/punch','POST', body, h._headers), env, m, h, h.features));
  if(!result.ok) return {reply:result.data.error||'Docházku se nepodařilo zapsat.'};
  return {reply:kind==='arrival'?'Příchod je zapsaný.':'Odchod je zapsaný.', mutated:'attendance'};
}

async function jobIntent(env, ctx, m, h, intent, params, today, tomorrow, options){
  if(intent==='jobs.materials'&&params.current){
    const selected=await namedJob(env,m,h,params,options);
    if(selected.error)return {reply:selected.error};
    return materialForJobs(env,ctx,m,h,[selected.job],selected.job.dueDate||today);
  }
  if(intent==='jobs.materials'&&!params.query){
    const day = params.when==='today'?today:tomorrow;
    const result = await jobsGet(env,m,h,`/api/jobs?state=all&order=schedule&includeVisits=1&month=${day.slice(0,7)}&day=${day}`);
    const error = blocked(result);
    if(error) return {reply:error};
    return materialForJobs(env, ctx, m, h, result.data.jobs||[], day);
  }
  if(intent==='jobs.hours'&&params.current&&!params.query){
    const hinted = options.context?.jobId;
    if(typeof hinted==='string'&&/^[-a-zA-Z0-9_]{1,80}$/.test(hinted)){
      const one = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(hinted));
      const error = blocked(one, 'Zakázku se nepodařilo načíst.');
      if(error) return {reply:error};
      return recordedJobHours(env, m, h, one.data.job, params.person);
    }
    const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:''});
    if(picked.choices) return {reply:'Není jednoznačně aktivní zakázka. Hodiny z rozvrhu nepoužívám.\n'+lines(picked.choices, jobLine, '')};
    if(!picked.job) return {reply:'Napište název zakázky. Otevřenou zakázku v tomto příkazu nevidím a čas z rozvrhu neodhaduji.'};
    return recordedJobHours(env, m, h, picked.job, params.person);
  }
  if(intent==='jobs.search'&&(params.dueDate||params.from||params.person||params.mine)) return scopedJobSearch(env, m, h, params, today);
  const found = await findJobs(env, m, h, params.query||'');
  if(found.error) return {reply:found.error};
  if(intent==='jobs.search'){
    const page = pageOf(options);
    if(!params.query&&!params.from&&!params.dueDate&&!params.mine&&!params.person) return {reply:'Napište, jakou zakázku mám hledat.'};
    return {cards:jobCards(found.jobs.slice(page*8,page*8+8)),...listAnswer(`Zakázky pro „${params.query}“:\n`+lines(found.jobs, jobLine, 'Nic jsem nenašel.', page*8), found.jobs, page*8), ...(found.jobs.length===1&&page===0?{job:{id:found.jobs[0].id,title:found.jobs[0].title}}:{})};
  }
  let candidates = found.jobs;
  if(intent==='protocol.draft'){
    const query = String(params.query||'').trim();
    if(!query || query.length>100 || found.more) return {reply:'Napište přesný název zakázky. Nic jsem neuložil.'};
    const normalized = value=>String(value||'').normalize('NFC').trim().toLocaleLowerCase('cs');
    const exactTitles = candidates.filter(job=>normalized(job.title)===normalized(query));
    if(exactTitles.length) candidates=exactTitles;
  }
  const picked = oneJob(candidates, params.query);
  if(picked.error) return {reply:picked.error};
  if(picked.choices) return {reply:`Našel jsem víc zakázek. Upřesněte název, zákazníka nebo termín:\n`+lines(picked.choices, jobLine, ''),cards:jobCards(picked.choices.slice(0,8))};
  const job = picked.job;
  if(intent==='jobs.history') return jobHistory(env, ctx, m, h, job);
  if(intent==='jobs.hours') return recordedJobHours(env, m, h, job, params.person);
  if(intent==='jobs.materials') return materialForJobs(env, ctx, m, h, [job], job.dueDate||today);
  return protocolDraft(env, ctx, m, h, job, options);
}

function nearName(query, name){
  const left = nameStem(query), right = nameStem(name);
  if(!left||!right) return false;
  if(left===right) return true;
  if(Math.abs(left.length-right.length)>1||Math.min(left.length, right.length)<4) return false;
  if(left.length===right.length){
    let diff = 0;
    for(let i=0;i<left.length;i++) if(left[i]!==right[i]&&++diff>1) return false;
    return diff===1;
  }
  const short = left.length<right.length?left:right, long = left.length<right.length?right:left;
  for(let i=0;i<long.length;i++) if(long.slice(0,i)+long.slice(i+1)===short) return true;
  return false;
}
function czechDate(iso){
  const date = new Date(iso+'T12:00:00Z');
  const day = ['neděli','pondělí','úterý','středu','čtvrtek','pátek','sobotu'][date.getUTCDay()];
  const rest = new Intl.DateTimeFormat('cs-CZ',{day:'numeric', month:'numeric', timeZone:'UTC'}).format(date);
  return `${day} ${rest}`;
}
async function scopedJobSearch(env, m, h, params, today){
  let assignee = params.mine?m.user_id:'';
  let who = params.mine?'vás':'';
  if(params.person){
    const people = await attendanceGet(env, m, h, `/api/attendance?month=${today.slice(0,7)}`+(manager(m)?'&userId=all':''));
    if(!people.ok) return {reply:blocked(people)||'Tým se nepodařilo načíst. Zakázky jsem nevypsal.'};
    const hits = (people.data.employees||[]).filter(person=>nearName(params.person, person.name));
    if(!hits.length) return {reply:`Pracovníka „${params.person}“ v týmu nevidím, ani po skloňování a drobném překlepu. Zakázky jsem nevypsal.`};
    if(hits.length>1) return {reply:'Vyhovuje víc lidí: '+hits.map(person=>person.name).join(', ')+'. Upřesněte jméno.'};
    assignee = hits[0].id;
    who = hits[0].name;
    if(!manager(m)&&assignee!==m.user_id) return {reply:'Můžete zobrazit jen vlastní zakázky.'};
  }
  const period = params.dueDate?`na ${czechDate(params.dueDate)}`:params.from?`od ${czechDate(params.from)} do ${czechDate(params.to)}`:'';
  let path = params.dueDate
    ? `/api/jobs?state=all&order=schedule&month=${params.dueDate.slice(0,7)}&day=${params.dueDate}`
    : params.from
      ? `/api/jobs?state=all&order=schedule&from=${params.from}&to=${params.to}`
      : '/api/jobs?state=all&order=schedule';
  if(assignee) path += `&assignee=${encodeURIComponent(assignee)}`;
  const result = await jobsGet(env, m, h, path);
  const error = blocked(result, 'Zakázky se nepodařilo načíst.');
  if(error) return {reply:error};
  const jobs = result.data.jobs||[];
  const whose = who?` pro ${who}`:'';
  const title = `Zakázky${whose}${period?' '+period:''}`;
  return {reply:jobs.length?`${title}:\n`+lines(jobs, jobLine, ''):`${title}: nic jsem nenašel.`, cards:jobCards(jobs)};
}
function attendanceCaution(shifts, range, total){
  if(!range) return '';
  const now = Date.now();
  const start = attendanceInstant(range.start+'T00:00');
  const end = attendanceInstant(addDays(range.end, 1)+'T00:00');
  const used = (shifts||[]).filter(shift=>{
    const stop = shift.endAt==null?now:shift.endAt;
    return stop>start && shift.startAt<end;
  }).sort((a,b)=>a.startAt-b.startAt);
  const notes = [];
  if(used.some(shift=>shift.endAt==null)) notes.push('některá směna nemá odchod a pořád běží');
  for(let i=1;i<used.length;i++){
    const previous = used[i-1].endAt==null?now:used[i-1].endAt;
    if(used[i].startAt<previous){notes.push('směny se překrývají, součet je proto vyšší než odpracovaný čas'); break;}
  }
  const dayMs = 16*60*60*1000;
  let day = range.start, tooLong = false;
  while(day<=range.end){
    const dayStart = attendanceInstant(day+'T00:00'), dayEnd = attendanceInstant(addDays(day,1)+'T00:00');
    let slice = 0;
    for(const shift of used){
      const stop = shift.endAt==null?now:shift.endAt;
      slice += Math.max(0, Math.min(stop, dayEnd)-Math.max(shift.startAt, dayStart));
    }
    if(slice>dayMs) tooLong = true;
    day = addDays(day, 1);
  }
  if(tooLong||total>dayMs*(1+Math.round((Date.parse(range.end)-Date.parse(range.start))/86400000))) notes.push('součet za den je neobvykle vysoký');
  if(!notes.length) return '';
  return ` Evidence vypadá chybně: ${[...new Set(notes)].join('; ')}. Číslo je ze záznamů, nevymyslel jsem ho, ale před použitím ho zkontrolujte.`;
}
function jobHoursUnavailable(){
  return {reply:'Odpracované hodiny na zakázce v téhle evidenci nemám. Plánovaný čas z rozvrhu nepoužívám, abych nic neodhadoval.'};
}
async function recordedJobHours(env, m, h, job, person){
  const jobTime = handleJobTime;
  if(typeof jobTime!=='function') return jobHoursUnavailable();
  const result = await callJson(()=>jobTime(get('/api/jobs/'+encodeURIComponent(job.id)+'/time', h._headers), env, m, h));
  if(!result.ok) return {reply:blocked(result)||'Hodiny zakázky se nepodařilo načíst.'};
  const summary = result.data.summary;
  if(!summary?.total) return jobHoursUnavailable();
  const workers = summary.workers||[];
  const wanted = person?workers.filter(worker=>String(worker.name||'').toLocaleLowerCase('cs').includes(person.toLocaleLowerCase('cs'))):workers;
  if(person&&!wanted.length) return {reply:`V evidenci zakázky „${job.title}“ nevidím hodiny člověka „${person}“. Plánovaný čas z rozvrhu nepoužívám.`};
  const rows = (person?wanted:workers).map(worker=>`• ${worker.name}: práce ${attendanceHours(worker.workMs||0)}, cesta ${attendanceHours(worker.travelMs||0)}`);
  const workMs = (person?wanted:[{workMs:summary.total.workMs}]).reduce((sum,worker)=>sum+(worker.workMs||0),0);
  const travelMs = (person?wanted:[{travelMs:summary.total.travelMs}]).reduce((sum,worker)=>sum+(worker.travelMs||0),0);
  const who = person?wanted.map(worker=>worker.name).join(', '):'celkem';
  return {reply:`${job.title}, ${who}: práce ${attendanceHours(workMs)}, cesta ${attendanceHours(travelMs)}.\n`+rows.join('\n'), workMs, travelMs};
}
async function realizationHours(env, m, h){
  if(!on(h.features,'jobs')) return {reply:'Zakázky jsou v nastavení firmy vypnuté.'};
  const result = await jobsGet(env,m,h,'/api/jobs?state=all&type=installation&order=schedule');
  const error = blocked(result);
  if(error) return {reply:error};
  const jobs = result.data.jobs||[];
  if(!jobs.length) return {reply:'Žádnou zakázku typu realizace nevidím, nebo k ní nemáte přístup.'};
  let work = 0, travel = 0;
  const sample = jobs.slice(0, 12);
  for(const job of sample){
    const hours = await recordedJobHours(env, m, h, job);
    if(hours.workMs==null) return hours;
    work += hours.workMs;
    travel += hours.travelMs||0;
  }
  return {reply:`Realizace, součet z evidence (${sample.length} zakázek): práce ${attendanceHours(work)}. Čas cesty v této evidenci není zaznamenán.${jobs.length>sample.length?' Další zakázky v tomto součtu nejsou, upřesněte název.':''}`};
}

async function jobHistory(env, ctx, m, h, job){
  const service = await serviceGet(env, ctx, m, h, job.id);
  const report = service.ok?service.data.report:null;
  const history = manager(m)&&service.ok?(service.data.history||[]):[];
  let diary = '';
  if(job.jobType==='installation'){
    const entries = await diaryGet(env, m, h, job.id);
    if(entries.ok&&entries.data.entries?.length) diary = '\nDeník realizace:\n'+entries.data.entries.slice(0,5).map(entry=>`• ${entry.date} ${entry.work}`).join('\n');
  }
  const protocol = report?`Protokol ${report.documentState==='ready'?'je připravený ke schválení':'je rozpracovaný'} (${report.date}). ${report.work||report.notes||''}`:'Servisní protokol zatím není.';
  const older = history.length?`\nStarší verze: ${history.length}.`: '';
  return {reply:`${job.title}\n${jobLine(job)}\n${protocol}${older}${diary}`.trim()};
}

async function materialForJobs(env, ctx, m, h, list, day){
  if(!list.length) return {reply:`Na ${day} není zakázka, ke které bych materiál vypsal.`};
  const chunks = [];
  for(const job of list.slice(0,8)){
    const service = on(h.features,'jobs')?await serviceGet(env, ctx, m, h, job.id):{ok:false};
    const modern=await assistantFormMaterials(env,m,h,job.id);
    const items=modern.modern?modern.items:service.ok?service.data.report?.materialItems||[]:[];
    const note = [service.ok?service.data.job?.materialNote:'', service.ok?service.data.report?.material:''].filter(Boolean).join(' ');
    const status = service.ok?service.data.job?.materialStatus:'';
    const body = items.length?items.map(item=>`${item.name||'položka'} ${item.quantity??''} ${item.unit||''}`.trim()).join(', '):note||'seznam materiálu není vyplněný';
    chunks.push(`• ${job.title}: ${body}${status?` [${status}]`:''}`);
  }
  return {reply:`Materiál na ${day}:\n`+chunks.join('\n')+(list.length>8?`\n…a dalších ${list.length-8} zakázek.`:'')};
}

function slimProtocol(draft){
  return {
    jobId:draft.jobId||'',
    work:String(draft.work||'').slice(0,4000),
    asked:Array.isArray(draft.asked)?draft.asked.slice(0,16):[],
    history:(draft.history||[]).slice(-6).map(item=>({jobId:item.jobId||'', work:item.work||'', asked:item.asked||[], materials:item.materials||[]})),
    materials:(draft.materials||[]).slice(0,30).map(line=>({key:line.key||'', label:line.label||'', query:line.query||'', quantity:line.quantity??null, unit:line.unit||'', generic:line.generic!==false, status:line.status||'', itemId:line.itemId||'', itemVersion:line.itemVersion||0, catalogName:line.catalogName||'', choices:(line.choices||[]).slice(0,6)})),
    pendingQuestion:String(draft.pendingQuestion||'').slice(0,40)
  };
}
function protocolConcept(draft, job, questions){
  return {
    kind:'protocol',
    jobId:job?.id||draft.jobId||'',
    jobTitle:job?.title||'',
    customerName:job?.customerName||'',
    address:job?.address||'',
    city:job?.city||'',
    status:job?.status||'',
    statusLabel:STATUS[job?.status]||'',
    work:draft.work||'',
    materials:(draft.materials||[]).map(line=>({key:line.key, label:line.label, query:line.query, quantity:line.quantity==null?'':String(line.quantity), unit:line.unit||'', status:line.status||'', itemId:line.status==='matched'?line.itemId||'':'', choiceId:line.status==='matched'?line.itemId||'':'', name:line.catalogName||line.label, choices:line.choices||[]})),
    questions:questions?.required||[],
    optionalQuestions:questions?.optional||[]
  };
}
function protocolReplyText(job, draft){
  const one = serviceDraftQuestions(draft).required[0] || '';
  if(!job) return one ? `Zakázku jsem jednoznačně nenašel. Zápis nikam neukládám. ${one}` : 'Zakázku jsem jednoznačně nenašel. Zápis nikam neukládám.';
  const line = `Návrh protokolu pro „${job.title||'zakázku'}“. Nic se nezapíše, dokud neklepnete na Uložit.`;
  const used = (draft.materials||[]).filter(item=>item.status==='matched'&&item.quantity!=null).slice(0,6).map(item=>`${item.catalogName||item.label} ${String(item.quantity).replace('.',',')}${item.unit?' '+item.unit:''}`.trim());
  const usedText = used.length?` Materiál ke zápisu: ${used.join(', ')}.`:'';
  return one ? `${line}${usedText} ${one}` : `${line}${usedText}`;
}
function storedProtocol(draft){
  return {
    jobId:draft.jobId,
    work:String(draft.work||'').slice(0,4000),
    materials:(draft.materials||[]).slice(0,30).map(line=>({
      key:String(line.key||'').slice(0,40), label:String(line.label||'').slice(0,80), query:String(line.query||'').slice(0,160),
      quantity:line.quantity??null, unit:String(line.unit||'').slice(0,8), generic:line.generic!==false,
      itemId:line.status==='matched'?String(line.itemId||''):'', itemVersion:line.status==='matched'?Number(line.itemVersion||0):0,
      name:String(line.catalogName||line.label||'').slice(0,160),
      choices:(line.choices||[]).slice(0,6).map(item=>({id:item.id, version:item.version, name:item.name, unit:item.unit}))
    }))
  };
}
function applyProtocolConceptEdit(action, concept){
  if(concept.kind!=='protocol') return;
  if(typeof concept.work==='string'&&concept.work.trim()) action.params.work = concept.work.trim().slice(0,4000);
  if(!Array.isArray(concept.materials)) return;
  action.params.materials = (action.params.materials||[]).map((line, index)=>{
    const edited = concept.materials.find(item=>item&&item.key&&item.key===line.key)||concept.materials[index];
    if(!edited||typeof edited!=='object') return line;
    let quantity = line.quantity;
    if(edited.quantity===''||edited.quantity==null) quantity = null;
    else {
      const number = Number(String(edited.quantity).replace(',','.'));
      if(Number.isFinite(number)&&number>=0&&number<=1000000) quantity = Math.round(number*1000)/1000;
    }
    const allowed = [line.itemId, ...(line.choices||[]).map(item=>item.id)].filter(Boolean);
    const choice = String(edited.choiceId||'');
    if(choice && allowed.includes(choice)){
      const picked = (line.choices||[]).find(item=>item.id===choice) || (choice===line.itemId?{id:line.itemId, version:line.itemVersion, name:line.name, unit:line.unit}:null);
      if(picked) return {...line, quantity, itemId:picked.id, itemVersion:picked.version, name:picked.name, unit:picked.unit||line.unit};
    }
    if(!line.itemId) return {...line, quantity, itemId:'', itemVersion:0};
    return {...line, quantity};
  });
}
async function resolveProtocolJob(env, m, h, params, options, draft){
  if(params.jobQuery){
    const found = await findJobs(env, m, h, params.jobQuery);
    if(found.error) return {error:found.error};
    const picked = oneJob((found.jobs||[]).filter(job=>job.status!=='done'), params.jobQuery);
    if(picked.error) return {error:picked.error};
    if(picked.choices) return {choices:picked.choices};
    return {job:picked.job};
  }
  const hinted = params.jobId || draft.jobId || options.context?.jobId || '';
  if(hinted){
    const loaded = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(hinted));
    if(!loaded.ok) return {error:blocked(loaded)||'Otevřenou zakázku se nepodařilo načíst. Nic jsem nepřiřadil.'};
    return {job:loaded.data.job};
  }
  const listed = await jobsGet(env,m,h,'/api/jobs?state=active&assignee='+encodeURIComponent(m.user_id));
  if(!listed.ok) return {error:blocked(listed)||'Zakázky se nepodařilo načíst. Nic jsem nepřiřadil.'};
  if(listed.data.nextCursor) return {error:'Otevřených zakázek je víc, než můžu bezpečně projít. Napište název. Nic jsem nepřiřadil.'};
  const jobs = listed.data.jobs||[];
  const running = jobs.filter(job=>job.status==='in_progress');
  if(running.length===1) return {job:running[0]};
  if(running.length>1) return {choices:running};
  const today = pragueDate(new Date());
  const due = jobs.filter(job=>job.dueDate===today && job.status!=='done');
  if(due.length===1) return {job:due[0]};
  if(due.length>1) return {choices:due};
  if(jobs.length) return {choices:jobs};
  return {error:'Nemáte přiřazenou otevřenou zakázku. Napište její název. Nic jsem nepřiřadil.'};
}
async function protocolReport(env, ctx, m, h, params, options){
  if(!writer(m)) return {reply:'Protokol může připravit pracovník nebo správce. Nic jsem neuložil.'};
  if(options.preview) return {reply:'V náhledu role protokol neukládám. Nic jsem neuložil.'};
  let draft = null;
  if(params.base){
    const revised = reviseServiceDraft(params.base, params.text||'');
    if(revised?.undo==='empty') return {reply:'Žádnou předchozí úpravu protokolu nemám. Nic jsem neměnil.', concept:protocolConcept(params.base, null, serviceDraftQuestions(params.base)), context:{protocol:slimProtocol(params.base), jobId:params.base.jobId||options.context?.jobId||''}};
    if(revised?.clarify) return {reply:revised.clarify, concept:protocolConcept(params.base, null, serviceDraftQuestions(params.base)), context:{protocol:slimProtocol({...params.base, pendingQuestion:''}), jobId:params.base.jobId||options.context?.jobId||''}};
    draft = revised?.draft || params.base;
  }
  if(!draft) draft = params.draft || parseServiceDictation(params.text||'');
  if(!draft?.work) return {reply:'Tomuhle zápisu nerozumím. Protokol jsem neměnil.'};
  const catalog = await materialsGet(env, m, h);
  if(!catalog.ok) return {reply:blocked(catalog)||'Katalog se nepodařilo načíst. Nic jsem neuložil.'};
  if(catalog.data.nextCursor) return {reply:'Katalog je delší než jedna stránka. Položky jsem nespároval, ať nesáhnu vedle. Nic jsem neuložil.'};
  draft = annotateProtocolMaterials(draft, catalog.data.items||[]);
  const picked = await resolveProtocolJob(env, m, h, params, options, draft);
  const questions = serviceDraftQuestions(draft);
  const pending = questions.required.length ? '' : optionalPending(questions.optional[0]||'');
  const shown = {...draft, pendingQuestion:pending};
  if(picked.choices){
    shown.jobId = '';
    const cards = jobCards(picked.choices).map(card=>({...card, pickLabel:'Použít tuhle'}));
    return {reply:`Není jednoznačně aktivní zakázka. Zápis nikam neukládám. Vyberte jednu, sám jsem si nevybral.\n${lines(picked.choices, jobLine, '')}`, cards, concept:protocolConcept(draft, null, questions), context:{protocol:slimProtocol(shown)}};
  }
  if(picked.error||!picked.job) return {reply:`${picked.error||'Zakázku jsem nenašel. Nic jsem nepřiřadil.'}\n\n${protocolReplyText(null, draft)}`, concept:protocolConcept(draft, null, questions), context:{protocol:slimProtocol(shown)}};
  draft.jobId = picked.job.id;
  shown.jobId = picked.job.id;
  const summary = protocolReplyText(picked.job, draft);
  const confirm = await propose(env, m, {intent:'protocol.report', params:storedProtocol(draft)}, summary);
  return {reply:summary, confirm, concept:protocolConcept(draft, picked.job, questions), context:{protocol:slimProtocol(shown), jobId:picked.job.id, customerName:picked.job.customerName||''}};
}
async function commitProtocolReport(env, ctx, m, h, params){
  if(!writer(m)) return {reply:'Protokol může připravit pracovník nebo správce. Nic jsem neuložil.'};
  const service = await serviceGet(env, ctx, m, h, params.jobId);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít. Nic jsem neuložil.'};
  const current = service.data;
  const currentWork = String(current.report?.work||'').trim();
  const nextWork = String(params.work||'').slice(0,4000).trim();
  let workToSave = nextWork;
  if(currentWork && nextWork && currentWork !== nextWork){
    const extendsCurrent = nextWork.includes(currentWork);
    if(currentWork.includes(nextWork) && !extendsCurrent) workToSave = currentWork;
    else if(!extendsCurrent){
      const author = await env.DB.prepare('SELECT updated_by FROM service_reports WHERE job_id=?').bind(params.jobId).first();
      if(author?.updated_by && author.updated_by !== m.user_id){
        return {reply:'Protokol mezitím obsahuje jiný text. Nic jsem nepřepsal. Otevřete aktuální zápis a diktujte znovu.', context:{jobId:params.jobId, customerName:current.job.customerName||'', protocol:{jobId:params.jobId, work:currentWork, materials:current.report?.materialItems||[], asked:[], history:[]}}};
      }
    }
  }
  const merged = new Map((current.report?.materialItems||[]).map(line=>[line.itemId, {itemId:line.itemId, itemVersion:line.itemVersion, quantity:line.quantity}]));
  for(const line of params.materials||[]){
    if(!line?.itemId||!Number.isSafeInteger(line.itemVersion)||line.itemVersion<1) continue;
    if(line.quantity==null) continue;
    if(Number(line.quantity)<=0){merged.delete(line.itemId); continue;}
    merged.set(line.itemId, {itemId:line.itemId, itemVersion:line.itemVersion, quantity:line.quantity});
  }
  const result = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/service','PUT', protocolBody(current, keptReport(current, {work:workToSave, materialItems:[...merged.values()]})), h._headers), env, ctx, m, h));
  if(!result.ok) return {reply:result.data.error||'Protokol se nepodařilo uložit. Nic dalšího jsem nezměnil.'};
  const saved = result.data.report?.materialItems||[];
  return {reply:`Servisní protokol „${current.job.title}“ je uložený ke kontrole. Katalogové položky: ${saved.length}. Stejné množství není zapsané ještě jednou v textu materiálu.`, cards:jobCards([current.job]), mutated:'jobs', context:{jobId:params.jobId, customerName:current.job.customerName||'', protocol:{jobId:params.jobId, work:params.work, materials:params.materials, asked:[], history:[]}}};
}

async function dictionaryEntries(env){
  try{
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key='assistant-dictionary'").first();
    const parsed = JSON.parse(row?.value||'[]');
    return Array.isArray(parsed)?parsed.filter(entry=>entry&&entry.phrase&&entry.replacement).slice(0,80):[];
  }catch{return [];}
}
function workConcept(kind, title, summary, lines){
  return {kind, title, summary, lines:(lines||[]).filter(Boolean)};
}
async function proposeDictionary(env, m, params, options){
  if(!manager(m)) return {reply:'Slovník rozšiřuje vlastník nebo správce. Nic jsem neuložil.'};
  if(options.preview) return {reply:'V náhledu role slovník neměním.'};
  const phrase = String(params.phrase||'').trim().slice(0,40);
  const replacement = String(params.replacement||'').trim().slice(0,80);
  if(phrase.length<2||replacement.length<2) return {reply:'Výraz i význam musí mít aspoň dva znaky. Nic jsem neuložil.'};
  const summary = `Do oborového slovníku přidat „${phrase}“ ve významu „${replacement}“? Platí pro další příkazy až po potvrzení. Model se tím nepřeučuje.`;
  if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent:'dictionary.add', params:{phrase, replacement}}, summary), concept:workConcept('dictionary','Slovník',summary,[phrase+' → '+replacement])};
  return commitDictionary(env, m, {phrase, replacement});
}
async function commitDictionary(env, m, params){
  if(!manager(m)) return {reply:'Slovník rozšiřuje vlastník nebo správce. Nic jsem neuložil.'};
  const current = await dictionaryEntries(env);
  const next = [...current.filter(entry=>entry.phrase.toLocaleLowerCase('cs')!==params.phrase.toLocaleLowerCase('cs')), {phrase:params.phrase, replacement:params.replacement}].slice(-80);
  await env.DB.prepare("INSERT INTO settings(key,value,version) VALUES('assistant-dictionary',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value, version=settings.version+1").bind(JSON.stringify(next)).run();
  return {reply:`Slovník teď zná „${params.phrase}“ jako „${params.replacement}“. Další příkaz se přeloží až na serveru, do katalogu se nic nezaložilo.`, mutated:'settings'};
}
async function listDictionary(env){
  const entries = await dictionaryEntries(env);
  const rows = entries.map(entry=>`• ${entry.phrase} → ${entry.replacement}`);
  const body = rows.length?rows.join('\n'):'Ve firemním slovníku zatím nic není.';
  return {reply:`Firemní slovník:\n${body}\nVestavěné výrazy třicet dvojka, PE 25 a T-kus platí pořád. Model se nepřeučuje. Novou položku katalogu jsem nezaložil.`};
}
async function crewOnRealization(env, m, h, today){
  const listed = await jobsGet(env,m,h,'/api/jobs?state=in_progress&type=installation&assignee='+encodeURIComponent(m.user_id));
  if(!listed.ok) return {reply:blocked(listed)||'Realizace se nepodařilo načíst. Nikoho jsem nedoplnil.'};
  const jobs = listed.data.jobs||[];
  if(!jobs.length) return {reply:'Nevidím probíhající realizaci, která je vám přiřazená. Nikoho jsem nedoplnil.'};
  const names = new Set();
  try{
    for(const job of jobs.slice(0,12)){
      const rows = await env.DB.prepare("SELECT user_name, start_at FROM job_time_intervals WHERE job_id=? AND kind='work' AND end_at IS NOT NULL").bind(job.id).all();
      for(const row of rows.results||[]) if(pragueDate(new Date(row.start_at))===today && row.user_name) names.add(row.user_name);
    }
  }catch{
    return {reply:'Evidenci odpracované doby se nepodařilo načíst. Nikoho jsem nedoplnil.'};
  }
  if(!names.size) return {reply:'V evidenci nevidím, kdo dnes na realizaci pracoval. Nikoho jsem nedoplnil.'};
  return {reply:'Dnes na realizaci podle evidence:\n'+[...names].map(name=>'• '+name).join('\n')};
}
async function proposeDefect(env, ctx, m, h, params, options){
  if(!writer(m)) return {reply:'Závadu může připravit pracovník nebo správce. Nic jsem neuložil.'};
  if(options.preview) return {reply:'V náhledu role závadu neukládám.'};
  const note = params.note;
  if(!note?.title||!note.description) return {reply:'Tomuhle popisu závady nerozumím. Nic jsem neuložil.'};
  const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:params.jobId||''});
  const concept = workConcept('defect','Závada',note.description,[note.title, note.nextStep]);
  if(picked.choices) return {reply:`Není jednoznačně aktivní zakázka. Závadu nikam neukládám.\n${lines(picked.choices, jobLine, '')}`, concept};
  if(picked.error||!picked.job) return {reply:`${picked.error||'Zakázku jsem nenašel. Závadu jsem neuložil.'}`, concept};
  const job = picked.job;
  const garden = job.gardenId?` Sledovaná závada se založí u zahrady${job.gardenName?' '+job.gardenName:''}.`:' Zahrada u zakázky není, sledovanou závadu nezaložím a zapíšu jen text do protokolu.';
  const summary = `Závada u „${job.title}“${job.customerName?' · '+job.customerName:''}${job.address?' · '+job.address:''}.\n${note.title}\n${note.description}${note.nextStep?'\nDalší krok: '+note.nextStep:''}${garden} Uloží se až po potvrzení. Zákazníkovi nic neodešlu.`;
  const stored = {jobId:job.id, gardenId:job.gardenId||'', title:note.title, description:note.description, nextStep:note.nextStep||''};
  const confirm = await propose(env, m, {intent:'defects.track', params:stored}, summary);
  return {reply:summary, confirm, concept, context:{jobId:job.id, customerName:job.customerName||'', defectDraft:stored}};
}
async function commitDefect(env, ctx, m, h, params){
  if(!writer(m)) return {reply:'Závadu může připravit pracovník nebo správce. Nic jsem neuložil.'};
  const service = await serviceGet(env, ctx, m, h, params.jobId);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít. Závadu jsem neuložil.'};
  const current = service.data;
  const previous = current.report?.defects||'';
  const defects = previous.includes(params.description)?previous:[previous, params.description].filter(Boolean).join('\n');
  const written = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/service','PUT', protocolBody(current, keptReport(current, {defects})), h._headers), env, ctx, m, h));
  if(!written.ok) return {reply:written.data.error||'Text závady se nepodařilo uložit. Sledovanou závadu jsem nezaložil.'};
  if(!params.gardenId||!on(h.features,'gardens')) return {reply:`Text závady je v protokolu „${current.job.title}“. Sledovanou závadu nezakládám, protože zakázka nemá zahradu nebo jsou zahrady vypnuté.`, mutated:'jobs', context:{jobId:params.jobId, customerName:current.job.customerName||''}};
  const id = 'defect-'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
  const created = await callJson(()=>handleGardenHistory(write('/api/defects/'+id,'PUT',{
    gardenId:params.gardenId, version:0, mutationId:crypto.randomUUID(), title:params.title, description:params.description, location:'', priority:'normal', status:'new', discoveredOn:pragueDate(new Date()), assignedTo:null, nextStep:params.nextStep||'', resolution:'', photos:[], sourceJobId:params.jobId, fromProtocol:true
  }, h._headers), env, m, h));
  if(!created.ok) return {reply:`Text závady je v protokolu. Sledovanou závadu se nepodařilo založit: ${created.data.error||'zkuste to znovu.'}`, mutated:'jobs', context:{jobId:params.jobId}};
  return {reply:`Sledovaná závada „${params.title}“ je u zahrady zakázky „${current.job.title}“. Stejný popis je v protokolu. Zákazníkovi jsem nic neodeslal.`, mutated:'jobs', context:{jobId:params.jobId, defectId:created.data.defect?.id||id, customerName:current.job.customerName||''}};
}
async function proposeFollowUp(env, m, h, params, today, options){
  if(!manager(m)) return {reply:'Navazující zakázku zakládá vlastník nebo správce. Nic jsem nezaložil.'};
  if(options.preview) return {reply:'V náhledu role zakázku nezakládám.'};
  const visit = params.visit;
  if(!visit?.dueDate) return {reply:'Nenapsali jste den další návštěvy. Zakázku jsem nezaložil.'};
  const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:params.jobId||options.context?.jobId||''});
  if(picked.choices) return {reply:`Není jednoznačně aktivní zakázka. Novou návštěvu nezakládám.\n${lines(picked.choices, jobLine, '')}`};
  if(picked.error||!picked.job) return {reply:picked.error||'Původní zakázku jsem nenašel. Návštěvu jsem nezaložil.'};
  const job = picked.job;
  const defectId = String(params.defectId||options.context?.defectId||'');
  const material = (visit.materials||[]).map(item=>`${item.quantity} ${item.unit} ${item.name}`).join(', ');
  const summary = `Připravit jednu navazující zakázku „${visit.title}“ na ${visit.dueDate}${job.customerName?' u '+job.customerName:''}${job.address?' na adrese '+job.address:''}? ${material?'Potřeba '+material+'. ':''}${defectId?'Propojení s otevřenou závadou. ':'Otevřená závada k propojení není, vazbu nevymýšlím. '}Čas ani člověka nepřiřazuji, kolizi směny proto nepočítám. Uloží se až po potvrzení.`;
  const stored = {sourceJobId:job.id, dueDate:visit.dueDate, title:visit.title, customerId:job.customerId||null, customerName:job.customerName||'', address:job.address||'', city:job.city||'', gardenId:job.gardenId||null, jobType:job.jobType||'service', defectId, materials:visit.materials||[]};
  const confirm = await propose(env, m, {intent:'jobs.followup', params:stored}, summary);
  return {reply:summary, confirm, concept:workConcept('followup','Další návštěva',summary,[visit.dueDate, job.customerName, job.address, material]), context:{jobId:job.id, defectId, customerName:job.customerName||''}};
}
async function commitFollowUp(env, m, h, params){
  if(!manager(m)) return {reply:'Navazující zakázku zakládá vlastník nebo správce. Nic jsem nezaložil.'};
  const id = 'visit-'+crypto.randomUUID().replace(/-/g,'').slice(0,24);
  const material = (params.materials||[]).map(item=>`${item.quantity} ${item.unit} ${item.name}`).join(', ');
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+id,'PUT',{
    version:0, title:params.title||'Další návštěva', jobType:params.jobType||'service', status:'planned', incompleteReason:'',
    description:['Navazuje na původní zakázku.', material?'Potřeba: '+material+'. Katalogovou položku jsem nezaložil.':''].filter(Boolean).join(' '),
    dueDate:params.dueDate, address:params.address||'', city:params.city||'', customerId:params.customerId||null, customerName:params.customerName||'',
    gardenId:params.gardenId||null, assignedTo:'', assignedTos:[], defectIds:params.defectId?[params.defectId]:[],
    startTime:'', endTime:'', plannedStart:'', estimatedMinutes:null, arrivalWindowStart:'', arrivalWindowEnd:'', legacyTimeMeaning:'unknown', allowOverlaps:false, previewRevision:0, terms:[]
  }, h._headers), env, m, h));
  if(!result.ok) return {reply:result.data.error||'Navazující zakázku se nepodařilo založit. Původní záznam jsem nezměnil.'};
  return {reply:`Navazující zakázka „${params.title}“ je jedna, na ${params.dueDate}. Původní zakázka zůstává. Dokument zákazníkovi neodešel.`, mutated:'jobs', context:{jobId:id, customerName:params.customerName||''}};
}
async function proposeDiary(env, m, h, params, options){
  if(!writer(m)) return {reply:'Deník realizace může připravit pracovník nebo správce. Nic jsem neuložil.'};
  if(options.preview) return {reply:'V náhledu role deník neukládám.'};
  const day = params.day;
  if(!day?.date||!day.work) return {reply:'Tomuhle dni realizace nerozumím. Nic jsem neuložil.'};
  const previous = Array.isArray(params.base?.days)?params.base.days:[];
  const days = [...previous.filter(item=>item.date!==day.date), {date:day.date, work:day.work}].sort((a,b)=>a.date.localeCompare(b.date));
  const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:params.jobId||params.base?.jobId||''});
  const lines = days.map(item=>`${item.date}: ${item.work}`);
  const concept = workConcept('diary','Deník realizace',lines.join('\n'),lines);
  if(picked.choices) return {reply:`Není jednoznačně aktivní zakázka. Denní zápis nikam neukládám.\n${lines(picked.choices, jobLine, '')}`, concept};
  if(picked.error||!picked.job) return {reply:picked.error||'Zakázku jsem nenašel. Deník jsem neuložil.', concept};
  const summary = `Ke stejné zakázce „${picked.job.title}“ přidat ${days.length===1?'denní':'vícedenní'} souhrn?\n${lines.join('\n')}\nFotografie k deníku nemám, denní fotodeník se bez snímku nezaloží. Souhrn prací se zapíše do protokolu této jedné zakázky až po potvrzení.`;
  const confirm = await propose(env, m, {intent:'diary.day', params:{jobId:picked.job.id, days}}, summary);
  return {reply:summary, confirm, concept, context:{jobId:picked.job.id, diary:{jobId:picked.job.id, days}, customerName:picked.job.customerName||''}};
}
async function commitDiary(env, ctx, m, h, params){
  if(!writer(m)) return {reply:'Deník realizace může připravit pracovník nebo správce. Nic jsem neuložil.'};
  const service = await serviceGet(env, ctx, m, h, params.jobId);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít. Souhrn jsem neuložil.'};
  const current = service.data;
  const addition = (params.days||[]).map(day=>day.work).filter(Boolean).join('\n');
  const previous = current.report?.work||'';
  const work = !previous?addition:previous.includes(addition)?previous:`${previous}\n${addition}`;
  const written = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/service','PUT', protocolBody(current, keptReport(current, {work})), h._headers), env, ctx, m, h));
  if(!written.ok) return {reply:written.data.error||'Souhrn realizace se nepodařilo uložit. Novou zakázku jsem nezaložil.'};
  return {reply:`Souhrn ${params.days.length} ${params.days.length===1?'dne':'dnů'} je v protokolu jedné zakázky „${current.job.title}“. Denní fotodeník jsem nezaložil, fotografie chybí. Materiál bez jednoznačné katalogové položky jsem neúčtoval.`, mutated:'jobs', context:{jobId:params.jobId, diary:{jobId:params.jobId, days:params.days}, customerName:current.job.customerName||''}};
}
async function proposePhoto(env, ctx, m, h, params, options){
  if(!writer(m)) return {reply:'Fotografii k protokolu může připojit pracovník nebo správce. Nic jsem nepřipojil.'};
  if(options.preview) return {reply:'V náhledu role fotografii nepřipojuji.'};
  if(params.when!=='latest'){
    const capture = params.when==='before'||params.when==='after'?params.when:'gallery';
    const refusal = 'Novou fotku z věty nevyfotím a nepopisuji, co je na ní. Vyberte ji z fotoaparátu nebo galerie. Nic jsem nepřipojil.';
    const concept = workConcept('photo','Fotografie', refusal, capture==='before'?['Stav před opravou']:capture==='after'?['Stav po opravě']:['Fotoaparát nebo galerie']);
    concept.capture = capture;
    const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:params.jobId||''});
    if(picked.choices) return {reply:`${refusal}\nNení jednoznačně aktivní zakázka. Fotografii nepřipojuji.\n${lines(picked.choices, jobLine, '')}`, confirm:null, concept};
    if(picked.error||!picked.job) return {reply:refusal, confirm:null, concept};
    concept.jobId = picked.job.id;
    return {reply:refusal, confirm:null, concept, context:{jobId:picked.job.id, customerName:picked.job.customerName||'', photoCapture:capture}};
  }
  const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:params.jobId||''});
  if(picked.choices) return {reply:`Není jednoznačně aktivní zakázka. Fotografii nepřipojuji.\n${lines(picked.choices, jobLine, '')}`};
  if(picked.error||!picked.job) return {reply:picked.error||'Zakázku jsem nenašel. Fotografii jsem nepřipojil.'};
  const photo = await env.DB.prepare("SELECT id, name FROM service_photos WHERE job_id=? AND status='ready' ORDER BY created_at DESC, id DESC LIMIT 1").bind(picked.job.id).first();
  if(!photo) return {reply:'U zakázky není nahraná fotografie. Nic jsem nepřipojil a obsah snímku neodhaduji.'};
  const summary = `Připojit poslední nahranou fotografii „${photo.name||photo.id}“ k protokolu „${picked.job.title}“? Co je na snímku, neposuzuji. Uloží se až po potvrzení.`;
  const confirm = await propose(env, m, {intent:'protocol.photo', params:{jobId:picked.job.id, photoId:photo.id}}, summary);
  return {reply:summary, confirm, concept:workConcept('photo','Fotografie',summary,[photo.name||photo.id]), context:{jobId:picked.job.id}};
}
async function commitPhoto(env, ctx, m, h, params){
  const service = await serviceGet(env, ctx, m, h, params.jobId);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít. Fotografii jsem nepřipojil.'};
  const current = service.data;
  const photoIds = [...new Set([...(current.report?.photoIds||[]), params.photoId])];
  const written = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/service','PUT', protocolBody(current, keptReport(current, {photoIds})), h._headers), env, ctx, m, h));
  if(!written.ok) return {reply:written.data.error||'Fotografii se nepodařilo připojit.'};
  return {reply:`Poslední nahraná fotografie je u protokolu „${current.job.title}“. Co je na snímku, neposuzuji.`, mutated:'jobs', context:{jobId:params.jobId}};
}
async function proposeComplete(env, ctx, m, h, params, options){
  if(!writer(m)) return {reply:'Dokončení může připravit pracovník nebo správce. Stav jsem nezměnil.'};
  if(options.preview) return {reply:'V náhledu role zakázku neuzavírám.'};
  const picked = await resolveProtocolJob(env, m, h, params, options, {jobId:params.jobId||''});
  if(picked.choices) return {reply:`Není jednoznačně aktivní zakázka. Dokončení nikam nezapisuji.\n${lines(picked.choices, jobLine, '')}`};
  if(picked.error||!picked.job) return {reply:picked.error||'Zakázku jsem nenašel. Stav jsem nezměnil.'};
  const job = picked.job;
  const service = await serviceGet(env, ctx, m, h, job.id);
  if(!service.ok) return {reply:blocked(service)||'Protokol se nepodařilo načíst. Stav jsem nezměnil.'};
  const report = service.data.report;
  const hours = await recordedJobHours(env, m, h, job, '');
  let photos = 0, openDefects = 0;
  try{photos = (await env.DB.prepare("SELECT count(*) AS n FROM service_photos WHERE job_id=? AND status='ready'").bind(job.id).first())?.n||0;}catch{photos = 0;}
  if(job.gardenId){try{openDefects = (await env.DB.prepare("SELECT count(*) AS n FROM garden_defects WHERE garden_id=? AND status<>'resolved'").bind(job.gardenId).first())?.n||0;}catch{openDefects = 0;}}
  const blockers = [];
  if(!String(report?.work||'').trim()) blockers.push('V protokolu chybí provedené práce.');
  if(openDefects>0) blockers.push('Jsou otevřené sledované závady. Dokončení by je samo nezavřelo.');
  const warnings = [];
  if(hours.workMs==null||hours.workMs===0) warnings.push('Odpracované hodiny v evidenci nejsou.');
  if(!photos) warnings.push('Není nahraná fotografie.');
  if(!(report?.materialItems||[]).length && !String(report?.material||'').trim()) warnings.push('Materiál v protokolu není.');
  const summary = `Kontrola „${job.title}“ před dokončením:\n${blockers.length?blockers.map(item=>'• '+item).join('\n'):'• Povinné údaje protokolu a otevřené závady nebrání.'}\n${warnings.map(item=>'• '+item).join('\n')}\nDokument zákazníkovi neodešlu.`;
  const concept = workConcept('complete','Dokončení',summary,[...blockers, ...warnings]);
  if(blockers.length) return {reply:summary+' Stav jsem nezměnil.', concept, context:{jobId:job.id}};
  const confirm = await propose(env, m, {intent:'jobs.complete', params:{jobId:job.id, status:'done'}}, summary+' Označit zakázku hotovou až po potvrzení?');
  return {reply:summary+' Označit zakázku hotovou až po potvrzení?', confirm, concept, context:{jobId:job.id}};
}
async function commitComplete(env, m, h, params){
  const done = await applyStatus(env, m, h, {jobId:params.jobId, status:'done'});
  return {...done, reply:(done.reply||'Stav je uložený.')+' Dokument zákazníkovi neodešel.'};
}

async function protocolDraft(env, ctx, m, h, job, options){
  const modern=await assistantFormMaterials(env,m,h,job.id);
  if(modern.modern)return {reply:`Našel jsem zakázku „${job.title}“. Otevřete ji a přejděte na společný výkaz a protokol, kde jsou připravené podklady ze zakázky. Nový protokol jsem nezaložil ani neodeslal.`,cards:jobCards([job]),context:{jobId:job.id}};
  if(!writer(m)) return {reply:'Protokol může připravit pracovník nebo správce. Máte přístup jen ke čtení.'};
  if(options.preview) return {reply:'V náhledu role protokol neukládám.'};
  const summary = `Připravit rozpracovaný servisní protokol pro „${job.title}“? Údaje se doplní ze zakázky a protokol zůstane ke schválení, neodesílá se.`;
  if(options.propose){
    const confirm = await propose(env, m, {intent:'protocol.draft', params:{jobId:job.id, version:job.version, title:job.title, description:job.description||'', dueDate:job.dueDate||''}}, summary);
    return {reply:summary, confirm};
  }
  const current = await serviceGet(env, ctx, m, h, job.id);
  if(!current.ok) return {reply:current.data.error||'Zakázku se nepodařilo otevřít.'};
  const version = current.data.job.version;
  const existing = current.data.report;
  const result = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(job.id)+'/service','PUT',{
    operationId:crypto.randomUUID(), version, materialStatus:current.data.job.materialStatus||'unchecked',
    report:{date:existing?.date||(job.dueDate&&job.dueDate<=pragueDate(new Date())?job.dueDate:pragueDate(new Date())), work:existing?.work||job.description||job.title, material:existing?.material||'', defects:existing?.defects||'', notes:existing?.notes||'Připraveno asistentem ke kontrole.', recommendations:existing?.recommendations||'', photoIds:existing?.photoIds||[]}
  }, h._headers), env, ctx, m, h));
  if(!result.ok) return {reply:result.data.error||'Protokol se nepodařilo připravit.'};
  const state = result.data.report?.documentState==='ready'?'připravený ke schválení':'rozpracovaný';
  return {reply:`Servisní protokol pro „${job.title}“ je ${state}. Zkontrolujte ho v zakázce před odesláním.`, mutated:'jobs'};
}

async function linkedCustomer(env, m, h, params){
  if(params.customerId) return {customerId:params.customerId, customerName:params.customerName||''};
  if(!params.customer) return {customerId:null, customerName:''};
  if(!on(h.features,'customers')) return {error:'Seznam zákazníků je vypnutý. Zakázku jsem nezaložil.'};
  const result = await customersGet(env, m, h, '/api/customers?q='+encodeURIComponent(String(params.customer).slice(0,100)));
  if(!result.ok) return {error:blocked(result)||'Zákazníky se nepodařilo načíst. Zakázku jsem nezaložil.'};
  const needle = String(params.customer).toLocaleLowerCase('cs');
  const list = (result.data.customers||[]).filter(customer=>customer.name.toLocaleLowerCase('cs').includes(needle));
  if(!list.length) return {error:`Zákazníka „${params.customer}“ jsem nenašel. Nejdřív ho přidejte. Zakázku jsem nezaložil.`};
  if(list.length>1) return {error:'Vyhovuje víc zákazníků: '+list.slice(0,4).map(customer=>customer.name).join(', ')+'. Zakázku jsem nezaložil.'};
  return {customerId:list[0].id, customerName:list[0].name};
}

async function findPlannedCustomer(env, m, h, plan){
  if(plan?.customerId){
    const one = await customersGet(env, m, h, '/api/customers/'+encodeURIComponent(plan.customerId));
    if(!one.ok||!one.data.customer) return {error:'Zákazník z konceptu už není dostupný. Zakázku jsem nezaložil.'};
    const row = one.data.customer, place = (row.addresses||[])[0]||{};
    return {customerId:row.id, customerName:row.name, customerAddressId:plan.customerAddressId||place.id||null, address:plan.address||place.address||'', city:plan.city||place.city||''};
  }
  if(!plan?.customer) return {error:'Napište, u kterého zákazníka zakázka je. Nic jsem nevymyslel ani neuložil.'};
  if(!on(h.features,'customers')) return {error:'Seznam zákazníků je vypnutý. Zakázku jsem nezaložil.'};
  const queries = [...new Set([String(plan.customer).slice(0,40), String(plan.customerStem||nameStem(plan.customer)).slice(0,40)].filter(Boolean))];
  let rows = [];
  for(const query of queries){
    const found = await customersGet(env, m, h, '/api/customers?q='+encodeURIComponent(query));
    if(!found.ok) return {error:blocked(found)||'Zákazníky se nepodařilo načíst. Zakázku jsem nezaložil.'};
    rows.push(...(found.data.customers||[]));
  }
  let unique = [...new Map(rows.map(customer=>[customer.id, customer])).values()].filter(customer=>customerHit(plan.customer, customer.name));
  if(!unique.length){
    const all = await customersGet(env, m, h, '/api/customers');
    if(!all.ok) return {error:blocked(all)||'Zákazníky se nepodařilo načíst. Zakázku jsem nezaložil.'};
    unique = (all.data.customers||[]).filter(customer=>customerHit(plan.customer, customer.name));
  }
  if(!unique.length) return {error:`Zákazníka „${plan.customer}“ jsem v evidenci nenašel. Zakázku jsem nezaložil.`};
  if(unique.length>1) return {error:'Vyhovuje víc zákazníků: '+unique.slice(0,4).map(customer=>customer.name).join(', ')+'. Upřesněte jméno. Zakázku jsem nezaložil.'};
  const row = unique[0], place = (row.addresses||[])[0]||{};
  return {customerId:row.id, customerName:row.name, customerAddressId:place.id||null, address:place.address||'', city:place.city||''};
}
async function planJob(env, m, h, params, today, options){
  if(!manager(m)) return {reply:'Vícedenní zakázku zakládá vlastník nebo správce. Nic jsem neuložil.'};
  if(options.preview) return {reply:'V náhledu role zakázku nezakládám.'};
  if(Array.isArray(params.terms)) return commitPlan(env, m, h, params);
  const plan = params.base ? revisePlan(params.base, params.text) : planWork(params.text, today);
  if(!plan) return {reply:'Tomuhle plánu nerozumím. Zakázku jsem nezaložil.'};
  const customer = await findPlannedCustomer(env, m, h, plan);
  if(customer.error) return {reply:customer.error};
  Object.assign(plan, {customerId:customer.customerId, customerName:customer.customerName, customer:customer.customerName, customerStem:nameStem(customer.customerName), customerAddressId:customer.customerAddressId, address:customer.address, city:customer.city});
  const members = await env.DB.prepare("SELECT user_id AS id, name FROM members WHERE EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin'))").bind(m.user_id).all();
  const wanted = [...new Set(plan.terms.flatMap(term=>term.people||[]))];
  const matched = wanted.length?matchPeople(wanted, members.results||[]):{resolved:[], ambiguous:[]};
  const byStem = new Map(matched.resolved.map(person=>[nameStem(person.query), person]));
  const unresolved = wanted.filter(name=>!byStem.has(nameStem(name))&&!matched.ambiguous.some(item=>item.query===name));
  const terms = plan.terms.map(term=>({date:term.date, start:term.start, end:term.end, note:term.note||'', names:[...(term.people||[])], people:(term.people||[]).map(person=>byStem.get(nameStem(person))?.id).filter(Boolean), status:'planned'}));
  const firstDate = terms[0].date, lastDate = terms[terms.length-1].date;
  const listed = wanted.length?await jobsGet(env, m, h, `/api/jobs?state=active&order=schedule&from=${firstDate}&to=${lastDate}`):{ok:true, data:{jobs:[]}};
  const collisions = listed.ok?planCollisions(plan, (listed.data.jobs||[]).map(job=>({title:job.title, dueDate:job.dueDate, assignedNames:String(job.assignedName||'').split(',').map(name=>name.trim()).filter(Boolean), termDates:(job.terms||[]).map(term=>term.date)}))):[];
  const questions = [];
  if(!wanted.length) questions.push('Kdo bude na zakázce pracovat? Lze je zadat pro všechny dny, nebo jinak pro každý den.');
  else if(unresolved.length||matched.ambiguous.length) questions.push('Jméno není jednoznačné. '+matched.ambiguous.map(item=>item.options.length?`${item.query}: ${item.options.join(', ')}`:`${item.query} v týmu není`).concat(unresolved.map(name=>`${name} v týmu není`)).join('; ')+'.');
  if(plan.askMaterial) questions.push('Jaký materiál je potřeba koupit a co už máte?');
  if(!customer.address) questions.push('Adresu u zákazníka v evidenci nevidím. Doplňte ji do konceptu.');
  const namesUnclear = unresolved.length>0 || matched.ambiguous.length>0;
  const warning = collisions.length?` Kolize: ${collisions.slice(0,4).map(item=>`${item.person} ${item.date} už má „${item.title}“`).join('; ')}.`:'';
  const summary = `${planSummary(plan)}${warning}${questions.length?' '+questions.join(' '):''}${namesUnclear?' Upřesněte jména, nic jsem neuložil.':' Zakázka se uloží až po potvrzení.'}`;
  const concept = {title:plan.title, customerName:customer.customerName, address:customer.address, city:customer.city, terms:plan.terms, materials:plan.materials, askMaterial:plan.askMaterial, notes:''};
  const planContext = {plan, customerName:customer.customerName};
  if(namesUnclear) return {reply:summary, concept, context:planContext};
  const stored = {operationId:crypto.randomUUID(), title:plan.title, discipline:(m._workspace&&m._workspace.selectedDiscipline&&m._workspace.selectedDiscipline!=='all')?m._workspace.selectedDiscipline:((m._workspace&&m._workspace.disciplines&&m._workspace.disciplines[0])||null), customerId:customer.customerId, customerName:customer.customerName, customerAddressId:customer.customerAddressId, address:customer.address, city:customer.city, terms, materials:plan.materials};
  const confirm = await propose(env, m, {intent:'jobs.plan', params:stored}, summary);
  return {reply:summary, confirm, concept, context:planContext};
}
async function commitPlan(env, m, h, params){
  const id = 'plan-'+String(params.operationId||crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g,'').slice(0, 80);
  const first = params.terms[0];
  if(!first||params.terms.some(term=>!Array.isArray(term.people)||!term.people.length)) h.fail(400,'Doplňte pracovníka ke každému dni. Nic jsem neuložil.');
  const ids = [...new Set(params.terms.flatMap(term=>term.people))];
  const before = await env.DB.prepare('SELECT id FROM jobs WHERE id=? AND deleted=0').bind(id).first();
  if(before) return {reply:`Zakázka „${params.title}“ už je uložená. Podruhé jsem ji nezaložil.`, cards:[{type:'job', id, title:params.title||'Zakázka', subtitle:params.customerName||'', openLabel:'Otevřít zakázku'}], mutated:'jobs', context:{jobId:id, customerName:params.customerName||''}};
  const materialNote = (params.materials||[]).map(item=>'Materiál: '+item.name+' '+item.quantity+' '+item.unit).join('\n');
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+id,'PUT',{
    version:0, title:params.title, jobType:'installation', status:'planned', incompleteReason:'',
    description:[params.description||params.terms.map(term=>`${term.date} ${term.start}–${term.end} ${(term.names||[]).join(', ')}`).join('\n'), materialNote].filter(Boolean).join('\n'),
    dueDate:first.date, address:params.address||'', city:params.city||'', customerAddressId:params.customerAddressId||null,
    customerId:params.customerId, customerName:params.customerName,
    assignedTo:ids[0]||'', assignedTos:ids, terms:params.terms,
    discipline:params.discipline||null, gardenId:null, startTime:'', endTime:'', defectIds:[], plannedStart:'', estimatedMinutes:null,
    arrivalWindowStart:'', arrivalWindowEnd:'', legacyTimeMeaning:'unknown', allowOverlaps:false, previewRevision:0
  }, h._headers), env, m, h));
  if(!result.ok) h.fail(400, result.data.error||'Zakázku se nepodařilo vytvořit. Nic dalšího jsem neuložil.');
  const savedTerms = await env.DB.prepare('SELECT count(*) AS n FROM job_terms WHERE job_id=?').bind(id).first();
  if((savedTerms?.n||0)!==params.terms.length){
    await env.DB.batch([env.DB.prepare('DELETE FROM job_terms WHERE job_id=?').bind(id), env.DB.prepare('UPDATE jobs SET deleted=1, version=version+1 WHERE id=? AND deleted=0').bind(id)]);
    h.fail(400,'Termíny se neuložily společně se zakázkou. Nic jsem nenechal rozdělené.');
  }
  if(params.materials?.length){
    const note = params.materials.map(item=>`${item.name} ${item.quantity} ${item.unit} (${item.readiness==='on_hand'?'máme':'k nákupu'})`).join('; ').slice(0, 2000);
    const material = await callJson(()=>handleServiceWork(write('/api/jobs/'+id+'/service','PUT',{
      operationId:(id+'material').replace(/[^a-zA-Z0-9]/g,'').slice(0, 80), version:result.data.job.version,
      materialStatus:params.materials.some(item=>item.readiness!=='on_hand')?'missing':'checked', materialNote:note
    }, h._headers), env, {waitUntil(){}}, m, h));
    if(!material.ok){
      await env.DB.batch([env.DB.prepare('DELETE FROM job_terms WHERE job_id=?').bind(id), env.DB.prepare('UPDATE jobs SET deleted=1, version=version+1 WHERE id=? AND deleted=0').bind(id)]);
      h.fail(400, material.data.error||'Materiál se nepodařilo uložit. Zakázku jsem neponechal.');
    }
  }
  return {reply:`Zakázka „${params.title}“ je jedna, s ${params.terms.length} termíny od ${first.date}${params.address?' na adrese '+params.address:''}. Materiál ${params.materials?.length?'je u zakázky uložený a neobjednaný':'se neobjednává'}.`, cards:[{type:'job', id, title:params.title||'Zakázka', subtitle:[params.customerName, params.address].filter(Boolean).join(' · '), status:'planned', statusLabel:'plánovaná', openLabel:'Otevřít zakázku'}], mutated:'jobs', context:{jobId:id, customerName:params.customerName||''}};
}

async function allAssistantCustomers(env,m,h){
  let cursor=null,rows=[];
  for(let page=0;page<20;page++){
    const result=await customersGet(env,m,h,'/api/customers'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
    if(!result.ok) return {error:blocked(result)||'Zákazníky se nepodařilo načíst.'};
    rows.push(...(result.data.customers||[]));
    cursor=result.data.nextCursor;
    if(!cursor) return {rows};
  }
  return {error:'Seznam zákazníků je příliš rozsáhlý. Použijte evidenci zákazníků.'};
}

async function updateCustomer(env,m,h,params,options){
  if(!manager(m)||options.preview||!on(h.features,'customers')) return {reply:'Zákazníka může upravit správce mimo náhled role.'};
  let id=params.id||(params.current?options.context?.customerId:'');
  if(!id&&!params.current){
    const existing=await allAssistantCustomers(env,m,h);
    if(existing.error) return {reply:existing.error};
    const {matches}=matchAssistantNames(params.query,existing.rows);
    if(matches.length!==1) return {reply:matches.length?'Našel jsem více zákazníků. Upřesněte jméno.':'Zákazníka jsem nenašel.'};
    id=matches[0].id;
  }
  if(!id) return {reply:'Nejdříve vyhledejte zákazníka.'};
  const loaded=await customersGet(env,m,h,'/api/customers/'+encodeURIComponent(id));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zákazníka nelze načíst.'};
  const customer=loaded.data.customer;
  if(!options.propose&&customer.version!==params.version) return {reply:'Zákazníka mezitím někdo změnil. Zadejte úpravu znovu.'};
  const {phone,email,address,city}=params.patch||{};
  if(phone&&!/^\+?[0-9 ()-]{3,50}$/.test(phone)||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||city&&!address) return {reply:'Kontaktní údaje nejsou platné. Nic jsem nezměnil.'};
  const phones=[...(customer.phones||[])],addresses=[...(customer.addresses||[])];
  const changes=[];
  if(phone&&!phones.some(p=>p.number.replace(/\D/g,'')===phone.replace(/\D/g,''))){phones.push({id:crypto.randomUUID(),number:phone,label:''});changes.push('přidat telefon '+phone);}
  if(address&&!addresses.some(a=>foldHint(a.address)===foldHint(address)&&foldHint(a.city)===foldHint(city))){addresses.push({id:crypto.randomUUID(),address,city:city||'',label:''});changes.push('přidat adresu '+[address,city].filter(Boolean).join(', '));}
  if(email&&email!==customer.email) changes.push('změnit e-mail '+(customer.email||'(nevyplněný)')+' → '+email);
  if(!changes.length) return {reply:'Tyto údaje už zákazník má. Nic jsem nezměnil.',customer:{id,name:customer.name}};
  if(phones.length>20||addresses.length>20) return {reply:'Překročen limit 20 kontaktů nebo adres. Nic jsem nezměnil.'};
  const summary=`U zákazníka „${customer.name}“: ${changes.join('; ')}? Ostatní údaje zůstanou beze změny.`;
  if(options.propose) return {reply:summary,customer:{id,name:customer.name},confirm:await propose(env,m,{intent:'customers.update',params:{id,version:customer.version,patch:params.patch}},summary)};
  const result=await callJson(()=>handleCustomers(write('/api/customers/'+id,'PUT',{version:customer.version,name:customer.name,email:email||customer.email,phones,addresses},h._headers),env,m,h));
  if(!result.ok) return {reply:result.data.error||'Zákazníka se nepodařilo upravit.'};
  return {reply:`Údaje zákazníka „${customer.name}“ byly upraveny.`,mutated:'customers',customer:{id,name:customer.name}};
}

async function createJob(env, m, h, params, today, tomorrow, options){
  if(!manager(m)) return {reply:'Novou zakázku zakládá vlastník nebo správce.'};
  if(options.preview) return {reply:'V náhledu role zakázku nezakládám.'};
  const dueDate = params.dueDate==='tomorrow'?tomorrow:(params.dueDate||(params.when==='tomorrow'?tomorrow:today));
  const title = String(params.title||'Nová zakázka').slice(0,120);
  params={...params,customerQuery:params.customerQuery||params.customer||''};
  let customer=null;
  if(params.currentCustomer||params.customerQuery||params.customerId){
    if(!on(h.features,'customers')) return {reply:'Evidence zákazníků je vypnutá.'};
    const id=params.customerId||(params.currentCustomer?options.context?.customerId:null);
    if(id){
      const loaded=await customersGet(env,m,h,'/api/customers/'+encodeURIComponent(id));
      if(!loaded.ok) return {reply:blocked(loaded)||'Zákazníka se nepodařilo načíst.'};
      customer=loaded.data.customer;
    }else if(params.currentCustomer) return {reply:'Nejdříve vyhledejte konkrétního zákazníka.'};
    else {
      const existing=await allAssistantCustomers(env,m,h);
      if(existing.error) return {reply:existing.error};
      const name=params.customer||params.customerQuery;
      const checked=matchAssistantNames(foldCzech(name).split(' ').map(nameStem).join(' '),existing.rows);
      const matches=checked.matches.length?checked.matches:assistantGrammaticalNames(name,existing.rows);
      if(matches.length!==1){
        if(matches.length>1&&options.propose&&!options.batch){
          const choices=matches.slice(0,10).map(c=>({id:c.id,name:c.name}));
          const draftId=await storeDraft(env,m,'jobCustomer',{job:{...params,dueDate},choices});
          return {reply:'Našel jsem více zákazníků. Vyberte číslo nebo přesné jméno: '+choices.map((c,i)=>(i+1)+'. '+c.name).join(', '),draftId};
        }
        return {reply:matches.length?'Našel jsem více zákazníků. Upřesněte jméno v samostatném příkazu: '+matches.map(c=>c.name).join(', '):'Zákazníka jsem nenašel. Zakázku jsem nevytvořil.'};
      }

      customer=matches[0];
    }
  }
  let garden=null, address=null;
  if(customer){
    const detail=await customersGet(env,m,h,'/api/customers/'+encodeURIComponent(customer.id));
    if(!detail.ok) return {reply:blocked(detail)||'Zákazníka nelze načíst.'};
    const gardens=detail.data.customer?.gardens||[], addresses=detail.data.customer?.addresses||[];
    if(params.gardenId||params.gardenQuery){
      const matches=gardens.filter(g=>params.gardenId?g.id===params.gardenId:foldHint(g.name)===foldHint(params.gardenQuery));
      if(matches.length!==1) return {reply:'Upřesněte zahradu: '+gardens.map(g=>g.name).join(', ')};
      garden=matches[0];
    }else if(gardens.length>1) return {reply:'Zákazník má více zahrad. Doplňte ; zahrada NÁZEV: '+gardens.map(g=>g.name).join(', ')};
    if(params.customerAddressId||params.addressQuery){
      const matches=addresses.filter(a=>params.customerAddressId?a.id===params.customerAddressId:foldHint(a.address)===foldHint(params.addressQuery));
      if(matches.length!==1) return {reply:'Upřesněte adresu: '+addresses.map(a=>a.address).join(', ')};
      address=matches[0];
    }
  }else if(params.gardenQuery||params.addressQuery) return {reply:'Nejdříve vyberte zákazníka.'};
  let assignedTos=Array.isArray(params.assignedTos)?[...params.assignedTos]:[],assignedNames=Array.isArray(params.assignedNames)?[...params.assignedNames]:[];
  if(params.person){
    const team=await jobsGet(env,m,h,'/api/jobs/people');
    if(!team.ok)return {reply:blocked(team)||'Pracovníky nelze načíst.'};
    const matches=assistantPersonMatches(params.person,team.data.people||[]);
    if(matches.length!==1)return {reply:'Pracovníka nelze jednoznačně vybrat. Upřesněte jméno.'};
    if(!assignedTos.includes(matches[0].id)){assignedTos.push(matches[0].id);assignedNames.push(matches[0].name);}
  }
  const startTime=params.startTime||'',endTime=params.endTime||'';
  if(startTime&&!endTime&&options.propose){
    const reply='V kolik má zakázka skončit? Doplňte konec, aby šlo zkontrolovat souběh zakázek.';
    if(options.batch)return {reply};
    return {reply,draftId:await storeDraft(env,m,'jobNatural',{title,dueDate,startTime,endTime,assignedTos,assignedNames,naturalDraft:true,...(customer?{customerId:customer.id}:{}),...(garden?{gardenId:garden.id}:{}),...(address?{customerAddressId:address.id}:{})})};
  }
  const planned=startTime&&endTime?{plannedStart:startTime,estimatedMinutes:(Number(endTime.slice(0,2))*60+Number(endTime.slice(3)))-(Number(startTime.slice(0,2))*60+Number(startTime.slice(3)))}:{};
  const summary = `Vytvořit zakázku „${title}“${customer?' pro '+customer.name:''} na ${dueDate}${startTime?' v '+startTime+(endTime?'–'+endTime:''):''}${garden?' · zahrada '+garden.name:''}${address?' · adresa '+address.address:''}? ${assignedNames.length?'Pracovníci: '+assignedNames.join(', ')+'.':'Bude plánovaná a bez přiřazení, dokud ji neupravíte.'}`;
  if(options.propose){
    const discipline = m._workspace?.selectedDiscipline&&m._workspace.selectedDiscipline!=='all'?m._workspace.selectedDiscipline:m._workspace?.disciplines?.[0];
    const confirm = await propose(env, m, {intent:'jobs.create', params:{title, dueDate, startTime,endTime, assignedTos,assignedNames,discipline:discipline||null,...(customer?{customerId:customer.id}:{}),...(garden?{gardenId:garden.id}:{}),...(address?{customerAddressId:address.id}:{})}}, summary);
    return {reply:summary, confirm};
  }
  const id = crypto.randomUUID();
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+id,'PUT',{
    version:0, title, jobType:'service', status:'planned', incompleteReason:'', description:'Vytvořeno z pracovního asistenta.',
    dueDate,startTime,endTime,...planned, customerName:customer?.name||'', ...(customer?{customerId:customer.id}:{}), ...(garden?{gardenId:garden.id}:{}), ...(address?{customerAddressId:address.id}:{}), assignedTo:assignedTos[0]||'', assignedTos, ...(params.discipline?{discipline:params.discipline}:{})
  }, h._headers), env, m, h));
  if(!result.ok) return {reply:result.data.error||'Zakázku se nepodařilo vytvořit.'};
  return {reply:`Zakázka „${result.data.job?.title||title}“ je založená na ${dueDate}.`, mutated:'jobs',job:{id,title}};
}

async function createCustomer(env,m,h,params,options){
  if(!manager(m)||options.preview||!on(h.features,'customers')) return {reply:'Zákazníka může vytvořit správce v povolené evidenci mimo náhled role.'};
  const {name,phone='',email='',address='',city=''}=params;
  if(!name||name.length>160||city&&!address||phone&&!/^\+?[0-9 ()-]{3,50}$/.test(phone)||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return {reply:'Doplňte platné jméno a kontaktní údaje. Město uvádějte spolu s adresou. Nic jsem neuložil.'};
  const existing=await allAssistantCustomers(env,m,h);
  if(existing.error) return {reply:existing.error};
  const duplicate=existing.rows.find(c=>foldHint(c.name)===foldHint(name)||email&&c.email?.toLowerCase()===email.toLowerCase()||phone&&(c.phones||[]).some(p=>p.number.replace(/\D/g,'')===phone.replace(/\D/g,'')));
  if(duplicate) return {reply:`Podobný zákazník už existuje a je už v evidenci: ${customerCard(duplicate,false)}. Nic jsem neuložil.`};
  if(options.propose){
    const summary=`Vytvořit zákazníka „${name}“${phone?' · '+phone:''}${email?' · '+email:''}${address?' · '+[address,city].filter(Boolean).join(', '):''}? Chybějící údaje zůstanou prázdné.`;
    return {reply:summary,confirm:await propose(env,m,{intent:'customers.create',params:{name,phone,email,address,city}},summary)};
  }
  const id=crypto.randomUUID();
  const result=await callJson(()=>handleCustomers(write('/api/customers/'+id,'PUT',{version:0,name,email,irrigationOrigin:'unknown',phones:phone?[{id:crypto.randomUUID(),number:phone,label:''}]:[],addresses:address?[{id:crypto.randomUUID(),address,city,label:''}]:[]},h._headers),env,m,h));
  if(!result.ok) return {reply:result.data.error||'Zákazníka se nepodařilo vytvořit.'};
  return {reply:`Zákazník „${name}“ je založený.`,mutated:'customers',customer:{id,name}};
}

async function attendanceIntent(env, m, h, intent, params, today){
  const month = params.month||today.slice(0,7);
  const people = await attendanceGet(env, m, h, `/api/attendance?month=${month}`+(manager(m)?'&userId=all':''));
  const error = blocked(people, 'Docházku se nepodařilo načíst.');
  if(error) return {reply:error};
  let userId = m.user_id, userName = m.name;
  if(params.person){
    const employees = people.data.employees||[{id:m.user_id, name:m.name}];
    const hits=assistantReadPerson(params.person,employees);
    if(!hits.length) return {reply:manager(m)?`Pracovníka „${params.person}“ v docházce nevidím.`:'Můžete zobrazit jen vlastní docházku.'};
    if(hits.length>1) return {reply:'Vyhovuje víc lidí: '+hits.map(person=>person.name).join(', ')+'.'};
    userId = hits[0].id; userName = hits[0].name;
    if(!manager(m)&&userId!==m.user_id) return {reply:'Můžete zobrazit jen vlastní docházku.'};
  }
  const period = params.period||'month';
  const range = period==='week'?weekRange(today):period==='lastWeek'?weekRange(addDays(today,-7)):period==='yesterday'?{start:addDays(today,-1),end:addDays(today,-1)}:period==='today'?{start:today,end:today}:null;
  const months = range?[...new Set([range.start.slice(0,7),range.end.slice(0,7)])]:[month];
  let shifts = [];
  for(const value of months){
    const page = value===month?people:await attendanceGet(env,m,h,`/api/attendance?month=${value}&userId=${encodeURIComponent(manager(m)&&intent==='attendance.report'&&!params.person&&!params.self?'all':userId)}`);
    if(!page.ok) return {reply:blocked(page)||'Docházku se nepodařilo načíst.'};
    shifts = shifts.concat((page.data.shifts||[]).filter(shift=>shift.userId===userId||(intent==='attendance.report'&&!params.person&&manager(m))));
  }
  const unique = [...new Map(shifts.map(shift=>[shift.id, shift])).values()];
  const accepted=shift=>shift.suspendedAt==null&&(!shift.reviewState||shift.reviewState==='approved');
  const own = unique.filter(shift=>shift.userId===userId);
  const included=own.filter(accepted);
  let total = 0;
  if(range){
    const start = attendanceInstant(range.start+'T00:00'), end = attendanceInstant(addDays(range.end,1)+'T00:00'), now = Date.now();
    for(const shift of included){
      const stop = shift.endAt==null?now:shift.endAt;
      total += Math.max(0, Math.min(stop, end)-Math.max(shift.startAt, start));
    }
  }else{
    const row = (people.data.summary||[]).find(item=>item.userId===userId);
    total = row?.durationMs||0;
  }
  const label = period==='week'?'tento týden':period==='lastWeek'?'minulý týden':period==='yesterday'?'včera':period==='today'?'dnes':month;
  const caution = attendanceCaution(included, range, total);
  const reportScope=intent==='attendance.report'&&!params.person&&!params.self&&manager(m)?unique:own;
  const reviewNote=reportScope.some(shift=>!accepted(shift)&&(!range||
    (shift.endAt??shift.suspendedAt??Date.now())>attendanceInstant(range.start+'T00:00')&&shift.startAt<attendanceInstant(addDays(range.end,1)+'T00:00')))?' Neschválené směny se do součtu nezapočítaly.':'';
  const sentence = `${userName}: ${attendanceHours(total)} (${label}).${caution}`;
  if(intent==='attendance.report'){
    if(range){
      const startAt = attendanceInstant(range.start+'T00:00'), endAt = attendanceInstant(addDays(range.end,1)+'T00:00'), now = Date.now();
      const byUser = new Map();
      for(const shift of reportScope.filter(accepted)){
        const stop = shift.endAt==null?now:shift.endAt;
        const slice = Math.max(0, Math.min(stop, endAt)-Math.max(shift.startAt, startAt));
        const row = byUser.get(shift.userId)||{userName:shift.userName, durationMs:0};
        row.durationMs += slice;
        byUser.set(shift.userId, row);
      }
      const rows = params.person?[{userName, durationMs:total}]:[...byUser.values()];
      const body = rows.map(row=>`• ${row.userName}: ${attendanceHours(row.durationMs||0)}`).join('\n')||sentence;
      return {reply:`Pracovní výkaz ${label}\n${body}\nOtevřená směna se počítá jen do teď.${params.person||!manager(m)?caution:''}${reviewNote}`};
    }
    const rows = manager(m)&&!params.person&&!params.self?(people.data.summary||[]):[{userName, durationMs:total}];
    const body = rows.map(row=>`• ${row.userName}: ${attendanceHours(row.durationMs||0)}`).join('\n')||sentence;
    return {reply:`Pracovní výkaz ${label}\n${body}\nOtevřené směny se do součtu uzavřených hodin nepočítají.${reviewNote}`};
  }
  return {reply:sentence+reviewNote};
}

function customerCard(customer, contact){
  const phones = (customer.phones||[]).map(phone=>phone.number).filter(Boolean).join(', ')||'telefon není vyplněný';
  const addresses = (customer.addresses||[]).map(address=>[address.address, address.city].filter(Boolean).join(', ')).filter(Boolean).join('; ');
  const cities = [...new Set((customer.addresses||[]).map(a=>a.city).filter(Boolean))].join(', ');
  const base = `${customer.name}${cities?' · '+cities:''}${customer.email?' · '+customer.email:''}`;
  return contact?`${base}\n${phones}${addresses?'\n'+addresses:''}`:base;
}
async function customerResultCards(env, m, h, list, matchedAddresses){
  const cards = [];
  for(const customer of list.slice(0,4)){
    const address = matchedAddresses?.get(customer.id)||(customer.addresses||[])[0]||{};
    const place = [address.city, address.address].filter(Boolean).join(' · ');
    let active = null;
    if(on(h.features,'jobs')){
      const visits = await jobsGet(env, m, h, '/api/jobs?state=active&q='+encodeURIComponent(String(customer.name||'').slice(0,80)));
      if(visits.ok) active = (visits.data.jobs||[]).filter(job=>job.customerId===customer.id).length;
    }
    cards.push({type:'customer', id:customer.id, title:customer.name, subtitle:place, meta:(customer.disciplines||[]).filter(Boolean).join(', '), count:active, countLabel:jobCountLabel(active), openLabel:'Otevřít zákazníka'});
  }
  return cards;
}
async function customerIntent(env, m, h, intent, params, options={}){
  if(intent==='customers.tariffs'&&!on(h.features,'subscriptions')) return {reply:'Předplatné a tarify jsou v nastavení firmy vypnuté.'};
  const query = params.query||'';
  if((intent==='customers.search'||intent==='customers.contact'||intent==='customers.history')&&!query&&!params.current) return {reply:'Napište jméno zákazníka.'};
  if(params.current&&!options.context?.customerId) return {reply:'Nejdříve vyhledejte konkrétního zákazníka.'};
  const result = await customersGet(env,m,h,params.current?'/api/customers/'+encodeURIComponent(options.context.customerId):'/api/customers'+(query?`?q=${encodeURIComponent(query.slice(0,100))}`:''));
  const error = blocked(result);
  if(error) return {reply:error};
  let list = params.current?(result.data.customer?[result.data.customer]:[]):result.data.customers||[];
  const wantedPlace = params.placeQuery ? foldCzech(params.placeQuery).split(' ').filter(token=>!['v','ve','ulice','ulici','ul'].includes(token)).join(' ') : '';
  const matchedAddresses=new Map();
  if(query&&intent!=='customers.tariffs'&&(params.placeQuery||!/[@0-9]/.test(query)||result.data.nextCursor||!list.length)){
    // Search only records returned by the normal permission-scoped API.
    let cursor = null, pageCount = 0, candidates = [];
    do {
      const page = await customersGet(env,m,h,'/api/customers'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
      if(!page.ok) return {reply:blocked(page)||'Zákazníky se nepodařilo načíst.'};
      candidates.push(...(page.data.customers||[]));
      cursor = page.data.nextCursor;
      pageCount++;
    } while(cursor&&pageCount<20);
    if(cursor) return {reply:'Seznam zákazníků je příliš rozsáhlý. Zadejte přesnější jméno nebo kontakt.'};
    const normal=/^[p{L} '’-]+$/u.test(query)?foldCzech(query).split(' ').map(nameStem).join(' '):query;
    const exact=candidates.filter(customer=>foldCzech(customer.name)===foldCzech(query));
    if(params.placeQuery){
      // A street can only narrow an independently matched name. Match all
      // address evidence together, never across two addresses or contacts.
      const names=exact.length?exact:assistantGrammaticalNames(query,candidates);
      list=names.filter(customer=>{
        const found=(customer.addresses||[]).find(a=>wantedPlace&&(' '+foldCzech([a.address,a.city].filter(Boolean).join(' '))+' ').includes(' '+wantedPlace+' '));
        if(found)matchedAddresses.set(customer.id,found);
        return !!found;
      });
      if(!list.length)return {reply:'Jméno a adresu jsem v dostupných záznamech nedokázal spojit. Upřesněte ulici, číslo domu nebo obec.'};
    }else{
      // Legacy free-text lookup may contain a name and a street without an
      // explicit separator. Evaluate each saved address as a separate unit.
      const variants=candidates.flatMap(customer=>{
        const fields=[customer.name,customer.email,...(customer.phones||[]).map(x=>x.number)];
        const addresses=customer.addresses||[];
        return addresses.length?addresses.map(a=>({customer,fields:[...fields,[a.address,a.city].filter(Boolean).join(' ')]})):[{customer,fields}];
      });
      const matched=matchAssistantNames(normal,variants,item=>item.fields);
      const unique=rows=>[...new Map(rows.map(({customer})=>[customer.id,customer])).values()];
      list=exact.length?exact:matched.matches.length?unique(matched.matches):assistantGrammaticalNames(query,candidates);
      if(!list.length&&matched.suggestions.length) return {reply:'Myslíte některého z těchto zákazníků?\n'+lines(unique(matched.suggestions),c=>`• ${c.name}`,'')+'\nZadejte přesné jméno.'};
    }
  }
  if(!list.length) return {reply:`Zákazníka „${query}“ nevidím, nebo k němu nemáte přístup.`};
  if(intent==='customers.search'){const page = pageOf(options);return {cards:await customerResultCards(env,m,h,list.slice(page*8,page*8+8),matchedAddresses),...listAnswer((list.length===1?'Našel jsem 1 zákazníka.\n':'Našel jsem víc zákazníků. Kterého máte na mysli?\n')+lines(list, customer=>`• ${customerCard(customer,false)}`, '', page*8), list, page*8),...(list.length===1&&page===0?{customer:{id:list[0].id,name:list[0].name}}:{})};}
  if(list.length>1&&intent!=='customers.tariffs') return {reply:'Vyhovuje víc zákazníků. Kterého máte na mysli?\n'+lines(list, customer=>`• ${customerCard(customer,false)}`, '')};
  const customer = list[0];
  if(intent==='customers.contact') return {reply:customerCard(customer, true),customer:{id:customer.id,name:customer.name},context:{customerId:customer.id,customerName:customer.name},cards:await customerResultCards(env,m,h,[customer])};
  if(intent==='customers.history'){
    const visits = await jobsGet(env,m,h,`/api/jobs?state=all&q=${encodeURIComponent(customer.name.slice(0,100))}`);
    const subs = on(h.features,'subscriptions')?await subscriptionsGet(env,m,h,`/api/subscriptions?customerId=${encodeURIComponent(customer.id)}`):{ok:false,data:{}};
    const work = visits.ok?lines((visits.data.jobs||[]).filter(job=>job.customerId===customer.id), jobLine, 'Servisní zakázka k němu zatím není.'):'Zakázky se nepodařilo načíst.';
    const plans = subs.ok?(subs.data.subscriptions||[]).slice(0,5).map(item=>`• ${item.status||'předplatné'} ${item.customerName||customer.name}`).join('\n'):'';
    return {reply:`${customer.name}\n${work}${plans?'\nTarif / předplatné:\n'+plans:''}`,customer:{id:customer.id,name:customer.name},context:{customerId:customer.id,customerName:customer.name},cards:await customerResultCards(env,m,h,[customer])};
  }
  const subs = await subscriptionsGet(env,m,h,query?`/api/subscriptions?q=${encodeURIComponent(query.slice(0,100))}`:'/api/subscriptions?status=active');
  if(!subs.ok) return {reply:blocked(subs)||'Tarify se nepodařilo načíst.'};
  const rows = (subs.data.subscriptions||[]).slice(0,8);
  let catalog = '';
  if(manager(m)){
    const tariffs = await subscriptionsGet(env,m,h,'/api/tariffs');
    if(tariffs.ok) catalog = '\nKatalog tarifů:\n'+lines(tariffs.data.tariffs||[], tariff=>`• ${tariff.definition?.name||tariff.name||'Tarif'}${tariff.active===false?' (vypnutý)':''}`, 'Katalog je prázdný.');
  }
  return {reply:'Zákaznické tarify:\n'+lines(rows, item=>`• ${item.customerName||'Zákazník'} · ${item.status||'stav'}`, 'Aktivní předplatné jsem nenašel.')+catalog};
}

async function materialSearch(env, m, h, query){
  if(!query) return {reply:'Napište název nebo kód materiálu.'};
  const catalog=await assistantModernCatalog(env,m,h);
  if(catalog.error)return {reply:catalog.error};
  const found=assistantMaterialIdentity(query,catalog.items);
  const needle=foldCzech(query);
  const items=found.item?[found.item]:found.choices||catalog.items.filter(i=>i.active&&foldCzech(i.name+' '+i.sku).includes(needle));
  return {reply:'Materiál:\n'+lines(items,item=>`• ${item.name}${item.sku?' · '+item.sku:''} · ${item.unit} · ${item.catalogYear||2026}`,'V dostupném katalogu nic takového není.'),cards:materialCards(items)};
}

const MATERIAL_STATE = {unchecked:'nezkontrolovaný', checked:'zkontrolovaný', ready:'připravený', missing:'chybí'};
async function namedJob(env, m, h, params, options){
  if(!params.query&&options.context?.jobId){
    const loaded = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(options.context.jobId));
    if(!loaded.ok) return {error:blocked(loaded)||'Otevřenou zakázku se nepodařilo načíst.'};
    return {job:loaded.data.job};
  }
  const found = await findJobs(env, m, h, params.query||'');
  if(found.error) return {error:found.error};
  const picked = oneJob(found.jobs, params.query);
  if(picked.error) return {error:picked.error};
  if(picked.choices) return {error:'Našel jsem víc zakázek. Upřesněte název:\n'+lines(picked.choices, jobLine, '')};
  return {job:picked.job};
}
function protocolBody(current, report){
  return {operationId:crypto.randomUUID(), version:current.job.version, materialStatus:current.job.materialStatus||'unchecked', materialNote:current.job.materialNote||'', report};
}
function keptReport(current, patch){
  const report = current.report||{};
  return {date:report.date||pragueDate(new Date()), work:report.work||'', material:report.material||'', defects:report.defects||'', notes:report.notes||'', recommendations:report.recommendations||'', photoIds:report.photoIds||[], ...patch};
}
async function materialCommand(env, ctx, m, h, intent, params, today, tomorrow, options){
  if(intent==='materials.price' && params.catalog){
    const found = await catalogLookup(env, m, h, params.query||'');
    if(found.reply && !found.item) return {reply:found.reply};
    const item = found.item;
    if(!Number.isSafeInteger(item.priceMinor)) return {reply:`U „${item.name}“ v katalogu cenu nevidím. Částku jsem si nevymyslel.`};
    return {reply:`Katalogová cena „${item.name}“ je ${materialMoney(item.priceMinor, item.currency||'CZK')} za ${item.unit}. Do protokolu jsem nic nezapsal.`, cards:materialCards([item])};
  }
  if(intent==='materials.shopping'){
    const day = params.when==='today'?today:tomorrow;
    const result = await jobsGet(env,m,h,`/api/jobs?state=active&order=schedule&includeVisits=1&month=${day.slice(0,7)}&day=${day}`);
    if(!result.ok) return {reply:blocked(result)||'Zakázky se nepodařilo načíst.'};
    const rows = (result.data.jobs||[]).filter(job=>['missing','unchecked'].includes(job.materialStatus||'unchecked'));
    const totals=new Map(), missing=[];
    for(const job of rows.slice(0,30)){
      const detail=await serviceGet(env,ctx,m,h,job.id);
      const modern=await assistantFormMaterials(env,m,h,job.id);
      const items=modern.modern?modern.items:detail.ok?detail.data.report?.materialItems||[]:[];
      if(!items.length){missing.push(job.title);continue;}
      for(const item of items){
        const key=item.itemId+'|'+item.unit;
        const old=totals.get(key);
        if(old) old.quantity=Math.round((old.quantity+item.quantity)*1000)/1000;
        else totals.set(key,{name:item.name,unit:item.unit,quantity:item.quantity});
      }
    }
    const listed=[...totals.values()];
    return {reply:`Nákup a příprava na ${day} (evidované množství, nikoli stav skladu):\n`+lines(listed,item=>`• ${item.name}: ${item.quantity} ${item.unit}`,'Žádné vyplněné katalogové položky.')+(missing.length?'\nBez seznamu nebo nedostupné: '+missing.join(', '):'')+(rows.length>30?'\nPřehled zahrnuje prvních 30 zakázek.':'')};
  }
  const picked = await namedJob(env, m, h, params, options);
  if(picked.error) return {reply:picked.error};
  const service = await serviceGet(env, ctx, m, h, picked.job.id);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít.'};
  const current = service.data;
  const modern=await assistantFormMaterials(env,m,h,picked.job.id);
  if(!modern.forms.ok)return {reply:blocked(modern.forms)||'Výkaz nelze načíst.'};
  const existingMaterials=modern.modern?modern.items:current.report?.materialItems||[];
  if(intent==='materials.readiness'){
    const state = MATERIAL_STATE[current.job.materialStatus]||current.job.materialStatus||'neznámý';
    const items = existingMaterials;
    return {reply:`Materiál u „${current.job.title}“ je ${state}.${current.job.materialNote?' '+current.job.materialNote:''}${items.length?'\nV protokolu: '+items.map(item=>`${item.name} ${item.quantity} ${item.unit}`).join(', '):'\nV protokolu zatím žádná katalogová položka není.'}`};
  }
  if(intent==='materials.price'){
    const items = existingMaterials;
    if(!items.length) return {reply:`U „${current.job.title}“ není v protokolu materiál z katalogu, cenu tedy nepočítám.`};
    const totals = materialTotals(items).map(row=>materialMoney(row.amount, row.currency)).join(', ');
    return {reply:`Cena materiálu u „${current.job.title}“: ${totals}.\n`+items.map(materialSummary).join('\n')};
  }
  if(!writer(m)) return {reply:'Materiál do protokolu může zapsat pracovník nebo správce.'};
  if(options.preview) return {reply:'V náhledu role materiál nezapisuji.'};
  const internal=modern.modern?assistantEditableInternal(modern.forms.data):null;
  if(modern.modern&&!internal)return {reply:'Společný výkaz není rozepsaný nebo má potvrzenou spotřebu. Materiál upravte přímo ve výkazu. Nic jsem nezměnil.'};
  const catalog = modern.modern?await assistantModernCatalog(env,m,h,picked.job.discipline):await allAssistantMaterials(env,m,h);
  if(catalog.error) return {reply:catalog.error};
  const existing=existingMaterials;
  const reportLines=params.lines.map(line=>({...line,name:line.name.replace(/\s+(?:o prumeru|s prumerem|o velikosti|v rozmeru)\s+(?=\d)/g,' ')}));
  const plan=planMaterialLines(reportLines,catalog.items,line=>{
    const query=foldCzech(line.name);
    const exactExisting=catalog.items.filter(i=>i.active!==false&&(foldCzech(i.sku)===query||foldCzech(i.name)===query)&&existing.some(r=>r.itemId===i.id));
    if(exactExisting.length===1)return exactExisting[0];
    return null;
  });
  if(plan.error)return {reply:plan.error};
  const preview = plan.lines.map(line=>{
    const previous = existing.find(item=>item.itemId===line.itemId);
    const quantity = previous?Math.round((previous.quantity+line.quantity)*1000)/1000:line.quantity;
    return {...line,...(previous?{priceMinor:previous.priceMinor,currency:previous.currency,pricing:previous.pricing}:{}),quantity,previous:previous?.quantity||0};
  });
  const totals = materialTotals(preview).map(row=>materialMoney(row.amount, row.currency)).join(', ');
  const summary = `Přidat do protokolu „${current.job.title}“:\n`+preview.map(line=>`• ${line.name}: ${line.previous?`k ${line.previous} ${line.unit} přidat a bude `:''}${line.quantity} ${line.unit}`).join('\n')+(modern.modern?'\nCena se vypočítá podle ceníku výkazu. Uloží se až po potvrzení.':`\nCena po přidání ${totals}. Uloží se až po potvrzení.`);
  if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{jobId:current.job.id, lines:plan.lines,...(internal?{formId:internal.id,formVersion:internal.version,sourceVersion:modern.forms.data.source.version}: {})}}, summary)};
  return applyMaterialLines(env, ctx, m, h, {jobId:current.job.id, lines:plan.lines});
}
async function applyMaterialLines(env, ctx, m, h, params){
  if(!writer(m)) return {reply:'Materiál do protokolu může zapsat pracovník nebo správce.'};
  if(params.formId){
    const got=await assistantFormsGet(env,m,h,params.jobId);
    if(!got.ok)return {reply:blocked(got)||'Výkaz nelze načíst.'};
    const doc=assistantEditableInternal(got.data);
    if(!doc||doc.id!==params.formId||doc.version!==params.formVersion||got.data.source.version!==params.sourceVersion)return {reply:'Výkaz nebo společný podklad se mezitím změnil. Obnovte návrh.'};
    const q=doc.template.questions.find(q=>q.type==='materials');
    const merged=new Map(got.data.source.materials.map(line=>[line.itemId,{...line}]));
    for(const line of params.lines||[]){
      const previous=merged.get(line.itemId);
      if(previous)previous.quantity=Math.round((previous.quantity+line.quantity)*1000)/1000;
      else merged.set(line.itemId,{itemId:line.itemId,itemVersion:line.itemVersion,quantity:line.quantity});
    }
    const result=await callJson(()=>handleForms(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/forms/'+encodeURIComponent(doc.id),'PUT',{version:doc.version,sourceVersion:got.data.source.version,operationId:crypto.randomUUID(),answers:{...doc.answers,[q.id]:[...merged.values()]},submit:false},h._headers),env,m,h));
    if(!result.ok)return {reply:result.data.error||'Materiál se nepodařilo uložit. Nic dalšího jsem nezměnil.'};
    return {reply:`Materiál je v rozepsaném společném výkazu „${got.data.job.title}“. Spotřebu zatím nepotvrzuji.`,mutated:'jobs'};
  }
  const service = await serviceGet(env, ctx, m, h, params.jobId);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít.'};
  const current = service.data;
  const existing = (current.report?.materialItems||[]).map(line=>({itemId:line.itemId, itemVersion:line.itemVersion, quantity:line.quantity}));
  const merged = new Map(existing.map(line=>[line.itemId, {...line}]));
  for(const line of params.lines||[]){
    const previous = merged.get(line.itemId);
    if(previous) previous.quantity = Math.round((previous.quantity+line.quantity)*1000)/1000;
    else merged.set(line.itemId, {itemId:line.itemId, itemVersion:line.itemVersion, quantity:line.quantity});
  }
  const result = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/service','PUT', protocolBody(current, keptReport(current, {materialItems:[...merged.values()]})), h._headers), env, ctx, m, h));
  if(!result.ok) return {reply:result.data.error||'Materiál se nepodařilo uložit. Nic dalšího jsem nezměnil.'};
  const saved = result.data.report?.materialItems||[];
  const totals = saved.length?materialTotals(saved).map(row=>materialMoney(row.amount, row.currency)).join(', '):'';
  return {reply:`Materiál je v protokolu „${current.job.title}“.${totals?' Cena katalogových položek: '+totals+'.':''}`, mutated:'jobs'};
}
async function protocolCommand(env, ctx, m, h, intent, params, options){
  const picked = await namedJob(env, m, h, params, options);
  if(picked.error) return {reply:picked.error};
  const service = await serviceGet(env, ctx, m, h, picked.job.id);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít.'};
  const current = service.data;
  if(intent==='protocol.check'){
    const modern=await assistantFormMaterials(env,m,h,picked.job.id);
    if(!modern.forms.ok)return {reply:blocked(modern.forms)||'Výkaz nelze načíst.'};
    if(modern.modern){
      const docs=modern.forms.data.documents||[];
      const detail=docs.filter(d=>!['archived','approved','sent'].includes(d.reviewState)).slice(0,10).map(d=>{
        const progress=checklistProgress(d.template,d.answers||{});
        return '• '+d.template.name+': '+progress.completed+'/'+progress.total+' povinných polí'+(progress.missing.length?' — '+progress.missing.map(q=>q.label).join(', '):'');
      });
      return {reply:'Kontrola dokumentů zakázky „'+picked.job.title+'“:\n'+(detail.join('\n')||'Žádný rozepsaný dokument k doplnění.')+'\nPodmínky dokončení zkontrolujte v checklistu zakázky.',cards:jobCards([picked.job])};
    }
    const report = current.report;
    if(!report) return {reply:`U „${current.job.title}“ servisní protokol zatím není. Podpis ani fotografie tu nejsou.`};
    const gaps = [];
    if(!report.customerSignature) gaps.push('chybí podpis zákazníka');
    if(!(report.photoIds||[]).length) gaps.push('chybí fotografie');
    if(!report.work&&!report.notes) gaps.push('chybí popis práce');
    const state = report.documentState==='ready'?'připravený ke schválení':'rozpracovaný';
    return {reply:gaps.length?`Protokol „${current.job.title}“ je ${state}.\n`+gaps.map(gap=>'• '+gap).join('\n'):`Protokol „${current.job.title}“ má podpis, fotografie i popis. Stav: ${state}.`};
  }
  const note = String(params.note||'').trim().slice(0,1000);
  if(!note) return {reply:'Napište text závady nebo poznámky. Nic jsem nezapsal.'};
  if(!writer(m)) return {reply:'Do protokolu může psát pracovník nebo správce.'};
  if(options.preview) return {reply:'V náhledu role do protokolu nezapisuji.'};
  const field = params.field==='notes'?'notes':'defects';
  const label = field==='notes'?'poznámku':'závadu';
  const summary = `Do protokolu „${current.job.title}“ doplnit ${label}: „${note}“? Ostatní údaje protokolu zůstanou.`;
  if(options.propose) return {reply:summary, confirm:await propose(env, m, {intent, params:{jobId:current.job.id, field, note}}, summary)};
  return applyProtocolNote(env, ctx, m, h, {jobId:current.job.id, field, note});
}
async function applyProtocolNote(env, ctx, m, h, params){
  if(!writer(m)) return {reply:'Do protokolu může psát pracovník nebo správce.'};
  const service = await serviceGet(env, ctx, m, h, params.jobId);
  if(!service.ok) return {reply:blocked(service)||'Zakázku se nepodařilo otevřít.'};
  const current = service.data;
  const field = params.field==='notes'?'notes':'defects';
  const previous = current.report?.[field]||'';
  if(previous.includes(params.note)) return {reply:'Stejný text v protokolu už je. Podruhé ho nezapisuji.'};
  const result = await callJson(()=>handleServiceWork(write('/api/jobs/'+encodeURIComponent(params.jobId)+'/service','PUT', protocolBody(current, keptReport(current, {[field]:[previous, params.note].filter(Boolean).join('\n')})), h._headers), env, ctx, m, h));
  if(!result.ok) return {reply:result.data.error||'Do protokolu se nepodařilo zapsat. Ostatní údaje jsem neměnil.'};
  return {reply:`Text je v protokolu „${current.job.title}“. Protokol zůstává ke kontrole.`, mutated:'jobs'};
}

async function fileImport(env, m, h, body, preview){
  const file = body.file;
  if(!file||typeof file!=='object'||Array.isArray(file)||typeof file.text!=='string'||file.text.length>1000000) return {reply:'Soubor se nepodařilo přečíst. Pošlete textovou tabulku do 1 MB. Nic jsem neuložil.'};
  const name = String(file.name||'soubor.txt').slice(0,120);
  if(/\.(pdf|xlsx|xls|doc|docx|png|jpe?g)$/i.test(name)) return {reply:'PDF, Excel a fotky zatím nečtu. Uložte tabulku jako CSV. Nic jsem neuložil.'};
  const sheet = readImportSheet(file.text, typeof body.text==='string'?body.text:'');
  if(sheet.error) return {reply:sheet.error};
  if(!manager(m)) return {reply:'Zákazníky a katalog materiálu zakládá vlastník nebo správce. Nic jsem neuložil.'};
  if(preview) return {reply:'V náhledu role soubor neukládám.'};
  if(sheet.kind==='customers'&&!on(h.features,'customers')) return {reply:'Zákazníci jsou v nastavení firmy vypnutí. Nic jsem neuložil.'};
  if(sheet.kind==='materials'&&!on(h.features,'materials')) return {reply:'Materiál je v nastavení firmy vypnutý. Nic jsem neuložil.'};
  const skipped = [...sheet.skipped];
  const records = [];
  if(sheet.kind==='customers'){
    const existing=await importDirectory(env,m,h);
    if(existing.error)return {reply:existing.error};
    const importScope=await companyOf(env,m);
    for(const record of sheet.records){
      const reason=customerImportConflict(record,existing.customers);
      if(reason)skipped.push(`${record.name}: ${reason}; ručně zkontrolujte, nic nepřepisuji`);
      else {records.push({...record,id:await customerImportId(importScope,record)});existing.customers.push({name:record.name,email:record.email,phones:record.phones||(record.phone?[{number:record.phone}]:[]),sourceRef:record.sourceRef||null});}
    }
    if(!records.length)return {reply:'Žádného nového zákazníka jsem nenašel.\n'+skipped.join('\n')};
    const lines=records.map((record,index)=>`${index+1}. ${record.name}${record.contactKind==='supplier'?' [Dodavatel]':record.contactKind==='both'?' [Zákazník i dodavatel]':''}\n${(record.contacts||[{phone:record.phone,email:record.email}]).map(c=>[c.name,c.phone,c.email,c.note].filter(Boolean).join(' · ')).join('\n')}\n${(record.addresses||[{address:record.address,city:record.city}]).map(a=>[a.label,a.address,a.city].filter(Boolean).join(', ')).join('\n')}${record.billing&&Object.keys(record.billing).length?'\nFakturační údaje: '+Object.values(record.billing).join(', '):''}`).join('\n');
    const garden=on(h.features,'gardens')?' Ke každému vznikne i propojená zahrada podle současných pravidel.':'';
    const summary=`Ze souboru ${name} připravím ${records.length} zákazníků.${garden}\n${lines}${skipped.length?'\nPřeskočeno / ke kontrole ('+skipped.length+'):\n'+skipped.join('\n'):''}\nExistující údaje nepřepisuji. Chybějící údaje nedoplňuji. Potvrzením schválíte celý tento seznam; ukládání proběhne po malých dávkách. Bez připojení se import neprovede.`;
    if(new TextEncoder().encode(JSON.stringify(records)).length>1500000)return {reply:'Profily jsou příliš rozsáhlé pro jednu dávku. Rozdělte soubor. Nic jsem neuložil.'};
    const params={records,total:records.length,saved:0,processed:0,problems:[],discipline:m._workspace?.selectedDiscipline||null};
    return {reply:summary,confirm:await propose(env,m,{intent:'import.customers',params},summary)};
  }
  const catalog = await materialsGet(env, m, h);
  if(!catalog.ok) return {reply:blocked(catalog)||'Katalog se nepodařilo načíst. Nic jsem neuložil.'};
  const categories = (catalog.data.categories||[]).filter(category=>category.active);
  const hint = foldHint(body.text);
  const category = categories.length===1?categories[0]:categories.find(item=>hint.includes(foldHint(item.name)));
  if(!category) return {reply:categories.length?`Katalog má víc kategorií: ${categories.map(item=>item.name).join(', ')}. Napište, do které položky patří. Nic jsem neuložil.`:'V katalogu není aktivní kategorie. Nejdřív ji založte ve stávající evidenci. Nic jsem neuložil.'};
  for(const record of sheet.records){
    const hit = (catalog.data.items||[]).find(item=>item.active&&item.name.toLocaleLowerCase('cs')===record.name.toLocaleLowerCase('cs')&&item.unit===record.unit);
    if(hit) skipped.push(`${record.name}: stejná položka už v katalogu je`);
    else records.push(record);
  }
  if(!records.length) return {reply:'Žádnou novou položku jsem nenašel.\n'+skipped.slice(0,8).join('\n')};
  const lines = records.slice(0,8).map(record=>`• ${record.name} · ${record.unit} · ${materialMoney(record.priceMinor, 'CZK')}`).join('\n');
  const summary = `Ze souboru ${name} přidám ${records.length} položek do kategorie ${category.name}. Ceny jsou v Kč.\n${lines}${skipped.length?'\nPřeskočeno: '+skipped.slice(0,5).join('; '):''}\nUloží se až po potvrzení.`;
  return {reply:summary, confirm:await propose(env, m, {intent:'import.materials', params:{categoryId:category.id, records}}, summary)};
}
function foldHint(value){return String(value||'').toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9 ]+/g,' ').trim();}
async function customerImportId(scope,record){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scope+'|'+(record.sourceRef||JSON.stringify(record))));
  return 'import_'+Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function importDirectory(env,m,h){
  const customers=[];let cursor=null;
  // Use the authorized directory, including all pages, rather than 100 searches.
  do{
    const page=await customersGet(env,m,h,'/api/customers'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
    if(!page.ok)return {error:blocked(page)||'Adresář se nepodařilo porovnat. Nic jsem neuložil.'};
    customers.push(...(page.data.customers||[]));cursor=page.data.nextCursor||null;
    if(customers.length>10000)return {error:'Adresář je pro tento import příliš velký. Nic jsem neuložil.'};
  }while(cursor);
  return {customers};
}
async function applyCustomerImport(env,m,h,params){
  if(!manager(m))return {reply:'Zákazníky importuje správce. Nic dalšího jsem neuložil.'};
  if(!on(h.features,'customers'))return {reply:'Zákazníci jsou v nastavení vypnutí. Nic dalšího jsem neuložil.'};
  if(params.discipline&&(params.discipline!==m._workspace?.selectedDiscipline||!m._workspace.disciplines.includes(params.discipline)))return {reply:'Obor se změnil. Vraťte se do původního oboru importu. Nic dalšího jsem neuložil.'};
  let saved=params.saved||0,processed=params.processed||0;const problems=[...(params.problems||[])];
  const records=params.records||[],total=params.total||records.length;
  const directory=await importDirectory(env,m,h);
  if(directory.error)throw Error(directory.error);
  // Five ordinary customer writes per request bound D1 work. Their IDs were
  // assigned at preview, making retries safe even after an interrupted response.
  for(const record of records.slice(0,5)){
    const own=directory.customers.find(c=>c.id===record.id);
    if(own){await applyCustomerProfileExtras(env,m,record);saved++;processed++;continue;}
    const reason=customerImportConflict(record,directory.customers);
    if(reason){problems.push(`${record.name}: ${reason}; přeskočeno bez přepsání`);processed++;continue;}
    const result=await callJson(()=>handleCustomers(write('/api/customers/'+record.id,'PUT',{
      version:0,name:record.name,email:record.email||'',irrigationOrigin:'unknown',
      ...(params.discipline?{discipline:params.discipline}:{}),
      phones:record.phones||(record.phone?[{id:'import-phone',label:'',number:record.phone}]:[]),contacts:record.contacts||[],contactKind:record.contactKind||'customer',billing:record.billing||{},
      addresses:record.addresses||(record.address?[{id:'import-address',label:'',address:record.address,city:record.city||''}]:[])
    },h._headers),env,m,h));
    if(!result.ok){
      if(result.status>=500||[401,403].includes(result.status))throw Object.assign(Error(result.data.error||'Import se přerušil. Zkuste pokračovat.'),{status:result.status});
      problems.push(`${record.name}: ${result.data.error||'nepodařilo se uložit'}`);
    }else {await applyCustomerProfileExtras(env,m,record);saved++;directory.customers.push(result.data.customer);}
    processed++;
  }
  const remaining=records.slice(5),importProgress={saved,processed,total,done:remaining.length===0,problems};
  if(remaining.length){
    const message=`Import: zpracováno ${processed} z ${total}, uloženo ${saved}. Zbývá ${remaining.length}. Pokud se připojení přeruší, použijte Pokračovat v importu. Již uložené kontakty zůstanou zachované.`;
    const next=await propose(env,m,{intent:'import.customers',params:{...params,records:remaining,saved,processed,problems,total}},message);
    return {reply:message,confirm:{...next,title:'Pokračovat v importu'},continueImport:true,importProgress,mutated:'customers'};
  }
  return {reply:`Import dokončen. Uloženo ${saved} z ${total} zákazníků.${problems.length?'\nKe kontrole:\n'+problems.join('\n'):''}`,importProgress,mutated:'customers'};
}
async function applyCustomerProfileExtras(env,m,record){
  if(!record.sourceRef&&!record.importDetails&&!Array.isArray(record.disciplines))return;
  const disciplines=record.disciplines;if(disciplines&&(!Array.isArray(disciplines)||disciplines.some(v=>!['irrigation','garden'].includes(v)||m._workspace&&!m._workspace.disciplines.includes(v))))throw Error('K oboru importovaného zákazníka nemáte oprávnění.');
  const detail=JSON.stringify(record.importDetails||{}),source=record.sourceRef||null;
  const gate="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin'))";
  const owned="EXISTS(SELECT 1 FROM customers c WHERE c.id=? AND c.created_by=? AND c.deleted=0)";
  const statements=[env.DB.prepare('UPDATE customers SET source_ref=?,import_details=?,version=version+CASE WHEN source_ref IS NOT ? OR import_details<>? THEN 1 ELSE 0 END WHERE id=? AND created_by=? AND deleted=0 AND (source_ref IS NULL OR source_ref IS ?) AND '+gate).bind(source,detail,source,detail,record.id,m.user_id,source,m.user_id)];
  if(Array.isArray(disciplines)){
    statements.push(env.DB.prepare('DELETE FROM customer_disciplines WHERE customer_id=? AND discipline NOT IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM jobs j WHERE j.customer_id=? AND j.deleted=0 AND j.discipline=customer_disciplines.discipline) AND '+owned+' AND '+gate).bind(record.id,JSON.stringify(disciplines),record.id,record.id,m.user_id,m.user_id));
    for(const discipline of disciplines)statements.push(env.DB.prepare('INSERT OR IGNORE INTO customer_disciplines(customer_id,discipline) SELECT ?,? WHERE '+owned+' AND '+gate).bind(record.id,discipline,record.id,m.user_id,m.user_id));
  }
  const result=await env.DB.batch(statements);if(!result[0].meta.changes)throw Error('Zdrojové údaje zákazníka se změnily nebo nemáte oprávnění. Zkontrolujte import.');
}
async function applyMaterialImport(env, m, h, params){
  if(!manager(m)) return {reply:'Katalog upravuje vlastník nebo správce. Nic jsem neuložil.'};
  let saved = 0; const problems = [];
  for(const record of params.records||[]){
    const result = await callJson(()=>handleMaterials(write('/api/materials/items/'+crypto.randomUUID(),'PUT',{
      version:0, name:record.name, categoryId:params.categoryId, sku:record.sku||'', unit:record.unit, priceMinor:record.priceMinor, currency:'CZK', active:true
    }, h._headers), env, m, h));
    if(!result.ok) problems.push(`${record.name}: ${result.data.error||'nepodařilo se uložit'}`);
    else saved++;
  }
  return {reply:`Uloženo ${saved} z ${(params.records||[]).length} položek materiálu.${problems.length?'\n'+problems.slice(0,8).join('\n'):''}`, mutated:saved?'materials':null};
}

function pageOf(options){const page=options?.context?.page;return Number.isInteger(page)&&page>0?Math.min(page,50):0;}

function listAnswer(reply, items, offset){return {reply, hasMore:items.length>offset+8};}
const LIST_INTENTS = new Set(['jobs.today','jobs.tomorrow','jobs.upcoming','jobs.week','jobs.plannedServices','jobs.incomplete','customers.waitingService','jobs.search','materials.search','customers.search']);

async function assistantCorrection(env,m,h,params,options){
  if(!on(h.features,'attendance')||options.preview||!writer(m))return {reply:'Opravy docházky nejsou dostupné.'};
  let startAt,endAt;
  try{startAt=attendanceInstant(params.start);endAt=attendanceInstant(params.end);}catch(e){return {reply:e.message};}
  if(endAt<=startAt||endAt>Date.now()||!params.reason?.trim())return {reply:'Zadejte ukončenou směnu v minulosti a důvod opravy.'};
  const summary=`Navrhnout chybějící vlastní směnu ${params.start} až ${params.end}? Důvod: ${params.reason}. Správce musí žádost schválit.`;
  if(options.propose)return {reply:summary,confirm:await propose(env,m,{intent:'attendance.correction',params},summary)};
  const result=await callJson(()=>handleAttendance(write('/api/attendance/corrections','POST',{id:crypto.randomUUID(),shiftId:crypto.randomUUID(),version:0,startAt,endAt,reason:params.reason},h._headers),env,m,h,h.features));
  return result.ok?{reply:'Žádost o doplnění vlastní docházky čeká na schválení. Směna zatím nebyla zapsána.',mutated:'attendance'}:{reply:blocked(result)||'Žádost se nepodařilo vytvořit.'};
}

async function assistantCorrections(env,m,h,today){
  if(!on(h.features,'attendance'))return {reply:'Docházka je vypnutá.'};
  const result=await attendanceGet(env,m,h,'/api/attendance?month='+today.slice(0,7)+(manager(m)?'&userId=all':''));
  if(!result.ok)return {reply:blocked(result)||'Žádosti nelze načíst.'};
  return {reply:'Čekající opravy docházky:\n'+lines(result.data.pendingCorrections||[],r=>`• ${r.userName}: ${r.reason}`,'Žádná čekající žádost.')};
}

async function assistantAttendanceCheck(env,m,h,today){
  if(!on(h.features,'attendance'))return {reply:'Docházka je vypnutá.'};
  const result=await attendanceGet(env,m,h,'/api/attendance?month='+today.slice(0,7)+(manager(m)?'&userId=all':''));
  if(!result.ok)return {reply:blocked(result)||'Docházku nelze načíst.'};
  const midnight=attendanceInstant(today+'T00:00');
  const issues=(result.data.shifts||[]).filter(s=>s.endAt==null&&s.startAt<midnight).map(s=>`• ${s.userName}: neukončená směna z předchozího dne`);
  const pending=result.data.pendingCorrections||[];
  return {reply:'Kontrola docházky:\n'+(issues.length?issues.slice(0,20).join('\n'):'Žádná starší neukončená směna v načteném období.')+'\nČekající žádosti o opravu: '+pending.length+'. Jde o upozornění, nic jsem automaticky nezměnil.'};
}

async function assistantFinance(env,ctx,m,h,intent,params,options){
  if(intent==='finance.fleet'){
    if(!manager(m)||options.preview||!on(h.features,'vehicles'))return {reply:'Přehled vozidel je dostupný pouze správci.'};
    if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(params.month||''))return {reply:'Zadejte měsíc RRRR-MM.'};
    const kinds=[['fuel','fleetFuel','Palivo'],['service','fleetService','Servis'],['expense','fleetExpenses','Ostatní výdaje']].filter(([,feature])=>on(h.features,feature));
    if(!kinds.length)return {reply:'Evidence výdajů vozidel je vypnutá.'};
    const rows=(await env.DB.prepare("SELECT e.kind,e.cost_minor,EXISTS(SELECT 1 FROM vehicle_receipts r WHERE r.entry_id=e.id AND r.vehicle_id=e.vehicle_id) has_receipt FROM vehicle_entries e JOIN vehicles v ON v.id=e.vehicle_id WHERE e.deleted_at IS NULL AND e.date LIKE ? AND e.kind IN ("+kinds.map(()=>'?').join(',')+") AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) ORDER BY e.id LIMIT 10001").bind(params.month+'-%',...kinds.map(k=>k[0]),m.user_id).all()).results;
    // Expenses are projected into vehicle history from their original purchase.
    // Count only booked, diesel-to-car records; an advance payment/ledger is not
    // a second fleet expense. Keep the selected discipline's office policy.
    if(kinds.some(([kind])=>kind==='fuel')){
      const scope=officeScope(m);
      const linked=(await env.DB.prepare("SELECT 'fuel' kind,json_extract(r.data,'$.actualMinor') cost_minor,EXISTS(SELECT 1 FROM office_receipts f WHERE f.record_id=r.id) has_receipt FROM office_records r JOIN vehicles v ON v.id=json_extract(r.data,'$.fuel.vehicleId') WHERE r.kind='purchase' AND r.status='bought' AND json_extract(r.data,'$.fuel.type')='diesel' AND json_extract(r.data,'$.fuel.target')='vehicle' AND json_extract(r.data,'$.paidOn') LIKE ? AND "+scope.sql+" AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) ORDER BY r.id LIMIT 10001").bind(params.month+'-%',...scope.args,m.user_id).all()).results;
      rows.push(...linked);
    }
    const included=rows.slice(0,10000),cost=included.reduce((sum,r)=>sum+r.cost_minor,0);
    const detail=kinds.map(([kind,,label])=>label+': '+materialMoney(included.filter(r=>r.kind===kind).reduce((sum,r)=>sum+r.cost_minor,0)));
    const receipt=on(h.features,'fleetReceipts')?'\nZáznamy s přiloženou účtenkou: '+included.filter(r=>r.has_receipt).length+' z '+included.length+'.':'';
    return {reply:`Výdaje vozidel za ${params.month}:\n${detail.join('\n')}\nCelkem: ${materialMoney(cost)}.${receipt}${rows.length>10000?' Přehled je omezen na prvních 10 000 záznamů.':''} Přehled je podle vozidel, nikoli podle zakázek.`};
  }
  if(intent==='finance.period'){
    if(m.role!=='owner'||!on(h.features,'workCharges')||!on(h.features,'jobs')||options.preview)return {reply:'Finanční přehled účtování je dostupný pouze vlastníkovi.'};
    if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(params.month||''))return {reply:'Zadejte platný měsíc ve formátu RRRR-MM.'};
    let count=0,labour=0,travel=0,material=new Map();
    const rows=(await env.DB.prepare("SELECT r.material_items,r.work_charges FROM service_reports r JOIN jobs j ON j.id=r.job_id WHERE j.deleted=0 AND r.date LIKE ? AND "+workspaceJobScope()+" ORDER BY j.id LIMIT 10001").bind(params.month+'-%',m.user_id).all()).results;
    for(const report of rows.slice(0,10000)){
      count++;
      if(on(h.features,'materials'))for(const x of materialTotals(JSON.parse(report.material_items||'[]')))material.set(x.currency,(material.get(x.currency)||0)+x.amount);
      const charges=JSON.parse(report.work_charges||'null');
      labour+=charges?.labourMinor||0;travel+=charges?.travelMinor||0;
    }
    return {reply:`Souhrn evidovaného účtování za ${params.month} (datum protokolu, ${count} protokolů):\n`+[...material].map(([currency,amount])=>'Materiál: '+materialMoney(amount,currency)).concat(['Práce: '+materialMoney(labour),'Cesta: '+materialMoney(travel),'Celkem v Kč: '+materialMoney(labour+travel+(material.get('CZK')||0))]).join('\n')+(rows.length>10000?'\nPřehled zahrnuje prvních 10 000 protokolů.':'')+'\nNejde o přijaté platby ani zisk.'};
  }
  if(intent==='finance.job'){
    if(m.role!=='owner'||!on(h.features,'workCharges')||!on(h.features,'jobs')||options.preview)return {reply:'Účtování zakázky je dostupné pouze vlastníkovi.'};
    if(!params.query&&!options.context?.jobId)return {reply:'Nejdříve vyberte zakázku.'};
    const picked=await namedJob(env,m,h,params,options);
    if(picked.error)return {reply:picked.error};
    const result=await serviceGet(env,ctx,m,h,picked.job.id);
    if(!result.ok)return {reply:blocked(result)||'Protokol nelze načíst.'};
    const modern=await assistantFormMaterials(env,m,h,picked.job.id);
    if(!modern.forms.ok)return {reply:blocked(modern.forms)||'Výkaz nelze načíst.'};
    if(modern.modern){
      const docs=(modern.forms.data.documents||[]).filter(d=>d.documentSystem===2&&d.template.kind==='internal').sort((a,b)=>b.updatedAt-a.updatedAt);
      const material=on(h.features,'materials')?materialTotals(modern.items):[];
      const doc=docs[0],answers=doc?.answers||{},rows=kind=>(doc?.template.questions||[]).filter(q=>q.type===kind).flatMap(q=>answers[q.id]||[]);
      const labour=chargeTotal(rows('labor')),travel=chargeTotal(rows('travel'));
      const parts=material.map(x=>'Materiál: '+materialMoney(x.amount,x.currency));
      parts.push('Práce: '+materialMoney(labour),'Cesta: '+materialMoney(travel));
      return {reply:`Účtování zakázky „${picked.job.title}“ (společný výkaz):\n${parts.join('\n')}\nEvidovaná částka v Kč: ${materialMoney(labour+travel+material.filter(x=>x.currency==='CZK').reduce((n,x)=>n+x.amount,0))}. Nejde o potvrzenou platbu ani čistý zisk.`,job:{id:picked.job.id,title:picked.job.title}};
    }
    const report=result.data.report;
    if(!report)return {reply:'Zakázka nemá vyplněný protokol.'};
    const material=on(h.features,'materials')?materialTotals(report.materialItems||[]):[];
    const charges=report.workCharges;
    const parts=material.map(x=>'Materiál: '+materialMoney(x.amount,x.currency));
    if(charges){parts.push('Práce: '+materialMoney(charges.labourMinor,charges.currency),'Cesta: '+materialMoney(charges.travelMinor,charges.currency));}
    if(!parts.length)return {reply:'V protokolu nejsou uložené ceny materiálu ani účtování práce.'};
    const total=(charges?.totalMinor||0)+material.filter(x=>x.currency==='CZK').reduce((s,x)=>s+x.amount,0);
    return {reply:`Účtování zakázky „${picked.job.title}“:\n${parts.join('\n')}\nEvidovaná částka v Kč: ${materialMoney(total,'CZK')}. Nejde o potvrzenou platbu ani čistý zisk.`,job:{id:picked.job.id,title:picked.job.title}};
  }
  if(!manager(m)||options.preview||!on(h.features,'subscriptions'))return {reply:'Přehled plateb předplatného je dostupný pouze správci.'};
  const rows=[];let cursor=null;
  for(let page=0;page<20;page++){
    const result=await subscriptionsGet(env,m,h,'/api/subscriptions'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
    if(!result.ok)return {reply:blocked(result)||'Platby nelze načíst.'};
    for(const sub of result.data.subscriptions||[]){
      for(const p of sub.periods||[]){
        if(p.paymentStatus==='paid'||params.overdue&&p.paymentStatus!=='overdue')continue;
        if(!Number.isSafeInteger(p.agreedPrice)||!Number.isSafeInteger(p.received))continue;
        rows.push({name:sub.customerName,due:p.dueDate,amount:Math.max(0,p.agreedPrice-p.received),status:p.paymentStatus});
      }
    }
    cursor=result.data.nextCursor;if(!cursor)break;
  }
  const total=rows.reduce((sum,r)=>sum+r.amount,0);
  return {reply:'Evidované neuhrazené platby předplatného'+(params.overdue?' po splatnosti':'')+':\n'+lines(rows,r=>`• ${r.name} · ${r.due} · ${materialMoney(r.amount,'CZK')}`,'Žádné neuhrazené předplatné.')+'\nZbývá podle evidence: '+materialMoney(total,'CZK')+(cursor?' (neúplný přehled)':'')+'. Nejde o všechny faktury firmy.'};
}
