import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {dispatchScheduledMessages,dispatchAttachmentKey} from '../worker/dispatch.js';
import {environment, people, request} from './fixtures.mjs';
import {DEFAULT_FEATURES} from '../web/features.js';

const ctx = {waitUntil:task=>task.catch(()=>{})};
const call = (env, path, person, method='GET', value, extra)=>api(request(path, person, method, value, extra), env, ctx);

test('Dispatch stays available even when the company tries to disable it', async()=>{
  const env = environment();
  try{
    await call(env, '/api/me', people.owner);
    await call(env, '/api/invitations', people.owner, 'POST', {email:people.worker.email, role:'worker'});
    await call(env, '/api/me', people.worker);
    const team = {id:'team', title:'Test', memberIds:[people.worker.id]};
    const created = await call(env, '/api/dispatch/conversations', people.owner, 'POST', team);
    assert.equal(created.status, 200, await created.clone().text());
    const message = await call(env, '/api/dispatch/conversations/team/messages', people.owner, 'POST', {id:'m1', text:'Ahoj'});
    assert.equal(message.status, 200, await message.clone().text());
    const disabled = await call(env, '/api/features', people.owner, 'PUT', {version:0, features:{...DEFAULT_FEATURES, dispatch:false}});
    assert.equal(disabled.status, 200, await disabled.clone().text());
    assert.equal((await disabled.clone().json()).features.dispatch, true);
    assert.equal((await call(env, '/api/dispatch/conversations', people.owner)).status, 200);
  }finally{env.sqlite.close();}
});

test('Dispatch 0.4.0: direct message, unread count, read receipt and notification', async()=>{
  const env=environment();
  const ok=async response=>{assert.equal(response.status,200,await response.clone().text());return response.json();};
  const base='/api/dispatch/conversations';
  try{
    await ok(await call(env,'/api/me',people.owner));
    await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'}));
    await ok(await call(env,'/api/me',people.worker));
    const {conversation}=await ok(await call(env,base+'/direct',people.owner,'POST',{peerId:people.worker.id}));
    const path=base+'/'+conversation.id;
    await ok(await call(env,path+'/messages',people.owner,'POST',{id:'dispatch-release-msg',text:'Zakázka platí.'}));
    await ok(await call(env,path+'/messages',people.owner,'POST',{id:'dispatch-release-msg',text:'Zakázka platí.'}));
    assert.equal((await ok(await call(env,base+'/unread',people.worker))).unreadCount,1);
    assert.equal((await ok(await call(env,base+'/unread',people.owner))).unreadCount,0);
    const inbox=await ok(await call(env,'/api/notifications',people.worker));
    assert.equal(inbox.notifications.filter(n=>n.kind==='dispatch_message'&&n.resourceId==='dispatch-release-msg').length,1);
    await ok(await call(env,path+'/read',people.worker,'POST',{messageIds:['dispatch-release-msg']}));
    assert.equal((await ok(await call(env,base+'/unread',people.worker))).unreadCount,0);
    const history=await ok(await call(env,path+'/messages',people.owner));
    assert.equal(history.messages[0].readCount,1);
  }finally{env.sqlite.close();}
});

