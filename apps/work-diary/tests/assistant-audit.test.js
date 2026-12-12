import test from 'node:test';
import assert from 'node:assert/strict';
import {interpretAssistant} from '../web/assistant-commands.js';
import {assistantLanguageRead} from '../worker/assistant-language.js';

const today='2026-12-12';
function read(text){
  const parsed=interpretAssistant(text,today,{},[]);
  return assistantLanguageRead(text,today,{},parsed)??parsed;
}

test('Personal hours retain the requested week, day or explicit month',()=>{
  for(const [text,period] of [
    ['Kolik hodin jsem odpracoval minulý týden?','lastWeek'],
    ['Jak dlouho jsem dělal tento týden?','week'],
    ['Kolik jsem dneska dělal?','today'],
    ['Kolik hodin jsem odpracoval včera?','yesterday'],
  ]){
    const command=read(text);
    assert.equal(command.intent,'attendance.hours',text);
    assert.equal(command.params.period,period,text);
    assert.equal(command.params.self,true,text);
  }
  assert.equal(read('Kolik hodin jsem odpracoval v listopadu?').params.month,'2026-11');
});

test('Named hours keep both the worker and the week',()=>{
  const command=read('Kolik má Petr za minulý týden hodin?');
  assert.equal(command.intent,'attendance.hours');
  assert.equal(command.params.person,'petr');
  assert.equal(command.params.period,'lastWeek');
});

test('Inquiry filters survive natural-language routing',()=>{
  for(const [label,category] of [['Garden','garden'],['závlahy','irrigation']]){
    const command=read('Jaké jsou nové poptávky pro '+label+'?');
    assert.equal(command.intent,'inquiries.open');
    assert.equal(command.params.category,category);
    assert.equal(command.params.status,'new');
  }
});

test('Tomorrow uses the schedule and present tense still checks open shifts',()=>{
  assert.equal(read('Kdo bude zítra v práci?').intent,'jobs.tomorrow');
  assert.equal(read('Kdo má zítra směnu?').intent,'jobs.tomorrow');
  assert.equal(read('Kdo je teď v práci?').intent,'attendance.active');
});
