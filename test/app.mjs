// The whole page, used like on a phone: add photos, tap gaps, find, confirm, reload.
//   node test/app.mjs [--shots=folder] [name filter]
import fs from 'node:fs';
import { parallel, serve } from './browser.mjs';

const shots = process.argv.find(a => a.startsWith('--shots='))?.slice(8);
const filter = process.argv.slice(2).find(a => a[0] !== '-') || '';
const cases = [
  { name: 'small puzzle', seed: 7, N: 12, K: 9, s: 110, hole: [3, 3], per: 8, extra: 16, lens: 26 },
  { name: 'full-size photo, 1080 pieces', seed: 99, N: 40, K: 27, s: 92, hole: [6, 4], per: 24, extra: 72, lens: 26 },
].filter(c => c.name.includes(filter));
const fail = (c, t) => { console.log(`FAILED ${c.name}: ${t}`); process.exitCode = 1; };
// JPEG with the lens information a phone writes
const withLens = (jpg, mm) => {
  const t = Buffer.alloc(44); t.write('II*\0', 0, 'latin1'); t.writeUInt32LE(8, 4); t.writeUInt16LE(1, 8); t.writeUInt16LE(0x8769, 10); t.writeUInt16LE(4, 12); t.writeUInt32LE(1, 14); t.writeUInt32LE(26, 18);
  t.writeUInt16LE(1, 26); t.writeUInt16LE(0xA405, 28); t.writeUInt16LE(3, 30); t.writeUInt32LE(1, 32); t.writeUInt16LE(mm, 36);
  const h = Buffer.from([0xFF, 0xE1, 0, 0]); h.writeUInt16BE(t.length + 8, 2); return Buffer.concat([jpg.subarray(0, 2), h, Buffer.from('Exif\0\0', 'latin1'), t, jpg.subarray(2)]);
};