test('Dispatch 0.5.0 shares live job cards only with users who can access the job',async()=>{
 const env=environment(),base='/api/dispatch/conversations';
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call(env,'/api/me',people.owner));
  for(const role of ['worker','reader']){
   await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));
   await ok(await call(env,'/api/me',people[role]));
  }
  await ok(await call(env,'/api/gardens',people.owner,'POST',{id:'dispatch-garden',name:'Zahrada',address:'Blatná',notes:''}));
  await ok(await call(env,'/api/jobs/dispatch-job',people.owner,'PUT',{version:0,title:'Soukromá zakázka',gardenId:'dispatch-garden',address:'Blatná',assignedTo:people.worker.id,dueDate:'2027-01-15',status:'planned'}));
  await ok(await call(env,base,people.owner,'POST',{id:'dispatch-group',title:'Tým',memberIds:[people.worker.id,people.reader.id]}));
  const path=base+'/dispatch-group';
  assert.ok((await ok(await call(env,path+'/jobs',people.owner))).jobs.some(j=>j.id==='dispatch-job'));
  assert.ok(!(await ok(await call(env,path+'/jobs',people.reader))).jobs.some(j=>j.id==='dispatch-job'));
  const payload={id:'shared-job',text:'',jobId:'dispatch-job'};
  await ok(await call(env,path+'/messages',people.owner,'POST',payload));
  await ok(await call(env,path+'/messages',people.owner,'POST',payload));
  const worker=await ok(await call(env,path+'/messages',people.worker));
  assert.equal(worker.messages.length,1);assert.equal(worker.messages[0].job.id,'dispatch-job');
  const reader=await ok(await call(env,path+'/messages',people.reader));
  assert.equal(reader.messages[0].jobUnavailable,true);assert.equal(reader.messages[0].job,undefined);
  assert.ok(!JSON.stringify(reader).includes('Soukromá zakázka'));
  assert.equal((await call(env,path+'/messages',people.reader,'POST',{id:'forbidden-job',text:'Test',jobId:'dispatch-job'})).status,404);
  assert.equal((await call(env,path+'/messages',people.owner,'POST',{id:'forged-job',text:'[dispatch-job:v1:dispatch-job]\nTest'})).status,400);
  env.sqlite.prepare("UPDATE jobs SET deleted=1 WHERE id=?").run('dispatch-job');
  assert.equal((await ok(await call(env,path+'/messages',people.worker))).messages[0].jobUnavailable,true);
 }finally{env.sqlite.close();}
});

test('Dispatch 0.5.1 and 0.5.2: manager decision and explicit idempotent acknowledgement',async()=>{
 const env=environment(),base='/api/dispatch/conversations';
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call(env,'/api/me',people.owner));
  for(const role of ['worker','reader']){
   await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));
   await ok(await call(env,'/api/me',people[role]));
  }
  await ok(await call(env,'/api/gardens',people.owner,'POST',{id:'ack-garden',name:'Zahrada',address:'Blatná',notes:''}));
  await ok(await call(env,'/api/jobs/ack-job',people.owner,'PUT',{version:0,title:'Výjezd',gardenId:'ack-garden',address:'Blatná',assignedTo:people.worker.id,dueDate:'2027-01-15',status:'planned'}));
  await ok(await call(env,base,people.owner,'POST',{id:'ack-group',title:'Tým',memberIds:[people.worker.id,people.reader.id]}));
  const path=base+'/ack-group',msg=path+'/messages',ack=msg+'/decision/acknowledge';
  const payload={id:'decision',text:'Sraz v sedm.',jobId:'ack-job',jobDecision:'confirmed'};
  assert.equal((await call(env,msg,people.worker,'POST',payload)).status,403);
  const sent=(await ok(await call(env,msg,people.owner,'POST',payload))).message;
  assert.equal(sent.jobDecision,'confirmed');
  assert.equal(sent.acknowledgements.length,1);
  assert.equal(sent.acknowledgements[0].userId,people.worker.id);
  assert.equal(sent.acknowledgements[0].acknowledgedAt,null);
  await ok(await call(env,path+'/read',people.worker,'POST',{messageIds:['decision']}));
  const read=(await ok(await call(env,msg,people.worker))).messages[0];
  assert.equal(read.acknowledgedAt,null);
  assert.equal(read.canAcknowledge,true);
  assert.equal(read.acknowledgements,undefined);
  assert.equal((await call(env,ack,people.owner,'POST',{})).status,403);
  assert.equal((await call(env,ack,people.reader,'POST',{})).status,403);
  const first=(await ok(await call(env,ack,people.worker,'POST',{userId:people.reader.id}))).message;
  assert.ok(first.acknowledgedAt>0);
  const second=(await ok(await call(env,ack,people.worker,'POST',{}))).message;
  assert.equal(second.acknowledgedAt,first.acknowledgedAt);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM dispatch_acknowledgements').get().n,1);
  const history=(await ok(await call(env,msg,people.owner))).messages[0];
  assert.equal(history.acknowledgements[0].acknowledgedAt,first.acknowledgedAt);
  await ok(await call(env,msg,people.owner,'POST',{id:'plain',text:'Ahoj'}));
  assert.equal((await call(env,msg+'/plain/acknowledge',people.worker,'POST',{})).status,403);
  env.sqlite.prepare('UPDATE jobs SET deleted=1 WHERE id=?').run('ack-job');
  assert.equal((await call(env,ack,people.worker,'POST',{})).status,403);
 }finally{env.sqlite.close();}
});

