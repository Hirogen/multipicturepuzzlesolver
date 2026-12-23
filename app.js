// The page: photos, gaps, results. All measuring is done by engine.js in a worker.
{
const $ = i => document.getElementById(i), cv = $('cv'), cx = cv.getContext('2d');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// ---------- worker ----------
const wk = new Worker(URL.createObjectURL(new Blob(['const E=(' + engine + ')();onmessage=e=>{const{id,f,a}=e.data;try{const r=f==="search"?E.search(a[0],a[1],p=>postMessage({p})):E[f](...a);postMessage({id,r},f==="pieces"&&r.img?[r.img.data.buffer]:[])}catch(x){postMessage({id,x:x.message||"error"})}}'], { type: 'text/javascript' })));
let nid = 0, prog = null; const wait = {};
wk.onmessage = e => { const d = e.data; if ('p' in d) return prog?.(d.p); const w = wait[d.id]; delete wait[d.id]; d.x ? w[1](Error(d.x)) : w[0](d.r); };
wk.onerror = e => { e.preventDefault(); for (const k in wait) { wait[k][1](Error('worker')); delete wait[k]; } };
const send = (f, a, move = []) => new Promise((y, n) => { wait[++nid] = [y, n]; wk.postMessage({ id: nid, f, a }, move); });

// ---------- state ----------
let photos = [], gaps = [], used = [], count = 1000, act = null, seq = 1, demo = false;
let V = { s: 1, x: 0, y: 0 }, mode = 'tap', cor = [], drag = null, hot = null, busy = false;
const puzzle = () => photos.find(p => p.role === 'puzzle'), usable = p => !!p && (!!p.quad || p.p.length >= 5), loose = () => photos.filter(p => p.role === 'pieces');
const label = p => p.role === 'puzzle' ? 'Puzzle' : 'Photo ' + (loose().indexOf(p) + 1), byId = id => photos.find(p => p.id === id);
const total = () => photos.reduce((a, p) => a + (p.p?.length || 0), 0) - usedKeys().length;
const say = t => { $('say').textContent = t; };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// Used pieces are remembered by position, because numbers change when the detection setting changes.
const usedKeys = () => used.map(u => { const p = byId(u.id); if (!p?.p) return null; const i = p.p.findIndex(q => Math.hypot(q.X - u.X, q.Y - u.Y) < p.len * .3); return i < 0 ? null : u.id + ':' + i; }).filter(Boolean);

// ---------- keep the photos if the phone reloads the page ----------
const db = new Promise(y => { try { const r = indexedDB.open('puzzle-gap-finder', 1); r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('meta'); }; r.onsuccess = () => y(r.result); r.onerror = () => y(null); } catch { y(null); } });
const tx = async (store, fn) => { const d = await db; if (!d || demo) return; return new Promise(y => { try { const t = d.transaction(store, 'readwrite'), r = fn(t.objectStore(store)); t.oncomplete = () => y(r?.result); t.onerror = t.onabort = () => y(); } catch { y(); } }); };
// Plain bytes instead of the file itself: Safari can refuse to store files.
const keep = async p => { if (demo) return; const data = await p.file.arrayBuffer(); return tx('photos', s => s.put({ id: p.id, role: p.role, data, type: p.file.type, quad: p.userQuad, thr: p.userThr })); };
const keepMeta = () => tx('meta', s => s.put({ count, used, gaps: gaps.map(g => ({ name: g.name, at: g.at })) }, 'state'));

