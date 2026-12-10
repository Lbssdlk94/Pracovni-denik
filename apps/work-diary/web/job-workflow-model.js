export const PROTOCOL_LABELS={ready:'Protokol hotový',draft:'Protokol rozpracovaný',missing:'Protokol chybí'};
export const INCOMPLETE_REASONS=['Chyběl materiál','Zákazník nebyl přítomen','Závadu nelze opravit při této návštěvě','Nutná další návštěva','Nepříznivé podmínky'];
export const jobWorkRank=status=>status==='in_progress'?0:status==='incomplete'?2:status==='done'?3:1;
export function compareWorkJobs(a,b){return jobWorkRank(a.status)-jobWorkRank(b.status)||(a.dueDate||'9999-99-99').localeCompare(b.dueDate||'9999-99-99')||(a.plannedStart||a.startTime||'24:00').localeCompare(b.plannedStart||b.startTime||'24:00')||a.id.localeCompare(b.id);}
export function hasProtocolContent(report){return !!report&&(['work','material','defects','notes','recommendations'].some(k=>String(report[k]||'').trim())||(report.photoIds||[]).length>0||(report.materialItems||[]).length>0);}
export const protocolStatus=report=>!hasProtocolContent(report)?'missing':report.documentState==='ready'?'ready':'draft';
export const protocolBadge=(job,esc)=>job.status==='done'?`<span class="protocol-badge protocol-${esc(job.protocolStatus||'missing')}" data-protocol-state="${esc(job.protocolStatus||'missing')}" title="${esc(PROTOCOL_LABELS[job.protocolStatus]||PROTOCOL_LABELS.missing)}"><span class="protocol-symbol" aria-hidden="true">${job.protocolStatus==='ready'?'✓':job.protocolStatus==='draft'?'…':'!'}</span><span class="protocol-text">${esc(PROTOCOL_LABELS[job.protocolStatus]||PROTOCOL_LABELS.missing)}</span></span>`:'';


// Keep only the current worker's acknowledged day out of the active plan.
// A different worker's pending report, a later visit or reopened work is still actionable.
export function partitionWorkerJobs(jobs,{day='',today,team=false}={}){
 const active=[],review=[],done=[],incomplete=[];
 for(const job of [...jobs].sort(compareWorkJobs)){
  if(job.status==='done'){done.push(job);continue;}
  if(job.status==='incomplete'){incomplete.push(job);continue;}
  const own=job.myCloseout,ownActive=job.myTime?.active?.jobId===job.id;
  const reviewDate=day||today;
  const ownWaiting=['pending','approved'].includes(own?.state);
  const futureVisit=!day&&[job.dueDate,job.dueEndDate,...(job.visits||[]).map(v=>v.date),...(job.dailySchedule||[]).map(v=>v.date),...(job.terms||[]).map(v=>v.date)].some(date=>date>reviewDate);
  const finishedWaiting=ownWaiting&&job.completionPercent===100&&(!job.dueDate||job.dueDate<=reviewDate)&&own.date<=reviewDate;
  // A previous day's unreviewed report must not hide a later scheduled visit.
  // Old cached rows lack dates: keep the visit actionable until refreshed.
  const teamWaiting=team&&job.closeoutPending>0&&!futureVisit&&(!day||(job.closeoutPendingDays||[]).includes(reviewDate));
  if(!ownActive&&(teamWaiting||job.serviceApproval==='pending'||ownWaiting&&!futureVisit&&(own.date===reviewDate||!day&&finishedWaiting)))review.push(job);
  else active.push(job);
 }
 return {active,incomplete,review,done};
}
