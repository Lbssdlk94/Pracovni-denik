import {workspaceJobScope} from './workspace-policy.js';
import {checklistProgress,formTemplateApplies,formVisibleQuestions} from '../web/form-schema.js';
import {subHash} from './subscriptions.js';
import {readJobKinds} from './job-kinds.js';

const checklistManagers=['owner','administrator','admin'],checklistWriters=[...checklistManagers,'worker'];
const checklistPolicyPrefix='checklist-completion-policy:',checklistExceptionPrefix='checklist-exception:',checklistPassPrefix='checklist-final-pass:';
const checklistOptions=[
 ['time','Zapsaný odpracovaný čas','attendance'],['materials','Zapsaný použitý materiál','materials'],['photos','Nahrané fotografie','photos'],['report','Vyplněný výkaz','forms'],['inspection','Kontrola provedené práce','checklist'],['cleanup','Úklid pracoviště','checklist'],['signature','Podpis zákazníka','forms'],['payment','Zapsaný způsob platby','payments'],['defects','Závady a nedokončené práce','checklist'],['receipt','Fotografie účtenek k nákupům','purchases']
].map(([id,label,route])=>({id,label,route}));
const checklistOne=(env,sql,...args)=>env.DB.prepare(sql).bind(...args).first();
const checklistAll=async(env,sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results||[];
const checklistCompany=j=>j.discipline||'irrigation';
const checklistPolicyKey=(company,kind)=>checklistPolicyPrefix+company+':'+kind;
const checklistJson=r=>JSON.parse(r.value);
const checklistManager=m=>checklistManagers.includes(m.role);
const checklistNonempty=v=>typeof v==='string'?!!v.trim():Array.isArray(v)?v.length>0:v!=null;
const checklistSubmitted=d=>d.state==='submitted'||['submitted','approved','sent','archived'].includes(d.reviewState);
function checklistRealSignature(value){
 if(typeof value!=='string'||!value.startsWith('data:image/png;base64,'))return false;
 try{const bytes=atob(value.slice(22));return bytes.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes.charCodeAt(i)===v);}catch{return false;}
}
function checklistSignatureProof(d,q){
 if(!checklistRealSignature(d.answers?.[q.id]))return false;
 const meta=d.template.kind==='checklist'?d.checklistSignatures?.[q.id]:d.signatures?.[q.id];
 if(d.template.checklistProofVersion===1||d.documentSystem===2)return !!meta&&!meta.reason&&Number.isSafeInteger(meta.at)&&!!meta.contentHash;
 return !meta||!meta.reason&&Number.isSafeInteger(meta.at);
}
const checklistPositive=d=>checklistSubmitted(d)&&d.template?.kind==='checklist'&&checklistProgress(d.template,d.answers||{}).missing.length===0;

async function checklistJob(env,m,id,fail){const row=await checklistOne(env,'SELECT j.* FROM jobs j WHERE j.id=? AND j.deleted=0 AND '+workspaceJobScope(),id,m.user_id);if(!row)fail(404,'Zakázka není dostupná.');return row;}
const checklistRoleGate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ('owner','administrator','admin')) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
async function checklistRules(request,env,m,h){
 const {fail,json,body}=h;if(!checklistManager(m))fail(403,'Povinnosti zakázky nastavuje vedení.');
 const u=new URL(request.url),discipline=u.searchParams.get('discipline'),jobType=u.searchParams.get('jobType');
 if(!['irrigation','garden'].includes(discipline)||!(await readJobKinds(env)).some(k=>k.id===jobType))fail(400,'Vyberte firmu a druh zakázky.');
 if(m._workspace&&!(m._workspace.disciplines||[]).includes(discipline))fail(403,'Firma není dostupná.');
 const key=checklistPolicyKey(discipline,jobType),old=await checklistOne(env,'SELECT value,version FROM settings WHERE key=?',key);
 const dto=r=>({discipline,jobType,version:r?.version||0,required:r?checklistJson(r).required||[]:[],options:checklistOptions});
 if(request.method==='GET')return json(dto(old));
 if(request.method!=='PUT')fail(405,'Nepodporovaná operace.');
 const b=await body(request,5000);if(!b||!Number.isSafeInteger(b.version)||!Array.isArray(b.required)||new Set(b.required).size!==b.required.length||b.required.some(id=>!checklistOptions.some(s=>s.id===id)))fail(400,'Vyberte platné povinnosti.');
 if(b.version!==(old?.version||0))fail(409,'Nastavení mezitím změnil kolega.');
 const value=JSON.stringify({required:checklistOptions.filter(s=>b.required.includes(s.id)).map(s=>s.id),changedBy:m.user_id,changedAt:Date.now()});
 const stmt=old?env.DB.prepare('UPDATE settings SET value=?,version=version+1 WHERE key=? AND version=? AND '+checklistRoleGate).bind(value,key,b.version,m.user_id,m.role):env.DB.prepare('INSERT OR IGNORE INTO settings(key,value,version) SELECT ?,?,1 WHERE '+checklistRoleGate).bind(key,value,m.user_id,m.role);
 if(!(await stmt.run()).meta.changes)fail(409,'Nastavení nebo oprávnění se změnily.');
 return json(dto(await checklistOne(env,'SELECT value,version FROM settings WHERE key=?',key)));
}

