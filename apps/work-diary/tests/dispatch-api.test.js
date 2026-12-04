import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment, people, request} from './fixtures.mjs';
import {DEFAULT_FEATURES} from '../web/features.js';

const ctx = {waitUntil:task=>task.catch(()=>{})};
const call = (env, path, person, method='GET', value, extra)=>api(request(path, person, method, value, extra), env, ctx);

test('Dispatch stays off until the company enables it', async()=>{
  const env = environment();
  try{
    await call(env, '/api/me', people.owner);
    await call(env, '/api/invitations', people.owner, 'POST', {email:people.worker.email, role:'worker'});
    await call(env, '/api/me', people.worker);
    const team = {id:'team', title:'Test', memberIds:[people.worker.id]};
    assert.equal((await call(env, '/api/dispatch/conversations', people.owner, 'POST', team)).status, 403);
    assert.equal((await call(env, '/api/dispatch/conversations', people.owner)).status, 403);
    assert.equal((await call(env, '/api/dispatch/conversations/team/messages', people.owner, 'POST', {id:'m1', text:'Ahoj'})).status, 403);
    const enabled = await call(env, '/api/features', people.owner, 'PUT', {version:0, features:{...DEFAULT_FEATURES, dispatch:true}});
    assert.equal(enabled.status, 200, await enabled.clone().text());
    const created = await call(env, '/api/dispatch/conversations', people.owner, 'POST', team);
    assert.equal(created.status, 200, await created.clone().text());
    const message = await call(env, '/api/dispatch/conversations/team/messages', people.owner, 'POST', {id:'m1', text:'Ahoj'});
    assert.equal(message.status, 200, await message.clone().text());
    const disabled = await call(env, '/api/features', people.owner, 'PUT', {version:1, features:{...DEFAULT_FEATURES, dispatch:false}});
    assert.equal(disabled.status, 200, await disabled.clone().text());
    assert.equal((await call(env, '/api/dispatch/conversations', people.owner)).status, 403);
  }finally{env.sqlite.close();}
});
