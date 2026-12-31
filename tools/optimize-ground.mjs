// Builds public/tex/ground/{l}_c.webp (albedo) and {l}_d.webp (grey sheet: nx | ny | height | ao) from scanned tiles.
// Low frequencies are removed from albedo and height, so the repeat does not show.   node tools/optimize-ground.mjs
import sharp from 'sharp'; import fs from 'node:fs';
const SRC = 'assets-src/polyhaven/tex/', OUT = 'public/tex/ground/', S = 1024;
export const LAYERS = ['sandy_gravel_02', 'red_laterite_soil_stones', 'gravelly_sand', 'rocky_trail_02', 'dry_ground_rocks', 'mud_cracked_dry_03'];
const raw = (f, ch) => { let p = sharp(f).resize(S, S, { kernel: 'lanczos3' }).removeAlpha(); if (ch === 1) p = p.greyscale(); return p.raw().toBuffer({ resolveWithObject: true }).then((r) => ({ d: r.data, c: r.info.channels })); };
// wrap-around low pass: average to a 32 grid, blur, sample bilinear
function lowpass(src, c, k, G = 32) {
  const n = S / G; let g = new Float32Array(G * G);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) g[((y / n) | 0) * G + ((x / n) | 0)] += src[(y * S + x) * c + k] / (n * n);
  for (let p = 0; p < 6; p++) { const o = g.slice(), w = (i) => (i + G) % G; for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) g[y * G + x] = (o[y * G + x] * 4 + o[w(y - 1) * G + x] + o[w(y + 1) * G + x] + o[y * G + w(x - 1)] + o[y * G + w(x + 1)]) / 8; }
  const mean = g.reduce((a, b) => a + b, 0) / g.length;
  return { mean, at(x, y) { const u = x / n - 0.5, v = y / n - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, w = (q) => (q + G) % G; return (g[w(j) * G + w(i)] * (1 - a) + g[w(j) * G + w(i + 1)] * a) * (1 - b) + (g[w(j + 1) * G + w(i)] * (1 - a) + g[w(j + 1) * G + w(i + 1)] * a) * b; } };
}
export async function writeLayer(i, col, nor, hgt, ao, flat = 0.85) {
  const lpc = [0, 1, 2].map((k) => lowpass(col.d, col.c, k)), lph = lowpass(hgt.d, hgt.c, 0), C = Buffer.alloc(S * S * 3), D = Buffer.alloc(S * S * 4), H = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const p = y * S + x; for (let k = 0; k < 3; k++) { const m = lpc[k]; C[p * 3 + k] = Math.min(255, Math.max(0, col.d[p * col.c + k] * (1 - flat + flat * m.mean / Math.max(8, m.at(x, y))))); } H[p] = hgt.d[p * hgt.c] - lph.at(x, y) * flat; }
  const so = Float32Array.from(H).sort(), lo = so[(S * S * 0.005) | 0], hi = so[(S * S * 0.995) | 0];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const p = y * S + x, q = y * S * 4 + x; D[q] = nor.d[p * nor.c]; D[q + S] = nor.d[p * nor.c + 1]; D[q + 2 * S] = Math.min(255, Math.max(0, ((H[p] - lo) / (hi - lo)) * 255)); D[q + 3 * S] = ao.d[p * ao.c]; }
  await sharp(C, { raw: { width: S, height: S, channels: 3 } }).webp({ quality: 86, smartSubsample: true, effort: 5 }).toFile(`${OUT}${i}_c.webp`);
  await sharp(D, { raw: { width: S * 4, height: S, channels: 1 } }).webp({ quality: 84, effort: 5 }).toFile(`${OUT}${i}_d.webp`);
  console.log(i, 'mean sRGB', lpc.map((m) => m.mean.toFixed(0)).join(' '));
}
if (process.argv[1].endsWith('optimize-ground.mjs')) {
  fs.mkdirSync(OUT, { recursive: true });
  for (let i = 0; i < LAYERS.length; i++) { const d = SRC + LAYERS[i] + '/'; const [c, n, h, a] = await Promise.all([raw(d + 'Diffuse.jpg', 3), raw(d + 'nor_gl.jpg', 3), raw(d + 'Displacement.jpg', 1), raw(d + 'arm.jpg', 3)]); await writeLayer(i, c, n, h, a); }
  for (const [i, src] of [[6, 4], [7, 4]]) for (const k of ['c', 'd']) if (!fs.existsSync(`${OUT}${i}_${k}.webp`)) fs.copyFileSync(`${OUT}${src}_${k}.webp`, `${OUT}${i}_${k}.webp`); // baked later by optimize-bake.mjs
}
if (process.argv[1].endsWith('optimize-ground.mjs')) { // grey weathered timber for the props, from the scanned power pole
  const P = 'assets-src/polyhaven/models/modular_electricity_poles/textures/modular_electricity_poles_', cut = { left: 0, top: 400, width: 600, height: 620 };
  for (const [k, q] of [['diff', 'c'], ['nor_gl', 'n']]) await sharp(`${P}${k}_1k.jpg`).extract(cut).resize(512, 512).webp({ quality: 86 }).toFile(`${OUT}wood_${q}.webp`);
}
