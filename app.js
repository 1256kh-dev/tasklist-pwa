import * as R from './recur.js';
import * as L from './lists.js';
import * as RT from './routines.js';
import * as SG from './suggest.js';

const KEY = 'tasklist.v1';
const BROKEN_KEY = 'tasklist.v1.broken';
const $ = id => document.getElementById(id);
const PRI = { 1: '高', 2: '中', 3: '低' };
const DAY = 86400000;

// ---------- storage ----------
const lsGet = (k, def = null) => { try { return localStorage.getItem(k) ?? def; } catch (e) { return def; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
// An unreadable stored value is never overwritten: it is copied to BROKEN_KEY and save() is a no-op while loadFailed.
let loadFailed = false, brokenRaw = null;
// The raw string of KEY as this screen last read or wrote it. Another screen (PWA + Chrome tab) changing KEY
// shows up as a different stored value; save() then re-reads instead of overwriting the other screen's change.
let lastRaw = null;
let data = load();
function load() {
  const raw = lsGet(KEY);
  lastRaw = raw; loadFailed = false; brokenRaw = null;
  const r = L.readStored(raw, R.todayStr()); // v1 data is upgraded in memory; written back on the next save
  if (r.failed) {
    loadFailed = true; brokenRaw = raw;
    if (lsGet(BROKEN_KEY) !== raw) lsSet(BROKEN_KEY, raw);
  } else r.data.trash = L.pruneTrash(r.data.trash, Date.now());
  return r.data;
}
// Returns true when written (or intentionally skipped while the stored data is unreadable);
// false when nothing was written: the stored value was changed by another screen (-> re-read) or the write failed.
function save() {
  if (loadFailed) return true;
  if (lsGet(KEY) !== lastRaw) { reloadFromStorage('別の画面で更新されたので読み直しました（直前の操作は反映されていません）'); return false; }
  try { const s = JSON.stringify(data); localStorage.setItem(KEY, s); lastRaw = s; return true; } catch (e) { alert('保存できませんでした（容量不足の可能性）'); return false; }
}
function reloadFromStorage(msg) {
  clearTimeout(priTimer); priTimer = null; priSnap = null;
  data = load(); undoStack = [];
  if (!validTab(tab)) tab = 'all';
  render(); if (listSheet.open) drawListSheet(); if (sortSheet.open) drawSortSheet(); if (seasonalSheet.open) drawSeasonalSheet(); if (trashSheet.open) drawTrashSheet();
  if (msg) showToast(msg, false);
}
window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) { if (lsGet(KEY) !== lastRaw) reloadFromStorage(); } });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const nowIso = () => new Date().toISOString();

const validTab = id => id === 'all' || id === 'inbox' || data.lists.some(l => l.id === id);
let tab = validTab(lsGet('tasklist.tab')) ? lsGet('tasklist.tab') : 'all';
let view = lsGet('tasklist.view') === 'repeat' ? 'repeat' : 'priority';
let density = lsGet('tasklist.density') === 'normal' ? 'normal' : 'compact'; // default: compact
let doneOpen = false;
let today = R.todayStr();

const listName = id => { const l = data.lists.find(x => x.id === id); return l ? l.name : ''; };
// すべて / 受信箱 tabs capture into the inbox (listId null); a list tab captures into that list.
const targetListId = () => data.lists.some(l => l.id === tab) ? tab : null;
const inboxCount = () => data.tasks.filter(t => t.listId == null && !t.done && !R.isWaiting(t, today)).length;

function newTask(over) {
  const n = nowIso();
  return { id: uid(), title: '', note: '', listId: targetListId(), priority: 2, dueDate: null, dueTime: null, repeat: null, done: false, doneAt: null, createdAt: n, updatedAt: n, ...over };
}

// ---------- undo / toast ----------
const UNDO_MAX = 3;
let undoStack = [], toastTimer = null;
const snap = () => JSON.stringify({ lists: data.lists, tasks: data.tasks, trash: data.trash, routines: data.routines, seasonal: data.seasonal, hiddenSugg: data.hiddenSugg, lastExportAt: data.lastExportAt || null, loadFailed });
function restoreSnap(str) {
  const s = JSON.parse(str); data.lists = s.lists; data.tasks = s.tasks; data.trash = s.trash || []; data.routines = s.routines || []; data.seasonal = s.seasonal || []; data.hiddenSugg = s.hiddenSugg || {};
  data.lastExportAt = s.lastExportAt || null; loadFailed = !!s.loadFailed && lsGet(KEY) === brokenRaw; // only while the unreadable original is still what is stored
  if (!validTab(tab)) tab = 'all';
}
const pushSnap = s => { undoStack.push(s); if (undoStack.length > UNDO_MAX) undoStack.shift(); };
function mutate(fn, msg) {
  flushPri();
  const before = snap();
  try { fn(); } catch (e) {
    restoreSnap(before); render(); showToast('操作に失敗しました', false); return false;
  }
  pushSnap(before);
  const ok = save(); render();
  if (ok && msg) showToast(msg);
  return ok;
}
function showToast(msg, undoable = true) {
  $('toastMsg').textContent = msg;
  $('toastUndo').hidden = !undoable;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undoable ? 5000 : 4000);
}
function hideToast() { $('toast').hidden = true; clearTimeout(toastTimer); }
$('toastUndo').onclick = () => {
  flushPri();
  if (!undoStack.length) { hideToast(); return; }
  restoreSnap(undoStack.pop());
  if (!save()) { hideToast(); render(); if (listSheet.open) drawListSheet(); if (routineSheet.open) drawRoutineSheet(); if (sortSheet.open) drawSortSheet(); if (seasonalSheet.open) drawSeasonalSheet(); if (trashSheet.open) drawTrashSheet(); return; }
  render(); if (listSheet.open) drawListSheet(); if (routineSheet.open) drawRoutineSheet(); if (sortSheet.open) drawSortSheet(); if (seasonalSheet.open) drawSeasonalSheet(); if (trashSheet.open) drawTrashSheet();
  const n = undoStack.length;
  showToast(n ? `元に戻しました（あと${n}回）` : '元に戻しました', n > 0);
};

// ---------- render ----------
const selected = new Set();
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// Display view of the due: an open task whose date has passed (e.g. a repeat task not yet done)
// is shown simply as today's task — no past date, no red, no lateness wording.
function dueView(t) {
  return !t.done && t.dueDate && R.dueStatus(t.dueDate, today) === 'overdue' ? { ...t, dueDate: today, dueTime: null } : t;
}
// Refresh the remaining-time labels in place (no re-render).
function refreshRemain() {
  const now = new Date();
  document.querySelectorAll('.remain[data-id]').forEach(sp => {
    const t = data.tasks.find(x => x.id === sp.dataset.id), r = t && !t.done ? R.remaining(dueView(t), now) : null;
    if (!r) { sp.remove(); return; } // deadline passed: drop the label (no 超過 display)
    sp.textContent = r.text; sp.className = 'remain lv-' + r.level;
  });
}

