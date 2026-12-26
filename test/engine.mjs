// The measuring engine on drawn puzzles where every right answer is known: one photo of the puzzle and
// photos of loose pieces, each from its own distance and angle, with 80 pieces to choose from.
//   node test/engine.mjs [-v] [name filter]
import { parallel, script } from './browser.mjs';

const kinds = { // s: pixels per piece in the puzzle photo
  'sent by messenger':  { tilt: 5, tau: .07, s: 36, loose: 55, first: .45, top3: .6 },
  'original photo':     { tilt: 5, tau: .07, s: 75, loose: 90, first: .85, top3: .95 },
  'tilted 12°':         { tilt: 12, tau: .07, s: 75, loose: 90, first: .8, top3: .9 },
  'other light':        { tilt: 5, tau: .07, s: 75, loose: 90, light: true, first: .8, top3: .9 },
};
const args = process.argv.slice(2), verbose = args.includes('-v'), filter = args.find(a => a[0] !== '-') || '', seeds = [7, 21, 99], jobs = Object.entries(kinds).filter(([k]) => k.includes(filter)).flatMap(([name, o]) => seeds.map(seed => ({ name, seed, ...o })));
const res = await parallel(jobs, async (page, job) => {
  await page.goto('about:blank'); for (const f of ['sample.js', 'engine.js']) await script(page, f);
  return page.evaluate(async job => {
    const P = samplePuzzle({ seed: job.seed }), D = samplePuzzle({ seed: job.seed + 1000 }), R = P.R, T = () => [(R() < .5 ? -1 : 1) * job.tilt * (.6 + R() * .4), (R() - .5) * job.tilt], gain = () => job.light ? [.88 + R() * .2, .9 + R() * .1, .85 + R() * .25] : [1, 1, 1], E = engine();
    const out = P.holes(7, [3, 3]), list = P.shuffle([...out]), other = []; for (let i = 0; i < 64; i++) other.push([1 + i % 10, 1 + (i / 10 | 0)]);
    const o = { tau: job.tau, f: .6 }, shots = [P.boardPhoto(out, { ...o, s: job.s, tilt: T(), gain: gain() }), P.loosePhoto(list, { ...o, tilt: T(), cols: 5, s: job.loose, gain: gain() }), D.loosePhoto(other.slice(0, 32), { ...o, tilt: T(), cols: 7, s: job.loose, gain: gain() }), D.loosePhoto(other.slice(32), { ...o, tilt: T(), cols: 7, s: job.loose, gain: gain() })];
    const get = (c, m) => { const k = Math.min(1, m / Math.max(c.width, c.height)), d = document.createElement('canvas'); d.width = Math.round(c.width * k); d.height = Math.round(c.height * k); const g = d.getContext('2d'); g.drawImage(c, 0, 0, d.width, d.height); return { data: g.getImageData(0, 0, d.width, d.height).data, w: d.width, h: d.height }; };
    const t0 = performance.now(), found = shots.map((c, i) => { const small = get(c, 1600); return E.photo('f' + i, { big: get(c, 3200), small, f: c.focal, role: i ? 'pieces' : 'puzzle' }, E.detect(small, E.KINDS)); }), t1 = performance.now(); if (!found[0].quad) return { ...job, err: 'border not found' };
    const r = E.search({ x0: 0, y0: 0, x1: shots[0].width, y1: shots[0].height }, [], [], {}, () => 0), rows = [], clash = r.places.flatMap(p => p.c.filter(c => c.sure).map(c => { const g = [...Array(P.N * P.K).keys()].map(i => [i % P.N, i / P.N | 0]).find(([x, y]) => { const q = shots[0].to([x + 1.5, y + 1.5]); return Math.hypot(q[0] - c.at[0], q[1] - c.at[1]) < job.s * .4; }); return g && [[1, 0], [0, 1], [-1, 0], [0, -1]].some(([dx, dy], k) => !out.some(o => o[0] === g[0] + dx && o[1] === g[1] + dy) && c.edge[k] && c.edge[k].kind !== P.knob(g[0], g[1], k)); })).filter(Boolean).length, has = (x, y) => out.some(p => p[0] === x && p[1] === y);
    for (const [x, y] of out) { const closed = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(d => !has(x + d[0], y + d[1])).length; if (closed < 2) continue; const g = shots[0].to([x + 1.5, y + 1.5]), it = shots[1].items.find(i => i.x === x && i.y === y), z = shots[1].to([it.X, it.Y]), k = found[1].pieces.findIndex(p => Math.hypot(p.x - z[0], p.y - z[1]) < job.loose * .4), p = r.places.find(p => Math.hypot(p.x - g[0], p.y - g[1]) < job.s * .4), at = p ? p.c.findIndex(c => c.id === 'f1' && c.i === k) : -1; rows.push({ closed, at, k, sc: p?.c[at]?.sc, sure: p?.c[at]?.sure, fit: p?.c[at]?.fit, top: p?.c[0] && { sc: p.c[0].sc, sure: p.c[0].sure, ok: at === 0 }, chance: p?.chance }); }
    return { ...job, rows, clash, n: found.map(f => f.pieces.length).join('/'), tilt: found.map(f => f.tilt.toFixed(1)).join('/'), ms: [t1 - t0, performance.now() - t1].map(Math.round).join('/') };
  }, job);
});
for (const name of new Set(jobs.map(j => j.name))) {
  const R = res.filter(r => r.name === name), rows = R.flatMap(r => r.rows || []), n = rows.length, c = f => rows.filter(f).length, share = f => c(f) / n; for (const r of R) if (r.err) { console.log(name, r.seed, r.err); process.exitCode = 1; }
  console.log(`${name.padEnd(18)} right piece first ${c(r => r.at === 0)}/${n}, in the top 3 ${c(r => r.at >= 0 && r.at < 3)}/${n} | marked sure: ${c(r => r.top?.sure === 2 && r.top.ok)} right, ${c(r => r.top?.sure === 2 && !r.top.ok)} wrong | not detected ${c(r => r.k < 0)} | leg against leg or opening against opening: ${R.reduce((a, r) => a + (r.clash || 0), 0)}`); if (R.some(r => r.clash)) { console.log('FAILED: legs and openings must match'); process.exitCode = 1; }
  if (verbose) for (const r of R) { console.log(`  seed ${r.seed} found ${r.n} tilt ${r.tilt} ms photos/search ${r.ms}`); for (const q of r.rows || []) console.log(`    ${q.closed} sides: rank ${q.at + 1} score ${q.sc?.toFixed(1)} fit ${q.fit?.toFixed(2)} | top ${q.top?.sc.toFixed(1)} chance ${q.chance?.toFixed(1)}${q.k < 0 ? ' piece not detected' : ''}`); }
  const k = kinds[name]; if (!n || share(r => r.at === 0) < k.first || share(r => r.at >= 0 && r.at < 3) < k.top3) { console.log(`FAILED: ${name} needs ${k.first * 100}% first and ${k.top3 * 100}% in the top 3`); process.exitCode = 1; }
}
