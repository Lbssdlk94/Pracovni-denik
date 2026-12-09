import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment, people, request} from './fixtures.mjs';
import {interpretAssistant} from '../web/assistant-commands.js';
import {answerOffline} from '../web/assistant-offline.js';
import {DEFAULT_FEATURES} from '../web/features.js';
import {inquiryWriteDiscipline} from '../worker/inquiries.js';
import {INQUIRY_CONSENT,INQUIRY_REFERRERS} from '../web/inquiry-catalog.js';

// The whole inquiry suite is isolated; never send even synthetic contact/address data
// to external geocoding, email or other network services.
test.before(()=>test.mock.method(globalThis,'fetch',async()=>{throw new Error('External fetch disabled in isolated inquiry tests');}));
test.after(()=>test.mock.restoreAll());
const ctx={waitUntil:task=>Promise.resolve(task).catch(()=>{})};
const call=(env,path,person=people.owner,method='GET',value,extra)=>api(request(path,person,method,value,extra),env,ctx);
async function ok(response){assert.equal(response.status,200,await response.clone().text());return response.json();}
const day='2026-11-24';
const jpeg=new Uint8Array([255,216,255,219,0,1,2,3,4,5,6,7,8,9,10,11,12,13]);
async function setup(){const env=environment();await ok(await call(env,'/api/me'));for(const role of ['worker','admin','reader']){await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call(env,'/api/me',people[role]));}return env;}
async function challenge(env,age=5000){const data=await ok(await call(env,'/api/inquiries/public/challenge',null));env.sqlite.prepare('UPDATE inquiry_challenges SET issued_at=? WHERE id=?').run(Date.now()-age,data.challenge);return data.challenge;}
function payload(token,extra={}){return {firstName:'Jan',lastName:'Novák',phone:'+420 777 111 222',email:'jan.novak@example.com',street:'Zahradní 12',city:'Praha',zip:'110 00',category:'irrigation',serviceType:'service',description:'Závlaha na zahradě netěsní u ventilu.',preferredDate:'2026-12-01',extras:{area:'400 m2',water:'studna'},consent:true,clientToken:token,website:'',...extra};}
async function submit(env,extra={}){const token=extra.clientToken||crypto.randomUUID();const body=payload(token,{challenge:await challenge(env),...extra});delete body.clientToken;body.clientToken=token;const response=await call(env,'/api/inquiries/public',null,'POST',body);return {response,body,token};}

test('Veřejný formulář uloží poptávku, odmítne spam a nepustí čtení',async()=>{
 const env=await setup();
 assert.equal((await call(env,'/api/inquiries',null)).status,401);
 assert.equal((await call(env,'/api/inquiries',people.worker)).status,403);
 assert.equal((await call(env,'/api/inquiries',people.reader)).status,403);
 assert.equal((await call(env,'/api/inquiries',people.outsider)).status,403);
 const fast=await ok(await call(env,'/api/inquiries/public/challenge',null));
 assert.equal((await call(env,'/api/inquiries/public',null,'POST',payload(crypto.randomUUID(),{challenge:fast.challenge}))).status,400);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,0);
 const honey=await submit(env,{website:'https://spam.example'});
 assert.equal(honey.response.status,400);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,0);
 const cross=request('/api/inquiries/public',null,'POST',payload(crypto.randomUUID(),{challenge:await challenge(env)}),{origin:'https://evil.example','sec-fetch-site':'cross-site'});
 assert.equal((await api(cross,env,ctx)).status,403);
 const first=await submit(env);
 const created=await ok(first.response);
 assert.match(created.number,/^P-\d{4}-\d{4}$/);
 assert.equal(created.replayed,false);
 assert.ok(created.uploadToken);
 const replay=await ok(await call(env,'/api/inquiries/public',null,'POST',{clientToken:first.token}));
 assert.equal(replay.replayed,true);
 assert.equal(replay.number,created.number);
 assert.equal(replay.uploadToken,null);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,1);
 assert.equal((await call(env,'/api/inquiries/public/'+created.id,null)).status,404);
 const bad=new Request('https://zavlahy.test/api/inquiries/public/'+created.id+'/photos',{method:'PUT',headers:{'content-type':'image/jpeg','x-inquiry-upload':created.uploadToken,'x-zavlahy-request':'1'},body:new TextEncoder().encode('tohle neni fotografie!!')});
 assert.equal((await api(bad,env,ctx)).status,400);
 const good=new Request('https://zavlahy.test/api/inquiries/public/'+created.id+'/photos',{method:'PUT',headers:{'content-type':'image/jpeg','x-inquiry-upload':created.uploadToken,'x-zavlahy-request':'1','x-file-name':'misto.jpg'},body:jpeg});
 const photo=await ok(await api(good,env,ctx));
 const visible=await call(env,'/api/inquiries/'+created.id+'/photos/'+photo.id);
 assert.equal(visible.status,200);
 assert.equal(visible.headers.get('content-type'),'image/jpeg');
 assert.equal((await call(env,'/api/inquiries/'+created.id+'/photos/'+photo.id,null)).status,401);
 assert.equal((await call(env,'/api/inquiries/'+created.id+'/photos/'+photo.id,people.worker)).status,403);
 const detail=await ok(await call(env,'/api/inquiries/'+created.id));
 assert.equal(detail.inquiry.photos.length,1);
 assert.ok(detail.inquiry.events.some(event=>event.summary.includes('odeslal')));
 assert.equal(JSON.stringify(detail).includes('consent'),false);
 const notes=await ok(await call(env,'/api/notifications'));
 assert.ok(notes.notifications.some(item=>item.kind==='inquiry_new'&&item.resourceId===created.id));
 const workerNotes=await ok(await call(env,'/api/notifications',people.worker));
 assert.equal(workerNotes.notifications.some(item=>item.kind.startsWith('inquiry_')),false);
});

