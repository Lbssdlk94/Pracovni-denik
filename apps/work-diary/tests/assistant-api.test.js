import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {environment, people, request} from './fixtures.mjs';
import {nextWeekday} from '../web/assistant-commands.js';

const ctx = {waitUntil:task=>task.catch(()=>{})};
const call = (env, path, person, method='GET', value, extra)=>api(request(path, person, method, value, extra), env, ctx);
const json = async response=>{const body=await response.json().catch(()=>({}));return {status:response.status, body};};

async function ready(env){
  const me = await call(env, '/api/me', people.owner);
  assert.equal(me.status, 200, await me.clone().text());
}

test('Assistant reads existing jobs and customers and refuses deletion', async()=>{
  const env = environment();
  try{
    await ready(env);
    await call(env, '/api/customers/novak', people.owner, 'PUT', {version:0, name:'Novák', phones:[{number:'777111222'}], addresses:[{address:'Zahradní 1', city:'Brno'}], email:'novak@example.com'});
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const created = await call(env, '/api/jobs/job-today', people.owner, 'PUT', {version:0, title:'Kontrola čerpadla', status:'planned', dueDate:today, customerName:'Novák', incompleteReason:'', assignedTo:people.owner.id});
    assert.equal(created.status, 200, await created.clone().text());
    const jobs = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Co máme dnes za práci?', mode:'basic'}));
    assert.equal(jobs.status, 200, JSON.stringify(jobs.body));
    assert.match(jobs.body.reply, /Kontrola čerpadla/);
    assert.equal(jobs.body.confirm, null);
    const customer = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Najdi zákazníka Nováka.'}));
    assert.equal(customer.status, 200);
    assert.match(customer.body.reply, /Novák/);
    const before = env.sqlite.prepare('SELECT count(*) n FROM jobs WHERE deleted=0').get().n;
    const refused = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Smaž zakázku Novák'}));
    assert.equal(refused.status, 200);
    assert.match(refused.body.reply, /Smazání/);
    assert.equal(refused.body.confirm, null);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM jobs WHERE deleted=0').get().n, before);
    const unknown = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'objednej pizzu'}));
    assert.equal(unknown.status, 200);
    assert.ok(unknown.body.suggestions.length>=3);
  }finally{env.sqlite.close();}
});

test('Writes wait for confirmation and role preview cannot commit them', async()=>{
  const env = environment();
  try{
    await ready(env);
    const preview = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Co máme dnes za práci?'}, {'x-work-diary-preview-role':'reader'}));
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.match(preview.body.reply, /Žádná návštěva|Dnes/);
    const proposed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Vytvoř zakázku Kontrola filtru'}));
    assert.equal(proposed.status, 200, JSON.stringify(proposed.body));
    assert.ok(proposed.body.confirm?.id);
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola filtru'").get().n, 0);
    const blocked = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}, {'x-work-diary-preview-role':'reader'}));
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'role_preview_readonly');
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola filtru'").get().n, 0);
    const done = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.match(done.body.reply, /založená/);
    assert.equal(done.body.mutated, 'jobs');
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola filtru' AND deleted=0").get().n, 1);
    const again = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(again.status, 200);
    assert.match(again.body.reply, /už byla provedena/);
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola filtru' AND deleted=0").get().n, 1);
  }finally{env.sqlite.close();}
});

test('Confirmation is scoped to the person and can be cancelled once', async()=>{
  const env = environment();
  try{
    await ready(env);
    await call(env, '/api/invitations', people.owner, 'POST', {email:people.worker.email, role:'worker'});
    await call(env, '/api/me', people.worker);
    const proposed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Vytvoř zakázku Výměna filtru'}));
    assert.ok(proposed.body.confirm?.id);
    const stolen = await json(await call(env, '/api/assistant', people.worker, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(stolen.status, 404);
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Výměna filtru'").get().n, 0);
    const foreign = env.sqlite.prepare('SELECT company_id FROM assistant_events WHERE id=?').get(proposed.body.confirm.id);
    env.sqlite.prepare("UPDATE assistant_events SET company_id='jina-firma' WHERE id=?").run(proposed.body.confirm.id);
    const otherCompany = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(otherCompany.status, 404);
    env.sqlite.prepare('UPDATE assistant_events SET company_id=? WHERE id=?').run(foreign.company_id, proposed.body.confirm.id);
    const cancelled = await json(await call(env, '/api/assistant', people.owner, 'POST', {cancelId:proposed.body.confirm.id}));
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.match(cancelled.body.reply, /zrušené/);
    const after = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(after.status, 200);
    assert.match(after.body.reply, /zrušené/);
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Výměna filtru'").get().n, 0);
    const local = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kolik hodin jsem dnes odpracoval?', mode:'local'}));
    assert.equal(local.body.unavailable, true);
    assert.match(local.body.reply, /Nedostupné/);
    const catalog = await json(await call(env, '/api/assistant', people.owner, 'POST', {catalog:true}));
    assert.equal(catalog.body.providers.find(item=>item.id==='qwen').available, false);
    assert.deepEqual(catalog.body.knowledge.filter(item=>item.available).map(item=>item.id),['correction']);
  }finally{env.sqlite.close();}
});

test('Job hours come from recorded time, not a schedule estimate', async()=>{
  const env = environment();
  try{
    await ready(env);
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const created = await call(env, '/api/jobs/job-hours', people.owner, 'PUT', {version:0, title:'Beta', status:'planned', jobType:'service', dueDate:today, customerName:'Novák', startTime:'08:00', endTime:'12:00', incompleteReason:'', assignedTo:people.owner.id});
    assert.equal(created.status, 200, await created.clone().text());
    const hours = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kolik hodin strávil Marek na zakázce Beta?'}));
    assert.equal(hours.status, 200, JSON.stringify(hours.body));
    assert.match(hours.body.reply, /nepoužívám|nemám/);
    assert.doesNotMatch(hours.body.reply, /plánovaný čas/);
    const waiting = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kteří zákazníci čekají na servis?'}));
    assert.match(waiting.body.reply, /Novák/);
    const todayHours = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kolik hodin jsem dnes odpracoval?'}));
    assert.match(todayHours.body.reply, /0 h 00 min|hodin/);
    const report = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Vytvoř pracovní výkaz za tento měsíc.'}));
    assert.match(report.body.reply, /Pracovní výkaz/);
    const realization = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kolik hodin jsme celkem strávili na realizaci?'}));
    assert.match(realization.body.reply, /nevidím|nemám|nepoužívám/);
  }finally{env.sqlite.close();}
});

test('Planning and attendance commands preview the change and write only after confirmation', async()=>{
  const env = environment();
  try{
    await ready(env);
    await call(env, '/api/invitations', people.owner, 'POST', {email:people.worker.email, role:'worker'});
    await call(env, '/api/me', people.worker);
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const created = await call(env, '/api/jobs/job-beta', people.owner, 'PUT', {version:0, title:'Beta', status:'planned', jobType:'service', dueDate:today, customerName:'Novák', incompleteReason:'', assignedTo:people.owner.id});
    assert.equal(created.status, 200, await created.clone().text());
    const friday = nextWeekday(today, 'patek');
    const proposed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Přesuň zakázku Beta na pátek.'}));
    assert.equal(proposed.status, 200, JSON.stringify(proposed.body));
    assert.match(proposed.body.reply, new RegExp(friday));
    assert.equal(env.sqlite.prepare('SELECT due_date FROM jobs WHERE id=?').get('job-beta').due_date, today);
    const blocked = await json(await call(env, '/api/assistant', people.worker, 'POST', {text:'Přesuň zakázku Beta na pátek.'}));
    assert.match(blocked.body.reply, /správce/);
    const moved = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(env.sqlite.prepare('SELECT due_date FROM jobs WHERE id=?').get('job-beta').due_date, friday);
    const week = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Co máme tento týden za práci?'}));
    assert.match(week.body.reply, /Beta|Tento týden/);
    const status = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Označ zakázku Beta jako probíhá.'}));
    assert.ok(status.body.confirm?.id);
    const started = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:status.body.confirm.id}));
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(env.sqlite.prepare('SELECT status FROM jobs WHERE id=?').get('job-beta').status, 'in_progress');
    const arrival = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Začni docházku.'}));
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM attendance_shifts').get().n, 0);
    const punched = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:arrival.body.confirm.id}));
    assert.equal(punched.status, 200, JSON.stringify(punched.body));
    assert.match(punched.body.reply, /Příchod/);
    const active = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kdo má stále aktivní docházku?'}));
    assert.match(active.body.reply, /Otevřená docházka/);
  }finally{env.sqlite.close();}
});

