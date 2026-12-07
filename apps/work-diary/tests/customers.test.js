import test from 'node:test';import assert from 'node:assert/strict';import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})},call=(env,path,person=people.owner,method='GET',data)=>api(request(path,person,method,data),env,ctx);
const customer=(extra={})=>({version:0,name:'Řehoř Novák',phones:[{id:'owner-phone',label:'Majitel',number:'+420 123 456 789'},{id:'manager-phone',label:'Správce',number:'+420 987 654 321'}],addresses:[{id:'house',label:'Dům',address:'Zahradní 12',city:'Praha'},{id:'cottage',label:'Chata',address:'Lesní 8',city:'Tábor'}],...extra});
const job=(extra={})=>({version:0,title:'Závlaha',description:'Montáž',address:'Lesní 8, Tábor',city:'Tábor',customerName:'Řehoř Novák',customerId:'c1',customerAddressId:'cottage',gardenId:null,assignedTo:people.worker.id,dueDate:'',status:'planned',...extra});
async function setup(){const env=environment();await call(env,'/api/me');for(const role of ['worker','admin','reader']){await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role});await call(env,'/api/me',people[role]);}assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer())).status,200);assert.equal((await call(env,'/api/customers/c2',people.admin,'PUT',customer({name:'Jiný zákazník'}))).status,200);return env;}
const list=async(env,p=people.owner,q='')=>(await(await call(env,'/api/customers'+q,p)).json()).customers;
test('Managers see all contacts, colleagues only customers of their current jobs, including direct detail and search',async()=>{
 const env=await setup();assert.equal((await list(env)).length,2);assert.equal((await list(env,people.admin)).length,2);assert.deepEqual(await list(env,people.worker),[]);assert.equal((await call(env,'/api/customers/c1',people.worker)).status,404);
 assert.equal((await call(env,'/api/jobs/j1',people.owner,'PUT',job())).status,200);const contacts=await list(env,people.worker);assert.equal(contacts.length,1);assert.equal(contacts[0].phones.length,2);assert.equal(contacts[0].addresses.length,2);
 const detail=await(await call(env,'/api/jobs/j1',people.worker)).json();assert.equal(detail.job.customerContact.phones[1].label,'Správce');assert.equal(detail.job.customerAddressId,'cottage');
 assert.deepEqual(await list(env,people.reader),[]);assert.equal((await call(env,'/api/customers/c2',people.worker)).status,404);assert.equal((await list(env,people.worker,'?q=987')).length,1);assert.equal((await list(env,people.worker,'?q=Jiný')).length,0);
 assert.equal((await call(env,'/api/jobs/j1',people.owner,'PUT',job({version:1,assignedTo:people.reader.id}))).status,200);assert.deepEqual(await list(env,people.worker),[]);assert.equal((await call(env,'/api/customers/c1',people.worker)).status,404);assert.equal((await list(env,people.reader)).length,1);
 assert.equal((await call(env,'/api/customers',null)).status,401);assert.equal((await call(env,'/api/customers',people.outsider)).status,403);for(const person of [people.worker,people.reader]){assert.equal((await call(env,'/api/customers/c1',person,'PUT',customer({version:1}))).status,403);assert.equal((await call(env,'/api/customers/c1',person,'DELETE',{version:1})).status,403);}
});
test('Multiple contacts edit with CAS; deletion preserves jobs, snapshots and original Drive photo metadata',async()=>{
 const env=await setup();await call(env,'/api/jobs/j1',people.owner,'PUT',job());const changed=customer({version:1,name:'Nové jméno',phones:[],addresses:[]});assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',changed)).status,200);assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',changed)).status,409);
 let j=(await(await call(env,'/api/jobs/j1')).json()).job;assert.equal(j.customerContact.name,'Nové jméno');assert.equal(j.customerName,'Řehoř Novák');assert.equal(j.address,'Lesní 8, Tábor');
 // Older clients omit customer links; they must keep them when saving unrelated changes.
 const legacy=job({version:1});delete legacy.customerId;delete legacy.customerAddressId;assert.equal((await call(env,'/api/jobs/j1',people.owner,'PUT',legacy)).status,200);j=(await(await call(env,'/api/jobs/j1')).json()).job;assert.equal(j.customerId,'c1');assert.equal(j.customerAddressId,'cottage');
 assert.equal((await call(env,'/api/customers/c1',people.admin,'DELETE',{version:2})).status,200);assert.equal((await list(env)).length,1);j=(await(await call(env,'/api/jobs/j1',people.worker)).json()).job;assert.equal(j.customerContact,null);assert.equal(j.customerName,'Řehoř Novák');assert.equal(j.id,'j1');assert.equal((await call(env,'/api/jobs/other',people.owner,'PUT',job())).status,400);assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version:3}))).status,409);
});
test('Validation rejects injected links, duplicate contact IDs, stale address selections and excessive lists',async()=>{
 const env=await setup();for(const data of [customer({name:''}),customer({phones:[{id:'x',number:'javascript:alert(1)'}]}),customer({addresses:[{id:'a',address:''}]}),customer({phones:[{id:'x',number:'123'},{id:'x',number:'456'}]}),customer({phones:Array.from({length:21},(_,i)=>({id:'p'+i,number:'123'}))}),{...customer(),userId:'worker-id'}])assert.equal((await call(env,'/api/customers/invalid',people.owner,'PUT',data)).status,400);
 for(const data of [job({customerId:'missing'}),job({customerAddressId:'missing'}),job({customerId:null,customerAddressId:'cottage'})])assert.equal((await call(env,'/api/jobs/invalid',people.owner,'PUT',data)).status,400);
 assert.equal((await call(env,'/api/customers?cursor=invalid')).status,400);
});
test('Assignment and manager role are rechecked in the actual SQL query/mutation',async()=>{
 const env=await setup();await call(env,'/api/jobs/j1',people.owner,'PUT',job());const prepare=env.DB.prepare;
 env.DB.prepare=sql=>{if(sql.startsWith('SELECT c.*')&&sql.includes('FROM customers c'))env.sqlite.exec("UPDATE jobs SET assigned_to='reader-id' WHERE id='j1'");return prepare(sql);};assert.deepEqual(await list(env,people.worker),[]);env.DB.prepare=prepare;
 env.DB.prepare=sql=>{if(sql.startsWith('UPDATE customers SET')&&sql.includes('updated_by='))env.sqlite.exec("UPDATE members SET role='worker' WHERE user_id='admin-id'");return prepare(sql);};assert.equal((await call(env,'/api/customers/c1',people.admin,'PUT',customer({version:1,name:'Unauthorized'}))).status,409);assert.equal(env.sqlite.prepare("SELECT name FROM customers WHERE id='c1'").get().name,'Řehoř Novák');
});
test('Czech names paginate correctly, duplicate names have distinct IDs, and disabling features hides contacts',async()=>{
 const env=await setup();for(let i=0;i<102;i++)await call(env,'/api/customers/cx'+i,people.owner,'PUT',customer({name:'Řehoř Žáček'}));let response=await(await call(env,'/api/customers')).json();assert.equal(response.customers.length,100);assert.ok(response.nextCursor);const page=await(await call(env,'/api/customers?cursor='+encodeURIComponent(response.nextCursor))).json();assert.equal(page.customers.length,4);assert.equal(new Set([...response.customers,...page.customers].map(c=>c.id)).size,104);
 await call(env,'/api/jobs/j1',people.owner,'PUT',job());let f=await(await call(env,'/api/features')).json();await call(env,'/api/features',people.owner,'PUT',{features:{...f.features,jobs:false},version:f.featuresVersion});assert.deepEqual(await list(env,people.worker),[]);assert.equal((await list(env)).length,100);
 f=await(await call(env,'/api/features')).json();await call(env,'/api/features',people.owner,'PUT',{features:{...f.features,jobs:true,customers:false},version:f.featuresVersion});assert.equal((await call(env,'/api/customers',people.owner)).status,403);assert.equal((await(await call(env,'/api/jobs/j1',people.worker)).json()).job.customerContact,null);
});
test('Irrigation origin persists, remains scoped and survives edits from older clients',async()=>{
 const env=await setup();assert.equal((await list(env)).find(c=>c.id==='c1').irrigationOrigin,'unknown');let version=1;
 for(const origin of ['ours','external','rebuilt','unknown']){assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version,irrigationOrigin:origin}))).status,200);version++;assert.equal((await(await call(env,'/api/customers/c1')).json()).customer.irrigationOrigin,origin);}
 assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version,irrigationOrigin:'rebuilt'}))).status,200);version++;
 assert.equal((await call(env,'/api/customers/c1',people.admin,'PUT',customer({version,name:'Upravený kontakt'}))).status,200);version++;assert.equal((await(await call(env,'/api/customers/c1')).json()).customer.irrigationOrigin,'rebuilt');
 assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version,irrigationOrigin:'not-valid'}))).status,400);assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version,irrigationOrigin:null}))).status,400);
 assert.equal((await call(env,'/api/customers/c1',people.worker,'PUT',customer({version,irrigationOrigin:'ours'}))).status,403);assert.equal((await call(env,'/api/jobs/j1',people.owner,'PUT',job())).status,200);assert.equal((await(await call(env,'/api/jobs/j1',people.worker)).json()).job.customerContact.irrigationOrigin,'rebuilt');assert.equal((await call(env,'/api/customers/c1',people.reader)).status,404);
});
test('Customer gardens link bidirectionally with versioning, scoped contacts and preserved garden contents',async()=>{
 const env=await setup();env.sqlite.prepare("DELETE FROM gardens WHERE id LIKE 'auto_garden_%'").run();for(const id of ['g1','g2'])assert.equal((await call(env,'/api/gardens',people.owner,'POST',{id,name:'Zahrada '+id,address:'Zahradní 12, Praha',notes:'Pokyny',pumpType:'Grundfos'})).status,200);
 for(const id of ['g1','g2']){const r=await call(env,'/api/gardens/'+id+'/customer',people.owner,'PATCH',{version:1,customerId:'c1'});assert.equal(r.status,200);const g=(await r.json()).garden;assert.equal(g.customerId,'c1');assert.equal(g.version,2);assert.equal(g.pumpType,'Grundfos');assert.equal(g.notes,'Pokyny');}
 let details=(await(await call(env,'/api/customers/c1')).json()).customer;assert.deepEqual(details.gardens.map(g=>g.id),['g1','g2']);assert.equal((await call(env,'/api/customers/c1',people.worker)).status,404);
 // A garden link never grants access to private contacts; only assigned jobs do.
 const gardens=(await(await call(env,'/api/gardens',people.worker)).json()).gardens;assert.equal(gardens.find(g=>g.id==='g1').customerId,'c1');assert.ok(!JSON.stringify(gardens).includes('+420'));for(const person of [people.worker,people.reader])assert.equal((await call(env,'/api/gardens/g1/customer',person,'PATCH',{version:2,customerId:'c2'})).status,403);
 await call(env,'/api/jobs/j1',people.owner,'PUT',job({gardenId:'g1'}));assert.equal((await(await call(env,'/api/customers/c1',people.worker)).json()).customer.gardens.length,2);assert.equal((await call(env,'/api/gardens/g1/customer',people.owner,'PATCH',{version:1,customerId:null})).status,409);assert.equal((await call(env,'/api/gardens/g1/customer',people.owner,'PATCH',{version:2,customerId:'missing'})).status,400);
 assert.equal((await call(env,'/api/gardens/g1/customer',people.admin,'PATCH',{version:2,customerId:'c2'})).status,200);details=(await(await call(env,'/api/customers/c1')).json()).customer;assert.deepEqual(details.gardens.map(g=>g.id),['g2']);assert.equal((await(await call(env,'/api/customers/c2')).json()).customer.gardens[0].id,'g1');assert.equal((await call(env,'/api/customers/c2',people.worker)).status,404);
 assert.equal((await call(env,'/api/gardens/g1/customer',people.owner,'PATCH',{version:3,customerId:null})).status,200);assert.equal((await(await call(env,'/api/customers/c2')).json()).customer.gardens.length,0);assert.equal((await call(env,'/api/jobs/j1',people.worker)).status,200);
 const ordinaryEdit=await call(env,'/api/gardens/g2',people.worker,'PATCH',{version:2,name:'Upravená zahrada',address:'Zahradní 12, Praha',notes:'Nová poznámka',pumpType:'Grundfos'});assert.equal(ordinaryEdit.status,200);assert.equal((await ordinaryEdit.json()).garden.customerId,'c1');
 await call(env,'/api/customers/c1',people.owner,'DELETE',{version:1});assert.equal((await call(env,'/api/gardens/g1/customer',people.owner,'PATCH',{version:4,customerId:'c1'})).status,400);assert.equal((await(await call(env,'/api/gardens')).json()).gardens.length,2);
});
test('Garden links recheck manager rights at mutation time and honor feature controls',async()=>{
 const env=await setup();await call(env,'/api/gardens',people.owner,'POST',{id:'g',name:'Zahrada',address:'',notes:''});env.sqlite.prepare("UPDATE gardens SET customer_id=NULL WHERE id='g'").run();const prepare=env.DB.prepare;env.DB.prepare=sql=>{if(sql.startsWith('UPDATE gardens SET customer_id='))env.sqlite.exec("UPDATE members SET role='worker' WHERE user_id='admin-id'");return prepare(sql);};assert.equal((await call(env,'/api/gardens/g/customer',people.admin,'PATCH',{version:1,customerId:'c1'})).status,409);assert.equal(env.sqlite.prepare("SELECT customer_id FROM gardens WHERE id='g'").get().customer_id,null);env.DB.prepare=prepare;
 const f=await(await call(env,'/api/features')).json();await call(env,'/api/features',people.owner,'PUT',{version:f.featuresVersion,features:{...f.features,gardens:false}});assert.equal((await call(env,'/api/gardens/g/customer',people.owner,'PATCH',{version:1,customerId:'c1'})).status,403);assert.deepEqual((await(await call(env,'/api/customers/c1')).json()).customer.gardens,[]);
});

