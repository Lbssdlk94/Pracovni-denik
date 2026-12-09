import test from 'node:test';
import assert from 'node:assert/strict';
import {buildJobTimeline,moveTimelineDay,timelineMinute,jobVisitsOnDay} from '../web/job-timeline-model.js';
const job=(id,startTime,endTime,extra={})=>({id,startTime,endTime,assignedTo:'a',assignedTos:['a'],plannedStart:startTime,estimatedMinutes:startTime&&endTime?(timelineMinute(endTime)-timelineMinute(startTime)):null,...extra});
test('Timeline packs overlaps into tracks, adjacent visits share a track, shared jobs keep separate employee rows',()=>{
 const jobs=[job('1','08:00','10:00'),job('2','09:00','11:00'),job('3','10:00','12:00'),job('4','12:00','13:00',{assignedTos:['a','b']})],people=[{id:'a',name:'Adam'},{id:'b',name:'Bára'}],r=buildJobTimeline(jobs,people);assert.equal(r.rows.length,2);assert.equal(r.rows[0].tracks,2);assert.deepEqual(r.rows[0].events.map(e=>e.track),[0,1,0,0]);assert.deepEqual(r.rows[0].events.map(e=>e.overlap),[true,true,true,false]);assert.equal(r.rows[1].events[0].job.id,'4');assert.equal(r.overlapCount,3);assert.equal(r.timedCount,4);
 const adjacent=buildJobTimeline([job('a','08:00','09:00'),job('b','09:00','10:00')]);assert.equal(adjacent.rows[0].tracks,1);assert.equal(adjacent.overlapCount,0);
 const nested=buildJobTimeline([job('a','08:00','12:00'),job('b','09:00','11:00'),job('c','09:30','10:00')]);assert.equal(nested.rows[0].tracks,3);
 const worker=buildJobTimeline(jobs,[],{id:'b',name:'Bára'});assert.equal(worker.rows.length,1);assert.equal(worker.rows[0].name,'Bára');assert.equal(worker.timedCount,1);
});
test('Timeline never fabricates missing end times, preserves exact positions and includes midnight/late visits',()=>{
 const r=buildJobTimeline([job('early','00:00','00:30'),job('late','23:15','23:59'),job('partial','08:00','',{plannedStart:''}),job('none','',''),job('invalid','24:00','25:00'),job('backward','12:00','11:00',{plannedStart:''})]);assert.equal(r.from,0);assert.equal(r.to,1440);assert.equal(r.untimed.length,4);assert.equal(r.rows[0].events[0].left,0);assert.equal(r.rows[0].events[0].width,30/1440*100);assert.equal(r.rows[0].events[1].left,1395/1440*100);assert.equal(timelineMinute('00:00'),0);assert.equal(timelineMinute('23:59'),1439);assert.equal(timelineMinute('24:00'),null);
 const duplicate=buildJobTimeline([job('a','08:00','09:00'),job('a','08:00','09:00')]);assert.equal(duplicate.timedCount,1);assert.equal(duplicate.rows[0].events.length,1);
});
test('Day navigation handles month/year boundaries, leap days and supported date limits',()=>{assert.equal(moveTimelineDay('2026-12-31',1),'2027-01-01');assert.equal(moveTimelineDay('2028-02-28',1),'2028-02-29');assert.equal(moveTimelineDay('2026-03-01',-1),'2026-02-28');assert.equal(moveTimelineDay('1000-01-01',-1),'1000-01-01');assert.equal(moveTimelineDay('9999-12-31',1),'9999-12-31');});

test("Legacy arrival-like windows and unknown duration never manufacture work conflicts",()=>{const r=buildJobTimeline([job("old","08:00","12:00",{plannedStart:"",estimatedMinutes:null}),job("known","09:00","10:00"),job("unknown","09:15","",{estimatedMinutes:null})]);assert.equal(r.overlapCount,0);assert.equal(r.legacyCount,1);assert.equal(r.missingDurationCount,1);});

