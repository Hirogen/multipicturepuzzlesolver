// The page: photos, the marked area, results. All measuring is done by engine.js in workers.
{
const $ = i => document.getElementById(i), cv = $('cv'), cx = cv.getContext('2d');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// ---------- workers: one keeps the photos and matches, the others help to find pieces ----------
const code = URL.createObjectURL(new Blob(['const E=(' + engine + ')();onmessage=e=>{const{id,f,a}=e.data;try{postMessage({id,r:f==="search"?E.search(...a,p=>postMessage({p})):E[f](...a)})}catch(x){postMessage({id,x:x.message||"error"})}}'], { type: 'text/javascript' }));
let nid = 0, prog = null;
function helper() {
  const w = new Worker(code), wait = {}; w.onmessage = e => { const d = e.data; if ('p' in d) return prog?.(d.p); const q = wait[d.id]; delete wait[d.id]; d.x ? q[1](Error(d.x)) : q[0](d.r); };
  w.onerror = e => { e.preventDefault(); for (const k in wait) { wait[k][1](Error('worker')); delete wait[k]; } };
  return (f, ...a) => new Promise((y, n) => { wait[++nid] = [y, n]; w.postMessage({ id: nid, f, a }); });
}
const main = helper(), team = [...Array(Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)))].map(helper);
const JOBS = [['seam', 'dark'], ['seamgrow', 'darkgrow'], ['bright', 'both']];

// ---------- state ----------
let photos = [], used = [], filled = [], misfits = [], area = null, found = null, act = null, seq = 1, demo = false, busy = false;
let V = { s: 1, x: 0, y: 0 }, mode = 'move', cor = [], drag = null, hot = null; // mode: move, area, cor
const puzzle = () => photos.find(p => p.role === 'puzzle'), loose = () => photos.filter(p => p.role === 'pieces'), byId = id => photos.find(p => p.id === id);
const label = p => p.role === 'puzzle' ? 'Puzzle' : 'Photo ' + (loose().indexOf(p) + 1), plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const say = t => { $('say').textContent = t; }, total = () => photos.reduce((a, p) => a + (p.p?.length || 0), 0) - usedKeys().length;
// Pieces are remembered by position, so they survive a new analysis of the photo
const keyOf = u => { const p = byId(u.id), i = p?.p ? p.p.findIndex(q => Math.hypot(q.x - u.x, q.y - u.y) < (p.len || 60) * .3) : -1; return i < 0 ? null : u.id + ':' + i; }, usedKeys = () => used.map(keyOf).filter(Boolean);
const { grade, agree } = engine(); // how sure a suggestion is