// Exact ordered witnesses are read once and later compared in the same D1
// batch as the final status transition. Include versions/status of all rows
// that can change a completion decision; store only a short-lived pass token.
async function checklistEvidence(env,job){
 const id=job.id,policyKey=checklistPolicyKey(checklistCompany(job),job.job_type),prefixes=['job-form:'+id+':','job-closeout:'+id+':',checklistExceptionPrefix+id+':'];
 const definitions=[
  {name:'settings',sql:"SELECT key,value,version FROM settings WHERE key=? OR key='document-source:'||? OR key LIKE 'form-template:%' OR key LIKE 'workspace:%:form-template:%' OR (key>=? AND key<?) OR (key>=? AND key<?) OR (key>=? AND key<?) ORDER BY key",args:[policyKey,id,...prefixes.flatMap(p=>[p,p+'~'])],witness:['key','version']},
  {name:'time',sql:"SELECT i.id,i.version,i.kind,i.start_at,i.end_at,i.suspended_at,i.shift_id,s.version shift_version,s.deleted_at shift_deleted,s.start_at shift_start,s.end_at shift_end FROM job_time_intervals i LEFT JOIN attendance_shifts s ON s.id=i.shift_id AND s.user_id=i.user_id WHERE i.job_id=? ORDER BY i.id",args:[id],witness:['id','version','kind','start_at','end_at','suspended_at','shift_id','shift_version','shift_deleted','shift_start','shift_end']},
  {name:'photos',sql:"SELECT id,status,'s' source FROM service_photos WHERE job_id=? UNION ALL SELECT id,status,'j' source FROM job_photos WHERE job_id=? ORDER BY source,id",args:[id,id],witness:['id','status','source']},
  {name:'report',sql:'SELECT * FROM service_reports WHERE job_id=?',args:[id],witness:['job_id','version']},
  {name:'stock',sql:'SELECT document_id,line_key,item_id,warehouse_id,quantity_milli,tracked,tracked_milli FROM stock_consumptions WHERE job_id=? ORDER BY document_id,line_key',args:[id],witness:['document_id','line_key','item_id','warehouse_id','quantity_milli','tracked','tracked_milli']},
  {name:'payments',sql:"SELECT id,version,kind,status,data FROM office_records WHERE job_id=? AND kind IN ('money','purchase') ORDER BY id",args:[id],witness:['id','version','status']},
  {name:'invoices',sql:"SELECT id,version,status,data FROM office_finance WHERE job_id=? AND kind='bill' ORDER BY id",args:[id],witness:['id','version','status']},
  {name:'receipts',sql:"SELECT f.id,f.record_id FROM office_receipts f JOIN office_records r ON r.id=f.record_id WHERE r.job_id=? ORDER BY f.id",args:[id],witness:['id','record_id']},
  {name:'defects',sql:"SELECT d.id,d.version FROM garden_defects d WHERE d.source_job_id=? OR EXISTS(SELECT 1 FROM garden_defect_jobs l WHERE l.defect_id=d.id AND l.job_id=?) ORDER BY d.id",args:[id,id],witness:['id','version']}
 ];
 const rows={},witnesses=[];
 for(const v of definitions){const data=await checklistAll(env,v.sql,...v.args);rows[v.name]=data;const signature=JSON.stringify(data.map(r=>v.witness.map(k=>r[k]??null)));witnesses.push({sql:'(SELECT json_group_array(json_array('+v.witness.map(k=>'"'+k+'"').join(',')+')) FROM ('+v.sql+'))=?',args:[...v.args,signature]});}
 return {rows,witnesses,policyKey};
}
function checklistProof(docs,predicate){
 return docs.some(d=>checklistPositive(d)&&d.template.questions.some(q=>{
  if(!formVisibleQuestions(d.template,d.answers||{}).has(q.id))return false;
  return predicate(q,d.answers||{},d.template);
 }));
}
const checklistProofIds={inspection:['inspection','tested'],cleanup:['cleanup','clean'],defects:['defects','defectsRecorded','defects_recorded'],materials:['materialsRecorded','material_recorded'],receipt:['receiptRecorded','receipt_recorded']};
function checklistProofFor(docs,kind){
 return checklistProof(docs,(q,a,t)=>{
  if(q.proof!==kind&&!checklistProofIds[kind]?.includes(q.id))return false;
  if(kind==='defects'){
   if(q.type!=='yesno')return checklistNonempty(a[q.id]);
   if(q.id==='defects'||q.proof==='defects')return a[q.id]==='no'||a[q.id]==='yes'&&t.questions.some(field=>field.required&&['text','textarea'].includes(field.type)&&field.condition?.field===q.id&&field.condition.value==='yes'&&checklistNonempty(a[field.id]));
  }
  return q.type==='yesno'&&a[q.id]==='yes';
 });
}
function checklistData(job,e,{candidateReport=null,candidateStock=false}={}){
 const r=e.rows,policyRow=r.settings.find(s=>s.key===e.policyKey),required=policyRow?checklistJson(policyRow).required||[]:[],company=checklistCompany(job);
 const byId=new Map();
 for(const s of r.settings.filter(s=>s.key.includes('form-template:'))){
  const t={...checklistJson(s),id:checklistJson(s).id||s.key.split('form-template:').at(-1),version:s.version};
  if(t.kind!=='checklist'||t.active===false||t.archived||!t.required||!formTemplateApplies(t,{...job,discipline:company}))continue;
  // A company-specific template overrides inherited legacy generic template of same id.
  const former=byId.get(t.id);if(!former||t.company===company)byId.set(t.id,t);
 }
 const templates=[...byId.values()].sort((a,b)=>a.id.localeCompare(b.id)),docs=r.settings.filter(s=>s.key.startsWith('job-form:'+job.id+':')).map(checklistJson).filter(d=>d.jobId===job.id),submitted=docs.filter(d=>checklistSubmitted(d)&&d.reviewState!=='returned'&&d.reviewState!=='draft');
 const closeouts=r.settings.filter(s=>s.key.startsWith('job-closeout:'+job.id+':')).map(checklistJson).filter(d=>['pending','approved'].includes(d.state));
 const report=candidateReport?{document_state:candidateReport.documentState,work:candidateReport.work,material:candidateReport.material,material_items:JSON.stringify(candidateReport.materialItems||[]),customer_signature:candidateReport.customerSignature,defects:candidateReport.defects}:r.report[0],ready=report?.document_state==='ready';
 const photoIds=new Set(r.photos.filter(p=>p.source==='s'?p.status==='ready':p.status==='complete').map(p=>p.id));
 const validChecklist=d=>checklistPositive(d)&&d.template.questions.every(q=>!q.required||!formVisibleQuestions(d.template,d.answers||{}).has(q.id)||(q.type==='photos'?Array.isArray(d.answers?.[q.id])&&d.answers[q.id].some(p=>photoIds.has(p)):q.type==='signature'?checklistSignatureProof(d,q):true));
 const evidenceDocs=submitted.filter(d=>d.template?.kind!=='checklist'||validChecklist(d));
 const timeValid=r.time.some(i=>i.kind==='work'&&i.end_at!=null&&i.end_at>i.start_at&&i.end_at<=Date.now()&&i.shift_version!=null&&!i.shift_deleted&&i.shift_start<=i.start_at&&(i.shift_end==null||i.shift_end>=i.end_at))&&!r.time.some(i=>i.end_at==null);
 const materials=r.stock.some(s=>s.quantity_milli>0&&(!candidateReport||s.document_id!=='service:'+job.id))||candidateStock&&checklistNonempty(candidateReport?.materialItems)||closeouts.some(c=>c.answers?.material==='no')||checklistProofFor(evidenceDocs,'materials');
 const reportExists=ready&&checklistNonempty(report.work)||submitted.some(d=>['working','internal'].includes(d.template?.kind)&&d.template.questions.some(q=>['labor','travel','materials','text','textarea'].includes(q.type)&&checklistNonempty(d.answers?.[q.id])))||closeouts.some(c=>c.state==='approved'&&checklistNonempty(c.work));
 const signature=ready&&checklistRealSignature(report.customer_signature)||submitted.some(d=>d.template.questions.some(q=>q.type==='signature'&&['signature','customer_signature','customerSignature'].includes(q.id)&&checklistSignatureProof(d,q)));
 const payment=r.payments.some(x=>x.kind==='money'&&x.status==='paid'&&JSON.parse(x.data).direction==='income'&&JSON.parse(x.data).jobPayment===true&&['cash','card','bank'].includes(JSON.parse(x.data).method)&&JSON.parse(x.data).amountMinor>0)||r.invoices.some(x=>['open','settled'].includes(x.status)&&JSON.parse(x.data).direction==='income');
 const defects=!!r.defects.length||ready&&checklistNonempty(report.defects)||closeouts.some(c=>checklistNonempty(c.remaining)||checklistNonempty(c.reason))||submitted.some(d=>['working','internal','protocol'].includes(d.template?.kind)&&checklistNonempty(d.answers?.defects))||checklistProofFor(evidenceDocs,'defects');
 const purchaseRows=r.payments.filter(x=>x.kind==='purchase'&&['bought','expense_pending'].includes(x.status)),receipt=purchaseRows.every(p=>r.receipts.some(f=>f.record_id===p.id))&&(purchaseRows.length>0||checklistProofFor(evidenceDocs,'receipt'));
 const completed={time:timeValid,materials,photos:photoIds.size>0,report:!!reportExists,inspection:checklistProofFor(evidenceDocs,'inspection'),cleanup:checklistProofFor(evidenceDocs,'cleanup'),signature:!!signature,payment,defects:!!defects,receipt};
 const items=checklistOptions.filter(o=>required.includes(o.id)).map(o=>({...o,required:true,done:!!completed[o.id],waived:false}));
 for(const t of templates){const done=evidenceDocs.some(d=>d.templateId===t.id&&validChecklist(d));items.push({id:'template:'+t.id,label:t.name,route:'checklist',templateId:t.id,required:true,done,waived:false});}
 return {items,policyVersion:JSON.stringify([company,job.job_type,policyRow?.version||0,templates.map(t=>[t.id,t.version])])};
}
export async function checklistProgressFor(env,m,job,options={}){
 const evidence=await checklistEvidence(env,job),data=checklistData(job,evidence,options),policyVersion=await subHash(data.policyVersion),exceptions=evidence.rows.settings.filter(r=>r.key.startsWith(checklistExceptionPrefix+job.id+':')).map(checklistJson).sort((a,b)=>b.at-a.at);
 const active=exceptions.filter(x=>x.jobVersion===job.version&&x.policyVersion===policyVersion),items=data.items.map(i=>({...i,waived:!i.done&&active.some(x=>x.stepIds.includes(i.id))})),missing=items.filter(i=>!i.done&&!i.waived),completedCount=items.filter(i=>i.done||i.waived).length;
 return {evidence,progress:{jobId:job.id,jobVersion:job.version,policyVersion,requiredCount:items.length,completedCount,percent:items.length?Math.round(completedCount/items.length*100):100,canComplete:!missing.length,canOverride:checklistManager(m),items,missing,exceptions:checklistManager(m)?exceptions:[]}};
}
export async function recordChecklistReminder(env,m,job,progress,fail,features={}){
 if(features.notifications===false||job.status==='done'||!progress.missing.length)return false;
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date()),key='checklist-reminder:'+job.id+':'+day+':'+m.user_id;
 const result=await env.DB.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,?,'job_checklist',?,'Chybí povinné kroky zakázky',?,? WHERE EXISTS(SELECT 1 FROM jobs j WHERE j.id=? AND j.deleted=0 AND "+workspaceJobScope()+") AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=?)").bind(key,m.user_id,job.id,'Doplňte povinné kroky v detailu zakázky.',Date.now(),job.id,m.user_id,m.user_id,m.role).run();
 return !!result.meta.changes;
}
export async function handleChecklistCompletion(request,env,m,h){
 const {fail,json,body,validId,cleanText}=h,url=new URL(request.url),path=url.pathname;
 if(request.headers.get('x-work-diary-preview-role')||!checklistWriters.includes(m.role))fail(403,'Povinné kroky nejsou v této roli dostupné.');
 if(path==='/api/checklists/completion-rules')return checklistRules(request,env,m,h);
 const match=path.match(/^\/api\/jobs\/([-\w]{1,100})\/checklist-completion(?:\/(exception|remind))?$/);if(!match)fail(404,'Povinné kroky nebyly nalezeny.');
 const job=await checklistJob(env,m,match[1],fail),{progress,evidence}=await checklistProgressFor(env,m,job);
 if(request.method==='GET'&&!match[2])return json(progress);
 if(request.method!=='POST')fail(405,'Nepodporovaná operace.');
 if(match[2]==='remind'){await recordChecklistReminder(env,m,job,progress,fail,h.features);return json(progress);}
 if(match[2]!=='exception'||!checklistManager(m))fail(403,'Výjimku potvrzuje vedení.');
 const b=await body(request,10000);if(!b||!Array.isArray(b.stepIds)||!b.stepIds.length||new Set(b.stepIds).size!==b.stepIds.length)fail(400,'Vyberte chybějící povinnosti.');
 const op=validId(b.operationId),reason=cleanText(b.reason||'',2000,true),key=checklistExceptionPrefix+job.id+':'+op;
 const previous=await checklistOne(env,'SELECT value FROM settings WHERE key=?',key),hash=await subHash(JSON.stringify({stepIds:[...b.stepIds].sort(),reason,jobVersion:b.jobVersion,policyVersion:b.policyVersion}));
 if(previous){const x=checklistJson(previous);if(x.by!==m.user_id||x.hash!==hash)fail(409,'Operace patří jiné výjimce.');return json({...progress,replayed:true});}
 if(b.jobVersion!==progress.jobVersion||b.policyVersion!==progress.policyVersion||b.stepIds.some(s=>!progress.missing.some(i=>i.id===s)))fail(409,'Povinnosti se změnily. Obnovte zakázku.');
 const entry={id:op,stepIds:[...b.stepIds].sort(),reason,by:m.user_id,at:Date.now(),jobVersion:b.jobVersion,policyVersion:b.policyVersion,hash};
 try{await env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,CASE WHEN '+checklistRoleGate+' AND EXISTS(SELECT 1 FROM jobs j WHERE j.id=? AND j.version=? AND j.deleted=0 AND '+workspaceJobScope()+') AND '+evidence.witnesses.map(w=>w.sql).join(' AND ')+' THEN ? ELSE NULL END,1)').bind(key,m.user_id,m.role,job.id,job.version,m.user_id,...evidence.witnesses.flatMap(w=>w.args),JSON.stringify(entry)).run();}catch(e){if(/constraint/i.test(e.message||''))fail(409,'Povinnosti nebo oprávnění se změnily. Výjimka nebyla uložena.');throw e;}
 return json((await checklistProgressFor(env,m,job)).progress);
}

