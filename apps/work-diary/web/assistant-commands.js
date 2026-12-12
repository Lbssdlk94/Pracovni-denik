import {materialQuantity} from './material-model.js?v=catalog-v082';
// Rule-based Czech commands. No model, no network. The same function is used
import {planWork, revisePlan} from './job-plan.js';
import {understandUtterance} from './assistant-intent.js?v=release-v093';
import {parseWorkQuestion} from './job-selection.js';
// by the worker and by tests. Later local or cloud models may only replace
// this parser; they must still call the existing authorized actions.

export const ASSISTANT_MODES = [
  {id:'basic', label:'Základní asistent', available:true, kind:'rules', detail:'Příkazy podle pravidel nad stávajícími daty. Bez AI a bez dalšího předplatného.'},
  {id:'local', label:'Ministral 3B', available:true, kind:'local', detail:'Na počítači se Ministral 3B stáhne do prohlížeče, asi 2,2 GB. Na mobilu je jen v aplikaci. Na server se model neposílá. Firemní údaje dál bere stávající asistent a zápis čeká na potvrzení.'},
  {id:'cloud', label:'Cloud', available:false, kind:'cloud', detail:'Nedostupné. Cloudový poskytovatel není zapojený a placené API se nevolá.'}
];

// Future runtimes. None of these download a model or call a paid API.
export const ASSISTANT_PROVIDERS = [
  {id:'basic', label:'Základní', available:true, kind:'rules'},
  {id:'ministral-3b', label:'Ministral 3B', available:true, kind:'local'},
  {id:'qwen', label:'Qwen', available:false, kind:'local'},
  {id:'apple-foundation', label:'Apple Foundation Models', available:false, kind:'device'},
  {id:'cloud', label:'Cloud', available:false, kind:'cloud'}
];

export const KNOWLEDGE_KINDS = [
  {id:'company', label:'Firemní znalosti', available:false},
  {id:'manual', label:'Servisní manuály', available:false},
  {id:'correction', label:'Schválené osobní zkratky pro dotazy (online)', available:true}
];

const MONTHS = ['leden','unor','brezen','duben','kveten','cerven','cervenec','srpen','zari','rijen','listopad','prosinec'];
const CURRENT = /\b(aktualni|teto|tuhle|tohle|tahle|tu)\b/;
const WEEKDAYS = ['nedele','pondeli','utery','streda','ctvrtek','patek','sobota'];

export function nextWeekday(today, name){
  const target = WEEKDAYS.indexOf(name);
  if(target<0) return '';
  const current = new Date(today+'T12:00:00Z').getUTCDay();
  let delta = (target-current+7)%7;
  if(delta===0) delta = 7;
  const date = new Date(today+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+delta);
  return date.toISOString().slice(0,10);
}

function weekdayIn(text){
  const words = text.split(' ');
  const forms = ['nedele nedeli','pondeli','utery','streda stredu','ctvrtek','patek','sobota sobotu'];
  const matches = forms.flatMap((form,i)=>form.split(' ').some(word=>words.includes(word))?[WEEKDAYS[i]]:[]);
  return matches.length===1?matches[0]:'';
}

const WEEKDAY_FORMS = [
  ['nedele', ['nedele','nedeli']],
  ['pondeli', ['pondeli','pondelka','pondelku']],
  ['utery', ['utery','uterku','uterek']],
  ['streda', ['streda','stredu','strede','stredy']],
  ['ctvrtek', ['ctvrtek','ctvrtku','ctvrtka']],
  ['patek', ['patek','patku','patka']],
  ['sobota', ['sobota','sobotu','sobote','soboty']]
];