// ---------- keep the photos if the phone reloads the page ----------
const db = new Promise(y => { try { const r = indexedDB.open('puzzle-gap-finder', 1); r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('meta'); }; r.onsuccess = () => y(r.result); r.onerror = () => y(null); } catch { y(null); } });
const tx = async (store, fn) => { const d = await db; if (!d || demo) return; return new Promise(y => { try { const t = d.transaction(store, 'readwrite'), r = fn(t.objectStore(store)); t.oncomplete = () => y(r?.result); t.onerror = t.onabort = () => y(); } catch { y(); } }); };
// Plain bytes instead of the file itself: Safari can refuse to store files.
const keep = async p => { if (demo) return; const data = await p.file.arrayBuffer(); return tx('photos', s => s.put({ id: p.id, role: p.role, data, type: p.file.type, quad: p.userQuad })); };
const keepMeta = () => tx('meta', s => s.put({ used, filled, misfits, area }, 'state'));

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
async function open(src) { // file -> canvas, small enough for a phone's memory
  const u = URL.createObjectURL(src), i = new Image(); try { i.src = u; await i.decode(); const w = i.naturalWidth, h = i.naturalHeight, k = Math.min(1, 3200 / Math.max(w, h)), c = el('canvas', { width: Math.round(w * k), height: Math.round(h * k) }); c.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0, c.width, c.height); return c; } finally { URL.revokeObjectURL(u); }
}
const cache = new Map(); // unpacked pictures, only the last few
async function picture(p) { let c = cache.get(p.id); cache.delete(p.id); if (!c) c = await open(p.file); cache.set(p.id, c); for (const [k, v] of cache) { if (cache.size <= 3) break; if (k === act?.id || k === p.id || k === puzzle()?.id) continue; cache.delete(k); v.width = v.height = 0; } return c; }
async function analyse(p) {
  cache.delete(p.id); const c = await picture(p), w = c.width, h = c.height, k = Math.min(1, 1600 / Math.max(w, h)), s = el('canvas', { width: Math.round(w * k), height: Math.round(h * k) }), g = s.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, s.width, s.height);
  const get = c => ({ data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }), small = get(s);
  const cand = p.cand || (await Promise.all(JOBS.map((j, i) => team[i % team.length]('detect', small, j)))).flat(); p.cand = null;
  const r = await main('photo', p.id, { big: get(c), small, f: (p.mm ||= await focal(p.file)) / 43.27 * Math.hypot(w, h), role: p.role, quad: p.userQuad?.map(q => [q[0] * w, q[1] * h]) }, cand);
  if (p.role === 'puzzle' && !r.quad) p.cand = cand; // the corners will be tapped next, don't search again
  Object.assign(p, { p: r.pieces, len: r.len, tilt: r.tilt, quad: r.quad, w, h });
  p.thumb = el('canvas', { width: 160, height: 108 }); const z = Math.max(160 / w, 108 / h); p.thumb.getContext('2d').drawImage(c, 80 - w * z / 2, 54 - h * z / 2, w * z, h * z);
}
async function work(text, fn) { if (busy) return; busy = true; say(text); state(); try { return await fn(); } finally { busy = false; state(); } }

async function add(files, role) {
  files = [...files]; if (!files.length || busy) return; const bad = []; if (demo) await wipe();
  await work('Opening the photo…', async () => {
    $('start').hidden = true; $('work').hidden = false;
    for (const [i, file] of files.entries()) {
      say(role === 'puzzle' ? 'Looking for the border and the pieces…' : files.length > 1 ? `Finding the pieces, photo ${i + 1} of ${files.length}…` : 'Finding the pieces…');
      const p = { id: 'p' + Date.now().toString(36) + seq++, role, file, mm: file.mm };
      try { await analyse(p); } catch (x) { console.error(x); bad.push(file.name || 'photo'); continue; }
      if (role === 'puzzle') { const o = puzzle(); if (o) await drop(o); area = found = null; filled = []; misfits = []; $('res').replaceChildren(); photos.unshift(p); } else photos.push(p);
      await keep(p); await show(p);
    }
    keepMeta();
  });
  if (!photos.length) { $('start').hidden = false; $('work').hidden = true; }
  if (bad.length) { const t = `${bad.length === 1 ? 'This photo' : bad.length + ' photos'} couldn’t be opened. Save as JPEG and try again.`; say(t); if (!photos.length) alert(t); return; }
  if (role === 'pieces' && puzzle()?.quad) { const n = photos.slice(-files.length).reduce((a, p) => a + p.p.length, 0); await show(puzzle()); if (area) return search(); next(); return n ? 0 : say('No loose pieces found in the new photo. The surface should be plain, brown or beige.'); } next();
}
async function drop(p) { photos = photos.filter(q => q !== p); used = used.filter(u => u.id !== p.id); misfits = misfits.filter(u => u.id !== p.id); cache.delete(p.id); await main('drop', p.id); await tx('photos', s => s.delete(p.id)); }
async function wipe() { await tx('photos', s => s.clear()); await tx('meta', s => s.clear()); cache.clear(); photos = []; used = []; filled = []; misfits = []; area = found = act = hot = null; mode = 'move'; demo = false; await main('reset'); $('res').replaceChildren(); $('start').hidden = false; $('work').hidden = true; state(); }

