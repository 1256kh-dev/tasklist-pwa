import * as R from './recur.js';
import * as L from './lists.js';
import * as RT from './routines.js';

const KEY = 'tasklist.v1';
const $ = id => document.getElementById(id);
const PRI = { 1: '高', 2: '中', 3: '低' };
const DAY = 86400000;

// ---------- storage ----------
let data = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    const d = L.migrate(raw);
    if (d) return d; // v1 data is upgraded in memory; written back on the next save
  } catch (e) {}
  return L.emptyData();
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { alert('保存できませんでした（容量不足の可能性）'); } }
const lsGet = (k, def = null) => { try { return localStorage.getItem(k) ?? def; } catch (e) { return def; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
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
const inboxCount = () => data.tasks.filter(t => t.listId == null && !t.done).length;

function newTask(over) {
  const n = nowIso();
  return { id: uid(), title: '', note: '', listId: targetListId(), priority: 2, dueDate: null, repeat: null, done: false, doneAt: null, createdAt: n, updatedAt: n, ...over };
}

// ---------- undo / toast ----------
let snapshot = null, toastTimer = null;
function mutate(fn, msg) {
  snapshot = JSON.stringify({ lists: data.lists, tasks: data.tasks, routines: data.routines });
  fn();
  save(); render();
  if (msg) showToast(msg);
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
  if (snapshot) {
    const s = JSON.parse(snapshot); data.lists = s.lists; data.tasks = s.tasks; data.routines = s.routines || []; snapshot = null;
    if (!validTab(tab)) tab = 'all';
    save(); render(); if (listSheet.open) drawListSheet(); if (routineSheet.open) drawRoutineSheet(); if (sortSheet.open) drawSortSheet();
  }
  hideToast();
};

// ---------- render ----------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function taskRow(t, opts = {}) {
  const row = el('div', 'task' + (t.done ? ' done' : ''));
  // The whole left column is the <label>, so tapping anywhere in it toggles the checkbox.
  const chkWrap = el('label', 'check');
  const chk = el('input'); chk.type = 'checkbox'; chk.checked = t.done;
  chk.setAttribute('aria-label', (t.done ? '未完了に戻す: ' : '完了にする: ') + t.title);
  chk.onchange = () => toggle(t.id);
  chkWrap.append(chk);
  const body = el('div', 'body');
  body.setAttribute('role', 'button'); body.tabIndex = 0;
  body.append(el('div', 'title', t.title));
  const meta = el('div', 'meta');
  const st = t.dueDate ? R.dueStatus(t.dueDate, today) : 'none';
  if (t.dueDate) {
    const p = t.dueDate.split('-');
    meta.append(el('span', st, st === 'today' ? '今日' : `${+p[1]}/${+p[2]}`));
  }
  if (t.repeat) { const rp = el('span', 'rep', '↻'); rp.setAttribute('aria-label', R.repeatLabel(t.repeat)); meta.append(rp); }
  if (tab === 'all') { const nm = t.listId == null ? '受信箱' : listName(t.listId); if (nm) { const tg = el('span', 'tag' + (t.listId == null ? ' inbox' : ''), nm); tg.title = nm; meta.append(tg); } }
  row.dataset.p = t.priority;
  body.setAttribute('aria-label', [t.title, '優先度 ' + PRI[t.priority],
    t.dueDate ? (st === 'overdue' ? '期限切れ ' : st === 'today' ? '今日 ' : '期限 ') + R.formatDue(t.dueDate, today) : '',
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
  if (inboxRow) {
    const sb = el('button', 'rowact sortbtn', '振分'); sb.type = 'button';
    sb.setAttribute('aria-label', '振り分け: ' + t.title);
    sb.onclick = e => { e.stopPropagation(); openSortSheet(t.id); };
    row.append(sb);
  }
  if (opts.postpone && !t.done && !(inboxRow && density === 'compact')) {
    const pb = el('button', 'rowact pp', '→'); pb.type = 'button';
    pb.setAttribute('aria-label', '明日へ: ' + t.title);
    pb.onclick = e => { e.stopPropagation(); postponeTasks([t], '明日に回しました'); };
    row.append(pb);
  }
  return row;
}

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

function renderTabs() {
  const nav = $('tabs'); nav.textContent = '';
  const ic = inboxCount();
  [{ id: 'all', name: 'すべて' }, { id: 'inbox', name: ic ? `受信箱 (${ic})` : '受信箱' }, ...data.lists].forEach(l => {
    const b = el('button', null, l.name); b.type = 'button'; b.setAttribute('role', 'tab');
    b.dataset.tab = l.id; b.setAttribute('aria-selected', String(l.id === tab));
    b.onclick = () => { tab = l.id; lsSet('tasklist.tab', tab); render(); };
    nav.append(b);
  });
  const sel = nav.querySelector('[aria-selected="true"]');
  if (sel && sel.scrollIntoView) sel.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function render() {
  today = R.todayStr();
  if (!validTab(tab)) tab = 'all';
  renderTabs();
  document.querySelectorAll('#viewSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  document.documentElement.dataset.density = density;
  const dBtn = $('densityBtn'); if (dBtn) dBtn.setAttribute('aria-pressed', String(density === 'compact'));
  const list = $('list'); list.textContent = '';
  const mine = data.tasks.filter(t => tab === 'all' || (tab === 'inbox' ? t.listId == null : t.listId === tab));
  const undone = mine.filter(t => !t.done);
  const dueNow = t => ['overdue', 'today'].includes(R.dueStatus(t.dueDate, today));
  const urgent = undone.filter(dueNow).sort((a, b) => {
    const ao = R.dueStatus(a.dueDate, today) === 'overdue', bo = R.dueStatus(b.dueDate, today) === 'overdue';
    return (bo - ao) || (a.priority - b.priority) || R.compareDates(a.dueDate, b.dueDate);
  });
  const rest = undone.filter(t => !dueNow(t));
  const byDue = (a, b) => (a.dueDate ? (b.dueDate ? R.compareDates(a.dueDate, b.dueDate) : -1) : (b.dueDate ? 1 : 0)) || a.createdAt.localeCompare(b.createdAt);
  const done = mine.filter(t => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));

  if (!undone.length) list.append(el('p', 'empty', tab === 'inbox' ? '受信箱は空です。思いついたことは下の入力欄にそのまま入れておけます。' : 'タスクはありません。下の入力欄から追加できます。'));
  if (view === 'repeat') {
    const groups = [['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月'], ['yearly', '毎年'], [null, '繰り返しなし']];
    const byPri = (a, b) => (a.priority - b.priority) || byDue(a, b);
    groups.forEach(([type, label]) => {
      const ts = undone.filter(t => (t.repeat ? t.repeat.type : null) === type).sort(byPri);
      if (ts.length) list.append(section(`${label} (${ts.length})`, ts));
    });
  } else {
    if (urgent.length) {
      const all = el('button', 'btn small sec-act', `すべて明日へ (${urgent.length})`); all.type = 'button';
      all.onclick = () => {
        const n = urgent.length;
        if (n >= 5 && !confirm(`${n}件をすべて明日に回しますか？`)) return;
        postponeTasks(urgent, `${n}件を明日に回しました`);
      };
      list.append(section(`今日・期限切れ (${urgent.length})`, urgent, { action: all, row: { postpone: true } }));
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
  updateOvBanner();
}

// ---------- actions ----------
function toggle(id) {
  const t = data.tasks.find(x => x.id === id); if (!t) return;
  if (t.done) {
    mutate(() => { t.done = false; t.doneAt = null; t.updatedAt = nowIso(); });
  } else if (t.repeat) {
    mutate(() => {
      const n = nowIso();
      data.tasks.push({ ...t, id: uid(), repeat: null, done: true, doneAt: n, updatedAt: n });
      t.dueDate = R.nextDue(t.repeat, t.dueDate, R.todayStr());
      t.updatedAt = n;
    }, '済にしました');
  } else {
    mutate(() => { t.done = true; t.doneAt = nowIso(); t.updatedAt = t.doneAt; }, '済にしました');
  }
}

// 持ち越し: only dueDate moves; the repeat rule and everything else stay as they are.
function postponeTasks(ts, msg) {
  if (!ts.length) return;
  const ids = new Set(ts.map(t => t.id)), now = R.todayStr();
  mutate(() => data.tasks.forEach(t => { if (ids.has(t.id)) { t.dueDate = R.postpone(t, now); t.updatedAt = nowIso(); } }), msg);
}
function moveToList(id, listId) {
  const t = data.tasks.find(x => x.id === id); if (!t) return;
  const name = listName(listId);
  if (sortSheet.open) { document.body.append($('toast')); sortSheet.close(); }
  mutate(() => { t.listId = listId; t.updatedAt = nowIso(); }, `「${name}」へ移動しました`);
}

$('addBar').onsubmit = e => {
  e.preventDefault();
  const title = $('addInput').value.trim();
  if (!title) return;
  mutate(() => data.tasks.push(newTask({ title })));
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
      onFinal: title => { const nt = newTask({ title }); mutate(() => data.tasks.push(nt), `「${title}」を${nt.listId == null ? '受信箱に' : ''}追加しました`); },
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
function setMenu(open) { menu.hidden = !open; $('menuBtn').setAttribute('aria-expanded', String(open)); }
$('menuBtn').onclick = e => { e.stopPropagation(); setMenu(menu.hidden); };
document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
menu.onclick = e => {
  const act = e.target.dataset && e.target.dataset.act; if (!act) return;
  setMenu(false);
  ({ export: doExport, import: () => $('importFile').click(), notify: askNotify, clearDone, lists: openListSheet })[act]();
};

function clearDone() {
  const n = data.tasks.filter(t => t.done).length;
  if (!n) { alert('済のタスクはありません'); return; }
  if (!confirm(`済のタスク ${n}件 をすべて削除しますか？`)) return;
  mutate(() => { data.tasks = data.tasks.filter(t => !t.done); }, '削除しました');
}

// ---------- export / import ----------
function doExport() {
  data.lastExportAt = nowIso(); save();
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `tasks-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  render();
}
function validTask(t) {
  return t && typeof t.id === 'string' && typeof t.title === 'string' && t.title &&
    [1, 2, 3].includes(t.priority) &&
    (t.dueDate === null || /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) && typeof t.done === 'boolean';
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
      data.lists = m.lists;
      data.tasks = m.tasks.map(t => ({ repeat: null, doneAt: null, createdAt: n, updatedAt: n, ...t }));
      data.lastExportAt = m.lastExportAt;
      data.routines = m.routines; data.routinesSeeded = true;
    });
  } catch (err) { alert('読み込めませんでした。ファイルの形式が正しくありません。'); }
};

// ---------- backup banner ----------
function updateBanner() {
  let show = data.tasks.length > 0;
  if (show && data.lastExportAt) show = Date.now() - Date.parse(data.lastExportAt) > 30 * DAY;
  const dis = +lsGet('tasklist.bannerDismissed', 0);
  if (show && dis && Date.now() - dis < 7 * DAY) show = false;
  $('banner').hidden = !show;
}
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
    await reg.showNotification(`今日・期限切れのタスク ${items.length}件`, {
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
    $('fDue').value = draft.dueDate;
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
  $('fTitle').value = draft.title; $('fDue').value = draft.dueDate || '';
  $('fNote').value = draft.note || ''; growNote();
  $('editActions').hidden = !task;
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
};
sheet.addEventListener('close', stopVoice);
$('fDue').onchange = () => { draft.dueDate = $('fDue').value || null; dueAuto = false; };
$('fDueClear').onclick = () => { draft.dueDate = null; $('fDue').value = ''; dueAuto = false; };
$('sheetCancel').onclick = () => sheet.close();
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
$('sheetForm').onsubmit = e => {
  e.preventDefault();
  const title = $('fTitle').value.trim();
  if (!title) { $('fTitle').focus(); return; }
  if (draft.repeat && draft.repeat.type === 'weekly' && !draft.repeat.weekdays.length) { alert('曜日を選んでください'); return; }
  if (draft.repeat && draft.repeat.type === 'monthly' && !R.monthlyDays(draft.repeat).length) { alert('日を選んでください'); return; }
  draft.title = title; draft.dueDate = $('fDue').value || null; draft.note = $('fNote').value.trim().slice(0, 2000);
  mutate(() => {
    const n = nowIso();
    if (editingId) {
      const t = data.tasks.find(x => x.id === editingId);
      if (t) Object.assign(t, { title: draft.title, note: draft.note, listId: draft.listId, priority: draft.priority, dueDate: draft.dueDate, repeat: draft.repeat, updatedAt: n });
    } else data.tasks.push({ ...draft, updatedAt: n });
  });
  if (!editingId) $('addInput').value = '';
  sheet.close();
};
$('gcalBtn').onclick = () => {
  const t = { ...draft, title: $('fTitle').value.trim() || draft.title, dueDate: $('fDue').value || null, note: $('fNote').value.trim() };
  window.open(R.googleCalendarUrl(t), '_blank', 'noopener');
};
$('delBtn').onclick = () => {
  sheet.close();
  mutate(() => { data.tasks = data.tasks.filter(t => t.id !== editingId); }, '削除しました');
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
  mutate(() => { t.dueDate = R.quickDue(q, R.todayStr()); t.updatedAt = nowIso(); }, `期限を ${R.formatDue(R.quickDue(q, R.todayStr()))} にしました`);
  drawSortSheet();
};
$('sortClose').onclick = () => sortSheet.close();
sortSheet.addEventListener('close', () => { document.body.append($('toast')); });
sortSheet.addEventListener('click', e => { if (e.target === sortSheet) sortSheet.close(); });

// ---------- overdue banner ----------
const overdueTasks = () => data.tasks.filter(t => !t.done && R.dueStatus(t.dueDate, today) === 'overdue');
function updateOvBanner() {
  const n = overdueTasks().length;
  const show = n > 0 && lsGet('tasklist.overdueDismissed') !== today;
  $('ovBanner').hidden = !show;
  if (show) $('ovText').textContent = `期限切れが ${n} 件あります`;
}
$('ovTomorrow').onclick = () => { const ts = overdueTasks(); postponeTasks(ts, `${ts.length}件を明日に回しました`); };
$('ovToday').onclick = () => {
  const ts = overdueTasks(), ids = new Set(ts.map(t => t.id)), now = R.todayStr();
  if (!ts.length) return;
  mutate(() => data.tasks.forEach(t => { if (ids.has(t.id)) { t.dueDate = now; t.updatedAt = nowIso(); } }), `${ts.length}件を今日にしました`);
};
$('ovClose').onclick = () => { lsSet('tasklist.overdueDismissed', today); updateOvBanner(); };

// ---------- lifecycle ----------
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); maybeNotify(); } });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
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
