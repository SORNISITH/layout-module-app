const $ = id => document.getElementById(id), copy = value => structuredClone(value), COLUMNS = 12, CONTENT = 'content', ALL = '*';
const base = location.pathname.replace(/\/$/, ''), form = $('part').elements;
let layout = DATA.layout, version = layout.version || '', live = DATA.live, saved = JSON.stringify(layout.parts || {}), past = [], future = [];
let path = '/', screen = 1440, doc = null, nodes = [], picked = null, tool = null, drag = null, turn = 0;
layout.parts ||= {}; layout.pages ||= {};

const say = (text, kind = '') => { $('state').textContent = text; $('state').className = kind; };
const send = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
};

/* the parts of the page */
const tokens = e => (e.getAttribute?.('part') || '').split(/\s+/).filter(Boolean), isGroup = e => tokens(e).some(n => n.endsWith('-group'));
const nameOf = e => e.localName === 'main' ? CONTENT : e.dataset?.part || (isGroup(e) ? '' : tokens(e)[0] || '');
const up = e => e.parentNode?.host || e.parentNode;
const pretty = name => { const text = name.startsWith('/') ? name : name.replace(/^(nav|footer)-/, '').replaceAll('-', ' '); return text[0].toUpperCase() + text.slice(1); };
function scan() {
  const found = new Map();
  const walk = (root, area) => {
    for (const e of root.children || []) {
      if (e.id === 'nz-tool') continue;
      const name = nameOf(e), bar = e.shadowRoot?.querySelector('[part~=navigation]');
      if (bar && name) { found.set(name, { name, area, e: bar }); walk(bar, name); continue; }
      if (name && !found.has(name) && (name !== CONTENT || !e.hidden)) { found.set(name, { name, area, e }); if (!e.dataset?.part) walk(e, name); }
      else if (!name && (area !== CONTENT || isGroup(e))) walk(e, area);
    }
  };
  walk(doc.body, '');
  nodes = [...found.values()];
}
const node = name => nodes.find(n => n.name === name), seen = n => n.e.getClientRects().length > 0;

/* the saved order: an area comes from this page, or from all pages, or from the module */
const every = () => ({ ...DATA.code, ...layout.parts }), inside = (key, area) => (every()[key] || []).filter(p => (p.in || '') === area), id = p => p.part || p.ui;
const keyOf = area => inside(path, area).length || area === CONTENT ? path : ALL;
function listOf(area) {
  const list = copy(inside(path, area).length ? inside(path, area) : inside(ALL, area)), members = nodes.filter(n => n.area === area);
  if (!list.length) return members.map(n => clean({ part: n.name, in: area }));
  for (const n of members) if (!list.some(p => id(p) === n.name)) list.push(clean({ part: n.name, in: area }));
  return list;
}
const clean = p => Object.fromEntries(Object.entries(p).filter(([, v]) => v));
function change(area, list, key = keyOf(area)) {
  if (!doc) return;
  past.push(JSON.stringify(layout.parts)); future = [];
  layout.parts[key] = [...(every()[key] || []).filter(p => (p.in || '') !== area), ...list.map(clean)];
  if (!layout.parts[key].length) delete layout.parts[key];
  apply();
}
const edit = (name, fields) => { const n = node(name); change(n.area, listOf(n.area).map(p => id(p) === name ? { ...p, ...fields } : p)); };