test('Material lines come from the catalogue and a protocol note waits for confirmation', async()=>{
  const env = environment();
  try{
    await ready(env);
    await call(env, '/api/materials/categories/cat-sprinkler', people.owner, 'PUT', {version:0, name:'Závlaha', sortOrder:1, active:true});
    await call(env, '/api/materials/items/item-rvan', people.owner, 'PUT', {version:0, name:'Postřikovač R-VAN 14', categoryId:'cat-sprinkler', sku:'RV14', unit:'ks', priceMinor:12500, currency:'CZK', active:true});
    await call(env, '/api/materials/items/item-pipe', people.owner, 'PUT', {version:0, name:'Potrubí PE 32 mm', categoryId:'cat-sprinkler', sku:'PE32', unit:'m', priceMinor:4500, currency:'CZK', active:true});
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const created = await call(env, '/api/jobs/job-water', people.owner, 'PUT', {version:0, title:'Závlaha Novák', status:'planned', jobType:'service', dueDate:today, customerName:'Novák', incompleteReason:'', assignedTo:people.owner.id});
    assert.equal(created.status, 200, await created.clone().text());
    const proposed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Přidej k aktuální zakázce pět postřikovačů R-VAN 14 a dvacet metrů potrubí 32 mm.', context:{jobId:'job-water'}}));
    assert.equal(proposed.status, 200, JSON.stringify(proposed.body));
    assert.match(proposed.body.reply, /R-VAN 14/);
    assert.match(proposed.body.reply, /5 ks/);
    assert.match(proposed.body.reply, /20 m/);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM service_reports WHERE job_id=?').get('job-water').n, 0);
    const rejected = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Přidej k aktuální zakázce pět metrů R-VAN 14.', context:{jobId:'job-water'}}));
    assert.match(rejected.body.reply, /jednotce ks/);
    assert.equal(rejected.body.confirm, null);
    const saved = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const items = JSON.parse(env.sqlite.prepare('SELECT material_items FROM service_reports WHERE job_id=?').get('job-water').material_items);
    assert.deepEqual(items.map(item=>[item.itemId, item.quantity, item.unit, item.priceMinor]).sort(), [['item-pipe',20,'m',4500],['item-rvan',5,'ks',12500]]);
    const price = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Kolik stojí materiál na aktuální zakázce?', context:{jobId:'job-water'}}));
    assert.match(price.body.reply, /1[\s\u00a0]?525/);
    const note = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Zapiš do protokolu závadu nefunguje sekce 3.', context:{jobId:'job-water'}}));
    assert.ok(note.body.confirm?.id);
    assert.match(env.sqlite.prepare('SELECT defects FROM service_reports WHERE job_id=?').get('job-water').defects, /^$/);
    const written = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:note.body.confirm.id}));
    assert.equal(written.status, 200, JSON.stringify(written.body));
    const report = env.sqlite.prepare('SELECT defects, material_items FROM service_reports WHERE job_id=?').get('job-water');
    assert.match(report.defects, /nefunguje sekce 3/);
    assert.equal(JSON.parse(report.material_items).length, 2);
    const check = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Zkontroluj protokol u zakázky Závlaha Novák.'}));
    assert.match(check.body.reply, /podpis/);
    assert.match(check.body.reply, /fotografie/);
  }finally{env.sqlite.close();}
});

test('A CSV file is previewed and written only after confirmation', async()=>{
  const env = environment();
  try{
    await ready(env);
    await call(env, '/api/invitations', people.owner, 'POST', {email:people.worker.email, role:'worker'});
    await call(env, '/api/me', people.worker);
    const csv = 'Jméno;Telefon;E-mail;Adresa;Město\nNovák;777111222;;Lesní 1;Plzeň\nŠpatný;abc;;;\n';
    const blocked = await json(await call(env, '/api/assistant', people.worker, 'POST', {text:'Načti zákazníky', file:{name:'zakaznici.csv', text:csv}}));
    assert.match(blocked.body.reply, /správce/);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM customers').get().n, 0);
    const excel = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Načti zákazníky', file:{name:'zakaznici.xlsx', text:csv}}));
    assert.match(excel.body.reply, /CSV/);
    const proposed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Načti zákazníky', file:{name:'zakaznici.csv', text:csv}}));
    assert.equal(proposed.status, 200, JSON.stringify(proposed.body));
    assert.match(proposed.body.reply, /Novák/);
    assert.match(proposed.body.reply, /777111222/);
    assert.match(proposed.body.reply, /zahrada/);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM customers').get().n, 0);
    const saved = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const customer = env.sqlite.prepare("SELECT id, phones, addresses FROM customers WHERE name='Novák'").get();
    assert.ok(customer);
    assert.match(customer.phones, /777111222/);
    assert.match(customer.addresses, /Lesní 1/);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM gardens WHERE customer_id=?').get(customer.id).n, 1);
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM customers WHERE name='Špatný'").get().n, 0);
    await call(env, '/api/materials/categories/cat-import', people.owner, 'PUT', {version:0, name:'Závlaha', sortOrder:1, active:true});
    const materials = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Načti materiál do kategorie Závlaha', file:{name:'material.csv', text:'Název;Jednotka;Cena\nPostřikovač R-VAN 14;ks;125,50\nPotrubí;m;\n'}}));
    assert.match(materials.body.reply, /125,50|125.50|125/);
    const imported = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:materials.body.confirm.id}));
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    const item = env.sqlite.prepare("SELECT unit, price_minor FROM material_items WHERE name='Postřikovač R-VAN 14'").get();
    assert.equal(item.unit, 'ks');
    assert.equal(item.price_minor, 12550);
    assert.equal(env.sqlite.prepare("SELECT count(*) n FROM material_items WHERE name='Potrubí'").get().n, 0);
  }finally{env.sqlite.close();}
});