// ---------- photos ----------
// Focal length in 35 mm terms from the photo's EXIF data. Phones' main cameras are about 26 mm.
async function focal(file) {
  try {
    const v = new DataView(await file.slice(0, 131072).arrayBuffer()); if (v.getUint16(0) !== 0xFFD8) return 26;
    for (let o = 2; o < v.byteLength - 12;) {
      const m = v.getUint16(o), n = v.getUint16(o + 2); if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = i => v.getUint16(t + i, le), u32 = i => v.getUint32(t + i, le);
        const find = (ifd, tag) => { for (let i = 0; i < u16(ifd); i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return e + 8; } };
        const x = find(u32(4), 0x8769), k = x && find(u32(x), 0xA405), f = k ? u16(k) : 0; return f >= 10 && f <= 200 ? f : 26;
      }
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break; o += 2 + n;
    }
  } catch { /* no usable data */ }
  return 26;
}
async function open(src, cap) { // file -> canvas, small enough for a phone's memory
  const u = URL.createObjectURL(src), i = new Image(); try { i.src = u; await i.decode(); const w = i.naturalWidth, h = i.naturalHeight, k = Math.min(1, cap / Math.max(w, h), Math.sqrt(12.6e6 / (w * h))), c = el('canvas', { width: Math.round(w * k), height: Math.round(h * k) }); c.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0, c.width, c.height); return c; } finally { URL.revokeObjectURL(u); }
}
// Straightened pictures are kept as JPEG. Only the last few are unpacked.
const cache = new Map();
async function picture(p) { let c = cache.get(p.id); cache.delete(p.id); if (!c) c = await open(p.view, 5000); cache.set(p.id, c); for (const [k, v] of cache) { if (cache.size <= 3) break; if (k === act?.id || k === p.id || k === puzzle()?.id) continue; cache.delete(k); v.width = v.height = 0; } return c; }
async function analyse(p) {
  const c = await open(p.file, p.role === 'puzzle' ? 4096 : 3000), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, f = (p.mm ||= await focal(p.file)) / 43.27 * Math.hypot(w, h);
  const a = { data: d, w, h, f, thr: p.userThr, quad: p.userQuad?.map(q => [q[0] * w, q[1] * h]) }; if (p.role === 'puzzle') a.count = count; else a.size = [29.7, 21];
  const r = await send(p.role === 'puzzle' ? 'puzzle' : 'pieces', [p.id, a], [d.buffer]); let v = c;
  if (r.img) { v = el('canvas', { width: r.img.w, height: r.img.h }); v.getContext('2d').putImageData(new ImageData(r.img.data, r.img.w, r.img.h), 0, 0); c.width = c.height = 0; }
  p.view = await new Promise(y => v.toBlob(y, 'image/jpeg', .92)); cache.delete(p.id); cache.set(p.id, v);
  Object.assign(p, { p: r.p, len: r.len, thr: r.thr, tilt: r.tilt, w: v.width, h: v.height, T: r.T, quad: r.quad, raw: [w, h] });
  p.thumb = el('canvas', { width: 160, height: 108 }); const k = Math.max(160 / v.width, 108 / v.height); p.thumb.getContext('2d').drawImage(v, 80 - v.width * k / 2, 54 - v.height * k / 2, v.width * k, v.height * k);
}
async function work(text, fn) { if (busy) return; busy = true; say(text); state(); try { return await fn(); } finally { busy = false; state(); } }

