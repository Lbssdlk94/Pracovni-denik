import {jobAssignedIds} from './assignments.js';
import {attendanceInstant,attendanceLocal} from '../web/attendance-model.js';
import {handleJobTime} from './job-time.js';
const actualWorkManager=m=>['owner','administrator','admin'].includes(m.role);
// Compatibility API for assistant 0.6: the existing time ledger remains authoritative.
export async function handleJobActualWork(request,env,m,h,job){
 const {json,body,fail}=h;
 if(!job)fail(404,'Zakázka nebyla nalezena.');
 if(h.features?.attendance===false)fail(403,'Docházka je vypnutá.');
 const records=async()=>{
  const rows=(await env.DB.prepare("SELECT i.*,s.end_at AS shift_end,s.start_at AS shift_start,s.deleted_at AS shift_deleted FROM job_time_intervals i LEFT JOIN attendance_shifts s ON s.id=i.shift_id AND s.user_id=i.user_id WHERE i.job_id=? AND i.kind='work' AND (?=1 OR i.user_id=?) ORDER BY i.start_at").bind(job.id,actualWorkManager(m)?1:0,m.user_id).all()).results;
  return rows.map(r=>({id:r.id,userId:r.user_id,userName:r.user_name,shiftId:r.shift_id,startAt:r.start_at,endAt:r.end_at,date:attendanceLocal(r.start_at).slice(0,10),recordedBy:r.created_by,recordedAt:r.created_at,valid:r.end_at!=null&&r.shift_deleted==null&&r.shift_end!=null&&r.shift_start<=r.start_at&&r.shift_end>=r.end_at}));
 };
 if(request.method==='GET')return json({records:await records(),version:job.version});
 if(request.method!=='POST')fail(405,'Nepodporovaná operace.');
 if(!actualWorkManager(m))fail(403,'Skutečnou práci přiřazuje k zakázce správce.');
 const input=await body(request,4000);
 if(!input||input.version!==job.version||!jobAssignedIds(job).includes(input.userId))fail(409,'Obnovte zakázku a vyberte přiřazeného pracovníka.');
 let startAt,endAt;
 try{startAt=attendanceInstant(input.start);endAt=attendanceInstant(input.end);}catch(e){fail(400,e.message);}
 if(endAt<=startAt||endAt>Date.now()||input.start.slice(0,10)!==input.end.slice(0,10))fail(400,'Zadejte skutečný ukončený úsek práce v jednom dni.');
 const shift=await env.DB.prepare('SELECT id FROM attendance_shifts WHERE user_id=? AND deleted_at IS NULL AND end_at IS NOT NULL AND start_at<=? AND end_at>=? LIMIT 1').bind(input.userId,startAt,endAt).first();
 if(!shift)fail(400,'Úsek musí ležet v uzavřené docházkové směně pracovníka.');
 const overlap=await env.DB.prepare('SELECT id FROM job_time_intervals WHERE user_id=? AND start_at<? AND COALESCE(end_at,suspended_at,9223372036854775807)>? LIMIT 1').bind(input.userId,endAt,startAt).first();
 if(overlap)fail(409,'Úsek se překrývá s již evidovanou pracovní dobou.');
 const id=crypto.randomUUID(),proposal=crypto.randomUUID();
 const call=async(path,value)=>{
  const req=new Request(new URL('/api/jobs/'+encodeURIComponent(job.id)+'/time/'+path,request.url),{method:'POST',headers:request.headers,body:JSON.stringify(value)});
  const result=await handleJobTime(req,env,m,h);if(!result.ok){const data=await result.json();fail(result.status,data.error||'Pracovní dobu nelze uložit.');}
 };
 await call('proposals',{operationId:proposal,intervalId:id,userId:input.userId,version:0,kind:'work',startAt,endAt,reason:'Ruční přiřazení práce z uzavřené docházkové směny správcem'});
 await call('reviews/'+proposal,{operationId:crypto.randomUUID(),decision:'approve',note:'Potvrzeno správcem při přiřazení úseku práce'});
 return json({record:(await records()).find(r=>r.id===id),version:job.version});
}
