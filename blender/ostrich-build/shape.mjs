// Ostrich anatomy as signed distance fields. Rest pose, metres, x = left, y = up, z = forward, y=0 is the ground.
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  rot: (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), d = V.dot(k, v) * (1 - c), x = V.cross(k, v); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; },
};
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const H = (x, y, z, s) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 1103515245) ^ Math.imul(s, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); n = Math.imul(n ^ (n >>> 15), 1911520717); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
export const hash3 = H;
export function noise3(x, y, z, s = 0) { // value noise -1..1
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = x - X, g = y - Y, h = z - Z, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h);
  const a = mix(mix(H(X, Y, Z, s), H(X + 1, Y, Z, s), u), mix(H(X, Y + 1, Z, s), H(X + 1, Y + 1, Z, s), u), v), b = mix(mix(H(X, Y, Z + 1, s), H(X + 1, Y, Z + 1, s), u), mix(H(X, Y + 1, Z + 1, s), H(X + 1, Y + 1, Z + 1, s), u), v);
  return mix(a, b, w) * 2 - 1;
}
export const fbm3 = (x, y, z, o = 4, s = 0) => { let a = 1, f = 1, r = 0, n = 0; for (let i = 0; i < o; i++) { r += a * noise3(x * f, y * f, z * f, s + i); n += a; a *= 0.5; f *= 2.03; } return r / n; };
export function voro(x, y, z, s = 0) { // [F1, F2, id]
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let a = 9, b = 9, id = 0;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
    const p = X + i, q = Y + j, r = Z + k, h = H(p, q, r, s), dx = p + 0.1 + 0.8 * h - x, dy = q + 0.1 + 0.8 * ((h * 97.13) % 1) - y, dz = r + 0.1 + 0.8 * ((h * 911.7) % 1) - z, d = dx * dx + dy * dy + dz * dz;
    if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d;
  } return [Math.sqrt(a), Math.sqrt(b), id];
}
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }, smax = (a, b, k) => -smin(-a, -b, k);
export const ell = (p, c, r) => { const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2], a = Math.hypot(x / r[0], y / r[1], z / r[2]), b = Math.hypot(x / r[0] ** 2, y / r[1] ** 2, z / r[2] ** 2); return b < 1e-9 ? -Math.min(...r) : (a * (a - 1)) / b; };
export const cone = (p, a, b, ra, rb, fx = 1) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], x = p[0] - a[0], y = p[1] - a[1], z = p[2] - a[2], t = clamp((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz)); return Math.hypot((x - bx * t) * fx, y - by * t, z - bz * t) - mix(ra, rb, t); };

// ---- joints (left side) ----
export const J = {
  hip: [0.13, 1.25, -0.05], knee: [0.17, 1.07, 0.21], ankle: [0.142, 0.535, -0.06], mtp: [0.132, 0.072, 0.045],
  t3a: [0.119, 0.032, 0.135], t3tip: [0.108, 0.0, 0.285], t4a: [0.18, 0.026, 0.115], t4tip: [0.212, 0.0, 0.185],
  shoulder: [0.2, 1.4, 0.26], elbow: [0.265, 1.25, -0.02], wrist: [0.275, 1.15, -0.23], wtip: [0.26, 1.07, -0.38],
  tail1: [0, 1.37, -0.5], tail2: [0, 1.31, -0.66], tailEnd: [0, 1.18, -0.86], head: [0, 2.345, 0.765],
};
export const HO = J.head, h2w = (p) => [p[0], p[1] + HO[1], p[2] + HO[2]];
export const EYE = { c: [0.0242, 0.0066, 0.005], r: 0.0262, axis: V.norm([0.955, 0.05, 0.27]) };
export const NECK_PTS = [ // from beak tip to inside the chest: [y, z]
  [-0.0135, 0.1385], [-0.011, 0.12], [-0.006, 0.09], [-0.001, 0.05], [0.0, 0.015], [-0.004, -0.015], [-0.016, -0.036], [-0.036, -0.049], [-0.062, -0.054]].map(([y, z]) => [0, y + HO[1], z + HO[2]])
  .concat([[2.215, 0.691], [2.095, 0.655], [1.97, 0.634], [1.845, 0.646], [1.73, 0.692], [1.62, 0.732], [1.52, 0.70], [1.445, 0.598], [1.395, 0.46], [1.35, 0.33]].map(([y, z]) => [0, y, z]));