async function add(files, role) {
  files = [...files]; if (!files.length) return; const bad = [];
  if (demo) await wipe();
  await work('Opening the photo…', async () => {
    $('start').hidden = true; $('work').hidden = false;
    for (const [i, file] of files.entries()) {
      say(role === 'puzzle' ? 'Looking for the puzzle…' : files.length > 1 ? `Finding the pieces, photo ${i + 1} of ${files.length}…` : 'Finding the pieces…');
      const p = { id: 'p' + Date.now().toString(36) + seq++, role, file, mm: file.mm };
      try { await analyse(p); } catch (x) { console.error(x); bad.push(file.name || 'photo'); continue; }
      if (role === 'puzzle') { const o = puzzle(); if (o) await drop(o); gaps = []; $('res').replaceChildren(); photos.unshift(p); } else photos.push(p);
      await keep(p); await show(p);
    }
    keepMeta();
  });
  if (!photos.length) { $('start').hidden = false; $('work').hidden = true; }
  if (bad.length) { say(`${bad.length === 1 ? 'This photo' : bad.length + ' photos'} couldn’t be opened. Save as JPEG and try again.`); if (!photos.length) alert('This photo couldn’t be opened. Save it as JPEG and try again.'); } else hint();
}
async function drop(p) { photos = photos.filter(q => q !== p); used = used.filter(u => u.id !== p.id); cache.delete(p.id); await send('drop', [p.id]); await tx('photos', s => s.delete(p.id)); }
async function wipe() { for (const p of photos) cache.delete(p.id); await tx('photos', s => s.clear()); await tx('meta', s => s.clear()); photos = []; gaps = []; used = []; act = null; hot = null; mode = 'tap'; demo = false; await send('reset', []); $('res').replaceChildren(); $('start').hidden = false; $('work').hidden = true; state(); }
async function redo(p, text) { // after a changed setting
  await work(text, async () => { try { await analyse(p); } catch (x) { console.error(x); if (!p.userQuad) throw x; p.userQuad = null; await analyse(p); say('Those corners didn’t work. Tap them again.'); p.failed = true; } if (p.role === 'puzzle') gaps = []; for (const g of gaps) g.r = null; $('res').replaceChildren(); keep(p); keepMeta(); await show(p); });
  if (p.failed) p.failed = false; else hint();
}

// ---------- what to do next ----------
function hint() {
  const p = puzzle(), n = total();
  if (!p) return say('Add a photo of the whole puzzle.');
  if (!p.quad && mode !== 'cor' && !p.asked) { p.asked = usable(p); if (act !== p) return say('Open the puzzle photo and tap its 4 outer corners.'); mode = 'cor'; cor = []; state(); return say('The puzzle’s border wasn’t found. Tap its 4 outer corners, zooming in for accuracy.'); }
  if (mode === 'cor') return;
  if (act?.role === 'pieces' && !act.p.length) return say('No loose pieces found here. Try the piece detection slider below.');
  if (p.len && p.len < 45) return say(`This puzzle photo is too small to measure: only ${Math.round(p.len)} pixels per piece. Use the original photo from your camera.`);
  if (!gaps.length) return say(act === p ? 'Tap a gap to mark it. You can mark several.' : `${plural(act?.p.length || 0, 'loose piece')} found here. Now open the puzzle and tap the gaps.`);
  if (!n) return say('Now add photos of the loose pieces.');
  say(`Ready: ${plural(gaps.length, 'gap')}, ${plural(n, 'loose piece')}.`);
}
function state() {
  const p = puzzle(), n = total(), free = !busy && usable(p); $('go').disabled = !free || !gaps.length || n < 1; $('go').textContent = gaps.length > 1 ? `Find pieces for ${gaps.length} gaps` : 'Find the piece';
  $('reset').hidden = !photos.length; $('boxm').setAttribute('aria-pressed', mode === 'box'); $('boxm').hidden = act?.role !== 'puzzle'; $('cor').textContent = mode === 'cor' ? 'Cancel' : 'Tap 4 corners';
  $('strip').replaceChildren(...photos.map(q => { const b = el('button', { className: 'ph', onclick: () => { if (busy) return; mode = 'tap'; hot = null; show(q).then(hint); } }, q.thumb || '', label(q) + (q.role === 'pieces' ? ` (${q.p?.length ?? '…'})` : '')); b.setAttribute('aria-pressed', q === act); return b; }), adder());
  $('chips').replaceChildren(...gaps.map(g => el('button', { textContent: `Gap ${g.name}  ✕`, ariaLabel: `Remove gap ${g.name}`, disabled: busy, onclick: () => { gaps = gaps.filter(o => o !== g); $('gap' + g.name)?.remove(); keepMeta(); state(); draw(); hint(); } }))); $('chips').hidden = !gaps.length;
  if (act) { const z = act.role === 'puzzle'; $('sett').textContent = z ? 'Puzzle photo' : label(act); $('setcount').hidden = $('repl').hidden = !z; $('del').hidden = z; $('thr').value = act.thr ?? 90; $('corl').textContent = z ? 'Corners of the puzzle' : 'Straighten';
    $('corp').textContent = z ? act.quad ? `Found and straightened${act.tilt > 1 ? ` (the phone was tilted ${Math.round(act.tilt)}°)` : ''}. If the edge of the puzzle looks crooked, tap its 4 outer corners yourself.` : 'Not found yet. Tap the 4 outer corners of the puzzle.' : (act.userQuad ? 'Straightened with the A4 sheet.' : act.tilt > .7 ? `Straightened automatically (the phone was tilted about ${Math.round(act.tilt)}°).` : act.p?.length < 5 ? 'Too few pieces to correct a tilted photo.' : 'This photo was taken from straight above.') + ' For few pieces it’s surer with an A4 sheet lying next to them: tap its 4 corners.'; }
  for (const i of document.querySelectorAll('.count')) i.value = count; for (const i of ['reset', 'boxm', 'cor', 'thr', 'del']) $(i).disabled = busy; for (const i of document.querySelectorAll('.add,.count')) i.disabled = busy;
}
const adder = () => { const i = el('input', { type: 'file', accept: 'image/*', multiple: true, className: 'add' }); i.dataset.role = 'pieces'; return el('label', { className: 'file' }, loose().length ? '+ More pieces' : '+ Add loose pieces', i); };

