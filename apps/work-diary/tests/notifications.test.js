import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';import {dispatchNotifications,buildNotificationPreview} from '../worker/notifications.js';import {pushPacket,pushBytes,pushBase64,pushEndpoint} from '../worker/web-push.js';import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})},call=(env,path,person=people.owner,method='GET',data)=>api(request(path,person,method,data),env,ctx);
const job=(extra={})=>({version:0,title:'Novák – tajná adresa',description:'Montáž',address:'Ulice 12',gardenId:null,assignedTo:people.worker.id,dueDate:'2026-10-20',status:'planned',...extra});
async function setup(){const env=environment();await call(env,'/api/me');for(const role of ['worker','reader','admin']){await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role});await call(env,'/api/me',people[role]);}return env;}
const inbox=async(env,p=people.worker)=>(await(await call(env,'/api/notifications',p)).json());
async function credentials(){const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),jwk=await crypto.subtle.exportKey('jwk',keys.privateKey),publicKey=pushBase64(await crypto.subtle.exportKey('raw',keys.publicKey));return {keys,env:{WEB_PUSH_PUBLIC_KEY:publicKey,WEB_PUSH_PRIVATE_KEY:jwk.d,PUBLIC_APP_URL:'https://zavlahy.test'}};}
async function device(){const keys=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);return {keys,value:{endpoint:'https://web.push.apple.com/Qtest-'+crypto.randomUUID(),keys:{p256dh:pushBase64(await crypto.subtle.exportKey('raw',keys.publicKey)),auth:pushBase64(crypto.getRandomValues(new Uint8Array(16)))}}};}
test('Atomic job notifications are private, deduplicated, read per user, and recheck current permissions',async()=>{
 const env=await setup();assert.equal((await call(env,'/api/jobs/a',people.owner,'PUT',job())).status,200);let data=await inbox(env);assert.equal(data.unread,1);assert.equal(data.notifications[0].kind,'job_assigned');assert.deepEqual(data.notifications[0].target,{page:'jobs',jobId:'a'});assert.equal((await inbox(env,people.reader)).unread,0);assert.equal((await inbox(env,people.owner)).unread,0);
 assert.equal((await call(env,'/api/jobs/a',people.owner,'PUT',job())).status,409);assert.equal((await inbox(env)).unread,1);
 const id=data.notifications[0].id;await call(env,'/api/notifications/read',people.reader,'POST',{ids:[id]});assert.equal((await inbox(env)).unread,1);await call(env,'/api/notifications/read',people.worker,'POST',{ids:[id]});assert.equal((await inbox(env)).unread,0);
 await call(env,'/api/jobs/a/status',people.worker,'PATCH',{version:1,status:'incomplete',incompleteReason:'Chybí díl'});assert.equal((await inbox(env,people.admin)).unread,1);assert.equal((await inbox(env,people.owner)).notifications[0].kind,'job_status');
 await call(env,'/api/jobs/a',people.owner,'PUT',job({version:2,assignedTo:people.reader.id}));assert.equal((await inbox(env)).notifications.length,0);assert.equal((await inbox(env,people.reader)).unread,1);
 env.sqlite.exec("UPDATE members SET role='worker' WHERE user_id='admin-id'");assert.equal((await inbox(env,people.admin)).notifications.length,0);
 await call(env,'/api/jobs/a',people.owner,'DELETE',{version:3});assert.equal((await inbox(env,people.reader)).notifications.length,0);
 assert.equal((await call(env,'/api/notifications',null)).status,401);assert.equal((await call(env,'/api/notifications',people.outsider)).status,403);
 assert.equal((await call(env,'/api/notifications?before=bad')).status,400);
});
test('Attendance requests and both review decisions notify the correct people without GPS',async()=>{
 const env=await setup(),now=Date.now(),base={shiftId:'manual',version:0,startAt:now-3600000,endAt:now-1800000,reason:'Zapomenutý příchod'};
 assert.equal((await call(env,'/api/attendance/corrections',people.worker,'POST',{...base,id:'edit'})).status,200);assert.equal((await call(env,'/api/attendance/corrections',people.worker,'POST',{...base,id:'edit'})).status,200);
 assert.equal((await inbox(env,people.owner)).unread,1);assert.equal((await inbox(env,people.admin)).unread,1);assert.equal((await inbox(env)).unread,0);const target=(await inbox(env,people.owner)).notifications[0].target;assert.equal(target.page,'attendance');assert.equal(target.recordId,'edit');assert.equal(target.userId,people.worker.id);assert.match(target.month,/^\d{4}-\d{2}$/);
 assert.equal((await call(env,'/api/attendance/corrections/edit/review',people.admin,'POST',{decision:'approve'})).status,200);assert.equal((await inbox(env)).notifications[0].title,'Docházka: žádost schválena');
 const before=(await inbox(env)).unread;assert.equal((await call(env,'/api/attendance/corrections/edit/review',people.admin,'POST',{decision:'approve'})).status,409);assert.equal((await inbox(env)).unread,before);
 await call(env,'/api/attendance/corrections',people.worker,'POST',{id:'del',kind:'delete',shiftId:'manual',version:1,reason:'Duplicitní záznam'});await call(env,'/api/attendance/corrections/del/review',people.owner,'POST',{decision:'reject'});
 const data=await inbox(env);assert.equal(data.notifications.length,2);assert.ok(data.notifications.some(n=>n.title.includes('zamítnuta')));assert.ok(!JSON.stringify(data).match(/position|latitude|longitude|GPS/));assert.equal((await inbox(env,people.reader)).notifications.length,0);
});
test('Feature controls and per-user preferences work; disabling a module hides its notifications',async()=>{
 const env=await setup();await call(env,'/api/jobs/a',people.owner,'PUT',job());await call(env,'/api/notifications/preferences',people.worker,'PUT',{jobs:false,attendance:true});const prefs=await(await call(env,'/api/notifications/preferences',people.worker)).json();assert.deepEqual(prefs.preferences,{jobs:false,attendance:true,detailedPreview:true});assert.equal((await inbox(env)).unread,1);
 let f=await(await call(env,'/api/features')).json();await call(env,'/api/features',people.owner,'PUT',{features:{...f.features,jobs:false},version:f.featuresVersion});assert.equal((await inbox(env)).unread,0);
 f=await(await call(env,'/api/features')).json();await call(env,'/api/features',people.owner,'PUT',{features:{...f.features,notifications:false,jobs:true},version:f.featuresVersion});assert.equal((await call(env,'/api/notifications',people.worker)).status,403);await call(env,'/api/jobs/b',people.owner,'PUT',job());assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,1);
 assert.equal((await call(env,'/api/notifications/subscription',people.worker,'POST',{})).status,403);
});
test('RFC 8291 packet independently decrypts and RFC 8292 JWT verifies',async()=>{
 const {keys,env}=await credentials(),d=await device(),payload={title:'Závlahy',body:'Pouze obecná zpráva'},packet=await pushPacket({endpoint:d.value.endpoint,...d.value.keys},{publicKey:env.WEB_PUSH_PUBLIC_KEY,privateKey:env.WEB_PUSH_PRIVATE_KEY,subject:env.PUBLIC_APP_URL},payload);
 assert.equal(new Headers(packet.headers).has('topic'),false,'Apple must not receive the rejected optional Topic header');
 const bytes=packet.body,salt=bytes.slice(0,16),record=new DataView(bytes.buffer,bytes.byteOffset+16,4).getUint32(0),server=bytes.slice(21,86);assert.equal(record,4096);assert.equal(bytes[20],65);
 const peer=await crypto.subtle.importKey('raw',server,{name:'ECDH',namedCurve:'P-256'},false,[]),secret=await crypto.subtle.deriveBits({name:'ECDH',public:peer},d.keys.privateKey,256),enc=new TextEncoder();
 const hkdf=async(input,salt,info,n)=>crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},await crypto.subtle.importKey('raw',input,'HKDF',false,['deriveBits']),n*8);
 const info=new Uint8Array([...enc.encode('WebPush: info\0'),...pushBytes(d.value.keys.p256dh),...server]),ikm=await hkdf(secret,pushBytes(d.value.keys.auth),info,32),cek=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16),nonce=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce},await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']),bytes.slice(86)));assert.equal(plain.at(-1),2);assert.deepEqual(JSON.parse(new TextDecoder().decode(plain.slice(0,-1))),payload);
 const jwt=packet.headers.authorization.match(/vapid t=([^,]+)/)[1].split('.');assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,pushBytes(jwt[2]),enc.encode(jwt.slice(0,2).join('.'))),true);assert.equal(JSON.parse(new TextDecoder().decode(pushBytes(jwt[1]))).aud,'https://web.push.apple.com');
 for(const endpoint of ['http://web.push.apple.com/x','https://localhost/x','https://web.push.apple.com.evil.test/x','https://127.0.0.1/x','https://web.push.apple.com:8443/x','https://user:pass@web.push.apple.com/x'])assert.throws(()=>pushEndpoint(endpoint));
});
test('Subscriptions, concurrent delivery claims, retries, expired endpoints and logout detach are scoped',async()=>{
 const env=await setup(),c=await credentials(),d=await device();Object.assign(env,c.env);assert.equal((await call(env,'/api/notifications/subscription',people.worker,'POST',d.value)).status,200);
 const original=globalThis.fetch,sent=[];try{
  globalThis.fetch=async(url,options)=>{sent.push({url,options});return new Response('',{status:201});};
  // Direct mutations keep this test in control of draining instead of background ctx calls.
  env.sqlite.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,due_date,status,created_at,updated_at,created_by,updated_by) VALUES('a','Tajné jméno','','','worker-id','','','planned',?,?, 'owner-id','owner-id')").run(Date.now()+1,Date.now()+1);
  await Promise.all([dispatchNotifications(env),dispatchNotifications(env)]);assert.equal(sent.length,1);await dispatchNotifications(env);assert.equal(sent.length,1);
  assert.equal(env.sqlite.prepare("SELECT state FROM push_deliveries").get().state,'sent');assert.ok(!new TextDecoder().decode(sent[0].options.body).includes('Tajné'));
  env.sqlite.prepare("UPDATE jobs SET description='Změněno',version=version+1,updated_at=?").run(Date.now()+2);
  globalThis.fetch=async()=>new Response('',{status:503});await dispatchNotifications(env);assert.equal(env.sqlite.prepare("SELECT COUNT(*) AS n FROM push_deliveries WHERE state='pending'").get().n,1);
  env.sqlite.exec('UPDATE push_deliveries SET next_attempt_at=0');globalThis.fetch=async()=>new Response('',{status:410});await dispatchNotifications(env);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n,0);
  await call(env,'/api/notifications/subscription',people.worker,'POST',d.value);assert.equal((await(await call(env,'/api/notifications/subscription?endpoint='+encodeURIComponent(d.value.endpoint),people.reader)).json()).subscribed,false);
  await call(env,'/api/notifications/subscription?endpoint='+encodeURIComponent(d.value.endpoint),people.reader,'DELETE');assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n,1);
  await call(env,'/api/notifications/subscription?endpoint='+encodeURIComponent(d.value.endpoint),people.worker,'DELETE');assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n,0);
 }finally{globalThis.fetch=original;}
});
test('Service worker ignores legacy/raw titles but renders structured previews and clicks stay inside this app',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm'),handlers={},shown=[],opened=[],messages=[];
 const self={location:{origin:'https://zavlahy.test'},addEventListener:(type,handler)=>handlers[type]=handler,registration:{showNotification:async(title,options)=>shown.push({title,...options})},clients:{matchAll:async()=>[{url:'https://zavlahy.test/',postMessage:m=>messages.push(m),focus:async()=>{}}],openWindow:async url=>opened.push(url)}};
 runInNewContext(readFileSync('web/sw.js','utf8'),{self,URL});let pending;handlers.push({data:{json:()=>({title:'Tajné jméno',body:'Privátní adresa',url:'https://evil.test'})},waitUntil:p=>pending=p});await pending;
 assert.equal(shown[0].body,'Máte nové upozornění. Otevřete aplikaci.');assert.equal(shown[0].data.url,'/?notifications=1');assert.equal(messages[0].type,'notifications-refresh');
 handlers.push({data:{json:()=>({tag:'zavlahy-pause',body:'Privátní adresa'})},waitUntil:p=>pending=p});await pending;assert.match(shown[1].body,/Pauza trvá přes 30 minut/);assert.equal(shown[1].tag,'zavlahy-pause');assert.doesNotMatch(shown[1].body,/Privátní adresa/);
 handlers.push({data:{json:()=>({preview:{v:1,title:'Nová zakázka',body:'Servis · Jan Novák'},url:'https://evil.test'})},waitUntil:p=>pending=p});await pending;
 assert.equal(shown[2].title,'Nová zakázka');assert.equal(shown[2].body,'Servis · Jan Novák');assert.equal(shown[2].data.url,'/?notifications=1');
 handlers.push({data:{json:()=>({preview:{v:1,title:'A'.repeat(101),body:'Neplatné'}})},waitUntil:p=>pending=p});await pending;assert.equal(shown[3].body,'Máte nové upozornění. Otevřete aplikaci.');
 handlers.notificationclick({notification:{close(){},data:{url:'https://evil.test'}},waitUntil:p=>pending=p});await pending;assert.equal(messages.at(-1).type,'notifications-open');assert.equal(opened.length,0);
 self.clients.matchAll=async()=>[];handlers.notificationclick({notification:{close(){},data:{url:'https://evil.test'}},waitUntil:p=>pending=p});await pending;assert.deepEqual(opened,['/?notifications=1']);
});

