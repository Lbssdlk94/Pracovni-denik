// Fixed read projections. User text and model output cannot select a URL,
// supply headers, override scope, invoke a write, or request arbitrary fields.
import {foldCzech} from '../web/assistant-commands.js';
const avId=value=>typeof value==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value)?encodeURIComponent(value):null;
const avText=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,240):typeof value==='number'&&Number.isFinite(value)?String(value):'';
const avLine=(...values)=>values.map(avText).filter(Boolean).join(' · ');
const avMoney=value=>Number.isSafeInteger(value)?new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'}).format(value/100):'';
const avWhen=value=>Number.isSafeInteger(value)?new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',dateStyle:'short',timeStyle:'short'}).format(value):'';
const avPage=(data,key,project)=>({lines:(Array.isArray(data[key])?data[key]:[]).slice(0,8).map(project).filter(Boolean),more:(data[key]?.length||0)>8||!!data.nextCursor});
const avList=(path,key,title,project,feature)=>({path:()=>path,title,feature,project:data=>avPage(data,key,project)});
const avJobRef='/api/jobs/';
const avRegistry=Object.freeze({
 jobs:avList('/api/jobs?state=active&order=schedule','jobs','Aktuální zakázky',r=>avLine(r.title,r.customerName,r.dueDate,r.workPhaseLabel),'jobs'),
 customers:avList('/api/customers','customers','Adresář zákazníků',r=>avLine(r.name,r.addresses?.[0]?.city),'customers'),
 gardens:avList('/api/gardens','gardens','Zahrady',r=>avLine(r.name,r.address),'gardens'),
 materials:avList('/api/materials/catalog','items','Katalog materiálu',r=>avLine(r.name,r.sku,r.unit),'materials'),
 stock:avList('/api/stock','warehouses','Dostupné sklady',r=>avLine(r.name),'materials'),
 pricing:avList('/api/pricing','items','Ceník',r=>avLine(r.name,r.unit,avMoney(r.priceMinor)),'pricing'),
 docs:avList('/api/forms/documents','documents','Archiv dokumentů',r=>avLine(r.template?.name,r.jobTitle,r.reviewState),'jobs'),
 inquiries:avList('/api/inquiries','inquiries','Poptávky',r=>avLine(r.number,r.serviceLabel||r.title,r.statusLabel),'inquiries'),
 vehicles:avList('/api/vehicles','vehicles','Vozidla',r=>avLine(r.name,r.plate),'vehicles'),
 team:avList('/api/team','members','Tým',r=>avLine(r.name),'teamManagement'),
 dispatch:avList('/api/dispatch/conversations','conversations','Konverzace v Dispečinku',r=>avLine(r.title,r.unreadCount),'dispatch'),
 attendance:{path:(_,today)=>'/api/attendance?month='+today.slice(0,7),title:'Moje docházka',feature:'attendance',project:d=>avPage(d,'shifts',r=>avLine(avWhen(r.startAt),avWhen(r.endAt)))},
 finance:avList('/api/office-finance','items','Finance',r=>avLine(r.data?.title||r.title,r.data?.dueDate,avMoney(r.data?.amountMinor??r.amountMinor)),'finances'),
 receipts:avList('/api/team-office/missing-receipts','records','Chybějící účtenky',r=>avLine(r.data?.title,r.data?.paidOn),'finances'),
 jobDetail:{path:id=>avJobRef+id,target:'jobId',title:'Detail zakázky',feature:'jobs',project:d=>({lines:[avLine(d.job?.title,d.job?.customerName),avLine(d.job?.address,d.job?.city),avLine(d.job?.dueDate,d.job?.workPhaseLabel),avText(d.job?.description)].filter(Boolean)})},
 contact:{path:id=>'/api/customers/'+id,target:'customerId',title:'Kontakt na zákazníka',feature:'customers',project:d=>({lines:[avText(d.customer?.name),avText(d.customer?.email),...(d.customer?.phones||[]).slice(0,3).map(p=>avLine(p.label,p.number)),...(d.customer?.addresses||[]).slice(0,3).map(a=>avLine(a.address,a.city))].filter(Boolean)})},
 jobDocs:{path:id=>avJobRef+id+'/forms',target:'jobId',title:'Dokumenty zakázky',feature:'jobs',project:d=>avPage(d,'documents',r=>avLine(r.template?.name,r.reviewState))},
 diary:{path:id=>avJobRef+id+'/diary',target:'jobId',title:'Deník realizace',feature:'jobs',project:d=>avPage(d,'entries',r=>avLine(r.date,r.work,r.nextStep))},
 payments:{path:id=>'/api/job-payments?jobId='+id,target:'jobId',title:'Platby zakázky',feature:'finances',project:d=>({lines:[
  avLine('Cena',avMoney(d.summary?.priceMinor)),avLine('Zaplaceno',avMoney(d.summary?.paidMinor)),avLine('Zbývá uhradit',avMoney(d.summary?.remainingMinor))
 ].filter((x,i)=>Number.isSafeInteger([d.summary?.priceMinor,d.summary?.paidMinor,d.summary?.remainingMinor][i]))})},
 timeline:{path:id=>'/api/customers/'+id+'/communication',target:'customerId',title:'Historie komunikace se zákazníkem',feature:'customers',project:d=>avPage(d,'events',r=>avLine(r.title,r.type))},
});
const avTopics=Object.freeze({
 'aktualni zakazky':'jobs','adresar zakazniku':'customers','prehled zahrad':'gardens','katalog materialu':'materials',
 'dostupne sklady':'stock','prehled skladu':'stock','cenik':'pricing','prehled ceniku':'pricing','archiv dokumentu':'docs',
 'prehled poptavek':'inquiries','prehled vozidel':'vehicles','seznam vozidel':'vehicles','seznam tymu':'team',
 'konverzace v dispecinku':'dispatch','financni zaznamy':'finance','chybejici uctenky':'receipts',
 'moje zaznamy dochazky':'attendance','detail teto zakazky':'jobDetail','kontakt na tohoto zakaznika':'contact',
 'dokumenty teto zakazky':'jobDocs','dokumenty otevrene zakazky':'jobDocs','denik realizace teto zakazky':'diary','denik realizace otevrene zakazky':'diary',
 'platby teto zakazky':'payments','platby otevrene zakazky':'payments','historii komunikace s timto zakaznikem':'timeline',
 'historii komunikace tohoto zakaznika':'timeline',
});
export function visibleReadIntent(raw){
 const s=foldCzech(raw);
 if(/^(?:co (?:tu )?muzes cist|co muzes precist|co vidis podle opravneni|jake udaje muzes cist)$/.test(s))return 'help';
 const m=s.match(/^(?:prosim )?(?:ukaz|najdi|zobraz|vypis|precti|otevri|nacti)(?: mi)? (.{2,80})$/);
 return m&&Object.hasOwn(avTopics,m[1])?avTopics[m[1]]:null;
}
export async function visibleRead(section,{context,features,read,today}){
 if(section==='help')return {reply:'Umím vyhledat zakázky, zákazníky, docházku, materiál a další povolené přehledy. Zkuste „Ukaž dostupné sklady“, „Ukaž archiv dokumentů“ nebo „Ukaž platby této zakázky“. Oprávnění ověřuji u každého dotazu.'};
 const source=Object.hasOwn(avRegistry,section)?avRegistry[section]:null;
 if(!source||typeof read!=='function')return {reply:'Tento přehled není v asistentovi dostupný.'};
 const id=source.target?avId(context?.[source.target]):null;
 if(source.target&&!id)return {reply:source.target==='jobId'?'Nejdřív otevřete nebo vyhledejte konkrétní zakázku.':'Nejdřív vyhledejte konkrétního zákazníka.'};
 const denied={reply:'Tento přehled není dostupný s vaším aktuálním oprávněním nebo nastavením.'};
 if(features?.[source.feature]===false)return denied;
 const response=await read(source.path(id,today));
 if([401,403,404].includes(response.status))return denied;
 if(!response.ok)return {reply:'Přehled se nepodařilo bezpečně načíst. Zkuste to znovu.'};
 const data=await response.json();
 const result=source.project(data);
 return {reply:[source.title,...result.lines.map(row=>'• '+row),...(result.lines.length?[]:['Nejsou tu žádné dostupné záznamy.']),...(result.more?['Zobrazuji první položky. Úplný seznam je v příslušné části webu.']:[])].join('\n')};
}