function taskRow(t, opts = {}) {
  const row = el('div', 'task' + (t.done ? ' done' : ''));
  // A real <button> (not a styled checkbox input): reliable tap target on Android, >=44px hit area.
  const sel = selected.has(t.id);
  if (sel) row.classList.add('sel');
  const chkWrap = el('button', 'check' + (sel ? ' on' : '')); chkWrap.type = 'button';
  chkWrap.setAttribute('role', 'checkbox'); chkWrap.setAttribute('aria-checked', String(sel));
  chkWrap.setAttribute('aria-label', '選択: ' + t.title);
  chkWrap.append(el('span', 'box'));
  chkWrap.onclick = () => { if (selected.has(t.id)) selected.delete(t.id); else selected.add(t.id); render(); };
  const body = el('div', 'body');
  body.setAttribute('role', 'button'); body.tabIndex = 0;
  body.append(el('div', 'title', t.title));
  const meta = el('div', 'meta');
  const v = dueView(t);
  const st = v.dueDate ? R.dueStatus(v.dueDate, today) : 'none';
  const rem = v.dueDate && !t.done ? R.remaining(v, new Date()) : null;
  // normal density: "今日中" already says it, so a time-less today does not also get a "今日" date
  if (v.dueDate && !(density === 'normal' && st === 'today' && !v.dueTime && rem)) {
    const p = v.dueDate.split('-'), tm = v.dueTime ? ' ' + v.dueTime : '';
    meta.append(el('span', 'due ' + st + (t.carried ? ' carried' : ''), (st === 'today' ? '今日' : `${+p[1]}/${+p[2]}`) + tm));
  }
  if (rem) { const rs = el('span', 'remain lv-' + rem.level, rem.text); rs.dataset.id = t.id; meta.append(rs); }
  if (t.repeat) { const rp = el('span', 'rep', '↻'); rp.setAttribute('aria-label', R.repeatLabel(t.repeat)); meta.append(rp); }
  if (tab === 'all') { const nm = t.listId == null ? '受信箱' : listName(t.listId); if (nm) { const tg = el('span', 'tag' + (t.listId == null ? ' inbox' : ''), nm); tg.title = nm; meta.append(tg); } }
  row.dataset.p = t.priority;
  row.classList.toggle('is-carried', !!t.carried && !t.done); // the row mark must not depend on the date span (hidden in normal density)
  body.setAttribute('aria-label', [t.title, '優先度 ' + PRI[t.priority],
    v.dueDate ? (st === 'overdue' ? '期限切れ ' : st === 'today' ? '今日 ' : '期限 ') + R.formatDueTime(v.dueDate, v.dueTime) : '',
    rem ? rem.text : '',
    t.repeat ? R.repeatLabel(t.repeat) : '', t.note ? 'メモあり' : ''].filter(Boolean).join('、'));
  if (meta.children.length) body.append(meta);
  if (t.note) {
    body.append(el('div', 'note', '📝 ' + t.note.replace(/\s+/g, ' ')));
    const ic = el('span', 'note-ic', '📝'); ic.setAttribute('aria-label', 'メモあり'); body.append(ic);
  }
  const inboxRow = tab === 'inbox' && !t.done;
  if (inboxRow) {
    // normal density: quick-assign buttons under the title (hidden in compact, which uses the 振り分け button)
    const as = el('div', 'assign');
    data.lists.forEach(l => {
      const b = el('button', 'btn small', l.name); b.type = 'button';
      b.setAttribute('aria-label', `${l.name}へ移動: ${t.title}`);
      b.onclick = e => { e.stopPropagation(); moveToList(t.id, l.id); };
      as.append(b);
    });
    const more = el('button', 'btn small', '振り分け…'); more.type = 'button';
    more.onclick = e => { e.stopPropagation(); openSortSheet(t.id); };
    as.append(more);
    body.append(as);
  }
  body.onclick = () => openSheet(t);
  body.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(t); } };
  row.append(chkWrap, body);
  if (!t.done) row.append(priButton(t, row));
  if (inboxRow) {
    const sb = el('button', 'rowact sortbtn', '振分'); sb.type = 'button';
    sb.setAttribute('aria-label', '振り分け: ' + t.title);
    sb.onclick = e => { e.stopPropagation(); openSortSheet(t.id); };
    row.append(sb);
  }
  return swipeWrap(row, t);
}

// ---------- priority dot: tap cycles 高→中→低 ----------
// The row is re-sorted only after taps stop, so repeated taps don't make it jump between sections.
let priTimer = null, priSnap = null;
function priButton(t, row) {
  const b = el('button', 'rowact pri'); b.type = 'button';
  b.append(el('span', 'dot'));
  const lab = () => b.setAttribute('aria-label', `優先度 ${PRI[t.priority]}（タップで切替）: ${t.title}`);
  lab();
  b.onclick = e => {
    e.stopPropagation();
    if (!priSnap) priSnap = snap();
    t.priority = t.priority >= 3 ? 1 : t.priority + 1; t.updatedAt = nowIso();
    row.dataset.p = t.priority; lab();
    if (!save()) { if (!priTimer) priSnap = null; return; } // re-read (other screen) or write failed
    showToast('優先度 ' + PRI[t.priority]);
    clearTimeout(priTimer);
    priTimer = setTimeout(() => { flushPri(); render(); }, 1200);
  };
  return b;
}
function flushPri() { if (priTimer) { clearTimeout(priTimer); priTimer = null; if (priSnap) pushSnap(priSnap); priSnap = null; } }

// ---------- swipe = complete, long-press = delete ----------
// Deleted tasks go to 最近削除 (data.trash) for 14 days.
function trashTasks(ts) {
  const at = nowIso();
  data.trash = L.pruneTrash([...ts.map(task => ({ task, deletedAt: at })), ...data.trash], Date.now());
}
function deleteTask(id) {
  const t = data.tasks.find(x => x.id === id); if (!t) return;
  mutate(() => { trashTasks([t]); data.tasks = data.tasks.filter(x => x.id !== id); }, '削除しました');
}
let swipeBlockUntil = 0;
function swipeWrap(row, t) {
  const wrap = el('div', 'swrow');
  const bg = el('div', 'swbg', t.done ? '↩ 未完了' : '✓ 完了'); bg.setAttribute('aria-hidden', 'true');
  const bg2 = el('div', 'swbg l', t.done ? '↩ 未完了' : '✓ 完了'); bg2.setAttribute('aria-hidden', 'true');
  wrap.append(bg, bg2, row);
  row.classList.add('swfg');
  // A swipe or long-press must not also toggle the checkbox / open the sheet.
  wrap.addEventListener('click', e => { if (Date.now() < swipeBlockUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
  wrap.addEventListener('contextmenu', e => e.preventDefault());
  let sx = 0, sy = 0, dx = 0, mode = null, pid = null, t0 = 0, lp = null, w = 1;
  const clearLp = () => { clearTimeout(lp); lp = null; };
  const setX = (x, anim) => {
    row.style.transition = anim ? 'transform .18s ease-out' : 'none'; row.style.transform = x ? `translateX(${x}px)` : '';
    const o = Math.min(1, Math.abs(x) / 40); bg.style.opacity = x < 0 ? o : 0; bg2.style.opacity = x > 0 ? o : 0;
  };
  wrap.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('.rowact, .assign')) return;
    const onChk = !!e.target.closest('.check');
    pid = e.pointerId; sx = e.clientX; sy = e.clientY; dx = 0; mode = null; t0 = performance.now(); w = wrap.offsetWidth || 1;
    clearLp();
    if (!onChk) lp = setTimeout(() => {
      lp = null; if (mode) return; mode = 'press'; swipeBlockUntil = Date.now() + 700;
      try { navigator.vibrate && navigator.vibrate(20); } catch (_) {}
      deleteTask(t.id);
    }, 500);
  });
  wrap.addEventListener('pointermove', e => {
    if (e.pointerId !== pid || mode === 'press') return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!mode) {
      if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) { mode = 'swipe'; clearLp(); try { wrap.setPointerCapture(pid); } catch (_) {} }
      else if (Math.abs(my) > 10 || Math.abs(mx) > 10) { mode = 'scroll'; clearLp(); return; }
      else return;
    }
    if (mode !== 'swipe') return;
    dx = mx;
    setX(dx, false);
  });
  const end = e => {
    if (e.pointerId !== pid) return;
    clearLp(); const m = mode; pid = null; mode = null;
    if (m !== 'swipe') return;
    swipeBlockUntil = Date.now() + 400;
    const dt = Math.max(1, performance.now() - t0), vel = Math.abs(dx) / dt;
    if (e.type !== 'pointercancel' && (Math.abs(dx) > Math.max(90, w * 0.35) || (vel > 0.6 && Math.abs(dx) > 60))) {
      setX(dx < 0 ? -w : w, true);
      setTimeout(() => toggle(t.id), 150);
    } else setX(0, true);
  };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
  return wrap;
}
// first-run tip
function updateHint() {
  $('hint').hidden = !(data.tasks.length >= 1 && lsGet('tasklist.swipeHint') !== '1');
}
$('hintClose').onclick = () => { lsSet('tasklist.swipeHint', '1'); updateHint(); };

