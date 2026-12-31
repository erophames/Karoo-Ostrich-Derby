// Offline 3D dust simulation (characteristic maps through a turbulent flow: the grid never blurs the material), then 6-way light baking.
// node src/fx/bake/sim.mjs <seq 0..3> <outDir> [N=112] [CELL=256]
// Output per sequence: 16 frames as raw float cells; pack.mjs assembles the atlas. Browser never loads this file.
import fs from 'node:fs';
const seq = +process.argv[2], out = process.argv[3], N = +(process.argv[4] || 112), CELL = +(process.argv[5] || 256), FR = 16;
const N2 = N * N, N3 = N2 * N, F = () => new Float32Array(N3), I = (x, y, z) => x + y * N + z * N2;
let seed = 7 + seq * 101; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// gradient-free 3D value noise
const PM = new Uint16Array(4096 * 2); { const p = [...Array(4096).keys()]; for (let i = 4095; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 8192; i++) PM[i] = p[i & 4095]; }
const VAL = Float32Array.from({ length: 4096 }, () => rnd() * 2 - 1), hsh = (x, y, z) => VAL[PM[PM[PM[x & 4095] + (y & 4095) & 4095] + (z & 4095) & 4095]];
function n3(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let u = x - X, v = y - Y, w = z - Z; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w);
  const a = hsh(X, Y, Z), b = hsh(X + 1, Y, Z), c = hsh(X, Y + 1, Z), d = hsh(X + 1, Y + 1, Z), e = hsh(X, Y, Z + 1), f = hsh(X + 1, Y, Z + 1), g = hsh(X, Y + 1, Z + 1), h = hsh(X + 1, Y + 1, Z + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u, k = p + (q - p) * v, l = r + (s - r) * v; return k + (l - k) * w; }
const fbm = (x, y, z, o) => { let a = 0.5, s = 0; for (let i = 0; i < o; i++) { s += a * n3(x, y, z); x = x * 2.03 + 11.3; y = y * 2.03 + 5.7; z = z * 2.03 + 3.1; a *= 0.55; } return s; };

let u = F(), v = F(), w = F(), d = F(), lose = F();
let gx = F(), gy = F(), gz = F(); for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = I(x, y, z); gx[i] = x; gy[i] = y; gz[i] = z; }
const smp = (f, x, y, z) => { x = x < 0 ? 0 : x > N - 1.01 ? N - 1.01 : x; y = y < 0 ? 0 : y > N - 1.01 ? N - 1.01 : y; z = z < 0 ? 0 : z > N - 1.01 ? N - 1.01 : z;
  const X = x | 0, Y = y | 0, Z = z | 0, a = x - X, b = y - Y, c = z - Z, i = X + Y * N + Z * N2, a1 = 1 - a, b1 = 1 - b;
  return (1 - c) * (b1 * (a1 * f[i] + a * f[i + 1]) + b * (a1 * f[i + N] + a * f[i + N + 1])) + c * (b1 * (a1 * f[i + N2] + a * f[i + N2 + 1]) + b * (a1 * f[i + N2 + N] + a * f[i + N2 + N + 1])); };
// Units: domain = 1. A sheet covers t = 0..1.
const S = [
  { c: [0.5, 0.42, 0.5], grow: [1.35, 1.35, 1.35], tau: 0.32, rise: 0.12, turb: 0.030, blobs: 48, spread: 0.10, flat: 0.8, size: [0.014, 0.045], roll: 0.9, soft: 0.7 },   // burst off a foot
  { c: [0.5, 0.42, 0.5], grow: [1.7, 0.9, 1.7], tau: 0.36, rise: 0.06, turb: 0.034, blobs: 90, spread: 0.105, flat: 0.42, size: [0.018, 0.045], roll: 1.3, soft: 0.8 },   // low rolling billow
  { c: [0.32, 0.42, 0.5], grow: [1.9, 1.1, 1.1], tau: 0.34, rise: 0.02, turb: 0.026, blobs: 120, spread: 0.07, flat: 0.5, size: [0.010, 0.03], roll: 0.2, soft: 0.6, jet: 1 }, // jet towards +x
  { c: [0.5, 0.5, 0.5], grow: [0.35, 0.25, 0.35], tau: 0.9, rise: 0.01, turb: 0.042, blobs: 110, spread: 0.18, flat: 0.62, size: [0.025, 0.075], roll: 0, soft: 1.0 },    // old torn drift
][seq];
const B = [], gs = () => (rnd() + rnd() + rnd() + rnd() - 2) * 0.86; for (let b = 0; b < S.blobs; b++) { const r = Math.pow(rnd(), 0.8), jx = S.jet ? rnd() : 0;
  B.push([S.c[0] + gs() * S.spread * (S.jet ? 0.5 : 1) + jx * 0.2, S.c[1] + gs() * S.spread * S.flat * (S.jet ? 0.5 + jx : 1), S.c[2] + gs() * S.spread, S.size[0] + (S.size[1] - S.size[0]) * r * (S.jet ? 1.15 - jx * 0.6 : 1), 0.35 + 0.9 * rnd()]); }
