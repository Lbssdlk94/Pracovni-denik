import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardMarkup,dashboardScope} from '../web/overview-dashboard.js';
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const job={id:'j1',title:'Job <1>',dueDate:'2026-12-09',status:'in_progress'};
const data={mode:'company',stats:{todayVisits:2,inProgress:1,workersInWork:2,workersTotal:4,todayWorkMs:7200000},todayJobs:[job],activeJobs:[job],people:[{name:'Tech',state:'work',workMs:600000}],obligations:{items:[{id:'receipt:r1',kind:'receipt',title:'Účtenka <1>',label:'Chybějící účtenka',discipline:'garden'},{id:'document:d1',kind:'document',title:'Protokol'}],counts:{receipt:1,document:1},total:2,truncated:false}};
const render=opts=>dashboardMarkup({data,mode:'company',manage:true,enabled:()=>true,esc,online:true,...opts});
test('manager overview shows real company metrics, team and categorized obligations',()=>{
 const html=render({filter:'receipt'});assert.match(html,/2 \/ 4/);assert.match(html,/2 h 00 min/);assert.match(html,/Tech/);assert.match(html,/data-overview-obligation="receipt:r1"/);assert.doesNotMatch(html,/data-overview-obligation="document:d1"/);assert.match(html,/Účtenka &lt;1>/);assert.doesNotMatch(html,/data-overview-quick/);
});
test('personal scope offers job actions only for a current or unambiguous assigned job',()=>{
 const own={...data,mode:'personal',people:[],todayJobs:[{...job,serviceApproval:'confirmed'}],myState:{active:{jobId:job.id,kind:'work'}}};const opts={data:own,mode:'personal',manage:false,canWrite:true};
 assert.doesNotMatch(render({...opts,data:{...own,myState:{active:null}}}),/data-overview-quick="finish"/);
 const html=render(opts);for(const action of ['material','receipt','report','finish'])assert.match(html,new RegExp('data-overview-quick="'+action+'" data-job-id="j1"'));assert.doesNotMatch(html,/Tech|Celý tým/);
 assert.doesNotMatch(render({...opts,data:{...own,todayJobs:[job,{...job,id:'j2'}]}}),/data-overview-quick/);
 assert.doesNotMatch(render({...opts,canWrite:false}),/data-overview-quick|overview-obligations/);
 assert.doesNotMatch(render({...opts,enabled:()=>false}),/data-overview-quick|Dnešní zakázky/);
});
test('offline dashboards hide server-derived data and scope includes company/permissions',()=>{
 assert.equal(render({online:false}),'');
 const base={user:{id:'u',role:'worker'},workspace:{selectedDiscipline:'garden',authorizationVersion:1},permissions:{write:true}};
 assert.notEqual(dashboardScope(base),dashboardScope({...base,workspace:{...base.workspace,selectedDiscipline:'irrigation'}}));assert.notEqual(dashboardScope(base),dashboardScope({...base,permissions:{write:false}}));
});
test('today attendance uses recorded shifts and subtracts recorded break duration',()=>{
 const start=Date.parse('2026-12-09T07:00:00+01:00'),end=start+5*3600000;
 const html=render({data:{...data,mode:'personal',asOf:end,attendance:{activeShift:null,shifts:[{startAt:start,endAt:end}],breakMs:1800000}},mode:'personal',manage:false,canWrite:true});
 assert.match(html,/07:00/);assert.match(html,/12:00/);assert.match(html,/4 h 30 min/);
});
