import test from 'node:test';
import assert from 'node:assert/strict';
import {absenceFormRange,absenceLabel,absenceType} from '../web/absence-types.js';
import {attendanceInstant} from '../web/attendance-model.js';

test('Full-day absence uses inclusive Prague dates, including clock changes',()=>{
 const r=absenceFormRange({range:'days',firstDay:'2026-03-29',lastDay:'2026-03-29'});
 assert.equal(r.endAt-r.startAt,23*3600000);
 assert.equal(r.startAt,attendanceInstant('2026-03-29T00:00'));
 assert.equal(r.endAt,attendanceInstant('2026-03-30T00:00'));
 assert.throws(()=>absenceFormRange({range:'days',firstDay:'2026-02-29',lastDay:'2026-03-02'}));
 assert.throws(()=>absenceFormRange({range:'days',firstDay:'2026-04-04',lastDay:'2026-04-03'}));
});
test('Doctor defaults to hours and keeps exact Prague appointment bounds',()=>{
 assert.equal(absenceType('doctor').defaultRange,'hours');
 const r=absenceFormRange({range:'hours',start:'2026-12-11T08:00',end:'2026-12-11T09:00'});
 assert.equal(r.startAt,Date.parse('2026-12-11T07:00Z'));
 assert.equal(r.endAt-r.startAt,3600000);
 assert.throws(()=>absenceFormRange({range:'hours',start:'2026-10-25T02:30',end:'2026-10-25T03:30'}));
 assert.equal(absenceType('__proto__'),null);
 assert.equal(absenceLabel('unknown'),'Nepřítomnost');
});
