// Assembles the atlas from sim.mjs output. node src/fx/bake/pack.mjs <binDir> <public/tex> [previewDir]
import fs from 'node:fs'; import sharp from 'sharp';
const [, , dir, out, prev] = process.argv, C = 256, G = 8, W = C * G, A = Buffer.alloc(W * W * 3), B = Buffer.alloc(W * W * 3), D = Buffer.alloc(W * W * 3), P = Buffer.alloc(W * W * 3);
const m = JSON.parse(fs.readFileSync(`${dir}/s0.json`)), S = m.CELL, CH = m.CH, b8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255))), meta = [];
for (let q = 0; q < 4; q++) { if (!fs.existsSync(`${dir}/s${q}.json`)) continue; meta[q] = JSON.parse(fs.readFileSync(`${dir}/s${q}.json`)).win.map((w) => [+w.c.toFixed(4), +w.y.toFixed(4), +w.s.toFixed(4)]); let mm = 0;
  for (let f = 0; f < 16; f++) { const b = fs.readFileSync(`${dir}/s${q}_f${f}.bin`), p = new Float32Array(b.buffer, b.byteOffset, b.length / 4), n = f + q * 16, ox = (n % G) * C, oy = ((n / G) | 0) * C, k = S / C;
    // bleed the light values outwards so that filtering never mixes in black
    const L = new Float32Array(S * S * 9); L.set(p); for (let pass = 0; pass < 14; pass++) { const src = L.slice(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (x + y * S) * 9; if (src[i + 6] > 1e-3 || src[i] > 0) continue; let c = 0; for (let ch = 0; ch < 9; ch++) if (ch !== 6) L[i + ch] = 0; for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + e; if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const j = (X + Y * S) * 9; if (src[j] > 0) { c++; for (let ch = 0; ch < 9; ch++) if (ch !== 6) L[i + ch] += src[j + ch]; } } if (c) for (let ch = 0; ch < 9; ch++) if (ch !== 6) L[i + ch] /= c; } }
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) { const i = (((x * k) | 0) + ((y * k) | 0) * S) * 9, o = (ox + x + (oy + y) * W) * 3, e = (1 - Math.hypot(x / C * 2 - 1, y / C * 2 - 1) * 0.98) / 0.28, edge = e <= 0 ? 0 : e >= 1 ? 1 : e * e * (3 - 2 * e), a = p[i + 6] * edge;
      A[o] = b8(L[i] || 0.8); A[o + 1] = b8(L[i + 1] || 0.8); A[o + 2] = b8(L[i + 2] || 0.8); B[o] = b8(L[i + 3] || 0.8); B[o + 1] = b8(L[i + 4] || 0.8); B[o + 2] = b8(L[i + 5] || 0.8);
      D[o] = b8(a); D[o + 1] = b8(L[i + 7] * 2 + 0.5); D[o + 2] = b8(L[i + 8] * 2 + 0.5); mm = Math.max(mm, Math.abs(L[i + 7]), Math.abs(L[i + 8]));
      const sun = L[i] * 0.55 + L[i + 2] * 0.5 + L[i + 4] * 0.15, sky = (L[i + 2] * 0.5 + L[i] * 0.12 + L[i + 1] * 0.12 + L[i + 4] * 0.2 + L[i + 3] * 0.06), bg = [0.1, 0.12, 0.15];
      const col = [sun * 0.95 + sky * 0.18, sun * 0.68 + sky * 0.16, sun * 0.42 + sky * 0.15]; for (let c = 0; c < 3; c++) P[o + c] = b8(Math.pow(col[c] * a + bg[c] * (1 - a), 1 / 2.2)); } }
  console.log('seq', q, 'max motion', mm.toFixed(3)); }
const raw = { raw: { width: W, height: W, channels: 3 } }, av = { quality: 82, chromaSubsampling: '4:4:4', effort: 4 };
await sharp(A, raw).avif(av).toFile(`${out}/fx_dust_a.avif`); await sharp(B, raw).avif(av).toFile(`${out}/fx_dust_b.avif`); await sharp(D, raw).avif({ ...av, quality: 90 }).toFile(`${out}/fx_dust_d.avif`);
if (prev) await sharp(P, raw).png().toFile(`${prev}/atlas.png`);
for (const f of ['a.avif', 'b.avif', 'd.avif']) console.log(f, fs.statSync(`${out}/fx_dust_${f}`).size);