/* rows of the content: widths fill 12 columns from left to right */
const rest = list => COLUMNS - list.filter(p => p.side && !p.hide).reduce((n, p) => n + (p.width || 2), 0);
// field: the width that belongs to the screen that is shown now.
const field = () => { const w = doc.defaultView.innerWidth; return w < 600 ? 'phone' : w < 960 ? 'tablet' : 'width'; };
function rows(list, key = 'width') {
  const wide = key === 'width', out = [], most = wide ? rest(list) : COLUMNS; let left = 0;
  for (const p of list) {
    if (wide && p.side || p.hide) continue;
    const w = Math.min(p[key] || most, most);
    if (w > left) { out.push([]); left = most; }
    out.at(-1).push(p); left -= w;
  }
  return out;
}
const share = (row, most) => row.forEach((p, i) => { p.width = Math.floor(most / row.length) + (i < most % row.length ? 1 : 0); if (p.width === COLUMNS) delete p.width; });
function moveContent(name, target, where) {
  const list = listOf(CONTENT), item = list.find(p => id(p) === name), most = rest(list.filter(p => p !== item)), all = rows(list), from = all.find(r => r.includes(item));
  delete item.side; delete item.hide;
  if (from) { from.splice(from.indexOf(item), 1); if (from.length) share(from, most); }
  const at = all.findIndex(r => r.some(p => id(p) === target)), row = all[at];
  if (!row) return;
  if (where === 'left' || where === 'right') { row.splice(row.findIndex(p => id(p) === target) + (where === 'right'), 0, item); share(row, most); }
  else { delete item.width; all.splice(at + (where === 'below'), 0, [item]); }
  change(CONTENT, [...all.flat(), ...list.filter(p => p !== item && (p.side || p.hide))]);
}
function moveIn(area, name, target, after) {
  const list = listOf(area), item = list.find(p => id(p) === name), others = list.filter(p => p !== item);
  if (area !== CONTENT) delete item.side; if (!area) delete item.width;
  others.splice(others.findIndex(p => id(p) === target) + after, 0, item);
  change(area, others);
}
// beside: "left" or "right" for a bar that its module puts beside the content, without a place in the layout.
function beside(n) {
  const main = node(CONTENT);
  if (n.area || n.name === CONTENT || !main || !seen(main) || !seen(n) || field() !== 'width') return '';
  const r = n.e.getBoundingClientRect(), c = main.e.getBoundingClientRect();
  return r.right <= c.left + 1 ? 'left' : r.left >= c.right - 1 ? 'right' : '';
}
// barKey: such a bar belongs to this page only, other pages can have a bar on top.
const barKey = (n, item) => !item.side && beside(n) ? path : keyOf(n.area);
function toSide(name, side) {
  const { area } = node(name), list = listOf(area), key = barKey(node(name), list.find(p => id(p) === name));
  for (const p of list) if (id(p) === name) { p.side = side; if (side) p.width = Math.min(p.width || 2, 6); else delete p.width; } else if (side && p.side === side) { delete p.side; delete p.width; }
  change(area, list, key);
}
// step: one place earlier or later, for the buttons and the keys.
function step(name, by) {
  const { area } = node(name), list = listOf(area), at = list.findIndex(p => id(p) === name), to = at + by;
  if (to < 0 || to >= list.length) return;
  [list[at], list[to]] = [list[to], list[at]];
  change(area, list);
}
function setWidth(name, width, key = field()) {
  const { area } = node(name), list = listOf(area), item = list.find(p => id(p) === name), to = barKey(node(name), item), side = key === 'width' && (item.side ||= beside(node(name))), most = key === 'width' ? rest(list) : COLUMNS, row = !side && area === CONTENT && rows(list, key).find(r => r.includes(item));
  item[key] = Math.max(1, Math.min(width || most, side ? 9 : most));
  const next = row && row[row.indexOf(item) + 1], used = row && row.reduce((n, p) => n + (p === next ? 0 : p[key] || most), 0);
  if (next && most - used > 0) next[key] = most - used;
  for (const p of [item, next]) if (p && p[key] === COLUMNS) delete p[key];
  change(area, list, to);
}

