import {workspaceJobScope} from './workspace-policy.js';
import {parseAssistantCommand, assistantModeInfo, assistantSuggestions, ASSISTANT_PROVIDERS, KNOWLEDGE_KINDS, planMaterialLines, matchAssistantNames, flexibleDate, foldCzech, splitAssistantRequests} from '../web/assistant-commands.js';
import {featureEnabled} from '../web/features.js';
import {attendanceHours, attendanceInstant} from '../web/attendance-model.js';
import {readImportSheet} from '../web/assistant-import.js';
import {materialMoney, materialSummary, materialTotals} from '../web/material-model.js';
import {installationInfo} from './installation.js';
import {handleJobs} from './jobs.js';
import {handleAttendance} from './attendance.js';
import {handleCustomers} from './customers.js';
import {handleMaterials} from './materials.js';
import {handleServiceWork} from './service-work.js';
import {handleJobDiary} from './job-diary.js';
import {handleSubscriptions} from './subscriptions.js';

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
  if(offset>=items.length) return empty;
  const shown = items.slice(offset,offset+8).map(render);
  return shown.join('\n')+(items.length>offset+8?`\n…a dalších ${items.length-offset-8}.`: '');
}
function pageOf(options){const page=options?.context?.page;return Number.isInteger(page)&&page>0?Math.min(page,50):0;}
function listAnswer(reply, items, offset){return {reply, hasMore:items.length>offset+8};}
const LIST_INTENTS = new Set(['jobs.today','jobs.tomorrow','jobs.upcoming','jobs.week','jobs.plannedServices','jobs.incomplete','customers.waitingService','jobs.search','materials.search','customers.search']);
function jobLine(job){
  const when = [job.dueDate, job.startTime&&job.endTime?job.startTime+'–'+job.endTime:job.startTime].filter(Boolean).join(' ');
  const who = [job.customerName, job.assignedName].filter(Boolean).join(' · ');
  return `• ${when?when+' · ':''}${job.title}${who?' · '+who:''} (${STATUS[job.status]||job.status})`;
}
function reply(mode, text, extra={}){
  const info = assistantModeInfo(mode);
  return {mode:info.id, modeLabel:info.label, modeNote:info.detail, available:info.available===true, reply:text, suggestions:extra.suggestions||[], confirm:extra.confirm||null, mutated:extra.mutated||null, unavailable:info.available!==true, hasMore:extra.hasMore===true, job:extra.job||null, customer:extra.customer||null, ...(extra.context!==undefined?{context:extra.context}:{}), ...(extra.parts?{parts:extra.parts}:{})};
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
  await env.DB.prepare("DELETE FROM assistant_events WHERE (kind!='committed' AND created_at<?) OR created_at<?").bind(now-7*86400000, now-90*86400000).run();
  await env.DB.prepare('INSERT INTO assistant_events(id,actor_id,company_id,kind,action,payload,summary,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(id, m.user_id, company, 'proposal', action.intent, JSON.stringify(action), summary.slice(0,500), now, now+10*60*1000).run();
  return {id, title:'Potvrdit akci', detail:summary};
}
async function ownEvent(env, id, m){
  return env.DB.prepare('SELECT * FROM assistant_events WHERE id=? AND actor_id=? AND company_id=?').bind(id, m.user_id, await companyOf(env, m)).first();
}
async function auditCommit(env, row, summary){
  const result = await env.DB.prepare("UPDATE assistant_events SET kind='committed', summary=?, committed_at=? WHERE id=? AND actor_id=? AND kind='committing'")
    .bind(summary.slice(0,500), Date.now(), row.id, row.actor_id).run();
  if(!result.meta.changes) throw Error('Potvrzení už není rozpracované.');
}

export async function handleAssistant(request, env, ctx, m, h){
  const body = await h.body(request, 120000);
  if(!body||typeof body!=='object'||Array.isArray(body)) h.fail(400,'Neplatný příkaz.');
  const mode = assistantModeInfo(typeof body.mode==='string'?body.mode:'basic').id;
  const info = assistantModeInfo(mode);
  if(body.catalog===true) return h.json({mode:info.id, modeLabel:info.label, modeNote:info.detail, available:info.available===true, providers:ASSISTANT_PROVIDERS, knowledge:KNOWLEDGE_KINDS, reply:'Katalog režimů a znalostí. Modely ani manuály se nestahují.'});
  if(info.available!==true) return h.json(reply(mode, info.detail, {unavailable:true}));
  const preview = request.headers.get('x-work-diary-preview-role');
  h._headers = request.headers;
  await assistantRate(env, m, h);
  if(body.cancelId) return h.json(await cancel(env, m, h, body.cancelId, mode));
  if(body.confirmId) return h.json(await confirm(env, ctx, m, h, body.confirmId, mode, preview));
  if(body.file){
    const answer = await fileImport(env, m, h, body, preview);
    return h.json(reply(mode, answer.reply, answer));
  }
  const today = pragueDate(new Date());
  let command = parseAssistantCommand(typeof body.text==='string'?body.text:'', today);
  const learning=parseLearningCommand(typeof body.text==='string'?body.text:'',today);
  if(learning)command=learning;
  else if(command.intent==='unknown'&&!preview&&!body.context?.draftId){
    const learned=await lookupAlias(env,m,command.text);
    if(learned)command={...parseAssistantCommand(learned,today),text:command.text};
  }
  const context = contextOf(body.context);
  const multiple=learning?null:splitAssistantRequests(typeof body.text==='string'?body.text:'',today);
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
  if(!answer)answer=command.intent==='context.correctDate'?await correctDate(env,m,h,command,context,today,preview):await run(env, ctx, m, h, command, today, {propose:true, preview, context});
  if(command.intent==='clarify'&&command.params.draft&&manager(m)&&!preview&&on(h.features,'jobs')&&!answer.draftId){
    const kind=command.params.reason;
    const params=command.params.draft;
    answer.draftId=await storeDraft(env,m,kind,kind==='jobTitle'?{...params,dueDate:params.dueDate||(params.when==='tomorrow'?addDays(today,1):today)}:params);
  }

  // Only a successful, unique selection is remembered. Explicit failed searches
  // invalidate previous selections instead of silently targeting a stale record.
  let next = {jobId:context?.jobId||null,customerId:context?.customerId||null};
  if(command.intent==='context.reset'||command.intent==='clarify') next={jobId:null,customerId:null};
  else if(answer.job?.id) next={jobId:answer.job.id,customerId:null};
  else if(answer.customer?.id) next={jobId:null,customerId:answer.customer.id};
  else if(command.intent.startsWith('customers.')||command.intent.startsWith('jobs.')||command.intent.startsWith('protocol.')||command.intent.startsWith('materials.')) next={jobId:null,customerId:null};
  if(answer.draftId)next.draftId=answer.draftId;
  return h.json(reply(mode, answer.reply, {...answer,context:next}));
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
 if(!teach)return /^zapamatuj (?:si )?p[řr][ií]kaz/iu.test(text)?{intent:'learning.invalid',params:{},text}:null;
 return {intent:'learning.teach',params:{alias:teach[1].trim(),target:teach[2].trim()},text};
}
function safeAlias(value,today){
 return typeof value==='string'&&value.length>=3&&value.length<=60&&/^[\p{L} ]+$/u.test(value)&&! /(?:ne|nechci|nevim|nevytvarej|zrus|smaz|odstran|vytvor|zaloz|pridej|uprav|prirad|presun|ukonci|zacni|zapis|naplanuj|zapamatuj|zapomen)/.test(foldCzech(value))&&parseAssistantCommand(value,today).intent==='unknown';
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
  if(!row||row.kind!=='proposal'||row.expires_at<Date.now()||row.action!=='jobs.reschedule') return {reply:'Předchozí přesun už není platný. Zadejte celý příkaz.'};
  const old=JSON.parse(row.payload);
  const loaded=await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(old.params.jobId));
  if(!loaded.ok) return {reply:blocked(loaded)||'Zakázku už nelze načíst.'};
  const dueDate=command.params.dueDate==='tomorrow'?addDays(today,1):command.params.dueDate;
  const cancelled=await env.DB.prepare("UPDATE assistant_events SET kind='cancelled',summary=? WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal' AND expires_at>=?").bind('Nahrazeno opraveným termínem.',row.id,m.user_id,await companyOf(env,m),Date.now()).run();
  if(!cancelled.meta.changes) return {reply:'Předchozí přesun již není rozpracovaný. Zadejte celý příkaz.'};
  const job=loaded.data.job;
  const summary=`Opravený termín: přesunout zakázku „${job.title}“ na ${dueDate}? Původní návrh byl zrušen. Čas návštěvy zůstane ${job.startTime||'bez času'}.`;
  return {reply:summary,job:{id:job.id,title:job.title},confirm:await propose(env,m,{intent:'jobs.reschedule',params:{jobId:job.id,dueDate}},summary)};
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
  const company = await companyOf(env, m);
  const result = await env.DB.prepare("UPDATE assistant_events SET kind='cancelled', summary=? WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal'")
    .bind('Potvrzení je zrušené. Nic jsem neuložil.', id, m.user_id, company).run();
  if(result.meta.changes) return reply(mode, 'Potvrzení je zrušené. Nic jsem neuložil.');
  const row = await ownEvent(env, id, m);
  if(row?.kind==='committed') return reply(mode, 'Tato akce už byla provedena. '+row.summary);
  if(row?.kind==='cancelled') return reply(mode, 'Potvrzení už je zrušené. Nic se neuložilo.');
  h.fail(404,'Potvrzení už není platné. Zadejte příkaz znovu.');
}

