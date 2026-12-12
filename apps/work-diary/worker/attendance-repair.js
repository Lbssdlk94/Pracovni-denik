export const homeTripCorrectionKey=id=>'attendance-home-proposal:'+id;
export const homeTripIntervalId=id=>'attendance-home-'+id;
export async function readHomeTripCorrection(env,id){
 const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(homeTripCorrectionKey(id)).first();
 return row?JSON.parse(row.value).minutes:null;
}
export async function attendanceHomeTripPlan(env,shift,endAt,minutes,fail){
 if(!shift||shift.deleted_at!=null||!Number.isSafeInteger(endAt)||!Number.isInteger(minutes)||minutes<0||minutes>480)fail(400,'Zadejte platnou délku cesty domů v minutách.');
 const startAt=endAt-minutes*60000,tripId=homeTripIntervalId(shift.id);
 if(startAt<=shift.start_at)fail(400,'Cesta domů musí být kratší než směna.');
 const rows=(await env.DB.prepare('SELECT * FROM job_time_intervals WHERE shift_id=? ORDER BY start_at,id').bind(shift.id).all()).results;
 const previous=rows.find(r=>r.id===tripId);
 if(!minutes&&!previous)return null;
 let work=rows.find(r=>r.kind==='work'&&r.job_id&&r.start_at<startAt&&(previous?r.end_at===previous.start_at:shift.end_at===null?r.end_at===null:r.end_at===shift.end_at));
 if(work&&!previous&&shift.end_at!=null){
  const linked=await env.DB.prepare(`SELECT 1 FROM job_time_events WHERE interval_id=?
   AND ((reason='Ukončení směny' AND operation_id=?) OR
    (reason='Schválená oprava navázané hranice směny' AND json_extract(after_value,'$.boundEnd')=1))
   AND json_extract(after_value,'$.endAt')=? AND json_extract(after_value,'$.version')=?`).bind(work.id,shift.end_mutation_id,shift.end_at,work.version).first();
  if(!linked)work=null;
 }
 if(!work||rows.some(r=>r.id!==work.id&&r.id!==tripId&&r.start_at<endAt&&(r.end_at==null||r.end_at>work.start_at)))fail(409,'Cestu domů nelze oddělit bez zásahu do jiného záznamu. Zkontrolujte konec práce a délku cesty.',{code:'attendance_home_trip_conflict'});
 return {id:tripId,workId:work.id,startAt,endAt,previous,minutes};
}
// A manager previews and explicitly approves every adjustment to linked job time.
export async function attendanceRepairPreview(env,c,fail=null){
 const shift=await env.DB.prepare('SELECT * FROM attendance_shifts WHERE id=? AND deleted_at IS NULL').bind(c.shift_id).first();
 const rows=(await env.DB.prepare('SELECT i.*,j.title AS job_title FROM job_time_intervals i LEFT JOIN jobs j ON j.id=i.job_id WHERE i.shift_id=? ORDER BY i.start_at,i.id').bind(c.shift_id).all()).results;
 const homeMinutes=c.kind==='edit'?(Object.hasOwn(c,'homeTripMinutes')?c.homeTripMinutes:await readHomeTripCorrection(env,c.id)):null;
 const trip=homeMinutes!=null?await attendanceHomeTripPlan(env,shift,c.proposed_end_at,homeMinutes,fail):null;
 // Expansions need evidence that the shift itself started or stopped this job timer.
 // Coincidental equal timestamps and manually edited ranges are not evidence.
 const joined=c.kind==='edit'&&shift&&rows.length&&(c.proposed_start_at<shift.start_at||shift.end_at!=null&&c.proposed_end_at!=null&&c.proposed_end_at!==shift.end_at)
  ?(await env.DB.prepare(`SELECT e.interval_id,e.operation_id,e.reason,e.after_value,o.action FROM job_time_events e
   JOIN job_time_intervals i ON i.id=e.interval_id LEFT JOIN job_time_operations o ON o.id=e.operation_id
   WHERE i.shift_id=? AND e.reason IN ('Zahájení intervalu','Ukončení směny','Schválená oprava navázané hranice směny')`).bind(c.shift_id).all()).results:[];
 const evidence=joined.map(e=>({...e,after:JSON.parse(e.after_value||'null')}));
 const changes=c.kind==='delete'?[]:rows.filter(r=>!trip||r.id!==trip.id).map(r=>{
  let startAt=Math.max(r.start_at,c.proposed_start_at),endAt=c.proposed_end_at==null?r.end_at:r.end_at==null?c.proposed_end_at:Math.min(r.end_at,c.proposed_end_at);
  const tripBoundary=trip?.workId===r.id;
  // The previous home trip proves the shared boundary even on a later correction.
  if(tripBoundary)endAt=trip.startAt;
  if(endAt!=null&&endAt<=startAt)return {row:r,after:null};
  if(r.kind==='work'&&r.job_id&&shift){
   const proof=evidence.filter(e=>e.interval_id===r.id),sameStart=r.start_at===shift.start_at,sameEnd=shift.end_at!=null&&r.end_at===shift.end_at;
   const earlier=c.proposed_start_at<r.start_at&&sameStart&&proof.some(e=>e.reason==='Zahájení intervalu'&&e.action==='work'&&r.id.startsWith(e.operation_id+'_')&&shift.id===e.operation_id+'_shift_'+r.id.slice(e.operation_id.length+1)&&e.after?.startAt===r.start_at||
    e.reason==='Schválená oprava navázané hranice směny'&&e.after?.version===r.version&&e.after.startAt===r.start_at&&e.after.boundStart===true);
   const linkedEnd=!tripBoundary&&c.proposed_end_at!=null&&sameEnd&&proof.some(e=>e.reason==='Ukončení směny'&&e.operation_id===shift.end_mutation_id&&e.after?.version===r.version&&e.after.endAt===r.end_at||
    e.reason==='Schválená oprava navázané hranice směny'&&e.after?.version===r.version&&e.after.endAt===r.end_at&&e.after.boundEnd===true);
   if(earlier)startAt=c.proposed_start_at;if(linkedEnd)endAt=c.proposed_end_at;
   return {row:r,after:{startAt,endAt},boundStart:earlier,boundEnd:linkedEnd||!!(tripBoundary&&!trip.minutes)};
  }
  return {row:r,after:{startAt,endAt}};
 }).filter(({row:r,after})=>!after||(trip?.workId===r.id&&trip.minutes===0)||r.start_at!==after.startAt||r.end_at!==after.endAt).map(({row:r,after,boundStart=false,boundEnd=false})=>({id:r.id,jobId:r.job_id,title:r.id===homeTripIntervalId(c.shift_id)?'Cesta domů':r.job_title||'Docházková činnost',kind:r.id===homeTripIntervalId(c.shift_id)?'homeTrip':r.kind,version:r.version,before:{startAt:r.start_at,endAt:r.end_at},after,boundStart,boundEnd}));
 if(trip)changes.push({id:trip.id,jobId:null,title:'Cesta domů',kind:'homeTrip',version:trip.previous?.version||0,before:trip.previous?{startAt:trip.previous.start_at,endAt:trip.previous.end_at}:null,after:trip.minutes?{startAt:trip.startAt,endAt:trip.endAt}:null});
 const source=JSON.stringify({correction:[c.id,c.base_version,c.proposed_start_at,c.proposed_end_at,c.status],shift:shift?.version,rows:rows.map(r=>[r.id,r.version,r.start_at,r.end_at,r.suspended_at]),changes});
 const token=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),v=>v.toString(16).padStart(2,'0')).join('');
 return {token,changes,rows,shift,trip};
}
export function attendanceRepairStatements(env,c,m,preview,now){
 const op='attendance-repair:'+c.id,db=env.DB;
 // A failed guard raises a CHECK error and rolls back the complete D1 batch.
 const predicate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) AND EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='pending') AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND version=? AND deleted_at IS NULL) AND (SELECT count(*) FROM job_time_intervals WHERE shift_id=?)=?"+preview.rows.map(()=>" AND EXISTS(SELECT 1 FROM job_time_intervals WHERE id=? AND version=?)").join('');
 const afterShift=[];
 const statements=[db.prepare('INSERT INTO job_time_operations(id,job_id,actor_id,hash,action,payload,created_at,valid) VALUES(?,?,?,?,?,?,?,CASE WHEN '+predicate+' THEN 1 ELSE 0 END)').bind(op,'',m.user_id,preview.token,'attendance_repair',JSON.stringify({correctionId:c.id,changes:preview.changes}),now,m.user_id,c.id,c.shift_id,c.base_version,c.shift_id,preview.rows.length,...preview.rows.flatMap(r=>[r.id,r.version]))];
 if(preview.trip){
  const trip=preview.trip,prev=trip.previous;
  if(prev)statements.push(db.prepare('DELETE FROM job_time_intervals WHERE id=? AND version=?').bind(prev.id,prev.version));
  const before=prev?{startAt:prev.start_at,endAt:prev.end_at,version:prev.version}:null;
  const after=trip.minutes?{startAt:trip.startAt,endAt:trip.endAt,kind:'other',homeTrip:true,version:(prev?.version||0)+1}:null;
  if(after)afterShift.push(db.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,version,approval,created_by,created_at,updated_by,updated_at) VALUES(?,NULL,?,?,'other',?,?,?,?,'approved',?,?,?,?)").bind(trip.id,c.user_id,c.user_name,trip.startAt,trip.endAt,c.shift_id,after.version,prev?.created_by||m.user_id,prev?.created_at??now,m.user_id,now));
  afterShift.push(db.prepare('INSERT INTO job_time_events(id,job_id,interval_id,actor_id,at,operation_id,before_value,after_value,reason) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'',trip.id,m.user_id,now,op,JSON.stringify(before),JSON.stringify(after),'Cesta domů'));
 }
 for(const change of preview.changes){
  if(preview.trip?.id===change.id)continue;
  const r=preview.rows.find(r=>r.id===change.id),before={startAt:r.start_at,endAt:r.end_at,kind:r.kind,version:r.version};
  const extendsTrip=preview.trip?.workId===r.id&&preview.shift.end_at!=null&&change.after?.endAt>preview.shift.end_at;
  const linked=change.boundStart||change.boundEnd;
  const expands=change.boundStart||extendsTrip||change.boundEnd&&preview.shift.end_at!=null&&change.after.endAt>preview.shift.end_at;
  const interim=expands?{startAt:Math.max(change.after.startAt,preview.shift.start_at),endAt:preview.shift.end_at==null?change.after.endAt:Math.min(change.after.endAt,preview.shift.end_at)}:change.after;
  const beforeMutation=!interim||(!expands&&preview.trip?.workId===r.id&&preview.trip.minutes===0)||interim.startAt!==r.start_at||interim.endAt!==r.end_at;
  const version=r.version+(beforeMutation&&expands?2:1);
  const after=change.after?{...change.after,kind:r.kind,version,...(linked?{boundStart:change.boundStart,boundEnd:change.boundEnd}:{})}:null;
  statements.push(db.prepare('INSERT INTO job_time_events(id,job_id,interval_id,actor_id,at,operation_id,before_value,after_value,reason) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),r.job_id||'',r.id,m.user_id,now,op,JSON.stringify(before),JSON.stringify(after),linked?'Schválená oprava navázané hranice směny':'Schválená oprava docházky: '+c.reason));
  const update=(state,expected)=>db.prepare('UPDATE job_time_intervals SET start_at=?,end_at=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?').bind(state.startAt,state.endAt,m.user_id,now,r.id,expected);
  if(beforeMutation)statements.push(interim?update(interim,r.version):db.prepare('DELETE FROM job_time_intervals WHERE id=? AND version=?').bind(r.id,r.version));
  if(expands)afterShift.push(update(after,r.version+(beforeMutation?1:0)));
 }
 if(preview.changes.length)statements.push(db.prepare('UPDATE job_time_states SET version=version+1 WHERE user_id=?').bind(c.user_id));
 return {statements,afterShift,assert:db.prepare("UPDATE job_time_operations SET valid=CASE WHEN EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='approved') AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND last_correction_id=?) THEN 1 ELSE 0 END WHERE id=?").bind(c.id,c.shift_id,c.id,op)};
}
