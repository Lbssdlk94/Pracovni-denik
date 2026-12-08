export function travelMessage(job,kind='arrival'){
 const date=job.arrivalDate?.split('-').reverse().join('. ');
 if(kind==='delay')return `Dobrý den, omlouváme se za zpoždění. Nový předpokládaný příjezd${date?' '+date:''} je v ${job.arrivalTime}. Děkujeme za pochopení. Dr. Závlaha`;
 return `Dobrý den, pracovník Dr. Závlaha je na cestě${job.address?' na adresu '+job.address:''}. Předpokládaný příjezd${date?' '+date:''} v ${job.arrivalTime}. Děkujeme.`;
}
export function travelSmsLink(number,text,device=globalThis.navigator){
 const phone=String(number||'').replace(/[\s()\-]/g,'');
 if(!/^\+?\d{6,15}$/.test(phone))return null;
 const ios=/iPhone|iPad|iPod/.test(device?.userAgent||'')||(device?.platform==='MacIntel'&&device?.maxTouchPoints>1);
 return 'sms:'+phone+(ios?'&':'?')+'body='+encodeURIComponent(text);
}
export function travelArrivalLabel(job){
 return job.status==='on_way'&&job.arrivalTime?'Předpokládaný příjezd '+job.arrivalTime+' · '+(job.arrivalDate||'').split('-').reverse().join('. '):'';
}

export function ownCloseoutPending(job,day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date())){return job.myCloseout?.date===day&&['pending','approved'].includes(job.myCloseout?.state)&&job.myTime?.active?.jobId!==job.id;}
// Suggest the next explicit action; never change a job without confirmation.
export function jobProgressAction(job,{canWrite=false,travelEnabled=true}={}){
 if(!canWrite||job.serviceApproval!=='confirmed'||ownCloseoutPending(job))return null;
 if(job.myTime&&['on_way','in_progress'].includes(job.status)){
  const own=job.myTime.active?.jobId===job.id?job.myTime.active:null;
  if(own&&['work','break'].includes(own.kind))return {kind:'closeout',label:'Ukončit dnešní práci',icon:'check'};
  if(own)return {kind:'time',action:'work',label:own.kind==='break'?'Pokračovat v práci':'Začít práci',icon:'clock'};
  if(travelEnabled)return {kind:'departure',label:'Vyjíždíme',icon:'navigate'};
  return {kind:'time',action:'work',label:'Začít práci',icon:'clock'};
 }
 if(job.status==='planned'&&travelEnabled)return {kind:'departure',label:'Vyjíždíme',icon:'navigate'};
 if(job.status==='on_way')return {kind:'status',status:'in_progress',label:'Začít práci',icon:'clock'};
 if(job.status==='in_progress')return {kind:'closeout',label:'Ukončit dnešní práci',icon:'check'};
 return null;
}
