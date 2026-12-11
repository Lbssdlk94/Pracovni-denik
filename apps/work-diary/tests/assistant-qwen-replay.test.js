// Replay of twelve synthetic public Playground outputs. No live AI or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDiaryAI,diaryAIInterpret} from '../worker/assistant-ai.js';
import {environment} from './fixtures.mjs';
const today='2026-12-11';
const draft={pendingCreation:true},selected={selectedCustomer:true};
const nulls={date:null,customer:null,person:null,title:null,start:null,end:null,query:null,append_person:false};
const cases=[
  ['Zítra budeme dělat servis u zákazníka Alfa, dej to technikovi Bětovi.',{intent:'create',date:'Zítra',customer:'Alfa',person:'Bětovi',title:'servis'},{},'jobs.create',{title:'servis',dueDate:'tomorrow',customerQuery:'Alfa',person:'Bětovi',naturalDraft:true}],
  ['Řekni, kam se zítra rozjedeme.',{...nulls,intent:'schedule',date:'zítra',query:'kam se zítra rozjedeme'},{},'jobs.tomorrow',{}],
  ['Dej tam ještě Karla Model.',{...nulls,intent:'revise',person:'Karla Model',append_person:true},draft,'context.reviseCreation',{person:'Karla Model',appendPerson:true}],
  ['Ne, radši ve středu.',{...nulls,intent:'revise',date:'ve středu'},draft,'context.correctDate',{dueDate:'2026-12-16'}],
  ['Zákazník Beta v 8ráno, dej jí Jana Ukázka.',{...nulls,intent:'revise',customer:'Beta',person:'Jana Ukázka',start:'8ráno',append_person:true},draft,'assistant.clarify',{}],
  ['Zítra u něj bude servis.',{...nulls,intent:'create',date:'2026-12-12',customer:'@selected',title:'servis'},selected,null],
  ['Bude to nová zakázka.',{intent:'clarify'},{},'assistant.clarify',{}],
  ['Za kolik prodáváme postřikovač R-VAN 18?',{intent:'material_price',query:'postřikovač R-VAN 18'},{},'materials.price',{catalog:true,query:'postřikovač R-VAN 18'}],
  ['Kolik nám zbylo 32 mm potrubí v autě?',{...nulls,intent:'material_stock',query:'Kolik nám zbylo 32 mm potrubí v autě?'},{},null],
  ['Ještě to nedělej, jen se ptám, jak by to vypadalo.',{...nulls,intent:'clarify'},{},'assistant.clarify',{}],
  ['Mâine programează service pentru clientul Alfa, de la 8 până la 10.',null,{},null], // public request timed out; replay has no response
  ['Cât costă aspersorul R-VAN 18?',{...nulls,intent:'material_price'},{},null],
];
for(const [i,[text,output,context,intent,params]] of cases.entries()){
  test('Qwen Playground replay #'+(i+1)+' checks exact proposal or fail-closed result',()=>{
    const command=validateDiaryAI(text,output,today,context);
    if(!intent)assert.equal(command,null);
    else {assert.equal(command?.intent,intent);assert.deepEqual(command.params,params);}
  });
}
test('Explicit dates, customer names, assignment mode and complete time slots remain attributable',()=>{
  const corrected={...nulls,intent:'revise',customer:'Beta',person:'Jana Ukázka',start:'8ráno'};
  assert.deepEqual(validateDiaryAI(cases[4][0],corrected,today,draft)?.params,{customerQuery:'Beta',startTime:'08:00',person:'Jana Ukázka',appendPerson:false});
  assert.deepEqual(validateDiaryAI(cases[5][0],{...cases[5][1],date:'Zítra'},today,selected)?.params,{title:'servis',dueDate:'tomorrow',currentCustomer:true,naturalDraft:true});
  assert.equal(validateDiaryAI('Zítra u něj bude servis.',{...cases[5][1],date:'Zítra'},today),null);
  assert.equal(validateDiaryAI('Radši příští středu.',{intent:'revise',date:'středu'},today,draft),null);
  assert.equal(validateDiaryAI('Radši zítra nebo v pondělí.',{intent:'revise',date:'zítra'},today,draft),null);
  assert.equal(validateDiaryAI('Dej tam ještě Karla Model.',{intent:'revise',person:'Karla Model',append_person:false},today,draft)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI('Dej tam Karla Model a Janu Ukázku.',{intent:'revise',person:'Karla Model'},today,draft)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI(cases[0][0],{...cases[0][1],person:null},today)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI(cases[0][0],{...cases[0][1],customer:'Bětovi'},today)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI('Zákazník Alfa Beta v 8ráno.',{intent:'revise',customer:'Alfa',start:'8ráno'},today,draft)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI('Zákazník Beta v 8ráno.',{intent:'revise',start:'8ráno'},today,draft)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI('Zákazník Beta v 8 do 10.',{intent:'revise',customer:'Beta',start:'8'},today,draft)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI('Zákazník Beta v 8 do 10.',{intent:'revise',customer:'Beta',start:'10',end:'8'},today,draft),null);
  assert.equal(validateDiaryAI('Zákazník Beta od 8–10.',{intent:'revise',customer:'Beta',start:'8'},today,draft)?.intent,'assistant.clarify');
  assert.deepEqual(validateDiaryAI(cases[10][0],{intent:'create',date:'Mâine',title:'service',customer:'Alfa',start:'8',end:'10'},today)?.params,{title:'service',dueDate:'tomorrow',customerQuery:'Alfa',startTime:'08:00',endTime:'10:00',naturalDraft:true});
  assert.equal(validateDiaryAI(cases[11][0],{intent:'material_price',query:'R-VAN 18'},today)?.params.query,'R-VAN 18');
  assert.equal(validateDiaryAI(cases[8][0],{intent:'material_stock',query:'potrubí'},today),null);
  assert.equal(validateDiaryAI('Zítra servis u zákazníka Beta, domluv to u něj.',{intent:'create',date:'Zítra',title:'servis',customer:'@selected'},today,selected)?.intent,'assistant.clarify');
  assert.equal(validateDiaryAI(cases[0][0],{...cases[0][1],unknown:null},today),null);
  assert.equal(validateDiaryAI(cases[0][0],{...cases[0][1],append_person:0},today),null);
});
test('Disabled Qwen, documented low reasoning and atomic daily reservation; no requests after limit',async()=>{
  const e=environment();let calls=0,request;
  try{
    const model='@cf/qwen/qwen3.8-27b',raw=cases[0][0];
    e.ASSISTANT_EXPERIMENTAL_MODEL=model;
    e.AI={run:async(id,args)=>{calls++;assert.equal(id,model);request=args;return {choices:[{finish_reason:'stop',message:{content:JSON.stringify(cases[0][1])}}]};}};
    assert.equal(await diaryAIInterpret(e,raw,today),null);assert.equal(calls,0);
    e.ASSISTANT_EXPERIMENTAL_AI='1';
    e.ASSISTANT_EXPERIMENTAL_MODEL='unconfigured';assert.equal(await diaryAIInterpret(e,raw,today),null);assert.equal(calls,0);e.ASSISTANT_EXPERIMENTAL_MODEL=model;
    assert.equal((await diaryAIInterpret(e,raw,today))?.intent,'jobs.create');assert.equal(calls,1);
    assert.equal(request.reasoning_effort,'low');assert.equal(request.n,1);assert.equal(request.max_completion_tokens,384);
    assert.equal(request.stream,false);assert.equal(request.store,false);assert.equal(request.tool_choice,'none');
    assert.deepEqual(request.response_format,{type:'json_object'});
    assert.deepEqual(request.messages.map(m=>m.role),['system','user']);assert.equal(request.messages[1].content,raw);
    const reservation=Math.ceil((new TextEncoder().encode(request.messages[0].content+raw).byteLength+512)*0.040910+384*0.290910);
    assert.ok(reservation>0);
    const read=()=>Number(e.sqlite.prepare("SELECT value FROM settings WHERE key LIKE 'assistant-ai-neurons:%'").get().value);
    assert.equal(read(),reservation);
    e.sqlite.prepare("UPDATE settings SET value=? WHERE key LIKE 'assistant-ai-neurons:%'").run(String(5000-reservation));
    const racing=await Promise.all([diaryAIInterpret(e,raw,today),diaryAIInterpret(e,raw,today)]);
    assert.equal(racing.filter(Boolean).length,1);assert.equal(calls,2);assert.equal(read(),5000);
    assert.equal(await diaryAIInterpret(e,raw,today),null);assert.equal(calls,2);
    e.sqlite.prepare("UPDATE settings SET value='invalid' WHERE key LIKE 'assistant-ai-neurons:%'").run();
    assert.equal(await diaryAIInterpret(e,raw,today),null);assert.equal(calls,2);
    assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
  }finally{e.sqlite.close();}
});
test('Missing, truncated or unsupported provider output fails closed; reservations are not refunded',async()=>{
  const e=environment();let answer;
  try{
    e.ASSISTANT_EXPERIMENTAL_AI='1';e.ASSISTANT_EXPERIMENTAL_MODEL='@cf/qwen/qwen3.8-27b';
    e.AI={run:async()=>answer};
    const valid=JSON.stringify(cases[0][1]);
    for(const output of [null,{choices:[{finish_reason:'length',message:{content:valid}}]}, {choices:[{finish_reason:'stop',message:{tool_calls:[{}],content:valid}}]}, {choices:[{finish_reason:'stop',message:{content:'{"intent":'}}]}, {choices:[{finish_reason:'stop',message:{content:valid}},{finish_reason:'stop',message:{content:valid}}]}]){
      answer=output;assert.equal(await diaryAIInterpret(e,cases[0][0],today),null);
    }
    assert.ok(Number(e.sqlite.prepare("SELECT value FROM settings WHERE key LIKE 'assistant-ai-neurons:%'").get().value)>0);
    assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
  }finally{e.sqlite.close();}
});
