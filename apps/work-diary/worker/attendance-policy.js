import {attendanceDayBounds,attendanceLocal} from '../web/attendance-model.js';
import {workspaceTransferFrozen} from './workspace-transfer-control.js';
import {workspacePreferenceKey} from './workspace-context.js';
import {normalizeFeatures} from '../web/features.js';
import {tenantFeaturePolicy} from './tenant-platform.js';
// Boundary is a suspension marker, never an invented departure. All writes are
// fenced by shift version and audited in the same transaction.
export async function runAttendanceRules(env,{now=Date.now(),reminders=true}={}){
 if(env._workspaceLicenseActive===false||await workspaceTransferFrozen(env))return;
 const flags=(await tenantFeaturePolicy(env,normalizeFeatures(JSON.parse((await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(workspacePreferenceKey(env,'features')).first())?.value||'{}')))).features;
 if(flags.attendance===false)return;
 const day=attendanceDayBounds(now),db=env.DB;
 const rows=(await db.prepare('SELECT * FROM attendance_shifts WHERE deleted_at IS NULL AND end_at IS NULL AND suspended_at IS NULL AND start_at<?').bind(day.start).all()).results||[];
 for(const row of rows){
  const boundary=attendanceDayBounds(row.start_at).end,op=crypto.randomUUID(),gate='EXISTS(SELECT 1 FROM attendance_review_events WHERE id=?)';
  await db.batch([
   db.prepare("INSERT INTO attendance_review_events(id,shift_id,actor_id,at,decision,reason,before_value,after_value) SELECT ?,?,'system',?,'suspend','Chybí odchod po skončení dne',?,? WHERE EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND version=? AND end_at IS NULL AND suspended_at IS NULL AND deleted_at IS NULL)").bind(op,row.id,now,JSON.stringify({startAt:row.start_at,endAt:null}),JSON.stringify({startAt:row.start_at,endAt:null,suspendedAt:boundary}),row.id,row.version),
   db.prepare("UPDATE attendance_shifts SET suspended_at=?,review_state='pending',review_reasons=json_insert(review_reasons,'$[#]','missing_departure'),version=version+1,updated_at=? WHERE id=? AND version=? AND "+gate).bind(boundary,now,row.id,row.version,op),
   db.prepare('UPDATE job_time_states SET version=version+1 WHERE user_id=? AND '+gate).bind(row.user_id,op),
   db.prepare("UPDATE job_time_intervals SET suspended_at=?,approval='pending',version=version+1,updated_at=? WHERE shift_id=? AND end_at IS NULL AND suspended_at IS NULL AND "+gate).bind(boundary,now,row.id,op),
   db.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,user_id,'attendance_missing_departure',?,'Chybí odchod z docházky','Odchod nebyl zaznamenán. Doplňte skutečný čas a důvod opravy. Hodiny čekají na schválení.',? FROM members WHERE (user_id=? OR role IN ('owner','administrator','admin')) AND "+gate).bind('missing-departure:'+row.id,row.id,now,row.user_id,op)
  ]);
 }
 if(!reminders||flags.notifications===false||flags.jobs===false)return;
 const local=attendanceLocal(now),scope=env.WORKSPACE_ORGANIZATION_DISCIPLINE||null;
 const workers=(await db.prepare("SELECT user_id,name FROM members WHERE role='worker'").all()).results||[];
 for(const worker of workers){
  const shift=await db.prepare('SELECT id FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND end_at IS NULL AND suspended_at IS NULL').bind(worker.user_id).first();
  const jobs=(await db.prepare("SELECT j.id,j.status,j.due_date,j.updated_at FROM jobs j WHERE j.deleted=0 AND j.service_approval='confirmed' AND (? IS NULL OR j.discipline=?) AND ((j.due_date=? AND (j.assigned_to=? OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) a WHERE a.value=?))) OR EXISTS(SELECT 1 FROM job_terms t WHERE t.job_id=j.id AND t.term_date=? AND (EXISTS(SELECT 1 FROM json_each(t.assigned_users) a WHERE a.value=?) OR (json_array_length(t.assigned_users)=0 AND (j.assigned_to=? OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) a WHERE a.value=?))))))").bind(scope,scope,day.date,worker.user_id,worker.user_id,day.date,worker.user_id,worker.user_id,worker.user_id).all()).results||[];
  if(!jobs.length)continue;
  const notice=async(kind,event,title,message,resource)=>{
   // A repeated attendance read must not create a fenced no-op write for
   // a reminder already issued. INSERT OR IGNORE still resolves concurrent races.
   if(await db.prepare('SELECT 1 FROM notifications WHERE event_key=? AND user_id=?').bind(event,worker.user_id).first())return;
   await db.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) VALUES(lower(hex(randomblob(16))),?,?,?,?,?,?,?)").bind(event,worker.user_id,kind,resource,title,message,now).run();
  };
  // A finished earlier shift must not cause another arrival reminder that day.
  const anyToday=await db.prepare('SELECT id FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND start_at>=? AND start_at<?').bind(worker.user_id,day.start,day.end).first();
  if(!shift&&!anyToday&&local.slice(11)>='06:00'&&jobs.some(j=>!['done','incomplete'].includes(j.status)))await notice('attendance_start_reminder','attendance-start:'+day.date,'Nezapomeňte zaznamenat příchod','Dnes máte naplánovaný výjezd. Před odjezdem zapněte docházku.',worker.user_id);
  if(!shift)continue;
  if(await db.prepare('SELECT id FROM job_time_intervals WHERE user_id=? AND end_at IS NULL AND suspended_at IS NULL').bind(worker.user_id).first())continue;
  const reports=(await db.prepare("SELECT json_extract(value,'$.at') AS at,substr(key,14,instr(substr(key,14),':')-1) AS jobId FROM settings WHERE key LIKE 'job-closeout:%' AND json_valid(value) AND (json_extract(value,'$.authorId')=? OR EXISTS(SELECT 1 FROM json_each(settings.value,'$.closedWorkers') teammate WHERE json_extract(teammate.value,'$.userId')=?)) AND COALESCE(json_extract(value,'$.state'),'pending') NOT IN ('reopened','superseded') AND json_extract(value,'$.date')=?").bind(worker.user_id,worker.user_id,day.date).all()).results||[];
  const stops=jobs.map(j=>{const report=reports.filter(r=>r.jobId===j.id).sort((a,b)=>b.at-a.at)[0];return report?.at||(['done','incomplete'].includes(j.status)&&j.updated_at>=day.start?j.updated_at:null);});
  if(stops.every(Boolean)&&now-Math.max(...stops)>=3600000)await notice('attendance_end_reminder','attendance-end:'+shift.id,'Nezapomněli jste zaznamenat odchod?','Poslední dnešní práce skončila před více než hodinou. Pokud už nepracujete, zapište odchod.',shift.id);
 }
}
