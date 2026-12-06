import assert from 'node:assert/strict';
import * as R from '../recur.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); }
}
const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const NOW = at(2026, 12, 4, 12, 0); // Fri 12:00 local
const T = '2026-12-04';
const rem = (task, now = NOW) => R.remaining(task, now);
const k = o => ({ id: 'x', title: 'x', priority: 2, done: false, createdAt: '2026-11-01', ...o });

// remaining: none / timed future
t('remaining: no due -> null', () => assert.equal(rem({ dueDate: null }), null));
t('remaining: dueTime without date -> null', () => assert.equal(rem({ dueDate: null, dueTime: '15:00' }), null));
t('remaining: <60min ceil', () => assert.deepEqual(rem({ dueDate: T, dueTime: '12:30' }), { text: 'あと30分', level: 'soon' }));
t('remaining: 1 sec left -> あと1分', () => assert.deepEqual(rem({ dueDate: T, dueTime: '12:01' }, at(2026, 12, 4, 12, 0)).text, 'あと1分'));
t('remaining: 29.5 min -> ceil 30', () => assert.equal(rem({ dueDate: T, dueTime: '12:30' }, new Date(at(2026, 12, 4, 12, 0).getTime() + 30000)).text, 'あと30分'));
t('remaining: 1h exactly', () => assert.deepEqual(rem({ dueDate: T, dueTime: '13:00' }), { text: 'あと1時間', level: 'soon' }));
t('remaining: 2h30 shows minutes', () => assert.deepEqual(rem({ dueDate: T, dueTime: '14:30' }), { text: 'あと2時間30分', level: 'soon' }));
t('remaining: 2h59 -> soon', () => assert.deepEqual(rem({ dueDate: T, dueTime: '14:59' }), { text: 'あと2時間59分', level: 'soon' }));
t('remaining: 3h -> today, hours only', () => assert.deepEqual(rem({ dueDate: T, dueTime: '15:00' }), { text: 'あと3時間', level: 'today' }));
t('remaining: 3h30 -> floor hours', () => assert.deepEqual(rem({ dueDate: T, dueTime: '15:30' }), { text: 'あと3時間', level: 'today' }));
t('remaining: 11h59 today', () => assert.deepEqual(rem({ dueDate: T, dueTime: '23:59' }), { text: 'あと11時間', level: 'today' }));
t('remaining: tomorrow 10:00 (22h) normal', () => assert.deepEqual(rem({ dueDate: '2026-12-05', dueTime: '10:00' }), { text: 'あと22時間', level: 'normal' }));
t('remaining: 24h -> あと1日', () => assert.deepEqual(rem({ dueDate: '2026-12-05', dueTime: '12:00' }), { text: 'あと1日', level: 'normal' }));
t('remaining: 2.5 days floor', () => assert.deepEqual(rem({ dueDate: '2026-12-07', dueTime: '00:00' }), { text: 'あと2日', level: 'normal' }));
t('remaining: soon crossing midnight is soon, not today', () => assert.equal(rem({ dueDate: '2026-12-05', dueTime: '01:00' }, at(2026, 12, 4, 23, 0)).level, 'soon'));
// timed passed: no label (no 超過 display)
t('remaining: passed -> null', () => assert.equal(rem({ dueDate: T, dueTime: '11:15' }), null));
t('remaining: exactly now -> null', () => assert.equal(rem({ dueDate: T, dueTime: '12:00' }), null));
t('remaining: passed days ago -> null', () => assert.equal(rem({ dueDate: '2026-12-02', dueTime: '12:00' }), null));
// date-only
t('remaining: date-only today', () => assert.deepEqual(rem({ dueDate: T }), { text: '今日中', level: 'today' }));
t('remaining: date-only today late evening', () => assert.deepEqual(rem({ dueDate: T }, at(2026, 12, 4, 23, 59)), { text: '今日中', level: 'today' }));
t('remaining: date-only tomorrow', () => assert.deepEqual(rem({ dueDate: '2026-12-05' }), { text: 'あと1日', level: 'normal' }));
t('remaining: date-only +10 days', () => assert.deepEqual(rem({ dueDate: '2026-12-14' }), { text: 'あと10日', level: 'normal' }));
t('remaining: date-only yesterday -> null', () => assert.equal(rem({ dueDate: '2026-12-03' }, at(2026, 12, 4, 0, 5)), null));
// carried: measured from the current due (today), not the original
t('remaining: carried task is just today', () => assert.deepEqual(rem({ dueDate: '2026-12-05', carried: true, carriedFrom: '2026-12-01' }, at(2026, 12, 5, 9, 0)), { text: '今日中', level: 'today' }));
t('remaining: overdue repeat task -> null', () => assert.equal(rem({ dueDate: '2026-12-03', repeat: { type: 'daily' } }), null));

