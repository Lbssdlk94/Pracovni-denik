import {assertFieldLegacySafe,fieldNoActiveCrewSql} from './field-crews.js';
import {checklistFinishPlan,checklistFinishFailure} from './checklist-completion.js';
import {formRequiredPending} from './forms.js';
import {normalizeRequestedWindows} from '../web/job-request-model.js';
import {runAttendanceRules} from './attendance-policy.js';
import {attendanceDayBounds,attendanceInstant} from '../web/attendance-model.js';
import {handleJobCloseout,assertJobCloseoutReviewed} from './job-closeout.js';
import {jobProjection} from './job-projection.js';
import {dashboardJobFilter} from './dashboard-filters.js';
import {handleJobCompletion} from './job-completion.js';
import {timeLegacyStatements,timeBatch,timeState,timeAssertApplied,timeDailyClosed} from './job-time.js';
import {handleJobActualWork} from './job-actual-work.js';
import {handleJobVisits,visitRows} from './job-visits.js';
import {workspaceWriteDiscipline} from './workspace-resources.js';
import {workspaceJobScope,workspaceGardenNotesSql} from './workspace-policy.js';
import {jobRankSql,protocolStateSql,jobAttempts} from './job-workflow.js';
import {validateWorkSchedule,inspectWorkSchedule,handlePlanningSettings} from './planning.js';
import {handleJobGeocode,jobGeocode} from './job-map.js';
import {jobAssignedIds,jobAssignment} from './assignments.js';
import {phaseClause, workPhase, statusLabel} from '../web/job-selection.js';
import {readJobKinds} from './job-kinds.js';
async function jobTermRows(env, jobId){
 try{
  const rows=await env.DB.prepare('SELECT term_date,start_time,end_time,assigned_users,status,note FROM job_terms WHERE job_id=? ORDER BY sort_order,term_date').bind(jobId).all();
  let intervals=[];
  try{intervals=(await env.DB.prepare("SELECT user_name,start_at,end_at FROM job_time_intervals WHERE job_id=? AND end_at IS NOT NULL AND kind='work'").bind(jobId).all()).results||[];}catch{intervals=[];}
  const day=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague'}).format(new Date(ms));
  return (rows.results||[]).map(row=>{
   const same=intervals.filter(item=>day(item.start_at)===row.term_date);
   const byName=new Map();
   for(const item of same) byName.set(item.user_name,(byName.get(item.user_name)||0)+(item.end_at-item.start_at));
   const worked=[...byName].map(([name,ms])=>({name,ms}));
   return {date:row.term_date,start:row.start_time,end:row.end_time,people:JSON.parse(row.assigned_users||'[]'),status:row.status,note:row.note,workedMs:worked.reduce((sum,item)=>sum+item.ms,0),worked};
  });
 }catch{return [];}
}
async function withSchedules(env, jobs,{map=false,includeVisits=false}={}){
 if(!jobs.length) return jobs;
 try{
  const rows=await env.DB.prepare(`SELECT job_id,term_date,status,start_time,end_time,assigned_users FROM job_terms WHERE job_id IN (${jobs.map(()=>'?').join(',')}) ORDER BY sort_order,term_date`).bind(...jobs.map(job=>job.id)).all();
  const grouped=new Map();
  for(const row of rows.results||[]){const item=grouped.get(row.job_id)||[];item.push(row);grouped.set(row.job_id,item);}
  return jobs.map(job=>{
   const item=grouped.get(job.id)||[];
   const dates=[...new Set([...(job.dueDate?[job.dueDate]:[]),...item.map(row=>row.term_date)])].filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date||''));
   const phased={...job,schedule:{...(job.schedule||{}),dates}};
   const base={...job,...(includeVisits&&item.length?{terms:item.map(t=>({date:t.term_date,start:t.start_time,end:t.end_time,people:JSON.parse(t.assigned_users||'[]'),status:t.status}))}:{}),...(map?{mapTerms:item.map(t=>({date:t.term_date,start:t.start_time,end:t.end_time,people:JSON.parse(t.assigned_users||'[]')}))}:{}),workPhase:workPhase(phased),workPhaseLabel:statusLabel(phased),...(item.length?{schedule:{...(job.schedule||{}),dates}}:{})};
   if(item.length<2) return base;
   const next=item.find(row=>row.status!=='done')?.term_date||'';
   return {...base,schedule:{days:item.length,done:item.filter(row=>row.status==='done').length,next,dates}};
  });
 }catch{return jobs.map(job=>({...job,workPhase:workPhase(job),workPhaseLabel:statusLabel(job)}));}
}
// Every read and write is scoped on the server; client filters are only presentation.
export async function handleJobs(request,env,m,h){
 const {all,one,execute,body,fail,json,validId,cleanText,expectedVersion}=h,url=new URL(request.url),path=url.pathname,method=request.method;
 if(/^\/api\/jobs\/[-\w]{1,100}\/attachments(?:\/[-\w]{1,100})?$/.test(path))return handleJobAttachments(request,env,m,h);
 const closeoutMatch=path.match(/^\/api\/jobs\/([-\w]{1,100})\/closeout$/);if(closeoutMatch)return handleJobCloseout(request,env,m,closeoutMatch[1],h);
 const manager=['owner','administrator','admin'].includes(m.role),managerGate="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin'))";
 const scope=workspaceJobScope();
 const historyMatch=path.match(/^\/api\/jobs\/([-\w]{1,100})\/history$/);
 if(historyMatch&&method==='GET'){
  const id=historyMatch[1],isManager=manager&&!request.headers.get('x-work-diary-preview-role'),selected=m._workspace?.selectedDiscipline;
  const clauses=['j.id=?','j.deleted=0',scope],scopeArgs=[id,m.user_id];
  if(['irrigation','garden'].includes(selected)){clauses.push('j.discipline=?');scopeArgs.push(selected);}
  if(!isManager){clauses.push("(j.assigned_to=? OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) aa WHERE aa.value=?)) AND j.service_approval='confirmed'");scopeArgs.push(m.user_id,m.user_id);}
  const visible='SELECT j.id,j.created_at,j.updated_at,j.version FROM jobs j WHERE '+clauses.join(' AND ');
  const job=await one(env.DB,visible,...scopeArgs);if(!job)fail(404,'Zakázka není dostupná.');
  let after=null;const raw=url.searchParams.get('after');
  if(raw){try{after=JSON.parse(raw);}catch{fail(400,'Neplatná stránka historie zakázky.');}if(!Number.isSafeInteger(after?.at)||after.at<0||typeof after.id!=='string'||after.id.length>150)fail(400,'Neplatná stránka historie zakázky.');}
  // Existing immutable event tables are the history source. Do not create another ledger.
  // Technician view is limited to their completion/handoff events; other incomplete
  // attempts were already visible in the canonical job detail.
  const eventScope=isManager?"(EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin')) OR e.actor_id=?)":"e.actor_id=?";
  const handoffScope=isManager?"(EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin')) OR h.user_id=?)":"h.user_id=?";
  const roleArgs=isManager?[m.user_id,m.user_id]:[m.user_id],handoffArgs=roleArgs;
  const handoffSelect=h.features?.jobHandoffs===false?'':" UNION ALL SELECT 'handoff:'||h.id,h.at,'handoff',h.actor_name,h.note,NULL,h.status FROM job_handoff_events h WHERE h.job_id=(SELECT id FROM visible_job) AND "+handoffScope;
  const historySql="WITH visible_job AS ("+visible+"), timeline AS (SELECT 'attempt:'||a.id event_id,a.ended_at at,'attempt' kind,a.actor_name actor_name,a.reason note,NULL value,NULL state FROM job_attempts a WHERE a.job_id=(SELECT id FROM visible_job) UNION ALL SELECT 'completion:'||e.id,e.at,e.kind,e.actor_name,e.note,e.value,NULL FROM job_completion_events e WHERE e.job_id=(SELECT id FROM visible_job) AND "+eventScope+handoffSelect+") SELECT * FROM timeline"+(after?' WHERE (at,event_id)<(?,?)':'')+" ORDER BY at DESC,event_id DESC LIMIT 81";
  const rows=await all(env.DB,historySql,...scopeArgs,...roleArgs,...(handoffSelect?handoffArgs:[]),...(after?[after.at,after.id]:[]));
  if(!await one(env.DB,visible,...scopeArgs))fail(404,'Zakázka není dostupná.');
  const items=rows.slice(0,80).map(r=>({id:r.event_id,at:r.at,kind:r.kind,actorName:r.actor_name,note:r.note,value:r.value,state:r.state}));const last=items.at(-1);
  return json({job:{id,createdAt:job.created_at,updatedAt:job.updated_at,version:job.version},items,nextCursor:rows.length>80?JSON.stringify({at:last.at,id:last.id}):null});
 }
 let myTime=h.timeTracking&&h.features?.attendance!==false?await timeState(env,m.user_id,m):null;
 const {select,record}=jobProjection(m,h,myTime);
 const calendarDate=v=>typeof v==='string'&&/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const clock=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 const checkManager=()=>{if(!manager)fail(403,'Zakázky vytváří a přiřazuje vlastník nebo správce.');};
 const statusData=b=>{if(!['planned','on_way','in_progress','done','incomplete'].includes(b.status))fail(400,'Vyberte platný stav zakázky.');const reason=cleanText(b.incompleteReason??'',2000,b.status==='incomplete');return {status:b.status,reason:b.status==='incomplete'?reason:''};};
 const checkKeys=(b,keys)=>{if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!keys.includes(k)))fail(400,'Neplatné údaje zakázky.');};
 if(path==='/api/jobs/planning-settings')return await handlePlanningSettings(request,env,m,h);
 if(path==='/api/jobs/people'&&method==='GET'){
  checkManager();return json({people:await all(env.DB,`SELECT user_id AS id,name,role FROM members WHERE ${managerGate} ORDER BY name COLLATE NOCASE`,m.user_id)});
 }
 if(path==='/api/jobs/backlog'&&method==='GET'){
  checkManager();const q=cleanText(url.searchParams.get('q')||'',100),cursor=url.searchParams.get('cursor'),missingAssignee="NOT EXISTS(SELECT 1 FROM members target WHERE target.user_id=j.assigned_to OR target.user_id IN (SELECT value FROM json_each(j.assigned_users)))",unplanned="(j.due_date='' OR NOT EXISTS(SELECT 1 FROM members target WHERE target.user_id=j.assigned_to OR target.user_id IN (SELECT value FROM json_each(j.assigned_users))))",unclear="(j.planned_start='' OR j.estimated_minutes IS NULL OR ((j.start_time<>'' OR j.end_time<>'') AND j.legacy_time_meaning='unknown'))",clauses=["j.deleted=0","j.status<>'done'",managerGate,scope,"(j.status='incomplete' OR "+unplanned+' OR '+unclear+')'],args=[m.user_id,m.user_id];
  if(q){clauses.push('(j.title LIKE ? OR j.customer_name LIKE ? OR j.address LIKE ? OR g.name LIKE ?)');args.push(...Array(4).fill('%'+q+'%'));}
  const count=await one(env.DB,`SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN j.status<>'incomplete' AND ${unplanned} THEN 1 ELSE 0 END),0) unplanned,COALESCE(SUM(CASE WHEN j.status='incomplete' THEN 1 ELSE 0 END),0) incomplete FROM jobs j LEFT JOIN gardens g ON g.id=j.garden_id WHERE `+clauses.join(' AND '),...args);
  const requestedSort="COALESCE((SELECT MIN(json_extract(w.value,'$.from')) FROM settings req,json_each(req.value) w WHERE req.key='job-requested:'||j.id),'9999-12-31')";if(cursor){const parts=cursor.split('~');if(parts.length!==2||!calendarDate(parts[0]))fail(400,'Obnovte seznam zakázek.');validId(parts[1]);clauses.push('('+requestedSort+'>? OR ('+requestedSort+'=? AND j.id>?))');args.push(parts[0],parts[0],parts[1]);}const rows=await all(env.DB,select.replace('SELECT j.*,','SELECT j.*,('+missingAssignee+') AS planning_missing_assignee,')+' WHERE '+clauses.join(' AND ')+' ORDER BY '+requestedSort+',j.id LIMIT 101',...args),list=rows.slice(0,100);return json({jobs:list.map(r=>({...record(r),planningMissingAssignee:!!r.planning_missing_assignee})),total:count.total,counts:{unplanned:count.unplanned,clarify:count.total-count.unplanned-count.incomplete,incomplete:count.incomplete},nextCursor:rows.length>100?(JSON.parse(list.at(-1).requested_windows||'[]')[0]?.from||'9999-12-31')+'~'+list.at(-1).id:null});
 }
 if(path==='/api/jobs'&&method==='GET'){
  const mapMode=url.searchParams.get('map')||'';if(mapMode){checkManager();if(!['active','history'].includes(mapMode)||h.features?.jobMap===false||h.features?.location===false)fail(403,'Mapa zakázek není dostupná.');}
  const after=url.searchParams.get('after')||'',jobType=url.searchParams.get('type')||'',state=url.searchParams.get('state')||'active',phase=url.searchParams.get('phase')||'',q=cleanText(url.searchParams.get('q')||'',100),assignee=url.searchParams.get('assignee')||'',order=url.searchParams.get('order')||'created',month=url.searchParams.get('month')||'',day=url.searchParams.get('day')||'',from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'',protocol=url.searchParams.get('protocol')||'';
  if(!['created','schedule'].includes(order)||month&&(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)||order!=='schedule')||day&&(!month||day!=='undated'&&(!calendarDate(day)||!day.startsWith(month+'-'))))fail(400,'Vyberte platný měsíc a den kalendáře.');
  if((from||to)&&(!calendarDate(from)||!calendarDate(to)||to<from||Date.parse(to)-Date.parse(from)>(mapMode?366:6)*86400000||month||day||order!=='schedule'))fail(400,'Vyberte platné období nejvýše sedmi dnů.');
  if(after&&(!calendarDate(after)||order!=='schedule'||month||day||from||to))fail(400,'Vyberte platný začátek následujících návštěv.');
  const termsReady=!!(await one(env.DB,"SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='job_terms'"));
  const phaseSql=phase?phaseClause(phase,termsReady):'';
  if(phase&&!phaseSql)fail(400,'Neplatný filtr stavu práce.');
  const kinds=await readJobKinds(env);
  if(jobType&&!kinds.some(kind=>kind.id===jobType))fail(400,'Vyberte platný druh zakázky.');
  if(!phase&&!['active','all','planned','on_way','in_progress','done','incomplete'].includes(state))fail(400,'Neplatný filtr zakázek.');
  if(protocol&&!['unfinished','missing','draft','ready'].includes(protocol))fail(400,'Neplatný filtr protokolu.');
  if(assignee){validId(assignee);if(!manager&&assignee!==m.user_id)fail(403,'Můžete zobrazit pouze vlastní zakázky.');}
  const cacheSnapshot=url.searchParams.get('cacheSnapshot')==='1',listRevision=cacheSnapshot?((await one(env.DB,"SELECT version FROM settings WHERE key='job-planner-revision'"))?.version||0):null;
  const clauses=phase?[scope]:['j.deleted=0',scope],args=[m.user_id];
  const disciplineFilter=url.searchParams.get('discipline');if(m._workspace&&disciplineFilter&&disciplineFilter!=='all'){clauses.push('j.discipline=?');args.push(disciplineFilter);}
  if(mapMode&&url.searchParams.get('mapUndated')==='1')clauses.push("(j.due_date='' AND NOT EXISTS(SELECT 1 FROM job_terms term WHERE term.job_id=j.id AND term.term_date<>''))");
  if(mapMode==='active'){clauses.push("(j.status<>'done' OR CAST(COALESCE((SELECT value FROM settings WHERE key='job-map-completed:'||j.id),j.updated_at) AS INTEGER)>=?)");args.push(attendanceDayBounds(Date.now()).start);}
  const attention=url.searchParams.get('attention');if(attention){if(attention==='closeoutReview'&&!manager)fail(403,'Schvalování je pouze pro správce.');const f=dashboardJobFilter(attention,new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}));if(!f)fail(400,'Neplatný filtr pozornosti.');clauses.push(f.sql);args.push(...f.args);}
  if(protocol){clauses.push("j.status='done'");clauses.push(protocol==='unfinished'?"("+protocolStateSql+") IN ('missing','draft')":"("+protocolStateSql+")=?");if(protocol!=='unfinished')args.push(protocol);}
  if(jobType){clauses.push('j.job_type=?');args.push(jobType);}
  if(phaseSql)clauses.push(phaseSql);
  else if(state==='active')clauses.push("j.status<>'done'");else if(state!=='all'){clauses.push('j.status=?');args.push(state);}
  if(assignee){clauses.push('(j.assigned_to=? OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) selected WHERE selected.value=?))');args.push(assignee,assignee);}
  if(q){clauses.push("(j.title LIKE ? ESCAPE '\\' OR j.description LIKE ? ESCAPE '\\' OR j.address LIKE ? ESCAPE '\\' OR j.customer_name LIKE ? ESCAPE '\\')");const pattern='%'+q.replace(/[\\%_]/g,'\\$&')+'%';args.push(pattern,pattern,pattern,pattern);}
  let calendar;const includeVisits=url.searchParams.get('includeVisits')==='1';
  const visitsBetween=includeVisits?" OR EXISTS(SELECT 1 FROM json_each(j.visits) v WHERE json_extract(v.value,'$.date') BETWEEN ? AND ?)":"";
  if(after){clauses.push("(COALESCE(NULLIF(j.due_end_date,''),j.due_date)>=?"+(includeVisits?" OR EXISTS(SELECT 1 FROM json_each(j.visits) v WHERE json_extract(v.value,'$.date')>=?)":"")+")");args.push(after);if(includeVisits)args.push(after);}
  const termBetween=termsReady?' OR EXISTS(SELECT 1 FROM job_terms term WHERE term.job_id=j.id AND term.term_date BETWEEN ? AND ?)':'';
  if(from){const finished=mapMode?" OR (j.status='done' AND CAST(COALESCE((SELECT value FROM settings WHERE key='job-map-completed:'||j.id),j.updated_at) AS INTEGER)>=? AND CAST(COALESCE((SELECT value FROM settings WHERE key='job-map-completed:'||j.id),j.updated_at) AS INTEGER)<?)":'';clauses.push("((COALESCE(NULLIF(j.due_end_date,''),j.due_date)>=? AND j.due_date<>'' AND j.due_date<=?)"+termBetween+visitsBetween+finished+')');args.push(from,to);if(termsReady)args.push(from,to);if(includeVisits)args.push(from,to);if(mapMode){const next=new Date(Date.parse(to+'T00:00:00Z')+86400000).toISOString().slice(0,10);args.push(attendanceInstant(from+'T00:00'),attendanceInstant(next+'T00:00'));}}
  if(month){
   const start=month+'-01',end=month+'-31';
   clauses.push("((COALESCE(NULLIF(j.due_end_date,''),j.due_date)>=? AND j.due_date<=?) OR j.due_date=''"+termBetween+visitsBetween+')');args.push(start,end);if(termsReady)args.push(start,end);if(includeVisits)args.push(start,end);
   const rangeOccurs="(j.due_date<>'' AND d.date BETWEEN j.due_date AND COALESCE(NULLIF(j.due_end_date,''),j.due_date))";
   const legacyOccurs=(includeVisits&&termsReady?"("+rangeOccurs+" AND NOT EXISTS(SELECT 1 FROM job_terms any_term WHERE any_term.job_id=j.id))":rangeOccurs)+(termsReady?" OR EXISTS(SELECT 1 FROM job_terms t WHERE t.job_id=j.id AND t.term_date=d.date)":"");
   const occurs=includeVisits?"((json_array_length(j.visits)=0 AND ((json_array_length(j.daily_schedule)=0 AND ("+legacyOccurs+")) OR EXISTS(SELECT 1 FROM json_each(j.daily_schedule) shift WHERE json_extract(shift.value,'$.date')=d.date))) OR EXISTS(SELECT 1 FROM json_each(j.visits) v WHERE json_extract(v.value,'$.date')=d.date))":legacyOccurs;
   const days=await all(env.DB,"WITH RECURSIVE d(date) AS (SELECT ? UNION ALL SELECT date(date,'+1 day') FROM d WHERE date(date,'+1 day')<=date(?,'+1 month','-1 day')) SELECT d.date,COUNT(*) AS count FROM d JOIN jobs j ON ("+occurs+") LEFT JOIN service_reports pr ON pr.job_id=j.id WHERE "+clauses.join(' AND ')+" GROUP BY d.date ORDER BY d.date",start,start,...args);
   const undated=await one(env.DB,"SELECT COUNT(*) AS n FROM jobs j LEFT JOIN service_reports pr ON pr.job_id=j.id WHERE j.due_date='' AND json_array_length(j.visits)=0 AND "+clauses.join(' AND '),...args);
   calendar={days,undatedCount:undated.n};
   if(day==='undated')clauses.push("j.due_date='' AND json_array_length(j.visits)=0");else if(day){clauses.push('('+occurs.replaceAll('d.date','?')+')');args.push(day);if(termsReady)args.push(day);if(includeVisits)args.push(day,day);}
  }
  let selection=null;
  if(phase){
    const dated=termsReady?"(j.due_date<>'' OR EXISTS(SELECT 1 FROM job_terms term WHERE term.job_id=j.id AND term.term_date<>''))":"j.due_date<>''";
    const countFrom=protocol?'jobs j LEFT JOIN service_reports pr ON pr.job_id=j.id':'jobs j';
    const count=await one(env.DB,`SELECT COUNT(*) total,COUNT(DISTINCT CASE WHEN IFNULL(j.customer_id,'')<>'' THEN j.customer_id ELSE 'job:'||j.id END) customers,COALESCE(SUM(CASE WHEN j.deleted=0 AND j.status='planned' AND NOT ${dated} THEN 1 ELSE 0 END),0) waiting,COALESCE(SUM(CASE WHEN j.deleted=0 AND j.status='planned' AND ${dated} THEN 1 ELSE 0 END),0) scheduled,COALESCE(SUM(CASE WHEN j.deleted=0 AND j.status IN ('on_way','in_progress') THEN 1 ELSE 0 END),0) active,COALESCE(SUM(CASE WHEN j.deleted=0 AND j.status='done' THEN 1 ELSE 0 END),0) done FROM ${countFrom} WHERE `+clauses.join(' AND '),...args);
    selection={total:count.total,customers:count.customers,counts:{waiting:count.waiting,scheduled:count.scheduled,active:count.active,done:count.done},phase,jobType:jobType||''};
  }
  const statusKey=jobRankSql,dateKey="CASE WHEN j.due_date='' THEN '9999-99-99' ELSE j.due_date END",timeKey="CASE WHEN j.planned_start<>'' THEN j.planned_start WHEN j.start_time='' THEN '24:00' ELSE j.start_time END",filter=encodeURIComponent(JSON.stringify([state,phase,assignee,q,month,day,...(mapMode?[mapMode,url.searchParams.get('mapUndated')||'',new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})]:[]),...(attention?[attention]:[]),...(jobType?[jobType]:[]),...(from?[from,to]:[]),...(after?[after]:[]),protocol,url.searchParams.get('discipline')||'',m._workspace?.authorizationVersion||0,includeVisits?'visits':'legacy','work-order-v4']));
  const cursor=url.searchParams.get('cursor');if(cursor){let c;try{if(cursor.length>3000)throw Error();c=JSON.parse(atob(cursor));}catch{fail(400,'Neplatná stránka zakázek.');}if(!c)fail(400,'Neplatná stránka zakázek.');validId(c.id);
   if(order==='schedule'){
    if(c.order!=='schedule'||c.filter!==filter||![0,1,2,3].includes(c.completed)||!calendarDate(c.date)&&c.date!=='9999-99-99'||!clock(c.time)&&c.time!=='24:00')fail(400,'Řazení se změnilo nebo stránka není platná. Obnovte seznam zakázek.');
    clauses.push(`(${statusKey},${dateKey},${timeKey},j.id)>(?,?,?,?)`);args.push(c.completed,c.date,c.time,c.id);
   }else{if(!Number.isSafeInteger(c.at)||c.at<0)fail(400,'Neplatná stránka zakázek.');clauses.push('(j.created_at<? OR (j.created_at=? AND j.id<?))');args.push(c.at,c.at,c.id);}
  }
  const ordering=order==='schedule'?`${statusKey},${dateKey},${timeKey},j.id`:'j.created_at DESC,j.id DESC';
  const rows=await all(env.DB,select+' WHERE '+clauses.join(' AND ')+' ORDER BY '+ordering+' LIMIT 101',...args),more=rows.length>100,list=rows.slice(0,100),last=list.at(-1);
  const listRevisionAfter=cacheSnapshot?((await one(env.DB,"SELECT version FROM settings WHERE key='job-planner-revision'"))?.version||0):null;
  const jobs=await withSchedules(env,list.map(row=>{const job=record(row);if(row.deleted)job.deleted=1;return job;}),{map:!!mapMode,includeVisits});
  return json({...cacheSnapshot?{listRevision:listRevision===listRevisionAfter?listRevision:null}:{},jobs,...(selection?{selection}:{}),nextCursor:more?btoa(JSON.stringify(order==='schedule'?{order,filter,completed:last.status==='in_progress'?0:last.status==='incomplete'?2:last.status==='done'?3:1,date:last.due_date||'9999-99-99',time:last.planned_start||last.start_time||'24:00',id:last.id}:{at:last.created_at,id:last.id})):null,...(calendar?{calendar}:{})});
 }
 const match=path.match(/^\/api\/jobs\/([-a-zA-Z0-9_]{1,100})(\/(?:status|departure|geocode|completion|completion-target|visits|actual-work))?$/);if(!match)fail(404,'Zakázka nebyla nalezena.');
 const id=match[1],statusOnly=match[2]==='/status',departure=match[2]==='/departure';
 const find=()=>one(env.DB,select+' WHERE j.id=? AND j.deleted=0 AND '+scope,id,m.user_id);
 if(match[2]==='/actual-work')return handleJobActualWork(request,env,m,h,await find());
 if(match[2]==='/visits')return handleJobVisits(request,env,m,h,await find());
 if(match[2]==='/geocode')return await handleJobGeocode(request,env,m,h,()=>one(env.DB,select+' WHERE j.id=? AND j.deleted=0 AND '+managerGate,id,m.user_id));
 if(method==='GET'&&!statusOnly&&!departure&&!['/completion','/completion-target'].includes(match[2])){const row=await find();if(!row)fail(404,'Zakázka nebyla nalezena.');const terms=await jobTermRows(env,id),job={...record(row),attempts:await jobAttempts(env,id),terms};return json({job:{...job,workPhase:workPhase(job),workPhaseLabel:statusLabel(job)}});}
 if(['/completion','/completion-target'].includes(match[2])){const result=await handleJobCompletion(request,env,m,id,h);const row=await find();if(!row)fail(404,'Zakázka již není dostupná.');return json({job:record(row),...result});}
 if(departure&&method==='POST'){await runAttendanceRules(env,{reminders:false});if(await timeDailyClosed(env,id,m.user_id))fail(409,'Dnešní práci obnovte tlačítkem Obnovit práci týmu.',{code:'closeout_reopen_required'});
  const old=await find();if(!old)fail(404,'Zakázka nebyla nalezena.');if(!['owner','administrator','admin','worker'].includes(m.role))fail(403,'Odjezd může zaznamenat přiřazený pracovník nebo správce.');
  const b=await body(request,4000);checkKeys(b,['version','arrivalDate','arrivalTime']);const version=expectedVersion(b.version),arrivalDate=cleanText(b.arrivalDate,10,true),arrivalTime=cleanText(b.arrivalTime,5,true);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Date.now())).map(p=>[p.type,p.value])),today=parts.year+'-'+parts.month+'-'+parts.day,tomorrow=new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10),nowTime=parts.hour+':'+parts.minute;
  await assertFieldLegacySafe(env,id,today,fail);
  if(!calendarDate(arrivalDate)||!clock(arrivalTime)||arrivalDate<today||arrivalDate>tomorrow||arrivalDate===today&&arrivalTime<nowTime)fail(400,'Zadejte předpokládaný příjezd dnes nebo zítra, který ještě nenastal.');
  if(old.status==='incomplete')fail(409,'Pokus skončil. Nejdříve zakázku znovu naplánujte nebo vraťte do práce.');
  if(old.status==='done')fail(409,'Dokončenou zakázku nejdříve znovu otevřete.');
  if(old.status==='on_way'&&old.version===version+1&&old.departure_by===m.user_id&&old.arrival_date===arrivalDate&&old.arrival_time===arrivalTime)return json({job:record(old),replayed:true});
  const gate="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND (actor.role IN ('owner','administrator','admin') OR (actor.role='worker' AND (jobs.assigned_to=actor.user_id OR EXISTS(SELECT 1 FROM json_each(jobs.assigned_users) selected WHERE selected.value=actor.user_id)) AND jobs.service_approval='confirmed')))";
  if(old.version!==version)fail(409,'Zakázku mezitím změnil kolega. Obnovte ji.');
  if(h.features?.attendance!==false&&!await env.DB.prepare('SELECT id FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND end_at IS NULL AND suspended_at IS NULL').bind(m.user_id).first())fail(409,'Před odjezdem zaznamenejte příchod v docházce.',{code:'attendance_required'});
  const time= h.timeTracking&&h.features?.attendance!==false?await timeLegacyStatements(env,m,old,'travel',fail,{arrivalDate,arrivalTime,legacyCrewDay:today}):[];
  const result=(await timeBatch(env,[...time,env.DB.prepare("UPDATE jobs SET status='on_way',incomplete_reason='',arrival_date=?,arrival_time=?,departure_at=?,departure_by=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND deleted=0 AND status<>'done' AND "+gate+' AND '+fieldNoActiveCrewSql).bind(arrivalDate,arrivalTime,Date.now(),m.user_id,Date.now(),m.user_id,id,version,m.user_id,id,today)],fail)).at(-1);if(time.length)myTime=await timeState(env,m.user_id,m);
  if(!result.meta.changes)fail(409,'Zakázku mezitím změnil kolega. Obnovte ji a čas příjezdu zkontrolujte.');const row=await find();if(!row)fail(404,'Zakázka už vám není přiřazená.');return json({job:record(row)});
 }
 if(statusOnly&&method==='PATCH'){
  // Assigned readers can update their task's state, without editing the assignment or brief.
  const old=await find();if(!old)fail(404,'Zakázka nebyla nalezena.');
  const b=await body(request,12000);checkKeys(b,['version','status','incompleteReason']);const version=expectedVersion(b.version),{status,reason}=statusData(b);
  if(status==='in_progress'){const missing=await formRequiredPending(env,old,'before');if(missing.length)fail(409,'Před zahájením vyplňte: '+missing.join(', '),{code:'required_forms'});if(await timeDailyClosed(env,id,m.user_id))fail(409,'Dnešní práci obnovte tlačítkem Obnovit práci týmu.',{code:'closeout_reopen_required'});}
  if(status==='on_way'&&old.status!=='on_way')fail(400,'Použijte tlačítko Jsem na cestě a vyplňte příjezd.');
  if(['done','incomplete'].includes(status))await assertJobCloseoutReviewed(env,m,id,fail);
  if(old.service_period_id&&status==='done')fail(400,'Před dokončením servisní zakázky vyplňte servisní protokol.');
  const gate="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND (actor.role IN ('owner','administrator','admin') OR ((jobs.assigned_to=actor.user_id OR EXISTS(SELECT 1 FROM json_each(jobs.assigned_users) selected WHERE selected.value=actor.user_id)) AND jobs.service_approval='confirmed')))";
  if(old.version!==version)fail(409,'Zakázku mezitím změnil kolega. Obnovte ji.');
  const fieldStatusDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
  const fieldGuard=['in_progress','done','incomplete'].includes(status);
  if(fieldGuard)await assertFieldLegacySafe(env,id,fieldStatusDay,fail);
  const timeKind=status==='in_progress'?'work':['done','incomplete'].includes(status)?'stop':null,time=timeKind&&(timeKind==='stop'||h.timeTracking&&h.features?.attendance!==false)?await timeLegacyStatements(env,m,old,timeKind,fail,{legacyCrewDay:fieldGuard?fieldStatusDay:null}):[];
  const finishToken=crypto.randomUUID(),finish=status==='done'&&old.status!=='done'?await checklistFinishPlan(env,m,old,fail,{token:finishToken,targetVersion:version+1}):{before:[],after:[]};
  let result;try{result=(await timeBatch(env,[...finish.before,...time,env.DB.prepare('UPDATE jobs SET status=?,incomplete_reason=?,version=version+1,updated_at=?,updated_by=?,service_operation=CASE WHEN ? THEN ? ELSE service_operation END WHERE id=? AND version=? AND deleted=0 AND '+gate+(fieldGuard?' AND '+fieldNoActiveCrewSql:'')).bind(status,reason,Date.now(),m.user_id,finish.before.length?1:0,finishToken,id,version,m.user_id,...(fieldGuard?[id,fieldStatusDay]:[])),...finish.after],fail))[finish.before.length+time.length];}catch(e){checklistFinishFailure(e,fail);}if(time.length)myTime=await timeState(env,m.user_id,m);
  if(!result.meta.changes)fail(409,'Zakázku mezitím změnil správce nebo kolega. Obnovte seznam.');const row=await find();if(!row)fail(404,'Zakázka už vám není přiřazená.');return json({job:record(row)});
 }
 if(!statusOnly&&!departure&&['PUT','DELETE'].includes(method)){
  checkManager();const b=await body(request,96000);checkKeys(b,method==='DELETE'?['version']:['requestedWindows','version','discipline','title','jobType','customerId','customerAddressId','customerName','city','description','address','gardenId','assignedTo','assignedTos','dueDate','dueEndDate','dailySchedule','startTime','endTime','status','incompleteReason','defectIds','plannedStart','estimatedMinutes','arrivalWindowStart','arrivalWindowEnd','legacyTimeMeaning','allowOverlaps','previewRevision','terms']);
  const version=expectedVersion(b.version),old=await one(env.DB,'SELECT * FROM jobs WHERE id=?',id);
  if(old?.deleted)fail(409,'Tato zakázka už byla smazána.',{code:'job_deleted'});if((old?.version||0)!==version)fail(409,'Zakázku mezitím změnil správce nebo kolega. Obnovte seznam.');
  if(method==='DELETE'){
   if(!old)fail(404,'Zakázka nebyla nalezena.');if(await one(env.DB,'SELECT 1 FROM job_time_intervals WHERE job_id=? AND end_at IS NULL',id))fail(409,'Nejdříve ukončete otevřenou pracovní dobu zakázky.');const result=await execute(env.DB,'UPDATE jobs SET deleted=1,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND deleted=0 AND '+managerGate,Date.now(),m.user_id,id,version,m.user_id);if(!result.meta.changes)fail(409,'Zakázku se nepodařilo smazat. Obnovte seznam a ověřte oprávnění.');return json({ok:true});
  }
  if(old&&['done','incomplete'].includes(b.status))await assertJobCloseoutReviewed(env,m,id,fail);
  let requestedWindows;if(b.requestedWindows!==undefined){try{requestedWindows=normalizeRequestedWindows(b.requestedWindows);}catch(e){fail(400,e.message);}}
  const discipline=workspaceWriteDiscipline(m,b,old,fail);
  const jobType=b.jobType??old?.job_type??'service';if(!(await readJobKinds(env)).some(kind=>kind.id===jobType))fail(400,'Vyberte druh práce z číselníku zakázek.');
  const customerId=Object.hasOwn(b,'customerId')?(b.customerId===null?null:validId(b.customerId)):(old?.customer_id||null);
  const customerAddressId=customerId?(Object.hasOwn(b,'customerAddressId')?(b.customerAddressId===null?null:validId(b.customerAddressId)):(old?.customer_id===customerId?old?.customer_address_id||null:null)):null;
  if(!customerId&&b.customerAddressId!=null)fail(400,'Nejdříve vyberte zákazníka pro tuto adresu.');
  if(h.features?.customers===false&&customerId!==(old?.customer_id||null))fail(403,'Seznam zákazníků je v nastavení týmu vypnutý.');
  const contact=customerId?await one(env.DB,'SELECT * FROM customers WHERE id=?',customerId):null;
  if(customerId&&(!contact||contact.deleted&&customerId!==old?.customer_id))fail(400,'Vyberte dostupného zákazníka.');
  if(customerAddressId&&contact&&!JSON.parse(contact.addresses).some(a=>a.id===customerAddressId)&&!(customerId===old?.customer_id&&customerAddressId===old?.customer_address_id))fail(400,'Vybraná adresa už u zákazníka není. Vyberte ji znovu.');
  const selectedAddress=contact&&customerAddressId?JSON.parse(contact.addresses).find(address=>address.id===customerAddressId):null;
  const customerName=Object.hasOwn(b,'customerName')?cleanText(b.customerName,160):(old?.customer_name??contact?.name??''),city=Object.hasOwn(b,'city')?cleanText(b.city,120):(old?.city??selectedAddress?.city??'');
  const title=cleanText(b.title,120,true),description=cleanText(b.description??'',4000),address=cleanText(b.address??'',500),assignment=await jobAssignment(env,{...b,discipline},old,fail,{allowUnassigned:true}),assignedTo=assignment.assignedTo,dueDate=cleanText(b.dueDate??'',10),gardenId=b.gardenId==null?null:validId(b.gardenId),initialStatus=statusData(b),now=Date.now();let {status,reason}=initialStatus;
  if(old&&visitRows(old).some(v=>![assignment.assignedTo,...assignment.additional].includes(v.userId)))fail(409,'Nejdříve upravte návštěvy pracovníka, kterého odebíráte.');
  if(dueDate){const date=new Date(dueDate+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==dueDate||Number(dueDate.slice(0,4))<1000)fail(400,'Vyberte platný termín zakázky.');}
  const dueEndDate=Object.hasOwn(b,'dueEndDate')?b.dueEndDate:(dueDate===old?.due_date?old?.due_end_date||'':'');
  if(typeof dueEndDate!=='string'||dueEndDate&&(!dueDate||!calendarDate(dueEndDate)||dueEndDate<dueDate||Date.parse(dueEndDate)-Date.parse(dueDate)>365*86400000))fail(400,'Konec zakázky musí být nejvýše rok po začátku.');
  if(dueEndDate&&dueEndDate!==dueDate&&(jobType!=='installation'||old?.service_period_id))fail(400,'Vícedenní termín je dostupný pouze u realizace mimo servisní předplatné.');
  const dailyInput=b.dailySchedule===undefined?JSON.parse(old?.daily_schedule||'[]'):b.dailySchedule;
  if(!Array.isArray(dailyInput)||dailyInput.length>366)fail(400,'Rozpis smí obsahovat nejvýše 366 pracovních směn.');
  if(dailyInput.length&&(!dueDate||jobType!=='installation'))fail(400,'Denní rozpis vyžaduje naplánovanou realizaci.');
  const team=new Set([assignedTo,...assignment.additional].filter(Boolean)),shiftKeys=new Set();
  const dailySchedule=dailyInput.map(row=>{
   if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!['id','date','userId','startTime','endTime'].includes(k)))fail(400,'Neplatná směna.');
   const {date,userId,startTime,endTime}=row;
   if(!calendarDate(date)||date<dueDate||date>(dueEndDate||dueDate)||!team.has(userId)||typeof startTime!=='string'||typeof endTime!=='string'||!clock(startTime)||!clock(endTime)||endTime<=startTime)fail(400,'Směna musí patřit do termínu realizace, přiřazenému kolegovi a mít platný čas od–do.');
   const key=date+'|'+userId;if(shiftKeys.has(key))fail(400,'Kolega může mít jednu plánovanou směnu za den.');shiftKeys.add(key);
   return {id:key.replace('|','_'),date,userId,startTime,endTime};
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.userId.localeCompare(b.userId));
  const scheduleJSON=JSON.stringify(dailySchedule);
  const startTime=cleanText(Object.hasOwn(b,'startTime')?b.startTime:old?.start_time||'',5),endTime=cleanText(Object.hasOwn(b,'endTime')?b.endTime:old?.end_time||'',5);
  if(startTime&&!clock(startTime)||endTime&&!clock(endTime))fail(400,'Čas zadejte ve formátu HH:MM.');
  if((startTime||endTime)&&!dueDate)fail(400,'K času návštěvy vyberte také datum.');
  if(endTime&&(!startTime||endTime<=startTime))fail(400,'Čas do musí být později než čas od v témže dni.');
  if(status==='on_way'&&old?.status!=='on_way')fail(400,'Použijte tlačítko Jsem na cestě a vyplňte příjezd.');
  const work=validateWorkSchedule(b,old,fail);
  const rescheduled=old?.status==='incomplete'&&(dueDate!==old.due_date||dueEndDate!==old.due_end_date||startTime!==old.start_time||endTime!==old.end_time||work.plannedStart!==old.planned_start||work.estimatedMinutes!==old.estimated_minutes||assignedTo!==old.assigned_to||JSON.stringify(assignment.additional)!==old.assigned_users);
  if(rescheduled&&status==='incomplete'){status='planned';reason='';}
  if(old?.service_period_id){if(status==='done'&&old.status!=='done')fail(400,'Dokončete zakázku přes servisní protokol.');if(customerId!==old.customer_id||gardenId!==old.garden_id)fail(400,'Zákazníka a zahradu servisního předplatného nelze měnit v zakázce.');const p=await one(env.DB,'SELECT start_date,end_date FROM subscription_periods WHERE id=?',old.service_period_id);if(!dueDate||dueDate<p.start_date||dueDate>p.end_date)fail(400,'Servisní termín musí být v platnosti sjednaného období.');}
  const assignee=assignedTo?await one(env.DB,'SELECT user_id,name FROM members WHERE user_id=?',assignedTo):{user_id:'',name:''};if(!assignee)fail(400,'Vyberte současného člena týmu.');
  if(gardenId&&!await one(env.DB,'SELECT id FROM gardens WHERE id=? AND deleted=0',gardenId))fail(400,'Vyberte dostupnou zahradu nebo zakázku bez zahrady.');
  if(customerId&&!gardenId&&(!old||old.customer_id!==customerId)&&(await one(env.DB,'SELECT COUNT(*) count FROM gardens WHERE customer_id=? AND deleted=0',customerId)).count>1)fail(400,'Zákazník má více zahrad. Vyberte konkrétní zahradu.');if(gardenId&&customerId){const g=await one(env.DB,'SELECT customer_id FROM gardens WHERE id=? AND deleted=0',gardenId);if(g?.customer_id&&g.customer_id!==customerId)fail(400,'Vybraná zahrada patří jinému zákazníkovi.');}
  if((work.plannedStart||work.arrivalWindowStart)&&!dueDate)fail(400,'K času vyberte datum návštěvy.');if(b.allowOverlaps!==undefined&&typeof b.allowOverlaps!=='boolean')fail(400,'Neplatné potvrzení kolize.');const explicitPlan=['plannedStart','estimatedMinutes','arrivalWindowStart','arrivalWindowEnd'].some(k=>Object.hasOwn(b,k));const movedKnownWork=!!work.plannedStart&&old&&(dueDate!==old.due_date||assignedTo!==old.assigned_to||JSON.stringify(assignment.additional)!==old.assigned_users||old.status==='done'&&status!=='done');let inspection=null;if(explicitPlan||movedKnownWork||dailySchedule.length||dueEndDate!==(old?.due_end_date||'')){inspection=await inspectWorkSchedule(env,[{id,title,dueDate,dueEndDate,dailySchedule,requestedWindows,status,assignedTos:[assignedTo,...assignment.additional],...work}]);if((inspection.overlaps.length||inspection.warnings.length)&&!b.allowOverlaps)fail(409,'Zkontrolujte plán práce před uložením.',{code:'job_schedule_warning',preview:inspection});if(b.allowOverlaps&&b.previewRevision!==inspection.revision)fail(409,'Rozpis se od kontroly změnil. Obnovte jej před uložením.',{code:'planner_conflict'});}
  const linked=await all(env.DB,'SELECT d.id,d.garden_id,d.status,d.discipline FROM garden_defect_jobs l JOIN garden_defects d ON d.id=l.defect_id WHERE l.job_id=?',id);
  if(m._workspace&&linked.some(d=>d.discipline!==discipline))fail(400,'Zakázka a závada musí patřit stejnému oboru.');
  if(linked.some(d=>d.garden_id!==gardenId))fail(400,'Zakázka už řeší závady jiné zahrady. Zahradu nelze změnit.');
  const defectIds=b.defectIds===undefined?[]:b.defectIds;if(!Array.isArray(defectIds)||defectIds.length>100||new Set(defectIds).size!==defectIds.length)fail(400,'Vyberte nejvýše 100 závad.');
  if(defectIds.length){
   for(const did of defectIds)validId(did);
   const defects=await all(env.DB,`SELECT d.id,d.discipline,
    (d.garden_id=? AND (d.status<>'resolved' OR EXISTS(
      SELECT 1 FROM garden_defect_jobs l WHERE l.defect_id=d.id AND l.job_id=?
    ))) AS eligible
    FROM garden_defects d WHERE d.id IN (SELECT value FROM json_each(?))`,gardenId,id,JSON.stringify(defectIds));
   const byId=new Map(defects.map(d=>[d.id,d]));
   for(const did of defectIds){
    const defect=byId.get(did);
    if(m._workspace&&(!defect||defect.discipline!==discipline))fail(400,'Závada musí patřit oboru zakázky.');
    if(!defect?.eligible)fail(400,'Závada musí patřit vybrané zahradě a být otevřená.');
   }
  }
  const fieldPutDay=old&&old.status!==status?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date()):null;
  if(fieldPutDay)await assertFieldLegacySafe(env,id,fieldPutDay,fail);
  const linkOperation=crypto.randomUUID(),jobStatements=[],queue=(db,sql,...args)=>{const stmt=db.prepare(sql).bind(...args);jobStatements.push(stmt);return null;};
  const targets="(?='' OR EXISTS(SELECT 1 FROM members target WHERE target.user_id=?)) AND (? IS NULL OR EXISTS(SELECT 1 FROM gardens g WHERE g.id=? AND g.deleted=0)) AND (? IS NULL OR EXISTS(SELECT 1 FROM customers c WHERE c.id=? AND (c.deleted=0 OR c.id=?)))";
  const planGate=inspection?' AND EXISTS(SELECT 1 FROM settings WHERE key=\'job-planner-revision\' AND version=?)':'',planArgs=inspection?[inspection.revision]:[];let result;
  if(old)result=queue(env.DB,'UPDATE jobs SET title=?,job_type=?,customer_id=?,customer_address_id=?,customer_name=?,city=?,description=?,address=?,garden_id=?,assigned_to=?,assigned_users=?,assigned_name=?,due_date=?,due_end_date=?,daily_schedule=?,start_time=?,end_time=?,status=?,incomplete_reason=?,version=version+1,updated_at=?,updated_by=?,service_operation=?,planned_start=?,estimated_minutes=?,arrival_window_start=?,arrival_window_end=?,legacy_time_meaning=? WHERE id=? AND version=? AND deleted=0 AND '+managerGate+' AND '+targets+planGate+(fieldPutDay?' AND '+fieldNoActiveCrewSql:''),title,jobType,customerId,customerAddressId,customerName,city,description,address,gardenId,assignedTo,JSON.stringify(assignment.additional),assignee.name,dueDate,dueEndDate,scheduleJSON,startTime,endTime,status,reason,now,m.user_id,linkOperation,work.plannedStart,work.estimatedMinutes,work.arrivalWindowStart,work.arrivalWindowEnd,work.legacyTimeMeaning,id,version,m.user_id,assignedTo,assignedTo,gardenId,gardenId,customerId,customerId,old?.customer_id||null,...planArgs,...(fieldPutDay?[id,fieldPutDay]:[]));
  else result=queue(env.DB,'INSERT OR IGNORE INTO jobs(discipline,id,service_operation,planned_start,estimated_minutes,arrival_window_start,arrival_window_end,legacy_time_meaning,title,job_type,customer_id,customer_address_id,customer_name,city,description,address,garden_id,assigned_to,assigned_users,assigned_name,due_date,due_end_date,daily_schedule,start_time,end_time,status,incomplete_reason,version,created_at,updated_at,created_by,updated_by,deleted) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,0 WHERE '+managerGate+' AND '+targets+planGate,discipline,id,linkOperation,work.plannedStart,work.estimatedMinutes,work.arrivalWindowStart,work.arrivalWindowEnd,work.legacyTimeMeaning,title,jobType,customerId,customerAddressId,customerName,city,description,address,gardenId,assignedTo,JSON.stringify(assignment.additional),assignee.name,dueDate,dueEndDate,scheduleJSON,startTime,endTime,status,reason,now,now,m.user_id,m.user_id,m.user_id,assignedTo,assignedTo,gardenId,gardenId,customerId,customerId,old?.customer_id||null,...planArgs);
  for(const did of defectIds){const eid=crypto.randomUUID(),gate="EXISTS(SELECT 1 FROM jobs WHERE id=? AND version=? AND garden_id=? AND service_operation=? AND updated_by=? AND deleted=0) AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))",args=[id,version+1,gardenId,linkOperation,m.user_id,m.user_id];
   jobStatements.push(env.DB.prepare(`INSERT OR IGNORE INTO garden_defect_events(id,defect_id,actor_id,actor_name,at,hash,record) SELECT ?,?,?,?,?,?,? WHERE ${gate} AND NOT EXISTS(SELECT 1 FROM garden_defect_jobs WHERE defect_id=? AND job_id=?)`).bind(eid,did,m.user_id,m.name,now,'link',JSON.stringify({kind:'repair_link',jobId:id}),...args,did,id));
   jobStatements.push(env.DB.prepare(`INSERT OR IGNORE INTO garden_defect_jobs(defect_id,job_id,created_at,created_by) SELECT ?,?,?,? WHERE ${gate} AND EXISTS(SELECT 1 FROM garden_defects WHERE id=? AND garden_id=?)`).bind(did,id,now,m.user_id,...args,did,gardenId));
  }
  if(b.terms!==undefined){
    if(!Array.isArray(b.terms)||b.terms.length>14)fail(400,'Zakázka může mít nejvýše 14 termínů.');
    const seen=new Set(),normalized=[];
    for(const term of b.terms){
      if(!term||typeof term!=='object'||Array.isArray(term))fail(400,'Neplatný termín.');
      const date=typeof term.date==='string'?term.date:'';
      if(!calendarDate(date)||seen.has(date))fail(400,'Každý termín musí mít vlastní platné datum.');
      seen.add(date);
      const start=clock(term.start)?term.start:'07:00',end=clock(term.end)?term.end:'15:00';
      if(end<=start)fail(400,'Konec termínu musí být po začátku.');
      const people=Array.isArray(term.people)?term.people:[];
      if(people.length>20||people.some(person=>typeof person!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(person))||new Set(people).size!==people.length)fail(400,'Neplatný pracovník termínu.');
      normalized.push({date,start,end,people,status:['planned','done'].includes(term.status)?term.status:'planned',note:cleanText(term.note||'',300)});
    }
    if(normalized.length&&!b.allowOverlaps){
      const marks=normalized.map(()=>'?').join(',');
      let existing=[];
      try{existing=await all(env.DB,`SELECT j.title,t.term_date,t.start_time,t.end_time,t.assigned_users FROM job_terms t JOIN jobs j ON j.id=t.job_id WHERE j.deleted=0 AND j.status<>'done' AND j.id<>? AND t.term_date IN (${marks})`,id,...normalized.map(term=>term.date));}catch{existing=[];}
      const hits=[];
      for(const term of normalized) for(const row of existing){
        if(row.term_date!==term.date||term.end<=row.start_time||row.end_time<=term.start) continue;
        const theirs=JSON.parse(row.assigned_users||'[]');
        if(term.people.some(person=>theirs.includes(person))) hits.push({kind:'overlap',otherTitle:row.title,date:term.date,startTime:row.start_time,endTime:row.end_time});
      }
      if(hits.length){const revision=(await one(env.DB,"SELECT version FROM settings WHERE key='job-planner-revision'"))?.version||0;fail(409,'Zkontrolujte kolize jednotlivých termínů.',{code:'job_schedule_warning',preview:{revision,overlaps:hits.slice(0,8),warnings:[]}});}
    }
    jobStatements.push(env.DB.prepare('DELETE FROM job_terms WHERE job_id=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND version=? AND updated_by=? AND deleted=0)').bind(id,id,version+1,m.user_id));
    normalized.forEach((term,index)=>jobStatements.push(env.DB.prepare('INSERT INTO job_terms(id,job_id,term_date,start_time,end_time,assigned_users,status,note,sort_order) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND version=? AND updated_by=? AND deleted=0)').bind(id+':'+term.date,id,term.date,term.start,term.end,JSON.stringify(term.people),term.status,term.note,index,id,version+1,m.user_id)));
  }
  if(requestedWindows!==undefined)jobStatements.push(env.DB.prepare("INSERT INTO settings(key,value,version) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND service_operation=?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1").bind('job-requested:'+id,JSON.stringify(requestedWindows),id,linkOperation));
  const kind=old&&old.status!==status?(status==='in_progress'?'work':['done','incomplete'].includes(status)?'stop':null):null,time=kind&&(kind==='stop'||h.timeTracking&&h.features?.attendance!==false)?await timeLegacyStatements(env,m,old,kind,fail):[];
  const finish=status==='done'&&old?.status!=='done'?await checklistFinishPlan(env,m,{...old,id,discipline,job_type:jobType,version:old?.version||0},fail,{token:linkOperation,targetVersion:version+1,creation:!old,sourceVersion:old?.version||0}):{before:[],after:[]};
  try{result=(await timeBatch(env,[...finish.before,...time,...jobStatements,...(time.length?[timeAssertApplied(env,id,m.user_id,linkOperation)]:[]),...finish.after],fail))[finish.before.length+time.length];}catch(e){checklistFinishFailure(e,fail);}if(time.length)myTime=await timeState(env,m.user_id,m);
  if(!result.meta.changes)fail(409,'Zakázku nebo její přiřazení mezitím někdo změnil. Obnovte seznam a ověřte oprávnění.');
  const row=await find();if(!row)fail(404,'Zakázka už není dostupná.');return json({job:record(row)});
 }
 fail(405,'Nepodporovaná operace.');
}

