import test from 'node:test';import assert from 'node:assert/strict';
import {attendanceMonthModel,attendanceMonthMarkup,attendanceBreaksForDay} from '../web/attendance-month.js';
import {attendanceControlsMarkup,payrollMarkup,payrollCSV} from '../web/attendance-v087-ui.js';
import {attendanceInstant as t} from '../web/attendance-model.js';
const esc=v=>String(v??'').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
test('Attendance day splits overnight shifts and unions overlapping recorded breaks without changing shift gross',()=>{
 const shift={id:'s',userId:'w',startAt:t('2026-11-30T22:00'),endAt:t('2026-12-01T03:00'),reviewState:'approved'};
 const intervals=[{shiftId:'s',userId:'w',kind:'break',startAt:t('2026-11-30T23:45'),endAt:t('2026-12-01T00:15'),approval:'pending'}, {shiftId:'s',userId:'w',kind:'break',startAt:t('2026-12-01T00:00'),endAt:t('2026-12-01T00:30'),approval:'approved'}, {shiftId:'s',userId:'w',kind:'work',startAt:t('2026-12-01T01:00'),endAt:t('2026-12-01T02:00')}];
 const input={employees:[{id:'w',name:'Petr'}],shifts:[shift],detail:{intervals},checks:{issues:[{userId:'w',day:'2026-12-01',kind:'long_shift'}]},serverNow:t('2026-12-05T12:00')};
 const p=attendanceMonthModel(input,'2026-12').people[0];
 assert.equal(p.total,3*3600000);assert.equal(p.breakMs,30*60000);assert.equal(p.netTotal,2.5*3600000);
 assert.equal(p.cells[0].issues.length,1);assert.equal(p.cells[1].issues.length,0);
 assert.match(attendanceMonthMarkup(input,'2026-12',esc),/Přestávka 0 h 30 min/);
 assert.equal(attendanceBreaksForDay(intervals,[shift],'2026-12-01'),30*60000);
 assert.equal(shift.endAt,t('2026-12-01T03:00'));
});
test('The full manager month grid keeps free days empty and identifies actual issues',()=>{
 const data={employees:[{id:'w',name:'Petr'},{id:'o',name:'Jana'}],shifts:[],checks:{issues:[{userId:'w',day:'2026-12-03',kind:'missing_planned_day',severity:'warning'}]},serverNow:t('2026-12-05T12:00')};
 const model=attendanceMonthModel(data,'2026-12');
 assert.equal(model.days.length,31);assert.equal(model.people.length,2);assert.equal(model.people[0].cells[1].issues.length,0);assert.equal(model.people[0].cells[2].issues.length,1);assert.equal(model.people[1].cells[2].issues.length,0);
});
test('Month close controls require complete team and no blockers, and managers see reopen history',()=>{
 const control={closure:{state:'open',version:0},issues:[{userId:'w',day:'2026-12-01',kind:'missing_departure',severity:'blocking'}],policy:{version:0}};
 const args={month:'2026-12',monthIsPast:true,employees:[{id:'w',name:'Petr'}],esc,canManage:true};
 assert.match(attendanceControlsMarkup(control,args),/data-attendance-close disabled/);
 assert.doesNotMatch(attendanceControlsMarkup(control,{...args,allPeople:false}),/data-attendance-close/);
 assert.doesNotMatch(attendanceControlsMarkup(control,{...args,canManage:false}),/data-attendance-close|data-attendance-policy/);
 const closed={...control,closure:{state:'closed',version:1},issues:[],history:[{state:'closed',at:t('2027-01-02T09:00'),reason:'Vše schváleno'}]};
 assert.match(attendanceControlsMarkup(closed,args),/data-attendance-reopen/);assert.match(attendanceControlsMarkup(closed,args),/Vše schváleno/);
});
test('Payroll summary exposes only own enabled estimate, manager rate controls are separate',()=>{
 const r={showOwnRewards:true,people:[{userId:'w',name:'Petr',approvedMs:3600000,pendingMs:1800000,breakMs:300000,approvedMinor:12300,pendingMinor:6150,totalApprovedMinor:12300},{userId:'o',name:'Jana',approvedMs:7200000,totalApprovedMinor:99999}]};
 assert.match(payrollMarkup(r,{esc,canManage:true}),/data-attendance-rate="0"/);
 const own=payrollMarkup(r,{esc,ownUserId:'w'});assert.match(own,/Moje dosavadní odměny/);assert.doesNotMatch(own,/data-attendance-rate|Jana|999/);
 assert.equal(payrollMarkup({...r,showOwnRewards:false},{esc,ownUserId:'w'}),'');
 assert.equal(payrollMarkup(r,{esc,ownUserId:'missing'}),'');
});
test('Payroll CSV exports net approved/provisional hours but leaves missing rates blank; text formulas escaped',()=>{
 const csv=payrollCSV([{name:'=Petr',approvedMs:3600000,pendingMs:1800000,approvedMinor:null,pendingMinor:5000,bonusMinor:0,totalApprovedMinor:null,unpricedApprovedMs:3600000}],'2026-12');
 assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes(String.fromCharCode(34,39)+"=Petr"+String.fromCharCode(34)));
 assert.match(csv,/"1,0000";"0,5000";"0,0000";"";"50,00"/);
});
