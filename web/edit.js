const $ = id => document.getElementById(id), board = $('board'), stage = $('stage');
const mark = 'nz-card', here = location.pathname.replace(/\/cards\/?$/, ''), small = 960;
document.getElementById('parts').href = here;
const doc = { theme: data.layout.theme || {}, themeCSS: data.layout.themeCSS || '', pages: {} };
const inFile = new Set(Object.keys(data.layout.pages || {})), ownCSS = data.layout.css || '';
let version = data.layout.version, path = '', chosen = 0, screen = 1440, zoom = 1, saved, last = 0;
let past = [], at = 0, plan = null, drag = null;
const touched = new Set(inFile), fresh = new Map(), cards = new Map();

const copy = value => JSON.parse(JSON.stringify(value));
const page = () => doc.pages[path];
const item = () => page()?.items.find(i => i.id === chosen);
const say = (text, kind = '') => { $('state').textContent = text; $('state').className = kind; };
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// ---- pages

function load(pages) {
  for (const [key, value] of Object.entries(pages || {})) {
    const p = doc.pages[key] = copy(value);
    p.items.forEach(i => i.id = ++last);
    if (!p.rowHeight) continue;
    // a file made by hand can leave out the defaults
    p.columns ||= 12;
    p.items.forEach((i, at) => {
      i.rows ||= 1; i.width ||= p.columns - (i.col || 1) + 1; i.col ||= 1;
      i.row ||= Math.max(1, ...p.items.slice(0, at).map(o => o.row + o.rows));
    });
  }
}
load(data.code); load(data.layout.pages);

// A page made in code has rows as high as their cards: find the same places on the even grid.
function planOf(p) {
  if (p.rowHeight) return null;
  const n = p.columns || 12, steps = [];
  let row = 1, col = 1;
  for (const i of p.items) {
    const width = clamp(i.width || n - (i.col || 1) + 1, 1, n);
    if (i.row) { row = i.row; col = i.col || 1; }
    else { const start = i.col || col; if (start < col || start + width - 1 > n) { row++; col = i.col || 1; } else col = start; }
    steps.push({ id: i.id, row, col, width });
    if (!i.row) col += width; else col = 1;
  }
  p.columns = n; p.rowHeight = '12px';
  return steps;
}
function followPlan() {
  const done = [];
  for (const s of [...plan].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const i = page().items.find(i => i.id === s.id);
    i.rows ||= 12;
    if (!i.placed) { i.rows = 12; i.placed = true; }
    i.col = s.col; i.width = s.width;
    i.row = Math.max(1, ...done.filter(o => o.col < i.col + i.width && i.col < o.col + o.width).map(o => o.row + o.rows));
    done.push(i);
  }
}

function openPage(next) {
  path = next in doc.pages ? next : Object.keys(doc.pages).sort()[0] || '';
  chosen = 0; fresh.clear();
  cards.forEach(c => c.remove()); cards.clear();
  const clean = saved === undefined || content() === saved;
  plan = path ? planOf(page()) : null;
  if (plan) followPlan();
  if (clean) saved = content();
  history.replaceState(null, '', path ? '#' + path : location.pathname);
  draw(); fitZoom(); remember();
  if (plan && !inFile.has(path)) say('This page comes from your Go code. Save puts it in the file.');
}

// ---- undo

const snap = () => JSON.stringify({ doc, path, touched: [...touched] });
function remember() { past[at] = snap(); buttons(); }
function commit(note = '') {
  plan = null;
  if (path) touched.add(path);
  const now = snap();
  if (now !== past[at]) { past = past.slice(0, at + 1); past.push(now); if (past.length > 200) past.shift(); at = past.length - 1; }
  draw(); say(note);
}
function travel(step) {
  if (!past[at + step]) return;
  const old = JSON.parse(past[at += step]);
  Object.assign(doc, old.doc);
  touched.clear(); old.touched.forEach(p => touched.add(p));
  plan = null; fresh.clear();
  if (old.path !== path) { path = old.path; cards.forEach(c => c.remove()); cards.clear(); }
  if (!item()) chosen = 0;
  draw();
}

// ---- save