test('Správce filtruje, mění stav a neslučuje duplicitu automaticky',async()=>{
 const env=await setup();
 await ok(await call(env,'/api/customers/existing-novak',people.owner,'PUT',{version:0,name:'Jan Novák',email:'jan.novak@example.com',phones:[{id:'phone',label:'Mobil',number:'+420 777 111 222'}],addresses:[{id:'home',label:'Dům',address:'Jiná 1',city:'Brno'}]}));
 const older=await ok((await submit(env,{clientToken:crypto.randomUUID(),email:'starsí@example.com',phone:'+420 601 000 111',lastName:'Starší'})).response);
 const fresh=await ok((await submit(env)).response);
 const garden=await ok((await submit(env,{category:'garden',serviceType:'maintenance',email:'eva.garden@example.com',phone:'+420 602 000 222',firstName:'Eva',lastName:'Malá'})).response);
 let open=await ok(await call(env,'/api/inquiries'));
 assert.equal(open.inquiries[0].status,'new');
 assert.ok(open.inquiries.findIndex(item=>item.id===fresh.id)<open.inquiries.findIndex(item=>item.status!=='new'&&item.id===older.id)||open.inquiries.every(item=>item.status==='new'));
 const patched=await ok(await call(env,'/api/inquiries/'+older.id,people.owner,'PATCH',{version:1,status:'contacted',internalNote:'Voláno dopoledne.',assigneeId:people.admin.id}));
 assert.equal(patched.inquiry.status,'contacted');
 const again=await ok(await call(env,'/api/inquiries/'+older.id));
 assert.ok(again.inquiry.events.some(event=>event.summary.startsWith('Stav:')));
 const summary=await ok(await call(env,'/api/inquiries/summary'));
 assert.equal(summary.newCount,2);
 assert.equal(summary.latestNew.id,garden.id);
 assert.equal(summary.latestNew.firstName,'Eva');
 assert.equal(summary.latestNew.serviceLabel,'Údržba zahrady');
 assert.equal(Object.hasOwn(summary.latestNew,'internalNote'),false);
 assert.equal(Object.hasOwn(summary.latestNew,'email'),false);
 assert.equal((await call(env,'/api/inquiries/summary',people.worker)).status,403);
 assert.equal((await call(env,'/api/inquiries/summary',people.reader)).status,403);
 const filtered=await ok(await call(env,'/api/inquiries?category=garden'));
 assert.deepEqual(filtered.inquiries.map(item=>item.id),[garden.id]);
 open=await ok(await call(env,'/api/inquiries'));
 const order=open.inquiries.map(item=>item.id);
 assert.ok(order.indexOf(garden.id)<order.indexOf(older.id));
 assert.ok(order.indexOf(fresh.id)<order.indexOf(older.id));
 assert.equal(open.inquiries.some(item=>item.id===older.id),true);
 await ok(await call(env,'/api/inquiries/'+older.id,people.owner,'PATCH',{version:patched.inquiry.version,status:'archived'}));
 const closed=await ok(await call(env,'/api/inquiries?closed=1'));
 assert.ok(closed.inquiries.some(item=>item.id===older.id));
 assert.equal((await ok(await call(env,'/api/inquiries'))).inquiries.some(item=>item.id===older.id),false);
 const duplicate=await ok(await call(env,'/api/inquiries/'+fresh.id));
 assert.equal(duplicate.inquiry.customerId,null);
 assert.ok(duplicate.duplicates.customers.some(item=>item.id==='existing-novak'));
 const linked=await ok(await call(env,'/api/inquiries/'+fresh.id+'/link',people.owner,'POST',{version:duplicate.inquiry.version,customerId:'existing-novak'}));
 assert.equal(linked.inquiry.customerId,'existing-novak');
 assert.equal(linked.inquiry.jobId,null);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM customers WHERE deleted=0').get().n,1);
});

