// Ground height, pure function of x,z. Runs in browser and Node: the SAME numbers must come out of both.
import { createCapeTownHeights } from './capetown.js';
import { mulberry32, smoothstep, lerp, clamp } from './rng.js';
// Gradient noise (no square value-noise artefacts), range about -1..1
const PERM = new Uint8Array(512), GX = new Float64Array(256), GY = new Float64Array(256);
{ const r = mulberry32(90210), D = [[1, 0], [0.9239, 0.3827], [0.7071, 0.7071], [0.3827, 0.9239]]; for (let i = 0; i < 256; i++) PERM[i] = i; for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0, t = PERM[i]; PERM[i] = PERM[j]; PERM[j] = t; } for (let i = 0; i < 256; i++) { PERM[i + 256] = PERM[i]; let [a, b] = D[i & 3]; for (let k = (i >> 2) & 3; k > 0; k--) [a, b] = [-b, a]; GX[i] = a; GY[i] = b; } }
export function noise2(x, y, s = 0) {
  const xf0 = Math.floor(x), yf0 = Math.floor(y), a = x - xf0, b = y - yf0, X = (xf0 + s * 37) & 255, Y = (yf0 + s * 91) & 255, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10);
  const p = PERM[X] + Y, q = PERM[(X + 1) & 255] + Y, g0 = PERM[p], g1 = PERM[q], g2 = PERM[p + 1 & 511], g3 = PERM[q + 1 & 511];
  const n0 = GX[g0] * a + GY[g0] * b, n1 = GX[g1] * (a - 1) + GY[g1] * b, n2 = GX[g2] * a + GY[g2] * (b - 1), n3 = GX[g3] * (a - 1) + GY[g3] * (b - 1);
  return (n0 + (n1 - n0) * u + (n2 - n0 + (n0 - n1 - n2 + n3) * u) * v) * 1.5;
}
export function fbm(x, y, oct = 4, s = 0) { let a = 1, sum = 0, n = 0; for (let i = 0; i < oct; i++) { sum += a * noise2(x, y, s + i * 17); n += a; a *= 0.5; const t = x * 1.62 + y * 1.22; y = y * 1.62 - x * 1.22; x = t; } return sum / n; }
// Karoo koppies: dolerite cap (cliff), sandstone bands, concave scree apron, radial gullies. [x, z, base radius, height, cap fraction]
export const KOPPIES = [
  [700, 470, 420, 66, 0.34], [-600, 400, 470, 84, 0.30], [980, -450, 520, 92, 0.38], [170, 1010, 560, 104, 0.36], [-90, -1240, 560, 82, 0.3], [560, 250, 150, 26, 0.12], [-430, 40, 170, 22, 0.16],
  [150, 90, 84, 19, 0.3], [178, -222, 72, 15, 0.26], [450, -70, 92, 27, 0.18], [-190, -152, 88, 23, 0.24], [-120, 190, 60, 9, 0.2],
];
{ // two hazy rows of table mountains behind them
  const a = [[1560, 0.15, 560, 112], [1500, 0.55, 260, 74], [1700, 1.45, 640, 128], [1480, 1.95, 300, 66], [1650, 2.75, 560, 104], [1620, 3.55, 620, 118], [1430, 3.95, 240, 82], [1700, 4.75, 720, 132], [1500, 5.6, 420, 88],
    [2900, 0.4, 1150, 210], [3200, 1.0, 1300, 235], [2700, 1.62, 700, 150], [3300, 2.35, 1350, 250], [3200, 3.2, 1250, 215], [2800, 3.75, 620, 175], [3300, 4.4, 1400, 255], [2900, 5.2, 900, 165], [3200, 5.85, 1250, 225]];
  for (const [r, t, R, H] of a) KOPPIES.push([160 + Math.cos(t) * r, -60 + Math.sin(t) * r, R, H, 0.3 + 0.12 * Math.sin(t * 7)]);
}
export const PAN = [92, -318, 40]; // cracked mud pan: x, z, radius
export const riverZ = (x) => -18 + 42 * Math.sin(x / 96 + 0.4) + 15 * Math.sin(x / 37 + 1); // dry river course
export function createHeights(track) {
  if (track.id === 'capetown') return createCapeTownHeights(track, { fbm, noise2 });
  const KN = KOPPIES.length, KX = KOPPIES.map((k) => k[0]), KZ = KOPPIES.map((k) => k[1]), KR = KOPPIES.map((k) => k[2] * 1.35);
  const KC = KOPPIES.map((k, i) => Math.cos(i * 2.4 + 0.5)), KS = KOPPIES.map((k, i) => Math.sin(i * 2.4 + 0.5)), KA = KOPPIES.map((k, i) => 1 + 0.75 * Math.abs(Math.sin(i * 1.7 + 0.6))); // turn and stretch
  function koppie(i, dx, dz) {
    const [, , R, H, cap] = KOPPIES[i], c = KC[i], s = KS[i], A = KA[i], px = (dx * c + dz * s) * A, pz = dz * c - dx * s, f = 1 / (R * 0.55), r = Math.sqrt(px * px + pz * pz); // stretched: narrow across, long along
    if (r > R * 1.35) return 0;
    let u = r / R + fbm(dx * f + i * 7.3, dz * f, 3, 21 + i) * 0.36;
    if (u >= 1.02) return 0;
    const sl = smoothstep(cap, cap + 0.15, u) * (1 - smoothstep(0.7, 1.02, u)), big = H > 60 ? 1 : 0;
    if (sl > 0) { // gullies: ridged noise stretched down the slope, bent by a warp so they join up
      const wx = noise2(dx / (R * 0.16), dz / (R * 0.16), 5) * 0.055, wz = noise2(dx / (R * 0.16) + 5, dz / (R * 0.16), 6) * 0.055, ix = dx / (r + 1) + wx, iz = dz / (r + 1) + wz, k = 1 + u;
      const g = Math.abs(noise2(ix * 4 * k, iz * 4 * k, 31 + i)) * 0.8 + Math.abs(noise2(ix * 11 * k + u, iz * 11 * k - u, 57 + i)) * 0.4 ;
      u += (0.36 - g) * (big ? 0.055 : 0.09) * sl;
    }
    const eL = Math.max(9, R * 0.035), e = cap + 0.012 * noise2(dx / eL, dz / eL, 91) + 0.02 * noise2(dx / (eL * 3.6), dz / (eL * 3.6), 92), w = Math.min(0.05, 7 / R);
    if (u < e) return H * (1 - 0.05 * smoothstep(0, e, u) + 0.012 * noise2(dx / 43, dz / 43, 5));
    const cliff = (R > 450 ? 0.085 : 0.12) + 0.05 * noise2(dx * f * 1.5, dz * f * 1.5, 12), t = clamp((u - e - w) / (1 - e - w), 0, 1), top = 0.95 - cliff;
    let h = u < e + w ? 0.95 - cliff * smoothstep(0, 1, (u - e) / w) : top * (1 - t) * Math.sqrt(1 - t) * (0.75 + 0.25 * (1 - t));
    const K = big ? 7 : 4, b = h * K + 0.3 * noise2(dx * f, dz * f, 44), fl = Math.floor(b), band = (fl + smoothstep(0.72, 0.84, b - fl) - b) / K; // sandstone ledges
    if (u >= e + w) h += band * 0.34 * smoothstep(0.08, 0.3, h) * smoothstep(-0.25, 0.3, noise2(dx / (R * 0.12), dz / (R * 0.12) + h * 5, 73));
    return h * H * (1 - smoothstep(0.97, 1.02, u));
  }
  function base(x, z) {
    let h = fbm(x / 430, z / 430, 3, 3) * 7 + fbm(x / 64, z / 64, 3, 9) * 0.75, kh = 0;
    for (let i = 0; i < KN; i++) { const dx = x - KX[i], dz = z - KZ[i], R = KR[i]; if (dx < R && dx > -R && dz < R && dz > -R && dx * dx + dz * dz < R * R) { const n = koppie(i, dx, dz); if (n > 0) { const m = Math.max(kh, n), o = Math.min(kh, n); kh = m + o * o / (m + 1) * 0.12; } } }
    h += kh;
    if (z > -110 && z < 80 && x > -900 && x < 900) { // dry river: flat sandy bed, cut banks
      const d = Math.abs(z - riverZ(x)) * 0.86, w = 5.5 + 2 * noise2(x / 31, 3, 8), f = 1 - smoothstep(500, 850, Math.abs(x));
      if (d < w + 16) h -= f * (1.7 * (1 - smoothstep(w, w + 3 + 2.5 * (noise2(x / 13, z / 13, 6) + 1), d)) + 0.5 * (1 - smoothstep(w, w + 16, d)));
    }
    const px = x - PAN[0], pz = z - PAN[1], pd = Math.sqrt(px * px + pz * pz);
    if (pd < 80) h = lerp(h, panH, (1 - smoothstep(PAN[2] * 0.8, PAN[2] * 1.8, pd + 7 * noise2(x / 17, z / 17, 4))));
    const c = Math.abs(noise2(x / 95 + 9, z / 95, 61) + 0.3 * noise2(x / 24, z / 24, 62)); // shallow dongas
    if (c < 0.1) h -= (1 - smoothstep(0.012, 0.1, c)) * 0.9 * smoothstep(-0.1, 0.35, noise2(x / 160, z / 160, 63));
    return h;
  }
  let panH = 0; { panH = fbm(PAN[0] / 430, PAN[1] / 430, 3, 3) * 7 - 0.9; }
  const M = 512, road = new Float64Array(M), tmp = {};
  for (let i = 0; i < M; i++) { track.sample((i / M) * track.length, tmp); road[i] = base(tmp.x, tmp.z); }
  for (let pass = 0; pass < 45; pass++) { const c = road.slice(); for (let i = 0; i < M; i++) road[i] = (c[(i + M - 1) % M] + 2 * c[i] + c[(i + 1) % M]) / 4; }
  const roadH = (s) => { const f = (track.mod(s) / track.length) * M, i = Math.floor(f), t = f - i, p0 = road[(i + M - 1) % M], p1 = road[i % M], p2 = road[(i + 1) % M], p3 = road[(i + 2) % M]; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); };
  // coarse mask of cells that can be near the road, so far lookups skip the projection
  const G = 24, near = new Set(), key = (a, b) => (a + 512) * 1024 + b + 512;
  for (let i = 0; i < track.N; i += 4) { const a = Math.floor(track.px[i] / G), b = Math.floor(track.pz[i] / G); for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) near.add(key(a + u, b + v)); }
  const q = {};
  function heightAt(x, z) {
    if (!near.has(key(Math.floor(x / G), Math.floor(z / G)))) return base(x, z);
    track.project(x, z, q, 56);
    if (q.dist > 46) return base(x, z);
    const half = q.width / 2, d = q.dist < 22 ? Math.min(q.dist, Math.abs(q.lateral)) : q.dist, e = d - half, k = smoothstep(half + 2.5, half + 36, q.dist);
    const crown = 0.07 * (1 - Math.min(1, (d / half) * (d / half))), sg = q.lateral > 0 ? 7 : 19;
    const berm = smoothstep(-0.9, 1.3, e) * (1 - smoothstep(1.3, 4.2, e)) * (0.24 + 0.13 * noise2(q.s / 13, sg, 77) + 0.05 * noise2(q.s / 3.7, sg, 78)); // graded gravel berm
    const drain = -0.2 * smoothstep(2.4, 4.6, e) * (1 - smoothstep(5, 9.5, e));
    const micro = noise2(x / 3.4, z / 3.4, 77) * 0.03 + noise2(x / 9, z / 9, 79) * 0.05 * smoothstep(-1, 3, e);
    const r = roadH(q.s) + crown + berm + drain + micro;
    return k <= 0 ? r : lerp(r, base(x, z), k);
  }
  function normalAt(x, z, out = {}) {
    const e = 0.4, hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e), l = Math.hypot(hx, 2 * e, hz);
    out.x = -hx / l; out.y = (2 * e) / l; out.z = -hz / l; return out;
  }
  // 'road' | 'verge' | 'veld'
  function surfaceAt(x, z) { track.project(x, z, q, 70); return q.dist < q.width / 2 ? 'road' : q.dist < q.width / 2 + 4 ? 'verge' : 'veld'; }
  return { heightAt, normalAt, surfaceAt };
}
