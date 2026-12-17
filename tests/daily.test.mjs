import assert from 'node:assert/strict';
import * as R from '../recur.js';
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); } }
const T = '2026-12-07', N = '2026-12-07T01:00:00.000Z';
const mk = o => ({ id: 'a', title: '水やり', done: false, doneAt: null, dueDate: T, dueTime: null, repeat: { type: 'daily' }, ...o });
t('daily: record done today, original waits until tomorrow', () => {
  const a = mk(); const rec = R.completeRepeat(a, T, N, 'r');
  assert.equal(rec.done, true); assert.equal(rec.repeat, null); assert.equal(rec.dueDate, T); assert.equal(rec.doneOf, 'a');
  assert.equal(a.done, false); assert.equal(a.dueDate, '2026-12-08'); assert.equal(a.waitUntil, '2026-12-08');
  assert.equal(R.isWaiting(a, T), true); assert.equal(R.isWaiting(a, '2026-12-08'), false);
});
t('weekly (月・水): waits until Wednesday', () => {
  const a = mk({ repeat: { type: 'weekly', weekdays: [1, 3] } }); const rec = R.completeRepeat(a, T, N, 'r');
  assert.equal(a.waitUntil, '2026-12-09'); assert.equal(rec.doneOf, 'a'); assert.equal(a.dueDate, '2026-12-09');
  assert.equal(R.isWaiting(a, '2026-12-08'), true); assert.equal(R.isWaiting(a, '2026-12-09'), false);
});
t('weekdays: Friday done -> back on Monday', () => {
  const a = mk({ dueDate: '2026-12-11', repeat: { type: 'weekly', weekdays: [1, 2, 3, 4, 5] } }); R.completeRepeat(a, '2026-12-11', N, 'r');
  assert.equal(a.waitUntil, '2026-12-14'); assert.equal(R.isWaiting(a, '2026-12-13'), true);
});
t('monthly: waits until next month day', () => {
  const a = mk({ repeat: { type: 'monthly', days: [7] } }); R.completeRepeat(a, T, N, 'r');
  assert.equal(a.waitUntil, '2027-01-07');
});
t('weekly undo same day restores', () => {
  const a = mk({ repeat: { type: 'weekly', weekdays: [1] } }); const tasks = [a]; tasks.push(R.completeRepeat(a, T, N, 'r'));
  assert.equal(R.undoRepeatDone(tasks[1], tasks, T), a); assert.equal(a.dueDate, T); assert.equal(tasks.length, 1);
});
t('carried marks cleared, record has no waitUntil', () => {
  const a = mk({ carried: true, carriedFrom: '2026-12-01' }); const rec = R.completeRepeat(a, T, N, 'r');
  assert.equal(a.carried, undefined); assert.equal(rec.carried, undefined); assert.equal(rec.waitUntil, undefined);
});
t('undo same day restores original, removes record', () => {
  const a = mk(); const tasks = [a]; tasks.push(R.completeRepeat(a, T, N, 'r'));
  const o = R.undoRepeatDone(tasks[1], tasks, T);
  assert.equal(o, a); assert.equal(tasks.length, 1); assert.equal(a.dueDate, T); assert.equal(a.waitUntil, undefined);
});
t('undo next day: not restored (record reopens as before)', () => {
  const a = mk(); const tasks = [a]; tasks.push(R.completeRepeat(a, T, N, 'r'));
  assert.equal(R.undoRepeatDone(tasks[1], tasks, '2026-12-08'), null); assert.equal(tasks.length, 2);
});
t('undo an older record while a newer one exists: not restored, just reopened', () => {
  const a = mk(); const tasks = [a];
  const r1 = R.completeRepeat(a, T, '2026-12-07T01:00:00.000Z', 'r1'); tasks.push(r1);
  R.wakeWaiting([a], '2026-12-08');
  const r2 = R.completeRepeat(a, '2026-12-08', '2026-12-08T01:00:00.000Z', 'r2'); tasks.push(r2);
  assert.equal(R.isWaiting(a, '2026-12-08'), true);
  assert.equal(R.undoRepeatDone(r1, tasks, '2026-12-08'), null);
  assert.equal(tasks.length, 3); assert.equal(a.waitUntil, '2026-12-09'); assert.equal(r1.done, true);
  assert.equal(R.undoRepeatDone(r2, tasks, '2026-12-08'), a); assert.equal(tasks.length, 2); assert.equal(a.dueDate, '2026-12-08');
});
t('wakeWaiting next day clears, same day keeps', () => {
  const a = mk(); R.completeRepeat(a, T, N, 'r');
  assert.equal(R.wakeWaiting([a], T), 0); assert.equal(a.waitUntil, '2026-12-08');
  assert.equal(R.wakeWaiting([a], '2026-12-08'), 1); assert.equal(a.waitUntil, undefined);
});
t('skipped days: rollRepeats moves waiting-over task to today', () => {
  const a = mk(); R.completeRepeat(a, T, N, 'r'); const d = '2026-12-10';
  R.wakeWaiting([a], d); R.rollRepeats([a], d); assert.equal(a.dueDate, d); assert.equal(R.isWaiting(a, d), false);
});
t('waiting not picked by pickNext when filtered', () => {
  const a = mk(); R.completeRepeat(a, T, N, 'r');
  assert.deepEqual(R.pickNext([a].filter(x => !R.isWaiting(x, T)), T), []);
});
console.log(`repeat-done: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
