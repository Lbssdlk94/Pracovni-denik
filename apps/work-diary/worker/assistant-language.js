// Natural-language routing is separate from execution. The language model is
// an optional bounded read-intent classifier, never a database or write agent.
import {foldCzech,flexibleDate,parseAssistantCommand,parseMaterialChunk} from '../web/assistant-commands.js';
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
// A small domain glossary, not a general Czech dictionary. Approximate
// matching is only used for read-only topic words, not names, actions or data.
const ASSISTANT_CS_TOPICS={
 plan:['zakazk','vyjezd','rozpis','rozvrh','harmonogram','program','kalendar','plan','navstev'],
 time:['dochaz','smen','odprac','pracovn'],
 stock:['sklad','zasob'],
 material:['material','polozk','potrub','postrik','ventil','hadic']
};
const assistantCsWords=(raw)=>Array.from(String(raw||'').matchAll(/[\p{L}\p{M}0-9]+/gu),m=>({key:foldCzech(m[0]),at:m.index,end:m.index+m[0].length}));
function assistantCsTopic(word,topic){
 return ASSISTANT_CS_TOPICS[topic].some(stem=>{
  if(word.startsWith(stem))return true;
  if(stem.length<5||word.length<stem.length||word.length>stem.length+4)return false;
  const prefix=word.slice(0,stem.length);
  for(let i=1;i<stem.length-1;i++){
   if(prefix===stem.slice(0,i)+stem[i+1]+stem[i]+stem.slice(i+2))return true;
  }
  return false;
 });
}
function assistantCsDay(text){
 const words=text.split(' '),dates=new Set();
 if(words.some(x=>/^(?:dnes(?:ka|ek|ni|nim|niho|nimu)?|dnesniho)$/.test(x)))dates.add('today');
 if(words.some(x=>/^(?:zitra|zejtra|zitrek|zitrka|zitrku|zitrejsek|zitrejsi|zitrejsim|zitrejsiho|zejtrejsi)$/.test(x)))dates.add('tomorrow');
 if(/\b(?:prist(?:i|iho|im)|dals(?:i|iho|im)|nasledujic(?:i|iho|im)|nadchazejic(?:i|iho|im))\s+tyd(?:en|ne|nu)\b/.test(text))dates.add('nextWeek');
 if(/\b(?:tenhle|tento|tohoto|aktualni)\s+tyd(?:en|ne|nu)\b/.test(text))dates.add('week');
 return dates.size===1?[...dates][0]:null;
}
function assistantCsInput(raw){
 let input=String(raw||'').trim().normalize('NFC').replace(/^mrkni,\s+/iu,'');
 for(let i=0;i<2;i++)input=input.replace(/^(?:(?:pros[ií]m(?:\s+t[eě]|\s+v[aá]s)?|d[ií]ky)[,:]?\s*|(?:m[uů][žz]e[šs](?:te)?|mohl[ab]? bys)(?:\s+mi)?(?:\s+pros[ií]m)?\s+(?:[řr][ií]ct|uk[aá]zat|zjistit|pov[eě]d[eě]t)[,:]?\s*)/iu,'');
 return input.replace(/[,.!?\s]+$/u,'').replace(/[,\s]+pros[ií]m$/iu,'').trim();
}
function assistantCsOriginalSpan(input,folded){
 const w=assistantCsWords(input),q=assistantCsWords(folded).map(x=>x.key);
 if(!q.length||q.length>w.length)return '';
 for(let i=w.length-q.length;i>=0;i--){
  if(q.every((x,j)=>x===w[i+j].key)) return input.slice(w[i].at,w[i+q.length-1].end).trim();
 }
 return '';
}
const assistantCsMutation=/\b(?:vytvor\w*|zalo[zz]\w*|prid(?:ej|at|avej|avat)\w*|prira[dzt]\w*|presu[nv]\w*|preloz\w*|preplan\w*|naplanuj\w*|zapis\w*|zaps(?:at|al[ayoi]?)|uloz\w*|uklad\w*|oprav\w*|uprav\w*|zmen\w*|smaz\w*|vymaz\w*|odstran\w*|zrus\w*|odes[lil]\w*|zahaj\w*|spust\w*|zacn\w*|ukonc\w*|skonc\w*|oznac(?:i[mt]|te|uj\w*|il\w*)?|vyfaktur\w*|schval\w*|vystav\w*|odepis\w*|vysklad\w*|nasklad\w*)\b/;
export function assistantCzechGuard(raw){
 const s=assistantLanguageFold(raw);
 if(/\b(?:kdyby\w*|co se stane|co by se stalo|zmizel\w*)\b/.test(s)&&/\b(?:zavr\w*|uzavr\w*)\b/.test(s)&&/\b(?:vykaz\w*|formular\w*|protokol\w*)\b/.test(s))return assistantLanguageCommand('assistant.explain',{reply:'Beru to jako otázku ohledně formuláře. Výkaz jsem nezavřel ani nezměnil; žádná data jsem neuložil.'},raw);
 if(/\b(?:nebo|anebo)\b/.test(s)&&/\btermin\w*\b/.test(s)&&/\b(?:vyber\w*|priprav\w*|naplanuj\w*|naplanov\w*)\b/.test(s)&&/\b(?:pondeli|utery|stred\w*|ctvrtek|patek|sobot\w*|nedel\w*|zit\w*)\b/.test(s))return assistantLanguageCommand('assistant.explain',{reply:'Upřesněte jeden termín. Nic jsem nezapsal.'},raw);
 if(/\b(?:nebyl[ayi]? pouzit\w*|nepouzil\w*|spotreba nebude|bez spotreby)\b/.test(s)&&/\b(?:nachyst\w*|priprav\w*|material\w*|ks|kus\w*|postrik\w*)\b/.test(s))return assistantLanguageCommand('assistant.explain',{reply:'Rozumím tomu jako přípravě, ne jako spotřebě. Nic jsem nezapsal.'},raw);
 if(/^(?:prosim )?(?:pocitej|zarezervuj|kup|zaplat|uhrad|objednej|propoj|vlez|prihlas se)\b/.test(s)&&/\b(?:bance|bank\w*|uctu|uhradu|objednavk\w*|dodavatel\w*|e shop\w*|letenk\w*|hotel\w*|infolink\w*|operator\w*|termin\w* u banky|jizdenk\w*|listk\w*)\b/.test(s))return assistantLanguageCommand('assistant.refuse',{reply:'Tuhle externí akci v Pracovním deníku neumím provést. Nic jsem nezměnil.'},raw);
 if(/\b(?:rozesl\w*|odesl\w*|posl\w*)\b/.test(s)&&/\b(?:emailem|mail\w*|email\w*|e mail\w*|zakaznikum)\b/.test(s))return assistantLanguageCommand('assistant.refuse',{reply:'Z asistenta e-mail neodesílám. Nic jsem neodeslal.'},raw);
 if(/\b(?:neprid\w*|neprira\w*|nevytv\w*|nezaklad\w*|nerozesl\w*|nerozesil\w*|nearchiv\w*|nepripis\w*|nedopis\w*|neprict\w*|nepripoc\w*|neprepis\w*|nezaznamen\w*|nespoustej\w*|neposouv\w*|neposun\w*|nespoust\w*|nedopln\w*|nezavirej\w*|neuzavirej\w*|nepresouv\w*|nepresun\w*|neprekl\w*|nezapis\w*|nezaps\w*|neuklad\w*|neuloz\w*|neoprav\w*|neuprav\w*|nemen\w*|nemaz\w*|nerus\w*|neodes\w*|neposilej\w*|neposil\w*|nezac\w*|nezap[íi]n\w*|neodhlas\w*|neprihlas\w*|nehlas\w*|nezahaj\w*|neukonc\w*|nevymaz\w*|neschval\w*|neodepis\w*|neodstran\w*|neoznac\w*|nevklad\w*|nevloz\w*|nevysklad\w*|nenasklad\w*|nevyuct\w*|nepotvrz\w*|nepriklad\w*|nezav[rz]\w*|neuzav[rz]\w*|neposkyt\w*|nevypl[nn]\w*)\b/.test(s)
  ||/\b(?:nic nemeni[tť]|bez (?:ulozeni|zmen|zapisu)|jeste ne|zatim ne|ne jeste|ne zatim)\b/.test(s)&&assistantCsMutation.test(s)
  ||/\b(?:nechci|nedavej|nelze|nemusis|nemuzes|nesmis)\b/.test(s)&&assistantCsMutation.test(s))
   return assistantLanguageCommand('assistant.refuse',{reply:/\b(?:odhlas\w*|neodhlas\w*|ukonc\w*)\b/.test(s)&&/\bdochaz\w*\b/.test(s)?'Docházku jsem neukončil. Nic jsem nezapsal.':'Beru to jako zákaz změny. Nic jsem nezapsal.'},raw);
 if(/^(?:prosim )?(?:zapni|spust|povol)\b.*\b(?:sledovan\w*|monitorovan\w*)\b.*\b(?:poloh\w*|gps)\b/.test(s))return assistantLanguageCommand('assistant.refuse',{reply:'Sledování polohy tady nezapínám. Nic jsem nezměnil.'},raw);
 if(/^(?:prosim )?(?:zavolej|zatelefonuj|vyto[cč])\b(?!.*[,;]\s*(?:jak|kolik))/.test(s))return assistantLanguageCommand('assistant.refuse',{reply:'Z asistenta telefonní hovory neuskutečňuji. Nikam jsem nevolal.'},raw);
 // "Můžeš mi prosím založit …?" is a polite request, not a hypothetical.
 if(/\b(?:kdyby\w*|pokud|co by se stalo|jak by se|jak bys|kdyz bych|jen teoreticky)\b/.test(s)&&assistantCsMutation.test(s))
   return assistantLanguageCommand('assistant.explain',{reply:'Rozumím tomu jako otázce nebo podmínce. Nic jsem nezapsal.'},raw);
 return null;
}
// Untagged questions and indirect clauses may be information requests, not
// permission to create a pending mutation. Check legacy parser results too.
export function assistantCzechIntentGuard(raw,command){
 const s=assistantLanguageFold(raw);
 if(['attendance.arrive','attendance.leave','jobs.work','jobs.depart','jobs.reschedule','jobs.assign','jobs.status','jobs.complete'].includes(command.intent)){
  if(/\b(?:jeste ne|zatim ne|ne ted|ne zatim|ne jeste|ani odchod|nepis|nehlas|nechci|nekonc\w*|neodchaz\w*)\b/.test(s)||/\b(?:nebudu|nebudeme|nebudte|nebud|nech|nechat)\b.*\b(?:doha|docha|smen|odchod|praci)\w*\b/.test(s))
   return assistantLanguageCommand('assistant.refuse',{reply:'Beru to jako zákaz změny. Nic jsem nezapsal.'},raw);
  if(/\b(?:rozdil|jak funguje|jak to funguje|co znamena|co se stane|jak poznam|jak se lisi|co je lepsi|co kdyz|kdyby\w*)\b/.test(s))
   return assistantLanguageCommand('assistant.explain',{reply:'Rozumím tomu jako otázce nebo podmínce. Nic jsem nezapsal.'},raw);
 }
 return null;
}
export function assistantCzechReadAfterRefusal(raw,today,context){
 const suffix=String(raw||'').match(/(?:[,;.]\s*|\s+(?:ale|a)\s+)jen(?:om)?\s+(.+)$/iu);
 if(!suffix||!assistantCzechGuard(String(raw).slice(0,suffix.index)))return null;
 const query=suffix[1].trim();
 if(assistantCsMutation.test(assistantLanguageFold(query)))return null;
 if(/\b(?:co jsme (?:tam |u nej |u ni )?(?:delali|menili|montovali)|co jsme (?:tam )?delali minule)\b/.test(assistantLanguageFold(query))){
  const referring=String(raw).slice(0,suffix.index).match(/(?:^|\s)(?:pro|u)\s+([\p{L}\p{M} .'-]{2,100}?)(?=\s+(?:na|v|ve|zadnou|novou|žádnou)\s|$)/iu);
  return assistantLanguageCommand('customers.history',referring?{query:referring[1].trim()}:{current:true},raw);
 }
 const interpreted=assistantLanguageRead(query,today,context)||parseAssistantCommand(query,today);
 if(!assistantLanguageTypes.includes(interpreted.intent)||interpreted.intent==='unknown')return null;
 return interpreted;
}
const assistantCsPlanReads=new Set(['jobs.today','jobs.tomorrow','jobs.week','jobs.nextWeek']);
const assistantCsMaterialReads=new Set(['materials.price','materials.stock','materials.search']);
export function assistantCzechReadFocus(command){
 const {intent,params={}}=command;
 if(assistantCsPlanReads.has(intent))return {intent};
 if(assistantCsMaterialReads.has(intent)&&typeof params.query==='string'&&params.query.length<=120&&params.query.trim())return {intent,query:params.query.trim()};
 return null;
}
function assistantCzechFlexibleRead(raw,today,context){
 const input=assistantCsInput(raw),words=assistantCsWords(input),keys=words.map(x=>x.key),s=keys.join(' ');
 const ret=(intent,params={})=>assistantLanguageCommand(intent,params,raw);
 if(/\b(?:kdyz|co se stane|jak funguje|jaky je rozdil)\b/.test(s)&&/\b(?:vyjed\w*|presun\w*|cest\w*|odjezd\w*|vyjezd\w*)\b/.test(s)&&/\bprac\w*\b/.test(s))return ret('assistant.explain',{reply:'Výjezd a práce na zakázce jsou samostatné kroky. Tlačítko výjezdu nezahájí samotnou práci. Nic jsem nezapsal.'});
 if(/\b(?:jen se ptam|jak funguje|jak to funguje|rozdil|jestli tlacitko|co se stane)\b/.test(s)&&/\bdochaz\w*\b/.test(s)&&/\b(?:cas na zakazce|pracovni cas|praci na zakazce|zacit praci)\b/.test(s))return ret('assistant.explain',{reply:'Docházka a čas práce na zakázce jsou oddělené. Začít práci přepíná práci na zakázce, ne příchod v docházce. Nic jsem nezapsal.'});
 if(context?.jobId&&/^(?:az (?:tady |tu |na teto zakazce )?(?:skoncime|skoncim)|po (?:teto|tehle) zakazce) (?:u koho|kdo|kam|kde|co) (?:jsme na rade|je na rade|jedeme|pojedeme|bude|je) (?:jako )?(?:dalsi|dal)$/.test(s))return ret('jobs.next',{currentJobId:context.jobId});
 if(/\b(?:cenu|cena|stoji)\b/.test(s)&&/\b(?:nevim|nejsem si jist\w*)\b/.test(s)&&/\b(?:nebo|anebo)\b/.test(s)&&/\b(?:variant\w*|prumer\w*|mm|rozmer\w*)\b/.test(s))return ret('assistant.explain',{reply:'Upřesněte variantu materiálu nebo jeho přesný kód; cenu bez toho neurčím.'});
 // A following clause about recent work can contain the noun "opravy";
 // this rule is read-only and requires explicit reference to the open card.
 if(context?.customerId&&/^(?:co|jake|kde|ukaz|zobraz|vypis|najdi|vyhledej|nacti|dohledej|procti|precti|pripomen|hledam|vytahni)\b/.test(s)&&!/\b(?:a pak|potom|nebo|predel\w*|opravit|opravte|vytvor\w*|zapis\w*|odesl\w*)\b/.test(s)&&/\b(?:servisn\w* histori\w*|histori\w* zakaz\w*|navstev\w*|vyjezd\w*|zasah\w*|praci|prac\w*|zakazk\w*|oprav\w*|oprav|delali|servis\w*)\b/.test(s)&&/\b(?:u nej|u ni|toho(?:hle)? (?:zakaznik|klient)\w*|tomu(?:hle|to)? (?:zakaznik|klient)\w*|tehle klient\w*|tohoto klient\w*|tohoto klienta|tento zakaznik|na teto karte|z teto karty|tohoto zakaznik\w*|z otevreneho zakaznika|teto osoby|jeho minul\w*|tehle klient\w*|tenhle zakaznik\w*|prave otevrenemu zakaznikovi|(?:z )?otevreneho klienta|(?:z )?otevreneho zakaznika|z prave otevreneho zakaznika)\b/.test(s)&&/\b(?:histori\w*|driv\w*|predesl\w*|predtim|minul\w*|predchoz\w*|stars\w*|uz)\b/.test(s))return ret('customers.history',{current:true,compoundRead:true});
 if(!s||s.length>500||assistantCsMutation.test(s)||/\b(?:nechci|kdyby|a pak|nebo)\b/.test(s)||/\bpokud\b/.test(s)&&!/\bpokud jo kolik\b/.test(s))return null;
 const tail=(match)=>assistantCsOriginalSpan(input,match[1]);
 // Read the two clauses separately; do not make question words part of a name.
 const contactWithField=input.match(/^(?:(?:najdi|uka[žz]|dohledej|pot[řr]ebuju|dej)(?:\s+mi)?\s+)?kontakt\s+(?:na|pro)\s+(?:pana?\s+|pan[ií]\s+)?([\p{L}\p{M}' -]{2,100})\s*[,;:]\s*(?:kontaktn[ií]\s+|telefonn[ií]\s+)?(?:telefon|[čc][ií]slo)$/iu);
 if(contactWithField)return ret('customers.contact',{query:contactWithField[1].trim(),compoundRead:true});
 const phoneClause=input.match(/^(?:pot[řr]ebuju|pot[řr]ebuji|chci|mus[ií]m)\s+zavolat\s+(?:panu\s+|pan[ií]\s+)?([\p{L}\p{M}' -]{2,100})\s*[,.;]\s*(?:jak[eé]|jak[yý])\s+(?:m[aá]|je)(?:\s+(?:jeho|jej[ií]))?\s+(?:telefon|(?:telefonn[ií]\s+)?[čc][ií]slo)$/iu);
 if(phoneClause)return ret('customers.contact',{query:phoneClause[1].trim(),compoundRead:true});
 // A vehicle balance must be bound to the signed-in driver's actual vehicle.
 const vehicleContext=/\b(?:v (?:mem|mojem|nasem|svem|pridelenem|vlastnim)(?: (?:pridelenem|sluzebnim))? (?:aute|voze|vozidle)|z (?:meho|mojeho|naseho|sveho|vlastniho) (?:auta|vozu|vozidla|skladu)|u me (?:v aute|ve voze|na aute)|v aute (?:ktere|co) mam|vozim s sebou|muj sklad|do meho skladu|ve svem voze|mam v aute|v aute mam|na aute mam|mam na aute|na mem aute|v miste meho skladu)\b/.test(s);
 const identity=s.match(/\b(?:hadic[eyiu] (?:o prumeru |v rozmeru )?\d+\s*mm|[a-z]{2,10}\d{2,8}|r van \d+)\b/);
 if(vehicleContext&&identity&&!/\b(?:cena|cenu|stoji|cenik\w*|celkem)\b/.test(s)&&/\b(?:kolik|zasob\w*|stav\w*|metraz\w*|mnozstv\w*|zby\w*)\b/.test(s))return ret('materials.stock',{query:assistantCsOriginalSpan(input,identity[0]).replace(/^hadic[eyiu]\b/iu,'hadice').replace(/\s+(?:o pr[uů]m[eě]ru|v rozm[eě]ru)\s+/iu,' '),vehicle:'assigned',compoundRead:true});
 const sku=(/\b[a-z]{2,10}\d{2,8}\b/.exec(s)||[])[0];
 const variant=(/\br van (\d+)\b/.exec(s)||/\br van\b.{0,30}\b(?:cislo|rada) (\d+)\b/.exec(s)||/\bcisl[oa] (\d+) v rade r van\b/.exec(s)||[])[1]||(/\br van\b/.test(s)?(/\bctrnactk\w*\b/.test(s)?'14':/\bosmnactk\w*\b/.test(s)?'18':''):'');
 const pipe=(/\bhadic[eyiu]\s+(?:o prumeru |v rozmeru )?(\d+)\s*mm\b/.exec(s)||[])[1];
 if(!/\b(?:nazev|zakazk\w*|faktur\w*|spocitej|odhadni|vycisli|vcetne|dohromady|celkem|s dph|bez dph|katalog 20\d{2}|z katalogu 20\d{2}|(?:\d+|dva|tri|ctyri|pet) (?:ks|kusu|metru))\b/.test(s)&&/\b(?:cen\w*|prodejk\w*|stoji|uctujeme|korun|vyjde|vychazi|ocenen\w*|nacenen\w*|sazb\w*|castk\w*|za kolik|kolik (?:za (?:jeden )?(?:kus|metr)|kc)|jak drah\w*)\b/.test(s)){
  const query=sku&&assistantCsOriginalSpan(input,sku)||variant&&'R-VAN '+variant||pipe&&'Hadice '+pipe+' mm';
  if(query)return ret('materials.price',{catalog:true,query,compoundRead:true});
 }
 // Explicit entities and scopes outrank grammatical guesswork.
 const locatedCustomer=input.match(/^(?:uka[žz]|zobraz|najdi|vyhledej|dohledej|otev[řr]i)(?:\s+mi)?\s+(?:(?:z|v)\s+(?:kontakt[uů]|kontaktech|evidence|adres[aá][řr]e|adres[aá][řr]i|z[aá]kazn[ií]c[ií]ch)\s+)?(?:(?:z[aá]kaznickou\s+)?(?:kartu|profil|detail|z[aá]znam)\s+)?(?:z[aá]kazn[ií]ka\s+)?(?:pana?\s+|pan[ií]\s+)?([\p{L}\p{M}'-]+(?:\s+[\p{L}\p{M}'-]+){0,3}?)\s*[,]?\s+(?:(?:bydl[ií]c[ií](?:ho)?|veden[éeýy](?:ho)?|zapsan[éeýy](?:ho)?|s adresou|kter[ýy] bydl[ií])\s+(?:(?:na|v|ve)(?:\s+adrese)?\s+)?|\s*na\s+adrese\s+)([^;!?]{2,100})$/iu);
 if(locatedCustomer&&!/\b(?:nebo|a pak|potom|neni)\b/.test(s)){
  const placeQuery=locatedCustomer[2].trim().replace(/^(?:v\s+ulici|ulice|ulici|ul\.)\s+/iu,'');
  if(placeQuery)return ret('customers.search',{query:locatedCustomer[1].trim(),placeQuery,compoundRead:true});
 }
 const ambiguousCustomer=input.match(/^(?:(?:hled[aá]m|vyhledej|najdi|zobraz|uka[žz]|otev[řr]i)(?:\s+mi)?\s+)(?:(?:v|ve)\s+(?:adres[aá][řr]i|z[aá]kazn[ií]c[ií]ch|kontaktech)\s+)?(?:kartu |profil |kontakt(?: na)? |z[aá]znam |z[aá]kazn[ií]k[ay]\s+)*(?:p[řr][ií]jmen[ií]m?\s+)?([\p{L}\p{M}'-]{2,70})(?:\s*[,;]\s*|\s+a\s+)(?:k[řr]estn[ií] |cel[eé] )?(?:jm[eé]no.+(?:nev[ií]m|nevybav\w*|netu[šs][ií]m)|nev[ií]m kter[eé]ho(?: m[aá]me)?|nev[ií]m(?:,?\s+jestli.+)?|nezn[aá]m(?:.+)?|v[ií]c nev[ií]m|nic dal[šs][ií]ho.+)$/iu);
 if(ambiguousCustomer)return ret('customers.contact',{query:ambiguousCustomer[1],compoundRead:true});
 const surface=String(raw||'').trim();
 const surname=surface.match(/\b(?:s\s+|pod\s+|podle\s+)?p[řr][ií]jmen[ií]m?\s+([\p{Lu}][\p{L}\p{M}'-]{2,70})(?=\s|[,.;!?]|$)/u);
 if(surname&&/\b(?:adresar\w*|zakazn\w*|kontakt\w*|kartu|profil)\b/.test(s))return ret('customers.contact',{query:surname[1],compoundRead:true});

 // Constrain the candidate to actual name tokens, not the surrounding prose.
 const identified=input.match(/^(?:hled[aá]m\s+(?:v|ve)\s+(?:z[aá]kazn[ií]c[ií]ch|adres[aá][řr]i)|(?:najdi|vyhledej)(?:\s+mi)?)\s+([\p{L}\p{M}'-]{2,45})\s*(?:,\s*(?:kter[ýy]\s+)?se jmenuje\s+|\s+)([\p{L}\p{M}'-]{2,45})(?:\s*,\s*(?:pros[ií]m\s+)?ne\s+[\p{L}\p{M}'-]{2,45})?$/iu);
 if(identified&&/^[\p{Lu}]/u.test(identified[1])&&/^[\p{Lu}]/u.test(identified[2]))return ret('customers.search',{query:identified[2]+' '+identified[1]});
 const introduced=input.replace(/\s+z\s+(?:datab[aá]ze|evidence|kontakt[uů]|adres[aá][řr]e)$/iu,'').match(/^(?:uka[žz]|zobraz|najdi|vyhledej|zkus.+vyhledat|m[aá][šs].+n[eě]koho)(?=[\s,.:;]|$)[\s\S]{0,75}\b(?:jm[eé]nem|s(?:e)? jm[eé]nem|(?:kte[řr][ií]\s+)?se jmenuj[ií])\s+([\p{L}\p{M}' -]{2,80})$/iu);
 if(introduced&&introduced[1].trim().split(/\s+/).length<=3)return ret('customers.search',{query:introduced[1].trim(),compoundRead:true});
 const seek=input.match(/^(?:kde m[aá]m z[aá]znam z[aá]kazn[ií]ka|chci rozkliknout z[aá]kazn[ií]ka)\s+([\p{L}\p{M}' -]{2,80}?)\s+z\s+([^,]{2,80})(?:\s*,\s*jmenuje se\s+([\p{L}\p{M}' -]{2,80}))?$/iu);
 if(seek)return ret('customers.search',{query:(seek[3]||seek[1]).trim(),placeQuery:seek[2].trim()});
 const cardReference=input.match(/^(?:najdi|vyhledej|otev[řr]i|uka[žz]|zobraz|dohledej|pod[ií]vej se)(?:\s+mi)?\s+(?:kartu|profil|z[aá]znam|kontakt|do kontakt[uů])\s+(?:(?:v|ve)\s+(?:adres[aá][řr]i|seznamu)(?:\s+z[aá]kazn[ií]k[uů])?\s+)?(?:pro|na)\s+(?:(?:pana?|pan[ií])\s+)?([\p{L}\p{M}' -]{2,80}?)(?:,\s*(?:nev[ií]m|jm[eé]no|k[řr]estn[ií]|\s*ulic[ií]).+)?$/iu);
 if(cardReference&&cardReference[1].trim().split(/\s+/).length<=3)return ret('customers.search',{query:cardReference[1].trim(),compoundRead:true});
 const customerSearch=mCustomer(input);
 if(customerSearch){
  const [query,placeQuery]=customerSearch;
  return ret('customers.search',{query,...(placeQuery?{placeQuery}:{})});
 }
 function mCustomer(value){
  value=value.replace(/\s+(?:podle samotn[eé]ho p[řr][ií]jmen[ií]|z datab[aá]ze)$/iu,'').replace(/^(?:v|ve)\s+(?:adres[aá][řr]i|seznamu(?:\s+z[aá]kazn[ií]k[uů])?|kontaktech|z[aá]kazn[ií]c[ií]ch)\s+/iu,'').replace(/^(?:chci zobrazit|pot[řr]ebuj(?:u|i) vyhledat)\s+/iu,'zobraz ').replace(/\s+(?:na adrese|z adresy)\s+/iu,' z ');
  const found=value.match(/^(?:otev[řr]i|uka[žz]|zobraz|najdi|vyhledej|p[řr]epni m[eě] na|dosta[ňn] m[eě] na|dohledej|na[čc]ti)(?:\s+mi)?\s+(?:(?:v|ve)\s+(?:adres[aá][řr]i|seznamu(?:\s+z[aá]kazn[ií]k[uů])?|kontaktech|z[aá]kazn[ií]c[ií]ch)\s+)?(?:kartu|profil|detail|z[aá]znam|kontakt|z[aá]kazn[ií]k[ay]|z[aá]kaznickou kartu|z[aá]kaznick[yý] profil)\s+(?:z[aá]kazn[ií]ka\s+)?(?:(?:podle|se)\s+(?:p[řr][ií]jmen[ií]m?|jm[eé]na)\s+|jm[eé]nem\s+)?([ \p{L}\p{M}'-]{2,100}?)(?:\s+(?:z|na)\s+([\p{L}\p{M}][^,]{1,60}?)(?:\s+ulice)?)?(?:\s*,?\s+(?:v adres[aá][řr]i|v evidenci|v z[aá]kazn[ií]c[ií]ch|k[řr]estn[ií].+nev[ií]m|v[ií]c nev[ií]m|cel[eé] jm[eé]no.+nev[ií]m|nezn[aá]m k[řr]estn[ií] jm[eé]no))?$/iu);
  if(!found)return null;
  const name=found[1].trim();
  if(name.split(/\s+/).length>4||/\b(ne|nebo|a|nesedi|jeho)\b/.test(foldCzech(name)))return null;
  return [name,found[2]?.trim()];
 }
 const openPhone=input.match(/^(?:(?:vyhledej|najdi|dohledej|zjisti)\s+(?:mi\s+)?(?:(?:z|v)\s+(?:kart[yě]|adres[aá][řr]i)\s+)?)?(?:jak[éeýy]\s+(?:m[aá]|je|evidujeme)\s+)?(?:telefonn[ií]\s+[čc][ií]slo|telefon|[čc][ií]slo|telefonn[ií]\s+kontakt)\s+(?:(?:na|pro|u)\s+)?(?:(?:pana?|pan[ií]|z[aá]kazn[ií]ka)\s+)?([\p{L}\p{M}' -]{2,80})$/iu);
 if(openPhone&&openPhone[1].trim().split(/\s+/).length<=3)return ret('customers.contact',{query:openPhone[1].trim()});
 const specificPhone=input.match(/^(?:na (?:jak[eé]m|kter[eé]m) (?:telefonn[ií]m )?[čc][ií]sle (?:je k zasti[žz]en[ií]|je dostupn[ýá]|zastihnu)|jak se telefonicky spoj[ií]m s|jak se dovol[aá]m|jak[eé] telefonn[ií] spojen[ií] m[aá]|p[řr]e[čc]ti mi [čc][ií]slo z kontaktu z[aá]kazn[ií]ka|z karty|dej mi na|dej mi pros[ií]m na|vyhled[aá][šs] ze z[aá]kazn[ií]k[uů] telefonn[ií] kontakt|najdi telefonn[ií] kontakt na|vyhledej telefonn[ií] [čc][ií]slo|jak[ýy] telefon evidujeme u z[aá]kazn[ií]ka|kde najdu telefon)\s+(?:pan(?:a|u)?\s+|pan[ií]\s+)?([\p{L}\p{M}' -]{2,90}?)(?:\s+vyt[aá]hni kontaktn[ií] [čc][ií]slo|\s+[čc][ií]slo do mobilu|\s+v evidenci)?$/iu);
 if(specificPhone&&specificPhone[1].trim().split(/\s+/).length<=3)return ret('customers.contact',{query:specificPhone[1].trim()});
 if(context?.jobId&&/\b(?:dals\w*|nejbliz\w*|prist\w*|nasled\w*|po tehle|po teto|po soucasn\w*|po aktualn\w*|po prave otevren\w*|po otevren\w*|po te soucasn\w*)\b/.test(s)&&/\b(?:zakaz(?:[kc]\w*|ek)|navstev\w*|vyjezd\w*|praci)\b/.test(s)&&/^(?:jak\w*|kter\w*|kam|co|u koho|pros[ií]m|mam|az)\b/.test(s)&&!/\b(?:planovat|naplanov\w* na|pristi tyden|vsechny|mimo|koleg\w*|zakaznik\w*|servisni protokol)\b/.test(s))return ret('jobs.next',{currentJobId:context.jobId,compoundRead:true});

 if(/\b(?:ktere|ktery|jake|co|seznam|vypis\w*|zobraz|dohledej|najdi|chci|ukaz|nacti|kde|existuje|vyhledej)\b/.test(s)&&/\b(?:zakaz(?:[kc]\w*|ek)|prac\w*)\b/.test(s)){
  if(/\b(?:nedokonc\w*|nedodel\w*|nedotahl\w*|nehotov\w*)\b/.test(s)&&!/\b(?:bez terminu|nenaplanovan\w*)\b/.test(s))return ret('jobs.incomplete');
  if(/\b(?:termin\w*|dat\w*|(?:ne)?naplanovan\w*|dne realizace)\b/.test(s)&&/\b(?:cek\w*|chybi|nemaji|nejsou|nenaplanovan\w*|nevyplnen\w*|prazdn\w*|bez)\b/.test(s))return ret('jobs.unplanned',{type:''});
 }
 const explicitDay=input.match(/\b\d{1,2}\.(?:\s*\d{1,2}\.(?:\s*\d{4})?|\s+(?:ledna|února|března|dubna|května|června|července|srpna|září|října|listopadu|prosince)(?:\s+20\d{2})?)/iu);
 const askedDate=explicitDay?assistantCsDated(explicitDay[0],today):'';
 const tomorrowDate=new Date(Date.parse(today+'T12:00Z')+86400000).toISOString().slice(0,10);
 const relativeDay=assistantCsDay(s)||(/\b(?:pristiho pondel\w*|nasledujici tyden|dalsiho tydne|nadchazejici tyden)\b/.test(s)?'nextWeek':null)||(askedDate===today?'today':askedDate===tomorrowDate||/\b(?:dalsi den|nasledujici den|den po dnesku|den nasledujici po dnesku|od zitrka)\b/.test(s)?'tomorrow':null);
 if(relativeDay&&/^(?:jak\w*|ktere|kterou|na ktere|na kterych|co|kam|kde|pripomen|pripomenout|chci rozpis|napis mi|vypis\w*|ukaz|zobraz|vytahni|precti|prehraj|procti|mrkni|dnes\w*|zitra|zejtra|pristi tyden|na zitrek|pro pristi tyden|seznam|muzes mi pripomenout|plan zitrka)\b/.test(s)&&/\b(?:zakaz(?:[kc]\w*|ek)|servisni zasah\w*|navstev\w*|vyjizd\w*|vyjezd\w*|plan\w*|program\w*|rozpis\w*|rozvrh\w*|kalendar\w*|jezdi|jede)\b/.test(s)&&!/\b(?:zden\w*|pav\w*|koleg\w*|jmeno|cislo|telefon|adres\w*|pristi navstev\w*|po tehle|kam mam|kdo|hodin\w*|cekaji na termin|kolik|sklad\w*|nebo)\b/.test(s)&&!/\b(?:ma|mel)\b/.test(s.replace(/\bse (?:dneska? |dnes |zitra )?ma\b/g,'')))return ret('jobs.'+relativeDay,{compoundRead:true});

 if(/\b(?:dnes\w*|dnesek)\b/.test(s)&&/\b(?:dochaz[kc]\w*|odpracovan\w*|smen\w*)\b/.test(s)&&/\b(?:kolik|soucet|secti|souhrn|hodin\w*|minut\w*|delk\w*|dob\w*|celkov\w*|odpracovan\w*|jak dlouho)\b/.test(s)&&/\b(?:mam|moj\w*|sv[eo]\w*|me|mi|mem|muj|vlastni|sebe)\b/.test(s)&&!/\b(?:clen\w*|tym\w*|vsichni|vsechny|pracovnik\w*|vcera|mesic\w*)\b/.test(s))return ret('attendance.hours',{period:'today',compoundRead:true});
 if(/^(?:ukaz|zobraz|vypis)(?: mi)? (?:vsechny |vsecky )?zakazky (?:ktere jsou |co jsou )?(?:na )?(?:dnes|dneska|dnesek|zitra|zejtra|zitrek)$/.test(s)){
  const day=assistantCsDay(s);if(day)return ret('jobs.'+day);
 }
 if(context?.customerId&&/^(?:ted )?(?:mi )?(?:(?:k nemu|k ni|u nej|u ni) (?:mi )?(?:ukaz|najdi|zobraz)|(?:ukaz|zobraz|najdi) (?:mi )?(?:k nemu|k ni|u nej|u ni)) (?:zaznamy o navstevach|servisni historii|historii zakazek|provedene prace|predchozi navstevy)$/.test(s))return ret('customers.history',{current:true});
 let m;
 const monthKeys=[['leden','ledn'],['unor'],['brezen','brezn'],['duben','dubn'],['kveten','kvetn'],['cervenec','cervenc'],['cerven','cervn'],['srpen','srpn'],['zari'],['rijen','rijn'],['listopad'],['prosinec','prosinc']];
 const monthValues=[1,2,3,4,5,7,6,8,9,10,11,12];
 function workMonth(phrase,year){
  const n=monthKeys.findIndex(roots=>roots.some(root=>phrase.startsWith(root)));
  if(n<0)return '';
  const fallback=assistantLanguageMonth(phrase,today),y=year||(s.includes(' letos ')?today.slice(0,4):fallback.slice(0,4));
  return y+'-'+String(monthValues[n]).padStart(2,'0');
 }
 if((m=s.match(/^(?:kolik (?:casu |hodin )?(?:podle dochazky )?odpracoval[ai]?|vytahni (?:mi )?(?:soucet )?odpracovanych hodin) (.+?) (?:letos )?(?:v|ve|za) ([a-z]+)(?: (20\d{2}))?$/))){
  const month=workMonth(m[2],m[3]);if(month)return ret('attendance.hours',{person:tail(m),month,period:'month'});
 }
 if((m=s.match(/^(?:ukaz|vypis|zobraz)(?: mi)?(?: prosim)? ([a-z]+) dochazku (?:kolegy|kolegyne|pracovnika|pracovnice) (.+)$/))){
  const month=workMonth(m[1],null);if(month)return ret('attendance.hours',{person:assistantCsOriginalSpan(input,m[2]),month,period:'month'});
 }

 const day=assistantCsDay(s),prior=assistantCzechReadFocus(context?.readFocus&&{intent:context.readFocus.intent,params:{query:context.readFocus.query}}||{});
 if(!context?.pendingId&&!context?.draftId&&prior){
  if(assistantCsPlanReads.has(prior.intent)&&day&&/^(?:a )?(?:co )?(?:na )?(?:dnes(?:ka|ek)?|zitra|zejtra|zitrek|pristi tyden|tento tyden)$/.test(s))return ret('jobs.'+day);
  if(prior.intent==='materials.price'&&(m=s.match(/^(?:a )?(?:z (?:noveho |starsiho )?katalogu|rocnik|katalog|za rok|rok)(?: rocnik)? (20\d{2})$/)))return ret('materials.price',{catalog:true,query:prior.query.replace(/\s+katalog\s+20\d{2}$/i,'')+' katalog '+m[1]});
  if(assistantCsMaterialReads.has(prior.intent)&&/^(?:a )?(?:(?:je|mame|mate) (?:to|ho|ji|tenhle material|tuhle polozku) (?:na sklade|skladem|ve skladu)|kolik (?:toho|ho|ji) (?:mame|je|zbyva) (?:na sklade|skladem|ve skladu)|co sklad)$/.test(s))return ret('materials.stock',{query:prior.query});
  if(assistantCsMaterialReads.has(prior.intent)&&/^(?:a )?(?:kolik (?:to|on|ona|ten material) stoji|kolik (?:za to|za nej|za ni)|(?:jaka je )?(?:jeho|jeji) (?:prodejni )?cena|co (?:jeho |jeji )?cena|kolik za ten kus|jakou cenu ma tahle polozka)$/.test(s))return ret('materials.price',{catalog:true,query:prior.query});
 }


 if(context?.jobId&&/^(?:otevri|ukaz|zobraz|najdi)\b/.test(s)&&/\b(?:tras\w*|cest\w*|map\w*|adres\w*)\b/.test(s)&&/\b(?:prave vybran\w*|aktualn\w*|otevren\w*|teto|tehle) zakaz[kc]\w*\b/.test(s))return ret('navigation.address',{currentJobId:context.jobId});
 if(context?.jobId&&/^(?:co|jaky|jake|kolik|ukaz|zobraz)\b/.test(s)&&/\bmaterial\w*\b/.test(s)&&/\b(?:prave vybran\w*|aktualn\w*|otevren\w*|teto|tehle) zakaz[kc]\w*\b/.test(s)&&!/\b(?:cena|stoji|potrebuj\w*)\b/.test(s))return ret('jobs.materials',{current:true,query:''});
 if(/^(?:co|jake|ktere|ktery|ukaz|vypis|najdi)\b/.test(s)&&/\b(?:bez terminu|cekaji na termin|nejsou v rozpisu|nejsou v kalendari|neplanovan\w*|nezaradil\w*|nenaplanoval\w*|nemaji termin)\b/.test(s)){
  if(/\bservis\w*\b/.test(s))return ret('jobs.unplanned',{type:'service'});
  if(/\bzakazk\w*\b/.test(s))return ret('jobs.unplanned',{type:''});
 }
 if((m=s.match(/^(?:ma|mel by mit) (.+?) (?:dnes(?:ka)?|zitra|zejtra) (?:nejak\w* )?(?:vyjezd\w*|zakazk\w*|navstev\w*)$/))&&['today','tomorrow'].includes(day))return ret('jobs.personDay',{when:day,person:tail(m)});
 if((m=s.match(/^(?:dohledej|najdi|vyhledej|ukaz) (?:mi )?(?:prosim )?zakaznik[a-z]* podle (?:telefonniho )?(?:cisla|telefonu) (.+)$/))&&/^(?:\+420\s*)?(?:\d[\s-]*){9}$/.test(tail(m)))return ret('customers.search',{query:tail(m).replace(/[\s-]/g,'')});
 if(/^(?:co|jake|ktere)\b/.test(s)&&/\b(?:mi|moj\w*|sve)\b/.test(s)&&/\b(?:visi|zbyva|chybi|zbylo)\b/.test(s)&&/\b(?:vyridit|k vyrizeni|dodelat|uzavrit|doplnit)\b/.test(s))return ret('obligations.list',{mode:'personal'});
 if((m=s.match(/^(?:(?:spocitej|odhadni) (?:mi )?cenu(?: materialu)?|na kolik (?:dohromady )?vyjdou|kolik dohromady stoji) (.+)$/))){
  const payload=tail(m);
  if(/\b(?:nula|0) (?:kusu?|ks|metru|m)\b/.test(assistantLanguageFold(payload)))return ret('assistant.clarify',{reply:'Zadejte kladné množství každé položky. Nic jsem nezapsal.'});
  const quantities=payload.split(/\s+a\s+|\s*;\s*/iu).map(parseMaterialChunk);
  if(quantities.length&&quantities.every(Boolean))return ret('materials.quote',{lines:quantities});
 }
 if((m=s.match(/^(?:zjistis mi cenu|zjisti (?:mi )?cenu|ukaz (?:mi )?cenu|jakou mate v ceniku jednotkovou cenu|jaka je jednotkova cena) (?:zbozi |materialu? |polozky )?(?:s kodem )?(.+)$/))&&!/\bzakazk\w*\b/.test(m[1]))return ret('materials.price',{catalog:true,query:tail(m).replace(/^(?:metru|kusu)\s+/iu,'').replace(/\s+o pr[uů]m[eě]ru\s+/iu,' ').replace(/\s+podle cen[ií]ku$/iu,'')});
 if((m=s.match(/^(?:mame (?:nekde )?zasob\w*|(?:ukaz|zobraz) zustatek) (.+?)(?: ve skladu vozidla)?(?: kolik (?:ho|ji|toho) je v evidenci)?$/))){
  const source=tail(m).replace(/\s+o pr[uů]m[eě]ru\s+/iu,' ').replace(/^(hadic)[ey]\b/iu,'hadice');
  return ret('materials.stock',{query:source,compoundRead:/\bkolik (?:ho|ji|toho) je v evidenci$/.test(s)});
 }

 if((m=s.match(/^(?:na kolik (?:me |nas |te )?vyjde|na kolik (?:presne )?vychazi|kolik si uctujeme za|kolik korun (?:stoji|chceme za)|jakou cenu ma(?: v katalogu)?|jaka je prodejka(?: u)?|za kolik (?:je|nabizime|ho davame|to poustime|poustime|jde do prodeje)|kolik za|jaka je (?:prodejni )?cena(?: za)?) (.+)$/))&&!/\b(?:zakazk\w*|ukon\w*|prace|faktur\w*|servis)\b/.test(m[1]))return ret('materials.price',{catalog:true,query:tail(m).replace(/\s+za (?:jeden )?(?:kus|metr)$/iu,'')});
 if(context?.customerId&&/^(?:zobraz|ukaz|najdi|vypis)(?: mi)? (?:historii praci|historii zakazek|servisni historii|prehled navstev) (?:u|tohoto|tehle|toho) (?:tohoto |toho |tehle )?zakaznik[a-z]*$/.test(s))return ret('customers.history',{current:true});
 if((m=s.match(/^(?:najdi|vyhledej|dohledej)(?: mi)? v adresari (.+?) (?:zapsan[a-z]*|veden[a-z]*|bydlic[i]?) (?:na|v|ve) (.+)$/)))return ret('customers.search',{query:tail(m),placeQuery:assistantCsOriginalSpan(input,m[2])});
 if((m=s.match(/^(?:zobraz|ukaz|najdi)(?: mi)? (?:telefonni cislo|telefon|cislo) (.+?)(?: z karty zakaznika| z adresare| z kontaktu)?$/)))return ret('customers.contact',{query:tail(m).replace(/^na\s+/iu,'').replace(/^(?:pana|pan[ií])\s+/iu,'')});
 if((m=s.match(/^(?:kolik|jake mnozstvi) (.+?) (?:mam|mame|je) (?:skladem|na sklade|ve skladu) v (?:mem|mojem|nasem) (?:aute|vozidle)$/)))return ret('materials.stock',{query:tail(m)});
 if(/^(?:vypis|seznam|ukaz|zobraz)(?: mi)? zakazky (?:vedene|oznacene|evidovane) jako nedokoncene\b/.test(s))return ret('jobs.incomplete');
 if((m=s.match(/^(?:potrebuji?|potrebuju|chci)(?: dohledat| najit| vyhledat) (?:dil|polozku|material) (.+?) (?:v materialu|v katalogu)(?: jde mi o .+)?$/)))return ret('materials.search',{query:tail(m)});
 if((m=s.match(/^(?:vyhledej|najdi|dohledej|zobraz)(?: mi)? (?:v katalogu )?(?:polozku|material|zbozi) (?:s |podle )?(?:oznacenim|oznaceni|kodem|kodu) (.+)$/)))return ret('materials.search',{query:tail(m)});
 if((m=s.match(/^(?:jak(?:y|e) (?:mame|je) (?:skladovy )?stav|jaka je zasoba) (.+?) (?:na skladech|na skladu|ve skladech|ve skladu|na sklade)$/)))return ret('materials.stock',{query:tail(m).replace(/^hadic[ey]\b/iu,'hadice')});
 if(/^(?:ukaz|zobraz|vypis|prehled|jake|ktere|co)\b/.test(s)&&/\b(?:povinnost\w*|ukol\w*)\b/.test(s)&&/\b(?:firemni\w*|za celou firmu|v cele firme|ne jen moje|za vsechny pracovniky|vcetne ostatnich pracovniku)\b/.test(s))return ret('obligations.list',{mode:'company'});
 if((m=s.match(/^(?:vyhledej|najdi|dohledej)(?: mi)? zakazku (.+?)(?: podle nazvu)?$/)))return ret('jobs.search',{query:tail(m)});
 if((m=s.match(/^(?:zjisti|over|zkontroluj)(?: prosim)? (?:jestli|zda) je (?:nachystan\w*|pripraven\w*) material (?:k|u|na) zakazc[ei] (.+)$/)))return ret('materials.readiness',{query:tail(m)});
 if(context?.jobId&&/^(?:vycisli|spocitej|zobraz|ukaz|zjisti)(?: mi)? cenu materialu (?:z|v|ve) (?:aktualniho|otevreneho|tohoto|aktualnim|otevrenem|tomto)(?: (?:pracovniho|pracovnim|interniho|internim))? vykaz[ue]$/.test(s))return ret('materials.price',{current:true});
 if((m=s.match(/^(?:mame|mate|mame jeste|mate jeste|kolik (?:mame|mate|je)|ukaz|zobraz|over|zjisti)(?: mi)?(?: prosim)? (?:na sklade|skladem|ve skladu|zasobu|skladovy stav|stav skladu) (.+)$/)))return ret('materials.stock',{query:tail(m)});
 if((m=s.match(/^(?:zkontroluj|over|zjisti)(?: mi)? (?:zda|jestli) (?:je|mame) (.+?) (?:na sklade|skladem|ve skladu)$/)))return ret('materials.stock',{query:tail(m)});
 if((m=s.match(/^(?:skladovy stav|stav skladu) (.+)$/)))return ret('materials.stock',{query:tail(m)});
 if((m=s.match(/^(?:povez mi )?(?:je|mame|ukaz(?: material)?|ukaz material|kolik mi zbylo|kolik nam zbylo) (.+?) (?:na sklade|skladem|ve skladu)$/)))return ret('materials.stock',{query:tail(m)});
 if((m=s.match(/^(?:ukaz mi|najdi mi|vyhledej mi|kde najdu) (?:v katalogu )?(?:material(?: s kodem)?|polozku(?: s kodem)?|kod materialu) (.+)$/)))return ret('materials.search',{query:tail(m)});
 if((m=s.match(/^(?:jake (?:je|ma) (?:telefonni )?cislo na|dej mi kontakt na|potrebuju kontakt na|potrebuji telefon na|mas kontakt na|jak se spojim s|najdi (?:mi )?telefon na|cislo na|na jake cislo se dovolam|jaky (?:mame|je) telefon na) (.+)$/)))return ret('customers.contact',{query:tail(m).replace(/^(?:pan[aeíi]|z[aá]kazn[ií]ka?)\s+/iu,'')});
 if((m=s.match(/^(?:(?:ukaz mi|zobraz mi|procti|ukaz|zobraz) (?:historii praci|prehled navstev|historii zakazek|servisni historii)|co jsme uz delali|na cem jsme pracovali|jake servisy jsme delali|ktere prace jsme udelali|co mame v historii|jak(?:y|e) zasahy (?:jsou|mame) zaznamenan(?:e|y)) u (.+)$/)))return ret('customers.history',{query:tail(m)});
 if(day&&['today','tomorrow'].includes(day)){
  if((m=s.match(/^(?:co|jake zakazky|jake vyjezdy|jake navstevy) ma (?:dnes(?:ka)?|zitra|zejtra) (.+?)(?: na starosti)?$/)))return ret('jobs.personDay',{when:day,person:tail(m)});
  if(/^(?:co (?:nas|me) (?:dnes(?:ka)?|zitra|zejtra) ceka|na cem (?:dnes(?:ka)?|zitra|zejtra) budeme delat)$/.test(s))return ret('jobs.'+day);
 }
 if(day==='nextWeek'&&(/^(?:vypis|ukaz|zobraz)(?: mi)? (?:praci|zakazky|navstevy|vyjezdy) (?:naplanovanou |naplanovane )?(?:az )?na (?:pristi|dalsi) tyden$/.test(s)))return ret('jobs.nextWeek');
 if(day==='nextWeek'&&/^(?:co|kde|kam|jak|jake|ktere)\b/.test(s)&&/\b(?:mame|mame |nas|pojedeme|budeme pracovat|vyrazime|se jede|mame volno|co je v rozvrhu|co je v rozpisu)\b/.test(s)&&!/\b(?:sklad|kolik|pocasi|dodav|pro pana|pro pani|povinn\w*)\b/.test(s))return ret('jobs.nextWeek');
 if(day&&keys.some(w=>assistantCsTopic(w,'plan'))&&!keys.some(w=>assistantCsTopic(w,'time'))){
  // An explicit plan question with a team pronoun or no named recipient.
  // Never quietly discard a person, address or an alternative term.
  if(/^(?:jake[ya]? |jaky |ktere |co |jak |ukaz|zobraz|vypis|mrkni|chci videt|chci vedet)/.test(s)
    &&!/\b(?:pro (?!nas\b|me\b)|kancelar\w*|pocasi|kolik|u koho|faktur\w*|hodin\w*|koho|do kdy)\b/.test(s)
    &&(/\b(?:nas|naseho|nasem|me|mi|nam|mame|mam|se jed(e|eme)|planuje se)\b/.test(s)
      ||/^(?:ukaz|zobraz|mrkni)(?: mi| na| mi na)? (?:zakazk\w*|vyjezd\w*|rozvrh\w*|rozpis\w*|program\w*|harmonogram\w*|kalendar\w*|plan\w*) (?:na )?(?:dnes(?:ka)?|zitra|zejtra|pristi tyden|tento tyden)$/.test(s)
      ||/^co je (?:dnes(?:ka)? |zitra |zejtra )?na (?:dnesnim |zitrejsim )?(?:rozpis\w*|kalendar\w*|rozvrh\w*|program\w*|plan\w*)(?: (?:vyjezd\w*|zakazk\w*)| na (?:dnes|zitra))?$/.test(s)
      ||/^(?:jak vypada|jak je na tom|co je na) (?:dnesni |zitrejsi |zejtrejsi )?(?:rozpis\w*|kalendar\w*|rozvrh\w*|program\w*|plan\w*)(?: na)?(?: dnes| zitra| pristi tyden| tento tyden)?$/.test(s)))return ret('jobs.'+day);
 }
 if(/^(?:co|kde|jake|ukaz|zobraz|precti|prover)\b/.test(s)&&/\b(?:nesrovnalost\w*|chyby|chybne zaznamy)\b/.test(s)&&/\b(?:dochaz\w*|evidenc\w* pracovni doby)\b/.test(s))return ret('attendance.check');
 if(/^(?:kdo|kolik lidi|kter[iy] kolegove)\b/.test(s)&&/\b(?:ma aktivni smenu|je ted na smene|uz je v praci|je prihlaseny v praci)\b/.test(s))return ret('attendance.active');
 if(/^(?:kolik|mame|je|jsou|ukaz)\b/.test(s)&&/\b(?:nove|nevyresene|otevrene|cekajici)\b/.test(s)&&/\bpoptavk\w*\b/.test(s))return ret(s.startsWith('kolik')?'inquiries.count':'inquiries.open');
 return null;
}

function assistantLanguageRead(raw,today,context,parsed){
  const flexible=assistantCzechFlexibleRead(raw,today,context);if(flexible){
   if(['inquiries.open','inquiries.count'].includes(flexible.intent)&&['inquiries.open','inquiries.count'].includes(parsed?.intent))return {...flexible,params:{...parsed.params,...flexible.params}};
   return flexible;
  }
  const input=assistantCsInput(raw),s=assistantLanguageFold(input),ret=(id,params={})=>assistantLanguageCommand(id,params,raw);
  // Do not reinterpret mixed/negated/hypothetical commands as a read or write.
  if(!s||s.length>500||/\b(?:nechci|nepridavej|nevytvarej|smaz|vymaz|zrus|odstran|pokud|kdyby|kdyz|a pak|potom pridej|a pridej|a vytvor|a zaloz|odesli|zavolej)\b/.test(s))return null;
  let match;
  const clean=x=>assistantCsOriginalSpan(input,x)||String(x||'').trim();
  const day=assistantCsDay(s);
  const date=day==='tomorrow'||day==='today'?day:null;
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
  if((match=s.match(/^(?:za kolik (?:prodavame|prodavate|prodavam)|kolik stoji|cena materialu|cena) (.+)$/))&&!/\bzakaz[kc]\w*\b/.test(match[1]))return ret('materials.price',{catalog:true,query:clean(match[1].replace(/^(?:jeden|jedna|jedno|ten|ta|to) /,''))});
  if((match=s.match(/^(?:kolik (?:nam |mi )?(?:zbylo|zbyva|mame|mam)|mame jeste) (.+?) (?:ve skladu|na sklade|skladem)$/)))return ret('materials.stock',{query:clean(match[1].replace(/^nejakou /,''))});
  if((match=s.match(/^(?:potrebuji|potrebuju|chci)?\s*(?:najit|najdi|vyhledej) (?:material |polozku )?(.+)$/))&&(/\b(?:material|polozk\w*|hadic\w*|trub\w*|potrub\w*|ventil\w*|postrik\w*|spojk\w*|mm|rain bird|hunter)\b/.test(s)))return ret('materials.search',{query:clean(match[1])});
  if((match=s.match(/^(?:jak se dovolam|jak zavolat|mas (?:u nas )?kontakt na) (.+)$/)))return ret('customers.contact',{query:clean(match[1]).replace(/^(?:pana|paní|pani)\s+/iu,'')});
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

const ASSISTANT_CS_CLOCK_WORDS=[
 'nula nuly','jedna jedne','dve dvou','tri trech','ctyri ctyrech','pet peti','sest sesti','sedm sedmi','osm osmi','devet deviti','deset deseti','jedenact jedenacti','dvanact dvanacti','trinact trinacti','ctrnact ctrnacti','patnact patnacti','sestnact sestnacti','sedmnact sedmnacti','osmnact osmnacti','devatenact devatenacti','dvacet dvaceti','dvacet jedna dvaceti jedne','dvacet dve dvaceti dvou','dvacet tri dvaceti trech'
];
function assistantCsHourWord(value){
 const folded=foldCzech(value);
 const long={'dvacet jedna':21,'dvaceti jedne':21,'dvacet dve':22,'dvaceti dvou':22,'dvacet tri':23,'dvaceti trech':23};
 if(Object.hasOwn(long,folded))return String(long[folded]);
 const hour=ASSISTANT_CS_CLOCK_WORDS.slice(0,21).findIndex(forms=>forms.split(' ').includes(folded));return hour<0?null:String(hour);
}
function assistantCsClockPhrase(value,qualifier=''){
 const spoken=foldCzech(value),period=foldCzech(qualifier);
 const ordinals=['prvni','druhe','treti','ctvrte','pate','seste','sedme','osme','devate','desate','jedenacte','dvanacte'];
 let hour=null,minute=0;
 const half=spoken.match(/^pul (.+)$/),quarter=spoken.match(/^(ctvrt|tri ctvrte) na (.+)$/);
 if(half||quarter){
  const wanted=(half||quarter)[half?1:2];
  const ordinal=ordinals.indexOf(wanted);
  const target=ordinal>=0?ordinal+1:assistantCsHourWord(wanted);
  if(target==null||Number(target)<1||Number(target)>23)return null;
  hour=Number(target)-1;minute=half?30:quarter[1]==='ctvrt'?15:45;
 }else if(/^\d{1,2}(?::\d{2})?$/.test(value)){
  const [h,m='0']=value.split(':');hour=Number(h);minute=Number(m);
 }else {
  const spokenHour=assistantCsHourWord(value);if(spokenHour==null)return null;hour=Number(spokenHour);
 }
 if(['odpoledne','vecer'].includes(period)&&hour>=1&&hour<12)hour+=12;
 if(period==='rano'&&hour>11)return null;
 return hour>=0&&hour<=23&&minute>=0&&minute<60?assistantClock(String(hour),String(minute)):null;
}
export function assistantCsSpokenTimeSuffix(input){
 const range=input.match(/(?:^|\s)od\s+([\p{L}\p{M}0-9: ]+?)\s+do\s+([\p{L}\p{M}0-9: ]+?)(?:\s+(r[aá]no|odpoledne|ve[čc]er|hodin|hod|h))?$/iu);
 const allows=[...input.matchAll(/(?:^|\s)(konec v|skonci v|skončí v|v|ve|od|do)(?=\s)/giu)].reverse();
 if(range&&(!/^\d{1,2}(?::\d{2})?$/.test(range[1])||!/^\d{1,2}(?::\d{2})?$/.test(range[2])||/^(?:odpoledne|ve[čc]er)$/iu.test(range[3]||''))){
  const first=assistantCsClockPhrase(range[1],range[3]),last=assistantCsClockPhrase(range[2],range[3]);
  if(first!=null&&last!=null)return input.slice(0,range.index)+(range.index?' ':'')+'od '+first+' do '+last;
 }
 for(const location of allows){
  const suffix=input.slice(location.index).trim().match(/^(konec v|skonci v|skončí v|v|ve|od|do)\s+([\p{L}\p{M}0-9: ]+?)(?:\s+(r[aá]no|odpoledne|ve[čc]er|hodin|hod|h))?$/iu);
  if(!suffix||(/^\d{1,2}(?::\d{2})?$/.test(suffix[2])&&!/^(?:odpoledne|ve[čc]er)$/iu.test(suffix[3]||'')))continue;
  const clock=assistantCsClockPhrase(suffix[2],suffix[3]);
  if(clock!=null)return input.slice(0,location.index)+(location.index?' ':'')+(suffix[1].toLowerCase()==='ve'?'v':suffix[1])+' '+clock;
 }
 return input;
}
function assistantCsReportWrite(raw,context){
 if(!context?.jobId)return null;
 const input=assistantCsInput(raw);
 const normalized=input.replace(/^(?:p[řr]ipo[čc]ti|p[řr]ipi[šs])(?:\s+pros[ií]m)?\s+k\s+otev[řr]en[eé]\s+zak[aá]zce\s+/iu,'Přidej do výkazu ').replace(/^(?:(?:p[řr]idej|dopl[ňn]|zapi[šs])(?:\s+mi)?\s+do\s+(?:aktu[aá]ln[ií]|t[eé]|t[eé]to|t[eé]hle|otev[řr]en[eé])\s+zak[aá]zky|do\s+(?:aktu[aá]ln[ií]|t[eé]to|t[eé]hle|otev[řr]en[eé])\s+zak[aá]zky\s+(?:p[řr]idej|dopl[ňn]|zapi[šs]))\s+/iu,'Přidej do výkazu ').replace(/^do\s+(?:(?:rozpracovan[eé]ho|intern[ií]ho|pracovn[ií]ho)\s+)?v[yý]kazu(?:\s+(?:t[eé]to|t[eé]hle|aktu[aá]ln[ií])\s+zak[aá]zky)?\s+(?:p[řr]ipi[šs]|p[řr]ipo[čc]ti|p[řr]idej|dopl[ňn]|zapi[šs])\s+/iu,'Přidej do výkazu ');
 const match=normalized.match(/^(?:p[řr]idej|dopl[ňn]|zapi[šs])(?:\s+mi)?\s+(?:(?:do (?:intern[ií]ho |pracovn[ií]ho )?v[yý]kazu|do (?:tohoto|toho) v[yý]kazu)\s+(.+)|(.+?)\s+do (?:(?:intern[ií]ho|pracovn[ií]ho|toho) )?v[yý]kazu)(?:\s+(?:t[eé]to|aktu[aá]ln[ií]) zak[aá]zky)?$/iu);
 if(!match)return null;
 const payload=(match[1]||match[2]).trim().replace(/^je[šs]t[ěe]\s+/iu,'').replace(/\s+(polo[žz]ky|materi[aá]lu)\s+/iu,' ').replace(/\s+(?:t[eé]to|aktu[aá]ln[ií]) zak[aá]zky$/iu,'');
 if(/\b(?:potom|a pak|nebo|smaz|vymaz|odesli|nahrad|neprid\w*)\b/.test(assistantLanguageFold(payload)))return null;
 const parsed=payload.split(/\s+a\s+|\s*;\s*/iu).map(parseMaterialChunk);
 if(!parsed.length||!parsed.every(Boolean))return null;
 return assistantLanguageCommand('materials.add',{query:'',current:true,lines:parsed},raw);
}
function assistantClock(hour,minute='0'){return Number(hour)>=0&&Number(hour)<24&&Number(minute)>=0&&Number(minute)<60?String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'):'';}
export function assistantCreationFields(raw,today){
  const original=assistantCsSpokenTimeSuffix(String(raw||'').trim().replace(/[.!?]+$/,''));
  const folded=assistantLanguageFold(original);
  if(!original||original.length>500||/\b(nechci|nepridavej|nezadavej|nebo|pokud|kdyby|smaz|zrus|odesli|potom|a pak|neprirazuj)\b/.test(folded)||/\?$/.test(String(raw||'').trim()))return null;
  let rest=assistantCsSpokenTimeSuffix(original),fields={};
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
const assistantCsCalendarNamed=/(?:(?:p[řr][ií][šs]t[ií]\s+)?(?:pond[ěe]l[ií]|[úu]ter[yý]|st[řr]ed[ua]|[čc]tvrtek|p[aá]tek|sobot[au]|ned[ěe]l[ei])\s+)?(?:20\d{2}-\d{2}-\d{2}|\d{1,2}\.\s*\d{1,2}\.(?:\s*20\d{2})?|\d{1,2}\.?\s+(?:ledna|[úu]nora|b[řr]ezna|dubna|kv[ěe]tna|[čc]ervna|[čc]ervence|srpna|z[aá][řr][ií]|[řr][ií]jna|listopadu|prosince)(?:\s+20\d{2})?|z[ií]tra|zejtra|dnes(?:ka)?|poz[ií]t[řr][ií]|(?:p[řr][ií][šs]t[ií]\s+)?(?:pond[ěe]l[ií]|[úu]ter[yý]|st[řr]ed[ua]|[čc]tvrtek|p[aá]tek|sobot[au]|ned[ěe]l[ei]))/iu;
function assistantCsDated(raw,today){
 const input=raw.trim().replace(/\s+(?:v|ve|na)$/iu,'').replace(/^(?:na|v|ve|dne)\s+/iu,'');
 const named=input.match(/^([\p{L}]+)\s+(\d{1,2}\..+)$/u);
 const declared=flexibleDate(named?.[2]||input,today);
 if(!declared)return '';
 if(named){
  const day=['nedele','pondeli','utery','streda','ctvrtek','patek','sobota'].indexOf(foldCzech(named[1]).replace(/u$/,'a').replace(/nedeli$/,'nedele'));
  if(day<0||day!==new Date(declared+'T12:00Z').getUTCDay())return '';
 }
 return declared;
}
function assistantCsRichJob(raw,today){
 let source=assistantCsInput(raw);
 const forCustomer=source.match(/^(vytvo[řr]|zalo[žz]|navrhni|napl[aá]nuj)\s+pro\s+([\p{L}\p{M} .'-]{2,100}?)\s+zak[aá]zku\s+(.+)$/iu);
 if(forCustomer)source=forCustomer[1]+' zakázku '+forCustomer[3]+', u '+forCustomer[2];
 const front=source.match(/^(vytvo[řr]|zalo[žz]|navrhni|napl[aá]nuj|zapi[šs])(?:\s+(?:pros[ií]m|mi|n[aá]m))?(?:\s+zak[aá]zku)?\s+(.+)$/iu);
 const moved=front?null:source.match(/^na\s+(.+?)\s+(vytvo[řr]|zalo[žz]|navrhni|napl[aá]nuj|zapi[šs])(?:\s+zak[aá]zku)?\s+(.+)$/iu);
 if(!front&&!moved)return null;
 let body=moved?'na '+moved[1]+' '+moved[3]:front[2];
 if(!/\bu\s+[\p{L}]/iu.test(body)||/\b(?:nebo|potom|a pak|jestli|nezadavej)\b/.test(assistantLanguageFold(body)))return null;
 let person='';
 const assignee=body.match(/(?:\s*[;,]\s*|\s+(?:a )?)(?:(?:dej|p[řr]i[řr]a[ďd]|p[řr]id[eě]l)\s+(?:ho |ji |to )?(?:je[šs]t[ěe] )?|pro\s+)([\p{L}\p{M} .'-]{2,100})$/iu);
 if(assignee){person=assignee[1].trim();body=body.slice(0,assignee.index);}
 const dateContext=new RegExp('(?:^|[, ]+)'+String.raw`(?:na|v|ve|dne)\s+(`+assistantCsCalendarNamed.source+String.raw`)(?=$|[, .])`,'iu');
 const dateMatch=body.match(dateContext);
 if(!dateMatch)return null;
 const dueDate=assistantCsDated(dateMatch[1],today);
 if(!dueDate)return assistantLanguageCommand('clarify',{reason:'jobDate'},raw);
 body=body.slice(0,dateMatch.index)+','+body.slice(dateMatch.index+dateMatch[0].length);
 // A second date is not a single visit; leave it to the established planning flow.
 if(/\b(?:pondeli|utery|stred[au]|ctvrtek|patek|sobot[au]|nedel[ei]|zitra|zejtra|dnes(?:ka)?|pozitri)\b/.test(assistantLanguageFold(body))||/\d{1,2}\.\s*\d{1,2}\.|\b20\d{2}-\d{2}-\d{2}\b/.test(body))return null;

 const spanMatch=body.match(/(?:^|,\s*|\s+)(?:(?:od|v|ve)\s+)?(\d{1,2}(?::\d{2})?|[\p{L}\p{M}]+)(?:\s+(?:do|a[žz])\s+|\s*[–—-]\s*)(\d{1,2}(?::\d{2})?|[\p{L}\p{M}]+)(?:\s+(?:hodin|hod|h))?(?=$|,\s*|\s+(?:u|pro)\s)/iu);
 const singleMatch=!spanMatch&&body.match(/(?:^|,\s*|\s+)v\s+(\d{1,2}:\d{2})(?=$|,\s*|\s+u\s)/iu);
 const clockMatch=spanMatch||singleMatch;
 if(!clockMatch)return null;
 const startTime=assistantCsClockPhrase(clockMatch[1]),endTime=spanMatch?assistantCsClockPhrase(clockMatch[2]):'';
 if(!startTime||spanMatch&&(!endTime||startTime>=endTime))return assistantLanguageCommand('clarify',{reason:'jobDate'},raw);
 body=(body.slice(0,clockMatch.index)+' '+body.slice(clockMatch.index+clockMatch[0].length)).replace(/^[, ]+|[, ]+$/g,'').replace(/\s*,\s*/g,' ').replace(/\s+/g,' ');
 const linked=body.match(/^(.+?)\s+u\s+(?:(?:pana|pan[ií]|z[aá]kazn[ií]ka)\s+)?([\p{L}\p{M} .'-]{2,100})$/iu);
 if(!linked)return null;
 let title=linked[1].trim().replace(/^[„“"«]|[“”"»]$/g,'').trim();
 if(title.length<2||title.length>120||/[;!?]/.test(title))return null;
 return assistantLanguageCommand('jobs.create',{title,dueDate,startTime,endTime,customerQuery:linked[2].trim(),person,naturalDraft:true,singleVisit:true},raw);
}

export function assistantLanguageDraft(raw,today,context){
  const s=assistantLanguageFold(raw),ret=(intent,params)=>assistantLanguageCommand(intent,params,raw);
  if(!s||s.length>500||/\b(?:nechci|nevytvarej|nezakladej|nebo|pokud|kdyby|jestli|smaz|zrus|odesli|potom|a (?:pak|vytvor|zaloz|pridej)|nahrad)\b/.test(s))return null;
  let m;
  const statedDeparture=assistantCsInput(raw).match(/^(?:dnes u[žz] m[aá]m odpracov[aá]no|m[aá]m dnes u[žz] hotovo|dne[šs]n[ií] sm[eě]na skon[čc]ila)[.,;]\s*zapi[šs](?:\s+mi)?\s+odchod\s+(?:z doch[aá]zky|z pr[aá]ce)$/iu);
  if(statedDeparture)return ret('attendance.leave',{});
 const activeMat=assistantCsInput(raw);
 const materialIntent=/^(?:(?:prosim )?(?:pridej|pricti|pripoc(?:ti|itej|tej)|pripis|dopln|vloz|zapis|navrhni pridat|zahrn|chci zapsat|potrebuju zapsat|v navrhu vykazu navys spotrebu o|tuhle praci dopln|u teto zakazky vykazeme|spotrebovali jsme)|(?:k rozpracovanemu vykazu|do (?:rozpracovane|aktualni) zakazky|do (?:rozpracovaneho|aktualniho) (?:pracovniho )?vykazu))\b/.test(s);
 if(context?.jobId&&materialIntent&&(!/^spotrebovali jsme\b/.test(s)||/\bpripis\b/.test(s))&&(!/^u teto zakazky vykazeme\b/.test(s)||/\bpriprav zaznam\b/.test(s))&&/\b(?:aktualn\w*|prave otevren\w*|to sem|tuhle praci|v navrhu vykazu|rozpracovan\w*|tehle|teto|tuto|tuhle|teto|tu|tomto|tohoto|otevren\w*|tady)\b/.test(s)&&/\b(?:zakaz[kc]\w*|vykaz\w*|spotreb\w*|material\w*|praci)\b/.test(s)&&!/\b(?:nebo|a pak|potom|bez|nakup\w*|objedn\w*|smaz\w*|presun\w*|nepridavej)\b/.test(s)){
  const quantities=[...activeMat.matchAll(/\b(\d{1,5}(?:[.,]\d{1,3})?)\s*(m|metr(?:u|ů|y)?|ks|kus(?:u|ů|y)?)(?![\p{L}\d])/giu)];
  const amount=quantities.length===1&&!/[-−+]$/.test(activeMat.slice(0,quantities[0].index).trimEnd())?quantities[0]:null;
  // Only a single positive amount and exact material identity here.
  const codeTokens=activeMat.match(/\b[A-Za-z]{2,10}\d{2,8}\b/g)||[];
  const p=activeMat.match(/hadic[eyiu]\s+(\d{1,3})\s*mm\b/iu);
  const known=codeTokens.length===1?codeTokens[0]:!codeTokens.length&&p?'Hadice '+p[1]+' mm':'';
  const unit=amount&&/^m/i.test(amount[2])?'m':'ks';
  const parsed=amount&&known&&parseMaterialChunk(amount[1]+' '+unit+' '+known);
  if(parsed)return ret('materials.add',{query:'',current:true,lines:[parsed],explicitSingleLine:true});
 }
  const report=assistantCsReportWrite(raw,context);if(report)return report;
  if(context?.jobId&&/^(?:odjizdim|vyjizdim|vyrazim) na (?:pristi|dalsi|nasledujici) zakazku(?: zapis me(?: prosim)? jako na ceste)?$/.test(s))return ret('jobs.depart',{next:true});
 // Separate a trailing review instruction from the reference, not from arbitrary actions.
 const protocolInput=assistantCsInput(raw).replace(/[,;]?\s+(?:(?:ale|a)\s+)?(?:zat[ií]m\s+)?(?:jen(?:om)?|pouze)\s+(?:k|ke|na)\s+(?:odsouhlasen[ií]|schv[aá]len[ií]|kontrol[eu]|potvrzen[ií])$/iu,'');
 const protocolQuery=value=>String(value||'').trim().replace(/^(?:„(.+)“|“(.+)”|"(.+)")$/u,(_,a,b,c)=>a||b||c).trim();
 const explicitProtocol=protocolInput.match(/^(?:p[řr]iprav|navrhni|vytvo[řr])(?:\s+mi)?\s+n[aá]vrh servisn[ií]ho protokolu\s+(?:k|u|pro)\s+zak[aá]zc[ei]\s+(.+)$/iu);
 if(explicitProtocol)return ret('protocol.draft',{query:protocolQuery(explicitProtocol[1])});
 const namedCustomer=assistantCsInput(raw).match(/^(?:p[řr]idej|zalo[žz]|vytvo[řr])(?:\s+nov[eé]ho)?\s+z[aá]kazn[ií]ka:\s*jm[eé]no\s+([\p{L}\p{M} .'-]{3,100})\s*,\s*(?:telefon|mobil)\s+((?:\+420\s*)?(?:\d[\s-]*){9})\s*,\s*(?:e-mail|email|mail)\s+([^@\s,]+@[^@\s,]+\.[^@\s,.]+)$/iu);
 if(namedCustomer)return ret('customers.create',{name:namedCustomer[1].trim(),phone:namedCustomer[2].replace(/[\s-]/g,''),email:namedCustomer[3]});
 const currentAssignment=assistantCsInput(raw).match(/^(?:p[řr]i[řr]a[ďd]|p[řr]id[eě]l)(?:\s+pros[ií]m)?\s+([\p{L}\p{M} .'-]{2,100}?)\s+k\s+(?:aktu[aá]ln[ií] zak[aá]zce|otev[řr]en[eé] zak[aá]zce|t[eé]to zak[aá]zce|zak[aá]zce[,]?\s+kterou m[aá]m otev[řr]enou)$/iu);
 if(currentAssignment&&context?.jobId)return ret('jobs.assign',{person:currentAssignment[1],query:'',current:true});
 const relative=assistantCsInput(raw).match(/^(?:zalo[žz]|vytvo[řr]|napl[aá]nuj|navrhni)(?:\s+pros[ií]m)?\s+zak[aá]zku\s+(.+?)\s+pro\s+([\p{L}\p{M} .'-]{2,100}?)\s+za\s+(\d{1,2}|[\p{L}\p{M}]+)\s+(?:den|dny|dn[ií])$/iu);
 if(relative){
   const quantity=assistantCsHourWord(relative[3])??({jeden:1,dva:2})[foldCzech(relative[3])]??relative[3],n=Number(quantity);
   if(!Number.isInteger(n)||n<1||n>30)return ret('clarify',{reason:'jobDate'});
   const offset=new Date(today+'T12:00Z');offset.setUTCDate(offset.getUTCDate()+n);
   return ret('jobs.create',{title:relative[1],customerQuery:relative[2],dueDate:offset.toISOString().slice(0,10),naturalDraft:true});
 }
 let simpleSource=assistantCsSpokenTimeSuffix(assistantCsInput(raw));
 const frontDate=simpleSource.match(/^na\s+(.+?)\s+(vytvo[řr]|zalo[žz]|napl[aá]nuj|zapi[šs]|p[řr]iprav)\s+(?:jako\s+)?(?:novou\s+)?zak[aá]zku\s+(.+)$/iu);
 if(frontDate&&assistantCsDated(frontDate[1],today))simpleSource=frontDate[2]+' zakázku '+frontDate[3]+' na '+frontDate[1];
 const declaredVisit=simpleSource.match(/^(?:na|v|ve)\s+([^,]{2,44}?)\s+(?:budeme|budu)\s+m[ií]t\s+novou\s+zak[aá]zku\s+([^,;]{2,90}),\s*(?:[čc]as|term[ií]n)\s+(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2}),\s*p[řr]iprav\s+(?:ji|to)$/iu);
 if(declaredVisit&&assistantCsDated(declaredVisit[1],today))simpleSource=['Připrav zakázku',declaredVisit[2],'na',declaredVisit[1],declaredVisit[3]+'–'+declaredVisit[4]].join(' ');

 if(!/\b(?:nebo|a pak|potom|odstran\w*|presun\w*|u koho|podmink\w*|zakaznik\w*|u pana|u pani)\b/.test(s)){
  const a=simpleSource.match(/^(?:(?:do pl[aá]nu\s+)?(?:(?:cht[eě]l bych|pot[řr]ebuju)\s+zalo[žz]it|vytvo[řr]|zalo[žz]|napl[aá]nuj|zanes|p[řr]iprav|za[řr]a[ďd]|zapi[šs])(?:\s+(?:mi|n[aá]m))?\s+(?:novou\s+)?zak[aá]zku\s+)(.+)$/iu);
  if(a){
   const datePattern=new RegExp('(?:^|[, ]+)(?:(?:na|v|ve|dne)\\s+)?('+assistantCsCalendarNamed.source+')(?=$|[, .])','iu');
   const slot=a[1].match(datePattern);
   const dueDate=slot&&assistantCsDated(slot[1],today);
   if(dueDate){
    const text=[a[1].slice(0,slot.index),a[1].slice(slot.index+slot[0].length)].join(' ').trim().replace(/^\s*,/,'');
    const t=text.match(/^([\p{L}\p{M}][\p{L}\p{M} 0-9'-]{1,90}?)\s*[, ]+\s*(?:od |mezi |za[čc][aá]tek )?([0-9]{1,2})[:.]([0-9]{2})\s*(?:a konec|do|a[žz]|a|[-–—])\s*([0-9]{1,2})[:.]([0-9]{2})$/iu);
    if(t&& !/\b(?:u|pro|prirad|dej)\b/.test(foldCzech(t[1]))){
     const startTime=assistantClock(t[2],t[3]),endTime=assistantClock(t[4],t[5]);
     if(startTime&&endTime&&endTime>startTime)return ret('jobs.create',{title:t[1].trim(),dueDate,startTime,endTime,naturalDraft:true,singleVisit:true});
    }
   }
  }
 }
 const protocolTarget=protocolInput.match(/^(?:(?:m[uů][žz]e[šs]|pot[řr]ebuju)\s+zalo[žz]it|vytvo[řr]|p[řr]iprav|zalo[žz]|nachystej|rozpracuj|napi[šs]|ud[eě]l[aá][šs])(?:\s+(?:mi|n[aá]m|pros[ií]m))?\s+(?:nov[yý]\s+|rozpracovan[yý]\s+)?(?:(?:n[aá]vrh|koncept)\s+(?:servisn[ií]ho\s+)?protokolu|servisn[ií]\s+protokol)\s+(?:k|ke|u|pro)\s+(?:(?:zak[aá]zc[ei]|zak[aá]zk[uy]|pr[aá]ci|pr[aá]ce)\s+)?(.{3,110})$/iu);
 if(protocolTarget&&!/\b(?:a pak|potom|odesl\w*|posl\w*|nebo)\b/.test(s))return ret('protocol.draft',{query:protocolQuery(protocolTarget[1])});
 const protocolFront=protocolInput.match(/^u\s+(?:zak[aá]zky|pr[aá]ce)\s+(.{2,110}?)\s*[,]?\s+(?:je[šs]t[eě]\s+)?(?:(?:cht[eě]l[a]? bych|pot[řr]eb(?:uju|uji|ujeme)|chci)\s+(?:(?:p[řr]ipravit|vytvo[řr]it|zalo[žz]it)\s+)?|(?:p[řr]iprav|vytvo[řr]|nachystej)(?:\s+mi)?\s+)(?:(?:n[aá]vrh|koncept)\s+servisn[ií]ho\s+protokolu|(?:rozpracovan[yý]\s+)?servisn[ií]\s+protokol)$/iu);
 if(protocolFront&&!/\b(?:nebo|a pak|potom|odesl\w*|posl\w*)\b/.test(s))return ret('protocol.draft',{query:protocolQuery(protocolFront[1])});
 const protocolOther=protocolInput.match(/^(?:(?:servisn[ií]\s+protokol\s+(?:k|ke|u|pro)\s+(.+?)\s+(?:pros[ií]m\s+)?jako\s+n[aá]vrh)|(?:u\s+zak[aá]zky\s+(.+?)\s+vytvo[řr]\s+(?:rozpracovan[yý]\s+servisn[ií]\s+protokol|(?:nov[yý]\s+)?koncept\s+servisn[ií]ho\s+protokolu))|(?:rozpracuj\s+servisn[ií]\s+protokol\s+(?:k|ke|u|pro)\s+(.+)))$/iu);
 if(protocolOther&&!/\b(?:nebo|a pak|potom|odesl\w*|posl\w*)\b/.test(s))return ret('protocol.draft',{query:protocolQuery(protocolOther.slice(1).find(Boolean))});
 const rich=assistantCsRichJob(raw,today);if(rich)return rich;
  const requestDate=assistantCsInput(raw).replace(/,\s*(?:zat[ií]m )?jen k (?:odsouhlasen[ií]|potvrzen[ií])$/iu,'');
  const reschedule=requestDate.match(/^(?:p[řr]esu[ňn]|p[řr]elo[žz])(?:\s+pros[ií]m)?\s+(?:(?:term[ií]n\s+)?zak[aá]zk[uy]\s+)?(.+?)\s+(?:o [\p{L} ]+?,\s+(?:konkr[eé]tn[eě]\s+)?)?na\s+(.+)$/iu);
  if(reschedule&&reschedule[1]&&reschedule[2]&&!/^(?:ji|to|(?:tuto |tuhle )?zakazku)$/.test(assistantLanguageFold(reschedule[1]))){
   const dueDate=assistantCsDated(reschedule[2],today);
   if(dueDate)return ret('jobs.reschedule',{query:reschedule[1].trim(),dueDate,current:false});
  }

  if(context?.pendingId){
    const revision=assistantCsInput(raw).match(/^(?:pardon[,:]?\s+)?m[ií]sto\s+[\p{L}]+\s+to dej\s+(.+?)(?:,\s*(?:lidi|pracovn[ií]ky|[čc]asy|hodiny).+nech)?$/iu);
    if(revision){
      const dueDate=assistantCsDated(revision[1],today);if(dueDate)return ret('context.correctDate',{dueDate});
    }
  }
  const customer=assistantCsInput(raw).match(/^(?:zapi[šs]|zalo[žz]|p[řr]idej)\s+(?:do (?:adres[aá][řr]e|evidence)\s+)?novou z[aá]kaznici\s+([\p{L}\p{M} .'-]{3,100})\s*,\s*(?:[čc][ií]slo|telefon|mobil)\s+((?:\+420\s*)?(?:\d[\s-]*){9})$/iu);
  if(customer){
    // Selected Czech first-name forms may be made nominative for the
    // proposal, never silently saved. Unknown spelling stays as entered.
    const given={elisku:'Eliška',veroniku:'Veronika',janu:'Jana',martinu:'Martina',petru:'Petra',katerinu:'Kateřina',marusku:'Maruška'};
    const parts=customer[1].trim().split(/\s+/),title=given[foldCzech(parts[0])];
    if(title){parts[0]=title;if(parts.length>1)parts[parts.length-1]=parts.at(-1).replace(/ou$/iu,'á');}
    return ret('customers.create',{name:parts.join(' '),phone:customer[2].replace(/[\s-]/g,'')});
  }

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
  if(context?.pendingId&&(m=s.match(/^(?:ne )?(?:radsi|radeji|nakonec|misto toho|posun termin|zmen datum|preloz to|presun termin) (?:na |ve |v )?(.+)$/))){
    const date=flexibleDate(m[1],today);if(date)return ret('context.correctDate',{dueDate:date});
  }
  if(context?.pendingId&&(m=s.match(/^(?:a )?(?:dej|pridej|prirad) (?:tam|k ni|k tomu) jeste (.+)$/))){
    if(/^[a-z ]{2,60}$/.test(m[1]))return ret('context.addPerson',{person:m[1]});
  }
  if(context?.jobId&&(m=s.match(/^(.+?) (?:dej|prirad) na (?:tuhle|tuto|teto|tehle|aktualni) zakazku$/)))return ret('jobs.assign',{person:m[1],current:true,query:''});
  // Natural wording of creation; separate name, date and assignment explicitly.
  const original=assistantCsSpokenTimeSuffix(String(raw||'').trim().replace(/[.!?]+$/,''));
  const dateRe=/(?:z[ií]tra|zejtra|dnes(?:ka)?|poz[ií]t[řr][ií]|(?:p[řr][ií][šs]t[ií] )?(?:pond[ěe]l[ií]|[úu]ter[yý]|st[řr]ed[au]|[čc]tvrtek|p[aá]tek|sobot[au]|ned[ěe]l[ei])|\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{4})?|20\d{2}-\d{2}-\d{2})/iu;
  const add=original.match(/^(?:vytvo[řr]|zalo[žz]|napl[aá]nuj)\s+(?:mi |n[aá]m )?(?:zak[aá]zku )?(.+)$/iu);
  const colloquial=original.match(/^(.+?)\s+budeme\s+u\s+(.+?)\s+d[ěe]lat\s+(.+?),?\s+zalo[žz]\s+(?:n[aá]m |mi )?to$/iu);
  if(colloquial){
    const dueDate=flexibleDate(colloquial[1],today);
    if(dueDate)return ret('jobs.create',{title:colloquial[3].trim(),customerQuery:colloquial[2].trim(),dueDate,naturalDraft:true});
  }
  if(add&&/\b(?:u|pro)\s+/i.test(add[1])){
    let rest=add[1],person='';
    const assigned=rest.match(/\s+a\s+(?:dej (?:ji |to )?|p[řr]i[řr]a[ďd] )(?:je[šs]t[ěe] )?([\p{L} ]{2,60})$/iu);
    if(assigned){person=assigned[1].trim();rest=rest.slice(0,assigned.index);}
    rest=assistantCsSpokenTimeSuffix(rest);
    const span=rest.match(/(?:\s+od)?\s+(\d{1,2})(?::(\d{2}))?\s*(?:[–—-]|do)\s*(\d{1,2})(?::(\d{2}))?\s*(?:hodin|hod|h)?$/iu);
    const startOnly=!span&&rest.match(/\s+(?:v|ve|od)\s+(\d{1,2})(?::(\d{2}))?\s*(?:r[aá]no|hodin|hod|h)?$/iu);
    const clock=(a,b)=>+a>=0&&+a<24&&+(b||0)<60?String(a).padStart(2,'0')+':'+String(b||0).padStart(2,'0'):'';
    let startTime='',endTime='';
    if(span){startTime=clock(span[1],span[2]);endTime=clock(span[3],span[4]);if(!startTime||!endTime||startTime>=endTime)return null;rest=rest.slice(0,span.index);}
    else if(startOnly){startTime=clock(startOnly[1],startOnly[2]);if(!startTime)return null;rest=rest.slice(0,startOnly.index);}
    const date=rest.match(dateRe);if(!date)return null;
    const dueDate=flexibleDate(date[0],today);if(!dueDate)return null;
    const left=rest.slice(0,date.index).replace(/\b(?:na|v|ve|dne)\s*$/iu,'').trim(),right=rest.slice(date.index+date[0].length).trim();
    rest=[left,right].filter(Boolean).join(' ').trim();
    if(dateRe.test(rest))return null;
    const linked=rest.match(/^(.+?)\s+(?:u|pro)\s+(?:pana |pan[ií] |z[aá]kazn[ií]ka )?([\p{L} ]{2,80})$/iu);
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
