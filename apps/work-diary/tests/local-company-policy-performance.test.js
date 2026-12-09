import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,people,request} from './fixtures.mjs';
import {api} from '../worker/api.js';
import {workspaceRequestContext} from '../worker/workspace-context.js';
test('local company reads avoid unnecessary policy writes and refresh actual changes',async()=>{
 const e=environment(),ctx={waitUntil:t=>t.catch(()=>{})};
 try{
  const call=async(path,method='GET',body)=>{const r=await api(request(path,people.owner,method,body),e,ctx);assert.equal(r.status,200,await r.clone().text());return r.json();};
  await call('/api/me');await call('/api/companies/enable','POST',{confirm:true});
  await workspaceRequestContext(e,request('/api/me',people.owner),null);
  const snapshot=()=>e.sqlite.prepare('SELECT * FROM workspace_organization_policies ORDER BY organization_id').all();
  const initial=snapshot();assert.equal(initial.length,2);
  e.sqlite.prepare("UPDATE workspace_organization_policies SET checked_at=1").run();
  await workspaceRequestContext(e,request('/api/me',people.owner),null);
  assert.ok(snapshot().every(row=>row.checked_at===1),'unchanged requests must not rewrite policies');
  e.sqlite.prepare("UPDATE workspace_organization_policies SET expires_at=0").run();
  await workspaceRequestContext(e,request('/api/me',people.owner),null);
  assert.ok(snapshot().every(row=>row.expires_at>Date.now()&&row.checked_at>1),'expired policy must refresh');
  e.sqlite.prepare("UPDATE workspace_organization_policies SET max_users=1").run();
  await workspaceRequestContext(e,request('/api/me',people.owner),null);
  assert.ok(snapshot().every(row=>row.max_users===initial[0].max_users),'changed policy must refresh');
 }finally{e.sqlite.close();}
});
