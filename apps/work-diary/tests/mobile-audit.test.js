import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {jobProgressAction} from '../web/job-travel.js';

// Exercise the real render and click handlers with a minimal browser surface.
function ui(file,entry,context){
 const source=readFileSync(new URL('../web/'+file,import.meta.url),'utf8')
  .replace(/^import .*$/gm,'').replace(/^export function /gm,'function ');
 return runInNewContext(source+'\n'+entry,context);
}
const dashboard=ui('overview-dashboard.js','dashboardMarkup',{jobProgressAction,navigationIcon:()=>'',icon:()=>''});
function actions(status,kind,jobId='mine'){
 const job={id:'mine',status,serviceApproval:'confirmed',title:'Test'};
 const active=kind?{kind,jobId}:null;
 const data={todayJobs:[job],currentJob:active&&jobId===job.id?job:null,myState:{active}};
 return dashboard({data,enabled:()=>true,canWrite:true,esc:String,segment:'primary'});
}
test('Dnes distinguishes travel, work, pause and a colleague’s interval',()=>{
 assert.doesNotMatch(actions('planned'),/quick="(start|finish)"/);
 assert.doesNotMatch(actions('in_progress','work','another'),/quick="finish"/);
 for(const status of ['on_way','in_progress']){
  const travel=actions(status,'travel');
  assert.match(travel,/quick="start"/);
  assert.doesNotMatch(travel,/quick="finish"|Právě pracuji/);
  for(const kind of ['work','break']){
   const working=actions(status,kind);
   assert.match(working,/quick="finish"/);
   assert.doesNotMatch(working,/quick="start"/);
  }
 }
});
test('Home punches skip payroll, expose progress and notify overview after saving',async()=>{
 const paths=[],events=[],button={dataset:{homePunch:'arrival'}};
 const slot={querySelectorAll:()=>[button]};
 const window=new EventTarget();
 window.addEventListener('attendance-punched',()=>events.push('saved'));
 const document={querySelector:key=>key==='#overview-attendance-slot'?slot:null};
 const create=ui('attendance-ui.js','createAttendanceUI',{document,window,Event,performance,navigator:{onLine:true},crypto:{randomUUID:()=> 'id'},setInterval:()=>{},attendanceLocal:()=> '2026-12-01',getLocale:()=> 'cs-CZ'});
 let activeShift=null;
 const db={request:async(path,options)=>{
  paths.push(path);
  if(options?.method==='POST'){
   assert.match(slot.innerHTML,/Ukládám docházku/);
   activeShift=JSON.parse(options.body).kind==='arrival'?{id:'one',startAt:10,version:1}:null;
   return {};
  }
  return {activeShift};
 }};
 const attendance=create({db,esc:String,toast:()=>{},getSession:()=>({user:{role:'worker',id:'me'},features:{location:false}})});
 await attendance.mountOverview();
 assert.equal(paths.length,1);
 assert.match(paths[0],/^\/api\/attendance\?/);
 assert.doesNotMatch(paths[0],/detail=1/);
 const arrival=button.onclick();
 assert.equal(events.length,0);
 await arrival;
 assert.match(slot.innerHTML,/● V práci/);
 button.dataset.homePunch='departure';
 await button.onclick();
 assert.match(slot.innerHTML,/Mimo práci/);
 assert.equal(events.length,2);
 assert.equal(paths.length,5);
});
test('A punch refreshes the overview even during a prior read and ignores its stale reply',async()=>{
 const listeners={},uiNode={querySelector:()=>null,querySelectorAll:()=>[],replaceChildren:()=>{}};
 const window={addEventListener:(key,handler)=>{listeners[key]=handler;}};
 const document={querySelector:key=>key==='#overview'?uiNode:null,addEventListener:()=>{},createElement:()=>({firstElementChild:{childNodes:[]}})};
 const blank=()=>'';
 const create=ui('overview-ui.js','createOverviewUI',{document,window,navigator:{onLine:true},URLSearchParams,
  createFieldShiftUI:()=>({clear:()=>{},mount:()=>{}}),dashboardScope:()=> 'me',pragueToday:()=> '2026-12-01',compareWorkJobs:()=>0,
  navigationIcon:blank,icon:blank,workspaceFilterMarkup:blank,jobDayLabel:blank,
  dashboardMarkup:({data})=>data?.attendance?.label||''});
 const pending=[];
 const db={request:path=>new Promise(resolve=>pending.push({path,resolve}))};
 const overview=create({db,getSession:()=>({user:{id:'me',role:'worker'}}),esc:String,enabled:k=>k==='attendance'});
 const initial=overview.refresh();
 const punched=listeners['attendance-punched']();
 assert.equal(pending.length,2);
 assert.match(pending[1].path,/^\/api\/overview\?/);
 pending[1].resolve({mode:'personal',attendance:{label:'NEW_SHIFT'}});
 await punched;
 pending[0].resolve({mode:'personal',attendance:{label:'OLD_SHIFT'}});
 await initial;
 assert.match(overview.markup(),/NEW_SHIFT/);
 assert.doesNotMatch(overview.markup(),/OLD_SHIFT/);
});
test('Moje směna ignores a late pre-arrival background response',async()=>{
 const button={dataset:{shiftAction:'start'}},pending=[];
 const root={querySelector:()=>null,querySelectorAll:()=>[button]};
 const doc={querySelector:()=>root,visibilityState:'visible',addEventListener(){}};
 const create=ui('field-shift-ui.js','createFieldShiftUI',{document:doc,window:{addEventListener(){}},
  navigator:{onLine:true},crypto:{randomUUID:()=> 'synthetic'}});
 const view=create({scope:()=> 'worker',esc:String,toast:assert.fail,
  getSession:()=>({permissions:{write:true},user:{role:'worker'},features:{location:false}}),
  db:{request:path=>new Promise(resolve=>pending.push({path,resolve}))}});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 view.mount();
 const previous={jobs:[],shift:null,remaining:0};
 pending.shift().resolve(previous);await tick();
 view.mount();
 const late=pending.shift();
 const action=button.onclick();await tick();
 assert.match(root.innerHTML,/data-shift-saving/);
 assert.equal(pending[0].path,'/api/attendance/punch');
 pending.shift().resolve({});await tick();
 assert.equal(pending[0].path,'/api/field-crews');
 pending.shift().resolve({...previous,shift:{startAt:Date.now()}});await action;
 late.resolve(previous);await tick();
 assert.match(root.innerHTML,/V práci od/);
 assert.doesNotMatch(root.innerHTML,/data-shift-saving/);
});
