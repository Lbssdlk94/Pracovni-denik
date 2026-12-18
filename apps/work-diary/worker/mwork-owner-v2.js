// Separate immutable object selected by exact reviewed digest. Existing v1 is unchanged.
const mworkV2Digest=/^[a-f0-9]{64}$/;
const mworkV2Id=v=>typeof v==='string'&&v.length>0&&v.length<=160;
function mworkV2Index(rows,label){
 const m=new Map();
 if(!Array.isArray(rows))throw Error(label);
 for(const r of rows){if(!mworkV2Id(r?.id)||m.has(r.id))throw Error(label);m.set(r.id,r);}
 return m;
}
export function mworkV2Join(data){
 if(data?.schema!=='mwork-owner-v2'||typeof data.exportedAt!=='string'||!Number.isFinite(Date.parse(data.exportedAt)))throw Error('Schema');
 const customers=mworkV2Index(data.customers,'Customers');
 const orders=mworkV2Index(data.orders,'Orders');
 const visits=mworkV2Index(data.visits,'Visits');
 const nested=new Map([...customers].map(([id,c])=>[id,{...c,orders:[]}]));
 const grouped=new Map();
 for(const [id,o] of orders){const c=nested.get(o.customerId);if(!c)throw Error('Unknown order owner');const row={...o,visits:[]};c.orders.push(row);grouped.set(id,row);}
 for(const v of visits.values()){const o=grouped.get(v.orderId);if(!o||v.customerId!=null&&v.customerId!==o.customerId)throw Error('Invalid visit binding');o.visits.push(v);}
 return {exportedAt:data.exportedAt,counts:{customers:customers.size,orders:orders.size,visits:visits.size,heldVisits:Array.isArray(data.held)?data.held.length:0},customers:[...nested.values()]};
}
export async function handleMworkOwnerV2(request,env,m,{features}){
 const send=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 const missing=()=>send(404,{error:'Archiv není dostupný.'});
 const url=new URL(request.url);
 if(request.method!=='GET'||m?.role!=='owner'||m._preview||m._rolePreview||request.headers.has('x-work-diary-preview-role')||!features?.customers||!features?.jobs)return missing();
 if(!env.BUCKET)return missing();
 try{
  const active=await env.BUCKET.get('archive/mwork/v2/active');
  if(!active||active.size!==64)return missing();
  const digest=await active.text();
  if(!mworkV2Digest.test(digest))return missing();
  const o=await env.BUCKET.get('archive/mwork/v2/'+digest+'/snapshot.json');
  if(!o||!Number.isSafeInteger(o.size)||o.size<1||o.size>8388608)return missing();
  const bytes=await o.arrayBuffer();
  if(bytes.byteLength!==o.size)return missing();
  const check=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(check!==digest)return missing();
  const view=mworkV2Join(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  if(url.searchParams.get('summary')==='1')return send(200,{exportedAt:view.exportedAt,counts:view.counts});
  return send(200,view);
 }catch{return missing();}
}