test('Převod založí zákazníka a zakázku jen jednou',async()=>{
 const env=await setup();
 const created=await ok((await submit(env,{email:'nova.poptavka@example.com',phone:'+420 603 000 333',firstName:'Petr',lastName:'Horák'})).response);
 const photo=await ok(await api(new Request('https://zavlahy.test/api/inquiries/public/'+created.id+'/photos',{method:'PUT',headers:{'content-type':'image/jpeg','x-inquiry-upload':created.uploadToken,'x-zavlahy-request':'1','x-file-name':'misto.jpg'},body:jpeg}),env,ctx));
 assert.equal(photo.replayed,false);
 const preview=await ok(await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{preview:true}));
 assert.equal(preview.preview,true);
 assert.equal(preview.suggestion.jobType,'service');
 const done=await ok(await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{version:1,mode:'new',acknowledgeDuplicates:false,job:preview.suggestion}));
 assert.equal(done.inquiry.status,'converted');
 assert.ok(done.jobId);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM gardens WHERE customer_id=? AND deleted=0').get(done.customerId).n,1);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM jobs WHERE id=? AND deleted=0').get(done.jobId).n,1);
 assert.equal((await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{version:done.inquiry.version,mode:'new',job:preview.suggestion})).status,409);
 assert.equal((await call(env,'/api/inquiries/'+created.id,people.worker)).status,403);
});

test('Asistent poptávky čte bez zápisu a převod čeká na potvrzení',async()=>{
 assert.equal(interpretAssistant('Kteří zákazníci čekají na servis?',day).intent,'jobs.selection');
 assert.equal(interpretAssistant('Kteří zákazníci čekají na servis?',day).params.kind,'service');
 assert.equal(interpretAssistant('Co máme dnes?',day).intent,'jobs.today');
 assert.equal(interpretAssistant('Jaká je další zakázka?',day).intent,'jobs.next');
 assert.equal(interpretAssistant('Ukonči práci.',day).intent,'jobs.work');
 assert.equal(interpretAssistant('Jedu na další zakázku.',day).intent,'jobs.depart');
 assert.equal(interpretAssistant('Máme nějaké nové poptávky?',day).intent,'inquiries.count');
 assert.equal(interpretAssistant('Kolik je nových?',day).intent,'inquiries.count');
 assert.equal(interpretAssistant('Kdo čeká na cenovou nabídku?',day).intent,'inquiries.open');
 assert.deepEqual(interpretAssistant('Kdo čeká na cenovou nabídku?',day).params.statuses,['quote_prep','quote_sent','awaiting']);
 assert.equal(interpretAssistant('Kterým zákazníkům jsme ještě nezavolali?',day).intent,'inquiries.open');
 assert.equal(interpretAssistant('Kterým zákazníkům jsme ještě nezavolali?',day).params.status,'new');
 assert.equal(interpretAssistant('Ukaž mi nové poptávky na závlahy.',day).params.category,'irrigation');
 assert.equal(interpretAssistant('Shrň poslední poptávku.',day).intent,'inquiries.detail');
 assert.equal(interpretAssistant('Co potřebujeme zjistit od tohoto zákazníka?',day).params.mode,'missing');
 assert.equal(interpretAssistant('Připrav odpověď zákazníkovi.',day).params.mode,'reply');
 assert.equal(interpretAssistant('Převeď tuto poptávku na zakázku.',day).intent,'inquiries.convert');
 assert.match(answerOffline({intent:'inquiries.count'}).reply,/Poptávky v zařízení nemám/);
 assert.match(answerOffline({intent:'inquiries.convert',text:'Převeď tuto poptávku na zakázku.'}).reply,/neukládám|nezměnilo/);
 const env=await setup();
 await ok((await submit(env,{email:'asistent.poptavka@example.com',phone:'+420 604 000 444',firstName:'Lucie',lastName:'Veselá',description:'Potřebujeme novou závlahu k terase a zdroji vody.'})).response);
 const worker=await ok(await call(env,'/api/assistant',people.worker,'POST',{text:'Máme nějaké nové poptávky?'}));
 assert.match(worker.reply,/správce/);
 const counted=await ok(await call(env,'/api/assistant',people.owner,'POST',{text:'Máme nějaké nové poptávky?'}));
 assert.match(counted.reply,/1/);
 assert.equal(counted.confirm,null);
 const draft=await ok(await call(env,'/api/assistant',people.owner,'POST',{text:'Připrav odpověď zákazníkovi.'}));
 assert.match(draft.reply,/neodeslal|Návrh/);
 assert.equal(draft.confirm,null);
 const proposed=await ok(await call(env,'/api/assistant',people.owner,'POST',{text:'Převeď tuto poptávku na zakázku.'}));
 assert.ok(proposed.confirm?.id);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM jobs WHERE deleted=0').get().n,0);
 const committed=await ok(await call(env,'/api/assistant',people.owner,'POST',{confirmId:proposed.confirm.id}));
 assert.match(committed.reply,/zakázk/i);
 assert.equal(env.sqlite.prepare("SELECT status FROM inquiries").get().status,'converted');
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM jobs WHERE deleted=0').get().n,1);
});

