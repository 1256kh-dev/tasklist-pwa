// Pure date logic. Dates are "YYYY-MM-DD" local calendar strings; math on y/m/d integers.
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const RR_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error('bad date: ' + s);
  return { y: +m[1], m: +m[2], d: +m[3] };
}
export function fmt(y, m, d) { return `${pad(y, 4)}-${pad(m)}-${pad(d)}`; }
export function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
export function weekdayOf(s) {
  const { y, m, d } = parseDate(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function todayStr(now = new Date()) {
  return fmt(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
export function compareDates(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
export function addDays(s, n) {
  const { y, m, d } = parseDate(s);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// Accepts {days:[...]} or the legacy {day:X}. Numbers ascending, "last" at the end, deduped.
export function monthlyDays(r) {
  const raw = Array.isArray(r.days) ? r.days : (r.day != null ? [r.day] : []);
  const nums = [...new Set(raw.filter(x => x !== 'last').map(Number).filter(n => n >= 1 && n <= 31))].sort((a, b) => a - b);
  return raw.includes('last') ? [...nums, 'last'] : nums;
}
export function isWeekdays(r) {
  const w = r && r.type === 'weekly' && Array.isArray(r.weekdays) ? [...new Set(r.weekdays)].sort() : [];
  return w.length === 5 && w.every((x, i) => x === i + 1);
}

// 週末 preset: weekly, non-empty subset of {金,土,日}. (Can never equal 平日.)
export function isWeekend(r) {
  const w = r && r.type === 'weekly' && Array.isArray(r.weekdays) ? r.weekdays : [];
  return w.length > 0 && w.every(x => x === 5 || x === 6 || x === 0);
}
// 月末 preset: monthly with days exactly ["last"].
export function isMonthEnd(r) {
  if (!r || r.type !== 'monthly') return false;
  const d = monthlyDays(r);
  return d.length === 1 && d[0] === 'last';
}

function monthlyDay(y, m, day) {
  const dim = daysInMonth(y, m);
  return day === 'last' ? dim : Math.min(day, dim);
}

// Is `r` a repeat rule nextDue() can use? (null/undefined = no repeat is handled by the caller.)
export function validRepeat(r) {
  if (!r || typeof r !== 'object') return false;
  const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
  switch (r.type) {
    case 'daily': return true;
    case 'weekly': return Array.isArray(r.weekdays) && r.weekdays.length > 0 && r.weekdays.every(x => int(x, 0, 6));
    case 'monthly': return monthlyDays(r).length > 0;
    case 'yearly': return int(r.month, 1, 12) && int(r.day, 1, 31);
  }
  return false;
}

export function nextDue(repeat, dueDate, today) {
  let start = dueDate || today;
  if (compareDates(today, start) > 0) start = today;
  const { y, m, d } = parseDate(start);
  switch (repeat.type) {
    case 'daily':
      return addDays(start, 1);
    case 'weekly': {
      const set = new Set(repeat.weekdays || []);
      if (!set.size) return addDays(start, 7);
      for (let i = 1; i <= 7; i++) {
        const c = addDays(start, i);
        if (set.has(weekdayOf(c))) return c;
      }
      return addDays(start, 7);
    }
    case 'monthly': {
      const days = monthlyDays(repeat);
      if (!days.length) days.push(d);
      const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
      const cands = [
        ...days.map(x => fmt(y, m, monthlyDay(y, m, x))),
        ...days.map(x => fmt(ny, nm, monthlyDay(ny, nm, x))),
      ].filter(c => compareDates(c, start) > 0).sort();
      return cands[0];
    }
    case 'yearly': {
      const c = fmt(y, repeat.month, Math.min(repeat.day, daysInMonth(y, repeat.month)));
      if (compareDates(c, start) > 0) return c;
      return fmt(y + 1, repeat.month, Math.min(repeat.day, daysInMonth(y + 1, repeat.month)));
    }
  }
  throw new Error('unknown repeat');
}

// First matching date on or after `from` (used to prefill the due date).
export function firstOnOrAfter(repeat, from) {
  return nextDue(repeat, null, addDays(from, -1));
}

// 持ち越し: carry over to tomorrow (always today + 1, whatever the old due was).
// Returns only the new dueDate; a repeat rule is never touched, so the next completion
// still uses nextDue(repeat, newDue, today).
export function postpone(task, today) { return addDays(today, 1); }

// Quick due-date chips: today / tomorrow / this weekend (Saturday) / next week (+7) / none.
export function quickDue(kind, today) {
  switch (kind) {
    case 'today': return today;
    case 'tomorrow': return addDays(today, 1);
    case 'weekend': return addDays(today, (6 - weekdayOf(today) + 7) % 7);
    case 'nextweek': return addDays(today, 7);
  }
  return null;
}

export function formatDue(date, today) {
  if (!date) return '';
  const { m, d } = parseDate(date);
  return `${m}/${d}(${WD[weekdayOf(date)]})`;
}

export function formatDueTime(date, time) {
  if (!date) return '';
  return formatDue(date) + (time ? ' ' + time : '');
}

// Order by (dueDate, dueTime): undated last-equal (0), timed before untimed on the same date.
export function compareDue(a, b) {
  const c = compareDates(a.dueDate, b.dueDate);
  if (c) return c;
  const ta = a.dueDate && a.dueTime ? a.dueTime : null, tb = b.dueDate && b.dueTime ? b.dueTime : null;
  if (ta && tb) return compareDates(ta, tb);
  return ta ? -1 : tb ? 1 : 0;
}

const localAt = (date, time) => {
  const { y, m, d } = parseDate(date);
  const [hh, mm] = time ? time.split(':').map(Number) : [0, 0];
  return new Date(y, m - 1, d, hh, mm);
};
const dayDiff = (a, b) => { const p = parseDate(a), q = parseDate(b); return Math.round((Date.UTC(q.y, q.m - 1, q.d) - Date.UTC(p.y, p.m - 1, p.d)) / 86400000); };

// Time left until the deadline -> { text, level } (level: soon / today / normal), or null.
// Measured from the current dueDate/dueTime. Nothing is shown once the deadline has passed:
// an overdue one-off task simply becomes today's task (carry-over) and a repeat task moves on when done.
export function remaining(task, now = new Date()) {
  if (!task || !task.dueDate) return null;
  const date = task.dueDate, time = task.dueTime || null;
  const today = todayStr(now);
  const MIN = 60000, HOUR = 3600000, DAYMS = 86400000;
  if (!time) {
    const c = dayDiff(today, date); // >0: future
    if (c < 0) return null;
    if (c === 0) return { text: '今日中', level: 'today' };
    return { text: `あと${c}日`, level: 'normal' };
  }
  const diff = localAt(date, time).getTime() - now.getTime();
  if (diff <= 0) return null;
  const level = diff < 3 * HOUR ? 'soon' : date === today ? 'today' : 'normal';
  if (diff < HOUR) return { text: `あと${Math.max(1, Math.ceil(diff / MIN))}分`, level };
  if (diff < DAYMS) {
    const h = Math.floor(diff / HOUR), m = Math.floor((diff % HOUR) / MIN);
    return { text: h < 3 && m ? `あと${h}時間${m}分` : `あと${h}時間`, level };
  }
  return { text: `あと${Math.floor(diff / DAYMS)}日`, level };
}

export function dueStatus(date, today) {
  if (!date) return 'none';
  const c = compareDates(date, today);
  return c < 0 ? 'overdue' : c === 0 ? 'today' : 'future';
}

export function repeatLabel(repeat) {
  if (!repeat) return '';
  switch (repeat.type) {
    case 'daily': return '毎日';
    case 'weekly': {
      if (isWeekdays(repeat)) return '平日（月〜金）';
      const days = [...(repeat.weekdays || [])].sort((a, b) => a - b).map(i => WD[i]);
      return '毎週 ' + days.join('・');
    }
    case 'monthly': {
      const ds = monthlyDays(repeat), nums = ds.filter(x => x !== 'last');
      const hasLast = ds.includes('last');
      if (!nums.length) return '毎月 末日';
      return '毎月 ' + nums.join('・') + '日' + (hasLast ? '・末日' : '');
    }
    case 'yearly': return `毎年${repeat.month}/${repeat.day}`;
  }
  return '';
}

export function googleCalendarUrl(task, today = todayStr()) {
  const start = task.dueDate || today;
  const compact = s => s.replace(/-/g, '');
  let dates = compact(start) + '/' + compact(addDays(start, 1));
  if (task.dueTime && /^\d{2}:\d{2}$/.test(task.dueTime)) {
    // Timed event of 30 minutes; no "Z" so Google Calendar uses the user's own timezone.
    const { y, m, d } = parseDate(start), [hh, mm] = task.dueTime.split(':').map(Number);
    const f = ms => { const t = new Date(ms); return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()).replace(/-/g, '') + 'T' + pad(t.getUTCHours()) + pad(t.getUTCMinutes()) + '00'; };
    const t0 = Date.UTC(y, m - 1, d, hh, mm);
    dates = f(t0) + '/' + f(t0 + 30 * 60000);
  }
  const parts = [
    'action=TEMPLATE',
    'text=' + encodeURIComponent(task.title),
    'dates=' + dates,
    'details=' + encodeURIComponent('タスクリストから登録' + (task.note ? '\n' + task.note : '')),
  ];
  const r = task.repeat;
  if (r) {
    let rule = null;
    if (r.type === 'daily') rule = 'FREQ=DAILY';
    else if (r.type === 'weekly') {
      const days = [...(r.weekdays || [])].sort((a, b) => a - b).map(i => RR_DAYS[i]);
      rule = 'FREQ=WEEKLY' + (days.length ? ';BYDAY=' + days.join(',') : '');
    } else if (r.type === 'monthly') rule = 'FREQ=MONTHLY;BYMONTHDAY=' + monthlyDays(r).map(x => x === 'last' ? -1 : x).join(',');
    else if (r.type === 'yearly') rule = `FREQ=YEARLY;BYMONTH=${r.month};BYMONTHDAY=${r.day}`;
    if (rule) parts.push('recur=' + encodeURIComponent('RRULE:' + rule));
  }
  return 'https://calendar.google.com/calendar/render?' + parts.join('&');
}

// Move overdue, not-done, non-repeating tasks to today and flag them as carried.
// dryRun only counts. Returns the number of tasks changed (or that would change).
export function carryOver(tasks, today, dryRun = false) {
  let n = 0;
  for (const t of tasks) {
    if (t.done || t.repeat || !t.dueDate || compareDates(t.dueDate, today) >= 0) continue;
    n++;
    if (!dryRun) {
      if (!t.carriedFrom) { t.carriedFrom = t.dueDate; t.carriedFromTime = t.dueTime || null; } // keep the original deadline
      t.carried = true; t.dueDate = today; t.dueTime = null;
    }
  }
  return n;
}

// 繰り返しの更新: an open daily/weekly repeat task (毎日・平日・週末・毎週) whose date has passed is
// moved to its first occurrence on or after today, like a fresh copy of today's task. No done record
// is made and no carried mark is set. Monthly/yearly ones are left as they are (shown as today until done).
// dryRun only counts. Returns the number of tasks changed (or that would change).
export function rollRepeats(tasks, today, dryRun = false) {
  let n = 0;
  for (const t of tasks) {
    const r = t.repeat;
    if (t.done || !r || !t.dueDate || compareDates(t.dueDate, today) >= 0) continue;
    if (r.type !== 'daily' && r.type !== 'weekly') continue;
    n++;
    if (!dryRun) { t.dueDate = firstOnOrAfter(r, today); delete t.carried; delete t.carriedFrom; delete t.carriedFromTime; }
  }
  return n;
}

// 「次はこれ」: pick up to `max` open tasks to do next, by local rules only.
// Score: overdue 100 / today 70 / tomorrow 20, priority 高+40 中+15, carried +15,
// morning (<12h) repeat tasks due today +10; with `now`, timed tasks today within 3h or past their time +25. Tasks scoring below 40 are not suggested.
export function pickNext(tasks, today, hour = 9, max = 3, now = null) {
  const tomorrow = addDays(today, 1);
  const scored = [];
  for (const t of tasks) {
    if (t.done) continue;
    let s = 0;
    const st = t.dueDate ? dueStatus(t.dueDate, today) : 'none';
    if (st === 'overdue') s += 100; else if (st === 'today') s += 70; else if (t.dueDate === tomorrow) s += 20;
    s += t.priority === 1 ? 40 : t.priority === 2 ? 15 : 0;
    if (t.carried) s += 15;
    if (now && t.dueDate === today && t.dueTime) { // timed task today: within 3h (or time already passed) +25
      const r = remaining(t, now);
      if (!r || r.level === 'soon') s += 25;
    }
    if (hour < 12 && t.repeat && (st === 'today' || st === 'overdue')) s += 10;
    if (s >= 40) scored.push({ t, s });
  }
  scored.sort((a, b) => (b.s - a.s) || compareDue(a.t, b.t) || String(a.t.createdAt).localeCompare(String(b.t.createdAt)));
  return scored.slice(0, max).map(x => x.t);
}

// 繰り返しを済にしたとき (毎日・平日・週末・毎週・毎月・毎年すべて): 今回の分を済の記録として残し、
// 元のタスクは次の回へ進めてその日まで一覧から隠す (waitUntil)。
// Mutates t; returns the done record to add. `id` is the record's id, `now` an ISO timestamp.
export function completeRepeat(t, today, now, id) {
  const rec = { ...t, id, repeat: null, done: true, doneAt: now, updatedAt: now };
  delete rec.carried; delete rec.carriedFrom; delete rec.carriedFromTime; delete rec.waitUntil;
  t.dueDate = nextDue(t.repeat, t.dueDate, today); t.updatedAt = now;
  rec.doneOf = t.id; t.waitUntil = t.dueDate;
  delete t.carried; delete t.carriedFrom; delete t.carriedFromTime;
  return rec;
}

// A repeat task done for this time waits (hidden) until its next occurrence.
export function isWaiting(t, today) {
  return !!t && !t.done && !!t.waitUntil && compareDates(t.waitUntil, today) > 0;
}

// 済の記録を未完了に戻したとき: 元の繰り返しタスクがまだ待機中で、しかもその記録が元タスクの最新の回
// (同じ doneOf の記録のうち doneAt が最も新しい) のときだけ、記録を消して元のタスクを今日の回に戻す。
// それ以外 (古い回の記録など) は何もせず null を返し、呼び出し側が記録を単に未完了へ戻す。
// Returns the restored original, or null (then the record is simply reopened as before).
export function undoRepeatDone(rec, tasks, today) {
  if (!rec || !rec.doneOf) return null;
  const orig = tasks.find(x => x.id === rec.doneOf);
  if (!isWaiting(orig, today)) return null;
  if (tasks.some(x => x !== rec && x.doneOf === rec.doneOf && String(x.doneAt || '') > String(rec.doneAt || ''))) return null;
  orig.dueDate = rec.dueDate && compareDates(rec.dueDate, today) >= 0 ? rec.dueDate : today;
  delete orig.waitUntil;
  const i = tasks.indexOf(rec); if (i >= 0) tasks.splice(i, 1);
  return orig;
}

// On a new day, clear waitUntil of tasks whose day has come. Returns the number changed.
export function wakeWaiting(tasks, today, dryRun = false) {
  let n = 0;
  for (const t of tasks) {
    if (!t.waitUntil || compareDates(t.waitUntil, today) > 0) continue;
    n++;
    if (!dryRun) delete t.waitUntil;
  }
  return n;
}
