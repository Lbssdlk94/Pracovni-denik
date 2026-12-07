import {materialQuantity} from './material-model.js?v=workspace-roles-v1';
// Rule-based Czech commands. No model, no network. The same function is used
// by the worker and by tests. Later local or cloud models may only replace
// this parser; they must still call the existing authorized actions.

export const ASSISTANT_MODES = [
  {id:'basic', label:'Základní asistent', available:true, kind:'rules', detail:'Příkazy podle pravidel nad stávajícími daty. Bez AI a bez dalšího předplatného.'},
  {id:'local', label:'V zařízení', available:false, kind:'local', detail:'Nedostupné. Model se nestahuje. Ministral 3B, Qwen ani Apple Foundation Models se v této verzi nezapínají.'},
  {id:'cloud', label:'Cloud', available:false, kind:'cloud', detail:'Nedostupné. Cloudový poskytovatel není zapojený a placené API se nevolá.'}
];

// Future runtimes. None of these download a model or call a paid API.
export const ASSISTANT_PROVIDERS = [
  {id:'basic', label:'Základní', available:true, kind:'rules'},
  {id:'ministral-3b', label:'Ministral 3B', available:false, kind:'local'},
  {id:'qwen', label:'Qwen', available:false, kind:'local'},
  {id:'apple-foundation', label:'Apple Foundation Models', available:false, kind:'device'},
  {id:'cloud', label:'Cloud', available:false, kind:'cloud'}
];

export const KNOWLEDGE_KINDS = [
  {id:'company', label:'Firemní znalosti', available:false},
  {id:'manual', label:'Servisní manuály', available:false},
  {id:'correction', label:'Schválené osobní zkratky pro dotazy (online)', available:true}
];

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