test('Převod zazimování a údržby zachová skutečný druh práce',async()=>{
 for(const [serviceType,category,jobType] of [['winterize','irrigation','blowout'],['maintenance','garden','maintenance']]){
  const env=await setup();
  try{
   const created=await ok((await submit(env,{serviceType,category})).response);
   const preview=await ok(await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{preview:true}));
   assert.equal(preview.suggestion.jobType,jobType);
   const done=await ok(await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{version:1,mode:'new',job:preview.suggestion}));
   assert.equal(env.sqlite.prepare('SELECT job_type FROM jobs WHERE id=?').get(done.jobId).job_type,jobType);
  }finally{env.sqlite.close();}
 }
});

test('Shared-workspace conversion with the All filter takes the inquiry discipline and requires an explicit choice for Both',async()=>{
 for(const category of ['irrigation','garden','both']){
  const env=await setup();
  try{
   const created=await ok((await submit(env,{category,serviceType:category==='garden'?'maintenance':'service'})).response);
   const db=env.sqlite,inst=db.prepare('SELECT instance_id FROM installation_state').get().instance_id;
   env.INSTALLATION_ID=inst;
   db.exec("INSERT INTO workspaces VALUES('pair','preparing',1,1,1)");
   db.prepare("INSERT INTO workspace_organizations VALUES('source-org','pair',?,'irrigation','Source')").run(inst);
   db.exec("INSERT INTO workspace_organizations VALUES('garden-org','pair','inst-test-garden','garden','Garden')");
   const owner=db.prepare('SELECT * FROM members WHERE user_id=?').get(people.owner.id);
   db.prepare("INSERT INTO workspace_identity_aliases VALUES(?,?,?,?,?,?,?,?, 'original')").run(inst,owner.user_id,owner.user_id,owner.role,owner.email,owner.name,owner.user_id,1);
   db.prepare("INSERT INTO workspace_member_grants VALUES(?,'source-org','owner')").run(owner.user_id);
   db.prepare("INSERT INTO member_disciplines VALUES(?,'irrigation')").run(owner.user_id);
   for(const org of ['source-org','garden-org'])db.prepare('INSERT INTO workspace_organization_policies VALUES(?,1,?,1,?,20,?)').run(org,Date.now()+86400000,JSON.stringify(DEFAULT_FEATURES),Date.now());
   db.exec("UPDATE workspaces SET state='active'");
   const headers={'x-work-discipline':'all'};
   const preview=await ok(await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{preview:true},headers));
   assert.deepEqual(preview.disciplines,category==='both'?['irrigation','garden']:[category]);
   assert.equal(preview.suggestion.discipline,category==='both'?null:category);
   if(category==='both'){
    const missing=await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{version:1,mode:'new',job:preview.suggestion},headers);
    assert.equal(missing.status,400);assert.match(await missing.text(),/vyberte obor/);
    assert.equal(db.prepare('SELECT version FROM inquiries WHERE id=?').get(created.id).version,1);
   }else{
    const denied=await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{version:1,mode:'new',job:{...preview.suggestion,discipline:category==='garden'?'irrigation':'garden'}},headers);
    assert.equal(denied.status,403);assert.equal(db.prepare('SELECT version FROM inquiries WHERE id=?').get(created.id).version,1);
   }
   const discipline=category==='both'?'garden':category;
   const converted=await ok(await call(env,'/api/inquiries/'+created.id+'/convert',people.owner,'POST',{version:1,mode:'new',job:{...preview.suggestion,discipline}},headers));
   assert.equal(db.prepare('SELECT discipline FROM jobs WHERE id=?').get(converted.jobId).discipline,discipline);
   assert.ok(db.prepare('SELECT 1 FROM customer_disciplines WHERE customer_id=? AND discipline=?').get(converted.customerId,discipline));
   const garden=db.prepare('SELECT garden_id FROM jobs WHERE id=?').get(converted.jobId).garden_id;
   assert.ok(db.prepare('SELECT 1 FROM garden_disciplines WHERE garden_id=? AND discipline=?').get(garden,discipline));
  }finally{env.sqlite.close();}
 }
});