test('Reliability is persisted for managers, validated, hidden from colleagues and preserved by legacy writes',async()=>{
 const env=await setup();
 try{
  const get=async(p=people.owner,id='c1')=>(await(await call(env,'/api/customers/'+id,p)).json()).customer;
  const fields=c=>[c.reliabilityStatus,c.reliabilityReason,c.reliabilityNote];
  assert.deepEqual(fields(await get()),['unverified',null,null]);
  const update=customer({version:1,reliabilityStatus:'problematic',reliabilityReason:'late_payment',reliabilityNote:'Platba dorazila pozdě.'});
  assert.equal((await call(env,'/api/customers/c1',people.admin,'PUT',update)).status,200);
  assert.deepEqual(fields(await get()),['problematic','late_payment','Platba dorazila pozdě.']);
  assert.deepEqual(fields((await list(env,people.admin)).find(c=>c.id==='c1')),fields(await get()));
  assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version:2,name:'Nové jméno'}))).status,200);
  assert.deepEqual(fields(await get()),['problematic','late_payment','Platba dorazila pozdě.']);
  for(const patch of [{reliabilityStatus:'bad'},{reliabilityStatus:null},{reliabilityReason:'bad'},{reliabilityNote:123},{reliabilityNote:'x'.repeat(2001)}]){
   assert.equal((await call(env,'/api/customers/c1',people.owner,'PUT',customer({version:3,...patch}))).status,400);
  }
  assert.equal((await call(env,'/api/jobs/j1',people.owner,'PUT',job())).status,200);
  const privateKeys=['reliabilityStatus','reliabilityReason','reliabilityNote'];
  for(const p of [people.worker,people.reader]){
   if(p===people.reader)assert.equal((await call(env,'/api/jobs/j1',people.owner,'PUT',job({version:1,assignedTo:p.id}))).status,200);
   const visible=await get(p);
   assert.ok(visible);
   assert.ok(privateKeys.every(k=>!Object.hasOwn(visible,k)));
   const listed=(await list(env,p)).find(c=>c.id==='c1');assert.ok(privateKeys.every(k=>!Object.hasOwn(listed,k)));
   assert.equal((await call(env,'/api/customers/c1',p,'PUT',customer({version:3,reliabilityStatus:'reliable'}))).status,403);
  }
  const preview=await api(request('/api/customers/c1',people.owner,'GET',undefined,{'x-work-diary-preview-role':'worker'}),env,ctx);
  assert.equal(preview.status,200);
  const previewDTO=(await preview.json()).customer;assert.ok(privateKeys.every(k=>!Object.hasOwn(previewDTO,k)));
  const denied=await api(request('/api/customers/c1',people.owner,'PUT',customer({version:3,reliabilityStatus:'reliable'}),{'x-work-diary-preview-role':'worker'}),env,ctx);
  assert.equal(denied.status,403);
  assert.equal((await call(env,'/api/customers/c1',people.admin,'PUT',customer({version:3,reliabilityStatus:'unverified',reliabilityReason:'',reliabilityNote:''}))).status,200);
  assert.deepEqual(fields(await get()),['unverified',null,null]);
 }finally{env.sqlite.close();}
});

test('Reliability creation and replay are atomic; mismatched explicit ratings conflict',async()=>{
 const env=await setup();
 try{
  const value=customer({name:'Nový zákazník',reliabilityStatus:'reliable',reliabilityReason:'smooth',reliabilityNote:'Bez potíží'});
  const first=await call(env,'/api/customers/rating-new',people.owner,'PUT',value);
  assert.equal(first.status,200,await first.clone().text());
  assert.equal((await first.json()).customer.reliabilityStatus,'reliable');
  const retry=await call(env,'/api/customers/rating-new',people.owner,'PUT',value);
  assert.equal(retry.status,200);
  assert.equal((await retry.json()).replayed,true);
  assert.equal((await call(env,'/api/customers/rating-new',people.owner,'PUT',{...value,reliabilityStatus:'unreliable'})).status,409);
  const legacy={...value};for(const key of ['reliabilityStatus','reliabilityReason','reliabilityNote'])delete legacy[key];
  assert.equal((await call(env,'/api/customers/rating-new',people.owner,'PUT',legacy)).status,200);
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM gardens WHERE customer_id='rating-new'").get().n,1);
 }finally{env.sqlite.close();}
});
