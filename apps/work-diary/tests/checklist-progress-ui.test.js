import test from 'node:test';import assert from 'node:assert/strict';
import {checklistProgressMarkup,checklistMayFinish,mountChecklistProgress} from '../web/checklist-progress-ui.js';
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const progress={requiredCount:3,completedCount:1,percent:33,canComplete:false,canOverride:true,items:[{id:'time',label:'Čas',required:true,done:true,route:'attendance'},{id:'photos',label:'Fotografie',required:true,done:false,route:'photos'},{id:'template:<other>',label:'Checklist <nebezpečný>',required:true,done:false,route:'checklist'}],missing:[{id:'photos',label:'Fotografie',route:'photos'},{id:'template:<other>',label:'Checklist <nebezpečný>',route:'checklist'}],exceptions:[]};
test('Mandatory progress is distinct from estimates, missing evidence navigates, worker cannot waive or configure',()=>{
 const worker=checklistProgressMarkup(progress,esc,{write:true});
 assert.match(worker,/33 %/);assert.match(worker,/nikoli odhad pracovníka/);assert.match(worker,/Chybí povinný krok/);assert.match(worker,/data-checklist-step="1"/);assert.match(worker,/Checklist &lt;nebezpečný&gt;/);
 assert.match(worker,/data-checklist-remind/);assert.doesNotMatch(worker,/data-checklist-exception|data-checklist-configure/);
 const readonly=checklistProgressMarkup(progress,esc);assert.doesNotMatch(readonly,/data-checklist-step|data-checklist-remind/);
 const manager=checklistProgressMarkup(progress,esc,{manage:true,write:true,allowConfigure:true});assert.match(manager,/data-checklist-exception/);assert.match(manager,/data-checklist-configure/);
 assert.equal(checklistMayFinish(progress),false);assert.equal(checklistMayFinish(null),false);assert.equal(checklistMayFinish({...progress,canComplete:true}),true);
});
test('Empty default does not pretend evidence exists, preserves completion if server allows',()=>{
 const empty={requiredCount:0,completedCount:0,percent:100,canComplete:true,items:[],missing:[]};
 const html=checklistProgressMarkup(empty,esc,{write:true});
 assert.match(html,/zatím nejsou nastavené/);assert.doesNotMatch(html,/aria-valuenow|data-checklist-exception/);assert.equal(checklistMayFinish(empty),true);
});
test('Waivers display as exceptions with history restricted to management',()=>{
 const data={...progress,exceptions:[{at:Date.parse('2026-12-08T12:00Z'),stepIds:['photos'],reason:'Soukromý důvod'}],items:progress.items.map(i=>i.id==='photos'?{...i,waived:true}:i)};
 assert.match(checklistProgressMarkup(data,esc,{manage:true}),/Soukromý důvod/);
 const worker=checklistProgressMarkup(data,esc,{write:true});assert.match(worker,/Výjimka správce/);assert.doesNotMatch(worker,/Soukromý důvod/);
});
test('Reminder is requested once only when opening completion flow with missing evidence',async()=>{
 const root={isConnected:true,innerHTML:'',replaceChildren(){this.innerHTML='';},querySelector(){return null;},querySelectorAll(){return [];}};
 const paths=[],session={user:{id:'worker',role:'worker'},permissions:{write:true}};
 const controller=mountChecklistProgress(root,{job:{id:'j'},db:{async request(path){paths.push(path);return progress;}},getSession:()=>session,esc,autoRemind:true});
 await new Promise(resolve=>setImmediate(resolve));await controller.refresh();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(paths.filter(p=>p.endsWith('/remind')).length,1);assert.equal(paths.filter(p=>p.endsWith('/checklist-completion')).length,2);
 const other=[];mountChecklistProgress(root,{job:{id:'j'},db:{async request(path){other.push(path);return progress;}},getSession:()=>session,esc});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(other.filter(p=>p.endsWith('/remind')).length,0);
});
test('Late checklist result is discarded after account change',async()=>{
 const root={isConnected:true,innerHTML:'',replaceChildren(){this.innerHTML='';},querySelector(){return null;},querySelectorAll(){return [];}};
 let session={user:{id:'w',role:'worker'},permissions:{write:true}},resolve;const pending=new Promise(done=>{resolve=done;});
 mountChecklistProgress(root,{job:{id:'j'},db:{request:()=>pending},getSession:()=>session,esc,autoRemind:true});
 session={user:{id:'another',role:'worker'},permissions:{write:true}};resolve(progress);await new Promise(done=>setImmediate(done));assert.equal(root.innerHTML,'');
});

test("Mobile worker labels current/waiting steps without counting them as complete or hiding genuine omissions",()=>{
 const data={...progress,requiredCount:3,completedCount:0,percent:0,items:[{id:"time",label:"Čas",required:true},{id:"report",label:"Výkaz",required:true},{id:"photos",label:"Fotografie",required:true}],missing:undefined};
 const job={id:"job",status:"in_progress",myTime:{active:{jobId:"job",kind:"work"}}};
 let html=checklistProgressMarkup(data,esc,{write:true,workerMobile:true,job,duringCloseout:true});
 assert.match(html,/Čas se právě zaznamenává/);assert.match(html,/Výkaz právě vyplňujete/);assert.match(html,/Chybí povinný krok/);assert.match(html,/data-checklist-step="2"/);assert.doesNotMatch(html,/data-checklist-step="[01]"/);assert.match(html,/Splněno 0 z 3/);assert.equal(checklistMayFinish(data),false);
 html=checklistProgressMarkup(data,esc,{write:true,workerMobile:true,job});assert.match(html,/Výkaz vyplníte při dokončení práce/);
 html=checklistProgressMarkup(data,esc,{write:true,workerMobile:true,job:{...job,myCloseout:{state:"pending"}}});assert.match(html,/Čeká na schválení/);
 html=checklistProgressMarkup(data,esc,{write:true,workerMobile:true,job:{id:"job",status:"planned"}});assert.match(html,/Doplní se při práci/);
 html=checklistProgressMarkup(data,esc,{write:true,manage:true,job});assert.doesNotMatch(html,/Čas se právě zaznamenává/);assert.match(html,/data-checklist-step="0"/);
});