test('Checklist reminder uses existing job notification scope and cannot remain after final completion',async()=>{
 const env=await setup();try{
  assert.equal((await call(env,'/api/jobs/qa-checklist',people.owner,'PUT',job({title:'QA checklist',address:'',dueDate:''}))).status,200);
  const id='qa-checklist-reminder',event='checklist:qa-checklist:2026-12-08',now=Date.now();
  const insert=env.sqlite.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) VALUES(?,?,?,'job_checklist','qa-checklist','QA checklist','QA evidence',?)");
  insert.run(id,event,people.worker.id,now);insert.run(id+'2',event,people.worker.id,now);
  assert.equal((await inbox(env,people.worker)).notifications.filter(n=>n.kind==='job_checklist').length,1);
  assert.equal((await inbox(env,people.reader)).notifications.filter(n=>n.kind==='job_checklist').length,0);
  env.sqlite.prepare("UPDATE jobs SET assigned_to=?,assigned_users='[]' WHERE id='qa-checklist'").run(people.admin.id);
  assert.equal((await inbox(env,people.worker)).notifications.filter(n=>n.kind==='job_checklist').length,0);
  env.sqlite.prepare("UPDATE jobs SET assigned_to=?,status='done' WHERE id='qa-checklist'").run(people.worker.id);
  assert.equal((await inbox(env,people.worker)).notifications.filter(n=>n.kind==='job_checklist').length,0);
 }finally{env.sqlite.close();}
});

