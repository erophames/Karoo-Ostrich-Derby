// Block compression for the graphics card (BC1 colour + BC4 alpha = BC3, two BC4 = BC5), with mip levels.
const to5 = (v) => Math.max(0, Math.min(31, Math.round(v * 31 / 255))), to6 = (v) => Math.max(0, Math.min(63, Math.round(v * 63 / 255))), x5 = (v) => (v << 3) | (v >> 2), x6 = (v) => (v << 2) | (v >> 4);
const P = new Float32Array(48), pal = new Float32Array(12);
function indices(c0, c1) { const a = [x5(c0 >> 11), x6((c0 >> 5) & 63), x5(c0 & 31)], b = [x5(c1 >> 11), x6((c1 >> 5) & 63), x5(c1 & 31)]; for (let k = 0; k < 3; k++) { pal[k] = a[k]; pal[3 + k] = b[k]; pal[6 + k] = (2 * a[k] + b[k]) / 3; pal[9 + k] = (a[k] + 2 * b[k]) / 3; }
  let bits = 0, err = 0; for (let i = 15; i >= 0; i--) { let best = 1e9, bi = 0; for (let j = 0; j < 4; j++) { const r = P[i * 3] - pal[j * 3], g = P[i * 3 + 1] - pal[j * 3 + 1], q = P[i * 3 + 2] - pal[j * 3 + 2], e = r * r * 0.9 + g * g * 1.6 + q * q * 0.5; if (e < best) { best = e; bi = j; } } err += best; bits = bits * 4 + bi; } return [bits >>> 0, err]; }
function bc1(out, o) {
  const m = [0, 0, 0]; for (let i = 0; i < 48; i++) m[i % 3] += P[i] / 16; let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0; for (let i = 0; i < 16; i++) { const x = P[i * 3] - m[0], y = P[i * 3 + 1] - m[1], z = P[i * 3 + 2] - m[2]; xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z; }
  let v = [1, 1, 1]; for (let k = 0; k < 6; k++) { const a = xx * v[0] + xy * v[1] + xz * v[2], b = xy * v[0] + yy * v[1] + yz * v[2], c = xz * v[0] + yz * v[1] + zz * v[2], l = Math.hypot(a, b, c) || 1; v = [a / l, b / l, c / l]; }
  let lo = 1e9, hi = -1e9; for (let i = 0; i < 16; i++) { const d = (P[i * 3] - m[0]) * v[0] + (P[i * 3 + 1] - m[1]) * v[1] + (P[i * 3 + 2] - m[2]) * v[2]; lo = Math.min(lo, d); hi = Math.max(hi, d); } const s = (hi - lo) / 32; hi -= s; lo += s;
  let A = m.map((c, k) => c + v[k] * hi), B = m.map((c, k) => c + v[k] * lo), best = null;
  for (let k = 0; k < 3; k++) { let c0 = (to5(A[0]) << 11) | (to6(A[1]) << 5) | to5(A[2]), c1 = (to5(B[0]) << 11) | (to6(B[1]) << 5) | to5(B[2]); if (c0 < c1) { [c0, c1] = [c1, c0]; [A, B] = [B, A]; } const [bits, err] = c0 === c1 ? [0, indices(c0, c1)[1]] : indices(c0, c1); if (!best || err < best[3]) best = [c0, c1, bits, err]; if (c0 === c1) break;
    let aa = 0, bb = 0, ab = 0; const ax = [0, 0, 0], bx = [0, 0, 0]; for (let i = 0; i < 16; i++) { const j = (bits >>> (i * 2)) & 3, w = [1, 0, 2 / 3, 1 / 3][j]; aa += w * w; bb += (1 - w) * (1 - w); ab += w * (1 - w); for (let c = 0; c < 3; c++) { ax[c] += w * P[i * 3 + c]; bx[c] += (1 - w) * P[i * 3 + c]; } } const d = aa * bb - ab * ab; if (Math.abs(d) < 1e-6) break; A = ax.map((x, c) => (x * bb - bx[c] * ab) / d); B = bx.map((x, c) => (x * aa - ax[c] * ab) / d); }
  out.writeUInt16LE(best[0], o); out.writeUInt16LE(best[1], o + 2); out.writeUInt32LE(best[2], o + 4);
}
const Q = new Float32Array(16);
function bc4(out, o) { let lo = 255, hi = 0; for (const v of Q) { lo = Math.min(lo, v); hi = Math.max(hi, v); } lo = Math.round(lo); hi = Math.round(hi); out[o] = hi; out[o + 1] = lo; if (hi === lo) { out.fill(0, o + 2, o + 8); return; } let bits = 0n; for (let i = 15; i >= 0; i--) { const t = Math.round((hi - Q[i]) / (hi - lo) * 7), j = t <= 0 ? 0 : t >= 7 ? 1 : t + 1; bits = (bits << 3n) | BigInt(j); } for (let k = 0; k < 6; k++) out[o + 2 + k] = Number((bits >> BigInt(k * 8)) & 255n); }
export function bc(px, n, channels) { // 4 -> BC3, 2 -> BC5
  const b = n >> 2, out = Buffer.alloc(b * b * 16); for (let y = 0; y < b; y++) for (let x = 0; x < b; x++) { const o = (y * b + x) * 16, at = (i) => ((y * 4 + (i >> 2)) * n + x * 4 + (i & 3)) * channels;
    if (channels === 4) { for (let i = 0; i < 16; i++) { const a = at(i); P[i * 3] = px[a]; P[i * 3 + 1] = px[a + 1]; P[i * 3 + 2] = px[a + 2]; Q[i] = px[a + 3]; } bc4(out, o); bc1(out, o + 8); } else for (let c = 0; c < 2; c++) { for (let i = 0; i < 16; i++) Q[i] = px[at(i) + c]; bc4(out, o + c * 8); } } return out; }
const L = (v) => (v / 255) ** 2.2, S = (v) => 255 * v ** (1 / 2.2);
// levels down to 4 x 4. cards: [x0, y0] in 0..1 of the part whose alpha is a coverage: keep the share of texels above the test value
export function mips(px, n, c, cards) {
  const list = [px]; const cov = (p, m, k) => { let s = 0; for (let y = cards[1] * m; y < m; y++) for (let x = cards[0] * m; x < m; x++) if (p[(y * m + x) * 4 + 3] * k > 102) s++; return s / (m * m); }; const want = cards ? cov(px, n, 1) : 0;
  while (n > 4) { const m = n >> 1, q = new Uint8Array(m * m * c); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) for (let a = 0; a < c; a++) { let s = 0; for (let j = 0; j < 4; j++) { const v = px[((y * 2 + (j >> 1)) * n + x * 2 + (j & 1)) * c + a]; s += c === 4 && a < 3 ? L(v) : v; } q[(y * m + x) * c + a] = Math.round(c === 4 && a < 3 ? S(s / 4) : s / 4); } px = q; n = m;
    if (cards && m >= 32) { let lo = 0.5, hi = 4; for (let k = 0; k < 10; k++) { const t = (lo + hi) / 2; if (cov(q, m, t) < want) lo = t; else hi = t; } const o = new Uint8Array(q); for (let y = cards[1] * m; y < m; y++) for (let x = cards[0] * m; x < m; x++) { const i = (y * m + x) * 4 + 3; o[i] = Math.min(255, q[i] * hi); } list.push(o); } else list.push(q); }
  return list;
}
