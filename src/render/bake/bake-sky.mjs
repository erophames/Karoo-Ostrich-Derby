// Bakes the runtime sky from Poly Haven "aarfontein_dirt_road" (gradient, sun) and "aarfontein_sunrise" (cirrus).  node src/render/bake/bake-sky.mjs
// Output: public/hdri/sky.bin  RGBA16F, W x H, u = world azimuth atan2(x,z)/2pi+0.5, v = sqrt(elevation/90), sun disc, lens star and ground removed.
//         public/hdri/clouds.webp  cirrus as brightness ratio to the clear sky (128 = none), same u, v = elevation/60 linear.
//         public/hdri/sky.json  sun direction, sun colour (from the disc pixels)
import fs from 'node:fs'; import sharp from 'sharp';
const SRC = 'assets-src/polyhaven/hdri/', SUN_AZ = -66, SUN_EL = 15, W = 512, H = 160, D = Math.PI / 180;
function loadHDR(p) {
  const b = fs.readFileSync(p); let i = b.indexOf('\n\n') + 2, j = b.indexOf('\n', i); const d = b.toString('latin1', i, j).split(' '), h = +d[1], w = +d[3]; let q = j + 1; const out = new Float32Array(w * h * 3), row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) { q += 4; for (let c = 0; c < 4; c++) for (let x = 0; x < w;) { let n = b[q++]; if (n > 128) { n -= 128; row.fill(b[q++], c * w + x, c * w + x + n); } else { for (let k = 0; k < n; k++) row[c * w + x + k] = b[q + k]; q += n; } x += n; }
    for (let x = 0; x < w; x++) { const e = row[3 * w + x], f = e ? 2 ** (e - 136) : 0; for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = row[c * w + x] * f; } }
  return { w, h, d: out };
}
const I = loadHDR(SRC + 'aarfontein_dirt_road_2k.hdr'), lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// --- the sun: brightest pixel and irradiance inside 2 degrees
let best = 0, bi = 0; for (let i = 0; i < I.w * I.h; i++) { const l = lum(I.d[i * 3], I.d[i * 3 + 1], I.d[i * 3 + 2]); if (l > best) { best = l; bi = i; } }
const sx = bi % I.w, sy = (bi / I.w) | 0, el0 = 90 - (sy + 0.5) / I.h * 180, dir = (x, y) => { const e = (90 - (y + 0.5) / I.h * 180) * D, a = (x + 0.5) / I.w * 2 * Math.PI; return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]; };
const s0 = dir(sx, sy), ang = (d) => Math.acos(Math.min(1, d[0] * s0[0] + d[1] * s0[1] + d[2] * s0[2])) / D, E = [0, 0, 0];
for (let y = sy - 20; y < sy + 20; y++) for (let x = sx - 20; x < sx + 20; x++) { const d = dir(x, y); if (ang(d) < 2) for (let c = 0; c < 3; c++) E[c] += I.d[(y * I.w + x) * 3 + c] * Math.hypot(d[0], d[2]) * (Math.PI / I.h) * (2 * Math.PI / I.w); }
// --- horizon line per column (first strong drop of blue when going down)
const lumAt = (x, y, c) => I.d[(y * I.w + ((x % I.w) + I.w) % I.w) * 3 + c], hz = new Float64Array(I.w);
for (let x = 0; x < I.w; x++) { let y = Math.round((90 - 14) / 180 * I.h); for (; y < I.h / 2 + 20; y++) { const a = (lumAt(x, y - 2, 2) + lumAt(x, y - 4, 2)) / 2; if (lumAt(x, y + 1, 2) < a * 0.72 && y > sy + 8) break; } hz[x] = 90 - y / I.h * 180; }
const smax = new Float64Array(I.w); for (let x = 0; x < I.w; x++) { let m = -9; for (let k = -14; k <= 14; k++) m = Math.max(m, hz[(x + k + I.w) % I.w]); smax[x] = m; }
console.log('sun el', el0, 'E', E, 'horizon', Math.min(...hz).toFixed(1), Math.max(...hz).toFixed(1));
// world elevation -> photo elevation: the sun moves from 9.4 to SUN_EL, everything else is stretched gently
const P = [[0, 1.9], [SUN_EL, el0], [40, 35], [90, 90]], map = (e) => { for (let i = 0; i < 3; i++) if (e <= P[i + 1][0]) { const [a, b] = [P[i], P[i + 1]], t = (e - a[0]) / (b[0] - a[0]), m = (k) => k === 0 ? 0.5 : k === 3 ? 1.1 : ((P[k + 1][1] - P[k - 1][1]) / (P[k + 1][0] - P[k - 1][0])), h = b[0] - a[0], t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * m(i) + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * h * m(i + 1); } return 90; };
const samp = (u, el, c) => { const x = u * I.w - 0.5, y = (90 - el) / 180 * I.h - 0.5, x0 = Math.floor(x), y0 = Math.max(0, Math.min(I.h - 2, Math.floor(y))), fx = x - x0, fy = Math.max(0, y - y0); return (lumAt(x0, y0, c) * (1 - fx) + lumAt(x0 + 1, y0, c) * fx) * (1 - fy) + (lumAt(x0, y0 + 1, c) * (1 - fx) + lumAt(x0 + 1, y0 + 1, c) * fx) * fy; };
let S = new Float64Array(W * H * 3); const uSun = (sx + 0.5) / I.w, wSun = SUN_AZ / 360 + 0.5, elOf = (y) => ((y + 0.5) / H) ** 2 * 90;
// photo azimuth increases to the RIGHT, world azimuth atan2(x,z) increases to the LEFT when you look at it from inside: mirror it
const photoU = (x) => { let u = uSun - ((x + 0.5) / W - wSun); return u - Math.floor(u); };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = photoU(x), e = Math.max(map(elOf(y)), smax[Math.floor(u * I.w) % I.w] + 1.1); for (let c = 0; c < 3; c++) S[(y * W + x) * 3 + c] = samp(u, e, c); }
// Lens star, hot disc and ghosts: divide by a clean aureole model, clamp and blur what is left, multiply back. Everything stays smooth.
const wd = (x, y) => { const a = ((x + 0.5) / W - 0.5) * 360 * D, e = elOf(y) * D; return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; }, sd = [Math.sin(SUN_AZ * D) * Math.cos(SUN_EL * D), Math.sin(SUN_EL * D), Math.cos(SUN_AZ * D) * Math.cos(SUN_EL * D)];
const A = new Float64Array(W * H), G = new Float64Array(W * H * 3); let Q = new Float64Array(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, d = wd(x, y), a = A[i] = Math.acos(Math.min(1, d[0] * sd[0] + d[1] * sd[1] + d[2] * sd[2])) / D, m = 9 / (1 + (a / 1.4) ** 1.75), broad = 0.6 / (1 + (a / 13) ** 2.6);
  for (let c = 0; c < 3; c++) { G[i * 3 + c] = m * [1, 0.86, 0.56][c] + broad * [1, 0.95, 0.8][c] + [0.14, 0.28, 0.52][c]; const q = S[i * 3 + c] / G[i * 3 + c], k = Math.min(1, Math.max(0, (26 - a) / 10)); Q[i * 3 + c] = q * (1 - k) + Math.min(1.25, Math.max(0.75, q)) * k; } }
