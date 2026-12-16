import test from 'node:test';
import assert from 'node:assert/strict';
import {attendanceLocation,setQuietLocation} from '../web/attendance-location.js';

const session={user:{id:'worker'},workspace:'A',features:{}};
function setup(t,state){
 const data=new Map(),calls=[];
 const geo={getCurrentPosition(ok,fail,options){
  calls.push(options);
  ok({coords:{latitude:49,longitude:14+calls.length,accuracy:10}});
 }};
 for(const [name,value] of Object.entries({
  localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
  navigator:{permissions:{query:async()=>({state})},geolocation:geo}
 })){
  const old=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name];});
 }
 return {data,calls,geo};
}

test('quiet mode survives reload, is scoped and never saves coordinates',async t=>{
 const {data,calls}=setup(t,'prompt');
 assert.equal(setQuietLocation(session,true),true);
 const fresh=await import('../web/attendance-location.js?reload');
 assert.deepEqual(await fresh.attendanceLocation(session),{gpsStatus:'unavailable'});
 delete navigator.permissions;
 assert.equal((await fresh.attendanceLocation(session)).gpsStatus,'unavailable');
 navigator.permissions={query:async()=>{throw Error();}};
 assert.equal((await fresh.attendanceLocation(session)).gpsStatus,'unavailable');
 assert.equal(calls.length,0);
 for(const other of [{...session,workspace:'B'},{...session,user:{id:'other'}}])
  assert.equal((await fresh.attendanceLocation(other)).gpsStatus,'captured');
 setQuietLocation(session,false);
 assert.equal((await fresh.attendanceLocation(session)).gpsStatus,'captured');
 assert.deepEqual([...data.values()],['0']);
});

test('one simultaneous request, new position for departure even in quiet mode',async t=>{
 const {calls}=setup(t,'granted');
 setQuietLocation(session,true);
 const [first,second]=await Promise.all([attendanceLocation(session),attendanceLocation(session)]);
 assert.deepEqual(first,second);
 assert.equal(calls.length,1);
 assert.equal(calls[0].maximumAge,0);
 assert.notDeepEqual((await attendanceLocation(session)).position,first.position);
});

test('denied or disabled never invokes geolocation',async t=>{
 const {calls}=setup(t,'denied');
 assert.deepEqual(await attendanceLocation(session),{gpsStatus:'denied'});
 assert.deepEqual(await attendanceLocation({...session,features:{location:false}}),{gpsStatus:'disabled'});
 assert.equal(calls.length,0);
});

test('failures do not block later punches',async t=>{
 const {geo}=setup(t,'granted');
 for(const [code,status] of [[1,'denied'],[2,'unavailable'],[3,'timeout']]){
  geo.getCurrentPosition=(_,fail)=>fail({code});
  assert.deepEqual(await attendanceLocation(session),{gpsStatus:status});
 }
 geo.getCurrentPosition=()=>{throw Error();};
 assert.deepEqual(await attendanceLocation(session),{gpsStatus:'unavailable'});
});
