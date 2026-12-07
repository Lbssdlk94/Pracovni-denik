import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeJobKinds, parseWorkQuestion, workPhase, phaseClause, filterJobs, formatSelectionReply, groupByCustomer, selectionSummary} from '../web/job-selection.js';

const today = '2026-11-23';
const kinds = mergeJobKinds([{id:'hedge', label:'Střih živého plotu', aliases:['strih','strihy']}]);

test('Phase comes from stored status and every appointment, never from a note or a passed date', ()=>{
  assert.equal(workPhase({status:'planned', dueDate:''}), 'waiting');
  assert.equal(workPhase({status:'planned', dueDate:'2020-01-02'}), 'scheduled');
  assert.equal(workPhase({status:'planned', dueDate:'', terms:[{date:'2026-12-01'},{date:'2026-12-02'}]}), 'scheduled');
  assert.equal(workPhase({status:'planned'}), 'scheduled');
  assert.equal(workPhase({status:'in_progress', dueDate:''}), 'active');
  assert.equal(workPhase({status:'on_way', dueDate:'2020-01-02'}), 'active');
  assert.equal(workPhase({status:'done', dueDate:'', protocolStatus:'draft'}), 'done');
  assert.equal(workPhase({status:'incomplete', dueDate:''}), 'incomplete');
  assert.equal(workPhase({status:'planned', dueDate:'', deleted:1}), 'cancelled');
  assert.equal(phaseClause('open', true).includes('description'), false);
  assert.match(phaseClause('open', true), /job_terms/);
  assert.equal(phaseClause('archived', true), '1=0');
  assert.equal(phaseClause('nope', true), '');
  const rows = [
    {id:'wait', customerId:'a', customerName:'Novák', title:'Čeká', jobType:'installation', status:'planned', dueDate:'', description:'zmínka o servisu'},
    {id:'plan', customerId:'a', customerName:'Novák', title:'Termín', jobType:'installation', status:'planned', dueDate:'2026-12-01'},
    {id:'live', customerId:'b', customerName:'Novák', title:'Práce', jobType:'installation', status:'in_progress', dueDate:'2026-12-02'},
    {id:'done', customerId:'a', customerName:'Novák', title:'Hotovo', jobType:'installation', status:'done', dueDate:'2026-12-01', protocolStatus:'missing'},
    {id:'service', customerId:'a', customerName:'Novák', title:'Servis', jobType:'service', status:'planned', dueDate:''}
  ];
  const open = filterJobs(rows, {kind:'installation', phase:'open'});
  assert.deepEqual(open.jobs.map(job=>job.id), ['wait','plan','live']);
  assert.equal(open.customers, 2);
  const waiting = filterJobs(rows, {kind:'installation', phase:'waiting'});
  assert.deepEqual(waiting.jobs.map(job=>job.id), ['wait']);
  assert.equal(groupByCustomer([{customerId:'a', customerName:'Novák', id:'1'},{customerId:'b', customerName:'Novák', id:'2'}]).length, 2);
  const reply = formatSelectionReply(open.jobs.slice(0, 1), {total:5, customers:4, counts:{waiting:2, scheduled:2, active:1}, phase:'open', kindLabel:'Realizace'});
  assert.match(reply, /Našel jsem 5 neukončených zakázek druhu Realizace u 4 zákazníků: 2 čekají na naplánování, 2 jsou naplánované a 1 probíhá/);
  assert.match(reply, /Ukazuji 1 z 5/);
  assert.match(selectionSummary({phase:'open', kindLabel:'Realizace', total:0, customers:0, counts:{}}), /nenahradil hotovými/);
});

