// A manager previews and explicitly approves every adjustment to linked job time.
export async function attendanceRepairPreview(env,c){
 const shift=await env.DB.prepare('SELECT * FROM attendance_shifts WHERE id=? AND deleted_at IS NULL').bind(c.shift_id).first();
 const rows=(await env.DB.prepare('SELECT i.*,j.title AS job_title FROM job_time_intervals i LEFT JOIN jobs j ON j.id=i.job_id WHERE i.shift_id=? ORDER BY i.start_at,i.id').bind(c.shift_id).all()).results;
 const changes=c.kind==='delete'?[]:rows.map(r=>{const startAt=Math.max(r.start_at,c.proposed_start_at),endAt=c.proposed_end_at==null?r.end_at:r.end_at==null?c.proposed_end_at:Math.min(r.end_at,c.proposed_end_at),remove=endAt!=null&&endAt<=startAt;return {id:r.id,jobId:r.job_id,title:r.job_title||'Docházková činnost',kind:r.kind,version:r.version,before:{startAt:r.start_at,endAt:r.end_at},after:remove?null:{startAt,endAt}};}).filter(r=>r.after===null||r.before.startAt!==r.after.startAt||r.before.endAt!==r.after.endAt);
 const source=JSON.stringify({correction:[c.id,c.base_version,c.proposed_start_at,c.proposed_end_at,c.status],shift:shift?.version,rows:rows.map(r=>[r.id,r.version,r.start_at,r.end_at,r.suspended_at])});
 const token=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),v=>v.toString(16).padStart(2,'0')).join('');
 return {token,changes,rows,shift};
}
export function attendanceRepairStatements(env,c,m,preview,now){
 const op='attendance-repair:'+c.id,db=env.DB;
 // A failed guard raises a CHECK error and rolls back the complete D1 batch.
 const predicate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) AND EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='pending') AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND version=? AND deleted_at IS NULL) AND (SELECT count(*) FROM job_time_intervals WHERE shift_id=?)=?"+preview.rows.map(()=>" AND EXISTS(SELECT 1 FROM job_time_intervals WHERE id=? AND version=?)").join('');
 const statements=[db.prepare('INSERT INTO job_time_operations(id,job_id,actor_id,hash,action,payload,created_at,valid) VALUES(?,?,?,?,?,?,?,CASE WHEN '+predicate+' THEN 1 ELSE 0 END)').bind(op,'',m.user_id,preview.token,'attendance_repair',JSON.stringify({correctionId:c.id,changes:preview.changes}),now,m.user_id,c.id,c.shift_id,c.base_version,c.shift_id,preview.rows.length,...preview.rows.flatMap(r=>[r.id,r.version]))];
 for(const change of preview.changes){const r=preview.rows.find(r=>r.id===change.id),after=change.after?{...change.after,kind:r.kind,version:r.version+1}:null;
 statements.push(db.prepare('INSERT INTO job_time_events(id,job_id,interval_id,actor_id,at,operation_id,before_value,after_value,reason) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),r.job_id||'',r.id,m.user_id,now,op,JSON.stringify({startAt:r.start_at,endAt:r.end_at,kind:r.kind,version:r.version}),JSON.stringify(after),'Schválená oprava docházky: '+c.reason));
 statements.push(after?db.prepare('UPDATE job_time_intervals SET start_at=?,end_at=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?').bind(after.startAt,after.endAt,m.user_id,now,r.id,r.version):db.prepare('DELETE FROM job_time_intervals WHERE id=? AND version=?').bind(r.id,r.version));
 }
 if(preview.changes.length)statements.push(db.prepare('UPDATE job_time_states SET version=version+1 WHERE user_id=?').bind(c.user_id));
 return {statements,assert:db.prepare("UPDATE job_time_operations SET valid=CASE WHEN EXISTS(SELECT 1 FROM attendance_corrections WHERE id=? AND status='approved') AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND last_correction_id=?) THEN 1 ELSE 0 END WHERE id=?").bind(c.id,c.shift_id,c.id,op)};
}
