import {stockReportPlan,stockOperationStatements} from './stock-core.js';
import {runStockAlerts} from './stock.js';
import {normalizeChargeCatalog} from '../web/form-charge-model.js';
import {workspacePreferenceKey} from './workspace-context.js';
import {DEFAULT_FORM_TEMPLATES,normalizeFormTemplate,validateFormAnswers} from '../web/form-schema.js';
import {workspaceJobScope} from './workspace-policy.js';
import {resolveMaterialLines} from './materials.js';
import {subHash} from './subscriptions.js';
const formManager=m=>['owner','administrator','admin'].includes(m.role);
export async function listFormTemplates(env){const prefix=workspacePreferenceKey(env,'form-template:'),rows=await env.DB.prepare('SELECT key,value,version FROM settings WHERE key>=? AND key<?').bind(prefix,prefix+'~').all(),map=new Map(DEFAULT_FORM_TEMPLATES.map(t=>[t.id,t]));for(const r of rows.results)map.set(r.key.slice(prefix.length),{...JSON.parse(r.value),version:r.version});return [...map.values()];}
export async function formRequiredPending(env,job,stage='finish'){const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date(Date.now())),templates=(await listFormTemplates(env)).filter(t=>t.active&&t.automatic&&t.required&&t.stage===stage&&(!t.jobTypes.length||t.jobTypes.includes(job.job_type))),rows=await env.DB.prepare("SELECT value FROM settings WHERE key>=? AND key<?").bind('job-form:'+job.id+':','job-form:'+job.id+':~').all(),docs=rows.results.map(r=>JSON.parse(r.value));return templates.filter(t=>!docs.some(d=>d.templateId===t.id&&d.day===day&&d.state==='submitted')).map(t=>t.name);}
export async function handleForms(request,env,m,h){
 const {json,body,fail,validId,expectedVersion}=h,url=new URL(request.url),path=url.pathname,manager=formManager(m),now=Date.now();
 if(h.features?.jobs===false)fail(403,'Zakázky jsou vypnuté.');
 if(path==='/api/forms/rates'){
  const key=workspacePreferenceKey(env,'form-rates'),old=await env.DB.prepare('SELECT value,version FROM settings WHERE key=?').bind(key).first();
  if(request.method==='GET')return json({items:old?JSON.parse(old.value):[],version:old?.version||0});
  if(request.method!=='PUT')fail(405,'Nepodporovaná akce.');if(!manager)fail(403,'Ceník spravuje vedoucí.');const input=await body(request,120000),version=expectedVersion(input.version);let items;try{items=normalizeChargeCatalog(input.items);}catch(e){fail(400,e.message);}if((old?.version||0)!==version)fail(409,'Ceník změnil kolega.');
  const result=old?await env.DB.prepare("UPDATE settings SET value=?,version=version+1 WHERE key=? AND version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))").bind(JSON.stringify(items),key,version,m.user_id).run():await env.DB.prepare("INSERT OR IGNORE INTO settings(key,value,version) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))").bind(key,JSON.stringify(items),m.user_id).run();if(!result.meta.changes)fail(409,'Ceník nebo oprávnění se změnily.');return json({items,version:version+1});
 }
 const templates=await listFormTemplates(env);
 if(path==='/api/forms/templates'){
  if(!manager)fail(403,'Šablony spravuje vedoucí nebo vlastník.');if(request.method==='GET')return json({templates});if(request.method!=='PUT')fail(405,'Nepodporovaná akce.');
  const b=await body(request,120000),id=validId(b.id),version=expectedVersion(b.version);if(id.length>60)fail(400,'Příliš dlouhý identifikátor šablony.');let value;try{value=normalizeFormTemplate(b);}catch(e){fail(400,e.message);}const old=templates.find(t=>t.id===id);if((old?.version||0)!==version)fail(409,'Šablonu mezitím změnil kolega.');value={...value,id,updatedBy:m.user_id,updatedAt:now};
  const key=workspacePreferenceKey(env,'form-template:'+id),r=await env.DB.prepare("INSERT INTO settings(key,value,version) SELECT ?,?,1 WHERE ?=0 AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1 WHERE settings.version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))").bind(key,JSON.stringify(value),version,m.user_id,version,m.user_id).run();
  // Existing versions require UPDATE; INSERT's WHERE is deliberately false on edits.
  if(!r.meta.changes&&version){const update=await env.DB.prepare("UPDATE settings SET value=?,version=version+1 WHERE key=? AND version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))").bind(JSON.stringify(value),key,version,m.user_id).run();if(!update.meta.changes)fail(409,'Šablona nebo oprávnění se změnily.');}else if(!r.meta.changes)fail(409,'Šablona nebo oprávnění se změnily.');
  return json({template:{...value,version:version+1}});
 }
 const match=path.match(/^\/api\/jobs\/([-\w]{1,100})\/forms(?:\/([-\w]{1,100}))?$/);if(!match)fail(404,'Formulář nenalezen.');const [,jobId,docId]=match;
 const job=await env.DB.prepare(`SELECT j.* FROM jobs j WHERE j.id=? AND j.deleted=0 AND ${workspaceJobScope()}`).bind(jobId,m.user_id).first();if(!job)fail(404,'Zakázka není dostupná.');const prefix='job-form:'+jobId+':';
 const read=async()=>{const r=await env.DB.prepare('SELECT value,version FROM settings WHERE key>=? AND key<? ORDER BY key').bind(prefix,prefix+'~').all();return r.results.map(row=>({...JSON.parse(row.value),version:row.version}));};
 const photos=async()=>{const r=await env.DB.prepare("SELECT id,name,'service' AS source FROM service_photos WHERE job_id=? AND status='ready' UNION SELECT id,original_name AS name,'drive' AS source FROM job_photos WHERE job_id=? AND status='complete'").bind(jobId,jobId).all();return r.results;};
 if(request.method==='GET')return json({documents:await read(),templates:templates.filter(t=>t.active),photos:h.features?.drivePhotos===false?[]:await photos(),job:{id:job.id,discipline:job.discipline,title:job.title,customerName:job.customer_name,address:job.address},canManage:manager});
 if(!['owner','administrator','admin','worker'].includes(m.role))fail(403,'Formulář vyplňuje přiřazený pracovník nebo vedoucí.');
 const b=await body(request,1400000),op=validId(b.operationId),hash=await subHash(JSON.stringify(b)),transactionId=crypto.randomUUID(),day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date(now));
 const live=`EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin','worker')) AND ${workspaceJobScope()}`;
 async function mutate(statements,extra='1=1',args=[]){const result=await env.DB.batch([env.DB.prepare(`UPDATE jobs AS j SET service_operation=?,updated_at=?,updated_by=? WHERE id=? AND version=? AND deleted=0 AND ${live} AND ${extra}`).bind(transactionId,now,m.user_id,jobId,job.version,m.user_id,m.user_id,...args),...statements]);if(!result[0].meta.changes){if(docId){const row=await env.DB.prepare('SELECT value,version FROM settings WHERE key=?').bind(prefix+docId).first(),document=row&&JSON.parse(row.value);if(document?.operationId===op&&document.hash===hash)return {document:{...document,version:row.version},replayed:true};}fail(409,'Zakázka, formulář nebo oprávnění se změnily. Obnovte údaje.');}}
 const gate='EXISTS(SELECT 1 FROM jobs WHERE id=? AND service_operation=?)';
 if(request.method==='POST'&&!docId){
  const existing=await read();let selected;
  if(b.action==='ensure')selected=templates.filter(t=>t.active&&t.automatic&&t.stage===(b.stage||'during')&&(!t.jobTypes.length||t.jobTypes.includes(job.job_type)));else selected=templates.filter(t=>t.active&&t.id===b.templateId);
  if(!selected.length&&b.action!=='ensure')fail(400,'Vyberte dostupnou šablonu.');
  const documents=selected.map(t=>({id:b.action==='ensure'?t.id+'-'+day:validId(b.id||op),templateId:t.id,templateVersion:t.version,template:t,day,jobId,discipline:job.discipline,companyName:env.WORKSPACE_ORGANIZATION_NAME||'Dr. Závlaha',job:{title:job.title,customerName:job.customer_name,address:job.address},authorId:m.user_id,authorName:m.name,state:'draft',answers:{},createdAt:now,updatedAt:now,operationId:op,hash})).filter(d=>!existing.some(e=>e.id===d.id));
  if(b.action!=='ensure'&&existing.some(d=>d.id===(b.id||op)&&d.hash!==hash))fail(409,'Identifikátor už patří jinému formuláři.');
  if(documents.length)await mutate(documents.map(d=>env.DB.prepare(`INSERT OR IGNORE INTO settings(key,value,version) SELECT ?,?,1 WHERE ${gate}`).bind(prefix+d.id,JSON.stringify(d),jobId,transactionId)));return json({documents:await read()});
 }
 if(request.method!=='PUT'||!docId)fail(405,'Nepodporovaná akce.');const key=prefix+docId,old=await env.DB.prepare('SELECT value,version FROM settings WHERE key=?').bind(key).first();if(!old)fail(404,'Formulář nebyl nalezen.');const value=JSON.parse(old.value);
 if(value.operationId===op){if(value.hash!==hash)fail(409,'Opakovaný požadavek má jiný obsah.');return json({document:{...value,version:old.version},replayed:true});}
 if(old.version!==expectedVersion(b.version))fail(409,'Formulář mezitím změnil kolega.');if(value.state==='submitted'&&!manager)fail(403,'Předaný formulář upravuje vedoucí.');
 let answers;try{answers=validateFormAnswers(value.template,b.answers,{submit:!!b.submit});}catch(e){fail(400,e.message);}
 for(const q of value.template.questions){if(q.type==='materials'&&answers[q.id]){if(h.features?.materials===false)fail(403,'Katalog materiálu je vypnutý.');answers[q.id]=await resolveMaterialLines(env,m,answers[q.id],value.answers[q.id]||[],fail);}if(q.type==='photos'&&answers[q.id]){const allowed=new Set((await photos()).map(p=>p.id));if(answers[q.id].some(id=>!allowed.has(id)))fail(400,'Fotografie nepatří k zakázce.');}}
 const stockConfirmed=b.stockConfirmed===undefined?!!value.stockConfirmed:!!b.stockConfirmed;if(stockConfirmed&&(!b.submit||value.template.kind==='shopping'))fail(400,'Spotřebu potvrďte pouze v předaném pracovním výkazu.');const stock=await stockReportPlan(env,m,{documentId:'form:'+jobId+':'+docId,job,lines:value.template.questions.filter(q=>q.type==='materials').flatMap(q=>answers[q.id]||[]),confirmed:stockConfirmed,operationId:op},fail);
 const next={...value,answers,stockConfirmed,state:b.submit?'submitted':'draft',updatedAt:now,updatedBy:m.user_id,updatedName:m.name,operationId:op,hash};
 const replay=await mutate([env.DB.prepare(`INSERT INTO settings(key,value,version) SELECT ?,?,1 WHERE ${gate}`).bind('form-audit:'+jobId+':'+docId+':'+op,JSON.stringify({before:value,by:m.user_id,at:now}),jobId,transactionId),env.DB.prepare(`UPDATE settings SET value=?,version=version+1 WHERE key=? AND version=? AND ${gate}`).bind(JSON.stringify(next),key,old.version,jobId,transactionId),env.DB.prepare(`UPDATE stock_clock SET version=version+1,token=? WHERE id=1 AND ${gate}`).bind(stock.id,jobId,transactionId),...stockOperationStatements(stock,gate,[jobId,transactionId])],'EXISTS(SELECT 1 FROM settings WHERE key=? AND version=?) AND EXISTS(SELECT 1 FROM stock_clock WHERE id=1 AND version=?)'+stock.predicates.map(p=>' AND ('+p.sql+')').join(''),[key,old.version,stock.version,...stock.predicates.flatMap(p=>p.args)]);
 if(replay)return json(replay);await runStockAlerts(env);
 return json({document:{...next,version:old.version+1}});
}
