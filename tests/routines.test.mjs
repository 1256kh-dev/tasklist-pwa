import assert from 'node:assert/strict';
import * as RT from '../routines.js';
import * as L from '../lists.js';

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); } }
let n = 0;
const mk = over => ({ id: 't' + (++n), title: '', note: 'x', listId: 'list-a', priority: 1, dueDate: null, repeat: null, done: false, ...over });
const lists = L.defaultLists();
const r = { id: 'r1', name: '朝', listId: 'list-b', steps: ['a', 'b', 'c'] };

t('expand creates one task per step with fixed fields', () => {
  const out = RT.expandRoutine(r, lists, [], '2026-12-05', mk);
  assert.deepEqual(out.map(x => x.title), ['a', 'b', 'c']);
  assert.ok(out.every(x => x.listId === 'list-b' && x.dueDate === '2026-12-05' && x.priority === 2 && x.repeat === null && x.note === '' && !x.done));
});
t('duplicates (undone, same title/list/due) are skipped', () => {
  const existing = [mk({ title: 'b', listId: 'list-b', dueDate: '2026-12-05' })];
  assert.deepEqual(RT.expandRoutine(r, lists, existing, '2026-12-05', mk).map(x => x.title), ['a', 'c']);
});
t('done / other list / other date do not count as duplicates', () => {
  const ex = [mk({ title: 'a', listId: 'list-b', dueDate: '2026-12-05', done: true }),
    mk({ title: 'b', listId: 'list-a', dueDate: '2026-12-05' }), mk({ title: 'c', listId: 'list-b', dueDate: '2026-12-04' })];
  assert.equal(RT.expandRoutine(r, lists, ex, '2026-12-05', mk).length, 3);
});
t('repeated step text inside one routine is added once', () => {
  assert.equal(RT.expandRoutine({ ...r, steps: ['a', 'a'] }, lists, [], '2026-12-05', mk).length, 1);
});
t('missing list falls back to first list', () => {
  const out = RT.expandRoutine({ ...r, listId: 'gone' }, lists, [], '2026-12-05', mk);
  assert.ok(out.every(x => x.listId === 'list-a'));
});
t('empty steps ignored on expand', () => {
  assert.equal(RT.expandRoutine({ ...r, steps: ['', '  ', 'x'] }, lists, [], 'd', mk).length, 1);
});
t('normalise: default name, trims steps, fixes list', () => {
  const x = RT.normaliseRoutine({ id: 'q', name: '  ', listId: 'nope', steps: [' a ', '', 5, null] }, lists);
  assert.deepEqual(x, { id: 'q', name: 'ルーティン', listId: 'list-a', steps: ['a', '5'] });
});
t('normalise: invalid -> null; list dedups ids', () => {
  assert.equal(RT.normaliseRoutine(null, lists), null);
  assert.equal(RT.normaliseRoutine({ name: 'x' }, lists), null);
  assert.equal(RT.normaliseRoutines([r, r, 3], lists).length, 1);
  assert.deepEqual(RT.normaliseRoutines(undefined, lists), []);
});
t('example routine content', () => {
  const e = RT.exampleRoutine('list-a');
  assert.equal(e.name, '朝の始業'); assert.equal(e.steps.length, 4); assert.equal(e.listId, 'list-a');
});
t('fresh data seeds example once', () => {
  const d = L.emptyData();
  assert.equal(d.routines.length, 1); assert.equal(d.routines[0].listId, d.lists[0].id);
});
t('migrate: no routines field seeds example; flag prevents reseed; array kept', () => {
  const base = { version: 2, lists: L.defaultLists(), tasks: [] };
  const a = L.migrate(base);
  assert.equal(a.routines.length, 1); assert.equal(a.routinesSeeded, true);
  const b = L.migrate({ ...base, routines: [], routinesSeeded: true });
  assert.equal(b.routines.length, 0);
  const c = L.migrate({ ...base, routines: [r] });
  assert.deepEqual(c.routines.map(x => x.id), ['r1']);
  assert.equal(L.migrate({ ...base, routinesSeeded: true }).routines.length, 0);
});
t('v1 migrate also seeds example', () => {
  assert.equal(L.migrate({ version: 1, tasks: [] }).routines.length, 1);
});
console.log(`routines: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
