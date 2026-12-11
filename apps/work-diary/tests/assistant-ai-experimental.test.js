import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDiaryAI,diaryAIInterpret} from '../worker/assistant-ai.js';
import {environment,people,request} from './fixtures.mjs';
import {api} from '../worker/api.js';
const today='2026-12-11';
const sample='Servis u zákazníka Alfa bude zítra, počítej s technikem Vzor';
const result={intent:'create',title:'Servis',customer:'Alfa',date:'zítra',person:'Vzor'};
test('Valid model slots form a proposal only, with no invented attributes',()=>{
 const command=validateDiaryAI(sample,result,today);
 assert.equal(command.intent,'jobs.create');
 assert.deepEqual(command.params,{title:'Servis',dueDate:'tomorrow',customerQuery:'Alfa',person:'Vzor',naturalDraft:true});
 for(const patch of [{customer:'Beta'},{date:'pondělí'},{person:'Jiný'},{id:'untrusted'},{start:'08:00'},{append_person:'yes'}])assert.equal(validateDiaryAI(sample,{...result,...patch},today),null);
 assert.equal(validateDiaryAI(sample,result,today,{pendingCreation:true}).intent,'assistant.clarify');
 assert.equal(validateDiaryAI('Nedělej '+sample,result,today).intent,'assistant.clarify');
 assert.equal(validateDiaryAI('Co '+sample,result,today).intent,'assistant.clarify');
 assert.equal(validateDiaryAI('Zítra u něj bude servis',{intent:'create',date:'Zítra',title:'servis',customer:'@selected'},today),null);
 assert.equal(validateDiaryAI('Zítra u něj bude servis',{intent:'create',date:'Zítra',title:'servis',customer:'@selected'},today,{selectedCustomer:true}).params.currentCustomer,true);
 assert.equal(validateDiaryAI('Ne radši ve středu',{intent:'revise',date:'středu'},today,{pendingCreation:true}).intent,'context.correctDate');
 assert.equal(validateDiaryAI('Dej tam ještě Karla Model',{intent:'revise',person:'Karla Model',append_person:true},today,{pendingCreation:true}).params.appendPerson,true);
 assert.equal(validateDiaryAI('Kolik je R-VAN 18?',{intent:'material_price',query:'R-VAN 18'},today).params.query,'R-VAN 18');
});
test('Disabled model, atomic budget and provider failures do not create any records',async()=>{
 const e=environment();let calls=0;
 try{
  e.ASSISTANT_EXPERIMENTAL_MODEL='@cf/google/gemma-4-26b-a4b-it';
  e.AI={run:async(model,args)=>{calls++;assert.equal(args.messages[1].content,sample);assert.equal(args.stream,false);return {response:JSON.stringify(result)};}};
  assert.equal(await diaryAIInterpret(e,sample,today),null);assert.equal(calls,0);
  e.ASSISTANT_EXPERIMENTAL_AI='1';
  assert.equal((await diaryAIInterpret(e,sample,today)).intent,'jobs.create');assert.equal(calls,1);
  assert.equal(await diaryAIInterpret(e,'heslo test',today),null);assert.equal(calls,1);
  e.sqlite.prepare("UPDATE settings SET value='5000' WHERE key LIKE 'assistant-ai-neurons:%'").run();
  assert.equal(await diaryAIInterpret(e,sample,today),null);assert.equal(calls,1);
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
 }finally{e.sqlite.close();}
});
test('The API uses authorized preview and confirmation path for model output',async()=>{
 const e=environment();
 const ctx={waitUntil:p=>p.catch(()=>{})};
 const call=async(path,actor=people.owner,method='GET',body)=>{const r=await api(request(path,actor,method,body),e,ctx);assert.equal(r.status,200);return r.json();};
 try{
  await call('/api/me');
  await call('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call('/api/me',people.worker);
  e.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Vzor',people.worker.id);
  await call('/api/customers/qa-alfa',people.owner,'PUT',{version:0,name:'Alfa'});
  let calls=0;
  e.ASSISTANT_EXPERIMENTAL_AI='1';e.ASSISTANT_EXPERIMENTAL_MODEL='@cf/google/gemma-4-26b-a4b-it';
  e.AI={run:async()=>{calls++;return {response:JSON.stringify(result)}}};
  const draft=await call('/api/assistant',people.owner,'POST',{text:sample});
  assert.equal(calls,1);
  assert.ok(draft.confirm?.id,JSON.stringify(draft));
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
  const denied=await call('/api/assistant',people.worker,'POST',{text:sample});
  assert.equal(denied.confirm,null);
  const saved=await call('/api/assistant',people.owner,'POST',{confirmId:draft.confirm.id});
  assert.equal(saved.mutated,'jobs');assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,1);
 }finally{e.sqlite.close();}
});
