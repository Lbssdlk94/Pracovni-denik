import {officeScope,officeManager,officeAll,officeOne,officeDate,officeToday} from './team-office.js';
import {workspaceJobScope} from './workspace-policy.js';
import {subHash} from './subscriptions.js';

function eetReportTotals(rows){
 const empty=()=>({cash:0,card:0,bank:0,qr:0,gateway:0,other:0});
 const methods=empty(),workers=new Map(),days=new Map();
 let total=0;
 for(const r of rows){
  const key=Object.hasOwn(methods,r.method)?r.method:'other';
  const w=workers.get(r.owner)||{id:r.owner,name:r.name,total:0,...empty()};
  methods[key]+=r.amount;w[key]+=r.amount;w.total+=r.amount;total+=r.amount;
  workers.set(r.owner,w);days.set(r.date,(days.get(r.date)||0)+r.amount);
 }
 return {total,count:rows.length,methods,workers:Array.from(workers.values()).sort((a,b)=>b.total-a.total),days:Array.from(days,([date,total])=>({date,total}))};
}

export function eetAccountingCsv(rows,entries){
 // Keep the cash ledger and fiscal corrections in separate columns.
 const clean=v=>{
  const s=String(v??'');
  return '"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
 };
 const lines=[['Datum','Obor','Zakázka','Pracovník','Operace','Způsob','Přijato Kč','Typ EET','Částka EET Kč','Stav EET','POK','Důvod','Záloha Kč','Čerpání Kč']];
 const amount=n=>(n/100).toFixed(2).replace('.',',');
 const method={cash:'Hotově',card:'Kartou',bank:'Převod',qr:'QR',gateway:'Comgate'};
 const sent=new Set(entries.map(e=>e.op));
 for(const r of rows)lines.push([r.date,r.discipline,r.title,r.name,r.op,method[r.method]||r.method,amount(r.amount),'','',sent.has(r.op)?'':r.initial||'','','',r.deposit?amount(r.deposit):'',r.redeem?amount(r.redeem):'']);
 for(const e of entries)lines.push([e.occurred,e.discipline,e.title,e.name,e.op,'','',e.kind,amount(e.amount),e.state,e.pok,e.reason,'','']);
 return '\ufeff'+lines.map(row=>row.map((v,i)=>[6,8,12,13].includes(i)&&/^-?\d+,\d\d$/.test(v)?v:clean(v)).join(';')).join('\r\n');
}

