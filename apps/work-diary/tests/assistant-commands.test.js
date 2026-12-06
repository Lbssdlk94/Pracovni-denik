import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAssistantCommand, assistantModeInfo, ASSISTANT_MODES, ASSISTANT_PROVIDERS, KNOWLEDGE_KINDS, foldCzech, nextWeekday, parseMaterialAddition, planMaterialLines} from '../web/assistant-commands.js';
import {answerOffline} from '../web/assistant-offline.js';

const today = '2026-11-21';
const intent = text => parseAssistantCommand(text, today).intent;

test('Czech examples map to safe intents without an AI model', ()=>{
  assert.equal(intent('Co máme dnes za práci?'), 'jobs.today');
  assert.equal(intent('Najdi zákazníka Nováka.'), 'customers.search');
  assert.equal(parseAssistantCommand('Najdi zákazníka Nováka.', today).params.query, 'Novák');
  assert.equal(intent('Kolik hodin odpracoval Marek v listopadu?'), 'attendance.hours');
  const hours = parseAssistantCommand('Kolik hodin odpracoval Marek v listopadu?', today);
  assert.equal(hours.params.person, 'Marek');
  assert.equal(hours.params.month, '2026-11');
  assert.equal(intent('Ukaž nedokončené zakázky.'), 'jobs.incomplete');
  assert.equal(intent('Vytvoř servisní protokol.'), 'protocol.draft');
  assert.equal(intent('Jaký materiál potřebujeme na zítřek?'), 'jobs.materials');
  assert.equal(parseAssistantCommand('Jaký materiál potřebujeme na zítřek?', today).params.when, 'tomorrow');
  assert.equal(intent('Kolik hodin jsem dnes odpracoval?'), 'attendance.hours');
  assert.equal(parseAssistantCommand('Kolik hodin jsem dnes odpracoval?', today).params.period, 'today');
  assert.equal(parseAssistantCommand('Kolik hodin jsem dnes odpracoval?', today).params.person, '');
  const onJob = parseAssistantCommand('Kolik hodin strávil Marek na této zakázce?', today);
  assert.equal(onJob.intent, 'jobs.hours');
  assert.equal(onJob.params.person, 'Marek');
  assert.equal(onJob.params.current, true);
  assert.equal(intent('Kolik hodin jsme celkem strávili na realizaci?'), 'jobs.realizationHours');
  assert.equal(intent('Kteří zákazníci čekají na servis?'), 'customers.waitingService');
  assert.equal(intent('Vytvoř pracovní výkaz za tento měsíc.'), 'attendance.report');
  assert.equal(parseAssistantCommand('Vytvoř pracovní výkaz za tento měsíc.', today).params.period, 'month');
  assert.equal(intent('Co máme zítra za práci?'), 'jobs.tomorrow');
  assert.equal(intent('Co máme tento týden za práci?'), 'jobs.week');
  assert.equal(intent('Ukaž všechny nedokončené zakázky.'), 'jobs.incomplete');
  assert.equal(intent('Jsem na cestě k zákazníkovi.'), 'jobs.depart');
  assert.equal(intent('Kdo má stále aktivní docházku?'), 'attendance.active');
  assert.equal(intent('Začni docházku.'), 'attendance.arrive');
  assert.equal(intent('Ukonči docházku.'), 'attendance.leave');
  const move = parseAssistantCommand('Přesuň zakázku u Nováka na pátek.', today);
  assert.equal(move.intent, 'jobs.reschedule');
  assert.equal(move.params.query, 'Novák');
  assert.equal(move.params.dueDate, '2026-11-27');
  assert.equal(nextWeekday('2026-11-21', 'patek'), '2026-11-27');
  const assign = parseAssistantCommand('Přiřaď Marka k realizaci v Plzni.', today);
  assert.equal(assign.intent, 'jobs.assign');
  assert.equal(assign.params.person, 'Mark');
  assert.equal(intent('Označ zakázku Beta jako probíhá.'), 'jobs.status');
  assert.equal(parseAssistantCommand('Označ zakázku Beta jako probíhá.', today).params.status, 'in_progress');
  const addition = parseMaterialAddition('Přidej k aktuální zakázce pět postřikovačů R-VAN 14 a dvacet metrů potrubí 32 mm.');
  assert.equal(addition.current, true);
  assert.deepEqual(addition.lines[0], {quantity:5, unit:'', name:'postrikovacu r van 14'});
  assert.equal(addition.lines[1].quantity, 20);
  assert.equal(addition.lines[1].unit, 'm');
  assert.match(addition.lines[1].name, /potrubi 32 mm/);
  assert.equal(intent('Kolik stojí materiál na zakázce Beta?'), 'materials.price');
  assert.equal(intent('Je materiál připravený k zakázce Beta?'), 'materials.readiness');
  assert.equal(intent('Připrav nákupní seznam materiálu na zítra.'), 'materials.shopping');
  assert.equal(intent('Zkontroluj protokol u zakázky Beta.'), 'protocol.check');
  assert.equal(parseAssistantCommand('Zapiš do protokolu závadu nefunguje sekce 3.', today).intent, 'protocol.note');
  const catalog = [{id:'rvan',version:1,name:'Postřikovač R-VAN 14',sku:'RV14',unit:'ks',priceMinor:12500,currency:'CZK',active:true},{id:'pipe',version:1,name:'Potrubí PE 32 mm',sku:'PE32',unit:'m',priceMinor:4500,currency:'CZK',active:true}];
  const planned = planMaterialLines(addition.lines, catalog);
  assert.deepEqual(planned.lines.map(line=>[line.itemId, line.quantity, line.unit]), [['rvan',5,'ks'],['pipe',20,'m']]);
  assert.match(planMaterialLines([{quantity:5, unit:'m', name:'postrikovacu r-van 14'}], catalog).error, /jednotce ks/);
  assert.match(planMaterialLines([{quantity:1, unit:'ks', name:'neexistujici ventil'}], catalog).error, /nevidím/);
});