function section(title, tasks, opts = {}) {
  const s = el('section');
  if (opts.action) {
    const hd = el('div', 'sec-head');
    hd.append(el('h2', 'sec-title', title), opts.action);
    s.append(hd);
  } else s.append(el('h2', 'sec-title', title));
  const card = el('div', 'card');
  tasks.forEach(t => card.append(taskRow(t, opts.row)));
  s.append(card);
  return s;
}

const SUGG_GLYPH = { season: ['❀', '時期'], history: ['↺', '過去'] };
function suggCard(items) {
  const card = el('div', 'card sugg');
  items.forEach(sg => {
    const row = el('div', 'sugg-row ' + sg.kind);
    const g = el('span', 'sugg-ic', SUGG_GLYPH[sg.kind][0]); g.setAttribute('role', 'img'); g.setAttribute('aria-label', SUGG_GLYPH[sg.kind][1]);
    const tt = el('span', 'sugg-title', sg.title);
    const add = el('button', 'sugg-btn add', '＋'); add.type = 'button'; add.setAttribute('aria-label', '追加: ' + sg.title);
    add.onclick = () => { const nt = newTask({ title: sg.title, listId: null, priority: 2, dueDate: today }); mutate(() => data.tasks.push(nt), '追加しました'); };
    const hide = el('button', 'sugg-btn hide', '✕'); hide.type = 'button'; hide.setAttribute('aria-label', '非表示: ' + sg.title);
    hide.onclick = () => {
      const until = sg.kind === 'season' ? SG.monthEnd(today) : R.addDays(today, 30);
      mutate(() => { data.hiddenSugg = { ...data.hiddenSugg, [sg.key]: until }; }, '非表示にしました');
    };
    row.append(g, tt, add, hide); card.append(row);
  });
  return card;
}

function renderTabs() {
  const nav = $('tabs'); nav.textContent = '';
  const ic = inboxCount();
  [{ id: 'all', name: 'すべて' }, { id: 'inbox', name: ic ? `受信箱 (${ic})` : '受信箱' }, ...data.lists].forEach(l => {
    const b = el('button', null, l.name); b.type = 'button'; b.setAttribute('role', 'tab');
    b.dataset.tab = l.id; b.setAttribute('aria-selected', String(l.id === tab));
    b.onclick = () => { tab = l.id; selected.clear(); lsSet('tasklist.tab', tab); render(); };
    nav.append(b);
  });
  const sel = nav.querySelector('[aria-selected="true"]');
  if (sel && sel.scrollIntoView) sel.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  updateTabFade();
}
function updateTabFade() {
  const nav = $('tabs'), max = nav.scrollWidth - nav.clientWidth;
  nav.classList.toggle('more-r', max > 2 && nav.scrollLeft < max - 2);
  nav.classList.toggle('more-l', max > 2 && nav.scrollLeft > 2);
}
$('tabs').addEventListener('scroll', updateTabFade, { passive: true });
window.addEventListener('resize', updateTabFade);

function render() {
  today = R.todayStr();
  if (!validTab(tab)) tab = 'all';
  renderTabs();
  document.querySelectorAll('#viewSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  document.documentElement.dataset.density = density;
  const dBtn = $('densityBtn'); if (dBtn) dBtn.setAttribute('aria-pressed', String(density === 'compact'));
  const list = $('list'); list.textContent = '';
  for (const id of [...selected]) if (!data.tasks.some(x => x.id === id && !R.isWaiting(x, today))) selected.delete(id);
  $('todayDate').textContent = R.formatDue(today);
  const mine = data.tasks.filter(t => !R.isWaiting(t, today) && (tab === 'all' || (tab === 'inbox' ? t.listId == null : t.listId === tab)));
  const allUndone = mine.filter(t => !t.done);
  const next = R.pickNext(allUndone, today, new Date().getHours(), 3, new Date());
  const nextIds = new Set(next.map(t => t.id));
  const undone = allUndone.filter(t => !nextIds.has(t.id));
  const dueNow = t => ['overdue', 'today'].includes(R.dueStatus(t.dueDate, today));
  const urgent = undone.filter(dueNow).sort((a, b) => {
    const ao = R.dueStatus(a.dueDate, today) === 'overdue', bo = R.dueStatus(b.dueDate, today) === 'overdue';
    return (bo - ao) || (a.priority - b.priority) || R.compareDue(a, b);
  });
  const rest = undone.filter(t => !dueNow(t));
  const byDue = (a, b) => (a.dueDate ? (b.dueDate ? R.compareDue(a, b) : -1) : (b.dueDate ? 1 : 0)) || a.createdAt.localeCompare(b.createdAt);
  const done = mine.filter(t => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));

  const sugg = tab === 'all' ? SG.suggestions({ tasks: data.tasks, seasonal: data.seasonal, hidden: data.hiddenSugg, today }) : [];
  if (next.length || sugg.length) {
    const ns = next.length ? section('次はこれ', next) : section('おすすめ', []);
    ns.classList.add('next');
    if (!next.length) ns.querySelector('.card').remove();
    if (sugg.length) ns.append(suggCard(sugg));
    list.append(ns);
  }
  if (!allUndone.length) list.append(el('p', 'empty', tab === 'inbox' ? '受信箱は空です。思いついたことは下の入力欄にそのまま入れておけます。' : 'タスクはありません。下の入力欄から追加できます。'));
  if (view === 'repeat') {
    const groups = [['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月'], ['yearly', '毎年'], [null, '繰り返しなし']];
    const byPri = (a, b) => (a.priority - b.priority) || byDue(a, b);
    groups.forEach(([type, label]) => {
      const ts = undone.filter(t => (t.repeat ? t.repeat.type : null) === type).sort(byPri);
      if (ts.length) list.append(section(`${label} (${ts.length})`, ts));
    });
  } else {
    if (urgent.length) {
      list.append(section(`今日 (${urgent.length})`, urgent));
    }
    [1, 2, 3].forEach(p => {
      const ts = rest.filter(t => t.priority === p).sort(byDue);
      if (ts.length) list.append(section(`優先度 ${PRI[p]} (${ts.length})`, ts));
    });
  }
  const ds = el('section');
  const h = el('button', 'sec-title toggle', `済 (${done.length})`);
  h.type = 'button'; h.setAttribute('aria-expanded', String(doneOpen));
  h.onclick = () => { doneOpen = !doneOpen; render(); };
  ds.append(h);
  if (doneOpen && done.length) { const c = el('div', 'card'); done.forEach(t => c.append(taskRow(t))); ds.append(c); }
  list.append(ds);
  updateBanner();
  updateHint();
  updateBulk();
}

// ---------- actions ----------
function toggleIn(t) {
  const n = nowIso();
  if (t.done) { if (!R.undoRepeatDone(t, data.tasks, R.todayStr())) { t.done = false; t.doneAt = null; t.updatedAt = n; } }
  else if (t.repeat) data.tasks.push(R.completeRepeat(t, R.todayStr(), n, uid()));
  else { t.done = true; t.doneAt = n; t.updatedAt = n; }
  delete t.carried; // only the blue mark goes; carriedFrom (the first deadline) is kept
}
function toggle(id) {
  const t = data.tasks.find(x => x.id === id); if (!t) return;
  mutate(() => toggleIn(t), t.done ? '未完了に戻しました' : '済にしました');
}