async function confirm(env, ctx, m, h, id, mode, preview){
  if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(id)) h.fail(400,'Neplatné potvrzení.');
  if(preview) h.fail(403,'V náhledu role nelze ukládat změny. Nejdříve se vraťte ke své roli.',{code:'role_preview_readonly'});
  await ensureAudit(env);
  const company = await companyOf(env, m), now = Date.now();
  const claimed = await env.DB.prepare("UPDATE assistant_events SET kind='committing' WHERE id=? AND actor_id=? AND company_id=? AND kind='proposal' AND expires_at>=?")
    .bind(id, m.user_id, company, now).run();
  const row = await ownEvent(env, id, m);
  if(!row) h.fail(404,'Potvrzení už není platné. Zadejte příkaz znovu.');
  if(!claimed.meta.changes){
    if(row.kind==='committed') return reply(mode, 'Tato akce už byla provedena. '+row.summary);
    if(row.kind==='cancelled') return reply(mode, 'Potvrzení je zrušené. Nic jsem neuložil.');
    if(row.kind==='committing') return reply(mode, 'Toto potvrzení se právě zpracovává. Znovu ho nespouštím.');
    h.fail(409,'Potvrzení vypršelo. Zadejte příkaz znovu.');
  }
  const action = JSON.parse(row.payload);
  let done;
  try{
    done = await run(env, ctx, m, h, action, pragueDate(new Date()), {propose:false, preview});
  }catch(error){
    await env.DB.prepare("UPDATE assistant_events SET kind='proposal' WHERE id=? AND actor_id=? AND company_id=? AND kind='committing'").bind(id, m.user_id, company).run();
    throw error;
  }
  if(done.confirm){
    await auditCommit(env, row, 'Vyžaduje další potvrzení. '+done.reply);
    return reply(mode, done.reply, {confirm:done.confirm});
  }
  await auditCommit(env, row, done.reply);
  return reply(mode, done.reply, {mutated:done.mutated||null,...(done.customer?{customer:done.customer,context:{customerId:done.customer.id,jobId:null}}:done.job?{job:done.job,context:{jobId:done.job.id,customerId:null}}:{})});
}