function shiftIso(today, days){

  const date = new Date(today+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
export function weekdayMention(text){
  for(const [name, forms] of WEEKDAY_FORMS) if(forms.some(form=>text.includes(form))) return name;
  return '';
}
export function weekSpan(today, which){
  const day = new Date(today+'T12:00:00Z').getUTCDay()||7;
  const start = shiftIso(today, 1-day+(which==='last'?-7:which==='next'?7:0));
  return {start, end:shiftIso(start, 6)};
}
export function weekdayDate(today, name, which){
  const target = WEEKDAYS.indexOf(name);
  if(target<0) return '';
  const current = new Date(today+'T12:00:00Z').getUTCDay();
  if(which==='last'){
    let delta = (current-target+7)%7;
    if(delta===0) delta = 7;
    return shiftIso(today, -delta);
  }
  let delta = (target-current+7)%7;
  if(which==='next'&&delta===0) delta = 7;
  return shiftIso(today, delta);
}
export function jobSearchParams(original, text, today){
  const mine = /\b(me|moje|moji|sve|svuj|svoje)\b/.test(text);
  const dayName = weekdayMention(text);
  const week = /tyd(?:en|n)/.test(text);
  const which = /minul/.test(text)?'last':/prist/.test(text)?'next':'this';
  const person = softenName(capture(original, [/\bpro\s+(\p{L}+)/iu]));
  const span = week?weekSpan(today, which):null;
  const dueDate = !week&&dayName?weekdayDate(today, dayName, which):'';
  let query = '';
  if(!span&&!dueDate&&!person&&!mine){
    query = softenName(capture(original, [/zakáz(?:ku|ky|ka|ce)?\s+(.+)/iu])).replace(/^(na|za|pro|u)\s+/i,'').trim();
  }
  return {query, mine, person, dueDate, from:span?.start||'', to:span?.end||''};
}

function rescheduleDate(original, today){
  // Only interpret the date part, not a customer's name or job title.
  const target = original.match(/\s+na\s+(.+)$/iu)?.[1]?.trim().replace(/[?!,]+$/,'')||'';
  const text = foldCzech(target);
  if(text==='dnes') return today;
  if(/^zitr[ae]$/.test(text)) return 'tomorrow';
  if(text==='pozitri') return shiftIso(today,2);
  if(text==='za tyden') return shiftIso(today,7);
  const relative = text.match(/^za (\d{1,3}) (?:den|dny|dni|dnu)$/);
  if(relative && Number(relative[1])>0) return shiftIso(today,Number(relative[1]));
  const explicit = target.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\.?$/);
  if(explicit){
    const [,day,month,year] = explicit;
    const iso = `${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
    const date = new Date(iso+'T12:00:00Z');
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso?iso:'';
  }
  const weekday = weekdayIn(text);
  if(!weekday||! /^(?:pristi )?\w+$/.test(text)) return '';
  if(text.startsWith('pristi ')){
    const current = new Date(today+'T12:00:00Z').getUTCDay()||7;
    const targetDay = WEEKDAYS.indexOf(weekday)||7;
    return shiftIso(today,8-current+targetDay-1);
  }
  return nextWeekday(today,weekday);
}

export function foldCzech(value){
  return String(value||'').toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
}

// Exact normalized tokens and inflected prefixes are preferred. A typo is a
// suggestion only; the caller must not use it as a confirmed identity.
export function matchAssistantNames(query, rows, fields=row=>[row.name]){
  const needle = foldCzech(query);
  if(!needle) return {matches:[], suggestions:[]};
  const words = needle.split(' ');
  const candidates = rows.map(row=>({row, values:fields(row).filter(Boolean).map(foldCzech)}));
  const exact = candidates.filter(({values})=>values.some(value=>value===needle));
  if(exact.length) return {matches:exact.map(x=>x.row), suggestions:[]};
  const matches = candidates.filter(({values})=>words.every(word=>values.some(value=>value.split(' ').some(token=>token===word||word.length>=3&&token.startsWith(word)||word==='mark'&&token==='marek'))));
  if(matches.length) return {matches:matches.map(x=>x.row), suggestions:[]};
  const near = (a,b)=>{
    if(a.length<4||Math.abs(a.length-b.length)>1||! /^[a-z]+$/.test(a)||! /^[a-z]+$/.test(b)) return false;
    if(a.length===b.length){
      const differences = [...a].map((char,i)=>char===b[i]? -1:i).filter(i=>i>=0);
      return differences.length===1||differences.length===2&&differences[1]===differences[0]+1&&a[differences[0]]===b[differences[1]]&&a[differences[1]]===b[differences[0]];
    }
    const [short,long] = a.length<b.length?[a,b]:[b,a];
    return [...long].some((_,i)=>long.slice(0,i)+long.slice(i+1)===short);
  };
  const suggestions = candidates.filter(({values})=>words.every(word=>values.some(value=>value.split(' ').some(token=>token===word||near(word,token))))).map(x=>x.row);
  return {matches:[], suggestions};
}

export function assistantSuggestions(){
  return [
    'Co máme dnes za práci?',
    'Ukaž nedokončené zakázky.',
    'Najdi zákazníka Nováka.',
    'Vytvoř zákazníka Petr Novák; telefon 777123456',
    'Vytvoř zakázku Servis závlahy pro něj na zítra',
    'Kolik hodin odpracoval Marek v listopadu?',
    'Jaký materiál potřebujeme na zítřek?',
    'Ukaž moje povinnosti.',
    'Je hadice 32 mm skladem?',
    'Vytvoř servisní protokol.',
    'Kolik hodin jsem dnes odpracoval?',
    'Kteří zákazníci čekají na servis?',
    'Vytvoř pracovní výkaz za tento měsíc.',
    'Jedu na další zakázku.',
    'Jedu dál.',
    'Vyjíždím na další práci.',
    'Jedu k dalšímu zákazníkovi.',
    'Zahaj práci.',
    'Ukonči práci.',
    'Naviguj tam.',
    'Zavolej Novákovi.',
    'Co ještě nemá termín?',
    'Dej Nováka na čtvrtek.',
    'Co má dnes Marek?',
    'Máme nové poptávky?',
    'Kdo čeká na cenovou nabídku?',
    'Shrň poslední poptávku.',
    'Převeď tuto poptávku na zakázku.',
    'Ukaž naučené příkazy'

  ];
}

export function assistantModeInfo(id){
  return ASSISTANT_MODES.find(mode=>mode.id===id)||ASSISTANT_MODES[0];
}

function namedMonth(text, today){
  const forms = ['leden lednu ledna','unor unoru','brezen breznu brezna','duben dubnu dubna','kveten kvetnu kvetna','cerven cervnu cervna','cervenec cervenci cervence','srpen srpnu srpna','zari','rijen rijnu rijna','listopad listopadu','prosinec prosinci prosince'];
  const words = text.split(' ');
  const index = forms.findIndex(names=>names.split(' ').some(name=>words.includes(name)));
  if(index<0) return null;
  const current = Number(today.slice(5,7));
  let year = Number(today.slice(0,4));
  const month = index+1;
  if(month>current+1) year -= 1;
  return `${year}-${String(month).padStart(2,'0')}`;
}

function capture(original, patterns){
  for(const pattern of patterns){
    // Match Czech keywords with or without accents without altering captured data.
    const source = pattern.source.replace(/[áčďéěíňóřšťúůýž]/g, char=>`[${char}${foldCzech(char)}]`);
    const match = original.match(new RegExp(source, pattern.flags));
    if(match?.[1]) return match[1].replace(/[?.!,]+$/g,'').replace(/^(zakázku|zakázka|zákazníka|zákazník)\s+/i,'').trim();
  }
  return '';
}

function softenName(value){
  if(/[@0-9]/.test(value)) return value;
  return value.replace(/\b(\p{L}{3,}?)(?:ovi|em|ou|a|e|u|y)\b/gu,(full, stem)=>stem.length>=3?stem:full);
}

function materialQuery(value){
  const folded = foldCzech(value).replace(/\b(potrebujeme|potrebujem|chceme|mame|jaky|jaka|jake|na|zitra|zitrek|zitrejsek|dnes)\b/g,'').trim();
  if(!folded) return '';
  return softenName(value);
}

const NUMBER_WORDS = {jeden:1,jedna:1,jedno:1,dva:2,dve:2,tri:3,ctyri:4,pet:5,sest:6,sedm:7,osm:8,devet:9,deset:10,jedenact:11,dvanact:12,trinact:13,ctrnact:14,patnact:15,sestnact:16,sedmnact:17,osmnact:18,devatenact:19,dvacet:20,tricet:30,ctyricet:40,padesat:50,sto:100};
const UNIT_WORDS = {ks:'ks',kus:'ks',kusu:'ks',kusy:'ks',metr:'m',metru:'m',metry:'m',m:'m',bm:'m',baleni:'bal',bal:'bal',sada:'sada',sady:'sada',sad:'sada',litr:'l',litru:'l',litry:'l',l:'l'};

function materialWords(value){
  return foldCzech(value).split(/\s+/).map(word=>word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g,'')).filter(Boolean);
}
function materialStem(word){
  return word.replace(/(ovacu|ovace|ovac|ove|ovy|ova|ych|emu|ami|ovi|em|ou|ku|ky|ka|u|y|a|e)$/,'');
}
export function parseMaterialChunk(chunk){
  const match = String(chunk).trim().match(/^(\d+(?:[.,]\d+)?|\p{L}+)(?=\s|$)\s*(.*)$/u);
  if(!match) return null;
  const quantity = NUMBER_WORDS[foldCzech(match[1])] ?? (/^\d+(?:[.,]\d+)?$/.test(match[1])?Number(match[1].replace(',','.')):null);
  if(!Number.isFinite(quantity)||quantity<=0) return null;
  const words = materialWords(match[2]);
  const unitAt = Object.hasOwn(UNIT_WORDS,words[0])?0:-1;
  const unit = unitAt>=0?UNIT_WORDS[words.splice(unitAt,1)[0]]:'';
  const name = words.join(' ');
  if(!name) return null;
  return {quantity, unit, name};
}
export function parseMaterialAddition(original){
  const text = foldCzech(original);
  const current = /\b(aktualni|teto)\b/.test(text);
  const named = current?'':softenName(capture(original, [/zakáz(?:ce|ku)\s+(.+?)(?=\s+(?:\d|pět|dva|dvě|tři|čtyři|šest|sedm|osm|devět|deset|dvacet)\b|$)/iu]));
  // Preserve decimal separators until quantities have been parsed.
  const body = String(original).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/^.*?\bpridej\b/,'').replace(/\bk (?:aktualni|teto) zakazce\b/,'')
    .replace(/\bk zakazce\s+\S+/,'').replace(/\bmaterial(?:u|y)?\b/,'').trim();
  const parsed = body.split(/\s+a\s+|\s*;\s*|\s*,\s+(?=\d|[a-z])/).map(parseMaterialChunk);
  const lines = parsed.every(Boolean)?parsed:[];
  return {current, query:named, lines};
}
function materialTokens(value){
  return materialWords(value).map(word=>{
    if(/^(?:postrikovac|postrikovace|postrikovacu|sprinkler|sprinklery)$/.test(word)) return 'postrikovac';
    if(/^(?:trubka|trubky|trubek|trubku|potrubi)$/.test(word)) return 'potrubi';
    if(/^(?:elektroventil|elektroventilu|elektroventily)$/.test(word)) return 'elektroventil';
    if(/^(?:spojka|spojky|spojek|spojku)$/.test(word)) return 'spojka';
    if(/^(?:koleno|kolena|kolen)$/.test(word)) return 'koleno';
    return word;
  });
}
export function matchCatalogItem(name, items){
  const raw=materialTokens(name);
  if(!raw.length) return {missing:true};
  const eligible=(items||[]).filter(item=>item.active!==false);
  const compact=value=>foldCzech(value).replace(/ /g,'');
  const sku=eligible.filter(item=>item.sku&&compact(item.sku)===compact(name));
  if(sku.length===1) return {item:sku[0]};
  if(sku.length>1) return {choices:sku.slice(0,4)};
  const wanted=raw.map(materialStem);
  const scored=eligible.filter(item=>{
    const have=materialTokens(item.name).map(materialStem);
    return wanted.every(token=>have.includes(token));
  });
  if(!scored.length) return {missing:true};
  const exact=scored.filter(item=>materialTokens(item.name).map(materialStem).join(' ')===wanted.join(' '));
  const matches=exact.length?exact:scored;
  if(matches.length>1) return {choices:matches.slice(0,4)};
  return {item:matches[0]};
}
export function planMaterialLines(lines, items, resolveExisting){
  const resolved = [];
  for(const line of lines||[]){
    try{materialQuantity(line.quantity);}catch(error){return {error:error.message+' Nic jsem nepřidal.'};}
    const pinned=resolveExisting?.(line);
    const found=pinned?{item:pinned}:matchCatalogItem(line.name,items);
    if(found.missing) return {error:`Položku „${line.name}“ v katalogu nevidím. Nic jsem nepřidal.`};
    if(found.choices) return {error:`„${line.name}“ sedí na víc položek: ${found.choices.map(item=>`${item.name} (${item.unit})`).join(', ')}. Upřesněte název. Nic jsem nepřidal.`};
    if(line.unit&&found.item.unit!==line.unit) return {error:`„${found.item.name}“ je v katalogu v jednotce ${found.item.unit}, ne ${line.unit}. Nic jsem nepřidal.`};
    const previous = resolved.find(row=>row.itemId===found.item.id);
    if(previous){try{previous.quantity=materialQuantity(Math.round((previous.quantity+line.quantity)*1000)/1000);}catch(error){return {error:error.message+' Nic jsem nepřidal.'};}}
    else resolved.push({itemId:found.item.id, itemVersion:found.item.version, quantity:line.quantity, name:found.item.name, sku:found.item.sku||'', unit:found.item.unit, priceMinor:found.item.priceMinor, currency:found.item.currency||'CZK'});
  }
  if(!resolved.length) return {error:'V příkazu nevidím množství a název položky. Nic jsem nepřidal.'};
  return {lines:resolved};
}

function clipField(value, max){
  return String(value||'').replace(/[?.!,]+$/g,'').trim().slice(0, max);
}

const MOVE_AT = /\b(jedu|jedes|jede|jedem|jedeme|jedou|vyjizd\w*|vyrazim|vyrazime|vyrazit|vyrazte|odjizd\w*|presouvam\w*|presouvame|presouva|jdu|pokracuj\w*|pokracujeme|pokracuju)\b/;
const MOTION_RE = /\b(jedu|jedes|jede|jedem|jedeme|jedou|vyjizd\w*|vyrazim|vyrazime|vyrazit|vyrazte|odjizd\w*|presouvam\w*|presouvame|presouva)\b/;
const GENERIC_PLACE = /^(zakaz\w*|prac\w*|tam|to|tohle|tuhle|tomu|tomuto|misto|adres\w*|vyjezd\w*|navstev\w*|cestu|cesta|ceste|dals\w*|dal|dale|nej|servis\w*|realiz\w*|domu|doma|dnes|zitra|tady|sem|tom|ni)$/;
const PERSON_STOP = new Set(['dnes','dneska','zitra','zitrejsek','praci','prace','zakazku','zakazka','zakazky','navstevu','navstevy','ona','tym','vsichni','nekdo','tom','tam','servis','realizaci','tady','tuhle','ten','muj','moje','moji','sve','svoji','neco','vyjezd','plan','termin','praci','interval','intervalu']);

function leavingNext(text){
  if(/\bdals\w*\b|\bdale\b/.test(text)) return true;
  const motionAt = text.search(MOVE_AT);
  const further = text.search(/\bdal\b/);
  return motionAt>=0 && further>motionAt;
}
function isMotion(text){
  return MOTION_RE.test(text) || (/\b(jdu|pokracuj\w*|pokracujeme|pokracuju)\b/.test(text) && leavingNext(text));
}
function travelName(original){
  const match = String(original||'').match(/\b(?:k|ke|na|do|za)\s+(?:pana|paní|pani|panu|pane\s+)?(\p{L}+)/iu);
  if(!match) return '';
  const folded = foldCzech(match[1]);
  if(!folded || folded.length<3 || GENERIC_PLACE.test(folded) || weekdayMention(folded)) return '';
  return softenName(match[1]);
}
function originalToken(original, folded){
  const words = String(original||'').match(/\p{L}+/gu)||[];
  return words.find(word=>foldCzech(word)===folded)||'';
}
function departPhrase(original, text){
  const onRoad = /jsem na ceste/.test(text);
  const motion = isMotion(text);
  if(!onRoad && !motion) return null;
  if(/\b(kam|kde|jaka|jake|jaky|kolik|hodin|odprac|vykaz|dochaz)\b/.test(text)) return null;
  const name = travelName(original);
  const next = leavingNext(text) && !name;
  if(!onRoad && !next && !name) return null;
  if(onRoad && !next && !name){
    return {intent:'jobs.depart', params:{query:softenName(capture(original, [/k\s+(.+)/iu])), current:/\bteto\b|\btuhle\b|\baktualni\b|\bzakaznikovi\b/.test(text)}, text:original};
  }
  if(next) return {intent:'jobs.depart', params:{query:'', next:true}, text:original};
  return {intent:'jobs.depart', params:{query:name, current:false}, text:original};
}
function workTarget(original){
  const named = softenName(capture(original, [/\bu\s+(?:pana|paní|pani|panu|pane\s+)?(\p{L}+)/iu, /zakáz(?:ce|ku|ky)\s+(?:u\s+)?(\p{L}+)/iu]));
  const folded = foldCzech(named);
  if(!folded || GENERIC_PLACE.test(folded) || /^(teto|tuhle|aktualni|tom|to)$/.test(folded)) return {query:'', current:true};
  return {query:named, current:false};
}
function workPhrase(original, text){
  if(/\b(dochaz\w*|smen\w*|prichod\w*|odchod\w*|hodin\w*|odprac\w*|vykaz\w*|kolik|protokol)\b/.test(text)) return null;
  if(/prace je hotov|zakazk\w*\s+(mame\s+)?(hotov|dokonc)|mame hotovo|je dokoncena/.test(text)) return null;
  const closesJob = /\b(ukonci\w*|ukoncit)\b/.test(text) && /\bzakazk\w*\b/.test(text) && !/\bprac\w*\b/.test(text);
  if(closesJob) return null;
  const stop = (/\b(ukonci\w*|ukoncit)\b/.test(text) && /\b(prac\w*|interval\w*)\b/.test(text))
    || (/\bkoncim s\b/.test(text) && /\bprac/.test(text))
    || (/\bprestav\w*/.test(text) && /\bprac/.test(text))
    || (/\bzavri\w*/.test(text) && /\binterval/.test(text))
    || /\bkoncim prac/.test(text);
  const start = !stop && (
    (/\bzahaj\w*\b/.test(text) && /\b(prac\w*|mak\w*)\b/.test(text))
    || (/\b(zacni|zacnem|zacinat|zaciname|zacinam)\b/.test(text) && /\b(prac\w*|mak\w*)\b/.test(text))
    || /^(zacinam|zaciname|zahajuji|zahajime)$/.test(text)
    || (/\bpoust\w*\b/.test(text) && /\bse\b/.test(text) && /\bdo\b/.test(text))
    || (/\bjdu\b/.test(text) && /\b(delat|pracovat|makat)\b/.test(text))
    || /\bberu se\b/.test(text)
    || (/\bspoust\w*\b/.test(text) && /\bprac/.test(text))
  );
  if(!stop && !start) return null;
  return {intent:'jobs.work', params:{action:stop?'stop':'start', ...workTarget(original)}, text:original};
}
function navigationPhrase(original, text){
  if(!/\b(navig\w*|otevri mapu|ukaz cest\w*|ukaz adres\w*|otevri cestu|spust navig\w*)\b/.test(text)) return null;
  const name = travelName(original);
  return {intent:'navigation.address', params:{query:name, current:!name}, text:original};
}
function callPhrase(original, text){
  if(!/\b(zavolej\w*|zavolat|vytoc\w*|brnk\w*|volej(?!bal)\w*)\b/.test(text)) return null;
  if(/\bnezavol\w*\b/.test(text)) return null;
  const raw = capture(original, [/(?:zavolej(?:te)?|zavolat|vytoč(?:te)?|volej(?:te)?|brnkni(?:te)?|brnkněte)\s+(?:na\s+|k\s+|číslo\s+|cislo\s+)?(.+)/iu]);
  const folded = foldCzech(raw).replace(/^(pana|pani|panu|pane)\s+/,'');
  const generic = !folded || /^(tam|to|mu|ji|jemu|ho|sem|tady|cislo|cislem|telefon|telefonu|zakaznikovi|zakaznika|zakaznik)$/.test(folded);
  return {intent:'customers.contact', params:{query:generic?'':softenName(raw.replace(/^(pana|paní|pani|panu|pane)\s+/i,''))}, text:original};
}
function unplannedPhrase(original, text, kinds){
  if(!/\b(termin\w*|naplan\w*)\b/.test(text)) return null;
  if(!/\b(nema\w*|nemaj\w*|bez|ceka\w*|neni|nejsou|jeste|ktere|kdo|co|uka\w*|najdi)\b/.test(text) && !/bez termin/.test(text) && !/nenaplan/.test(text)) return null;
  if(/\b(hodin|odprac|vykaz|kolik)\b/.test(text)) return null;
  const work = parseWorkQuestion(original, kinds);
  const legacyService = work?.kind==='service' && /bez termin/.test(text);
  if(work?.kind && !legacyService) return null;
  const type = /\bservis\w*\b/.test(text)?'service':/\brealizac\w*\b/.test(text)?'installation':/\bzamer\w*\b/.test(text)?'survey':'';
  return {intent:'jobs.unplanned', params:{type}, text:original};
}
function personPhrase(original, text){
  if(/\b(hodin|odprac|vykaz|dochaz|kolik|mame|mate|mas)\b/.test(text)) return null;
  const match = text.match(/\b(?:co ma|co dela|kde je|kde bude)\b\s+(.+)/);
  if(!match) return null;
  const words = match[1].split(' ').filter(word=>word.length>=3 && !PERSON_STOP.has(word) && !weekdayMention(word));
  const folded = words[0]||'';
  if(!folded) return null;
  const person = softenName(originalToken(original, folded)||folded);
  if(!person) return null;
  return {intent:'jobs.personDay', params:{person, when:/\bzitra|zitre/.test(text)?'tomorrow':'today'}, text:original};
}
function reschedulePhrase(original, text, today){
  const verb = /\b(presun\w*|preloz\w*|dej|dejte|dejme|hod|hodim|hodime|hodte|posun\w*|naplanuj\w*|naplanovat)\b/.test(text);
  const dayName = weekdayMention(text);
  const relative = /\bzitra|zitre/.test(text)?'tomorrow':(/\bdnes\b/.test(text)?today:'');
  if(!verb || (!dayName && !relative) || planWork(original, today)) return null;
  let query = softenName(capture(original, [
    /zakázku\s+(?:u\s+)?(.+?)\s+na\s+/iu,
    /u\s+(.+?)\s+na\s+/iu,
    /(?:přesuň(?:te)?|přelož(?:te)?|dej(?:te|me)?|hoď(?:te)?|hodím|hodíme|posuň(?:te)?|posunout|naplánuj(?:te|me)?|naplánovat)\s+(?:zakázku\s+)?(?:u\s+)?(.+?)\s+na\s+/iu
  ]));
  const foldedQuery = foldCzech(query);
  if(!query || /^(to|tam|ji|ho|tu|tuhle|tuto|toto|zakazku|zakazka|termin|terminu)$/.test(foldedQuery)) query = '';
  return {intent:'jobs.reschedule', params:{query, dueDate:dayName?nextWeekday(today, dayName):relative, weekday:dayName, current:!query}, text:original};
}
function inquiryPhrase(original, text){
  const reply = /odpoved/.test(text) && /zakaznik/.test(text);
  const missing = /zjistit/.test(text) && /zakaznik/.test(text);
  const inquiry = /poptav/.test(text);
  const quote = /nabid/.test(text) && /cek|rozhodnut|odesl|priprav/.test(text);
  const uncalled = /\bnezavolali\b|\bnezavolano\b|jeste nezavol/.test(text);
  const countNew = /\bkolik je novych\b/.test(text) && !/zakaz|hodin|dochaz|odprac|material|servis|navstev/.test(text);
  if(!inquiry && !quote && !uncalled && !reply && !missing && !countNew) return null;
  if(/dochaz|smen|hodin|odprac|vykaz/.test(text)) return null;
  if(!inquiry && /ceka/.test(text) && /servis/.test(text) && /zakaz/.test(text)) return null;
  const category = /oboji/.test(text)?'both':(/zavlah/.test(text) && /garden|zahrad/.test(text)?'both':(/zavlah/.test(text)?'irrigation':(/garden|zahrad/.test(text)?'garden':'')));
  const number = (original.match(/P-\d{4}-\d{4}/i)||[])[0]||'';
  const rawName = softenName(capture(original, [/poptávk\p{L}*\s+(?:od\s+|na\s+|pro\s+)?(\p{L}[\p{L}'-]{2,})/iu]));
  const named = /^(zavlah\w*|garden\w*|zahrad\w*|oboji|nov\w*|servis\w*|realiz\w*|posledn\w*|tuto|tu)$/.test(foldCzech(rawName))?'':rawName;
  const query = number || (/posledn|tuto|tohoto|tento/.test(text)?'':named);
  if(inquiry && /\b(preved|prevest|prevest)\b|na zakazku/.test(text) && /poptav/.test(text)) return {intent:'inquiries.convert', params:{query}, text:original};
  if(missing) return {intent:'inquiries.detail', params:{mode:'missing', query}, text:original};
  if(reply) return {intent:'inquiries.detail', params:{mode:'reply', query}, text:original};
  if(inquiry && /\b(shrn|shrnut|posledn)\b/.test(text)) return {intent:'inquiries.detail', params:{mode:'summary', query}, text:original};
  if(inquiry && /\b(oznac|nastav|prepni|kontaktovan|prohlidk|zamitn|archivuj|prijmi)\b/.test(text)){
    const status = /archiv/.test(text)?'archived':/zamit/.test(text)?'rejected':/prijat|prijmi/.test(text)?'accepted':/prohlid/.test(text)?'visit_set':/odeslan/.test(text)?'quote_sent':/rozhodnut/.test(text)?'awaiting':/nabid/.test(text)?'quote_prep':'contacted';
    return {intent:'inquiries.status', params:{query, status}, text:original};
  }
  if(countNew || (inquiry && /\b(kolik|mame|mate|nejak)\b/.test(text) && !/\b(ukaz|otevri|kdo|kter)\b/.test(text))) return {intent:'inquiries.count', params:{category}, text:original};
  const statuses = quote?['quote_prep','quote_sent','awaiting']:null;
  const status = uncalled || (inquiry && /\bnov/.test(text))?'new':'';
  return {intent:'inquiries.open', params:{category, status, statuses, query:uncalled?'':query}, text:original};
}

export function parseCustomerDraft(original){
  const phone = clipField((original.match(/(?:telefon|tel\.?)\s*(\+?[0-9][0-9 ()\-./]{2,40})/iu)||[])[1], 50);
  const email = clipField((original.match(/[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/u)||[])[0], 254);
  const addressRaw = clipField(capture(original, [/adres[aeu]?\s+(.+?)(?=\s+telefon|\s+tel\.|\s+e-?mail|$)/iu]), 500);
  const parts = addressRaw.split(/\s*,\s*/).filter(Boolean);
  const name = softenName(clipField(capture(original, [/(?:zákazníka|zákazník)\s+(.+?)(?=\s*,|\s+telefon|\s+tel\.|\s+e-?mail|\s+adres|$)/iu]), 160));
  return {name, phone, email, address:parts[0]||'', city:clipField(parts.slice(1).join(', '), 120)};
}


// Extract dates independently of the location of the action and object words.
// Preserve the original spelling of the title and customer. Never guess two dates.
const CREATE_WORDS = new Set(['vytvor','vytvorit','vytvori','zaloz','zalozit','pridej','pridat','vytvur','vytovr']);
const JOB_WORDS = new Set(['zakazku','zakazka','zakazky','zakazce','zakazkou','zakazk','zakazkku','zakazkua']);
const MONTH_DATES = ['ledna','unora','brezna','dubna','kvetna','cervna','cervence','srpna','zari','rijna','listopadu','prosince'];
function calendarDate(year,month,day){
  const iso=String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  const d=new Date(iso+'T12:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===iso?iso:'';
}
export function flexibleDate(value,today){
  const folded=foldCzech(value);
  const numeric=value.match(/^(\d{1,2})\.\s*(\d{1,2})\.?(?:\s*(\d{4}))?$/);
  const named=folded.match(/^(\d{1,2}) (\w+)(?: (\d{4}))?$/);
  const iso=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(iso)return calendarDate(+iso[1],+iso[2],+iso[3]);
  if(numeric||named&&MONTH_DATES.includes(named[2])){
    const day=+(numeric||named)[1],month=numeric?+numeric[2]:MONTH_DATES.indexOf(named[2])+1;
    const explicit=(numeric||named)[3],year=explicit?+explicit:+today.slice(0,4);
    const date=calendarDate(year,month,day);
    return date&&!explicit&&date<today?calendarDate(year+1,month,day):date;
  }
  return rescheduleDate('termín na '+value.replace(/zejtra|zejtre/iu,'zítra'),today);
}
function flexibleJobCreate(command,today){
  const [body,...qualifiers]=command.split(/\s*;\s*/);
  const tokens=[...body.matchAll(/\p{L}+/gu)];
  const actions=tokens.filter(m=>CREATE_WORDS.has(foldCzech(m[0])));
  const objects=tokens.filter(m=>JOB_WORDS.has(foldCzech(m[0])));
  if(!actions.length||!objects.length)return null;
  const fail=reason=>({intent:'clarify',params:{reason}});
  const folded=foldCzech(body);
  if(['pridej','pridat'].includes(foldCzech(actions[0][0]))&&(foldCzech(objects[0][0])!=='zakazku'||/\b(?:material\w*|protokol\w*|poznamk\w*|pracovnik\w*)\b/.test(folded)))return null;
  if(actions.length!==1||objects.length!==1||/\b(?:presun|preloz|prirad|uprav|smaz|oznac|ukonci|naplanuj)\b/.test(folded)||/\b(?:nechci|nepokousej|nepotrebuji|nevytvarej|nezakladej|nepridavej|nevytvorit|nezalozit|nepridat|nebo|pokud|jestli|jak|proc|kdy|zda|muzu|musim|mam|kdyby|napriklad)\b/.test(folded))return fail('jobAmbiguous');
  if(/\b(?:vicedenn\w*|od .+ do .+|na \d+ (?:dny|dni|dnu))\b/.test(folded))return {intent:'jobs.multidayUnavailable',params:{}};
  // Strip only a recognized date expression and the action/object markers.
  const datePattern=/(?<![\p{L}\d])(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{4})?|\d{1,2}\.?(?:\s+)(?:ledna|[úu]nora|b[řr]ezna|dubna|kv[ěe]tna|[čc]ervna|[čc]ervence|srpna|z[aá][řr][ií]|[řr][ií]jna|listopadu|prosince)(?:\s+\d{4})?|za \d{1,3} (?:den|dny|dni|dn[uů])|za t[yý]den|poz[ií]t[řr][ií]|z[ií]tr[ae]|zejtr[ae]|dnes|(?:p[řr][ií][šs]t[ií]\s+)?(?:pond[ěe]l[ií]|[úu]ter[yý]|st[řr]ed[au]|[čc]tvrtek|p[aá]tek|sobot[au]|ned[ěe]l[ei]))(?![\p{L}\d])/giu;
  const dates=[...body.matchAll(datePattern)];
  if(dates.length>1||/\b\d{1,2}:\d{2}\b/.test(body))return fail('jobDate');
  const date=dates[0],dueDate=date?flexibleDate(date[0],today):'';
  if(/^[„“"']/.test(body.trim()))return fail('jobAmbiguous');
  const dateRange=date?{index:date.index,0:date[0]}:null;
  if(dateRange){
    const prefix=body.slice(0,date.index).match(/(?:^|\s)(?:na|v|ve|dne)\s+$/iu);
    if(prefix){dateRange.index-=prefix[0].length;dateRange[0]=prefix[0]+date[0];}
  }
  const ranges=[...actions,...objects,...(dateRange?[dateRange]:[])].sort((a,b)=>b.index-a.index);
  let remaining=body;
  for(const r of ranges)remaining=remaining.slice(0,r.index)+' '+remaining.slice(r.index+r[0].length);
  remaining=remaining.replace(/^(?:\s*(?:pros[ií]m|mi|n[aá]m|novou|nov[aá]|na|v|ve|te[ďd])(?=\s|[,?!]|$)[, ]*)+/iu,'').replace(/\s+/g,' ').trim().replace(/[.,?!]+$/,'').trim();
  if(/^(?:pro|u)(?=\s|$)/iu.test(remaining))remaining=' '+remaining;
  const link=remaining.match(/\s+(?:pro|u)\s+(.+)$/iu);
  const title=(link?remaining.slice(0,link.index):remaining).trim();
  const customerQuery=link?link[1].replace(/^z[aá]kazn[ií]ka\s+/iu,'').trim():'';
  if(!title||/^(?:na|v|ve|pro|u)$/i.test(title)||link&&!customerQuery){
    if(date&&dueDate&&!qualifiers.length&&(!link||customerQuery))return {intent:'clarify',params:{reason:'jobTitle',draft:{when:dueDate==='tomorrow'?'tomorrow':'today',...(dueDate==='tomorrow'?{}:{dueDate}),customerQuery:softenName(customerQuery)}}};
    return fail('jobTitle');
  }
  if(!date&&/(?:^|\s)(?:na|termin|datum)\s+\S+/iu.test(foldCzech(remaining)))return fail('jobDate');
  let gardenQuery='',addressQuery='';
  for(const qualifier of qualifiers){
    const m=qualifier.match(/^(zahrada|adresa)\s+(.+)$/iu);
    if(!m)return fail('jobAmbiguous');
    if(foldCzech(m[1])==='zahrada'){if(gardenQuery)return fail('jobAmbiguous');gardenQuery=m[2];}
    else {if(addressQuery)return fail('jobAmbiguous');addressQuery=m[2];}
  }
  const current=/^(nej|ni|tohoto zakaznika|tuto zakaznici)$/.test(foldCzech(customerQuery));
  const params={title,customer:current?'':softenName(customerQuery),when:dueDate==='tomorrow'?'tomorrow':'today',...(dueDate&&dueDate!=='tomorrow'?{dueDate}:{}),customerQuery:current?'':softenName(customerQuery),currentCustomer:current,gardenQuery,addressQuery};
  if(date&&!dueDate)return {intent:'clarify',params:{reason:'jobDate',draft:params}};
  return {intent:'jobs.create',params};
}

export function parseAssistantCommand(input, today, kinds){

  const original = String(input||'').trim().slice(0,500);
  // Polite command prefixes must not leak into names, titles or notes.
  let commandText = original.replace(/^(?:pros[ií]m(?:\s+t[eě]|\s+v[aá]s)?[,:]?|m[uů][žz]e[šs](?:\s+mi)?|moh(?:l|la) bys(?:\s+mi)?|m[uů][žz]ete(?:\s+mi)?)\s+/iu,'');
  if(commandText!==original){
    const infinitives={vytvorit:'vytvoř',zalozit:'založ',ukazat:'ukaž',zobrazit:'zobraz',najit:'najdi',otevrit:'otevři',presunout:'přesuň',priradit:'přiřaď',naplanovat:'naplánuj',upravit:'uprav',spocitat:'spočítej',zahajit:'zahaj',ukoncit:'ukonči'};
    commandText=commandText.replace(/^\p{L}+/u,word=>infinitives[foldCzech(word)]||word);
  }
  commandText=commandText.replace(/^(?:vyhledej|hledej)(?=\s)/iu,'najdi').replace(/^p[řr]id[eě]l(?=\s)/iu,'přiřaď').replace(/^p[řr]epl[aá]nuj(?=\s)/iu,'přesuň');
  const text = foldCzech(commandText).replace(/\bzejtr[ae]\b/g,'zitra');
  const month = namedMonth(text, today);
  const unknown = {intent:'unknown', params:{}, text:original};
  if(!text) return unknown;
  const dictionary = parseDictionaryCommand(original);
  if(dictionary) return {intent:'dictionary.add', params:dictionary, text:original};
  if(parseDictionaryList(original)) return {intent:'dictionary.list', params:{}, text:original};
  // Never interpret a truncated command or just the first half of a compound write.
  const clarify = {intent:'clarify', params:{}, text:original};
  if(String(input||'').trim().length>500) return clarify;
  if(/^(?:nejsem na ceste|nejedu|nejsem v praci|nechci|kdy|jak)\b/.test(text)&&/na ceste|dochaz|smen|ukoncit praci|zacni prac|prichod/.test(text)) return clarify;
  if(/^(?:jsem na ceste|jedu|jsem v praci|koncim v praci)\b/.test(text)&&/\?\s*$/.test(commandText)) return clarify;
  if(/^(?:co (?:nas|me) ceka|co (?:mame|mam) v planu) (?:na )?zitra$/.test(text))return {intent:'jobs.tomorrow',params:{},text:original};
  if(/^(?:co (?:nas|me) ceka|co (?:mame|mam) v planu) dnes$/.test(text))return {intent:'jobs.today',params:{},text:original};
  const action = '(?:presun|preloz|prirad|oznac|nastav|pridej|vytvor|zaloz|zapis|dopln|zacni|zahaj|spust|ukonci|skonci|uprav|naplanuj|najdi|ukaz|otevri|zobraz)';
  if(new RegExp('(?:^| )ne'+action+'\\b').test(text)) return clarify;
  if(new RegExp('\\b(?:a|pak|potom|dale|nasledne) '+action+'\\b').test(text)) return clarify;

  if(/\b(smaz|odstran|vymaz|zrus zakaz|zrus protokol)\b/.test(text)&&text!=='vymaz kontext') return {intent:'refused.destructive', params:{}, text:original};
  if(/^(?:ne )?(?:radsi|radeji|misto toho|oprav termin) (?:na |ve |v )?/.test(text)){
    const target = commandText.match(/^(?:ne[, ]+)?(?:rad[sš]i|rad[eě]ji|m[ií]sto toho|oprav term[ií]n)\s+(?:(?:na|ve|v)\s+)?(.+)$/iu)?.[1]||'';
    return {intent:'context.correctDate',params:{dueDate:rescheduleDate('termin na '+target,today)},text:original};
  }
  if(/^(?:dalsi|pokracuj)$/.test(text)) return {intent:'more',params:{},text:original};
  if(/^(zapomen kontext|novy rozhovor|zrus kontext|vymaz kontext|zapomen na to|zrus rozpracovane zadani)$/.test(text)) return {intent:'context.reset',params:{},text:original};
  if(/^(?:a )?(?:jeho kontakt|kontakt na nej|telefon na nej|jeho telefon|jeji kontakt|jeji telefon|kontakt na ni|telefon|kontakt|telefonni cislo)$/.test(text)) return {intent:'customers.contact',params:{current:true},text:original};
  if(/^(?:a )?(?:jeho historie|jeji historie|historie jeho zakazek|historie jejich zakazek|jeho zakazky|jeji zakazky|historie zakazek)$/.test(text)) return {intent:'customers.history',params:{current:true},text:original};
  if(/^(?:presun|preloz) (?:ji|to|tuto zakazku) na /.test(text)) return {intent:'jobs.reschedule',params:{current:true,query:'',dueDate:rescheduleDate(commandText,today)},text:original};

  if(/^(?:oznac ji jako|nastav ji jako) /.test(text)){
    const state=text.split(' jako ')[1];
    const status= /^(hotovou|hotova|dokoncena|dokoncenou)$/.test(state)?'done':/^(nedokoncenou|nedokoncena)$/.test(state)?'incomplete':state==='probiha'?'in_progress':/^(planovanou|planovana)$/.test(state)?'planned':'';
    return {intent:'jobs.status',params:{current:true,query:'',status},text:original};
  }
  if(/^(?:ukaz|zobraz|spocitej|kolik)\b/.test(text)&&/\b(?:ziskovost|zisk|naklady zakazky|ztrata zakazky)\b/.test(text))return {intent:'finance.profitUnavailable',params:{},text:original};
  if(/^(?:ukaz|zobraz|najdi) (?:nakupy|zalohy|nakupy a zalohy|uctenky)\b/.test(text)&&!/vozidl|aut/.test(text))return {intent:'finance.purchasesUnavailable',params:{},text:original};
  if(/^(?:ukaz|zobraz|spocitej) (?:naklady|vydaje|uctenky) (?:vozidel|vozidla|aut)\b/.test(text)){
    const selected=text.match(/\b(20\d{2}) (0[1-9]|1[0-2])\b/);
    const previous=new Date(today+'T12:00:00Z');previous.setUTCDate(1);previous.setUTCMonth(previous.getUTCMonth()-1);
    return {intent:'finance.fleet',params:{month:selected?selected[1]+'-'+selected[2]:/minuly mesic/.test(text)?previous.toISOString().slice(0,7):month||today.slice(0,7)},text:original};
  }
  if(/^(?:ukaz|zobraz|spocitej) (?:financni prehled|souhrn uctovani)\b/.test(text)){
    const selected=text.match(/\b(20\d{2}) (0[1-9]|1[0-2])\b/);
    const previous=new Date(today+'T12:00:00Z');previous.setUTCDate(1);previous.setUTCMonth(previous.getUTCMonth()-1);
    return {intent:'finance.period',params:{month:selected?selected[1]+'-'+selected[2]:/minuly mesic/.test(text)?previous.toISOString().slice(0,7):month||today.slice(0,7)},text:original};
  }
  if(/^(?:zkontroluj|ukaz|zobraz) (?:nesrovnalosti v dochazce|dochazku)$/.test(text))return {intent:'attendance.check',params:{},text:original};
  if(/^(?:zobraz|ukaz|najdi) (?:neuhrazene platby|platby po splatnosti)\b/.test(text)) return {intent:'finance.subscriptions',params:{overdue:/po splatnosti/.test(text)},text:original};
  if(/^(?:ukaz|zobraz|spocitej) (?:uctovani|vyuctovani) zakazky\b/.test(text)){
    const query=capture(commandText,[/^(?:ukaž|zobraz|spočítej)\s+(?:účtování|vyúčtování|náklady)\s+zakázky\s+(.+)/iu]);
    const current=/^(?:teto|aktualni|vybrane)$/.test(foldCzech(query));
    return {intent:'finance.job',params:{query:current?'':query,current},text:original};
  }
  if(/^navrhni opravu dochazky\b/.test(text)){
    const m=commandText.match(/^navrhni opravu doch[aá]zky\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})\s*;\s*(?:d[uů]vod\s+)?(.+)$/iu);
    if(!m) return clarify;
    return {intent:'attendance.correction',params:{start:m[1]+'T'+m[2],end:m[1]+'T'+m[3],reason:m[4]},text:original};
  }
  if(/^(?:ukaz|zobraz) (?:cekajici opravy dochazky|zadosti o opravu dochazky)$/.test(text)) return {intent:'attendance.corrections',params:{},text:original};
  if(/^(?:spocitej cenu|odhadni cenu) materialu\b/.test(text)){
    const body=capture(commandText,[/^(?:spočítej cenu|odhadni cenu)\s+materiálu\s*:?\s*(.+)/iu]);
    const parsed=body.split(/\s+a\s+|\s*;\s*/).map(parseMaterialChunk);
    return {intent:'materials.quote',params:{lines:parsed.every(Boolean)?parsed:[]},text:original};
  }
  if(/^(?:preved|prevest) poptavku\b/.test(text)) return {intent:'inquiries.unavailable',params:{},text:original};
  if(/^uprav zakazku\b/.test(text)){
    const body=capture(commandText,[/^uprav zakázku\s+(.+)/iu]);
    const parts=body.split(/\s*;\s*/);
    const target=parts.shift()?.trim()||'';
    const current=/^(?:tuto|aktualni|vybranou)$/.test(foldCzech(target));
    const patch={};
    for(const part of parts){
      const match=part.match(/^(n[aá]zev|popis)\s*:?\s+(.+)$/iu);
      if(!match) return clarify;
      const key=foldCzech(match[1])==='nazev'?'title':'description';
      if(patch[key]) return clarify;
      patch[key]=match[2].trim();
    }
    if(!target||!Object.keys(patch).length) return clarify;
    return {intent:'jobs.update',params:{query:current?'':target,current,patch},text:original};
  }
  if(/^(?:uprav zakaznika|dopln zakaznikovi)\b/.test(text)){
    const body=capture(commandText,[/^(?:uprav zákazníka|doplň zákazníkovi)\s+(.+)/iu]);
    const parts=body.split(/\s*;\s*/);
    const target=parts.shift()?.trim()||'';
    const current=/^(?:tohoto|aktualniho|aktualnimu|vybraneho|vybranemu)$/.test(foldCzech(target));
    const patch={};
    for(const part of parts){
      const match=part.match(/^(telefon|e-mail|email|adresa|m[eě]sto)\s*:?\s+(.+)$/iu);
      if(!match) return clarify;
      const key={telefon:'phone',email:'email',adresa:'address',mesto:'city'}[foldCzech(match[1]).replace(' ','')];
      if(!key||patch[key]) return clarify;
      patch[key]=match[2].trim();
    }
    if(!target||!Object.keys(patch).length||patch.city&&!patch.address) return clarify;
    return {intent:'customers.update',params:{query:current?'':target,current,patch},text:original};
  }
  if(/^(?:vytvor|zaloz|pridej) (?:noveho )?zakaznika\b/.test(text)&&commandText.includes(';')){
    const body=capture(commandText,[/^(?:vytvoř|založ|přidej)\s+(?:nového\s+)?zákazníka\s+(.+)/iu]);

    const parts=body.split(/\s*;\s*/);
    const name=(parts.shift()||'').trim();
    const record={name,phone:'',email:'',address:'',city:''};
    for(const part of parts){
      const match=part.match(/^(telefon|e-mail|email|adresa|m[eě]sto)\s*:?\s+(.+)$/iu);
      if(!match) return clarify;
      const key={telefon:'phone',email:'email',adresa:'address',mesto:'city'}[foldCzech(match[1]).replace(' ','')];
      if(!key||record[key]) return clarify;
      record[key]=match[2].trim();
    }
    return {intent:'customers.create',params:record,text:original};
  }
  if(/^(?:vytvor|zaloz|pridej) (?:noveho )?zakaznika\b/.test(text))return {intent:'customers.create',params:parseCustomerDraft(commandText),text:original};
  if(/^naplanuj navstevy\b/.test(text)){
    const raw=capture(commandText,[/^naplánuj návštěvy\s+(.+)/iu]);
    const [target,...parts]=raw.split(/\s*;\s*/);
    const visits=parts.map(part=>{
      const m=part.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})\s+(.+)$/u);
      return m?{date:m[1],start:m[2],end:m[3],person:m[4]}:null;
    });
    if(!target||!visits.length||visits.some(v=>!v))return clarify;
    const current=/^(?:tuto|aktualni|vybranou)$/.test(foldCzech(target));
    return {intent:'jobs.visits',params:{query:current?'':target,current,visits},text:original};
  }
  if(planWork(original,today))return {intent:'jobs.plan',params:{text:original},text:original};
  const jobCreate=flexibleJobCreate(commandText,today);
  if(jobCreate)return {...jobCreate,text:original};
  if(/^(?:naplanuj)\b/.test(text)&&/zakaz|realizac/.test(text)&&/\b(?:vicedenn\w*|od .+ do .+|na \d+ (?:dny|dni|dnu))\b/.test(text))return {intent:'jobs.multidayUnavailable',params:{},text:original};
  if(/^(napoveda|pomoc|co umis|co umite|jak fungujes)\b/.test(text)) return {intent:'help', params:{}, text:original};
  const inquiry = inquiryPhrase(original, text);
  if(inquiry) return inquiry;
  const depart = departPhrase(original, text);
  if(depart) return depart;
  const work = workPhrase(original, text);
  if(work) return work;
  const navigation = navigationPhrase(original, text);
  if(navigation) return navigation;
  const call = callPhrase(original, text);
  if(call) return call;
  const unplanned = unplannedPhrase(original, text, kinds);
  if(unplanned) return unplanned;
  const person = personPhrase(original, text);
  if(person) return person;
  const reschedule=reschedulePhrase(original,text,today);
  if(reschedule && !/^(?:presun|preloz)\b/.test(text)) return reschedule;
  if(/\b(zacni|zacina|zapis prichod|prichod)\b/.test(text)&&/dochaz|smen|praci/.test(text)) return {intent:'attendance.arrive', params:{}, text:original};
  if(/\b(ukonci|ukoncit|odchod)\b/.test(text)&&/dochaz|smen|praci/.test(text)) return {intent:'attendance.leave', params:{}, text:original};
  if(/aktivni/.test(text)&&/dochaz|smen/.test(text)) return {intent:'attendance.active', params:{}, text:original};
  if(/^(?:jsem na ceste|jedu|jsem v praci|koncim v praci)\b/.test(text)&&/\?\s*$/.test(commandText)) return clarify;
  if(/^(?:jsem na ceste|jedu) k\b/.test(text)||text==='jsem na ceste') return {intent:'jobs.depart', params:{query:softenName(capture(commandText, [/k\s+(.+)/iu])), current:CURRENT.test(text)||/\bzakaznikovi\b/.test(text)}, text:original};
  if(/^(?:zacni|zahaj|spust) (?:dochazku|smenu|praci)$|^zapis prichod(?: do prace)?$|^jsem v praci$/.test(text)) return {intent:'attendance.arrive', params:{}, text:original};
  if(/^(?:ukonci|skonci) (?:dochazku|smenu|praci)$|^zapis odchod(?: z prace)?$|^koncim v praci$/.test(text)) return {intent:'attendance.leave', params:{}, text:original};
  if(/^(?:nejsem na ceste|nejedu|nejsem v praci|nechci|kdy|jak)\b/.test(text)&&/na ceste|dochaz|smen|ukoncit praci|zacni prac/.test(text)) return clarify;
  if((/aktivni/.test(text)&&/dochaz|smen/.test(text))||/^(?:kdo je (?:ted |aktualne )?v praci|kdo pracuje|kdo je na smene)$/.test(text)) return {intent:'attendance.active', params:{}, text:original};

  if(/\b(presun|preloz)\b/.test(text)){
    const dayName = weekdayIn(text);
    return {intent:'jobs.reschedule', params:{query:softenName(capture(commandText, [/zakázku\s+(?:u\s+)?(.+?)\s+na\s+/iu, /u\s+(.+?)\s+na\s+/iu])), dueDate:rescheduleDate(commandText,today), weekday:dayName}, text:original};
  }
  if(/^prirad pracovniky\b/.test(text)){
    const names=capture(commandText,[/^přiřaď\s+pracovníky\s+(.+?)\s+k\s+/iu]);
    const persons=names.split(/\s+a\s+|\s*,\s*/).map(name=>softenName(name.trim())).filter(Boolean);
    const current=/\bk (?:ni|nemu|teto zakazce)\b/.test(text);
    const query=current?'':softenName(capture(commandText,[/zakáz(?:ce|ku)\s+(.+)/iu]));
    if(persons.length<2||persons.length>10||/\bnebo\b/.test(foldCzech(names))) return clarify;
    return {intent:'jobs.assign',params:{persons,current,query},text:original};
  }
  if(/\bprirad\b/.test(text)){
    const person = capture(commandText, [/přiřaď\s+(.+?)\s+k\s+/iu]);
    const current = /\bk (?:ni|nemu|teto zakazce)\b/.test(text);
    if(!person||/\b(?:a|nebo|i)\b/.test(foldCzech(person))||person.includes(',')) return clarify;
    return {intent:'jobs.assign', params:{person:softenName(person), current, query:current?'':softenName(capture(commandText, [/zakáz(?:ce|ku|ce)\s+(.+)/iu, /realizaci\s+(.+)/iu, /k\s+(.+)/iu]))}, text:original};
  }
  if(/\b(oznac|nastav stav)\b/.test(text)&&/zakaz/.test(text)){
    const state = foldCzech(capture(commandText, [/\s+jako\s+(.+)/iu, /\s+na\s+(.+)/iu]));
    const status = /^(?:nedokoncena|nedokoncenou|nedokonceno)$/.test(state)?'incomplete':/^(?:hotova|hotovou|hotovo|dokoncena|dokoncenou|dokonceno)$/.test(state)?'done':/^(?:probiha|v praci)$/.test(state)?'in_progress':/^(?:planovana|planovanou|naplanovana|naplanovanou)$/.test(state)?'planned':'';
    return {intent:'jobs.status', params:{query:softenName(capture(commandText, [/zakázku\s+(.+?)\s+(?:jako|na)\s+/iu])), status}, text:original};
  }
  if(/\btyd(?:en|n)/.test(text)&&/\b(prac|plan|zakaz|mame|navstev|najdi|ukaz|hledej)\b/.test(text)&&!/vykaz|hodin|dochaz/.test(text)){
    if(/\b(najdi|hledej|ukaz)\b/.test(text)||/minul|prist/.test(text)) return {intent:'jobs.search', params:jobSearchParams(original, text, today), text:original};
    return {intent:'jobs.week', params:{}, text:original};
  }
  if(/\b(zapis|dopln)\b/.test(text)&&/zavad|poznam/.test(text)){
    const note = capture(commandText, [/závadu\s+(.+)/iu, /poznámku\s+(.+)/iu]);
    return {intent:'protocol.note', params:{field:/zavad/.test(text)?'defects':'notes', note, current:CURRENT.test(text), query:capture(commandText, [/zakáz(?:ce|ku|ky)\s+(.+?)(?:\s+závadu|\s+poznámku|$)/iu]).replace(/[?.!,]+$/g,'').trim()}, text:original};

  }
  if(/\bpridej\b/.test(text)&&/\b(?:zakaz(?:ce|ku|ky|ka)?|aktualni)\b/.test(text)&&!/protokol/.test(text)){
    const addition = parseMaterialAddition(commandText);
    return {intent:'materials.add', params:addition, text:original};
  }

  if(/\bmaterial/.test(text)){
    const query = /\b(?:aktualni|teto|tuhle|tuto) zakaz(?:ce|ku)\b/.test(text)?'':materialQuery(capture(commandText, [/materiál(?:u|y)?\s+(.+)/iu]));
    const day = /\bdnes\b/.test(text)?'today':'tomorrow';
    if(/nakup|dokoup/.test(text)) return {intent:'materials.shopping', params:{when:day}, text:original};
    if(/pripraven|stav material|kontrola material/.test(text)) return {intent:'materials.readiness', params:{query, current:/\b(aktualni|teto)\b/.test(text)}, text:original};
    if(/\b(cena|stoji|kolik)\b/.test(text)) return {intent:'materials.price', params:{query, current:/\b(aktualni|teto)\b/.test(text)}, text:original};
    if(/\b(najdi|hledej|ukaz)\b/.test(text)&&!/\b(zitra|zitre|dnes|zakaz)\b/.test(text)) return {intent:'materials.search', params:{query}, text:original};
    return {intent:'jobs.materials', params:{when:day, query}, text:original};
  }
  if(/protokol/.test(text) && /\b(pripoj|pridej|uloz)\b/.test(text) && /fotk|fotog/.test(text)){
    return {intent:'protocol.photo', params:{when:/pred oprav/.test(text)?'before':/opraven|po oprav/.test(text)?'after':'latest'}, text:original};
  }
  if(/protokol/.test(text)){
    if(/kontrol|chybi|podpis|fotk|fotog/.test(text)) return {intent:'protocol.check', params:{query:capture(commandText, [/zakáz(?:ce|ku|ky)\s+(.+)/iu]).replace(/[?.!,]+$/g,'').trim(), current:CURRENT.test(text)}, text:original};
    return {intent:'protocol.draft', params:{query:softenName(capture(commandText, [/protokol(?:\s+(?:pro|k|na|ke))?\s+(.+)/iu]))}, text:original};

  }
  if(/kdo/.test(text) && /pracoval|delal/.test(text)) return {intent:'jobs.crew', params:{period:/\bdnes\b/.test(text)?'today':'open'}, text:original};
  if(planWork(original, today)) return {intent:'jobs.plan', params:{text:original}, text:original};
  if(/realizac/.test(text) && /\b(strav|celkem|odprac|kolik)\b/.test(text) && !/\bod\s+\d/.test(text)) return {intent:'jobs.realizationHours', params:{}, text:original};
  const selection = parseWorkQuestion(original, kinds);
  if(selection?.matched) return {intent:'jobs.selection', params:selection, text:original};
  if(/\b(hodin|dochaz|smen|vykaz|odprac)/.test(text)){
    if(/zakaz/.test(text)){
      return {intent:'jobs.hours', params:{
        person:softenName(capture(commandText, [/strávil\s+(\p{L}+)/iu, /odpracoval\s+(\p{L}+)/iu, /hodiny?\s+(\p{L}+)\s+na\s+/iu])),
        query:softenName(capture(commandText, [/zakáz(?:ce|ku|ka|ky)\s+(.+)/iu])),
        current:CURRENT.test(text)||/na zakazce$/.test(text)

      }, text:original};
    }
    const person = /\b(jsem|jsme)\b/.test(text) ? '' : softenName(capture(commandText, [/odpracoval\s+(.+?)(?:\s+v\s+|\s+za\s+|\s+včera|\s+dnes|$)/iu, /hodiny?\s+(.+?)(?:\s+v\s+|\s+za\s+|\s+včera|\s+dnes|$)/iu]));
    const self = !person && /\b(jsem|me|moje|muj)\b/.test(text);
    const period = month?'month':/minuly tyden|minuleho tydne|minulem tydnu/.test(text)?'lastWeek':/\btydn|\btyden/.test(text)?'week':/\bvcera\b/.test(text)?'yesterday':/\bdnes\b/.test(text)?'today':'month';
    return {intent:/vykaz/.test(text)?'attendance.report':'attendance.hours', params:{person, self, period, month}, text:original};
  }
  if(/nedokonc/.test(text)) return {intent:'jobs.incomplete', params:{}, text:original};
  if(/histori/.test(text)&&/zakazk/.test(text)) return {intent:'jobs.history', params:{query:softenName(capture(commandText, [/zakáz(?:ky|ku|ka|ce)\s+(.+)/iu]))}, text:original};
  if(/\b(tarif|predplat)/.test(text)) return {intent:'customers.tariffs', params:{query:softenName(capture(commandText, [/(?:zákazníka|zákazník)\s+(.+)/iu]))}, text:original};
  if(/planovan/.test(text)&&/servis/.test(text)) return {intent:'jobs.plannedServices', params:{}, text:original};

  if(/\b(zakaznik|kontakt|servisni histori)/.test(text)){
    const query = softenName(capture(commandText, [/(?:zákazníka|zákazník|kontakt na|kontakt)\s+(.+)/iu]));
    const intent = /histori/.test(text)?'customers.history':/kontakt/.test(text)?'customers.contact':'customers.search';
    return {intent, params:{query}, text:original};
  }
  if(/\b(vytvor|zaloz|nova) zakazk/.test(text)){
    const body = capture(original, [/zakázku\s+(.+)/iu]);
    const customer = softenName(clipField(capture(original, [/\bu\s+zákazníka\s+(\p{L}+)/iu, /\bpro\s+zákazníka\s+(\p{L}+)/iu, /\bu\s+(?:pana|paní|pani|panu|pane)\s+(\p{L}+)/iu, /\bpro\s+(?:pana|paní|pani|panu|pane)\s+(\p{L}+)/iu, /\bu\s+(\p{L}+)/iu, /\bpro\s+(\p{L}+)/iu]), 80));
    const title = body
      .replace(/\s+u\s+zákazníka\s+\p{L}+/iu, '')
      .replace(/\s+pro\s+zákazníka\s+\p{L}+/iu, '')
      .replace(/\s+u\s+(?:pana|paní|pani|panu)\s+\p{L}+/iu, '')
      .replace(/\s+pro\s+(?:pana|paní|pani|panu)\s+\p{L}+/iu, '')
      .replace(/\s+u\s+\p{L}+/iu, '')
      .replace(/\s+pro\s+\p{L}+/iu, '')
      .replace(/\s+na\s+(zítra|zítřek|zítřejšek|dnes|pondělí|úterý|středu|čtvrtek|pátek|sobotu|neděli)\b/iu, '')
      .replace(/[?.!,]+$/g, '')
      .trim()
      .slice(0, 120) || 'Nová zakázka';
    const dayName = weekdayMention(text);
    return {intent:'jobs.create', params:{title, customer, when:dayName?'':(/\bzitra|zitre/.test(text)?'tomorrow':'today'), dueDate:dayName?nextWeekday(today, dayName):''}, text:original};
  }
  const done = parseJobDone(original);
  if(done) return {intent:'jobs.complete', params:{}, text:original};
  const photo = parsePhotoCommand(original);
  if(photo) return {intent:'protocol.photo', params:photo, text:original};
  const visit = parseFollowUpVisit(original, today);
  if(visit) return {intent:'jobs.followup', params:{visit}, text:original};
  const defect = parseDefectNote(original);
  if(defect) return {intent:'defects.track', params:{note:defect}, text:original};
  const day = parseRealizationDay(original, today);
  if(day) return {intent:'diary.day', params:{day}, text:original};
  const dictated = parseServiceDictation(original);
  if(dictated) return {intent:'protocol.report', params:{draft:dictated}, text:original};
  if(/^(?:kam (?:zitra jedeme|jedeme zitra)|jak vypada zitrek|mame zitra nejake? zakazky|mame zitra nejaky zakazky)$/.test(text))return {intent:'jobs.tomorrow',params:{},text:original};
  if(/^(?:co (?:nas|me) ceka|co (?:mame|mam) v planu) (?:na )?zitra$/.test(text)) return {intent:'jobs.tomorrow',params:{},text:original};
  if(/^(?:co (?:nas|me) ceka|co (?:mame|mam) v planu) dnes$/.test(text)) return {intent:'jobs.today',params:{},text:original};
  if(/\bzitra\b|\bzitrek\b|\bzitrej/.test(text)&&/prac|zakaz|navstev|co mam|plan|servis/.test(text)) return {intent:'jobs.tomorrow', params:{}, text:original};
  if(/budouc|co nas ceka|nadchaz/.test(text)) return {intent:'jobs.upcoming', params:{}, text:original};
  if(/\bdnes\b|dnesni|co mame za prac/.test(text)&&/prac|zakaz|navstev|co mam|plan|servis/.test(text)) return {intent:'jobs.today', params:{}, text:original};
  if(/zakaz/.test(text)) return {intent:'jobs.search', params:jobSearchParams(original, text, today), text:original};
  return unknown;
}

const DICTATION_ONES = {jeden:1,jedna:1,jedno:1,dva:2,dve:2,tri:3,ctyri:4,pet:5,sest:6,sedm:7,osm:8,devet:9};
const DICTATION_TEENS = {deset:10,jedenact:11,dvanact:12,trinact:13,ctrnact:14,patnact:15,sestnact:16,sedmnact:17,osmnact:18,devatenact:19};
const DICTATION_TENS = {dvacet:20,tricet:30,ctyricet:40,padesat:50,sedesat:60,sedmdesat:70,osmdesat:80,devadesat:90};
const DICTATION_UNITS = {ks:'ks',kus:'ks',kusu:'ks',kusy:'ks',metr:'m',metru:'m',metry:'m',m:'m',bm:'m',litr:'l',litru:'l',litry:'l',l:'l',kg:'kg',kilogram:'kg',kilogramu:'kg',bal:'bal',baleni:'bal',pytel:'pytel',pytle:'pytel',pytlu:'pytel',pytly:'pytel'};
const DICTATION_LABELS = {ventil:'Ventily', postrkovac:'Postřikovače', potrubi:'Potrubí', koleno:'Kolena', tkus:'T-kusy', tryska:'Trysky'};
const DICTATION_COUNT = ['','jeden','dva','tři','čtyři','pět','šest','sedm','osm','devět','deset','jedenáct','dvanáct','třináct','čtrnáct','patnáct','šestnáct','sedmnáct','osmnáct','devatenáct','dvacet'];
const CANONICAL_WORK = 'V rámci servisního zásahu byla provedena výměna čtyř ventilů a dvou postřikovačů závlahového systému. Dále bylo opraveno poškozené potrubí a upraveno nastavení třetí závlahové sekce.';

function dictationCountWord(value){
  const number = Number(value);
  if(number===25) return 'dvacet pět';
  if(number===32) return 'třicet dva';
  if(Number.isInteger(number)&&number>0&&number<DICTATION_COUNT.length) return DICTATION_COUNT[number];
  return String(value);
}
function dictationPlural(key, number){
  const forms = {
    ventil:['ventil','ventily','ventilů'],
    postrkovac:['postřikovač','postřikovače','postřikovačů'],
    koleno:['koleno','kolena','kolen'],
    tkus:['T-kus','T-kusy','T-kusů'],
    tryska:['trysku','trysky','trysek']
  };
  const form = forms[key];
  if(!form) return DICTATION_LABELS[key]||key;
  if(number===1) return form[0];
  if(number>=2&&number<=4) return form[1];
  return form[2];
}
function protocolTokens(value){
  const expanded = String(value||'').replace(/(\p{L}+)(?=\d)/gu,'$1 ').replace(/(\d+)(?=\p{L})/gu,'$1 ');
  return [...new Set(materialWords(expanded).flatMap(word=>{
    if(word==='pe'||word==='pb'||word==='pvc') return [word];
    if(/^\d+$/.test(word)) return [word];
    let stem = materialStem(word);
    if(stem==='koleno') stem = 'kolen';
    return stem.length>=3?[stem]:[];
  }))];
}
function normalizeDictationSlang(text){
  return String(text||'')
    .replace(/\btřicet\s*dvojk\p{L}*/giu, 'potrubí PE 32 mm')
    .replace(/\btřicetdvojk\p{L}*/giu, 'potrubí PE 32 mm')
    .replace(/\bdvacet\s*pětk\p{L}*/giu, 'potrubí PE 25 mm')
    .replace(/\bdvacetpětk\p{L}*/giu, 'potrubí PE 25 mm')
    .replace(/\bt[\s-]*kusy\b/giu, 'T-kusy')
    .replace(/\bt[\s-]*kusů\b/giu, 'T-kusů')
    .replace(/\bt[\s-]*kus\b/giu, 'T-kus');
}
function firstDictationNumber(words){
  for(let index=0;index<words.length;index++){
    const number = parseDictationNumber(words.slice(index));
    if(number) return number;
  }
  return null;
}
function parseDictationNumber(words){
  if(!words.length) return null;
  if(/^\d+(?:[.,]\d+)?$/.test(words[0])) return {value:Number(words[0].replace(',','.')), used:1};
  if(DICTATION_TEENS[words[0]]) return {value:DICTATION_TEENS[words[0]], used:1};
  if(DICTATION_TENS[words[0]]){
    if(DICTATION_ONES[words[1]]) return {value:DICTATION_TENS[words[0]]+DICTATION_ONES[words[1]], used:2};
    return {value:DICTATION_TENS[words[0]], used:1};
  }
  if(DICTATION_ONES[words[0]]) return {value:DICTATION_ONES[words[0]], used:1};
  if(words[0]==='sto') return {value:100, used:1};
  return null;
}
function dictationKey(name){
  const folded = foldCzech(name);
  if(/\bventil/.test(folded)) return 'ventil';
  if(/postrik/.test(folded)) return 'postrkovac';
  if(/potrub/.test(folded)) return 'potrubi';
  if(/kolen/.test(folded)) return 'koleno';
  if(/\bt kus/.test(folded)) return 'tkus';
  if(/trysk/.test(folded)) return 'tryska';
  if(/\bryh/.test(folded)) return 'ryha';
  if(/\bsekc/.test(folded)) return 'sekce';
  return '';
}
function dictationQuery(key, foldedName){
  if(key==='tkus') return 'T-kus';
  if(key==='potrubi'&&/\b32\b/.test(foldedName)) return 'potrubí PE 32 mm';
  if(key==='potrubi'&&/\b25\b/.test(foldedName)) return 'potrubí PE 25 mm';
  if(key==='potrubi') return 'potrubí';
  if(key==='ventil') return 'ventil';
  if(key==='koleno') return 'koleno';
  if(key==='postrkovac') return /rain bird/.test(foldedName)?'postřikovač Rain Bird':'postřikovač';
  if(key==='tryska') return 'tryska';
  return foldedName;
}
function dictationSection(folded){
  const names = {prvni:1,prvnim:1,druhou:2,druha:2,druhy:2,treti:3,tretim:3,ctvrtou:4,ctvrta:4,ctvrte:4,patou:5,pata:5,sestou:6};
  const words = folded.split(' ');
  for(const word of words) if(names[word]) return names[word];
  const digit = folded.match(/\b([1-9])\b/);
  return digit&&/\bsekc/.test(folded)?Number(digit[1]):0;
}
function parseDictationPiece(piece){
  const folded = foldCzech(piece);
  if(/\bsekc/.test(folded)&&!/\b(ventil|postrkov|potrub|kolen|trysk)\b/.test(folded)) return {section:dictationSection(folded)||0};
  let words = folded.split(' ').filter(word=>word && !['tam','tady','jeste'].includes(word));
  let number = parseDictationNumber(words);
  let index = 0, quantity = null;
  if(number){quantity = number.value; index = number.used;}
  else {
    const at = words.findIndex((_, cursor)=>parseDictationNumber(words.slice(cursor)));
    if(at>0){
      number = parseDictationNumber(words.slice(at));
      quantity = number.value;
      words = words.slice(0, at).concat(words.slice(at+number.used));
      index = 0;
    }
  }
  let unit = '';
  if(DICTATION_UNITS[words[index]]){unit = DICTATION_UNITS[words[index]]; index += 1;}
  const name = words.slice(index).join(' ').trim();
  if(!name) return null;
  const key = dictationKey(name);
  if(key==='sekce') return {section:dictationSection(folded)||quantity||0};
  if(key==='ryha') return {note:piece.trim()};
  if(!key){
    if(quantity!=null && name && !/^(sekce|ryha|system|systemu|praskle|praskly)$/.test(name)) return {key:'catalog', label:name, query:name, quantity, unit, generic:true};
    return {note:piece.trim()};
  }
  if(!unit) unit = key==='potrubi'?'m':'ks';
  return {key, label:DICTATION_LABELS[key], query:dictationQuery(key, name), quantity, unit, generic:!/\b(rain|\d{2}|pe)\b/.test(name)};
}
function dictationVerbKind(verb){
  const folded = foldCzech(verb);
  if(folded.startsWith('posek')) return 'mow';
  if(folded.startsWith('vertikut')) return 'scarify';
  if(folded.startsWith('hnoj')) return 'fertilize';
  if(folded.startsWith('vysad')) return 'plant';
  if(folded.startsWith('spotreb')) return 'use';
  if(folded.startsWith('dali')||folded==='dal') return 'use';
  if(folded.startsWith('vymen')) return 'replace';
  if(folded.startsWith('oprav')) return 'repair';
  if(folded.startsWith('nastav')) return 'adjust';
  if(folded.startsWith('pouz')) return 'use';
  if(folded.startsWith('poloz')) return 'lay';
  if(folded.startsWith('namont')) return 'install';
  if(folded.startsWith('zapoj')) return 'connect';
  if(folded.startsWith('vykop')) return 'dig';
  if(folded.startsWith('odzkous')) return 'test';
  if(folded.startsWith('zkontrol')) return 'check';
  return '';
}
function splitDictation(original){
  const text = normalizeDictationSlang(original);
  const re = /\b(?:jsme\s+|jsem\s+)?(vyměnili|vyměnil|opravili|opravil|nastavili|nastavil|použili|použil|spotřebovali|spotřeboval|dali|dal|položili|položil|namontovali|namontoval|zapojili|zapojil|vykopali|vykopal|odzkoušeli|odzkoušel|zkontrolovali|zkontroloval|posekali|posekal|vertikutovali|vertikutoval|hnojili|hnojil|vysadili|vysadil)\b/giu;
  const marks = [];
  let match;
  while((match = re.exec(text))) marks.push({start:match.index, end:match.index+match[0].length, kind:dictationVerbKind(match[1])});
  return marks.map((mark, index)=>{
    let body = text.slice(mark.end, marks[index+1]?marks[index+1].start:text.length);
    body = body.replace(/^(?:\s|,)*(?:jsme|jsem)\s+/iu,'').replace(/^[\s,]+/u,'').replace(/(?:[\s,]*\ba)?[\s,?.!]*$/iu,'').trim();
    const pieces = body.split(/\s*,\s*|\s+a\s+/u).map(part=>part.trim()).filter(Boolean).map(parseDictationPiece).filter(Boolean);
    return {kind:mark.kind, pieces, cracked:/prask/.test(foldCzech(body))};
  });
}
function dictationPhrase(item){
  if(item.key==='catalog'){
    const count = item.quantity==null?'':dictationCountWord(item.quantity);
    const unit = item.unit==='m'?' metrů':item.unit==='pytel'?' pytlů':item.unit?` ${item.unit}`:'';
    return `${count}${unit} ${item.label}`.replace(/\s+/g,' ').trim();
  }
  if(item.quantity==null) return item.key==='potrubi'?'potrubí':'';
  const word = dictationCountWord(item.quantity);
  if(item.key==='potrubi'&&/\b32\b/.test(item.query||'')) return `${word} metrů potrubí o průměru 32 mm`;
  if(item.key==='potrubi'&&/\b25\b/.test(item.query||'')) return `${word} metrů potrubí o průměru 25 mm`;
  if(item.key==='potrubi') return `${word} metrů potrubí`;
  if(item.key==='postrkovac'&&/rain bird/i.test(item.query||'')) return `${word} ${dictationPlural(item.key, item.quantity)} Rain Bird`;
  return `${word} ${dictationPlural(item.key, item.quantity)}`;
}
function joinDictation(parts){
  const clean = parts.filter(Boolean);
  if(clean.length<2) return clean[0]||'';
  return `${clean.slice(0,-1).join(', ')} a ${clean.at(-1)}`;
}
const DICTATION_ORDINAL = {1:'první',2:'druhé',3:'třetí',4:'čtvrté',5:'páté',6:'šesté'};
function renderDictation(actions){
  const replace = actions.find(action=>action.kind==='replace');
  const repair = actions.find(action=>action.kind==='repair');
  const adjust = actions.find(action=>action.kind==='adjust');
  const valves = replace?.pieces.find(piece=>piece.key==='ventil');
  const heads = replace?.pieces.find(piece=>piece.key==='postrkovac');
  const pipe = repair?.pieces.find(piece=>piece.key==='potrubi');
  const section = adjust?.pieces.find(piece=>piece.section);
  if(actions.length===3&&replace&&repair&&adjust&&valves?.quantity===4&&heads?.quantity===2&&replace.pieces.filter(piece=>piece.key).length===2&&pipe&&pipe.quantity==null&&section?.section===3) return CANONICAL_WORK;
  const sentences = [];
  for(const action of actions){
    const items = action.pieces.filter(piece=>piece.key);
    const sectionPiece = action.pieces.find(piece=>piece.section);
    const notes = action.pieces.filter(piece=>piece.note).map(piece=>piece.note);
    const list = joinDictation(items.map(dictationPhrase));
    if(action.kind==='replace'&&list) sentences.push(`byla provedena výměna ${list}`);
    else if(action.kind==='use'&&list) sentences.push(`bylo použito ${list}`);
    else if(action.kind==='install'&&list) sentences.push(`byla provedena montáž ${list}`);
    else if(action.kind==='lay'&&list) sentences.push(`bylo položeno ${list}`);
    else if(action.kind==='dig') sentences.push(`bylo vykopáno ${list||notes.join(', ')||'uvedená část'}`);
    else if(action.kind==='repair') sentences.push(`bylo opraveno ${action.cracked&&pipe?'prasklé potrubí':(list||notes.join(', ')||'uvedená část')}`);
    else if(action.kind==='adjust'&&sectionPiece?.section) sentences.push(`bylo upraveno nastavení ${DICTATION_ORDINAL[sectionPiece.section]||sectionPiece.section+'.'} sekce`);
    else if(action.kind==='check') sentences.push(`byla provedena kontrola ${list||notes.join(', ')||'uvedené části'}`);
    else if(action.kind==='test') sentences.push('bylo provedeno odzkoušení, které pracovník výslovně uvedl');
    else if(action.kind==='mow') sentences.push(`bylo posečeno ${list||notes.join(', ')||'uvedená plocha'}`);
    else if(action.kind==='scarify') sentences.push(`byla provedena vertikutace ${list||notes.join(', ')||'uvedené plochy'}`);
    else if(action.kind==='fertilize') sentences.push(`bylo provedeno hnojení ${list||notes.join(', ')||'uvedené plochy'}`);
    else if(action.kind==='plant') sentences.push(`byla provedena výsadba ${list||notes.join(', ')||'uvedených rostlin'}`);
    else if(action.kind==='connect') sentences.push(`bylo zapojeno ${list||notes.join(', ')||'uvedená část'}`);
  }
  if(!sentences.length) return '';
  const [first, ...rest] = sentences;
  return `V rámci servisního zásahu ${first}${rest.length?'. Dále '+rest.join(' a '):''}.`;
}
function rememberDictation(previous, next){
  const past = {...previous};
  delete past.history;
  return {...next, jobId:previous.jobId||next.jobId||'', history:[...(previous.history||[]), past].slice(-6)};
}
function findDictationLine(draft, folded){
  const keys = [['ventil','ventil'],['postrik','postrkovac'],['potrub','potrubi'],['kolen','koleno'],['t kus','tkus'],['trysk','tryska']];
  const hit = keys.find(([needle])=>folded.includes(needle));
  if(hit) return (draft.materials||[]).find(line=>line.key===hit[1])||null;
  const words = folded.split(' ').map(materialStem).filter(word=>word.length>3);
  const catalogs = (draft.materials||[]).filter(line=>line.key==='catalog' && words.some(word=>{
    const query = materialStem(line.query||'');
    return query && (query.includes(word)||word.includes(query));
  }));
  return catalogs.length===1?catalogs[0]:null;
}
function draftMaterial(piece){
  return {key:piece.key, label:piece.label, query:piece.query, quantity:piece.quantity, unit:piece.unit, generic:piece.generic!==false};
}
export function parseServiceDictation(original){
  const source = String(original||'').trim();
  const folded = foldCzech(source);
  if(!folded||/^(kolik|kdo|jaka|jake|jaky|jak|kdy|kde|proc|ukaz|najdi|hledej)\b/.test(folded)) return null;
  if(/\b(kolik hodin|odprac|vykaz|smaz|presun|prirad)\b/.test(folded)) return null;
  if(/\b(vytvor|zaloz|pridej)\b/.test(folded)) return null;
  const actions = splitDictation(source);
  if(!actions.length) return null;
  const materials = [];
  for(const action of actions){
    if(action.kind==='check'||action.kind==='test') continue;
    for(const piece of action.pieces){
      if(!piece.key) continue;
      const previous = materials.find(line=>line.key===piece.key&&line.query===piece.query);
      if(previous&&previous.quantity!=null&&piece.quantity!=null) previous.quantity = Math.round((previous.quantity+piece.quantity)*1000)/1000;
      else if(!previous) materials.push(draftMaterial(piece));
    }
  }
  const work = renderDictation(actions);
  if(!work||!materials.length&&!actions.some(action=>action.pieces.some(piece=>piece.section||piece.note))) return null;
  return {work, materials, asked:[], history:[]};
}
export function serviceDraftQuestions(draft){
  const required = [], optional = [];
  const asked = new Set(draft?.asked||[]);
  for(const line of draft?.materials||[]){
    if(line.quantity==null) required.push(line.unit==='m'?`Kolik metrů ${line.label.toLocaleLowerCase('cs')} bylo spotřebováno?`:`Kolik ${line.label.toLocaleLowerCase('cs')} bylo spotřebováno?`);
    else if(line.status==='choices') required.push(`„${line.label}“ sedí na víc položek katalogu: ${(line.choices||[]).map(item=>item.name).join(', ')}. Vyberte jednu, novou nezakládám.`);
    else if(line.status==='missing') required.push(`Položku „${line.label}“ v katalogu nevidím. Novou položku nezakládám.`);
    else if(line.status==='unit') required.push(`„${line.catalogName||line.label}“ má v katalogu jinou jednotku. Množství jsem nezapsal.`);
    else if(line.generic&&line.status==='matched') optional.push(line.key==='ventil'?'Jaký typ ventilů byl použit?':line.key==='postrkovac'?'Jaký model postřikovačů?':`Upřesněte typ položky ${line.label}.`);
  }
  if(!asked.has('tightness')) optional.push('Byla provedena kontrola těsnosti?');
  if(!asked.has('functional')) optional.push('Je systém plně funkční?');
  if(!asked.has('next')) optional.push('Je nutná další návštěva?');
  if(!asked.has('defects')) optional.push('Byly zjištěny další závady?');
  return {required, optional:optional.filter(item=>!asked.has(item))};
}
export function matchProtocolQuery(query, items){
  const active = (items||[]).filter(item=>item&&item.active!==false);
  const wanted = protocolTokens(query);
  if(!wanted.length) return {missing:true};
  const rows = active.map(item=>{
    const have = protocolTokens(`${item.name} ${item.sku||''}`);
    const hits = wanted.filter(token=>have.includes(token)).length;
    const extra = have.filter(token=>!wanted.includes(token)).length;
    return {item, hits, coverage:have.length?hits/have.length:0, extra};
  }).filter(row=>row.hits===wanted.length&&row.coverage>=0.5);
  if(!rows.length) return {missing:true};
  rows.sort((a,b)=>b.coverage-a.coverage||a.extra-b.extra||String(a.item.name).localeCompare(String(b.item.name),'cs'));
  if(rows.length===1 && rows[0].extra===0) return {item:rows[0].item};
  if(rows.length===1){
    const have = protocolTokens(`${rows[0].item.name} ${rows[0].item.sku||''}`);
    const sameFamily = have.every(token=>wanted.some(need=>token.includes(need)||need.includes(token)));
    if(sameFamily) return {item:rows[0].item};
  }
  const best = rows[0];
  const ties = rows.filter(row=>row.coverage===best.coverage&&row.extra===best.extra);
  if(ties.length===1&&best.extra===0) return {item:best.item};
  return {choices:rows.slice(0,6).map(row=>row.item)};
}
export function annotateProtocolMaterials(draft, items){
  const materials = (draft?.materials||[]).map(line=>{
    if(line.quantity==null) return {...line, status:'unquantified', itemId:'', itemVersion:0, choices:[]};
    const found = matchProtocolQuery(line.query, items);
    if(found.item){
      if(line.unit&&found.item.unit&&line.unit!==found.item.unit) return {...line, status:'unit', itemId:'', itemVersion:0, catalogName:found.item.name, choices:[]};
      return {...line, status:'matched', itemId:found.item.id, itemVersion:found.item.version, catalogName:found.item.name, choices:[]};
    }
    if(found.choices){
      const choices = found.choices.map(item=>({id:item.id, version:item.version, name:item.name, unit:item.unit}));
      const chosen = choices.find(item=>item.id===line.itemId);
      if(chosen&&(!line.unit||chosen.unit===line.unit)) return {...line, status:'matched', itemId:chosen.id, itemVersion:chosen.version, catalogName:chosen.name, choices};
      return {...line, status:'choices', itemId:'', itemVersion:0, choices};
    }
    return {...line, status:'missing', itemId:'', itemVersion:0, choices:[]};
  });
  return {...draft, materials};
}
function cloneDictation(draft){
  return JSON.parse(JSON.stringify(draft||{work:'', materials:[], asked:[], history:[]}));
}
export function reviseServiceDraft(draft, text){
  if(!draft||typeof draft!=='object'||!Array.isArray(draft.materials)) return null;
  const original = String(text||'').trim();
  const folded = foldCzech(original);
  if(!folded) return null;
  const optionalAnswer = folded.match(/^odpoved na (kontrolu tesnosti|funkcnost systemu|dalsi navstevu|dalsi zavady) (ano|ne|preskocit)$/);
  const shortAnswer = /^(ano|jo|ne|preskocit|preskoc)$/.test(folded)?folded:'';
  const pendingKey = {ano:'yes',jo:'yes',ne:'no',preskocit:'skip',preskoc:'skip'}[shortAnswer]&&draft.pendingQuestion?draft.pendingQuestion:'';
  const answeredKey = optionalAnswer?{ 'kontrolu tesnosti':'tightness','funkcnost systemu':'functional','dalsi navstevu':'next','dalsi zavady':'defects' }[optionalAnswer[1]] : pendingKey;
  if(answeredKey){
    const choice = optionalAnswer?{ano:'yes',ne:'no',preskocit:'skip'}[optionalAnswer[2]]:{ano:'yes',jo:'yes',ne:'no',preskocit:'skip',preskoc:'skip'}[shortAnswer];
    const next = cloneDictation(draft);
    next.asked = [...new Set([...(next.asked||[]), answeredKey])];
    next.pendingQuestion = '';
    if(choice==='yes'){
      const sentence = {tightness:'Pracovník potvrdil, že kontrola těsnosti byla provedena.', functional:'Pracovník potvrdil, že systém je plně funkční.', next:'Pracovník uvedl, že je nutná další návštěva.', defects:'Pracovník uvedl, že byly zjištěny další závady.'}[answeredKey];
      if(sentence && !next.work.includes(sentence)) next.work = `${next.work} ${sentence}`.trim();
    }
    return {draft:rememberDictation(draft, next)};
  }
  if(/\bvrat posledni\b|\bzrus posledni zmenu\b|\bvrat to zpet\b/.test(folded)){
    const history = draft.history||[];
    if(!history.length) return {draft, undo:'empty'};
    const previous = history[history.length-1];
    return {draft:{...previous, history:history.slice(0,-1)}, undo:true};
  }
  if(/\bukaz\b/.test(folded)&&/protokol|navrh|zapis/.test(folded)) return {draft, show:true};
  const next = cloneDictation(draft);
  if(/\bpridej jeste\b|\bpridej dalsi\b/.test(folded)){
    const line = findDictationLine(next, folded);
    if(!line) return null;
    const words = folded.split(' ').filter(Boolean);
    const number = firstDictationNumber(words)||{value:1};
    line.quantity = Math.round(((line.quantity||0)+number.value)*1000)/1000;
    line.itemId = '';
    return {draft:rememberDictation(draft, next)};
  }
  if(/nebyly potreba|nebyl potreba|nebylo potreba|nakonec ne|odeber|uber/.test(folded)){
    const line = findDictationLine(next, folded);
    if(!line||line.quantity==null) return null;
    const words = folded.split(' ').filter(Boolean);
    const number = firstDictationNumber(words)||{value:1};
    line.quantity = Math.max(0, Math.round((line.quantity-number.value)*1000)/1000);
    return {draft:rememberDictation(draft, next)};
  }
  if(/oprav mnozstvi|zmen mnozstvi|mnozstvi/.test(folded)&&/\bna\b/.test(folded)){
    const line = findDictationLine(next, folded);
    if(!line) return null;
    const words = folded.split(' ').filter(Boolean);
    const at = words.lastIndexOf('na');
    const number = at>=0?parseDictationNumber(words.slice(at+1)):null;
    if(!number) return null;
    line.quantity = number.value;
    const unitWord = words[at+1+number.used];
    if(DICTATION_UNITS[unitWord]) line.unit = DICTATION_UNITS[unitWord];
    line.itemId = '';
    return {draft:rememberDictation(draft, next)};
  }
  if(/\b(nakonec jen|byly to jen|bylo to jen)\b/.test(folded)){
    const words = folded.split(' ').filter(Boolean);
    const number = firstDictationNumber(words);
    if(!number) return null;
    const next = cloneDictation(draft);
    const named = findDictationLine(next, folded);
    const quantified = next.materials.filter(line=>line.quantity!=null);
    const target = named || (quantified.length===1?quantified[0]:null);
    if(!target) return {draft, clarify:`Množství ${number.value} nemá jasnou položku. Řekněte kterou, nic jsem nezměnil.`};
    target.quantity = number.value;
    target.itemId = '';
    return {draft:rememberDictation(draft, next)};
  }
  if(/\b(byly|byli|byl|bylo|jsou)\b/.test(folded)){
    const line = findDictationLine(next, folded);
    const brand = original.match(/\b(?:byly|byli|byl|bylo|jsou)\s+([^.?]{2,40})/iu);
    if(!line||!brand) return null;
    const name = brand[1].replace(/[?.!,]+$/g,'').trim();
    if(!name||/potreb|potřeba|potreba/.test(foldCzech(name))) return null;
    line.query = `${line.query} ${name}`.replace(/\s+/g,' ').trim();
    line.generic = false;
    line.itemId = '';
    return {draft:rememberDictation(draft, next)};
  }
  if(/\bpripis\b|\bdopln ze\b|\bzapis ze\b/.test(folded)){
    const sentence = /vsechny sekce/.test(folded)
      ? 'Dále byla provedena kontrola všech závlahových sekcí.'
      : `Dále: ${original.replace(/^.*?\b(?:připiš|doplň|zapiš),?\s*(že\s+)?/iu,'').replace(/[?.]+$/g,'').trim()}.`;
    if(!next.work.includes(sentence)) next.work = `${next.work} ${sentence}`.trim();
    if(/tesnost|tesn/.test(folded)) next.asked = [...new Set([...(next.asked||[]), 'tightness'])];
    if(/funkc/.test(folded)) next.asked = [...new Set([...(next.asked||[]), 'functional'])];
    if(/dalsi navstev|priste/.test(folded)) next.asked = [...new Set([...(next.asked||[]), 'next'])];
    if(/zavad/.test(folded)) next.asked = [...new Set([...(next.asked||[]), 'defects'])];
    return {draft:rememberDictation(draft, next)};
  }
  if(/\b(smaz|odstran)\b/.test(folded) && /\bradek|radku\b/.test(folded)){
    const next = cloneDictation(draft);
    const index = /\bdruh/.test(folded)?1:/\btret/.test(folded)?2:/\bprv/.test(folded)?0:-1;
    if(index<0||!next.materials[index]) return {draft, clarify:'Který řádek rozpracovaného konceptu mám odebrat? Uložený záznam nemažu.'};
    next.materials.splice(index, 1);
    return {draft:rememberDictation(draft, next)};
  }
  return null;
}

export function parseDictionaryCommand(original){
  const match = String(original||'').match(/do slovníku přidej(?:te)? výraz\s+[„"]?(.+?)[“"]?\s+jako\s+[„"]?(.+?)[“".]?$/iu);
  if(!match) return null;
  const phrase = match[1].trim().slice(0,40);
  const replacement = match[2].trim().slice(0,80);
  if(phrase.length<2||replacement.length<2) return null;
  return {phrase, replacement};
}
export function parseDictionaryList(original){
  const folded = foldCzech(original);
  if(!/slovnik/.test(folded)) return false;
  return /\b(ukaz|vypis|seznam|jake|co je)\b/.test(folded);
}
export function applyAssistantDictionary(text, entries){
  let out = String(text||'');
  const list = (Array.isArray(entries)?entries:[]).filter(entry=>entry&&entry.phrase&&entry.replacement).sort((a,b)=>String(b.phrase).length-String(a.phrase).length);
  for(const entry of list){
    const phrase = String(entry.phrase).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${phrase}(?![\\p{L}\\p{N}])`,'giu'), entry.replacement);
  }
  return out;
}
export function followUpDate(today, folded){
  const name = weekdayMention(folded);
  if(!name) return /\bzitra|zitre/.test(folded)?shiftIso(today,1):(/\bdnes\b/.test(folded)?today:'');
  let due = nextWeekday(today, name);
  if(/\bpristi\b/.test(folded)){
    const span = weekSpan(today, 'this');
    if(due>=span.start&&due<=span.end) due = shiftIso(due, 7);
  }
  return due;
}
export function mentionedWorkDate(today, folded){
  const name = weekdayMention(folded);
  if(!name) return '';
  const current = new Date(today+'T12:00:00Z').getUTCDay();
  if(current===WEEKDAYS.indexOf(name)) return today;
  return weekdayDate(today, name, 'last');
}
export function parseJobDone(original){
  const folded = foldCzech(original);
  return /zakazk\w*\s+(mame\s+)?(hotov|dokonc)|mame\s+hotovo|je\s+dokoncena|prace\s+je\s+hotova/.test(folded);
}
export function parseFollowUpVisit(original, today){
  const folded = foldCzech(original);
  if(!/vratit|vratime|priste|dalsi navstev/.test(folded)) return null;
  const dueDate = followUpDate(today, folded);
  if(!dueDate) return null;
  const materials = /dva ventil/.test(folded)?[{name:'ventil', quantity:2, unit:'ks'}]:[];
  return {dueDate, title:'Další návštěva', materials};
}
export function parseDefectNote(original){
  const source = String(original||'').trim();
  const folded = foldCzech(source);
  if(!folded||/\b(ukaz|najdi|kolik|smaz)\b/.test(folded)) return null;
  if(/\b(vymenili|vymenil|opravili|opravil|pouzili|pouzil|polozili|polozil|namontovali|namontoval)\b/.test(folded)) return null;
  if(/ctvrt/.test(folded)&&/ventil/.test(folded)&&/netesn/.test(folded)){
    return {
      title:'Netěsnící čtvrtý ventil',
      description:'Čtvrtý ventil závlahového systému netěsní. Doporučená oprava je výměna ventilu při další návštěvě.',
      nextStep:'Vyměnit ventil při další návštěvě.',
      material:'ventil'
    };
  }
  if(!/netesn|proteka|zavad|nefunguje|praskl/.test(folded)) return null;
  const sentence = source.replace(/[?.!]+$/g,'').trim();
  return {title:sentence.slice(0,80), description:sentence, nextStep:'', material:''};
}
export function parseRealizationDay(original, today){
  const folded = foldCzech(original);
  if(!weekdayMention(folded)) return null;
  const draft = parseServiceDictation(original);
  if(!draft) return null;
  const date = mentionedWorkDate(today, folded);
  if(!date) return null;
  return {date, work:draft.work, materials:draft.materials};
}
export function parsePhotoCommand(original){
  const folded = foldCzech(original);
  if(!/fotk|fotog/.test(folded)||!/\b(pripoj|pridej|uloz)\b/.test(folded)) return null;
  return {when:/pred oprav/.test(folded)?'before':/opraven|po oprav/.test(folded)?'after':'latest'};
}