// Assignment files live separately from service report photographs.
async function handleJobAttachments(request,env,m,h){
 const {one,json,fail,boundedBytes,cleanText}=h,url=new URL(request.url),parts=url.pathname.split('/'),jobId=parts[3],fileId=parts[5],method=request.method;
 const access=async()=>{const job=await one(env.DB,`SELECT j.id FROM jobs j WHERE j.id=? AND j.deleted=0 AND ${workspaceJobScope()}`,jobId,m.user_id);if(!job)fail(404,'Zakázka není dostupná.');};
 await access();
 const prefix='job-attachments/'+jobId+'/',key=prefix+fileId;
 if(method==='GET'&&!fileId){let cursor,files=[];do{const page=await env.BUCKET.list({prefix,include:['customMetadata'],limit:1000,...(cursor?{cursor}:{})});files.push(...page.objects.map(o=>({id:o.key.slice(prefix.length),name:o.customMetadata?.name||'Příloha',size:o.size})));cursor=page.truncated?page.cursor:null;}while(cursor);await access();return json({files});}
 if(method==='GET'&&fileId){const object=await env.BUCKET.get(key);if(!object)fail(404,'Příloha nebyla nalezena.');await access();return new Response(object.body,{headers:{'content-type':object.httpMetadata?.contentType||'application/octet-stream','content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(object.customMetadata?.name||'priloha').replace(/'/g,'%27'),'cache-control':'private, no-store','x-content-type-options':'nosniff'}});}
 const manager=await one(env.DB,"SELECT role FROM members WHERE user_id=?",m.user_id);if(!['owner','administrator','admin'].includes(manager?.role))fail(403,'Podklady k zadání spravuje správce.');
 if(method==='PUT'&&fileId){
  const bytes=await boundedBytes(request,20*1024*1024);if(!bytes.length)fail(400,'Prázdný soubor nelze přiložit.');
  let name=request.headers.get('x-file-name')||'priloha';try{name=decodeURIComponent(name);}catch{}name=cleanText(name,180).replace(/[\r\n\/\\]/g,'_')||'priloha';
  const mime=(request.headers.get('content-type')||'application/octet-stream').split(';')[0];
  await access();await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:mime},customMetadata:{name}});return json({ok:true,id:fileId});
 }
 if(method==='DELETE'&&fileId){await access();await env.BUCKET.delete(key);return json({ok:true});}
 fail(405,'Nepodporovaná operace.');
}
