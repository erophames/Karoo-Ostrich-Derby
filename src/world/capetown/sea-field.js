// Shore field of the Cape Town sea, built once at load from the real ground (ctx.heights), 1.56 m per cell.
//   bed  (RGBA32F): R = arrival time of a swell front in s (bent by the depth, so crests turn towards the beach), G = ground height,
//                   B = metres to the water line (> 0 on land), A = arrival time at the nearest point of the water line
//   flow (RGBA8):   RG = travel direction x, z, B = kelp, A = closeness of rocks
import * as THREE from 'three';
import { shore } from '../../../shared/capetown.js';
export const FIELD = { x0: -900, z0: -780, w: 1600, h: 700, nx: 1024, nz: 448 };
const G = 9.81;
export function buildField(ctx, rocks) {
  const { x0, z0, w, h, nx, nz } = FIELD, e = w / nx, N = nx * nz, gr = new Float32Array(N), H = ctx.heights.heightAt, X = (i) => x0 + (i + 0.5) * e, Z = (j) => z0 + (j + 0.5) * e;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = X(i), z = Z(j), d = shore(x, z); gr[j * nx + i] = d > -170 && d < 70 ? H(x, z) : d < 0 ? -9 : 4; }
  const blur = (a, r, n) => { for (let p = 0; p < n; p++) for (const [st, len, oth, os] of [[1, nx, nz, nx], [nx, nz, nx, 1]]) { const t = new Float32Array(len); for (let o = 0; o < oth; o++) { let s = 0; const b = o * os, at = (k) => a[b + Math.max(0, Math.min(len - 1, k)) * st]; for (let k = -r; k <= r; k++) s += at(k); for (let k = 0; k < len; k++) { t[k] = s / (2 * r + 1); s += at(k + r + 1) - at(k - r); } for (let k = 0; k < len; k++) a[b + k * st] = t[k]; } } return a; };
  const hs = blur(gr.slice(), 2, 3), far = 1e6, d = new Float32Array(N).fill(far), sx = new Float32Array(N), sz = new Float32Array(N);
  // distance to the line where the smoothed ground meets y = 0
  const seed = (k, i, j, a, b) => { const q = Math.hypot(i - a, j - b); if (q < d[k]) { d[k] = q; sx[k] = a; sz[k] = b; } };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i, a = hs[k]; for (const [m, di, dj] of [[k + 1, 1, 0], [k + nx, 0, 1]]) { const b = hs[m]; if ((a < 0) !== (b < 0)) { const t = a / (a - b); seed(k, i, j, i + di * t, j + dj * t); seed(m, i + di, j + dj, i + di * t, j + dj * t); } } }
  const pull = (k, i, j, m) => { if (d[m] < far) seed(k, i, j, sx[m], sz[m]); };
  for (let p = 0; p < 2; p++) { for (let j = 0; j < nz; j++) { for (let i = 0; i < nx; i++) { const k = j * nx + i; if (i) pull(k, i, j, k - 1); if (j) { pull(k, i, j, k - nx); if (i) pull(k, i, j, k - nx - 1); if (i < nx - 1) pull(k, i, j, k - nx + 1); } } for (let i = nx - 2; i >= 0; i--) pull(j * nx + i, i, j, j * nx + i + 1); }
    for (let j = nz - 1; j >= 0; j--) { for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (i < nx - 1) pull(k, i, j, k + 1); if (j < nz - 1) { pull(k, i, j, k + nx); if (i) pull(k, i, j, k + nx - 1); if (i < nx - 1) pull(k, i, j, k + nx + 1); } } for (let i = 1; i < nx; i++) pull(j * nx + i, i, j, j * nx + i - 1); } }
  // arrival time: |grad t| = 1 / c, c = sqrt(g depth). A plane front comes in from the north-west
  const T = new Float32Array(N).fill(1e9), slow = new Float32Array(N), c0 = Math.sqrt(G * 9), ax = Math.sin(0.62), az = Math.cos(0.62);
  const dep = blur(hs.slice(), 3, 2); for (let k = 0; k < N; k++) slow[k] = e / Math.sqrt(G * Math.max(0.16, Math.min(9, -dep[k] + 0.12)));
  for (let i = 0; i < nx; i++) T[i] = (i * e * ax) / c0; for (let j = 0; j < nz; j++) T[j * nx] = (j * e * az) / c0;
  const upd = (i, j) => { const k = j * nx + i, a = Math.min(i ? T[k - 1] : 1e9, i < nx - 1 ? T[k + 1] : 1e9), b = Math.min(j ? T[k - nx] : 1e9, j < nz - 1 ? T[k + nx] : 1e9), f = slow[k], q = Math.abs(a - b) >= f ? Math.min(a, b) + f : (a + b + Math.sqrt(2 * f * f - (a - b) ** 2)) / 2; if (q < T[k]) T[k] = q; };
  for (let p = 0; p < 3; p++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) for (let v = 0; v < nz; v++) for (let u = 0; u < nx; u++) upd(a ? nx - 1 - u : u, b ? nz - 1 - v : v);
  blur(T, 2, 2);
  const at = (A, x, y) => { const i = Math.max(0, Math.min(nx - 2, Math.floor(x))), j = Math.max(0, Math.min(nz - 2, Math.floor(y))), u = x - i, v = y - j, k = j * nx + i; return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + nx] * (1 - u) + A[k + nx + 1] * u) * v; };
  const Ts = new Float32Array(N); for (let k = 0; k < N; k++) Ts[k] = d[k] < far ? at(T, sx[k], sz[k]) : T[k]; blur(Ts, 4, 2);
  const bed = new Float32Array(N * 4), flow = new Uint8Array(N * 4), clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }, vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let a = x - i, b = y - j; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; }, ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, o = k * 4, sd = d[k] * e * (hs[k] < 0 ? -1 : 1), x = X(i), z = Z(j); bed[o] = T[k]; bed[o + 1] = gr[k]; bed[o + 2] = sd; bed[o + 3] = Ts[k];
    let gx = T[k + (i < nx - 1 ? 1 : 0)] - T[k - (i ? 1 : 0)], gz = T[k + (j < nz - 1 ? nx : 0)] - T[k - (j ? nx : 0)]; const l = Math.hypot(gx, gz) || 1; gx /= l; gz /= l;
    const kelp = ss(0.52, 0.66, vn(x / 38 + 3, z / 24) * 0.65 + vn(x / 11, z / 11 + 7) * 0.35) * ss(-46, -66, sd) * ss(-190, -140, sd); let rk = 0; for (const r of rocks) { const q = Math.hypot(r.x - x, r.z - z) - r.r; if (q < 9) rk = Math.max(rk, 1 - Math.max(0, q) / 9); }
    flow[o] = clamp(gx * 127.5 + 127.5); flow[o + 1] = clamp(gz * 127.5 + 127.5); flow[o + 2] = clamp(kelp * 255); flow[o + 3] = clamp(rk * 255); }
  const tex = (data, type) => { const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, type); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  return { bed: tex(bed, THREE.FloatType), flow: tex(flow, THREE.UnsignedByteType), data: bed, at: (x, z, c) => { const i = Math.max(0, Math.min(nx - 1, Math.floor((x - x0) / e))), j = Math.max(0, Math.min(nz - 1, Math.floor((z - z0) / e))); return bed[(j * nx + i) * 4 + c]; } };
}