test('Dispatch 0.6.0: urgent announcements require manager role and explicit acknowledgement',async()=>{
 const env=environment(),base='/api/dispatch/conversations';
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call(env,'/api/me',people.owner));
  for(const role of ['worker','reader']){
   await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));
   await ok(await call(env,'/api/me',people[role]));
  }
  await ok(await call(env,base,people.owner,'POST',{id:'urgent-team',title:'Tým',memberIds:[people.worker.id]}));
  const path=base+'/urgent-team',msg=path+'/messages',ack=msg+'/urgent-1/acknowledge';
  const payload={id:'urgent-1',text:'Dnes nevyjíždějte.',urgent:true};
  assert.equal((await call(env,msg,people.worker,'POST',payload)).status,403);
  assert.equal((await call(env,msg,people.worker,'POST',{id:'forged',text:'[dispatch-urgent:v1]\nTest'})).status,400);
  assert.equal((await call(env,msg,people.owner,'POST',{...payload,urgent:'true'})).status,400);
  const sent=(await ok(await call(env,msg,people.owner,'POST',payload))).message;
  assert.equal(sent.urgent,true);assert.equal(sent.text,payload.text);
  assert.equal(sent.acknowledgements.length,1);
  await ok(await call(env,msg,people.owner,'POST',payload));
  const notice=env.sqlite.prepare("SELECT title,body FROM notifications WHERE resource_id=? AND user_id=?").get(payload.id,people.worker.id);
  assert.equal(notice.title,'Urgentní Dispečink');assert.ok(!notice.body.includes(payload.text));
  await ok(await call(env,path+'/read',people.worker,'POST',{messageIds:[payload.id]}));
  const read=(await ok(await call(env,msg,people.worker))).messages[0];
  assert.equal(read.urgent,true);assert.equal(read.acknowledgedAt,null);
  assert.equal((await call(env,ack,people.reader,'POST',{})).status,404);
  assert.equal((await call(env,ack,people.owner,'POST',{})).status,403);
  const a=(await ok(await call(env,ack,people.worker,'POST',{}))).message;
  const b=(await ok(await call(env,ack,people.worker,'POST',{}))).message;
  assert.ok(a.acknowledgedAt>0);assert.equal(a.acknowledgedAt,b.acknowledgedAt);
  assert.equal((await ok(await call(env,msg,people.owner))).messages[0].acknowledgements[0].acknowledgedAt,a.acknowledgedAt);
 }finally{env.sqlite.close();}
});

