// The measuring engine on generated puzzles: one photo of the puzzle, three photos of loose pieces,
// each from its own distance and angle. Every right answer is known.
//   node test/engine.mjs [-v] [--pics=folder] [name filter]    --pics saves a picture of every bad fit
import fs from 'node:fs';
import { parallel, script } from './browser.mjs';

const kinds = {
  'straight above':      { tilt: 0, tau: 0 },
  'thick pieces':        { tilt: 0, tau: .1 },
  'tilted 5°':           { tilt: 5, tau: .1 },
  'tilted 12°':          { tilt: 12, tau: .1 },
  'small puzzle photo':  { tilt: 4, tau: .1, s: 68 },
  'other light':         { tilt: 5, tau: .1, light: true },
  'thin pieces':         { tilt: 5, tau: .06 },
  'count off by 3%':     { tilt: 5, tau: .1, count: 1.03 },
};
const args = process.argv.slice(2), verbose = args.includes('-v'), pics = args.find(a => a.startsWith('--pics='))?.slice(7), filter = args.find(a => a[0] !== '-') || '';
const seeds = [7, 21, 99], jobs = Object.entries(kinds).filter(([k]) => k.includes(filter)).flatMap(([name, o]) => seeds.map(seed => ({ name, seed, pics: !!pics, ...o })));

const res = await parallel(jobs, async (page, job) => {
  await page.goto('about:blank');
  for (const f of ['sample.js', 'engine.js']) await script(page, f);
  return page.evaluate(async job => {
    const P = samplePuzzle({ seed: job.seed }), D = samplePuzzle({ seed: job.seed + 1000 }), R = P.R, T = () => [(R() < .5 ? -1 : 1) * job.tilt * (.6 + R() * .4), (R() - .5) * job.tilt], E = engine(), t0 = performance.now();
    const gain = () => job.light ? [.85 + R() * .25, .85 + R() * .15, .8 + R() * .35] : [1, 1, 1];
    const out = P.holes(7, [3, 3]), px = c => ({ data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, f: c.focal });
    const list = P.shuffle([...out]), extra = []; for (let i = 0; i < 24; i++) extra.push([1 + i % 10, 1 + (i / 10 | 0)]);
    const mk = { tau: job.tau }, a = P.boardPhoto(out, { ...mk, s: job.s || 100, tilt: T(), gain: gain() }), l1 = P.loosePhoto(list.slice(0, 8), { ...mk, tilt: T(), cols: 4, s: 170, gain: gain() }), l2 = P.loosePhoto(list.slice(8), { ...mk, tilt: T(), cols: 4, s: 210, gain: gain() }), l3 = D.loosePhoto(extra, { ...mk, tilt: T(), cols: 6, s: 160, gain: gain() });
    if (job.shots) return [a, l1, l2, l3].map(c => c.toDataURL('image/jpeg', .85));
    const t1 = performance.now(), b = E.puzzle('b', { ...px(a), count: P.N * P.K * (job.count || 1) }); if (!b.quad) return { ...job, err: 'puzzle corners not found' };
    const err = Math.max(...[[1, 1], [P.N + 1, 1], [P.N + 1, P.K + 1], [1, P.K + 1]].map((p, i) => { const q = a.to(p); return Math.hypot(q[0] - b.quad[i][0], q[1] - b.quad[i][1]); }));
    const L = { p1: [l1, list.slice(0, 8)], p2: [l2, list.slice(8)], p3: [l3, []] }, found = {}; for (const k in L) { const r = E.pieces(k, px(L[k][0])); found[k] = r; }
    const t2 = performance.now(), rows = [], pics = [], has = (x, y) => out.some(p => p[0] === x && p[1] === y);
    // which piece did it find? The one lying where the engine says it lies.
    const via = (T, [x, y]) => { if (!T) return [x, y]; const z = T[6] * x + T[7] * y + T[8]; return [(T[0] * x + T[1] * y + T[2]) / z, (T[3] * x + T[4] * y + T[5]) / z]; };
    const nameOf = (id, i) => { const [c, own] = L[id], r = found[id], p = r.p[i]; const it = c.items.find(o => { const q = via(r.T, c.to([o.X, o.Y])); return Math.hypot(q[0] - p.X, q[1] - p.Y) < r.len * .35; }); return it && own.length ? it.x + ',' + it.y : 'other'; };
    const s = b.len; // gap position in the straightened photo: grid step = piece width
    const x0 = E._box().x0, y0 = E._box().y0, sx = E._box().w / P.N, sy = E._box().h / P.K;
    for (const [x, y] of out) {
      const closed = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(d => !has(x + d[0], y + d[1])).length; if (closed < 2) continue;
      const gx = x0 + (x + .5 + (R() - .5) * .2) * sx, gy = y0 + (y + .5 + (R() - .5) * .2) * sy;
      const r = E.search({ x: gx, y: gy }, [], () => 0), names = r.hits.map(k => nameOf(k.id, k.i)), at = names.indexOf(x + ',' + y), w = r.hits.find((k, i) => i !== at);
      if (job.pics && (at < 0 || r.hits[at].fit > 1.7)) {
        const c = document.createElement('canvas'); c.width = 1000; c.height = 500; const g = c.getContext('2d'), z = 500 / (2.4 * s), im = document.createElement('canvas'); im.width = b.img.w; im.height = b.img.h; im.getContext('2d').putImageData(new ImageData(b.img.data, b.img.w, b.img.h), 0, 0);
        g.setTransform(z, 0, 0, z, 250 - gx * z, 250 - gy * z); g.drawImage(im, 0, 0); g.fillStyle = 'red'; for (const q of E.edge({ x: gx, y: gy }).pts) g.fillRect(q[0] - .6, q[1] - .6, 1.2, 1.2);
        let id, ix; for (const k in L) found[k].p.forEach((p, i) => { if (nameOf(k, i) === x + ',' + y) { id = k; ix = i; } }); const p = E._lib.get(id)[ix], k = r.hits[at];
        g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(500, 0, 500, 500); g.strokeStyle = '#06c'; g.lineWidth = 2;
        if (k) { g.setTransform(z, 0, 0, z, 250 - gx * z, 250 - gy * z); g.translate(k.x, k.y); g.rotate(k.rot); g.scale(s, s); g.lineWidth = .012; g.beginPath(); p.out.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.closePath(); g.stroke(); }
        g.setTransform(200, 0, 0, 200, 750, 250); g.lineWidth = .01; g.beginPath(); p.out.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.closePath(); g.stroke(); if (p.quad) { g.fillStyle = 'red'; p.quad.forEach(q => g.fillRect(q[0] - .02, q[1] - .02, .04, .04)); }
        pics.push([`${job.seed}-${x}-${y}-${closed}s-${at < 0 ? 'none' : r.hits[at].fit.toFixed(1)}`, c.toDataURL('image/png')]);
      }
      rows.push({ closed, at, fit: r.hits[at]?.fit, sc: r.hits[at]?.sc, col: r.hits[at]?.col, nu: r.hits[at]?.nuis, wrong: w?.sc, wfit: w?.fit, wcol: w?.col });
    }
    return { ...job, err: 0, cornerErr: err, tilt: [b.tilt, ...Object.values(found).map(f => f.tilt)], count: Object.values(found).map(f => f.p.length).join('/'), rows, pics, ms: [t1 - t0, t2 - t1, performance.now() - t2].map(Math.round) };
  }, job);
});