/* show it */
async function apply() {
  const now = ++turn;
  $('undo').disabled = !past.length; $('redo').disabled = !future.length;
  const dirty = JSON.stringify(layout.parts) !== saved;
  $('save').disabled = !dirty; say(dirty ? 'Not saved yet' : '');
  try {
    const { css, cards } = await send(base + '/preview', { path, parts: layout.parts });
    if (now !== turn || !doc) return;
    let style = doc.getElementById('nz-parts');
    if (!style) { style = doc.createElement('style'); style.id = 'nz-parts'; doc.head.append(style); }
    style.textContent = css;
    const box = document.createElement('template'); box.innerHTML = cards;
    const wanted = [...box.content.children], main = doc.querySelector('main:not([hidden])');
    for (const old of doc.querySelectorAll('iframe[data-part]')) if (!wanted.some(w => w.dataset.part === old.dataset.part)) old.remove();
    for (const card of wanted) if (main && ![...doc.querySelectorAll('iframe[data-part]')].some(e => e.dataset.part === card.dataset.part)) {
      const e = doc.importNode(card), url = new URL(e.dataset.ui, location.origin);
      url.searchParams.set('nz-card', '1');
      e.onload = () => { const inner = e.contentDocument; inner.documentElement.dataset.card = ''; inner.head.append(Object.assign(inner.createElement('style'), { textContent: DATA.cardCSS })); e.style.setProperty('--fit', inner.documentElement.offsetHeight + 'px'); };
      e.src = url; main.append(e);
    }
    scan(); draw();
  } catch (error) { say(error.message, 'bad'); }
}
function draw() {
  const item = p => {
    const n = node(id(p)), area = p.in || '', b = document.createElement('button');
    b.type = 'button'; b.textContent = pretty(id(p)); b.dataset.name = id(p);
    if (area) b.dataset.in = '';
    if (p.hide) b.dataset.off = '';
    b.setAttribute('aria-current', picked === id(p));
    b.onclick = () => { pick(id(p)); n?.e.scrollIntoView({ block: 'nearest' }); };
    return b;
  };
  const list = [];
  for (const p of listOf('')) { list.push(item(p)); if (nodes.some(n => n.area === id(p))) list.push(...listOf(id(p)).map(item)); }
  for (const n of nodes) if (n.area && n.area !== CONTENT && !listOf('').some(p => id(p) === n.area) && !list.some(b => b.dataset.name === n.name)) list.push(item({ part: n.name, in: n.area }));
  $('tree').replaceChildren(...list);
  if (picked && !node(picked)) picked = null;
  $('part').hidden = !picked; $('none').hidden = !!picked;
  if (!picked) return;
  const { area } = node(picked), p = listOf(area).find(p => id(p) === picked), bar = p.side || beside(node(picked)), wide = area === CONTENT || bar;
  $('name').textContent = pretty(picked);
  $('l_side').hidden = area && area !== CONTENT || picked === CONTENT; form.side.value = bar;
  $('l_small').hidden = area !== CONTENT; for (const key of ['tablet', 'phone']) form[key].value = p[key] || COLUMNS;
  $('l_width').hidden = !wide || picked === CONTENT; form.width.value = p.width || (p.side ? 2 : bar ? Math.round(node(picked).e.offsetWidth / doc.body.clientWidth * COLUMNS) : rest(listOf(area)));
  $('l_push').hidden = !area || area === CONTENT; form.push.checked = !!p.push;
  $('l_height').hidden = area !== CONTENT; form.height.value = p.height || '';
  $('l_only').hidden = area === CONTENT; form.only.checked = keyOf(area) === path;
  $('hide').textContent = p.ui ? 'Remove' : p.hide ? 'Show' : 'Hide'; $('hide').hidden = picked === CONTENT;
  $('reset').disabled = !(layout.parts[keyOf(area)] || []).some(p => (p.in || '') === area);
}
const pick = name => { picked = name; draw(); };
const hide = () => { const { area } = node(picked), list = listOf(area), p = list.find(p => id(p) === picked); p.ui ? change(area, list.filter(o => o !== p)) : edit(picked, { hide: !p.hide }); };