function content() {
  const pages = {};
  for (const key of [...touched].sort()) if (doc.pages[key]) {
    const p = copy(doc.pages[key]);
    p.items.sort((a, b) => a.row - b.row || a.col - b.col); // phones show this order
    p.items.forEach(i => { delete i.id; delete i.placed; });
    pages[key] = p;
  }
  return JSON.stringify({ theme: doc.theme, themeCSS: doc.themeCSS, css: ownCSS, parts: data.layout.parts, pages });
}
// Hot reload: the file was changed by hand, or the app started again.
let live = data.live, saving = false, told = '';
setInterval(async () => {
  if (document.hidden || saving || drag) return;
  const was = live;
  try {
    const r = await fetch(here + '/version'), now = await r.text();
    if (!r.ok || saving || drag || live !== was || now === live) return;
    if (content() === saved) location.reload();
    else if (told !== now) { told = now; say('The file or the app changed. Save, or reload this page.', 'bad'); }
  } catch { /* the app is starting again */ }
}, 700);
async function save() {
  if (saving) return;
  document.activeElement?.blur();
  const body = content();
  saving = true; $('save').disabled = true; say('Saving…');
  try {
    const r = await fetch(here, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(body), version }) });
    const answer = await r.json().catch(() => ({ error: 'The server says ' + r.status }));
    if (!r.ok) throw new Error(answer.error);
    version = answer.version; live = answer.live; saved = body; say('Saved', 'good');
  } catch (e) { say(e.message, 'bad'); }
  saving = false; buttons();
}
addEventListener('beforeunload', e => { if (content() !== saved) e.preventDefault(); });

// ---- draw