test('Veřejné odeslání má limit osmi poptávek za hodinu',async()=>{
 const env=await setup();
 for(let i=0;i<8;i++)assert.equal((await submit(env,{email:`limit${i}@example.com`,phone:`+420 777 000 00${i}`})).response.status,200);
 assert.equal((await submit(env,{email:'limit9@example.com',phone:'+420 777 000 099'})).response.status,429);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,8);
});

test('Převod při oboru Vše vezme jednoznačný obor a u Obojí nabídne výběr',()=>{
 const fail=(status,message,extra)=>{const error=new Error(message);error.status=status;error.extra=extra;throw error;};
 const both={_workspace:{disciplines:['irrigation','garden']}};
 assert.equal(inquiryWriteDiscipline(both,{category:'irrigation'},'all',fail),'irrigation');
 assert.equal(inquiryWriteDiscipline(both,{category:'garden'},'',fail),'garden');
 assert.throws(()=>inquiryWriteDiscipline(both,{category:'both'},'all',fail),error=>error.status===409&&error.extra.choices.includes('garden'));
 assert.equal(inquiryWriteDiscipline(both,{category:'both'},'garden',fail),'garden');
 assert.equal(inquiryWriteDiscipline({}, {category:'irrigation'},'all',fail),'irrigation');
});



