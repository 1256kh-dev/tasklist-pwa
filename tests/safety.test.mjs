import assert from 'node:assert/strict';
import * as L from '../lists.js';

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL:', name, '\n  ', e.message); } }

const DAY = 86400000, NOW = Date.parse('2026-12-06T12:00:00.000Z');
const task = (id, extra) => ({ id, title: 'T' + id, priority: 2, dueDate: null, done: false, listId: null, ...extra });
const ent = (id, ms) => ({ task: task(id), deletedAt: new Date(ms).toISOString() });

t('readStored: null / empty -> fresh data, not failed', () => {
  for (const raw of [null, undefined, '', '  ']) {
    const r = L.readStored(raw, '2026-12-06');
    assert.equal(r.failed, false);
    assert.deepEqual(r.data.tasks, []);
    assert.deepEqual(r.data.trash, []);
  }
});
t('readStored: broken JSON and unknown version -> failed with empty data', () => {
  for (const raw of ['{not json', 'null', '[]', JSON.stringify({ version: 99, tasks: [], lists: [] }), JSON.stringify({ version: 2, lists: [] })]) {
    const r = L.readStored(raw, '2026-12-06');
    assert.equal(r.failed, true, raw);
    assert.deepEqual(r.data.tasks, []);
  }
});
t('readStored: valid data -> parsed, not failed, expired hiddenSugg pruned', () => {
  const d = { version: 2, lists: [{ id: 'a', name: 'A' }], tasks: [task('1', { listId: 'a' })], hiddenSugg: { x: '2026-12-01', y: '2026-12-31' } };
  const r = L.readStored(JSON.stringify(d), '2026-12-06');
  assert.equal(r.failed, false);
  assert.equal(r.data.tasks.length, 1);
  assert.deepEqual(r.data.hiddenSugg, { y: '2026-12-31' });
});

t('pruneTrash: 14 days boundary (exactly 14d kept, older dropped)', () => {
  const out = L.pruneTrash([ent('a', NOW - 14 * DAY), ent('b', NOW - 14 * DAY - 1), ent('c', NOW - DAY)], NOW);
  assert.deepEqual(out.map(x => x.task.id), ['c', 'a']);
});
t('pruneTrash: newest first, capped at MAX_TRASH=2000 (newest kept, oldest dropped)', () => {
  assert.equal(L.MAX_TRASH, 2000);
  const arr = Array.from({ length: 2050 }, (_, i) => ent('i' + i, NOW - i * 1000));
  const out = L.pruneTrash(arr, NOW);
  assert.equal(out.length, 2000);
  assert.equal(out[0].task.id, 'i0');
  assert.equal(out[1999].task.id, 'i1999');
});
t('pruneTrash: 250 items (old cap was 200) are all kept; a fresh batch survives over the cap', () => {
  const old = Array.from({ length: 2000 }, (_, i) => ent('o' + i, NOW - DAY - i * 1000));
  const fresh = [ent('n1', NOW), ent('n2', NOW)];
  const out = L.pruneTrash([...fresh, ...old], NOW);
  assert.equal(out.length, 2000);
  assert.deepEqual(out.slice(0, 2).map(x => x.task.id).sort(), ['n1', 'n2']);
  assert.equal(out.some(x => x.task.id === 'o1999'), false);
  assert.equal(L.pruneTrash(Array.from({ length: 250 }, (_, i) => ent('k' + i, NOW - i * 1000)), NOW).length, 250);
});
t('pruneTrash: bad input and bad dates are dropped', () => {
  assert.deepEqual(L.pruneTrash(undefined, NOW), []);
  assert.deepEqual(L.pruneTrash([{ task: task('x'), deletedAt: 'nope' }, null], NOW), []);
});

t('migrate keeps trash, dropping invalid entries', () => {
  const good = ent('g', NOW - DAY);
  const d = { version: 2, lists: [{ id: 'a', name: 'A' }], tasks: [], trash: [good, { task: { id: 'z' }, deletedAt: good.deletedAt }, null, { task: task('q'), deletedAt: 'bad' }] };
  const m = L.migrate(d);
  assert.equal(m.trash.length, 1);
  assert.equal(m.trash[0].task.id, 'g');
  assert.equal(m.trash[0].deletedAt, good.deletedAt);
});
t('migrate: trash missing -> [] (v1 and v2); survives JSON round trip', () => {
  assert.deepEqual(L.migrate({ version: 2, lists: [{ id: 'a', name: 'A' }], tasks: [] }).trash, []);
  assert.deepEqual(L.migrate({ version: 1, tasks: [] }).trash, []);
  const m = L.migrate({ version: 2, lists: [{ id: 'a', name: 'A' }], tasks: [], trash: [ent('g', NOW)] });
  assert.deepEqual(L.migrate(JSON.parse(JSON.stringify(m))).trash, m.trash);
});

console.log(`safety: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
