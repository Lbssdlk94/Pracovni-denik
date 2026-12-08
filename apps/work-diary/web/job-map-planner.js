import {absenceMarkup} from './absence-ui.js?v=planning-v24';
import {buildJobTimeline,moveTimelineDay} from './job-timeline-model.js?v=workspace-roles-v1';
import {jobWeekDays} from './job-week-ui.js?v=stock-v083';
import {jobCalendarDates} from './job-list-cache.js?v=completion-v1';
import {jobDayLabel,jobTimeLabel,scheduledJobTitle} from './job-schedule.js?v=workspace-roles-v1';
import {jobMapState,JOB_MAP_STATES} from './job-map-model.js?v=workspace-roles-v1';
export function jobMapPeriod(range,day,to=day){
 if(['day','today'].includes(range))return {from:day,to:day};
 if(range==='week'){const days=jobWeekDays(day);return {from:days[0],to:days.at(-1)};}
 if(range==='month'){const from=day.slice(0,7)+'-01',d=new Date(from+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);return {from,to:d.toISOString().slice(0,10)};}
 if(range==='custom')return {from:day,to};return null;
}
export function moveJobMapPeriod(range,day,offset){if(range==='month'){const d=new Date(day.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+offset);return d.toISOString().slice(0,10);}return moveTimelineDay(day,offset*(['week','all','undated'].includes(range)?7:1));}
export function mapJobOnDay(job,day){
 const term=job.mapTerms?.find(t=>t.date===day);if(!term)return {...job,dueDate:day};
 const minute=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t||'')?Number(t.slice(0,2))*60+Number(t.slice(3)):null,start=minute(term.start),end=minute(term.end),people=term.people?.length?term.people:job.assignedTos;
 return {...job,dueDate:day,assignedTos:people,assignedTo:people?.[0]||job.assignedTo,...(start!==null?{plannedStart:term.start,startTime:term.start,endTime:term.end,estimatedMinutes:end!==null&&end>start?end-start:null}:{})};
}
export function jobMapPlannerMarkup({jobs,people,range,day,to,esc,absences=[]}){
 // Keep an actual dated drop target when the map lists all/undated jobs.
 if(['all','undated'].includes(range))range='week';
 const period=jobMapPeriod(range,day,to),days=[];if(period){for(let d=period.from;d<=period.to&&days.length<=31;d=moveTimelineDay(d,1)){days.push(d);if(d===period.to)break;}}
 const bounded=days.length>0&&days.length<=31,dayJobs=d=>jobs.filter(j=>jobCalendarDates(j).includes(d)).map(j=>mapJobOnDay(j,d)),personNames=new Map(people.map(p=>[p.id,p.name]));
 const rows=new Map(people.map(p=>[p.id,{id:p.id,name:p.name,items:[]}])) ,ids=j=>[...new Set([j.assignedTo,...(j.assignedTos||[])].filter(Boolean))];
 const block=(j,style='',time=true)=>{const s=JOB_MAP_STATES[jobMapState(j)],text=j.customerName||j.customerContact?.name||scheduledJobTitle(j);return `<button type="button" class="map-plan-event" data-map-plan-select="${esc(j.id)}" aria-pressed="false" style="--map-color:${s.color};${style}" title="${esc([text,scheduledJobTitle(j),j.dueDate,jobTimeLabel(j),s.label].filter(Boolean).join(' · '))}"><strong>${esc(text)}</strong>${time?'<small>'+esc(jobTimeLabel(j))+'</small>':''}<span>${esc(scheduledJobTitle(j))}</span></button>`;};
 let board='';
 if(bounded&&days.length===1){const model=buildJobTimeline(dayJobs(days[0]),people,null,{includeEmpty:true}),ticks=[];for(let m=model.from;m<=model.to;m+=120)ticks.push(`<span style="left:${(m-model.from)/(model.to-model.from)*100}%">${String(m/60).padStart(2,'0')}:00</span>`);
 board=`<div class="map-plan-scroll" role="region" tabindex="0" aria-label="Denní časová osa pracovníků"><div class="map-plan-board map-plan-daily"><div class="map-plan-row map-plan-axis"><strong>Pracovník</strong><div>${ticks.join('')}</div></div>${model.rows.map(row=>`<div class="map-plan-row"><strong class="map-plan-person" data-no-i18n>${esc(row.name)}</strong><div class="map-plan-track" ${row.id!=='unknown'?`data-planner-drop data-drop-person="${esc(row.id)}" data-drop-name="${esc(row.name)}" data-drop-date="${days[0]}" data-drop-from="${model.from}" data-drop-to="${model.to}"`:""} style="height:calc(${Math.max(1,row.tracks)} * var(--map-track-step,62px) + 10px)">${absenceMarkup(absences,row.id,days[0],esc,{axis:'x',from:model.from,to:model.to})}${row.events.map(e=>block(e.job,`position:absolute;left:${e.left}%;width:${e.width}%;top:calc(${e.track} * var(--map-track-step,62px) + 5px)`)).join('')}</div></div>`).join('')||'<p>Žádní pracovníci v tomto výběru.</p>'}</div></div>`;
 if(model.untimed.length)board+='<details class="map-plan-untimed" open><summary>Zakázky tohoto dne bez času ('+model.untimed.length+')</summary><div>'+model.untimed.map(j=>block(j)).join('')+'</div></details>';
 }else{
  const occurrences=bounded?days.flatMap(d=>dayJobs(d)):jobs;for(const j of occurrences){const assigned=ids(j);if(!assigned.length)assigned.push('unknown');for(const id of assigned){if(!rows.has(id))rows.set(id,{id,name:personNames.get(id)||(id==='unknown'?'Bez pracovníka':j.assignedName||'Pracovník'),items:[]});rows.get(id).items.push(j);}}
  const sorted=[...rows.values()].sort((a,b)=>a.name.localeCompare(b.name,'cs'));
  board=`<div class="map-plan-scroll" role="region" tabindex="0" aria-label="${range==='month'?'Měsíční':'Týdenní'} časová osa pracovníků"><div class="map-plan-board ${bounded?'map-plan-period':'map-plan-all'}" style="--map-plan-days:${bounded?days.length:1}"><div class="map-plan-row map-plan-axis"><strong>Pracovník</strong><div class="map-plan-columns">${bounded?days.map(d=>`<button type="button" data-map-plan-day="${d}" data-map-weekend="${[0,6].includes(new Date(d+'T12:00:00Z').getUTCDay())}" class="${d===day?'is-anchor':''}" title="${esc(jobDayLabel(d))}">${esc(new Date(d+'T12:00:00Z').toLocaleDateString('cs-CZ',{weekday:days.length<=7?'short':undefined,day:'numeric',month:days.length<=7?'numeric':undefined,timeZone:'UTC'}))}</button>`).join(''):'<strong>Zakázky ve výběru</strong>'}</div></div>${sorted.map(row=>`<div class="map-plan-row"><strong class="map-plan-person" data-no-i18n>${esc(row.name)}</strong><div class="map-plan-columns">${bounded?days.map(d=>'<div class="map-plan-day" '+(row.id!=='unknown'?'data-planner-drop data-drop-person="'+esc(row.id)+'" data-drop-name="'+esc(row.name)+'" data-drop-date="'+d+'" data-drop-from="420" data-drop-to="1080" ':'')+'data-map-weekend="'+[0,6].includes(new Date(d+'T12:00:00Z').getUTCDay())+'">'+absenceMarkup(absences,row.id,d,esc)+row.items.filter(j=>j.dueDate===d).map(j=>block(j,'',days.length<=7)).join('')+'</div>').join(''):'<div class="map-plan-day">'+row.items.map(j=>'<div><small>'+esc(j.dueDate||'Bez termínu')+'</small>'+block(j)+'</div>').join('')+'</div>'}</div></div>`).join('')}</div></div>`;
 }
 const undated=jobs.filter(j=>!jobCalendarDates(j).length);return `<section class="job-map-plan" aria-label="Plán práce nad mapou"><details open><summary>Plán práce${period?' · '+esc(period.from===period.to?jobDayLabel(period.from):period.from.split('-').reverse().join('.')+' – '+period.to.split('-').reverse().join('.')):''}</summary><p class="mini-empty">Pracovníci v řádcích, čas vodorovně. Klepnutím na zakázku vyberete její špendlík; detail otevřete z karty pod mapou.</p>${board}${bounded&&undated.length?'<details class="map-plan-untimed"><summary>Zakázky bez termínu ('+undated.length+')</summary><div>'+undated.map(j=>block(j)).join('')+'</div></details>':''}</details></section>`;
}