test('Lists paginate through context and the opened job stays in context', async()=>{
  const env = environment();
  try{
    await ready(env);
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    for(let i=1;i<=10;i++){
      const created = await call(env, '/api/jobs/job-p'+i, people.owner, 'PUT', {version:0, title:'Zakázka '+String(i).padStart(2,'0'), status:'planned', dueDate:today, customerName:'Novák', incompleteReason:'', assignedTo:people.owner.id});
      assert.equal(created.status, 200, await created.clone().text());
    }
    const first = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Co máme dnes za práci?'}));
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.hasMore, true);
    assert.equal((first.body.reply.match(/\u2022/g)||[]).length, 8);
    const next = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'další', context:{lastText:'Co máme dnes za práci?'}}));
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.equal(next.body.hasMore, false);
    assert.equal((next.body.reply.match(/\u2022/g)||[]).length, 2);
    assert.match(next.body.reply, /Zakázka 09/);
    const button = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Co máme dnes za práci?', context:{page:1}}));
    assert.equal(button.status, 200, JSON.stringify(button.body));
    assert.equal(button.body.hasMore, false);
    assert.match(button.body.reply, /Zakázka 09/);
    const dead = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'další', context:{lastText:'objednej pizzu'}}));
    assert.equal(dead.status, 200);
    assert.match(dead.body.reply, /Není nad čím pokračovat/);
    const created = await call(env, '/api/jobs/job-open', people.owner, 'PUT', {version:0, title:'Kontrola čerpadla', status:'planned', dueDate:today, customerName:'Novák', incompleteReason:'', assignedTo:people.owner.id});
    assert.equal(created.status, 200, await created.clone().text());
    const proposed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Označ zakázku jako hotovou.', context:{jobId:'job-open'}}));
    assert.equal(proposed.status, 200, JSON.stringify(proposed.body));
    assert.match(proposed.body.reply, /Kontrola čerpadla/);
    assert.ok(proposed.body.job?.id==='job-open');
    assert.ok(proposed.body.confirm?.id);
    assert.equal(env.sqlite.prepare("SELECT status FROM jobs WHERE id='job-open'").get().status, 'planned');
    const done = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:proposed.body.confirm.id}));
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.mutated, 'jobs');
    assert.equal(env.sqlite.prepare("SELECT status FROM jobs WHERE id='job-open'").get().status, 'done');
    const lost = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Označ zakázku jako hotovou.'}));
    assert.equal(lost.status, 200);
    assert.match(lost.body.reply, /Upřesněte/);
    assert.equal(lost.body.confirm, null);
    assert.equal(env.sqlite.prepare("SELECT status FROM jobs WHERE id='job-open'").get().status, 'done');
  }finally{env.sqlite.close();}
});

test('Assistant prunes stale audit events and rate-limits bursts', async()=>{
  const env = environment();
  try{
    await ready(env);
    const first = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Vytvoř zakázku Retence A'}));
    assert.ok(first.body.confirm?.id);
    env.sqlite.prepare('UPDATE assistant_events SET created_at=? WHERE id=?').run(Date.now()-8*86400000, first.body.confirm.id);
    const second = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Vytvoř zakázku Retence B'}));
    assert.ok(second.body.confirm?.id);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM assistant_events WHERE id=?').get(first.body.confirm.id).n, 0);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM assistant_events WHERE id=?').get(second.body.confirm.id).n, 1);
    const committed = await json(await call(env, '/api/assistant', people.owner, 'POST', {confirmId:second.body.confirm.id}));
    assert.equal(committed.status, 200, JSON.stringify(committed.body));
    env.sqlite.prepare('UPDATE assistant_events SET created_at=? WHERE id=?').run(Date.now()-91*86400000, second.body.confirm.id);
    await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'Vytvoř zakázku Retence C'}));
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM assistant_events WHERE id=?').get(second.body.confirm.id).n, 0);
    for(let i=0;i<26;i++){
      const allowed = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'help'}));
      assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
    }
    const limited = await json(await call(env, '/api/assistant', people.owner, 'POST', {text:'help'}));
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'assistant_rate');
  }finally{env.sqlite.close();}
});

test('Assistant resolves Czech customer identities and refuses ambiguous writes', async()=>{
  const env = environment();
  try{
    await ready(env);
    for(const [id,name,city] of [['petr-novak','Petr Novák','Plzeň'],['jan-novak','Jan Novák','Tábor']]){
      const created = await call(env,'/api/customers/'+id,people.owner,'PUT',{version:0,name,phones:[],addresses:[{id:'address-'+id,address:'Zahradní 1',city}]});
      assert.equal(created.status,200,await created.clone().text());
    }
    const ask = async text=>(await json(await call(env,'/api/assistant',people.owner,'POST',{text}))).body;
    const matches = await ask('Najdi zakaznika Novak');
    assert.match(matches.reply,/Petr Novák.*Plzeň/);
    assert.match(matches.reply,/Jan Novák.*Tábor/);
    const typo = await ask('Najdi zákazníka Novka');
    assert.match(typo.reply,/Myslíte/);
    assert.equal(typo.confirm,null);
    const contact = await ask('Kontakt na Nováka');
    assert.match(contact.reply,/víc zákazníků/);
    for(const command of ['Přesuň zakázku na pátek','Přiřaď Marka a Petra k zakázce Beta','Přesuň zakázku Beta na pátek a vytvoř zakázku Alfa']){
      const answer=await ask(command);
      assert.equal(answer.confirm,null);
      assert.match(answer.reply,/Upřesněte|jednoznačný/);
    }
  }finally{env.sqlite.close();}
});

