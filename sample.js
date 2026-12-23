// Draws a puzzle with known answers and "photographs" it with a virtual phone.
// Used by the example button and by the tests. Lengths are in piece widths unless noted.
function samplePuzzle({ seed = 7, N = 12, K = 9 } = {}) {
  let z = seed;
  const R = () => (z = (z * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) R();

  // Artwork in the spirit of the Wanderer: pale sky, fog, grey peaks, a dark rock and a dark figure
  const AS = 120, art = document.createElement('canvas');
  art.width = N * AS; art.height = K * AS;
  const q = art.getContext('2d'), W = art.width, H = art.height;
  const sky = q.createLinearGradient(0, 0, 0, H);
  [[0, '#93a9c4'], [.35, '#dcdfe2'], [.6, '#c9d0da'], [1, '#aab6c6']].forEach(s => sky.addColorStop(...s));
  q.fillStyle = sky; q.fillRect(0, 0, W, H);
  const poly = (c, p) => { q.fillStyle = c; q.beginPath(); p.forEach(([x, y], i) => q[i ? 'lineTo' : 'moveTo'](x * W, y * H)); q.fill(); };
  poly('#8e9db3', [[0, .5], [.18, .33], [.36, .5], [.62, .36], [.8, .5], [1, .4], [1, .7], [0, .7]]);
  poly('#6f7b8e', [[0, .62], [.12, .52], [.3, .66], [.72, .6], [.9, .5], [1, .58], [1, .74], [0, .74]]);
  for (let i = 0; i < 26; i++) { q.fillStyle = `rgba(238,240,243,${.15 + R() * .35})`; q.beginPath(); q.ellipse(R() * W, (.35 + R() * .6) * H, (.08 + R() * .16) * W, (.01 + R() * .035) * H, 0, 0, 7); q.fill(); }
  poly('#2c241d', [[.16, 1], [.3, .84], [.4, .72], [.5, .66], [.6, .71], [.7, .84], [.86, 1]]);
  poly('#3d3228', [[.3, 1], [.4, .8], [.5, .7], [.52, 1]]);
  poly('#1c211e', [[.455, .7], [.46, .42], [.485, .36], [.5, .33], [.515, .36], [.54, .42], [.545, .7]]);
  q.fillStyle = '#7b6a5c'; q.beginPath(); q.arc(.5 * W, .32 * H, .022 * H, 0, 7); q.fill();
  for (let i = 0; i < 2600; i++) { q.fillStyle = R() < .5 ? 'rgba(255,255,255,.07)' : 'rgba(20,24,32,.08)'; q.fillRect(R() * W, R() * H, 6 + R() * 40, 1 + R() * 4); }

  // Cut
  const E = () => ({ s: R() < .5 ? 1 : -1, p: .4 + R() * .2, h: .2 + R() * .06, w: .1 + R() * .035, k: (R() - .5) * .05, b: (R() - .5) * .03 });
  const hE = [...Array(K + 1)].map(() => [...Array(N)].map(E)), vE = [...Array(K)].map(() => [...Array(N + 1)].map(E));
  const J = [...Array(K + 1)].map((_, y) => [...Array(N + 1)].map((_, x) => [x + (x && x < N ? (R() - .5) * .11 : 0), y + (y && y < K ? (R() - .5) * .11 : 0)]));
  const side = (A, B, e, flat) => {
    if (flat) return [A, B];
    const dx = B[0] - A[0], dy = B[1] - A[1], f = (t, n) => [A[0] + dx * t - dy * n * e.s, A[1] + dy * t + dx * n * e.s], o = [];
    const bz = (a, b, c, d) => { for (let i = 0; i <= 12; i++) { const t = i / 12, u = 1 - t; o.push([0, 1].map(k => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k])); } };
    const { p, h, w, k, b } = e;
    bz(f(0, 0), f(p * .6, b), f(p - w * .3, -.01), f(p - w * .5, h * .35));
    bz(f(p - w * .5, h * .35), f(p - w * 1.5 + k, h * .8), f(p - w + k, h * 1.1), f(p + k, h * 1.1));
    bz(f(p + k, h * 1.1), f(p + w + k, h * 1.1), f(p + w * 1.5 + k, h * .8), f(p + w * .5, h * .35));
    bz(f(p + w * .5, h * .35), f(p + w * .3, -.01), f(1 - (1 - p) * .6, -b), f(1, 0));
    return o;
  };
  const path = (x, y) => [
    ...side(J[y][x], J[y][x + 1], hE[y][x], y === 0), ...side(J[y][x + 1], J[y + 1][x + 1], vE[y][x + 1], x === N - 1),
    ...side(J[y + 1][x], J[y + 1][x + 1], hE[y + 1][x], y === K - 1).reverse(), ...side(J[y][x], J[y + 1][x], vE[y][x], x === 0).reverse()];

  // One photo. items: [{x, y (which piece), X, Y (where its middle lies), t (turn)}]
  // cam: tilt in degrees around both axes; tau: piece thickness; s: pixels per piece width
  function photo(items, { w, h, s, tilt = [0, 0], f = .8, tau = .1, gain = [1, 1, 1], noise = 3, shift = [0, 0] }) {
    const pw = Math.round(w * s), ph = Math.round(h * s), c = document.createElement('canvas'); c.width = pw; c.height = ph;
    const g = c.getContext('2d', { willReadFrequently: true }), F = f * Math.hypot(pw, ph);
    // tilted camera above (cx, cy), looking at the middle of the scene
    const [a, b] = tilt.map(v => v * Math.PI / 180), ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const Rm = [[cb, 0, sb], [sa * sb, ca, -sa * cb], [-ca * sb, sa, ca * cb]], cx = pw / 2 - F * Rm[2][0] / Rm[2][2] + shift[0] * s, cy = ph / 2 - F * Rm[2][1] / Rm[2][2] + shift[1] * s;
    g.fillStyle = '#ab7836'; g.fillRect(0, 0, pw, ph);
    for (let i = 0; i < 160; i++) { g.fillStyle = R() < .5 ? 'rgba(120,76,26,.13)' : 'rgba(205,150,80,.12)'; g.fillRect(0, R() * ph, pw, 1 + R() * 5); }
    const trace = p => { g.beginPath(); p.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](v[0], v[1])); g.closePath(); };
    const at = (o, H, dx = 0, dy = 0) => { // raised by H: seen larger, pushed away from the point below the camera
      const m = F / (F - H * s); g.setTransform(1, 0, 0, 1, cx + (o.X * s - cx) * m + dx * s, cy + (o.Y * s - cy) * m + dy * s); g.rotate(o.t); g.scale(s * m, s * m); g.translate(-(o.x + .5), -(o.y + .5)); };
    const P = items.map(o => path(o.x, o.y));
    items.forEach((o, i) => { at(o, 0, .03, .035); trace(P[i]); g.fillStyle = 'rgba(66,38,10,.85)'; g.fill(); });
    if (tau) items.forEach((o, i) => { for (let k = 0; k < 6; k++) { at(o, tau * k / 6); trace(P[i]); g.fillStyle = '#85827b'; g.fill(); } });
    items.forEach((o, i) => { at(o, tau); trace(P[i]); g.save(); g.clip(); g.drawImage(art, 0, 0, N, K); g.restore(); g.lineWidth = .008; g.strokeStyle = 'rgba(70,74,84,.7)'; g.stroke(); });
    g.setTransform(1, 0, 0, 1, 0, 0);
    const to = ([X, Y]) => { const v = [X * s - cx, Y * s - cy, F], p = Rm.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]); return [F * p[0] / p[2] + pw / 2, F * p[1] / p[2] + ph / 2]; };
    const src = g.getImageData(0, 0, pw, ph).data, o = g.createImageData(pw, ph), bg = [171, 120, 54];
    for (let y = 0, i = 0; y < ph; y++) for (let x = 0; x < pw; x++, i += 4) {
      const v = [x - pw / 2, y - ph / 2, F], d = [0, 1, 2].map(k => Rm[0][k] * v[0] + Rm[1][k] * v[1] + Rm[2][k] * v[2]);
      const X = F * d[0] / d[2] + cx, Y = F * d[1] / d[2] + cy, L = .9 + .16 * x / pw - .12 * y / ph, n = noise * (R() + R() + R() - 1.5) * 1.6;
      const inside = X >= 0 && Y >= 0 && X < pw - 1 && Y < ph - 1, u = X | 0, w2 = Y | 0, fx = X - u, fy = Y - w2, j = (w2 * pw + u) * 4;
      for (let k = 0; k < 3; k++) {
        const val = inside ? (src[j + k] * (1 - fx) + src[j + 4 + k] * fx) * (1 - fy) + (src[j + pw * 4 + k] * (1 - fx) + src[j + pw * 4 + 4 + k] * fx) * fy : bg[k];
        o.data[i + k] = val * L * gain[k] + n;
      }
      o.data[i + 3] = 255;
    }
    g.putImageData(o, 0, 0);
    c.focal = F; c.to = to; c.items = items;
    return c;
  }
  // Finished puzzle with the pieces in `out` missing, one piece width of board around it
  const boardPhoto = (out, o = {}) => {
    const items = [];
    for (let y = 0; y < K; y++) for (let x = 0; x < N; x++) if (!out.some(p => p[0] === x && p[1] === y)) items.push({ x, y, X: x + 1.5, Y: y + 1.5, t: 0 });
    return photo(items, { w: N + 2, h: K + 2, s: 100, ...o });
  };
  // Loose pieces scattered in rows
  const loosePhoto = (list, o = {}) => {
    const cols = o.cols || 5, rows = Math.ceil(list.length / cols), gap = 1.75;
    return photo(list.map(([x, y], i) => ({ x, y, X: (i % cols + .75) * gap + (R() - .5) * .12, Y: ((i / cols | 0) + .75) * gap + (R() - .5) * .12, t: R() * 6.283 })), { w: (cols + .5) * gap, h: (rows + .5) * gap, s: 180, ...o });
  };
  // Missing pieces: single gaps plus one large hole. The border stays complete.
  const holes = (singles, hole) => {
    const out = [], has = (x, y) => out.some(p => p[0] === x && p[1] === y);
    const hx = 1 + (R() * (N - 2 - hole[0]) | 0), hy = 1 + (R() * (K - 2 - hole[1]) | 0);
    for (let y = 0; y < hole[1]; y++) for (let x = 0; x < hole[0]; x++) out.push([hx + x, hy + y]);
    for (let n = 0, t = 0; n < singles && t < 900; t++) { const x = 1 + (R() * (N - 2) | 0), y = 1 + (R() * (K - 2) | 0); if (has(x, y) || has(x - 1, y) || has(x + 1, y) || has(x, y - 1) || has(x, y + 1)) continue; out.push([x, y]); n++; }
    return out;
  };
  // What the piece at x, y has on its right, lower, left, upper side: 1 leg, -1 opening, 0 flat
  const knob = (x, y, k) => k === 0 ? (x === N - 1 ? 0 : -vE[y][x + 1].s) : k === 1 ? (y === K - 1 ? 0 : hE[y + 1][x].s) : k === 2 ? (x ? vE[y][x].s : 0) : y ? -hE[y][x].s : 0;
  return { knob, N, K, R, boardPhoto, loosePhoto, holes, shuffle: a => { for (let i = a.length - 1; i > 0; i--) { const j = R() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; } };
}
