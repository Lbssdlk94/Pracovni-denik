// A manager previews and explicitly approves every adjustment to linked job time.
// A proposal is stored with its correction in the same D1 batch.
export const tripKey=id=>'attendance-trip:'+id;
export async function tripMinutes(db,id){
 const record=await db.prepare("SELECT payload FROM job_time_operations WHERE id=? AND action='attendance_trip'").bind(tripKey(id)).first();
 return record?JSON.parse(record.payload).minutes:0;
}
export async function attendanceRepairPreview(env,c,minutes){
 if(minutes===undefined)minutes=await tripMinutes(env.DB,c.id);

 const shift=await env.DB.prepare('SELECT * FROM attendance_shifts WHERE id=? AND deleted_at IS NULL').bind(c.shift_id).first();
 const rows=(await env.DB.prepare('SELECT i.*,j.title AS job_title FROM job_time_intervals i LEFT JOIN jobs j ON j.id=i.job_id WHERE i.shift_id=? ORDER BY i.start_at,i.id').bind(c.shift_id).all()).results;
 const end=c.proposed_end_at, start=c.proposed_start_at;
 const tripStart=end-minutes*60000;
 const tail=rows.at(-1), travel=tail?.kind==='travel'?tail:null;
 const lastWork=travel?rows.at(-2):tail;
 if(minutes && (!Number.isSafeInteger(minutes)||minutes<1||c.kind!=='edit'||!end||
    !shift||end>(shift.end_at??shift.suspended_at??Infinity)||tripStart<start||
    lastWork?.kind!=='work'||!lastWork.job_id||lastWork.user_id!==c.user_id||
    tripStart<=lastWork.start_at||(lastWork.end_at??Infinity)<tripStart||
    (travel&&(travel.job_id!==lastWork.job_id||travel.start_at!==lastWork.end_at)))){
  return {error:'Cesta musí navazovat na poslední práci na zakázce a vejít se do původní i opravené směny. Zkontrolujte časy a délku cesty.'};
 }
 const changes=[];
 for(const r of rows){
  const startAt=minutes&&r===travel?tripStart:Math.max(r.start_at,start);
  const endAt=minutes&&r===lastWork?tripStart:minutes&&r===travel?end:
   end==null?r.end_at:Math.min(r.end_at??end,end);
  if(startAt===r.start_at&&endAt===r.end_at)continue;
  changes.push({id:r.id,jobId:r.job_id,title:r.job_title||'Docházková činnost',kind:r.kind,version:r.version,
   before:{startAt:r.start_at,endAt:r.end_at},after:endAt!=null&&endAt<=startAt?null:{startAt,endAt}});
 }
 if(c.kind==='delete')changes.length=0;
 if(minutes&&!travel)changes.push({id:'trip-'+c.id,jobId:lastWork.job_id,title:lastWork.job_title||'Zakázka',
  kind:'travel',before:null,after:{startAt:tripStart,endAt:end}});
 const source=JSON.stringify({minutes,correction:[c.id,c.base_version,c.proposed_start_at,c.proposed_end_at,c.status],shift:shift?.version,rows:rows.map(r=>[r.id,r.version,r.start_at,r.end_at,r.suspended_at])});
 const token=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),v=>v.toString(16).padStart(2,'0')).join('');
 return {token,changes,rows,shift};
}
export function attendanceRepairStatements(env,c,m,preview,now){
 const op='attendance-repair:'+c.id,db=env.DB;
 // A failed guard raises a CHECK error and rolls back the complete D1 batch.
 const predicate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) AND EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='pending') AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND version=? AND deleted_at IS NULL) AND (SELECT count(*) FROM job_time_intervals WHERE shift_id=?)=?"+preview.rows.map(()=>" AND EXISTS(SELECT 1 FROM job_time_intervals WHERE id=? AND version=?)").join('');
 const statements=[db.prepare('INSERT INTO job_time_operations(id,job_id,actor_id,hash,action,payload,created_at,valid) VALUES(?,?,?,?,?,?,?,CASE WHEN '+predicate+' THEN 1 ELSE 0 END)').bind(op,'',m.user_id,preview.token,'attendance_repair',JSON.stringify({correctionId:c.id,changes:preview.changes}),now,m.user_id,c.id,c.shift_id,c.base_version,c.shift_id,preview.rows.length,...preview.rows.flatMap(r=>[r.id,r.version]))];
 for(const change of preview.changes){
 if(!change.before){
  const {startAt,endAt}=change.after;
  statements.push(db.prepare(`INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,hourly_minor,approval,created_by,created_at,updated_by,updated_at)
   VALUES(?,?,?,?,'travel',?,?,?,(SELECT travel_minor FROM job_time_rates WHERE user_id=?),'approved',?,?,?,?)`)
   .bind(change.id,change.jobId,c.user_id,c.user_name,startAt,endAt,c.shift_id,c.user_id,m.user_id,now,m.user_id,now));
  statements.push(db.prepare('INSERT INTO job_time_events(id,job_id,interval_id,actor_id,at,operation_id,before_value,after_value,reason) VALUES(?,?,?,?,?,?,?,?,?)')
   .bind(crypto.randomUUID(),change.jobId,change.id,m.user_id,now,op,'null',JSON.stringify({startAt,endAt,kind:'travel',version:1}),'Cesta domů při opravě docházky: '+c.reason));
  continue;
 }
 const r=preview.rows.find(r=>r.id===change.id),after=change.after?{...change.after,kind:r.kind,version:r.version+1}:null;
 statements.push(db.prepare('INSERT INTO job_time_events(id,job_id,interval_id,actor_id,at,operation_id,before_value,after_value,reason) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),r.job_id||'',r.id,m.user_id,now,op,JSON.stringify({startAt:r.start_at,endAt:r.end_at,kind:r.kind,version:r.version}),JSON.stringify(after),'Schválená oprava docházky: '+c.reason));
 statements.push(after?db.prepare('UPDATE job_time_intervals SET start_at=?,end_at=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?').bind(after.startAt,after.endAt,m.user_id,now,r.id,r.version):db.prepare('DELETE FROM job_time_intervals WHERE id=? AND version=?').bind(r.id,r.version));
 }
 if(preview.changes.length)statements.push(db.prepare('UPDATE job_time_states SET version=version+1 WHERE user_id=?').bind(c.user_id));
 return {statements,assert:db.prepare("UPDATE job_time_operations SET valid=CASE WHEN EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='approved') AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND last_correction_id=?) THEN 1 ELSE 0 END WHERE id=?").bind(c.id,c.shift_id,c.id,op)};
}