test('Conversation remembers unique selections and clears stale or ambiguous targets',async()=>{
  const env=environment();
  try{
    await ready(env);
    const ask=async(text,context)=> (await json(await call(env,'/api/assistant',people.owner,'POST',{text,context}))).body;
    for(const [id,name] of [['customer-a','Petr Novák'],['customer-b','Jan Novák']]){
      const saved=await call(env,'/api/customers/'+id,people.owner,'PUT',{version:0,name,phones:[{id:'phone-'+id,number:'777123456'}],addresses:[]});
      assert.equal(saved.status,200,await saved.clone().text());
    }
    const a=await ask('Najdi zákazníka Petr Novák');
    assert.equal(a.context.customerId,'customer-a');
    const contact=await ask('A jeho telefon',a.context);
    assert.match(contact.reply,/777123456/);
    assert.equal(contact.context.customerId,'customer-a');
    const ambiguous=await ask('Najdi zákazníka Nováka',contact.context);
    assert.equal(ambiguous.context.customerId,null);
    assert.match((await ask('Jeho kontakt',ambiguous.context)).reply,/Nejdříve/);
    const today='2026-12-06';
    const saved=await call(env,'/api/jobs/job-context',people.owner,'PUT',{version:0,title:'Kontrola čerpadla',status:'planned',dueDate:today,customerName:'Petr Novák',customerId:'customer-a',incompleteReason:'',assignedTo:people.owner.id});
    assert.equal(saved.status,200,await saved.clone().text());
    const job=await ask('Najdi zakázku Kontrola');
    assert.equal(job.context.jobId,'job-context');
    const move=await ask('Přesuň ji na pátek',job.context);
    assert.ok(move.confirm?.id);
    assert.match(move.reply,/Kontrola čerpadla/);
    const reset=await ask('Zapomeň kontext',move.context);
    assert.deepEqual(reset.context,{jobId:null,customerId:null});
    assert.equal((await ask('Označ ji jako hotovou',reset.context)).confirm,null);
    assert.equal(env.sqlite.prepare('SELECT status FROM jobs WHERE id=?').get('job-context').status,'planned');
    const missing=await ask('Najdi zakázku neexistuje',job.context);
    assert.equal(missing.context.jobId,null);
  }finally{env.sqlite.close();}
});

test('Correcting a pending date replaces rather than commits the previous proposal',async()=>{
  const env=environment();
  try{
    await ready(env);
    const saved=await call(env,'/api/jobs/correct-job',people.owner,'PUT',{version:0,title:'Servis Beta',status:'planned',dueDate:'2026-12-06',incompleteReason:'',assignedTo:people.owner.id});
    assert.equal(saved.status,200,await saved.clone().text());
    const ask=async(text,context)=>(await json(await call(env,'/api/assistant',people.owner,'POST',{text,context}))).body;
    const first=await ask('Přesuň zakázku Beta na pátek');
    assert.ok(first.confirm?.id);
    const corrected=await ask('Ne, radši ve čtvrtek',{...first.context,pendingId:first.confirm.id});
    assert.ok(corrected.confirm?.id);
    assert.notEqual(corrected.confirm.id,first.confirm.id);
    assert.equal(env.sqlite.prepare('SELECT kind FROM assistant_events WHERE id=?').get(first.confirm.id).kind,'cancelled');
    assert.equal(env.sqlite.prepare('SELECT due_date FROM jobs WHERE id=?').get('correct-job').due_date,'2026-12-06');
    const old=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:first.confirm.id}));
    assert.equal(old.body.mutated,null);
    const result=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:corrected.confirm.id}));
    assert.equal(result.body.mutated,'jobs');
    const payload=JSON.parse(env.sqlite.prepare('SELECT payload FROM assistant_events WHERE id=?').get(corrected.confirm.id).payload);
    assert.equal(env.sqlite.prepare('SELECT due_date FROM jobs WHERE id=?').get('correct-job').due_date,payload.params.dueDate);
  }finally{env.sqlite.close();}
});

test('Customer creation and linked job creation require confirmation and prevent duplicates',async()=>{
  const env=environment();
  try{
    await ready(env);
    const ask=async(text,context)=>(await json(await call(env,'/api/assistant',people.owner,'POST',{text,context}))).body;
    const proposed=await ask('Vytvoř zákazníka Petr Novák; telefon 777123456; email petr@example.com; adresa Lesní 1; město Plzeň');
    assert.ok(proposed.confirm?.id,proposed.reply);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM customers').get().n,0);
    const accepted=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:proposed.confirm.id}));
    assert.equal(accepted.body.mutated,'customers',accepted.body.reply);
    const customerId=accepted.body.context.customerId;
    assert.ok(customerId);
    const duplicate=await ask('Založ zákazníka Petr Novak');
    assert.equal(duplicate.confirm,null);
    assert.match(duplicate.reply,/už existuje/);
    const job=await ask('Vytvoř zakázku Servis závlahy pro něj na zítra',accepted.body.context);
    assert.ok(job.confirm?.id,job.reply);
    assert.match(job.reply,/Petr Novák/);
    const done=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:job.confirm.id}));
    assert.equal(done.body.mutated,'jobs',done.body.reply);
    const record=env.sqlite.prepare('SELECT title,customer_id FROM jobs WHERE id=?').get(done.body.context.jobId);
    assert.equal(record.customer_id,customerId);
    assert.equal(record.title,'Servis závlahy');
    assert.equal((await ask('Vytvoř zakázku Servis pro neexistujícího zákazníka')).confirm,null);
    assert.equal((await ask('Vytvoř zakázku Servis na 31. 11. 2026')).confirm,null);
  }finally{env.sqlite.close();}
});

test('Customer edits append contacts and preserve existing details; jobs select an address',async()=>{
  const env=environment();
  try{
    await ready(env);
    const saved=await call(env,'/api/customers/contact-test',people.owner,'PUT',{version:0,name:'Petr Novák',email:'old@example.com',phones:[{id:'phone1',number:'777111222'}],addresses:[{id:'address1',address:'Lesní 1',city:'Plzeň'}]});
    assert.equal(saved.status,200,await saved.clone().text());
    const ask=async(text,context)=>(await json(await call(env,'/api/assistant',people.owner,'POST',{text,context}))).body;
    const proposed=await ask('Uprav zákazníka Petr Novák; telefon 777333444; adresa Nová 2; město Tábor; email new@example.com');
    assert.ok(proposed.confirm?.id,proposed.reply);
    const before=env.sqlite.prepare('SELECT phones,email FROM customers WHERE id=?').get('contact-test');
    assert.equal(JSON.parse(before.phones).length,1);
    assert.equal(before.email,'old@example.com');
    const done=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:proposed.confirm.id}));
    assert.equal(done.body.mutated,'customers',done.body.reply);
    const after=env.sqlite.prepare('SELECT phones,addresses,email FROM customers WHERE id=?').get('contact-test');
    assert.equal(JSON.parse(after.phones).length,2);
    assert.equal(JSON.parse(after.addresses).length,2);
    assert.equal(after.email,'new@example.com');
    const again=await ask('Uprav zákazníka tohoto; telefon 777333444',done.body.context);
    assert.equal(again.confirm,null);
    const job=await ask('Vytvoř zakázku Servis pro něj na zítra; adresa Nová 2',done.body.context);
    assert.ok(job.confirm?.id,job.reply);
    const created=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:job.confirm.id}));
    assert.equal(created.body.mutated,'jobs',created.body.reply);
    assert.equal(env.sqlite.prepare('SELECT customer_address_id FROM jobs WHERE id=?').get(created.body.job.id).customer_address_id,JSON.parse(after.addresses)[1].id);
  }finally{env.sqlite.close();}
});