// ---------- bulk actions ----------
const bulkSheet = $('bulkSheet');
const selTasks = () => data.tasks.filter(t => selected.has(t.id));
function updateBulk() {
  const n = selected.size;
  $('bulkBar').hidden = !n; $('addBar').hidden = !!n;
  $('bulkCount').textContent = `${n}件選択`; $('bulkCount').setAttribute('aria-label', `${n}件選択`);
  const allDone = n > 0 && selTasks().every(t => t.done);
  $('bulkDone').textContent = allDone ? '未完了' : '完了';
}
function bulkApply(fn, msg) {
  const ids = new Set(selected); selected.clear();
  mutate(() => data.tasks.filter(t => ids.has(t.id)).forEach(fn), msg);
}
$('bulkClear').onclick = () => { selected.clear(); render(); };
$('bulkDone').onclick = () => {
  const ts = selTasks(), allDone = ts.every(t => t.done);
  bulkApply(t => { if (t.done === allDone) toggleIn(t); }, allDone ? '未完了に戻しました' : `${ts.filter(t => !t.done).length}件を済にしました`);
};
$('bulkDel').onclick = () => {
  const ids = new Set(selected), n = ids.size; selected.clear();
  mutate(() => { trashTasks(data.tasks.filter(t => ids.has(t.id))); data.tasks = data.tasks.filter(t => !ids.has(t.id)); }, `${n}件を削除しました`);
};
function openBulk(kind) {
  const box = $('bulkBody'); box.textContent = '';
  $('bulkTitle').textContent = kind === 'move' ? '移動先のリスト' : '期限を設定';
  const done = msg => () => { bulkSheet.close(); };
  if (kind === 'move') {
    const seg = el('div', 'seg');
    [[null, '受信箱'], ...data.lists.map(l => [l.id, l.name])].forEach(([id, nm]) => {
      const b = el('button', null, nm); b.type = 'button';
      b.onclick = () => { bulkSheet.close(); bulkApply(t => { t.listId = id; t.updatedAt = nowIso(); }, `「${nm}」へ移動しました`); };
      seg.append(b);
    });
    box.append(seg);
  } else {
    const chips = el('div', 'chips quick');
    [['today', '今日'], ['tomorrow', '明日'], ['none', 'なし']].forEach(([q, nm]) => {
      const b = el('button', null, nm); b.type = 'button';
      b.onclick = () => { const d = R.quickDue(q, R.todayStr()); bulkSheet.close(); bulkApply(t => { t.dueDate = d; if (!d) t.dueTime = null; delete t.carried; delete t.carriedFrom; delete t.carriedFromTime; t.updatedAt = nowIso(); }, '期限を変更しました'); };
      chips.append(b);
    });
    const inp = el('input'); inp.type = 'date'; inp.setAttribute('aria-label', '日付');
    inp.onchange = () => { if (!inp.value) return; const d = inp.value; bulkSheet.close(); bulkApply(t => { t.dueDate = d; if (!d) t.dueTime = null; delete t.carried; delete t.carriedFrom; delete t.carriedFromTime; t.updatedAt = nowIso(); }, '期限を変更しました'); };
    const f = el('div', 'field'); f.append(el('span', null, '日付を選ぶ'), inp);
    box.append(chips, f);
  }
  hideToast(); bulkSheet.showModal();
}
$('bulkMove').onclick = () => openBulk('move');
$('bulkDue').onclick = () => openBulk('due');
$('bulkClose').onclick = () => bulkSheet.close();
bulkSheet.addEventListener('click', e => { if (e.target === bulkSheet) bulkSheet.close(); });

function moveToList(id, listId) {
  const t = data.tasks.find(x => x.id === id); if (!t) return;
  const name = listName(listId);
  if (sortSheet.open) { document.body.append($('toast')); sortSheet.close(); }
  mutate(() => { t.listId = listId; t.updatedAt = nowIso(); }, `「${name}」へ移動しました`);
}

// "「題名」を受信箱に追加しました" / "…をリスト名に追加しました" (long titles are shortened)
function addedMsg(nt) {
  const t = nt.title.length > 20 ? nt.title.slice(0, 20) + '…' : nt.title;
  return `「${t}」を${nt.listId == null ? '受信箱' : listName(nt.listId)}に追加しました`;
}
$('addBar').onsubmit = e => {
  e.preventDefault();
  const title = $('addInput').value.trim();
  if (!title) return;
  const nt = newTask({ title });
  mutate(() => data.tasks.push(nt), addedMsg(nt));
  $('addInput').value = '';
  $('addInput').focus(); // keep the keyboard up for rapid entry
};
$('detailBtn').onclick = () => {
  const title = $('addInput').value.trim();
  openSheet(null, newTask({ title }));
};

$('densityBtn').onclick = () => { density = density === 'compact' ? 'normal' : 'compact'; lsSet('tasklist.density', density); render(); };
document.querySelectorAll('#viewSeg button').forEach(b => b.onclick = () => { view = b.dataset.view; lsSet('tasklist.view', view); render(); });

// ---------- voice input ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let voice = null; // { rec, btn, cancel }
function stopVoice() { if (voice) voice.cancel(); }
// opts: { onInterim(text), onFinal(text), onEnd() }. Tapping the same button again cancels.
function toggleVoice(btn, opts) {
  if (voice) { const same = voice.btn === btn; stopVoice(); if (same) return; }
  let rec;
  try { rec = new SR(); } catch (e) { showToast(VOICE_ERR, false); return; }
  rec.lang = 'ja-JP'; rec.interimResults = true; rec.continuous = false;
  let text = '', cancelled = false, failed = false;
  const me = { btn, cancel() { cancelled = true; try { rec.abort(); } catch (e) {} finish(); } };
  let ended = false;
  function finish() {
    if (ended) return; ended = true;
    if (voice === me) voice = null;
    btn.setAttribute('aria-pressed', 'false');
    if (!cancelled && !failed && text.trim()) opts.onFinal(text.trim());
    opts.onEnd();
  }
  rec.onresult = e => {
    let fin = '', interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) fin += r[0].transcript; else interim += r[0].transcript;
    }
    text += fin;
    opts.onInterim(text + interim);
  };
  rec.onerror = e => { if (e.error !== 'aborted' && !cancelled) { failed = true; showToast(VOICE_ERR, false); } };
  rec.onend = finish;
  voice = me;
  btn.setAttribute('aria-pressed', 'true');
  try { rec.start(); } catch (e) { failed = true; showToast(VOICE_ERR, false); finish(); }
}
const VOICE_ERR = '音声入力を使えませんでした（マイクの許可や通信を確認してください）';
if (SR) {
  $('micBtn').hidden = false; $('noteMic').hidden = false;
  const input = $('addInput'), ph = input.placeholder;
  $('micBtn').onclick = () => {
    const prev = input.value;
    input.placeholder = '話してください…';
    toggleVoice($('micBtn'), {
      onInterim: t => { input.value = t; },
      onFinal: title => { const nt = newTask({ title }); mutate(() => data.tasks.push(nt), addedMsg(nt)); },
      onEnd: () => { input.placeholder = ph; input.value = prev; },
    });
    if (!voice) input.placeholder = ph; // the tap cancelled a running session
  };
  $('noteMic').onclick = () => {
    const note = $('fNote'), base = note.value, sep = base && !base.endsWith('\n') ? '\n' : '';
    let got = false;
    toggleVoice($('noteMic'), {
      onInterim: t => { note.value = (base + sep + t).slice(0, 2000); growNote(); },
      onFinal: t => { got = true; note.value = (base + sep + t).slice(0, 2000); growNote(); },
      onEnd: () => { if (!got) { note.value = base; growNote(); } },
    });
  };
}