// ---------- picture area ----------
let shown = null;
async function show(p, spot) { act = p; shown = await picture(p); state(); spot ? look(spot.x, spot.y, spot.r) : fit(); }
function fit() { const r = cv.getBoundingClientRect(); if (!act || !r.width) return; const s = Math.min(r.width / act.w, r.height / act.h); V = { s, x: (r.width - act.w * s) / 2, y: (r.height - act.h * s) / 2 }; draw(); }
function look(x, y, r) { const b = cv.getBoundingClientRect(), s = Math.min(b.width, b.height) / (2 * r); V = { s, x: b.width / 2 - x * s, y: b.height / 2 - y * s }; draw(); }
function draw() {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1, w = Math.round(r.width * d), h = Math.round(r.height * d); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, w, h); if (!act || !shown?.width) return; cx.setTransform(d * V.s, 0, 0, d * V.s, d * V.x, d * V.y);
  const raw = mode === 'cor' && act.T; cx.drawImage(shown, 0, 0); const u = 1 / V.s, L = act.len || 60, gone = new Set(usedKeys()); cx.lineJoin = 'round'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  const text = (t, x, y, f, c = '#1d1710', o = '#fff') => { cx.font = `700 ${f}px sans-serif`; cx.lineWidth = f * .28; cx.strokeStyle = o; cx.strokeText(t, x, y); cx.fillStyle = c; cx.fillText(t, x, y); };
  if (!raw) act.p?.forEach((p, i) => {
    const h = hot && hot.id === act.id && hot.i === i, g = gone.has(act.id + ':' + i); cx.beginPath(); p.pts.forEach((q, j) => cx[j ? 'lineTo' : 'moveTo'](q[0], q[1])); cx.closePath(); cx.lineWidth = (h ? 5 : 1.6) * u; cx.strokeStyle = h ? '#1238c4' : g ? '#8a8a8a' : p.touch ? '#ff5a1f' : '#16c1ff'; if (h || g) { cx.fillStyle = h ? '#1238c440' : '#00000080'; cx.fill(); } cx.stroke();
    text(g ? '✓' : i + 1, p.X, p.Y, Math.max((h ? 17 : 12) * u, L * .2)); });
  if (act.role === 'puzzle') for (const g of gaps) {
    cx.fillStyle = '#e0132f'; const s = Math.max(2.4 * u, L * .025); for (const q of g.pts || []) cx.fillRect(q[0] - s / 2, q[1] - s / 2, s, s);
    if (g.at.x0 != null) { cx.strokeStyle = '#e0132f'; cx.lineWidth = 2 * u; cx.setLineDash([9 * u, 6 * u]); cx.strokeRect(g.at.x0, g.at.y0, g.at.x1 - g.at.x0, g.at.y1 - g.at.y0); cx.setLineDash([]); } text(g.name, g.x, g.y, Math.max(17 * u, L * .42), '#fff', '#e0132f'); }
  if (drag?.box) { const b = drag.box; cx.strokeStyle = '#e0132f'; cx.lineWidth = 2.5 * u; cx.setLineDash([9 * u, 6 * u]); cx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); cx.setLineDash([]); }
  if (mode === 'cor') cor.forEach(q => { cx.beginPath(); cx.arc(q[0], q[1], 9 * u, 0, 7); cx.lineWidth = 3 * u; cx.strokeStyle = '#fff'; cx.fillStyle = '#e0132f'; cx.fill(); cx.stroke(); });
}
const zoom = (f, x, y) => { const r = cv.getBoundingClientRect(); x ??= r.width / 2; y ??= r.height / 2; const s = Math.max(.02, Math.min(12, V.s * f)); f = s / V.s; V = { s, x: x - (x - V.x) * f, y: y - (y - V.y) * f }; draw(); };
$('zin').onclick = () => zoom(1.6); $('zout').onclick = () => zoom(1 / 1.6); $('zfit').onclick = fit;
cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });

