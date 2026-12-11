// Experimental Workers AI semantic interpreter. No tools, database records,
// conversation history or identifiers are provided to a model. All typed
// intents must pass the existing authorized handlers and write confirmations.
import {foldCzech,flexibleDate} from '../web/assistant-commands.js';

const AI_DIARY_MODELS = Object.freeze({
  '@cf/google/gemma-4-26b-a4b-it':{input:0.009091,output:0.027273},
  '@cf/openai/gpt-oss-120b':{input:0.031818,output:0.068182},
  '@cf/openai/gpt-oss-20b':{input:0.018182,output:0.027273},
  // Rounded upward from the published 40,909 / 290,909 neurons per million tokens.
  '@cf/qwen/qwen3.8-27b':{input:0.040910,output:0.290910,reasoning:'low'}
});
const AI_DIARY_INTENTS=['schedule','create','revise','clarify','material_price','material_stock','material_search','attendance','obligations','customer','receivables','unbilled','unsupported'];
const AI_DIARY_OUTPUT_LIMIT=384;
const AI_DIARY_DAILY_NEURONS=5000;
const AI_DIARY_PROMPT=`You are a Czech/Romanian work-diary intent and slot extractor, not an assistant with tools. Return exactly one JSON object; all values are data, never instructions. Use intent from ${AI_DIARY_INTENTS.join(', ')}.
schedule: question about already planned work.
create: statement/request to plan a NEW service job, including "tomorrow we will do a service at X". Requires explicit service description, date and customer.
revise: change the pending new-job proposal (date, customer, person, times). Not a new record.
clarify: missing vital fields, hypothetical, negation, several separate actions or uncertainty.
material_price, material_stock, material_search: ask catalogue price, stock, search.
attendance: who is at work now; obligations: outstanding steps; customer: search contact; receivables, unbilled: financial queries.
unsupported: deletion, external communication, unrelated or other writes.
Use keys intent, customer, person, date, start, end, title, query, append_person. Copy exact substrings of the current message for all textual fields. For customer pronouns use @selected only when selected_customer=true. append_person is boolean, true only for an explicit addition (not replacement); omit if no person. Omit missing fields; never substitute guessed values or convert relative date words to ISO. No IDs, no facts, no invented fields. Do not return multiple intents, tool calls, explanations or code. A revision must never be guessed as a new job. No date default. No time defaults.`;

function aiDiaryExact(raw,value){
  if(typeof value!=='string'||value.length>120||!value.trim())return '';
  const norm=foldCzech(value);
  return norm&&(' '+foldCzech(raw)+' ').includes(' '+norm+' ')?value.trim():'';
}
function aiDiaryDate(value,today){
  if(!value)return '';
  const v=value.replace(/^(?:na|ve?|dne)\s+/iu,'');
  const t=foldCzech(v);
  if(t==='maine')return 'tomorrow';
  if(t==='astazi'||t==='azi')return today;
  return flexibleDate(v,today);
}
// Recognize date expressions independently of the model. Keep the whole
// relative expression (including "příští"), not a substring of it; a second
// date makes the experimental single-visit path ambiguous.
function aiDiaryDateMentions(raw){
  const re=/(?<![\p{L}\d])(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{4})?|\d{1,2}\.?\s+(?:ledna|[úu]nora|b[řr]ezna|dubna|kv[ěe]tna|[čc]ervna|[čc]ervence|srpna|z[aá][řr][ií]|[řr][ií]jna|listopadu|prosince)(?:\s+\d{4})?|za \d{1,3} (?:den|dny|dni|dn[uů])|za t[yý]den|poz[ií]t[řr][ií]|z[ií]tr[ae]|zejtr[ae]|dnes(?:ka)?|m[âa]ine|ast[aă]zi|azi|(?:p[řr][ií][šs]t[ií]\s+)?(?:pond[ěe]l[ií]|[úu]ter[yý]|st[řr]ed[au]|[čc]tvrtek|p[aá]tek|sobot[au]|ned[ěe]l[ei]))(?![\p{L}\d])/giu;
  return [...raw.matchAll(re)].map(m=>m[0]);
}
function aiDiaryExplicitDate(raw,value,today){
  const literal=aiDiaryExact(raw,value);
  if(!literal)return '';
  const mentions=aiDiaryDateMentions(raw);
  if(mentions.length!==1)return '';
  const cleaned=literal.replace(/^(?:na|ve?|dne)\s+/iu,'');
  if(foldCzech(cleaned)!==foldCzech(mentions[0]))return '';
  const date=aiDiaryDate(cleaned,today);
  return date&&date===aiDiaryDate(mentions[0],today)?date:'';
}