test('Stock alert links target the authorised warehouse and exact balance, inventory, request or job',async()=>{
 const env=await setup();try{
  assert.equal((await call(env,'/api/stock/warehouses/qa-wh',people.owner,'PUT',{name:'QA sklad',kind:'other',responsibleId:people.owner.id,company:'both',active:true,version:0,operationId:crypto.randomUUID()})).status,200);
  assert.equal((await call(env,'/api/jobs/stock-job',people.owner,'PUT',job({title:'QA',address:'',dueDate:''}))).status,200);
  const fixtures=[['balance:qa-wh:mc_i_test','qa-wh',null,{page:'stock',warehouseId:'qa-wh',recordId:'mc_i_test',filter:'shortages'}],['inventory:qa-inv','qa-wh',null,{page:'stock',warehouseId:'qa-wh',recordId:'qa-inv',filter:'inventories'}],['request:qa-req','qa-wh',null,{page:'stock',warehouseId:'qa-wh',recordId:'qa-req',filter:'requests'}],['missing:qa-doc',null,'stock-job',{page:'jobs',jobId:'stock-job'}]];
  for(const [i,[resource,warehouse,jobId]] of fixtures.entries()){
   env.sqlite.prepare('INSERT INTO stock_alerts(id,warehouse_id,job_id,body,active,episode,updated_at) VALUES(?,?,?,?,1,?,?)').run(resource,warehouse,jobId,'QA','qa-ep-'+i,Date.now());
   env.sqlite.prepare("INSERT INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) VALUES(?,?,?,'stock_alert',?,'QA','QA',?)").run('qa-note-'+i,'qa-event-'+i,people.owner.id,resource,Date.now());
  }
  const list=(await inbox(env,people.owner)).notifications;
  for(const [resource,,,target] of fixtures)assert.deepEqual(list.find(n=>n.resourceId===resource)?.target,target);
  assert.ok(!(await inbox(env,people.reader)).notifications.some(n=>n.kind==='stock_alert'));
  env.sqlite.prepare("UPDATE stock_alerts SET active=0 WHERE id='balance:qa-wh:mc_i_test'").run();
  assert.ok(!(await inbox(env,people.owner)).notifications.some(n=>n.resourceId==='balance:qa-wh:mc_i_test'));
 }finally{env.sqlite.close();}
});