function buttons() {
  $('undo').disabled = !at; $('redo').disabled = at >= past.length - 1;
  $('save').disabled = content() === saved;
}
function measure() {
  const s = getComputedStyle(board), gap = parseFloat(s.columnGap) || 0, n = page().columns;
  const inner = screen - 2 * parseFloat(s.paddingLeft), cw = (inner - (n - 1) * gap) / n, rh = parseFloat(s.gridAutoRows) || 12;
  return { n, gap, cw, rh, px: cw + gap, py: rh + gap, pad: parseFloat(s.paddingLeft) };
}
function draw() {
  const p = page(), stack = screen < small;
  $('page').replaceChildren(...Object.keys(doc.pages).sort().map(key => new Option(key + (touched.has(key) ? '' : ' (code)'), key, false, key === path)));
  $('page').disabled = !p; $('open').hidden = !p; $('open').href = path || '/'; $('drop').disabled = !p;
  $('empty').hidden = !!p?.items.length; $('empty').textContent = p ? 'Drag a component here.' : 'Add or edit a page first.';
  $('sheet').hidden = $('grid').hidden = !p;
  drawTheme();
  if (!p) { $('card').hidden = true; return buttons(); }
  board.style.width = screen + 'px';
  board.style.setProperty('--columns', p.columns); board.style.setProperty('--row-height', p.rowHeight);
  board.classList.toggle('stack', stack); board.classList.toggle('lines', !stack && $('grid').lines.checked);
  const m = measure();
  for (const [key, value] of Object.entries({ cw: m.cw, px: m.px, py: m.py })) board.style.setProperty('--' + key, value + 'px');
  const order = [...p.items].sort((a, b) => a.row - b.row || a.col - b.col);
  for (const [id, card] of cards) if (!p.items.some(i => i.id === id)) { card.remove(); cards.delete(id); }
  for (const i of p.items) {
    let card = cards.get(i.id);
    if (!card) board.append(card = newCard(i));
    card.style.gridArea = `${i.row}/${i.col}/span ${i.rows}/span ${i.width}`;
    card.style.order = order.indexOf(i);
    card.classList.toggle('top', i.row < 3);
    card.setAttribute('aria-current', i.id === chosen);
    card.setAttribute('aria-label', `${nameOf(i)}, column ${i.col}, row ${i.row}, ${i.width} wide, ${i.rows} high`);
    card.querySelector('.tag').textContent = `${nameOf(i)}  ${i.width} × ${i.rows}`;
    if (card.classList.contains('new')) { if (drag?.id !== i.id) { card.classList.remove('new'); frame(card, i); } }
    else frame(card, i);
  }
  const end = Math.max(0, ...p.items.map(i => i.row + i.rows - 1));
  board.style.minHeight = stack ? '' : Math.max(end + 20, 40) * m.py + 'px';
  size(); drawForms(); buttons();
}
const nameOf = i => i.ui === 'self' ? path : i.ui;
function size() {
  board.style.transform = `scale(${zoom})`; board.style.setProperty('--zoom', zoom);
  $('sheet').style.width = screen * zoom + 'px'; $('sheet').style.height = board.offsetHeight * zoom + 'px';
  $('fit').textContent = Math.round(zoom * 100) + '%';
  document.querySelectorAll('[data-screen]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.screen === screen));
}
function fitZoom() { zoom = clamp((stage.clientWidth - 32) / screen, .2, 1); size(); }
function setZoom(next) {
  const x = (stage.scrollLeft + stage.clientWidth / 2) / zoom, y = (stage.scrollTop + stage.clientHeight / 2) / zoom;
  zoom = clamp(next, .2, 2); size();
  stage.scrollTo(x * zoom - stage.clientWidth / 2, y * zoom - stage.clientHeight / 2);
}

// ---- cards

function newCard(i) {
  const card = document.createElement('div');
  card.className = 'card'; card.tabIndex = 0; card.dataset.id = i.id; card.setAttribute('role', 'group');
  if (drag?.id === i.id) card.classList.add('new');
  card.innerHTML = '<iframe tabindex="-1" aria-hidden="true"></iframe><div class="cover"></div><span class="tag"></span>' + ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(e => `<i data-edge="${e}"></i>`).join('');
  cards.set(i.id, card);
  return card;
}
function frame(card, i) {
  const view = card.querySelector('iframe'), url = new URL(nameOf(i), location.origin);
  url.searchParams.set(mark, '1');
  if (view.dataset.css !== (i.css || '') && view.extra) view.extra.textContent = data.cardCSS + (i.css || '');
  view.dataset.css = i.css || '';
  if (view.dataset.src === url.href) return;
  view.dataset.src = url.href;
  view.onload = () => {
    let inner; try { inner = view.contentDocument; } catch { return; }
    if (!inner?.documentElement || inner.URL === 'about:blank') return;
    const root = inner.documentElement, style = text => Object.assign(inner.createElement('style'), { textContent: text });
    root.dataset.card = ''; if (i.ui === 'self') root.dataset.own = ''; root.inert = true;
    view.look = style(allCSS()); view.extra = style(data.cardCSS + view.dataset.css);
    const app = inner.getElementById('nz-theme'); app ? app.after(view.look) : inner.head.prepend(view.look);
    inner.head.append(view.extra);
    const look = () => {
      const high = root.offsetHeight;
      card.style.setProperty('--fit', Math.min(high, 800) + 'px');
      natural(+card.dataset.id, high);
      if (screen < small) size();
    };
    new view.contentWindow.ResizeObserver(look).observe(root); look();
  };
  view.src = url.href;
}
// natural: a new card, or a card of a page from code, takes the height of its content for the first seconds.
function natural(id, high, always) {
  const i = page()?.items.find(i => i.id === id);
  if (!i || drag || screen < small && !always || !always && !plan && !(fresh.get(id) > Date.now())) return;
  const m = measure(), css = /^[\d.]+[a-z%]+$/.test(i.height || '') && i.height;
  if (css) { const probe = Object.assign(document.createElement('div'), { style: 'position:absolute;height:' + css }); document.body.append(probe); high = probe.offsetHeight; probe.remove(); }
  else if ((i.height !== 'full' || !plan) && !always && i.ui !== 'self') high = Math.min(high, 900);
  const rows = Math.max(2, Math.ceil((high + m.gap) / m.py));
  if (rows === i.rows) return;
  const clean = plan && content() === saved; // showing a page is not a change
  i.rows = rows;
  if (plan) followPlan(); else push(i);
  if (clean) saved = content();
  draw(); if (!always) remember();
}
// push: cards under this one move down.
function push(i) {
  for (const o of page().items) if (o !== i && o.col < i.col + i.width && i.col < o.col + o.width && o.row < i.row + i.rows && i.row < o.row + o.rows) { o.row = i.row + i.rows; push(o); }
}
function add(ui, spot) {
  if (!page()) { say('Add or edit a page first.', 'bad'); return null; }
  if (ui === path) ui = 'self';
  if (ui === 'self' && page().items.some(i => i.ui === 'self')) { say('This component is already on the page.', 'bad'); return null; }
  const p = page(), i = { id: ++last, ui, width: Math.min(Math.max(1, Math.round(p.columns / 2)), p.columns), rows: 16, height: 'full', col: 1, row: Math.max(1, ...p.items.map(o => o.row + o.rows)), ...spot };
  p.items.push(i);
  return i;
}
function addNow(ui) {
  if (ui.includes('/:')) {
    const box = $('other').ui, from = ui.indexOf('/:') + 1, to = ui.indexOf('/', from);
    box.value = ui; box.focus(); box.setSelectionRange(from, to < 0 ? ui.length : to);
    return say('Write the value for ' + ui.slice(from, to < 0 ? undefined : to) + ', then Add.');
  }
  const i = add(ui); if (!i) return;
  chosen = i.id; fresh.set(i.id, Date.now() + 3000); commit();
  cards.get(i.id).scrollIntoView({ block: 'nearest' }); cards.get(i.id).focus({ preventScroll: true });
}
function removeCard() {
  const i = item(); if (!i) return;
  if (i.ui === 'self') return say('This is the page itself. Delete the page to have only the component again.', 'bad');
  page().items = page().items.filter(o => o !== i); chosen = 0; commit('Removed');
}

// ---- mouse, pen and touch

const places = () => page().items.map(i => [i.id, i.col, i.row, i.width, i.rows]);
const putBack = old => old.forEach(([id, col, row, width, rows]) => { const i = page().items.find(i => i.id === id); if (i) Object.assign(i, { col, row, width, rows }); });
board.addEventListener('pointerdown', e => {
  const card = e.target.closest('.card'); if (!card || e.button) return;
  const id = +card.dataset.id, was = chosen === id;
  chosen = id; draw(); card.focus({ preventScroll: true }); e.preventDefault();
  if (screen < small || e.pointerType === 'touch' && !was) return;
  card.setPointerCapture(e.pointerId);
  drag = { id, edge: e.target.dataset.edge || '', x: e.clientX, y: e.clientY, sx: stage.scrollLeft, sy: stage.scrollTop, old: places(), start: { ...item() }, m: measure() };
  board.classList.add('busy'); card.classList.add('moving');
});
stage.addEventListener('pointerdown', e => { if (!e.target.closest('.card') && chosen && e.offsetX < stage.clientWidth) { chosen = 0; draw(); } });
addEventListener('pointermove', e => {
  if (!drag) return;
  const box = stage.getBoundingClientRect(), near = 36;
  if (!drag.list || drag.over) stage.scrollBy(e.clientX > box.right - near ? 12 : e.clientX < box.left + near ? -12 : 0, e.clientY > box.bottom - near ? 12 : e.clientY < box.top + near ? -12 : 0);
  if (drag.list) return dragNew(e, box);
  const { m, start, edge, old } = drag, i = page().items.find(i => i.id === drag.id);
  const dc = Math.round((e.clientX - drag.x + stage.scrollLeft - drag.sx) / zoom / m.px), dr = Math.round((e.clientY - drag.y + stage.scrollTop - drag.sy) / zoom / m.py);
  putBack(old);
  if (!edge) { i.col = clamp(start.col + dc, 1, m.n - start.width + 1); i.row = clamp(start.row + dr, 1, 4000); }
  else change(i, edge, dc, dr, m.n);
  push(i); draw();
});
// sized: a card that was made lower keeps this height and scrolls.
function sized(i, before) { if (i.rows < before && i.height === 'full') delete i.height; }
function change(i, edge, dc, dr, n) {
  if (edge.includes('e')) i.width = clamp(i.width + dc, 1, n - i.col + 1);
  if (edge.includes('s')) i.rows = clamp(i.rows + dr, 1, 900);
  if (edge.includes('w')) { const col = clamp(i.col + dc, 1, i.col + i.width - 1); i.width += i.col - col; i.col = col; }
  if (edge.includes('n')) { const row = clamp(i.row + dr, 1, i.row + i.rows - 1); i.rows += i.row - row; i.row = row; }
}
function dragNew(e, box) {
  if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  if (!drag.on) { drag.on = true; document.body.append(drag.float = Object.assign(document.createElement('div'), { id: 'float', textContent: drag.list })); board.classList.add('busy'); }
  drag.float.style.translate = `${e.clientX + 12}px ${e.clientY + 12}px`;
  drag.over = !!page() && e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom;
  putBack(drag.old);
  let i = drag.id && page().items.find(i => i.id === drag.id);
  if (!drag.over) { if (i) { page().items = page().items.filter(o => o !== i); drag.id = 0; draw(); } return; }
  if (!i) { drag.id = last + 1; i = add(drag.list); if (!i) return stop(); }
  const m = measure(), at = board.getBoundingClientRect();
  i.col = clamp(Math.round(((e.clientX - at.left) / zoom - m.pad - i.width * m.px / 2) / m.px) + 1, 1, m.n - i.width + 1);
  i.row = clamp(Math.round(((e.clientY - at.top) / zoom - m.pad) / m.py), 1, 4000);
  push(i); draw();
}
function stop() {
  const d = drag; drag = null;
  board.classList.remove('busy'); d?.float?.remove(); cards.forEach(c => c.classList.remove('moving'));
  return d;
}
function cancel() {
  if (!drag) return;
  const d = stop(); if (page()) { if (d.list) page().items = page().items.filter(i => i.id !== d.id); putBack(d.old); } draw();
}
addEventListener('pointerup', () => {
  const d = stop(); if (!d) return;
  if (!d.list) sized(page().items.find(i => i.id === d.id), d.start.rows);
  if (!d.list) { if (JSON.stringify(places()) !== JSON.stringify(d.old)) { fresh.delete(d.id); commit(); } return; }
  if (d.on) quiet = Date.now() + 50;
  if (d.on && d.id) { chosen = d.id; fresh.set(d.id, Date.now() + 3000); commit(); cards.get(d.id)?.focus({ preventScroll: true }); }
});
addEventListener('pointercancel', cancel);
let quiet = 0; // the click after a drag from the list is not a click

// ---- keyboard

addEventListener('keydown', e => {
  const key = e.key.toLowerCase(), typing = e.target.closest?.('input,textarea,select,dialog');
  if (e.key === 'Escape' && drag) return cancel();
  if (drag) return;
  if ((e.ctrlKey || e.metaKey) && key === 's') { e.preventDefault(); if (!$('ask').open) save(); return; }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) { e.preventDefault(); return travel(key === 'y' || e.shiftKey ? 1 : -1); }
  const focused = e.target.closest?.('.card'); if (focused && +focused.dataset.id !== chosen) { chosen = +focused.dataset.id; draw(); }
  const i = item(); if (!i || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { chosen = 0; return draw(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return removeCard(); }
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!step || screen < small || !focused) return;
  e.preventDefault(); fresh.delete(i.id);
  if (e.shiftKey) { const before = i.rows; change(i, 'se', ...step, page().columns); sized(i, before); }
  else { i.col = clamp(i.col + step[0], 1, page().columns - i.width + 1); i.row = clamp(i.row + step[1], 1, 4000); }
  push(i); commit();
});

// ---- forms

function drawForms() {
  const i = item(), p = page(), f = $('card');
  const set = (form, key, value) => { if (document.activeElement !== form[key]) form[key].value = value ?? ''; };
  f.hidden = !i;
  if (i) {
    for (const key of ['col', 'row', 'width', 'rows', 'css']) set(f, key, i[key]);
    set(f.elements, 'title', i.title); set(f, 'ui', nameOf(i)); f.ui.disabled = i.ui === 'self'; f.grow.checked = i.height === 'full';
  }
  const g = $('grid').elements;
  set(g, 'title', p.title); set(g, 'columns', p.columns); set(g, 'rowHeight', Math.round(measure().rh));
}
$('card').addEventListener('change', e => {
  const i = item(), { name, value } = e.target, n = page().columns; if (!i) return;
  const number = clamp(Math.round(+value) || 1, 1, 900);
  if (name === 'ui') {
    if (!/^\/(?![\/\\])/.test(value)) { draw(); return say('The address starts with one /', 'bad'); }
    i.ui = value; fresh.set(i.id, Date.now() + 3000);
  } else if (name === 'grow') { if (e.target.checked) i.height = 'full'; else delete i.height; }
  else if (name === 'title' || name === 'css') { if (value) i[name] = value; else delete i[name]; }
  else {
    const before = i.rows;
    i[name] = number; fresh.delete(i.id); sized(i, before);
    i.col = Math.min(i.col, n); i.width = name === 'col' ? Math.min(i.width, n - i.col + 1) : Math.min(i.width, n); i.col = Math.min(i.col, n - i.width + 1);
    push(i);
  }
  e.target.blur(); commit();
});
$('grid').addEventListener('change', e => {
  const p = page(), { name, value } = e.target;
  if (name === 'lines') return draw();
  if (name === 'title') { if (value) p.title = value; else delete p.title; }
  if (name === 'columns') {
    const n = clamp(Math.round(+value) || 12, 1, 24), ratio = n / p.columns;
    for (const i of p.items) { i.width = clamp(Math.round(i.width * ratio), 1, n); i.col = clamp(Math.round((i.col - 1) * ratio) + 1, 1, n - i.width + 1); }
    p.columns = n; [...p.items].sort((a, b) => a.row - b.row).forEach(push);
  }
  if (name === 'rowHeight') {
    const old = measure(), high = clamp(+value || 12, 4, 80), py = high + old.gap;
    for (const i of p.items) { i.rows = Math.max(1, Math.round((i.rows * old.py) / py)); i.row = Math.round((i.row - 1) * old.py / py) + 1; }
    p.rowHeight = high + 'px'; [...p.items].sort((a, b) => a.row - b.row).forEach(push);
  }
  e.target.blur(); commit();
});
for (const f of ['card', 'grid', 'theme']) $(f).addEventListener('submit', e => e.preventDefault());
$('natural').onclick = () => { const i = item(), root = cards.get(chosen)?.querySelector('iframe').contentDocument?.documentElement; if (root) { natural(i.id, root.offsetHeight, true); commit(); } };
$('remove').onclick = removeCard;
$('drop').onclick = () => {
  const code = data.code?.[path];
  if (!confirm(code ? `Remove your changes of ${path}? The page from your Go code comes back.` : `Delete the page ${path}?`)) return;
  const gone = path; delete doc.pages[gone]; touched.delete(gone);
  if (code) load({ [gone]: code });
  const note = 'Deleted. Save to keep it.';
  path = ''; plan = null; openAfter(gone, note);
};
function openAfter(key, note) {
  at++; past.length = at; openPage(key); say(note);
}

// ---- theme

const colors = { primary: 'primary', text: 'text', bg: 'bg', panel: 'panel' };
const allCSS = () => (data.css || '') + doc.themeCSS + ownCSS;
const themeStyle = document.head.appendChild(document.createElement('style')), probe = document.body.appendChild(document.createElement('b')); probe.hidden = true;
function drawTheme() {
  const css = allCSS();
  if (themeStyle.textContent !== css) { themeStyle.textContent = css; cards.forEach(c => { const v = c.querySelector('iframe'); if (v.look) v.look.textContent = css; }); }
  const f = $('theme'); f.elements.name.value = doc.theme.name || '';
  for (const key in colors) if (document.activeElement !== f[key]) f[key].value = doc.theme[key] || hex(`var(--${key})`);
  const s = getComputedStyle(board);
  if (document.activeElement !== f.gap) f.gap.value = parseFloat(doc.theme.gap ?? s.columnGap) || 0;
  probe.style.borderRadius = 'var(--round)';
  if (document.activeElement !== f.round) f.round.value = parseFloat(doc.theme.round ?? getComputedStyle(probe).borderTopLeftRadius) || 0;
}
function hex(color) {
  probe.style.color = color;
  const ink = document.createElement('canvas').getContext('2d'); ink.fillStyle = getComputedStyle(probe).color;
  return /^#[0-9a-f]{6}$/.test(ink.fillStyle) ? ink.fillStyle : '#000000';
}
// The same selectors as theme-ui: a module with its own theme keeps it.
function makeTheme() {
  const t = doc.theme, own = [], shape = [];
  for (const key in colors) if (t[key]) own.push(`--nz-${colors[key]}:${t[key]}`);
  if (t.primary) {
    const [r, g, b] = [1, 3, 5].map(n => parseInt(t.primary.slice(n, n + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    own.push(`--nz-on-primary:${.2126 * r + .7152 * g + .0722 * b > .179 ? '#000' : '#fff'}`);
  }
  if (t.gap) shape.push(`--nz-gap:${t.gap}`);
  if (t.round) shape.push(`--nz-round:${t.round}`);
  doc.themeCSS = (data.themes.find(x => x.name === t.name)?.css || '')
    + (own.length ? `:where(:root:not([data-theme=light],[data-theme=dark])){${own.join(';')}}` : '') + (shape.length ? `:where(:root){${shape.join(';')}}` : '');
}
const themeForm = $('theme');
themeForm.elements.name.append(new Option('Theme of the app', ''), ...data.themes.map(t => new Option(t.name, t.name)));
themeForm.addEventListener('change', e => {
  const { name, value } = e.target;
  if (name === 'name') { for (const key in colors) delete doc.theme[key]; if (value) doc.theme.name = value; else delete doc.theme.name; }
  else if (name === 'gap' || name === 'round') doc.theme[name] = clamp(+value || 0, 0, 80) + 'px';
  else doc.theme[name] = value;
  e.target.blur(); makeTheme(); commitTheme();
});
$('plain').onclick = () => { doc.theme = doc.theme.name ? { name: doc.theme.name } : {}; makeTheme(); commitTheme(); };
// commitTheme: a theme is for all pages, it does not take a page out of the code.
function commitTheme() { const had = touched.has(path), before = plan; commit(); if (!had && path) { touched.delete(path); past[at] = snap(); plan = before; draw(); } }

// ---- list of components

function listComponents() {
  const find = $('find').value.trim().toLowerCase(), groups = new Map();
  for (const c of data.components || []) if ((c.module + ' ' + c.path).toLowerCase().includes(find)) { const key = (c.ui ? '1' : '2') + c.module; groups.set(key, [...groups.get(key) || [], c]); }
  const section = list => {
    const s = document.createElement('section'), h = document.createElement('h3');
    h.textContent = list[0].module;
    s.append(h, ...list.map(c => Object.assign(document.createElement('button'), { type: 'button', textContent: c.path, title: 'Drag it on the page, or click to add it' })));
    return s;
  };
  const main = [...groups].filter(([k]) => k[0] === '1').map(([, l]) => section(l)), rest = [...groups].filter(([k]) => k[0] === '2').map(([, l]) => section(l));
  const more = document.createElement('details'); more.open = !!find; more.innerHTML = '<summary>Other addresses</summary>'; more.append(...rest);
  $('list').replaceChildren(...main, ...rest.length ? [more] : []);
}
$('find').oninput = listComponents;
$('list').addEventListener('pointerdown', e => {
  const b = e.target.closest('button'); if (!b || e.button || b.textContent.includes('/:') || e.pointerType === 'touch' || screen < small) return;
  e.preventDefault(); drag = { list: b.textContent, id: 0, x: e.clientX, y: e.clientY, old: page() ? places() : [] };
});
$('list').addEventListener('click', e => { const b = e.target.closest('button'); if (b && Date.now() > quiet) addNow(b.textContent); });
$('other').addEventListener('submit', e => { e.preventDefault(); addNow(e.target.ui.value); e.target.reset(); });

// ---- top line

$('page').onchange = e => { const key = e.target.value; at++; past.length = at; openPage(key); };
$('new').onclick = () => { $('ask').querySelector('form').reset(); $('ask').returnValue = ''; $('ask').showModal(); };
$('paths').append(...(data.components || []).filter(c => !c.path.includes('/:')).map(c => new Option(c.path)));
$('ask').addEventListener('close', () => {
  const key = $('ask').querySelector('[name=path]').value.trim(); if ($('ask').returnValue !== 'ok' || !key) return;
  if (key in doc.pages) { return openAfter(key, 'This page is already here.'); }
  if (key === here) return say('This is the address of the editor.', 'bad');
  const own = data.components?.some(c => c.path === key);
  doc.pages[key] = { columns: 12, rowHeight: '12px', ...(own && { maxWidth: '100%' }), items: own ? [{ id: ++last, ui: 'self', col: 1, row: 1, width: 12, rows: 16, height: 'full' }] : [] };
  touched.add(key); at++; past.length = at; openPage(key);
  if (own) fresh.set(last, Date.now() + 3000);
  say(own ? 'This is the page as it is now. Add others below it, or make it smaller and add them beside it.' : '');
});
document.querySelectorAll('[data-screen]').forEach(b => b.onclick = () => { screen = +b.dataset.screen; draw(); fitZoom(); say(screen < small ? 'Small screens show the cards one below the other.' : ''); });
$('in').onclick = () => setZoom(zoom * 1.25); $('out').onclick = () => setZoom(zoom / 1.25); $('fit').onclick = fitZoom;
stage.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
$('undo').onclick = () => travel(-1); $('redo').onclick = () => travel(1); $('save').onclick = save;

listComponents();
openPage(decodeURIComponent(location.hash.slice(1)));
