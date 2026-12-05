import assert from 'node:assert/strict';
import * as R from '../recur.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); }
}
const T = '2026-12-04'; // Friday
const D = { type: 'daily' };
const W = (...w) => ({ type: 'weekly', weekdays: w });
const M = day => ({ type: 'monthly', day });
const Y = (month, day) => ({ type: 'yearly', month, day });

t('weekday of 2026-12-04 is Fri', () => assert.equal(R.weekdayOf(T), 5));
t('daily basic', () => assert.equal(R.nextDue(D, '2026-12-04', T), '2026-12-05'));
t('daily null due uses today', () => assert.equal(R.nextDue(D, null, T), '2026-12-05'));
t('daily late', () => assert.equal(R.nextDue(D, '2026-12-01', T), '2026-12-05'));
t('daily early', () => assert.equal(R.nextDue(D, '2026-12-10', T), '2026-12-11'));
t('daily year end', () => assert.equal(R.nextDue(D, '2026-12-31', T), '2027-01-01'));
t('weekly Mon+Thu from Fri', () => assert.equal(R.nextDue(W(1, 4), '2026-12-04', T), '2026-12-07'));
t('weekly Mon+Thu from Mon', () => assert.equal(R.nextDue(W(1, 4), '2026-12-07', '2026-12-07'), '2026-12-10'));
t('weekly Mon+Thu from Thu', () => assert.equal(R.nextDue(W(1, 4), '2026-12-10', '2026-12-10'), '2026-12-14'));
t('weekly single day same weekday -> +7', () => assert.equal(R.nextDue(W(5), T, T), '2026-12-11'));
t('weekly Sunday across year boundary', () => assert.equal(R.nextDue(W(0), '2026-12-28', '2026-12-28'), '2027-01-03'));
t('weekly Sat+Sun from Sat', () => assert.equal(R.nextDue(W(0, 6), '2026-12-05', '2026-12-05'), '2026-12-06'));
t('weekly late uses today', () => assert.equal(R.nextDue(W(1), '2026-11-02', T), '2026-12-07'));
t('weekly unsorted weekdays', () => assert.equal(R.nextDue(W(4, 1), T, T), '2026-12-07'));
t('monthly day 4 from 12/4 -> 1/4', () => assert.equal(R.nextDue(M(4), T, T), '2027-01-04'));
t('monthly day later this month', () => assert.equal(R.nextDue(M(25), T, T), '2026-12-25'));
t('monthly Dec->Jan rollover', () => assert.equal(R.nextDue(M(15), '2026-12-20', '2026-12-20'), '2027-01-15'));
t('monthly 31 Jan -> Feb 28 (2027)', () => assert.equal(R.nextDue(M(31), '2027-01-31', '2027-01-31'), '2027-02-28'));
t('monthly 31 Jan -> Feb 29 (2028)', () => assert.equal(R.nextDue(M(31), '2028-01-31', '2028-01-31'), '2028-02-29'));
t('monthly 31 Feb28 -> Mar 31', () => assert.equal(R.nextDue(M(31), '2027-02-28', '2027-02-28'), '2027-03-31'));
t('monthly 30 Apr', () => assert.equal(R.nextDue(M(31), '2027-03-31', '2027-03-31'), '2027-04-30'));
t('monthly last', () => assert.equal(R.nextDue(M('last'), '2027-01-31', '2027-01-31'), '2027-02-28'));
t('monthly last mid-month', () => assert.equal(R.nextDue(M('last'), '2028-02-10', '2028-02-10'), '2028-02-29'));
t('monthly late completion', () => assert.equal(R.nextDue(M(10), '2026-09-10', T), '2026-12-10'));
t('yearly 12/4 -> next year', () => assert.equal(R.nextDue(Y(12, 4), T, T), '2027-12-04'));
t('yearly later this year', () => assert.equal(R.nextDue(Y(12, 20), T, T), '2026-12-20'));
t('yearly Feb 29 -> 2027 Feb 28', () => assert.equal(R.nextDue(Y(2, 29), '2026-03-01', '2026-03-01'), '2027-02-28'));
t('yearly Feb 29 -> 2028 Feb 29', () => assert.equal(R.nextDue(Y(2, 29), '2027-03-01', '2027-03-01'), '2028-02-29'));
t('yearly Feb 29 on Feb 28 2027 -> 2028-02-29', () => assert.equal(R.nextDue(Y(2, 29), '2027-02-28', '2027-02-28'), '2028-02-29'));
t('firstOnOrAfter includes today', () => assert.equal(R.firstOnOrAfter(W(5), T), T));
t('firstOnOrAfter monthly', () => assert.equal(R.firstOnOrAfter(M(4), T), T));
t('firstOnOrAfter daily', () => assert.equal(R.firstOnOrAfter(D, T), T));
t('firstOnOrAfter weekly next', () => assert.equal(R.firstOnOrAfter(W(1), T), '2026-12-07'));