async function run(env, ctx, m, h, command, today, options){
  const {intent, params} = command;
  const tomorrow = addDays(today, 1);
  if(intent.startsWith('learning.'))return learningCommand(env,m,h,intent,params,today,options);
  if(!options.propose&&intent==='protocol.draft'&&params.jobId) return protocolDraft(env, ctx, m, h, {id:params.jobId, title:params.title, description:params.description||'', dueDate:params.dueDate||''}, options);
  if(intent==='attendance.correction') return assistantCorrection(env,m,h,params,options);
  if(intent==='attendance.check') return assistantAttendanceCheck(env,m,h,today);
  if(intent==='attendance.corrections') return assistantCorrections(env,m,h,today);
  if(intent==='finance.profitUnavailable'||intent==='finance.purchasesUnavailable'){
    if(!manager(m)||options.preview)return {reply:'Tento finanční přehled není ve vaší roli dostupný.'};
    return {reply:intent==='finance.profitUnavailable'?'Skutečnou ziskovost ani náklady zakázky nelze určit: účtování v protokolu není evidence skutečných nákladů a přijatých plateb.':'Obecné nákupy a zálohy nemají v této větvi zapojenou evidenci. Účtenky vozidel lze zkontrolovat příkazem „Ukaž výdaje vozidel“.',suggestions:['Ukaž finanční přehled','Ukaž výdaje vozidel']};
  }
  if(intent==='finance.job'||intent==='finance.subscriptions'||intent==='finance.period'||intent==='finance.fleet') return assistantFinance(env,ctx,m,h,intent,params,options);
  if(intent==='jobs.visits') return planVisits(env,m,h,params,options);
  if(intent==='jobs.multidayUnavailable') return {reply:'Nejdříve vytvořte jednu zakázku typu realizace. Poté použijte „Naplánuj návštěvy tuto; 2026-12-14 07:00-16:00 Marek“. Samostatné zakázky jsem nevytvořil.'};
  if(intent==='inquiries.unavailable') return {reply:'Evidence poptávek není v této verzi deníku zapojená. Poptávku jsem nepřevedl ani nevytvořil zakázku.'};
  if(!options.propose&&intent==='jobs.update') return updateJob(env,m,h,params,options);
  if(intent==='customers.update') return updateCustomer(env,m,h,params,options);
  if(intent==='customers.create') return createCustomer(env,m,h,params,options);
  if(!options.propose&&intent==='jobs.create'&&params.dueDate) return createJob(env, m, h, params, today, tomorrow, options);
  if(!options.propose&&intent==='jobs.reschedule'&&params.jobId) return applyJobChange(env, m, h, params);
  if(!options.propose&&intent==='jobs.assign'&&params.jobId) return applyJobChange(env, m, h, params);
  if(!options.propose&&intent==='jobs.status'&&params.jobId) return applyStatus(env, m, h, params);
  if(!options.propose&&intent==='jobs.depart'&&params.jobId) return applyDeparture(env, m, h, params);
  if(!options.propose&&intent==='attendance.arrive') return applyPunch(env, m, h, 'arrival', params);
  if(!options.propose&&intent==='attendance.leave') return applyPunch(env, m, h, 'departure', params);
  if(!options.propose&&intent==='materials.add'&&params.jobId) return applyMaterialLines(env, ctx, m, h, params);
  if(!options.propose&&intent==='protocol.note'&&params.jobId) return applyProtocolNote(env, ctx, m, h, params);
  if(!options.propose&&intent==='import.customers') return applyCustomerImport(env, m, h, params);
  if(!options.propose&&intent==='import.materials') return applyMaterialImport(env, m, h, params);
  if(intent==='unknown') return {reply:'Tomuhle příkazu nerozumím. Můžete zkusit některou z dostupných akcí.', suggestions:assistantSuggestions()};
  if(intent==='more'){
    let base = typeof options.context?.lastText==='string'?parseAssistantCommand(options.context.lastText, today):null;
    if(base?.intent==='unknown'&&!options.preview){const learned=await lookupAlias(env,m,base.text);if(learned)base=parseAssistantCommand(learned,today);}
    if(!base||!LIST_INTENTS.has(base.intent)) return {reply:'Není nad čím pokračovat. Zadejte nejdřív příkaz, například „Co máme dnes za práci?".', suggestions:assistantSuggestions()};
    return run(env, ctx, m, h, base, today, {...options, context:{...(options.context||{}), page:pageOf(options)+1}});
  }
  if(intent==='help') return {reply:'Umím zakázky, docházku, hodiny na zakázce z evidence, zákazníky, materiál a přípravu servisního protokolu. Zápis vždy nejdřív potvrdíte a stejné potvrzení se nespustí dvakrát. Mazání nechávám na stávajících obrazovkách. Správce si může online uložit vlastní zkratku: „Zapamatuj příkaz Ranní přehled; Co máme dnes za práci?“', suggestions:assistantSuggestions()};
  if(intent==='context.reset') return {reply:'Kontext rozhovoru jsem vymazal. Nový příkaz nezačne s předchozím zákazníkem ani zakázkou.'};
  if(intent==='clarify') return {reply:({jobTitle:'Jak se má zakázka jmenovat? Doplňte název a případně zákazníka a datum. Nic jsem nezměnil.',jobDate:'Upřesněte jeden platný termín zakázky. Pokud potřebujete zadat čas nebo více návštěv, použijte plánování návštěv. Nic jsem nezměnil.',jobAmbiguous:'Rozumím, že jde o založení zakázky, ale zadání není jednoznačné. Zadejte jeden název, jeden termín a případně zákazníka. Nic jsem nezměnil.'}[params.reason]||'Příkaz není jednoznačný nebo obsahuje více akcí. Zadejte prosím jednu konkrétní akci. Nic jsem nezměnil.')};
  if(intent==='refused.destructive') return {reply:'Smazání nebo zrušení tady nespouštím, aby se nic omylem neztratilo. Použijte stávající obrazovku záznamu.'};

  if(intent.startsWith('jobs.')||intent.startsWith('protocol.')){
    if(!on(h.features,'jobs')) return {reply:'Zakázky jsou v nastavení firmy vypnuté.'};
  }
  if(intent.startsWith('attendance.')&&!on(h.features,'attendance')) return {reply:'Docházka je v nastavení firmy vypnutá.'};
  if(intent.startsWith('customers.')&&!on(h.features,'customers')) return {reply:'Zákazníci jsou v nastavení firmy vypnutí.'};
  if(intent.startsWith('materials.')&&!on(h.features,'materials')) return {reply:'Materiál je v nastavení firmy vypnutý.'};

  if(intent==='jobs.today'||intent==='jobs.tomorrow'){
    const day = intent==='jobs.today'?today:tomorrow;
    const result = await jobsGet(env,m,h,`/api/jobs?state=all&order=schedule&includeVisits=1&month=${day.slice(0,7)}&day=${day}`);
    const error = blocked(result,'Zakázky se nepodařilo načíst.');
    if(error) return {reply:error};
    const label = intent==='jobs.today'?'Dnes':'Zítra', rows = result.data.jobs||[], page = pageOf(options);
    return listAnswer(`${label} (${day}):\n`+lines(rows, jobLine, 'Žádná návštěva v tento den není.', page*8), rows, page*8);
  }
  if(intent==='jobs.upcoming'||intent==='jobs.plannedServices'||intent==='jobs.week'){
    const type = intent==='jobs.plannedServices'?'&type=service':'';
    const range = weekRange(today);
    const span = intent==='jobs.week'?`&from=${range.start}&to=${range.end}`:`&after=${today}`;
    const result = await jobsGet(env,m,h,`/api/jobs?state=active&order=schedule${intent==='jobs.week'?span:'&after='+today}${type}`);
    const error = blocked(result);
    if(error) return {reply:error};
    const title = intent==='jobs.plannedServices'?'Plánované servisy':intent==='jobs.week'?`Tento týden (${range.start} až ${range.end})`:'Nadcházející zakázky', rows = result.data.jobs||[], page = pageOf(options);
    return listAnswer(`${title}:\n`+lines(rows, jobLine, 'Nic dalšího v plánu není.', page*8), rows, page*8);
  }
  if(intent==='jobs.incomplete'){
    const result = await jobsGet(env,m,h,'/api/jobs?state=incomplete&order=schedule');
    const error = blocked(result);
    if(error) return {reply:error};
    const rows = result.data.jobs||[], page = pageOf(options);
    return listAnswer('Nedokončené zakázky:\n'+lines(rows, jobLine, 'Nedokončená zakázka tu není.', page*8), rows, page*8);
  }
  if(intent==='customers.waitingService'){
    if(!on(h.features,'jobs')) return {reply:'Zakázky jsou v nastavení firmy vypnuté.'};
    const result = await jobsGet(env,m,h,'/api/jobs?state=active&type=service&order=schedule');
    const error = blocked(result);
    if(error) return {reply:error};
    const rows = result.data.jobs||[], page = pageOf(options);
    return listAnswer('Zákazníci, kteří čekají na servis:\n'+lines(rows, job=>`• ${job.customerName||'Zákazník bez jména'} · ${job.title} (${STATUS[job.status]||job.status})`, 'Žádný otevřený servis v zakázkách nevidím.', page*8), rows, page*8);
  }
  if(intent==='jobs.realizationHours') return realizationHours(env, m, h);
  if(intent==='jobs.reschedule'||intent==='jobs.assign'||intent==='jobs.depart'||intent==='jobs.status') return prepareJobCommand(env, m, h, intent, params, today, tomorrow, options);
  if(intent==='attendance.active'||intent==='attendance.arrive'||intent==='attendance.leave') return attendanceCommand(env, m, h, intent, params, today, options);
  if(intent==='jobs.search'||intent==='jobs.history'||intent==='jobs.hours'||intent==='jobs.materials'||intent==='protocol.draft'){
    return jobIntent(env, ctx, m, h, intent, params, today, tomorrow, options);
  }
  if(intent==='jobs.update') return updateJob(env,m,h,params,options);
  if(intent==='jobs.create') return createJob(env, m, h, params, today, tomorrow, options);
  if(intent==='attendance.hours'||intent==='attendance.report') return attendanceIntent(env, m, h, intent, params, today);
  if(intent==='customers.search'||intent==='customers.contact'||intent==='customers.history'||intent==='customers.tariffs') return customerIntent(env, m, h, intent, params, options);
  if(intent==='materials.quote'){
    const catalog=await allAssistantMaterials(env,m,h);
    if(catalog.error)return {reply:catalog.error};
    const plan=planMaterialLines(params.lines,catalog.items);
    if(plan.error)return {reply:plan.error};
    const totals=materialTotals(plan.lines).map(row=>materialMoney(row.amount,row.currency)).join(', ');
    return {reply:'Katalogová cena: '+totals+'.\n'+plan.lines.map(materialSummary).join('\n')+'\nNic jsem neuložil.'};
  }
  if(intent==='materials.search') return materialSearch(env, m, h, params.query||'', options);
  if(intent==='materials.add'||intent==='materials.price'||intent==='materials.readiness'||intent==='materials.shopping') return materialCommand(env, ctx, m, h, intent, params, today, tomorrow, options);
  if(intent==='protocol.check'||intent==='protocol.note') return protocolCommand(env, ctx, m, h, intent, params, options);
  return {reply:'Tomuhle příkazu nerozumím.', suggestions:assistantSuggestions()};
}