export function catmull(P, n = 2000) { // dense polyline with arc length table
  const out = [], N = P.length; for (let i = 0; i < N - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(N - 1, i + 2)], m = Math.ceil(n / (N - 1));
    const tj = (p, q) => Math.max(1e-6, Math.sqrt(V.len(V.sub(q, p)))), t1 = i ? tj(a, b) : tj(b, c), t2 = t1 + tj(b, c), t3 = t2 + (i < N - 2 ? tj(c, d) : tj(b, c));
    const A = i ? a : V.sub(V.mul(b, 2), c), D = i < N - 2 ? d : V.sub(V.mul(c, 2), b);
    for (let k = 0; k < m; k++) { const t = mix(t1, t2, k / m), L = (p, q, u, v) => V.lerp(p, q, (t - u) / (v - u)), a1 = L(A, b, 0, t1), a2 = L(b, c, t1, t2), a3 = L(c, D, t2, t3), b1 = L(a1, a2, 0, t2), b2 = L(a2, a3, t1, t3); out.push(L(b1, b2, t1, t2)); } }
  out.push(P[N - 1]); const S = [0]; for (let i = 1; i < out.length; i++) S.push(S[i - 1] + V.len(V.sub(out[i], out[i - 1]))); const L = S[S.length - 1];
  const at = (s) => { s = clamp(s, 0, L); let lo = 0, hi = S.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; } return V.lerp(out[lo], out[hi], (s - S[lo]) / (S[hi] - S[lo] || 1)); };
  return { L, at, tan: (s) => { const e = Math.min(0.006, L * 0.02); return V.norm(V.sub(at(Math.min(L, s + e)), at(Math.max(0, s - e)))); }, nearest(p) { let b = 1e9, bi = 0; for (let i = 0; i < out.length; i += 4) { const d = V.len(V.sub(p, out[i])); if (d < b) { b = d; bi = i; } } return S[bi]; } };
}
export const neckCurve = catmull(NECK_PTS, 1800);
export const HEAD_S = neckCurve.nearest([0, HO[1] - 0.05, HO[2] - 0.053]); // arc length where the skull meets the neck
const neckR = (t) => mix(0.0262, 0.0325, ss(0, 0.45, t)) + 0.0165 * ss(0.35, 0.8, t) + 0.037 * ss(0.68, 1, t); // t: 0 top .. 1 base
const NK = []; for (let i = 0; i <= 44; i++) { const t = i / 44, s = mix(HEAD_S - 0.012, neckCurve.L, t); NK.push([neckCurve.at(s), neckR(t), V.cross([1, 0, 0], neckCurve.tan(s))]); }
export function sdNeck(p) {
  if (p[1] > HO[1] + 0.09) return 1; let d = 9, e = 9; // a tube, plus the vertebrae ridge along the back of the neck
  for (let i = 0; i < 44; i++) { const [a, ra, da] = NK[i], [b, rb, db] = NK[i + 1]; d = Math.min(d, cone(p, a, b, ra, rb, 1.1)); e = Math.min(e, cone(p, V.mad(a, da, -ra * 0.5), V.mad(b, db, -rb * 0.5), ra * 0.62, rb * 0.62, 1.0)); }
  return smin(d, e, 0.014);
}
const mirror = (p) => [Math.abs(p[0]), p[1], p[2]];
export const mouthY = (z) => mix(-0.0235, -0.0205, clamp(z / 0.13)) + 0.0028 * Math.sin(clamp(z / 0.13) * 3.1); // gape line, slightly smiling
const billW = (t) => mix(0.0345, 0.0262, ss(0.05, 0.95, t)), billTop = (t) => mix(0.0185, -0.0082, 1 - Math.pow(1 - t, 1.85)); // broad and flat, with a scooped profile
const billY = (x, z) => { const t = clamp((z - 0.02) / 0.117), a = billTop(t), b = mouthY(z); return (a + b) / 2 + (a - b) / 2 * Math.pow(Math.max(0, 1 - Math.pow(x / billW(t), 2.3)), 1 / 1.9); };
export const NOS = [[0.0178, 0.060], [0.0172, 0.073], [0.0150, 0.087]].map(([x, z]) => [x, billY(x, z) - 0.0002, z]); // nostril slit on the bill
export const segD = (p, a, b) => cone(p, a, b, 0, 0);
export function sdBeakUp(q) { // upper bill, head space
  const z = q[2], t = clamp((z - 0.02) / 0.117), w = billW(t), top = billTop(t), bot = mouthY(z);
  const cy = (top + bot) / 2, hy = (top - bot) / 2, e = Math.sqrt(Math.max(0, 1 - Math.pow(clamp((t - 0.62) / 0.38), 2.4)));
  const x = q[0] / (w * mix(0.25, 1, e)), y = (q[1] - cy) / (hy * mix(0.4, 1, e)), k = Math.pow(Math.pow(Math.abs(x), 2.3) + Math.pow(Math.abs(y), y > 0 ? 1.9 : 3.4), 1 / 2.4);
  return Math.max((k - 1) * Math.min(w, hy) * 0.8, z - 0.1375, 0.0 - z);
}
export const EAR = [0.0312, -0.0075, -0.0415];
export function sdHead(p) { // includes upper bill, without the lower jaw
  const q = mirror(V.sub(p, HO)); let d = ell(q, [0, 0.004, -0.014], [0.034, 0.0335, 0.05]);
  d = smin(d, ell(q, [0, 0.014, 0.012], [0.03, 0.021, 0.045]), 0.014);
  d = smin(d, sdBeakUp(q), 0.013);
  d = smin(d, V.len(V.sub(q, EYE.c)) - 0.0274, 0.03);
  d = smin(d, cone(q, [0.0345, 0.0262, -0.016], [0.0318, 0.0235, 0.029], 0.0072, 0.0052), 0.012); // brow ridge that overhangs the eye
  d = smin(d, cone(q, [0.0225, -0.018, -0.028], [0.0245, -0.0215, 0.012], 0.0135, 0.0065), 0.012); // cheek and jaw muscle
  d = smin(d, ell(q, [0, -0.019, -0.022], [0.026, 0.0235, 0.036]), 0.014); // throat
  d = smax(d, -ell(q, EAR, [0.0075, 0.0068, 0.0046]), 0.004); // ear
  if (q[2] > 0.105) d = smin(d, ell(q, [0, -0.0138, 0.1262], [0.0145, 0.0082, 0.0132]), 0.004); // nail
  return d;
}
export function sdJaw(p) {
  const q = mirror(V.sub(p, HO)), z = q[2], t = clamp((z + 0.02) / 0.153), w = mix(0.0305, 0.0232, ss(0.1, 0.95, t)), top = mouthY(z) - 0.0002, bot = top - mix(0.0165, 0.0065, ss(0, 0.75, t));
  const cy = (top + bot) / 2, hy = (top - bot) / 2, e = Math.sqrt(Math.max(0, 1 - Math.pow(clamp((t - 0.72) / 0.28), 2.2))), x = q[0] / (w * mix(0.2, 1, e)), y = (q[1] - cy) / (hy * mix(0.4, 1, e));
  const k = Math.pow(Math.pow(Math.abs(x), 2.4) + Math.pow(Math.abs(y), y > 0 ? 4 : 2), 1 / 2.4); return Math.max((k - 1) * Math.min(w, hy) * 0.8, z - 0.133, -0.034 - z);
}
export function sdSkull(p) { return smin(sdHead(p), sdNeck(p), 0.02); }
export function sdBody(p) {
  let d = ell(p, [0, 1.305, 0.0], [0.232, 0.25, 0.5]); d = smin(d, ell(p, [0, 1.27, 0.26], [0.2, 0.225, 0.3]), 0.08); d = smin(d, ell(p, [0, 1.35, -0.3], [0.195, 0.185, 0.32]), 0.08);
  d = smin(d, cone(p, [0, 1.37, -0.48], [0, 1.28, -0.7], 0.115, 0.05), 0.08); d = smin(d, cone(p, [0, 1.35, 0.36], [0, 1.44, 0.56], 0.135, 0.062), 0.1); return d;
}
const { hip: Hp, knee: K, ankle: A, mtp: F } = J;
export function sdLeg(p) { // left leg down to the toe joint
  const T = (t, dx = 0, dz = 0) => { const q = V.lerp(K, A, t); return [q[0] + dx, q[1], q[2] + dz]; };
  let d = cone(p, [Hp[0] + 0.01, Hp[1] - 0.02, Hp[2] + 0.02], [K[0], K[1], K[2] - 0.05], 0.16, 0.125, 1.35);
  d = smin(d, cone(p, T(0.0, 0.004, -0.055), T(0.56, 0.002, -0.02), 0.138, 0.076, 1.04), 0.05); // gastrocnemius
  d = smin(d, cone(p, T(0.06, 0.018, 0.0), T(0.62, 0.006, 0.014), 0.096, 0.04, 1.02), 0.035); // tibialis in front
  d = smin(d, cone(p, T(0.02, -0.02, -0.05), T(0.46, -0.012, -0.03), 0.084, 0.04, 1.0), 0.03); // inner belly
  d = smin(d, cone(p, T(0.4), T(1), 0.054, 0.033), 0.04);
  d = smin(d, cone(p, T(0.45, 0, -0.045), [A[0], A[1] + 0.012, A[2] - 0.031], 0.017, 0.0135), 0.014); // Achilles
  let e = ell(p, [A[0], A[1], A[2]], [0.0345, 0.047, 0.044]);
  e = smin(e, ell(p, [A[0] + 0.02, A[1] + 0.006, A[2] + 0.006], [0.018, 0.034, 0.029]), 0.012); e = smin(e, ell(p, [A[0] - 0.02, A[1] + 0.006, A[2] + 0.006], [0.018, 0.034, 0.029]), 0.012);
  const U = (t, dx = 0, dz = 0) => { const q = V.lerp(A, F, t); return [q[0] + dx, q[1], q[2] + dz]; };
  e = smin(e, cone(p, U(0, 0, -0.03), U(0.2, 0, -0.022), 0.02, 0.0125, 1.0), 0.014); // hypotarsus
  let f = cone(p, U(0.05, 0, 0.006), U(0.95, 0, 0.004), 0.0275, 0.0265, 1.02); f = smin(f, cone(p, U(0.1, 0, -0.02), U(0.95, 0, -0.017), 0.0145, 0.0165), 0.011);
  f = smin(f, ell(p, [F[0], F[1] + 0.002, F[2] - 0.002], [0.037, 0.036, 0.036]), 0.03); e = smin(e, f, 0.02);
  return smin(d, e, 0.022);
}
const claw = (p, a, b, r) => cone(p, a, b, r, r * 0.3, 0.82);
export function sdToe3(p) {
  const x = F[0] - 0.012; let d = ell(p, [x, 0.05, F[2] + 0.012], [0.032, 0.036, 0.04]);
  for (const [dx, y, z, r] of [[0, 0.036, 0.055, 0.03], [-0.004, 0.0315, 0.105, 0.0285], [-0.008, 0.028, 0.152, 0.0255], [-0.0105, 0.022, 0.183, 0.0195]]) d = smin(d, ell(p, [x + dx, y, F[2] + z], [r * 1.03, r, r * 1.25]), 0.018);
  d = smin(d, cone(p, [x, 0.052, F[2] + 0.01], [x - 0.01, 0.034, F[2] + 0.18], 0.021, 0.013), 0.015);
  d = Math.min(d, claw(p, [x - 0.0115, 0.0262, F[2] + 0.19], [x - 0.0155, 0.0095, F[2] + 0.249], 0.0165));
  return smax(d, 0.002 - p[1], 0.009);
}
export function sdToe4(p) {
  const x = F[0] + 0.014; let d = ell(p, [x, 0.045, F[2] + 0.008], [0.026, 0.03, 0.032]);
  for (const [dx, y, z, r] of [[0.02, 0.029, 0.045, 0.0215], [0.036, 0.0235, 0.08, 0.0195], [0.05, 0.0195, 0.112, 0.016]]) d = smin(d, ell(p, [x + dx, y, F[2] + z], [r, r, r * 1.2]), 0.014);
  d = Math.min(d, claw(p, [x + 0.054, 0.0175, F[2] + 0.12], [x + 0.061, 0.0085, F[2] + 0.141], 0.0105)); return smax(d, 0.002 - p[1], 0.008);
}
// The shin and both toes are separate tubes that all lie on one blended surface around the toe joint, so shape and normals run on without a seam.
export const sdFoot = (p) => smin(smin(sdLeg(p), sdToe3(p), 0.024), sdToe4(p), 0.014);
export const blended = (own) => (p) => { const d = own(p); return p[1] > 0.2 ? d : Math.max(sdFoot(p), d - 0.011); };
export const atJoint = (p) => ss(0.066, 0.036, Math.hypot(p[0] - F[0], (p[1] - F[1]) * 0.9, p[2] - F[2])); // 1 on the toe joint
export const grad = (f, p, e = 0.0006) => V.norm([f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]), f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]), f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e])]);
