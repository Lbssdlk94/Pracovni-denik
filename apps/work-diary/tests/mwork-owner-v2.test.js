import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mworkV2Join,handleMworkOwnerV2 } from '../worker/mwork-owner-v2.js';
const data={schema:'mwork-owner-v2',exportedAt:'2026-12-18T15:29:00+01:00',customers:[{id:'p',record:{private:'fixture'}}],orders:[{id:'o',customerId:'p'}],visits:[{id:'v',orderId:'o',customerId:'p'}],held:[{id:'held',orderId:'unknown'}]};
const bytes=new TextEncoder().encode(JSON.stringify(data));
const digest=createHash('sha256').update(bytes).digest('hex');
const features={customers:true,jobs:true};
let reads=0;
const env={MWORK_OWNER_V2_DIGEST:digest,BUCKET:{get:async k=>{reads++;if(k==='archive/mwork/v2/active')return {size:64,text:async()=>digest};assert.equal(k,'archive/mwork/v2/'+digest+'/snapshot.json');return {size:bytes.length,arrayBuffer:async()=>bytes.buffer};}}};
const req=(query='',options)=>new Request('https://example.test/api/mwork/v2'+query,options);
test('matches source ID, counts isolated held rows, refuses changed parents',()=>{
 const view=mworkV2Join(data); assert.deepEqual(view.counts,{customers:1,orders:1,visits:1,heldVisits:1}); assert.equal(view.customers[0].orders[0].visits[0].id,'v');
 assert.throws(()=>mworkV2Join({...data,visits:[{id:'v',orderId:'unknown'}]})); assert.throws(()=>mworkV2Join({...data,visits:[...data.visits,...data.visits]}));
});
test('only actual owner can read; no R2 lookups when denied',async()=>{
 const before=reads;
 for(const [member,request] of [[{role:'worker'},req()],[{role:'owner'},req('',{method:'POST'})],[{role:'owner'},req('',{headers:{'x-work-diary-preview-role':'owner'}})],[{role:'owner',_preview:true},req()]]) assert.equal((await handleMworkOwnerV2(request,env,member,{features})).status,404);
 assert.equal(reads,before);
});
test('digest pinned, no cache, no customer details in summary',async()=>{
 const r=await handleMworkOwnerV2(req('?summary=1'),env,{role:'owner'},{features}); assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');assert.equal((await r.json()).customers,undefined);
 const t=new Uint8Array(bytes);t[0]^=1;
 const wrong={...env,BUCKET:{get:async k=>k==='archive/mwork/v2/active'?{size:64,text:async()=>digest}:({size:t.length,arrayBuffer:async()=>t.buffer})}};
 assert.equal((await handleMworkOwnerV2(req(),wrong,{role:'owner'},{features})).status,404);
});