// smooth: the gradient must not carry noise, horizon stitching or the small cloud
function blur(R, rx, ry) { const T = new Float64Array(R.length), O = new Float64Array(R.length), g = (r) => { const k = []; let s = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-4.5 * i * i / (r * r || 1)); k.push(v); s += v; } return k.map((v) => v / s); }, kx = g(rx), ky = g(ry);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let i = -rx; i <= rx; i++) s += R[(y * W + (x + i + W) % W) * 3 + c] * kx[i + rx]; T[(y * W + x) * 3 + c] = s; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let i = -ry; i <= ry; i++) s += T[(Math.min(H - 1, Math.max(0, y + i)) * W + x) * 3 + c] * ky[i + ry]; O[(y * W + x) * 3 + c] = s; } return O; }
const sst = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
Q = blur(blur(Q, 24, 6), 24, 6); for (let i = 0; i < W * H * 3; i++) { const a = A[(i / 3) | 0]; S[i] = Q[i] * G[i] * (1 + [0.17, 0.01, -0.28][i % 3] * Math.exp(-((a / 15) ** 2))) * (1 - 0.22 * sst(2, 18, a) * (1 - sst(24, 90, a))); } /* the ring around the aureole is held back, so the film curve keeps a gradient and a defined sun instead of one white area */ // the air near the sun is a little warmer than the camera's white balance left it
const half = (v) => { const f = new Float32Array([v]), x = new Uint32Array(f.buffer)[0], e = ((x >> 23) & 255) - 112; if (e <= 0) return 0; if (e >= 31) return 0x7bff; return (e << 10) | ((x >> 13) & 1023); };
const out = new Uint16Array(W * H * 4); for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) out[i * 4 + c] = half(S[i * 3 + c]); out[i * 4 + 3] = 0x3c00; }
fs.writeFileSync('public/hdri/sky.bin', Buffer.from(out.buffer));
for (const e of [1, 5, 15, 30, 60]) { const y = Math.round(Math.sqrt(e / 90) * H); console.log('el', e, [SUN_AZ, SUN_AZ + 90, SUN_AZ + 180, SUN_AZ + 270].map((a) => { const x = Math.floor(((a / 360 + 0.5 + 1) % 1) * W); return [0, 1, 2].map((c) => S[(y * W + x) * 3 + c].toFixed(2)).join('/'); }).join('  ')); }
fs.writeFileSync('public/hdri/sky.json', JSON.stringify({ w: W, h: H, sunAz: SUN_AZ, sunEl: SUN_EL, sunDir: sd, sunColor: E, source: 'polyhaven.com aarfontein_dirt_road + aarfontein_sunrise (CC0)' }, null, 1));
// --- cirrus from the sunrise photo
{ const cw = 4096, ch = 1024, top = 4096 / 3 | 0, y0 = 2048 - top; // photo elevation 0..60
  const base = await sharp(SRC + 'aarfontein_sunrise_sky.jpg').extract({ left: 0, top: y0, width: 8192, height: top }).greyscale().resize(cw, ch, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer(); const R = () => sharp(base, { raw: { width: cw, height: ch, channels: 1 } });
  const b = await R().blur(70).greyscale().raw().toBuffer(), med = await R().blur(1.1).greyscale().raw().toBuffer(), o = Buffer.alloc(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = y * cw + x, el = (1 - y / ch) * 60; let r = med[i] / Math.max(8, b[i]) - 1; const s = Math.hypot((x / cw - 0.6) * 360, el * 1.0), m = Math.min(1, Math.max(0, (el - 11) / 5)) * Math.min(1, Math.max(0, (s - 12) / 8)) * Math.min(1, Math.max(0, (58 - el) / 8)); const t = Math.max(0, Math.abs(r) - 0.006); r = r > 0 && !(Math.hypot(x - 808, y - 544) < 14) ? t * m : 0; o[i] = Math.max(0, Math.min(255, Math.round(128 + r * 420))); }
  await sharp(o, { raw: { width: cw, height: ch, channels: 1 } }).webp({ quality: 88 }).toFile('public/hdri/clouds.webp'); await sharp(o, { raw: { width: cw, height: ch, channels: 1 } }).resize(2048).png().toFile('shots/light/clouds.png'); }
// preview
{ const pv = Buffer.alloc(W * 256 * 3); for (let y = 0; y < 256; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { const e = (1 - y / 256) * 60, yy = Math.min(H - 1, Math.floor(Math.sqrt(e / 90) * H)), v = S[(yy * W + x) * 3 + c]; pv[(y * W + x) * 3 + c] = 255 * Math.min(1, (1 - Math.exp(-v * 1.2)) ** (1 / 2.2)); } await sharp(pv, { raw: { width: W, height: 256, channels: 3 } }).resize(1536).png().toFile('shots/light/sky.png'); }
