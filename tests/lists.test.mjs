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
  assert.equal(m.lists.length, 2); assert.equal(m.tasks[0].listId, m.lists[0].id);
});
t('garbage returns null', () => {
  assert.equal(L.migrate(null), null);
  assert.equal(L.migrate({ version: 3, tasks: [] }), null);
  assert.equal(L.migrate({ version: 1 }), null);
});
t('nextListName', () => {
  assert.equal(L.nextListName(L.defaultLists()), 'タスクC');
  assert.equal(L.nextListName([{ name: 'タスクA' }, { name: '仕事' }]), 'タスクB');
  assert.equal(L.nextListName([{ name: 'タスクA' }, { name: 'タスクB' }, { name: 'タスクC' }]), 'タスクD');
});
t('cleanListName', () => {
  assert.equal(L.cleanListName('  ab  '), 'ab');
  assert.equal(L.cleanListName('あ'.repeat(30)).length, 20);
  assert.equal(L.cleanListName('   '), '');
});
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
