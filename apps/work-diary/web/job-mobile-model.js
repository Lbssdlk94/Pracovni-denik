// Presentation only: the saved address and navigation destination remain untouched.
export function shortJobAddress(value){
 const seen=new Set();return String(value||'').split(',').map(s=>s.replace(/(?:^|\s)\d{3}\s?\d{2}(?=\s|$)/g,'').trim()).filter(s=>{const key=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');if(!key||['ceska republika','cesko','czech republic','czechia'].includes(key)||seen.has(key))return false;seen.add(key);return true;}).join(', ');
}
export function moveJobDay(day,amount){return new Date(Date.parse(day+'T12:00:00Z')+amount*86400000).toISOString().slice(0,10);}

export function technicianWeekMarkup(day,counts,esc){
 const offset=(new Date(day+'T12:00:00Z').getUTCDay()+6)%7,first=moveJobDay(day,-offset),index=new Map(counts.map(d=>[d.date,d.count]));
 return '<nav class="technician-week" aria-label="Týden návštěv">'+['Po','Út','St','Čt','Pá','So','Ne'].map((label,i)=>{const date=moveJobDay(first,i);return '<button type="button" data-jobs-quick-day="'+esc(date)+'" aria-pressed="'+(date===day)+'" aria-label="'+esc(date)+'"><small>'+label+'</small><strong>'+Number(date.slice(-2))+'</strong>'+(index.get(date)?'<span aria-label="'+index.get(date)+' návštěv">•</span>':'<span aria-hidden="true"> </span>')+'</button>';}).join('')+'</nav>';
}