test('Pronouns resolve to the current job and short follow-ups continue lists', ()=>{
  const pronoun = parseAssistantCommand('Kolik hodin strávil Marek na tu zakázku?', today);
  assert.equal(pronoun.intent, 'jobs.hours');
  assert.equal(pronoun.params.current, true);
  const addition = parseMaterialAddition('Přidej k této zakázce pět postřikovačů R-VAN 14.');
  assert.equal(addition.current, true);
  assert.equal(intent('další'), 'more');
  assert.equal(intent('Pokračuj.'), 'more');
  assert.equal(intent('zobraz další'), 'unknown');
});

test('Synonyms, destructive refusals and mode registry stay local', ()=>{
  assert.equal(intent('co je zítra za návštěvy'), 'jobs.tomorrow');
  assert.equal(intent('budoucí zakázky'), 'jobs.upcoming');
  assert.equal(intent('historie zakázky Novák'), 'jobs.history');
  assert.equal(intent('pracovní výkaz za týden'), 'attendance.report');
  assert.equal(intent('smaž zakázku Novák'), 'refused.destructive');
  assert.equal(intent(''), 'unknown');
  assert.equal(foldCzech('Příště'), 'priste');
  assert.deepEqual(ASSISTANT_MODES.map(mode=>mode.id), ['basic','local','cloud']);
  assert.equal(assistantModeInfo('cloud').id, 'cloud');
  assert.equal(assistantModeInfo('nope').id, 'basic');
  assert.equal(assistantModeInfo('local').available, false);
  assert.equal(assistantModeInfo('cloud').available, false);
  assert.match(assistantModeInfo('local').detail, /nestahuje/);
  assert.match(assistantModeInfo('cloud').detail, /není zapojený/);
  assert.deepEqual(ASSISTANT_PROVIDERS.filter(item=>item.available).map(item=>item.id), ['basic']);
  assert.ok(ASSISTANT_PROVIDERS.some(item=>item.id==='ministral-3b'&&item.available===false));
  assert.ok(ASSISTANT_PROVIDERS.some(item=>item.id==='qwen'&&item.available===false));
  assert.ok(ASSISTANT_PROVIDERS.some(item=>item.id==='apple-foundation'&&item.available===false));
  assert.deepEqual(KNOWLEDGE_KINDS.map(item=>item.available), [false, false, false]);
});

test('Offline answers stay inside the stored snapshot', ()=>{
  const today = '2026-11-21';
  const jobs = [{title:'Kontrola', dueDate:today, status:'planned', customerName:'Novák', jobType:'service'}];
  const todayReply = answerOffline(parseAssistantCommand('Co máme dnes za práci?', today), {jobs, today, tomorrow:'2026-11-22'});
  assert.match(todayReply.reply, /Kontrola/);
  const missing = answerOffline(parseAssistantCommand('Kolik hodin jsem dnes odpracoval?', today), {jobs, today});
  assert.equal(missing.missing, true);
  assert.match(missing.reply, /nevymyslel/);
  const empty = answerOffline(parseAssistantCommand('Co máme dnes za práci?', today), {});
  assert.equal(empty.missing, true);
});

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

