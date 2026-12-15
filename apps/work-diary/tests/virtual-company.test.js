import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {api} from '../worker/api.js';
import {dispatchProtocolEmails} from '../worker/protocol-emails.js';
import {createServiceProtocolPDF} from '../web/service-protocol-pdf.js';
import {environment, people, request} from './fixtures.mjs';

test('Virtuální firma • společný výjezd od ranní směny po schválené PDF', async t => {
  const env = environment();
  const background = [];
  const ctx = {waitUntil(task) { background.push(task); }};
  t.after(async () => {
    try { await Promise.all(background); }
    finally { env.sqlite.close(); }
  });
  const network = [];
  const mailbox = [];
  env.RESEND_API_KEY='local-test';
  env.SERVICE_EMAIL_FROM='office@example.invalid';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      mailbox.push(JSON.parse(options.body));
      return new Response('{}');
    }
    if (String(url).split('?')[0] === './protocol-font.ttf') {
      return new Response(readFileSync(new URL('../web/protocol-font.ttf', import.meta.url)));
    }
    if (String(url).startsWith('https://photon.komoot.io/api/?')) return Response.json({features:[]});
    network.push(String(url));
    throw Error('External requests disabled');
  });
  const date = '2026-11-09';
  const at = time => Date.parse(date + 'T' + time + ':00+01:00');
  let now = at('06:30');
  t.mock.method(Date, 'now', () => now);
  const {owner, admin, worker:driver} = people;
  const helper = {id:'sim-helper', email:'helper@example.invalid'};
  const team = [driver, helper];
  const op = () => crypto.randomUUID();
  async function call(person, path, method='GET', body, expected=200) {
    const response = await api(request(path,person,method,body),env,ctx);
    const result = await response.json();
    assert.equal(response.status,expected,person.id+' '+method+' '+path+' '+JSON.stringify(result).slice(0,400));
    return result;
  }

  await call(owner,'/api/me');
  for (const person of [admin,...team]) {
    await call(owner,'/api/invitations','POST',{email:person.email,role:person===admin?'admin':'worker'});
    await call(person,'/api/me');
  }
  const recipient = 'customer@example.invalid';
  await call(admin,'/api/customers/sim','PUT',{name:'Testovací zahrada',version:0,email:recipient,
    phones:[],addresses:[{id:'gate',address:'Zkušební 1',city:'Březnice'}]});
  const path = '/api/jobs/sim-service';
  const job = async () => (await call(admin,path)).job;
  await call(admin,path,'PUT',{title:'Oprava potrubí',version:0,customerId:'sim',customerAddressId:'gate',
    jobType:'service',dueDate:date,status:'planned',assignedTo:driver.id,assignedTos:team.map(w=>w.id)});

  const itemId = 'mc_i_pipe';
  await call(owner,'/api/materials/catalog/items/'+itemId,'PUT',{version:0,name:'Trubka PE 32',
    categoryId:'mc_i_material-category-pipes',sku:'PE32',unit:'m',priceMinor:2500,
    purchasePriceMinor:1200,currency:'CZK',active:true,company:'both'});
  for (const id of ['central','van']) {
    await call(owner,'/api/stock/warehouses/'+id,'PUT',{version:0,name:id,kind:'other',
      responsibleId:id==='van'?driver.id:null,company:'both',active:true,operationId:op()});
  }
  const movement = (kind,targetId,quantity) => call(admin,'/api/stock/movements','POST',{
    operationId:op(),kind,targetId,sourceId:'central',items:[{itemId,quantity}]});
  await movement('receipt','central',100);
  await movement('transfer','van',30);
  const balance = id => env.sqlite.prepare('SELECT quantity_milli AS n FROM stock_balances WHERE warehouse_id=? AND item_id=?').get(id,itemId).n/1000;
  assert.equal(balance('central'),70);
  assert.equal(balance('van'),30);
  assert.equal((await call(helper,'/api/stock')).warehouses.length,0);

  const shifts = [];
  const punch = (person,kind,extra={}) => call(person,'/api/attendance/punch','POST',{
    mutationId:op(),kind,gpsStatus:'captured',position:{latitude:49.56,longitude:13.95,accuracy:6},...extra});
  for (const [i,w] of team.entries()) {
    now = at(i===0?'07:00':'07:15');
    shifts.push((await punch(w,'arrival')).shift);
  }
  now = at('08:00');
  await call(admin,path+'/time/actions','POST',{operationId:op(),action:'work',at:now,
    workers:team.map(w=>({userId:w.id,version:0}))});
  now = at('14:30');
  const work = 'Výměna poškozeného potrubí a zkouška těsnosti';
  const protocol = {version:(await job()).version,operationId:op(),finalizeReport:true,stockConfirmed:true,
    report:{date,work,materialItems:[{itemId,itemVersion:1,quantity:12.5,warehouseId:'van'}],photoIds:[]}};
  // Repeated mobile submission after a lost response must not consume stock twice.
  for (let n=0;n<2;n++) {
    await call(driver,path+'/service','PUT',protocol);
    assert.equal(balance('van'),17.5);
  }
  for (const w of team) {
    const id = op();
    await call(w,path+'/closeout','POST',{operationId:id,version:(await job()).version,
      outcome:'finished',work:w===driver?work:'Výkop a zásyp',photoIds:[]});
    const review = {id,operationId:op(),state:'approved',version:1};
    await call(w,path+'/closeout','PATCH',review,403);
    await call(admin,path+'/closeout','PATCH',review);
  }
  await call(admin,path+'/status','PATCH',{status:'done',version:(await job()).version});
  assert.equal((await job()).status,'done');
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM job_time_intervals WHERE end_at IS NULL').get().n,0);
  now = at('15:00');
  for (const [i,w] of team.entries()) {
    await punch(w,'departure',{shiftId:shifts[i].id,version:shifts[i].version});
  }
  const {summary} = await call(admin,'/api/attendance?month=2026-11&userId=all');
  assert.deepEqual(team.map(w=>summary.find(s=>s.userId===w.id).durationMs/60000),[480,465]);

  const snapshot = await call(owner,path+'/service');
  assert.equal(snapshot.report.work,work);
  assert.equal(snapshot.job.customerEmail,recipient);
  const {blob,filename} = await createServiceProtocolPDF({snapshot});
  const pdf = Buffer.from(await blob.arrayBuffer());
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  const form = new FormData();
  form.set('pdf',blob,filename);
  form.set('metadata',JSON.stringify({jobVersion:snapshot.job.version,reportVersion:snapshot.report.version,recipient}));
  const email = path+'/protocol-emails/sim-pdf';
  const {requests:[pending]} = await call(owner,email,'PUT',form);
  assert.equal(pending.state,'pending');
  const approval = {recipient,sha256:pending.sha256};
  await call(driver,email+'/approve','POST',approval,403);
  assert.equal((await dispatchProtocolEmails(env)).sent,0);
  assert.equal(mailbox.length,0);
  const approved = await call(owner,email+'/approve','POST',approval);
  assert.equal(approved.requests[0].state,'sent');
  assert.equal((await dispatchProtocolEmails(env)).sent,0);
  assert.equal(mailbox.length,1);
  assert.deepEqual(mailbox[0].to,[recipient]);
  assert.deepEqual(Buffer.from(mailbox[0].attachments[0].content,'base64'),pdf);
  await Promise.all(background);
  assert.deepEqual(network,[]);
  assert.deepEqual(env.sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
});