test('Job edits preserve linked garden and address and require confirmation',async()=>{
  const env=environment();
  try{
    await ready(env);
    const saved=await call(env,'/api/customers/garden-customer',people.owner,'PUT',{version:0,name:'Zahradník',phones:[],addresses:[{id:'home',address:'Lesní 1',city:'Plzeň'}]});
    assert.equal(saved.status,200,await saved.clone().text());
    const garden=await call(env,'/api/gardens',people.owner,'POST',{id:'second-garden',name:'Druhá zahrada',address:'Lesní 1',notes:'',customerId:'garden-customer'});
    assert.equal(garden.status,200,await garden.clone().text());
    const ask=async(text,context)=>(await json(await call(env,'/api/assistant',people.owner,'POST',{text,context}))).body;
    const selected=await ask('Najdi zákazníka Zahradník');
    assert.equal(selected.context.customerId,'garden-customer');
    const ambiguous=await ask('Vytvoř zakázku Servis pro něj na zítra',selected.context);
    assert.equal(ambiguous.confirm,null);
    assert.match(ambiguous.reply,/více zahrad/);
    const proposed=await ask('Vytvoř zakázku Servis pro něj na zítra; zahrada Druhá zahrada; adresa Lesní 1',selected.context);
    assert.ok(proposed.confirm?.id,proposed.reply);
    const created=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:proposed.confirm.id}));
    assert.equal(created.body.mutated,'jobs',created.body.reply);
    const id=created.body.job.id;
    const edit=await ask('Uprav zakázku tuto; název Kontrola; popis Zkontrolovat ventily',created.body.context);
    assert.ok(edit.confirm?.id,edit.reply);
    assert.equal(env.sqlite.prepare('SELECT title FROM jobs WHERE id=?').get(id).title,'Servis');
    const edited=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:edit.confirm.id}));
    assert.equal(edited.body.mutated,'jobs',edited.body.reply);
    const row=env.sqlite.prepare('SELECT title,description,garden_id,customer_address_id,customer_id FROM jobs WHERE id=?').get(id);
    assert.deepEqual({...row},{title:'Kontrola',description:'Zkontrolovat ventily',garden_id:'second-garden',customer_address_id:'home',customer_id:'garden-customer'});
    const inquiry=await ask('Převeď poptávku Novák na zakázku');
    assert.equal(inquiry.confirm,null);
    assert.match(inquiry.reply,/není.*zapojená/);
  }finally{env.sqlite.close();}
});

test('Assistant calculates a catalogue estimate without saving any job or material',async()=>{
  const env=environment();
  try{
    await ready(env);
    await call(env,'/api/materials/categories/quote-cat',people.owner,'PUT',{version:0,name:'Závlaha',sortOrder:1,active:true});
    const item=await call(env,'/api/materials/items/quote-item',people.owner,'PUT',{version:0,categoryId:'quote-cat',name:'Postřikovač R-VAN 14',sku:'RV14',unit:'ks',priceMinor:12500,currency:'CZK',active:true});
    assert.equal(item.status,200,await item.clone().text());
    const quote=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Spočítej cenu materiálu 3 ks RV14'}));
    assert.equal(quote.status,200);
    assert.match(quote.body.reply,/375/);
    assert.equal(quote.body.confirm,null);
    assert.equal(env.sqlite.prepare('SELECT count(*) n FROM service_reports').get().n,0);
  }finally{env.sqlite.close();}
});

test('Assistant assigns multiple named employees and preserves assignment on reschedule',async()=>{
  const env=environment();
  try{
    await ready(env);
    await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
    await call(env,'/api/me',people.worker);
    env.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Marek',people.owner.id);
    env.sqlite.prepare('UPDATE members SET name=? WHERE user_id=?').run('Petr',people.worker.id);
    const saved=await call(env,'/api/jobs/team-job',people.owner,'PUT',{version:0,title:'Servis Beta',status:'planned',dueDate:'2026-12-06',assignedTo:people.owner.id});
    assert.equal(saved.status,200,await saved.clone().text());
    const ask=async(text)=>(await json(await call(env,'/api/assistant',people.owner,'POST',{text}))).body;
    const proposal=await ask('Přiřaď pracovníky Marka a Petra k zakázce Beta');
    assert.ok(proposal.confirm?.id,proposal.reply);
    assert.match(proposal.reply,/Marek, Petr/);
    const done=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:proposal.confirm.id}));
    assert.equal(done.body.mutated,'jobs',done.body.reply);
    const row=env.sqlite.prepare('SELECT assigned_to,assigned_users FROM jobs WHERE id=?').get('team-job');
    assert.equal(row.assigned_to,people.owner.id);
    assert.deepEqual(JSON.parse(row.assigned_users),[people.worker.id]);
    const moved=await ask('Přesuň zakázku Beta na pátek');
    assert.ok(moved.confirm?.id,moved.reply);
    const confirmed=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:moved.confirm.id}));
    assert.equal(confirmed.body.mutated,'jobs',confirmed.body.reply);
    assert.equal(env.sqlite.prepare('SELECT assigned_users FROM jobs WHERE id=?').get('team-job').assigned_users,row.assigned_users);
    assert.equal((await ask('Přiřaď pracovníky Marka a Neexistujícího k zakázce Beta')).confirm,null);
  }finally{env.sqlite.close();}
});