// ---------- menu ----------
const menu = $('menu');
function setMenu(open) { menu.hidden = !open; $('menuBtn').setAttribute('aria-expanded', String(open)); if (open) refreshMenuInfo(); }
// Days since the last export (null = never).
function exportAgo() { return data.lastExportAt ? Math.max(0, Math.floor((Date.now() - Date.parse(data.lastExportAt)) / DAY)) : null; }
function refreshMenuInfo() {
  const n = exportAgo();
  $('infoExport').textContent = '最終書き出し：' + (n == null ? 'なし' : n === 0 ? '今日' : n + '日前');
  $('infoPersist').textContent = 'データ保護：不明';
  try { navigator.storage.persisted().then(p => { $('infoPersist').textContent = 'データ保護：' + (p ? '許可' : '未許可'); }).catch(() => {}); } catch (e) {}
}
$('menuBtn').onclick = e => { e.stopPropagation(); setMenu(menu.hidden); };
document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); $('menuBtn').focus(); } });
menu.onclick = e => {
  const act = e.target.dataset && e.target.dataset.act; if (!act) return;
  setMenu(false);
  ({ export: doExport, import: () => $('importFile').click(), notify: askNotify, clearDone, lists: openListSheet, seasonal: openSeasonalSheet, trash: openTrashSheet })[act]();
};

function clearDone() {
  const n = data.tasks.filter(t => t.done).length;
  if (!n) { alert('済のタスクはありません'); return; }
  if (!confirm(`済のタスク ${n}件 をすべて削除しますか？`)) return;
  mutate(() => { data.tasks = data.tasks.filter(t => !t.done); }, '削除しました');
}

// ---------- export / import ----------
function doExport() {
  if (loadFailed) { showToast('保存データを読み込めていないため書き出せません（上の［退避データを書き出す］を使ってください）', false); return; }
  data.lastExportAt = nowIso(); save();
  try { navigator.storage.persist().catch(() => {}); } catch (e) {}
  download(JSON.stringify(data, null, 2), 'tasks');
  render();
}
function download(text, prefix) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function validTask(t) {
  return t && typeof t.id === 'string' && typeof t.title === 'string' && t.title &&
    [1, 2, 3].includes(t.priority) &&
    (t.dueDate === null || /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) && typeof t.done === 'boolean' &&
    (t.dueTime == null || /^\d{2}:\d{2}$/.test(t.dueTime));
}
$('importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!d || !Array.isArray(d.tasks) || !d.tasks.every(validTask)) throw new Error('bad');
    const m = L.migrate(d); // accepts v1 (業務/プライベート) and v2
    if (!m) throw new Error('bad');
    if (!confirm(`現在のデータを置き換えて ${m.tasks.length}件 を読み込みますか？`)) return;
    const n = nowIso();
    mutate(() => {
      loadFailed = false; // a good file replaces the unreadable data: saving resumes
      data.lists = m.lists; data.trash = L.pruneTrash(m.trash, Date.now());
      data.tasks = m.tasks.map(t => ({ repeat: null, doneAt: null, createdAt: n, updatedAt: n, ...t }));
      data.lastExportAt = m.lastExportAt;
      data.routines = m.routines; data.routinesSeeded = true;
      data.seasonal = m.seasonal; data.seasonalSeeded = true; data.hiddenSugg = m.hiddenSugg;
      applyCarry(); // an old export may hold overdue / waiting tasks: bring it up to today now
    });
  } catch (err) { alert('読み込めませんでした。ファイルの形式が正しくありません。'); }
};

// ---------- backup banner ----------
function updateBanner() {
  $('failBanner').hidden = !loadFailed;
  $('failMsg').textContent = '保存データを読み込めませんでした。' + (lsGet(BROKEN_KEY) === brokenRaw ? '元のデータは退避してあります。' : '元のデータの退避に失敗しました（書き出しは可能です）。') + 'この状態での変更は保存されません。';
  let show = data.tasks.length > 0 && !loadFailed;
  const ago = exportAgo();
  if (show && ago != null) show = ago >= 7;
  const dis = +lsGet('tasklist.bannerDismissed', 0);
  if (show && dis && Date.now() - dis < 3 * DAY) show = false;
  $('banner').hidden = !show;
  $('bannerMsg').textContent = 'バックアップを書き出しましょう（' + (ago == null ? 'まだ書き出していません' : `最終書き出し：${ago}日前`) + '）';
}
$('failExport').onclick = () => download(brokenRaw, 'tasks-broken');
$('failReset').onclick = () => {
  // If the copy in BROKEN_KEY did not make it, write the original out as a file before anything can replace it.
  const backedUp = lsGet(BROKEN_KEY) === brokenRaw;
  if (!backedUp) download(brokenRaw, 'tasks-broken');
  if (!confirm(backedUp ? '新しく始めますか？ 以降の変更は保存されます。元のデータは退避したままです。'
    : '元のデータの退避に失敗したので、ファイルに書き出しました。新しく始めますか？ 以降の変更は保存されます（ファイルは大切に保管してください）。')) return;
  loadFailed = false; undoStack = []; save(); render();
};
$('bannerExport').onclick = doExport;
$('bannerClose').onclick = () => { lsSet('tasklist.bannerDismissed', String(Date.now())); updateBanner(); };

// ---------- notifications ----------
async function askNotify() {
  if (!('Notification' in window)) { alert('このブラウザは通知に対応していません'); return; }
  const p = await Notification.requestPermission();
  if (p === 'granted') maybeNotify(); else alert('通知は許可されませんでした');
}
async function maybeNotify() {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (lsGet('tasklist.notifiedOn') === today) return;
    const items = data.tasks.filter(t => !t.done && ['overdue', 'today'].includes(R.dueStatus(t.dueDate, today)));
    if (!items.length) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    lsSet('tasklist.notifiedOn', today);
    await reg.showNotification(`今日のタスク ${items.length}件`, {
      body: items.slice(0, 3).map(t => t.title).join('\n'), icon: 'icons/icon-192.png', tag: 'tasklist-daily'
    });
  } catch (e) {}
}

// ---------- edit sheet ----------
const sheet = $('sheet');
let draft = null, editingId = null;