if (pics) for (const r of res) for (const [n, d] of r.pics || []) fs.writeFileSync(`${pics}/${r.name.replace(/\W+/g, '_')}-${n}.png`, Buffer.from(d.split(',')[1], 'base64'));
let bad = 0;
for (const name of new Set(jobs.map(j => j.name))) {
  const R = res.filter(r => r.name === name), rows = R.flatMap(r => r.rows || []), f = (a, d = 2) => a.length ? a.sort((x, y) => x - y)[a.length >> 1].toFixed(d) + '/' + a[a.length - 1].toFixed(d) : '-';
  const by = c => { const s = rows.filter(r => c(r.closed)); return `${s.filter(r => r.at === 0).length}/${s.length}`; };
  console.log(`${name.padEnd(19)} right piece first: closed gap ${by(c => c === 4)}, 3 sides ${by(c => c === 3)}, corner ${by(c => c === 2)} | right fit med/max ${f(rows.filter(r => r.at >= 0).map(r => r.fit))} | best wrong min ${rows.length ? Math.min(...rows.map(r => r.wrong ?? 99)).toFixed(2) : '-'}`);
  bad += rows.filter(r => r.closed === 4 && r.at !== 0).length + R.filter(r => r.err).length;
  if (verbose) for (const r of R) { console.log(`  seed ${r.seed}`, r.err || `corner err ${r.cornerErr.toFixed(1)}px tilt ${r.tilt.map(t => t.toFixed(1))} found ${r.count} ms draw/analyse/search ${r.ms}`); for (const q of r.rows || []) console.log(`    ${q.closed} sides: rank ${q.at + 1} fit ${q.fit?.toFixed(2)} score ${q.sc?.toFixed(2)} colour ${q.col?.toFixed(0)} scale/offset/thick ${q.nu?.map(v => v.toFixed(3))} | wrong ${q.wrong?.toFixed(2)} fit ${q.wfit?.toFixed(2)} colour ${q.wcol?.toFixed(0)}`); }
}
if (bad) { console.log(`${bad} closed gaps wrong`); process.exitCode = 1; }