async function findJobs(env, m, h, query){
  const q = query?`&q=${encodeURIComponent(query.slice(0,100))}`:'';
  const result = await jobsGet(env,m,h,`/api/jobs?state=all${q}`);
  const error = blocked(result);
  if(error) return {error};
  return {jobs:result.data.jobs||[]};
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
  const dueDate = params.dueDate==='tomorrow'?tomorrow:params.dueDate;
  if(!params.query&&!options.context?.jobId) return {reply:'Upřesněte název zakázky. Nic jsem nezměnil.'};
  let found;
  if(params.current&&!params.query&&options.context?.jobId) found = {jobs:[]};
  else if(!params.current&&!params.query&&options.context?.jobId) found = {jobs:[]};
  else found = await findJobs(env, m, h, params.query||'');
  if(found.error) return {reply:found.error};
  let job;
  if(options.context?.jobId&&!params.query){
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
      const {matches:hits,suggestions}=matchAssistantNames(name,people.data.employees||[]);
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
    if(options.propose) return {reply:summary, job:{id:job.id, title:job.title}, confirm:await propose(env, m, {intent, params:{jobId:job.id, status:params.status, version:job.version}}, summary)};
  }
  if(intent==='jobs.depart'){
    const plan = arrivalPlan();
    const summary = `Označit „${job.title}“ jako na cestě a příjezd ${plan.arrivalDate} v ${plan.arrivalTime}? Stav se změní jen když jste k zakázce přiřazený.`;
    if(options.propose) return {reply:summary, job:{id:job.id, title:job.title}, confirm:await propose(env, m, {intent, params:{jobId:job.id, version:job.version, ...plan}}, summary)};
  }
  return {job:{id:job.id, title:job.title}, ...(await applyStored(env, m, h, intent, {...params, jobId:job.id, dueDate}))};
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
async function attendanceCommand(env, m, h, intent, params, today, options){
  if(!on(h.features,'attendance')) return {reply:'Docházka je v nastavení firmy vypnutá.'};
  const month = today.slice(0,7);
  const people = await attendanceGet(env, m, h, `/api/attendance?month=${month}`+(manager(m)&&intent==='attendance.active'?'&userId=all':''));
  if(!people.ok) return {reply:blocked(people)||'Docházku se nepodařilo načíst.'};
  if(intent==='attendance.active'){
    const open = (people.data.shifts||[]).filter(shift=>shift.endAt==null);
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
  if(intent==='jobs.materials'&&!params.query){
    const day = params.when==='today'?today:tomorrow;
    const result = await jobsGet(env,m,h,`/api/jobs?state=all&order=schedule&includeVisits=1&month=${day.slice(0,7)}&day=${day}`);
    const error = blocked(result);
    if(error) return {reply:error};
    return materialForJobs(env, ctx, m, h, result.data.jobs||[], day);
  }
  if(intent==='jobs.hours'&&params.current&&!params.query){
    const id = options.context?.jobId;
    if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(id)) return {reply:'Napište název zakázky. Otevřenou zakázku v tomto příkazu nevidím a čas z rozvrhu neodhaduji.'};
    const one = await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(id));
    const error = blocked(one, 'Zakázku se nepodařilo načíst.');
    if(error) return {reply:error};
    return {job:{id:id, title:one.data.job?.title||''}, ...(await recordedJobHours(env, m, h, one.data.job, params.person))};
  }
  const found = await findJobs(env, m, h, params.query||'');
  if(found.error) return {reply:found.error};
  if(intent==='jobs.search'){
    const page = pageOf(options);
    if(!params.query) return {reply:'Napište, jakou zakázku mám hledat.'};
    return {...listAnswer(`Zakázky pro „${params.query}“:\n`+lines(found.jobs, jobLine, 'Nic jsem nenašel.', page*8), found.jobs, page*8), ...(found.jobs.length===1&&page===0?{job:{id:found.jobs[0].id,title:found.jobs[0].title}}:{})};
  }
  const picked = oneJob(found.jobs, params.query);
  if(picked.error) return {reply:picked.error};
  if(picked.choices) return {reply:`Našel jsem víc zakázek. Upřesněte název:\n`+lines(picked.choices, jobLine, '')};
  const job = picked.job, withJob = answer=>({job:{id:job.id, title:job.title}, ...answer});
  if(intent==='jobs.history') return withJob(await jobHistory(env, ctx, m, h, job));
  if(intent==='jobs.hours') return withJob(await recordedJobHours(env, m, h, job, params.person));
  if(intent==='jobs.materials') return withJob(await materialForJobs(env, ctx, m, h, [job], job.dueDate||today));
  return withJob(await protocolDraft(env, ctx, m, h, job, options));
}

