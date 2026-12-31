// Offline: node src/world/capetown/sea-bake.mjs -> public/tex/capetown/sea_foam.webp (tile = 8 m)
// R = foam lace, histogram-equalised: "R > 1 - c" covers exactly the share c. Holes open first, threads along the cell walls last.
// G = bubbles (fine brightness), B = clumps of broken water (height).
import sharp from 'sharp'; import fs from 'node:fs';
const N = 1024, hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const wrap = (a, n) => ((a % n) + n) % n, sm = (t) => t * t * (3 - 2 * t);
const vn = (x, y, n, s) => { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), a = sm(X - i), b = sm(Y - j), h = (p, q) => hash(wrap(p, n), wrap(q, n), s); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b - 0.5; };
const fbm = (x, y, n, o, s) => { let v = 0, a = 1, t = 0; for (let i = 0; i < o; i++) { v += a * vn(x, y, n << i, s + i); t += a; a *= 0.55; } return v / t; };
const wor = (x, y, n, s) => { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const p = wrap(i + u, n), q = wrap(j + v, n), dx = i + u + hash(p, q, s) - X, dy = j + v + hash(p, q, s + 9) - Y, d = Math.hypot(dx, dy); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return [a, b]; };
const L = new Float32Array(N * N), G = new Float32Array(N * N), B = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i / N, y = j / N, k = j * N + i, fx = fbm(x, y, 40, 2, 71), fy = fbm(x, y, 40, 2, 81), wx = x + fbm(x, y, 7, 4, 1) * 0.06 + fx * 0.010, wy = y + fbm(x, y, 7, 4, 21) * 0.06 + fy * 0.010;
  const a = wor(wx, wy, 9, 3), b = wor(wx, wy, 26, 5), c = wor(x + fx * 0.02, y + fy * 0.02, 74, 7), big = fbm(x, y, 4, 4, 41);
  L[k] = Math.exp(-(a[1] - a[0]) * 5.5) + 0.62 * Math.exp(-(b[1] - b[0]) * 4.2) + 0.26 * Math.exp(-(c[1] - c[0]) * 3.2) + big * 1.5;
  G[k] = 0.55 + 0.5 * (c[1] - c[0]) - 0.35 * c[0] + fbm(x, y, 128, 3, 51) * 0.7;
  B[k] = 0.5 + fbm(wx, wy, 9, 5, 61) * 0.9 + (0.5 - wor(wx, wy, 22, 11)[0]) * 0.55 + (0.5 - wor(wx, wy, 55, 12)[0]) * 0.22; }
const o = Array.from({ length: N * N }, (_, i) => i).sort((p, q) => L[p] - L[q]), E = new Float32Array(N * N); o.forEach((p, i) => { E[p] = i / (N * N); });
const D = Buffer.alloc(N * N * 3), q = (v) => Math.max(0, Math.min(255, v * 255)); for (let k = 0; k < N * N; k++) { D[k * 3] = q(E[k]); D[k * 3 + 1] = q(G[k]); D[k * 3 + 2] = q(B[k]); }
fs.mkdirSync('public/tex/capetown', { recursive: true }); await sharp(D, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 88, effort: 5, smartSubsample: true }).toFile('public/tex/capetown/sea_foam.webp');
const v = Buffer.alloc(N * N); for (let k = 0; k < N * N; k++) { const c = 0.12 + 0.76 * (k % N) / N; v[k] = E[k] > 1 - c ? 230 : 40; } await sharp(v, { raw: { width: N, height: N, channels: 1 } }).png().toFile('shots/capetown/sea/foam.png');
console.log(fs.statSync('public/tex/capetown/sea_foam.webp').size);
