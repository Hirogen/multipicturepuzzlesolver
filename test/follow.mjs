// A new photo of the same pieces: is every piece recognised again, and never taken for another one? A third of the pieces is gone
// in the new photo. Drawn pieces lie in a new order under other light; the real box photo is bent, turned, tinted and saved again.
// Also: where are places on the puzzle in a new photo of it, taken from the other side?
//   node test/follow.mjs [-v] [drawn|real]
import { parallel, script } from './browser.mjs'; import { base64, photos } from './photos.mjs';
const names = photos().slice(1), verbose = process.argv.includes('-v'), only = process.argv.slice(2).find(a => a[0] !== '-') || '';
const jobs = [...[[3, 60], [8, 60], [5, 100]].map(([seed, s]) => ({ name: `drawn, ${s} pixels per piece`, seed, s })), ...(names.length ? [{ name: 'real box photo', file: base64(names[0]) }] : [])].filter(j => j.name.includes(only));
const res = await parallel(jobs, async (page, job) => {
  await page.goto('about:blank'); for (const f of ['sample.js', 'engine.js']) await script(page, f);
  return page.evaluate(async job => {
    const E = engine(), data = (c, m = 1600) => { const k = Math.min(1, m / Math.max(c.width, c.height)), d = document.createElement('canvas'); d.width = Math.round(c.width * k); d.height = Math.round(c.height * k); const g = d.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, d.width, d.height); return { data: g.getImageData(0, 0, d.width, d.height).data, w: d.width, h: d.height, full: c.width }; };
    let seed = 5; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, out = {}; let a, b, where, f = [1200, 1200];
    if (job.file) {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + job.file; await im.decode(); a = document.createElement('canvas'); a.width = im.width; a.height = im.height; const g = a.getContext('2d'); g.drawImage(im, 0, 0); const s = data(a).data, W = a.width, H = a.height, t = -.4, z = .95, w = 1750, h = 1500, c = document.createElement('canvas'); c.width = w; c.height = h; const o = c.getContext('2d').createImageData(w, h), px = 6e-5, py = -4e-5;
      // turned, a little smaller, tilted; slightly unsharp, other light
      const to = (x, y) => { x -= W / 2; y -= H / 2; const u = (x * Math.cos(t) - y * Math.sin(t)) * z, v = (x * Math.sin(t) + y * Math.cos(t)) * z, q = 1 + px * u + py * v; return [u / q + w / 2, v / q + h / 2]; }; where = p => to(p.x, p.y);
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const X = x - w / 2, Y = y - h / 2, q = 1 / (1 - px * X - py * Y), u = X * q / z, v = Y * q / z, sx = u * Math.cos(t) + v * Math.sin(t) + W / 2, sy = -u * Math.sin(t) + v * Math.cos(t) + H / 2, l = (x / w - .5) * -22 + (y / h - .5) * 14, n = (R() + R() - 1) * 5; o.data[i + 3] = 255; const m = (r, k) => { const c = Math.max(0, Math.min(W - 1.01, r[0])), d = Math.max(0, Math.min(H - 1.01, r[1])), e = c | 0, f = d | 0, j = (f * W + e) * 4; return (s[j + k] * (1 - c + e) + s[j + 4 + k] * (c - e)) * (1 - d + f) + (s[j + W * 4 + k] * (1 - c + e) + s[j + W * 4 + 4 + k] * (c - e)) * (d - f); }; for (let k = 0; k < 3; k++) o.data[i + k] = (sx < 0 || sy < 0 || sx > W - 1 || sy > H - 1 ? [150, 130, 100][k] : (m([sx - .35, sy], k) + m([sx + .35, sy], k) + m([sx, sy - .35], k) + m([sx, sy + .35], k)) / 4) * [1.04, 1, .94][k] + l + n; }
      c.getContext('2d').putImageData(o, 0, 0); const e = new Image(); e.src = c.toDataURL('image/jpeg', .85); await e.decode(); b = c; b.getContext('2d').drawImage(e, 0, 0);
    } else {
      const P = samplePuzzle({ seed: job.seed }), all = []; for (let y = 1; y < 8; y++) for (let x = 1; x < 11; x++) all.push([x, y]); const list = P.shuffle(all).slice(0, 56), A = P.loosePhoto(list, { cols: 8, s: job.s, tau: .07, f: .6, tilt: [4, -3] }), B = P.loosePhoto(P.shuffle([...list]), { cols: 7, s: job.s * 1.08, tau: .07, f: .6, tilt: [-5, 4], gain: [1.03, .99, .93] }); a = A; b = B; f = [A.focal, B.focal];
      where = p => { const i = A.items.reduce((m, i) => { const q = A.to([i.X, i.Y]), d = Math.hypot(q[0] - p.x, q[1] - p.y); return d < m.d ? { d, i } : m; }, { d: 1e9 }).i, o = B.items.find(o => o.x === i.x && o.y === i.y); return B.to([o.X, o.Y]); };
      // the puzzle itself, second photo from the other side of the table
      const gone = P.holes(5, [3, 2]), U = P.boardPhoto(gone, { s: 70, tilt: [4, 3] }), V = P.boardPhoto(gone.slice(4), { s: 60, tilt: [-5, 2], gain: [1.05, 1, .92] }), T = document.createElement('canvas'); T.width = V.width; T.height = V.height; const g = T.getContext('2d'); g.translate(V.width, V.height); g.rotate(Math.PI); g.drawImage(V, 0, 0); const quad = (S, turn) => { const q = [[1, 1], [P.N + 1, 1], [P.N + 1, P.K + 1], [1, P.K + 1]].map(p => S.to(p)); return turn ? [2, 3, 0, 1].map(i => [V.width - q[i][0], V.height - q[i][1]]) : q; };
      const m = E.moved({ quad: quad(U), small: data(U, 400) }, { quad: quad(V, true), small: data(T, 400) }, gone.map(([x, y]) => U.to([x + 1.5, y + 1.5]))); out.moved = m ? Math.max(...m.map((p, i) => { const q = V.to([gone[i][0] + 1.5, gone[i][1] + 1.5]); return Math.hypot(V.width - q[0] - p[0], V.height - q[1] - p[1]); })) / 60 : 9;
    }
    const da = data(a), db = data(b), ra = E.photo('a', { big: da, small: da, f: f[0] * da.w / a.width, role: 'pieces' }, E.detect(da, E.KINDS)), all = E.detect(db, E.KINDS), ka = a.width / da.w, kb = b.width / db.w;
    const len = ra.len, spots = ra.pieces.map(p => where({ x: p.x * ka, y: p.y * ka }).map(v => v / kb)), gone = spots.filter((_, i) => i % 3 === 0), rb = E.photo('b', { big: db, small: db, f: f[1] * db.w / b.width, role: 'pieces' }, all.filter(c => !gone.some(q => Math.hypot(q[0] - c.x, q[1] - c.y) < len * .4))), m = E.follow('a', 'b', true);
    const rows = spots.map((q, i) => ({ gone: i % 3 === 0, k: rb.pieces.findIndex(p => Math.hypot(p.x - q[0], p.y - q[1]) < len * .3), m: m.found[i], l: m.last[i], t: null })); rows.forEach((r, i) => { r.t = r.k >= 0 && !r.gone ? m.all[i][r.k] : null; }); return { ...out, n: rb.pieces.length, rows };
  }, job);
});
res.forEach((r, i) => {
  const there = r.rows.filter(q => !q.gone && q.k >= 0), ok = there.filter(q => q.m === q.k).length, wrong = r.rows.filter(q => q.m >= 0 && (q.gone || q.m !== q.k)).length;
  if (verbose) { const q = (a, f) => a.sort((x, y) => x - y)[a.length * f | 0]?.toFixed(2), T = there.filter(q => q.t); console.log('  same piece: outline', [.5, .9].map(f => q(T.map(t => t.t.out), f)).join(' '), 'pattern', [.5, .9].map(f => q(T.map(t => t.t.res), f)).join(' '), '| lead', [.1, .3, .5].map(f => q(T.filter(t => t.l && t.l.i === t.k).map(t => t.l.gap), f)).join(' '), '| wrong matches', r.rows.filter(q => q.l && (q.gone || q.l.i !== q.k)).map(q => q.l.cost.toFixed(1) + '/' + q.l.gap.toFixed(1)).join('  ')); }
  console.log(`${jobs[i].name}: ${ok} of ${there.length} pieces recognised in the new photo, ${wrong} mixed up${r.moved == null ? '' : `, places on the puzzle off by ${(r.moved * 100).toFixed(1)}% of a piece`}`);
  if (ok < there.length * .7 || wrong > 1 || r.moved > .1) { console.log('FAILED'); process.exitCode = 1; }
});
