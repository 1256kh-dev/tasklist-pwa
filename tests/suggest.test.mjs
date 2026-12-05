import assert from 'node:assert/strict';
import { suggestions as S, monthEnd } from '../suggest.js';
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); } }
const T = '2026-12-05';
const at = d => d + 'T12:00:00';
let n = 0;
const task = o => ({ id: 'x' + (n++), title: 't', done: false, doneAt: null, repeat: null, ...o });
const dn = (title, d, o = {}) => task({ title, done: true, doneAt: at(d), ...o });
const sea = [{ id: 'a', title: '大掃除', months: [12] }, { id: 'b', title: '確定申告の準備', months: [2, 3] }];
const ti = a => a.map(x => x.title);

t('season positive', () => assert.deepEqual(S({ tasks: [], seasonal: sea, hidden: {}, today: T }), [{ key: 's:a:2026-12', title: '大掃除', kind: 'season' }]));
t('season negative month', () => assert.deepEqual(S({ tasks: [], seasonal: sea, hidden: {}, today: '2026-06-05' }), []));
t('season done this month excluded', () => assert.deepEqual(S({ tasks: [dn('大掃除', '2026-12-01')], seasonal: sea, today: T }), []));
t('season done last month not excluded', () => assert.equal(S({ tasks: [dn('大掃除', '2026-11-20')], seasonal: sea, today: T }).length, 1));
t('open title excluded (case/space)', () => assert.deepEqual(S({ tasks: [task({ title: ' 大掃除 ' })], seasonal: sea, today: T }), []));
t('open title ci', () => assert.deepEqual(S({ tasks: [task({ title: 'ABC' })], seasonal: [{ id: 'z', title: 'abc', months: [12] }], today: T }), []));
t('hidden excludes', () => assert.deepEqual(S({ tasks: [], seasonal: sea, hidden: { 's:a:2026-12': '2026-12-31' }, today: T }), []));
t('hidden until today still hidden', () => assert.deepEqual(S({ tasks: [], seasonal: sea, hidden: { 's:a:2026-12': T }, today: T }), []));
t('hidden expired', () => assert.equal(S({ tasks: [], seasonal: sea, hidden: { 's:a:2026-12': '2026-12-04' }, today: T }).length, 1));
t('monthEnd', () => { assert.equal(monthEnd('2026-12-05'), '2026-12-31'); assert.equal(monthEnd('2028-02-10'), '2028-02-29'); });

const weekly = [dn('ゴミ出し', '2026-11-05'), dn('ゴミ出し', '2026-11-12'), dn('ゴミ出し', '2026-11-19'), dn('ゴミ出し', '2026-11-25')]; // last 10 days ago, gap ~7
t('history b positive', () => assert.deepEqual(S({ tasks: weekly, today: T }), [{ key: 'h:ゴミ出し', title: 'ゴミ出し', kind: 'history' }]));
t('history b too recent', () => assert.deepEqual(S({ tasks: weekly, today: '2026-11-28' }), []));
t('history b only 2', () => assert.deepEqual(S({ tasks: weekly.slice(0, 2), today: T }), []));
t('history b gap too small', () => assert.deepEqual(S({ tasks: [1, 2, 3, 4].map(i => dn('毎日', '2026-11-0' + i)), today: T }), []));
t('history b gap too large', () => assert.deepEqual(S({ tasks: [dn('年次', '2024-01-01'), dn('年次', '2025-01-01'), dn('年次', '2026-01-01')], today: '2026-06-01' }), []));
t('history b open excluded', () => assert.deepEqual(S({ tasks: [...weekly, task({ title: 'ゴミ出し' })], today: T }), []));
t('repeat copy excluded', () => assert.deepEqual(S({ tasks: [...weekly, task({ title: 'ゴミ出し', repeat: { type: 'weekly' }, done: false })].map((x, i) => i === 4 ? { ...x, done: true, doneAt: at('2026-11-01') } : x), today: T }), []));
t('repeat title anywhere excluded', () => assert.deepEqual(S({ tasks: [...weekly, task({ title: 'ゴミ出し', repeat: { type: 'daily' }, done: true, doneAt: at('2026-10-01') })], today: T }), []));

