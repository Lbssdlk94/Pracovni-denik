import test from 'node:test';
import assert from 'node:assert/strict';
import {jobMapPeriod,moveJobMapPeriod,mapJobOnDay,jobMapPlannerMarkup} from '../web/job-map-planner.js';
test('Map planner follows calendar weeks, months and term-specific workers and hours',()=>{
 assert.deepEqual(jobMapPeriod('week','2026-12-04'),{from:'2026-11-30',to:'2026-12-06'});
 assert.deepEqual(jobMapPeriod('month','2028-02-15'),{from:'2028-02-01',to:'2028-02-29'});
 assert.equal(moveJobMapPeriod('all','2026-12-05',1),'2026-12-12');
 assert.equal(moveJobMapPeriod('month','2026-12-31',1),'2027-01-01');
 const j=mapJobOnDay({assignedTos:['a'],mapTerms:[{date:'2026-12-04',start:'09:00',end:'11:30',people:['b']}]},'2026-12-04');
 assert.deepEqual(j.assignedTos,['b']);assert.equal(j.estimatedMinutes,150);assert.equal(j.plannedStart,'09:00');
});
test('Map timeline exposes worker/date drop targets while job cards retain selection',()=>{
 const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
 for(const range of ['day','week','month','all']){
 const html=jobMapPlannerMarkup({jobs:[{id:'one',title:'Work',customerName:'<unsafe>',dueDate:'2026-12-04',assignedTo:'a',assignedTos:['a'],plannedStart:'09:00',estimatedMinutes:60}],people:[{id:'a',name:'Technik'}],range,day:'2026-12-04',to:'2026-12-04',esc});
 assert.match(html,/data-map-plan-select="one"/);assert.match(html,/&lt;unsafe>/);assert.doesNotMatch(html,/draggable|data-planner-drag/);{assert.match(html,/data-planner-drop data-drop-person="a"/);assert.match(html,/data-drop-date="2026-12-04"/);}
 }
});

test('Unplanned queue retains a dated weekly target in all-current mode',()=>{const html=jobMapPlannerMarkup({jobs:[{id:'unplanned',title:'Unplanned',assignedTos:[]}],people:[{id:'worker',name:'Technik'}],range:'all',day:'2026-12-05',esc:String});assert.match(html,/data-drop-person="worker"/);assert.match(html,/data-drop-date="2026-12-05"/);});
