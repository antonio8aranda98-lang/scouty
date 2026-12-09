import test from 'node:test';
import assert from 'node:assert/strict';
import {upcomingWeekends,mondayOf,shiftDate} from '../src/crm/calendar.js';
test('Jornadas: dos fines de semana completos, incluso en domingo y al cambiar de año',()=>{
  assert.deepEqual(upcomingWeekends('2026-12-09'),[{start:'2026-12-07',end:'2026-12-13',saturday:'2026-12-12',sunday:'2026-12-13'},{start:'2026-12-14',end:'2026-12-20',saturday:'2026-12-19',sunday:'2026-12-20'}]);
  assert.equal(upcomingWeekends('2026-12-13')[0].end,'2026-12-13');assert.equal(upcomingWeekends('2026-12-14')[0].saturday,'2026-12-19');
  assert.equal(upcomingWeekends('2026-12-31')[0].sunday,'2027-01-03');assert.equal(upcomingWeekends('2026-12-31')[1].sunday,'2027-01-10');
  assert.equal(mondayOf('2027-03-28'),'2027-03-22');assert.equal(shiftDate('2027-03-28',1),'2027-03-29');
});
