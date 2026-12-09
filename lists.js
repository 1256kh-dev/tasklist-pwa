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
export function exampleSeasonal() {
  return [
    { id: 'seasonal-osouji', title: '大掃除', months: [12] },
    { id: 'seasonal-nenga', title: '年賀状', months: [11, 12] },
    { id: 'seasonal-kakutei', title: '確定申告の準備', months: [2, 3] },
  ];
}
export function normaliseSeasonal(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  return arr.map(s => {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) return null;
    const title = String(s.title == null ? '' : s.title).trim().slice(0, 40);
    const months = [...new Set((Array.isArray(s.months) ? s.months : []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
    return title && months.length ? { id: s.id, title, months } : null;
  }).filter(s => s && !seen.has(s.id) && seen.add(s.id));
}
export function normaliseHidden(h) {
  const out = {};
  if (h && typeof h === 'object' && !Array.isArray(h)) for (const [k, v] of Object.entries(h)) if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = v;
  return out;
}
export function pruneHidden(h, today) {
  const out = {};
  for (const [k, v] of Object.entries(h || {})) if (v >= today) out[k] = v;
  return out;
}
// seasonal: missing -> three examples, once (seasonalSeeded stops them coming back after deletion).
function withSeasonal(d, out) {
  const hiddenSugg = normaliseHidden(d.hiddenSugg);
  if (Array.isArray(d.seasonal)) return { ...out, seasonal: normaliseSeasonal(d.seasonal), seasonalSeeded: true, hiddenSugg };
  if (d.seasonalSeeded) return { ...out, seasonal: [], seasonalSeeded: true, hiddenSugg };
  return { ...out, seasonal: exampleSeasonal(), seasonalSeeded: true, hiddenSugg };
}
// 最近削除: [{ task, deletedAt(ISO) }], kept 14 days / at most 200, newest first.
export const TRASH_DAYS = 14;
export const MAX_TRASH = 200;
export function normaliseTrash(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.filter(x => x && typeof x === 'object' && x.task && typeof x.task === 'object' && typeof x.task.id === 'string' && x.task.id
    && typeof x.task.title === 'string' && x.task.title && typeof x.deletedAt === 'string' && !isNaN(Date.parse(x.deletedAt)))
    .map(x => ({ task: fixTask({ note: '', ...x.task }), deletedAt: x.deletedAt }));
}
export function pruneTrash(trash, nowMs) {
  const limit = TRASH_DAYS * 86400000;
  return (Array.isArray(trash) ? trash : []).filter(x => x && nowMs - Date.parse(x.deletedAt) <= limit) // NaN compares false -> dropped
    .sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt)).slice(0, MAX_TRASH);
}
// Read the stored string. failed=true means a value exists but is unreadable: the caller must not overwrite it.
export function readStored(raw, today) {
  if (raw == null || !String(raw).trim()) return { data: emptyData(), failed: false };
  try {
    const d = migrate(JSON.parse(raw));
    if (d) { d.hiddenSugg = pruneHidden(d.hiddenSugg, today); return { data: d, failed: false }; }
  } catch (e) {}
  return { data: emptyData(), failed: true };
}

export function emptyData() {
  const lists = defaultLists();
  return { version: 2, lists, tasks: [], trash: [], lastExportAt: null, routines: [exampleRoutine(lists[0].id)], routinesSeeded: true,
    seasonal: exampleSeasonal(), seasonalSeeded: true, hiddenSugg: {} };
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
    return withSeasonal(d, withRoutines(d, { version: 2, lists: [a, b], tasks, trash: normaliseTrash(d.trash), lastExportAt }));
  }
  if (d.version === 2 && Array.isArray(d.lists)) {
    const seen = new Set();
    let lists = d.lists.filter(l => l && typeof l.id === 'string' && l.id && !seen.has(l.id) && seen.add(l.id))
      .map(l => ({ id: l.id, name: cleanListName(l.name) || 'タスク' }));
    if (!lists.length) lists = defaultLists();
    const ids = new Set(lists.map(l => l.id));
    // listId null = 受信箱 (inbox) and stays null; only a missing/unknown id falls back to the first list.
    const tasks = d.tasks.map(t => fixTask({ note: '', ...t, listId: t.listId === null ? null : ids.has(t.listId) ? t.listId : lists[0].id }));
    return withSeasonal(d, withRoutines(d, { version: 2, lists, tasks, trash: normaliseTrash(d.trash), lastExportAt }));
  }
  return null;
}

// ---------- ?add=<title> intake (other apps open the app URL to drop a task into 受信箱) ----------
export const MAX_ADD_TITLE = 200;
// Returns { found, title, cut, rest }: found = the query had an `add` key; title = cleaned title or null when empty;
// cut = title was shortened to MAX_ADD_TITLE characters; rest = the query string without `add` ('' or '?a=b').
export function readAddParam(search) {
  const p = new URLSearchParams(typeof search === 'string' ? search : '');
  if (!p.has('add')) return { found: false, title: null, cut: false, rest: typeof search === 'string' ? search : '' };
  const raw = p.getAll('add').find(v => v.trim()) || '';
  p.delete('add');
  const q = p.toString();
  const chars = Array.from(raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, ' ').replace(/\s+/g, ' ').trim());
  const cut = chars.length > MAX_ADD_TITLE;
  const title = chars.slice(0, MAX_ADD_TITLE).join('').trim();
  return { found: true, title: title || null, cut, rest: q ? '?' + q : '' };
}
