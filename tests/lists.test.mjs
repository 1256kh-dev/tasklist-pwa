import assert from 'node:assert/strict';
import * as L from '../lists.js';

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); } }

const v1 = {
  version: 1, lastExportAt: '2026-11-01T00:00:00.000Z',
  tasks: [
    { id: '1', title: '仕事の件', category: 'work', priority: 1, dueDate: '2026-12-05', repeat: { type: 'daily' }, done: false },
    { id: '2', title: '私用', category: 'private', priority: 2, dueDate: null, repeat: null, done: true, doneAt: 'x' },
    { id: '3', title: '不明', category: 'weird', priority: 3, dueDate: null, done: false },
  ],
};
t('v1 migrates to v2 with two default lists', () => {
  const m = L.migrate(v1);
  assert.equal(m.version, 2);
  assert.deepEqual(m.lists.map(l => l.name), ['タスクA', 'タスクB']);
  assert.equal(m.lastExportAt, v1.lastExportAt);
});
t('v1 tasks mapped, no data lost, category dropped', () => {
  const m = L.migrate(v1);
  assert.equal(m.tasks.length, 3);
  const [a, b] = m.lists;
  assert.equal(m.tasks[0].listId, a.id);
  assert.equal(m.tasks[1].listId, b.id);
  assert.equal(m.tasks[2].listId, a.id);
  assert.ok(m.tasks.every(x => !('category' in x) && x.note === ''));
  assert.equal(m.tasks[0].title, '仕事の件');
  assert.deepEqual(m.tasks[0].repeat, { type: 'daily' });
  assert.equal(m.tasks[1].done, true);
});
t('migration does not mutate input', () => {
  const c = JSON.parse(JSON.stringify(v1)); L.migrate(c); assert.deepEqual(c, v1);
});
t('v2 passes through; orphan listId goes to first list; note kept', () => {
  const d = { version: 2, lists: [{ id: 'x', name: ' 仕事 ' }, { id: 'y', name: 'B' }],
    tasks: [{ id: '1', title: 'a', listId: 'y', note: 'm' }, { id: '2', title: 'b', listId: 'gone' }] };
  const m = L.migrate(d);
  assert.equal(m.lists[0].name, '仕事');
  assert.equal(m.tasks[0].listId, 'y'); assert.equal(m.tasks[0].note, 'm');
  assert.equal(m.tasks[1].listId, 'x'); assert.equal(m.tasks[1].note, '');
});
t('v2 with no lists gets defaults', () => {
  const m = L.migrate({ version: 2, lists: [], tasks: [{ id: '1', title: 'a', listId: 'q' }] });
  assert.equal(m.lists.length, 3); assert.equal(m.tasks[0].listId, m.lists[0].id);
});
t('garbage returns null', () => {
  assert.equal(L.migrate(null), null);
  assert.equal(L.migrate({ version: 3, tasks: [] }), null);
  assert.equal(L.migrate({ version: 1 }), null);
});
t('nextListName', () => {
  assert.equal(L.nextListName(L.defaultLists()), 'タスクD');
  assert.equal(L.nextListName([{ name: 'タスクA' }, { name: '仕事' }]), 'タスクB');
  assert.equal(L.nextListName([{ name: 'タスクA' }, { name: 'タスクB' }, { name: 'タスクC' }]), 'タスクD');
});
t('cleanListName', () => {
  assert.equal(L.cleanListName('  ab  '), 'ab');
  assert.equal(L.cleanListName('あ'.repeat(30)).length, 20);
  assert.equal(L.cleanListName('   '), '');
});
t('fresh defaults are A/B/C', () => {
  assert.deepEqual(L.emptyData().lists.map(l => l.name), ['タスクA', 'タスクB', 'タスクC']);
});
t('existing v2 with two lists is not given a C', () => {
  const m = L.migrate({ version: 2, lists: [{ id: 'x', name: '仕事' }, { id: 'y', name: '私用' }], tasks: [] });
  assert.deepEqual(m.lists.map(l => l.name), ['仕事', '私用']);
});
t('migrate normalises old monthly day -> days', () => {
  const m = L.migrate({ version: 2, lists: [{ id: 'x', name: 'a' }], tasks: [
    { id: '1', title: 't', listId: 'x', repeat: { type: 'monthly', day: 25 } },
    { id: '2', title: 'u', listId: 'x', repeat: { type: 'monthly', day: 'last' } },
    { id: '3', title: 'v', listId: 'x', repeat: { type: 'monthly', days: [1, 'last'] } }] });
  assert.deepEqual(m.tasks.map(t => t.repeat), [{ type: 'monthly', days: [25] }, { type: 'monthly', days: ['last'] }, { type: 'monthly', days: [1, 'last'] }]);
});
t('nextListName fills a gap', () => {
  assert.equal(L.nextListName([{ name: 'タスクA' }, { name: 'タスクC' }]), 'タスクB');
});
t('inbox tasks (listId null) stay null; unknown/missing still fall back', () => {
  const m = L.migrate({ version: 2, lists: [{ id: 'x', name: 'a' }, { id: 'y', name: 'b' }], tasks: [
    { id: '1', title: 'i', listId: null }, { id: '2', title: 'g', listId: 'gone' }, { id: '3', title: 'm' }, { id: '4', title: 'k', listId: 'y' }] });
  assert.deepEqual(m.tasks.map(t => t.listId), [null, 'x', 'x', 'y']);
  assert.equal(L.migrate(JSON.parse(JSON.stringify(m))).tasks[0].listId, null); // round trip
});
t('routines tolerate inbox-bearing data', () => {
  const m = L.migrate({ version: 2, lists: [{ id: 'x', name: 'a' }], tasks: [{ id: '1', title: 'i', listId: null }], routines: [{ id: 'r', name: 'n', listId: null, steps: ['s'] }] });
  assert.equal(m.routines[0].listId, 'x');
});
t('invalid repeat loads as repeat:null, task kept; valid ones kept', () => {
  const mk = (id, repeat) => ({ id, title: 'T' + id, priority: 2, dueDate: null, done: false, listId: 'a', repeat });
  const d = { version: 2, lists: [{ id: 'a', name: 'A' }], tasks: [mk('1', { type: 'bogus' }), mk('2', { type: 'weekly' }), mk('3', 'daily'), mk('4', { type: 'yearly', month: 13, day: 1 }),
    mk('5', { type: 'weekly', weekdays: [1, 3] }), mk('6', { type: 'monthly', day: 5 }), mk('7', { type: 'yearly', month: 2, day: 29 }), mk('8', { type: 'daily' }), mk('9', { type: 'monthly', days: [] })] };
  const m = L.migrate(d);
  assert.equal(m.tasks.length, 9);
  assert.deepEqual(m.tasks.map(x => x.repeat), [null, null, null, null, { type: 'weekly', weekdays: [1, 3] }, { type: 'monthly', days: [5] }, { type: 'yearly', month: 2, day: 29 }, { type: 'daily' }, null]);
});
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