test('Czech conversational phrasing preserves exact payload and recognizes daily queries',()=>{
  assert.equal(intent('Prosím, ukaž zákazníka Nováka.'),'customers.search');
  assert.equal(parseAssistantCommand('Můžeš mi vytvořit zakázku Servis?',today).params.title,'Servis');
  assert.equal(parseAssistantCommand('Můžeš mi vytvoř zakázku Servis na zítra.',today).params.title,'Servis');
  assert.equal(parseAssistantCommand('Prosím založ zákazníka Jana Nováka; telefon 123456789.',today).params.name,'Jana Nováka');
  assert.equal(intent('Co nás čeká zítra?'),'jobs.tomorrow');
  assert.equal(intent('Co mě čeká dnes?'),'jobs.today');
  assert.equal(intent('Kdo je teď v práci?'),'attendance.active');
  assert.equal(intent('Zahaj směnu'),'attendance.arrive');
  assert.equal(intent('Zapiš odchod z práce'),'attendance.leave');
  assert.equal(intent('Jedu k zákazníkovi'),'jobs.depart');
});

test('Negated reports and questions about attendance never start or end a shift',()=>{
  const writes=new Set(['attendance.arrive','attendance.leave','jobs.depart','jobs.create','jobs.reschedule','jobs.assign']);
  for(const command of ['Nejsem na cestě k zákazníkovi','Nejedu k zákazníkovi','Jsem na cestě?','Jsem v práci?','Kdy mám ukončit práci?','Kdy byl příchod do práce?','Nechci zahájit směnu','Přesuň zakázku Beta na pátek a naplánuj návštěvy','Ukonči docházku a zahaj směnu']){
    assert.ok(!writes.has(intent(command)),command);
  }
});

test('Intent and date are independent of word order and Czech colloquial spelling',()=>{
 const date='2026-12-06';
 for(const sentence of ['Vytvoř mi prosím zakázku Servis závlahy u Nováka na 15. dubna','Na 15. dubna vytvoř prosím zakázku Servis závlahy u Nováka','Zakázku Servis závlahy u Nováka na 15. 4. 2027 vytvoř','Zakázku Servis závlahy u Nováka založ 2027-04-15','Vytovř zakázku Servis závlahy u Nováka dne 15. dubna']){
  const c=parseAssistantCommand(sentence,date);
  assert.equal(c.intent,'jobs.create',sentence);
  assert.equal(c.params.title,'Servis závlahy',sentence);
  assert.equal(c.params.customerQuery,'Novák',sentence);
  assert.equal(c.params.dueDate,'2027-04-15',sentence);
 }
 assert.equal(parseAssistantCommand('Vytvoř zakázku Servis na zejtra',date).params.when,'tomorrow');
 for(const sentence of ['Co nás čeká zejtra?','Kam zítra jedeme?','Jak vypadá zítřek?','Máme zejtra nějaký zakázky?'])assert.equal(intent(sentence),'jobs.tomorrow',sentence);
 for(const sentence of ['Vytvoř zakázku na 15. dubna','Vytvoř zakázku Servis na 31. dubna','Vytvoř zakázku Servis na 15. dubna nebo 16. dubna','Vytvoř zakázku Servis na zítra v 8:00','Nevytvářej zakázku Servis na 15. dubna','Jak vytvořit zakázku na 15. dubna?','Vytvoř zakázku Servis na 15. dubna a přiřaď Marka'])assert.notEqual(intent(sentence),'jobs.create',sentence);
});

test('Multi-request boundaries preserve dates, item lists and structured fields',async()=>{
 const {splitAssistantRequests}=await import('../web/assistant-commands.js');
 const date='2026-12-06';
 assert.deepEqual(splitAssistantRequests('Co máme dnes za práci a co máme zítra za práci?',date).commands.map(c=>c.intent),['jobs.today','jobs.tomorrow']);
 assert.deepEqual(splitAssistantRequests('Vytvoř zakázku A na 15. 4. 2027. Potom vytvoř zakázku B na 16. 4. 2027',date).commands.map(c=>c.params.dueDate),['2027-04-15','2027-04-16']);
 assert.equal(splitAssistantRequests('Přidej k aktuální zakázce 2 ks ventil a 3 ks spojka',date),null);
 assert.equal(splitAssistantRequests('Vytvoř zákazníka Nováka; telefon 123456789',date),null);
 assert.ok(splitAssistantRequests('Co máme dnes za práci a co máme zítra za práci a kdo je v práci a co máme tento týden za práci',date).error);
});
