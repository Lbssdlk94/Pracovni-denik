export function completionTrend(job){
 const percent=Number.isInteger(job.completionPercent)?job.completionPercent:null,baseline=Number.isInteger(job.completionBaselinePercent)?job.completionBaselinePercent:null,target=job.completionTargetPoints??20;
 if(percent===null)return {percent,delta:null,target,tone:'neutral',label:''};
 if(percent===100)return {percent,delta:baseline===null?null:percent-baseline,target,tone:'on-track',label:'Odhad 100 %'};
 if(baseline===null)return {percent,delta:null,target,tone:'neutral',label:'První den s odhadem'};
 const delta=percent-baseline;return {percent,delta,target,tone:delta>=target?'on-track':'slow',label:delta<0?'Odhad snížen o '+(-delta)+' p. b.':(delta>=target?'Posun ':'Malý posun · ')+'+'+delta+' p. b.'};
}

export function completionColor(percent){
 if(!Number.isFinite(percent))return '#89958f';const p=Math.max(0,Math.min(100,percent)),from=p<=50?[179,50,50]:[169,78,8],to=p<=50?[169,78,8]:[36,115,67],t=p<=50?p/50:(p-50)/50;return 'rgb('+from.map((v,i)=>Math.round(v+(to[i]-v)*t)).join(' ')+')';
}
export function completionMiniMarkup(job,esc){const percent=Number.isInteger(job.completionPercent)?job.completionPercent:null;return `<div class="job-completion-mini" style="--completion-color:${completionColor(percent)}" aria-label="Dokončení zakázky"><div class="job-completion-mini-track" role="progressbar" aria-label="Dokončení zakázky" aria-valuemin="0" aria-valuemax="100" ${percent===null?'':'aria-valuenow="'+percent+'"'}><span style="width:${percent??0}%"></span></div><small>${percent===null?'Nezadáno':esc(percent)+' %'}</small></div>`;}
