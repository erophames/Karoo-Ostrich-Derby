// The "tablecloth": the thin cloud that lies on Table Mountain. Marched once through 3D noise, seen from the north.   node src/render/bake/bake-tablecloth.mjs
// Output: public/hdri/capetown/tablecloth.webp, 1024 x 160 texels for 3400 x 440 m.  R = sun that reaches the cloud, G = open sky it sees, A = cover.
import fs from 'node:fs'; import sharp from 'sharp';
const W = 1024, H = 160, SX = 3400, SY = 440, SUN = JSON.parse(fs.readFileSync('public/hdri/capetown/sky.json')).sunDir, PERM = new Uint8Array(512); { let r = 7; for (let i = 0; i < 256; i++) PERM[i] = i; for (let i = 255; i > 0; i--) { r = (r * 1103515245 + 12345) & 0x7fffffff; const j = r % (i + 1), t = PERM[i]; PERM[i] = PERM[j]; PERM[j] = t; } for (let i = 0; i < 256; i++) PERM[i + 256] = PERM[i]; }
const g = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); }, f = (t) => t * t * t * (t * (t * 6 - 15) + 10), mix = (a, b, t) => a + (b - a) * t;
const noise = (x, y, z) => { const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z), X = a & 255, Y = b & 255, Z = c & 255; x -= a; y -= b; z -= c; const u = f(x), v = f(y), w = f(z), A = PERM[X] + Y, B = PERM[X + 1] + Y, AA = PERM[A & 511] + Z, AB = PERM[(A + 1) & 511] + Z, BA = PERM[B & 511] + Z, BB = PERM[(B + 1) & 511] + Z;
  return mix(mix(mix(g(PERM[AA & 511], x, y, z), g(PERM[BA & 511], x - 1, y, z), u), mix(g(PERM[AB & 511], x, y - 1, z), g(PERM[BB & 511], x - 1, y - 1, z), u), v), mix(mix(g(PERM[(AA + 1) & 511], x, y, z - 1), g(PERM[(BA + 1) & 511], x - 1, y, z - 1), u), mix(g(PERM[(AB + 1) & 511], x, y - 1, z - 1), g(PERM[(BB + 1) & 511], x - 1, y - 1, z - 1), u), v), w); };
const sst = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
// density at x (0..SX), y (0..SY above the lower edge of the card), z (0..500 deep). The top rises and falls in long waves, the wind draws it out along x.
const dens = (x, y, z, fine) => {
  const ends = sst(0, 620, x) * (1 - sst(SX - 900, SX - 60, x)); if (ends <= 0) return 0; const top = (105 + 75 * noise(x / 760 + 3.1, 0.5, z / 520) + 38 * noise(x / 260, 4.5, z / 230)) * (0.35 + 0.65 * ends) * Math.sqrt(sst(-30, 230, z + 60 * noise(x / 210, 7.5, 2.5))); if (z < -60) return 0; if (y > top + 90) return 0;
  let n = 0.55 * noise(x / 170, y / 74, z / 120) + 0.3 * noise(x / 74 + 9, y / 38, z / 58); if (fine) n += 0.17 * noise(x / 31, y / 19 + 5, z / 27) + 0.1 * noise(x / 13, y / 9, z / 12); // billows, flatter than wide
  return Math.max(0, Math.min(1, (top - y) / 62 + n * 1.9 - 0.25)) * sst(0, 0.2, ends);
};
const out = Buffer.alloc(W * H * 4), EXT = 0.028, DZ = 11, t0 = Date.now();
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = (i + 0.5) / W * SX, y = (1 - (j + 0.5) / H) * SY; let T = 1, R = 0, G = 0;
  for (let k = 0; k < 44 && T > 0.02; k++) { const z = (k + ((i * 7 + j * 13) % 11) / 11) * DZ, d = dens(x, y, z, true); if (d <= 0.004) continue; let od = 0, up = 0; for (const [s, w] of [[9, 14], [27, 24], [58, 40], [110, 65], [190, 100]]) od += dens(x - SUN[0] * s, y + SUN[1] * s, z + SUN[2] * s, s < 40) * w; for (const s of [25, 70]) up += dens(x, y + s, z, false) * 45; /* card x runs from east to west, see lighting.js */
    const a = 1 - Math.exp(-d * EXT * DZ), l = 0.6 * Math.exp(-od * EXT * 0.8) + 0.4 * Math.exp(-od * EXT * 0.14); R += T * a * l; G += T * a * (0.45 + 0.55 * Math.exp(-up * EXT * 0.5)); T *= 1 - a; }
  const A = 1 - T, q = (j * W + i) * 4; out[q] = Math.min(255, A > 1e-3 ? R / A * 255 : 0); out[q + 1] = Math.min(255, A > 1e-3 ? G / A * 255 : 0); out[q + 3] = A * 255;
}
// colour runs on under the clear parts, so that filtering finds no dark rim
for (let p = 0; p < 24; p++) { const c = Buffer.from(out); for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = (j * W + i) * 4; if (c[q + 3] > 4 || c[q + 1]) continue; let r = 0, s = 0, n = 0; for (const o of [-4, 4, -W * 4, W * 4]) if (c[q + o + 1]) { r += c[q + o]; s += c[q + o + 1]; n++; } if (n) { out[q] = r / n; out[q + 1] = s / n; } } }
await sharp(out, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90, alphaQuality: 92, exact: true }).toFile('public/hdri/capetown/tablecloth.webp');
const pv = Buffer.alloc(W * H * 3); for (let i = 0; i < W * H; i++) { const a = out[i * 4 + 3] / 255, r = out[i * 4] / 255, s = out[i * 4 + 1] / 255; [[1, 0.72], [0.9, 0.78], [0.72, 0.9]].forEach(([u, v], c) => { pv[i * 3 + c] = 255 * Math.min(1, (r * u * 0.75 + s * v * 0.25) * a + [0.42, 0.62, 0.85][c] * (1 - a)); }); } await sharp(pv, { raw: { width: W, height: H, channels: 3 } }).resize(1536).png().toFile('shots/capetown/light/cloth.png'); console.log(((Date.now() - t0) / 1000) | 0, 's');