// Below this size even the best find can be coincidence, so it isn't called a good match
const small = () => !!puzzle()?.quad && puzzle().len < 55;

// ---------- what to do next ----------
function next() {
  const p = puzzle(); if (!p) return say('Add a photo of the puzzle.');
  if (!p.quad) { if (act !== p) return say('Open the puzzle photo and tap its 4 outer corners.'); mode = 'cor'; cor = []; state(); return say('The border wasn’t found. Tap the 4 outer corners of the puzzle, zooming in for accuracy.'); }
  if (act !== p) return say(act.p.length ? `${plural(act.p.length, 'loose piece')} found here.${area ? '' : ' Open the puzzle to mark an area.'}` : 'No loose pieces found here. The surface should be plain, brown or beige.');
  if (!area) { mode = 'area'; state(); return say(`${plural(total(), 'loose piece')} found. Drag a frame around the area you want to fill.`); }
  if (!found) say('Press “Search again”.');
}
function state() {
  const p = puzzle(); $('reset').hidden = !photos.length; $('region').disabled = busy || !p?.quad; $('region').textContent = mode === 'area' ? 'Drag a frame on the photo' : area ? 'Mark another area' : 'Mark an area'; $('region').setAttribute('aria-pressed', mode === 'area'); $('again').hidden = !area; $('cor').textContent = mode === 'cor' ? 'Cancel' : 'Tap 4 corners';
  $('strip').replaceChildren(...photos.map(q => { const b = el('button', { className: 'ph', onclick: () => { if (busy) return; mode = 'move'; hot = null; show(q).then(() => found ? 0 : next()); } }, q.thumb || '', label(q) + ` (${q.p?.length ?? '…'})`); b.setAttribute('aria-pressed', q === act); return b; }), adder());
  $('small').hidden = !small(); if (small()) $('small').textContent = `This puzzle photo is small: only ${Math.round(p.len)} pixels per piece, so many pieces look right for the same place and the numbers are only guesses. Use the original photo from your camera, not one sent through a messenger.`;
  if (act) { const z = act.role === 'puzzle'; $('sett').textContent = z ? 'Puzzle photo' : label(act); $('setcor').hidden = $('repl').hidden = !z; $('del').hidden = z; $('corp').textContent = act.quad ? 'The blue line should follow the edge of the puzzle. If it doesn’t, tap the 4 outer corners yourself.' : 'Not found yet. Tap the 4 outer corners of the puzzle.'; }
  for (const i of ['reset', 'again', 'cor', 'del']) $(i).disabled = busy; for (const i of document.querySelectorAll('.add')) i.disabled = busy;
}
const adder = () => { const i = el('input', { type: 'file', accept: 'image/*', multiple: true, className: 'add' }); i.dataset.role = 'pieces'; return el('label', { className: 'file' }, loose().length ? '+ More pieces' : '+ Add loose pieces', i); };