const [site, stop] = process.env.SITE ? [process.env.SITE, () => {}] : await serve(); // SITE=https://... tests a published page
await parallel(cases, async (page, c) => {
  const t0 = Date.now(), snap = async n => { if (shots) await page.screenshot({ path: `${shots}/${c.N}-${n}.png` }); };
  await page.goto(site); await page.evaluate(() => __t.ready); await snap('0-start');
  const made = await page.evaluate(c => {
    const P = samplePuzzle(c), D = samplePuzzle({ seed: c.seed + 500, N: 14, K: 10 }), R = P.R, T = () => [(R() - .5) * 14, (R() - .5) * 14], o = { tau: .1, f: c.lens / 43.27 }, out = P.holes(9, c.hole);
    const mine = P.shuffle([...out]), all = [], photos = [];
    for (let i = 0; i < c.extra; i++) all.push(null); const other = []; for (let i = 0; i < c.extra; i++) other.push([1 + i % 12, 1 + (i / 12 | 0)]);
    for (let i = 0; i < mine.length; i += c.per) photos.push([mine.slice(i, i + c.per), P]); for (let i = 0; i < other.length; i += c.per) photos.push([other.slice(i, i + c.per), D]);
    const files = [P.boardPhoto(out, { ...o, s: c.s, tilt: T() }), ...photos.map(([l, Q]) => Q.loosePhoto(l, { ...o, tilt: T(), cols: Math.ceil(Math.sqrt(l.length * 1.4)), s: 150 + R() * 50, gain: [.9 + R() * .2, 1, .9 + R() * .2] }))];
    window.truth = { out, to: files.map(f => f.to), items: files.map((f, i) => i && photos[i - 1][1] === P ? f.items : []) };
    return { jpg: files.map(f => f.toDataURL('image/jpeg', .9).split(',')[1]), size: files.map(f => [f.width, f.height]) };
  }, c);
  const files = made.jpg.map((b, i) => ({ name: `IMG_${i}.jpg`, mimeType: 'image/jpeg', buffer: withLens(Buffer.from(b, 'base64'), c.lens) }));
  const idle = () => page.waitForFunction(() => !__t.busy, null, { timeout: 120000 }), say = () => page.textContent('#say');

  // puzzle photo
  await page.fill('#start .count', String(c.N * c.K)); await page.locator('#start .count').blur();
  const t1 = Date.now(); await page.setInputFiles('#start .add', files[0]); await page.waitForFunction(() => __t.photos.length === 1); await idle(); const t2 = Date.now();
  const p = await page.evaluate(() => { const p = __t.photos[0]; return { quad: !!p.quad, tilt: p.tilt, len: p.len, mm: p.mm }; });
  if (!p.quad) return fail(c, 'puzzle border not found'); if (p.mm !== c.lens) fail(c, `lens data not read: ${p.mm}`); await snap('1-puzzle');

  // tap gaps: three closed ones and a corner of the hole
  const spots = await page.evaluate(h => { const T = __t.photos[0].T, n = h[0] * h[1]; return [truth.out[n], truth.out[n + 1], truth.out[n + 2], truth.out[0]].map(q => { const [x, y] = truth.to[0]([q[0] + 1.5, q[1] + 1.5]), z = T[6] * x + T[7] * y + T[8]; return { q, x: (T[0] * x + T[1] * y + T[2]) / z, y: (T[3] * x + T[4] * y + T[5]) / z }; }); }, c.hole);
  for (const [i, s] of spots.entries()) { const [x, y] = await page.evaluate(s => __t.screen(s.x, s.y), s); await page.touchscreen.tap(x, y); await page.waitForFunction(n => __t.gaps.length === n, i + 1, { timeout: 5000 }).catch(() => fail(c, `tap on gap ${i + 1} did nothing: `)); }
  await snap('2-gaps');

  // loose pieces, several files at once
  const t3 = Date.now(); await page.setInputFiles('#strip .add', files.slice(1)); await page.waitForFunction(n => __t.photos.length === n, files.length, { timeout: 120000 }); await idle(); const t4 = Date.now(); await snap('3-pieces');
  await page.click('#go'); await page.waitForSelector('.gap'); await idle(); const t5 = Date.now(); await page.waitForTimeout(600); await snap('4-results'); if (shots) await page.screenshot({ path: `${shots}/${c.N}-5-all.png`, fullPage: true });
  const check = () => page.evaluate(spots => __t.gaps.map((g, i) => {
    const name = h => { const n = __t.photos.findIndex(p => p.id === h.id), p = __t.photos[n], a = p.p[h.i], it = truth.items[n].find(o => { const [x, y] = truth.to[n]([o.X, o.Y]), T = p.T, z = T ? T[6] * x + T[7] * y + T[8] : 1, q = T ? [(T[0] * x + T[1] * y + T[2]) / z, (T[3] * x + T[4] * y + T[5]) / z] : [x, y]; return Math.hypot(q[0] - a.X, q[1] - a.Y) < p.len * .35; }); return it ? it.x + ',' + it.y : 'other'; };
    return { name: g.name, closed: g.closed, rank: g.r.hits.findIndex(h => name(h) === spots[i].q.join()) + 1, sc: g.r.hits.map(h => +h.sc.toFixed(2)).slice(0, 3), v: g.v.t };
  }), spots);
  const R = await check(), found = await page.evaluate(() => __t.photos.slice(1).map(p => p.p.length).join('/'));
  console.log(`${c.name}: ${made.size[0].join('x')} photo, ${p.len.toFixed(0)} px per piece, pieces found ${found}\n  seconds: puzzle ${(t2 - t1) / 1e3}, ${files.length - 1} piece photos ${(t4 - t3) / 1e3}, search ${(t5 - t4) / 1e3}`);
  for (const r of R) { console.log(`  gap ${r.name} (${r.closed ? 'closed' : 'corner'}): right piece is number ${r.rank || '-'} in the list, scores ${r.sc.join(' ')}, "${r.v}"`); if (r.closed ? r.rank !== 1 : !(r.rank >= 1 && r.rank <= 6)) fail(c, `gap ${r.name}`); }

  // look at a piece, confirm it, reload
  await page.locator('.hit button', { hasText: 'Show piece' }).first().click(); await page.waitForTimeout(700); await snap('6-show');
  await page.locator('.hit button', { hasText: 'It fits' }).first().click(); if (await page.evaluate(() => __t.gaps.length) !== 3) fail(c, '"It fits" did not close the gap');
  await page.waitForTimeout(300); await page.reload(); await page.evaluate(() => __t.ready); const back = await page.evaluate(() => [__t.photos.length, __t.gaps.length, __t.used.length]); if (back.join() !== [files.length, 3, 1].join()) fail(c, `after reload: photos, gaps, used = ${back}, message "${await say()}"`);
  await snap('7-reloaded');
  // tap the corners by hand
  const old = await page.evaluate(() => { document.getElementById('cor').click(); return __t.photos[0].len; }); await page.waitForTimeout(400);
  const cs = await page.evaluate(() => { const p = __t.photos[0], T = p.T; return p.quad.map(([x, y]) => { const z = T[6] * x + T[7] * y + T[8]; return __t.screen((T[0] * x + T[1] * y + T[2]) / z, (T[3] * x + T[4] * y + T[5]) / z); }); });
  for (const [x, y] of cs) { await page.touchscreen.tap(x, y); await page.waitForTimeout(80); }
  await idle(); const len = await page.evaluate(() => [__t.photos[0].len, !!__t.photos[0].userQuad]); if (!len[1] || Math.abs(len[0] / old - 1) > .04) fail(c, `corners tapped by hand: piece size ${old} -> ${len[0]}, used ${len[1]}`);
  console.log(`  done in ${((Date.now() - t0) / 1e3).toFixed(0)} s`);
}, { size: 2, page: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } });
stop();
