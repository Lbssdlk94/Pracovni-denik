import {normalizeChargeLines} from './form-charge-model.js?v=pricing-v084';
export const FORM_FIELD_TYPES={text:'Krátký text',textarea:'Dlouhý text',yesno:'Ano / Ne / Netýká se',select:'Jedna možnost',multiselect:'Více možností',number:'Číslo',date:'Datum',time:'Čas',photos:'Fotografie',signature:'Podpis',materials:'Materiál z katalogu',labor:'Práce z ceníku',travel:'Cestovné',items:'Seznam položek'};
export const CHECKLIST_PROOFS={inspection:'Kontrola provedené práce',cleanup:'Úklid pracoviště',defects:'Záznam závad a nedokončených prací',materials:'Záznam použitého materiálu',receipt:'Evidence účtenky',payment:'Způsob platby'};
export const FORM_KINDS={internal:'Interní výkaz',working:'Pracovní výkaz',protocol:'Protokol',checklist:'Checklist',shopping:'Nákupní seznam'};
export function normalizeFormTemplate(value){
 if(!value||typeof value!=='object')throw Error('Zkontrolujte šablonu.');
 const clean=(v,n)=>String(v||'').trim().slice(0,n),name=clean(value.name,120);if(!name)throw Error('Vyplňte název šablony.');
 if(!Array.isArray(value.questions)||value.questions.length>60)throw Error('Nejvýše 60 otázek.');const seen=new Set();
 const questions=value.questions.map(q=>{if(!q||!/^[-\w]{1,60}$/.test(q.id)||seen.has(q.id)||!FORM_FIELD_TYPES[q.type])throw Error('Otázka má neplatný typ nebo opakovaný identifikátor.');seen.add(q.id);const label=clean(q.label,200);if(!label)throw Error('Vyplňte název každé otázky.');const options=(Array.isArray(q.options)?q.options:[]).map(o=>clean(o,120)).filter(Boolean);if(['select','multiselect'].includes(q.type)&&(!options.length||options.length>40||new Set(options).size!==options.length))throw Error('Zadejte různé možnosti výběru (nejvýše 40).');return {internal:!!q.internal,id:q.id,type:q.type,label,completion:q.type==='yesno'&&q.completion==='yes'?'yes':'answer',proof:q.type==='yesno'&&Object.hasOwn(CHECKLIST_PROOFS,q.proof)?q.proof:null,help:clean(q.help,500),required:!!q.required,unit:clean(q.unit,30),options,condition:q.condition?.field?{field:clean(q.condition.field,60),value:clean(q.condition.value,120)}:null};});
 for(const q of questions)if(q.condition&&(!seen.has(q.condition.field)||q.condition.field===q.id||questions.findIndex(x=>x.id===q.condition.field)>=questions.indexOf(q)))throw Error('Podmínka musí odkazovat na předchozí otázku.');
 return {...(value.kind==='checklist'?{checklistProofVersion:1}:{}),company:['irrigation','garden'].includes(value.company)?value.company:null,documentType:String(value.documentType||value.kind||'internal'),allowSignatureRefusal:!!value.allowSignatureRefusal,photoExport:value.photoExport!==false,name,kind:FORM_KINDS[value.kind]?value.kind:'internal',active:value.active!==false&&!value.archived,archived:!!value.archived,automatic:!!value.automatic,required:!!value.required,stage:['before','during','finish'].includes(value.stage)?value.stage:'during',jobTypes:[...new Set((Array.isArray(value.jobTypes)?value.jobTypes:[]).filter(v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(v)))].slice(0,50),questions};
}
export function formQuestionVisible(q,answers){return !q.condition||String(answers[q.condition.field]??'')===q.condition.value||Array.isArray(answers[q.condition.field])&&answers[q.condition.field].includes(q.condition.value);}
export function formTemplateApplies(template,job){
 const company=job?.discipline||job?.company||null,kind=job?.job_type||job?.jobType||null;
 return (!template.company||!company||template.company===company)&&(!template.jobTypes?.length||template.jobTypes.includes(kind));
}
export function formVisibleQuestions(template,source){
 const visible=new Set(),previous={};
 for(const q of template.questions||[]){if(formQuestionVisible(q,previous)){visible.add(q.id);previous[q.id]=source?.[q.id];}else previous[q.id]=null;}
 return visible;
}
export function checklistProgress(template,source){
 const visible=formVisibleQuestions(template,source),questions=(template.questions||[]).filter(q=>q.required&&visible.has(q.id)),missing=[];
 for(const q of questions){
  const value=source?.[q.id];let valid=value!=null&&!(typeof value==='string'&&!value.trim())&&!(Array.isArray(value)&&!value.length);
  if(valid&&q.type==='yesno'&&q.completion==='yes')valid=value==='yes';
  if(valid&&q.proof==='defects')valid=['yes','no'].includes(value);
  if(valid)try{const field={...q,condition:null};validateFormAnswers({questions:[field]},{[q.id]:value},{submit:true});}catch{valid=false;}
  if(!valid)missing.push({id:q.id,label:q.label});
 }
 return {total:questions.length,completed:questions.length-missing.length,percent:questions.length?Math.round((questions.length-missing.length)/questions.length*100):100,missing};
}
export function validateFormAnswers(template,source,{submit=false}={}){
 if(!source||typeof source!=='object'||Array.isArray(source))throw Error('Neplatné odpovědi.');const answers={};
 for(const q of template.questions){let v=source[q.id];if(!formQuestionVisible(q,answers)){answers[q.id]=null;continue;}const empty=v==null||typeof v==='string'&&!v.trim()||Array.isArray(v)&&!v.length;if(submit&&q.required&&empty)throw Error('Vyplňte: '+q.label);if(empty){answers[q.id]=null;continue;}
 if(['text','textarea'].includes(q.type)){if(typeof v!=='string'||v.length>(q.type==='text'?1000:8000))throw Error('Zkontrolujte text: '+q.label);}
 else if(q.type==='yesno'){if(!['yes','no','na'].includes(v))throw Error('Vyberte odpověď: '+q.label);}
 else if(q.type==='select'){if(!q.options.includes(v))throw Error('Vyberte možnost: '+q.label);}
 else if(q.type==='multiselect'){if(!Array.isArray(v)||v.length>40||v.some(x=>!q.options.includes(x))||new Set(v).size!==v.length)throw Error('Zkontrolujte možnosti: '+q.label);}
 else if(q.type==='number'){v=Number(v);if(!Number.isFinite(v)||Math.abs(v)>1e9)throw Error('Zadejte číslo: '+q.label);}
 else if(q.type==='date'){if(!/^20\d\d-\d\d-\d\d$/.test(v)||new Date(v+'T12:00Z').toISOString().slice(0,10)!==v)throw Error('Zadejte datum: '+q.label);}
 else if(q.type==='time'){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw Error('Zadejte čas: '+q.label);}
 else if(q.type==='signature'){if(typeof v!=='string'||v.length>250000||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v))throw Error('Neplatný podpis.');}
 else if(q.type==='photos'){if(!Array.isArray(v)||v.length>40||v.some(x=>typeof x!=='string'||!/^[-\w]{1,100}$/.test(x))||new Set(v).size!==v.length)throw Error('Zkontrolujte fotografie.');}
 else if(['labor','travel'].includes(q.type)){v=normalizeChargeLines(v);}
 else if(q.type==='materials'){if(!Array.isArray(v)||v.length>100)throw Error('Nejvýše 100 položek materiálu.');}
 else if(q.type==='items'){if(!Array.isArray(v)||v.length>100)throw Error('Nejvýše 100 položek seznamu.');v=v.map(x=>{if(!x||!String(x.name||'').trim()||String(x.name).length>300||!Number.isFinite(Number(x.quantity))||Number(x.quantity)<=0||Number(x.quantity)>1e6)throw Error('Zkontrolujte název a množství položky.');return {name:String(x.name).trim(),quantity:Number(x.quantity),unit:String(x.unit||'ks').slice(0,30),done:!!x.done};});}
 answers[q.id]=v;
 }return answers;
}
export const DEFAULT_FORM_TEMPLATES=[
 {id:'internal',name:'Interní výkaz',kind:'internal',stage:'during',automatic:true,questions:[{id:'labor',label:'Výkaz práce',type:'labor'},{id:'travel',label:'Cestovné',type:'travel'},{id:'work',label:'Poznámka k provedené práci',type:'textarea'},{id:'materials',label:'Použitý materiál',type:'materials'},{id:'photos',label:'Fotografie',type:'photos'}]},
 {id:'handover',name:'Servisní / předávací protokol',kind:'protocol',stage:'finish',questions:[{id:'result',label:'Co bylo provedeno',type:'textarea'},{id:'materials',label:'Použitý materiál',type:'materials'},{id:'recommendation',label:'Doporučení zákazníkovi',type:'textarea'},{id:'photos',label:'Fotografie',type:'photos'},{id:'signature',label:'Podpis zákazníka',type:'signature'}]},
 {id:'checklist',name:'Kontrola dokončené práce',kind:'checklist',stage:'finish',questions:[{id:'tested',label:'Byla práce vyzkoušena?',type:'yesno',required:true},{id:'problem',label:'Co je potřeba dořešit?',type:'textarea',condition:{field:'tested',value:'no'}},{id:'clean',label:'Je pracoviště uklizené?',type:'yesno',required:true}]},
 {id:'shopping',name:'Nákupní seznam',kind:'shopping',stage:'during',questions:[{id:'materials',label:'Položky z katalogu',type:'materials'},{id:'items',label:'Další položky k zajištění',type:'items'}]}
].map(t=>({...normalizeFormTemplate({...t,questions:t.questions.map(q=>({...q,options:q.options||[]}))}),id:t.id,version:0}));


