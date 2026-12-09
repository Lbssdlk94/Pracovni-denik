import test from 'node:test';import assert from 'node:assert/strict';import {partitionWorkerJobs} from '../web/job-workflow-model.js';
const today='2026-12-09',job=(id,status='planned',extra={})=>({id,status,dueDate:today,...extra});
const ids=rows=>rows.map(j=>j.id);
test('worker list keeps actionable jobs up front and isolates own pending and completed work',()=>{
 const rows=[job('done','done'),job('next'),job('mine','in_progress',{myCloseout:{date:today,state:'pending'}}),job('other','in_progress',{closeoutPending:1}),job('returned','in_progress',{myCloseout:{date:today,state:'returned'}}),job('active','in_progress',{myCloseout:{date:today,state:'pending'},myTime:{active:{jobId:'active'}}}),job('incomplete','incomplete'),job('multi','in_progress',{myCloseout:{date:today,state:'pending'},visits:[{date:'2026-12-10'}]}),job('approved','in_progress',{myCloseout:{date:today,state:'approved'}})];
 const all=partitionWorkerJobs(rows,{today});assert.deepEqual(ids(all.review),['approved','mine']);assert.deepEqual(ids(all.done),['done']);assert.deepEqual(ids(all.incomplete),['incomplete']);assert.deepEqual(ids(all.active),['active','multi','other','returned','next']);
 const day=partitionWorkerJobs(rows,{day:today,today});assert.ok(ids(day.review).includes('multi'));const future=partitionWorkerJobs([rows[7]],{day:'2026-12-10',today});assert.deepEqual(ids(future.active),['multi']);
});
test('historical pending own completion is archived only without a later visit',()=>{
 const prior=job('old','in_progress',{dueDate:'2026-12-08',completionPercent:100,myCloseout:{date:'2026-12-08',state:'pending'}});assert.deepEqual(ids(partitionWorkerJobs([prior],{today}).review),['old']);assert.deepEqual(ids(partitionWorkerJobs([{...prior,completionPercent:60}],{today}).active),['old']);assert.deepEqual(ids(partitionWorkerJobs([{...prior,dueEndDate:'2026-12-10'}],{today}).active),['old']);
});
test('team review uses authorized team closeout counts while worker keeps own work active',()=>{
 const pending=job('team','in_progress',{closeoutPending:1});
 assert.deepEqual(ids(partitionWorkerJobs([pending],{today,team:true}).review),['team']);
 assert.deepEqual(ids(partitionWorkerJobs([pending],{today}).active),['team']);
 assert.deepEqual(ids(partitionWorkerJobs([{...pending,dueDate:'2026-12-10'}],{today,team:true}).active),['team']);
});

test('team day and calendar keep a later visit active while an earlier report awaits review',()=>{
 const pending=job('multi-team','in_progress',{closeoutPending:1,closeoutPendingDays:['2026-12-09'],visits:[{date:'2026-12-09'},{date:'2026-12-10'}]});
 assert.deepEqual(ids(partitionWorkerJobs([pending],{day:today,today,team:true}).review),['multi-team']);
 assert.deepEqual(ids(partitionWorkerJobs([pending],{day:'2026-12-10',today,team:true}).active),['multi-team']);
 assert.deepEqual(ids(partitionWorkerJobs([{...pending,closeoutPendingDays:undefined}],{day:'2026-12-10',today,team:true}).active),['multi-team']);
});