const pt = new Map(), at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, toI = p => [(p[0] - V.x) / V.s, (p[1] - V.y) / V.s];
const two = () => { const [a, b] = [...pt.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pt.set(e.pointerId, at(e)); drag = pt.size === 1 ? { p: at(e), i: toI(at(e)), v: { ...V } } : { ...two(), v: { ...V }, multi: true }; };
cv.onpointermove = e => {
  if (!pt.has(e.pointerId) || !drag) return; pt.set(e.pointerId, at(e));
  if (pt.size > 1) { const t = two(), s = Math.max(.02, Math.min(12, drag.v.s * t.d / drag.d)), g = s / drag.v.s; V = { s, x: t.m[0] - (drag.m[0] - drag.v.x) * g, y: t.m[1] - (drag.m[1] - drag.v.y) * g }; return draw(); }
  if (drag.multi) return; const p = at(e); if (!drag.moved && Math.hypot(p[0] - drag.p[0], p[1] - drag.p[1]) < 9) return; drag.moved = true;
  if (mode === 'box' && act.role === 'puzzle') { const q = toI(p), i = drag.i; drag.box = { x0: Math.min(q[0], i[0]), x1: Math.max(q[0], i[0]), y0: Math.min(q[1], i[1]), y1: Math.max(q[1], i[1]) }; } else V = { ...V, x: drag.v.x + p[0] - drag.p[0], y: drag.v.y + p[1] - drag.p[1] };
  draw(); };
cv.onpointercancel = e => { pt.delete(e.pointerId); drag = pt.size ? { multi: true, ...two0() } : null; draw(); };
const two0 = () => ({ d: 1, m: [0, 0], v: { ...V } });
cv.onpointerup = async e => {
  if (!pt.delete(e.pointerId)) return; const s = drag; if (pt.size) { drag = { multi: true, ...two0() }; return; } drag = null; if (!s || s.multi || busy || !act) return draw();
  if (s.box) { mode = 'tap'; state(); return mark(s.box); } if (s.moved) return;
  if (mode === 'cor') { cor.push(s.i); draw(); if (cor.length < 4) return say(`Corner ${cor.length} of 4 marked.`); return corners(); }
  if (act.role === 'puzzle') return mark({ x: s.i[0], y: s.i[1] });
};
function corners() { // back to the photo as it was taken, as a share of its size
  const p = act, T = p.T, inv = m => { const [a, b, c, d, e, f, g, h, i] = m; return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]; }, I = T && inv(T);
  p.userQuad = cor.map(([x, y]) => { if (I) { const z = I[6] * x + I[7] * y + I[8];[x, y] = [(I[0] * x + I[1] * y + I[2]) / z, (I[3] * x + I[4] * y + I[5]) / z]; } return [x / p.raw[0], y / p.raw[1]]; }); mode = 'tap'; cor = []; redo(p, 'Straightening…');
}