test('Dispatch 0.6.1: scheduled delivery, cancellation, permissions and deduplication',async()=>{
 const env=environment(),base='/api/dispatch/conversations';
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call(env,'/api/me',people.owner));
  await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'}));
  await ok(await call(env,'/api/me',people.worker));
  await ok(await call(env,base,people.owner,'POST',{id:'schedule-team',title:'Tým',memberIds:[people.worker.id]}));
  const path=base+'/schedule-team',msg=path+'/messages',scheduled=path+'/scheduled',sendAt=Date.now()+3600000;
  const payload={id:'scheduled-one',text:'Ranní výjezd.',urgent:true,sendAt};
  assert.equal((await call(env,msg,people.worker,'POST',{...payload,urgent:false})).status,403);
  assert.equal((await call(env,msg,people.owner,'POST',{...payload,sendAt:Date.now()-1})).status,400);
  assert.equal((await ok(await call(env,msg,people.owner,'POST',payload))).scheduled.state,'pending');
  await ok(await call(env,msg,people.owner,'POST',payload));
  assert.equal((await ok(await call(env,msg,people.worker))).messages.length,0);
  assert.equal((await call(env,scheduled,people.worker)).status,403);
  assert.equal((await dispatchScheduledMessages(env,sendAt-1)).sent,0);
  await ok(await call(env,msg,people.owner,'POST',{...payload,id:'scheduled-cancelled'}));
  await ok(await call(env,scheduled+'/scheduled-cancelled',people.owner,'DELETE'));
  assert.equal((await dispatchScheduledMessages(env,sendAt)).sent,1);
  assert.equal((await dispatchScheduledMessages(env,sendAt+1)).sent,0);
  const history=(await ok(await call(env,msg,people.worker))).messages;
  assert.equal(history.length,1);assert.equal(history[0].id,payload.id);assert.equal(history[0].urgent,true);
  const list=(await ok(await call(env,scheduled,people.owner))).scheduled;
  assert.equal(list.find(x=>x.id===payload.id).state,'sent');
  assert.equal(list.find(x=>x.id==='scheduled-cancelled').state,'cancelled');
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM notifications WHERE resource_id=? AND user_id=?").get(payload.id,people.worker.id).n,1);
 }finally{env.sqlite.close();}
});

test('Dispatch 0.7.0: private attachments, file-only send, retries, and validation',async()=>{
 const env=environment(),base='/api/dispatch/conversations';
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call(env,'/api/me',people.owner));
  for(const role of ['worker','reader']){
   await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));
   await ok(await call(env,'/api/me',people[role]));
  }
  await ok(await call(env,base,people.owner,'POST',{id:'file-team',title:'Tým',memberIds:[people.worker.id]}));
  const msg=base+'/file-team/messages',download=msg+'/file-1/attachment';
  const data=btoa('%PDF-1.7\nTest'),attachment={name:'Dokument.pdf',mimeType:'application/pdf',data};
  const payload={id:'file-1',text:'',attachment};
  const sent=(await ok(await call(env,msg,people.worker,'POST',payload))).message;
  assert.equal(sent.text,'');assert.equal(sent.attachment.name,attachment.name);assert.equal(sent.attachment.data,undefined);
  await ok(await call(env,msg,people.worker,'POST',payload));
  const history=(await ok(await call(env,msg,people.owner))).messages;
  assert.equal(history.length,1);assert.equal(history[0].attachment.size,atob(data).length);
  assert.equal((await ok(await call(env,download,people.owner))).attachment.data,data);
  assert.equal((await call(env,download,people.reader)).status,404);
  const stored=env.sqlite.prepare('SELECT body FROM dispatch_messages WHERE id=?').get('file-1');
  assert.ok(env.objects.has(dispatchAttachmentKey('file-1',stored.body)));
  assert.equal(env.objects.size,1);
  assert.equal((await call(env,msg,people.worker,'POST',{...payload,id:'wrong-type',attachment:{...attachment,data:btoa('not a PDF')}})).status,400);
  assert.equal((await call(env,msg,people.worker,'POST',{...payload,id:'unsafe-name',attachment:{...attachment,name:'../test.pdf'}})).status,400);
  assert.equal((await call(env,msg,people.owner,'POST',{...payload,id:'scheduled-file',sendAt:Date.now()+3600000})).status,400);
  assert.equal((await call(env,msg,people.worker,'POST',{...payload,id:'file-forged',text:'[dispatch-file:v1:abc]\nFake',attachment:null})).status,400);
  assert.equal((await call(env,msg,people.worker,'POST',{...payload,text:'Změněná zpráva'})).status,409);
 }finally{env.sqlite.close();}
});

