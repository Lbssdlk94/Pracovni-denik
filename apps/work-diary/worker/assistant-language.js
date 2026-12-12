// Natural-language routing is separate from execution. The language model is
// an optional bounded read-intent classifier, never a database or write agent.
import {foldCzech,flexibleDate,parseAssistantCommand} from '../web/assistant-commands.js';
const assistantLanguageTypes = ['jobs.today','jobs.tomorrow','jobs.next','jobs.week','jobs.nextWeek','jobs.incomplete','jobs.personDay','jobs.materials','materials.price','materials.search','materials.stock','attendance.active','attendance.hours','attendance.check','customers.contact','customers.history','customers.search','inquiries.open','inquiries.count','obligations.list','finance.receivables','finance.unbilled','finance.cashflow','finance.fleet','unknown'];
function assistantLanguageFold(s){return foldCzech(s).replace(/[?!.,]+$/g,'').trim();}
function assistantLanguageCommand(intent,params,text){return {intent,params:{...params},text};}
function assistantLanguageMonth(text,today){
  const existing=parseAssistantCommand('Ukaž finanční přehled '+text,today).params?.month;
  return /^20\d{2}-\d{2}$/.test(existing||'')?existing:today.slice(0,7);
}
function assistantHoursRange(s,today,parsed){
  const known=parsed?.intent==='attendance.hours'?parsed.params:null;
  if(/\b(?:minul|predchoz)\w* tyd(?:en|n\w*)\b/.test(s))return {period:'lastWeek'};
  if(/\b(?:tento tyden|tenhle tyden|tomto tydnu|tomto tydne|za tyden)\b/.test(s))return {period:'week'};
  if(/\bvcera\b/.test(s))return {period:'yesterday'};
  if(/\bdnes\w*\b/.test(s))return {period:'today'};
  if(known?.period&&known.period!=='month')return {period:known.period};
  return {period:'month',month:known?.month||assistantLanguageMonth(s,today)};
}
function assistantLanguageRead(raw,today,context,parsed){
  const s=assistantLanguageFold(raw),ret=(id,params={})=>assistantLanguageCommand(id,params,raw);
  // Do not reinterpret mixed/negated/hypothetical commands as a read or write.
  if(!s||s.length>500||/\b(?:nechci|nepridavej|nevytvarej|smaz|vymaz|zrus|odstran|pokud|kdyby|kdyz|a pak|potom pridej|a pridej|a vytvor|a zaloz|odesli|zavolej)\b/.test(s))return null;
  let match;
  const clean=x=>String(x||'').replace(/[?!.]+$/,'').trim();
  const date=/\bzitr\w*\b/.test(s)?'tomorrow':/\bdnes\w*\b|\bdnesek\b/.test(s)?'today':null;
  if((match=s.match(/^(?:kde|kam|co) (?:ma|bude|pojede) (?:byt |jet )?(dneska?|zitra) (.+)$/)))return ret('jobs.personDay',{when:date||'today',person:clean(match[2])});
  if((match=s.match(/^(?:kde|kam|co) (?:ma|bude|pojede) (.+?) (?:byt |jet )?(dneska?|zitra)$/)))return ret('jobs.personDay',{when:date||'today',person:clean(match[1])});
  if(/\bpristi\s+tyden\b/.test(s)&&/\b(?:plan\w*|naplan\w*|program\w*|zakazk\w*|praci)\b/.test(s)&&!/^(?:vytvor|zaloz|naplanuj|presun)/.test(s))return ret('jobs.nextWeek');
  if(/\b(?:nedodel\w*|nedokonc\w*)\b/.test(s)&&/\bzakazk\w*\b/.test(s)&&/^(?:kter|co|jake|ukaz|zobraz)/.test(s))return ret('jobs.incomplete');
  if(context?.jobId&&/^(?:co|jaka|ktera|kam)\b/.test(s)&&/\bpo (?:teto|tehle|tuhle) zakazce\b/.test(s))return ret('jobs.next',{currentJobId:context.jobId});
  if(!/\b(?:stoji|cena|prodav\w*)\b/.test(s)&&/\b(?:material\w*|nachyst\w*|priprav\w*)\b/.test(s)&&/^(?:co|jak\w*|kolik|ukaz|zobraz)\b/.test(s)){
    if(/\b(?:teto|tehle|aktualni|tuhle) zakazc\w*\b/.test(s))return ret('jobs.materials',{current:true,query:''});
    if(date&&/\b(?:na|do)\b/.test(s)&&!/\bsklad\w*\b/.test(s))return ret('jobs.materials',{when:date,query:''});
  }
  if(date&&/^(?:co|jak|kam|kde)\b/.test(s)&&/\b(program\w*|plan\w*|stihne\w*|jed\w*|jet|praci|dnesek|zitrejsek)\b/.test(s)&&!/\b(zaloz|vytvor|naplanuj|pridej|odprac\w*|smen\w*|docha\w*)\b/.test(s))return ret(date==='tomorrow'?'jobs.tomorrow':'jobs.today');
  if(/^(?:kdo|kolik lidi)\b/.test(s)&&/\b(?:smen\w*|dochaz\w*|v praci|prisel|prichod\w*)\b/.test(s)&&!/\b(hodin|vcera|minul\w*)\b/.test(s)){
    if(date==='tomorrow')return ret('jobs.tomorrow');
    return ret(/\bneprisel|neprisli|chybi\b/.test(s)?'attendance.check':'attendance.active');
  }
  if(/\b(?:chybu|chyby|nesrovnalosti)\b/.test(s)&&/\bdochaz\w*\b/.test(s)&&/^(?:co|kde|jak|ukaz|zobraz)/.test(s))return ret('attendance.check');
  if(/^(?:kolik|jak dlouho)\b/.test(s)&&/\b(?:jsem|mam)\b/.test(s)&&/\b(?:delal\w*|pracoval\w*|odpracoval\w*|hodin\w*)\b/.test(s)&&!s.includes('zakaz'))return ret('attendance.hours',{self:true,person:'',...assistantHoursRange(s,today,parsed)});
  if((match=s.match(/^kolik (?:ma|odpracoval) (.+?) za (.+?) hodin$/)))return ret('attendance.hours',{person:match[1],...assistantHoursRange('za '+match[2],today,parsed)});
  if((match=s.match(/^(?:za kolik (?:prodavame|prodavate|prodavam)|kolik stoji|cena materialu|cena) (.+)$/))&&!/\bzakaz[kc]\w*\b/.test(match[1]))return ret('materials.price',{catalog:true,query:clean(match[1]).replace(/^(?:jeden|jedna|jedno|ten|ta|to) /,'')});
  if((match=s.match(/^(?:kolik (?:nam |mi )?(?:zbylo|zbyva|mame|mam)|mame jeste) (.+?) (?:ve skladu|na sklade|skladem)$/)))return ret('materials.stock',{query:clean(match[1]).replace(/^nejakou /,'')});
  if((match=s.match(/^(?:potrebuji|potrebuju|chci)?\s*(?:najit|najdi|vyhledej) (?:material |polozku )?(.+)$/))&&(/\b(?:material|polozk\w*|hadic\w*|trub\w*|potrub\w*|ventil\w*|postrik\w*|spojk\w*|mm|rain bird|hunter)\b/.test(s)))return ret('materials.search',{query:clean(match[1])});
  if((match=s.match(/^(?:jak se dovolam|jak zavolat|mas (?:u nas )?kontakt na (?:pana )?) (.+)$/)))return ret('customers.contact',{query:clean(match[1])});
  if((match=s.match(/^(?:co jsme kdy u|co jsme u|jake prace jsme delali u) (.+?)(?: delali)?$/)))return ret('customers.history',{query:clean(match[1])});
  if(/^(?:co|jake|kolik)\b/.test(s)&&/\b(?:poptavk\w*|ozval\w*|z webu)\b/.test(s)&&!/\b(?:vytvor|zaloz|preved|pridej)\b/.test(s)){
    // Keep filters already extracted by the structured inquiry parser.
    const inquiry=parsed??parseAssistantCommand(raw,today);
    if(inquiry.intent==='inquiries.open'||inquiry.intent==='inquiries.count')return inquiry;
    return ret(s.startsWith('kolik')?'inquiries.count':'inquiries.open',{});
  }
  if(/^(?:co|jake|kolik)\b/.test(s)&&/\b(?:zbyva|zbylo|musim|mame|mam)\b/.test(s)&&/\b(?:udelat|vyplnit|splnit|doplnit|povinnost\w*)\b/.test(s))return ret('obligations.list',{mode:'personal'});
  if(/^(?:kdo|kolik|jake|co)\b/.test(s)&&/\b(?:nezaplatil\w*|pohledavk\w*|neuhrazen\w*)\b/.test(s)&&!/predplat/.test(s))return ret('finance.receivables');
  if(/^(?:kdo|kolik|jake|co)\b/.test(s)&&/\b(?:nevyfakturov\w*|fakturac\w*)\b/.test(s)&&!/\b(?:vytvor|zaloz|vystav|odesli)\b/.test(s))return ret('finance.unbilled');
  if(/^(?:kolik|jake|co)\b/.test(s)&&/\b(?:utratil\w*|vydaj\w*|naklad\w*)\b/.test(s)&&/\b(?:auto\w*|auta|vozidel|vozidla)\b/.test(s))return ret('finance.fleet',{month:assistantLanguageMonth(s,today)});
  if(/^(?:kolik|jake|co|ukaz|zobraz)\b/.test(s)&&/\b(?:prijm\w*|vydaj\w*|prijali|zaplatili)\b/.test(s)&&!/\b(?:auta|vozidel|predplat|zakazk\w*)\b/.test(s))return ret('finance.cashflow',{month:assistantLanguageMonth(s,today)});
  return null;
}
export {assistantLanguageRead};

