import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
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