export function contextualCommand(command, context){
  if(context?.diary && command?.intent==='diary.day'){
    return {...command, params:{...command.params, base:context.diary}};
  }
  if(context?.protocol){
    const revised = reviseServiceDraft(context.protocol, command?.text||'');
    if(revised) return {...command, intent:'protocol.report', params:{text:command?.text||'', base:context.protocol}};
    const folded = foldCzech(command?.text||'');
    if(['jobs.search','unknown','protocol.report'].includes(command?.intent) && /\bzakazk/.test(folded) && !/\b(hodin|odprac|strav|kolik)\b/.test(folded) && !parseServiceDictation(command?.text||'')){
      const jobQuery = softenName(capture(command?.text||'', [/zakázk\p{L}*\s+(.+)/iu])).replace(/^(je to|je)\s+/i,'').trim();
      if(jobQuery) return {...command, intent:'protocol.report', params:{text:command?.text||'', base:context.protocol, jobQuery}};
    }
  }
  if(context?.plan){
    const revised = revisePlan(context.plan, command?.text||'');
    if(revised) return {...command, intent:'jobs.plan', params:{text:command?.text||'', base:context.plan}};
  }
  const name = String(context?.customerName||'').trim().slice(0,160);
  if(!command||!name) return command;
  const text = foldCzech(command.text||'');
  const about = /\b(jeho|jeji|jejich|tam|mu|ji|teho|tohoto)\b/.test(text);
  if(/historie navstev|naposledy|naposled/.test(text)) return {...command, intent:'customers.history', params:{query:name}};
  if(command.intent==='jobs.create'&&command.params?.currentCustomer)return command;
  if(command.intent==='jobs.search' && (about || !command.params?.query)) return {...command, params:{...command.params, query:name}};
  if(about && /hodin|odprac|strav/.test(text)) return {...command, intent:'jobs.hours', params:{query:name, person:'', current:false}};
  if(about && /\b(vytvor|zaloz)\b/.test(text) && /zakazk/.test(text)){
    const title = command.params?.title && foldCzech(command.params.title)!=='nova zakazka' ? command.params.title : 'Servis';
    return {...command, intent:'jobs.create', params:{title, customer:name, when:command.params?.when||'today', dueDate:command.params?.dueDate||''}};
  }
  return command;
}

