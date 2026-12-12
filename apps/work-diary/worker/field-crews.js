import {attendanceDayBounds} from '../web/attendance-model.js';
import {workspaceJobScope} from './workspace-policy.js';
import {jobAssignedIds} from './assignments.js';
import {timeState,timeCommands} from './job-time.js';
import {subHash} from './subscriptions.js';

const fieldCrewRoles="('worker','admin','administrator','owner')";
const fieldCrewCrewsOf=row=>row?JSON.parse(row.payload):[];
const fieldCrewGet=(env,s,...a)=>env.DB.prepare(s).bind(...a).first();
const fieldCrewRows=(env,s,...a)=>env.DB.prepare(s).bind(...a).all().then(r=>r.results);
const fieldCrewOpenShift="s.deleted_at IS NULL AND s.end_at IS NULL AND s.suspended_at IS NULL";
const fieldCrewOwn="(j.assigned_to=? OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) WHERE value=?))";
const fieldCrewOccurs=`(EXISTS(SELECT 1 FROM json_each(j.visits) v WHERE json_extract(v.value,'$.date')=? AND json_extract(v.value,'$.userId')=?) OR (json_array_length(j.visits)=0 AND (EXISTS(SELECT 1 FROM json_each(j.daily_schedule) d WHERE json_extract(d.value,'$.date')=?) OR (json_array_length(j.daily_schedule)=0 AND j.due_date<=? AND COALESCE(NULLIF(j.due_end_date,''),j.due_date)>=?))))`;
const fieldCrewVisit=(env,id,day)=>fieldCrewGet(env,'SELECT * FROM field_crew_visits WHERE job_id=? AND day=?',id,day);
const fieldCrewActiveCrew=c=>!['left','closed'].includes(c.phase);
function fieldCrewVisitAmbiguous(job,day,userId){
 return JSON.parse(job.visits||'[]').filter(v=>v.date===day&&v.userId===userId).length>1;
}
function fieldCrewAmbiguousMembers(job,day,ids){return ids.some(id=>fieldCrewVisitAmbiguous(job,day,id));}
const fieldCrewKnownRoles=['owner','administrator','admin','worker'];
export const fieldNoActiveCrewSql=`NOT EXISTS(SELECT 1 FROM field_crew_visits f,json_each(f.payload) c WHERE f.job_id=? AND f.day=? AND json_extract(c.value,'$.phase') IN ('travel','onsite'))`;
export async function assertFieldLegacySafe(env,id,day,fail){
 if(!(await fieldCrewGet(env,'SELECT 1 ok WHERE '+fieldNoActiveCrewSql,id,day)))fail(409,'Zakázka má aktivní posádku. Změnu proveďte v přehledu Moje směna.',{code:'field_crew_active'});
}
export const fieldOtherCrewSql=`NOT EXISTS(SELECT 1 FROM field_crew_visits f,json_each(f.payload) c WHERE f.job_id=? AND f.day=? AND json_extract(c.value,'$.phase') IN ('travel','onsite') AND NOT EXISTS(SELECT 1 FROM json_each(c.value,'$.members') p WHERE json_extract(p.value,'$.id')=? AND json_extract(p.value,'$.left')=0))`;
export async function assertFieldCloseout(env,id,day,userId,fail){
 if(!(await fieldCrewGet(env,'SELECT 1 ok WHERE '+fieldOtherCrewSql,id,day,userId)))fail(409,'Jiná posádka je ještě na cestě nebo pracuje. Použijte Končíme na místě.');
}
export async function closeoutFieldCrew(env,id,day,userId,ids,fail){
 const row=await fieldCrewVisit(env,id,day);
 if(!row)return null;
 await assertFieldCloseout(env,id,day,userId,fail);
 const crews=fieldCrewCrewsOf(row),mine=crews.find(c=>fieldCrewActiveCrew(c)&&c.members.some(p=>p.id===userId&&!p.left));
 if(mine&&fieldCrewAmbiguousMembers(await fieldCrewGet(env,'SELECT visits FROM jobs WHERE id=?',id),day,mine.members.filter(p=>!p.left).map(p=>p.id)))fail(409,'Tato zakázka má pro vás více návštěv v jednom dni. Použijte běžný detail zakázky nebo požádejte správce o upřesnění.',{code:'field_ambiguous_visit'});
 if(mine?.phase==='travel'||mine?.members.some(p=>!p.left&&p.material))fail(409,'Posádka je ještě na cestě. Potvrďte příjezd všech.');
 if(mine&&(ids.some(id=>!mine.members.some(p=>p.id===id&&!p.left))||mine.members.some(p=>!p.left&&!ids.includes(p.id))))fail(409,'Můžete ukončit práci jen za vlastní posádku.');
 if(mine)mine.phase='closed';
 return {version:row.version,payload:JSON.stringify(crews),changed:!!mine};
}
const fieldCrewReportResolved=`EXISTS(SELECT 1 FROM settings r WHERE r.key>='job-closeout:'||j.id||':' AND r.key<'job-closeout:'||j.id||':~' AND json_extract(r.value,'$.date')=? AND json_extract(r.value,'$.state') IN ('pending','approved'))`;
const fieldCrewMyselfLeft=`EXISTS(SELECT 1 FROM field_crew_visits f,json_each(f.payload) c,json_each(c.value,'$.members') p WHERE f.job_id=j.id AND f.day=? AND json_extract(p.value,'$.id')=? AND (json_extract(p.value,'$.left')=1 OR json_extract(c.value,'$.phase') IN ('left','closed')))`;
function fieldJobsPending(m,day){return {sql:`FROM jobs j WHERE j.deleted=0 AND ${workspaceJobScope()} AND ${fieldCrewOwn} AND ${fieldCrewOccurs} AND j.status NOT IN ('done','incomplete') AND NOT (${fieldCrewReportResolved}) AND NOT (${fieldCrewMyselfLeft})`,args:[m.user_id,m.user_id,m.user_id,day,m.user_id,day,day,day,day,day,m.user_id]};}
export async function fieldRemaining(env,m,day){
 const p=fieldJobsPending(m,day);return (await fieldCrewGet(env,'SELECT COUNT(*) n '+p.sql,...p.args)).n;
}
export function fieldPendingGuard(m,day){
 const p=fieldJobsPending(m,day);
 return {sql:'NOT EXISTS(SELECT 1 '+p.sql+') AND NOT EXISTS(SELECT 1 FROM job_time_intervals WHERE user_id=? AND end_at IS NULL AND suspended_at IS NULL)',args:[...p.args,m.user_id]};
}
function fieldActivePlanCrewSize(job,day){
 const assigned=jobAssignedIds(job),visits=JSON.parse(job.visits||'[]');
 if(!visits.length)return assigned.length;
 return new Set(visits.filter(v=>v.date===day&&assigned.includes(v.userId)).map(v=>v.userId)).size;
}
async function fieldCrewProjection(env,m,day){
 const shift=await fieldCrewGet(env,`SELECT s.id,s.start_at AS startAt,s.version FROM attendance_shifts s WHERE s.user_id=? AND ${fieldCrewOpenShift}`,m.user_id);
 const jobs=await fieldCrewRows(env,`SELECT j.id,j.title,j.customer_name AS customerName,j.address,j.city,(SELECT json_extract(a.value,'$.position') FROM customers c,json_each(c.addresses) a WHERE c.id=j.customer_id AND c.deleted=0 AND json_extract(a.value,'$.id')=j.customer_address_id LIMIT 1) AS position,j.service_approval AS approval,j.version AS planVersion,j.visits,j.assigned_to,j.assigned_users,COALESCE(NULLIF(j.planned_start,''),j.start_time) AS startTime,f.version,f.payload FROM jobs j LEFT JOIN field_crew_visits f ON f.job_id=j.id AND f.day=? WHERE j.deleted=0 AND ${workspaceJobScope()} AND ${fieldCrewOwn} AND ${fieldCrewOccurs} AND j.status NOT IN ('done','incomplete') AND NOT (${fieldCrewReportResolved}) ORDER BY startTime,j.id LIMIT 40`,day,m.user_id,m.user_id,m.user_id,day,m.user_id,day,day,day,day);
 const driver=await fieldCrewGet(env,'SELECT v.id,v.name FROM vehicle_drivers d JOIN vehicles v ON v.id=d.vehicle_id AND v.archived_at IS NULL WHERE d.user_id=? AND d.enabled=1',m.user_id);
 const myTime=await timeState(env,m.user_id,m);
 return {day,shift,driver,myTime,remaining:await fieldRemaining(env,m,day),jobs:jobs.map(({payload,position,visits,assigned_to,assigned_users,...j})=>{
  const crews=payload?JSON.parse(payload):[],mine=crews.find(c=>fieldCrewActiveCrew(c)&&c.members.some(p=>p.id===m.user_id&&!p.left));
  const options=(m.role==='reader'?[]:crews).filter(c=>c.phase==='travel'&&c.car&&c.shared!==false&&!mine).map(c=>({id:c.id,name:c.carName,driver:c.driverName}));
  const seen=crews.some(c=>c.members.some(p=>p.id===m.user_id));
  return {...j,team:fieldActivePlanCrewSize({visits,assigned_to,assigned_users},day)>1,position:position?JSON.parse(position):null,version:j.version||0,mine:mine?{id:mine.id,phase:mine.phase,eta:mine.eta,car:mine.carName,material:mine.members.find(p=>p.id===m.user_id).material,members:mine.members.filter(p=>!p.left).map(p=>({id:p.id,name:p.name,material:p.material}))}:null,options,finished:seen&&!mine,other:crews.some(c=>c!==mine&&fieldCrewActiveCrew(c))};
 })};
}
export async function handleFieldCrews(request,env,m,h){
 const {fail,json,body,validId}=h,now=Date.now(),day=attendanceDayBounds(now).date;
 if(!fieldCrewKnownRoles.includes(m.role)&&m.role!=='reader')fail(403,'Přehled posádky je pouze pro pracovníky.');
 if(request.method==='GET')return json(await fieldCrewProjection(env,m,day));
 if(m.role==='reader')fail(403,'Čtenář nemůže měnit směny ani posádky.');
 if(request.method!=='POST')fail(405,'Nepodporovaná metoda.');
 const b=await body(request,5000),id=validId(b.jobId),op=validId(b.operationId);
 if(b.day!==day||!['depart','join','arrive','material','return','leave'].includes(b.action)||!Number.isSafeInteger(b.version)||b.version<0)fail(400,'Obnovte dnešní návštěvu.');
 const job=await fieldCrewGet(env,`SELECT j.* FROM jobs j WHERE j.id=? AND j.deleted=0 AND ${workspaceJobScope()} AND ${fieldCrewOwn} AND ${fieldCrewOccurs}`,id,m.user_id,m.user_id,m.user_id,day,m.user_id,day,day,day);
 if(!job)fail(404,'Tato dnešní návštěva není dostupná.');
 const fingerprint=await subHash(JSON.stringify([id,day,m.user_id,b.action,b.version,b.planVersion,b.crewId??null,b.eta??null,b.scope??null,b.useVehicle??null,...(b.shared===undefined?[]:[b.shared])]));
 const replay=await fieldCrewGet(env,'SELECT fingerprint FROM field_crew_events WHERE id=?',op);
 if(replay){if(replay.fingerprint!==fingerprint)fail(409,'Identifikátor akce se už používá.');return json(await fieldCrewProjection(env,m,day));}
 if(!Number.isSafeInteger(b.planVersion)||b.planVersion!==job.version)fail(409,'Plán návštěvy se změnil. Obnovte přehled a potvrďte akci znovu.',{code:'field_plan_changed'});
 if(job.service_approval!=='confirmed'||['done','incomplete'].includes(job.status))fail(409,'Návštěva už není v aktivním plánu.');
 const row=await fieldCrewVisit(env,id,day),crews=fieldCrewCrewsOf(row);
 if((row?.version||0)!==b.version)fail(409,'Posádka se mezitím změnila. Obnovte údaje.');
 const who=m.user_id,assigned=jobAssignedIds(job);
 if(fieldCrewVisitAmbiguous(job,day,who))fail(409,'Tato zakázka má pro vás více návštěv v jednom dni. Použijte běžný detail zakázky nebo požádejte správce o upřesnění.',{code:'field_ambiguous_visit'});
 const mine=crews.find(c=>fieldCrewActiveCrew(c)&&c.members.some(p=>p.id===who&&!p.left));
 const ownShift=await fieldCrewGet(env,`SELECT s.id FROM attendance_shifts s WHERE s.user_id=? AND ${fieldCrewOpenShift}`,who);
 if(!ownShift)fail(409,'Nejdřív začněte vlastní směnu.');
 const member={id:who,name:m.name,left:0,material:false,shiftId:ownShift.id};
 let action=null,targets=[],eta=null,extra='1=1',extraArgs=[];
 if(b.action==='depart'){
  if(mine||crews.some(c=>c.members.some(p=>p.id===who)))fail(409,'Tuto jízdu už máte zapsanou.');
  if(b.eta!=null){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.eta))fail(400,'Zkontrolujte odhad příjezdu.');eta=b.eta;}
  const car=b.useVehicle===true?await fieldCrewGet(env,'SELECT v.id,v.name FROM vehicle_drivers d JOIN vehicles v ON v.id=d.vehicle_id AND v.archived_at IS NULL WHERE d.user_id=? AND d.enabled=1',who):null;
  if(b.useVehicle===true&&!car)fail(409,'Vyberte své vozidlo v sekci Vozidla.');
  if(car&&crews.some(c=>fieldCrewActiveCrew(c)&&c.car===car.id))fail(409,'Tohle auto už je u návštěvy. Připojte se k jeho posádce.');
  if(car){extra='EXISTS(SELECT 1 FROM vehicle_drivers d JOIN vehicles v ON v.id=d.vehicle_id AND v.archived_at IS NULL WHERE d.user_id=? AND d.enabled=1 AND v.id=?)';extraArgs=[who,car.id];}
  if(b.shared===true&&(!car||fieldActivePlanCrewSize(job,day)<2))fail(409,'Společná jízda potřebuje přiřazený tým a vybrané auto.',{code:'field_crew_selection'});
  crews.push({id:op,driver:who,driverName:m.name,car:car?.id||null,carName:car?.name||null,shared:!!car&&b.shared!==false&&fieldActivePlanCrewSize(job,day)>1,phase:'travel',eta,members:[member]});
  action='travel';targets=[who];
 }else if(b.action==='join'){
  if(mine||crews.some(c=>c.members.some(p=>p.id===who)))fail(409,'Už jste vedeni u této návštěvy.');
  const c=crews.find(c=>c.id===b.crewId&&c.phase==='travel'&&c.car&&c.shared!==false&&assigned.includes(c.driver));
  if(!c||!await fieldCrewGet(env,`SELECT 1 FROM attendance_shifts s WHERE s.user_id=? AND ${fieldCrewOpenShift}`,c.driver))fail(409,'Tato posádka už není na cestě.');
  extra=`EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.user_id=? AND ${fieldCrewOpenShift})`;extraArgs=[c.driver];
  c.members.push(member);eta=c.eta;action='travel';targets=[who];
 }else{
  if(!mine||mine.id!==b.crewId)fail(409,'Nejste členem této posádky.');
  const present=mine.members.filter(p=>!p.left&&assigned.includes(p.id));
  const ownPerson=present.find(p=>p.id===who);
  if(b.action==='arrive'){
   if(mine.phase!=='travel')fail(409,'Posádka už příjezd potvrdila.');
   mine.phase='onsite';action='work';targets=present.map(p=>p.id);
  }else if(b.action==='material'||b.action==='return'){
   if(mine.phase!=='onsite')fail(409,'Nejdřív potvrďte příjezd.');
   const people=b.scope==='crew'?present:[ownPerson],next=b.action==='material';
   if(!people.some(p=>p.material!==next))fail(409,'Tato změna už je zaznamenaná.');
   for(const p of people)p.material=next;
   targets=people.map(p=>p.id);
  }else{
   if(mine.phase!=='onsite'||present.some(p=>p.material))fail(409,'Nejdřív potvrďte návrat všech členů na místo.');
   const all=b.scope==='crew';
   const people=all?present:[ownPerson];
   if(people.length===present.length&&!crews.some(c=>c!==mine&&fieldCrewActiveCrew(c)))fail(409,'Pro poslední posádku použijte Dokončit návštěvu.');
   for(const p of people)p.left=1;
   if(!mine.members.some(p=>!p.left&&assigned.includes(p.id)))mine.phase='left';
   action='stop';targets=people.map(p=>p.id);
  }
 }
 if(crews.length>50||crews.some(c=>c.members.length>50))fail(409,'Posádka je příliš velká.');
 if(targets.some(userId=>fieldCrewVisitAmbiguous(job,day,userId)))fail(409,'Tato zakázka má pro vás více návštěv v jednom dni. Použijte běžný detail zakázky nebo požádejte správce o upřesnění.',{code:'field_ambiguous_visit'});
 const states=await Promise.all(targets.map(userId=>timeState(env,userId)));
 if(b.action==='arrive'&&states.some(s=>s.active?.jobId!==id||s.active?.kind!=='travel'))fail(409,'Některý člen už není na této cestě; údaje zůstaly beze změny.');
 if(['material','return','leave'].includes(b.action)&&states.some(s=>s.active?.jobId!==id||s.active?.kind!=='work'))fail(409,'Některý člen už na této návštěvě nepracuje.');
 const timers=action?await timeCommands(env,m,job,{operationId:op,action,at:now,workers:states.map(s=>({userId:s.userId,version:s.version})),...(eta?{arrivalDate:day,arrivalTime:eta}:{})},fail,{jobVersion:job.version,advanceJob:action==='work',crewGate:true}):[];
 const fence=env.DB.prepare(`INSERT INTO field_crew_events VALUES(?,?,?,?,?,?,?,CASE WHEN
  COALESCE((SELECT version FROM field_crew_visits WHERE job_id=? AND day=?),0)=?
  AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')
  AND EXISTS(SELECT 1 FROM jobs j JOIN members a ON a.user_id=? WHERE a.role IN ${fieldCrewRoles} AND j.id=? AND j.version=? AND j.deleted=0 AND j.status NOT IN ('done','incomplete') AND j.service_approval='confirmed' AND ${workspaceJobScope()} AND ${fieldCrewOwn} AND ${fieldCrewOccurs} AND NOT (${fieldCrewReportResolved}))
  AND EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.id=? AND s.user_id=? AND ${fieldCrewOpenShift})
  AND NOT EXISTS(SELECT 1 FROM json_each(?) w WHERE NOT EXISTS(SELECT 1 FROM attendance_shifts s JOIN members p ON p.user_id=s.user_id WHERE s.user_id=json_extract(w.value,'$.userId') AND ${fieldCrewOpenShift} AND p.role IN ${fieldCrewRoles}) OR COALESCE((SELECT version FROM job_time_states WHERE user_id=json_extract(w.value,'$.userId')),0)<>json_extract(w.value,'$.version'))
  AND (${extra}) THEN 1 ELSE 0 END)`).bind(op,id,day,who,b.action,fingerprint,now,id,day,b.version,who,id,job.version,who,who,who,day,who,day,day,day,day,ownShift.id,who,JSON.stringify(states.map(s=>({userId:s.userId,version:s.version}))),...extraArgs);
 try{
  await env.DB.batch([fence,...timers,...(['depart','join'].includes(b.action)?[env.DB.prepare('INSERT OR IGNORE INTO field_crew_shift_links VALUES(?,?,?)').bind(ownShift.id,id,day)]:[]),env.DB.prepare('INSERT INTO field_crew_visits VALUES(?,?,?,?) ON CONFLICT(job_id,day) DO UPDATE SET version=excluded.version,payload=excluded.payload').bind(id,day,b.version+1,JSON.stringify(crews))]);
 }catch(e){
  const raced=await fieldCrewGet(env,'SELECT fingerprint FROM field_crew_events WHERE id=?',op);
  if(raced?.fingerprint!==fingerprint){if(/constraint|attendance_month_locked/i.test(e.message))fail(409,'Údaje se změnily nebo je docházka uzavřená. Nic se nezapsalo.');throw e;}
 }
 return json(await fieldCrewProjection(env,m,day));
}