test('Assistant shopping sums recorded quantities and flags missing lists',async()=>{
  const env=environment();
  try{
    await ready(env);
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    await call(env,'/api/materials/categories/shop-cat',people.owner,'PUT',{version:0,name:'Závlaha',sortOrder:1,active:true});
    await call(env,'/api/materials/items/shop-item',people.owner,'PUT',{version:0,categoryId:'shop-cat',name:'Ventil',sku:'VENTIL',unit:'ks',priceMinor:10000,currency:'CZK',active:true});
    for(const [id,title,qty] of [['shop-a','Servis A',2],['shop-b','Servis B',3],['shop-c','Servis bez seznamu',0]]){
      const saved=await call(env,'/api/jobs/'+id,people.owner,'PUT',{version:0,title,status:'planned',dueDate:today,assignedTo:people.owner.id});
      assert.equal(saved.status,200,await saved.clone().text());
      if(qty){
        const preview=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Přidej k aktuální zakázce '+qty+' ks Ventil',context:{jobId:id}}));
        assert.ok(preview.body.confirm?.id,preview.body.reply);
        const done=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:preview.body.confirm.id}));
        assert.equal(done.body.mutated,'jobs',done.body.reply);
      }
    }
    const shopping=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Připrav nákupní seznam materiálu na dnes'}));
    assert.match(shopping.body.reply,/Ventil: 5 ks/);
    assert.match(shopping.body.reply,/Servis bez seznamu/);
    assert.match(shopping.body.reply,/nikoli stav skladu/);
    assert.equal(shopping.body.confirm,null);
  }finally{env.sqlite.close();}
});

test('Assistant collision warning requires a separate confirmation and preserves the first job',async()=>{
  const env=environment();
  try{
    await ready(env);
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const friday=nextWeekday(today,'patek');
    for(const [id,title,date] of [['collision-a','Servis Alfa',today],['collision-b','Servis Beta',friday]]){
      const saved=await call(env,'/api/jobs/'+id,people.owner,'PUT',{version:0,title,status:'planned',dueDate:date,assignedTo:people.owner.id,plannedStart:'09:00',estimatedMinutes:60});
      assert.equal(saved.status,200,await saved.clone().text());
    }
    const preview=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Přesuň zakázku Alfa na pátek'}));
    assert.ok(preview.body.confirm?.id,preview.body.reply);
    const warning=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:preview.body.confirm.id}));
    assert.ok(warning.body.confirm?.id,warning.body.reply);
    assert.match(warning.body.reply,/kolize/);
    assert.equal(env.sqlite.prepare('SELECT due_date FROM jobs WHERE id=?').get('collision-a').due_date,today);
    const done=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:warning.body.confirm.id}));
    assert.equal(done.body.mutated,'jobs',done.body.reply);
    assert.equal(env.sqlite.prepare('SELECT due_date FROM jobs WHERE id=?').get('collision-a').due_date,friday);
    const multiday=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Vytvoř vícedenní zakázku od pondělí do středy'}));
    assert.equal(multiday.body.confirm,null);
    assert.match(multiday.body.reply,/Nejdříve vytvořte jednu zakázku/);
  }finally{env.sqlite.close();}
});

test('Assistant never adds colleagues hours to own attendance and submits a correction for approval',async()=>{
 const env=environment();
 try{
  await ready(env);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call(env,'/api/me',people.worker);
  const {attendanceInstant}=await import('../web/attendance-model.js');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const yesterday=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  for(const [id,user,hours] of [['owner-shift',people.owner.id,2],['worker-shift',people.worker.id,5]]){
   const start=attendanceInstant(yesterday+'T07:00'),end=start+hours*3600000;
   env.sqlite.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,version,created_at,updated_at) VALUES(?,?,?,?,?,'manual','manual',1,?,?)").run(id,user,user,start,end,start,end);
  }
  const hours=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Kolik hodin jsem včera odpracoval?'}));
  assert.match(hours.body.reply,/2 h 00 min/);
  const proposed=await json(await call(env,'/api/assistant',people.worker,'POST',{text:'Navrhni opravu docházky '+yesterday+' 13:00-15:00; důvod Zapomenutý příchod'}));
  assert.ok(proposed.body.confirm?.id,proposed.body.reply);
  const done=await json(await call(env,'/api/assistant',people.worker,'POST',{confirmId:proposed.body.confirm.id}));
  assert.match(done.body.reply,/čeká na schválení/);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM attendance_shifts').get().n,2);
  assert.equal(env.sqlite.prepare("SELECT status FROM attendance_corrections WHERE user_id=?").get(people.worker.id).status,'pending');
 }finally{env.sqlite.close();}
});

test('Assistant reads saved job charges for owner only',async()=>{
 const env=environment();
 try{
  await ready(env);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call(env,'/api/me',people.worker);
  const saved=await call(env,'/api/jobs/billable-assistant',people.owner,'PUT',{version:0,title:'Účtování Beta',status:'planned',assignedTo:people.worker.id});
  assert.equal(saved.status,200,await saved.clone().text());
  const rates=await json(await call(env,'/api/work-rates',people.owner,'PUT',{version:0,hourlyMinor:90000,travelMinor:40000}));
  assert.equal(rates.status,200);
  const report=await call(env,'/api/jobs/billable-assistant/service',people.owner,'PUT',{version:1,operationId:'charge-assistant',report:{date:'2026-12-01',work:'Test',workCharges:{rateId:rates.body.rate.id,hours:1.2,kilometers:31}}});
  assert.equal(report.status,200,await report.clone().text());
  const ask=person=>call(env,'/api/assistant',person,'POST',{text:'Ukaž účtování zakázky Beta'}).then(json);
  const owner=await ask(people.owner);
  assert.match(owner.body.reply,/2[\s\u00a0]?600/);
  assert.match(owner.body.reply,/Nejde o potvrzenou platbu/);
  const worker=await ask(people.worker);
  assert.match(worker.body.reply,/pouze vlastníkovi/);
  assert.doesNotMatch(worker.body.reply,/600/);
 }finally{env.sqlite.close();}
});

test('Financial period uses report date and pending subscription payments remain manager-only',async()=>{
 const env=environment();
 try{
  await ready(env);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call(env,'/api/me',people.worker);
  const saved=await call(env,'/api/jobs/period-job',people.owner,'PUT',{version:0,title:'Servis',status:'planned',dueDate:'2026-11-30',assignedTo:people.worker.id});
  assert.equal(saved.status,200,await saved.clone().text());
  const rates=await json(await call(env,'/api/work-rates',people.owner,'PUT',{version:0,hourlyMinor:90000,travelMinor:40000}));
  const report=await call(env,'/api/jobs/period-job/service',people.owner,'PUT',{version:1,operationId:'period-charge',report:{date:'2026-12-01',work:'Test',workCharges:{rateId:rates.body.rate.id,hours:1,kilometers:0}}});
  assert.equal(report.status,200,await report.clone().text());
  const ask=async(text,person=people.owner)=>(await json(await call(env,'/api/assistant',person,'POST',{text}))).body;
  assert.match((await ask('Ukaž finanční přehled 2026-12')).reply,/1 protokolů/);
  assert.match((await ask('Ukaž finanční přehled 2026-11')).reply,/0 protokolů/);
  assert.match((await ask('Ukaž finanční přehled 2026-12',people.worker)).reply,/pouze vlastníkovi/);
  await call(env,'/api/customers/pay-customer',people.owner,'PUT',{version:0,name:'Předplatitel',phones:[],addresses:[]});
  const {subToday,subAddDays}=await import('../web/subscription-model.js');
  const today=subToday(),start=subAddDays(today,-30);
  const sub=await call(env,'/api/subscriptions/pay-sub/activate',people.owner,'POST',{version:0,operationId:'pay-op',periodId:'pay-period',customerId:'pay-customer',tariffId:'tariff-low',assignedTo:people.worker.id,startDate:start,endDate:subAddDays(today,300)});
  assert.equal(sub.status,200,await sub.clone().text());
  const payments=await ask('Ukaž platby po splatnosti');
  assert.match(payments.reply,/Předplatitel/);
  assert.match(payments.reply,/2[\s\u00a0]?990/);
  assert.match((await ask('Ukaž neuhrazené platby',people.worker)).reply,/pouze správci/);
 }finally{env.sqlite.close();}
});

