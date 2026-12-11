import {mbGrant,mbRecordScope,mbBusinessScope,mbAccessSnapshot} from './customer-mail-storage.js';
// No mailbox credentials, network calls or send action in this stage. History is
// a scoped projection of canonical records, not a copied CRM ledger.
import {workspaceCustomerScope,workspaceJobScope,workspaceDisciplineSql} from './workspace-policy.js';
import {attendanceInstant} from '../web/attendance-model.js';
const ccManagers=['owner','administrator','admin'];
const ccKinds=['call','meeting','note','task','offer','email_draft'];
const ccTypes=['inquiry','job','planned_visit','work','document','invoice','payment','service','system_email','mail_in','mail_out',...ccKinds];
const ccCompanies=['irrigation','garden','both'];
const ccStates={call:['completed'],meeting:['planned','completed'],note:['completed'],task:['planned','completed'],offer:['draft','recorded_sent','accepted','rejected'],email_draft:['draft']};
const ccGate="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role=? AND actor.role IN ('owner','administrator','admin'))";
const ccLicense=(column,d)=>"EXISTS(SELECT 1 FROM workspace_organizations org JOIN workspace_organization_policies policy ON policy.organization_id=org.id WHERE org.discipline="+(d?"'"+d+"'":column)+" AND policy.active=1 AND policy.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000)";
const ccCompanyScope=column=>"(NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR (("+column+" IN ('irrigation','garden') AND "+ccLicense(column)+") OR ("+column+"='both' AND "+ccLicense(column,'irrigation')+" AND "+ccLicense(column,'garden')+")))";
const ccHash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const ccDay=value=>"CAST(strftime('%s',"+value+"||'T12:00:00Z') AS INTEGER)*1000";
const ccSelect=(eventId,type,at,dateOnly,company,title,content,actor,job,inquiry,garden,state,sourceId,extra='NULL')=>
  'SELECT '+[eventId,type,at,dateOnly,company,title,content,actor,job,inquiry,garden,state,sourceId,extra].map((v,i)=>v+' AS '+['event_id','type','at','date_only','company','title','content','actor','job_id','inquiry_id','garden_id','state','source_id','extra'][i]).join(', ');
const ccLinks=r=>JSON.stringify({customerId:r.customer_id,discipline:r.discipline,jobId:r.job_id,inquiryId:r.inquiry_id,gardenId:r.garden_id,contactId:r.contact_id,assigneeId:r.assignee_id,state:r.state});
const ccDto=r=>({id:r.id,kind:r.kind,discipline:r.discipline,occurredAt:r.occurred_at,state:r.state,subject:r.subject,content:r.content,participants:r.participants,recipients:JSON.parse(r.recipients),cc:JSON.parse(r.cc),contactId:r.contact_id,gardenId:r.garden_id,inquiryId:r.inquiry_id,jobId:r.job_id,assigneeId:r.assignee_id,nextDueAt:r.next_due_at,ownerId:r.owner_id,version:r.version});
const ccCompanyCompatible=(selected,linked)=>selected==='both'?ccCompanies.includes(linked):linked===selected||linked==='both';

