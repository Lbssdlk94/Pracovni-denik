import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {ingestStagedCustomerMail} from '../worker/customer-mail-storage.js';
import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})};
const path='/api/customer-mailboxes';
const call=(e,p=path,who=people.owner,method='GET',data)=>api(request(p,who,method,data),e,ctx);
const ok=async(...args)=>{const r=await call(...args);assert.equal(r.status,200,await r.clone().text());return r.json();};
const box={version:0,address:'qa-mailbox@example.invalid',label:'QA mailbox',discipline:'irrigation'};
const grant=(v=0,read=true,draft=false,manage=false)=>({version:v,canRead:read,canDraft:draft,canManage:manage});
const message=(data={})=>({folder:'INBOX',uidValidity:1,uid:1,messageId:'<qa-message@example.invalid>',references:[],direction:'incoming',from:'qa-c1@example.invalid',to:['qa-mailbox@example.invalid'],cc:[],subject:'QA subject',text:'QA message body',occurredAt:1730000000000,attachments:[{name:'QA.pdf',mime:'application/pdf',size:2,sha256:'1'.repeat(64)}],...data});
async function setup(){
 const e=environment();await ok(e,'/api/me');
 for(const k of ['admin','worker','reader']){await ok(e,'/api/invitations',people.owner,'POST',{email:people[k].email,role:k});await ok(e,'/api/me',people[k]);}
 for(const [id,discipline] of [['c1','irrigation'],['c2','irrigation'],['garden1','garden']]){
  await ok(e,'/api/customers/'+id,people.owner,'PUT',{version:0,name:'QA '+id,email:'qa-'+id+'@example.invalid',phones:[],addresses:[],contacts:[]});
  e.sqlite.prepare('INSERT OR IGNORE INTO customer_disciplines(customer_id,discipline) VALUES(?,?)').run(id,discipline);
 }
 await ok(e,path+'/qa',people.owner,'PUT',box);
 await ok(e,path+'/other',people.owner,'PUT',{...box,address:'garden-box@example.invalid',discipline:'garden'});
 return e;
}
test('Mailbox metadata management, read, draft and manual link permission remain separate',async()=>{const e=await setup();try{
 assert.equal((await ok(e)).mailboxes.length,0);assert.equal((await ok(e,path+'/manage')).mailboxes.length,2);
 assert.equal((await call(e,path+'/manage',people.admin)).status,403);
 assert.equal((await call(e,path+'/qa/grants/'+people.worker.id,people.owner,'PUT',grant())).status,404);
 await ok(e,path+'/qa/grants/'+people.admin.id,people.owner,'PUT',grant(0,false,true,false));
 assert.equal((await ok(e,path,people.admin)).mailboxes.length,0);
 assert.equal((await ok(e,path+'/draft-senders',people.admin)).mailboxes.length,1);
 const x=await ingestStagedCustomerMail(e,'qa',message());
 for(const w of [people.owner,people.admin])assert.equal((await call(e,path+'/qa/messages/'+x.id,w)).status,404);
 assert.equal((await call(e,path,people.worker)).status,403);assert.equal((await call(e,path,people.reader)).status,403);
 await ok(e,path+'/qa/grants/'+people.admin.id,people.owner,'PUT',grant(1,true,false,false));
 const d=await ok(e,path+'/qa/messages/'+x.id,people.admin);assert.equal(d.message.text,'QA message body');assert.equal(d.message.customerId,'c1');assert.equal(d.attachments[0].contentAvailable,false);
 assert.equal((await call(e,path+'/qa/messages/'+x.id+'/link',people.admin,'PUT',{operationId:'qa-link',version:1,customerId:'c2'})).status,404);
 assert.equal((await call(e,path+'/other/messages/'+x.id,people.admin)).status,404);
 await ok(e,path+'/qa/grants/'+people.admin.id,people.owner,'PUT',grant(2,false,false,false));
 assert.equal((await call(e,path+'/qa/messages/'+x.id,people.admin)).status,404);
 const configuration=await ok(e,path+'/manage');assert.equal(configuration.mailboxes.some(v=>v.sendEnabled||v.lastSyncAt!==null),false);
 assert.equal((await call(e,path+'/qa',people.owner,'PUT',{...box,version:1,password:'not-accepted'})).status,400);
 }finally{e.sqlite.close();}
});
test('Canonical deduplication and archival attachment metadata, ambiguity and audited assignment',async()=>{const e=await setup();try{
 let one=await ingestStagedCustomerMail(e,'qa',message());assert.equal(one.replayed,false);
 assert.equal((await ingestStagedCustomerMail(e,'qa',message())).replayed,true);
 assert.equal((await ingestStagedCustomerMail(e,'qa',message({folder:'Archive',uid:12}))).id,one.id);
 assert.equal(e.sqlite.prepare('SELECT count(*) AS n FROM customer_mail_messages').get().n,1);
 assert.equal(e.sqlite.prepare('SELECT count(*) AS n FROM customer_mail_observations').get().n,2);
 assert.equal(e.sqlite.prepare('SELECT count(*) AS n FROM customer_mail_attachments').get().n,1);
 await assert.rejects(()=>ingestStagedCustomerMail(e,'qa',message({text:'different'})),/conflict/);
 const changed=await ingestStagedCustomerMail(e,'qa',message({uid:2,text:'different'}));assert.notEqual(changed.id,one.id);
 const reply=await ingestStagedCustomerMail(e,'qa',message({uid:3,messageId:'<reply@invalid>',references:['<qa-message@example.invalid>'],from:'unknown@example.invalid',text:'reply'}));
 const count=e.sqlite.prepare('SELECT count(*) AS n FROM customer_mail_messages').get().n;assert.equal(count,3);
 e.sqlite.prepare("UPDATE customers SET email='qa-c1@example.invalid' WHERE id='c2'").run();
 const ambiguous=await ingestStagedCustomerMail(e,'qa',message({uid:4,messageId:'<ambiguous@invalid>',text:'ambiguous'}));
 await ok(e,path+'/qa/grants/'+people.admin.id,people.owner,'PUT',grant(0,true,true,true));
 const all=await ok(e,path+'/qa/messages',people.admin);assert.equal(all.messages.length,4);
 assert.equal(all.messages.find(r=>r.id===reply.id).linkReason,'thread');
 const pending=await ok(e,path+'/qa/messages?unassigned=1',people.admin);assert.equal(pending.messages.length,1);assert.equal(pending.messages[0].id,ambiguous.id);
 const link=path+'/qa/messages/'+ambiguous.id+'/link';
 assert.equal((await call(e,link,people.admin,'PUT',{operationId:'qa-bad',version:1,customerId:'garden1'})).status,400);
 const b={operationId:'qa-link',version:1,customerId:'c2'};
 assert.equal((await ok(e,link,people.admin,'PUT',b)).message.customerId,'c2');
 assert.equal((await ok(e,link,people.admin,'PUT',b)).replayed,true);
 assert.equal((await call(e,link,people.admin,'PUT',{...b,customerId:'c1'})).status,409);
 assert.equal(e.sqlite.prepare('SELECT count(*) AS n FROM customer_mail_links_audit').get().n,1);
 await ok(e,link,people.admin,'PUT',{...b,operationId:'qa-unlink',version:2,customerId:null});
 assert.equal((await ok(e,path+'/qa/messages?unassigned=1',people.admin)).messages.length,1);
 assert.equal((await call(e,path+'/qa/messages',people.admin,'POST',message())).status,405);
 assert.equal((await call(e,path+'/qa/messages/'+one.id+'/send',people.admin,'POST',{})).status,405);
 assert.equal((await call(e,path+'/qa/messages/'+one.id+'/attachments/a',people.admin)).status,405);
 }finally{e.sqlite.close();}
});

