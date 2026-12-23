// All measuring happens in here. It runs in a Web Worker and has no access to the page.
// "Piece width" (LEN) = square root of a typical piece's area. Pieces are stored in that unit,
// so photos taken from different distances can be compared.
function engine() {
  'use strict';
  const GRID = 80;          // distance-field cells per piece width
  const CGRID = 40;         // colour cells per piece width
  const TAU = .09;          // piece thickness / piece width (about 1.8 mm / 20 mm)
  const REF = [171, 120, 54]; // every photo is colour-balanced so the bare board has this colour
  let board = null;
  const lib = new Map();    // photo id -> pieces

  // ---------- geometry ----------
  const hyp = Math.hypot, dist = (a, b) => hyp(a[0] - b[0], a[1] - b[1]);
  function homography(A, B) { // 4 points A -> 4 points B, row-major 3x3
    const m = [];
    for (let i = 0; i < 4; i++) { const [x, y] = A[i], [u, v] = B[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
    const s = gauss(m); return s.concat(1);
  }
  function gauss(m) { // solves an n x (n+1) system in place
    const n = m.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let j = i; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
      [m[i], m[p]] = [m[p], m[i]]; const d = m[i][i] || 1e-12;
      for (let j = 0; j < n; j++) if (j !== i) { const f = m[j][i] / d; if (f) for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k]; }
    }
    return m.map((r, i) => r[n] / (r[i] || 1e-12));
  }
  const mul = (a, b) => { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6]); return o; };
  const inv = m => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = c * h - b * i, C = b * f - c * e, t = a * A + d * B + g * C; return [A, B, C, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(v => v / t); };
  const ap = (h, x, y) => { const z = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z, z]; };
  const area4 = q => { let s = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };

  // Redraw the photo through T (photo -> straight view). `keep`: region that must stay sharp if the result is too big.
  function warp(img, T, cap, keep, fill) {
    const { d: src, w, h } = img, zc = Math.sign(ap(T, w / 2, h / 2)[2]);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of [[0, 0], [w, 0], [w, h], [0, h]].map(p => ap(T, ...p))) { if (p[2] * zc <= 0) throw Error('corners'); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const size = () => Math.min(1, cap / Math.max(x1 - x0, y1 - y0), Math.sqrt(12.6e6 / ((x1 - x0) * (y1 - y0))));
    if (keep && size() < 1) { const m = .12 * Math.max(keep[2] - keep[0], keep[3] - keep[1]); x0 = Math.max(x0, keep[0] - m); y0 = Math.max(y0, keep[1] - m); x1 = Math.min(x1, keep[2] + m); y1 = Math.min(y1, keep[3] + m); }
    const k = size(), nw = Math.round((x1 - x0) * k), nh = Math.round((y1 - y0) * k);
    if (!(nw >= 150 && nh >= 150)) throw Error('corners');
    const o = new Uint8ClampedArray(nw * nh * 4), I = inv(T);
    for (let y = 0, i = 0; y < nh; y++) {
      const Y0 = (y + .5) / k + y0;
      for (let x = 0; x < nw; x++, i += 4) {
        const X0 = (x + .5) / k + x0, z = I[6] * X0 + I[7] * Y0 + I[8], X = (I[0] * X0 + I[1] * Y0 + I[2]) / z - .5, Y = (I[3] * X0 + I[4] * Y0 + I[5]) / z - .5;
        o[i + 3] = 255;
        if (!(X >= 0 && Y >= 0 && X < w - 1 && Y < h - 1)) { o[i] = fill[0]; o[i + 1] = fill[1]; o[i + 2] = fill[2]; continue; }
        const a = X | 0, b = Y | 0, f = X - a, g = Y - b, j = (b * w + a) * 4, l = j + w * 4;
        for (let c = 0; c < 3; c++) o[i + c] = (src[j + c] * (1 - f) + src[j + 4 + c] * f) * (1 - g) + (src[l + c] * (1 - f) + src[l + 4 + c] * f) * g;
      }
    }
    return { d: o, w: nw, h: nh, k, x0, y0 };
  }
  function shrink(img, n) { // average n x n blocks
    const w = img.w / n | 0, h = img.h / n | 0, o = new Uint8ClampedArray(w * h * 4);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { for (let c = 0; c < 3; c++) { let s = 0; for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) s += img.d[((y * n + v) * img.w + x * n + u) * 4 + c]; o[i + c] = s / (n * n); } o[i + 3] = 255; }
    return { d: o, w, h };
  }

  // Straighten from 4 clockwise corners of a rectangle. Without a known size, the phone's focal length gives its proportions.
  function fromQuad(img, q, size, f) {
    const px = img.w / 2, py = img.h / 2, ray = (G, c) => [(G[c] - px * G[c + 6]) / f, (G[c + 3] - py * G[c + 6]) / f, G[c + 6]], len = v => hyp(...v);
    const U = homography([[0, 0], [1, 0], [1, 1], [0, 1]], q);
    let ratio = len(ray(U, 0)) / len(ray(U, 1));
    if (size) { const [a, b] = size; ratio = dist(q[0], q[1]) + dist(q[2], q[3]) >= dist(q[1], q[2]) + dist(q[3], q[0]) ? Math.max(a, b) / Math.min(a, b) : Math.min(a, b) / Math.max(a, b); }
    const A = area4(q), rw = Math.sqrt(A * ratio), rh = Math.sqrt(A / ratio), T = homography(q, [[0, 0], [rw, 0], [rw, rh], [0, rh]]);
    // where the camera was: straight above cam.x/cam.y, at height cam.z
    const G = inv(T), b1 = ray(G, 0), b2 = ray(G, 1), b3 = ray(G, 2), l = 2 / (len(b1) + len(b2)) * Math.sign(b3[2]), r1 = b1.map(v => v * l), r2 = b2.map(v => v * l), t = b3.map(v => v * l);
    const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]], C = [r1, r2, r3].map(r => -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]));
    return { T, cam: { x: C[0], y: C[1], z: Math.abs(C[2]) }, box: [0, 0, rw, rh], tilt: Math.acos(Math.min(1, Math.abs(r3[2]))) * 57.3 };
  }
  // Loose pieces are all about the same size, so if they look smaller towards one side, the phone was tilted.
  function fromPieces(img, blobs, f) {
    const D = blobs.map(b => [1, (b.x - img.w / 2) / f, (b.y - img.h / 2) / f, Math.cbrt(b.a)]);
    let b = [D.map(d => d[3]).sort((a, b) => a - b)[D.length >> 1], 0, 0];
    for (let it = 0; it < 12; it++) {
      const sg = .022 * b[0], pr = (sg / (.14 * b[0])) ** 2, m = [[0, 0, 0, 0], [0, pr, 0, 0], [0, 0, pr, 0]];
      for (const d of D) { const r = d[3] - b[0] - b[1] * d[1] - b[2] * d[2], w = Math.min(1, 1.5 * sg / (Math.abs(r) || 1e-9)); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m[i][j] += w * d[i] * d[j]; }
      b = gauss(m);
    }
    const L = hyp(b[1] / b[0], b[2] / b[0], 1), n = [b[1] / b[0] / L, b[2] / b[0] / L, 1 / L], tilt = Math.acos(n[2]) * 57.3;
    const k = 1 / (1 + n[2]), Q = [1 - n[0] * n[0] * k, -n[0] * n[1] * k, -n[0], -n[0] * n[1] * k, 1 - n[1] * n[1] * k, -n[1], n[0], n[1], n[2]];
    const px = img.w / 2, py = img.h / 2;
    return { T: mul(mul([f, 0, px, 0, f, py, 0, 0, 1], Q), [1 / f, 0, -px / f, 0, 1 / f, -py / f, 0, 0, 1]), cam: { x: px, y: py, z: f }, tilt };
  }

  // ---------- which pixels are puzzle ----------
  function grow(m, W, H, r, v) { // spread value v by r pixels in a square
    for (let y = 0, o = 0; y < H; y++, o += W) for (let x = -r, last = -1e9; x < W; x++) { if (x + r < W && m[o + x + r] === v) last = x + r; if (x >= 0 && last >= x - r) m[o + x] = v; }
    const last = new Int32Array(W).fill(-1e9);
    for (let y = -r; y < H; y++) { if (y + r < H) for (let x = 0, o = (y + r) * W; x < W; x++) if (m[o + x] === v) last[x] = y + r; if (y >= 0) for (let x = 0, o = y * W; x < W; x++) if (last[x] >= y - r) m[o + x] = v; }
    return m;
  }
  function segment(img, thr) {
    const { d, w: W, h: H } = img, n = W * H, t = new Uint8Array(n), S = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) { const m = Math.max(d[j], d[j + 1], d[j + 2]); t[i] = m < 18 ? 120 : 255 * (m - Math.min(d[j], d[j + 1], d[j + 2])) / m; }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; S[i] = (4 * t[i] + 2 * (t[i - 1] + t[i + 1] + t[i - W] + t[i + W]) + t[i - W - 1] + t[i - W + 1] + t[i + W - 1] + t[i + W + 1]) >> 4; }
    if (thr == null) {
      const h = new Float64Array(256); for (const v of S) h[v]++;
      let T = 0, mu = 0, w = 0, s = 0, best = 0; thr = 90; for (let i = 0; i < 256; i++) { T += h[i]; mu += i * h[i]; }
      for (let i = 0; i < 256; i++) { w += h[i]; s += i * h[i]; if (!w || w === T) continue; const q = w * (T - w) * (s / w - (mu - s) / (T - w)) ** 2; if (q > best) { best = q; thr = i; } }
      thr = Math.max(45, Math.min(125, thr));
    }
    // colour of the bare board
    const hv = hist(); let c = 0;
    for (let i = 0; i < n; i += 7) if (S[i] >= thr) { c++; for (let k = 0; k < 3; k++) hv[k][d[i * 4 + k]]++; }
    const bg = hv.map((h, k) => { let s = 0, i = 0; if (!c) return REF[k]; for (; i < 255; i++) { s += h[i]; if (s >= c / 2) break; } return i; });
    // A saturated pixel is still puzzle if it is far darker than the board (rocks) or has another hue (sky)
    const M = new Uint8Array(n), D = new Uint8Array(n), dark = .3 * Math.max(...bg), a0 = bg[0] - bg[1], b0 = (bg[0] + bg[1]) / 2 - bg[2], n0 = hyp(a0, b0) || 1;
    for (let i = 0, j = 0; i < n; i++, j += 4) { const r = d[j], g = d[j + 1], b = d[j + 2]; if (Math.max(r, g, b) < dark) D[i] = 1; else if (t[i] >= thr) { const p = r - g, q = (r + g) / 2 - b; if (p * a0 + q * b0 < .5 * n0 * hyp(p, q)) D[i] = 1; } }
    const r = Math.max(2, Math.round(Math.max(W, H) * .0013)), O = grow(D.slice(), W, H, r, 0); grow(O, W, H, 2 * r, 1); // drops thin shadow lines
    for (let i = 0; i < n; i++) M[i] = S[i] < thr || (O[i] && D[i]) ? 1 : 0;
    for (let x = 0; x < W; x++) M[x] = M[(H - 1) * W + x] = 0; for (let y = 0; y < H; y++) M[y * W] = M[y * W + W - 1] = 0;
    grow(M, W, H, 1, 0); grow(M, W, H, 2, 1); grow(M, W, H, 1, 0);
    return { M, S, thr, bg, W, H };
  }
  function label({ M, W, H }) { // connected areas
    const L = new Int32Array(W * H), up = [0]; const root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (M[i]) { const a = x ? L[i - 1] : 0, b = y ? L[i - W] : 0; if (a && b) { const p = root(a), q = root(b); L[i] = Math.min(p, q); if (p !== q) up[Math.max(p, q)] = Math.min(p, q); } else if (a || b) L[i] = a || b; else { L[i] = up.length; up.push(up.length); } }
    const id = new Int32Array(up.length), c = [null];
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (L[i]) { const r = root(L[i]); let n = id[r]; if (!n) { n = id[r] = c.length; c.push({ n, a: 0, sx: 0, sy: 0, x0: W, x1: 0, y0: H, y1: 0 }); } L[i] = n; const k = c[n]; k.a++; k.sx += x; k.sy += y; if (x < k.x0) k.x0 = x; if (x > k.x1) k.x1 = x; if (y < k.y0) k.y0 = y; if (y > k.y1) k.y1 = y; }
    for (const k of c) if (k) { k.x = k.sx / k.a; k.y = k.sy / k.a; k.edge = k.x0 < 4 || k.y0 < 4 || k.x1 > W - 5 || k.y1 > H - 5; }
    return { L, c: c.slice(1) };
  }
  // The most common blob size. Pieces far from the middle look bigger because we see their side wall.
  function typical(c, img, cam) {
    const v = k => k.a * (1 - 1.15 * TAU * Math.min(1, hyp(k.x - cam.x, k.y - cam.y) / cam.z)), fr = c.filter(k => !k.edge && k.a > img.w * img.h * .0004).map(v).sort((a, b) => a - b);
    let A = 0, bn = 0; for (const a of fr) { const n = fr.filter(b => b > a * .72 && b < a * 1.38).length; if (n >= bn) { bn = n; A = a; } }
    const near = fr.filter(b => b > A * .72 && b < A * 1.38); return { A: near[near.length >> 1] || 0, n: near.length, fr: fr.length };
  }

  // ---------- pieces ----------
  function edt(f, w, h) { // squared distance to the nearest 0
    const n = Math.max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n), d = Float64Array.from(f);
    const one = (o, s, n) => { for (let i = 0; i < n; i++) g[i] = d[o + i * s]; let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20; for (let q = 1; q < n; q++) { let t; do { const r = v[k]; t = (g[q] + q * q - g[r] - r * r) / (2 * q - 2 * r); } while (t <= z[k] && --k > -1); k++; v[k] = q; z[k] = t; z[k + 1] = 1e20; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[o + q * s] = (q - v[k]) ** 2 + g[v[k]]; } };
    for (let x = 0; x < w; x++) one(x, w, h); for (let y = 0; y < h; y++) one(y * w, 1, w); return d;
  }
  function crop(b, pad, W, H, fn) { const x0 = b.x0 - pad, y0 = b.y0 - pad, w = b.x1 - b.x0 + 1 + 2 * pad, h = b.y1 - b.y0 + 1 + 2 * pad, m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = x + x0, Y = y + y0; if (X >= 0 && Y >= 0 && X < W && Y < H && fn(Y * W + X)) m[y * w + x] = 1; } return { x0, y0, w, h, m }; }
  function trace({ w, h, m, x0, y0 }) { // walk around the outline
    const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], o = [], s = m.indexOf(1), sx = s % w, sy = s / w | 0; let x = sx, y = sy, d = 6, n = 0;
    do { o.push([x + x0, y + y0]); let k = 0; for (; k < 8; k++) { const e = (d + 6 + k) % 8, X = x + D[e][0], Y = y + D[e][1]; if (X >= 0 && Y >= 0 && X < w && Y < h && m[Y * w + X]) { x = X; y = Y; d = e; break; } } if (k === 8) break; } while ((x !== sx || y !== sy) && ++n < 20000);
    return o;
  }
  const STEPS = 4;
  function shave(d, w, h, dx, dy) { // d(x) = max of d(x + s*shift), s = 0..1
    if (hyp(dx, dy) < .3) return; const src = d.slice();
    for (let s = 1; s <= STEPS; s++) { const ox = dx * s / STEPS, oy = dy * s / STEPS; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const X = Math.max(0, Math.min(w - 1.01, x + ox)), Y = Math.max(0, Math.min(h - 1.01, y + oy)), a = X | 0, b = Y | 0, f = X - a, g = Y - b, j = b * w + a, v = (src[j] * (1 - f) + src[j + 1] * f) * (1 - g) + (src[j + w] * (1 - f) + src[j + w + 1] * f) * g; if (v > d[i]) d[i] = v; } }
  }
  function build(c, img, M, LEN, cam) {
    const { w, h, m } = c, inn = new Float64Array(w * h), out = inn.slice(); let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < m.length; i++) if (m[i]) { inn[i] = 1e9; sx += i % w; sy += i / w | 0; n++; } else out[i] = 1e9;
    const A = edt(inn, w, h), B = edt(out, w, h), sd = i => m[i] ? .5 - Math.sqrt(A[i]) : Math.sqrt(B[i]) - .5, cx = sx / n, cy = sy / n, g = LEN / GRID;
    // distance to the outline, in piece widths, >0 outside
    const gw = Math.floor((w - 1) / g), gh = Math.floor((h - 1) / g), d = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const X = x * g, Y = y * g, a = Math.min(w - 2, X | 0), b = Math.min(h - 2, Y | 0), f = X - a, q = Y - b, i = b * w + a; d[y * gw + x] = ((sd(i) * (1 - f) + sd(i + 1) * f) * (1 - q) + (sd(i + w) * (1 - f) + sd(i + w + 1) * f) * q) / LEN; }
    // The visible side wall makes a piece look longer, away from the point below the camera. Shift-and-max removes it.
    const v = [(c.x0 + cx - cam.x) / cam.z, (c.y0 + cy - cam.y) / cam.z]; shave(d, gw, gh, v[0] * TAU * GRID, v[1] * TAU * GRID);
    // points inside, for the overlap check
    const ins = []; for (let y = 0; y < gh; y += 7) for (let x = 0; x < gw; x += 7) if (d[y * gw + x] < -.035) ins.push([(x * g - cx) / LEN, (y * g - cy) / LEN]);
    // colours, balanced with the bare board around the piece
    const hb = hist(); for (let i = 0; i < m.length; i += 5) { const X = i % w + c.x0, Y = (i / w | 0) + c.y0; if (X >= 0 && Y >= 0 && X < img.w && Y < img.h && !M[Y * img.w + X]) for (let k = 0; k < 3; k++) hb[k][img.d[(Y * img.w + X) * 4 + k]]++; }
    const gain = gains(hb), s = LEN / CGRID, cw = Math.floor((w - 1) / s), ch = Math.floor((h - 1) / s), col = new Uint8ClampedArray(cw * ch * 3), hs = Math.max(1, Math.round(s / 2));
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const X = Math.round(x * s), Y = Math.round(y * s); let a = 0, r = [0, 0, 0]; for (let v = -hs; v <= hs; v++) for (let u = -hs; u <= hs; u++) { const P = X + u, Q = Y + v; if (P < 0 || Q < 0 || P >= w || Q >= h || !m[Q * w + P]) continue; const j = ((Q + c.y0) * img.w + P + c.x0) * 4; a++; for (let k = 0; k < 3; k++) r[k] += img.d[j + k]; } if (a) for (let k = 0; k < 3; k++) col[(y * cw + x) * 3 + k] = r[k] / a * gain[k]; }
    const pts = trace(c), X = c.x0 + cx, Y = c.y0 + cy, line = pts.map(p => [(p[0] - X) / LEN, (p[1] - Y) / LEN]), quad = corners(line);
    return { d, w: gw, h: gh, cx: cx / g, cy: cy / g, X, Y, ins, col, cw, ch, ccx: cx / s, ccy: cy / s, quad, phi: quad ? tiltOf(quad) : 0, out: line.filter((_, i) => i % Math.ceil(line.length / 90) === 0), v, side: quad && quad.map((a, i) => { const b = quad[(i + 1) % 4], l = dist(a, b); return [a[0], a[1], (b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; }), pts: pts.filter((_, i) => i % 2 === 0) };
  }
  // Area between a piece's 4 corners. Knobs don't change it, so it varies much less than the full area.
  const wall = (x, y, cam) => 1 - 1.05 * TAU * Math.min(1, hyp(x - cam.x, y - cam.y) / cam.z);
  function quads(lab, W, H, A) {
    const LEN = Math.sqrt(A), o = []; for (const k of lab.c) { if (k.edge || k.a < A * .55 || k.a > A * 1.55) continue; const q = corners(trace(crop(k, 1, W, H, i => lab.L[i] === k.n)).map(p => [(p[0] - k.x) / LEN, (p[1] - k.y) / LEN])); if (q) o.push({ x: k.x, y: k.y, a: area4(q) * A }); }
    return o;
  }
  const hist = () => [0, 1, 2].map(() => new Uint32Array(256));
  const gains = h => h.map((v, k) => { const n = v.reduce((a, b) => a + b, 0); if (n < 20) return 1; let i = 0; for (let a = v[0]; a < n * .6; a += v[++i]); return (REF[k] + 15) / (i + 15); });
  const tiltOf = q => { let c = 0, s = 0; for (let i = 0; i < 4; i++) { const a = Math.atan2(q[(i + 1) % 4][1] - q[i][1], q[(i + 1) % 4][0] - q[i][0]) * 4; c += Math.cos(a); s += Math.sin(a); } return Math.atan2(s, c) / 4; };
  function corners(line) { // the 4 corners of a piece, or null
    const n = 240, o = [], cum = [0]; for (let i = 1; i <= line.length; i++) cum.push(cum[i - 1] + dist(line[i % line.length], line[i - 1]));
    for (let i = 0, j = 0; i < n; i++) { const t = cum[line.length] * i / n; while (cum[j + 1] < t) j++; const a = line[j], b = line[(j + 1) % line.length], f = (t - cum[j]) / (cum[j + 1] - cum[j] || 1); o.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
    const sm = o.map((_, i) => [0, 1].map(k => (o[(i + n - 1) % n][k] + 2 * o[i][k] + o[(i + 1) % n][k]) / 4)), st = Math.max(3, Math.round(.12 / (cum[line.length] / n)));
    let ar = 0; sm.forEach((p, i) => { const q = sm[(i + 1) % n]; ar += p[0] * q[1] - q[0] * p[1]; });
    const bend = sm.map((p, i) => { const a = sm[(i + n - st) % n], b = sm[(i + st) % n], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]]; return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * Math.sign(ar) * 57.3; });
    let c = []; bend.forEach((b, i) => { if (b < 48 || b > 130 || hyp(...sm[i]) < .45) return; for (let k = -4; k <= 4; k++) if (bend[(i + k + n) % n] > b || (bend[(i + k + n) % n] === b && k < 0)) return; c.push(i); });
    c = c.sort((a, b) => Math.abs(bend[a] - 90) - Math.abs(bend[b] - 90)).slice(0, 14).sort((a, b) => a - b);
    let best = null, bs = 6;
    const off = (i, k, a, b) => { const p = sm[(i + k + n) % n], u = p[0] - a[0], v = p[1] - a[1], X = b[0] - a[0], Y = b[1] - a[1]; return Math.abs(Math.atan2(u * Y - v * X, u * X + v * Y)); };
    for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++) for (let d = b + 1; d < c.length; d++) for (let e = d + 1; e < c.length; e++) {
      const I = [c[a], c[b], c[d], c[e]], q = I.map(i => sm[i]), s = q.map((p, i) => dist(p, q[(i + 1) % 4])); if (Math.min(...s) < .6 || Math.max(...s) > 1.6) continue;
      let v = Math.abs(area4(q) - 1) * 4; for (let i = 0; i < 4; i++) { const p = q[(i + 3) % 4], r = q[i], t = q[(i + 1) % 4], x = ((p[0] - r[0]) * (t[0] - r[0]) + (p[1] - r[1]) * (t[1] - r[1])) / (s[(i + 3) % 4] * s[i]); v += Math.abs(x) * 3 + Math.abs(bend[I[i]] - 90) / 60 + (off(I[i], st, r, t) + off(I[i], -st, r, p)) * 1.2; }
      if (v < bs) { bs = v; best = q; }
    }
    return best && ar < 0 ? best.reverse() : best;
  }
  // Sort blobs into single pieces and finished puzzle. Touching pieces are pulled apart where they are narrow.
  function detect(img, seg, cam, A) {
    const { W, H, M } = seg, r = label(seg), L = r.L, c = r.c.filter(k => k.a > W * H * .00004); const free = !A; if (free) A = typical(c, img, cam).A;
    let LEN = Math.sqrt(A); if (free) { const q = quads(r, W, H, A).map(k => k.a * wall(k.x, k.y, cam)).sort((a, b) => a - b); if (q.length > 3) LEN = Math.sqrt(q[q.length >> 1]); }
    const pad = Math.round(LEN * .4), kind = new Uint8Array(r.c.length + 1), pieces = []; if (!A) return { pieces: [], LEN: 0, fin: new Uint8Array(W * H) };
    for (const k of c) {
      if (k.a < A * .55 || (k.edge && k.a < A * 1.6)) continue;
      if (k.a < A * 1.55) { kind[k.n] = 2; const p = build(crop(k, pad, W, H, i => L[i] === k.n), img, M, LEN, cam); pieces.push(p); continue; }
      kind[k.n] = 1; if (k.edge || k.a > A * 14) continue;
      const C = crop(k, 2, W, H, i => L[i] === k.n), f = new Float64Array(C.m.length); for (let i = 0; i < f.length; i++) f[i] = C.m[i] ? 1e9 : 0;
      const D = edt(f, C.w, C.h), rr = (LEN * .27) ** 2, g = new Int32Array(f.length), q = []; let n = 0;
      for (let i = 0; i < g.length; i++) if (D[i] > rr && !g[i]) { n++; const s = [i]; g[i] = n; while (s.length) { const j = s.pop(); q.push(j); for (const e of [j - 1, j + 1, j - C.w, j + C.w]) if (D[e] > rr && !g[e]) { g[e] = n; s.push(e); } } }
      if (n < 2) continue; for (let p = 0; p < q.length; p++) { const j = q[p]; for (const e of [j - 1, j + 1, j - C.w, j + C.w]) if (C.m[e] && !g[e]) { g[e] = g[j]; q.push(e); } }
      const cnt = new Int32Array(n + 1); for (const v of g) cnt[v]++;
      for (let u = 1; u <= n; u++) if (cnt[u] > A * .6 && cnt[u] < A * 1.5) {
        const b = { x0: 1e9, x1: 0, y0: 1e9, y1: 0 }; for (let i = 0; i < g.length; i++) if (g[i] === u) { const x = i % C.w + C.x0, y = (i / C.w | 0) + C.y0; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); }
        const cc = crop(b, pad, W, H, i => { const x = i % W - C.x0, y = (i / W | 0) - C.y0; return x >= 0 && y >= 0 && x < C.w && y < C.h && g[y * C.w + x] === u; });
        for (let i = 0; i < cc.m.length; i++) if (cc.m[i]) L[((i / cc.w | 0) + cc.y0) * W + i % cc.w + cc.x0] = -1;
        const p = build(cc, img, M, LEN, cam); p.touch = true; pieces.push(p);
      }
    }
    const fin = new Uint8Array(W * H); for (let i = 0; i < fin.length; i++) if (L[i] > 0 && kind[L[i]] === 1) fin[i] = 1;
    pieces.sort((a, b) => Math.round((a.Y - b.Y) / LEN / .6) || a.X - b.X); return { pieces, LEN, fin };
  }

  // ---------- photos ----------
  const moved = (s, o) => ({ x: (s.cam.x - o.x0) * o.k, y: (s.cam.y - o.y0) * o.k, z: s.cam.z * o.k });
  const place = (s, o) => mul([o.k, 0, -o.x0 * o.k, 0, o.k, -o.y0 * o.k, 0, 0, 1], s.T); // photo -> straightened photo
  const report = (r, seg, img, extra) => ({ thr: seg.thr, len: r.LEN, p: r.pieces.map(p => ({ X: p.X, Y: p.Y, pts: p.pts, touch: !!p.touch })), img: extra.warped ? { data: img.d, w: img.w, h: img.h } : null, tilt: extra.tilt || 0, quad: extra.quad || null, T: extra.T || null });
  // A photo of loose pieces. quad: corners of an A4 sheet if the person tapped them.
  function pieces(id, { data, w, h, f, thr, quad, size }) {
    let img = { d: data, w, h }, st = null, pre = null; const seg0 = segment(shrink(img, 2), thr);
    if (quad) st = fromQuad(img, order(quad), size, f);
    else { const l = label(seg0), b = quads(l, seg0.W, seg0.H, typical(l.c, { w: w / 2, h: h / 2 }, { x: w / 4, y: h / 4, z: f / 2 }).A); if (b.length >= 5) { pre = fromPieces(img, b.map(k => ({ x: k.x * 2, y: k.y * 2, a: k.a })), f); if (pre.tilt > .7 && pre.tilt < 40) st = pre; } }
    let T = null, cam = { x: w / 2, y: h / 2, z: f }; if (st) { const o = warp(img, st.T, 3000, null, seg0.bg); cam = moved(st, o); T = place(st, o); img = o; }
    const seg = segment(img, thr), r = detect(img, seg, cam); for (const p of r.pieces) p.sg = hyp(.012, .05 / Math.sqrt(r.pieces.length)); lib.set(id, r.pieces); return report(r, seg, img, { warped: !!st, tilt: st ? st.tilt : 0, T });
  }
  const order = q => { const c = [0, 1].map(k => q.reduce((a, p) => a + p[k], 0) / 4), o = [...q].sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0])); let s = 0; o.forEach((p, i) => { if (p[0] + p[1] < o[s][0] + o[s][1]) s = i; }); return o.map((_, i) => o[(s + i) % 4]); };
  // The photo of the puzzle. quad: its 4 outer corners, or undefined to look for them.
  function puzzle(id, { data, w, h, f, thr, quad, size, count }) {
    let img = { d: data, w, h }, st = null, A = 0, cam = { x: w / 2, y: h / 2, z: f }, bg = REF, box = null, T = null;
    if (!quad) { const n = Math.max(1, Math.round(Math.max(w, h) / 1600)), seg = segment(shrink(img, n), thr); quad = findQuad(seg); bg = seg.bg; if (quad) quad = quad.map(p => p.map(v => (v + .5) * n - .5)); } else quad = order(quad);
    if (quad) { st = fromQuad(img, quad, size, f); const o = warp(img, st.T, 4096, st.box, bg); cam = moved(st, o); box = { x0: -o.x0 * o.k, y0: -o.y0 * o.k, w: st.box[2] * o.k, h: st.box[3] * o.k }; A = box.w * box.h / count; T = place(st, o); img = o; }
    const seg = segment(img, thr), r = detect(img, seg, cam, A); lib.set(id, r.pieces);
    board = { ...seg, img, fin: r.fin, LEN: r.LEN, cam, straight: !!quad, box }; return report(r, seg, img, { warped: !!st, tilt: st ? st.tilt : 0, quad, T });
  }
  // The finished border is one big connected area with 4 straight sides.
  function findQuad(seg) {
    const { W, H } = seg, { L, c } = label(seg); if (!c.length) return null;
    const k = c.reduce((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) > (a.x1 - a.x0) * (a.y1 - a.y0) ? b : a), P = [];
    if ((k.x1 - k.x0) * (k.y1 - k.y0) < W * H * .08) return null;
    for (let y = k.y0; y <= k.y1; y++) { let a = k.x0, b = k.x1; while (L[y * W + a] !== k.n) a++; while (L[y * W + b] !== k.n) b--; P.push([a - .5, y], [b + .5, y]); }
    for (let x = k.x0; x <= k.x1; x++) { let a = k.y0, b = k.y1; while (L[a * W + x] !== k.n) a++; while (L[b * W + x] !== k.n) b--; P.push([x, a - .5], [x, b + .5]); }
    const s = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = p => { const o = []; for (const q of p) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; };
    let hull = [...half(s), ...half([...s].reverse())]; const big = area4(hull);
    while (hull.length > 36) { let m = 1e9, j = 0; hull.forEach((p, i) => { const a = area4([hull[(i + hull.length - 1) % hull.length], p, hull[(i + 1) % hull.length]]); if (a < m) { m = a; j = i; } }); hull.splice(j, 1); }
    let q = null, qa = 0; const n = hull.length; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let d = b + 1; d < n; d++) for (let e = d + 1; e < n; e++) { const v = area4([hull[a], hull[b], hull[d], hull[e]]); if (v > qa) { qa = v; q = [hull[a], hull[b], hull[d], hull[e]]; } }
    if (!q || qa < big * .93) return null;
    for (const tol of [.015, .005, .003]) { // fit a straight line to each side, then intersect them
      const ln = q.map((a, i) => { const b = q[(i + 1) % 4], l = dist(a, b), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], near = P.filter(p => { const t = ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / l, e = Math.abs((p[1] - a[1]) * u[0] - (p[0] - a[0]) * u[1]); return t > .03 && t < .97 && e < Math.max(1.5, tol * l); }); const bin = new Set(near.map(p => ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / l * 40 | 0)); if (bin.size < 26) return null;
        let mx = 0, my = 0; for (const p of near) { mx += p[0]; my += p[1]; } mx /= near.length; my /= near.length; let xx = 0, xy = 0, yy = 0; for (const p of near) { xx += (p[0] - mx) ** 2; yy += (p[1] - my) ** 2; xy += (p[0] - mx) * (p[1] - my); } const t = Math.atan2(2 * xy, xx - yy) / 2; return [mx, my, Math.cos(t), Math.sin(t)]; });
      if (ln.some(l => !l)) return null;
      q = ln.map((b, i) => { const a = ln[(i + 3) % 4], D = a[2] * b[3] - a[3] * b[2], t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / D; return [a[0] + a[2] * t, a[1] + a[3] * t]; });
      if (q.some(p => !(p[0] > -W * .1 && p[1] > -H * .1 && p[0] < W * 1.1 && p[1] < H * 1.1))) return null;
    }
    return order(q);
  }

  // ---------- gaps ----------
  // Finished-puzzle outline reached by flooding bare board from the middle of the box.
  // b: {x, y} for a tap, or {x0, y0, x1, y1} for a box drawn by hand.
  function edge(b) {
    const { W, H, M, S, fin, thr, LEN, cam } = board, tap = b.x0 == null, R = LEN * 1.05; if (tap) b = { x0: b.x - R, x1: b.x + R, y0: b.y - R, y1: b.y + R, x: b.x, y: b.y };
    const x0 = Math.max(6, b.x0 | 0), y0 = Math.max(6, b.y0 | 0), x1 = Math.min(W - 7, b.x1 | 0), y1 = Math.min(H - 7, b.y1 | 0), w = x1 - x0 + 1, h = y1 - y0 + 1, none = { pts: [], x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, closed: false }; if (!(w >= 8 && h >= 8)) return none;
    // As with the pieces: side walls of the finished part cover some bare board, so give that back
    const dx = (x0 + w / 2 - cam.x) / cam.z * TAU * LEN, dy = (y0 + h / 2 - cam.y) / cam.z * TAU * LEN, n = hyp(dx, dy) < .3 ? 0 : STEPS, sat = new Float32Array(w * h), m = new Uint8Array(w * h).fill(1);
    for (let s = 0; s <= n; s++) { const ox = n ? dx * s / n : 0, oy = n ? dy * s / n : 0; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const X = Math.max(1, Math.min(W - 2.01, x + x0 + ox)), Y = Math.max(1, Math.min(H - 2.01, y + y0 + oy)), a = X | 0, c = Y | 0, f = X - a, g = Y - c, j = c * W + a, v = (S[j] * (1 - f) + S[j + 1] * f) * (1 - g) + (S[j + W] * (1 - f) + S[j + W + 1] * f) * g; if (v > sat[i]) sat[i] = v; if (!M[Math.round(Y) * W + Math.round(X)]) m[i] = 0; } }
    const seen = new Uint8Array(w * h), cx = none.x - x0, cy = none.y - y0; let s = -1, bd = 1e9, open = false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!m[y * w + x]) { const d = (x - cx) ** 2 + (y - cy) ** 2; if (d < bd) { bd = d; s = y * w + x; } } if (s < 0) return none;
    const st = [s], e = new Map(); let bx0 = w, bx1 = 0, by0 = h, by1 = 0; seen[s] = 1;
    while (st.length) { const j = st.pop(), x = j % w, y = j / w | 0; if (!x || !y || x === w - 1 || y === h - 1) open = true; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ux, Y = y + uy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; if (m[k]) { if (fin[(Y + y0) * W + X + x0]) { const t = sat[k] < thr && sat[j] >= thr ? (thr - sat[k]) / (sat[j] - sat[k]) : .5, p = e.get(k) || [0, 0, 0]; p[0] -= ux * t; p[1] -= uy * t; p[2]++; e.set(k, p); } } else if (!seen[k]) { seen[k] = 1; st.push(k); } } }
    let pts = [...e].map(([k, p]) => [k % w + x0 + p[0] / p[2], (k / w | 0) + y0 + p[1] / p[2]]), x = none.x, y = none.y;
    if (tap && open) pts = pts.filter(p => Math.abs(p[0] - x) < LEN * .85 && Math.abs(p[1] - y) < LEN * .85); // a bigger hole: only the part around the tap
    if (!open) { x = x0 + (bx0 + bx1) / 2; y = y0 + (by0 + by1) / 2; }
    return { pts, x, y, closed: !open };
  }
  const lab = (r, g, b) => { const l = v => (v /= 255) > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92, f = t => t > .00886 ? Math.cbrt(t) : 7.787 * t + .138; r = l(r); g = l(g); b = l(b); const x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b), z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };

  // Best position of every loose piece in the gap. skip: ids of pieces already used, as "photo:number".
  function search(b, skip, prog) {
    const { LEN, W, H, M, fin, img } = board, ed = edge(b), E = ed.pts, gx = ed.x, gy = ed.y, bins = new Uint8Array(36); for (const [x, y] of E) bins[(Math.atan2(y - gy, x - gx) / Math.PI * 18 + 36 | 0) % 36] = 1;
    const cov = bins.reduce((a, v) => a + v, 0) / 36, all = []; for (const [id, ps] of lib) ps.forEach((p, i) => { if (!skip.includes(id + ':' + i)) all.push([p, id, i]); });
    if (E.length < 30 || !all.length) return { cov, hits: [], n: all.length, few: E.length < 30 };
    const st = Math.max(1, E.length / 260), Q = []; for (let i = 0; i < E.length; i += st) { const p = E[i | 0]; Q.push([(p[0] - gx) / LEN, (p[1] - gy) / LEN]); }
    const q0 = Q.filter((_, i) => i % 4 === 0), reach = ed.closed ? 5 : 10, vg = [(gx - board.cam.x) / board.cam.z, (gy - board.cam.y) / board.cam.z], N = Q.length, o = new Float64Array(3);
    const at = (p, x, y) => { // distance and its direction at a point in the piece's own frame
      x = x * GRID + p.cx; y = y * GRID + p.cy; let ex = 0; if (x < 0) { ex -= x; x = 0; } if (y < 0) { ex -= y; y = 0; } if (x > p.w - 1.01) { ex += x - p.w + 1.01; x = p.w - 1.01; } if (y > p.h - 1.01) { ex += y - p.h + 1.01; y = p.h - 1.01; }
      const a = x | 0, c = y | 0, f = x - a, g = y - c, i = c * p.w + a, A = p.d[i], B = p.d[i + 1], C = p.d[i + p.w], D = p.d[i + p.w + 1]; let u = (B - A) * (1 - g) + (D - C) * g, v = (C - A) * (1 - f) + (D - B) * f; const l = hyp(u, v) || 1; o[0] = (A * (1 - f) + B * f) * (1 - g) + (C * (1 - f) + D * f) * g + ex / GRID; o[1] = u / l; o[2] = v / l; };
    // Does this outline point face the piece? In open gaps the outline runs on past the piece's corners.
    const facing = (p, x, y) => { if (!p.side) return hyp(x, y) < .85; for (const a of p.side) { const X = x - a[0], Y = y - a[1], t = (X * a[2] + Y * a[3]) / a[4]; if (t < -.02 || t > 1.02) continue; const e = Math.abs(X * a[3] - Y * a[2]); if (e < (t > .2 && t < .8 ? .36 : .09)) return true; } return false; };
    const P0 = [0, 0, 0, 0, 0, 0], SG = [0, 0, 0, 0, .006, .02], NOISE = .004, hits = [];
    all.forEach(([p, id, idx], ai) => {
      SG[3] = p.sg || .012;
      const seeds = [], rots = []; let low = 1e9; if (board.straight && p.quad) for (let k = 0; k < 4; k++) for (const a of [-.07, 0, .07]) rots.push(k * Math.PI / 2 - p.phi + a); else for (let k = 0; k < 36; k++) rots.push(k * Math.PI / 18);
      for (const t of rots) { const c = Math.cos(t), s = Math.sin(t); for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) { if (u * u + v * v > reach) continue; let e = 0; for (const q of q0) { if (e > low * 1.8) break; const X = q[0] - u * .1, Y = q[1] - v * .1, x = X * c + Y * s, y = Y * c - X * s; if (facing(p, x, y)) { at(p, x, y); e += Math.min(.15, Math.abs(o[0])); } else e += .06; } if (e < low) low = e; if (e <= low * 1.8) seeds.push([e, t, u * .1, v * .1]); } }
      seeds.sort((a, b) => a[0] - b[0]); let best = null; const tried = [];
      for (const sd of seeds) {
        if (tried.length >= 7) break; if (tried.some(t => Math.abs(t[1] - sd[1]) < .1 && hyp(t[2] - sd[2], t[3] - sd[3]) < .12)) continue; tried.push(sd);
        const run = (P, k, soft, solve) => { // residuals; with solve also the normal equations
          const c = Math.cos(P[0]), s = Math.sin(P[0]), sc = Math.exp(P[3]), A = solve && [...Array(6)].map(() => new Float64Array(7)), res = []; let cost = 0, rel = 0;
          for (const q of Q) { const X = q[0] - P[1], Y = q[1] - P[2], x = (X * c + Y * s) / sc, y = (Y * c - X * s) / sc; if (!facing(p, x, y)) { cost += .0009; continue; } rel++; at(p, x, y); const nx = o[1], ny = o[2], bx = nx * c - ny * s, by = nx * s + ny * c, h = Math.max(0, -vg[0] * bx - vg[1] * by) + Math.max(0, p.v[0] * nx + p.v[1] * ny), d = o[0] * sc, r = d + P[5] * h - P[4], a = Math.abs(r); res.push(r);
            const w = soft ? 1 / (1 + (r / k) ** 2) ** 2 : a < k ? 1 : k / a; cost += soft ? k * k * r * r / (k * k + r * r) : a < k ? r * r : 2 * k * a - k * k;
            if (solve) { const J = [sc * (nx * y - ny * x), -bx, -by, d - sc * (nx * x + ny * y), -1, h]; for (let i = 0; i < 6; i++) { A[i][6] -= w * J[i] * r; for (let j = 0; j < 6; j++) A[i][j] += w * J[i] * J[j]; } } }
          for (let i = 3; i < 6; i++) { const w = N * NOISE * NOISE / SG[i] ** 2; cost += w * (P[i] - P0[i]) ** 2; if (solve) { A[i][i] += w; A[i][6] -= w * (P[i] - P0[i]); } }
          return { A, cost, rel, res }; };
        let P = [sd[1], sd[2], sd[3], 0, 0, 0], lam = .01;
        for (const [k, soft, n] of [[.03, false, 14], [.035, true, 10]]) { let r = run(P, k, soft, true); for (let it = 0; it < n; it++) { const m = r.A.map((a, i) => { const q = [...a]; q[i] = q[i] * (1 + lam) + 1e-9; return q; }), g = gauss(m), V = P.map((v, i) => v + g[i]), t = run(V, k, soft, true); if (t.cost < r.cost) { const dn = r.cost - t.cost; P = V; r = t; lam *= .3; if (dn < r.cost * 1e-3) break; } else { lam *= 8; if (lam > 1e4) break; } } if (!soft && r.cost / N > .0012) break; }
        const f = run(P, .03, false, false); if (f.rel < 25 || Math.abs(P[0] - sd[1]) > .3) continue;
        const ab = f.res.map(v => Math.min(.1, Math.abs(v))).sort((a, b) => a - b), n = Math.floor(ab.length * .95); let q = 0; for (let i = 0; i < n; i++) q += ab[i] ** 2; let pr = 0; for (let i = 3; i < 6; i++) pr += (NOISE * (P[i] - P0[i]) / SG[i]) ** 2;
        const rms = Math.sqrt(q / n) * 100, c = Math.cos(P[0]), s = Math.sin(P[0]), sc = Math.exp(P[3]) * LEN; let ov = 0; for (const [x, y] of p.ins) { const X = Math.round((x * c - y * s) * sc + P[1] * LEN + gx), Y = Math.round((x * s + y * c) * sc + P[2] * LEN + gy); if (X > 0 && Y > 0 && X < W && Y < H && fin[Y * W + X]) ov++; } ov /= p.ins.length;
        const val = Math.sqrt(q / n + pr) * 100 + Math.max(0, ov - .02) * 20; if (!best || val < best.fit) best = { id, i: idx, p, fit: val, rms, ov, rel: f.rel / N, P };
      }
      if (best) hits.push(best); if (ai % 4 === 0) prog(ai / all.length);
    });
    hits.sort((a, b) => a.fit - b.fit); const top = hits.slice(0, 24);
    // colour along the seam, for the best shapes only
    const near = hist(); for (let y = Math.max(0, gy - 2 * LEN | 0); y < Math.min(H, gy + 2 * LEN); y += 3) for (let x = Math.max(0, gx - 2 * LEN | 0); x < Math.min(W, gx + 2 * LEN); x += 3) if (!M[y * W + x]) for (let k = 0; k < 3; k++) near[k][img.d[(y * W + x) * 4 + k]]++;
    const gn = gains(near), hs = Math.max(1, Math.round(LEN * .02));
    for (const t of top) {
      const { p, P } = t, c = Math.cos(P[0]), s = Math.sin(P[0]), sc = Math.exp(P[3]), G = new Map();
      for (const q of Q) { const X = q[0] - P[1], Y = q[1] - P[2], x = (X * c + Y * s) / sc, y = (Y * c - X * s) / sc; if (!facing(p, x, y)) continue; at(p, x, y); if (Math.abs(o[0]) > .05) continue; const nx = o[1], ny = o[2], bx = Math.round((q[0] + .07 * (nx * c - ny * s)) * LEN + gx), by = Math.round((q[1] + .07 * (nx * s + ny * c)) * LEN + gy), u = Math.round((x - .07 * nx) * CGRID + p.ccx), v = Math.round((y - .07 * ny) * CGRID + p.ccy); if (u < 0 || v < 0 || u >= p.cw || v >= p.ch || bx < hs || by < hs || bx >= W - hs || by >= H - hs) continue; const j = (v * p.cw + u) * 3; if (!(p.col[j] + p.col[j + 1] + p.col[j + 2])) continue;
        let n = 0, r = [0, 0, 0]; for (let b = -hs; b <= hs; b++) for (let a = -hs; a <= hs; a++) { const k = (by + b) * W + bx + a; if (fin[k]) { n++; for (let e = 0; e < 3; e++) r[e] += img.d[k * 4 + e]; } } if (!n) continue; const key = Math.atan2(q[1], q[0]) * 5 | 0, z = G.get(key) || [0, 0, 0, 0, 0, 0, 0]; for (let e = 0; e < 3; e++) { z[e] += r[e] / n * gn[e]; z[e + 3] += p.col[j + e]; } z[6]++; G.set(key, z); }
      const dE = [...G.values()].map(z => { const a = lab(...z.slice(0, 3).map(v => v / z[6])), b = lab(...z.slice(3, 6).map(v => v / z[6])); return hyp((a[0] - b[0]) * .7, a[1] - b[1], a[2] - b[2]); }).sort((a, b) => a - b); t.col = dE.length ? dE.reduce((a, v) => a + v, 0) / dE.length : 0;
      t.sc = t.fit + Math.min(1.2, Math.max(0, t.col - 9) * .06);
    }
    top.sort((a, b) => a.sc - b.sc);
    // the same piece photographed twice
    const res = []; for (const t of top) { const same = res.find(r => r.id !== t.id && twin(r, t)); if (same) same.also.push([t.id, t.i]); else { t.also = []; res.push(t); } }
    function twin(a, b) { let e = 0; const ca = Math.cos(a.P[0]), sa = Math.sin(a.P[0]), cb = Math.cos(b.P[0]), sb = Math.sin(b.P[0]); for (const [x, y] of b.p.out) { const X = x * cb - y * sb + b.P[1] - a.P[1], Y = x * sb + y * cb + b.P[2] - a.P[2]; at(a.p, X * ca + Y * sa, Y * ca - X * sa); e += Math.min(.1, Math.abs(o[0])); } return e / b.p.out.length < .017; }
    return { cov, n: all.length, hits: res.slice(0, 8).map(t => ({ id: t.id, i: t.i, sc: t.sc, fit: t.fit, rms: t.rms, col: t.col, ov: t.ov, rel: t.rel, also: t.also, rot: t.P[0], x: t.P[1] * LEN + gx, y: t.P[2] * LEN + gy, k: Math.exp(t.P[3]), nuis: t.P.slice(3) })) };
  }
  return { pieces, puzzle, edge, search, drop(id) { lib.delete(id); }, reset() { lib.clear(); board = null; }, _box: () => board.box, _lib: lib };
}
