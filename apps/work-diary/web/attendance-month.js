import {attendanceDayBounds,attendanceMonthBounds,attendanceLocal,attendanceInstant,attendanceDuration,attendanceHours} from './attendance-model.js?v=workspace-roles-v1';
import {absencesOnDay} from './absence-ui.js?v=absence-types-v1';

// Breaks remain a distinct activity inside the real recorded attendance; overlapping
// intervals are merged and clipped to their own shifts and local calendar day.
function unionMinutes(ranges){
 const merged=[];
 for(const [a,b] of ranges.filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0])){
  const last=merged.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else merged.push([a,b]);
 }
 return merged.reduce((n,[a,b])=>n+b-a,0);
}
export function attendanceBreaksForDay(intervals,shifts,day,{approvedOnly=false}={}){
 const b=attendanceDayBounds(attendanceInstant(day+'T12:00')),byShift=new Map(shifts.map(s=>[s.id,s]));
 return unionMinutes(intervals.filter(i=>i.kind==='break'&&i.endAt!=null).flatMap(i=>{
  const shift=byShift.get(i.shiftId);if(!shift||shift.endAt==null||approvedOnly&&shift.reviewState&&shift.reviewState!=='approved')return [];
  return [[Math.max(i.startAt,shift.startAt,b.start),Math.min(i.endAt,shift.endAt,b.end)]];
 }));
}
export function attendanceMonthModel(data,month){
 const bounds=attendanceMonthBounds(month),days=[];
 for(let date=month+'-01';date.startsWith(month);date=new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10)){
  days.push(date);if(days.length===31)break;
 }
 const shifts=data?.shifts||[],people=data?.employees||[],intervals=data?.detail?.intervals||[];
 const monthBreaks=data?.detail?.intervals!=null;
 return {days,people:people.filter(p=>!data.selectedUser||data.selectedUser==='all'||p.id===data.selectedUser).map(p=>{
  const personShifts=shifts.filter(s=>s.userId===p.id),personIntervals=intervals.filter(i=>i.userId===p.id);
  const cells=days.map(day=>{
   const b=attendanceDayBounds(attendanceInstant(day+'T12:00'));
   const items=personShifts.filter(s=>s.startAt<b.end&&(s.endAt??s.suspendedAt??data.serverNow)>b.start);
   const requests=(data.pendingCorrections||[]).filter(c=>c.userId===p.id&&((c.startAt>=b.start&&c.startAt<b.end)||items.some(s=>s.id===c.shiftId)));
   const duration=items.reduce((n,s)=>n+(s.endAt!=null&&(!s.reviewState||s.reviewState==='approved')?Math.max(0,Math.min(s.endAt,b.end)-Math.max(s.startAt,b.start)):0),0);
   const breakMs=monthBreaks?attendanceBreaksForDay(personIntervals,items,day):null,approvedBreakMs=monthBreaks?attendanceBreaksForDay(personIntervals,items,day,{approvedOnly:true}):null;
   const issues=(data.checks?.issues||[]).filter(i=>i.userId===p.id&&(i.day||i.date)===day);
   return {day,items,requests,absences:absencesOnDay(data.absences,p.id,day),missing:items.some(s=>s.suspendedAt&&s.endAt==null),pending:requests.length>0||items.some(s=>s.reviewState==='pending'),active:items.some(s=>s.endAt==null&&!s.suspendedAt),duration,breakMs,approvedBreakMs,netMs:approvedBreakMs==null?null:Math.max(0,duration-approvedBreakMs),issues};
  });
  return {...p,total:personShifts.reduce((n,s)=>n+attendanceDuration(s,month),0),breakMs:monthBreaks?cells.reduce((n,c)=>n+c.breakMs,0):null,netTotal:monthBreaks?cells.reduce((n,c)=>n+c.netMs,0):null,cells};
 })};
}
export function attendanceMonthMarkup(data,month,esc){
 if(!data)return '<p>Načítám měsíční přehled…</p>';
 const model=attendanceMonthModel(data,month),clock=t=>attendanceLocal(t).slice(11),weekend=d=>[0,6].includes(new Date(d+'T12:00Z').getUTCDay());
 return `<div class="attendance-matrix-scroll" role="region" aria-label="Měsíční docházka týmu" tabindex="0">
  <table class="attendance-matrix"><thead><tr><th scope="col">Pracovník</th>${model.days.map(d=>`<th scope="col" class="${weekend(d)?'is-weekend':''}">${Number(d.slice(8))}.<small>${new Date(d+'T12:00Z').toLocaleDateString('cs-CZ',{weekday:'short',timeZone:'UTC'})}</small></th>`).join('')}<th scope="col">Schváleno</th></tr></thead>
  <tbody>${model.people.map(p=>`<tr><th scope="row" data-no-i18n>${esc(p.name)}</th>${p.cells.map(c=>`<td class="${weekend(c.day)?'is-weekend ':''}${c.missing?'is-missing':c.pending||c.issues.length?'is-pending':''}">
   <button type="button" data-attendance-cell="${esc(p.id)}|${c.day}" aria-label="${esc(p.name+' · '+c.day+(c.missing?' · chybí odchod':c.pending?' · ke kontrole':''))}">
   ${c.items.map(s=>`<span>${attendanceLocal(s.startAt).slice(0,10)<c.day?'00:00':clock(s.startAt)}–${s.endAt==null?'?':attendanceLocal(s.endAt).slice(0,10)>c.day?'24:00':clock(s.endAt)}</span>`).join('')}
   ${c.duration?'<strong>'+attendanceHours(c.netMs??c.duration)+'</strong>':''}${c.breakMs?'<small>Přestávka '+attendanceHours(c.breakMs)+'</small>':''}
   ${c.missing?'<small>Chybí odchod</small>':c.active?'<small>V práci</small>':c.pending?'<small>Ke kontrole</small>':''}
   ${c.issues.length?'<small>Kontrola: '+c.issues.length+'</small>':''}
   ${c.absences.map(a=>`<small class="matrix-leave ${a.status==='pending'?'is-pending':''}">${esc(a.label||'Volno')}${a.status==='pending'?' ?':''}</small>`).join('')}
   ${!c.items.length&&!c.absences.length&&!c.requests.length&&!c.issues.length?'—':''}</button></td>`).join('')}
   <td class="attendance-matrix-total"><strong>${attendanceHours(p.netTotal??p.total)}</strong>${p.breakMs?'<small>Přestávky '+attendanceHours(p.breakMs)+'</small>':''}</td></tr>`).join('')}</tbody></table></div>
  <p class="mini-empty">Kliknutím na den otevřete příchody, odchody a opravy. Oranžová = ke kontrole, červená = chybí odchod. Součet obsahuje pouze schválené ukončené směny.</p>
  ${data.detail?.intervals?'<p class="mini-empty">Výkaz práce v tabulce odečítá evidované ukončené přestávky. Příchody a odchody zůstávají beze změny.</p>':''}`;
}