function segment(container, options, getVal, setVal) {
  container.textContent = '';
  options.forEach(([v, label]) => {
    const b = el('button', null, label); b.type = 'button';
    b.setAttribute('aria-pressed', String(getVal() === v));
    b.onclick = () => { setVal(v); segment(container, options, getVal, setVal); };
    container.append(b);
  });
}
function selectOf(opts, val, onchange, label) {
  const s = el('select'); s.setAttribute('aria-label', label);
  opts.forEach(([v, l]) => { const o = el('option', null, l); o.value = v; s.append(o); });
  s.value = String(val); s.onchange = () => onchange(s.value);
  return s;
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function renderRepeatOpts() {
  const box = $('repeatOpts'); box.textContent = '';
  const r = draft.repeat; if (!r) return;
  if (r.type === 'weekly') {
    const setDays = ws => { r.weekdays = ws; renderRepeatOpts(); redrawRepeatSeg(); prefillDue(); };
    const chips = el('div', 'chips wd');
    ['日', '月', '火', '水', '木', '金', '土'].forEach((l, i) => {
      const b = el('button', null, l); b.type = 'button';
      b.setAttribute('aria-pressed', String(r.weekdays.includes(i)));
      b.onclick = () => setDays(r.weekdays.includes(i) ? r.weekdays.filter(x => x !== i) : [...r.weekdays, i].sort());
      chips.append(b);
    });
    const presets = el('div', 'chips presets');
    [['平日', [1, 2, 3, 4, 5]], ['土日', [0, 6]]].forEach(([l, ws]) => {
      const b = el('button', null, l); b.type = 'button';
      b.setAttribute('aria-pressed', String(r.weekdays.length === ws.length && ws.every(x => r.weekdays.includes(x))));
      b.onclick = () => setDays([...ws]);
      presets.append(b);
    });
    if (R.isWeekend(r) && !weeklyCustom) {
      const wk = el('div', 'seg wkend');
      const WK = [['金', [5]], ['土', [6]], ['日', [0]], ['土日', [0, 6]]];
      const same = ws => r.weekdays.length === ws.length && ws.every(x => r.weekdays.includes(x));
      segment(wk, WK.map(([l]) => [l, l]), () => (WK.find(([, ws]) => same(ws)) || [])[0], l => setDays([...WK.find(([x]) => x === l)[1]]));
      box.append(wk);
    } else box.append(chips, presets);
  } else if (r.type === 'monthly') {
    const days = R.monthlyDays(r); r.days = days; delete r.day;
    if (R.isMonthEnd(r)) return;
    const grid = el('div', 'daygrid');
    const toggleDay = v => {
      r.days = R.monthlyDays({ days: days_().includes(v) ? days_().filter(x => x !== v) : [...days_(), v] });
      renderRepeatOpts(); redrawRepeatSeg(); prefillDue();
    };
    const days_ = () => r.days;
    range(1, 31).concat(['last']).forEach(d => {
      const b = el('button', d === 'last' ? 'last' : null, d === 'last' ? '月末' : String(d)); b.type = 'button';
      b.setAttribute('aria-pressed', String(r.days.includes(d)));
      b.onclick = () => toggleDay(d);
      grid.append(b);
    });
    box.append(grid);
  } else if (r.type === 'yearly') {
    box.append(selectOf(range(1, 12).map(m => [m, m + '月']), r.month, v => { r.month = +v; prefillDue(); }, '月'));
    box.append(selectOf(range(1, 31).map(d => [d, d + '日']), r.day, v => { r.day = +v; prefillDue(); }, '日'));
  }
}
let dueAuto = false; // due value was prefilled (not typed by user)
function prefillDue() {
  const r = draft.repeat;
  if (!r || (r.type === 'weekly' && !r.weekdays.length) || (r.type === 'monthly' && !R.monthlyDays(r).length)) return;
  if (!draft.dueDate || dueAuto) {
    draft.dueDate = R.firstOnOrAfter(r, R.todayStr()); dueAuto = true;
    $('fDue').value = draft.dueDate; syncTime();
  }
}
let weeklyCustom = false;
function setRepeatType(type) {
  weeklyCustom = type === 'weekly';
  const now = R.todayStr(), p = R.parseDate(now);
  if (type === 'none') draft.repeat = null;
  else if (type === 'daily') draft.repeat = { type };
  else if (type === 'weekly') {
    const keep = draft.repeat && draft.repeat.type === 'weekly' && !R.isWeekdays(draft.repeat);
    if (!keep) draft.repeat = { type, weekdays: [R.weekdayOf(now)] };
  } else if (type === 'weekend') {
    if (!R.isWeekend(draft.repeat)) draft.repeat = { type: 'weekly', weekdays: [5] };
  } else if (type === 'monthend') draft.repeat = { type: 'monthly', days: ['last'] };
  else if (type === 'weekdays') draft.repeat = { type: 'weekly', weekdays: [1, 2, 3, 4, 5] };
  else if (type === 'monthly') {
    if (!(draft.repeat && draft.repeat.type === 'monthly') || R.isMonthEnd(draft.repeat)) draft.repeat = { type, days: [p.d] };
  }
  else draft.repeat = { type, month: p.m, day: p.d };
  renderRepeatOpts(); prefillDue();
}
const REPEAT_OPTS = [['none', 'なし'], ['daily', '毎日'], ['weekdays', '平日'], ['weekend', '週末'], ['weekly', '毎週'], ['monthend', '月末'], ['monthly', '毎月'], ['yearly', '毎年']];
const repeatKind = () => { const r = draft.repeat; return !r ? 'none' : r.type === 'weekly' ? (weeklyCustom ? 'weekly' : R.isWeekdays(r) ? 'weekdays' : R.isWeekend(r) ? 'weekend' : 'weekly') : R.isMonthEnd(r) ? 'monthend' : r.type; };
const redrawRepeatSeg = () => segment($('fRepeat'), REPEAT_OPTS, repeatKind, setRepeatType);
function drawSheet() {
  segment($('fList'), [[null, '受信箱'], ...data.lists.map(l => [l.id, l.name])], () => draft.listId == null ? null : draft.listId, v => draft.listId = v);
  segment($('fPriority'), [[1, '高'], [2, '中'], [3, '低']], () => draft.priority, v => draft.priority = v);
  redrawRepeatSeg();
  renderRepeatOpts();
}
function openSheet(task, fresh) {
  weeklyCustom = false;
  editingId = task ? task.id : null;
  draft = JSON.parse(JSON.stringify(task || fresh));
  dueAuto = false;
  $('sheetTitle').textContent = task ? 'タスクの編集' : 'タスクの詳細';
  $('fTitle').value = draft.title; $('fDue').value = draft.dueDate || ''; $('fTime').value = draft.dueDate && draft.dueTime ? draft.dueTime : ''; syncTime();
  $('fNote').value = draft.note || ''; growNote();
  $('editActions').hidden = !task;
  $('delTop').hidden = !task;
  if (task) { $('doneBtn').textContent = task.done ? '未完了に戻す' : '完了にする'; $('doneBtn').classList.toggle('ok', !task.done); }
  drawSheet();
  hideToast();
  sheet.showModal();
  if (!task) $('fTitle').focus();
}
function growNote() { const n = $('fNote'); n.style.height = 'auto'; n.style.height = Math.min(n.scrollHeight + 2, 200) + 'px'; }
$('fNote').oninput = growNote;
$('fQuick').onclick = e => {
  const q = e.target.dataset && e.target.dataset.q; if (!q) return;
  draft.dueDate = R.quickDue(q, R.todayStr()); dueAuto = false;
  $('fDue').value = draft.dueDate || '';
  if (!draft.dueDate) $('fTime').value = ''; // keep the time otherwise
  syncTime();
};
sheet.addEventListener('close', stopVoice);
const syncTime = () => { $('fTime').disabled = !$('fDue').value; };
$('fDue').onchange = () => { draft.dueDate = $('fDue').value || null; if (!draft.dueDate) $('fTime').value = ''; dueAuto = false; syncTime(); };
$('fDueClear').onclick = () => { draft.dueDate = null; $('fDue').value = ''; $('fTime').value = ''; dueAuto = false; syncTime(); };
$('sheetCancel').onclick = () => sheet.close();
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
// Reads the sheet into draft; false (with a hint) when it cannot be saved yet.
function readSheet() {
  const title = $('fTitle').value.trim();
  if (!title) { $('fTitle').focus(); return false; }
  if (draft.repeat && draft.repeat.type === 'weekly' && !draft.repeat.weekdays.length) { alert('曜日を選んでください'); return false; }
  if (draft.repeat && draft.repeat.type === 'monthly' && !R.monthlyDays(draft.repeat).length) { alert('日を選んでください'); return false; }
  draft.title = title; draft.dueDate = $('fDue').value || null; draft.dueTime = draft.dueDate ? ($('fTime').value || null) : null; draft.note = $('fNote').value.trim().slice(0, 2000);
  return true;
}
function applyDraft(t, n) {
  if (t.dueDate !== draft.dueDate || (t.dueTime || null) !== draft.dueTime) { delete t.carried; delete t.carriedFrom; delete t.carriedFromTime; }
  Object.assign(t, { title: draft.title, note: draft.note, listId: draft.listId, priority: draft.priority, dueDate: draft.dueDate, dueTime: draft.dueTime, repeat: draft.repeat, updatedAt: n });
}
$('sheetForm').onsubmit = e => {
  e.preventDefault();
  if (!readSheet()) return;
  mutate(() => {
    const n = nowIso();
    if (editingId) {
      const t = data.tasks.find(x => x.id === editingId);
      if (t) applyDraft(t, n);
    } else data.tasks.push({ ...draft, updatedAt: n });
  });
  if (!editingId) $('addInput').value = '';
  sheet.close();
};
$('gcalBtn').onclick = () => {
  const t = { ...draft, title: $('fTitle').value.trim() || draft.title, dueDate: $('fDue').value || null, dueTime: $('fDue').value ? ($('fTime').value || null) : null, note: $('fNote').value.trim() };
  window.open(R.googleCalendarUrl(t), '_blank', 'noopener');
};
// Saves what was edited in the sheet, then completes (or reopens) it: one step for 元に戻す, same as the swipe.
$('doneBtn').onclick = () => {
  if (!readSheet()) return;
  const t = data.tasks.find(x => x.id === editingId); sheet.close(); if (!t) return;
  const wasDone = t.done;
  mutate(() => { applyDraft(t, nowIso()); toggleIn(t); }, wasDone ? '未完了に戻しました' : '済にしました');
};
$('delTop').onclick = () => {
  sheet.close();
  deleteTask(editingId);
};

// ---------- sort sheet (振り分け) ----------
const sortSheet = $('sortSheet');
let sortId = null;
function drawSortSheet() {
  const t = data.tasks.find(x => x.id === sortId);
  if (!t) { if (sortSheet.open) sortSheet.close(); return; }
  $('sortTitle').textContent = t.title;
  const box = $('sortLists'); box.textContent = '';
  data.lists.forEach(l => {
    const b = el('button', null, l.name); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
    b.onclick = () => moveToList(t.id, l.id);
    box.append(b);
  });
  $('sortDue').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(!!t.dueDate && t.dueDate === R.quickDue(b.dataset.q, today))));
}
function openSortSheet(id) {
  sortId = id; hideToast(); drawSortSheet();
  sortSheet.append($('toast')); sortSheet.showModal();
}
$('sortDue').onclick = e => {
  const q = e.target.dataset && e.target.dataset.q; if (!q) return;
  const t = data.tasks.find(x => x.id === sortId); if (!t) return;
  mutate(() => { t.dueDate = R.quickDue(q, R.todayStr()); if (!t.dueDate) t.dueTime = null; delete t.carried; delete t.carriedFrom; delete t.carriedFromTime; t.updatedAt = nowIso(); }, `期限を ${R.formatDue(R.quickDue(q, R.todayStr()))} にしました`);
  drawSortSheet();
};
$('sortClose').onclick = () => sortSheet.close();
sortSheet.addEventListener('close', () => { document.body.append($('toast')); });
sortSheet.addEventListener('click', e => { if (e.target === sortSheet) sortSheet.close(); });

