import {jobAssignedIds} from './assignments.js';
import {attendanceInstant,attendanceLocal} from '../web/attendance-model.js';
const actualWorkManager=m=>['owner','administrator','admin'].includes(m.role);
export async function handleJobActualWork(request,env,m,h,job){
 const {json,body,fail}=h;
 if(!job)fail(404,'Zakázka nebyla nalezena.');
 if(h.features?.attendance===false)fail(403,'Docházka je vypnutá.');
 if(request.method==='GET'){
   const rows=JSON.parse(job.actual_work||'[]').filter(r=>actualWorkManager(m)||r.userId===m.user_id);
   const records=[];
   for(const row of rows){
     const shift=await env.DB.prepare('SELECT id,user_name,start_at,end_at,deleted_at FROM attendance_shifts WHERE id=? AND user_id=?').bind(row.shiftId,row.userId).first();
     const valid=!!shift&&shift.deleted_at==null&&shift.end_at!=null&&shift.start_at<=row.startAt&&shift.end_at>=row.endAt;
     records.push({...row,userName:shift?.user_name||row.userName,valid});
   }
   return json({records,version:job.version});
 }
 if(request.method!=='POST')fail(405,'Nepodporovaná operace.');
 if(!actualWorkManager(m))fail(403,'Skutečnou práci přiřazuje k zakázce správce.');
 const input=await body(request,4000);
 if(!input||input.version!==job.version||!jobAssignedIds(job).includes(input.userId))fail(409,'Obnovte zakázku a vyberte přiřazeného pracovníka.');
 let startAt,endAt;
 try{startAt=attendanceInstant(input.start);endAt=attendanceInstant(input.end);}catch(e){fail(400,e.message);}
 if(endAt<=startAt||endAt>Date.now()||input.start.slice(0,10)!==input.end.slice(0,10))fail(400,'Zadejte skutečný ukončený úsek práce v jednom dni.');
 const shift=await env.DB.prepare('SELECT * FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND end_at IS NOT NULL AND start_at<=? AND end_at>=? LIMIT 1').bind(input.userId,startAt,endAt).first();
 if(!shift)fail(400,'Úsek musí ležet v uzavřené docházkové směně pracovníka.');
 const records=JSON.parse(job.actual_work||'[]');
 if(records.length>=300)fail(400,'Byl dosažen limit záznamů práce.');
 const record={id:crypto.randomUUID(),userId:input.userId,userName:shift.user_name,shiftId:shift.id,startAt,endAt,date:attendanceLocal(startAt).slice(0,10),recordedBy:m.user_id,recordedAt:Date.now()};
 const result=await env.DB.prepare(`UPDATE jobs SET actual_work=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND deleted=0
 AND EXISTS(SELECT 1 FROM attendance_shifts WHERE id=? AND user_id=? AND deleted_at IS NULL AND start_at<=? AND end_at>=?)
 AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))
 AND NOT EXISTS(SELECT 1 FROM jobs j,json_each(j.actual_work) r WHERE j.deleted=0 AND json_extract(r.value,'$.userId')=? AND json_extract(r.value,'$.startAt')<? AND json_extract(r.value,'$.endAt')>?)`)
 .bind(JSON.stringify([...records,record]),Date.now(),m.user_id,job.id,job.version,shift.id,input.userId,startAt,endAt,m.user_id,input.userId,endAt,startAt).run();
 if(!result.meta.changes)fail(409,'Úsek se překrývá s již zapsanou prací, nebo se změnila zakázka či docházka.');
 return json({record,version:job.version+1});
}