test('0.8.1 atomic claim, reminders and scoped statistics',async()=>{
 const {runInquiryReminders}=await import('../worker/inquiries.js');
 const env=await setup(),created=await ok((await submit(env)).response);
 // SQLite fixture has one connection; serialize batches as D1 does.
 const batch=env.DB.batch.bind(env.DB);let queue=Promise.resolve();env.DB.batch=items=>{const task=queue.then(()=>batch(items));queue=task.catch(()=>{});return task;};
 const now=Date.now();env.sqlite.prepare('UPDATE inquiries SET created_at=? WHERE id=?').run(now-20*60000,created.id);
 assert.ok((await runInquiryReminders(env,{now})).created>0);
 assert.equal((await runInquiryReminders(env,{now})).created,0);
 const results=await Promise.all([call(env,'/api/inquiries/'+created.id+'/claim',people.owner,'POST',{version:1}),call(env,'/api/inquiries/'+created.id+'/claim',people.admin,'POST',{version:1})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal((await runInquiryReminders(env,{now:now+3600000})).created,0);
 const detail=(await ok(await call(env,'/api/inquiries/'+created.id))).inquiry;
 assert.equal(detail.status,'claimed');assert.ok(detail.claimedAt);assert.equal(detail.events.filter(e=>e.kind==='claim').length,1);
 assert.equal((await call(env,'/api/inquiries/'+created.id,people.owner,'PATCH',{version:detail.version,status:'rejected'})).status,400);
 const stats=await ok(await call(env,'/api/inquiries/stats'));assert.equal(stats.stats.active,1);assert.equal(stats.stats.unclaimed,0);assert.ok(stats.stats.averageClaimMs>=20*60000);
 assert.equal((await call(env,'/api/inquiries/stats',people.reader)).status,403);
 assert.equal((await ok(await call(env,'/api/inquiries/stats?category=garden'))).stats.total,0);
});
test('0.8.1 secure ingress retries without duplicating and logs no personal payload',async()=>{
 const env=await setup();env.INQUIRY_INGRESS_TOKEN='test-only-'.repeat(6);
 const token=crypto.randomUUID(),data={...payload(token),source:'drzavlaha.cz',consentText:INQUIRY_CONSENT};
 const headers={'authorization':'Bearer '+env.INQUIRY_INGRESS_TOKEN,'idempotency-key':token};
 assert.equal((await call(env,'/api/inquiries/ingress',null,'POST',data)).status,401);
 const first=await ok(await call(env,'/api/inquiries/ingress',null,'POST',data,headers));
 const again=await ok(await call(env,'/api/inquiries/ingress',null,'POST',data,headers));assert.equal(again.id,first.id);assert.equal(again.replayed,true);assert.equal(first.uploadToken,undefined);
 assert.equal((await call(env,'/api/inquiries/ingress',null,'POST',{...data,firstName:'Changed'},headers)).status,409);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,1);
 const errors=await ok(await call(env,'/api/inquiries/ingress-errors'));assert.ok(errors.errors.length>=2);assert.equal(JSON.stringify(errors).includes(data.email),false);
});
test('0.8.1 manual inquiries share claim workflow without copied records',async()=>{
 const env=await setup();
 await ok(await call(env,'/api/inquiries/manual-one',people.owner,'PUT',{name:'Ruční kontakt',phone:'777111333',description:'Servis',discipline:'irrigation',version:0}));
 const list=await ok(await call(env,'/api/inquiries'));const row=list.inquiries.find(r=>r.id==='manual-one');assert.equal(row.origin,'manual');
 const claimed=await ok(await call(env,'/api/inquiries/manual-one/claim',people.owner,'POST',{version:row.version}));assert.equal(claimed.inquiry.status,'claimed');
 const detail=await ok(await call(env,'/api/inquiries/manual-one/workflow'));assert.equal(detail.inquiry.events.length,1);
 assert.equal(env.sqlite.prepare("SELECT COUNT(*) n FROM inquiries WHERE id='manual-one'").get().n,0);
 const converted=await ok(await call(env,'/api/inquiries/manual-one/convert',people.owner,'POST',{version:claimed.inquiry.version,mode:'new',job:{title:'Ruční poptávka – servis',jobType:'service',assignedTo:people.owner.id}}));assert.equal(converted.inquiry.status,'converted');assert.ok(converted.inquiry.customerId);assert.ok(converted.inquiry.jobId);
 const retry=await call(env,'/api/inquiries/manual-one/convert',people.owner,'POST',{version:claimed.inquiry.version,mode:'new',job:{title:'Ruční poptávka – servis'}});assert.equal(retry.status,409);assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM jobs WHERE customer_id=?').get(converted.inquiry.customerId).n,1);
});

test('0.8.1 empty email never suggests unrelated customers; reminders can be disabled',async()=>{
 const {runInquiryReminders}=await import('../worker/inquiries.js');const env=await setup();
 await ok(await call(env,'/api/customers/unrelated',people.owner,'PUT',{version:0,name:'Jiná osoba',email:'',phones:[{id:'p',number:'777999111'}],addresses:[]}));
 await ok(await call(env,'/api/inquiries/no-email',people.owner,'PUT',{name:'Bez emailu',phone:'777111222',description:'Servisní požadavek',version:0}));
 assert.equal((await ok(await call(env,'/api/inquiries/no-email/workflow'))).duplicates.customers.length,0);
 const settings={enabled:false,repeatMinutes:5,escalateMinutes:15,escalateRepeatMinutes:5};
 assert.equal((await call(env,'/api/inquiries/reminders',people.worker,'PUT',{version:0,settings})).status,403);
 await ok(await call(env,'/api/inquiries/reminders',people.owner,'PUT',{version:0,settings}));
 assert.equal((await runInquiryReminders(env,{now:Date.now()+3600000})).created,0);
 assert.equal((await call(env,'/api/inquiries/reminders',people.owner,'PUT',{version:0,settings})).status,409);
});

test('Website referral is independent of transport source, filters and conversion statistics',async()=>{
 const env=await setup();try{
  env.INQUIRY_INGRESS_TOKEN='test-only-'.repeat(6);
  const receive=async(extra={},token=crypto.randomUUID())=>call(env,'/api/inquiries/ingress',null,'POST',{...payload(token),source:'drzavlaha.cz',consentText:INQUIRY_CONSENT,...extra},{authorization:'Bearer '+env.INQUIRY_INGRESS_TOKEN,'idempotency-key':token});
  const a=await ok(await receive({email:'',street:'',zip:'',city:'Dobříš',extras:{referrer:'Google'},description:'Služba: Servis\nLokalita (jak ji zadal zákazník): Dobříš\nJak nás našel: Doporučení\nPoznámka: bez poznámky'}));
  const b=await ok(await receive({phone:'+420 603 111 222',email:'b@example.test',extras:{},description:'Služba: Servis\nLokalita (jak ji zadal zákazník): Dobříš\nJak nás našel: Google\nPoznámka: bez poznámky'}));
  const c=await ok(await receive({phone:'+420 603 111 223',email:'c@example.test',extras:{referrer:'Doporučení'}}));
  const unknown=await ok(await receive({phone:'+420 603 111 224',email:'d@example.test',extras:{},description:'Poznámka volně zadaná zákazníkem.'}));
  const detail=(await ok(await call(env,'/api/inquiries/'+a.id))).inquiry;assert.equal(detail.source,'drzavlaha.cz');assert.equal(detail.referrer,'Google');assert.equal(detail.extras.referrer,'Google');assert.equal(detail.email,'');assert.equal(detail.street,'');assert.equal(detail.address,'Dobříš');
  assert.equal((await ok(await call(env,'/api/inquiries/'+b.id))).inquiry.referrer,'Google');
  assert.equal(env.sqlite.prepare('SELECT consent_text FROM inquiries WHERE id=?').get(a.id).consent_text,INQUIRY_CONSENT);
  assert.equal((await receive({extras:{referrer:'neznámá hodnota'}})).status,400);
  assert.equal((await receive({email:'wrong-email'})).status,400);
  assert.equal((await receive({consentText:undefined})).status,400);
  assert.equal((await receive({consentText:'  \n   '})).status,400);
  assert.equal((await receive({consent:false})).status,400);
  const ordinary=await ok((await submit(env,{phone:'+420 603 111 225',email:'public@example.test',description:'Služba: Servis\nJak nás našel: Google\nPoznámka: nic'})).response);
  assert.equal((await ok(await call(env,'/api/inquiries/'+ordinary.id))).inquiry.referrer,null);
  const filter=await ok(await call(env,'/api/inquiries?referrer=Google'));assert.deepEqual(filter.inquiries.map(x=>x.id).sort(),[a.id,b.id].sort());
  const unknownList=await ok(await call(env,'/api/inquiries?referrer=unknown'));assert.deepEqual(unknownList.inquiries.map(x=>x.id),[unknown.id]);
  assert.equal((await call(env,'/api/inquiries?referrer=Google',people.worker)).status,403);
  const preview=await ok(await call(env,'/api/inquiries/'+a.id+'/convert',people.owner,'POST',{preview:true}));const done=await ok(await call(env,'/api/inquiries/'+a.id+'/convert',people.owner,'POST',{version:1,mode:'new',acknowledgeDuplicates:false,job:preview.suggestion}));assert.equal(done.inquiry.status,'converted');assert.equal(done.inquiry.referrer,'Google');
  const stats=await ok(await call(env,'/api/inquiries/stats'));
  assert.deepEqual(stats.referrers.find(r=>r.referrer==='Google'),{referrer:'Google',total:2,won:1,successRate:0.5});
  assert.deepEqual(stats.referrers.find(r=>r.referrer==='Doporučení'),{referrer:'Doporučení',total:1,won:0,successRate:0});
  assert.equal(stats.referrers.find(r=>r.referrer===null).total,1);
  assert.equal(stats.sources.find(r=>r.source==='drzavlaha.cz').total,4);
  assert.equal((await ok(await call(env,'/api/inquiries/stats?referrer=Google'))).stats.total,2);
  assert.equal((await ok(await call(env,'/api/inquiries?closed=1&referrer=Google'))).inquiries[0].id,a.id);
  const retryToken=crypto.randomUUID();const original=await ok(await receive({extras:{referrer:'Jiné'}},retryToken));assert.equal((await ok(await receive({extras:{referrer:'Jiné'}},retryToken))).id,original.id);assert.equal((await receive({extras:{referrer:'Google'}},retryToken)).status,409);
  for(const referrer of INQUIRY_REFERRERS){const r=await ok(await receive({extras:{referrer}}));assert.equal((await ok(await call(env,'/api/inquiries/'+r.id))).inquiry.referrer,referrer);}
 }finally{env.sqlite.close();}
});

test('Already received legacy website retry remains idempotent while fresh submissions require a notice',async()=>{
 const env=await setup();try{
  env.INQUIRY_INGRESS_TOKEN='test-only-'.repeat(6);
  const token=crypto.randomUUID(),raw={...payload(token),source:'drzavlaha.cz'},headers={authorization:'Bearer '+env.INQUIRY_INGRESS_TOKEN,'idempotency-key':token};
  const accepted=await ok(await call(env,'/api/inquiries/ingress',null,'POST',{...raw,consentText:INQUIRY_CONSENT},headers));
  // Reconstruct the normalized payload hash from the previous release only for a synthetic historical fixture.
  const normalized={firstName:raw.firstName,lastName:raw.lastName,company:'',phone:raw.phone,phoneKey:'777111222',email:raw.email,emailKey:raw.email,street:raw.street,city:raw.city,zip:raw.zip,address:[raw.street,raw.zip,raw.city].join(', '),latitude:null,longitude:null,category:raw.category,serviceType:raw.serviceType,description:raw.description,preferredDate:raw.preferredDate,extras:raw.extras,clientToken:token};
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(normalized)))),n=>n.toString(16).padStart(2,'0')).join('');
  env.sqlite.prepare('UPDATE inquiries SET payload_hash=? WHERE id=?').run(digest,accepted.id);
  const retry=await ok(await call(env,'/api/inquiries/ingress',null,'POST',raw,headers));assert.equal(retry.id,accepted.id);assert.equal(retry.replayed,true);
  assert.equal((await call(env,'/api/inquiries/ingress',null,'POST',{...raw,description:'Změněná poznámka'},headers)).status,409);
  assert.equal((await call(env,'/api/inquiries/ingress',null,'POST',raw,{...headers,'idempotency-key':crypto.randomUUID()})).status,400);
  assert.equal((await submit(env,{email:'',street:''})).response.status,400);
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,1);
 }finally{env.sqlite.close();}
});


