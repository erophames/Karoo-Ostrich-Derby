// Sky for the Cape Town track, made from the finished Karoo sky (public/hdri/sky.bin): turned to a north-west sun, then sea air added.   node src/render/bake/bake-sky-capetown.mjs
// Output: public/hdri/capetown/sky.bin (RGBA16F, same layout), sky.json. The Karoo files are only read.
import fs from 'node:fs'; import sharp from 'sharp';
const J = JSON.parse(fs.readFileSync('public/hdri/sky.json')), W = J.w, H = J.h, D = Math.PI / 180, IN = new Uint16Array(new Uint8Array(fs.readFileSync('public/hdri/sky.bin')).buffer);
const COL = -91, AZ = J.sunAz + COL * 360 / W, EL = J.sunEl; // whole columns: no resampling. -130 = compass 310: where the sun stands at 15 degrees on a winter afternoon in Cape Town, and straight down Riebeek and Strand Street
const un = (h) => { const e = (h >> 10) & 31, m = h & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : m * 2 ** -24; }, half = (v) => { const f = new Float32Array([v]), x = new Uint32Array(f.buffer)[0], e = ((x >> 23) & 255) - 112; return e <= 0 ? 0 : e >= 31 ? 0x7bff : (e << 10) | ((x >> 13) & 1023); };
const sd = [Math.sin(AZ * D) * Math.cos(EL * D), Math.sin(EL * D), Math.cos(AZ * D) * Math.cos(EL * D)], S = new Float32Array(W * H * 3), sst = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const el = ((y + 0.5) / H) ** 2 * 90, az = ((x + 0.5) / W - 0.5) * 360 * D, d = [Math.sin(az) * Math.cos(el * D), Math.sin(el * D), Math.cos(az) * Math.cos(el * D)], a = Math.acos(Math.min(1, d[0] * sd[0] + d[1] * sd[1] + d[2] * sd[2])) / D, k = (y * W + ((x - COL) % W + W) % W) * 4;
  let c = [un(IN[k]), un(IN[k + 1]), un(IN[k + 2])], l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; const near = Math.exp(-((a / 28) ** 2));
  const up = sst(6, 40, el) * (1 - near); c = c.map((v, i) => (l + (v - l) * (1 + 0.10 * up)) * [1 - 0.03 * up, 1 + 0.02 * up, 1][i]); // cleaner blue above
  // salt and water in the lowest kilometre: pale and a little warm at the horizon, thinning out with height
  const gold = Math.exp(-((a / 38) ** 2)), w = 0.9 * Math.exp(-((el / 8.5) ** 1.15)) * (1 - 0.35 * near), tint = [1.075 + 0.05 * gold, 0.995 - 0.01 * gold, 0.87 - 0.13 * gold], L = l * (1.06 + 0.55 * sst(45, 130, a)); c = c.map((v, i) => v * (1 - w) + L * tint[i] * w); { const q = gold * (1 - sst(12, 40, el)); c = c.map((v, i) => v * (1 + [0.05, 0, -0.10][i] * q)); }
  for (let i = 0; i < 3; i++) S[(y * W + x) * 3 + i] = c[i];
}
const out = new Uint16Array(W * H * 4); for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) out[i * 4 + c] = half(S[i * 3 + c]); out[i * 4 + 3] = 0x3c00; }
fs.mkdirSync('public/hdri/capetown', { recursive: true }); fs.writeFileSync('public/hdri/capetown/sky.bin', Buffer.from(out.buffer));
fs.writeFileSync('public/hdri/capetown/sky.json', JSON.stringify({ w: W, h: H, sunAz: AZ, sunEl: EL, sunDir: sd, sunColor: J.sunColor, source: J.source }, null, 1));
for (const e of [1, 3, 5, 10, 15, 30, 60]) { const y = Math.round(Math.sqrt(e / 90) * H); console.log('el', e, [0, 45, 90, 180, 270].map((q) => { const x = Math.floor((((AZ + q) / 360 + 0.5 + 1) % 1) * W); return [0, 1, 2].map((c) => S[(y * W + x) * 3 + c].toFixed(2)).join('/'); }).join('  ')); }
console.log('sun', sd.map((v) => v.toFixed(3)));
