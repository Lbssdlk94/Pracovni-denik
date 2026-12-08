import {normalizeChargeLines} from './form-charge-model.js?v=pricing-v084';
export const FORM_FIELD_TYPES={text:'Krátký text',textarea:'Dlouhý text',yesno:'Ano / Ne / Netýká se',select:'Jedna možnost',multiselect:'Více možností',number:'Číslo',date:'Datum',time:'Čas',photos:'Fotografie',signature:'Podpis',materials:'Materiál z katalogu',labor:'Práce z ceníku',travel:'Cestovné',items:'Seznam položek'};
export const FORM_KINDS={internal:'Interní výkaz',working:'Pracovní výkaz',protocol:'Protokol',checklist:'Checklist',shopping:'Nákupní seznam'};
export function normalizeFormTemplate(value){
 if(!value||typeof value!=='object')throw Error('Zkontrolujte šablonu.');
 const clean=(v,n)=>String(v||'').trim().slice(0,n),name=clean(value.name,120);if(!name)throw Error('Vyplňte název šablony.');
 if(!Array.isArray(value.questions)||value.questions.length>60)throw Error('Nejvýše 60 otázek.');const seen=new Set();
 const questions=value.questions.map(q=>{if(!q||!/^[-\w]{1,60}$/.test(q.id)||seen.has(q.id)||!FORM_FIELD_TYPES[q.type])throw Error('Otázka má neplatný typ nebo opakovaný identifikátor.');seen.add(q.id);const label=clean(q.label,200);if(!label)throw Error('Vyplňte název každé otázky.');const options=(Array.isArray(q.options)?q.options:[]).map(o=>clean(o,120)).filter(Boolean);if(['select','multiselect'].includes(q.type)&&(!options.length||options.length>40||new Set(options).size!==options.length))throw Error('Zadejte různé možnosti výběru (nejvýše 40).');return {internal:!!q.internal,id:q.id,type:q.type,label,help:clean(q.help,500),required:!!q.required,unit:clean(q.unit,30),options,condition:q.condition?.field?{field:clean(q.condition.field,60),value:clean(q.condition.value,120)}:null};});
 for(const q of questions)if(q.condition&&(!seen.has(q.condition.field)||q.condition.field===q.id||questions.findIndex(x=>x.id===q.condition.field)>=questions.indexOf(q)))throw Error('Podmínka musí odkazovat na předchozí otázku.');
 return {company:['irrigation','garden'].includes(value.company)?value.company:null,documentType:String(value.documentType||value.kind||'internal'),allowSignatureRefusal:!!value.allowSignatureRefusal,photoExport:value.photoExport!==false,name,kind:FORM_KINDS[value.kind]?value.kind:'internal',active:value.active!==false,automatic:!!value.automatic,required:!!value.required,stage:['before','during','finish'].includes(value.stage)?value.stage:'during',jobTypes:(Array.isArray(value.jobTypes)?value.jobTypes:[]).filter(v=>['service','installation','survey','blowout','maintenance'].includes(v)),questions};
}
export function formQuestionVisible(q,answers){return !q.condition||String(answers[q.condition.field]??'')===q.condition.value||Array.isArray(answers[q.condition.field])&&answers[q.condition.field].includes(q.condition.value);}
export function validateFormAnswers(template,source,{submit=false}={}){
 if(!source||typeof source!=='object'||Array.isArray(source))throw Error('Neplatné odpovědi.');const answers={};
 for(const q of template.questions){let v=source[q.id];if(!formQuestionVisible(q,source)){answers[q.id]=null;continue;}const empty=v==null||typeof v==='string'&&!v.trim()||Array.isArray(v)&&!v.length;if(submit&&q.required&&empty)throw Error('Vyplňte: '+q.label);if(empty){answers[q.id]=null;continue;}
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