const ly = [dn('お歳暮', '2025-12-10')];
t('history a positive', () => assert.deepEqual(S({ tasks: ly, today: T }), [{ key: 'h:お歳暮', title: 'お歳暮', kind: 'history' }]));
t('history a edge 14', () => assert.equal(S({ tasks: [dn('X', '2025-11-21')], today: T }).length, 1));
t('history a out of window', () => assert.deepEqual(S({ tasks: [dn('X', '2025-11-19')], today: T }), []));
t('history a done recently', () => assert.deepEqual(S({ tasks: [...ly, dn('お歳暮', '2026-11-15')], today: T }), []));
t('history a repeat excluded', () => assert.deepEqual(S({ tasks: [...ly, task({ title: 'お歳暮', repeat: { type: 'yearly' } })], today: T }), []));
t('history hidden', () => assert.deepEqual(S({ tasks: ly, hidden: { 'h:お歳暮': '2027-01-04' }, today: T }), []));
t('history hidden expiry', () => assert.equal(S({ tasks: ly, hidden: { 'h:お歳暮': '2026-12-01' }, today: T }).length, 1));
t('undone old task ignored', () => assert.deepEqual(S({ tasks: [task({ title: 'Q', done: false, doneAt: at('2025-12-10') })], today: T }), []));

t('order season, b, a', () => assert.deepEqual(S({ tasks: [...ly, ...weekly], seasonal: sea, today: T }).map(x => x.kind + ':' + x.title), ['season:大掃除', 'history:ゴミ出し', 'history:お歳暮']));
t('dedupe season vs history', () => assert.deepEqual(ti(S({ tasks: [dn('大掃除', '2025-12-10')], seasonal: sea, today: T })), ['大掃除']));
t('dedupe season vs history key is season', () => assert.equal(S({ tasks: [dn('大掃除', '2025-12-10')], seasonal: sea, today: T })[0].kind, 'season'));
t('max', () => assert.equal(S({ tasks: [], seasonal: [1, 2, 3, 4, 5].map(i => ({ id: 'i' + i, title: 'T' + i, months: [12] })), today: T }).length, 3));
t('max param', () => assert.equal(S({ tasks: [], seasonal: [1, 2, 3, 4, 5].map(i => ({ id: 'i' + i, title: 'T' + i, months: [12] })), today: T, max: 5 }).length, 5));
t('does not mutate', () => {
  const inp = { tasks: [...ly, ...weekly], seasonal: sea, hidden: { a: '2026-01-01' }, today: T };
  const s = JSON.stringify(inp); S(inp); assert.equal(JSON.stringify(inp), s);
});
console.log(`suggest: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
import * as L from '../lists.js';
{
  let p = 0, f = 0;
  const c = (n, fn) => { try { fn(); p++; } catch (e) { f++; console.log('FAIL:', n, e.message); } };
  const old = { version: 2, lists: [{ id: 'a', name: 'A' }], tasks: [] };
  c('migrate seeds seasonal', () => { const m = L.migrate(old); assert.equal(m.seasonal.length, 3); assert.equal(m.seasonalSeeded, true); assert.deepEqual(m.hiddenSugg, {}); });
  c('migrate idempotent', () => { const m = L.migrate(old); assert.deepEqual(L.migrate(JSON.parse(JSON.stringify(m))), m); });
  c('deleted stays deleted', () => { const m = L.migrate({ ...old, seasonal: [], seasonalSeeded: true }); assert.deepEqual(m.seasonal, []); });
  c('v1 seeds too', () => assert.equal(L.migrate({ version: 1, tasks: [] }).seasonal.length, 3));
  c('prune', () => assert.deepEqual(L.pruneHidden({ a: '2026-12-04', b: '2026-12-05' }, '2026-12-05'), { b: '2026-12-05' }));
  console.log(`suggest-migrate: ${p} passed, ${f} failed`); if (f) process.exit(1);
}