async function ccRead(env,m,h,id,activityId){
 return h.one(env.DB,`SELECT a.* FROM customer_activities a WHERE a.id=? AND a.customer_id=? AND ${ccCompanyScope('a.discipline')} AND (a.kind<>'email_draft' OR a.owner_id=?) AND ${ccGate}`,activityId,id,m.user_id,m.user_id,m.role);
}
async function ccChoices(env,m,h,customer){
 const features=h.features||{};
 const available=m._workspace?((await h.all(env.DB,"SELECT DISTINCT org.discipline FROM workspace_organizations org JOIN workspace_organization_policies p ON p.organization_id=org.id JOIN customer_disciplines cd ON cd.customer_id=? AND cd.discipline=org.discipline WHERE p.active=1 AND p.expires_at>?",customer.id,Date.now())).map(r=>r.discipline)):['irrigation','garden'];
 const companies=[...available,...(available.length===2?['both']:[])].filter(c=>ccCompanies.includes(c));
 const jobs=features.jobs===false?[]:await h.all(env.DB,'SELECT j.id,j.title,j.discipline,j.garden_id AS gardenId FROM jobs j WHERE j.customer_id=? AND j.deleted=0 AND '+workspaceJobScope()+' ORDER BY j.created_at DESC,j.id LIMIT 200',customer.id,m.user_id);
 const inquiries=features.inquiries===false?[]:await h.all(env.DB,"SELECT i.id,i.public_number AS number,i.category AS discipline,i.job_id AS jobId,i.garden_id AS gardenId FROM inquiry_directory i WHERE i.customer_id=? AND "+ccCompanyScope('i.category')+" ORDER BY i.created_at DESC,i.id LIMIT 200",customer.id);
 const gardens=features.gardens===false?[]:await h.all(env.DB,"SELECT id,name,address FROM gardens WHERE customer_id=? AND deleted=0 ORDER BY name,id LIMIT 200",customer.id);
 const members=await h.all(env.DB,"SELECT user_id AS id,name FROM members WHERE role IN ('owner','administrator','admin','worker') ORDER BY name,user_id LIMIT 200");
 return {companies,jobs,inquiries,gardens,members,contacts:JSON.parse(customer.contacts||'[]').map(c=>({id:c.id,name:c.name,email:c.email||''})),customerEmail:customer.email||''};
}
async function ccHistory(request,env,m,h,customer){
 const {json,fail,all,validId}=h,features=h.features||{},params=new URL(request.url).searchParams;
 const types=params.get('type')||'all',company=params.get('company')||'all';
 if(types!=='all'&&!ccTypes.includes(types)||company!=='all'&&!ccCompanies.includes(company))fail(400,'Neplatný filtr komunikace.');
 const jobsEnabled=features.jobs!==false,inqEnabled=features.inquiries!==false,choices=params.get('choices')==='1';
 const streams=[],baseArgs=[customer.id,m.user_id,customer.id],args=[];
 const ctes=`visible_jobs AS (SELECT j.*,COALESCE(j.discipline,'irrigation') AS company FROM jobs j WHERE j.customer_id=? AND j.deleted=0 AND ${workspaceJobScope()} ${jobsEnabled?'':'AND 0'}), visible_inquiries AS (SELECT i.* FROM inquiry_directory i WHERE i.customer_id=? AND ${ccCompanyScope('i.category')} ${inqEnabled?'':'AND 0'})`;
 const add=(fields,from,...binds)=>streams.push({sql:ccSelect(...fields)+' FROM '+from,binds});
 add(["'activity:'||a.id","a.kind","a.occurred_at","0","a.discipline","a.subject","a.content","(SELECT name FROM members WHERE user_id=a.owner_id)","(SELECT j.id FROM visible_jobs j WHERE j.id=a.job_id)","(SELECT i.id FROM visible_inquiries i WHERE i.id=a.inquiry_id)","CASE WHEN EXISTS(SELECT 1 FROM gardens g WHERE g.id=a.garden_id AND g.customer_id=a.customer_id AND g.deleted=0) THEN a.garden_id ELSE NULL END","a.state","a.id","json_object('participants',a.participants,'recipients',json(a.recipients),'cc',json(a.cc),'assignee',(SELECT name FROM members WHERE user_id=a.assignee_id),'nextDueAt',a.next_due_at,'version',a.version)"],"customer_activities a WHERE a.customer_id=? AND "+ccCompanyScope('a.discipline')+" AND (a.kind<>'email_draft' OR a.owner_id=?)",customer.id,m.user_id);
 add(["'mail:'||r.id","CASE WHEN r.direction='incoming' THEN 'mail_in' ELSE 'mail_out' END","r.occurred_at","0",mbBusinessScope,"r.subject","substr(r.text_body,1,300)","b.label","(SELECT j.id FROM visible_jobs j WHERE j.id=r.job_id)","NULL","NULL","NULL","r.id","json_object('mailboxId',b.id)"],"customer_mail_messages r JOIN customer_mailboxes b ON b.id=r.mailbox_id WHERE r.customer_id=? AND "+mbGrant('b','can_read')+" AND "+mbRecordScope(),customer.id,m.user_id,m.user_id);
 if(jobsEnabled){
  add(["'job:'||j.id","'job'","j.created_at","0","j.company","j.title","''","(SELECT name FROM members WHERE user_id=j.created_by)","j.id","NULL","j.garden_id","NULL","j.id"],"visible_jobs j");
  const vDay="json_extract(v.value,'$.date')";
  add(["'visit:'||j.id||':'||v.key","'planned_visit'",ccDay(vDay),"1","j.company","j.title","COALESCE(json_extract(v.value,'$.start'),'')||'–'||COALESCE(json_extract(v.value,'$.end'),'')","(SELECT name FROM members WHERE user_id=json_extract(v.value,'$.userId'))","j.id","NULL","j.garden_id","'planned'","j.id"],"visible_jobs j JOIN json_each(j.visits) v WHERE "+vDay+"<>''");
  add(["'day:'||j.id||':'||v.key","'planned_visit'",ccDay(vDay),"1","j.company","j.title","COALESCE(json_extract(v.value,'$.start'), '')","j.assigned_name","j.id","NULL","j.garden_id","'planned'","j.id"],"visible_jobs j JOIN json_each(j.daily_schedule) v WHERE json_array_length(j.visits)=0 AND "+vDay+"<>''");
  add(["'plan:'||j.id","'planned_visit'",ccDay('j.due_date'),"1","j.company","j.title","j.planned_start","j.assigned_name","j.id","NULL","j.garden_id","'planned'","j.id"],"visible_jobs j WHERE json_array_length(j.visits)=0 AND json_array_length(j.daily_schedule)=0 AND j.due_date<>''");
  add(["'work:'||t.id","'work'","t.start_at","0","j.company","j.title","''","t.user_name","j.id","NULL","j.garden_id","CASE WHEN t.end_at IS NULL THEN 'in_progress' ELSE 'completed' END","j.id","json_object('endAt',t.end_at)"],"visible_jobs j JOIN job_time_intervals t ON t.job_id=j.id WHERE t.kind='work' AND t.start_at IS NOT NULL");
  add(["'complete:'||j.id","'work'","CAST(s.value AS INTEGER)","0","j.company","j.title","''","NULL","j.id","NULL","j.garden_id","'completed'","j.id"],"visible_jobs j JOIN settings s ON s.key='job-map-completed:'||j.id WHERE j.status='done' AND CAST(s.value AS INTEGER)>0");
  add(["'legacy-protocol:'||j.id","'document'",ccDay('r.date'),"1","j.company","j.title","substr(r.work,1,300)","(SELECT name FROM members WHERE user_id=r.updated_by)","j.id","NULL","j.garden_id","r.document_state","j.id"],"visible_jobs j JOIN service_reports r ON r.job_id=j.id WHERE r.date<>''");
  add(["'form:'||s.key","'document'","CAST(json_extract(s.value,'$.createdAt') AS INTEGER)","0","j.company","COALESCE(json_extract(s.value,'$.template.name'),j.title)","''","json_extract(s.value,'$.authorName')","j.id","NULL","j.garden_id","COALESCE(json_extract(s.value,'$.reviewState'),json_extract(s.value,'$.state'))","json_extract(s.value,'$.id')"],"visible_jobs j JOIN settings s ON s.key>='job-form:'||j.id||':' AND s.key<'job-form:'||j.id||':~' WHERE json_extract(s.value,'$.jobId')=j.id AND json_extract(s.value,'$.template.kind') NOT IN ('internal','shopping','checklist')");
  if(m.role==='owner'){
   add(["'protocol-email:'||p.id","'system_email'","p.sent_at","0","j.company","p.filename","p.recipient","(SELECT name FROM members WHERE user_id=p.created_by)","j.id","NULL","j.garden_id","'provider_accepted'","p.id"],"visible_jobs j JOIN protocol_emails p ON p.job_id=j.id WHERE p.state='sent' AND p.sent_at IS NOT NULL");
  }
  if(features.finances!==false){
   const financialGate=alias=>"("+alias+".discipline IS NULL OR ("+alias+".discipline=j.company AND "+ccCompanyScope(alias+'.discipline')+")) AND (NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR EXISTS(SELECT 1 FROM workspace_organizations wo JOIN workspace_organization_policies pp ON pp.organization_id=wo.id WHERE wo.discipline=j.company AND pp.active=1 AND pp.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000 AND json_extract(pp.features,'$.finances')=1))";
   add(["'invoice:'||r.id","'invoice'", "COALESCE("+ccDay("json_extract(r.data,'$.invoice.issuedOn')")+",r.created_at)","CASE WHEN json_extract(r.data,'$.invoice.issuedOn') IS NULL THEN 0 ELSE 1 END","j.company","COALESCE(json_extract(r.data,'$.reference'),j.title)","COALESCE(json_extract(r.data,'$.title'),'')","(SELECT name FROM members WHERE user_id=r.owner_id)","j.id","NULL","j.garden_id","r.status","r.id","json_object('amountMinor',json_extract(r.data,'$.amountMinor'),'paidMinor',json_extract(r.data,'$.paidMinor'),'issued',json_type(r.data,'$.invoice')='object','invoiceFile',json_type(r.data,'$.invoiceFile')='object')"],"visible_jobs j JOIN office_finance r ON r.job_id=j.id WHERE r.kind='bill' AND json_extract(r.data,'$.direction')='income' AND "+financialGate('r'));
   add(["'payment:'||r.id","'payment'","COALESCE("+ccDay("json_extract(r.data,'$.date')")+",r.created_at)","CASE WHEN json_extract(r.data,'$.date') IS NULL THEN 0 ELSE 1 END","j.company","j.title","''","(SELECT name FROM members WHERE user_id=r.owner_id)","j.id","NULL","j.garden_id","'paid'","r.id","json_object('amountMinor',json_extract(r.data,'$.amountMinor'),'method',json_extract(r.data,'$.method'))"],"visible_jobs j JOIN office_records r ON r.job_id=j.id WHERE r.kind='money' AND r.status='paid' AND json_extract(r.data,'$.direction')='income' AND "+financialGate('r'));
  }
 }
 if(inqEnabled){
  add(["'inquiry:'||i.origin||':'||i.id","'inquiry'","i.created_at","0","i.category","i.public_number","substr(i.description,1,300)","NULL","(SELECT j.id FROM visible_jobs j WHERE j.id=i.job_id)","i.id","i.garden_id","i.status","i.id"],"visible_inquiries i");
  for(const [table,origin] of [['inquiry_events','public'],['work_inquiry_events','manual']]){
   add(["'inquiry-event:"+origin+":'||e.id","'inquiry'","e.created_at","0","i.category","i.public_number","e.summary","(SELECT name FROM members WHERE user_id=e.actor_id)","(SELECT j.id FROM visible_jobs j WHERE j.id=i.job_id)","i.id","i.garden_id","NULL","i.id"],"visible_inquiries i JOIN "+table+" e ON e.inquiry_id=i.id WHERE i.origin='"+origin+"'");
  }
 }
 if(features.gardens!==false&&features.service!==false){
  add(["'service:'||s.id","'service'",ccDay('s.date'),"1","COALESCE(s.discipline,'irrigation')","g.name","substr(s.work,1,300)","(SELECT name FROM members WHERE user_id=s.created_by)","NULL","NULL","g.id","'completed'","s.id"],"gardens g JOIN service_logs s ON s.garden_id=g.id WHERE g.customer_id=? AND g.deleted=0 AND s.deleted=0 AND EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND "+workspaceDisciplineSql('s.discipline','actor','service')+")",customer.id,m.user_id);
 }
 const filters=['at IS NOT NULL','at>0'];
 if(company!=='all'){filters.push(company==='both'?'company=?':"company IN (?,'both')");args.push(company);}
 if(types!=='all'){filters.push('type=?');args.push(types);}
 for(const [key,col]of [['job','job_id'],['inquiry','inquiry_id'],['garden','garden_id']])if(params.get(key)){filters.push(col+'=?');args.push(validId(params.get(key)));}
 for(const [key,op]of [['from','>='],['through','<']])if(params.get(key)){
  const value=params.get(key);if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00Z'))||new Date(value+'T00:00Z').toISOString().slice(0,10)!==value)fail(400,'Vyberte platné datum.');
  const day=key==='through'?new Date(Date.parse(value+'T00:00Z')+86400000).toISOString().slice(0,10):value;
  const instant=attendanceInstant(day+'T00:00');filters.push('at'+op+'?');args.push(instant);
 }
 if(params.get('after')){let c;try{c=JSON.parse(params.get('after'));}catch{fail(400,'Neplatná stránka komunikace.');}
  if(!Number.isSafeInteger(c?.at)||c.at<0||typeof c.id!=='string'||c.id.length>250)fail(400,'Neplatná stránka komunikace.');
  filters.push('(at<? OR (at=? AND event_id<?))');args.push(c.at,c.at,c.id);
 }
 // D1 has a smaller bound on compound SELECTs than development SQLite.
 // Query bounded groups; every group applies the identical authorization,
 // date, source and cursor predicates before returning at most 41 rows.
 const groups=[];for(let i=0;i<streams.length;i+=4)groups.push(streams.slice(i,i+4));
 const pages=await Promise.all(groups.map(group=>all(env.DB,'WITH '+ctes+', timeline AS ('+group.map(s=>s.sql).join(' UNION ALL ')+') SELECT * FROM timeline WHERE '+filters.join(' AND ')+' ORDER BY at DESC,event_id DESC LIMIT 41',...baseArgs,...group.flatMap(s=>s.binds),...args)));
 const rows=pages.flat().sort((a,b)=>b.at-a.at||(a.event_id>b.event_id?-1:a.event_id<b.event_id?1:0)).slice(0,41);
 const visible=rows.slice(0,40),last=visible.at(-1);
 return {events:visible.map(r=>({eventId:r.event_id,type:r.type,at:r.at,dateOnly:!!r.date_only,discipline:r.company,title:r.title,content:r.content,actor:r.actor||null,jobId:r.job_id,inquiryId:r.inquiry_id,gardenId:r.garden_id,state:r.state,sourceId:r.source_id,extra:r.extra?JSON.parse(r.extra):null})),nextCursor:rows.length>40?JSON.stringify({at:last.at,id:last.event_id}):null,...(choices?{choices:await ccChoices(env,m,h,customer)}:{})};
}
export async function handleCustomerCommunication(request,env,m,h,customerId,recordId=null){
 const {one,fail,json,validId,cleanText,body}=h;
 if(!ccManagers.includes(m.role)||request.headers.get('x-work-diary-preview-role'))fail(403,'Historie komunikace je dostupná pouze vedení.');
 const customer=await one(env.DB,'SELECT c.* FROM customers c WHERE c.id=? AND c.deleted=0 AND '+workspaceCustomerScope(),customerId,m.user_id);
 if(!customer)fail(404,'Zákazník nebyl nalezen.');
 let result;
 if(request.method==='GET'){
  if(!recordId){
   const initialMailAccess=await mbAccessSnapshot(env.DB,m.user_id);
   result=await ccHistory(request,env,m,h,customer);
   if(initialMailAccess!==await mbAccessSnapshot(env.DB,m.user_id))fail(403,'Oprávnění se změnila. Obnovte přístup.');
  }
  else {const row=await ccRead(env,m,h,customerId,validId(recordId));if(!row)fail(404,'Záznam komunikace není dostupný.');result={activity:ccDto(row)};}
 }else if(request.method==='PUT'&&recordId){
  const id=validId(recordId),b=await body(request,60000),now=Date.now();
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['version','operationId','kind','discipline','occurredAt','state','subject','content','participants','recipients','cc','contactId','gardenId','inquiryId','jobId','assigneeId','nextDueAt'].includes(k)))fail(400,'Neplatný záznam komunikace.');
  const op=validId(b.operationId),version=h.expectedVersion(b.version),old=await ccRead(env,m,h,customerId,id);
  if(!ccKinds.includes(b.kind)||!ccCompanies.includes(b.discipline)||!ccStates[b.kind].includes(b.state)||old&&old.kind!==b.kind)fail(400,'Neplatný druh, firma nebo stav komunikace.');
  const choices=await ccChoices(env,m,h,customer),discipline=b.discipline;
  if(!choices.companies.includes(discipline))fail(403,'Tento obor zákazníka není dostupný.');
  const date=value=>{if(!Number.isSafeInteger(value)||value<0||value>4102444800000)fail(400,'Vyberte platné datum.');return value;};
  const occurredAt=date(b.occurredAt),nextDueAt=b.nextDueAt==null?null:date(b.nextDueAt);
  if(['call','note'].includes(b.kind)&&occurredAt>now+60000||b.kind==='meeting'&&b.state==='completed'&&occurredAt>now+60000)fail(400,'Uskutečněnou událost nelze zapsat do budoucnosti.');
  const link=(key,list)=>{if(b[key]==null||b[key]==='')return null;const id=validId(b[key]);if(!list.some(r=>r.id===id))fail(400,'Propojený záznam není dostupný u tohoto zákazníka.');return id;};
  const jobId=link('jobId',choices.jobs),inquiryId=link('inquiryId',choices.inquiries),gardenId=link('gardenId',choices.gardens),contactId=link('contactId',choices.contacts),assigneeId=link('assigneeId',choices.members);
  const job=choices.jobs.find(r=>r.id===jobId),inquiry=choices.inquiries.find(r=>r.id===inquiryId);
  if(job&&!ccCompanyCompatible(discipline,job.discipline||'irrigation')||inquiry&&!ccCompanyCompatible(discipline,inquiry.discipline)||jobId&&inquiry?.jobId&&jobId!==inquiry.jobId||gardenId&&(job?.gardenId&&job.gardenId!==gardenId||inquiry?.gardenId&&inquiry.gardenId!==gardenId))fail(400,'Firma nebo místo neodpovídá propojenému záznamu.');
  if(b.kind==='task'&&(!assigneeId||nextDueAt==null))fail(400,'Další krok musí mít odpovědnou osobu a termín.');
  const emails=input=>{if(input===undefined)return [];if(!Array.isArray(input)||input.length>20)fail(400,'Zkontrolujte adresy příjemců.');return [...new Set(input.map(v=>{const s=cleanText(v,254,true);if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s))fail(400,'Zkontrolujte e-mailovou adresu.');return s;}))];};
  const recipients=emails(b.recipients),cc=emails(b.cc);
  if(b.kind!=='email_draft'&&(recipients.length||cc.length))fail(400,'Příjemci patří pouze do konceptu e-mailu.');
  const item={id,customer_id:customerId,kind:b.kind,discipline,occurred_at:occurredAt,state:b.state,subject:cleanText(b.subject,200,true),content:cleanText(b.content??'',12000),participants:cleanText(b.participants??'',500),recipients:JSON.stringify(recipients),cc:JSON.stringify(cc),contact_id:contactId,garden_id:gardenId,inquiry_id:inquiryId,job_id:jobId,assignee_id:assigneeId,next_due_at:nextDueAt,owner_id:old?.owner_id||m.user_id,updated_by:m.user_id};
  const hash=await ccHash(JSON.stringify(item)),replay=await one(env.DB,'SELECT activity_id,actor_id,payload_hash FROM customer_activity_audit WHERE operation_id=?',op);
  if(replay){if(replay.activity_id!==id||replay.actor_id!==m.user_id||replay.payload_hash!==hash||!old)fail(409,'Operace již existuje s jinými údaji.');return json({activity:ccDto(old),replayed:true});}
  const existing=await one(env.DB,'SELECT id FROM customer_activities WHERE id=?',id);
  if(existing&&!old||version!==(old?.version||0))fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');
  const dataKeys=Object.keys(item).filter(k=>k!=='id');
  // Scope and the version fence are checked in the same D1 batch as the audit.
  // Company was validated against a fixed enum. The actual SQL mutation also
  // checks active license and customer membership rather than trusting an old UI.
  const column="'"+discipline+"'";
  const memberScope=discipline==='both'?"(SELECT COUNT(DISTINCT discipline) FROM customer_disciplines WHERE customer_id=? AND discipline IN ('irrigation','garden'))=2":"EXISTS(SELECT 1 FROM customer_disciplines WHERE customer_id=? AND discipline="+column+")";
  const guard=ccGate+" AND EXISTS(SELECT 1 FROM customers WHERE id=? AND deleted=0) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active') AND "+ccCompanyScope(column)+" AND (NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR "+memberScope+")";
  const guardArgs=[m.user_id,m.role,customerId,customerId],nextVersion=version+1;
  const cols=[...dataKeys,'updated_at','version','operation_id','payload_hash'],values=[...dataKeys.map(k=>item[k]),now,nextVersion,op,hash];
  const save=old?env.DB.prepare('UPDATE customer_activities SET '+cols.map(k=>k+'=?').join(',')+' WHERE id=? AND customer_id=? AND version=? AND '+guard+" AND (kind<>'email_draft' OR owner_id=?)").bind(...values,id,customerId,version,...guardArgs,m.user_id):
  env.DB.prepare('INSERT OR IGNORE INTO customer_activities(id,created_at,'+cols.join(',')+') SELECT ?,?,'+cols.map(()=>'?').join(',')+' WHERE '+guard).bind(id,now,...values,...guardArgs);
  const audit=env.DB.prepare("INSERT INTO customer_activity_audit(operation_id,activity_id,actor_id,at,version,before_links,after_links,payload_hash) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_activities WHERE id=? AND version=? AND operation_id=? AND updated_by=?)").bind(op,id,m.user_id,now,nextVersion,old?ccLinks(old):null,ccLinks(item),hash,id,nextVersion,op,m.user_id);
  try{const [saved]=await env.DB.batch([save,audit]);if(!saved.meta.changes)fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');}catch(e){if(e.status)throw e;if(/UNIQUE constraint/i.test(e.message||''))fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');throw e;}
  const row=await ccRead(env,m,h,customerId,id);if(!row)fail(403,'Záznam komunikace není dostupný.');result={activity:ccDto(row)};
 }else fail(405,'Nepodporovaná operace.');
 if((await one(env.DB,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role!==m.role)fail(403,'Oprávnění se změnila. Obnovte přístup.');
 return json(result);
}