test('Current assigned job notification exposes explicit one-tap acceptance only until own response',async()=>{
 const env=await setup();try{
  const create=await call(env,'/api/jobs/ack',people.owner,'PUT',job({assignedTos:[people.worker.id,people.reader.id]}));assert.equal(create.status,200);
  const note=(await inbox(env)).notifications.find(n=>n.resourceId==='ack');
  assert.ok(note.handoffAction); const other=(await inbox(env,people.reader)).notifications.find(n=>n.resourceId==='ack');assert.ok(other.handoffAction);
  const detail=(await(await call(env,'/api/jobs/ack',people.worker)).json()).job;assert.equal(detail.handoffs.find(h=>h.userId===people.worker.id).version,note.handoffAction.version);
  const response=await call(env,'/api/jobs/ack/handoffs',people.worker,'POST',{...note.handoffAction,operationId:'notification-accept',status:'accepted',note:''});assert.equal(response.status,200);
  assert.equal((await inbox(env)).notifications.find(n=>n.resourceId==='ack').handoffAction,null);
  assert.ok((await inbox(env,people.reader)).notifications.find(n=>n.resourceId==='ack').handoffAction);
  const current=(await(await call(env,'/api/jobs/ack')).json()).job;assert.equal((await call(env,'/api/jobs/ack',people.owner,'PUT',job({version:current.version,description:'Nové zadání',assignedTos:[people.worker.id,people.reader.id]}))).status,200);
  const fresh=(await inbox(env)).notifications.filter(n=>n.resourceId==='ack');assert.equal(fresh.filter(n=>n.handoffAction).length,1);assert.notEqual(fresh.find(n=>n.handoffAction).handoffAction.revision,note.handoffAction.revision);
 }finally{env.sqlite.close();}
});