function shiftedDate(today, days){
  const date = new Date(today+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}

function rescheduleDate(original, today){
  // Only interpret the date part, not a customer's name or job title.
  const target = original.match(/\s+na\s+(.+)$/iu)?.[1]?.trim().replace(/[?!,]+$/,'')||'';
  const text = foldCzech(target);
  if(text==='dnes') return today;
  if(/^zitr[ae]$/.test(text)) return 'tomorrow';
  if(text==='pozitri') return shiftedDate(today,2);
  if(text==='za tyden') return shiftedDate(today,7);
  const relative = text.match(/^za (\d{1,3}) (?:den|dny|dni|dnu)$/);
  if(relative && Number(relative[1])>0) return shiftedDate(today,Number(relative[1]));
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
    return shiftedDate(today,8-current+targetDay-1);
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
    'Vytvoř servisní protokol.',
    'Kolik hodin jsem dnes odpracoval?',
    'Kteří zákazníci čekají na servis?',
    'Vytvoř pracovní výkaz za tento měsíc.',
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
  const current = CURRENT.test(text);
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
export function planMaterialLines(lines, items){
  const resolved = [];
  for(const line of lines||[]){
    try{materialQuantity(line.quantity);}catch(error){return {error:error.message+' Nic jsem nepřidal.'};}
    const found = matchCatalogItem(line.name, items);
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
  const params={title,when:dueDate==='tomorrow'?'tomorrow':'today',...(dueDate&&dueDate!=='tomorrow'?{dueDate}:{}),customerQuery:current?'':softenName(customerQuery),currentCustomer:current,gardenQuery,addressQuery};
  if(date&&!dueDate)return {intent:'clarify',params:{reason:'jobDate',draft:params}};
  return {intent:'jobs.create',params};
}

export function parseAssistantCommand(input, today){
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
  // Never interpret a truncated command or just the first half of a compound write.
  const clarify = {intent:'clarify', params:{}, text:original};
  if(String(input||'').trim().length>500) return clarify;
  const action = '(?:presun|preloz|prirad|oznac|nastav|pridej|vytvor|zaloz|zapis|dopln|zacni|zahaj|spust|ukonci|skonci|uprav|naplanuj|najdi|ukaz|otevri|zobraz)';
  if(new RegExp('(?:^| )ne'+action+'\\b').test(text)) return clarify;
  if(new RegExp('\\b(?:a|pak|potom|dale|nasledne) '+action+'\\b').test(text)) return clarify;

  if(/\b(smaz|odstran|vymaz|zrus zakaz|zrus protokol)\b/.test(text)&&text!=='vymaz kontext') return {intent:'refused.destructive', params:{}, text:original};
  if(/^(?:ne )?(?:radsi|radeji|misto toho|oprav termin) (?:na |ve |v )?/.test(text)){
    const target = commandText.match(/^(?:ne[, ]+)?(?:rad[sš]i|rad[eě]ji|m[ií]sto toho|oprav term[ií]n)\s+(?:(?:na|ve|v)\s+)?(.+)$/iu)?.[1]||'';
    return {intent:'context.correctDate',params:{dueDate:rescheduleDate('termin na '+target,today)},text:original};
  }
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
  if(/^(?:vytvor|zaloz|pridej) (?:noveho )?zakaznika\b/.test(text)){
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
  const jobCreate=flexibleJobCreate(commandText,today);
  if(jobCreate)return {...jobCreate,text:original};
  if(/^(?:naplanuj)\b/.test(text)&&/zakaz|realizac/.test(text)&&/\b(?:vicedenn\w*|od .+ do .+|na \d+ (?:dny|dni|dnu))\b/.test(text))return {intent:'jobs.multidayUnavailable',params:{},text:original};
  if(/^(napoveda|pomoc|co umis|co umite|jak fungujes)\b/.test(text)) return {intent:'help', params:{}, text:original};
  if(/^(dals\w*|pokracuj\w*)\b/.test(text)&&text.split(' ').length<=3) return {intent:'more', params:{}, text:original};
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
  if(/\btyden/.test(text)&&/\b(prac|plan|zakaz|mame|navstev)/.test(text)&&!/vykaz|hodin|dochaz/.test(text)) return {intent:'jobs.week', params:{}, text:original};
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
    if(/pripraven|stav material|kontrola material/.test(text)) return {intent:'materials.readiness', params:{query, current:CURRENT.test(text)}, text:original};
    if(/\b(cena|stoji|kolik)\b/.test(text)) return {intent:'materials.price', params:{query, current:CURRENT.test(text)}, text:original};
    if(/\b(najdi|hledej|ukaz)\b/.test(text)&&!/\b(zitra|zitre|dnes|zakaz)\b/.test(text)) return {intent:'materials.search', params:{query}, text:original};
    return {intent:'jobs.materials', params:{when:day, query}, text:original};
  }
  if(/protokol/.test(text)){
    if(/kontrol|chybi|podpis|fotk|fotog/.test(text)) return {intent:'protocol.check', params:{query:capture(commandText, [/zakáz(?:ce|ku|ky)\s+(.+)/iu]).replace(/[?.!,]+$/g,'').trim(), current:CURRENT.test(text)}, text:original};
    return {intent:'protocol.draft', params:{query:softenName(capture(commandText, [/protokol(?:\s+(?:pro|k|na|ke))?\s+(.+)/iu]))}, text:original};
  }
  if(/realizac/.test(text) && /\b(hodin|strav|celkem)/.test(text)) return {intent:'jobs.realizationHours', params:{}, text:original};
  if(/cekaj/.test(text) && /servis/.test(text) && /zakaz/.test(text)) return {intent:'customers.waitingService', params:{}, text:original};
  if(/\b(hodin|dochaz|smen|vykaz|odprac)/.test(text)){
    if(/zakaz/.test(text)){
      return {intent:'jobs.hours', params:{
        person:softenName(capture(commandText, [/strávil\s+(\p{L}+)/iu, /odpracoval\s+(\p{L}+)/iu, /hodiny?\s+(\p{L}+)\s+na\s+/iu])),
        query:softenName(capture(commandText, [/zakáz(?:ce|ku|ka|ky)\s+(.+)/iu])),
        current:CURRENT.test(text)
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
  if(/^(?:kam (?:zitra jedeme|jedeme zitra)|jak vypada zitrek|mame zitra nejake? zakazky|mame zitra nejaky zakazky)$/.test(text))return {intent:'jobs.tomorrow',params:{},text:original};
  if(/^(?:co (?:nas|me) ceka|co (?:mame|mam) v planu) (?:na )?zitra$/.test(text)) return {intent:'jobs.tomorrow',params:{},text:original};
  if(/^(?:co (?:nas|me) ceka|co (?:mame|mam) v planu) dnes$/.test(text)) return {intent:'jobs.today',params:{},text:original};
  if(/\bzitra\b|\bzitrek\b|\bzitrej/.test(text)&&/prac|zakaz|navstev|co mam|plan|servis/.test(text)) return {intent:'jobs.tomorrow', params:{}, text:original};
  if(/budouc|co nas ceka|nadchaz/.test(text)) return {intent:'jobs.upcoming', params:{}, text:original};
  if(/\bdnes\b|dnesni|co mame za prac/.test(text)&&/prac|zakaz|navstev|co mam|plan|servis/.test(text)) return {intent:'jobs.today', params:{}, text:original};
  if(/zakaz/.test(text)) return {intent:'jobs.search', params:{query:softenName(capture(commandText, [/zakáz(?:ku|ky|ka|ce)?\s+(.+)/iu]))}, text:original};
  return unknown;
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