export async function eetReport(request,env,m,h){
 const {fail,json}=h;
 if(!officeManager(m)||request.headers.has('x-work-diary-preview-role'))fail(403,'Platby nejsou v této roli dostupné.');
 const post=request.method==='POST';
 if(!post&&request.method!=='GET')fail(405,'Nepodporovaná operace platby.');
 const url=new URL(request.url),b=post?await h.body(request,2000):{},period=post?b.period:url.searchParams.get('period');
 if(typeof period!=='string'||!/^\d{4}-\d\d(-\d\d)?$/.test(period))fail(400,'Neplatné datum.');
 officeDate(period.length===7?period+'-01':period,fail);
 const s=officeScope(m),where=s.sql+' AND '+workspaceJobScope('j'),args=[...s.args,m.user_id];
 const fresh=async()=>{if((await officeOne(env,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role!==m.role)fail(403,'Platby nejsou v této roli dostupné.');};
 await fresh();
 const rows=await officeAll(env,`SELECT r.id,r.owner_id owner,coalesce(u.name,r.owner_id) name,r.discipline,j.title,
  substr(r.operation_id,8) op,json_extract(r.data,'$.date') date,json_extract(r.data,'$.method') method,
  json_extract(r.data,'$.amountMinor') amount,json_extract(r.data,'$.depositMinor') deposit,json_extract(r.data,'$.redeemMinor') redeem,o.state initial
  FROM office_records r JOIN jobs j ON j.id=r.job_id LEFT JOIN members u ON u.user_id=r.owner_id
  LEFT JOIN eet_outbox o ON o.operation_id=substr(r.operation_id,8)
  WHERE r.kind='money' AND r.status='paid' AND json_extract(r.data,'$.direction')='income'
  AND json_extract(r.data,'$.jobPayment')=1 AND json_extract(r.data,'$.date') LIKE ? AND ${where}
  ORDER BY date,r.id`,period+'%',...args);
 const report=eetReportTotals(rows),closures=[];
 for(const discipline of new Set(rows.map(r=>r.discipline))){
  const lines=rows.filter(r=>r.discipline===discipline);
  const fingerprint=await subHash(JSON.stringify(lines.map(r=>[r.id,r.date,r.method,r.amount,r.owner])));
  const history=await officeAll(env,`SELECT c.fingerprint,c.created,c.snapshot,coalesce(u.name,c.actor) actor FROM eet_closures c LEFT JOIN members u ON u.user_id=c.actor WHERE c.period=? AND c.discipline=? ORDER BY c.id DESC LIMIT 10`,period,discipline);
  closures.push({discipline,fingerprint,closed:history[0]?.fingerprint===fingerprint,history:history.map(x=>({actor:x.actor,created:x.created,total:JSON.parse(x.snapshot).total}))});
 }
 await fresh();
 if(post){
  const match=closures.find(c=>c.discipline===b.discipline&&c.fingerprint===b.fingerprint);
  if(!match||period>officeToday().slice(0,period.length)||b.confirm!==true)fail(409,'Záznam se změnil. Obnovte přehled.');
  const snapshot=eetReportTotals(rows.filter(r=>r.discipline===b.discipline));
  await env.DB.prepare(`INSERT INTO eet_closures(period,discipline,fingerprint,snapshot,actor,created)
   SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=?)
   AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')
   ON CONFLICT(period,discipline,fingerprint) DO NOTHING`).bind(period,b.discipline,b.fingerprint,JSON.stringify(snapshot),m.user_id,Date.now(),m.user_id,m.role).run();
  const saved=await officeOne(env,'SELECT id FROM eet_closures WHERE period=? AND discipline=? AND fingerprint=?',period,b.discipline,b.fingerprint);
  if(!saved)fail(403,'Platby nejsou v této roli dostupné.');
  return json({id:saved.id});
 }
 if(url.searchParams.get('export')==='1'){
  // Selection follows the original receipt date, like the EET panel.
  const entries=await officeAll(env,`SELECT d.seq,d.op,d.kind,d.amount,d.occurred,d.pok,d.reason,d.state,r.discipline,j.title,coalesce(u.name,d.actor) name
   FROM eet_outbox r JOIN jobs j ON j.id=r.job_id JOIN eet_submissions d ON d.op=r.operation_id
   LEFT JOIN members u ON u.user_id=d.actor WHERE ${where} AND EXISTS(SELECT 1 FROM office_records p WHERE p.operation_id='jobpay-'||r.operation_id AND json_extract(p.data,'$.date') LIKE ?) ORDER BY d.seq`,...args,period+'%');
  const ids=new Set(rows.map(r=>r.op));
  report.csv=eetAccountingCsv(rows,entries.filter(e=>ids.has(e.op)));
  await fresh();
 }
 const reconciliation=await reconcileEet(env,period,where,args);
 await fresh();
 return json({...report,closures,reconciliation});
}

// Compare complete operations, even when individual payment lines span two dates.
async function reconcileEet(env,period,where,args){
 const rows=await officeAll(env,`WITH money AS (
  SELECT substr(r.operation_id,8) op,r.job_id,r.discipline,j.title,
   sum(json_extract(r.data,'$.amountMinor')) total,
   sum(CASE WHEN json_extract(r.data,'$.method')='gateway' THEN json_extract(r.data,'$.amountMinor') ELSE 0 END) gateway
  FROM office_records r JOIN jobs j ON j.id=r.job_id WHERE r.kind='money' AND r.status='paid'
   AND json_extract(r.data,'$.direction')='income' AND json_extract(r.data,'$.jobPayment')=1 AND ${where}
  GROUP BY r.operation_id,r.job_id,r.discipline HAVING max(json_extract(r.data,'$.date') LIKE ?)=1
 ), fiscal AS (
  SELECT op,sum(CASE WHEN state='confirmed' THEN amount ELSE 0 END) net,
    sum(state='confirmed') confirmations,sum(state<>'confirmed') waiting FROM eet_submissions GROUP BY op
 )
 SELECT m.*,o.state initial,f.net,f.confirmations,f.waiting,c.amount_minor paid,c.state gatewayState,
  (SELECT coalesce(sum(amount),0) FROM gateway_refunds WHERE payment=c.id AND state<>'rejected') refunds
 FROM money m LEFT JOIN eet_outbox o ON o.operation_id=m.op AND o.job_id=m.job_id AND o.discipline=m.discipline
 LEFT JOIN fiscal f ON f.op=m.op LEFT JOIN comgate_payments c ON c.id=m.op AND c.discipline=m.discipline AND c.job_id=m.job_id AND c.mode='live'`,...args,period+'%');
 const discrepancies=[];
 let awaiting=0;
 for(const r of rows){
  const reasons=[];
  if(!r.initial)reasons.push('missing');
  if(r.waiting||!r.confirmations)awaiting++;
  if(r.confirmations&&!r.waiting&&r.net!==r.total)reasons.push('fiscal');
  if((r.gateway||r.paid)&&(r.gatewayState!=='paid'||r.gateway!==r.paid))reasons.push('gateway');
  if(r.refunds)reasons.push('refund');
  if(reasons.length)discrepancies.push({...r,reasons});
 }
 const orphan=await officeAll(env,`SELECT r.id op,r.discipline,j.title,r.checked_at,r.amount_minor paid FROM comgate_payments r
  JOIN jobs j ON j.id=r.job_id WHERE r.mode='live' AND r.state='paid' AND ${where}
  AND NOT EXISTS(SELECT 1 FROM office_records p WHERE p.operation_id='jobpay-'||r.id AND p.job_id=r.job_id AND p.discipline=r.discipline AND p.status='paid' AND json_extract(p.data,'$.jobPayment')=1)`,...args);
 for(const row of orphan)if(new Date(row.checked_at).toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}).startsWith(period))discrepancies.push({...row,total:0,reasons:['gateway']});
 return {awaiting,discrepancies};
}