// ---------- auto carry-over of overdue one-off tasks ----------
// lastCarryDay (not `today`, which every render() rewrites) records the day the carry-over last ran.
let lastCarryDay = null;
function applyCarry() {
  const td = R.todayStr(); lastCarryDay = td; today = td;
  if (!R.carryOver(data.tasks, td, true) && !R.rollRepeats(data.tasks, td, true) && !R.wakeWaiting(data.tasks, td, true)) return false;
  R.wakeWaiting(data.tasks, td); R.rollRepeats(data.tasks, td); R.carryOver(data.tasks, td);
  return true;
}
function carryNow() {
  if (lsGet(KEY) !== lastRaw) reloadFromStorage(); // a missed storage event: catch up before carrying over
  const ch = applyCarry(); if (ch) save(); return ch;
}
// ---------- lifecycle ----------
document.addEventListener('visibilitychange', () => { if (!document.hidden) { carryNow(); render(); maybeNotify(); refreshRemain(); } });
setInterval(() => { if (R.todayStr() !== lastCarryDay) { carryNow(); render(); } else refreshRemain(); }, 60000);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  // When an updated worker takes over, reload once so the new files are used right away.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    if (sheet.open) return; // do not discard an edit in progress; next launch picks it up
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
carryNow();
render();
maybeNotify();

// ---------- list management ----------
const listSheet = $('listSheet');
function drawListSheet() {
  const box = $('listRows'); box.textContent = '';
  $('listCount').textContent = String(data.lists.length);
  $('listMinus').disabled = data.lists.length <= 1;
  $('listPlus').disabled = data.lists.length >= L.MAX_LISTS;
  data.lists.forEach(l => {
    const row = el('div', 'list-row');
    const inp = el('input'); inp.type = 'text'; inp.value = l.name; inp.maxLength = L.MAX_LIST_NAME;
    inp.setAttribute('aria-label', 'リスト名');
    inp.onchange = () => {
      const name = L.cleanListName(inp.value);
      if (!name) { inp.value = l.name; return; }
      l.name = name; inp.value = name; save(); render();
    };
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
    const del = el('button', 'btn danger', '削除'); del.type = 'button';
    del.setAttribute('aria-label', l.name + ' を削除');
    del.disabled = data.lists.length <= 1;
    del.onclick = () => deleteList(l.id);
    row.append(inp, del); box.append(row);
  });
}
function deleteList(id, msg) {
  if (data.lists.length <= 1) return;
  const n = data.tasks.filter(t => t.listId === id).length;
  if (n && !confirm(msg ? msg(n) : `このリストのタスク ${n}件 も一緒に削除されます。よろしいですか？`)) return;
  mutate(() => {
    data.lists = data.lists.filter(l => l.id !== id);
    trashTasks(data.tasks.filter(t => t.listId === id));
    data.tasks = data.tasks.filter(t => t.listId !== id);
    if (tab === id) { tab = 'all'; lsSet('tasklist.tab', tab); }
  }, 'リストを削除しました');
  drawListSheet();
}
// A modal dialog makes the rest of the page inert, so the toast lives inside it while it is open.
function openListSheet() { hideToast(); drawListSheet(); listSheet.append($('toast')); listSheet.showModal(); }
listSheet.addEventListener('close', () => { hideToast(); document.body.append($('toast')); });
$('listPlus').onclick = () => {
  if (data.lists.length >= L.MAX_LISTS) return;
  data.lists.push({ id: uid(), name: L.nextListName(data.lists) });
  save(); render(); drawListSheet();
  const inputs = $('listRows').querySelectorAll('input'); const last = inputs[inputs.length - 1];
  last.scrollIntoView({ block: 'nearest' });
};
$('listMinus').onclick = () => {
  if (data.lists.length <= 1) return;
  const last = data.lists[data.lists.length - 1];
  deleteList(last.id, n => `最後のリスト「${last.name}」とタスク ${n} 件を削除しますか？`);
};
$('listClose').onclick = () => listSheet.close();
listSheet.addEventListener('click', e => { if (e.target === listSheet) listSheet.close(); });

