import test from 'node:test';
import assert from 'node:assert/strict';
import {createInquiriesUI} from '../web/inquiries-ui.js';

const row={id:'fixture-lead',number:'TEST-1',firstName:'Fixture',lastName:'Lead',categoryLabel:'Garden',serviceLabel:'Servis',source:'Ruční',statusLabel:'Nová',createdAt:Date.now()};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const documentStub={querySelector(){return null;},querySelectorAll(){return [];}};
const esc=v=>String(v??'');
const session={permissions:{manage:true},user:{id:'owner',role:'owner'}};

test('Available inquiry list renders before slow optional stats, and survives optional errors',async()=>{
 const original=globalThis.document;globalThis.document=documentStub;
 try{
  let statsResolve,statReject;const stats=new Promise((resolve,reject)=>{statsResolve=resolve;statReject=reject;});
  const ui=createInquiriesUI({db:{request:async p=>{
   if(p.startsWith('/api/inquiries?'))return {inquiries:[row]};
   if(p.endsWith('/summary'))throw Error('summary offline');
   if(p.endsWith('/reminders'))throw Error('reminders offline');
   return stats;
  }},esc,getSession:()=>session,toast(){},showModal(){},modal:{querySelector(){return null;}}});
  const pending=ui.refresh();await tick();
  assert.match(ui.markup(),/Fixture Lead/);assert.doesNotMatch(ui.markup(),/Načítám poptávky/);
  statReject(Error('stats offline'));await pending;
  assert.match(ui.markup(),/Fixture Lead/);assert.match(ui.markup(),/Doplňující údaje poptávek se nepodařilo načíst/);
 }finally{globalThis.document=original;}
});
test('Switching company while refreshing ignores previous scope results',async()=>{
 const original=globalThis.document;globalThis.document=documentStub;
 try{
  let state={...session,workspace:{selectedDiscipline:'garden'}},resolveOld;
  const old=new Promise(resolve=>{resolveOld=resolve;});let listCalls=0;
  const ui=createInquiriesUI({db:{request:async p=>{
   if(p.startsWith('/api/inquiries?'))return ++listCalls===1?old:{inquiries:[]};
   if(p.endsWith('/summary'))return {members:[]};
   if(p.endsWith('/reminders'))return {settings:{}};
   return {stats:{},sources:[]};
  }},esc,getSession:()=>state,toast(){},showModal(){},modal:{querySelector(){return null;}}});
  const pending=ui.refresh();await tick();
  state={...state,workspace:{selectedDiscipline:'irrigation'}};await ui.refresh();
  resolveOld({inquiries:[row]});await pending;
  assert.doesNotMatch(ui.markup(),/Fixture Lead/);
 }finally{globalThis.document=original;}
});
