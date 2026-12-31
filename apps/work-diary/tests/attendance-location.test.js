import test from 'node:test';
import assert from 'node:assert/strict';
import {attendanceLocation} from '../web/attendance-location.js';
import {createAttendanceUI} from '../web/attendance-ui.js';
import {deviceLocationEvidence} from '../web/device-permissions-ui.js';
import {attendanceBeforeTravel} from '../web/attendance-travel.js';

const session={user:{id:'worker',role:'worker'},workspace:'A',features:{},permissions:{}};
function install(t,key,value){
 const old=Object.getOwnPropertyDescriptor(globalThis,key);
 Object.defineProperty(globalThis,key,{value,configurable:true});
 t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
}
function setup(t){
 const calls=[],events=[],win=new EventTarget();
 win.addEventListener('attendance-location-state',e=>events.push(e.detail));
 install(t,'window',win);
 const geo={getCurrentPosition(ok,fail,options){
  calls.push(options);
  ok({coords:{latitude:49,longitude:14+calls.length,accuracy:10}});
 }};
 install(t,'navigator',{onLine:true,permissions:{query:async()=>({state:'prompt'})},geolocation:geo});
 return {calls,events,geo};
}

test('simultaneous reads coalesce and a fresh fix is required even after reload',async t=>{
 const {calls,events}=setup(t);
 const [a,b]=await Promise.all([attendanceLocation(session),attendanceLocation(session)]);
 assert.deepEqual(a,b);
 assert.equal(calls.length,1);
 assert.equal(calls[0].maximumAge,0);
 assert.equal(events[0].state,'position-success');
 assert.equal(JSON.stringify(events).includes('latitude'),false);
 const evidence=deviceLocationEvidence('granted',deviceLocationEvidence(events[0].state).evidence);
 assert.equal(deviceLocationEvidence('prompt',evidence.evidence).geo,'granted');
 assert.equal(deviceLocationEvidence('denied',evidence.evidence).geo,'denied');
 delete navigator.permissions;
 const fresh=await import('../web/attendance-location.js?reload');
 assert.notDeepEqual((await fresh.attendanceLocation(session)).position,a.position);
});

test('missing, disabled, malformed and failed fixes cannot produce a punch',async t=>{
 const {geo,calls,events}=setup(t);
 await assert.rejects(attendanceLocation({...session,features:{location:false}}));
 assert.equal(calls.length,0);
 for(const code of [1,2,3]){
  geo.getCurrentPosition=(_,fail)=>fail({code});
  await assert.rejects(attendanceLocation(session),/nebyla zapsána/);
 }
 assert.equal(events.at(-1).state,'denied');
 geo.getCurrentPosition=ok=>ok({coords:{latitude:NaN,longitude:15,accuracy:6}});
 await assert.rejects(attendanceLocation(session));
 delete navigator.geolocation;
 await assert.rejects(attendanceLocation(session));
});

test('home buttons block missing GPS, retry, and submit separate arrival and departure fixes',async t=>{
 const {geo,calls}=setup(t),fix=geo.getCurrentPosition;
 const buttons=['arrival','departure'].map(homePunch=>({dataset:{homePunch}}));
 const root={querySelectorAll:()=>buttons};
 install(t,'document',{querySelector:id=>id==='#overview-attendance-slot'?root:null});
 const posts=[];
 const db={async request(path,options){
  if(options?.method==='POST')posts.push(JSON.parse(options.body));
  return {activeShift:posts.length===1?{id:'one',startAt:Date.now(),version:1}:null};
 }};
 install(t,'setInterval',()=>0);
 const ui=createAttendanceUI({getSession:()=>session,db,esc:s=>s,toast:()=>{}});
 await ui.mountOverview();
 assert.equal(calls.length,0);
 for(const button of buttons){
  const before=posts.length;
  geo.getCurrentPosition=(_,fail)=>fail({code:1});
  await button.onclick();
  assert.equal(posts.length,before);
  assert.match(root.innerHTML,/Povolte přístup/);
  geo.getCurrentPosition=fix;
  await Promise.all([button.onclick(),button.onclick()]);
  assert.equal(posts.length,before+1);
 }
 assert.deepEqual(posts.map(p=>[p.kind,p.gpsStatus,p.position.longitude]),[['arrival','captured',15],['departure','captured',16]]);
});

test('travel cannot start before a successful fix',async t=>{
 const {geo}=setup(t),fix=geo.getCurrentPosition,button={},status={},form={isConnected:true,querySelector:s=>s==='button'?button:status};
 let continued=false,post;
 await attendanceBeforeTravel({getSession:()=>session,showModal(){},modal:{querySelector:()=>form},
  db:{request:async(_,opts)=>{if(opts)post=JSON.parse(opts.body);return {};}},
  onContinue(){continued=true;}});
 geo.getCurrentPosition=(_,fail)=>fail({code:3});
 const submit=()=>form.onsubmit({preventDefault(){}});
 await submit();
 assert.equal(continued,false);
 assert.equal(post,undefined);
 geo.getCurrentPosition=fix;
 await submit();
 assert.equal(continued,true);
 assert.equal(post.position.latitude,49);
});

test('field shift also refuses a missing fix and records both locations',async t=>{
 const {createFieldShiftUI}=await import('../web/field-shift-ui.js');
 const {geo,calls}=setup(t),fix=geo.getCurrentPosition;
 const buttons=['start','end'].map(shiftAction=>({dataset:{shiftAction}}));
 const root={querySelectorAll:()=>buttons,querySelector:()=>null};
 install(t,'document',{visibilityState:'visible',querySelector:()=>root,addEventListener(){}});
 const posts=[];
 const db={async request(path,options){
  if(options?.method==='POST')posts.push(JSON.parse(options.body));
  return {jobs:[],shift:posts.length===1?{id:'one',startAt:Date.now(),version:1}:null};
 }};
 const ui=createFieldShiftUI({getSession:()=>({...session,permissions:{write:true}}),scope:()=>session.user.id,db,esc:s=>s,toast(){}});
 ui.mount();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,0);
 for(const button of buttons){
  const before=posts.length;
  geo.getCurrentPosition=(_,fail)=>fail({code:2});
  await button.onclick();
  assert.equal(posts.length,before);
  assert.match(root.innerHTML,/nebyla zapsána/);
  geo.getCurrentPosition=fix;
  await button.onclick();
  assert.equal(posts.length,before+1);
 }
 assert.deepEqual(posts.map(p=>[p.kind,p.gpsStatus,p.position.longitude]),[['arrival','captured',15],['departure','captured',16]]);
});
