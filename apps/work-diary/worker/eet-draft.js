// One ledger operation may contain several payment lines. A draft is only
// a technical candidate. Neither tax applicability nor submission is implied.
export function eetDrafts(rows){
 const groups=new Map();
 for(const row of rows){
  const key=row.operation_id||row.id;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 return [...groups].map(([operationId,lines])=>{
  const issues=new Set(),times=new Set();
  let amountMinor=0,depositMinor=0,redeemMinor=0;
  for(const row of lines){
   const d=JSON.parse(row.data);
   if(!row.operation_id||row.job_id!==lines[0].job_id||row.discipline!==lines[0].discipline)issues.add('scope');
   if(!Number.isSafeInteger(d.amountMinor)||d.amountMinor<=0)issues.add('amount');
   else amountMinor+=d.amountMinor;
   depositMinor+=d.depositMinor||0;redeemMinor+=d.redeemMinor||0;
   if(!d.jobPayment||d.direction!=='income'||row.kind!=='money'||row.status!=='paid')issues.add('source');
   if(d.method!=='cash'){
    if(!['card','bank','qr','gateway'].includes(d.method)||!['onsite','remote'].includes(d.contactMode))issues.add('contact');
    else if(d.contactMode==='remote')issues.add('remote_review');
   }
   if(!Number.isSafeInteger(d.paidAt)||d.paidAt<=0||d.paidAt>8640000000000000||d.paidAt%1000||
      new Date(d.paidAt).toLocaleString('sv-SE',{timeZone:'Europe/Prague'})!==d.date+' '+d.paymentTime)issues.add('time');
   else times.add(d.paidAt);
  }
  if(times.size>1)issues.add('different_times');
  if(!Number.isSafeInteger(amountMinor)||amountMinor>9999999999)issues.add('amount');
  const candidate=issues.size?null:{
   dat_trzby:new Date([...times][0]).toISOString().replace('.000Z','Z'),
   celk_trzba:Math.floor(amountMinor/100)+'.'+String(amountMinor%100).padStart(2,'0')
  };
  return {operationId,...(depositMinor?{depositMinor}:{}),...(redeemMinor?{redeemMinor}:{}),paymentIds:lines.map(row=>row.id),issues:[...issues],candidate};
 });
}

// Part of the same D1 batch as the ledger. Only new payments enter the
// outbox. No scheduled task or HTTP route can release these rows.
export function eetHoldStatement(db,op,job,now,rows){
 const [draft]=eetDrafts(rows);
 return db.prepare('INSERT INTO eet_outbox(operation_id,job_id,discipline,created_at,state,draft) VALUES(?,?,?,?,?,?)')
  .bind(op,job.id,job.discipline,now,draft.candidate?'held':'review',JSON.stringify(draft));
}

// EET_popis_polozek_datove_zpravy, §2 Záloha a doplatek, pp. 29–30.
// For a specific job, only fresh money is included in celk_trzba on each
// occasion. Do not use the wallet/limited-network fields for a job advance.
export async function eetBalance(env,job){
 const row=await env.DB.prepare('SELECT COALESCE(sum(delta),0) balance FROM eet_advances WHERE job_id=? AND discipline=?').bind(job.id,job.discipline).first();
 return row?.balance||0;
}
export function eetAdvance(env,job,b,payload,fail){
 const purpose=b.paymentPurpose||'payment',use=b.redeemMinor??0;
 if(!['payment','deposit','settlement'].includes(purpose)||!Number.isSafeInteger(use)||use<0||use>9999999999||purpose==='deposit'&&use||purpose==='settlement'&&!use)fail(400,'Neplatná záloha nebo zúčtování.');
 const deposit=purpose==='deposit';
 const delta=deposit?payload.payments.reduce((sum,p)=>sum+p.amountMinor,0):-use;
 if(delta>9999999999)fail(400,'Neplatná záloha nebo zúčtování.');
 if(delta){payload.paymentPurpose=deposit?'deposit':'settlement';payload.redeemMinor=use;}
 return {
  line:index=>deposit?{depositMinor:payload.payments[index].amountMinor}:use&&!index?{redeemMinor:use}:{},
  // The balance constraint is evaluated inside the existing idempotent batch.
  statements:(op,now)=>delta?[env.DB.prepare('INSERT INTO eet_advances(op,job_id,discipline,delta,created) VALUES(?,?,?,?,?)').bind(op,job.id,job.discipline,delta,now)]:[]
 };
}