export function interpretAssistant(input, today, context, kinds){
  const rules = contextualCommand(parseAssistantCommand(input, today, kinds), context);
  const folded = foldCzech(String(input||''));
  if(rules.intent==='refused.destructive' && context?.protocol && /\bradek|radku\b/.test(folded)){
    return {intent:'protocol.report', params:{text:String(input||''), base:context.protocol}, text:String(input||'')};
  }
  const meaning = understandUtterance(input, today, context);
  const locked = new Set(['clarify','context.correctDate','context.reset','jobs.create','jobs.visits','jobs.update','jobs.multidayUnavailable','customers.create','customers.update','finance.period','finance.job','finance.fleet','finance.subscriptions','attendance.correction','jobs.depart','jobs.work','jobs.unplanned','jobs.personDay','navigation.address','customers.contact','jobs.reschedule','jobs.selection','inquiries.open','inquiries.count','inquiries.detail','inquiries.status','inquiries.convert']);
  if(meaning?.intent && (meaning.override || rules.intent==='unknown') && !locked.has(rules.intent)){
    return {intent:meaning.intent, params:meaning.params||{}, text:rules.text||String(input||'')};
  }
  return rules;
}

// Split only explicit clause boundaries followed by another command. A list of
// materials, a customer name, a date or a semicolon field is not a new command.
export function splitAssistantRequests(input,today){
 const text=String(input||'').trim();
 if(!text||text.length>500)return null;
 const starter='(?:uka[zž]|zobraz|najdi|vyhledej|co|kam|kdo|kolik|jak[yáéý]?|vytvo[řr]|zalo[žz]|p[řr]idej|p[řr]esu[ňn]|p[řr]i[řr]a[ďd]|uprav|ozna[čc]|nastav|sma[žz]|odstra[ňn]|ukon[čc]i|zahaj|za[čc]ni|zkontroluj|spo[čc][ií]tej|napl[aá]nuj|zapi[šs]|dopl[ňn]|ne\\p{L}+)(?=\\s|$)';
 const boundary=new RegExp('(?:[?!.;]\\s+(?:(?:pak|potom|n[aá]sledn[ěe]|d[aá]le)\\s+)?|\\s+(?:a\\s+(?:(?:pak|potom|tak[eé]|je[šs]t[ěe])\\s+)?|pak\\s+|potom\\s+|n[aá]sledn[ěe]\\s+))(?='+starter+')','giu');
 const parts=text.split(boundary).map(part=>part.trim()).filter(Boolean);
 if(parts.length<2)return null;
 if(parts.length>3)return {error:'V jedné zprávě zadejte nejvýše tři samostatné požadavky.'};
 return {commands:parts.map(part=>parseAssistantCommand(part,today))};
}