test('Fleet expenses use recorded amounts, and unavailable purchases or profit never fabricate data',async()=>{
 const env=environment();
 try{
  await ready(env);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call(env,'/api/me',people.worker);
  const car=await call(env,'/api/vehicles/car-assistant',people.owner,'PUT',{operationId:'car-op',version:0,name:'Dodávka',plate:'1A1 1234',odometer:1000,leadDays:30});
  assert.equal(car.status,200,await car.clone().text());
  const fuel=await call(env,'/api/vehicles/car-assistant/entries/fuel-assistant',people.owner,'PUT',{operationId:'fuel-op',version:0,kind:'fuel',date:'2026-12-01',odometer:1100,costMinor:175000,litersMilli:50000,full:true});
  assert.equal(fuel.status,200,await fuel.clone().text());
  const ask=async(text,person=people.owner)=>(await json(await call(env,'/api/assistant',person,'POST',{text}))).body;
  const result=await ask('Ukaž výdaje vozidel 2026-12');
  assert.match(result.reply,/1[\s\u00a0]?750/);
  assert.match(result.reply,/0 z 1/);
  assert.match((await ask('Ukaž výdaje vozidel 2026-12',people.worker)).reply,/pouze správci/);
  assert.match((await ask('Ukaž nákupy a zálohy')).reply,/nemají.*evidenci/);
  assert.match((await ask('Spočítej ziskovost zakázky Beta')).reply,/nelze určit/);
 }finally{env.sqlite.close();}
});

test('Conversational Czech reads real records and clarifies rather than proposing ambiguous attendance writes', async()=>{
 const env=environment();
 try{
  await ready(env);
  const created=await json(await call(env,'/api/customers/cesky',people.owner,'PUT',{version:0,name:'Jan Novák',phones:[],addresses:[]}));
  assert.equal(created.status,200);
  const read=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Můžeš mi najít zákazníka Jana Nováka?'}));
  assert.equal(read.status,200);
  assert.match(read.body.reply,/Jan Novák/);
  assert.equal(read.body.confirm,null);
  for(const text of ['Nejsem na cestě k zákazníkovi','Jsem v práci?','Kdy mám ukončit práci?','Ukonči docházku a zahaj směnu']){
   const response=await json(await call(env,'/api/assistant',people.owner,'POST',{text}));
   assert.equal(response.status,200,text);
   assert.equal(response.body.confirm,null,text);
   assert.ok(!response.body.mutated,text);
  }
  const proposal=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Můžeš mi vytvořit zakázku Kontrola filtru?'}));
  assert.ok(proposal.body.confirm?.id);
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola filtru'").get().n,0);
 }finally{env.sqlite.close();}
});

test('Keyword based job proposal resolves named customer and calendar date without guessing or saving',async()=>{
 const env=environment();
 try{
  await ready(env);
  await call(env,'/api/customers/keyword-customer',people.owner,'PUT',{version:0,name:'Jan Novák',phones:[],addresses:[]});
  const result=await json(await call(env,'/api/assistant',people.owner,'POST',{text:'Na 15. dubna 2027 vytvoř mi prosím zakázku Servis závlahy u Nováka'}));
  assert.equal(result.status,200);
  assert.match(result.body.reply,/2027-04-15/);
  assert.match(result.body.reply,/Jan Novák/);
  assert.ok(result.body.confirm?.id);
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Servis závlahy'").get().n,0);
  const saved=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:result.body.confirm.id}));
  assert.equal(saved.status,200);
  assert.equal(saved.body.mutated,'jobs');
  const row=env.sqlite.prepare("SELECT due_date,customer_id FROM jobs WHERE title='Servis závlahy'").get();
  assert.equal(row.due_date,'2027-04-15');
  assert.equal(row.customer_id,'keyword-customer');
  for(const text of ['Vytvoř zakázku na 15. dubna','Vytvoř zakázku Servis na 31. dubna','Vytvoř zakázku Servis na 15. dubna nebo 16. dubna']){
   const reply=await json(await call(env,'/api/assistant',people.owner,'POST',{text}));
   assert.equal(reply.status,200);
   assert.equal(reply.body.confirm,null);
   assert.match(reply.body.reply,/Nic jsem nezměnil/);
  }
 }finally{env.sqlite.close();}
});

test('Assistant remembers missing title and date in a scoped one-use draft, then requires confirmation',async()=>{
 const env=environment();
 try{
  await ready(env);
  const send=async(text,context,person=people.owner,extra)=>json(await call(env,'/api/assistant',person,'POST',{text,context},extra));
  const first=await send('Vytvoř zakázku na 15. dubna 2027');
  assert.ok(first.body.context.draftId);
  assert.equal(first.body.confirm,null);
  const next=await send('Servis závlahy',first.body.context);
  assert.ok(next.body.confirm?.id);
  assert.match(next.body.reply,/Servis závlahy/);
  assert.match(next.body.reply,/2027-04-15/);
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Servis závlahy'").get().n,0);
  const replay=await send('Jiný servis',first.body.context);
  assert.equal(replay.body.confirm,null);
  const bad=await send('Vytvoř zakázku Výměna filtru na 31. dubna 2027');
  assert.ok(bad.body.context.draftId);
  const fixed=await send('15. května 2027',bad.body.context);
  assert.ok(fixed.body.confirm?.id);
  assert.match(fixed.body.reply,/2027-05-15/);
  assert.match(fixed.body.reply,/Výměna filtru/);
  const third=await send('Vytvoř zakázku na 20. dubna 2027');
  const cancelled=await send('Zruš',third.body.context);
  assert.match(cancelled.body.reply,/zrušil/);
  assert.equal((await send('Nový servis',third.body.context)).body.confirm,null);
  const expired=await send('Vytvoř zakázku na 21. dubna 2027');
  env.sqlite.prepare('UPDATE assistant_events SET expires_at=0 WHERE id=?').run(expired.body.context.draftId);
  assert.equal((await send('Další servis',expired.body.context)).body.confirm,null);
 }finally{env.sqlite.close();}
});