function jobHoursUnavailable(){
  return {reply:'Odpracované hodiny na zakázce v téhle evidenci nemám. Plánovaný čas z rozvrhu nepoužívám, abych nic neodhadoval.'};
}
async function recordedJobHours(env,m,h,job,person){
  const result=await jobsGet(env,m,h,'/api/jobs/'+encodeURIComponent(job.id)+'/actual-work');
  if(!result.ok)return {reply:blocked(result)||'Evidenci práce nelze načíst.'};
  let rows=result.data.records||[];
  if(!rows.length)return jobHoursUnavailable();
  if(person){
    const people=[...new Map(rows.map(r=>[r.userId,{id:r.userId,name:r.userName}])).values()];
    const {matches}=matchAssistantNames(person,people);
    if(matches.length!==1)return {reply:'Pracovníka nelze v evidenci práce jednoznačně vybrat.'};
    rows=rows.filter(r=>r.userId===matches[0].id);
  }
  const valid=rows.filter(r=>r.valid);
  if(!valid.length)return {reply:'Evidované úseky již neodpovídají docházce; vyžadují kontrolu.'};
  const workMs=valid.reduce((sum,r)=>sum+r.endAt-r.startAt,0);
  return {reply:`Skutečně evidovaná práce na „${job.title}“: ${attendanceHours(workMs)}.${valid.length!==rows.length?' Neplatné úseky po opravě docházky nezapočítávám.':''}`,workMs,travelMs:0};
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
    const items = service.ok?service.data.report?.materialItems||[]:[];
    const note = [service.ok?service.data.job?.materialNote:'', service.ok?service.data.report?.material:''].filter(Boolean).join(' ');
    const status = service.ok?service.data.job?.materialStatus:'';
    const body = items.length?items.map(item=>`${item.name||'položka'} ${item.quantity??''} ${item.unit||''}`.trim()).join(', '):note||'seznam materiálu není vyplněný';
    chunks.push(`• ${job.title}: ${body}${status?` [${status}]`:''}`);
  }
  return {reply:`Materiál na ${day}:\n`+chunks.join('\n')+(list.length>8?`\n…a dalších ${list.length-8} zakázek.`:'')};
}

