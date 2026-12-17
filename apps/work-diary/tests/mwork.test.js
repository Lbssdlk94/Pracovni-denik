import {test} from 'node:test';
import assert from 'node:assert/strict';
import {warrantyEnd,linkPeople,handleMwork} from '../worker/mwork.js';
import {warrantyState} from '../web/mwork-ui.js';
test('warranty starts on signature, includes last day, excludes cancellations',()=>{
 const w={kind:'different',doc:'2026-08-07',sig:'2026-08-21'};
 w.signedEnd=warrantyEnd(w);
 assert.equal(w.signedEnd,'2028-08-21');
 assert.equal(warrantyState(w,'2028-08-21'),'active');
 assert.equal(warrantyState(w,'2028-08-22'),'expired');
 assert.equal(warrantyEnd({...w,kind:'cancel'}),null);
 assert.equal(warrantyEnd({...w,sig:null}),null);
 assert.equal(warrantyEnd({...w,sig:'2024-02-29'}),'2026-02-28');
});
test('source identity, no ambiguous fallback',()=>{
 const person={id:'a',name:'Test',contacts:[],addresses:[]};
 const row={id:'b',name:'Test',phones:'[]',addresses:'[]'};
 assert.deepEqual(linkPeople([person],[row]),[null]);
 assert.deepEqual(linkPeople([person],[{...row,source_ref:'mwork:a'}]),['b']);
 assert.deepEqual(linkPeople([person,person],[{...row,source_ref:'mwork:a'}]),[null,null]);
});
test('only actual owner, even for direct downloads',async()=>{
 for(const role of ['reader','worker','admin','administrator','owner'])for(const path of ['/api/mwork','/api/mwork/files/abcdefghijklmnop']){
 const req=new Request('https://example.org'+path,{headers:role==='owner'?{'x-work-diary-preview-role':'worker'}:{}});
 await assert.rejects(handleMwork(req,{},{role},{features:{customers:true,jobs:true},fail:code=>{throw Error(String(code))}}),/403/);
 }
});
