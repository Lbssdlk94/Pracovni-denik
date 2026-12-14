import {receiptContact,enqueueReceipt,matchReceipt} from './receipt-service.js';
import {cgPaid,comgateMode,handleComgate} from './comgate.js';
import {eetReport} from './eet-report.js';
import {handleEetSettings} from './eet-settings.js';
import {eetAuto,eetPanel,runEet} from './eet-service.js';
import {eetDrafts,eetHoldStatement,eetAdvance,eetBalance} from './eet-draft.js';
import {officeOne,officeAll,officeManager,officeScope,officeDiscipline,officeJob,officeDate,officeToday,officeMoney} from './team-office.js';
import {workspaceJobScope} from './workspace-policy.js';
import {subHash} from './subscriptions.js';
import {chargeTotal} from '../web/form-charge-model.js';
import {materialTotals} from '../web/material-model.js';

const jobPaymentRoles=['owner','administrator','admin','worker'];
const jobPaymentManagers="'owner','administrator','admin'";
const jobPaymentWritable="'owner','administrator','admin','worker'";
const tag="r.kind='money' AND r.status='paid' AND json_extract(r.data,'$.direction')='income' AND json_extract(r.data,'$.jobPayment')=1";
const data=r=>JSON.parse(r.data);
const ownerName=r=>r.owner_name||r.owner_id;
// Never infer a receipt time from the ledger write timestamp. Resolve Prague
// civil time explicitly, including the missing/repeated hour at DST changes.
function paymentContext(p,date,fail){
 const result={};
 if(p.method==='qr'){
  if(p.contactMode!=null&&p.contactMode!=='onsite')fail(400,'Neplatný způsob kontaktu při platbě.');
  result.contactMode='onsite';
 }
 if(p.contactMode!=null){
  if(p.method==='cash'||!['onsite','remote'].includes(p.contactMode))fail(400,'Neplatný způsob kontaktu při platbě.');
  result.contactMode=p.contactMode;
 }
 if(p.paymentTime!=null){
  if(typeof p.paymentTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(p.paymentTime))fail(400,'Neplatný čas přijetí platby.');
  const time=p.paymentTime.length===5?p.paymentTime+':00':p.paymentTime;
  const local=date+' '+time;
  const matches=['+01:00','+02:00'].map(offset=>Date.parse(date+'T'+time+offset))
   .filter(t=>new Date(t).toLocaleString('sv-SE',{timeZone:'Europe/Prague'})===local);
  if(matches.length!==1||matches[0]>Date.now())fail(400,'Čas platby je v budoucnu nebo při změně času není jednoznačný. Zkontrolujte jej nebo pole ponechte prázdné.');
  result.paymentTime=time;
  result.paidAt=matches[0];
 }
 return result;
}
function eetPreparation(d){
 return {mode:'preview',contact:d.method==='cash'?'cash':d.contactMode||'unknown',time:d.paymentTime||null};
}
const paymentDTO=(r,manager)=>{const d=data(r);return {id:r.id,operationId:r.operation_id,paymentTime:d.paymentTime||null,purpose:d.depositMinor?'deposit':d.redeemMinor?'settlement':null,redeemMinor:d.redeemMinor||0,jobId:r.job_id,discipline:r.discipline,ownerId:r.owner_id,ownerName:ownerName(r),amountMinor:d.amountMinor,method:d.method,terminalId:d.terminalId||null,date:d.date,receivedAt:d.receivedAt,...(manager?{eet:eetPreparation(d)}:{}),formId:d.formId||null,financeId:d.financeId||null};};
// A technician hands over their own cash; a manager may record receipt on their behalf.
// The opposite party, never the author, confirms. This also covers legacy pending records.
const mayConfirmCash=(m,r)=>r.status==='pending'&&r.created_by!==m.user_id&&(r.created_by===r.owner_id?officeManager(m):r.owner_id===m.user_id);
const handoverDTO=(r,m)=>({id:r.id,ownerId:r.owner_id,ownerName:ownerName(r),discipline:r.discipline,amountMinor:r.amount_minor,note:r.note,status:r.status,createdAt:r.created_at,createdBy:r.created_by,createdByName:r.created_by_name||r.created_by,confirmedAt:r.confirmed_at,confirmedBy:r.confirmed_by,confirmedByName:r.confirmed_by_name||r.confirmed_by,confirmationParty:r.created_by===r.owner_id?'management':'technician',canConfirm:mayConfirmCash(m,r)});
const terminalDTO=r=>({id:r.id,ownerId:r.owner_id,ownerName:ownerName(r),discipline:r.discipline,terminalId:r.terminal_id,date:r.date,expectedMinor:r.expected_minor,actualMinor:r.actual_minor,differenceMinor:r.actual_minor-r.expected_minor,note:r.note,status:'confirmed',createdAt:r.created_at,confirmedBy:r.created_by});
const ownKey=(owner,discipline,terminal='')=>JSON.stringify([owner,discipline,terminal]);
const liveRole="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ("+jobPaymentWritable+")) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
const liveManager="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ("+jobPaymentManagers+")) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
const liveJob="EXISTS(SELECT 1 FROM jobs j WHERE j.id=? AND j.deleted=0 AND (j.discipline=? OR j.discipline IS NULL) AND "+workspaceJobScope()+")";
const availableDiscipline="(NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR EXISTS(SELECT 1 FROM workspace_organizations oo JOIN workspace_organization_policies pp ON pp.organization_id=oo.id WHERE oo.discipline=? AND pp.active=1 AND pp.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000))";
const jobPrefix=id=>'job-form:'+id+':';
const uniqueId=(v,h)=>{const id=h.validId(v);if(id.length>60)h.fail(400,'Identifikátor operace je příliš dlouhý.');return id;};
function ensureDate(v,fail){const date=officeDate(v,fail);if(date>officeToday())fail(400,'Skutečná platba nebo uzávěrka nesmí být v budoucnu.');return date;}
function bodyObject(b,fail){if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Neplatné údaje platby.');return b;}
function positiveMinor(n,fail){return officeMoney(n,fail);}
function terminalId(value,cleanText,fail){const id=cleanText(value||'',80,true);if(!id)fail(400,'Zadejte označení terminálu.');return id;}
async function readActor(env,m,fail){if((await officeOne(env,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role!==m.role)fail(403,'Oprávnění se změnila. Obnovte přístup.');}
async function scopedJob(env,m,id,fail){
 const j=await officeOne(env,'SELECT j.* FROM jobs j WHERE j.id=? AND j.deleted=0 AND '+workspaceJobScope(),id,m.user_id);
 if(!j)fail(404,'Zakázka není dostupná.');
 const discipline=await officeDiscipline(env,m,{discipline:j.discipline||'irrigation'},fail);
 await officeJob(env,m,id,discipline,fail);return {...j,discipline};
}
async function formsForJob(env,jobId){
 return (await officeAll(env,'SELECT key,value,version FROM settings WHERE key>=? AND key<?',jobPrefix(jobId),jobPrefix(jobId)+'~')).map(r=>({...data({data:r.value}),dbVersion:r.version,key:r.key})).filter(d=>['working','internal'].includes(d.template?.kind)&&d.id&&d.jobId===jobId);
}
// A final working report can be a second copy or a distinct visit. Until management
// sets an authoritative contract price, never assume that multiple totals can be added.
export function jobPaymentReportAssessment(forms){
 const approved=forms.filter(d=>d.template?.kind==='working'&&['approved','sent','archived'].includes(d.reviewState));
 if(!approved.length)return {priceMinor:null,reviewReason:null};
 if(approved.length!==1)return {priceMinor:null,reviewReason:'multipleWorkingReports'};
 try{
  const d=approved[0],lines=t=>d.template.questions.filter(q=>q.type===t).flatMap(q=>d.answers?.[q.id]||[]);
  const materials=materialTotals(lines('materials'));if(materials.some(t=>t.currency!=='CZK'))return {priceMinor:null,reviewReason:'unreadableWorkingReport'};
  const amount=chargeTotal([...lines('labor'),...lines('travel')])+(materials[0]?.amount||0);
  if(Number.isSafeInteger(amount)&&amount>=0)return {priceMinor:amount,reviewReason:null};
 }catch{}
 return {priceMinor:null,reviewReason:'unreadableWorkingReport'};
}
export function jobPaymentReportPrice(forms){return jobPaymentReportAssessment(forms).priceMinor;}
async function jobView(env,m,job,fail){
 const scope=officeScope(m),manager=officeManager(m),forms=await formsForJob(env,job.id);
 // scopedJob has already checked the assigned job, discipline and feature. Only the
 // total payable and aggregate receipts for this exact job are shared with its technician,
 // never a colleague's payment history or individual invoice/contract details.
 const jobMoneyScope=officeScope({...m,role:'admin'});
 const rows=await officeAll(env,"SELECT r.*,p.name owner_name FROM office_records r LEFT JOIN members p ON p.user_id=r.owner_id WHERE r.job_id=? AND "+tag+" AND "+scope.sql+" ORDER BY r.created_at DESC,r.id",job.id,...scope.args);
 const held=manager?await officeAll(env,'SELECT operation_id,state FROM eet_outbox WHERE job_id=? AND discipline=?',job.id,job.discipline):[];
 const states=new Map(held.map(r=>['jobpay-'+r.operation_id,r.state]));
 const paid=await officeOne(env,"SELECT COALESCE(SUM(json_extract(r.data,'$.amountMinor')),0) amount FROM office_records r WHERE r.job_id=? AND (r.discipline=? OR r.discipline IS NULL) AND r.kind='money' AND r.status='paid' AND json_extract(r.data,'$.direction')='income' AND "+jobMoneyScope.sql,job.id,job.discipline,...jobMoneyScope.args);
 let price=null,priceSource=null,reviewReason=null,invoiceOutstandingMinor=0,invoices=[];
 const contract=await officeOne(env,"SELECT r.data FROM office_finance r WHERE r.kind='contract' AND r.status<>'void' AND r.job_id=? AND (r.discipline=? OR r.discipline IS NULL) AND "+jobMoneyScope.sql,job.id,job.discipline,...jobMoneyScope.args);
 if(contract){const d=data(contract);price=d.priceMinor+(d.extras||[]).reduce((n,x)=>n+x.amountMinor,0);priceSource='contract';}else{const assessment=jobPaymentReportAssessment(forms);price=assessment.priceMinor;reviewReason=manager?assessment.reviewReason:null;priceSource=price===null?null:'workingReport';}
 if(manager){
  const bills=await officeAll(env,"SELECT r.* FROM office_finance r WHERE r.kind='bill' AND r.status<>'void' AND r.job_id=? AND json_extract(r.data,'$.direction')='income' AND "+scope.sql+" ORDER BY r.created_at DESC",job.id,...scope.args);
  invoices=bills.map(r=>{const d=data(r),remainingMinor=Math.max(0,d.amountMinor-d.paidMinor);return {id:r.id,title:d.title,amountMinor:d.amountMinor,paidMinor:d.paidMinor,remainingMinor,version:r.version,status:r.status,reference:d.reference||'',issued:!!d.invoice};});
  invoiceOutstandingMinor=invoices.reduce((n,r)=>n+r.remainingMinor,0);
 }
 await readActor(env,m,fail);await officeJob(env,m,job.id,job.discipline,fail);
 const contact=await receiptContact(env,job.id,job.discipline);
 const mail=await officeAll(env,'SELECT op,state FROM receipt_deliveries WHERE job=? AND discipline=?',job.id,job.discipline);
 const mailStates=new Map(mail.map(r=>['jobpay-'+r.op,r.state]));
 return {receiptToken:contact?.fingerprint||null,gatewayPayments:manager?await cgPaid(env,job):[],depositBalanceMinor:await eetBalance(env,job),comgateMode:comgateMode(env,job.discipline),job:{id:job.id,title:job.title,discipline:job.discipline,customerName:job.customer_name||''},canManage:manager,...(manager?{eetDrafts:eetDrafts(rows).map(d=>({...d,queueState:states.get(d.operationId)||null}))}:{}),items:rows.map(row=>({...paymentDTO(row,manager),mail:mailStates.get(row.operation_id)||null})),summary:{priceMinor:price,priceSource,reviewReason,paidMinor:paid.amount,remainingMinor:price===null?null:Math.max(0,price-paid.amount),unbilledMinor:!manager||price===null?null:Math.max(0,price-paid.amount-invoiceOutstandingMinor),invoiceOutstandingMinor:manager?invoiceOutstandingMinor:null},forms:forms.map(d=>({id:d.id,title:d.template.name})),invoices};
}
async function actionReplay(env,m,id,kind,hash,fail){
 const row=await officeOne(env,'SELECT * FROM job_payment_actions WHERE id=?',id);
 if(!row)return false;
 if(row.actor_id!==m.user_id||row.kind!==kind||row.hash!==hash)fail(409,'Identifikátor už patří jiné finanční operaci.');
 return true;
}
async function actionBatch(env,m,op,kind,payload,guard,args,statements,fail){
 const hash=await subHash(JSON.stringify(payload));
 if(await actionReplay(env,m,op,kind,hash,fail))return true;
 const now=Date.now();
 try{await env.DB.batch([env.DB.prepare("INSERT INTO job_payment_actions(id,kind,actor_id,hash,created_at,valid) VALUES(?,?,?,?,?,CASE WHEN "+guard+" THEN 1 ELSE 0 END)").bind(op,kind,m.user_id,hash,now,...args),...statements]);}
 catch(e){if(await actionReplay(env,m,op,kind,hash,fail))return true;if(/constraint|job payment ledger immutable|terminal day already confirmed/i.test(e.message||''))fail(409,'Finanční záznam, oprávnění nebo uzávěrka se změnily. Nic se neuložilo.');throw e;}
 return false;
}
async function savePayments(request,env,m,h){
 const {fail,json,body,validId,cleanText}=h,b=bodyObject(await body(request,30000),fail),op=uniqueId(b.operationId,h),job=await scopedJob(env,m,validId(b.jobId),fail),manager=officeManager(m);
 if((b.paymentActor&&b.paymentActor!==m.user_id)||(b.paymentInstallation&&b.paymentInstallation!==env.INSTALLATION_ID))fail(403,'Oprávnění se změnila. Obnovte přístup.');
 if(!Array.isArray(b.payments)||!b.payments.length||b.payments.length>12)fail(400,'Zadejte jednu až dvanáct dílčích plateb.');
 const payload={jobId:job.id,payments:b.payments.map(input=>{
  const p=bodyObject(input,fail);if(!['cash','card','bank','qr'].includes(p.method))fail(400,'Vyberte skutečně přijatou platbu.');
  if(p.method==='bank'&&!manager)fail(403,'Bankovní úhradu eviduje vedení.');
  const amountMinor=positiveMinor(p.amountMinor,fail),date=ensureDate(p.date,fail),terminal=p.method==='card'?terminalId(p.terminalId,cleanText,fail):null,formId=p.formId?validId(p.formId):null,invoiceId=p.invoiceId?validId(p.invoiceId):null;
  if(invoiceId&&!manager)fail(403,'Úhradu faktury přiřazuje správce.');
  return {method:p.method,amountMinor,date,terminalId:terminal,formId,invoiceId,...paymentContext(p,date,fail)};
 })};
 const advance=await eetAdvance(env,job,b,payload,fail);
 if(b.receiptToken){
  if(!/^[a-f0-9]{64}$/.test(b.receiptToken))fail(400,'Neplatný příjemce.');
  payload.receiptToken=b.receiptToken;
 }
 if(manager&&b.matchBill===true&&!payload.paymentPurpose&&!payload.payments.some(p=>p.invoiceId))payload.matchBill=true;
 const hash=await subHash(JSON.stringify(payload));
 if(await actionReplay(env,m,op,'payment',hash,fail))return json({...await jobView(env,m,job,fail),replayed:true});
 const forms=await formsForJob(env,job.id),invoiceRows=new Map(),predicates=[liveRole,liveJob,availableDiscipline],args=[m.user_id,m.role,job.id,job.discipline,m.user_id,job.discipline],stmts=[],now=Date.now();
 const outboxRows=[];
 for(const [idx,p] of payload.payments.entries()){
  if(p.formId){const form=forms.find(d=>d.id===p.formId);if(!form)fail(404,'Výkaz nepatří k této zakázce.');predicates.push('EXISTS(SELECT 1 FROM settings WHERE key=? AND version=?)');args.push(form.key,form.dbVersion);}
  if(p.method==='card'){predicates.push('NOT EXISTS(SELECT 1 FROM job_terminal_closures WHERE owner_id=? AND discipline=? AND terminal_id=? AND date=?)');args.push(m.user_id,job.discipline,p.terminalId,p.date);}
  if(p.invoiceId){
   let entry=invoiceRows.get(p.invoiceId);
   if(!entry){const scope=officeScope(m),bill=await officeOne(env,"SELECT r.* FROM office_finance r WHERE r.id=? AND r.job_id=? AND r.discipline=? AND r.kind='bill' AND r.status='open' AND json_extract(r.data,'$.direction')='income' AND "+scope.sql,p.invoiceId,job.id,job.discipline,...scope.args);if(!bill)fail(404,'Otevřená pohledávka nepatří k této zakázce.');entry={bill,before:data(bill),sum:0};invoiceRows.set(p.invoiceId,entry);}
   entry.sum+=p.amountMinor;if(entry.sum>entry.before.amountMinor-entry.before.paidMinor)fail(400,'Úhrada převyšuje zbývající částku faktury.');
  }
  const paymentId='jobpay-'+op+'-'+idx,entry={...advance.line(idx),title:'Úhrada zakázky: '+job.title,direction:'income',amountMinor:p.amountMinor,date:p.date,category:'services',jobPayment:true,method:p.method,terminalId:p.terminalId,receivedAt:now,...(p.paymentTime?{paymentTime:p.paymentTime,paidAt:p.paidAt}:{}),...(p.contactMode?{contactMode:p.contactMode}:{}),formId:p.formId,...p.invoiceId?{financeId:p.invoiceId}:{}};
  outboxRows.push({id:paymentId,operation_id:'jobpay-'+op,job_id:job.id,discipline:job.discipline,kind:'money',status:'paid',data:JSON.stringify(entry)});
  stmts.push(env.DB.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,job_id,status,data,version,created_at,updated_at,updated_by,operation_id) VALUES(?,'money',?,?,?,'paid',?,1,?,?,?,?)").bind(paymentId,m.user_id,job.discipline,job.id,JSON.stringify(entry),now,now,m.user_id,'jobpay-'+op));
  stmts.push(env.DB.prepare("INSERT INTO office_events(id,record_id,actor_id,action,at,after_data) VALUES(?,?,?,'job_payment',?,?)").bind('jobpay-'+op+'-'+idx,paymentId,m.user_id,now,JSON.stringify({status:'paid',data:entry})));
 }
 for(const [id,item] of invoiceRows){
  predicates.push("EXISTS(SELECT 1 FROM office_finance WHERE id=? AND version=? AND status='open')");args.push(id,item.bill.version);
  const next={...item.before,paidMinor:item.before.paidMinor+item.sum},status=next.paidMinor===next.amountMinor?'settled':'open';
  stmts.push(env.DB.prepare('UPDATE office_finance SET data=?,status=?,version=version+1,updated_at=?,operation_id=? WHERE id=? AND version=?').bind(JSON.stringify(next),status,now,'jobpay-'+op,id,item.bill.version));
  stmts.push(env.DB.prepare("INSERT INTO office_finance_events(id,record_id,actor_id,action,before_data,after_data,at) VALUES(?,?,?,'pay',?,?,?)").bind('jobpay-'+op+'-'+id,id,m.user_id,JSON.stringify({status:item.bill.status,data:item.before}),JSON.stringify({status,data:next}),now));
 }
 stmts.push(...advance.statements(op,now));
 const [draft]=eetDrafts(outboxRows);
 stmts.push(eetHoldStatement(env.DB,op,job,now,outboxRows));
 if(payload.receiptToken)stmts.push(enqueueReceipt(env.DB,op,job.id,job.discipline,payload.receiptToken,now));
 if(payload.matchBill)stmts.push(...matchReceipt(env.DB,op,job.id,job.discipline,m.user_id,payload.payments.reduce((n,p)=>n+p.amountMinor,0),now));
 const dispatch=eetAuto(env,op,job.discipline,draft,m.user_id,now);
 if(dispatch)stmts.push(dispatch);
 const replayed=await actionBatch(env,m,op,'payment',payload,predicates.join(' AND '),args,stmts,fail);
 if(dispatch&&!replayed)h.waitUntil?.(runEet(env));
 return json({...await jobView(env,m,job,fail),replayed});
}
async function cashView(env,m,fail){
 const scope=officeScope(m),entries=await officeAll(env,"SELECT r.owner_id,r.discipline,p.name owner_name,SUM(json_extract(r.data,'$.amountMinor')) amount FROM office_records r LEFT JOIN members p ON p.user_id=r.owner_id WHERE "+tag+" AND json_extract(r.data,'$.method')='cash' AND "+scope.sql+" GROUP BY r.owner_id,r.discipline,p.name",...scope.args);
 const rows=await officeAll(env,'SELECT r.*,p.name owner_name,creator.name created_by_name,confirmer.name confirmed_by_name FROM job_cash_handovers r LEFT JOIN members p ON p.user_id=r.owner_id LEFT JOIN members creator ON creator.user_id=r.created_by LEFT JOIN members confirmer ON confirmer.user_id=r.confirmed_by WHERE '+scope.sql+' ORDER BY r.created_at DESC,r.id',...scope.args),balances=new Map();
 for(const e of entries)balances.set(ownKey(e.owner_id,e.discipline),{ownerId:e.owner_id,ownerName:ownerName(e),discipline:e.discipline,receivedMinor:e.amount,confirmedMinor:0,pendingMinor:0});
 for(const r of rows){const key=ownKey(r.owner_id,r.discipline),e=balances.get(key)||{ownerId:r.owner_id,ownerName:ownerName(r),discipline:r.discipline,receivedMinor:0,confirmedMinor:0,pendingMinor:0};e[r.status==='confirmed'?'confirmedMinor':'pendingMinor']+=r.amount_minor;balances.set(key,e);}
 await readActor(env,m,fail);
 return {canManage:officeManager(m),balances:[...balances.values()].map(e=>({...e,balanceMinor:e.receivedMinor-e.confirmedMinor,availableMinor:e.receivedMinor-e.confirmedMinor-e.pendingMinor})),handover:rows.map(r=>handoverDTO(r,m))};
}
async function requestCash(request,env,m,h){
 const {fail,json,body,validId,cleanText}=h,b=bodyObject(await body(request,5000),fail),op=uniqueId(b.operationId,h),ownerId=b.ownerId?validId(b.ownerId):m.user_id,discipline=await officeDiscipline(env,m,b,fail),amountMinor=positiveMinor(b.amountMinor,fail),note=cleanText(b.note||'',1000);
 if(ownerId!==m.user_id&&!officeManager(m))fail(403,'Technik eviduje jen vlastní hotovost.');
 const payload={ownerId,discipline,amountMinor,note};
 const guard=liveRole+' AND '+availableDiscipline+" AND (SELECT COALESCE(SUM(json_extract(r.data,'$.amountMinor')),0) FROM office_records r WHERE "+tag+" AND json_extract(r.data,'$.method')='cash' AND r.owner_id=? AND r.discipline=?)-(SELECT COALESCE(SUM(amount_minor),0) FROM job_cash_handovers WHERE owner_id=? AND discipline=?)>=?";
 const replayed=await actionBatch(env,m,op,'cash_request',payload,guard,[m.user_id,m.role,discipline,ownerId,discipline,ownerId,discipline,amountMinor],[env.DB.prepare("INSERT INTO job_cash_handovers(id,owner_id,discipline,amount_minor,note,status,created_at,created_by) VALUES(?,?,?,?,?,'pending',?,?)").bind(op,ownerId,discipline,amountMinor,note,Date.now(),m.user_id)],fail);
 return json({...await cashView(env,m,fail),replayed});
}
async function confirmCash(request,env,m,id,h){
 const {fail,json,body}=h;
 const b=bodyObject(await body(request,2000),fail),op=uniqueId(b.operationId,h),scope=officeScope(m),row=await officeOne(env,'SELECT r.* FROM job_cash_handovers r WHERE r.id=? AND '+scope.sql,id,...scope.args);if(!row)fail(404,'Předání není dostupné.');
 // Idempotent retries of a confirmed handover must still return success to its
 // original confirmer, but a second operation cannot confirm it again.
 if(row.created_by===m.user_id||(row.created_by===row.owner_id?!officeManager(m):row.owner_id!==m.user_id))fail(403,'Předání musí potvrdit druhá strana.');
 const initiatorOwn=row.created_by===row.owner_id;
 const guard=(initiatorOwn?liveManager:liveRole)+' AND '+availableDiscipline+" AND EXISTS(SELECT 1 FROM job_cash_handovers WHERE id=? AND status='pending' AND created_by<>? AND "+(initiatorOwn?'created_by=owner_id':'created_by<>owner_id AND owner_id=?')+")";
 const args=[m.user_id,m.role,row.discipline,id,m.user_id,...(initiatorOwn?[]:[m.user_id])];
 const replayed=await actionBatch(env,m,op,'cash_confirm',{id},guard,args,[env.DB.prepare("UPDATE job_cash_handovers SET status='confirmed',confirmed_at=?,confirmed_by=? WHERE id=? AND status='pending'").bind(Date.now(),m.user_id,id)],fail);
 return json({...await cashView(env,m,fail),replayed});
}
async function terminalView(env,m,date,fail){
 const scope=officeScope(m),entries=await officeAll(env,"SELECT r.owner_id,r.discipline,p.name owner_name,json_extract(r.data,'$.terminalId') terminal_id,SUM(json_extract(r.data,'$.amountMinor')) amount FROM office_records r LEFT JOIN members p ON p.user_id=r.owner_id WHERE "+tag+" AND json_extract(r.data,'$.method')='card' AND json_extract(r.data,'$.date')=? AND "+scope.sql+' GROUP BY r.owner_id,r.discipline,p.name,terminal_id',date,...scope.args);
 const rows=await officeAll(env,'SELECT r.*,p.name owner_name FROM job_terminal_closures r LEFT JOIN members p ON p.user_id=r.owner_id WHERE '+scope.sql+' ORDER BY r.date DESC,r.created_at DESC',...scope.args),history=rows.map(terminalDTO),groups=new Map();
 for(const e of entries)groups.set(ownKey(e.owner_id,e.discipline,e.terminal_id),{ownerId:e.owner_id,ownerName:ownerName(e),discipline:e.discipline,terminalId:e.terminal_id,date,expectedMinor:e.amount,actualMinor:null,differenceMinor:null,status:'open'});
 for(const r of history.filter(v=>v.date===date))groups.set(ownKey(r.ownerId,r.discipline,r.terminalId),r);
 await readActor(env,m,fail);
 return {canManage:officeManager(m),date,groups:[...groups.values()],history};
}
async function closeTerminal(request,env,m,h){
 const {fail,json,body,validId,cleanText}=h;if(!officeManager(m))fail(403,'Uzávěrku terminálu potvrzuje vedení.');
 const b=bodyObject(await body(request,5000),fail),op=uniqueId(b.operationId,h),ownerId=validId(b.ownerId),discipline=await officeDiscipline(env,m,b,fail),terminal=terminalId(b.terminalId,cleanText,fail),date=ensureDate(b.date,fail),actualMinor=b.actualMinor,note=cleanText(b.note||'',1000);
 if(!Number.isSafeInteger(actualMinor)||actualMinor<0||actualMinor>100000000000)fail(400,'Zadejte skutečnou nezápornou částku.');
 const payload={ownerId,discipline,terminalId:terminal,date,actualMinor,note},hash=await subHash(JSON.stringify(payload));
 if(await actionReplay(env,m,op,'terminal_close',hash,fail))return json({...await terminalView(env,m,date,fail),replayed:true});
 const termWhere=tag+" AND json_extract(r.data,'$.method')='card' AND r.owner_id=? AND r.discipline=? AND json_extract(r.data,'$.terminalId')=? AND json_extract(r.data,'$.date')=?";
 const vals=[ownerId,discipline,terminal,date],expected=(await officeOne(env,"SELECT COALESCE(SUM(json_extract(r.data,'$.amountMinor')),0) amount FROM office_records r WHERE "+termWhere,...vals)).amount;
 if(!expected)fail(400,'Pro tento terminál a den nejsou evidované platby kartou.');
 if(actualMinor!==expected&&!note)fail(400,'Zapište důvod rozdílu uzávěrky.');
 const guard=liveManager+' AND '+availableDiscipline+' AND (SELECT COALESCE(SUM(json_extract(r.data,\'$.amountMinor\')),0) FROM office_records r WHERE '+termWhere+')=?';
 const replayed=await actionBatch(env,m,op,'terminal_close',payload,guard,[m.user_id,m.role,discipline,...vals,expected],[env.DB.prepare('INSERT INTO job_terminal_closures(id,owner_id,discipline,terminal_id,date,expected_minor,actual_minor,note,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(op,ownerId,discipline,terminal,date,expected,actualMinor,note,Date.now(),m.user_id)],fail);
 return json({...await terminalView(env,m,date,fail),replayed});
}
export async function handleJobPayments(request,env,m,h){
 const {fail,json,validId}=h,url=new URL(request.url),path=url.pathname,method=request.method;
 if(request.headers.get('x-work-diary-preview-role')||!jobPaymentRoles.includes(m.role))fail(403,'Platby nejsou v této roli dostupné.');
 await readActor(env,m,fail);
 if(path==='/api/job-payments/eet-report')return eetReport(request,env,m,h);
 if(path==='/api/job-payments/eet/settings')return handleEetSettings(request,env,m,h);
 if(path==='/api/job-payments/comgate'&&method==='POST')return handleComgate(request,env,m,h,await scopedJob(env,m,validId(url.searchParams.get('jobId')),fail));
 if(path==='/api/job-payments/eet')return eetPanel(request,env,m,h);
 if(path==='/api/job-payments'&&method==='GET')return json(await jobView(env,m,await scopedJob(env,m,validId(url.searchParams.get('jobId')),fail),fail));
 if(path==='/api/job-payments'&&method==='POST')return savePayments(request,env,m,h);
 if(path==='/api/job-payments/cash'&&method==='GET')return json(await cashView(env,m,fail));
 if(path==='/api/job-payments/cash'&&method==='POST')return requestCash(request,env,m,h);
 const cash=path.match(/^\/api\/job-payments\/cash\/([-\w]{1,100})\/confirm$/);
 if(cash&&method==='POST')return confirmCash(request,env,m,cash[1],h);
 if(path==='/api/job-payments/terminals'&&method==='GET')return json(await terminalView(env,m,officeDate(url.searchParams.get('date')||officeToday(),fail),fail));
 if(path==='/api/job-payments/terminals'&&method==='POST')return closeTerminal(request,env,m,h);
 fail(405,'Nepodporovaná operace platby.');
}