async function protocolDraft(env, ctx, m, h, job, options){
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
async function createCustomer(env,m,h,params,options){
  if(!manager(m)||options.preview||!on(h.features,'customers')) return {reply:'Zákazníka může vytvořit správce v povolené evidenci mimo náhled role.'};
  const {name,phone='',email='',address='',city=''}=params;
  if(!name||name.length>160||city&&!address||phone&&!/^\+?[0-9 ()-]{3,50}$/.test(phone)||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return {reply:'Doplňte platné jméno a kontaktní údaje. Město uvádějte spolu s adresou. Nic jsem neuložil.'};
  const existing=await allAssistantCustomers(env,m,h);
  if(existing.error) return {reply:existing.error};
  const duplicate=existing.rows.find(c=>foldHint(c.name)===foldHint(name)||email&&c.email?.toLowerCase()===email.toLowerCase()||phone&&(c.phones||[]).some(p=>p.number.replace(/\D/g,'')===phone.replace(/\D/g,'')));
  if(duplicate) return {reply:`Podobný zákazník už existuje: ${customerCard(duplicate,false)}. Nic jsem neuložil.`};
  if(options.propose){
    const summary=`Vytvořit zákazníka „${name}“${phone?' · '+phone:''}${email?' · '+email:''}${address?' · '+[address,city].filter(Boolean).join(', '):''}? Chybějící údaje zůstanou prázdné.`;
    return {reply:summary,confirm:await propose(env,m,{intent:'customers.create',params:{name,phone,email,address,city}},summary)};
  }
  const id=crypto.randomUUID();
  const result=await callJson(()=>handleCustomers(write('/api/customers/'+id,'PUT',{version:0,name,email,irrigationOrigin:'unknown',phones:phone?[{id:crypto.randomUUID(),number:phone,label:''}]:[],addresses:address?[{id:crypto.randomUUID(),address,city,label:''}]:[]},h._headers),env,m,h));
  if(!result.ok) return {reply:result.data.error||'Zákazníka se nepodařilo vytvořit.'};
  return {reply:`Zákazník „${name}“ je založený.`,mutated:'customers',customer:{id,name}};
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
  const dueDate = params.dueDate||(params.when==='tomorrow'?tomorrow:today);
  const title = String(params.title||'Nová zakázka').slice(0,120);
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
      const {matches}=matchAssistantNames(params.customerQuery,existing.rows);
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
  const summary = `Vytvořit zakázku „${title}“${customer?' pro '+customer.name:''} na ${dueDate}${garden?' · zahrada '+garden.name:''}${address?' · adresa '+address.address:''}? Bude plánovaná a bez přiřazení, dokud ji neupravíte.`;
  if(options.propose){
    const discipline = m._workspace?.selectedDiscipline&&m._workspace.selectedDiscipline!=='all'?m._workspace.selectedDiscipline:m._workspace?.disciplines?.[0];
    const confirm = await propose(env, m, {intent:'jobs.create', params:{title, dueDate, discipline:discipline||null,...(customer?{customerId:customer.id}:{}),...(garden?{gardenId:garden.id}:{}),...(address?{customerAddressId:address.id}:{})}}, summary);
    return {reply:summary, confirm};
  }
  const id = crypto.randomUUID();
  const result = await callJson(()=>handleJobs(write('/api/jobs/'+id,'PUT',{
    version:0, title, jobType:'service', status:'planned', incompleteReason:'', description:'Vytvořeno z pracovního asistenta.',
    dueDate, customerName:customer?.name||'', ...(customer?{customerId:customer.id}:{}), ...(garden?{gardenId:garden.id}:{}), ...(address?{customerAddressId:address.id}:{}), assignedTo:'', assignedTos:[], ...(params.discipline?{discipline:params.discipline}:{})
  }, h._headers), env, m, h));
  if(!result.ok) return {reply:result.data.error||'Zakázku se nepodařilo vytvořit.'};
  return {reply:`Zakázka „${result.data.job?.title||title}“ je založená na ${dueDate}.`, mutated:'jobs',job:{id,title}};
}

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
    const included=rows.slice(0,10000),cost=included.reduce((sum,r)=>sum+r.cost_minor,0);
    const detail=kinds.map(([kind,,label])=>label+': '+materialMoney(included.filter(r=>r.kind===kind).reduce((sum,r)=>sum+r.cost_minor,0)));
    const receipt=on(h.features,'fleetReceipts')?'\nZáznamy s přiloženou účtenkou: '+included.filter(r=>r.has_receipt).length+' z '+included.length+'.':'';
    return {reply:`Výdaje vozidel za ${params.month}:\n${detail.join('\n')}\nCelkem: ${materialMoney(cost)}.${receipt}${rows.length>10000?' Přehled je omezen na prvních 10 000 záznamů.':''} Výdaje nejsou přiřazené ke konkrétní zakázce.`};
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

async function attendanceIntent(env, m, h, intent, params, today){
  const month = params.month||today.slice(0,7);
  const people = await attendanceGet(env, m, h, `/api/attendance?month=${month}`+(manager(m)?'&userId=all':''));
  const error = blocked(people, 'Docházku se nepodařilo načíst.');
  if(error) return {reply:error};
  let userId = m.user_id, userName = m.name;
  if(params.person){
    const employees = people.data.employees||[{id:m.user_id, name:m.name}];
    const {matches:hits,suggestions} = matchAssistantNames(params.person, employees);
    if(!hits.length&&suggestions.length) return {reply:'Myslíte '+suggestions.map(person=>person.name).slice(0,8).join(', ')+'? Upřesněte jméno.'};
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
    shifts = shifts.concat((page.data.shifts||[]).filter(shift=>(!params.person&&!params.self&&intent==='attendance.report'&&manager(m))||shift.userId===userId));
  }
  const unique = [...new Map(shifts.map(shift=>[shift.id, shift])).values()];
  let total = 0;
  if(range){
    const start = attendanceInstant(range.start+'T00:00'), end = attendanceInstant(addDays(range.end,1)+'T00:00'), now = Date.now();
    for(const shift of unique){
      const stop = shift.endAt==null?now:shift.endAt;
      total += Math.max(0, Math.min(stop, end)-Math.max(shift.startAt, start));
    }
  }else{
    const row = (people.data.summary||[]).find(item=>item.userId===userId);
    total = row?.durationMs||0;
  }
  const label = period==='week'?'tento týden':period==='lastWeek'?'minulý týden':period==='yesterday'?'včera':period==='today'?'dnes':month;
  const sentence = `${userName}: ${attendanceHours(total)} (${label}).`;
  if(intent==='attendance.report'){
    if(range){
      const startAt = attendanceInstant(range.start+'T00:00'), endAt = attendanceInstant(addDays(range.end,1)+'T00:00'), now = Date.now();
      const byUser = new Map();
      for(const shift of unique){
        const stop = shift.endAt==null?now:shift.endAt;
        const slice = Math.max(0, Math.min(stop, endAt)-Math.max(shift.startAt, startAt));
        const row = byUser.get(shift.userId)||{userName:shift.userName, durationMs:0};
        row.durationMs += slice;
        byUser.set(shift.userId, row);
      }
      const rows = params.person?[{userName, durationMs:total}]:[...byUser.values()];
      const body = rows.map(row=>`• ${row.userName}: ${attendanceHours(row.durationMs||0)}`).join('\n')||sentence;
      return {reply:`Pracovní výkaz ${label}\n${body}\nOtevřená směna se počítá jen do teď.`};
    }
    const rows = manager(m)&&!params.person&&!params.self?(people.data.summary||[]):[{userName, durationMs:total}];
    const body = rows.map(row=>`• ${row.userName}: ${attendanceHours(row.durationMs||0)}`).join('\n')||sentence;
    return {reply:`Pracovní výkaz ${label}\n${body}\nOtevřené směny se do součtu uzavřených hodin nepočítají.`};
  }
  return {reply:sentence};
}

function customerCard(customer, contact){
  const phones = (customer.phones||[]).map(phone=>phone.number).filter(Boolean).join(', ')||'telefon není vyplněný';
  const addresses = (customer.addresses||[]).map(address=>[address.address, address.city].filter(Boolean).join(', ')).filter(Boolean).join('; ');
  const cities = [...new Set((customer.addresses||[]).map(a=>a.city).filter(Boolean))].join(', ');
  const base = `${customer.name}${cities?' · '+cities:''}${customer.email?' · '+customer.email:''}`;
  return contact?`${base}\n${phones}${addresses?'\n'+addresses:''}`:base;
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
  if(query&&intent!=='customers.tariffs'&&(!/[@0-9]/.test(query)||result.data.nextCursor||!list.length)){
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
    const matched = matchAssistantNames(query,candidates,customer=>[customer.name,customer.email,...(customer.phones||[]).map(x=>x.number),...(customer.addresses||[]).map(x=>[x.address,x.city].filter(Boolean).join(' '))]);
    list = matched.matches;
    if(!list.length&&matched.suggestions.length) return {reply:'Myslíte některého z těchto zákazníků?\n'+lines(matched.suggestions,c=>`• ${c.name}`,'')+'\nZadejte přesné jméno.'};
  }
  if(!list.length) return {reply:`Zákazníka „${query}“ nevidím, nebo k němu nemáte přístup.`};
  if(intent==='customers.search'){const page = pageOf(options);return {...listAnswer('Zákazníci:\n'+lines(list, customer=>`• ${customerCard(customer,false)}`, '', page*8), list, page*8),...(list.length===1&&page===0?{customer:{id:list[0].id,name:list[0].name}}:{})};}
  if(list.length>1&&intent!=='customers.tariffs') return {reply:'Vyhovuje víc zákazníků:\n'+lines(list, customer=>`• ${customerCard(customer,false)}`, '')};
  const customer = list[0];
  if(intent==='customers.contact') return {reply:customerCard(customer, true),customer:{id:customer.id,name:customer.name}};
  if(intent==='customers.history'){
    const visits = await jobsGet(env,m,h,`/api/jobs?state=all&q=${encodeURIComponent(customer.name.slice(0,100))}`);
    const subs = on(h.features,'subscriptions')?await subscriptionsGet(env,m,h,`/api/subscriptions?customerId=${encodeURIComponent(customer.id)}`):{ok:false,data:{}};
    const work = visits.ok?lines((visits.data.jobs||[]).filter(job=>job.customerId===customer.id), jobLine, 'Servisní zakázka k němu zatím není.'):'Zakázky se nepodařilo načíst.';
    const plans = subs.ok?(subs.data.subscriptions||[]).slice(0,5).map(item=>`• ${item.status||'předplatné'} ${item.customerName||customer.name}`).join('\n'):'';
    return {reply:`${customer.name}\n${work}${plans?'\nTarif / předplatné:\n'+plans:''}`,customer:{id:customer.id,name:customer.name}};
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

async function materialSearch(env, m, h, query, options){
  if(!query) return {reply:'Napište název nebo kód materiálu.'};
  const result = await materialsGet(env, m, h);
  const error = blocked(result);
  if(error) return {reply:error};
  const needle = query.toLocaleLowerCase('cs');
  const items = (result.data.items||[]).filter(item=>`${item.name} ${item.sku}`.toLocaleLowerCase('cs').includes(needle));
  const page = pageOf(options);
  return listAnswer('Materiál:\n'+lines(items, item=>`• ${item.name}${item.sku?' · '+item.sku:''} · ${item.unit}${item.active?'':' (skrytý)'}`, 'V načteném katalogu nic takového není.', page*8)+(result.data.nextCursor?'\nKatalog pokračuje další stránkou, zkuste přesnější název.':''), items, page*8);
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
  if(intent==='materials.shopping'){
    const day = params.when==='today'?today:tomorrow;
    const result = await jobsGet(env,m,h,`/api/jobs?state=active&order=schedule&includeVisits=1&month=${day.slice(0,7)}&day=${day}`);
    if(!result.ok) return {reply:blocked(result)||'Zakázky se nepodařilo načíst.'};
    const rows = (result.data.jobs||[]).filter(job=>['missing','unchecked'].includes(job.materialStatus||'unchecked'));
    const totals=new Map(), missing=[];
    for(const job of rows.slice(0,30)){
      const detail=await serviceGet(env,ctx,m,h,job.id);
      const items=detail.ok?detail.data.report?.materialItems||[]:[];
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
  const withJob = answer=>({job:{id:current.job.id, title:current.job.title}, ...answer});
  if(intent==='materials.readiness'){
    const state = MATERIAL_STATE[current.job.materialStatus]||current.job.materialStatus||'neznámý';
    const items = current.report?.materialItems||[];
    return withJob({reply:`Materiál u „${current.job.title}“ je ${state}.${current.job.materialNote?' '+current.job.materialNote:''}${items.length?'\nV protokolu: '+items.map(item=>`${item.name} ${item.quantity} ${item.unit}`).join(', '):'\nV protokolu zatím žádná katalogová položka není.'}`});
  }
  if(intent==='materials.price'){
    const items = current.report?.materialItems||[];
    if(!items.length) return {reply:`U „${current.job.title}“ není v protokolu materiál z katalogu, cenu tedy nepočítám.`};
    const totals = materialTotals(items).map(row=>materialMoney(row.amount, row.currency)).join(', ');
    return withJob({reply:`Cena materiálu u „${current.job.title}“: ${totals}.\n`+items.map(materialSummary).join('\n')});
  }
  if(!writer(m)) return {reply:'Materiál do protokolu může zapsat pracovník nebo správce.'};
  if(options.preview) return {reply:'V náhledu role materiál nezapisuji.'};
  const catalog = await allAssistantMaterials(env,m,h);
  if(catalog.error) return {reply:catalog.error};
  const plan = planMaterialLines(params.lines, catalog.items);
  if(plan.error) return {reply:plan.error};
  const existing = current.report?.materialItems||[];
  const preview = plan.lines.map(line=>{
    const previous = existing.find(item=>item.itemId===line.itemId);
    const quantity = previous?Math.round((previous.quantity+line.quantity)*1000)/1000:line.quantity;
    return {...line, quantity, previous:previous?.quantity||0};
  });
  const totals = materialTotals(preview).map(row=>materialMoney(row.amount, row.currency)).join(', ');
  const summary = `Přidat do protokolu „${current.job.title}“:\n`+preview.map(line=>`• ${line.name}: ${line.previous?`k ${line.previous} ${line.unit} přidat a bude `:''}${line.quantity} ${line.unit}`).join('\n')+`\nCena po přidání ${totals}. Uloží se až po potvrzení.`;
  if(options.propose) return {reply:summary, job:{id:current.job.id, title:current.job.title}, confirm:await propose(env, m, {intent, params:{jobId:current.job.id, lines:plan.lines}}, summary)};
  return withJob(await applyMaterialLines(env, ctx, m, h, {jobId:current.job.id, lines:plan.lines}));
}
async function applyMaterialLines(env, ctx, m, h, params){
  if(!writer(m)) return {reply:'Materiál do protokolu může zapsat pracovník nebo správce.'};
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
  const withJob = answer=>({job:{id:current.job.id, title:current.job.title}, ...answer});
  if(intent==='protocol.check'){
    const report = current.report;
    if(!report) return {reply:`U „${current.job.title}“ servisní protokol zatím není. Podpis ani fotografie tu nejsou.`};
    const gaps = [];
    if(!report.customerSignature) gaps.push('chybí podpis zákazníka');
    if(!(report.photoIds||[]).length) gaps.push('chybí fotografie');
    if(!report.work&&!report.notes) gaps.push('chybí popis práce');
    const state = report.documentState==='ready'?'připravený ke schválení':'rozpracovaný';
    return withJob({reply:gaps.length?`Protokol „${current.job.title}“ je ${state}.\n`+gaps.map(gap=>'• '+gap).join('\n'):`Protokol „${current.job.title}“ má podpis, fotografie i popis. Stav: ${state}.`});
  }
  const note = String(params.note||'').trim().slice(0,1000);
  if(!note) return {reply:'Napište text závady nebo poznámky. Nic jsem nezapsal.'};
  if(!writer(m)) return {reply:'Do protokolu může psát pracovník nebo správce.'};
  if(options.preview) return {reply:'V náhledu role do protokolu nezapisuji.'};
  const field = params.field==='notes'?'notes':'defects';
  const label = field==='notes'?'poznámku':'závadu';
  const summary = `Do protokolu „${current.job.title}“ doplnit ${label}: „${note}“? Ostatní údaje protokolu zůstanou.`;
  if(options.propose) return {reply:summary, job:{id:current.job.id, title:current.job.title}, confirm:await propose(env, m, {intent, params:{jobId:current.job.id, field, note}}, summary)};
  return withJob(await applyProtocolNote(env, ctx, m, h, {jobId:current.job.id, field, note}));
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
  if(!file||typeof file!=='object'||Array.isArray(file)||typeof file.text!=='string'||file.text.length>100000) return {reply:'Soubor se nepodařilo přečíst. Pošlete textovou tabulku do 100 kB. Nic jsem neuložil.'};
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
    for(const record of sheet.records){
      const existing = await customersGet(env,m,h,'/api/customers?q='+encodeURIComponent(record.name.slice(0,100)));
      if(!existing.ok) return {reply:blocked(existing)||'Stávající zákazníky se nepodařilo porovnat. Nic jsem neuložil.'};
      if((existing.data.customers||[]).some(customer=>customer.name.toLocaleLowerCase('cs')===record.name.toLocaleLowerCase('cs'))) skipped.push(`${record.name}: už v evidenci je`);
      else records.push(record);
    }
    if(!records.length) return {reply:'Žádného nového zákazníka jsem nenašel.\n'+skipped.slice(0,8).join('\n')};
    const lines = records.slice(0,8).map(record=>`• ${record.name}${record.phone?' · '+record.phone:''}${record.address?' · '+[record.address, record.city].filter(Boolean).join(', '):''}`).join('\n');
    const garden = on(h.features,'gardens')?' Ke každému se podle stávající evidence založí i zahrada se stejným názvem.':'';
    const summary = `Ze souboru ${name} připravím ${records.length} zákazníků.${garden}\n${lines}${records.length>8?'\n…':''}${skipped.length?'\nPřeskočeno: '+skipped.slice(0,5).join('; '):''}\nChybějící údaje nedoplňuji. Uloží se až po potvrzení.`;
    return {reply:summary, confirm:await propose(env, m, {intent:'import.customers', params:{records}}, summary)};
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
async function applyCustomerImport(env, m, h, params){
  if(!manager(m)) return {reply:'Zákazníky zakládá vlastník nebo správce. Nic jsem neuložil.'};
  let saved = 0; const problems = [];
  for(const record of params.records||[]){
    const existing = await customersGet(env,m,h,'/api/customers?q='+encodeURIComponent(record.name.slice(0,100)));
    if(existing.ok&&(existing.data.customers||[]).some(customer=>customer.name.toLocaleLowerCase('cs')===record.name.toLocaleLowerCase('cs'))){problems.push(`${record.name}: už v evidenci je`); continue;}
    const result = await callJson(()=>handleCustomers(write('/api/customers/'+crypto.randomUUID(),'PUT',{
      version:0, name:record.name, email:record.email||'', irrigationOrigin:'unknown',
      phones:record.phone?[{id:crypto.randomUUID(), label:'', number:record.phone}]:[],
      addresses:record.address?[{id:crypto.randomUUID(), label:'', address:record.address, city:record.city||''}]:[]
    }, h._headers), env, m, h));
    if(!result.ok) problems.push(`${record.name}: ${result.data.error||'nepodařilo se uložit'}`);
    else saved++;
  }
  return {reply:`Uloženo ${saved} z ${(params.records||[]).length} zákazníků.${problems.length?'\n'+problems.slice(0,8).join('\n'):''}`, mutated:saved?'customers':null};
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