// ---------- picture area ----------
let shown = null;
async function show(p, spot) { act = p; shown = await picture(p); state(); spot ? look(...spot) : fit(); }
function fit() { const r = cv.getBoundingClientRect(); if (!act || !r.width) return; const s = Math.min(r.width / act.w, r.height / act.h); V = { s, x: (r.width - act.w * s) / 2, y: (r.height - act.h * s) / 2 }; draw(); }
function look(x0, y0, x1, y1) { const b = cv.getBoundingClientRect(), s = Math.min(b.width / (x1 - x0), b.height / (y1 - y0)) * .94; V = { s, x: b.width / 2 - (x0 + x1) / 2 * s, y: b.height / 2 - (y0 + y1) / 2 * s }; draw(); }
const GREEN = '#0a7a34', AMBER = '#8a5a00', path = (g, pts) => { g.beginPath(); pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.closePath(); };
function badge(x, y, r, text, fill, ink, ring) { cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = fill; cx.fill(); cx.lineWidth = r * .16; cx.strokeStyle = ring; cx.stroke(); cx.font = `700 ${r * (String(text).length > 2 ? .85 : 1.15)}px sans-serif`; cx.fillStyle = ink; cx.fillText(text, x, y + r * .06); }
function draw() {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1, w = Math.round(r.width * d), h = Math.round(r.height * d); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, w, h); if (!act || !shown?.width) return; cx.setTransform(d * V.s, 0, 0, d * V.s, d * V.x, d * V.y); cx.drawImage(shown, 0, 0);
  const u = 1 / V.s, L = act.len || 60, gone = new Set(usedKeys()), no = found?.no || new Map(), Z = act.role === 'puzzle', R = Math.max(9 * u, Math.min(17 * u, L * .3)); cx.lineJoin = 'round'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  if (Z && act.quad && !area && mode !== 'cor') { path(cx, act.quad); cx.lineWidth = 2.5 * u; cx.strokeStyle = '#1238c4'; cx.stroke(); }
  act.p?.forEach((p, i) => { const k = act.id + ':' + i, n = no.get(k), g = gone.has(k), h = hot === k; if (found && !n && !g && !h) return; path(cx, p.pts); cx.lineWidth = (h ? 4 : n ? 2.5 : 1.3) * u; cx.strokeStyle = g ? '#8a8a8a' : n ? '#fff' : '#16c1ff'; if (g || h) { cx.fillStyle = g ? '#00000070' : '#1238c455'; cx.fill(); } cx.stroke(); if (n) { cx.lineWidth = 1.2 * u; cx.strokeStyle = '#1238c4'; cx.stroke(); } });
  if (Z && area) { cx.lineWidth = 2.5 * u; cx.strokeStyle = '#e0132f'; cx.strokeRect(area.x0, area.y0, area.x1 - area.x0, area.y1 - area.y0); }
  if (Z && found) for (const p of found.places) { const a = p.c[0], c = a.sure === 2 ? GREEN : AMBER; path(cx, a.pts); cx.fillStyle = a.sure === 2 ? '#0a7a3455' : '#ffb00040'; cx.fill(); cx.lineWidth = 1.8 * u; cx.strokeStyle = c; cx.stroke(); }
  act.p?.forEach((p, i) => { const n = no.get(act.id + ':' + i); if (n) badge(p.x, p.y, R, n, '#fff', '#1238c4', '#1238c4'); });
  if (Z && found) for (const p of found.places) { const m = p.c.length; p.c.forEach((c, i) => { const f = i ? .72 : 1, y = p.y + (m > 1 ? (i ? R * .78 : -R * .55) : 0), x = p.x + (i ? (m > 2 ? (i - 1.5) * R * 1.55 : 0) : 0); badge(x, y, R * f, no.get(c.id + ':' + c.i), c.sure === 2 ? GREEN : AMBER, '#fff', '#fff'); }); }
  if (drag?.box) { const b = drag.box; cx.lineWidth = 2.5 * u; cx.strokeStyle = '#e0132f'; cx.fillStyle = '#e0132f22'; cx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); cx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); }
  if (mode === 'cor') cor.forEach(q => { cx.beginPath(); cx.arc(q[0], q[1], 9 * u, 0, 7); cx.lineWidth = 3 * u; cx.strokeStyle = '#fff'; cx.fillStyle = '#e0132f'; cx.fill(); cx.stroke(); });
}
const clamp = s => Math.max(.02, Math.min(12, s)), zoom = (f, x, y) => { const r = cv.getBoundingClientRect(); x ??= r.width / 2; y ??= r.height / 2; const s = clamp(V.s * f); f = s / V.s; V = { s, x: x - (x - V.x) * f, y: y - (y - V.y) * f }; draw(); };
$('zin').onclick = () => zoom(1.6); $('zout').onclick = () => zoom(1 / 1.6); $('zfit').onclick = fit;
cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });

const pt = new Map(), at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, toI = p => [(p[0] - V.x) / V.s, (p[1] - V.y) / V.s];
const two = () => { const [a, b] = [...pt.values()]; return { multi: true, v: { ...V }, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pt.set(e.pointerId, at(e)); drag = pt.size === 1 ? { p: at(e), i: toI(at(e)), v: { ...V } } : two(); draw(); };
cv.onpointermove = e => {
  if (!pt.has(e.pointerId) || !drag) return; pt.set(e.pointerId, at(e));
  if (pt.size > 1) { const t = two(), s = clamp(drag.v.s * t.d / drag.d), g = s / drag.v.s; V = { s, x: t.m[0] - (drag.m[0] - drag.v.x) * g, y: t.m[1] - (drag.m[1] - drag.v.y) * g }; return draw(); }
  if (drag.multi) return; const p = at(e); if (!drag.moved && Math.hypot(p[0] - drag.p[0], p[1] - drag.p[1]) < 9) return; drag.moved = true;
  if (mode === 'area' && act.role === 'puzzle') { const q = toI(p), i = drag.i; drag.box = { x0: Math.min(q[0], i[0]), x1: Math.max(q[0], i[0]), y0: Math.min(q[1], i[1]), y1: Math.max(q[1], i[1]) }; } else V = { ...V, x: drag.v.x + p[0] - drag.p[0], y: drag.v.y + p[1] - drag.p[1] };
  draw(); };
cv.onpointercancel = e => { pt.delete(e.pointerId); drag = pt.size ? { multi: true } : null; draw(); };
cv.onpointerup = e => {
  if (!pt.delete(e.pointerId)) return; const s = drag; drag = pt.size ? { multi: true } : null; if (pt.size || !s || s.multi || busy || !act) return draw(); const [x, y] = s.i;
  if (mode === 'cor') { if (s.moved) return; cor.push(s.i); draw(); if (cor.length < 4) return say(`Corner ${cor.length} of 4 marked.`); return corners(); }
  if (mode === 'area' && act.role === 'puzzle') { const L = act.len, b = s.box && s.box.x1 - s.box.x0 > L && s.box.y1 - s.box.y0 > L ? s.box : { x0: x - 1.3 * L, x1: x + 1.3 * L, y0: y - 1.3 * L, y1: y + 1.3 * L }; area = b; mode = 'move'; keepMeta(); return search(); }
  if (s.moved || !found) return; const near = (a, b) => Math.hypot(a - x, b - y) < act.len * .6, p = act.role === 'puzzle' && found.places.find(p => near(p.x, p.y)), i = act.p.findIndex((q, i) => near(q.x, q.y) && found.no.has(act.id + ':' + i)), t = p ? found.places.indexOf(p) : i >= 0 ? found.places.findIndex(p => p.c.some(c => c.id === act.id && c.i === i)) : -1; if (t >= 0) $('place' + t)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
async function corners() { const p = act; p.userQuad = cor.map(([x, y]) => [x / p.w, y / p.h]); mode = 'move'; cor = []; area = found = null; $('res').replaceChildren(); await work('Measuring the puzzle again…', async () => { await analyse(p); await keep(p); await show(p); }); next(); }

// ---------- search ----------
async function search() {
  found = null; hot = null; $('res').replaceChildren(); if (act !== puzzle()) await show(puzzle()); look(area.x0, area.y0, area.x1, area.y1); let r;
  await work('Searching…', async () => { prog = p => say(`Searching ${plural(total(), 'loose piece')}… ${Math.round(p * 100)}%`); r = await main('search', area, usedKeys(), filled); prog = null; }); if (!r) return;
  found = { raw: r.places, open: r.open, places: [], no: new Map() }; await arrange(); const { places } = found, sure = places.filter(p => p.c[0].sure === 2).length;
  say(places.length ? `${sure ? (small() ? plural(sure, 'best guess').replace('guesss', 'guesses') : plural(sure, 'good match').replace('matchs', 'matches')) + (places.length > sure ? ' (green) and ' + plural(places.length - sure, 'possible place') + ' (brown).' : ' (green).') : plural(places.length, 'possible place') + ', none certain.'} The same numbers are on the loose pieces.` : r.places.length ? 'No loose piece in your photos fits here well enough.' : r.open ? 'No place here has 2 finished neighbours. Mark an area along the finished part.' : 'There is no open edge here. Mark an area along the finished part.');
}
// What is shown: without used pieces and without what was tried and didn't fit. Numbers stay the same while they are on screen.
async function arrange() {
  const gone = new Set(usedKeys()), bad = misfits.map(m => [keyOf(m), m.at]), full = p => filled.some(f => Math.hypot(f[0] - p.x, f[1] - p.y) < puzzle().len * .45);
  const live = found.raw.filter(p => !full(p)).map(p => { const c = p.c.filter(c => { const k = c.id + ':' + c.i; return !gone.has(k) && !bad.some(([b, at]) => b === k && Math.hypot(at[0] - p.x, at[1] - p.y) < puzzle().len * .45); }).map(c => ({ ...c })); grade(c, p.chance); return { raw: p, c }; });
  // A piece that clearly belongs in one place isn't offered elsewhere
  const home = new Map(); for (const p of live) for (const c of p.c) if (c.sure === 2) { const k = c.id + ':' + c.i, o = home.get(k); if (!o || c.sc > o.sc) home.set(k, { p, sc: c.sc }); }
  for (const p of live) p.c = p.c.filter(c => { const o = home.get(c.id + ':' + c.i); return c.sure && (!o || o.p === p); });
  // Two suggestions side by side must fit each other too: the stronger place decides
  const done = []; for (const p of live.filter(p => p.c.length).sort((a, b) => b.c[0].sure - a.c[0].sure || b.c[0].sc - a.c[0].sc)) { p.c = p.c.filter(c => done.every(d => agree(d, c))).slice(0, 3); if (p.c.length) done.push(p.c[0]); }
  const places = live.filter(p => p.c.length).sort((a, b) => b.c[0].sure - a.c[0].sure || b.c[0].sc - a.c[0].sc), old = found.no, no = new Map(); let n = Math.max(0, ...old.values());
  for (const p of places) for (const c of p.c) { const k = c.id + ':' + c.i; if (old.has(k)) no.set(k, old.get(k)); } for (const i of [0, 1, 2]) for (const p of places) if (p.c[i]) { const k = p.c[i].id + ':' + p.c[i].i; if (!no.has(k)) no.set(k, ++n); }
  for (const p of places) { p.x = p.c[0].at[0]; p.y = p.c[0].at[1]; } Object.assign(found, { places, no }); state(); draw(); const cards = []; for (const [i, p] of places.entries()) cards.push(await card(p, i)); $('res').replaceChildren(...cards);
}
const where = c => { const p = byId(c.id), q = p.p[c.i], h = ['left', 'middle', 'right'][Math.min(2, q.x / p.w * 3 | 0)], v = ['top', 'centre', 'bottom'][Math.min(2, q.y / p.h * 3 | 0)]; return `${p.role === 'puzzle' ? 'on the puzzle photo' : 'in ' + label(p).toLowerCase()}, ${v} ${h}`; };
async function card(p, n) {
  const list = el('div', { className: 'list' }), base = await picture(puzzle()), sec = el('section', { className: 'gap', id: 'place' + n }, el('h3', { textContent: 'Number ' + p.c.map(c => found.no.get(c.id + ':' + c.i)).join(', ').replace(/, (\d+)$/, ' or $1') }), list);
  for (const c of p.c) {
    const ph = byId(c.id), k = c.id + ':' + c.i, q = ph.p[c.i], a = el('canvas', { width: 360, height: 360 }), b = el('canvas', { width: 360, height: 360 }), img = await picture(ph), no = found.no.get(k); if (!img.width) continue; laid(a, base, c, q, img, ph);
    const g = b.getContext('2d'), z = 360 / (ph.len * 4.4); g.setTransform(z, 0, 0, z, 180 - q.x * z, 180 - q.y * z); g.drawImage(img, 0, 0); path(g, q.pts); g.lineWidth = 3 / z; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 1.6 / z; g.strokeStyle = '#1238c4'; g.stroke();
    let t = Math.round(c.th * 180 / Math.PI) % 360; if (t > 180) t -= 360; if (t < -180) t += 360;
    list.append(el('div', { className: 'hit' }, a, b, el('p', {}, el('span', { className: 'no' + (c.sure === 2 ? ' sure' : ''), textContent: no }), el('b', { textContent: c.sure === 2 ? small() ? 'Best guess' : 'Good match' : 'Possible' }), ` · ${where(c)} · ${Math.abs(t) < 4 ? 'already the right way round' : `turn ${Math.abs(t)}° ${t > 0 ? 'right' : 'left'}`}`),
      el('button', { textContent: 'Show piece', onclick: async () => { hot = k; await show(ph, [q.x - ph.len * 4, q.y - ph.len * 4, q.x + ph.len * 4, q.y + ph.len * 4]); say(`Number ${no}, ${where(c)}.`); $('stage').scrollIntoView({ block: 'start', behavior: 'smooth' }); } }),
      el('button', { textContent: 'It fits', onclick: () => answer(p, c, q, no, true) }), el('button', { textContent: 'Doesn’t fit', onclick: () => answer(p, c, q, no, false) })));
  }
  return sec;
}
async function answer(p, c, q, no, fits) {
  if (busy) return; const at = [p.raw.x, p.raw.y], top = $('place' + found.places.indexOf(p))?.getBoundingClientRect().top; if (fits) { used.push({ id: c.id, x: q.x, y: q.y }); filled.push(at); } else misfits.push({ id: c.id, x: q.x, y: q.y, at }); keepMeta(); hot = null;
  await arrange(); const i = found.places.findIndex(o => o.raw === p.raw), next = i >= 0 && found.places[i]; if (next && top != null) scrollBy(0, $('place' + i).getBoundingClientRect().top - top);
  say(fits ? `Number ${no} is placed. After a few pieces, take a new photo of the puzzle: more neighbours make the next answers surer.` : `Number ${no} is crossed out for this place.${next ? ` Next: number ${found.no.get(next.c[0].id + ':' + next.c[0].i)}.` : ' No other piece in your photos fits there.'}`);
}
function laid(c, base, r, q, img, ph) { // the loose piece laid into the gap
  const g = c.getContext('2d'), P = puzzle(), s = c.width / (P.len * 2.4), k = P.len / ph.len; g.setTransform(s, 0, 0, s, c.width / 2 - r.at[0] * s, c.height / 2 - r.at[1] * s); g.drawImage(base, 0, 0);
  g.save(); path(g, r.pts); g.clip(); const mid = pts => pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]), m = mid(r.pts), n = mid(q.pts); g.translate(...m); g.rotate(r.th); g.scale(k, k); g.translate(-n[0], -n[1]); g.drawImage(img, 0, 0); g.restore();
  // same light as around the gap, so the colours can be compared by eye
  const t = el('canvas', { width: c.width, height: c.height }), h = t.getContext('2d'); h.setTransform(g.getTransform()); path(h, r.pts); h.fill(); const a = h.getImageData(0, 0, c.width, c.height).data, o = g.getImageData(0, 0, c.width, c.height), e = o.data; for (let i = 0; i < e.length; i += 4) if (a[i + 3] > 127) for (let j = 0; j < 3; j++) e[i + j] *= r.paint[j]; g.putImageData(o, 0, 0); path(g, r.pts); g.lineWidth = 2 / s; g.strokeStyle = '#1238c4'; g.stroke();
}