test('Multi-day job shows only individually scheduled people and times on each day',()=>{
 const multi=job('multi','07:00','15:00',{dueDate:'2026-12-07',dueEndDate:'2026-12-10',assignedTos:['a','b'],dailySchedule:[
 {date:'2026-12-07',userId:'a',startTime:'07:00',endTime:'15:00'},
 {date:'2026-12-07',userId:'b',startTime:'08:00',endTime:'11:00'},
 {date:'2026-12-08',userId:'b',startTime:'07:00',endTime:'15:00'}]});
 const people=[{id:'a',name:'Adam'},{id:'b',name:'Bára'}];
 const first=buildJobTimeline([multi],people,null,{day:'2026-12-07'});
 assert.equal(first.rows.length,2);
 assert.equal(first.rows.find(r=>r.id==='a').events[0].end-first.rows.find(r=>r.id==='a').events[0].start,480);
 assert.equal(first.rows.find(r=>r.id==='b').events[0].end-first.rows.find(r=>r.id==='b').events[0].start,180);
 const second=buildJobTimeline([multi],people,null,{day:'2026-12-08'});
 assert.deepEqual(second.rows.map(r=>r.id),['b']);
 assert.equal(second.rows[0].events[0].job.id,'multi');
 assert.equal(buildJobTimeline([multi],people,{id:'a'},{day:'2026-12-08'}).timedCount,0);
 assert.deepEqual(jobVisitsOnDay([multi],'2026-12-09'),[]);
 const range={...multi,dailySchedule:[]};
 assert.equal(jobVisitsOnDay([range],'2026-12-10')[0].id,'multi');
 assert.deepEqual(jobVisitsOnDay([range],'2026-12-11'),[]);
});

test('Explicit visits project every day even outside the legacy range, without doubling the old schedule',()=>{
 const days=['2026-12-09','2026-12-10','2026-12-11'];
 const multi=job('project','12:00','14:00',{dueDate:days[0],assignedTos:['a','b'],dailySchedule:[{date:days[0],userId:'a',startTime:'12:00',endTime:'14:00'}],visits:[
  {date:days[0],start:'12:00',end:'14:00',userId:'a'},
  {date:days[1],start:'08:00',end:'10:00',userId:'a'},
  {date:days[2],start:'08:00',end:'10:00',userId:'b'}
 ]});
 const people=[{id:'a',name:'Adam'},{id:'b',name:'Bára'}];
 for(const [i,day] of days.entries()){
  const other=Array.from({length:[2,3,1][i]},(_,n)=>job('other-'+n,'15:00','16:00',{dueDate:day}));
  const model=buildJobTimeline([multi,multi,...other],people,null,{day});
  assert.equal(model.timedCount,[3,4,2][i]);
  const events=model.rows.flatMap(r=>r.events).filter(e=>e.job.id===multi.id);
  assert.equal(events.length,1);assert.equal(events[0].job.assignedTo,i===2?'b':'a');assert.equal(events[0].start,i===0?720:480);assert.equal(events[0].end-events[0].start,120);
  assert.equal(events[0].job.multiDay,true);
 }
 assert.equal(buildJobTimeline([multi],people,{id:'a'},{day:days[2]}).timedCount,0);
 assert.deepEqual(jobVisitsOnDay([multi],'2026-12-12'),[]);
 const second={date:days[0],start:'15:00',end:'16:00',userId:'a'};
 const separate={...multi,visits:[...multi.visits,second,second]};
 assert.equal(buildJobTimeline([separate],people,null,{day:days[0]}).timedCount,2);
 const old={...multi,visits:[],dailySchedule:[],terms:[{date:days[2],start:'07:00',end:'09:00',people:['b']}]};
 assert.equal(buildJobTimeline([old],people,null,{day:days[2]}).rows[0].events[0].start,420);
 assert.deepEqual(jobVisitsOnDay([{...old,dueEndDate:days[2]}],days[1]),[]);
});

test('fit working day uses 07–18 and expands without hiding out-of-hours appointments',()=>{
 const ordinary=buildJobTimeline([job('work','09:00','10:30')],[],null,{workingDay:true});
 assert.equal(ordinary.from,420);assert.equal(ordinary.to,1080);assert.equal(ordinary.rows[0].events[0].width,90/660*100);
 const extended=buildJobTimeline([job('early','05:45','06:30'),job('late','20:00','21:30')],[],null,{workingDay:true});
 assert.equal(extended.from,300);assert.equal(extended.to,1320);assert.equal(extended.timedCount,2);
 assert.ok(extended.rows[0].events.every(e=>e.left>=0&&e.left+e.width<=100));
 const full=buildJobTimeline([],[],null,{fullDay:true,workingDay:true});assert.equal(full.from,0);assert.equal(full.to,1440);
});
