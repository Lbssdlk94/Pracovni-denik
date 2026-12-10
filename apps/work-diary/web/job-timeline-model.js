import {workInterval,planMinute} from './planning-model.js?v=workspace-roles-v1';
export function moveTimelineDay(day,offset){
 const value=new Date(day+'T12:00:00Z');if(!Number.isFinite(value.getTime()))return day;value.setUTCDate(value.getUTCDate()+offset);const year=value.getUTCFullYear();return year<1000||year>9999?day:value.toISOString().slice(0,10);
}
export function timelineMinute(value){if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return null;return Number(value.slice(0,2))*60+Number(value.slice(3));}
// A projection is a planned visit, not a new job. All links retain the original job ID.
export function jobVisitsOnDay(jobs,day){
 return [...new Map(jobs.map(j=>[j.id,j])).values()].flatMap(job=>{
  const projected=(start,end,ids,key)=>({...job,dueDate:day,assignedTo:ids[0]||null,assignedTos:ids,plannedStart:start,estimatedMinutes:planMinute(end)-planMinute(start),startTime:'',endTime:'',visitKey:JSON.stringify([job.id,day,...key]),multiDay:true});
  // Explicit visits replace (rather than add to) the older plan. They can lie
  // outside the original job dates and multiple non-overlapping visits are valid.
  if(job.visits?.length){
   const rows=job.visits.filter(v=>v.date===day).map(v=>projected(v.start,v.end,[v.userId],[v.userId,v.start,v.end]));
   return [...new Map(rows.map(v=>[v.visitKey,v])).values()];
  }
  if(job.dailySchedule?.length)return job.dailySchedule.filter(s=>s.date===day).map(s=>projected(s.startTime,s.endTime,[s.userId],[s.userId,s.startTime,s.endTime]));
  const terms=job.terms||job.mapTerms||[],term=terms.find(t=>t.date===day);
  if(term)return [projected(term.start,term.end,term.people?.length?term.people:[...new Set([job.assignedTo,...(job.assignedTos||[])].filter(Boolean))],['term'])];
  if(terms.length)return [];
  const inRange=job.dueDate&&day>=job.dueDate&&day<=(job.dueEndDate||job.dueDate);
  if(!inRange&&!job.schedule?.dates?.includes(day))return [];
  return [{...job,dueDate:day,multiDay:!!(job.dueEndDate&&job.dueEndDate>job.dueDate||job.schedule?.dates?.length>1)}];
 });
}
// One row per visible assignee. Shared jobs appear in each assigned row;
// overlapping visits use separate tracks and never cover each other.
export function buildJobTimeline(jobs,people=[],user=null,{includeEmpty=false,fullDay=false,workingDay=false,day=null}={}){
 const source=day?jobVisitsOnDay(jobs,day):jobs;
 const unique=[...new Map(source.map(j=>[j.visitKey||j.id,j])).values()].filter(j=>!user||j.assignedTo===user.id||(j.assignedTos||[]).includes(user.id)),timed=[],untimed=[],names=new Map(people.map(p=>[p.id,p.name]));if(user)names.set(user.id,user.name||user.email);
 for(const job of unique){const work=workInterval(job),planned=planMinute(job.plannedStart),legacyStart=planMinute(job.startTime),legacyEnd=planMinute(job.endTime),legacy=planned===null&&!work&&legacyStart!==null&&legacyEnd!==null&&legacyEnd>legacyStart,start=work?.start??planned??(legacy?legacyStart:null),end=work?.end??(planned!==null?Math.min(1440,planned+30):legacy?legacyEnd:null);if(start===null||end===null||end<=start){untimed.push(job);continue;}timed.push({job,start,end,known:!!work,legacy,missingDuration:planned!==null&&!work});}
 const from=fullDay?0:Math.min(workingDay?7:6,...timed.map(j=>Math.floor(j.start/60)))*60,to=fullDay?1440:Math.max(workingDay?18:20,...timed.map(j=>Math.ceil(j.end/60)))*60,groups=new Map();
 for(const event of timed){const ids=user?[user.id]:[...new Set([event.job.assignedTo,...(event.job.assignedTos||[])].filter(Boolean))];if(!ids.length)ids.push('unknown');for(const id of ids){if(!groups.has(id))groups.set(id,{id,name:names.get(id)||(id==='unknown'?'Bez přiřazeného kolegy':'Původní nebo nedostupný kolega'),events:[],tracks:0});groups.get(id).events.push({...event,overlap:false});}}
 if(includeEmpty)for(const p of user?[user]:people)if(!groups.has(p.id))groups.set(p.id,{id:p.id,name:p.name||p.email,events:[],tracks:0});
 const rows=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'cs')||a.id.localeCompare(b.id));
 for(const row of rows){row.events.sort((a,b)=>a.start-b.start||a.end-b.end||a.job.id.localeCompare(b.job.id));const ends=[],active=[];for(const event of row.events){for(let i=active.length-1;i>=0;i--)if(active[i].end<=event.start)active.splice(i,1);const conflicting=event.known&&!['done','incomplete'].includes(event.job.status)?active.filter(previous=>previous.known&&!['done','incomplete'].includes(previous.job.status)):[];if(conflicting.length){event.overlap=true;for(const previous of conflicting)previous.overlap=true;}active.push(event);let track=ends.findIndex(end=>end<=event.start);if(track===-1)track=ends.length;ends[track]=event.end;event.track=track;event.left=(event.start-from)/(to-from)*100;event.width=(event.end-event.start)/(to-from)*100;}row.tracks=ends.length;}
 return {rows,untimed,from,to,hours:(to-from)/60,timedCount:timed.length,legacyCount:timed.filter(e=>e.legacy).length,missingDurationCount:timed.filter(e=>e.missingDuration).length,overlapCount:new Set(rows.flatMap(r=>r.events.filter(e=>e.overlap).map(e=>e.job.id))).size};
}