function material(x, y, z, soft) { // density of the dust that started at this point
  const s = seq === 3 ? 11 : 20, wx = 0.03 * n3(x * 14, y * 14, z * 14), wy = 0.03 * n3(x * 14 + 50, y * 14, z * 14), wz = 0.03 * n3(x * 14, y * 14 + 50, z * 14); let q = 0;
  for (const b of B) { const X = x + wx - b[0], Y = y + wy - b[1], Z = z + wz - b[2], k = (X * X + Y * Y * 1.4 + Z * Z) / (b[3] * b[3]); if (k < 9) q += b[4] * Math.exp(-k * 0.75); }
  if (q < 0.003) return 0; const e = fbm(x * s + 3, y * s + 9, z * s, 5), lo = 0.10 + 0.05 * (1 - soft), n = q * Math.exp(3.4 * e) - lo - 0.7 * Math.max(0, -e) * Math.min(1, q * 2.5); return n > 0 ? n * n / (n + 0.12 + 0.35 * soft) : 0;
}
function flow(t) { // velocity in cells per unit time
  const k = Math.exp(-t / S.tau) / S.tau, amp = S.turb * (0.35 + 1.5 * Math.exp(-t * 2.2)), P = [F(), F(), F()], fr = seq === 3 ? [4, 9, 20] : [6, 13, 27], am = [0.8, 0.75, 0.5];
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) for (let c = 0; c < 3; c++) { let q = 0; for (let o = 0; o < 3; o++) { const f = fr[o] / N, ev = t * (1.1 + o * 1.3); q += am[o] / fr[o] * n3(x * f + c * 37.7 + ev, y * f + o * 13.1 - ev * 0.6, z * f + c * 11.3); } P[c][i] = q; }
  const A = amp * N * N * 5.0; lose.fill(0);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = I(x, y, z), xp = x < N - 1 ? 1 : 0, xm = x ? 1 : 0, yp = y < N - 1 ? N : 0, ym = y ? N : 0, zp = z < N - 1 ? N2 : 0, zm = z ? N2 : 0;
    const X = x / N - S.c[0], Y = y / N - S.c[1], Z = z / N - S.c[2], g = k * 0.52, r = Math.hypot(X, Z) + 1e-4, sp = 0.16 + 0.22 * (1 - Math.exp(-t / S.tau)), rr = r / sp;
    // ring vortex: out at the bottom, up at the rim, back in at the top
    const ro = S.roll * k * 0.10 * Math.exp(-((rr - 0.8) ** 2) * 1.6 - (Y / sp) ** 2 * 1.4), ur = -ro * (Y / sp) * 1.6, vy = ro * (rr - 0.62) * 1.3, lat = 1 / (1 + 6 * (X * X + Y * Y + Z * Z));
    u[i] = 0.5 * A * (P[2][i + yp] - P[2][i - ym] - P[1][i + zp] + P[1][i - zm]) + N * (X * S.grow[0] * g * lat + ur * X / r + (S.jet ? k * 0.14 * Math.exp(-(Y * Y + Z * Z) * 30) : 0));
    v[i] = 0.5 * A * (P[0][i + zp] - P[0][i - zm] - P[2][i + xp] + P[2][i - xm]) + N * (Y * S.grow[1] * g * lat + vy + S.rise * k * 0.35 + (S.jet ? k * 0.12 * Math.max(0, X) : 0));
    w[i] = 0.5 * A * (P[1][i + xp] - P[1][i - xm] - P[0][i + yp] + P[0][i - ym]) + N * (Z * S.grow[2] * g * lat + ur * Z / r); lose[i] = (S.grow[0] + S.grow[1] + S.grow[2]) * g * lat * 0.62; }
}
// ---- render
const M = CELL, img = { R: 0, L: 1, T: 2, B: 3, F: 4, K: 5, A: 6, U: 7, V: 8 }, CH = 9;
let zoomPrev = null; const SS = N, frames = [];
function renderFrame(f, dtF) {
  // extents, density weighted
  let m = 0, mx = 0, my = 0; for (let i = 0; i < N3; i++) if (d[i] > 0.004) { const x = i % N, y = ((i / N) | 0) % N, q = d[i]; m += q; mx += q * x; my += q * y; }
  mx /= m; my /= m; let sx = 0, sy = 0; for (let i = 0; i < N3; i++) if (d[i] > 0.004) { const x = i % N, y = ((i / N) | 0) % N; sx += d[i] * (x - mx) ** 2; sy += d[i] * (y - my) ** 2; }
  frames.push({ f, m, mx, my, sx: Math.sqrt(sx / m), sy: Math.sqrt(sy / m), d: Float32Array.from(d), u: Float32Array.from(u), v: Float32Array.from(v), gx: Float32Array.from(gx), gy: Float32Array.from(gy), gz: Float32Array.from(gz), dtF });
}
// ---- run
function blur(a, sig) { const R = Math.ceil(sig * 2.2), k = []; let q = 0; for (let i = -R; i <= R; i++) { k.push(Math.exp(-i * i / (2 * sig * sig))); q += k.at(-1); } const l = new Float32Array(N); // eddy diffusion
  for (const [st, s1, s2] of [[1, N, N2], [N, 1, N2], [N2, 1, N]]) for (let p1 = 0; p1 < N; p1++) for (let p2 = 0; p2 < N; p2++) { const o = p1 * s1 + p2 * s2; for (let i = 0; i < N; i++) l[i] = a[o + i * st]; for (let i = 0; i < N; i++) { let v = 0; for (let j = -R; j <= R; j++) { const n = i + j; if (n >= 0 && n < N) v += l[n] * k[j + R]; } a[o + i * st] = v / q; } } }