test('Detailed preview shows event and bounded subject only, in both supported languages',()=>{
 const row={preview_enabled:1,kind:'job_status',title:'Změna stavu zakázky',body:'PRIVATE 123 Kč · telefon · Hotovo',subject_name:'Jan Novák',job_type:'service',event_actor_name:'Test Technik'};
 assert.deepEqual(buildNotificationPreview(row),{v:1,title:'Zakázka dokončena',body:'Servis · Jan Novák · Test Technik'});
 assert.equal(buildNotificationPreview(row,'ro-MD').title,'Lucrare finalizată');
 assert.equal(buildNotificationPreview({...row,preview_enabled:0}),null);
 const safe=buildNotificationPreview({...row,title:'private 800 Kč',subject_name:'Jan 123456789',event_actor_name:'mail@example.org',job_type:'private address'});
 assert.equal(safe.title,'Změna stavu zakázky');assert.doesNotMatch(JSON.stringify(safe),/private|123456789|example|Kč/);
 const dispatch=buildNotificationPreview({preview_enabled:1,kind:'dispatch_message',title:'Dispečink',subject_name:'Test Technik',body:'soukromý text'});
 assert.equal(dispatch.title,'Nová zpráva v Dispečinku');assert.equal(dispatch.body,'Test Technik');
});
test('Web Push defaults to details for all accounts, and old clients preserve an explicit opt-out',async()=>{
 const env=await setup(),c=await credentials(),d=await device();Object.assign(env,c.env);
 const original=globalThis.fetch,sent=[];try{
  globalThis.fetch=async(url,options)=>{sent.push(options.body);return new Response('',{status:201});};
  assert.equal((await(await call(env,'/api/notifications/preferences',people.worker)).json()).preferences.detailedPreview,true);
  assert.equal((await call(env,'/api/notifications/preferences',people.reader)).status,200);
  assert.equal((await(await call(env,'/api/notifications/preferences',people.reader)).json()).preferences.detailedPreview,true);
  assert.equal((await call(env,'/api/notifications/preferences',people.worker,'PUT',{jobs:true,attendance:true})).status,200);
  assert.equal((await(await call(env,'/api/notifications/preferences',people.worker)).json()).preferences.detailedPreview,true);
  assert.equal((await call(env,'/api/notifications/preferences',people.worker,'PUT',{jobs:true,attendance:true,detailedPreview:'yes'})).status,400);
  assert.equal((await call(env,'/api/notifications/subscription',people.worker,'POST',d.value)).status,200);
  const jobInsert=env.sqlite.prepare("INSERT INTO jobs(id,title,description,address,customer_name,assigned_to,assigned_name,due_date,status,job_type,created_at,updated_at,created_by,updated_by) VALUES(?,'Tajný popis 123 Kč','Tajná poznámka','Tajná adresa','Jan Novák','worker-id','','','planned','service',?,?,'owner-id','owner-id')");
  jobInsert.run('detail-1',Date.now()+1,Date.now()+1);await dispatchNotifications(env);assert.equal(sent.length,1);
  async function decode(bytes){
   const salt=bytes.slice(0,16),server=bytes.slice(21,86),peer=await crypto.subtle.importKey('raw',server,{name:'ECDH',namedCurve:'P-256'},false,[]),secret=await crypto.subtle.deriveBits({name:'ECDH',public:peer},d.keys.privateKey,256),enc=new TextEncoder();
   const hkdf=async(input,salt,info,n)=>crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},await crypto.subtle.importKey('raw',input,'HKDF',false,['deriveBits']),n*8);
   const info=new Uint8Array([...enc.encode('WebPush: info\0'),...pushBytes(d.value.keys.p256dh),...server]),ikm=await hkdf(secret,pushBytes(d.value.keys.auth),info,32),cek=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16),nonce=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12),plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce},await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']),bytes.slice(86)));
   return JSON.parse(new TextDecoder().decode(plain.slice(0,-1)));
  }
  const one=await decode(sent[0]);assert.equal(one.preview.body,'Servis · Jan Novák');assert.doesNotMatch(JSON.stringify(one),/Tajný|Tajná|detail-1|123 Kč/);
  await call(env,'/api/notifications/preferences',people.worker,'PUT',{jobs:true,attendance:true,detailedPreview:false});await call(env,'/api/notifications/preferences',people.worker,'PUT',{jobs:true,attendance:true});assert.equal((await(await call(env,'/api/notifications/preferences',people.worker)).json()).preferences.detailedPreview,false);jobInsert.run('detail-2',Date.now()+1,Date.now()+1);await dispatchNotifications(env);assert.equal(sent.length,2);assert.equal((await decode(sent[1])).preview,undefined);
 }finally{globalThis.fetch=original;env.sqlite.close();}
});