// ---------- routines (ルーティン) ----------
const routineSheet = $('routineSheet');
let rDraft = null; // { id|null, name, listId, steps: [string] }
let rFocus = -1;
function closeRoutineSheet() { document.body.append($('toast')); routineSheet.close(); }
function showRoutineView(edit) { $('routineList').hidden = edit; $('routineEdit').hidden = !edit; routineSheet.scrollTop = 0; }
function drawRoutineSheet() {
  const box = $('routineCards'); box.textContent = '';
  if (!data.routines.length) box.append(el('p', 'empty', 'ルーティンはまだありません。'));
  data.routines.forEach(r => {
    const card = el('div', 'routine-card');
    card.append(el('div', 'rname', r.name));
    card.append(el('div', 'rmeta', `${listName(RT.routineListId(r, data.lists))} ・ ${r.steps.length}手順`));
    const acts = el('div', 'actions');
    const add = el('button', 'btn primary', '今日のタスクに追加'); add.type = 'button';
    add.onclick = () => runRoutine(r.id);
    const ed = el('button', 'btn', '編集'); ed.type = 'button';
    ed.setAttribute('aria-label', r.name + ' を編集'); ed.onclick = () => editRoutine(r);
    acts.append(add, ed); card.append(acts); box.append(card);
  });
}
function runRoutine(id) {
  const r = data.routines.find(x => x.id === id); if (!r) return;
  const mk = over => newTask(over);
  const created = RT.expandRoutine(r, data.lists, data.tasks, R.todayStr(), mk);
  closeRoutineSheet();
  if (!created.length) { showToast(`「${r.name}」は追加済みです（0件追加）`, false); return; }
  mutate(() => { data.tasks.push(...created); }, `「${r.name}」を${created.length}件追加しました`);
}
function editRoutine(r) {
  rDraft = r ? { id: r.id, name: r.name, listId: RT.routineListId(r, data.lists), steps: [...r.steps] }
             : { id: null, name: '', listId: data.lists[0].id, steps: [''] };
  $('routineEditTitle').textContent = r ? 'ルーティンの編集' : 'ルーティンを作る';
  $('rName').value = rDraft.name;
  $('rDelWrap').hidden = !r;
  segment($('rList'), data.lists.map(l => [l.id, l.name]), () => rDraft.listId, v => rDraft.listId = v);
  rFocus = r ? -1 : 0;
  drawSteps(); showRoutineView(true);
  if (!r) $('rName').focus();
}
function drawSteps() {
  const box = $('rSteps'); box.textContent = '';
  const st = rDraft.steps;
  st.forEach((txt, i) => {
    const row = el('div', 'step-row');
    const inp = el('input'); inp.type = 'text'; inp.value = txt; inp.maxLength = RT.MAX_STEP_LEN;
    inp.setAttribute('aria-label', `手順 ${i + 1}`); inp.placeholder = `手順 ${i + 1}`;
    inp.enterKeyHint = 'next';
    inp.oninput = () => { st[i] = inp.value; };
    inp.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); st.splice(i + 1, 0, ''); rFocus = i + 1; drawSteps(); }
    };
    const mv = (label, aria, to) => {
      const b = el('button', 'btn', label); b.type = 'button'; b.setAttribute('aria-label', `手順 ${i + 1} を${aria}`);
      b.disabled = to < 0 || to >= st.length;
      b.onclick = () => { [st[i], st[to]] = [st[to], st[i]]; rFocus = -1; drawSteps(); };
      return b;
    };
    const del = el('button', 'btn danger del', '削除'); del.type = 'button'; del.setAttribute('aria-label', `手順 ${i + 1} を削除`);
    del.onclick = () => { st.splice(i, 1); rFocus = -1; drawSteps(); };
    row.append(inp, mv('↑', '上へ', i - 1), mv('↓', '下へ', i + 1), del);
    box.append(row);
  });
  if (rFocus >= 0) { const inp = box.querySelectorAll('input')[rFocus]; if (inp) { inp.focus(); inp.scrollIntoView({ block: 'nearest' }); } }
  rFocus = -1;
}
$('rAddStep').onclick = () => { rDraft.steps.push(''); rFocus = rDraft.steps.length - 1; drawSteps(); };
$('routineBtn').onclick = () => { hideToast(); drawRoutineSheet(); showRoutineView(false); routineSheet.append($('toast')); routineSheet.showModal(); };
$('routineNew').onclick = () => editRoutine(null);
$('routineClose').onclick = closeRoutineSheet;
$('rCancel').onclick = () => { showRoutineView(false); };
routineSheet.addEventListener('close', () => { document.body.append($('toast')); });
routineSheet.addEventListener('click', e => { if (e.target === routineSheet) closeRoutineSheet(); });
$('routineEdit').onsubmit = e => {
  e.preventDefault();
  const r = RT.normaliseRoutine({ id: rDraft.id || uid(), name: $('rName').value, listId: rDraft.listId, steps: rDraft.steps }, data.lists);
  mutate(() => {
    const i = data.routines.findIndex(x => x.id === r.id);
    if (i >= 0) data.routines[i] = r; else data.routines.push(r);
  });
  drawRoutineSheet(); showRoutineView(false);
};
$('rDelete').onclick = () => {
  const id = rDraft.id;
  mutate(() => { data.routines = data.routines.filter(x => x.id !== id); }, 'ルーティンを削除しました');
  drawRoutineSheet(); showRoutineView(false);
};

// ---------- seasonal items (時期のおすすめ) ----------
const seasonalSheet = $('seasonalSheet');
let sMonths = new Set();
const monthText = ms => [...ms].sort((a, b) => a - b).join('・') + '月';
function drawSeasonalSheet() {
  const box = $('seasonalRows'); box.textContent = '';
  if (!data.seasonal.length) box.append(el('p', 'empty', 'まだありません'));
  data.seasonal.forEach(s => {
    const row = el('div', 'list-row seasonal-row');
    const tx = el('div', 'stxt'); tx.append(el('div', 'stitle', s.title), el('div', 'smeta', monthText(s.months)));
    const del = el('button', 'btn danger', '削除'); del.type = 'button'; del.setAttribute('aria-label', s.title + ' を削除');
    del.onclick = () => { mutate(() => { data.seasonal = data.seasonal.filter(x => x.id !== s.id); }, '削除しました'); drawSeasonalSheet(); };
    row.append(tx, del); box.append(row);
  });
  const g = $('sMonths'); g.textContent = '';
  for (let m = 1; m <= 12; m++) {
    const b = el('button', null, String(m)); b.type = 'button'; b.setAttribute('aria-pressed', String(sMonths.has(m))); b.setAttribute('aria-label', m + '月');
    b.onclick = () => { if (sMonths.has(m)) sMonths.delete(m); else sMonths.add(m); b.setAttribute('aria-pressed', String(sMonths.has(m))); };
    g.append(b);
  }
}
function openSeasonalSheet() { hideToast(); sMonths = new Set(); $('sTitle').value = ''; drawSeasonalSheet(); seasonalSheet.append($('toast')); seasonalSheet.showModal(); }
seasonalSheet.addEventListener('close', () => { hideToast(); document.body.append($('toast')); });
$('seasonalClose').onclick = () => seasonalSheet.close();
seasonalSheet.addEventListener('click', e => { if (e.target === seasonalSheet) seasonalSheet.close(); });
$('seasonalForm').onsubmit = e => {
  e.preventDefault();
  const item = L.normaliseSeasonal([{ id: uid(), title: $('sTitle').value, months: [...sMonths] }])[0];
  if (!item) { showToast('名前と月を選んでください', false); return; }
  mutate(() => { data.seasonal = [...data.seasonal, item]; }, '追加しました');
  sMonths = new Set(); $('sTitle').value = ''; drawSeasonalSheet();
};

// ---------- recently deleted (最近削除) ----------
const trashSheet = $('trashSheet');
const dateText = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
function drawTrashSheet() {
  const box = $('trashRows'); box.textContent = '';
  const items = [...data.trash].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  if (!items.length) box.append(el('p', 'empty', '最近削除したタスクはありません（14日間保存）'));
  items.forEach(x => {
    const row = el('div', 'list-row seasonal-row');
    const tx = el('div', 'stxt'); tx.append(el('div', 'stitle', x.task.title), el('div', 'smeta', dateText(x.deletedAt) + ' に削除'));
    const b = el('button', 'btn', '戻す'); b.type = 'button'; b.setAttribute('aria-label', x.task.title + ' を戻す');
    b.onclick = () => restoreTask(x.task.id);
    row.append(tx, b); box.append(row);
  });
}
function restoreTask(id) {
  const x = data.trash.find(y => y.task.id === id); if (!x) return;
  mutate(() => {
    data.trash = data.trash.filter(y => y !== x);
    if (data.tasks.some(t => t.id === id)) return;
    const t = { ...x.task, updatedAt: nowIso() };
    if (t.listId != null && !data.lists.some(l => l.id === t.listId)) t.listId = null; // its list is gone -> 受信箱
    data.tasks.push(t);
  }, '戻しました');
  drawTrashSheet();
}
function openTrashSheet() { hideToast(); drawTrashSheet(); trashSheet.append($('toast')); trashSheet.showModal(); }
trashSheet.addEventListener('close', () => { hideToast(); document.body.append($('toast')); });
$('trashClose').onclick = () => trashSheet.close();
trashSheet.addEventListener('click', e => { if (e.target === trashSheet) trashSheet.close(); });
