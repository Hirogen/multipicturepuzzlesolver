// The whole page, used like on a phone: add photos, drag a frame, check the numbers, confirm a piece, reload.
//   node test/app.mjs [--shots=folder] [drawn|real]     SITE=https://... tests a published page
import fs from 'node:fs';
import { parallel, serve } from './browser.mjs';

const shots = process.argv.find(a => a.startsWith('--shots='))?.slice(8), filter = process.argv.slice(2).find(a => a[0] !== '-') || '';
const dir = new URL('../testpictures/', import.meta.url), real = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.jpe?g$/i.test(f)).sort((a, b) => b.length - a.length) : []; // the longer name is the puzzle
const cases = [{ name: 'drawn puzzle', frame: null }, ...(real.length > 1 ? [{ name: 'real photos', files: real, frame: [.27, .54, .545, .83] }] : [])].filter(c => c.name.includes(filter));
const fail = (c, t) => { console.log(`FAILED ${c.name}: ${t}`); process.exitCode = 1; };
// JPEG with the lens information a phone writes
const withLens = (jpg, mm) => {
  const t = Buffer.alloc(44); t.write('II*\0', 0, 'latin1'); t.writeUInt32LE(8, 4); t.writeUInt16LE(1, 8); t.writeUInt16LE(0x8769, 10); t.writeUInt16LE(4, 12); t.writeUInt32LE(1, 14); t.writeUInt32LE(26, 18);
  t.writeUInt16LE(1, 26); t.writeUInt16LE(0xA405, 28); t.writeUInt16LE(3, 30); t.writeUInt32LE(1, 32); t.writeUInt16LE(mm, 36);
  const h = Buffer.from([0xFF, 0xE1, 0, 0]); h.writeUInt16BE(t.length + 8, 2); return Buffer.concat([jpg.subarray(0, 2), h, Buffer.from('Exif\0\0', 'latin1'), t, jpg.subarray(2)]);
};
const [site, stop] = process.env.SITE ? [process.env.SITE, () => {}] : await serve();
await parallel(cases, async (page, c) => {
  const t0 = Date.now(), snap = async (n, o) => { if (shots) await page.screenshot({ path: `${shots}/${c.name.split(' ')[0]}-${n}.png`, ...o }); };
  await page.goto(site); await page.evaluate(() => __t.ready); await snap(0);
  let files, frame = c.frame;
  if (c.files) files = c.files.map(n => ({ name: n, mimeType: 'image/jpeg', buffer: fs.readFileSync(new URL(encodeURIComponent(n), dir)) }));
  else {
    const jpg = await page.evaluate(() => { const P = samplePuzzle({ seed: 21 }), D = samplePuzzle({ seed: 900 }), o = { tau: .07, f: 27 / 43.27 }, out = P.holes(7, [3, 3]), list = P.shuffle([...out]), other = [...Array(24)].map((_, i) => [1 + i % 10, 1 + (i / 10 | 0)]), S = [P.boardPhoto(out, { ...o, s: 100, tilt: [4, -3] }), P.loosePhoto(list, { ...o, cols: 5, s: 110, tilt: [-3, 2] }), D.loosePhoto(other, { ...o, cols: 6, s: 100, tilt: [2, 4] })]; window.truth = { out, S }; return S.map(c => c.toDataURL('image/jpeg', .92).split(',')[1]); });
    files = jpg.map((b, i) => ({ name: `IMG_${i}.jpg`, mimeType: 'image/jpeg', buffer: withLens(Buffer.from(b, 'base64'), 27) })); frame = [.09, .1, .91, .9];
  }
  const idle = () => page.waitForFunction(() => !__t.busy, null, { timeout: 90000 });
  const t1 = Date.now(); await page.setInputFiles('#start .add', files[0]); await page.waitForFunction(() => __t.photos.length === 1, null, { timeout: 60000 }); await idle(); const t2 = Date.now(); await snap(1);
  const p = await page.evaluate(() => { const p = __t.photos[0]; return { quad: !!p.quad, w: p.w, h: p.h, len: p.len, n: p.p.length, mm: p.mm }; }); if (!p.quad) return fail(c, 'border not found'); if (!c.files && p.mm !== 27) fail(c, `lens data not read: ${p.mm}`);
  await page.setInputFiles('#strip .add', files.slice(1)); await page.waitForFunction(n => __t.photos.length === n, files.length, { timeout: 60000 }); await idle(); const t3 = Date.now(); await snap(2);
  if (await page.evaluate(() => __t.mode) !== 'area') await page.click('#region'); await page.waitForTimeout(500); const [[ax, ay], [bx, by]] = await page.evaluate(([p, f]) => [__t.screen(p.w * f[0], p.h * f[1]), __t.screen(p.w * f[2], p.h * f[3])], [p, frame]);
  await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 4 }); await page.mouse.move(bx, by, { steps: 4 }); await page.mouse.up(); const t4 = Date.now(); await page.waitForFunction(() => __t.found && !__t.busy, null, { timeout: 90000 }).catch(() => fail(c, 'no search after dragging a frame')); const t5 = Date.now();
  await page.waitForTimeout(500); await snap(3); await snap(4, { fullPage: true });
  const r = await page.evaluate(() => ({ say: document.getElementById('say').textContent, places: __t.found.places.map(p => ({ x: p.x, y: p.y, c: p.c.map(c => ({ id: __t.photos.findIndex(q => q.id === c.id), i: c.i, sure: c.sure })) })), numbers: [...__t.found.no.values()].length, inPhotos: __t.photos.map(q => q.p.filter((_, i) => __t.found.no.has(q.id + ':' + i)).length), cards: document.querySelectorAll('.hit').length }));
  console.log(`${c.name}: loose pieces ${(await page.evaluate(() => __t.photos.map(p => p.p.length))).join('/')}, seconds: puzzle ${(t2 - t1) / 1e3}, other photos ${(t3 - t2) / 1e3}, search ${(t5 - t4) / 1e3}\n  "${r.say}" ${r.numbers} numbers, on the photos ${r.inPhotos.join('/')}`);
  if (!r.places.length || !r.cards) fail(c, 'no numbers shown');
  if (!c.files) {
    const ok = await page.evaluate(() => { const { out, S } = truth, P = __t.photos; let n = 0, first = 0, any = 0; const has = (x, y) => out.some(p => p[0] === x && p[1] === y); for (const [x, y] of out) { if ([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(d => !has(x + d[0], y + d[1])).length < 2) continue; n++; const g = S[0].to([x + 1.5, y + 1.5]), it = S[1].items.find(i => i.x === x && i.y === y), z = S[1].to([it.X, it.Y]), p = __t.found.places.find(p => Math.hypot(p.x - g[0], p.y - g[1]) < 40), k = p ? p.c.findIndex(c => c.id === P[1].id && Math.hypot(P[1].p[c.i].x - z[0], P[1].p[c.i].y - z[1]) < 40) : -1; first += k === 0; any += k >= 0; } return [first, any, n]; });
    console.log(`  right number first in ${ok[0]} of ${ok[2]} places, among the numbers in ${ok[1]}`); if (ok[1] < ok[2] * .8) fail(c, 'too few right numbers');
  }
  await page.click('#strip .ph:nth-child(2)'); await page.waitForTimeout(500); await page.evaluate(() => scrollTo(0, 0)); await snap(5);
  await page.locator('.hit button', { hasText: 'Show piece' }).first().click(); await page.waitForTimeout(900); await snap(6);
  // crossed out: gone from this place, for good
  const first = () => page.evaluate(() => { const p = __t.found.places[0]; return { x: p.raw.x, y: p.raw.y, k: p.c[0].id + ':' + p.c[0].i }; }), was = await first(), gone = () => page.evaluate(w => !__t.found.places.some(p => Math.hypot(p.raw.x - w.x, p.raw.y - w.y) < 5 && p.c.some(c => c.id + ':' + c.i === w.k)), was);
  await page.locator('.hit button', { hasText: 'Doesn’t fit' }).first().click(); await page.waitForFunction(() => __t.misfits.length === 1); await page.waitForTimeout(700); if (!await gone()) fail(c, '"Doesn’t fit" left the piece in place'); console.log(`  after "Doesn’t fit": "${await page.textContent('#say')}"`); await snap(8);
  const spot = await first(); await page.locator('.hit button', { hasText: 'It fits' }).first().click(); await page.waitForFunction(() => __t.used.length === 1); await page.waitForTimeout(700); if (await page.evaluate(s => __t.found.places.some(p => Math.hypot(p.raw.x - s.x, p.raw.y - s.y) < 5 || p.c.some(c => c.id + ':' + c.i === s.k)), spot)) fail(c, '"It fits" did not close the place');
  // suggestions side by side must fit each other
  const clash = await page.evaluate(() => { const E = engine(), P = __t.found.places; let n = 0; P.forEach((a, i) => P.slice(i + 1).forEach(b => { if (!E.agree(a.c[0], b.c[0])) n++; })); return n; }); if (clash) fail(c, `${clash} neighbouring suggestions don't fit each other`);
  await page.waitForTimeout(300); await page.reload(); await page.evaluate(() => __t.ready); if (!await gone()) fail(c, 'a crossed-out piece came back after reloading'); const back = await page.evaluate(() => [__t.photos.length, __t.used.length, __t.misfits.length, !!__t.area, !!__t.found]); if (back.join() !== [files.length, 1, 1, true, true].join()) fail(c, `after reload: photos, used, crossed out, area, results = ${back}`); await snap(7);
  if (!c.files) { // corners by hand
    const q = await page.evaluate(() => { document.getElementById('cor').click(); return new Promise(y => setTimeout(() => y(__t.photos[0].quad.map(p => __t.screen(...p))), 400)); }); for (const [x, y] of q) { await page.touchscreen.tap(x, y); await page.waitForTimeout(80); } await idle(); if (await page.evaluate(() => !__t.photos[0].userQuad || !__t.photos[0].quad || __t.mode !== 'area')) fail(c, 'corners tapped by hand were not used'); }
  console.log(`  done in ${((Date.now() - t0) / 1e3).toFixed(0)} s`);
}, { size: 2, page: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } });
stop();
