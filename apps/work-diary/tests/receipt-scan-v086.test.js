import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,people,request} from './fixtures.mjs';
import {api} from '../worker/api.js';
import {receiptCorners,receiptOutputDimensions,rectifyReceiptRGBA,validateReceiptCorners} from '../web/receipt-image-model.js';
import {receiptMetadataMarkup} from '../web/receipt-image-ui.js';

const ctx={waitUntil:p=>p.catch(()=>{})};
async function setup(){
 const e=environment(),call=(path,who=people.owner,method='GET',value)=>api(request(path,who,method,value),e,ctx);
 const good=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 await good(await call('/api/me'));
 for(const role of ['worker','reader','admin']){await good(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role:role==='admin'?'administrator':role}));await good(await call('/api/me',people[role]));}
 return {e,call,good};
}
const input=id=>({id,operationId:'new-'+id,kind:'purchase',discipline:'irrigation',title:'Ukázkový nákup',category:'material',quantity:1,unit:'ks'});
const purchaseAction=(call,record,who,action,extra={})=>call('/api/team-office/'+record.id+'/action',who,'POST',{action,version:record.version,operationId:crypto.randomUUID(),...extra});
test('Receipt details and missing paper report preserve existing purchase/expense accounting and visibility',async()=>{
 const {e,call,good}=await setup();try{
  assert.equal((await call('/api/team-office',people.worker,'POST',{...input('invalid'),paymentMethod:'bad'})).status,400);
  let a=(await good(await call('/api/team-office',people.worker,'POST',input('a')))).record;
  let b=(await good(await call('/api/team-office',people.admin,'POST',input('b')))).record;
  const c=(await good(await call('/api/team-office',people.worker,'POST',input('c')))).record;
  await good(await call('/api/jobs/receipt-job',people.owner,'PUT',{version:0,title:'Přiřazená ukázka',status:'planned',assignedTo:people.worker.id,assignedTos:[people.worker.id]}));
  await good(await call('/api/jobs/unassigned-receipt-job',people.owner,'PUT',{version:0,title:'Nepřiřazená zakázka',status:'planned',assignedTo:people.admin.id}));
  a=(await good(await purchaseAction(call,a,people.owner,'approve'))).record;
  b=(await good(await purchaseAction(call,b,people.owner,'approve'))).record;
  assert.equal((await purchaseAction(call,a,people.worker,'submit_expense',{actualMinor:1250,date:'2026-12-03',jobId:'unassigned-receipt-job'})).status,403);
  a=(await good(await purchaseAction(call,a,people.worker,'submit_expense',{actualMinor:1250,date:'2026-12-03',supplier:'Fiktivní dodavatel',jobId:'receipt-job',paymentMethod:'card',paperReceiptStatus:'pending'}))).record;
  assert.equal(a.data.actualMinor,1250);assert.equal(a.jobId,'receipt-job');assert.equal(a.data.paymentMethod,'card');assert.equal(a.data.paperReceiptStatus,'pending');
  b=(await good(await purchaseAction(call,b,people.owner,'buy',{actualMinor:2000,date:'2026-12-04'}))).record;
  a=(await good(await purchaseAction(call,a,people.owner,'buy'))).record;
  const report='/api/team-office/missing-receipts?month=2026-12';
  let r=await good(await call(report));assert.equal(r.pendingCount,1);assert.equal(r.unknownCount,1);assert.deepEqual(r.records.map(x=>x.id).sort(),['a','b']);
  r=await good(await call(report,people.worker));assert.deepEqual(r.records.map(x=>x.id),['a']);
  assert.equal((await call(report,people.reader)).status,403);
  assert.equal((await call('/api/team-office/missing-receipts?month=2026-13')).status,400);
  const ledger=e.sqlite.prepare("SELECT job_id,data FROM office_records WHERE kind='money' AND id='expense-a'").get();assert.equal(ledger.job_id,'receipt-job');assert.equal(JSON.parse(ledger.data).amountMinor,1250);
  assert.equal((await purchaseAction(call,b,people.worker,'receipt_details',{paperReceiptStatus:'handed_over'})).status,404);
  assert.equal((await purchaseAction(call,a,people.worker,'receipt_details',{paperReceiptStatus:'unsupported'})).status,400);
  const payload={action:'receipt_details',version:a.version,operationId:'paper-delivered',paperReceiptStatus:'handed_over'};
  a=(await good(await call('/api/team-office/a/action',people.worker,'POST',payload))).record;
  assert.ok(a.data.paperReceiptAt);assert.equal(a.data.paperReceiptBy,people.worker.id);
  assert.equal((await good(await call('/api/team-office/a/action',people.worker,'POST',payload))).replayed,true);
  assert.equal((await good(await call(report,people.worker))).records.length,0);
  assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM office_records WHERE kind='money'").get().n,2);
  assert.equal((await good(await call('/api/team-office/summary?month=2026-12'))).expense,3250);
  const saved=(await good(await purchaseAction(call,a,people.owner,'receipt_details',{paperReceiptStatus:'electronic_only'}))).record;assert.ok(!Object.hasOwn(saved.data,'paperReceiptAt'));assert.ok(!Object.hasOwn(saved.data,'paperReceiptBy'));
 }finally{e.sqlite.close();}
});
test('Local image adjustment preserves full image and maps quadrilateral corners with contrast',()=>{
 const width=9,height=9,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;data.set([x*20,y*20,128,255],i);}
 const src={width,height,data};
 const original=rectifyReceiptRGBA(src,receiptCorners());assert.deepEqual(original.data,data);
 const corners=[{x:.25,y:.25},{x:.75,y:.125},{x:1,y:.875},{x:.125,y:.75}];
 const result=rectifyReceiptRGBA(src,corners);assert.deepEqual([...result.data.slice(0,4)],[40,40,128,255]);assert.deepEqual([...result.data.slice(-4)],[160,140,128,255]);
 const enhanced=rectifyReceiptRGBA(src,corners,{contrast:2});assert.equal(enhanced.data[0],0);assert.equal(enhanced.data[2],128);
 assert.throws(()=>validateReceiptCorners([corners[0],corners[2],corners[1],corners[3]]));
 assert.throws(()=>rectifyReceiptRGBA(src,corners,{contrast:99}));
 assert.ok(receiptOutputDimensions(receiptCorners(),5000,6000).height<=1800);
 assert.match(receiptMetadataMarkup({paymentMethod:'card',paperReceiptStatus:'pending'}),/name="paymentMethod"/);
});