// ---------- gaps ----------
const nextName = () => { for (let i = 0; ; i++) { const n = (i > 25 ? String.fromCharCode(64 + (i / 26 | 0)) : '') + String.fromCharCode(65 + i % 26); if (!gaps.some(g => g.name === n)) return n; } };
async function mark(a, name) {
  if (!usable(puzzle())) return hint(); const r = await send('edge', [a]); if (r.pts.length < 30) { draw(); return say('No gap edge found there. Tap on bare board next to finished pieces.'); }
  if (!name && r.closed && gaps.some(g => g.closed && Math.hypot(g.x - r.x, g.y - r.y) < puzzle().len * .3)) { draw(); return say('This gap is already marked.'); }
  gaps.push({ name: name || nextName(), at: a, ...r }); if (!name) { keepMeta(); state(); draw(); total() ? say(`${r.closed ? 'Gap marked.' : 'Marked. This gap is open on some sides, so expect several candidates.'} Mark more, or press “Find”.`) : hint(); }
}
async function find() {
  $('res').replaceChildren(); hot = null; mode = 'tap';
  await work('Measuring…', async () => { const skip = usedKeys(); for (const [i, g] of gaps.entries()) { prog = p => say(`Measuring gap ${g.name}… ${Math.round((i + p) / gaps.length * 100)}%`); g.r = await send('search', [g.at, skip]); } prog = null; });
  for (const g of gaps) g.v = verdict(g); const o = [...gaps].sort((a, b) => a.v.rank - b.v.rank || (a.r.hits[0]?.sc ?? 99) - (b.r.hits[0]?.sc ?? 99));
  for (const g of o) $('res').append(await card(g)); const sure = o.filter(g => g.v.rank < 1).length; say(sure ? `Done. ${sure} of ${plural(gaps.length, 'gap')} with a clear match.` : 'Done. No clear match, see the candidates below.'); $('res').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
const nameOf = h => { const p = byId(h.id); return p.role === 'puzzle' ? `piece ${h.i + 1} on the puzzle photo` : `piece ${h.i + 1} in ${label(p).toLowerCase()}`; }, cap = t => t[0].toUpperCase() + t.slice(1);
function verdict(g) { // rank: 0 sure ... 3 nothing
  const h = g.r.hits, a = h[0], b = h[1], open = !g.closed && g.r.cov < .75, alone = !b || b.sc > a?.sc * 1.45 && b.sc > a.sc + .35;
  if (!a) return { rank: 3, n: 0, t: 'No loose pieces to compare', w: 'Add photos of loose pieces first.' };
  if (a.sc < 1.35 && alone) return { rank: open ? .5 : 0, n: open ? 3 : 2, t: 'Try ' + nameOf(a), w: open ? 'It fits clearly best, but this gap is open on some sides. Check the picture too.' : 'Its outline follows the gap closely, and no other piece comes near.' };
  if (a.sc < 1.35) return { rank: 1, n: open ? 6 : 4, t: 'Several pieces could fit', w: open ? 'This gap is open on some sides, so more than one outline fits. Best guess first.' : 'More than one outline comes close. Best guess first.' };
  if (a.sc < 1.9) return { rank: 2, n: 4, t: 'Maybe ' + nameOf(a), w: 'Close, but not a clear match.' };
  return { rank: 3, n: 2, t: 'No match in your photos', w: `None of the ${g.r.n} loose pieces fits. The right one is probably in a photo you haven’t added. The nearest are shown for comparison.` };
}
async function card(g) {
  const list = el('div', { className: 'list' }), sec = el('section', { className: 'gap', id: 'gap' + g.name }, el('h2', { textContent: `Gap ${g.name}: ${g.v.t[0].toLowerCase() + g.v.t.slice(1)}` }), el('p', { textContent: g.v.w }), list), base = await picture(puzzle());
  for (const h of g.r.hits.slice(0, g.v.n)) {
    const c = el('canvas', { width: 420, height: 420 }), p = byId(h.id); await preview(c, base, h, p); let t = Math.round(h.rot * 180 / Math.PI) % 360; if (t > 180) t -= 360; if (t < -180) t += 360;
    const also = h.also.map(([id, i]) => nameOf({ id, i }));
    list.append(el('div', { className: 'hit' }, c, el('p', {}, el('b', { textContent: cap(nameOf(h)) }), `${Math.abs(t) < 4 ? 'Already the right way round' : `Turn ${Math.abs(t)}° ${t > 0 ? 'right' : 'left'}`}. Shape ${h.rms.toFixed(1)}% off, colour ${h.col < 9 ? 'matches' : h.col < 18 ? 'is similar' : 'differs'}.${also.length ? ` Also ${also.join(', ')}.` : ''}`),
      el('button', { textContent: 'Show piece', onclick: async () => { hot = { id: h.id, i: h.i }; mode = 'tap'; const q = p.p[h.i]; await show(p, { x: q.X, y: q.Y, r: p.len * 3 }); say(`${cap(nameOf(h))}, for gap ${g.name}.`); $('stage').scrollIntoView({ block: 'start', behavior: 'smooth' }); } }),
      el('button', { textContent: 'It fits', onclick: () => { const q = p.p[h.i]; used.push({ id: h.id, X: q.X, Y: q.Y }); for (const [id, i] of h.also) { const o = byId(id).p[i]; used.push({ id, X: o.X, Y: o.Y }); } gaps = gaps.filter(o => o !== g); sec.replaceChildren(el('h2', { textContent: `Gap ${g.name} is filled` }), el('p', { textContent: `${cap(nameOf(h))} won’t be suggested again.` })); keepMeta(); state(); draw(); } })));
  }
  return sec;
}
async function preview(c, base, h, ph) { // the loose piece laid into the gap
  const g = c.getContext('2d'), P = puzzle(), p = ph.p[h.i], s = c.width / (P.len * 2.3), k = P.len / ph.len * h.k, img = await picture(ph); g.setTransform(s, 0, 0, s, c.width / 2 - h.x * s, c.height / 2 - h.y * s); g.drawImage(base, 0, 0);
  g.translate(h.x, h.y); g.rotate(h.rot); g.scale(k, k); g.translate(-p.X, -p.Y); g.beginPath(); p.pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0] + .5, q[1] + .5)); g.closePath(); g.save(); g.clip(); g.drawImage(img, 0, 0); g.restore(); g.lineWidth = 2 / (s * k); g.strokeStyle = '#1238c4'; g.stroke();
}