t('addDays month/year/leap', () => {
  assert.equal(R.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(R.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(R.addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(R.addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(R.addDays('2026-12-04', 30), '2027-01-03');
});
t('compareDates', () => {
  assert.equal(R.compareDates('2026-12-04', '2026-12-05'), -1);
  assert.equal(R.compareDates('2026-12-04', '2026-12-04'), 0);
  assert.equal(R.compareDates('2027-01-01', '2026-12-31'), 1);
});
t('todayStr uses local fields', () => {
  assert.equal(R.todayStr(new Date(2026, 11, 4, 0, 5)), '2026-12-04');
  assert.equal(R.todayStr(new Date(2026, 0, 9, 23, 59)), '2026-01-09');
});
t('formatDue', () => {
  assert.equal(R.formatDue('2026-12-07', T), '12/7(月)');
  assert.equal(R.formatDue('2026-12-04', T), '12/4(金)');
  assert.equal(R.formatDue('2027-01-03', T), '1/3(日)');
  assert.equal(R.formatDue(null, T), '');
});
t('dueStatus', () => {
  assert.equal(R.dueStatus('2026-12-03', T), 'overdue');
  assert.equal(R.dueStatus(T, T), 'today');
  assert.equal(R.dueStatus('2026-12-05', T), 'future');
  assert.equal(R.dueStatus(null, T), 'none');
});
t('repeatLabel', () => {
  assert.equal(R.repeatLabel(null), '');
  assert.equal(R.repeatLabel(D), '毎日');
  assert.equal(R.repeatLabel(W(4, 1)), '毎週 月・木');
  assert.equal(R.repeatLabel(M(25)), '毎月 25日');
  assert.equal(R.repeatLabel(M('last')), '毎月 末日');
  assert.equal(R.repeatLabel(Y(12, 20)), '毎年12/20');
});
t('googleCalendarUrl basic', () => {
  const u = R.googleCalendarUrl({ title: '会議 & 準備', dueDate: '2026-12-31', repeat: null }, T);
  assert.ok(u.startsWith('https://calendar.google.com/calendar/render?action=TEMPLATE&text='));
  const p = new URL(u).searchParams;
  assert.equal(p.get('action'), 'TEMPLATE');
  assert.equal(p.get('text'), '会議 & 準備');
  assert.equal(p.get('dates'), '20261231/20270101');
  assert.equal(p.get('details'), 'タスクリストから登録');
  assert.equal(p.get('recur'), null);
  assert.ok(!u.includes(' ') && !u.includes('会'));
});
t('googleCalendarUrl includes note in details', () => {
  const p = new URL(R.googleCalendarUrl({ title: 'x', dueDate: T, note: '資料を持参\n2行目' }, T)).searchParams;
  assert.equal(p.get('details'), 'タスクリストから登録\n資料を持参\n2行目');
});
t('quickDue', () => {
  assert.equal(R.quickDue('today', T), '2026-12-04');
  assert.equal(R.quickDue('tomorrow', T), '2026-12-05');
  assert.equal(R.quickDue('weekend', T), '2026-12-05'); // Fri -> Sat
  assert.equal(R.quickDue('weekend', '2026-12-05'), '2026-12-05'); // Sat -> today
  assert.equal(R.quickDue('weekend', '2026-12-06'), '2026-12-12'); // Sun -> next Sat
  assert.equal(R.quickDue('weekend', '2026-12-28'), '2027-01-02'); // Mon, across year
  assert.equal(R.quickDue('nextweek', T), '2026-12-11');
  assert.equal(R.quickDue('none', T), null);
});
t('googleCalendarUrl no due uses today', () => {
  const p = new URL(R.googleCalendarUrl({ title: 'x', dueDate: null, repeat: null }, T)).searchParams;
  assert.equal(p.get('dates'), '20261204/20261205');
});
t('googleCalendarUrl leap next day', () => {
  const p = new URL(R.googleCalendarUrl({ title: 'x', dueDate: '2028-02-28' }, T)).searchParams;
  assert.equal(p.get('dates'), '20280228/20280229');
});
t('googleCalendarUrl recur rules', () => {
  const rr = rep => new URL(R.googleCalendarUrl({ title: 'x', dueDate: T, repeat: rep }, T)).searchParams.get('recur');
  assert.equal(rr(D), 'RRULE:FREQ=DAILY');
  assert.equal(rr(W(4, 1)), 'RRULE:FREQ=WEEKLY;BYDAY=MO,TH');
  assert.equal(rr(M(25)), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=25');
  assert.equal(rr(M('last')), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1');
  assert.equal(rr(Y(12, 20)), 'RRULE:FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=20');
});
t('googleCalendarUrl recur is URL-encoded', () => {
  const u = R.googleCalendarUrl({ title: 'x', dueDate: T, repeat: W(1) }, T);
  assert.ok(u.includes('&recur=RRULE%3AFREQ%3DWEEKLY%3BBYDAY%3DMO'));
});

const MD = (...days) => ({ type: 'monthly', days });
const WK = { type: 'weekly', weekdays: [1, 2, 3, 4, 5] };
t('平日 Fri -> Mon', () => assert.equal(R.nextDue(WK, T, T), '2026-12-07'));
t('平日 Sat due, today Sat -> Mon', () => assert.equal(R.nextDue(WK, '2026-12-05', '2026-12-05'), '2026-12-07'));
t('平日 Mon -> Tue', () => assert.equal(R.nextDue(WK, '2026-12-07', '2026-12-07'), '2026-12-08'));
t('monthly 10,25 from 12/11 -> 12/25', () => assert.equal(R.nextDue(MD(10, 25), '2026-12-11', '2026-12-11'), '2026-12-25'));
t('monthly 10,25 from 12/26 -> 1/10', () => assert.equal(R.nextDue(MD(10, 25), '2026-12-26', '2026-12-26'), '2027-01-10'));
t('monthly 10,25 from 12/10 -> 12/25 (strictly after)', () => assert.equal(R.nextDue(MD(10, 25), '2026-12-10', '2026-12-10'), '2026-12-25'));
t('monthly 10,25 uses max(due,today)', () => assert.equal(R.nextDue(MD(10, 25), '2026-09-10', T), '2026-12-10'));
t('monthly [31,last] dedupe in Feb', () => {
  assert.equal(R.nextDue(MD(31, 'last'), '2027-01-31', '2027-01-31'), '2027-02-28');
  assert.equal(R.nextDue(MD(31, 'last'), '2027-02-28', '2027-02-28'), '2027-03-31');
  assert.deepEqual(R.monthlyDays(MD(31, 'last', 31)), [31, 'last']);
});
t('monthly [1,15,last] order', () => assert.equal(R.nextDue(MD('last', 15, 1), '2026-12-15', '2026-12-15'), '2026-12-31'));
t('old {day:X} equals days:[X]', () => {
  assert.deepEqual(R.monthlyDays(M(25)), [25]);
  assert.deepEqual(R.monthlyDays(M('last')), ['last']);
  assert.equal(R.nextDue(M(25), '2026-12-26', '2026-12-26'), R.nextDue(MD(25), '2026-12-26', '2026-12-26'));
});
t('firstOnOrAfter monthly multi', () => assert.equal(R.firstOnOrAfter(MD(3, 25), T), '2026-12-25'));
t('labels: multi monthly / weekdays', () => {
  assert.equal(R.repeatLabel(MD(25, 10)), '毎月 10・25日');
  assert.equal(R.repeatLabel(MD('last')), '毎月 末日');
  assert.equal(R.repeatLabel(MD(1, 15, 'last')), '毎月 1・15日・末日');
  assert.equal(R.repeatLabel(WK), '平日（月〜金）');
  assert.equal(R.repeatLabel(W(1, 2, 3, 4, 5, 6)), '毎週 月・火・水・木・金・土');
  assert.equal(R.repeatLabel(W(2, 4)), '毎週 火・木');
  assert.ok(R.isWeekdays(WK) && !R.isWeekdays(W(1, 2, 3, 4)));
});
t('preset detection weekend/monthend', () => {
  assert.ok(R.isWeekend(W(5)) && R.isWeekend(W(6)) && R.isWeekend(W(0)) && R.isWeekend(W(0, 6)) && R.isWeekend(W(5, 6)));
  assert.ok(!R.isWeekend(W(1, 2, 3, 4, 5)) && !R.isWeekend(W(2, 5)) && !R.isWeekend(W()) && !R.isWeekend(D) && !R.isWeekend(null));
  assert.ok(R.isMonthEnd({ type: 'monthly', days: ['last'] }) && !R.isMonthEnd({ type: 'monthly', days: [1, 'last'] }) && !R.isMonthEnd(D));
  assert.equal(R.firstOnOrAfter(W(5), T), T);
  assert.equal(R.firstOnOrAfter({ type: 'monthly', days: ['last'] }, T), '2026-12-31');
});
t('googleCalendarUrl monthly multi', () => {
  const rr = r => decodeURIComponent(R.googleCalendarUrl({ title: 'x', dueDate: T, repeat: r }, T).split('recur=')[1]);
  assert.equal(rr(MD(10, 25)), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=10,25');
  assert.equal(rr(MD(1, 'last')), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,-1');
  assert.equal(rr(WK), 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
});
t('postpone is always tomorrow from today', () => {
  assert.equal(R.postpone({ dueDate: '2026-11-01' }, T), '2026-12-05');
  assert.equal(R.postpone({ dueDate: null }, T), '2026-12-05');
  assert.equal(R.postpone({ dueDate: '2026-12-20' }, '2026-12-31'), '2027-01-01');
});
t('weekly Mon-Fri due Fri, postponed to Sat, completed Sat -> Mon', () => {
  const r = W(1, 2, 3, 4, 5), due = R.postpone({ dueDate: T, repeat: r }, T);
  assert.equal(due, '2026-12-05');
  assert.equal(R.nextDue(r, due, '2026-12-05'), '2026-12-07');
  assert.deepEqual(r, W(1, 2, 3, 4, 5));
});
t('monthly [10,25] due 12/10 postponed to 12/11, completed 12/11 -> 12/25', () => {
  const r = { type: 'monthly', days: [10, 25] }, due = R.postpone({ dueDate: '2026-12-10', repeat: r }, '2026-12-10');
  assert.equal(due, '2026-12-11');
  assert.equal(R.nextDue(r, due, '2026-12-11'), '2026-12-25');
});

t('carryOver: one-off overdue -> today + carried', () => {
  const ts = [{ dueDate: '2026-12-01', done: false, repeat: null }];
  assert.equal(R.carryOver(ts, T), 1);
  assert.equal(ts[0].dueDate, T); assert.equal(ts[0].carried, true); assert.equal(ts[0].carriedFrom, '2026-12-01');
});
t('carryOver: repeat, done, future, today, no-date untouched', () => {
  const ts = [
    { dueDate: '2026-12-01', done: false, repeat: D }, { dueDate: '2026-12-01', done: true, repeat: null },
    { dueDate: '2026-12-09', done: false, repeat: null }, { dueDate: T, done: false, repeat: null }, { dueDate: null, done: false, repeat: null }];
  const before = JSON.stringify(ts);
  assert.equal(R.carryOver(ts, T), 0);
  assert.equal(JSON.stringify(ts), before);
});
t('carryOver: dryRun counts without changing; idempotent', () => {
  const ts = [{ dueDate: '2026-12-01', done: false, repeat: null }];
  assert.equal(R.carryOver(ts, T, true), 1); assert.equal(ts[0].dueDate, '2026-12-01');
  R.carryOver(ts, T); assert.equal(R.carryOver(ts, T), 0);
});
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
