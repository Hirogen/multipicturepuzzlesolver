// Real photos in testpictures/ (never uploaded): the one with the border is the puzzle, the others show loose pieces.
// The right answers aren't known, so this checks only that border and pieces are found and that a search gives places.
// It also counts strong finds and those among mirrored pieces, which can never fit. That is for reading, not a test: mirrored pieces
// have the same colours, and how many right pieces are in the photos at all is unknown. Known answers: lifted.mjs.
//   node test/real.mjs [--pics=folder]
import fs from 'node:fs';
import { parallel, script } from './browser.mjs'; import { base64, photos } from './photos.mjs';

const names = photos();
if (names.length < 2) { console.log('real photos: none here, skipped'); process.exit(); }
const pics = process.argv.find(a => a.startsWith('--pics='))?.slice(7), files = names.map(base64);
const regions = [[.31, .09, .545, .34], [.58, .09, .79, .38], [.27, .54, .54, .83], [.05, .7, .42, .92]]; // shares of the photo
const res = await parallel(regions, async (page, r) => {
  await page.goto('about:blank'); await script(page, 'engine.js');
  return page.evaluate(async ([files, r, pic]) => {
    const E = engine(), t0 = performance.now(), ph = [];
    for (const [i, b] of files.entries()) { const im = new Image(); im.src = 'data:image/jpeg;base64,' + b; await im.decode(); const get = m => { const k = Math.min(1, m / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height); return [c, { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }]; }; const [c, big] = get(3200), [, small] = get(1600); ph.push({ id: 'f' + i, c, big, small, cand: E.detect(small, E.KINDS), f: .6 * Math.hypot(big.w, big.h) }); }
    let P = null, most = 0, found = {}; for (const p of ph) { const o = E.photo(p.id, { ...p, role: 'puzzle' }, [...p.cand]); if (o.quad && o.open.length > most) { most = o.open.length; P = p; } }
    for (const p of ph) found[p.id] = E.photo(p.id, { ...p, role: p === P ? 'puzzle' : 'pieces' }, p.cand);
    if (!P) return { err: 'border not found' }; const t1 = performance.now(), w = P.big.w, h = P.big.h, S = E.search({ x0: r[0] * w, y0: r[1] * h, x1: r[2] * w, y1: r[3] * h }, [], [], {}, () => 0), t2 = performance.now();
    let url; if (pic) { const c = document.createElement('canvas'), z = 1400 / ((r[2] - r[0]) * w); c.width = 1400; c.height = (r[3] - r[1]) * h * z; const g = c.getContext('2d'); g.scale(z, z); g.translate(-r[0] * w, -r[1] * h); g.drawImage(P.c, 0, 0); for (const p of S.places) { const a = p.c[0]; g.lineWidth = 2 / z; g.strokeStyle = ['#999', '#ffb000', '#00c040'][a.sure]; g.beginPath(); a.pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.closePath(); g.stroke(); g.fillStyle = g.strokeStyle; g.font = `700 ${14 / z}px sans-serif`; g.textAlign = 'center'; p.c.slice(0, 3).forEach((c, i) => g.fillText(`${c.id}:${c.i} ${c.sc.toFixed(1)}`, p.x, p.y + (i - 1) * 16 / z)); } url = c.toDataURL('image/jpeg', .9); }
    return { ms: [t1 - t0, t2 - t1].map(Math.round), pieces: ph.map(p => (p === P ? 'puzzle ' : 'loose ') + found[p.id].pieces.length), tilt: ph.map(p => +found[p.id].tilt.toFixed(1)), open: S.open, places: S.places.map(p => ({ at: [p.x | 0, p.y | 0], chance: p.luck, c: p.c.slice(0, 4).map(c => `${c.id}:${c.i} ${c.sc.toFixed(1)}${['', '?', '!'][c.sure]}`), best: p.c[0].sc })), url };
  }, [files, r, !!pics]);
});
let real = [0, 0, 0], fake = [0, 0, 0];
res.forEach((r, i) => { if (r.err) { console.log(r.err); process.exitCode = 1; return; } if (pics) fs.writeFileSync(`${pics}/region${i}.jpg`, Buffer.from(r.url.split(',')[1], 'base64')); if (!i) console.log(`real photos: ${r.pieces.join(', ')}, tilt ${r.tilt.join(' and ')}°`); console.log(`  region ${i + 1}: ${r.places.length} places, ms photos/search ${r.ms.join('/')}`); for (const p of r.places) { [1, 2, 3].forEach((t, k) => { real[k] += p.best > t; fake[k] += p.chance > t; }); if (process.argv.includes('-v')) console.log(`    ${p.at.join(',')} chance ${p.chance.toFixed(1)}: ${p.c.join('  ')}`); } });
console.log(`  places with evidence above 1/2/3: real ${real.join('/')}, mirrored ${fake.join('/')}`);
const ok = res.filter(r => !r.err), count = ok[0]?.pieces.map(p => +p.split(' ')[1]) || []; if (count.some(n => n < 60) || ok.some(r => !r.places.length)) { console.log('FAILED: too few pieces or places found'); process.exitCode = 1; }
