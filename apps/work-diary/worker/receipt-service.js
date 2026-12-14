import {readEmailConfiguration,emailConfigurationHash} from './email-config.js';
import {subHash} from './subscriptions.js';

// Only a fingerprint goes into the offline request. The address and sender must
// still match the approved job contact when delivery is attempted.
export async function receiptContact(env,job,discipline){
 if(env.WORKSPACE_ORGANIZATION_DISCIPLINE&&discipline!==env.WORKSPACE_ORGANIZATION_DISCIPLINE)return null;
 const {config}=await readEmailConfiguration(env);
 if(!config)return null;
 const row=await env.DB.prepare(`SELECT c.id,c.email FROM jobs j JOIN customers c ON j.customer_id=c.id
   WHERE j.id=? AND j.deleted=0 AND j.discipline=? AND c.deleted=0 AND c.directory_archived=0
   AND (NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR EXISTS(SELECT 1 FROM customer_disciplines cd WHERE cd.customer_id=c.id AND cd.discipline=j.discipline))`).bind(job,discipline).first();
 if(!row||!row.email||!/^[^\s@]+@[^\s,;@]+\.\w+$/.test(row.email)||/[,;<>]/.test(row.email))return null;
 const fingerprint=await subHash(JSON.stringify([job,discipline,row.id,row.email,await emailConfigurationHash(config)]));
 return {fingerprint,email:row.email,config};
}
export function enqueueReceipt(db,op,job,discipline,fingerprint,now){
 return db.prepare('INSERT INTO receipt_deliveries(op,job,discipline,fingerprint,created) VALUES(?,?,?,?,?)').bind(op,job,discipline,fingerprint,now);
}
export async function deliverReceipts(env,send=fetch){
 const db=env.DB,d=env.WORKSPACE_ORGANIZATION_DISCIPLINE||null,now=Date.now();
 if(env._workspaceLicenseActive===false)return;
 const {results}=await db.prepare("SELECT * FROM receipt_deliveries WHERE state='pending' AND due<=? AND (? IS NULL OR discipline=?) ORDER BY due LIMIT 4").bind(now,d,d).all();
 for(const r of results){
  const lease=now+120000;
  const claim=await db.prepare("UPDATE receipt_deliveries SET attempts=attempts+1,due=? WHERE op=? AND state='pending' AND due<=?").bind(lease,r.op,now).run();
  if(!claim.meta.changes)continue;
  let state='failed';
  try{
   const contact=await receiptContact(env,r.job,r.discipline);
   if(contact?.fingerprint===r.fingerprint&&now-r.created<23*3600000&&r.attempts<5){
    const {results:parts}=await db.prepare("SELECT data FROM office_records WHERE operation_id=? AND job_id=? AND discipline=? AND kind='money' AND status='paid' AND json_extract(data,'$.jobPayment')=1 ORDER BY id").bind('jobpay-'+r.op,r.job,r.discipline).all();
    if(!parts.length)throw Error('missing receipt');
    const company=r.discipline==='garden'?'Dr. Garden':'Dr. Závlaha';
    const rows=parts.map(p=>JSON.parse(p.data)),money=n=>(n/100).toFixed(2).replace('.',',')+' Kč';
    const methods={cash:'Hotově',card:'Kartou',gateway:'Comgate',qr:'QR',bank:'Převod'};
    const text=['Potvrzení o přijetí platby',company,'jobpay-'+r.op,'Zakázka '+r.job,...rows.map(p=>[p.date,p.paymentTime,methods[p.method],money(p.amountMinor)].filter(Boolean).join(' · ')),'Přijato celkem '+money(rows.reduce((n,p)=>n+p.amountMinor,0)),'Toto potvrzení nenahrazuje daňový doklad.'].join('\n');
    state='pending';
    const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+contact.config.apiKey,'content-type':'application/json','idempotency-key':'receipt-'+r.fingerprint+'-'+r.op},body:JSON.stringify({from:contact.config.from,to:[contact.email],subject:'Potvrzení o přijetí platby · '+company,text})});
    if(response.ok)state='sent';
    else if(response.status<500&&![408,429].includes(response.status))state='failed';
   }
  }catch{ /* no automatic retry after a stale contact or an invalid receipt */ }
  if(r.attempts>=4&&state==='pending')state='failed';
  await db.prepare('UPDATE receipt_deliveries SET state=?,due=? WHERE op=? AND due=?').bind(state,now+60000*2**r.attempts,r.op,lease).run();
 }
}

// Run after the ledger insert in the same D1 batch. Never create a second income.
export function matchReceipt(db,op,job,discipline,actor,amount,now){
 const key='jobpay-'+op,event='auto-'+key;
 return [
  db.prepare(`INSERT INTO office_finance_events(id,record_id,actor_id,action,before_data,after_data,at)
   SELECT ?,id,?,'pay',json_object('status',status,'data',json(data)),json_object('status','settled','data',json_set(data,'$.paidMinor',json_extract(data,'$.amountMinor'))),?
   FROM office_finance WHERE job_id=? AND discipline=? AND kind='bill' AND status='open'
   AND json_extract(data,'$.direction')='income' AND json_extract(data,'$.invoice.currency')='CZK'
   AND json_extract(data,'$.amountMinor')-json_extract(data,'$.paidMinor')=?
   AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))
   AND (SELECT count(*) FROM office_finance WHERE job_id=? AND discipline=? AND kind='bill' AND status='open' AND json_extract(data,'$.direction')='income')=1`).bind(event,actor,now,job,discipline,amount,actor,job,discipline),
  db.prepare("UPDATE office_finance SET data=json_set(data,'$.paidMinor',json_extract(data,'$.amountMinor')),status='settled',version=version+1,operation_id=?,updated_at=? WHERE id=(SELECT record_id FROM office_finance_events WHERE id=?)").bind(key,now,event),
  db.prepare("UPDATE office_records SET data=json_set(data,'$.financeId',(SELECT record_id FROM office_finance_events WHERE id=?)),version=version+1 WHERE operation_id=? AND job_id=? AND discipline=? AND EXISTS(SELECT 1 FROM office_finance_events WHERE id=?)").bind(event,key,job,discipline,event)
 ];
}
