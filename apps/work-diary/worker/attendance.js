import {handleAttendanceMonthControl,assertAttendanceMonthOpen} from './attendance-month-control.js';
import {tripKey,tripMinutes,attendanceRepairPreview,attendanceRepairStatements} from './attendance-repair.js';
import {runAttendanceRules} from './attendance-policy.js';
import {attendanceDetail,attendanceActivity,attendancePublicIntervals} from './attendance-detail.js';
import {timeAttendanceSummary,timeState,timeIntervalDTO} from './job-time.js';
import {attendanceMonthBounds,attendanceDuration,attendanceDayBounds,attendanceOverview} from '../web/attendance-model.js';
export async function handleAttendance(request,env,m,helpers,features){
 try {
 const {all,one,execute,body,fail,json,validId,cleanText}=helpers,url=new URL(request.url),path=url.pathname,method=request.method,manager=['owner','administrator','admin'].includes(m.role),now=Date.now();
 await runAttendanceRules(env,{now,reminders:false});
 if(path==='/api/attendance/month-control')return await handleAttendanceMonthControl(request,env,m,helpers);
 const own=row=>{if(!row)fail(404,'Docházkový záznam nebyl nalezen.');if(!manager&&row.user_id!==m.user_id)fail(403,'Můžete zobrazit pouze vlastní docházku.');return row;};
 const dto=row=>({id:row.id,userId:row.user_id,userName:row.user_name,startAt:row.start_at,endAt:row.end_at,suspendedAt:row.suspended_at,reviewState:row.review_state,reviewReasons:JSON.parse(row.review_reasons||'[]'),reviewedBy:row.reviewed_by,reviewedAt:row.reviewed_at,reviewNote:row.review_note,version:row.version,startGpsStatus:row.start_gps_status,endGpsStatus:row.end_gps_status,corrected:!!row.last_correction_id,...(manager?{startPosition:row.start_position?JSON.parse(row.start_position):null,endPosition:row.end_position?JSON.parse(row.end_position):null,recordedStartAt:row.recorded_start_at,recordedEndAt:row.recorded_end_at}:{})});
 const correction=row=>({id:row.id,kind:row.kind,shiftId:row.shift_id,userId:row.user_id,userName:row.user_name,baseVersion:row.base_version,oldStartAt:row.old_start_at,oldEndAt:row.old_end_at,startAt:row.proposed_start_at,endAt:row.proposed_end_at,reason:row.reason,status:row.status,createdAt:row.created_at,createdBy:row.created_by,reviewedAt:row.reviewed_at,reviewedBy:row.reviewed_by,reviewNote:row.review_note});
 let includeActivity=request.headers.get('x-attendance-client')==='v1';
 const punchResult=async(shift,replayed=false)=>({shift:dto(shift),...(includeActivity?{state:await timeState(env,m.user_id,m),intervals:shift.end_at==null?[]:await attendancePublicIntervals(env,m,await all(env.DB,'SELECT * FROM job_time_intervals WHERE shift_id=? AND user_id=? AND end_at=?',shift.id,m.user_id,shift.end_at))}:{}),...(replayed?{replayed:true}:{})});
 const conflict=()=>fail(409,'Záznam se změnil, směna se překrývá s jinou nebo už existuje čekající oprava. Obnovte docházku a zkontrolujte údaje.');
 const linkMessage=links=>'Směna má navázanou práci nebo cestu ('+links.length+' '+(links.length===1?'interval':'intervalů')+'). Smazání docházky ji nemaže a časovač nenechá běžet. Nejdříve interval vyřešte v pracovní době zakázky.';
 const scoped=()=>{const userId=url.searchParams.get('userId')||m.user_id;if(!manager&&userId!==m.user_id)fail(403,'Můžete zobrazit pouze vlastní docházku.');if(userId!=='all')validId(userId);else if(!manager)fail(403,'Přehled týmu je pouze pro správce.');return userId;};
 if(path==='/api/attendance/activities'&&method==='POST'){return json(await attendanceActivity(env,m,await body(request,5000),fail));}
 if(path==='/api/attendance'&&method==='GET'){
  const month=url.searchParams.get('month');let bounds;try{bounds=attendanceMonthBounds(month);}catch(e){fail(400,e.message);}const userId=scoped(),scope=userId==='all'?'':' AND user_id=?',args=userId==='all'?[]:[userId];
  const rows=await all(env.DB,'SELECT * FROM attendance_shifts WHERE deleted_at IS NULL AND start_at<? AND (COALESCE(end_at,suspended_at) IS NULL OR COALESCE(end_at,suspended_at)>?)'+scope+' ORDER BY start_at DESC',bounds.end,bounds.start,...args);
  const requests=await all(env.DB,"SELECT * FROM attendance_corrections WHERE (status='pending' OR (proposed_start_at<? AND COALESCE(proposed_end_at,proposed_start_at+1)>?) OR (old_start_at<? AND COALESCE(old_end_at,old_start_at+1)>?))"+scope+' ORDER BY created_at DESC',bounds.end,bounds.start,bounds.end,bounds.start,...args);
  const active=await one(env.DB,'SELECT * FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND end_at IS NULL AND suspended_at IS NULL',m.user_id);
  const dayBounds=attendanceDayBounds(now),currentBounds=attendanceMonthBounds(dayBounds.date.slice(0,7));
  const ownRows=await all(env.DB,'SELECT start_at AS startAt,end_at AS endAt,suspended_at AS suspendedAt,review_state AS reviewState FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND start_at<? AND (COALESCE(end_at,suspended_at) IS NULL OR COALESCE(end_at,suspended_at)>?)',m.user_id,now,Math.min(currentBounds.start,dayBounds.start));
  const pendingRows=await all(env.DB,"SELECT * FROM attendance_corrections WHERE status='pending'"+(manager?'':' AND user_id=?')+' ORDER BY created_at DESC',...(manager?[]:[m.user_id]));
  const employees=manager?await all(env.DB,'SELECT user_id AS id,name FROM members UNION SELECT user_id AS id,user_name AS name FROM attendance_shifts WHERE user_id NOT IN (SELECT user_id FROM members) GROUP BY user_id ORDER BY name'):null;
  const presence=manager?await all(env.DB,"SELECT s.user_id AS userId,m.name AS userName,s.start_at AS startAt FROM attendance_shifts s JOIN members m ON m.user_id=s.user_id WHERE m.role='worker' AND s.deleted_at IS NULL AND s.end_at IS NULL AND s.suspended_at IS NULL ORDER BY m.name"):null;
  const pendingShiftReviews=await all(env.DB,"SELECT * FROM attendance_shifts WHERE deleted_at IS NULL AND review_state='pending'"+(manager?'':' AND user_id=?')+' ORDER BY start_at',...(manager?[]:[m.user_id]));
  const shifts=rows.map(dto),sums=new Map();for(const s of shifts){const total=sums.get(s.userId)||{userId:s.userId,userName:s.userName,durationMs:0,closedShifts:0,openShifts:0};total.durationMs+=attendanceDuration(s,month);if(s.endAt==null)total.openShifts++;else total.closedShifts++;sums.set(s.userId,total);}
  if(manager){for(const p of employees){if((userId==='all'||userId===p.id)&&!sums.has(p.id))sums.set(p.id,{userId:p.id,userName:p.name,durationMs:0,closedShifts:0,openShifts:0});}}else if(!sums.has(m.user_id))sums.set(m.user_id,{userId:m.user_id,userName:m.name,durationMs:0,closedShifts:0,openShifts:0});
  return json({...(url.searchParams.get('detail')==='1'?{detail:await attendanceDetail(env,m,month,userId,url.searchParams.get('discipline')||'all',fail)}:{}),overview:attendanceOverview(ownRows,now),pendingCorrections:pendingRows.map(correction),pendingShiftReviews:pendingShiftReviews.map(dto),month,timeZone:'Europe/Prague',serverNow:now,allocations:await timeAttendanceSummary(env,shifts,now),shifts,corrections:requests.map(correction),summary:[...sums.values()],activeShift:active?dto(active):null,...(manager?{employees,presence,presenceAsOf:now}:{}),canManage:manager});
 }
 if(path==='/api/attendance/punch'&&method==='POST'){
  const b=await body(request,3000),id=validId(b.mutationId),at=b.at??now;includeActivity ||= b.at!==undefined;if(!Number.isSafeInteger(at)||at<now-86400000||at>now+120000)fail(400,'Čas záznamu musí být skutečný a nejvýše 24 hodin starý. Starší změnu navrhněte jako opravu.');if(b.userId&&b.userId!==m.user_id)fail(403,'Příchod a odchod zapisujete pouze za sebe.');if(!['arrival','departure'].includes(b.kind))fail(400,'Vyberte příchod nebo odchod.');
  let position=null,status=b.gpsStatus;if(b.position!=null){const p=b.position;if(features.location===false)fail(400,'GPS je v nastavení vypnuté.');if(!Number.isFinite(p.latitude)||p.latitude<-90||p.latitude>90||!Number.isFinite(p.longitude)||p.longitude<-180||p.longitude>180||p.accuracy!=null&&(!Number.isFinite(p.accuracy)||p.accuracy<0||p.accuracy>100000))fail(400,'Neplatná GPS poloha.');position=JSON.stringify({latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy??null});status='captured';}else if(!['denied','unavailable','timeout','disabled'].includes(status))fail(400,'Zkontrolujte stav GPS polohy.');
  if(b.kind==='arrival'){
   const previous=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=?',id);if(previous){if(previous.user_id!==m.user_id||previous.deleted_at!==null)conflict();return json(await punchResult(previous,true));}
   await assertAttendanceMonthOpen(env,fail,{startAt:at,endAt:null});
   await execute(env.DB,'INSERT OR IGNORE INTO attendance_shifts(id,user_id,user_name,start_at,start_position,start_gps_status,recorded_start_at,version,created_at,updated_at) SELECT ?,?,?,?,?,?,?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND (COALESCE(end_at,suspended_at) IS NULL OR COALESCE(end_at,suspended_at)>?))',id,m.user_id,m.name,at,position,status,now,now,now,m.user_id,at);
   const saved=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=? AND user_id=? AND deleted_at IS NULL',id,m.user_id);if(!saved)fail(409,'Příchod už máte zaznamenaný. Nejdříve zapište odchod nebo navrhněte opravu.');return json(await punchResult(saved));
  }
  const shiftId=validId(b.shiftId),old=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=? AND user_id=? AND deleted_at IS NULL',shiftId,m.user_id);if(!old)fail(404,'Vaše otevřená směna nebyla nalezena.');
  const repeated=await one(env.DB,'SELECT * FROM attendance_shifts WHERE end_mutation_id=? AND user_id=? AND deleted_at IS NULL',id,m.user_id);if(repeated){if(repeated.id!==shiftId)conflict();return json(await punchResult(repeated,true));}
  if(!Number.isInteger(b.version)||b.version<1)fail(400,'Obnovte otevřenou směnu.');
  await assertAttendanceMonthOpen(env,fail,{startAt:old.start_at,endAt:at});
  await execute(env.DB,'UPDATE OR IGNORE attendance_shifts SET end_at=?,end_position=?,end_gps_status=?,recorded_end_at=?,end_mutation_id=?,version=version+1,updated_at=? WHERE id=? AND user_id=? AND deleted_at IS NULL AND end_at IS NULL AND suspended_at IS NULL AND version=? AND start_at<=?',at,position,status,now,id,now,shiftId,m.user_id,b.version,at);
  const saved=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=? AND deleted_at IS NULL',shiftId);if(!saved||saved.end_mutation_id!==id)conflict();return json(await punchResult(saved));
 }
 if(path==='/api/attendance/corrections'&&method==='POST'){
  const b=await body(request,5000),id=validId(b.id),shiftId=validId(b.shiftId),old=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=?',shiftId);let userId,name;const kind=b.kind??'edit';if(!['edit','delete'].includes(kind))fail(400,'Vyberte opravu nebo smazání.');if(kind==='delete'&&!old)fail(404,'Docházkový záznam nebyl nalezen.');
  if(old){own(old);if(old.deleted_at!==null)conflict();userId=old.user_id;name=old.user_name;if(b.version!==old.version)conflict();}else{if(b.version!==0)conflict();userId=b.userId||m.user_id;if(!manager&&userId!==m.user_id)fail(403,'Opravu můžete navrhnout pouze za sebe.');validId(userId);const member=await one(env.DB,'SELECT * FROM members WHERE user_id=?',userId);if(!member)fail(404,'Kolega už není členem týmu.');name=member.name;}
  const start=kind==='delete'?old.start_at:b.startAt,end=kind==='delete'?old.end_at:(b.endAt??null);if(kind==='edit'&&(!Number.isSafeInteger(start)||start<Date.UTC(2000,0,1)||start>now||end!==null&&(!Number.isSafeInteger(end)||end<=start||end>now)||((end??now)-start)>7*86400000))fail(400,'Zadejte skutečný příchod a pozdější odchod v minulosti. Jedna směna může trvat nejvýše 7 dní.');const labels={forgot:'Zapomněl jsem',no_phone:'Neměl jsem telefon',dead_phone:'Vybitý telefon',other:'Jiný důvod'};if(b.reasonCode&&!labels[b.reasonCode])fail(400,'Vyberte důvod opravy.');const detail=cleanText(b.reason||'',900,!b.reasonCode||b.reasonCode==='other'),reason=b.reasonCode?labels[b.reasonCode]+(detail?' · '+detail:''):detail;
  const minutes=b.homeMinutes??0;
  if(!Number.isSafeInteger(minutes)||minutes<0||minutes>10080||minutes&&(!old||kind!=='edit'||!end||end===old.end_at))fail(400,'Délku cesty v celých minutách lze zadat při opravě odchodu.');
  const existing=await one(env.DB,'SELECT * FROM attendance_corrections WHERE id=?',id);if(existing){if(existing.kind!==kind||existing.created_by!==m.user_id||existing.shift_id!==shiftId||existing.proposed_start_at!==start||existing.proposed_end_at!==end||existing.reason!==reason||minutes!==await tripMinutes(env.DB,id))conflict();return json({correction:correction(existing),replayed:true});}
  await assertAttendanceMonthOpen(env,fail,old?{startAt:old.start_at,endAt:old.end_at??old.suspended_at}:null,{startAt:start,endAt:end});
  if(minutes){
   const check=await attendanceRepairPreview(env,{id,kind,shift_id:shiftId,user_id:userId,proposed_start_at:start,proposed_end_at:end},minutes);
   if(check.error)fail(400,check.error);
  }
  const insert=env.DB.prepare((minutes?"INSERT":"INSERT OR IGNORE")+" INTO attendance_corrections(kind,id,shift_id,user_id,user_name,base_version,old_start_at,old_end_at,proposed_start_at,proposed_end_at,reason,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)").bind(kind,id,shiftId,userId,name,old?.version||0,old?.start_at??null,old?.end_at??null,start,end,reason,m.user_id,now);
  if(minutes)try{await env.DB.batch([insert,env.DB.prepare(`INSERT INTO job_time_operations(id,job_id,actor_id,hash,action,payload,created_at,valid)
   VALUES(?,'',?,?,'attendance_trip',?,?,1)`)
   .bind(tripKey(id),m.user_id,id,JSON.stringify({minutes}),now)]);}catch(e){if(String(e.message).includes("UNIQUE constraint"))conflict();throw e;}
  else await insert.run();
  const saved=await one(env.DB,'SELECT * FROM attendance_corrections WHERE id=? AND created_by=?',id,m.user_id);if(!saved||minutes!==await tripMinutes(env.DB,id))conflict();return json({correction:correction(saved)});
 }
 const shiftReview=path.match(/^\/api\/attendance\/shifts\/([-a-zA-Z0-9_]{1,100})\/review$/);
 if(shiftReview&&method==='POST'){
  if(!['owner','administrator','admin'].includes(m.role))fail(403,'Docházku schvaluje vlastník nebo vedoucí.');
  const b=await body(request,2000),row=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=? AND deleted_at IS NULL',shiftReview[1]);
  if(!row||row.review_state!=='pending'||row.version!==b.version)conflict();
  if(!['approve','reject'].includes(b.decision))fail(400,'Vyberte rozhodnutí.');
  await assertAttendanceMonthOpen(env,fail,{startAt:row.start_at,endAt:row.end_at??row.suspended_at});
  if(b.decision==='approve'&&row.end_at==null)fail(400,'Nejdříve doplňte a schvalte skutečný odchod prostřednictvím opravy.');
  const note=cleanText(b.note||'',1000,b.decision==='reject'),op=crypto.randomUUID(),state=b.decision==='approve'?'approved':'rejected';
  const result=await env.DB.batch([
   env.DB.prepare("INSERT INTO attendance_review_events(id,shift_id,actor_id,at,decision,reason,before_value,after_value) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND version=? AND review_state='pending' AND deleted_at IS NULL)").bind(op,row.id,m.user_id,now,b.decision,note||'Kontrola docházky',JSON.stringify({state:row.review_state,reasons:JSON.parse(row.review_reasons)}),JSON.stringify({state,note}),row.id,b.version),
   env.DB.prepare("UPDATE attendance_shifts SET review_state=?,reviewed_by=?,reviewed_at=?,review_note=?,version=version+1,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM attendance_review_events WHERE id=?)").bind(state,m.user_id,now,note,now,row.id,b.version,op)
  ]);if(!result[1].meta.changes)conflict();return json({ok:true});
 }
 const previewRoute=path.match(/^\/api\/attendance\/corrections\/([-a-zA-Z0-9_]{1,100})\/preview$/);
 if(previewRoute&&method==='GET'){if(!manager)fail(403,'Náhled opravy je pro vedoucí.');const c=await one(env.DB,'SELECT * FROM attendance_corrections WHERE id=?',previewRoute[1]);if(!c)fail(404,'Žádost nebyla nalezena.');const preview=await attendanceRepairPreview(env,c);if(preview.error)fail(409,preview.error);return json({token:preview.token,changes:preview.changes});}
 const review=path.match(/^\/api\/attendance\/corrections\/([-a-zA-Z0-9_]{1,100})\/review$/);
 if(review&&method==='POST'){
  const b=await body(request,2000),note=cleanText(b.note||'',1000),c=await one(env.DB,'SELECT * FROM attendance_corrections WHERE id=?',review[1]);if(!c)fail(404,'Návrh opravy nebyl nalezen.');if(!['approve','reject','withdraw'].includes(b.decision))fail(400,'Vyberte schválení, zamítnutí nebo stažení.');if(c.status!=='pending')fail(409,'Tento návrh už byl vyřízen. Obnovte docházku.');
  if(b.decision==='withdraw'){if(c.created_by!==m.user_id&&c.user_id!==m.user_id)fail(403,'Stažení žádosti je jen pro jejího autora.');const r=await execute(env.DB,"UPDATE attendance_corrections SET status='withdrawn',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND status='pending'",m.user_id,now,note||'Staženo autorem',c.id);if(!r.meta.changes)conflict();return json({ok:true});}
  if(!manager)fail(403,'Opravu docházky může schválit pouze správce.');
  if(b.decision==='reject'){const r=await execute(env.DB,"UPDATE attendance_corrections SET status='rejected',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND status='pending'",m.user_id,now,note,c.id);if(!r.meta.changes)conflict();return json({ok:true});}
  await assertAttendanceMonthOpen(env,fail,{startAt:c.old_start_at,endAt:c.old_end_at??(await one(env.DB,'SELECT suspended_at FROM attendance_shifts WHERE id=?',c.shift_id))?.suspended_at},{startAt:c.proposed_start_at,endAt:c.proposed_end_at});
  if(c.kind!=='delete'&&c.proposed_end_at==null&&(await one(env.DB,'SELECT suspended_at FROM attendance_shifts WHERE id=?',c.shift_id))?.suspended_at)fail(400,'Doplňte skutečný odchod. Půlnoc není odchod.');
  if(c.kind==='delete'&&b.kind!=='delete')fail(400,'Toto je žádost o smazání. Obnovte aplikaci a výslovně potvrďte smazání záznamu.');
  if(c.kind==='delete'){const links=await all(env.DB,'SELECT id,job_id AS jobId,user_id AS userId,kind,start_at AS startAt,end_at AS endAt FROM job_time_intervals WHERE shift_id=? ORDER BY start_at',c.shift_id);if(links.length)fail(409,linkMessage(links),{code:'attendance_links',links});}
  let repair=null;if(c.kind!=='delete'&&c.base_version>0){const preview=await attendanceRepairPreview(env,c);if(preview.error)fail(409,preview.error);if(preview.shift?.version!==c.base_version)conflict();if(preview.changes.length){if(b.repairToken!==preview.token||b.adjustActivities!==true)fail(409,'Oprava ovlivní také práci na zakázkách. Prohlédněte a potvrďte související úpravy.',{code:'attendance_repair_preview'});repair=attendanceRepairStatements(env,c,m,preview,now);}}
  // The mutation and its audit decision share a transaction. Version + correction marker prevent stale approvals.
  const overlap='NOT EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.user_id=? AND s.deleted_at IS NULL AND s.id<>? AND (COALESCE(s.end_at,s.suspended_at) IS NULL OR COALESCE(s.end_at,s.suspended_at)>?) AND (? IS NULL OR s.start_at<?))',args=[c.user_id,c.shift_id,c.proposed_start_at,c.proposed_end_at,c.proposed_end_at];
  const mutation=c.kind==='delete'?env.DB.prepare("UPDATE attendance_shifts SET deleted_at=?,start_position=NULL,end_position=NULL,last_correction_id=?,version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=? AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='pending' AND kind='delete')").bind(now,c.id,now,c.shift_id,c.user_id,c.base_version,c.id):c.base_version===0?env.DB.prepare(`INSERT OR IGNORE INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,last_correction_id,version,created_at,updated_at) SELECT ?,?,?,?,?, 'manual',CASE WHEN ? IS NULL THEN NULL ELSE 'manual' END,?,1,?,? WHERE EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='pending') AND ${overlap}`).bind(c.shift_id,c.user_id,c.user_name,c.proposed_start_at,c.proposed_end_at,c.proposed_end_at,c.id,now,now,c.id,...args):env.DB.prepare(`UPDATE attendance_shifts SET start_at=?,end_at=?,suspended_at=NULL,review_state='approved',reviewed_by=?,reviewed_at=?,review_note=?,last_correction_id=?,version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=? AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='pending') AND ${overlap}`).bind(c.proposed_start_at,c.proposed_end_at,m.user_id,now,note,c.id,now,c.shift_id,c.user_id,c.base_version,c.id,...args);
  const result=await env.DB.batch([...(repair?.statements||[]),mutation,env.DB.prepare("UPDATE job_time_intervals SET suspended_at=NULL,approval='approved' WHERE shift_id=? AND suspended_at IS NOT NULL AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND last_correction_id=? AND review_state='approved' AND suspended_at IS NULL)").bind(c.shift_id,c.shift_id,c.id),env.DB.prepare("UPDATE attendance_corrections SET status='approved',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND last_correction_id=?)").bind(m.user_id,now,note,c.id,c.shift_id,c.id),...(repair?[repair.assert]:[])]);if(!result[(repair?.statements.length||0)+2].meta.changes)conflict();return json({ok:true});
 }
 const erase=path.match(/^\/api\/attendance\/shifts\/([-a-zA-Z0-9_]{1,100})\/delete$/);
 if(erase&&method==='POST'){
  if(!manager)fail(403,'Docházku přímo maže pouze správce.');
  const b=await body(request,2000);if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['id','operationId','reason','version'].includes(k)))fail(400,'Neplatné údaje smazání.');
  const id=validId(b.id||b.operationId),shiftId=validId(erase[1]),reason=cleanText(b.reason,1000,true),shift=await one(env.DB,'SELECT * FROM attendance_shifts WHERE id=?',shiftId);
  const minutes=b.homeMinutes??0;
  if(!Number.isSafeInteger(minutes)||minutes<0||minutes>10080||minutes&&(!old||kind!=='edit'||!end||end===old.end_at))fail(400,'Délku cesty v celých minutách lze zadat při opravě odchodu.');
  const existing=await one(env.DB,'SELECT * FROM attendance_corrections WHERE id=?',id);
  if(existing){if(existing.kind==='delete'&&existing.status==='approved'&&existing.shift_id===shiftId&&existing.created_by===m.user_id)return json({ok:true,replayed:true});conflict();}
  if(!shift||shift.deleted_at!==null)fail(404,'Docházkový záznam nebyl nalezen.');
  if(!Number.isInteger(b.version)||b.version!==shift.version)conflict();
  await assertAttendanceMonthOpen(env,fail,{startAt:shift.start_at,endAt:shift.end_at??shift.suspended_at});
  const links=await all(env.DB,'SELECT id,job_id AS jobId,user_id AS userId,kind,start_at AS startAt,end_at AS endAt FROM job_time_intervals WHERE shift_id=? ORDER BY start_at',shift.id);
  if(links.length)fail(409,linkMessage(links),{code:'attendance_links',links});
  const removal=env.DB.prepare('UPDATE attendance_shifts SET deleted_at=?,start_position=NULL,end_position=NULL,last_correction_id=?,version=version+1,updated_at=? WHERE id=? AND version=? AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM job_time_intervals WHERE shift_id=?)').bind(now,id,now,shift.id,shift.version,shift.id);
  const correction=env.DB.prepare("INSERT INTO attendance_corrections(kind,id,shift_id,user_id,user_name,base_version,old_start_at,old_end_at,proposed_start_at,proposed_end_at,reason,status,created_by,created_at,reviewed_by,reviewed_at,review_note) SELECT 'delete',?,?,?,?,?,?,?,?,?,?,'approved',?,?,?,?,'Přímé smazání správcem' WHERE EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND last_correction_id=? AND deleted_at IS NOT NULL)").bind(id,shift.id,shift.user_id,shift.user_name,shift.version,shift.start_at,shift.end_at,shift.start_at,shift.end_at,reason,m.user_id,now,m.user_id,now,shift.id,id);
  const result=await env.DB.batch([removal,correction]);if(!result[1].meta.changes)conflict();return json({ok:true,deletedAt:now});
 }
 fail(404,'Docházková operace nebyla nalezena.');
 }catch(error){if(String(error.message).includes('attendance_month_locked'))helpers.fail(409,'Měsíc docházky je uzavřený. Požádejte správce o znovuotevření.',{code:'attendance_month_locked'});if(String(error.message).includes('job_time_'))helpers.fail(409,'Směna obsahuje pracovní intervaly zakázek. Nejdříve je opravte nebo schvalte odpovídající změnu.');throw error;}
}