/* the mouse, inside the page */
function chain(event) { return event.composedPath().map(e => nodes.find(n => n.e === e)).filter(Boolean).reverse(); }
function choose(event) { const all = chain(event), known = all.find(n => n.name === picked); return known || all.find(n => n.name !== CONTENT) || all[0]; }
const near = (list, x, y) => list.map(n => ({ n, r: n.e.getBoundingClientRect() })).map(o => ({ ...o, d: Math.hypot(Math.max(o.r.left - x, 0, x - o.r.right), Math.max(o.r.top - y, 0, y - o.r.bottom)) })).sort((a, b) => a.d - b.d)[0];
function target(name, x, y) {
  const { area } = node(name), others = nodes.filter(n => n.area === area && n.name !== name && seen(n)), width = doc.documentElement.clientWidth, height = doc.defaultView.innerHeight;
  if (!area && width >= 960) {
    if (x < width * .15) return { line: [0, 0, 6, height], go: () => toSide(name, 'left') };
    if (x > width * .85) return { line: [width - 6, 0, 6, height], go: () => toSide(name, 'right') };
  }
  const to = near(others, x, y);
  if (!to) return null;
  const { r, n } = to, flat = others.length > 1 && others.some(o => o !== n && Math.abs(o.e.getBoundingClientRect().top + o.e.getBoundingClientRect().height / 2 - r.top - r.height / 2) < r.height / 2);
  if (area === CONTENT) {
    const small = field() !== 'width'; // only the order, the sizes of the desktop stay
    const part = (x - r.left) / r.width, low = y > r.top + r.height / 2, where = width >= 960 && part < .22 ? 'left' : width >= 960 && part > .78 ? 'right' : low ? 'below' : 'above';
    const line = { left: [r.left - 5, r.top, 4, r.height], right: [r.right + 1, r.top, 4, r.height], above: [r.left, r.top - 5, r.width, 4], below: [r.left, r.bottom + 1, r.width, 4] }[where];
    return { line, go: () => small ? moveIn(area, name, n.name, +low) : moveContent(name, n.name, where) };
  }
  const after = area && flat ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
  return { line: area && flat ? [after ? r.right + 1 : r.left - 5, r.top, 4, r.height] : [r.left, after ? r.bottom - 4 : r.top, r.width, 4], go: () => moveIn(area, name, n.name, +after) };
}
function open() {
  doc = $('view').contentDocument; picked = null; drag = null;
  if (!doc?.body) return;
  // a page that sends the visitor to another one, like the login
  const now = new URL(doc.location.href);
  $('where').value = now.pathname + now.hash;
  const found = pageOf(now.pathname);
  if (!found) {
    doc = null; nodes = []; $('tree').replaceChildren(); $('part').hidden = true; $('none').hidden = false;
    return say('This address is not a page of the app, nothing can be changed here.', 'bad');
  }
  path = $('page').value = found;
  tool = doc.createElement('div'); tool.id = 'nz-tool'; tool.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block';
  const root = tool.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>div{position:fixed;box-sizing:border-box}#hover{border:1px dashed #1f7ae0}#pick{border:2px solid #1f7ae0}#pick b{position:absolute;left:-2px;bottom:100%;background:#1f7ae0;color:#fff;font:600 12px/1.6 sans-serif;padding:0 6px;white-space:nowrap}#pick.in b{bottom:auto;top:0}#line{background:#e0551f}i{position:absolute;right:-7px;top:50%;width:12px;height:36px;margin-top:-18px;background:#1f7ae0;border:2px solid #fff;cursor:ew-resize;pointer-events:auto}[hidden]{display:none}</style><div id="hover" hidden></div><div id="pick" hidden><b></b><i></i></div><div id="line" hidden></div>';
  doc.documentElement.append(tool);
  const get = name => root.getElementById(name), put = (e, x, y, w, h) => { e.hidden = false; e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.width = w + 'px'; e.style.height = h + 'px'; };
  let hover = null, last = 0;
  const place = (e, n) => { const r = n && seen(n) && n.e.getBoundingClientRect(); if (r) put(e, r.x, r.y, r.width, r.height); else e.hidden = true; return r; };
  const paint = () => {
    if (doc !== $('view').contentDocument || !tool.isConnected) return;
    place(get('hover'), hover && hover.name !== picked ? hover : null);
    const n = picked && node(picked), r = place(get('pick'), n);
    if (r) { root.querySelector('b').textContent = pretty(picked); get('pick').className = r.top < 22 ? 'in' : ''; const p = listOf(n.area).find(p => id(p) === picked); root.querySelector('i').hidden = field() === 'width' ? !(n.area === CONTENT || (p?.side || beside(n)) === 'left') || p?.side === 'right' : n.area !== CONTENT; }
    requestAnimationFrame(paint);
  };
  const stop = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  const on = (kind, work) => doc.defaultView.addEventListener(kind, work, { capture: true });
  for (const kind of ['click', 'auxclick', 'submit', 'dragstart', 'mousedown', 'mouseup', 'dblclick', 'contextmenu']) on(kind, stop);
  on('pointerdown', event => {
    stop(event); if (event.button) return;
    const size = event.composedPath()[0] === root.querySelector('i'), twice = !size && event.timeStamp - last < 400, all = chain(event);
    const n = size ? node(picked) : twice && all[all.findIndex(n => n.name === picked) + 1] || choose(event);
    last = event.timeStamp;
    if (!n) return pick(null);
    if (!size) pick(n.name);
    drag = { name: n.name, x: event.clientX, y: event.clientY, size, to: null, moved: false };
    try { doc.documentElement.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
  });
  on('pointermove', event => {
    if (!drag) { hover = event.composedPath()[0] === root.querySelector('i') ? null : choose(event); return; }
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.moved = true;
    if (drag.size) {
      const n = node(drag.name), box = n.area === CONTENT ? node(CONTENT).e : doc.body, s = getComputedStyle(box), column = (box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)) / COLUMNS, left = n.e.getBoundingClientRect().left;
      drag.width = Math.max(1, Math.min(COLUMNS, Math.round((event.clientX - left) / column)));
      const r = n.e.getBoundingClientRect(); put(get('line'), left + drag.width * column, r.top, 4, r.height);
      return;
    }
    if (drag.name === CONTENT) return;
    drag.to = target(drag.name, event.clientX, event.clientY);
    drag.to ? put(get('line'), ...drag.to.line) : get('line').hidden = true;
    const edge = 50, high = doc.defaultView.innerHeight;
    if (event.clientY < edge) doc.defaultView.scrollBy(0, -20); else if (event.clientY > high - edge) doc.defaultView.scrollBy(0, 20);
  });
  const end = event => { stop(event); const d = drag; drag = null; get('line').hidden = true; if (!d?.moved || event.type === 'pointercancel') return; d.size ? d.width && setWidth(d.name, d.width) : d.to?.go(); };
  on('pointerup', end); on('pointercancel', end); on('keydown', keys);
  scan(); paint(); apply();
  if (layout.pages[path] || DATA.grids?.[path]) say('This page is a grid of cards. Change it in “Cards and theme”.', 'bad');
}
function keys(event) {
  const ctrl = event.ctrlKey || event.metaKey, key = event.key.toLowerCase(), typing = /^(input|select|textarea)$/i.test(event.target.localName || '') && event.view === window;
  if (ctrl && key === 's') { event.preventDefault(); return $('save').click(); }
  if (typing) return;
  if (ctrl && key === 'z') { event.preventDefault(); return back(event.shiftKey); }
  if (event.view !== window) { if (key === 'tab') return; event.preventDefault(); event.stopImmediatePropagation(); }
  if (!picked) return;
  if (key === 'escape') { const { area } = node(picked); return pick(area && area !== CONTENT ? area : null); }
  if (key === 'delete' && picked !== CONTENT) { event.preventDefault(); return hide(); }
  const by = { arrowleft: -1, arrowup: -1, arrowright: 1, arrowdown: 1 }[key];
  if (!by || picked === CONTENT || event.target.closest?.('#tree') && !event.shiftKey && !event.altKey) return;
  event.preventDefault();
  if (event.shiftKey) { if (field() === 'width' ? !$('l_width').hidden : !$('l_small').hidden) setWidth(picked, +form[field()].value + by); } else step(picked, by);
}
function back(forward) {
  const from = forward ? future : past, to = forward ? past : future;
  if (!from.length) return;
  to.push(JSON.stringify(layout.parts)); layout.parts = JSON.parse(from.pop()); apply();
}

