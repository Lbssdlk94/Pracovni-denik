import {assertFieldCloseout,closeoutFieldCrew,fieldOtherCrewSql} from './field-crews.js';
import {reopenJobCloseout} from './job-reopen.js';
import {formRequiredPending} from './forms.js';
import {documentSource} from './document-core.js';
import {jobAssignedIds} from './assignments.js';
import {workspaceJobScope} from './workspace-policy.js';
import {timeState,timeCommands,timeBatch,timeAssertApplied} from './job-time.js';
import {subHash} from './subscriptions.js';

// Daily reports belong to the existing job. No separate visit or schedule is created.
export const closeoutPrefix=id=>'job-closeout:'+id+':';
export async function assertJobCloseoutReviewed(env,m,id,fail){
 const row=await env.DB.prepare("SELECT value FROM settings WHERE key>=? AND key<?").bind(closeoutPrefix(id),closeoutPrefix(id)+'~').all();
 const entries=(row.results||[]).map(r=>JSON.parse(r.value));
 if(entries.length&&(!['owner','administrator','admin'].includes(m.role)||entries.some(e=>['pending','returned'].includes(e.state))))fail(409,'Výkaz musí nejdříve zkontrolovat správce. Ukončení dnešní práce ponechá zakázku otevřenou.');
}
// Shared materials are a job-wide snapshot, not a second stock transaction or a
// claim that all these quantities were consumed on a particular day.
async function sharedMaterialSummary(env,job){
 const source=await documentSource(env,job);
 if(!source.version||source.ambiguous)return null;
 const rows=(source.materials||[]).map(line=>[line.name,line.quantity,line.unit].filter(v=>v!==undefined&&v!==null&&v!=='').join(' ')).filter(Boolean);
 let text=rows.join('\n');if(text.length>3900)text=text.slice(0,3900)+'…';
 return {text,count:rows.length};
}
export async function handleJobCloseout(request,env,m,id,h){
 const {json,body,fail,validId,cleanText,expectedVersion}=h,scope=workspaceJobScope(),manager=['owner','administrator','admin'].includes(m.role),prefix=closeoutPrefix(id);
 const job=await env.DB.prepare(`SELECT j.* FROM jobs j WHERE j.id=? AND j.deleted=0 AND ${scope}`).bind(id,m.user_id).first();if(!job)fail(404,'Zakázka není dostupná.');
 const read=async()=>{const result=await env.DB.prepare('SELECT value,version FROM settings WHERE key>=? AND key<? ORDER BY key DESC').bind(prefix,prefix+'~').all();return (result.results||[]).map(r=>({...JSON.parse(r.value),version:r.version})).sort((a,b)=>b.at-a.at);};
 if(request.method==='GET'){
  const report=await env.DB.prepare('SELECT date,work,material,material_items,notes,recommendations,photo_ids FROM service_reports WHERE job_id=?').bind(id).first();
  const diary=await env.DB.prepare('SELECT date,work,material,notes,next_step,photo_ids FROM job_diary_entries WHERE job_id=? AND created_by=? AND deleted_at IS NULL ORDER BY date DESC LIMIT 10').bind(id,m.user_id).all();
  const photos=await env.DB.prepare("SELECT id,name,created_at AS createdAt,'service' AS source FROM service_photos WHERE job_id=? AND status='ready'"+(h.features?.googleDrive!==false&&h.features?.drivePhotos!==false?" UNION SELECT id,original_name AS name,created_at AS createdAt,'drive' AS source FROM job_photos WHERE job_id=? AND status='complete'":"")).bind(id,...(h.features?.googleDrive!==false&&h.features?.drivePhotos!==false?[id]:[])).all();
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());const f=await env.DB.prepare('SELECT payload FROM field_crew_visits WHERE job_id=? AND day=?').bind(id,today).first(),mine=f?JSON.parse(f.payload).find(c=>c.phase==='onsite'&&c.members.some(p=>p.id===m.user_id&&!p.left)):null;
  const crew=[];for(const userId of (mine?mine.members.filter(p=>!p.left&&jobAssignedIds(job).includes(p.id)).map(p=>p.id):jobAssignedIds(job))){const state=await timeState(env,userId);if(state.active?.jobId===id&&['work','break'].includes(state.active.kind)){const person=await env.DB.prepare('SELECT name FROM members WHERE user_id=?').bind(userId).first();crew.push({userId,name:person?.name||userId});}}return json({entries:await read(),serverNow:Date.now(),crew,fieldCrewLocked:!!mine,report,materialSummary:await sharedMaterialSummary(env,job),diary:diary.results||[],photos:photos.results||[]});
 }
 if(!['owner','administrator','admin','worker'].includes(m.role))fail(403,'Výkaz předává pracovník nebo správce.');
 const b=await body(request,30000);if(b?.action==='reopen'&&request.method==='POST')return reopenJobCloseout(env,m,job,b,h,read);if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Neplatný výkaz.');const op=validId(b.operationId),key=prefix+(request.method==='PATCH'?validId(b.id):op),now=Date.now(),version=expectedVersion(b.version);
 if(request.method==='PATCH'){
  if(!manager)fail(403,'Výkaz kontroluje správce.');
  if(!['approved','returned'].includes(b.state))fail(400,'Vyberte výsledek kontroly.');
  const old=await env.DB.prepare('SELECT * FROM settings WHERE key=?').bind(key).first();if(!old)fail(404,'Výkaz nebyl nalezen.');
  const entry=JSON.parse(old.value),note=cleanText(b.note||'',2000,b.state==='returned');
  if(entry.reviewOperation===op&&entry.state===b.state&&entry.reviewNote===note)return json({entries:await read(),replayed:true});
  if(old.version!==version||entry.state!=='pending')fail(409,'Výkaz už byl zkontrolován. Obnovte zakázku.');
  const live=`EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin')) AND ${scope}`;
  const next={...entry,state:b.state,reviewedBy:m.user_id,reviewedName:m.name,reviewedAt:now,reviewNote:note,reviewOperation:op};
  const results=await env.DB.batch([
   env.DB.prepare(`UPDATE jobs AS j SET version=version+1,service_operation=?,updated_at=?,updated_by=? WHERE j.id=? AND j.version=? AND j.deleted=0 AND ${live} AND EXISTS(SELECT 1 FROM settings WHERE key=? AND version=?)`).bind(op,now,m.user_id,id,job.version,m.user_id,m.user_id,key,version),
   env.DB.prepare('UPDATE settings SET value=?,version=version+1 WHERE key=? AND version=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND service_operation=?)').bind(JSON.stringify(next),key,version,id,op),
   env.DB.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,?,'job_closeout_review',?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND service_operation=?)").bind('closeout-review:'+op,entry.authorId,id,b.state==='approved'?'Výkaz práce schválen':'Výkaz byl vrácen k doplnění',job.title+' · '+note,now,id,op)
  ]);
  if(!results[1].meta.changes)fail(409,'Oprávnění nebo výkaz se změnily. Obnovte zakázku.');
  return json({entries:await read()});
 }
 if(request.method!=='POST')fail(405,'Nepodporovaná operace.');
 const hash=await subHash(JSON.stringify(b)),old=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
 if(old){const saved=JSON.parse(old.value);if(saved.authorId!==m.user_id||saved.hash!==hash)fail(409,'Tento požadavek již patří jinému výkazu.');return json({entries:await read(),replayed:true});}
 if(version!==job.version)fail(409,'Zakázku mezitím změnil kolega. Obnovte detail; rozepsaný výkaz zůstane v zařízení.');
 const missing=b.outcome==='finished'?await formRequiredPending(env,job):[];if(missing.length)fail(409,'Nejdříve vyplňte povinné formuláře: '+missing.join(', '),{code:'required_forms'});
 if(job.service_approval!=='confirmed'||['done','incomplete'].includes(job.status))fail(409,'Výkaz lze předat u potvrzené otevřené zakázky.');
 if(!['finished','continue','blocked'].includes(b.outcome))fail(400,'Vyberte výsledek dnešní práce.');
 const entry={id:op,authorId:m.user_id,authorName:m.name,at:now,date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date(now)),state:'pending',outcome:b.outcome,work:cleanText(b.work||'',8000),material:cleanText(b.material||'',4000),extra:cleanText(b.extra||'',3000),remaining:cleanText(b.remaining||'',3000),photoIds:[],hash};
 if(b.questionnaireVersion!==undefined){
  const version=b.questionnaireVersion,keys=version===3?['extra']:['material','extra','next'];
  if(![2,3].includes(version)||!b.answers||typeof b.answers!=='object'||keys.some(key=>!['yes','no'].includes(b.answers[key]))||version===3&&b.answers.next!==undefined&&!['yes','no'].includes(b.answers.next))fail(400,'Odpovězte na povinné otázky výběrem možnosti.');
  entry.questionnaireVersion=version;entry.answers=version===3?{extra:b.answers.extra,next:b.answers.next||'no'}:{material:b.answers.material,extra:b.answers.extra,next:b.answers.next};
  if(version===3){const shared=await sharedMaterialSummary(env,job);if(shared){entry.material=shared.text;entry.materialScope='job-summary';entry.materialCount=shared.count;}}
  if(version===2&&b.answers.material==='no')entry.material='';if(entry.answers.extra==='no')entry.extra='';if(entry.answers.next==='no')entry.remaining='';
 }
 const submittedForms=(await env.DB.prepare("SELECT value FROM settings WHERE key>=? AND key<? AND json_extract(value,'$.day')=? AND json_extract(value,'$.state')='submitted'").bind('job-form:'+id+':','job-form:'+id+':~',entry.date).all()).results||[];entry.formIds=submittedForms.map(r=>JSON.parse(r.value).id);
 entry.reason=b.outcome==='blocked'?cleanText(b.reason||'',2000):'';
 const estimate=await env.DB.prepare('SELECT * FROM job_completion WHERE job_id=?').bind(id).first();if(b.outcome==='finished'){if(b.percent!==undefined&&b.percent!==100)fail(400,'Hotovo znamená 100 %. Pro nižší dokončení zvolte Pokračujeme příště nebo Nepodařilo se dokončit.');if(b.percent===undefined){b.percent=100;b.completionVersion=estimate?.version||0;}}if(b.percent!==undefined){if(!Number.isInteger(b.percent)||b.percent<0||b.percent>100)fail(400,'Zadejte dokončení od 0 do 100 %.');if(!Number.isSafeInteger(b.completionVersion)||b.completionVersion!==(estimate?.version||0))fail(409,'Procenta mezitím změnil kolega. Obnovte zakázku a porovnejte odhad.');entry.percent=b.percent;entry.previousPercent=estimate?.percent??null;}
 if(!Array.isArray(b.photoIds)||b.photoIds.length>40||new Set(b.photoIds).size!==b.photoIds.length)fail(400,'Vyberte nejvýše 40 fotografií.');
 for(const photo of b.photoIds){validId(photo);const p=await env.DB.prepare("SELECT id FROM service_photos WHERE id=? AND job_id=? AND status='ready' UNION SELECT id FROM job_photos WHERE id=? AND job_id=? AND status='complete'").bind(photo,id,photo,id).first();if(!p)fail(400,'Fotografie není nahraná k této zakázce.');entry.photoIds.push(photo);}
 const previous=await read();if(b.replacesId&&!previous.some(e=>e.id===b.replacesId&&(e.authorId===m.user_id||(e.closedWorkers||[]).some(w=>w.userId===m.user_id))&&['returned','reopened'].includes(e.state)))fail(409,'Původní výkaz již nelze nahradit.');
 const state=await timeState(env,m.user_id,m),ids=b.crewIds===undefined?(state.active?.jobId===id?[m.user_id]:[]):b.crewIds;if(!Array.isArray(ids)||ids.length>50||new Set(ids).size!==ids.length||ids.some(u=>!jobAssignedIds(job).includes(u)))fail(400,'Vyberte přiřazené kolegy.');if(state.active?.jobId===id&&!ids.includes(m.user_id))fail(400,'Při předání ukončete také vlastní práci.');if(ids.some(u=>u!==m.user_id)&&!manager&&state.active?.jobId!==id)fail(403,'Tým ukončuje technik, který na zakázce také pracuje.');await assertFieldCloseout(env,id,entry.date,m.user_id,fail);const fieldCrew=await closeoutFieldCrew(env,id,entry.date,m.user_id,ids,fail);const workers=[];entry.closedWorkers=[];for(const userId of ids){const s=await timeState(env,userId);if(s.active?.jobId!==id||!['work','break'].includes(s.active.kind))fail(409,'Kolega mezitím změnil práci. Obnovte tým.');const person=await env.DB.prepare('SELECT name FROM members WHERE user_id=?').bind(userId).first();workers.push({userId,version:s.version});entry.closedWorkers.push({userId,name:person?.name||userId,stoppedVersion:s.version+1});}const time=workers.length?await timeCommands(env,m,job,{operationId:op,action:'stop',at:now,workers},fail,{jobVersion:job.version,advanceJob:false,closeoutTeam:true}):[];
 const live=`EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin','worker')) AND ${scope}`;
 const gate='EXISTS(SELECT 1 FROM jobs WHERE id=? AND service_operation=? AND version=?)',args=[id,op,version+1];
 const statements=[...time,
  env.DB.prepare(`UPDATE jobs AS j SET version=version+1,service_operation=?,updated_at=?,updated_by=? WHERE j.id=? AND j.version=? AND j.deleted=0 AND j.service_approval='confirmed' AND ${live} AND ${fieldOtherCrewSql} AND COALESCE((SELECT version FROM field_crew_visits f WHERE f.job_id=j.id AND f.day=?),0)=?${b.percent!==undefined?' AND COALESCE((SELECT version FROM job_completion WHERE job_id=j.id),0)=?':''}`).bind(op,now,m.user_id,id,version,m.user_id,m.user_id,id,entry.date,m.user_id,entry.date,fieldCrew?.version||0,...(b.percent!==undefined?[b.completionVersion]:[])),
  ...(fieldCrew?.changed?[env.DB.prepare(`UPDATE field_crew_visits SET payload=?,version=version+1 WHERE job_id=? AND day=? AND version=? AND ${gate}`).bind(fieldCrew.payload,id,entry.date,fieldCrew.version,...args)]:[]),
  ...(b.percent!==undefined?[
   env.DB.prepare(`INSERT INTO job_completion_events(id,job_id,actor_id,actor_name,at,day,kind,base_version,before_value,value,note,request_hash,valid) SELECT ?,?,?,?,?,?,'estimate',?,?,?,?,?,1 WHERE ${gate}`).bind(op+'-percent',id,m.user_id,m.name,now,entry.date,b.completionVersion,estimate?.percent??null,b.percent,'Odhad při ukončení dnešní práce',hash,...args),
   env.DB.prepare(`INSERT INTO job_completion(job_id,percent,version,updated_by,updated_name,updated_at,day,baseline_percent,baseline_day,note) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${gate} ON CONFLICT(job_id) DO UPDATE SET percent=excluded.percent,version=excluded.version,updated_by=excluded.updated_by,updated_name=excluded.updated_name,updated_at=excluded.updated_at,day=excluded.day,baseline_percent=excluded.baseline_percent,baseline_day=excluded.baseline_day,note=excluded.note`).bind(id,b.percent,b.completionVersion+1,m.user_id,m.name,now,entry.date,estimate?.day===entry.date?estimate.baseline_percent:estimate?.percent??null,estimate?.day===entry.date?estimate.baseline_day:estimate?.day??null,estimate?.day===entry.date?estimate.note:'',...args)
  ]:[]),
  env.DB.prepare(`INSERT INTO settings(key,value,version) SELECT ?,?,1 WHERE ${gate}`).bind(key,JSON.stringify(entry),...args),
  // A corrected submission replaces the author's returned reports, preserving their snapshots.
  ...previous.filter(e=>(e.authorId===m.user_id||(e.closedWorkers||[]).some(w=>w.userId===m.user_id))&&['returned','reopened'].includes(e.state)&&e.id===b.replacesId).map(e=>env.DB.prepare(`UPDATE settings SET value=json_set(value,'$.state','superseded','$.supersededBy',?),version=version+1 WHERE key=? AND ${gate}`).bind(op,prefix+e.id,...args)),
  env.DB.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,user_id,'job_status',?,'Výkaz práce ke kontrole',?,? FROM members WHERE role IN ('owner','administrator','admin') AND ${gate}`).bind('closeout:'+op,id,job.title+' · '+(m.name||'Pracovník'),now,...args),
  ...(time.length?[timeAssertApplied(env,id,m.user_id,op)]:[])
 ];
 await timeBatch(env,statements,fail);
 const saved=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();if(!saved)fail(409,'Zakázka nebo oprávnění se změnily. Výkaz nebyl předán.');
 return json({entries:await read()});
}
