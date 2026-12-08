import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAssistantCommand,splitAssistantRequests,flexibleDate} from '../web/assistant-commands.js';
const today='2026-12-06';
const intent=text=>parseAssistantCommand(text,today).intent;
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