// Call before a final state transition; returns a pass/cleanup statement pair
// that must be in the SAME transactional batch as status update.
export async function checklistFinishPlan(env,m,job,fail,{token,targetVersion,sourceVersion=job.version,creation=false,candidateReport=null,candidateStock=false}={}){
 const {evidence,progress}=await checklistProgressFor(env,m,job,{candidateReport,candidateStock});
 if(!progress.canComplete)fail(409,'Nejdříve doplňte povinné kroky zakázky.',{code:'checklist_completion_required',progress});
 if(!progress.requiredCount)return {before:[],after:[]};
 const key=checklistPassPrefix+job.id,value=JSON.stringify({token,targetVersion,actorId:m.user_id,policyVersion:progress.policyVersion,discipline:checklistCompany(job),jobType:job.job_type}),roleCheck="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ('owner','administrator','admin','worker')) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')",jobCheck=creation?'NOT EXISTS(SELECT 1 FROM jobs WHERE id=?)':'EXISTS(SELECT 1 FROM jobs j WHERE j.id=? AND j.version=? AND j.deleted=0 AND '+workspaceJobScope()+')',jobArgs=creation?[job.id]:[job.id,sourceVersion,m.user_id],gate=roleCheck+' AND '+jobCheck+' AND '+evidence.witnesses.map(w=>w.sql).join(' AND ');
 return {before:[env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,CASE WHEN '+gate+' THEN ? ELSE NULL END,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1').bind(key,m.user_id,m.role,...jobArgs,...evidence.witnesses.flatMap(w=>w.args),value)],after:[env.DB.prepare("DELETE FROM settings WHERE key=? AND json_extract(value,'$.token')=?").bind(key,token)]};
}
export function checklistFinishFailure(e,fail){if(/checklist_completion_required|NOT NULL constraint failed: settings.value/.test(String(e.message)))fail(409,'Povinné kroky se změnily. Obnovte detail zakázky.',{code:'checklist_completion_required'});throw e;}
