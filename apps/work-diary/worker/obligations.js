import {workspaceJobScope} from './workspace-policy.js';
import {checklistProgressFor} from './checklist-completion.js';
import {attendanceMonthPolicy,attendanceMonthIssues} from './attendance-month-control.js';
import {attendanceDayBounds} from '../web/attendance-model.js';
import {officeScope} from './team-office.js';
import {stockDB,stockDisciplines} from './stock-core.js';
import {jobPaymentReportAssessment} from './job-payments.js';

const obligationManagers=['owner','administrator','admin'];
const obligationLimit=100,obligationScanLimit=500,obligationChecklistLimit=15;
const obligationRows=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results||[];
const obligationJson=x=>{try{return JSON.parse(x||'{}');}catch{return {};}};
const obligationLabels={inquiry:'Nepřevzatá poptávka',document:'Dokument k dokončení',checklist:'Nesplněné povinné kroky',signature:'Chybějící podpis',receipt:'Chybějící účtenka',cash:'Hotovost k předání',attendance:'Nesrovnalost v docházce',stock:'Záporný skladový stav',invoice:'Zakázka k fakturaci'};
export function obligationScope(request,m,fail){
 const url=new URL(request.url),manager=obligationManagers.includes(m.role)&&!request.headers.get('x-work-diary-preview-role'),mode=url.searchParams.get('mode')||(manager?'company':'personal'),selected=url.searchParams.get('discipline')||m._workspace?.selectedDiscipline||'all';
 if(!['company','personal'].includes(mode)||!['all','irrigation','garden'].includes(selected))fail(400,'Vyberte platný přehled a obor.');
 if(mode==='company'&&!manager)fail(403,'Firemní přehled je pouze pro správce.');
 if(m._workspace&&selected!=='all'&&!m._workspace.disciplines.includes(selected))fail(403,'Obor není dostupný.');
 return {company:mode==='company',selected,manager,preview:!!request.headers.get('x-work-diary-preview-role')};
}
export async function readObligations(request,env,m,h,scope=obligationScope(request,m,h.fail)){
 const now=Date.now(),month=attendanceDayBounds(now).date.slice(0,7),{company,selected,manager,preview}=scope,features=h.features||{},items=[],counts={},metrics={unpaidJobs:null,cashAtTechniciansMinor:null};let complete=true,documentsComplete=true;
 const bounded=async(db,sql,args=[],limit=obligationScanLimit,onTruncate=null)=>{const rows=await obligationRows(db,sql+' LIMIT '+(limit+1),...args);if(rows.length>limit){complete=false;onTruncate?.();}return rows.slice(0,limit);};
 const add=(kind,key,title,discipline,route,severity='warning',label=obligationLabels[kind])=>{counts[kind]=(counts[kind]||0)+1;items.push({id:kind+':'+key,kind,label,title:title||'',discipline:discipline||null,route,severity});};
 const result=()=>{const sorted=items.sort((a,b)=>(a.severity==='blocking'?0:1)-(b.severity==='blocking'?0:1)||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));return {items:sorted.slice(0,obligationLimit),counts,metrics:company&&manager?metrics:null,total:items.length,truncated:!complete||items.length>obligationLimit,complete,asOf:now};};
 // Reader has no action queue; role preview never inherits manager data.
 if(m.role==='reader'||preview)return result();
 const enabled=key=>features[key]!==false,db=env.DB,disciplineSql=selected==='all'?'':' AND j.discipline=?',disciplineArgs=selected==='all'?[]:[selected];
 const jobSql='j.deleted=0 AND '+workspaceJobScope()+disciplineSql+(company?'':" AND (j.assigned_to=? OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) a WHERE a.value=?)) AND j.service_approval='confirmed'"),jobArgs=[m.user_id,...disciplineArgs,...(company?[]:[m.user_id,m.user_id])];
 const jobDTO='j.id,j.title,j.discipline,j.job_type,j.status,j.version';
 const jobRoute=(j,filter,recordId)=>({page:'jobs',jobId:j.id,filter,...(recordId?{recordId}:{})});
 const ownOffice={...m,role:company?m.role:'worker',_workspace:m._workspace?{...m._workspace,selectedDiscipline:selected}:null};
 const office=officeScope(ownOffice),officeSql=office.sql+(selected==='all'?'':' AND r.discipline=?'),officeArgs=[...office.args,...disciplineArgs];
 if(company&&enabled('inquiries')){
  const licenses=await obligationRows(db,"SELECT o.discipline FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE p.active=1 AND p.expires_at>?",now),allowed=new Set(m._workspace?licenses.map(x=>x.discipline):['irrigation','garden','unknown']);
  const rows=await bounded(db,"SELECT id,public_number,category FROM inquiry_directory WHERE status NOT IN ('converted','rejected','archived') AND assignee_id IS NULL ORDER BY created_at DESC,id");
  for(const r of rows)if((r.category==='both'?allowed.has('irrigation')&&allowed.has('garden'):allowed.has(r.category))&&(selected==='all'||r.category===selected||r.category==='both'))add('inquiry',r.id,r.public_number,r.category,{page:'inquiries',recordId:r.id,filter:'unclaimed'});
 }
 let documents=[];
 if(enabled('jobs')){
  // Only document metadata is emitted; never include answers, salaries, prices or signatures.
  documents=await bounded(db,"SELECT "+jobDTO+",j.id job_id,s.value FROM jobs j JOIN settings s ON s.key>='job-form:'||j.id||':' AND s.key<'job-form:'||j.id||':~' WHERE "+jobSql+" AND json_valid(s.value) AND (json_extract(s.value,'$.reviewState') IN ('draft','returned','signature','submitted') OR (json_extract(s.value,'$.reviewState') IS NULL AND json_extract(s.value,'$.state')='draft')"+(company?" OR (json_extract(s.value,'$.template.kind')='working' AND json_extract(s.value,'$.reviewState') IN ('approved','sent','archived'))":"")+") ORDER BY j.updated_at DESC,s.key",jobArgs,obligationScanLimit,()=>{documentsComplete=false;});
  for(const row of documents){const d=obligationJson(row.value),j=row;if(!d.id||d.jobId!==j.id||!d.template||d.template.kind==='checklist')continue;
   const state=d.reviewState||d.state;if(['approved','sent','archived'].includes(state))continue;
   if(state==='submitted'){if(d.reviewState==='submitted'&&(company||manager&&d.responsibleId===m.user_id))add('document',j.id+':'+d.id,j.title,j.discipline,jobRoute(j,'forms',d.id),'warning','Dokument ke schválení');continue;}
   if(!company&&d.authorId!==m.user_id&&d.responsibleId!==m.user_id)continue;
   if(state==='signature')add('signature',j.id+':'+d.id,j.title,j.discipline,jobRoute(j,'forms',d.id),'blocking');
   else if(['draft','returned'].includes(state))add('document',j.id+':'+d.id,j.title,j.discipline,jobRoute(j,'forms',d.id),state==='returned'?'blocking':'warning');
  }
  // Evaluate the same server-side completion rules, only for active jobs with
  // explicitly enabled obligations or required templates. Legacy defaults do not gate.
  const configs=await obligationRows(db,"SELECT key,value FROM settings WHERE key LIKE 'checklist-completion-policy:%' OR key LIKE 'form-template:%' OR key LIKE 'workspace:%:form-template:%'");
  const policy=new Set(configs.filter(r=>r.key.startsWith('checklist-completion-policy:')&&obligationJson(r.value).required?.length).map(r=>r.key.slice('checklist-completion-policy:'.length)));
  const templates=configs.filter(r=>r.key.includes('form-template:')).map(r=>obligationJson(r.value)).filter(t=>t.kind==='checklist'&&t.active!==false&&!t.archived&&t.required);
  const configured=[...policy],templateConfig=templates.map(t=>({company:t.company||null,types:t.jobTypes||[]}));
  const candidates=configured.length||templateConfig.length?await bounded(db,'SELECT '+jobDTO+' FROM jobs j WHERE '+jobSql+" AND j.status<>'done' AND ((COALESCE(j.discipline,'irrigation')||':'||j.job_type) IN (SELECT value FROM json_each(?)) OR EXISTS(SELECT 1 FROM json_each(?) t WHERE (json_extract(t.value,'$.company') IS NULL OR json_extract(t.value,'$.company')=j.discipline) AND (json_array_length(t.value,'$.types')=0 OR j.job_type IN(SELECT value FROM json_each(t.value,'$.types'))))) ORDER BY j.updated_at DESC,j.id", [...jobArgs,JSON.stringify(configured),JSON.stringify(templateConfig)],obligationChecklistLimit):[];
  for(const j of candidates){
   const {progress}=await checklistProgressFor(env,m,j);
   const missing=progress.missing.filter(x=>!['time','receipt','materials','payment','photos'].includes(x.id)||enabled(({time:'attendance',receipt:'finances',materials:'materials',payment:'finances',photos:'drivePhotos'})[x.id]));
   if(missing.some(x=>x.id!=='signature'))add('checklist',j.id,j.title,j.discipline,jobRoute(j,'checklist'),'blocking');
   if(missing.some(x=>x.id==='signature')&&!items.some(x=>x.kind==='signature'&&x.route.jobId===j.id))add('signature',j.id,j.title,j.discipline,jobRoute(j,'forms'),'blocking');
  }
 }
 if(enabled('finances')){
  const receipts=await bounded(db,"SELECT r.id,r.discipline,r.job_id,r.data,r.owner_id FROM office_records r WHERE r.kind='purchase' AND r.status IN ('bought','expense_pending') AND "+officeSql+" AND (COALESCE(json_extract(r.data,'$.paperReceiptStatus'),'unknown') IN ('pending','unknown') OR NOT EXISTS(SELECT 1 FROM office_receipts f WHERE f.record_id=r.id))",officeArgs);
  for(const r of receipts)add('receipt',r.id,obligationJson(r.data).title,r.discipline,{page:'purchases',recordId:r.id,month:obligationJson(r.data).paidOn?.slice(0,7)});
  let balancesComplete=true;
  const balances=await bounded(db,"SELECT r.owner_id,r.discipline,p.name,SUM(json_extract(r.data,'$.amountMinor'))-(SELECT COALESCE(SUM(h.amount_minor),0) FROM job_cash_handovers h WHERE h.owner_id=r.owner_id AND h.discipline=r.discipline AND h.status='confirmed') balance FROM office_records r LEFT JOIN members p ON p.user_id=r.owner_id WHERE r.kind='money' AND r.status='paid' AND json_extract(r.data,'$.direction')='income' AND json_extract(r.data,'$.jobPayment')=1 AND json_extract(r.data,'$.method')='cash' AND "+officeSql+" GROUP BY r.owner_id,r.discipline HAVING balance>0",officeArgs,obligationScanLimit,()=>{balancesComplete=false;});
  if(company&&manager&&balancesComplete){const total=balances.reduce((n,r)=>n+Number(r.balance),0);if(Number.isSafeInteger(total))metrics.cashAtTechniciansMinor=total;}
  for(const r of balances)add('cash',r.owner_id+':'+r.discipline,company?r.name:'',r.discipline,{page:company?'finance':'purchases',filter:'cash',userId:r.owner_id});
  if(company&&enabled('jobs')){
   let financeComplete=true;
   const rows=await bounded(db,"SELECT r.id,r.job_id,r.kind,r.data,j.title,j.discipline FROM office_finance r JOIN jobs j ON j.id=r.job_id WHERE r.kind IN ('contract','bill') AND r.status<>'void' AND "+officeSql+" AND "+jobSql+" ORDER BY r.job_id,r.kind", [...officeArgs,...jobArgs],obligationScanLimit,()=>{financeComplete=false;});
   // The price and actual paid/outstanding sums must use complete records per job.
   const invoiceIds=[...new Set([...rows.map(r=>r.job_id),...documents.map(d=>d.job_id)])];
   const paid=invoiceIds.length?await obligationRows(db,"SELECT r.job_id,SUM(json_extract(r.data,'$.amountMinor')) paid FROM office_records r WHERE r.kind='money' AND r.status='paid' AND json_extract(r.data,'$.direction')='income' AND "+officeSql+" AND r.job_id IN (SELECT value FROM json_each(?)) GROUP BY r.job_id",...officeArgs,JSON.stringify(invoiceIds)):[];
   const byId=new Map([...rows,...documents].map(j=>[j.job_id,{id:j.job_id,title:j.title,discipline:j.discipline}]));
   const prices=new Map(),outstanding=new Map(),payments=new Map(paid.map(x=>[x.job_id,x.paid]));
   for(const r of rows){const d=obligationJson(r.data);if(!byId.has(r.job_id))continue;if(r.kind==='contract')prices.set(r.job_id,Number(d.priceMinor||0)+(d.extras||[]).reduce((n,x)=>n+Number(x.amountMinor||0),0));else if(d.direction==='income')outstanding.set(r.job_id,(outstanding.get(r.job_id)||0)+Math.max(0,d.amountMinor-d.paidMinor));}
   const approved=new Map();for(const row of documents){const d=obligationJson(row.value);if(d.template?.kind==='working'&&['approved','sent','archived'].includes(d.reviewState)){if(!approved.has(row.job_id))approved.set(row.job_id,[]);approved.get(row.job_id).push(d);}}
   let priceReview=false;
   for(const [id,forms]of approved)if(!prices.has(id)){
    const {priceMinor,reviewReason}=jobPaymentReportAssessment(forms),j=byId.get(id);
    if(priceMinor!==null)prices.set(id,priceMinor);
    else if(reviewReason){
     priceReview=true;
     if(documentsComplete&&financeComplete&&j)add('invoice',id,j.title,j.discipline,{page:'finance',jobId:id,filter:'invoiceReview'},'warning','Cena výkazu vyžaduje kontrolu');
    }
   }
   // A job with an unknown price cannot safely be called paid or unpaid.
   if(manager&&documentsComplete&&financeComplete&&!priceReview)metrics.unpaidJobs=[...prices].filter(([id,price])=>Number.isSafeInteger(price)&&price>(payments.get(id)||0)).length;
   for(const [id,price]of prices){const j=byId.get(id);if(documentsComplete&&financeComplete&&j&&price>(payments.get(id)||0)+(outstanding.get(id)||0))add('invoice',id,j.title,j.discipline,{page:'finance',jobId:id,filter:'invoice'});}
  }
 }
 if(enabled('attendance')){
  const memberRows=company?await obligationRows(db,"SELECT p.user_id,p.name FROM members p WHERE p.role IN ('owner','administrator','admin','worker')"+(m._workspace?" AND (p.role IN ('owner','administrator','admin') OR EXISTS(SELECT 1 FROM member_disciplines d WHERE d.user_id=p.user_id AND d.discipline IN(SELECT value FROM json_each(?))))":''),...(m._workspace?[JSON.stringify(selected==='all'?m._workspace.disciplines:[selected])]:[])):[{user_id:m.user_id,name:m.name}];
  const policy=await attendanceMonthPolicy(env),allIssues=await attendanceMonthIssues(env,m,month,company?'all':m.user_id,policy,now),byPerson=new Map();
  for(const issue of allIssues){if(!byPerson.has(issue.userId))byPerson.set(issue.userId,[]);byPerson.get(issue.userId).push(issue);}
  for(const person of memberRows){const issues=byPerson.get(person.user_id)||[];if(issues.length)add('attendance',person.user_id+':'+month,company?person.name:'',null,{page:'attendance',userId:person.user_id,month},issues.some(x=>x.severity==='blocking')?'blocking':'warning');}
 }
 if(enabled('materials')){
  const stock=stockDB(env),allowed=(await stockDisciplines(stock,m)).filter(d=>selected==='all'||d===selected);
  if(allowed.length){const rows=await bounded(stock,"SELECT b.warehouse_id,b.item_id,w.name warehouse_name,w.discipline,COALESCE(i.name,g.name) item_name,COALESCE(i.catalog_company,g.catalog_company) item_company FROM stock_balances b JOIN stock_warehouses w ON w.id=b.warehouse_id LEFT JOIN stock_item_settings p ON p.warehouse_id=b.warehouse_id AND p.item_id=b.item_id LEFT JOIN material_items i ON b.item_id='mc_i_'||i.id AND i.deleted=0 AND i.active=1 LEFT JOIN garden_material_items g ON b.item_id='mc_g_'||g.id AND g.deleted=0 AND g.active=1 WHERE w.active=1 AND b.quantity_milli<0 AND COALESCE(p.unlimited,0)=0"+(company?'':" AND (w.responsible_id=? OR EXISTS(SELECT 1 FROM vehicle_drivers d WHERE d.user_id=? AND d.vehicle_id=w.vehicle_id AND d.enabled=1))"),(company?[]:[m.user_id,m.user_id]));
   for(const r of rows)if(r.item_name&&(r.discipline==='both'||allowed.includes(r.discipline))&&(r.item_company==='both'||allowed.includes(r.item_company)))add('stock',r.warehouse_id+':'+r.item_id,r.item_name,r.discipline,{page:'stock',warehouseId:r.warehouse_id,recordId:r.item_id,filter:'negative'});
  }
 }
 return result();
}
export async function handleObligations(request,env,m,h){
 if(request.method!=='GET')h.fail(405,'Nepodporovaná operace.');
 const response=await readObligations(request,env,m,h);
 const live=await env.DB.prepare('SELECT role FROM members WHERE user_id=?').bind(m.user_id).first();if(!live||live.role!==m.role)h.fail(403,'Oprávnění se změnila. Obnovte přihlášení.');
 if(m._workspace){const auth=await env.DB.prepare("SELECT authorization_revision FROM workspaces WHERE id=? AND state IN ('active','read_only')").bind(m._workspace.workspaceId).first();if(!auth||auth.authorization_revision!==m._workspace.authorizationVersion)h.fail(403,'Příslušnost se změnila. Obnovte přístup.');}
 return h.json(response);
}