// ---------- controls ----------
document.addEventListener('change', e => { const t = e.target; if (t.matches('.add')) { const f = [...t.files]; t.value = ''; add(f, t.dataset.role); } });
$('region').onclick = async () => { if (mode === 'area' && act === puzzle()) { mode = 'move'; state(); return draw(); } if (act !== puzzle()) await show(puzzle()); mode = 'area'; hot = null; state(); fit(); say('Drag a frame around the area you want to fill. Two fingers move and zoom.'); $('stage').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
$('again').onclick = () => search();
$('cor').onclick = () => { mode = mode === 'cor' ? 'move' : 'cor'; cor = []; state(); fit(); if (mode === 'cor') { say('Tap the 4 outer corners of the puzzle. Zoom in first with + for accuracy.'); $('stage').scrollIntoView({ block: 'start' }); } else next(); };
$('del').onclick = async () => { const p = act; if (busy || !confirm(`Remove ${label(p).toLowerCase()} and its pieces?`)) return; await drop(p); found = null; $('res').replaceChildren(); keepMeta(); await show(photos[0]); next(); };
$('reset').onclick = async () => { if (busy || (!demo && !confirm('Remove all photos and start over?'))) return; await wipe(); };
$('demo').onclick = async () => {
  await work('Drawing the example…', async () => { await new Promise(r => setTimeout(r, 30)); demo = true; const S = samplePuzzle({ seed: 21, N: 12, K: 9 }), out = S.holes(6, [3, 3]), list = S.shuffle([...out]), o = { tau: .07, f: .6 }, shots = [['puzzle', S.boardPhoto(out, { ...o, s: 100, tilt: [4, -2] })], ['pieces', S.loosePhoto(list, { ...o, tilt: [-3, 4], cols: 5, s: 120 })]]; $('start').hidden = true; $('work').hidden = false;
    for (const [role, c] of shots) { const file = await new Promise(y => c.toBlob(y, 'image/jpeg', .92)), p = { id: 'demo' + seq++, role, file, mm: c.focal / Math.hypot(c.width, c.height) * 43.27 }; await analyse(p); photos.push(p); await show(p); } await show(puzzle()); });
  next();
};
new ResizeObserver(() => act && fit()).observe($('stage'));

// ---------- start, with the photos from last time ----------
async function restore() {
  const rows = await tx('photos', s => s.getAll()), m = await tx('meta', s => s.get('state')); if (!rows?.length) return state();
  // If opening them crashed the page last time, ask before trying again
  let crashed = false; try { crashed = localStorage.opening === '1'; localStorage.opening = '1'; } catch { /* storage blocked */ }
  const clear = () => { try { localStorage.removeItem('opening'); } catch { /* storage blocked */ } }; if (crashed && !confirm('Open your photos from last time?')) { await wipe(); return clear(); }
  rows.sort((a, b) => (b.role === 'puzzle') - (a.role === 'puzzle') || (a.id < b.id ? -1 : 1)); $('start').hidden = true; $('work').hidden = false;
  await work('Opening your photos…', async () => { for (const [i, r] of rows.entries()) { say(`Opening your photos, ${i + 1} of ${rows.length}…`); const p = { id: r.id, role: r.role, file: new Blob([r.data], { type: r.type }), userQuad: r.quad }; try { await analyse(p); photos.push(p); await show(p); } catch (x) { console.error(x); } } used = m?.used || []; filled = m?.filled || []; misfits = m?.misfits || []; area = m?.area || null; if (puzzle()) await show(puzzle()); });
  clear(); if (!photos.length) return wipe(); if (area && puzzle()?.quad) await search(); else next();
}
const ready = restore();

// For the tests
window.__t = { ready, get photos() { return photos; }, get found() { return found; }, get area() { return area; }, get busy() { return busy; }, get used() { return used; }, get misfits() { return misfits; }, get mode() { return mode; }, screen: (x, y) => { const r = cv.getBoundingClientRect(); return [r.left + V.x + x * V.s, r.top + V.y + y * V.s]; } };
}
