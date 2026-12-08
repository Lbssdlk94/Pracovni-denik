import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAssistantCommand, assistantModeInfo, ASSISTANT_MODES, ASSISTANT_PROVIDERS, KNOWLEDGE_KINDS, foldCzech, nextWeekday, parseMaterialAddition, planMaterialLines} from '../web/assistant-commands.js';
import {answerOffline} from '../web/assistant-offline.js';

const today = '2026-11-21';
const intent = text => parseAssistantCommand(text, today).intent;

test('Material quantities retain decimal separators and incomplete lists are rejected', ()=>{
  for(const amount of ['2,5','2.5']){
    const cmd = parseMaterialAddition('Přidej k aktuální zakázce '+amount+' metrů potrubí 32 mm.');
    assert.deepEqual(cmd.lines, [{quantity:2.5, unit:'m', name:'potrubi 32 mm'}]);
  }
  assert.deepEqual(parseMaterialAddition('Přidej k aktuální zakázce 2 ks ventil a potrubí.').lines, []);
  assert.deepEqual(parseMaterialAddition('Přidej k aktuální zakázce 0 ks ventil.').lines, []);
});

test('Catalog matching does not substitute different numeric specifications', ()=>{
  const catalog = [{id:'14',name:'Postřikovač R-VAN 14',unit:'ks'},{id:'18',name:'Postřikovač R-VAN 18',unit:'ks'}];
  assert.match(planMaterialLines([{name:'R-VAN 24', quantity:2, unit:'ks'}],catalog).error,/nevidím/);
  assert.equal(planMaterialLines([{name:'R-VAN 18',quantity:2,unit:'ks'}],catalog).lines[0].itemId,'18');
  assert.match(planMaterialLines([{name:'R-VAN 18',quantity:-2}],catalog).error,/kladné/);
});

test('Czech month inflections distinguish June and July', ()=>{
  assert.equal(parseAssistantCommand('Kolik hodin odpracoval Marek v červenci?',today).params.month,'2026-07');
  assert.equal(parseAssistantCommand('Kolik hodin odpracoval Marek v červnu?',today).params.month,'2026-06');
  assert.equal(parseAssistantCommand('Kolik hodin odpracoval Marek v prosinci?',today).params.month,'2026-12');
});

test('Commands without accents retain their original customer and note text', ()=>{
  assert.equal(parseAssistantCommand('Najdi zakaznika Novaka.',today).params.query,'Novak');
  assert.equal(parseAssistantCommand('Prirad Marka k realizaci v Plzni.',today).params.person,'Mark');
  assert.equal(parseAssistantCommand('Zapis do protokolu poznamku Čerpadlo netěsní.',today).params.note,'Čerpadlo netěsní');
});
test('Rescheduling handles relative dates, inflected weekdays and invalid dates', ()=>{
  const date = phrase=>parseAssistantCommand('Přesuň zakázku u Nováka na '+phrase,today).params.dueDate;
  assert.equal(date('středu.'),'2026-11-25');
  assert.equal(date('pozítří'),'2026-11-23');
  assert.equal(date('za 3 dny'),'2026-11-24');
  assert.equal(date('29. 11. 2026'),'2026-11-29');
  assert.equal(date('31. 11. 2026'),'');
  assert.equal(date('pátek nebo sobotu'),'');
  assert.equal(parseAssistantCommand('Přesuň zakázku Beta na příští pátek','2026-11-23').params.dueDate,'2026-12-04');
});

test('Name matching handles accents, ambiguous surnames and typo suggestions', async()=>{
  const {matchAssistantNames} = await import('../web/assistant-commands.js');
  const rows = [{id:1,name:'Petr Novák'},{id:2,name:'Jan Novák'},{id:3,name:'Marek Černý'}];
  assert.deepEqual(matchAssistantNames('Novak',rows).matches.map(x=>x.id),[1,2]);
  assert.deepEqual(matchAssistantNames('Petr Novak',rows).matches.map(x=>x.id),[1]);
  assert.deepEqual(matchAssistantNames('Marek Cerny',rows).matches.map(x=>x.id),[3]);
  assert.deepEqual(matchAssistantNames('Novka',rows).suggestions.map(x=>x.id),[1,2]);
  assert.equal(matchAssistantNames('Novka',rows).matches.length,0);
  assert.equal(matchAssistantNames('',rows).matches.length,0);
});

test('Compound or negative actions do not silently execute a single write', ()=>{
  for(const command of ['Přesuň zakázku Beta na pátek a přiřaď Marka','Přiřaď Marka a Petra k zakázce Beta','Nepřiřaď Marka k zakázce Beta','Nemaž zakázku Beta a vytvoř servis','Přesuň zakázku Beta na pátek. Potom vytvoř zakázku Alfa']){
    assert.equal(intent(command),'clarify',command);
  }
  assert.equal(intent('Přidej k aktuální zakázce 2 ks ventil a 3 ks spojka'),'materials.add');
  assert.equal(intent('Jaké bude zítra počasí?'),'unknown');
  assert.equal(parseAssistantCommand('Přiřaď Marka Nováka k zakázce Beta.',today).params.person,'Mark Novák');
  assert.equal(parseAssistantCommand('Označ zakázku Nedokončený servis jako hotovou.',today).params.status,'done');
  assert.equal(parseAssistantCommand('Označ zakázku Hotovo jako hotovou nebo nedokončenou.',today).params.status,'');
});

test('Follow-up corrections preserve numeric dates and can refer to the selected job', ()=>{
  assert.equal(parseAssistantCommand('Ne, radši 15. 12. 2026.',today).params.dueDate,'2026-12-15');
  assert.equal(parseAssistantCommand('Ne, radši ve čtvrtek.',today).params.dueDate,'2026-11-26');
  const assign=parseAssistantCommand('Přiřaď Marka k ní.',today);
  assert.equal(assign.intent,'jobs.assign');
  assert.equal(assign.params.query,'');
  assert.equal(assign.params.current,true);
});

test('Material quote resolves aliases and SKU without silently choosing a wrong variant',()=>{
  const catalog=[{id:'14',name:'Postřikovač R-VAN 14',sku:'RV14',unit:'ks',priceMinor:10000},{id:'18',name:'Postřikovač R-VAN 18',sku:'RV18',unit:'ks',priceMinor:12000},{id:'pipe',name:'Potrubí PE 32 mm',unit:'m',priceMinor:4500}];
  const quote=parseAssistantCommand('Spočítej cenu materiálu 2 ks RV14; 2,5 metrů trubky 32 mm',today);
  assert.equal(quote.intent,'materials.quote');
  const plan=planMaterialLines(quote.params.lines,catalog);
  assert.deepEqual(plan.lines.map(x=>[x.itemId,x.quantity]),[['14',2],['pipe',2.5]]);
  assert.match(planMaterialLines([{name:'postřikovač R-VAN',quantity:1}],catalog).error,/víc položek/);
  assert.match(planMaterialLines([{name:'RV14',quantity:0.0001}],catalog).error,/desetinnými/);
  assert.match(planMaterialLines([{name:'hadice 32 mm',quantity:1}],catalog).error,/nevidím/);
});