test('EET alerts are scoped to managers, deduplicated and resolved once',async()=>{
 const {runEetAlerts}=await import('../worker/notifications.js');
 const env=await setup();
 await call(env,'/api/jobs/a',people.owner,'PUT',job());
 const result=await call(env,'/api/job-payments',people.owner,'POST',{operationId:'alert01',jobId:'a',payments:[{method:'cash',amountMinor:1000,date:'2026-01-03'}]});
 assert.ok(result.ok,await result.text());
 env.sqlite.exec("UPDATE eet_outbox SET created_at=created_at-600000");
 const now=Date.now()-100,profile=async(_,discipline)=>discipline==='irrigation'?{enabled:true,expires:now+28*86400000}:{enabled:false};
 const alerts=async person=>(await inbox(env,person)).notifications.filter(n=>n.kind==='eet_alert');
 for(const offset of [0,1])await runEetAlerts(env,now+offset,profile);
 assert.equal((await alerts(people.owner)).length,2);
 assert.equal((await alerts(people.worker)).length,0);
 env.sqlite.exec("INSERT INTO eet_submissions(op,kind,profile,amount,occurred,actor,reason,created,due,state,pok,confirmed) VALUES('alert01','sale','fake',1000,'2026-01-03T10:00:00+01:00','owner','demo',1,1,'confirmed','sample',1)");
 for(const offset of [2,3])await runEetAlerts(env,now+offset,profile);
 assert.equal((await alerts(people.owner)).length,3);
});