// carryOver
t('carryOver: keeps original deadline across 2 days', () => {
  const ts = [k({ dueDate: '2026-12-01' })];
  R.carryOver(ts, '2026-12-04');
  assert.equal(ts[0].carriedFrom, '2026-12-01');
  assert.equal(ts[0].dueDate, '2026-12-04');
  R.carryOver(ts, '2026-12-05');
  assert.equal(ts[0].carriedFrom, '2026-12-01');
  assert.equal(ts[0].carriedFromTime, null);
  assert.equal(ts[0].dueDate, '2026-12-05');
  assert.equal(ts[0].carried, true);
});
t('carryOver: timed task keeps origin time, clears dueTime', () => {
  const ts = [k({ dueDate: '2026-12-01', dueTime: '09:30' })];
  R.carryOver(ts, '2026-12-04');
  assert.equal(ts[0].carriedFrom, '2026-12-01'); assert.equal(ts[0].carriedFromTime, '09:30'); assert.equal(ts[0].dueTime, null);
  R.carryOver(ts, '2026-12-05');
  assert.equal(ts[0].carriedFrom, '2026-12-01'); assert.equal(ts[0].carriedFromTime, '09:30');
});
t('carryOver: dryRun does not mutate, same conditions', () => {
  const ts = [k({ dueDate: '2026-12-01', dueTime: '09:30' }), k({ dueDate: T, dueTime: '01:00' }), k({ dueDate: '2026-12-01', repeat: { type: 'daily' } }), k({ dueDate: '2026-12-01', done: true })];
  const s = JSON.stringify(ts);
  assert.equal(R.carryOver(ts, T, true), 1);
  assert.equal(JSON.stringify(ts), s);
});

// compareDue / formatDueTime
t('compareDue: date first', () => assert.ok(R.compareDue({ dueDate: '2026-12-01', dueTime: '23:00' }, { dueDate: '2026-12-02', dueTime: '01:00' }) < 0));
t('compareDue: time order', () => assert.ok(R.compareDue({ dueDate: T, dueTime: '15:00' }, { dueDate: T, dueTime: '09:00' }) > 0));
t('compareDue: timed before untimed same date', () => {
  assert.ok(R.compareDue({ dueDate: T, dueTime: '23:00' }, { dueDate: T }) < 0);
  assert.ok(R.compareDue({ dueDate: T }, { dueDate: T, dueTime: null, }) === 0);
  assert.ok(R.compareDue({ dueDate: T, dueTime: null }, { dueDate: T, dueTime: '00:00' }) > 0);
});
t('formatDueTime', () => {
  assert.equal(R.formatDueTime('2026-12-08', '15:00'), '12/8(火) 15:00');
  assert.equal(R.formatDueTime('2026-12-08', null), '12/8(火)');
  assert.equal(R.formatDueTime(null, '15:00'), '');
});

// googleCalendarUrl
const dates = task => new URL(R.googleCalendarUrl(task, T)).searchParams.get('dates');
t('gcal: timed event 30 min', () => assert.equal(dates({ title: 'x', dueDate: '2026-12-08', dueTime: '15:00' }), '20261208T150000/20261208T153000'));
t('gcal: 23:45 crosses midnight', () => assert.equal(dates({ title: 'x', dueDate: '2026-12-31', dueTime: '23:45' }), '20261231T234500/20270101T001500'));
t('gcal: leap day crossing', () => assert.equal(dates({ title: 'x', dueDate: '2028-02-28', dueTime: '23:50' }), '20280228T235000/20280229T002000'));
t('gcal: no dueTime stays all-day', () => assert.equal(dates({ title: 'x', dueDate: '2026-12-08', dueTime: null }), '20261208/20261209'));
t('gcal: timed with repeat keeps recur', () => assert.equal(decodeURIComponent(R.googleCalendarUrl({ title: 'x', dueDate: T, dueTime: '08:00', repeat: { type: 'daily' } }, T).split('recur=')[1]), 'RRULE:FREQ=DAILY'));