// ---------- controls ----------
document.addEventListener('change', e => {
  const t = e.target; if (t.matches('.add')) { const f = [...t.files]; t.value = ''; add(f, t.dataset.role); }
  if (t.matches('.count')) { const n = Math.round(+t.value); if (!(n >= 12 && n <= 20000) || n === count) { t.value = count; return; } count = n; keepMeta(); const p = puzzle(); if (p) redo(p, 'Measuring the puzzle again…'); else state(); }
});
$('go').onclick = find;
$('boxm').onclick = () => { mode = mode === 'box' ? 'tap' : 'box'; state(); draw(); mode === 'box' ? say('Drag a box around one gap. Only the edge inside the box is compared.') : hint(); };
$('cor').onclick = () => { mode = mode === 'cor' ? 'tap' : 'cor'; cor = []; state(); fit(); if (mode === 'cor') { say(act.role === 'puzzle' ? 'Tap the 4 outer corners of the puzzle. Zoom in first with + for accuracy.' : 'Tap the 4 corners of the A4 sheet. Zoom in first with + for accuracy.'); $('stage').scrollIntoView({ block: 'start' }); } else hint(); };
let tm; $('thr').oninput = () => { clearTimeout(tm); const p = act, v = +$('thr').value; tm = setTimeout(() => { if (busy) return; p.userThr = v; redo(p, 'Finding the pieces…'); }, 350); };
$('del').onclick = async () => { const p = act; if (busy || !confirm(`Remove ${label(p).toLowerCase()} and its pieces?`)) return; await drop(p); $('res').replaceChildren(); for (const g of gaps) g.r = null; keepMeta(); await show(photos[0]); hint(); };
$('reset').onclick = async () => { if (busy || (!demo && !confirm('Remove all photos and start over?'))) return; await wipe(); };
$('demo').onclick = example;
async function example() {
  await work('Drawing the example…', async () => { await new Promise(r => setTimeout(r, 30)); demo = true; const S = samplePuzzle({ seed: 21, N: 12, K: 9 }), out = S.holes(6, [2, 2]), list = S.shuffle([...out]), n = list.length >> 1, o = { tau: .1 }; count = 108;
    const shots = [['puzzle', S.boardPhoto(out, { ...o, tilt: [4, -2] })], ['pieces', S.loosePhoto(list.slice(0, n), { ...o, tilt: [-3, 4], cols: 3 })], ['pieces', S.loosePhoto(list.slice(n), { ...o, tilt: [2, -5], cols: 3, s: 200 })]]; $('start').hidden = true; $('work').hidden = false;
    for (const [role, c] of shots) { const file = await new Promise(y => c.toBlob(y, 'image/jpeg', .92)), p = { id: 'demo' + seq++, role, file, mm: c.focal / Math.hypot(c.width, c.height) * 43.27 }; await analyse(p); photos.push(p); await show(p); }
    await show(puzzle()); const p = puzzle(), via = ([x, y]) => { const T = p.T, z = T[6] * x + T[7] * y + T[8]; return { x: (T[0] * x + T[1] * y + T[2]) / z, y: (T[3] * x + T[4] * y + T[5]) / z }; };
    for (const q of out.slice(-2)) await mark(via(shots[0][1].to([q[0] + 1.5, q[1] + 1.5])), nextName()); draw(); });
  say('An example with two gaps marked. Press “Find”, or tap more gaps.');
}
new ResizeObserver(() => act && fit()).observe($('stage'));