// 0.8.8 checklist presets are selectable and editable, but never make an old
// job mandatory without an explicit manager decision to activate that rule.
export function checklistTemplates(company){
 const q=(id,label,type='yesno',extra={})=>({id,label,type,options:[],required:true,...extra}),action=(id,label,extra={})=>q(id,label,'yesno',{completion:'yes',...extra});
 const common=[
  action('inspection','Provedená práce zkontrolována',{proof:'inspection'}),
  q('inspection_note','Co je ještě potřeba zkontrolovat?','textarea',{condition:{field:'inspection',value:'no'}}),
  action('cleanup','Pracoviště uklizeno',{proof:'cleanup'}),
  q('cleanup_note','Co zbývá uklidit?','textarea',{condition:{field:'cleanup',value:'no'}}),
  q('defects','Byly zjištěny závady nebo nedokončené práce?','yesno',{proof:'defects'}),
  q('defect_note','Závady a nedokončené práce','textarea',{condition:{field:'defects',value:'yes'}}),
  action('materialsRecorded','Zapsán použitý materiál nebo potvrzeno, že nebyl použit',{proof:'materials'}),
  q('receipt_needed','Proběhl nákup pro tuto zakázku?','yesno',{required:false}),
  action('receiptRecorded','Účtenka vyfotografována a evidována',{proof:'receipt',condition:{field:'receipt_needed',value:'yes'}})
 ];
 const finish=(required=false)=>q('photos','Fotodokumentace','photos',{required}),notes=q('note','Další poznámky ke kontrole','textarea',{required:false}),signature=q('signature','Podpis zákazníka','signature');
 const irrigation=[
  ['installation','Nová realizace',['installation'],[action('layout','Poloha rozvodů zaznamenána'),action('pressure','Tlaková zkouška provedena'),action('sections','Sekce a postřikovače nastaveny'),finish(true)]],
  ['service','Běžný servis',['service'],[action('filter','Filtrace a čerpadlo zkontrolovány'),action('valves','Ventily a sekce otestovány'),action('controller','Senzory a řídicí jednotka ověřeny'),finish()]],
  ['spring','Jarní spuštění',['service'],[action('water','Přívod vody spuštěn'),action('leaks','Kontrola netěsností provedena'),action('program','Program zavlažování ověřen'),finish()]],
  ['winter','Zazimování',['blowout','service'],[action('water','Přívod vody uzavřen'),action('drain','Voda ze systému odstraněna'),action('protect','Čerpadlo a armatury zabezpečeny'),action('controller','Řídicí jednotka nastavena pro zimu'),finish()]],
  ['handover','Předání zakázky',['installation','service'],[action('handover','Rozsah práce se zákazníkem ověřen'),action('instructions','Pokyny k obsluze předány'),finish(true),signature]],
  ['condition','Kontrola technického stavu',['service','survey'],[action('controller','Řídicí jednotka a senzory zkontrolovány'),action('pressure','Tlak a průtok ověřeny'),action('sections','Sekce zkontrolovány'),q('condition','Technický stav systému','textarea'),finish()]]
 ];
 const garden=[
  ['maintenance','Údržba zahrady',['maintenance'],[action('scope','Rozsah údržby ověřen'),action('plants','Rostliny a trávník zkontrolovány'),action('waste','Zelený odpad odstraněn'),finish()]],
  ['mowing','Sečení trávníku',['maintenance'],[action('surface','Plocha před sečením zkontrolována'),action('height','Výška sečení nastavena podle potřeby'),action('edges','Okraje trávníku dokončeny'),finish()]],
  ['planting','Výsadba',['installation','maintenance'],[action('site','Stanoviště a rostliny ověřeny'),action('planting','Výsadba podle plánu dokončena'),action('watering','Zálivka po výsadbě provedena'),finish(true)]],
  ['beds','Údržba záhonů',['maintenance'],[action('weeds','Plevel odstraněn'),action('plants','Stav rostlin zkontrolován'),action('mulch','Mulč a okraje záhonů upraveny'),finish()]],
  ['installation','Realizace zahrady',['installation'],[action('ground','Podklad a výšky zkontrolovány'),action('planting','Výsadba a povrchy dokončeny'),action('watering','Zálivka ověřena'),finish(true)]],
  ['handover','Předání zakázky',['installation','maintenance'],[action('handover','Rozsah práce se zákazníkem ověřen'),action('instructions','Pokyny k péči o zahradu předány'),finish(true),signature]]
 ];
 if(!['irrigation','garden'].includes(company))return [];
 return (company==='garden'?garden:irrigation).map(([id,name,jobTypes,steps])=>({...normalizeFormTemplate({name,kind:'checklist',documentType:'checklist',company,active:true,automatic:false,required:false,stage:'finish',jobTypes,questions:[...steps,...common,notes]}),id:'checklist-'+company+'-'+id,version:0}));
}
