// Pure routine helpers (ルーティン). No DOM access.
export const MAX_ROUTINE_NAME = 30;
export const MAX_STEPS = 30;
export const MAX_STEP_LEN = 300;

export const EXAMPLE_STEPS = ['メール確認', '今日の予定確認', '優先タスクを3つ決める', '日報の下書き'];
export function exampleRoutine(listId, id = 'routine-example') {
  return { id, name: '朝の始業', listId, steps: [...EXAMPLE_STEPS] };
}

const cleanStep = s => String(s == null ? '' : s).trim().slice(0, MAX_STEP_LEN);
export function cleanSteps(steps) {
  return (Array.isArray(steps) ? steps : []).map(cleanStep).filter(Boolean).slice(0, MAX_STEPS);
}
export function normaliseRoutine(r, lists) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null;
  const name = String(r.name == null ? '' : r.name).trim().slice(0, MAX_ROUTINE_NAME) || 'ルーティン';
  const ids = new Set((lists || []).map(l => l.id));
  // A missing list id is kept as is only if it exists; otherwise fall back to the first list.
  const listId = ids.has(r.listId) ? r.listId : (lists && lists[0] ? lists[0].id : String(r.listId || ''));
  return { id: r.id, name, listId, steps: cleanSteps(r.steps) };
}
export function normaliseRoutines(arr, lists) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  return arr.map(r => normaliseRoutine(r, lists)).filter(r => r && !seen.has(r.id) && seen.add(r.id));
}

// List a routine will add to: its own list if it still exists, else the first list.
export function routineListId(routine, lists) {
  return lists.some(l => l.id === routine.listId) ? routine.listId : lists[0].id;
}

// Returns the new tasks (not yet stored). Skips a step when an undone task with the same
// title + list + dueDate already exists (or was produced earlier in this expansion).
export function expandRoutine(routine, lists, tasks, today, mk) {
  const listId = routineListId(routine, lists);
  const key = (title, l, due) => JSON.stringify([title, l, due]);
  const have = new Set(tasks.filter(t => !t.done).map(t => key(t.title, t.listId, t.dueDate)));
  const out = [];
  for (const step of cleanSteps(routine.steps)) {
    const k = key(step, listId, today);
    if (have.has(k)) continue;
    have.add(k);
    out.push(mk({ title: step, note: '', listId, priority: 2, dueDate: today, repeat: null }));
  }
  return out;
}