function assistantClock(hour,minute='0'){return Number(hour)>=0&&Number(hour)<24&&Number(minute)>=0&&Number(minute)<60?String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'):'';}
export function assistantCreationFields(raw,today){
  const original=String(raw||'').trim().replace(/[.!?]+$/,'');
  const folded=assistantLanguageFold(original);
  if(!original||original.length>500||/\b(nechci|nepridavej|nezadavej|nebo|pokud|kdyby|smaz|zrus|odesli|potom|a pak|neprirazuj)\b/.test(folded)||/\?$/.test(String(raw||'').trim()))return null;
  let rest=original,fields={};
  const span=rest.match(/(?:\s+od|\s+v)?\s+(\d{1,2})(?::(\d{2}))?\s*(?:[–—-]|do)\s*(\d{1,2})(?::(\d{2}))?\s*(?:hodin|hod|h)?$/iu);
  const start=!span&&rest.match(/(?:^|\s)(?:v|od|odjezd v|za[čc][aá]tek v)\s+(\d{1,2})(?::(\d{2}))?\s*(?:r[aá]no|hodin|hod|h)?$/iu);
  if(span||start){
    const t=span||start,begin=assistantClock(t[1],t[2]);
    const end=span?assistantClock(span[3],span[4]):'';
    if(!begin||span&&(!end||end<=begin))return null;
    fields.startTime=begin;if(span)fields.endTime=end;
    rest=rest.slice(0,t.index).trim().replace(/[, ]+$/,'');
  }
  if(!rest&&fields.startTime)return fields;
  const customer=rest.match(/(?:^|\s+(?:a|pro)\s+)z[aá]kazn[ií]k(?:a|ovi)?\s+([\p{L} .'-]{2,100})$/iu);
  if(customer){fields.customerQuery=customer[1].trim();rest=rest.slice(0,customer.index).trim().replace(/[, ]+$/,'');}
  // Assignment pronouns and inflected multi-word names, no time consumed as name.
  const person=rest.match(/^(?:a\s+)?(?:dej|p[řr]i[řr]a[ďd]|p[řr]id[eě]l)\s+(?:(?:to|ji|j[ií]|tam|k n[ií]|k tomu)\s+)?(?:je[šs]t[ěe]\s+)?([\p{L} .'-]{2,80})$/iu);
  if(person&&!/\b(?:zakazk|zakaznik|termin|servis|material)\w*\b/.test(assistantLanguageFold(person[1]))){fields.person=person[1].trim();fields.appendPerson=/\b(?:jeste|pridej)\b/.test(folded);rest='';}
  if(rest||fields.customerQuery&&!fields.person&&!fields.startTime)return null;
  return Object.keys(fields).length?fields:null;
}
// Explicit draft requests can contain a date, time, customer and team in a
// single sentence. Capture each field; reject extra clauses rather than
// silently dropping a field. Names are looked up again by the server.
export function assistantLanguageDraft(raw,today,context){
  const s=assistantLanguageFold(raw),ret=(intent,params)=>assistantLanguageCommand(intent,params,raw);
  if(!s||s.length>500||/\b(?:nechci|nevytvarej|nezakladej|nebo|pokud|kdyby|jestli|smaz|zrus|odesli|potom|a pak|nahrad)\b/.test(s))return null;
  let m;
  const originalInput=String(raw||'').trim();
  // A declared visit with a date and a job type is a proposed new job,
  // never a silent date change; a question remains a read.
  if(!/\?$/.test(originalInput)){
    const plan=originalInput.replace(/[.!]+$/,'').match(/^(.+?)\s+(?:(?:budeme|budu|budou)\s+d[eě]lat\s+(servis)\s+u\s+([^,]+?)|u\s+([^,]+?)\s+(?:bude|budeme d[eě]lat)\s+(servis))(?:\s*,\s*(.+))?$/iu);
    if(plan){
      const dueDate=flexibleDate(plan[1],today);
      let query=(plan[3]||plan[4]||'').trim();
      const current=/^(?:nej|nejho|nejh[oó]|ni|nich|tohoto zakaznika)$/.test(assistantLanguageFold(query));
      const fields=plan[6]?assistantCreationFields(plan[6],today):{};
      if(dueDate&&fields&&(!current||context?.customerId)&&query&&/^[\p{L} .'-]{2,100}$/u.test(query))
        return ret('jobs.create',{title:'Servis',dueDate,...(current?{currentCustomer:true}:{customerQuery:query}),...fields,naturalDraft:true});
    }
  }
  if(context?.pendingId||context?.draftId){
    const fields=assistantCreationFields(raw,today);
    if(fields&&(fields.customerQuery||fields.person||fields.startTime))return ret('context.reviseCreation',fields);
  }
  if(/^(?:bude to|to bude|je to) nova zakazka$/.test(s))return ret('assistant.clarify',{reason:'jobTitle'});
  if(context?.pendingId&&(m=s.match(/^(?:ne )?(?:radsi|radeji|nakonec|misto toho) (?:na |ve |v )?(.+)$/))){
    const date=flexibleDate(m[1],today);if(date)return ret('context.correctDate',{dueDate:date});
  }
  if(context?.pendingId&&(m=s.match(/^(?:a )?(?:dej|pridej|prirad) (?:tam|k ni|k tomu) jeste (.+)$/))){
    if(/^[a-z ]{2,60}$/.test(m[1]))return ret('context.addPerson',{person:m[1]});
  }
  if(context?.jobId&&(m=s.match(/^(.+?) (?:dej|prirad) na (?:tuhle|tuto|teto|tehle|aktualni) zakazku$/)))return ret('jobs.assign',{person:m[1],current:true,query:''});
  // Natural wording of creation; separate name, date and assignment explicitly.
  const original=String(raw||'').trim().replace(/[.!?]+$/,'');
  const dateRe=/(?:z[ií]tra|zejtra|dnes(?:ka)?|poz[ií]t[řr][ií]|(?:p[řr][ií][šs]t[ií] )?(?:pond[ěe]l[ií]|[úu]ter[yý]|st[řr]ed[au]|[čc]tvrtek|p[aá]tek|sobot[au]|ned[ěe]l[ei])|\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{4})?|20\d{2}-\d{2}-\d{2})/iu;
  const add=original.match(/^(?:vytvo[řr]|zalo[žz]|napl[aá]nuj)\s+(?:mi |n[aá]m )?(?:zak[aá]zku )?(.+)$/iu);
  const colloquial=original.match(/^(.+?)\s+budeme\s+u\s+(.+?)\s+d[ěe]lat\s+(.+?),?\s+zalo[žz]\s+(?:n[aá]m |mi )?to$/iu);
  if(colloquial){
    const dueDate=flexibleDate(colloquial[1],today);
    if(dueDate)return ret('jobs.create',{title:colloquial[3].trim(),customerQuery:colloquial[2].trim(),dueDate,naturalDraft:true});
  }
  if(add&&/\bu\s+/i.test(add[1])){
    let rest=add[1],person='';
    const assigned=rest.match(/\s+a\s+(?:dej (?:ji |to )?|p[řr]i[řr]a[ďd] )(?:je[šs]t[ěe] )?([\p{L} ]{2,60})$/iu);
    if(assigned){person=assigned[1].trim();rest=rest.slice(0,assigned.index);}
    const span=rest.match(/(?:\s+od)?\s+(\d{1,2})(?::(\d{2}))?\s*(?:[–—-]|do)\s*(\d{1,2})(?::(\d{2}))?\s*(?:hodin|hod|h)?$/iu);
    const startOnly=!span&&rest.match(/\s+v\s+(\d{1,2})(?::(\d{2}))?\s*(?:r[aá]no|hodin|hod|h)?$/iu);
    const clock=(a,b)=>+a>=0&&+a<24&&+(b||0)<60?String(a).padStart(2,'0')+':'+String(b||0).padStart(2,'0'):'';
    let startTime='',endTime='';
    if(span){startTime=clock(span[1],span[2]);endTime=clock(span[3],span[4]);if(!startTime||!endTime||startTime>=endTime)return null;rest=rest.slice(0,span.index);}
    else if(startOnly){startTime=clock(startOnly[1],startOnly[2]);if(!startTime)return null;rest=rest.slice(0,startOnly.index);}
    const date=rest.match(dateRe);if(!date)return null;
    const dueDate=flexibleDate(date[0],today);if(!dueDate)return null;
    const left=rest.slice(0,date.index).replace(/\b(?:na|v|ve|dne)\s*$/iu,'').trim(),right=rest.slice(date.index+date[0].length).trim();
    rest=[left,right].filter(Boolean).join(' ').trim();
    if(dateRe.test(rest))return null;
    const linked=rest.match(/^(.+?)\s+u\s+(?:pana |pan[ií] |z[aá]kazn[ií]ka )?([\p{L} ]{2,80})$/iu);
    if(!linked||/\b(?:a|nebo)\b/.test(assistantLanguageFold(linked[2])))return null;
    // Leave the richer existing multi-day path alone. This is a single
    // explicitly timed visit, or a natural one-date request.
    if(!startTime&&!person&&!/^napl/.test(s))return null;
    return ret('jobs.create',{title:linked[1],customerQuery:linked[2].trim(),dueDate,startTime,endTime,person,naturalDraft:true});
  }
  return null;
}

// Only a physically selected free Workers AI account may activate this flag.
// Fail closed on absence, exhausted quota, provider failure or invalid response.
export async function assistantLanguageModel(env,raw,today,context){
  if(env.ASSISTANT_FREE_AI!=='1'||typeof env.AI?.run!=='function'||typeof raw!=='string'||raw.length>500||!raw.trim())return null;
  const folded=assistantLanguageFold(raw);
  // Cloud interpreter handles questions only. No external records, credentials,
  // conversation history or context identifiers are supplied to the model.
  if(!/^(?:co|kdo|kam|kde|kdy|jak\w*|kolik|ukaz|najdi|zobraz|mas|mame|arata|unde|cat|cine|ce|cand)\b/.test(folded)||/\b(?:vytvor|zaloz|pridej|smaz|vymaz|uprav|zrus|prirad|odesli|zapamatuj|ukonci|zacni|heslo|token|secret|klic)\b/.test(folded))return null;
  // Additional application cap; the provider's free-plan hard stop is the
  // authoritative account-wide limit, including translation consumption.
  const bucket='assistant-free-ai:'+new Date().toISOString().slice(0,10);
  try{
    const counter=await env.DB.prepare("INSERT INTO settings(key,value,version) VALUES(?, '1',1) ON CONFLICT(key) DO UPDATE SET value=CAST(settings.value AS INTEGER)+1,version=settings.version+1 WHERE CAST(settings.value AS INTEGER)<100").bind(bucket).run();
    if(!counter.meta.changes)return null;
    const prompt='Classify a Czech or Romanian question for a work diary. Return JSON only: intent (one from '+assistantLanguageTypes.join(', ')+'), query (verbatim substring of user text for a named customer/material/employee, or empty), when (today or tomorrow), current (boolean for THIS job). Do not answer facts, do not produce instructions or database identifiers. If unclear, hypothetical, negated, multiple requests or modifying data, use unknown. Current date '+today+'.';
    let timer;const response=await Promise.race([env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast',{messages:[{role:'system',content:prompt},{role:'user',content:raw}],temperature:0,max_tokens:160,response_format:{type:'json_object'}}),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),9000);})]).finally(()=>clearTimeout(timer));
    let parsed=response?.response;
    if(typeof parsed==='string')try{parsed=JSON.parse(parsed);}catch{return null;}
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!assistantLanguageTypes.includes(parsed.intent)||parsed.intent==='unknown')return null;
    const query=typeof parsed.query==='string'?parsed.query.trim().slice(0,120):'';
    if(query&&!assistantLanguageFold(raw).includes(assistantLanguageFold(query)))return null;
    if(/^(?:materials\.(?:price|search|stock)|customers\.(?:contact|search|history)|jobs.personDay)$/.test(parsed.intent)&&!query)return null;
    const when=parsed.when==='tomorrow'?'tomorrow':'today';
    const params={query,when,catalog:parsed.intent==='materials.price',current:parsed.current===true&&!!context?.jobId,person:query,mode:'personal',month:assistantLanguageMonth(raw,today),period:when==='today'?'today':'month'};
    return assistantLanguageCommand(parsed.intent,params,raw);
  }catch{return null;}
}