test('Assistant disambiguates customers using a numbered continuation and rejects foreign drafts',async()=>{
 const env=environment();
 try{
  await ready(env);
  for(const [id,name] of [['pnovak','Petr Novák'],['jnovak','Jan Novák']])await call(env,'/api/customers/'+id,people.owner,'PUT',{version:0,name,phones:[],addresses:[]});
  const send=async(text,context,person=people.owner,extra)=>json(await call(env,'/api/assistant',person,'POST',{text,context},extra));
  const pending=await send('Vytvoř zakázku Servis u Nováka na 15. dubna 2027');
  assert.ok(pending.body.context.draftId);
  assert.equal(pending.body.confirm,null);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call(env,'/api/me',people.worker);
  assert.equal((await send('1',pending.body.context,people.worker)).body.confirm,null);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.admin.email,role:'admin'});
  await call(env,'/api/me',people.admin);
  assert.equal((await send('1',pending.body.context,people.admin)).body.confirm,null);
  assert.equal((await send('1',pending.body.context,people.owner,{'x-work-diary-preview-role':'reader'})).body.confirm,null);
  const selected=await send('Jan Novák',pending.body.context);
  assert.ok(selected.body.confirm?.id);
  assert.match(selected.body.reply,/Jan Novák/);
  const event=env.sqlite.prepare('SELECT payload FROM assistant_events WHERE id=?').get(selected.body.confirm.id);
  assert.equal(JSON.parse(event.payload).params.customerId,'jnovak');
  assert.equal((await send('2',pending.body.context)).body.confirm,null);
  const numbered=await send('Vytvoř zakázku Další servis u Nováka na 15. dubna 2027');
  const numberedChoice=await send('1',numbered.body.context);
  assert.ok(numberedChoice.body.confirm?.id);
  const reset=await send('Vytvoř zakázku na 22. dubna 2027');
  const newCommand=await send('Co máme dnes za práci?',reset.body.context);
  assert.equal(newCommand.body.context.draftId,undefined);
  assert.equal((await send('Výměna filtru',reset.body.context)).body.confirm,null);
 }finally{env.sqlite.close();}
});

test('Multiple independent requests return actual read results and individually confirmed write proposals',async()=>{
 const env=environment();
 try{
  await ready(env);
  const send=async(text,person=people.owner)=>json(await call(env,'/api/assistant',person,'POST',{text}));
  const read=await send('Co máme dnes za práci a co máme zítra za práci?');
  assert.equal(read.status,200);
  assert.equal(read.body.parts.length,2);
  assert.match(read.body.parts[0].reply,/Dnes|dnes/);
  assert.match(read.body.parts[1].reply,/Zítra|zítra/);
  assert.equal(read.body.confirm,null);
  const proposed=await send('Vytvoř zakázku Kontrola A na 15. dubna 2027 a založ zakázku Kontrola B na 16. dubna 2027');
  assert.equal(proposed.body.parts.length,2);
  const ids=proposed.body.parts.map(p=>p.confirm?.id);
  assert.ok(ids.every(Boolean));
  assert.notEqual(ids[0],ids[1]);
  assert.equal(proposed.body.confirm,null);
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title LIKE 'Kontrola %'").get().n,0);
  const first=await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:ids[0]}));
  assert.equal(first.body.mutated,'jobs');
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola A'").get().n,1);
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM jobs WHERE title='Kontrola B'").get().n,0);
  await json(await call(env,'/api/assistant',people.owner,'POST',{cancelId:ids[1]}));
  const mixed=await send('Co nás čeká zítra a vytvoř zakázku Kontrola C na 17. dubna 2027');
  assert.equal(mixed.body.parts.length,2);
  assert.ok(mixed.body.parts[1].confirm?.id);
  const before=env.sqlite.prepare("SELECT count(*) n FROM assistant_events WHERE kind='proposal'").get().n;
  for(const text of ['Vytvoř zakázku Test a přiřaď Marka','Vytvoř zakázku Test a smaž zakázku Alfa','Vytvoř zakázku Test a vytvoř zakázku Test','Ukonči docházku a zahaj směnu']){
    const result=await send(text);
    assert.equal(result.body.confirm,null,text);
    assert.equal(result.body.parts,undefined,text);
    assert.match(result.body.reply,/Nic jsem nezměnil/,text);
  }
  assert.equal(env.sqlite.prepare("SELECT count(*) n FROM assistant_events WHERE kind='proposal'").get().n,before);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});
  await call(env,'/api/me',people.worker);
  const worker=await send('Co máme dnes za práci a vytvoř zakázku Test',people.worker);
  assert.equal(worker.body.parts.length,2);
  assert.equal(worker.body.parts[1].confirm,null);
 }finally{env.sqlite.close();}
});

test('Approved personal aliases resolve generic reads only and are isolated by account',async()=>{
 const env=environment();
 try{
  await ready(env);
  const send=async(text,person=people.owner,extra)=>json(await call(env,'/api/assistant',person,'POST',{text},extra));
  const proposed=await send('Zapamatuj příkaz Ranní přehled; Co máme dnes za práci?');
  assert.ok(proposed.body.confirm?.id);
  assert.match((await send('Ranní přehled')).body.reply,/nerozumím/);
  await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:proposed.body.confirm.id}));
  const learned=await send('ranni prehled');
  assert.match(learned.body.reply,/Dnes|dnes/);
  assert.equal(learned.body.confirm,null);
  assert.match((await send('Ukaž naučené příkazy')).body.reply,/Ranní přehled/);
  await call(env,'/api/invitations',people.owner,'POST',{email:people.admin.email,role:'admin'});
  await call(env,'/api/me',people.admin);
  assert.match((await send('Ranní přehled',people.admin)).body.reply,/nerozumím/);
  assert.match((await send('Ranní přehled',people.owner,{'x-work-diary-preview-role':'reader'})).body.reply,/nerozumím/);
  for(const text of ['Zapamatuj příkaz Ranní agenda; Vytvoř zakázku Test','Zapamatuj příkaz Ranní agenda; Najdi zákazníka Nováka','Zapamatuj příkaz Vytvoř zakázku; Co máme dnes za práci?','Zapamatuj příkaz Ranní agenda; Co máme dnes za práci a co máme zítra za práci?'])assert.equal((await send(text)).body.confirm,null,text);
  const forget=await send('Zapomeň příkaz Ranní přehled');
  assert.ok(forget.body.confirm?.id);
  assert.match((await send('Ranní přehled')).body.reply,/Dnes|dnes/);
  await json(await call(env,'/api/assistant',people.owner,'POST',{confirmId:forget.body.confirm.id}));
  assert.match((await send('Ranní přehled')).body.reply,/nerozumím/);
 }finally{env.sqlite.close();}
});