test('Garden mailbox can link to an irrigation job without exposing message to job-only viewer',async()=>{const e=await setup();try{
 await ok(e,path+'/other/grants/'+people.owner.id,people.owner,'PUT',grant(0,true,true,true));
 e.sqlite.prepare("INSERT INTO customer_disciplines(customer_id,discipline) VALUES('c1','garden')").run();
 e.sqlite.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,customer_id,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by,planned_start) VALUES('qa-irrigation','QA irrigation job','','',?,?,?,'c1','2026-12-11','planned','confirmed','irrigation',1,1,?,?,'08:00')").run(people.owner.id,'QA',JSON.stringify([people.owner.id]),people.owner.id,people.owner.id);
 const msg=await ingestStagedCustomerMail(e,'other',message({to:['garden-box@example.invalid']}));
 const link=path+'/other/messages/'+msg.id+'/link';
 const body={operationId:'cross-link',version:1,customerId:'c1',discipline:'irrigation',jobId:'qa-irrigation'};
 const linked=await ok(e,link,people.owner,'PUT',body);
 assert.equal(linked.message.discipline,'irrigation');
 assert.equal(linked.message.jobId,'qa-irrigation');
 const readHistory='/api/customers/c1/communication?type=mail_in';
 assert.equal((await ok(e,readHistory)).events[0].jobId,'qa-irrigation');
 assert.deepEqual((await ok(e,readHistory,people.admin)).events,[]);
 assert.equal((await call(e,path+'/other/messages/'+msg.id,people.admin)).status,404);
 await ok(e,path+'/other/grants/'+people.admin.id,people.owner,'PUT',grant(0,true,false,false));
 assert.equal((await ok(e,readHistory,people.admin)).events.length,1);
 const setBoth={...body,operationId:'cross-both',version:2,discipline:'both'};
 assert.equal((await ok(e,link,people.owner,'PUT',setBoth)).message.discipline,'both');
 assert.equal((await ok(e,readHistory+'&company=both',people.admin)).events.length,1);
 assert.equal((await call(e,link,people.owner,'PUT',{...setBoth,operationId:'stale'})).status,409);
 await ok(e,path+'/other/grants/'+people.admin.id,people.owner,'PUT',grant(1,false,false,false));
 assert.deepEqual((await ok(e,readHistory,people.admin)).events,[]);
 assert.equal((await call(e,path+'/other/messages/'+msg.id,people.admin)).status,404);
 const stored=e.sqlite.prepare('SELECT mailbox_id,discipline,business_discipline FROM customer_mail_messages WHERE id=?').get(msg.id);
 assert.deepEqual({...stored},{mailbox_id:'other',discipline:'garden',business_discipline:'both'});
 }finally{e.sqlite.close();}
});