test('Dispatch 0.8 reactions, replies, pins and search share conversation permissions', async()=>{
 const env=environment(), base='/api/dispatch/conversations';
 async function ok(path, person, payload){
  const res=await call(env,path,person,payload?'POST':'GET',payload);
  assert.equal(res.status,200,await res.clone().text());
  return res.json();
 }
 try{
  await ok('/api/me',people.owner);
  await ok('/api/invitations',people.owner,{email:people.worker.email,role:'worker'});
  await ok('/api/me',people.worker);
  await ok(base,people.owner,{id:'workchat',title:'Výjezd',memberIds:[people.worker.id]});
  const thread=base+'/workchat', messages=thread+'/messages';
  await ok(messages,people.owner,{id:'original',text:'Adresa zakázky'});
  const reply=await ok(messages,people.worker,{id:'reply',text:'Dorazím',replyTo:'original'});
  assert.equal(reply.message.replyTo.id,'original');
  const reaction=await ok(messages+'/original/reaction',people.worker,{emoji:'👍'});
  assert.equal(reaction.message.reactions[0].count,1);
  assert.equal((await call(env,messages+'/original/pin',people.worker,'POST',{pinned:true})).status,403);
  await ok(messages+'/original/pin',people.owner,{pinned:true});
  for(const path of ['/pinned','/search?q=Adresa']){
   const result=await ok(thread+path,people.worker);
   assert.deepEqual(result.messages.map(m=>m.id),['original']);
  }
 }finally{env.sqlite.close();}
});

test('Dispatch 0.9 opens an exact old notification target, searches Czech and Romanian text, and respects current membership',async()=>{
 const env=environment(),base='/api/dispatch/conversations';
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call(env,'/api/me',people.owner));
  for(const role of ['worker','reader']){
   await ok(await call(env,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));
   await ok(await call(env,'/api/me',people[role]));
  }
  await ok(await call(env,base,people.owner,'POST',{id:'090-thread',title:'Zkušební tým',memberIds:[people.worker.id]}));
  const path=base+'/090-thread/messages',target=base+'/target?messageId=old-090';
  await ok(await call(env,path,people.owner,'POST',{id:'old-090',text:'ŽÁDOST: PŘIJETÍ, ȘANTIER'}));
  const time=Date.now()-100000;
  env.sqlite.prepare('UPDATE dispatch_messages SET created_at=? WHERE id=?').run(time,'old-090');
  const add=env.sqlite.prepare('INSERT INTO dispatch_messages(id,conversation_id,author_id,body,created_at) VALUES(?,?,?,?,?)');
  for(let i=0;i<55;i++)add.run('new-090-'+i,'090-thread',people.owner.id,'Nová zpráva '+i,time+i+1);
  assert.ok(!(await ok(await call(env,path,people.worker))).messages.find(m=>m.id==='old-090'));
  const opened=await ok(await call(env,target,people.worker));
  assert.equal(opened.conversation.id,'090-thread');assert.equal(opened.messages[0].id,'old-090');assert.equal(opened.nextCursor,null);
  for(const word of ['žádost','přijetí','șantier'])assert.equal((await ok(await call(env,base+'/090-thread/search?q='+encodeURIComponent(word),people.worker))).messages[0].id,'old-090');
  assert.equal((await call(env,target,people.reader)).status,404);
  assert.equal((await call(env,base+'/090-thread/search?q=žádost',people.reader)).status,404);
  env.sqlite.prepare('DELETE FROM dispatch_members WHERE conversation_id=? AND user_id=?').run('090-thread',people.worker.id);
  assert.equal((await call(env,target,people.worker)).status,404);
 }finally{env.sqlite.close();}
});
