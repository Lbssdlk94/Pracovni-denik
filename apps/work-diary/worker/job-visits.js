import {jobAssignedIds} from './assignments.js';
import {planningSettings} from './planning.js';
import {planningConflicts,planMinute} from '../web/planning-model.js';

export function visitRows(job){
  return JSON.parse(job.visits||'[]');
}
export function visitSchedule(job){
  const visits=visitRows(job);
  return visits.length?visits.map((v,i)=>({id:job.id+':visit:'+i,title:job.title,dueDate:v.date,plannedStart:v.start,estimatedMinutes:planMinute(v.end)-planMinute(v.start),assignedTos:[v.userId],status:job.status,serviceApproval:job.service_approval})): [{id:job.id,title:job.title,dueDate:job.due_date,plannedStart:job.planned_start,estimatedMinutes:job.estimated_minutes,assignedTos:jobAssignedIds(job),status:job.status,serviceApproval:job.service_approval}];
}
export async function handleJobVisits(request,env,m,h,job){
  const {json,fail,body,validId}=h;
  if(!job)fail(404,'Zakázka nebyla nalezena.');
  const manager=['owner','administrator','admin'].includes(m.role);
  if(request.method==='GET')return json({visits:visitRows(job),version:job.version});
  if(request.method!=='PUT')fail(405,'Nepodporovaná operace.');
  if(!manager)fail(403,'Návštěvy plánuje správce.');
  if(job.job_type!=='installation'||job.status==='done')fail(400,'Návštěvy lze plánovat u otevřené realizace.');
  const input=await body(request,32000);
  if(!input||input.version!==job.version||!Array.isArray(input.visits)||input.visits.length>100)fail(409,'Obnovte zakázku a zkontrolujte seznam návštěv.');
  const allowed=new Set(jobAssignedIds(job));
  const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const visits=input.visits.map(v=>{
    if(!v||typeof v!=='object'||!validDate(v.date)||planMinute(v.start)===null||planMinute(v.end)===null||planMinute(v.start)>=planMinute(v.end)||!allowed.has(v.userId))fail(400,'Zkontrolujte datum, čas a pracovníka přiřazeného k realizaci.');
    validId(v.userId);
    return {date:v.date,start:v.start,end:v.end,userId:v.userId};
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.userId.localeCompare(b.userId));
  const revision=(await env.DB.prepare("SELECT version FROM settings WHERE key='job-planner-revision'").first())?.version||0;
  const settings=await planningSettings(env);
  const changes=visitSchedule({...job,visits:JSON.stringify(visits)});
  const others=(await env.DB.prepare("SELECT * FROM jobs WHERE deleted=0 AND id<>? AND status NOT IN ('done','incomplete') AND service_approval='confirmed'").bind(job.id).all()).results.flatMap(visitSchedule);
  const conflicts=planningConflicts(changes,others,settings.bufferMinutes);
  if(conflicts.length)fail(409,'Návštěvy mají časovou kolizi. Upravte termíny.',{code:'visit_conflict',conflicts});
  const now=Date.now();
  const result=await env.DB.prepare("UPDATE jobs SET visits=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND deleted=0 AND COALESCE((SELECT version FROM settings WHERE key='job-planner-revision'),0)=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))").bind(JSON.stringify(visits),now,m.user_id,job.id,job.version,revision,m.user_id).run();
  if(!result.meta.changes)fail(409,'Plán mezitím změnil kolega. Obnovte zakázku.');
  return json({visits,version:job.version+1});
}