// ---------- start, with the photos from last time ----------
async function restore() {
  const rows = await tx('photos', s => s.getAll()), m = await tx('meta', s => s.get('state')); if (m) { count = m.count; } if (!rows?.length) return state();
  // If opening them crashed the page last time, ask before trying again
  let crashed = false; try { crashed = localStorage.opening === '1'; localStorage.opening = '1'; } catch { /* storage blocked */ }
  if (crashed && !confirm('Open your photos from last time?')) { await wipe(); localStorage.removeItem('opening'); return; }
  rows.sort((a, b) => (b.role === 'puzzle') - (a.role === 'puzzle') || (a.id < b.id ? -1 : 1)); $('start').hidden = true; $('work').hidden = false;
  await work('Opening your photos…', async () => { for (const [i, r] of rows.entries()) { say(`Opening your photos, ${i + 1} of ${rows.length}…`); const p = { id: r.id, role: r.role, file: new Blob([r.data], { type: r.type }), userQuad: r.quad, userThr: r.thr }; try { await analyse(p); photos.push(p); await show(p); } catch (x) { console.error(x); } } used = m?.used || []; if (puzzle()) { await show(puzzle()); if (usable(puzzle())) for (const g of m?.gaps || []) await mark(g.at, g.name); draw(); } });
  try { localStorage.removeItem('opening'); } catch { /* storage blocked */ } if (photos.length) hint(); else await wipe();
}
const ready = restore();

// For the tests
window.__t = { ready, add, find, mark, get photos() { return photos; }, get gaps() { return gaps; }, get busy() { return busy; }, get used() { return used; }, screen: (x, y) => { const r = cv.getBoundingClientRect(); return [r.left + V.x + x * V.s, r.top + V.y + y * V.s]; } };
}