/* around it */
function size() {
  const stage = $('stage'), scale = Math.min(1, (stage.clientWidth - 24) / screen), view = $('view');
  view.style.width = screen + 'px'; view.style.height = (stage.clientHeight - 24) / scale + 'px'; view.style.transform = `scale(${scale}) translateX(-50%)`;
  for (const b of document.querySelectorAll('[data-screen]')) b.setAttribute('aria-pressed', +b.dataset.screen === screen);
}
function show(address) {
  const url = new URL(address, location.origin);
  if (url.origin !== location.origin) return say('Only pages of this app.', 'bad');
  $('open').href = url.pathname + url.search + url.hash;
  url.searchParams.set(DATA.edit, Date.now()); // another value: a page with the same address loads again
  doc = null; // no changes until the new page is here
  $('view').src = url;
}
const pages = [...new Set(DATA.components.map(c => c.path))].sort();
// pageOf: "/p/lamp" -> "/p/:slug", the exact address first, like the router.
const order = p => p.replaceAll(':', '\0');
function pageOf(address) {
  const fits = p => new RegExp('^' + p.split('/').map(s => s[0] === ':' ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '$').test(address);
  return pages.includes(address) ? address : pages.filter(fits).sort((a, b) => order(a) < order(b) ? 1 : -1)[0];
}
$('page').replaceChildren(...pages.map(p => new Option(p, p)));
$('page').onchange = () => { path = $('page').value; localStorage.nzLayoutPage = path; $('where').value = path; path.includes(':') ? (say('Write a real address in the box beside it and press Enter.', 'bad'), $('where').focus()) : show(path); };
$('where').onkeydown = event => { if (event.key === 'Enter') show($('where').value); };
$('view').onload = open;
$('cards').href = base + '/cards';
for (const b of document.querySelectorAll('[data-screen]')) b.onclick = () => { screen = +b.dataset.screen; size(); };
new ResizeObserver(size).observe($('stage'));
$('find').oninput = () => {
  const find = $('find').value.toLowerCase(), found = DATA.components.filter(c => c.ui && !c.path.includes(':') && c.path !== path && (c.path + c.module).toLowerCase().includes(find));
  $('list').replaceChildren(...found.map(c => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c.path; b.title = c.module; b.onclick = () => { const list = listOf(CONTENT); if (list.some(p => id(p) === c.path)) return pick(c.path); list.push({ ui: c.path, in: CONTENT }); picked = null; change(CONTENT, list); }; return b; }));
};
form.side.onchange = () => toSide(picked, form.side.value);
for (const key of ['width', 'tablet', 'phone']) form[key].onchange = () => setWidth(picked, +form[key].value, key);
form.push.onchange = () => edit(picked, { push: form.push.checked });
form.height.onchange = () => edit(picked, { height: form.height.value.trim() });
form.only.onchange = () => {
  const { area } = node(picked), list = listOf(area);
  if (form.only.checked) change(area, list, path); else { change(area, [], path); }
};
$('part').onsubmit = event => event.preventDefault();
$('before').onclick = () => step(picked, -1); $('after').onclick = () => step(picked, 1); $('hide').onclick = hide;
$('reset').onclick = () => { const { area } = node(picked); change(area, []); };
$('undo').onclick = () => back(false); $('redo').onclick = () => back(true);
addEventListener('keydown', keys);
$('save').onclick = async () => {
  try { const data = await send(base, { ...layout, version }); version = data.version; live = data.live; saved = JSON.stringify(layout.parts); apply(); say('Saved', 'good'); } catch (error) { say(error.message, 'bad'); }
};
addEventListener('beforeunload', event => { if (JSON.stringify(layout.parts) !== saved) event.preventDefault(); });
setInterval(async () => {
  if (document.hidden) return;
  try { const r = await fetch(base + '/version'), now = r.ok ? await r.text() : live; if (now !== live) { if (JSON.stringify(layout.parts) === saved) location.reload(); else { live = now; say('The file or the app changed. Save or reload.', 'bad'); } } } catch { /* the app starts again */ }
}, 1000);
$('find').oninput(); size();
const before = localStorage.nzLayoutPage;
path = pages.includes(before) ? before : pages.find(p => !p.includes(':')) || '/'; $('page').value = path; $('page').onchange();