test('Manual sync requires an owner, an explicit bridge and grants; initializes without history and fences changed UID epoch',async()=>{const e=await setup();try{
 await ok(e,path+'/qa/grants/'+people.owner.id,people.owner,'PUT',grant(0,true,false,true));
 await ok(e,path+'/qa/grants/'+people.admin.id,people.owner,'PUT',grant(0,true,false,true));
 const sync=path+'/qa/sync',submit=(b,who=people.owner)=>call(e,sync,who,'POST',b);
 assert.equal((await ok(e,sync)).enabled,false);
 assert.equal((await submit({mode:'baseline',direction:'incoming'})).status,404);
 let epoch=10,record=1,requests=[];
 e.CUSTOMER_MAIL_BRIDGE_BOX='qa';
 e.CUSTOMER_MAIL_BRIDGE={fetch:async(url,options)=>{
  const b=JSON.parse(options.body);requests.push(b);
  assert.equal(b.mailbox,box.address);
  assert.equal(url,'https://customer-mail.internal/v1/sync');
  return Response.json({folder:'INBOX',uidValidity:epoch,lastUid:record,items:b.baselineOnly?[]:[message({uidValidity:epoch,uid:record})]});
 }};
 assert.equal((await submit({mode:'baseline',direction:'incoming'},people.admin)).status,403);
 assert.equal((await submit({mode:'next',direction:'incoming'})).status,409);
 assert.equal(requests.length,0);
 assert.equal((await ok(e,sync,people.owner,'POST',{mode:'baseline',direction:'incoming'})).imported,0);
 assert.equal((await submit({mode:'baseline',direction:'incoming'})).status,409);
 record=2;assert.equal((await ok(e,sync,people.owner,'POST',{mode:'next',direction:'incoming'})).imported,1);
 assert.equal(requests[1].after,1);
 epoch=11;record=3;assert.equal((await submit({mode:'next',direction:'incoming'})).status,503);
 assert.equal(e.sqlite.prepare('SELECT last_uid FROM customer_mail_sync_state').get().last_uid,2);
 assert.equal((await ok(e,'/api/customers/c1/communication?type=mail_in')).events.length,1);
 await ok(e,path+'/qa/grants/'+people.owner.id,people.owner,'PUT',grant(1,false,false,false));
 assert.equal((await submit({mode:'next',direction:'incoming'})).status,404);
 assert.equal(requests.length,3);
 }finally{e.sqlite.close();}
});

test('Only the fixed, authorized pilot address can receive a reply; retries do not send',async()=>{const e=await setup();try{
 await ok(e,path+'/qa/grants/'+people.owner.id,people.owner,'PUT',grant(0,true,false,true));
 await ok(e,path+'/qa/grants/'+people.admin.id,people.owner,'PUT',grant(0,true,true,true));
 const x=await ingestStagedCustomerMail(e,'qa',message());
 const endpoint=path+'/qa/messages/'+x.id+'/pilot-reply';
 const value={operationId:'qa-operation-123456',text:'QA potvrzení',confirm:true};
 assert.equal((await call(e,endpoint,people.owner,'POST',value)).status,404);
 let requests=0;
 e.CUSTOMER_MAIL_BRIDGE_BOX='qa';
 e.CUSTOMER_MAIL_BRIDGE_PILOT_SEND='1';
 e.CUSTOMER_MAIL_BRIDGE_TEST_TO='qa-c1@example.invalid';
 e.CUSTOMER_MAIL_BRIDGE={fetch:async(url,o)=>{
  requests++;
  assert.equal(url,'https://customer-mail.internal/v1/pilot-reply');
  const data=JSON.parse(o.body);assert.equal(data.parentId,'<qa-message@example.invalid>');
  assert.equal(data.recipient,'qa-c1@example.invalid');assert.equal(data.text,'QA potvrzení');
  return Response.json({state:'archive_pending'});
 }};
 assert.equal((await call(e,endpoint,people.admin,'POST',value)).status,404);
 assert.equal((await call(e,endpoint,people.owner,'POST',{...value,recipient:'unsafe@example.invalid'})).status,400);
 assert.equal((await call(e,endpoint,people.owner,'POST',{...value,confirm:false})).status,400);
 assert.equal((await ok(e,endpoint,people.owner,'POST',value)).state,'archive_pending');
 assert.equal((await call(e,endpoint,people.owner,'POST',value)).status,409);
 assert.equal(requests,1);
 e.CUSTOMER_MAIL_BRIDGE_TEST_TO='never@example.invalid';
 assert.equal((await call(e,endpoint,people.owner,'POST',{...value,operationId:'qa-other-123456789'})).status,404);
 assert.equal(requests,1);
 }finally{e.sqlite.close();}
});