// pickNext with now
const titles = a => a.map(x => x.title);
t('pickNext: without now, dueTime has no effect', () => assert.deepEqual(R.pickNext([k({ title: 'a', priority: 3, dueDate: T, dueTime: '01:00' })], T, 9, 3).length, 1));
t('pickNext: past time today outranks untimed today', () => {
  const a = k({ title: 'plain', dueDate: T, createdAt: '2026-11-01' }), b = k({ title: 'late', dueDate: T, dueTime: '09:00', createdAt: '2026-11-02' });
  assert.deepEqual(titles(R.pickNext([a, b], T, 12, 3, NOW)), ['late', 'plain']);
  assert.deepEqual(titles(R.pickNext([a, b], T, 12, 3)), ['late', 'plain']); // no now: tie -> timed first via compareDue
});
t('pickNext: within 3h gets +25, beyond 3h none', () => {
  const soon = k({ title: 'soon', dueDate: T, dueTime: '14:00', createdAt: '2026-11-02' }), far = k({ title: 'far', dueDate: T, dueTime: '20:00', createdAt: '2026-11-01' });
  assert.deepEqual(titles(R.pickNext([far, soon], T, 12, 3, NOW)), ['soon', 'far']);
});
t('pickNext: past ranks with soon (earlier time first)', () => {
  const soon = k({ title: 'soon', dueDate: T, dueTime: '13:00' }), late = k({ title: 'late', dueDate: T, dueTime: '11:00' });
  assert.deepEqual(titles(R.pickNext([soon, late], T, 12, 3, NOW)), ['late', 'soon']);
});
t('pickNext: tie-break by dueTime (no now)', () => {
  const a = k({ title: 'b', dueDate: T, dueTime: '18:00', createdAt: '2026-11-01' }), b = k({ title: 'a', dueDate: T, dueTime: '08:00', createdAt: '2026-11-02' });
  assert.deepEqual(titles(R.pickNext([a, b], T, 12, 3)), ['a', 'b']);
});

// rollRepeats (毎日出るタスクは更新)
t('rollRepeats: daily overdue -> today, keeps time, no carried mark', () => {
  const ts = [k({ dueDate: '2026-12-01', dueTime: '08:00', repeat: { type: 'daily' } })];
  assert.equal(R.rollRepeats(ts, T), 1);
  assert.equal(ts[0].dueDate, T); assert.equal(ts[0].dueTime, '08:00'); assert.equal(ts[0].carried, undefined);
});
t('rollRepeats: weekdays on Sat -> Mon', () => {
  const ts = [k({ dueDate: '2026-12-04', repeat: { type: 'weekly', weekdays: [1, 2, 3, 4, 5] } })];
  R.rollRepeats(ts, '2026-12-05'); assert.equal(ts[0].dueDate, '2026-12-07');
});
t('rollRepeats: weekly Fri missed -> today if Fri', () => {
  const ts = [k({ dueDate: '2026-11-27', repeat: { type: 'weekly', weekdays: [5] } })];
  R.rollRepeats(ts, T); assert.equal(ts[0].dueDate, T);
});
t('rollRepeats: monthly/yearly, one-off, done, today untouched', () => {
  const ts = [k({ dueDate: '2026-12-01', repeat: { type: 'monthly', days: [1] } }), k({ dueDate: '2026-12-01', repeat: { type: 'yearly', month: 12, day: 1 } }),
    k({ dueDate: '2026-12-01' }), k({ dueDate: '2026-12-01', done: true, repeat: { type: 'daily' } }), k({ dueDate: T, repeat: { type: 'daily' } })];
  assert.equal(R.rollRepeats(ts, T), 0);
  assert.deepEqual(ts.map(x => x.dueDate), ['2026-12-01', '2026-12-01', '2026-12-01', '2026-12-01', T]);
});
t('rollRepeats: dryRun counts only', () => {
  const ts = [k({ dueDate: '2026-12-01', repeat: { type: 'daily' } })];
  assert.equal(R.rollRepeats(ts, T, true), 1); assert.equal(ts[0].dueDate, '2026-12-01');
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