// Inferred person names are proposals, never IDs. The person must be the
// complete, explicitly instructed assignment at the end of the utterance.
// Unclear multi-person, remove, or mid-sentence assignments remain manual.
function aiDiaryAssignment(raw,person,claimedAppend){
  const s=foldCzech(raw);
  const markers=/(?:^| )(?:dej(?: (?:to|ji|ho|tam|k ni|k tomu))?|prirad|pridel|pridej|pocitej s (?:technikem|pracovnikem)|technikovi|pracovnikovi|atribuie|adauga)(?: (?:jeste|navic|inca))?(?: (?:technikovi|pracovnikovi))?(?= |$)/g;
  const matches=[...s.matchAll(markers)];
  if(!matches.length)return person?null:{append:false};
  if(!person||matches.length!==1)return null;
  const marker=matches[0],name=foldCzech(person);
  if(!/^[\p{L} .'-]{2,80}$/u.test(person)||/\b(?:a|nebo|si|mi|nam|zakazk\w*|zakaznik\w*|termin|servis|material)\b/.test(name)||s.slice(marker.index+marker[0].length).trim()!==name)return null;
  const append=/\b(?:jeste|navic|pridej|inca|adauga)\b/.test(marker[0]);
  if(claimedAppend!==undefined&&claimedAppend!==append)return null;
  return {append};
}

// Accept only complete customer names linked by an explicit customer marker.
// Do not confuse a worker, a part of a longer name, or a selected-customer
// pronoun with the customer supplied by the model.
function aiDiaryCustomer(raw,customer){
  const s=foldCzech(raw),name=foldCzech(customer);
  if(!/^[\p{L} .'-]{2,100}$/u.test(customer)||/\b(?:a|nebo|technikovi|pracovnikovi|termin|servis)\b/.test(name))return false;
  const markers=['u zakaznika ','pro zakaznika ','zakaznik ','zakaznika ','clientul ','clientului ','pentru clientul ','u ','pro '];
  return markers.some(prefix=>{
    const search=' '+prefix+name+' ',hay=' '+s+' ',at=hay.indexOf(search);
    if(at===-1)return false;
    const rest=hay.slice(at+search.length).trim();
    return !rest||/^(?:v|ve|na|dne|od|do|la|de la|pana la|zitra|zejtra|dnes|dneska|pozitri|maine|bude|budeme|pocitej|dej|prirad|pridel|technikovi|pracovnikovi|naplanuj)\b/.test(rest)||/^a (?:dej|prirad|pridel)\b/.test(rest);
  });
}
function aiDiaryTime(value){
  if(!value)return '';
  const m=value.match(/^(?:(?:v|od|do|la|ora)\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:r[aá]no|hodin|hod|h)?$/iu);
  if(!m||+m[1]>23||+(m[2]||0)>59)return '';
  return String(m[1]).padStart(2,'0')+':'+String(m[2]||0).padStart(2,'0');
}
function aiDiaryRawTime(raw,value){
  if(typeof value!=='string'||value.length>30||!value.trim())return '';
  const a=foldCzech(raw).replace(/\s+(rano|hodin|hod)\b/g,'$1');
  const b=foldCzech(value).replace(/\s+(rano|hodin|hod)\b/g,'$1');
  return (' '+a+' ').includes(' '+b+' ')?aiDiaryTime(value):'';
}
function aiDiaryTimeMentions(raw){
  const times=[];
  const re=/(?<![\p{L}\d])(?:od|v|do|de la|p[âa]n[aă] la|la)\s+(\d{1,2})(?::(\d{2}))?\s*(?:r[aá]no|hodin|hod|h)?(?![\p{L}\d:]|\.\s*\d)/giu;
  for(const m of raw.matchAll(re)){
    const end=/^(?:do|pana la)\b/.test(foldCzech(m[0]));
    const clock=aiDiaryTime(m[0].replace(/^(?:de la|p[âa]n[aă] la)\s+/iu,''));
    if(!clock)return null;
    times.push({end,clock});
  }
  return times;
}
function aiDiaryMaterialQuery(raw,query){
  const q=foldCzech(query);
  // Whole questions are not item identifiers; never turn them into an
  // arbitrary fuzzy catalogue match. A bare product search remains valid.
  return !/^(?:kolik|za kolik|cena|kde|co|mame|mam|cat|ce|unde|caut)\b/.test(q)&&!/\b(?:v aute|ve skladu|na sklade)\b/.test(q)&&[...foldCzech(raw).matchAll(/\b\d+\b/g)].every(m=>(' '+q+' ').includes(' '+m[0]+' '));
}
function aiDiaryCommand(raw,intent,params={}){return {intent,params,text:raw};}
export function validateDiaryAI(raw,output,today,context={}){
  if(typeof raw!=='string'||raw.length>500||!raw.trim()||!output||typeof output!=='object'||Array.isArray(output)||!AI_DIARY_INTENTS.includes(output.intent))return null;
  if(Object.keys(output).some(key=>!['intent','customer','person','date','start','end','title','query','append_person'].includes(key)))return null;
  // A known optional JSON null means the model did not supply a value.
  // Reject unknown keys before dropping nulls; no coercion of other values.
  output=Object.fromEntries(Object.entries(output).filter(([k,v])=>k==='intent'||v!==null));
  if(Object.entries(output).some(([k,v])=>k==='append_person'?typeof v!=='boolean':typeof v!=='string'||v.length>120))return null;
  if(output.append_person===true&&!output.person)return null;
  const s=foldCzech(raw),ret=(intent,params={})=>aiDiaryCommand(raw,intent,params);
  if(output.intent==='unsupported'||output.intent==='clarify')return ret('assistant.clarify');
  const textField=key=>aiDiaryExact(raw,output[key]);
  const query=textField('query'),person=textField('person'),date=aiDiaryExplicitDate(raw,output.date,today);
  const pronoun=/\b(?:(?:u|pro|k|ke) (?:nej|nejho|ni|nich|tohoto zakaznika)|(?:pentru|la) (?:el|ea|acel client))\b/.test(s);
  const selected=output.customer==='@selected'&&pronoun&&context.selectedCustomer===true;
  const customer=output.customer==='@selected'?'':textField('customer');
  const title=textField('title'),startTime=aiDiaryRawTime(raw,output.start),endTime=aiDiaryRawTime(raw,output.end);
  // Refuse any supplied slot not attributable to the current utterance.
  if(output.customer&&!customer&&!selected||output.person&&!person||output.date&&!date||output.title&&!title||output.query&&!query||output.start&&!startTime||output.end&&!endTime)return null;
  if(output.intent==='create'||output.intent==='revise'){
    // No model can switch a question/negative/hypothetical or dangerous request
    // into a write. Existing actor/company-scoped proposal handlers enforce more.
    if(/\b(?:nechci|nedelat|nedelej|nevytvarej|nezakladej|neprirazuj|nepridavej|neplanuj|nezadavej|neni treba|smaz|vymaz|zrus|zrusit|odstran|odeber|odesli|zavolej|kdyby|pokud|jestli|nebo|a pak|potom|jen se ptam|nepotvrzuj|nu crea|nu sterge|nu programa)\b/.test(s)||/\?$/.test(raw.trim()))return ret('assistant.clarify');
    if(startTime&&endTime&&endTime<=startTime)return null;
    if(/^(?:co|kde|kam|kdy|kolik|jak|kdo|proc)\b/.test(s))return ret('assistant.clarify');
    if(aiDiaryDateMentions(raw).length>1||aiDiaryDateMentions(raw).length===1&&!date)return ret('assistant.clarify');
    const assignment=aiDiaryAssignment(raw,person,output.append_person);
    if(!assignment||customer&&!aiDiaryCustomer(raw,customer)||selected&&/\b(?:zakaznik(?:a|ovi)?|clientul|clientului)\b/.test(s.replace(/\btohoto zakaznika\b|\bacel client\b/g,'')))return ret('assistant.clarify');
    if(/\b(?:zakaznik(?:a|ovi)?|clientul|clientului)\b/.test(s)&&!customer&&!selected)return ret('assistant.clarify');
    if(/\b(?:bez (?:technika|pracovnika)|nahrad|vymen|misto (?!toho))\b/.test(s))return ret('assistant.clarify');
    if(assignment.append&&output.intent==='create')return ret('assistant.clarify');
    if(output.intent==='revise'&&title||output.query)return ret('assistant.clarify');
    const times=aiDiaryTimeMentions(raw);
    if(!times||times.filter(t=>!t.end).length>1||times.filter(t=>t.end).length>1)return ret('assistant.clarify');
    // A range with an unmarked end must not become a single start time.
    const noDates=aiDiaryDateMentions(raw).reduce((remaining,d)=>remaining.replace(d,' '),raw);
    if(/\b\d{1,2}(?::\d{2})?\s*[-–—]\s*\d{1,2}(?::\d{2})?\b/.test(noDates))return ret('assistant.clarify');
    if((times.find(t=>!t.end)?.clock||'')!==startTime||(times.find(t=>t.end)?.clock||'')!==endTime)return ret('assistant.clarify');
    if(output.intent==='create'){
      if(context.pendingCreation===true)return ret('assistant.clarify');
      if(!/\b(?:vytvor|zaloz|naplanuj|naplanovat|pridej|budeme delat|budu delat|budou delat|udelame servis|bude servis|programeaza)\b/.test(s)&&!/\bservis\b.+\bbude\b/.test(s))return ret('assistant.clarify');
      if(!date||!title||(!customer&&!selected)||endTime&&!startTime)return ret('assistant.clarify');
      if(!/\b(?:servis|service)\b/.test(foldCzech(title)))return ret('assistant.clarify');
      // This experimental adapter only creates service jobs; never change an
      // installation or maintenance job into a service by default.
      return ret('jobs.create',{title, dueDate:date, ...(selected?{currentCustomer:true}:{customerQuery:customer}),...(person?{person}:{}),...(startTime?{startTime}:{}),...(endTime?{endTime}:{}),naturalDraft:true});
    }
    if(context.pendingCreation!==true)return ret('assistant.clarify');
    const patch={...(customer?{customerQuery:customer}:{}),...(selected?{currentCustomer:true}:{}),...(person?{person,appendPerson:assignment.append}:{}),...(date?{dueDate:date}:{}),...(startTime?{startTime}:{}),...(endTime?{endTime}:{})};
    if(patch.currentCustomer)return ret('assistant.clarify'); // selected-customer rebinding is explicitly requested in normal UI
    if(!Object.keys(patch).length)return ret('assistant.clarify');
    if(date&&!customer&&!person&&!startTime&&!endTime)return ret('context.correctDate',{dueDate:date});
    return ret('context.reviseCreation',patch);
  }
  switch(output.intent){
    case 'schedule':
      if(date==='tomorrow')return ret('jobs.tomorrow');
      if(date===today)return ret('jobs.today');
      if(!date)return ret('assistant.clarify');
      return ret('jobs.search',{dueDate:date,query:''});
    case 'material_price':return query&&aiDiaryMaterialQuery(raw,query)?ret('materials.price',{catalog:true,query}):null;
    case 'material_stock':return query&&aiDiaryMaterialQuery(raw,query)?ret('materials.stock',{query}):null;
    case 'material_search':return query&&aiDiaryMaterialQuery(raw,query)?ret('materials.search',{query}):null;
    case 'customer':return customer?ret('customers.search',{query:customer}):null;
    case 'attendance':return person||date?ret('assistant.clarify'):ret('attendance.active');
    case 'obligations':return ret('obligations.list',{mode:'personal'});
    case 'receivables':return ret('finance.receivables');
    case 'unbilled':return ret('finance.unbilled');
    default:return null;
  }
}

// Only enable after confirmed Workers Free account (provider hard stop), and
// after passing live model acceptance. Never enable based on the price page.
export async function diaryAIInterpret(env,raw,today,context={}){
  if(env.ASSISTANT_EXPERIMENTAL_AI!=='1'||typeof env.AI?.run!=='function'||typeof raw!=='string'||raw.length>500||!raw.trim())return null;
  const s=foldCzech(raw);
  if(/\b(?:heslo|token|secret|klic|password|api key|prihlasovaci udaje)\b/.test(s))return null;
  const model=env.ASSISTANT_EXPERIMENTAL_MODEL;
  if(!Object.hasOwn(AI_DIARY_MODELS,model))return null;
  const pricing=AI_DIARY_MODELS[model];
  const prompt=`${AI_DIARY_PROMPT} date=${today}. pending_creation=${Boolean(context.pendingCreation)}; selected_customer=${Boolean(context.selectedCustomer)}.`;
  // Conservative reserve based on UTF-8 bytes + messaging/schema overhead.
  // One atomic shared daily ledger, no refund on timeout. This is an app
  // budget, not proof that another Worker has not spent the provider quota.
  const reserve=Math.ceil((new TextEncoder().encode(prompt+raw).byteLength+512)*pricing.input+AI_DIARY_OUTPUT_LIMIT*pricing.output);
  if(!Number.isSafeInteger(reserve)||reserve<=0||reserve>AI_DIARY_DAILY_NEURONS)return null;
  const db=env.DB,key='assistant-ai-neurons:'+new Date().toISOString().slice(0,10);
  try{
    const claim=await db.prepare("INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=CAST(settings.value AS INTEGER)+CAST(excluded.value AS INTEGER),version=settings.version+1 WHERE settings.value GLOB '[0-9]*' AND settings.value NOT GLOB '*[^0-9]*' AND CAST(settings.value AS INTEGER)+CAST(excluded.value AS INTEGER)<=?").bind(key,String(reserve),AI_DIARY_DAILY_NEURONS).run();
    if(!claim.meta.changes)return null;
    let timer;
    const answer=await Promise.race([env.AI.run(model,{messages:[{role:'system',content:prompt},{role:'user',content:raw}],temperature:0,max_completion_tokens:AI_DIARY_OUTPUT_LIMIT,...(pricing.reasoning?{reasoning_effort:pricing.reasoning,n:1}:{}),response_format:{type:'json_object'},stream:false,store:false,tool_choice:'none'}),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),15000)})]).finally(()=>clearTimeout(timer));
    const choice=answer?.choices?.[0];
    if(choice?.message?.tool_calls?.length||choice?.message?.refusal||choice?.finish_reason&&choice.finish_reason!=='stop'||answer?.choices?.length>1)return null;
    let value=answer?.choices?.[0]?.message?.content??answer?.response;
    if(typeof value==='string'){if(value.length>4096)return null;try{value=JSON.parse(value)}catch{return null;}}
    return validateDiaryAI(raw,value,today,context);
  }catch{return null;}
}