const sub = 3, t0 = Date.now(); let th = F();
for (let f = 0; f < FR; f++) {
  const T0 = f / FR; for (let k = 0; k < (f ? sub : 2); k++) { const dt = 1 / FR / sub; flow(T0 + k * dt); const nx = F(), ny = F(), nz = F(), nt = F();
    for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) { const hx = x - 0.5 * dt * u[i], hy = y - 0.5 * dt * v[i], hz = z - 0.5 * dt * w[i], X = x - dt * smp(u, hx, hy, hz), Y = y - dt * smp(v, hx, hy, hz), Z = z - dt * smp(w, hx, hy, hz);
      nx[i] = smp(gx, X, Y, Z) + Math.min(0, X) + Math.max(0, X - N + 1); ny[i] = smp(gy, X, Y, Z) + Math.min(0, Y) + Math.max(0, Y - N + 1); nz[i] = smp(gz, X, Y, Z) + Math.min(0, Z) + Math.max(0, Z - N + 1); nt[i] = smp(th, X, Y, Z) + lose[i] * dt; }
    gx = nx; gy = ny; gz = nz; th = nt; }
  const age = f / (FR - 1), soft = S.soft * (0.25 + age); let mm = 0; for (let i = 0; i < N3; i++) { d[i] = material(gx[i] / N, gy[i] / N, gz[i] / N, soft) * Math.exp(-th[i]); if (d[i] > mm) mm = d[i]; }
  blur(d, 0.012 * N * S.soft * (0.12 + age)); renderFrame(f, 1 / FR); const q = frames.at(-1); if (f % 5 === 0) console.log(`seq ${seq} frame ${f} max ${mm.toFixed(2)} mass ${(q.m / N3 * 1000).toFixed(2)} rms ${(q.sx / N).toFixed(3)},${(q.sy / N).toFixed(3)} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
// smooth framing window so that size and centre change steadily
const win = frames.map((q) => ({ c: q.mx, y: q.my, s: Math.max(q.sx, q.sy) * 3.3 })); for (let k = 0; k < 3; k++) for (let i = 1; i < FR - 1; i++) for (const a of ['c', 'y', 's']) win[i][a] = (win[i - 1][a] + 2 * win[i][a] + win[i + 1][a]) / 4;
for (let i = 1; i < FR; i++) win[i].s = Math.max(win[i].s, win[i - 1].s);
const pix = new Float32Array(M * M * CH);
for (let f = 0; f < FR; f++) { const q = frames[f], W0 = win[f], nxt = win[Math.min(FR - 1, f + 1)], prv = win[Math.max(0, f - 1)], dn = q.d;
  const D = dn;
  // direct optical depth to 6 faces, on the grid
  const K = [1.5, 2.4, 4.0, 1.0][seq] / N * Math.pow(W0.s / win[0].s, 0.9), KL = K * 2.8, T = [F(), F(), F(), F(), F(), F()], run = (a, st, n, dst) => { let c = 0; for (let k = 0, i = a; k < n; k++, i += st) { c += D[i] * KL; dst[i] = c - 0.5 * D[i] * KL; } };
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { run(I(N - 1, a, b), -1, N, T[0]); run(I(0, a, b), 1, N, T[1]); run(I(a, N - 1, b), -N, N, T[2]); run(I(a, 0, b), N, N, T[3]); run(I(a, b, N - 1), -N2, N, T[4]); run(I(a, b, 0), N2, N, T[5]); }
  const ms = (c) => 0.62 * Math.exp(-c) + 0.26 * Math.exp(-0.35 * c) + 0.12 * Math.exp(-0.1 * c); // three octaves of multiple scattering
  pix.fill(0); const steps = Math.round(N * 1.2), half = W0.s;
  for (let py = 0; py < M; py++) for (let px = 0; px < M; px++) {
    const X = W0.c + ((px + 0.5) / M * 2 - 1) * half, Y = W0.y + (1 - (py + 0.5) / M * 2) * half; if (X < 0 || X > N - 1 || Y < -1 || Y > N - 1) continue;
    let tr = 1, s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0, a = 0, mu = 0, mv = 0; const o = (px + py * M) * CH, st = N / steps;
    for (let z = N - 1.5; z > 0.5 && tr > 0.004; z -= st) { let den = smp(D, X, Y, z); if (den < 0.003) continue;
      const da = tr * (1 - Math.exp(-den * K * st)); tr -= da; a += da; s0 += da * ms(smp(T[0], X, Y, z)); s1 += da * ms(smp(T[1], X, Y, z)); s2 += da * ms(smp(T[2], X, Y, z)); s3 += da * ms(smp(T[3], X, Y, z)); s4 += da * ms(smp(T[4], X, Y, z)); s5 += da * ms(smp(T[5], X, Y, z)); mu += da * smp(q.u, X, Y, z); mv += da * smp(q.v, X, Y, z); }
    if (a < 1e-4) continue; pix[o] = s0 / a; pix[o + 1] = s1 / a; pix[o + 2] = s2 / a; pix[o + 3] = s3 / a; pix[o + 4] = s4 / a; pix[o + 5] = s5 / a; pix[o + 6] = a;
    // screen motion to the next frame in cell units (0..1 across the cell, y down)
    const nx = (X + mu / a * q.dtF - nxt.c) / nxt.s, ny = (Y + mv / a * q.dtF - nxt.y) / nxt.s; pix[o + 7] = (nx - (X - W0.c) / half) * 0.5; pix[o + 8] = -(ny - (Y - W0.y) / half) * 0.5;
  }
  fs.writeFileSync(`${out}/s${seq}_f${f}.bin`, Buffer.from(pix.buffer)); }
fs.writeFileSync(`${out}/s${seq}.json`, JSON.stringify({ win: win.map((x) => ({ c: x.c / N, y: x.y / N, s: x.s / N })), CELL: M, CH })); console.log(`seq ${seq} done ${((Date.now() - t0) / 1000).toFixed(0)}s`);
