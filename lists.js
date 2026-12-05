// Pure data helpers: list defaults, migration (v1 -> v2), naming. No DOM access.
import { monthlyDays } from './recur.js';
import { exampleRoutine, normaliseRoutines } from './routines.js';
export const MAX_LIST_NAME = 20;
export const MAX_LISTS = 10;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function defaultLists() {
  return [{ id: 'list-a', name: 'タスクA' }, { id: 'list-b', name: 'タスクB' }, { id: 'list-c', name: 'タスクC' }];
}
// Lists a v1 upgrade produces (v1 only ever had two categories).
function v1Lists() { return defaultLists().slice(0, 2); }

// Old monthly {day:X} -> {days:[X]}. Other repeats pass through untouched.
export function normalizeRepeat(r) {
  if (!r || r.type !== 'monthly') return r;
  const { day, ...rest } = r;
  return { ...rest, days: monthlyDays(r) };
}
const fixTask = t => (t && t.repeat ? { ...t, repeat: normalizeRepeat(t.repeat) } : t);
export function emptyData() {
  const lists = defaultLists();
  return { version: 2, lists, tasks: [], lastExportAt: null, routines: [exampleRoutine(lists[0].id)], routinesSeeded: true };
}

// Next free "タスクC" style name (first letter not already used as a name).
export function nextListName(lists) {
  const used = new Set(lists.map(l => l.name));
  for (const ch of LETTERS) if (!used.has('タスク' + ch)) return 'タスク' + ch;
  let i = 1; while (used.has('リスト' + i)) i++;
  return 'リスト' + i;
}

export function cleanListName(s) {
  return String(s == null ? '' : s).trim().slice(0, MAX_LIST_NAME);
}

// routines: missing -> one example routine, once (routinesSeeded stops it coming back after deletion).
function withRoutines(d, out) {
  if (Array.isArray(d.routines)) return { ...out, routines: normaliseRoutines(d.routines, out.lists), routinesSeeded: true };
  if (d.routinesSeeded) return { ...out, routines: [], routinesSeeded: true };
  return { ...out, routines: [exampleRoutine(out.lists[0].id)], routinesSeeded: true };
}

// Accepts v1 or v2 data (or garbage). Returns v2 data or null if not recognisable.
// Never drops tasks: unknown listId falls back to the first list; listId null (受信箱) is preserved.
export function migrate(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.tasks)) return null;
  const lastExportAt = d.lastExportAt || null;
  if (d.version === 1) {
    const [a, b] = v1Lists();
    const tasks = d.tasks.map(t => {
      const { category, ...rest } = t;
      return fixTask({ note: '', ...rest, listId: category === 'private' ? b.id : a.id });
    });
    return withRoutines(d, { version: 2, lists: [a, b], tasks, lastExportAt });
  }
  if (d.version === 2 && Array.isArray(d.lists)) {
    const seen = new Set();
    let lists = d.lists.filter(l => l && typeof l.id === 'string' && l.id && !seen.has(l.id) && seen.add(l.id))
      .map(l => ({ id: l.id, name: cleanListName(l.name) || 'タスク' }));
    if (!lists.length) lists = defaultLists();
    const ids = new Set(lists.map(l => l.id));
    // listId null = 受信箱 (inbox) and stays null; only a missing/unknown id falls back to the first list.
    const tasks = d.tasks.map(t => fixTask({ note: '', ...t, listId: t.listId === null ? null : ids.has(t.listId) ? t.listId : lists[0].id }));
    return withRoutines(d, { version: 2, lists, tasks, lastExportAt });
  }
  return null;
}
