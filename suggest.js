// Pure suggestion engine (おすすめ). No DOM access, does not mutate its input.
import { addDays, compareDates, parseDate, fmt, daysInMonth, todayStr } from './recur.js';

export const norm = s => String(s == null ? '' : s).trim().toLowerCase();
const dayDiff = (a, b) => {
  const pa = parseDate(a), pb = parseDate(b);
  return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86400000);
};
// doneAt is an ISO timestamp; compare on the local calendar day.
function doneDay(t) {
  if (!t || !t.done || !t.doneAt) return null;
  const d = new Date(t.doneAt);
  return isNaN(d) ? null : todayStr(d);
}
export function monthEnd(today) {
  const { y, m } = parseDate(today);
  return fmt(y, m, daysInMonth(y, m));
}
export function addDaysStr(today, n) { return addDays(today, n); }
function median(a) {
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n % 2 ? s[(n - 1) >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
function sameDayLastYear(today) {
  const { y, m, d } = parseDate(today);
  return fmt(y - 1, m, Math.min(d, daysInMonth(y - 1, m)));
}

export function suggestions({ tasks = [], seasonal = [], hidden = {}, today, max = 3 } = {}) {
  const out = [], seen = new Set();
  const open = new Set(), rep = new Set();
  for (const t of tasks) {
    if (!t) continue;
    if (!t.done) open.add(norm(t.title));
    if (t.repeat) rep.add(norm(t.title));
  }
  const isHidden = key => { const u = hidden && hidden[key]; return !!u && compareDates(u, today) >= 0; };
  const push = (key, title, kind) => {
    const n = norm(title);
    if (!n || open.has(n) || seen.has(n) || isHidden(key)) return;
    seen.add(n); out.push({ key, title: String(title).trim(), kind });
  };
  const doneTasks = [];
  for (const t of tasks) { const d = doneDay(t); if (d && !rep.has(norm(t.title)) && norm(t.title)) doneTasks.push({ title: t.title, d }); }
  const allDone = tasks.map(t => ({ n: norm(t.title), d: doneDay(t) })).filter(x => x.d);

  // season
  const { y, m } = parseDate(today);
  const ym = today.slice(0, 7);
  for (const s of seasonal || []) {
    if (!s || !Array.isArray(s.months) || !s.months.includes(m)) continue;
    const n = norm(s.title);
    if (allDone.some(x => x.n === n && x.d.slice(0, 7) === ym)) continue;
    push(`s:${s.id}:${ym}`, s.title, 'season');
  }

  const groups = new Map();
  for (const x of doneTasks) {
    const n = norm(x.title);
    if (!groups.has(n)) groups.set(n, { title: x.title, ds: [] });
    const g = groups.get(n); g.ds.push(x.d); if (compareDates(x.d, g.ds[0]) >= 0) g.title = x.title;
  }
  // history (b): manually repeated
  const b = [];
  for (const [n, g] of groups) {
    if (g.ds.length < 3) continue;
    const ds = [...g.ds].sort(compareDates);
    const gaps = ds.slice(1).map((d, i) => dayDiff(d, ds[i]));
    const med = median(gaps);
    if (med < 5 || med > 120) continue;
    const since = dayDiff(today, ds[ds.length - 1]);
    if (since >= med) b.push({ n, title: g.title, over: since - med });
  }
  b.sort((p, q) => q.over - p.over || (p.n < q.n ? -1 : 1));
  for (const x of b) push('h:' + x.n, x.title, 'history');

  // history (a): last year, same season
  const ly = sameDayLastYear(today), recent = addDays(today, -60);
  const a = [];
  for (const [n, g] of groups) {
    if (g.ds.some(d => compareDates(d, recent) >= 0)) continue;
    const near = g.ds.map(d => Math.abs(dayDiff(d, ly))).filter(v => v <= 14);
    if (near.length) a.push({ n, title: g.title, near: Math.min(...near) });
  }
  a.sort((p, q) => p.near - q.near || (p.n < q.n ? -1 : 1));
  for (const x of a) push('h:' + x.n, x.title, 'history');

  return out.slice(0, max);
}
