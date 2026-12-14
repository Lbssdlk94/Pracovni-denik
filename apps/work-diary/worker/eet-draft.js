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
  let amountMinor=0;
  for(const row of lines){
   const d=JSON.parse(row.data);
   if(!row.operation_id||row.job_id!==lines[0].job_id||row.discipline!==lines[0].discipline)issues.add('scope');
   if(!Number.isSafeInteger(d.amountMinor)||d.amountMinor<=0)issues.add('amount');
   else amountMinor+=d.amountMinor;
   if(!d.jobPayment||d.direction!=='income'||row.kind!=='money'||row.status!=='paid')issues.add('source');
   if(d.method!=='cash'){
    if(!['card','bank'].includes(d.method)||!['onsite','remote'].includes(d.contactMode))issues.add('contact');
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
  return {operationId,paymentIds:lines.map(row=>row.id),issues:[...issues],candidate};
 });
}

// Part of the same D1 batch as the ledger. Only new payments enter the
// outbox. No scheduled task or HTTP route can release these rows.
export function eetHoldStatement(db,op,job,now,rows){
 const [draft]=eetDrafts(rows);
 return db.prepare('INSERT INTO eet_outbox(operation_id,job_id,discipline,created_at,state,draft) VALUES(?,?,?,?,?,?)')
  .bind(op,job.id,job.discipline,now,draft.candidate?'held':'review',JSON.stringify(draft));
}
