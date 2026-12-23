// All measuring happens in here. It runs in Web Workers and has no access to the page.
// Lengths are in piece widths ("LEN" = square root of a typical piece's area between its 4 corners),
// so photos taken from different distances can be compared. How it works: see CLAUDE.md.
function engine() {
  'use strict';
  const GRID = 48;          // distance-field cells per piece width
  const TAU = .06;          // visible side wall per unit of slant, in piece widths
  const NP = 240;           // points per piece outline
  let puz = null;           // the puzzle photo
  const lib = new Map();    // photo id -> its loose pieces

  // ---------- geometry ----------
  const hyp = Math.hypot, dist = (a, b) => hyp(a[0] - b[0], a[1] - b[1]), med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const gauss = m => { const n = m.length; for (let i = 0; i < n; i++) { let p = i; for (let j = i; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j; [m[i], m[p]] = [m[p], m[i]]; const d = m[i][i] || 1e-12; for (let j = 0; j < n; j++) if (j !== i) { const f = m[j][i] / d; if (f) for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k]; } } return m.map((r, i) => r[n] / (r[i] || 1e-12)); };
  const homography = (A, B) => { const m = []; for (let i = 0; i < 4; i++) { const [x, y] = A[i], [u, v] = B[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); } return gauss(m).concat(1); };
  const inv = m => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = c * h - b * i, C = b * f - c * e, t = a * A + d * B + g * C; return [A, B, C, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(v => v / t); };
  const mul = (a, b) => { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6]); return o; };
  const ap = (h, x, y) => { const z = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; };
  const area4 = q => { let s = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
  function fromQuad(W, H, q, f) { const px = W / 2, py = H / 2, ray = (G, c) => [(G[c] - px * G[c + 6]) / f, (G[c + 3] - py * G[c + 6]) / f, G[c + 6]], len = v => hyp(...v), U = homography([[0, 0], [1, 0], [1, 1], [0, 1]], q), ratio = len(ray(U, 0)) / len(ray(U, 1)), A = area4(q), rw = Math.sqrt(A * ratio), rh = Math.sqrt(A / ratio), T = homography(q, [[0, 0], [rw, 0], [rw, rh], [0, rh]]);
    const G = inv(T), b1 = ray(G, 0), b2 = ray(G, 1), b3 = ray(G, 2), l = 2 / (len(b1) + len(b2)) * Math.sign(b3[2]), r1 = b1.map(v => v * l), r2 = b2.map(v => v * l), t = b3.map(v => v * l), r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]], C = [r1, r2, r3].map(r => -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2])); return { T, cam: { x: C[0], y: C[1], z: Math.abs(C[2]) }, w: rw, h: rh, tilt: Math.acos(Math.min(1, Math.abs(r3[2]))) * 57.3 }; }
  function fromPieces(W, H, P, f) { const Dt = P.map(p => [1, (p.x - W / 2) / f, (p.y - H / 2) / f, Math.cbrt(area4(p.quad) * p.S * p.S)]); let b = [Dt.map(d => d[3]).sort((a, b) => a - b)[Dt.length >> 1], 0, 0];
    for (let it = 0; it < 12; it++) { const sg = .06 * b[0], pr = (sg / (.14 * b[0])) ** 2, m = [[0, 0, 0, 0], [0, pr, 0, 0], [0, 0, pr, 0]]; for (const d of Dt) { const r = d[3] - b[0] - b[1] * d[1] - b[2] * d[2], w = Math.min(1, 1.5 * sg / (Math.abs(r) || 1e-9)); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m[i][j] += w * d[i] * d[j]; } b = gauss(m); }
    const L = hyp(b[1] / b[0], b[2] / b[0], 1), n = [b[1] / b[0] / L, b[2] / b[0] / L, 1 / L], k = 1 / (1 + n[2]), Q = [1 - n[0] * n[0] * k, -n[0] * n[1] * k, -n[0], -n[0] * n[1] * k, 1 - n[1] * n[1] * k, -n[1], n[0], n[1], n[2]], px = W / 2, py = H / 2;
    return { T: mul(mul([f, 0, px, 0, f, py, 0, 0, 1], Q), [1 / f, 0, -px / f, 0, 1 / f, -py / f, 0, 0, 1]), cam: { x: px, y: py, z: f }, tilt: Math.acos(n[2]) * 57.3 }; }

  // ---------- two pictures made from the photo ----------
  // N "warmth": how brown a pixel is for its brightness, evened out so bare board is about 180 everywhere. Pieces are well below.
  // B brightness.
  function fields({ data: d, w: W, h: H }) {
    const n = W * H, a = new Float32Array(n), l = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) { const r = d[j], g = d[j + 1], b = d[j + 2]; a[i] = Math.max(0, Math.min(255, (r - b) / (r + g + b + 40) * 500 + 60)); l[i] = .3 * r + .59 * g + .11 * b; }
    const sm = s => { const o = new Uint8ClampedArray(s.length); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; o[i] = (4 * s[i] + 2 * (s[i - 1] + s[i + 1] + s[i - W] + s[i + W]) + s[i - W - 1] + s[i - W + 1] + s[i + W - 1] + s[i + W + 1]) / 16; } return o; };
    const A = sm(a), B = sm(l), few = A.filter((_, i) => i % 97 === 0).sort(), top = few[few.length * .8 | 0];
    return { N: level(A, W, H, Math.round(W / 45), .85, top * .75, 180), B, W, H };
  }
  // Evens out the light: divides by the local level (a high percentile in a window), so one threshold works everywhere
  function level(V, W, H, cell, pc, floor, ref) {
    const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell), g = new Float32Array(gw * gh), hs = [...Array(gw * gh)].map(() => new Uint16Array(64)); for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) hs[(y / cell | 0) * gw + (x / cell | 0)][Math.min(63, V[y * W + x] >> 2)]++;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const h = new Uint32Array(64); let n = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) if (y + v >= 0 && x + u >= 0 && y + v < gh && x + u < gw) { const k = hs[(y + v) * gw + x + u]; for (let i = 0; i < 64; i++) { h[i] += k[i]; n += k[i]; } } let i = 0, s = h[0]; while (s < n * pc && i < 63) s += h[++i]; g[y * gw + x] = Math.max(floor, i * 4 + 2); }
    const o = new Uint8ClampedArray(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = Math.max(0, Math.min(gw - 1.001, x / cell - .5)), Y = Math.max(0, Math.min(gh - 1.001, y / cell - .5)), a = X | 0, b = Y | 0, f = X - a, q = Y - b, x1 = Math.min(gw - 1, a + 1), y1 = Math.min(gh - 1, b + 1); o[y * W + x] = V[y * W + x] * ref / ((g[b * gw + a] * (1 - f) + g[b * gw + x1] * f) * (1 - q) + (g[y1 * gw + a] * (1 - f) + g[y1 * gw + x1] * f) * q); }
    return o;
  }
  const samp = (V, W, H, x, y) => { x = Math.max(0, Math.min(W - 1.01, x)); y = Math.max(0, Math.min(H - 1.01, y)); const a = x | 0, b = y | 0, f = x - a, g = y - b, i = b * W + a; return (V[i] * (1 - f) + V[i + 1] * f) * (1 - g) + (V[i + W] * (1 - f) + V[i + W + 1] * f) * g; };
  // grey dilation (sign 1) or erosion (-1), square of 2r+1
  function minmax(V, W, H, r, sign) {
    let s = V; for (let pass = 0; pass < 2; pass++) { const o = new Uint8ClampedArray(W * H), st = pass ? W : 1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, p = pass ? y : x, m = pass ? H : W; let v = s[i]; for (let k = -r; k <= r; k++) if (k && p + k >= 0 && p + k < m) { const u = s[i + k * st]; if (sign * u > sign * v) v = u; } o[i] = v; } s = o; } return s; }

  // ---------- finding pieces ----------
  // Many thresholds are tried. An outline counts only if it has the shape of a puzzle piece.
  function comps(V, W, H, t, amin, amax) { // 4-connected areas with V < t
    const L = new Int32Array(W * H), up = [0], root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) if (V[i] < t) { const a = L[i - 1], b = L[i - W]; if (a && b) { if (a === b) L[i] = a; else { const p = root(a), q = root(b), m = Math.min(p, q); up[p] = up[q] = m; L[i] = m; } } else if (a || b) L[i] = a || b; else { L[i] = up.length; up.push(up.length); } }
    const n = up.length, ar = new Int32Array(n), first = new Int32Array(n), rt = new Int32Array(n); for (let i = 1; i < n; i++) rt[i] = root(i);
    const bx = new Int32Array(n).fill(1e9), by = new Int32Array(n), cx = new Int32Array(n);
    for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) if (L[i]) { const r = L[i] = rt[L[i]]; if (!ar[r]++) first[r] = i; if (x < bx[r]) bx[r] = x; if (x > cx[r]) cx[r] = x; by[r] = y; }
    const out = []; for (let i = 1; i < n; i++) if (rt[i] === i && ar[i] >= amin && ar[i] <= amax) { const w = cx[i] - bx[i] + 1, h = by[i] - (first[i] / W | 0) + 1; if (w * h < ar[i] * 3.2 && Math.max(w, h) < 2.1 * Math.sqrt(ar[i]) && bx[i] > 2 && cx[i] < W - 3) out.push({ id: i, a: ar[i], first: first[i] }); }
    return { L, out };
  }
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  function outline(V, L, W, id, first, t) { // walk along the border between inside and outside, at sub-pixel positions
    let x = first % W, y = first / W | 0, s = 0; const x0 = x, y0 = y, o = []; let n = 0;
    do { const i = y * W + x, v = V[i], u = V[i + DY[s] * W + DX[s]], f = u > v ? Math.max(.05, Math.min(.95, (t - v) / (u - v))) : .5; o.push([x + DX[s] * f, y + DY[s] * f]);
      const e = (s + 1) % 4, X = x + DX[e], Y = y + DY[e]; if (L[Y * W + X] !== id) s = e; else if (L[(Y + DY[s]) * W + X + DX[s]] === id) { x = X + DX[s]; y = Y + DY[s]; s = (s + 3) % 4; } else { x = X; y = Y; }
    } while ((x !== x0 || y !== y0 || s !== 0) && ++n < 6000);
    return o;
  }
  function resample(line, n = NP) { const m = line.length, cum = [0]; for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + dist(line[i % m], line[i - 1])); const o = []; for (let i = 0, j = 0; i < n; i++) { const t = cum[m] * i / n; while (cum[j + 1] < t) j++; const a = line[j], b = line[(j + 1) % m], f = (t - cum[j]) / (cum[j + 1] - cum[j] || 1); o.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); } o.len = cum[m]; return o; }
  const smooth = (p, k) => { let o = p; for (; k--;) { const n = o.length; o = o.map((q, i) => [0, 1].map(e => (o[(i + n - 1) % n][e] + 2 * q[e] + o[(i + 1) % n][e]) / 4)); } o.len = p.len; return o; };
  // Is this outline a puzzle piece? Returns its corners and a penalty (0 = perfect), or null.
  function shape(raw) {
    let p = resample(raw); let ar = 0, cx = 0, cy = 0; for (let i = 0; i < NP; i++) { const a = p[i], b = p[(i + 1) % NP], c = a[0] * b[1] - b[0] * a[1]; ar += c; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c; } if (ar <= 0) return null; cx /= 3 * ar; cy /= 3 * ar; const S = Math.sqrt(ar / 2);
    const per = p.len / S; if (per > 10.5 || per < 3.9) return null;
    p = smooth(p.map(q => [(q[0] - cx) / S, (q[1] - cy) / S]), 2); const n = NP, st = Math.max(3, Math.round(.13 / (per / n)));
    const bend = p.map((q, i) => { const a = p[(i + n - st) % n], b = p[(i + st) % n], u = [q[0] - a[0], q[1] - a[1]], v = [b[0] - q[0], b[1] - q[1]]; return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 57.3; });
    let c = []; for (let i = 0; i < n; i++) { const b = bend[i]; if (b < 42 || b > 135 || hyp(...p[i]) < .42) continue; let ok = true; for (let k = -4; k <= 4 && ok; k++) { const e = bend[(i + k + n) % n]; if (e > b || (e === b && k < 0)) ok = false; } if (ok) c.push(i); }
    if (c.length < 4) return null; c = c.sort((a, b) => Math.abs(bend[a] - 88) - Math.abs(bend[b] - 88)).slice(0, 13).sort((a, b) => a - b);
    const off = (i, k, a, b) => { const q = p[(i + k + n) % n], u = q[0] - a[0], v = q[1] - a[1], X = b[0] - a[0], Y = b[1] - a[1]; return Math.abs(Math.atan2(u * Y - v * X, u * X + v * Y)); };
    // side between two outline positions: where the knob is, how far it sticks out, how straight the rest is
    const memo = new Map(), side = (i, j) => { const key = i * 1000 + j; if (memo.has(key)) return memo.get(key); const a = p[i], b = p[j], l = dist(a, b), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, m = (j - i + n) % n; let pk = 0, pt = 0, lo = 0, hi = 0; const pr = [];
      for (let k = 0; k <= m; k++) { const q = p[(i + k) % n], X = q[0] - a[0], Y = q[1] - a[1], t = (X * ux + Y * uy) / l, h = X * uy - Y * ux; pr.push([t, h]); if (Math.abs(h) > Math.abs(pk)) { pk = h; pt = t; } lo = Math.min(lo, h); hi = Math.max(hi, h); }
      let e = 0; const ap = Math.abs(pk), other = pk > 0 ? -lo : hi; if (ap < .07) e = ap * 6; else { if (ap < .14 || ap > .42) e += Math.min(Math.abs(ap - .14), Math.abs(ap - .42)) * 15 + .3; if (pt < .28 || pt > .72) e += Math.min(Math.abs(pt - .28), Math.abs(pt - .72)) * 10; e += Math.max(0, other - .05) * 12; let w = 0; for (const [t, h] of pr) if (Math.abs(t - pt) > .24) w = Math.max(w, Math.abs(h)); e += Math.max(0, w - .06) * 14; // the head is wider than the neck
          const ts = pr.filter(q => Math.abs(q[1]) > ap * .6 && q[1] * pk > 0).map(q => q[0] * l), nk = pr.filter(q => Math.abs(q[1]) > ap * .22 && Math.abs(q[1]) < ap * .45 && q[1] * pk > 0).map(q => q[0] * l); const head = Math.max(...ts) - Math.min(...ts), mid = pt * l, neck = nk.length ? Math.min(...nk.filter(x => x > mid).concat(9)) - Math.max(...nk.filter(x => x < mid).concat(-9)) : 9; if (head > .42) e += (head - .42) * 12; if (head < .14) e += (.14 - head) * 12; if (neck > head * 1.02) e += Math.min(1, (neck / head - 1.02) * 2); }
      const r = { e, l, pk, pt }; memo.set(key, r); return r; };
    let best = null, bs = 5;
    for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++) { const s1 = side(c[a], c[b]); if (s1.l < .55 || s1.l > 1.7 || s1.e > bs) continue; for (let d = b + 1; d < c.length; d++) { const s2 = side(c[b], c[d]); if (s2.l < .55 || s2.l > 1.7 || s1.e + s2.e > bs) continue; for (let e = d + 1; e < c.length; e++) {
      const I = [c[a], c[b], c[d], c[e]], s3 = side(c[d], c[e]), s4 = side(c[e], c[a]), s = [s1, s2, s3, s4]; if (s.some(x => x.l < .55 || x.l > 1.7)) continue; const q = I.map(i => p[i]); let v = s.reduce((x, y) => x + y.e, 0); if (v > bs) continue;
      for (let i = 0; i < 4 && v < bs; i++) { const w = q[(i + 3) % 4], r = q[i], t = q[(i + 1) % 4], x = ((w[0] - r[0]) * (t[0] - r[0]) + (w[1] - r[1]) * (t[1] - r[1])) / (s[(i + 3) % 4].l * s[i].l); v += Math.abs(x) * 2.5 + Math.abs(bend[I[i]] - 88) / 90 + (off(I[i], st, r, t) + off(I[i], -st, r, w)) * .7; }
      if (v < bs) { bs = v; best = { q, I, s }; } } } }
    return best && { e: bs, quad: best.q, I: best.I, sides: best.s, S, cx, cy, p };
  }
  function widen(line, d) { const p = smooth(resample(line), 1), n = p.length; return p.map((q, i) => { const a = p[(i + n - 2) % n], b = p[(i + 2) % n], u = b[0] - a[0], v = b[1] - a[1], l = hyp(u, v) || 1; return [q[0] + v / l * d, q[1] - u / l * d]; }); }
  // The signals: [picture to threshold, from, to, step, grown by]. seam = warmth plus thin dark lines, so touching pieces separate.
  const KINDS = ['seam', 'seamgrow', 'bright', 'both', 'dark', 'darkgrow'];
  function detect(img, kinds) { // -> outlines that look like pieces, several per piece
    const { N, B, W, H } = fields(img), n = W * H, mix = f => { const o = new Uint8ClampedArray(n); for (let i = 0; i < n; i++) o[i] = f(i); return o; }, out = [];
    const need = k => kinds.includes(k), close = (need('seam') || need('seamgrow')) && minmax(minmax(B, W, H, 2, 1), W, H, 2, -1), open = need('darkgrow') && minmax(minmax(B, W, H, 2, -1), W, H, 2, 1), seam = close && mix(i => N[i] + 3 * (close[i] - B[i]));
    const run = (V, a, b, step, grow) => { for (let t = a; t <= b; t += step) { const { L, out: c } = comps(V, W, H, t, 24 * 24, (W / 7) ** 2); for (const k of c) { let line = outline(V, L, W, k.id, k.first, t); if (grow) line = widen(line, grow); const s = shape(line); if (s && s.e < 3.2) out.push({ e: s.e, quad: s.quad, I: s.I, S: s.S, x: s.cx, y: s.cy, line: resample(line).map(p => [p[0], p[1]]) }); } } };
    if (need('seam')) run(seam, 56, 170, 6); if (need('seamgrow')) run(minmax(seam, W, H, 1, 1), 68, 180, 8, 1);
    if (need('bright')) run(mix(i => 255 - B[i]), 38, 174, 8); if (need('both')) run(mix(i => Math.max(N[i] + 40, 255 - B[i])), 92, 204, 8);
    if (need('dark')) run(B, 38, 166, 8); if (need('darkgrow')) run(minmax(mix(i => B[i] + 2 * (B[i] - open[i])), W, H, 1, 1), 45, 135, 6, 1);
    return out;
  }
  // Best outline per place
  const pick = (cand, len) => { const keep = []; for (const c of cand.sort((a, b) => a.e - b.e)) if (c.S > len * .68 && c.S < len * 1.45 && !keep.some(k => hyp(k.x - c.x, k.y - c.y) < len * .5)) keep.push(c); return keep; };

  // ---------- the puzzle photo: border, finished part, open knobs ----------
  function label(M, W, H) { const L = new Int32Array(W * H), up = [0], root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (M[i]) { const a = x ? L[i - 1] : 0, b = y ? L[i - W] : 0; if (a && b) { const p = root(a), q = root(b); L[i] = Math.min(p, q); if (p !== q) up[Math.max(p, q)] = Math.min(p, q); } else if (a || b) L[i] = a || b; else { L[i] = up.length; up.push(up.length); } }
    const id = new Int32Array(up.length), c = []; for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (L[i]) { const r = root(L[i]); let n = id[r]; if (!n) { c.push({ n: c.length + 1, a: 0, sx: 0, sy: 0, x0: W, x1: 0, y0: H, y1: 0 }); n = id[r] = c.length; } L[i] = n; const k = c[n - 1]; k.a++; k.sx += x; k.sy += y; if (x < k.x0) k.x0 = x; if (x > k.x1) k.x1 = x; if (y < k.y0) k.y0 = y; if (y > k.y1) k.y1 = y; } return { L, c }; }
  function edt(M, W, H, v) { // squared distance to the nearest pixel with M === v
    const n = Math.max(W, H), q = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n), d = new Float32Array(W * H); for (let i = 0; i < d.length; i++) d[i] = M[i] === v ? 0 : 1e9;
    const one = (o, s, n) => { for (let i = 0; i < n; i++) g[i] = d[o + i * s]; let k = 0; q[0] = 0; z[0] = -1e20; z[1] = 1e20; for (let i = 1; i < n; i++) { let t; do { const r = q[k]; t = (g[i] + i * i - g[r] - r * r) / (2 * i - 2 * r); } while (t <= z[k] && --k > -1); k++; q[k] = i; z[k] = t; z[k + 1] = 1e20; } k = 0; for (let i = 0; i < n; i++) { while (z[k + 1] < i) k++; d[o + i * s] = (i - q[k]) ** 2 + g[q[k]]; } };
    for (let x = 0; x < W; x++) one(x, W, H); for (let y = 0; y < H; y++) one(y * W, 1, W); return d; }
  function opened(M, W, H, r) { const a = edt(M, W, H, 0), E = new Uint8Array(W * H); for (let i = 0; i < E.length; i++) E[i] = a[i] > r * r ? 1 : 0; const b = edt(E, W, H, 1), o = E; for (let i = 0; i < o.length; i++) o[i] = b[i] <= r * r ? 1 : 0; return o; }
  // the finished border: a big connected area with 4 straight sides
  function quadOf(L, k, W, H) {
    const P = [[], [], [], []]; for (let y = k.y0; y <= k.y1; y++) { let a = k.x0, b = k.x1; while (L[y * W + a] !== k.n) a++; while (L[y * W + b] !== k.n) b--; P[3].push([a - .5, y]); P[1].push([b + .5, y]); } for (let x = k.x0; x <= k.x1; x++) { let a = k.y0, b = k.y1; while (L[a * W + x] !== k.n) a++; while (L[b * W + x] !== k.n) b--; P[0].push([x, a - .5]); P[2].push([x, b + .5]); }
    // one straight line per side, by voting; bumps and stray pieces don't matter
    const ln = [], sup = []; for (const [i, p] of P.entries()) { let best = null, bn = -1; const v = i & 1, len = p.length, tol = 1.2 + len * .0016; for (let t = 0; t < 700; t++) { const a = p[(t * 7919) % (len * .45) | 0], b = p[len - 1 - ((t * 104729) % (len * .45) | 0)], s = v ? (b[0] - a[0]) / (b[1] - a[1]) : (b[1] - a[1]) / (b[0] - a[0]); if (Math.abs(s) > .35) continue; let n = 0; for (let j = 0; j < len; j += 4) { const q = p[j], e = v ? q[0] - a[0] - s * (q[1] - a[1]) : q[1] - a[1] - s * (q[0] - a[0]); if (Math.abs(e) < tol) n++; } if (n > bn) { bn = n; best = [a, s]; } } if (!best) return null; sup.push(bn * 4 / len);
      let [a, s] = best; for (let it = 0; it < 3; it++) { let m = 0, su = 0, sv = 0, uu = 0, uv = 0; for (const q of p) { const u = v ? q[1] : q[0], w = v ? q[0] : q[1], e = w - (v ? a[0] + s * (u - a[1]) : a[1] + s * (u - a[0])); if (Math.abs(e) < tol) { m++; su += u; sv += w; uu += u * u; uv += u * w; } } const D = m * uu - su * su; s = (m * uv - su * sv) / D; const c = (sv - s * su) / m, u0 = v ? a[1] : a[0]; a = v ? [c + s * u0, u0] : [u0, c + s * u0]; } ln.push(v ? { a: a[0] - s * a[1], s } : { b: a[1] - s * a[0], s }); }
    const X = (h, v) => { const y = (h.b + h.s * v.a) / (1 - h.s * v.s); return [v.a + v.s * y, y]; }; return { q: [X(ln[0], ln[3]), X(ln[0], ln[1]), X(ln[2], ln[1]), X(ln[2], ln[3])], sup: Math.min(...sup), sups: sup };
  }
  function border(C) { const { N, B, W, H } = C; let best = null; for (const tN of [100, 115, 130, 140]) for (const tB of [0, 60, 80, 95]) { const M = new Uint8Array(W * H); for (let i = 0; i < M.length; i++) M[i] = N[i] < tN || B[i] < tB ? 1 : 0; const { L, c } = label(M, W, H); for (const k of c) if ((k.x1 - k.x0) * (k.y1 - k.y0) > W * H * .15 && k.x0 > 1 && k.x1 < W - 2) { const r = quadOf(L, k, W, H); if (r && (!best || r.sup > best.sup)) best = { ...r, tN, tB }; } } return best; }
  const fill = (m, W, H, poly, v, only) => { let y0 = 1e9, y1 = 0; for (const q of poly) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } for (let y = Math.max(0, Math.ceil(y0)); y <= Math.min(H - 1, y1); y++) { const xs = []; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > y) !== (poly[j][1] > y)) xs.push((poly[j][0] - poly[i][0]) * (y - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]); xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(W - 1, xs[i + 1]); x++) if (only == null || m[y * W + x] === only) m[y * W + x] = v; } };
  // 0 bare board, 1 finished puzzle, 2 loose piece, 3 outside or unclear
  function layout(C, quad, pieces, len) {
    const { N, B, W, H } = C, fg = new Uint8Array(W * H), map = new Uint8Array(W * H).fill(3), axis = Math.atan2(quad[1][1] - quad[0][1], quad[1][0] - quad[0][0]);
    for (let i = 0; i < fg.length; i++) fg[i] = N[i] < 118 || (N[i] < 150 && B[i] < 75) ? 1 : 0; fill(map, W, H, quad, 0); for (let i = 0; i < fg.length; i++) if (map[i] === 3) fg[i] = 0;
    const { L, c } = label(fg, W, H), ring = c.reduce((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) > (a.x1 - a.x0) * (a.y1 - a.y0) ? b : a).n;
    for (const p of pieces) { const q = p.quad; let cs = 0, sn = 0; for (let i = 0; i < 4; i++) { const a = Math.atan2(q[(i + 1) % 4][1] - q[i][1], q[(i + 1) % 4][0] - q[i][0]) * 4; cs += Math.cos(a - axis * 4); sn += Math.sin(a - axis * 4); } p.turn = Math.atan2(sn, cs) / 4 * 57.3; const id = L[Math.round(p.y) * W + Math.round(p.x)]; p.joined = id === ring; p.fixed = p.hole || (p.joined && Math.abs(p.turn) < 5); }
    for (let i = 0; i < fg.length; i++) if (fg[i]) map[i] = L[i] === ring ? 1 : 3;
    for (const p of pieces) if (!p.fixed) fill(map, W, H, widen(p.line, 1.5), 2);
    return { map, axis };
  }
  function anchors(map, W, H, len) { // heads of tabs (kind 1) and notches (kind -1) along the finished part
    const out = [], r = len * .185; for (const kind of [1, -1]) { const M = new Uint8Array(W * H); for (let i = 0; i < M.length; i++) M[i] = kind > 0 ? +(map[i] === 1) : +(map[i] !== 1); const O = opened(M, W, H, r), R = new Uint8Array(W * H); for (let i = 0; i < R.length; i++) R[i] = M[i] && !O[i] && map[i] !== 3 ? 1 : 0; const { c } = label(R, W, H); for (const k of c) if (k.a > len * len * .018 && k.a < len * len * .13 && Math.max(k.x1 - k.x0, k.y1 - k.y0) < len * .5) out.push({ kind, x: k.sx / k.a, y: k.sy / k.a, a: k.a / len / len }); } return out; }

  // ---------- exact outlines and distance fields ----------
  // Exact edge: half way between the colour inside and outside, along the normal. Returns the shift outwards in pixels, or null.
  function refine(C, x, y, nx, ny, len) {
    const { N, B, W, H } = C, r = Math.max(2.2, len * .085); let best = null;
    for (const [V, noise] of [[N, 9], [B, 12]]) { const i = (samp(V, W, H, x - nx * r, y - ny * r) + samp(V, W, H, x - nx * r * 1.3, y - ny * r * 1.3)) / 2, o = (samp(V, W, H, x + nx * r, y + ny * r) + samp(V, W, H, x + nx * r * 1.3, y + ny * r * 1.3)) / 2, c = (o - i) / noise; if (V === B && o < i) continue; // brighter piece: its dark outline shifts the edge, colour is safer
      if (Math.abs(c) < 3.5 || (best && Math.abs(c) <= best.c * 1.3)) continue; const m = (i + o) / 2; let hit = null; for (let s = 0; s <= r && hit == null; s += .35) for (const t of s ? [s, -s] : [0]) { const a = samp(V, W, H, x + nx * t, y + ny * t) - m, b = samp(V, W, H, x + nx * (t + .35), y + ny * (t + .35)) - m; if ((a < 0) !== (b < 0) && (b > a) === (o > i)) { hit = t + .35 * a / (a - b); break; } } if (hit != null) best = { d: hit, c: Math.abs(c) }; }
    return best; }
  function exact(C, line, len) { // sharpened outline
    let p = smooth(resample(line), 1); const n = p.length, nor = p.map((_, i) => { const a = p[(i + n - 2) % n], b = p[(i + 2) % n], u = b[0] - a[0], v = b[1] - a[1], l = hyp(u, v) || 1; return [v / l, -u / l]; }), d = p.map((q, i) => refine(C, q[0], q[1], nor[i][0], nor[i][1], len)); const known = d.filter(v => v).map(v => v.d).sort((a, b) => a - b), med = known.length > 20 ? known[known.length >> 1] : 0;
    let s = d.map(v => v ? v.d : med); s = s.map((_, i) => { const w = [-2, -1, 0, 1, 2].map(k => s[(i + k + n) % n]).sort((a, b) => a - b); return w[2]; }); s = s.map((_, i) => (s[(i + n - 1) % n] + 2 * s[i] + s[(i + 1) % n]) / 4); return { line: p.map((q, i) => [q[0] + nor[i][0] * s[i], q[1] + nor[i][1] * s[i]]), sure: known.length / n }; }
  function sdf(line) { // distance to a closed outline, on a grid, > 0 outside
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of line) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } const pad = .3; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad; const w = Math.ceil((x1 - x0) * GRID) + 1, h = Math.ceil((y1 - y0) * GRID) + 1, n = line.length, id = new Int16Array(w * h).fill(-1), dd = new Float32Array(w * h).fill(1e9);
    const d2 = (x, y, i) => { const a = line[i], b = line[(i + 1) % n], c = line[(i + n - 1) % n], seg = (p, q) => { const X = q[0] - p[0], Y = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * X + (y - p[1]) * Y) / (X * X + Y * Y || 1e-12))); return (x - p[0] - t * X) ** 2 + (y - p[1] - t * Y) ** 2; }; return Math.min(seg(a, b), seg(c, a)); };
    line.forEach((p, i) => { const X = Math.round((p[0] - x0) * GRID), Y = Math.round((p[1] - y0) * GRID); for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const k = (Y + v) * w + X + u, d = d2((X + u) / GRID + x0, (Y + v) / GRID + y0, i); if (d < dd[k]) { dd[k] = d; id[k] = i; } } });
    const pass = (ys, xs, nb) => { for (const y of ys) for (const x of xs) { const k = y * w + x; for (const [u, v] of nb) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = id[Y * w + X]; if (j < 0 || j === id[k]) continue; for (const e of [j, (j + 1) % n, (j + n - 1) % n]) { const d = d2(x / GRID + x0, y / GRID + y0, e); if (d < dd[k]) { dd[k] = d; id[k] = e; } } } } }, up = [...Array(h).keys()], ac = [...Array(w).keys()], dn = [...up].reverse(), bk = [...ac].reverse();
    pass(up, ac, [[-1, 0], [0, -1], [-1, -1], [1, -1]]); pass(dn, bk, [[1, 0], [0, 1], [1, 1], [-1, 1]]); pass(up, bk, [[1, 0], [0, -1]]); pass(dn, ac, [[-1, 0], [0, 1]]);
    const d = new Float32Array(w * h); for (let y = 0; y < h; y++) { const Y = y / GRID + y0, xs = []; for (let i = 0, j = n - 1; i < n; j = i++) if ((line[i][1] > Y) !== (line[j][1] > Y)) xs.push((line[j][0] - line[i][0]) * (Y - line[i][1]) / (line[j][1] - line[i][1]) + line[i][0]); xs.sort((a, b) => a - b); for (let x = 0; x < w; x++) { const X = x / GRID + x0; let c = 0; while (c < xs.length && xs[c] < X) c++; d[y * w + x] = Math.sqrt(dd[y * w + x]) * (c & 1 ? -1 : 1); } }
    return { d, w, h, x0, y0 }; }
  function shave(s, dx, dy) { if (hyp(dx, dy) < .004) return; const { d, w, h } = s, src = d.slice(); for (let k = 1; k <= 4; k++) { const ox = dx * GRID * k / 4, oy = dy * GRID * k / 4; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const v = samp(src, w, h, x + ox, y + oy); if (v > d[i]) d[i] = v; } } }
  // A piece in its own frame, in piece widths
  function model(p, line, T, LEN, cam) {
    let o = line.map(q => ap(T, q[0], q[1])), Q = p.quad.map(q => ap(T, q[0] * p.S + p.x, q[1] * p.S + p.y)); let cx = 0, cy = 0; for (const q of Q) { cx += q[0] / 4; cy += q[1] / 4; } const v = [(cx - cam.x) / cam.z, (cy - cam.y) / cam.z], f = q => [(q[0] - cx) / LEN, (q[1] - cy) / LEN]; o = o.map(f); Q = Q.map(f); const S = sdf(o); shave(S, v[0] * TAU, v[1] * TAU); return finish({ S, o, Q, I: p.I, v, c: [cx, cy] }); }
  // The control: a mirrored piece can never fit, so its scores show what chance looks like
  function mirrored(m) { const { S } = m, d = new Float32Array(S.d.length), n = m.o.length; for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) d[y * S.w + x] = S.d[y * S.w + S.w - 1 - x]; const f = q => [-q[0], q[1]], r = finish({ S: { ...S, d, x0: -(S.x0 + (S.w - 1) / GRID) }, o: m.o.map(f).reverse(), Q: m.Q.map(f).reverse(), I: m.I.map(i => n - 1 - i).reverse(), v: [-m.v[0], m.v[1]], c: m.c }); r.strip = [...m.strip].reverse(); r.sg = m.sg; return r; }
  function finish(m) { const { S, o, Q, I } = m, sides = Q.map((a, i) => { const b = Q[(i + 1) % 4], l = dist(a, b), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l; let pk = 0; const m0 = I[i], cnt = (I[(i + 1) % 4] - m0 + o.length) % o.length, near = [...Array(cnt + 1).keys()].map(k => o[(m0 + k) % o.length]).map(q => { const X = q[0] - a[0], Y = q[1] - a[1], t = X * ux + Y * uy, h = X * uy - Y * ux; return [q, t / l, h]; }); for (const e of near) if (Math.abs(e[2]) > Math.abs(pk)) pk = e[2]; const hd = near.filter(e => e[2] * pk > 0 && Math.abs(e[2]) > Math.abs(pk) * .45); let hx = 0, hy = 0; for (const e of hd) { hx += e[0][0] / hd.length; hy += e[0][1] / hd.length; } return { x: a[0], y: a[1], ux, uy, l, pk, hx, hy, kind: Math.abs(pk) < .09 ? 0 : Math.sign(pk) }; });
    sides.forEach((e, i) => { const n = o.length, a = I[i], b = I[(i + 1) % 4], lat = (k0, dir) => { let t = 0, w = 0, d = []; for (let k = 1; k < 26; k++) { const q = o[(k0 + dir * k + n * 2) % n], X = q[0] - e.x, Y = q[1] - e.y, h = X * e.uy - Y * e.ux; if (h < -.05 && h > -.2) d.push([X * e.ux + Y * e.uy, h]); } if (d.length < 3) return null; let sh = 0, st = 0, shh = 0, sht = 0; for (const [u, h] of d) { sh += h; st += u; shh += h * h; sht += h * u; } const m = d.length, sl = Math.max(-.2, Math.min(.2, (m * sht - sh * st) / (m * shh - sh * sh || 1e-9))); return { t: (st - sl * sh) / m, sl }; }; e.j0 = lat(a, -1); e.j1 = lat(b, 1); });
    const ins = []; for (let y = 0; y < S.h; y += 4) for (let x = 0; x < S.w; x += 4) if (S.d[y * S.w + x] < -.04) ins.push([x / GRID + S.x0, y / GRID + S.y0]); let c = 0, s = 0; for (const e of sides) { const a = Math.atan2(e.uy, e.ux) * 4; c += Math.cos(a); s += Math.sin(a); } return { ...m, sides, ins, phi: Math.atan2(s, c) / 4 }; }

  // ---------- matching ----------
  // Outline of the finished part next to bare board, in piece widths on the board
  function rim(F, k, map, W, H, T, LEN, len) { // map is small, F are the sharp pictures, k times larger
    const big = new Uint8Array(W * H); for (let i = 0; i < big.length; i++) big[i] = map[i] === 0 ? 1 : 0; const { L, c } = label(big, W, H), ok = new Set(c.filter(k => k.a > len * len * .35).map(k => k.n)), bl = new Float32Array(W * H); // smoothed mask for normals
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { let s = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) s += map[(y + v) * W + x + u] === 1; bl[y * W + x] = s; }
    const out = []; for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { const i = y * W + x; if (map[i] !== 1) continue; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = i + v * W + u; if (map[j] !== 0 || !ok.has(L[j])) continue; let nx = bl[i - 1] - bl[i + 1] + bl[j - 1] - bl[j + 1], ny = bl[i - W] - bl[i + W] + bl[j - W] - bl[j + W]; const l = hyp(nx, ny); if (!l) continue; nx /= l; ny /= l; const px = x + u / 2, py = y + v / 2, hx = (px + .5) * k - .5, hy = (py + .5) * k - .5, r = refine(F, hx, hy, nx, ny, len * k), X = hx + nx * (r ? r.d : 0), Y = hy + ny * (r ? r.d : 0), p = ap(T, X, Y), q = ap(T, X + nx, Y + ny), m = hyp(q[0] - p[0], q[1] - p[1]); out.push({ x: p[0] / LEN, y: p[1] / LEN, nx: (q[0] - p[0]) / m, ny: (q[1] - p[1]) / m, ok: !!r }); } } return out; }
  // Try every piece at every open knob. Returns placements with their fit.
  function place(models, anchors, opt) {
    const { pts: R, map, w: mw, k: mk, T, LEN, cam, dens } = puz;
    const cell = .5, hash = new Map(), key = (x, y) => (x / cell | 0) * 4096 + (y / cell | 0); R.forEach(p => { const k = key(p.x, p.y); let l = hash.get(k); if (!l) hash.set(k, l = []); l.push(p); });
    const near = (x, y, r) => { const o = []; for (let u = (x - r) / cell | 0; u <= (x + r) / cell; u++) for (let v = (y - r) / cell | 0; v <= (y + r) / cell; v++) for (const p of hash.get(u * 4096 + v) || []) if (Math.abs(p.x - x) < r && Math.abs(p.y - y) < r) o.push(p); return o; };
    const o = new Float64Array(3), at = (S, x, y) => { x = (x - S.x0) * GRID; y = (y - S.y0) * GRID; let ex = 0; if (x < 0) { ex -= x; x = 0; } if (y < 0) { ex -= y; y = 0; } if (x > S.w - 1.01) { ex += x - S.w + 1.01; x = S.w - 1.01; } if (y > S.h - 1.01) { ex += y - S.h + 1.01; y = S.h - 1.01; } const a = x | 0, c = y | 0, f = x - a, g = y - c, i = c * S.w + a, A = S.d[i], B = S.d[i + 1], E = S.d[i + S.w], F = S.d[i + S.w + 1], u = (B - A) * (1 - g) + (F - E) * g, v = (E - A) * (1 - f) + (F - B) * f, l = hyp(u, v) || 1; o[0] = (A * (1 - f) + B * f) * (1 - g) + (E * (1 - f) + F * f) * g + ex / GRID; o[1] = u / l; o[2] = v / l; };
    // which side of the piece an outline point faces, or -1
    const side = (m, x, y) => { for (let i = 0; i < 4; i++) { const a = m.sides[i], X = x - a.x, Y = y - a.y, t = (X * a.ux + Y * a.uy) / a.l; if (t < -.01 || t > 1.01) continue; const h = X * a.uy - Y * a.ux; if (Math.abs(h) < (t > .2 && t < .8 ? .4 : .1)) return i; } return -1; };
    const local = anchors.map(A => near(A.x, A.y, 1.4)), iT = inv(T), res = [], SG = [0, 0, 0, .012, .008, .03], NOISE = .005;
    for (const [mi, m] of models.entries()) { SG[3] = m.sg; if (opt.tick) opt.tick(mi / models.length); for (const [ai, A] of anchors.entries()) {
      for (let s = 0; s < 4; s++) { const sd = m.sides[s]; if (sd.kind !== -A.kind) continue; // tab of the piece into a notch, notch over a tab
        for (let q = 0; q < 4; q++) { const th = q * Math.PI / 2 - m.phi, c = Math.cos(th), sn = Math.sin(th), tx = A.x - (sd.hx * c - sd.hy * sn), ty = A.y - (sd.hx * sn + sd.hy * c); if (!opt.inside(tx, ty)) continue; const pts = local[ai]; if (pts.length < 20) continue;
          const st = Math.max(1, pts.length / 90), run0 = () => { let e = 0, n = 0; for (let i = 0; i < pts.length; i += st) { const p = pts[i | 0], X = p.x - tx, Y = p.y - ty; if (X > .85 || X < -.85 || Y > .85 || Y < -.85) continue; const x = X * c + Y * sn, y = Y * c - X * sn; if (side(m, x, y) < 0) continue; at(m.S, x, y); n++; e += Math.min(.2, Math.abs(o[0])); if (n > 14 && e > n * .11) return 9; } return n < 6 ? 9 : e / n; }; const e0 = run0(); if (e0 > .06) continue;
          const vg = [(tx * LEN - cam.x) / cam.z, (ty * LEN - cam.y) / cam.z], full = pts.filter(p => Math.abs(p.x - tx) < .92 && Math.abs(p.y - ty) < .92), thin = Math.max(1, Math.round(full.length / 200)), few = full.filter((_, i) => i % (thin * 4) === 0); let Qs = few;
          const run = (P, k, solve) => { const c = Math.cos(P[0]), s = Math.sin(P[0]), sc = Math.exp(P[3]), M6 = solve && [...Array(6)].map(() => new Float64Array(7)), r6 = [], sd6 = []; let cost = 0, n = 0;
            for (const p of Qs) { const X = p.x - P[1], Y = p.y - P[2], x = (X * c + Y * s) / sc, y = (Y * c - X * s) / sc, f = side(m, x, y); if (f < 0) { cost += .0004; continue; } at(m.S, x, y); const nx = o[1], ny = o[2], bx = nx * c - ny * s, by = nx * s + ny * c, h = Math.max(0, -vg[0] * bx - vg[1] * by) + Math.max(0, m.v[0] * nx + m.v[1] * ny), r = o[0] * sc + P[5] * h - P[4] + TAU * Math.max(0, -vg[0] * bx - vg[1] * by), a = Math.abs(r), w = (p.ok ? 1 : .3) / (1 + (r / k) ** 2) ** 2; n++; r6.push(r); sd6.push(f); cost += (p.ok ? 1 : .3) * k * k * r * r / (k * k + r * r);
              if (solve) { const J = [sc * (nx * y - ny * x), -bx, -by, o[0] * sc - sc * (nx * x + ny * y), -1, h]; for (let i = 0; i < 6; i++) { M6[i][6] -= w * J[i] * r; for (let j = 0; j < 6; j++) M6[i][j] += w * J[i] * J[j]; } } }
            for (let i = 3; i < 6; i++) { const w = Qs.length * NOISE * NOISE / SG[i] ** 2; cost += w * P[i] ** 2; if (solve) { M6[i][i] += w; M6[i][6] -= w * P[i]; } } return { M6, cost, n, r6, sd6 }; };
          let P = [th, tx, ty, 0, 0, 0], lam = .01; let dead = false; for (const [k, it1, pool] of [[.09, 5, few], [.04, 8, full.filter((_, i) => i % thin === 0)]]) { Qs = pool; if (pool !== few) { const t = run(P, .05, false); let e = 0; for (const v of t.r6) e += Math.min(.12, Math.abs(v)); if (!t.n || e / t.n > .032) { dead = true; break; } } let r = run(P, k, true); for (let it = 0; it < it1; it++) { const g = gauss(r.M6.map((a, i) => { const q = [...a]; q[i] = q[i] * (1 + lam) + 1e-9; return q; })), V = P.map((v, i) => v + g[i]), t = run(V, k, true); if (t.cost < r.cost) { const dn = r.cost - t.cost; P = V; r = t; lam *= .3; if (dn < r.cost * 2e-3) break; } else { lam *= 8; if (lam > 1e3) break; } } }
          if (dead) continue; if (Math.abs(P[0] - th) > .16 || hyp(P[1] - tx, P[2] - ty) > .14) continue; const f = run(P, .04, false); if (f.n < 15) continue;
          // per side: how much of it touches the finished part, and how well
          const by = [0, 1, 2, 3].map(() => []); f.r6.forEach((r, i) => by[f.sd6[i]].push(Math.min(.12, Math.abs(r)))); const part = Qs.length / full.length, seen = by.map((l, i) => l.length / part / (dens * (m.sides[i].l + 1.1 * Math.abs(m.sides[i].pk)))); const all = f.r6.map(r => Math.min(.12, Math.abs(r))).sort((a, b) => a - b), n = all.length * .95 | 0; let e = 0; for (let i = 0; i < n; i++) e += all[i] ** 2; let pr = 0; for (let i = 3; i < 6; i++) pr += (NOISE * P[i] / SG[i]) ** 2; const rms = Math.sqrt(e / n) * 100, fit = Math.sqrt(e / n + pr) * 100;
          const C2 = Math.cos(P[0]), S2 = Math.sin(P[0]); let ov = 0, out = 0; for (const [x, y] of m.ins) { const z = ap(iT, (x * C2 - y * S2 + P[1]) * LEN, (x * S2 + y * C2 + P[2]) * LEN), v = map[Math.round((z[1] + .5) / mk - .5) * mw + Math.round((z[0] + .5) / mk - .5)]; if (v === 1) ov++; else if (v === 3 || v === undefined) out++; } ov /= m.ins.length; out /= m.ins.length;
          if (ov > .12) continue; res.push({ m: mi, a: ai, s, q, x: P[1], y: P[2], th: P[0], fit: fit + Math.max(0, ov - .03) * 30, rms, ov, out, seen, sides: seen.filter(v => v > .55).length, P }); } } } }
    return res;
  }
  // Legs go into openings, nothing else. For every side with a finished neighbour the map must show an opening where
  // the piece has a leg, and a leg where the piece has an opening.
  function locks(m, r) {
    const { map, w: mw, h: mh, k: mk, iT, LEN } = puz, c = Math.cos(r.th), s = Math.sin(r.th), sc = Math.exp(r.P[3]), see = (x, y) => { const p = ap(iT, ((x * c - y * s) * sc + r.x) * LEN, ((x * s + y * c) * sc + r.y) * LEN), X = Math.round((p[0] + .5) / mk - .5), Y = Math.round((p[1] + .5) / mk - .5); return X < 0 || Y < 0 || X >= mw || Y >= mh ? 3 : map[Y * mw + X]; };
    for (const e of m.sides) {
      let n = 0, all = 0; for (const t of [.08, .14, .2, .8, .86, .92]) for (const h of [.07, .12]) { all++; n += see(e.x + e.ux * t * e.l + e.uy * h, e.y + e.uy * t * e.l - e.ux * h) === 1; } if (n < all * .6) continue; // open side
      if (!e.kind) return false; // a flat side only belongs at the border
      let fin = 0, seen = 0; for (let a = 0; a < 8; a++) for (const q of [0, .05]) { const v = see(e.hx + Math.cos(a * .785) * q, e.hy + Math.sin(a * .785) * q); if (v === 0 || v === 1) { seen++; fin += v; } } if (seen < 6) continue; // covered
      if (e.kind > 0 ? fin > seen * .9 : fin < seen * .5) return false; // a shadow can darken part of an opening, never all of it
    }
    return true;
  }
  // The seam between two finished neighbours must continue the piece's own side. Returns how far it is off at each corner that can be checked.
  function seams(m, r) {
    const { map, w: mw, k: mk, iT, LEN, F: { B, N, W, H } } = puz, len = puz.len * mk, c = Math.cos(r.th), s = Math.sin(r.th), sc = Math.exp(r.P[3]), out = [], img = (x, y) => ap(iT, ((x * c - y * s) * sc + r.x) * LEN, ((x * s + y * c) * sc + r.y) * LEN);
    for (let i = 0; i < 4; i++) if (r.seen[i] > .55) { const e = m.sides[i]; for (const j of [e.j0, e.j1]) { if (!j) continue;
      const p0 = (u, h) => { const t = j.t + j.sl * h + u; return img(e.x + e.ux * t + e.uy * h, e.y + e.uy * t - e.ux * h); }; let best = null; const us = [], step = .5 / len, n = Math.ceil(.16 / step), w = Math.max(2, Math.round(.065 / step));
      for (const sl of [-.16, -.08, 0, .08, .16]) { const f = [], g = [], k1 = []; for (let k = -n - w; k <= n + w; k++) { let b = 0, a = 0, q = 0, z = 0; for (let h = .05; h < .27; h += 1 / len) { const [x, y] = p0(k * step + sl * (h - .05), h), v = map[Math.round((y + .5) / mk - .5) * mw + Math.round((x + .5) / mk - .5)]; z++; if (v === 1) q++; b += samp(B, W, H, x, y); a += samp(N, W, H, x, y); } f.push(b / z); g.push(a / z); k1.push(q / z); }
        for (let k = w; k < f.length - w; k++) { const l = k1[k - w], q = k1[k + w]; let v = 0; if (l > .8 && q > .8) v = ((f[k - w] + f[k + w]) / 2 - f[k]) / 7; else if (Math.min(l, q) < .25 && Math.max(l, q) > .75) v = Math.abs(g[k + 1] - g[k - 1]) / 9; us.push(v); if (v > 0 && (!best || v > best.v)) best = { v, u: (k - w - n) * step }; } }
      if (!best) continue; const o = us.filter(v => v > 0).sort((a, b) => a - b), bg = o[o.length >> 1] || 0; if (best.v > 1 && best.v > bg * 2.5) out.push({ i, u: best.u, v: best.v }); } }
    return out; }
  // Colours with uneven light taken out. Only brightness is evened out, using bare board nearby: the board's own colour
  // says little about the colour of the light (brown has almost no blue). bare(i) says which pixels are board.
  function light(img, bare) {
    const { data: d, w: W, h: H } = img, cell = Math.round(W / 50), gw = Math.ceil(W / cell), gh = Math.ceil(H / cell), g = [...Array(gw * gh)].map(() => []); for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = y * W + x; if (bare(i)) g[(y / cell | 0) * gw + (x / cell | 0)].push(.3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2]); }
    let v = g.map(c => c.length > cell * cell * .03 ? c.sort((x, y) => x - y)[c.length * .6 | 0] : 0); const known = v.filter(Boolean), mid = known.length ? med(known) : 0; if (known.length < 4) return Object.assign((x, y, r) => patch(d, W, H, x, y, r).map(t => t / 255), { at: () => 1 });
    for (let it = 0; it < 80 && v.some(c => !c); it++) v = v.map((c, i) => { if (c) return c; const x = i % gw, y = i / gw | 0; let s = 0, m = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b, q = X >= 0 && Y >= 0 && X < gw && Y < gh && v[Y * gw + X]; if (q) { m++; s += q; } } return m ? s / m : 0; });
    for (let it = 0; it < 2; it++) v = v.map((c, i) => { const x = i % gw, y = i / gw | 0; let s = 0, m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue; m++; s += v[Y * gw + X]; } return s / m; });
    const G = Float32Array.from(v, c => Math.max(.6, Math.min(1.7, mid / (c || mid)))); const at = (x, y) => samp(G, gw, gh, x / cell - .5, y / cell - .5); return Object.assign((x, y, r) => { const k = at(x, y) / 255; return patch(d, W, H, x, y, r).map(t => t * k); }, { at });
  }
  const patch = (d, W, H, x, y, r) => { const s = [0, 0, 0]; let m = 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const X = Math.round(x) + a, Y = Math.round(y) + b; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = (Y * W + X) * 4; m++; for (let k = 0; k < 3; k++) s[k] += d[j + k]; } return s.map(t => t / (m || 1)); };
  const lab = c => { const f = t => t > .00886 ? Math.cbrt(t) : 7.787 * t + .138, l = c.map(v => Math.max(0, v) ** 2.2), x = f((.4124 * l[0] + .3576 * l[1] + .1805 * l[2]) / .95), y = f(.2126 * l[0] + .7152 * l[1] + .0722 * l[2]), z = f((.0193 * l[0] + .1192 * l[1] + .9505 * l[2]) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  // Colours just inside a piece's outline, one per outline point
  function strip(li, line, len, depth) { const n = line.length; return line.map((q, i) => { const a = line[(i + n - 3) % n], b = line[(i + 3) % n], u = b[0] - a[0], v = b[1] - a[1], l = hyp(u, v) || 1; return li(q[0] - v / l * depth * len, q[1] + u / l * depth * len, 1); }); }
  // Difference between two rows of colours, averaged over stretches so noise and brush strokes cancel
  function differ(P, R, raw) { const n = P.length, m = Math.max(3, Math.round(n / 9)); for (let i = 0; i + 3 <= n; i += m) { const s = [0, 0, 0, 0, 0, 0]; let c = 0; for (let j = i; j < Math.min(n, i + m); j++) if (P[j] && R[j]) { c++; for (let k = 0; k < 3; k++) { s[k] += P[j][k]; s[k + 3] += R[j][k]; } } if (c > 2) raw.push([(s[0] - s[3]) / c, (s[1] - s[4]) / c, (s[2] - s[5]) / c]); } }
  function colour(m, r, gain) { const { map, w: W, k: mk, iT, LEN, li } = puz, c = Math.cos(r.th), s = Math.sin(r.th), sc = Math.exp(r.P[3]), n = m.o.length, out = []; for (let i = 0; i < 4; i++) if (r.seen[i] > .55) { const A = [], R = [], a = m.I[i], k = (m.I[(i + 1) % 4] - a + n) % n; for (let j = 2; j < k - 1; j++) { const q = (a + j) % n, p = m.o[q], b0 = m.o[(q + n - 3) % n], b1 = m.o[(q + 3) % n], u = b1[0] - b0[0], v = b1[1] - b0[1], l = hyp(u, v) || 1, x = p[0] + v / l * .09, y = p[1] - u / l * .09, z = ap(iT, ((x * c - y * s) * sc + r.x) * LEN, ((x * s + y * c) * sc + r.y) * LEN), X = (z[0] + .5) / mk - .5, Y = (z[1] + .5) / mk - .5; if (map[Math.round(Y) * W + Math.round(X)] !== 1) continue; A.push(lab(m.strip[q].map((v, k) => v * gain[k]))); R.push(lab(li(X, Y, 1))); } if (A.length > 8) differ(A, R, out); } if (out.length < 2) return null; const mean = [0, 1, 2].map(k => out.reduce((a, d) => a + d[k], 0) / out.length); return { tone: mean, res: Math.sqrt(out.reduce((a, d) => a + .64 * (d[0] - mean[0]) ** 2 + (d[1] - mean[1]) ** 2 + (d[2] - mean[2]) ** 2, 0) / out.length) }; }

  // ---------- entry points ----------
  // A closed gap has the shape of a piece too, but it is filled with bare board. It still tells how big pieces are.
  const hole = ({ N, W, H }, c) => { let s = 0, n = 0; for (let i = 0; i < NP; i += 12) for (const f of [.25, .5]) { s += samp(N, W, H, c.x + (c.line[i][0] - c.x) * f, c.y + (c.line[i][1] - c.y) * f); n++; } return s / n > 153; };
  // big: the photo, small: the same photo about 1600 pixels wide, cand: what detect() found in the small one
  function photo(id, { big, small, f, role, quad }, cand) {
    if (cand.length < 4) return { pieces: [], few: true };
    const k = big.w / small.w, up = p => [(p[0] + .5) * k - .5, (p[1] + .5) * k - .5], C = fields(small), len = med(cand.map(c => c.S)), P = pick(cand, len).map(c => ({ ...c, hole: hole(C, c) })), F = k > 1.01 ? fields(big) : C; let g, map, q = null;
    if (role === 'puzzle') {
      q = quad ? order(quad).map(p => [(p[0] + .5) / k - .5, (p[1] + .5) / k - .5]) : border(C)?.q; if (!q) return { pieces: [], quad: null };
      map = layout(C, q, P, len).map; g = fromQuad(big.w, big.h, q.map(up), f);
    } else for (const p of P) p.fixed = p.hole;
    const all = P.map(p => ({ ...p, ...(([x, y]) => ({ x, y }))(up([p.x, p.y])), S: p.S * k, line: p.line.map(up) })); if (!g) g = fromPieces(big.w, big.h, all, f);
    const size = p => Math.sqrt(area4(p.quad.map(q => ap(g.T, q[0] * p.S + p.x, q[1] * p.S + p.y)))), LEN = med(all.map(size)), loose = all.filter(p => !p.fixed && size(p) > LEN * .75 && size(p) < LEN * 1.3).sort((a, b) => Math.round((a.y - b.y) / len / k / .7) || a.x - b.x);
    const board = Uint8Array.from(C.N, (v, i) => +(map ? map[i] === 0 : v > 165 && v < 205)), bl = label(board, small.w, small.h), wide = new Set(bl.c.filter(c => c.a > len * len * .5).map(c => c.n)), li = light(small, i => wide.has(bl.L[i])), low = p => p.map(v => (v + .5) / k - .5), models = loose.map(p => { const e = exact(F, p.line, len * k).line, m = model(p, e, g.T, LEN, g.cam); m.strip = strip(li, e.map(low), len, .1); m.sg = hyp(.012, .05 / Math.sqrt(all.length)); m.lit = li.at(...low([p.x, p.y])); p.pts = e; return m; });
    // the brightest pieces are taken to be equally white in all photos
    const wh = loose.map(p => li(...low([p.x, p.y]), 3)).filter(c => c[1] > .3).sort((a, b) => a[1] - b[1]), white = wh.length > 7 ? wh[wh.length * .85 | 0] : null; lib.set(id, { models, white });
    if (map) { const w = small.w, h = small.h, LS = LEN; puz = { id, map, w, h, k, F, li, len, LEN: LS, T: g.T, iT: inv(g.T), cam: g.cam, dens: len * 1.25, white }; puz.pts = rim(F, k, map, w, h, g.T, LS, len); puz.anchors = anchors(map, w, h, len).map(a => { const [x, y] = up([a.x, a.y]), p = ap(g.T, x, y); return { kind: a.kind, X: x, Y: y, x: p[0] / LS, y: p[1] / LS }; }).filter(a => puz.pts.some(p => Math.abs(p.x - a.x) < .25 && Math.abs(p.y - a.y) < .25)); }
    return { quad: q && q.map(up), tilt: g.tilt, len: len * k, open: puz && map ? puz.anchors.map(a => [a.X, a.Y]) : null, pieces: loose.map(p => ({ x: p.x, y: p.y, pts: p.pts })) };
  }
  const order = q => { const c = [0, 1].map(k => q.reduce((a, p) => a + p[k], 0) / 4), o = [...q].sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0])); let s = 0; o.forEach((p, i) => { if (p[0] + p[1] < o[s][0] + o[s][1]) s = i; }); return o.map((_, i) => o[(s + i) % 4]); };

  // Every place inside the region (photo pixels) with the pieces that could go there.
  // skip: pieces already used, as "photo:number"; filled: places already filled
  function search({ x0, y0, x1, y1 }, skip, filled, prog) {
    const { iT, LEN, len, k, anchors: an, white } = puz, px = len * k, near = an.filter(a => a.X > x0 - px && a.X < x1 + px && a.Y > y0 - px && a.Y < y1 + px), inside = (x, y) => { const p = ap(iT, x * LEN, y * LEN); return p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1 && !filled.some(f => hyp(f[0] - p[0], f[1] - p[1]) < px * .45); };
    const list = []; for (const [id, l] of lib) { const gain = white && l.white && id !== puz.id ? white.map((v, i) => Math.max(.4, Math.min(2.5, v / l.white[i]))) : [1, 1, 1]; l.models.forEach((m, i) => { if (!skip.includes(id + ':' + i)) list.push({ id, i, m, gain }); }); }
    if (!near.length || !list.length) return { places: [], open: near.length, n: list.length };
    // evidence: seams that run on, colours that continue, outline that fits. Calibrated on real photos against mirrored pieces.
    const sj = Math.max(.011, .63 / px), base = Math.max(.4, 32 / px), G = (u, s) => Math.exp(-u * u / 2 / s / s) / s, ls = u => Math.log((.88 * G(u, sj) + .12 * G(u, .07)) / G(u, .07));
    const weigh = (models, part) => place(models, near, { inside, tick: t => prog((part + t) / 2) }).filter(r => r.sides > 1 && r.fit < 2.6 && locks(models[r.m], r)).map(r => { const m = models[r.m], J = seams(m, r), E = colour(m, r, list[r.m].gain); r.seam = J.reduce((a, j) => a + ls(j.u), 0); const same = list[r.m].id === puz.id, a = same ? 6 : 6.5, b = same ? 3.5 : 4; r.E = E; // brightness and hue may differ this much
      r.off = E ? (E.tone[0] / a) ** 2 + (E.tone[1] ** 2 + E.tone[2] ** 2) / b ** 2 : 4; r.tone = 1.5 - r.off / 2 - (E ? (E.res / 5) ** 2 : 3) / 2; // a match says little, most pieces are pale; a difference says a lot
      r.sc = r.seam + r.tone - Math.max(0, r.fit - base) * 2.2 + (r.sides - 1) * .9; return r; }).filter(r => r.off < 6).sort((a, b) => b.sc - a.sc);
    const real = weigh(list.map(l => l.m), 0), fake = weigh(list.map(l => mirrored(l.m)), 1), places = [];
    for (const r of real) { let p = places.find(p => hyp(p.x - r.x, p.y - r.y) < .42); if (!p) { if (places.some(p => hyp(p.x - r.x, p.y - r.y) < .7)) continue; places.push(p = { x: r.x, y: r.y, c: [] }); } if (!p.c.some(c => c.m === r.m) && p.c.length < 8) p.c.push(r); }
    // what mirrored pieces reach at this place, and usually in this area
    const luck = p => fake.find(r => hyp(p.x - r.x, p.y - r.y) < .42)?.sc ?? -9, all = places.map(luck).sort((a, b) => a - b), usual = all[all.length * .6 | 0] ?? -9;
    const shown = (m, r) => { const c = Math.cos(r.th), s = Math.sin(r.th), e = Math.exp(r.P[3]); return m.o.filter((_, i) => i % 2 === 0).map(([x, y]) => ap(iT, ((x * c - y * s) * e + r.x) * LEN, ((x * s + y * c) * e + r.y) * LEN)); };
    return { open: near.length, n: list.length, places: places.map(p => { const chance = Math.max(usual, luck(p)), at = ap(iT, p.x * LEN, p.y * LEN); return { x: at[0], y: at[1], chance, luck: luck(p), c: grade(p.c.map(r => ({ id: list[r.m].id, i: list[r.m].i, sc: r.sc, fit: r.fit, sides: r.sides, X: r.x, Y: r.y, seam: r.seam, tone: r.tone, E: r.E, paint: list[r.m].gain.map(g => g * list[r.m].m.lit / puz.li.at((at[0] + .5) / k - .5, (at[1] + .5) / k - .5)), edge: facing(list[r.m].m, r), th: r.th, pts: shown(list[r.m].m, r), at: ap(iT, r.x * LEN, r.y * LEN) })), chance) }; }) };
  }
  // The piece's sides as they lie on the board: right, bottom, left, top. kind 1 leg, -1 opening; at: where along the board
  function facing(m, r) { const c = Math.cos(r.th), s = Math.sin(r.th), o = []; for (const e of m.sides) { const nx = e.uy * c + e.ux * s, ny = e.uy * s - e.ux * c, k = Math.abs(nx) > Math.abs(ny) ? nx > 0 ? 0 : 2 : ny > 0 ? 1 : 3; o[k] = { kind: e.kind, at: k % 2 ? r.x + e.hx * c - e.hy * s : r.y + e.hx * s + e.hy * c }; } return o; }
  // Can two suggestions lie next to each other? a and b: { X, Y: middle in piece widths, edge }
  function agree(a, b) { const dx = b.X - a.X, dy = b.Y - a.Y, k = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 0 : 2 : dy > 0 ? 1 : 3, along = Math.max(Math.abs(dx), Math.abs(dy)), across = Math.min(Math.abs(dx), Math.abs(dy)); if (along > 1.5 || across > .45) return true; const p = a.edge[k], q = b.edge[(k + 2) % 4]; return !!p && !!q && p.kind === -q.kind && p.kind !== 0 && Math.abs(p.at - q.at) < .09; }
  // sure: 2 good match (only the clear winner), 1 possible, 0 not worth showing. c: candidates for one place, best first
  function grade(c, chance) { c.forEach((r, n) => { r.sure = !n && r.sc >= 3.2 && r.sc > chance + .8 && !(c[1]?.sc > r.sc - .7) ? 2 : (r.sc >= .3 && r.sc > chance - 2) || (r.sc > -4 && r.sc > chance + 2) ? 1 : 0; }); return c; }
  return { KINDS, grade, agree, detect, photo, search, drop(id) { lib.delete(id); if (puz?.id === id) puz = null; }, reset() { lib.clear(); puz = null; } };
}