test('Website consent notice is stored verbatim with original received timestamp and replay preserves evidence',async()=>{
 const env=await setup();try{
  env.INQUIRY_INGRESS_TOKEN='test-only-'.repeat(6);
  const token=crypto.randomUUID(),notice='Souhlasím se zpracováním osobních údajů za účelem zpracování poptávky.\n  Více informací v zásadách. ';
  const body={...payload(token,{email:'',street:'',city:'Dobříš'}),source:'drzavlaha.cz',consentText:notice};
  const headers={authorization:'Bearer '+env.INQUIRY_INGRESS_TOKEN,'idempotency-key':token};
  const from=Date.now(),created=await ok(await call(env,'/api/inquiries/ingress',null,'POST',body,headers)),to=Date.now();
  const read=()=>env.sqlite.prepare('SELECT consent_text,created_at,updated_at FROM inquiries WHERE id=?').get(created.id);
  const first=read();assert.equal(first.consent_text,notice);assert.ok(first.created_at>=from&&first.created_at<=to);assert.equal(first.updated_at,first.created_at);
  const again=await ok(await call(env,'/api/inquiries/ingress',null,'POST',body,headers));assert.equal(again.id,created.id);assert.equal(again.replayed,true);assert.deepEqual(read(),first);
  assert.equal((await call(env,'/api/inquiries/ingress',null,'POST',{...body,consentText:notice.trim()},headers)).status,409);
  const canonical=await ok((await submit(env,{consentText:notice,email:'public@example.test'})).response);
  assert.equal(env.sqlite.prepare('SELECT consent_text FROM inquiries WHERE id=?').get(canonical.id).consent_text,INQUIRY_CONSENT);
  assert.equal((await submit(env,{consent:false})).response.status,400);
  for(const extra of [{consent:false},{consentText:''},{consentText:'  '},{consentText:42},{consentText:null},{consentText:undefined}]){
   const id=crypto.randomUUID();
   assert.equal((await call(env,'/api/inquiries/ingress',null,'POST',{...body,...extra},{...headers,'idempotency-key':id})).status,400);
  }
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM inquiries').get().n,2);
  assert.deepEqual(read(),first);
 }finally{env.sqlite.close();}
});
