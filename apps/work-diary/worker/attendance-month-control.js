import {attendanceDayBounds,attendanceMonthBounds,attendanceLocal,attendanceInstant} from '../web/attendance-model.js';
import {workspaceJobScope} from './workspace-policy.js';

const attendanceMonthManagers=['owner','administrator','admin'];
const attendanceMonthDefaults={maxShiftMinutes:720,checkLongShifts:true,checkMissingPlannedDays:true};
const attendanceMonthAll=async(env,sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results||[];
const attendanceMonthOne=(env,sql,...args)=>env.DB.prepare(sql).bind(...args).first();
const attendanceMonthDay=ms=>attendanceLocal(ms).slice(0,10);
const attendanceMonthIntersects=(start,end,bounds)=>Number.isSafeInteger(start)&&start<bounds.end&&(end==null||end>bounds.start);
const attendanceMonthShiftRange=row=>({startAt:row.start_at,endAt:row.end_at??row.suspended_at??null});
function attendanceMonthParse(value,fallback){try{return JSON.parse(value??'null')??fallback;}catch{return fallback;}}
function attendanceMonthJobAssigned(row){return [...new Set([row.assigned_to,...attendanceMonthParse(row.assigned_users,[])].filter(Boolean))];}
function attendanceMonthClosureDTO(row,month,manager=true){return row?{month,state:row.state,version:row.version,changedAt:row.changed_at,...(manager?{changedBy:row.changed_by,reason:row.reason}:{})}:{month,state:'open',version:0,changedAt:null,...(manager?{changedBy:null,reason:''}:{})};}
export async function attendanceMonthPolicy(env){
 const row=await attendanceMonthOne(env,"SELECT value,version FROM settings WHERE key='attendance-month-policy'");
 return {...attendanceMonthDefaults,...attendanceMonthParse(row?.value,{}),version:row?.version||0};
}
export async function assertAttendanceMonthOpen(env,fail,...ranges){
 for(const range of ranges){
  if(!range||!Number.isSafeInteger(range.startAt))continue;
  const end=range.endAt??Number.MAX_SAFE_INTEGER;
  if(!Number.isSafeInteger(end)||end<range.startAt)continue;
  const locked=await attendanceMonthOne(env,"SELECT month FROM attendance_month_locks WHERE state='closed' AND start_at<? AND end_at>? ORDER BY month LIMIT 1",end===range.startAt?end+1:end,range.startAt);
  if(locked)fail(409,'Měsíc docházky je uzavřený. Požádejte správce o znovuotevření.',{code:'attendance_month_locked',month:locked.month});
 }
}
export async function attendanceMonthIssues(env,m,month,userId,policy,now=Date.now()){
 const bounds=attendanceMonthBounds(month),today=attendanceDayBounds(now),scope=userId==='all'?'':' AND user_id=?',args=userId==='all'?[]:[userId],manager=attendanceMonthManagers.includes(m.role);
 const shifts=await attendanceMonthAll(env,'SELECT * FROM attendance_shifts WHERE deleted_at IS NULL AND start_at<? AND COALESCE(end_at,suspended_at,9223372036854775807)>?'+scope+' ORDER BY user_id,start_at,id',bounds.end,bounds.start,...args);
 const intervals=await attendanceMonthAll(env,'SELECT * FROM job_time_intervals WHERE start_at<? AND COALESCE(end_at,suspended_at,9223372036854775807)>?'+scope+' ORDER BY user_id,start_at,id',bounds.end,bounds.start,...args);
 const corrections=await attendanceMonthAll(env,"SELECT id,shift_id,user_id,user_name,old_start_at,old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=attendance_corrections.shift_id) old_suspended_at,proposed_start_at,proposed_end_at FROM attendance_corrections WHERE status='pending'"+scope,...args);
 const jobReviews=await attendanceMonthAll(env,"SELECT id,user_id,interval_id,old_value,proposed FROM job_time_reviews WHERE status='pending'"+scope,...args);
 const issues=[],known=new Set(),shiftById=new Map(shifts.map(s=>[s.id,s]));
 const issue=(kind,severity,userId,at,detail={})=>{
  const day=attendanceMonthDay(Math.max(bounds.start,Number.isSafeInteger(at)?at:bounds.start)),key=JSON.stringify([kind,userId,day,detail.shiftId,detail.correctionId,detail.intervalId]);
  if(known.has(key))return;known.add(key);issues.push({kind,severity,userId,day,...detail});
 };
 for(const row of shifts){
  const actualEnd=row.end_at??row.suspended_at??now;
  if(row.end_at===null&&(row.suspended_at!=null||row.start_at<today.start||bounds.end<=now))issue('missing_departure','blocking',row.user_id,row.start_at,{shiftId:row.id});
  if(row.end_at!==null&&row.end_at<=row.start_at)issue('missing_arrival','blocking',row.user_id,row.start_at,{shiftId:row.id});
  if(row.review_state==='pending')issue('pending_review','blocking',row.user_id,row.start_at,{shiftId:row.id});
  if(policy.checkLongShifts&&actualEnd-row.start_at>policy.maxShiftMinutes*60000)issue('long_shift','warning',row.user_id,row.start_at,{shiftId:row.id,durationMinutes:Math.round((actualEnd-row.start_at)/60000)});
 }
 let prior=[];
 for(const s of shifts){prior=prior.filter(r=>r.user_id===s.user_id&&(r.end_at??r.suspended_at??Number.MAX_SAFE_INTEGER)>s.start_at);if(prior.length)issue('overlap','blocking',s.user_id,s.start_at,{shiftId:s.id,otherShiftId:prior[0].id});prior.push(s);}
 for(const c of corrections){if(attendanceMonthIntersects(c.old_start_at,c.old_end_at??c.old_suspended_at,bounds)||attendanceMonthIntersects(c.proposed_start_at,c.proposed_end_at,bounds))issue('pending_correction','blocking',c.user_id,c.proposed_start_at<bounds.end?c.proposed_start_at:c.old_start_at,{shiftId:c.shift_id,correctionId:c.id});}
 for(const r of jobReviews){
  const a=attendanceMonthParse(r.old_value,{}),b=attendanceMonthParse(r.proposed,{});
  if(attendanceMonthIntersects(a.startAt,a.endAt??a.suspendedAt,bounds)||attendanceMonthIntersects(b.startAt,b.endAt,bounds))issue('pending_correction','blocking',r.user_id,attendanceMonthIntersects(b.startAt,b.endAt,bounds)?b.startAt:a.startAt,{intervalId:r.interval_id,correctionId:r.id,correctionType:'job_time'});
 }
 let intervalPrior=[];
 for(const i of intervals){
  intervalPrior=intervalPrior.filter(r=>r.user_id===i.user_id&&(r.end_at??r.suspended_at??Number.MAX_SAFE_INTEGER)>i.start_at);if(intervalPrior.length)issue('overlap','blocking',i.user_id,i.start_at,{intervalId:i.id,otherIntervalId:intervalPrior[0].id,shiftId:i.shift_id});intervalPrior.push(i);
  const s=shiftById.get(i.shift_id)||await attendanceMonthOne(env,'SELECT * FROM attendance_shifts WHERE id=?',i.shift_id);
  if(!s||s.deleted_at!=null||s.user_id!==i.user_id||s.start_at>i.start_at||s.end_at!=null&&(i.end_at==null||i.end_at>s.end_at)||i.end_at!=null&&i.end_at<=i.start_at)issue('missing_arrival','blocking',i.user_id,i.start_at,{intervalId:i.id,shiftId:i.shift_id});
  if(i.end_at==null&&(i.suspended_at!=null||i.start_at<today.start||bounds.end<=now||s?.end_at!=null))issue('open_interval','blocking',i.user_id,i.start_at,{intervalId:i.id,shiftId:i.shift_id});
 }
 // Only recorded, confirmed planned dates are checked. A broad multi-day range
 // without explicit daily assignments does not imply every weekend is a shift.
 if(policy.checkMissingPlannedDays){
  const first=month+'-01',last=attendanceMonthDay(bounds.end-1),plans=await attendanceMonthAll(env,`SELECT j.id,j.due_date,j.planned_start,j.estimated_minutes,j.legacy_time_meaning,j.start_time,j.end_time,j.assigned_to,j.assigned_users,j.visits,j.daily_schedule FROM jobs j WHERE j.deleted=0 AND j.service_approval='confirmed' AND ${workspaceJobScope()}
  AND (j.due_date BETWEEN ? AND ? OR EXISTS(SELECT 1 FROM json_each(j.visits) v WHERE json_extract(v.value,'$.date') BETWEEN ? AND ?) OR EXISTS(SELECT 1 FROM json_each(j.daily_schedule) v WHERE json_extract(v.value,'$.date') BETWEEN ? AND ?) OR EXISTS(SELECT 1 FROM job_terms t WHERE t.job_id=j.id AND t.term_date BETWEEN ? AND ?))`,m.user_id,first,last,first,last,first,last,first,last);
  const jobIds=JSON.stringify(plans.map(j=>j.id)),terms=plans.length?await attendanceMonthAll(env,'SELECT job_id,term_date,start_time,end_time,assigned_users FROM job_terms WHERE job_id IN(SELECT value FROM json_each(?))',jobIds):[];
  const absences=await attendanceMonthAll(env,"SELECT owner_id,data FROM office_records WHERE kind='leave' AND status='approved'"+(userId==='all'?'':' AND owner_id=?'),...args);
  // Merge overlapping or touching approved leaves per employee. An absence
  // elsewhere on the same day does not excuse a planned visit.
  const leaveByUser=new Map();
  for(const a of absences){
   const {startAt,endAt}=attendanceMonthParse(a.data,{});
   if(!Number.isSafeInteger(startAt)||!Number.isSafeInteger(endAt)||startAt>=endAt||!attendanceMonthIntersects(startAt,endAt,bounds))continue;
   if(!leaveByUser.has(a.owner_id))leaveByUser.set(a.owner_id,[]);
   leaveByUser.get(a.owner_id).push({start:startAt,end:endAt});
  }
  for(const [id,ranges] of leaveByUser){
   const merged=[];
   for(const range of ranges.sort((a,b)=>a.start-b.start)){
    const prior=merged.at(-1);
    if(prior&&prior.end>=range.start)prior.end=Math.max(prior.end,range.end);
    else merged.push(range);
   }
   leaveByUser.set(id,merged);
  }
  const planned=new Map();
  const add=(id,date,start,end,minutes)=>{
   if(!id||(userId!=='all'&&id!==userId)||typeof date!=='string'||date<first||date>last||date>=today.date)return;
   const key=id+'|'+date;
   if(!planned.has(key))planned.set(key,{userId:id,date,slots:[]});
   planned.get(key).slots.push({start,end,minutes});
  };
  for(const j of plans){
   const ids=attendanceMonthJobAssigned(j),visits=attendanceMonthParse(j.visits,[]),daily=attendanceMonthParse(j.daily_schedule,[]),jobTerms=terms.filter(t=>t.job_id===j.id);
   if(visits.length)for(const v of visits)add(v.userId,v.date,v.start,v.end);
   else if(daily.length)for(const v of daily)add(v.userId,v.date,v.startTime,v.endTime);
   else if(jobTerms.length)for(const t of jobTerms){const assigned=attendanceMonthParse(t.assigned_users,[]);for(const id of assigned.length?assigned:ids)add(id,t.term_date,t.start_time,t.end_time);}
   else for(const id of ids){
    if(!j.planned_start&&j.legacy_time_meaning==='work')add(id,j.due_date,j.start_time,j.end_time);
    else add(id,j.due_date,j.planned_start,null,j.estimated_minutes);
   }
  }
  for(const p of planned.values()){
   let dayBounds;try{dayBounds=attendanceDayBounds(attendanceInstant(p.date+'T00:00'));}catch{continue;}
   if(shifts.some(s=>s.user_id===p.userId&&attendanceMonthIntersects(s.start_at,s.end_at??s.suspended_at,dayBounds)))continue;
   const leave=leaveByUser.get(p.userId)||[];
   // Unknown or ambiguous hours require full coverage of this Prague day.
   const covered=(start,end)=>leave.some(a=>a.start<=start&&a.end>=end);
   if(covered(dayBounds.start,dayBounds.end))continue;
   if(leave.length&&p.slots.every(slot=>{
    try{
     const start=attendanceInstant(p.date+'T'+slot.start);
     const end=Number.isSafeInteger(slot.minutes)?start+slot.minutes*60000:attendanceInstant(p.date+'T'+slot.end);
     return start<end&&end<=dayBounds.end&&covered(start,end);
    }catch{return false;}
   }))continue;
   issue('missing_planned_day','warning',p.userId,dayBounds.start);
  }
 }
 return issues.sort((a,b)=>a.day.localeCompare(b.day)||a.userId.localeCompare(b.userId)||a.kind.localeCompare(b.kind));
}
export async function handleAttendanceMonthControl(request,env,m,h){
 const {fail,json,body,validId,cleanText}=h,url=new URL(request.url),manager=attendanceMonthManagers.includes(m.role),month=url.searchParams.get('month')||attendanceMonthDay(Date.now()).slice(0,7);
 let bounds;try{bounds=attendanceMonthBounds(month);}catch(e){fail(400,e.message);}
 const userId=url.searchParams.get('userId')||(manager?'all':m.user_id);
 if(!manager&&userId!==m.user_id)fail(403,'Můžete zobrazit pouze vlastní docházku.');if(userId!=='all')validId(userId);
 const now=Date.now(),load=()=>attendanceMonthOne(env,'SELECT * FROM attendance_month_locks WHERE month=?',month),getPolicy=()=>attendanceMonthPolicy(env);
 const dto=async()=>{const policy=await getPolicy(),closure=attendanceMonthClosureDTO(await load(),month,manager),issues=await attendanceMonthIssues(env,m,month,userId,policy,now);return {month,policy,closure,issues,canManage:manager,canClose:manager&&bounds.end<=now&&closure.state==='open',...(manager?{history:await attendanceMonthAll(env,'SELECT id,state,version,actor_id AS actorId,at,reason FROM attendance_month_events WHERE month=? ORDER BY version DESC',month)}:{})};};
 if(request.method==='GET')return json(await dto());
 if(!manager)fail(403,'Měsíční docházku uzavírá pouze správce.');
 const b=await body(request,4000),gate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))";
 if(request.method==='PUT'){
  if(!b||!Number.isSafeInteger(b.maxShiftMinutes)||b.maxShiftMinutes<60||b.maxShiftMinutes>2880||typeof b.checkLongShifts!=='boolean'||typeof b.checkMissingPlannedDays!=='boolean'||!Number.isSafeInteger(b.version)||b.version<0)fail(400,'Nastavte délku směny od 60 do 2880 minut a platná pravidla.');
  const value=JSON.stringify({maxShiftMinutes:b.maxShiftMinutes,checkLongShifts:b.checkLongShifts,checkMissingPlannedDays:b.checkMissingPlannedDays});
  const result=b.version?await env.DB.prepare("UPDATE settings SET value=?,version=version+1 WHERE key='attendance-month-policy' AND version=? AND "+gate).bind(value,b.version,m.user_id).run():await env.DB.prepare("INSERT OR IGNORE INTO settings(key,value,version) SELECT 'attendance-month-policy',?,1 WHERE "+gate).bind(value,m.user_id).run();
  if(!result.meta.changes)fail(409,'Nastavení docházky změnil kolega. Obnovte údaje.');return json(await dto());
 }
 if(request.method!=='POST')fail(405,'Nepodporovaná operace.');
 if(!b||!['close','reopen'].includes(b.action)||!Number.isSafeInteger(b.version)||b.version<0)fail(400,'Vyberte uzavření nebo znovuotevření měsíce.');
 const op=validId(b.operationId),nextState=b.action==='close'?'closed':'open',existingEvent=await attendanceMonthOne(env,'SELECT * FROM attendance_month_events WHERE id=?',op);
 const current=await load(),policy=await getPolicy(),reason=cleanText(b.reason||'',1000,b.action==='reopen');
 if(existingEvent){if(existingEvent.month!==month||existingEvent.state!==nextState||existingEvent.actor_id!==m.user_id||existingEvent.reason!==(reason||'Uzavření docházky'))fail(409,'Tato operace již patří jiné změně.');return json({...await dto(),replayed:true});}
 if((current?.version||0)!==b.version||nextState===(current?.state||'open'))fail(409,'Stav měsíce se změnil. Obnovte údaje.');
 if(nextState==='closed'){
  if(bounds.end>now)fail(400,'Uzavřít lze pouze ukončený kalendářní měsíc.');
  const issues=await attendanceMonthIssues(env,m,month,'all',policy,now);
  if(issues.some(i=>i.severity==='blocking'))fail(409,'Nejdříve vyřešte neúplnou docházku a čekající opravy.',{code:'attendance_month_unresolved',issues});
  if(issues.length&&!reason)fail(400,'Uveďte důvod uzavření s nevyřízenými upozorněními.');
 }
 const note=reason||'Uzavření docházky';
 try{
  const result=current?await env.DB.prepare("UPDATE attendance_month_locks SET state=?,version=version+1,changed_by=?,changed_at=?,reason=?,operation_id=? WHERE month=? AND version=? AND state<>? AND "+gate).bind(nextState,m.user_id,now,note,op,month,b.version,nextState,m.user_id).run():await env.DB.prepare("INSERT OR IGNORE INTO attendance_month_locks(month,start_at,end_at,state,version,changed_by,changed_at,reason,operation_id) SELECT ?,?,?,?,1,?,?,?,? WHERE "+gate).bind(month,bounds.start,bounds.end,nextState,m.user_id,now,note,op,m.user_id).run();
  if(!result.meta.changes)fail(409,'Stav měsíce se změnil. Obnovte údaje.');
 }catch(error){
  if(String(error.message).includes('attendance_month_unresolved'))fail(409,'Nejdříve vyřešte neúplnou docházku a čekající opravy.',{code:'attendance_month_unresolved'});
  throw error;
 }
 return json(await dto());
}
