// Bare skin, beak, legs, toes: lofted meshes ray-fitted to the distance fields, plus their height/colour texture atlas.
import { V, clamp, mix, ss, noise3, fbm3, voro, smin, cone, ell, J, HO, EYE, NECK_PTS, catmull, neckCurve, HEAD_S, sdHead, sdJaw, sdSkull, sdNeck, sdBody, sdLeg, sdToe3, sdToe4, grad, mouthY, NOS, EAR, segD, blended, atJoint } from './shape.mjs';

export const BONES = ['body', 'tail1', 'tail2', ...Array.from({ length: 10 }, (_, i) => 'neck' + i), 'head', 'jaw', 'lidUL', 'lidLL', 'lidUR', 'lidLR',
  'femurL', 'tibiaL', 'tarsusL', 'toe3aL', 'toe3bL', 'toe4L', 'femurR', 'tibiaR', 'tarsusR', 'toe3aR', 'toe3bR', 'toe4R', 'wing0L', 'wing1L', 'wing2L', 'wing0R', 'wing1R', 'wing2R'];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
export const BASE_S = neckCurve.nearest([0, 1.452, 0.575]), NSEG = 10, SEG = (BASE_S - HEAD_S) / NSEG;
export const neckJoints = Array.from({ length: NSEG + 1 }, (_, i) => neckCurve.at(BASE_S - SEG * i)); // base .. skull
export function neckWeights(s) { // -> [[bone, w], ...]
  if (s <= HEAD_S) { const k = ss(0.0, 0.032, HEAD_S - s + 0.012); return [[B.head, k], [B.neck0 + 9, 1 - k]]; }
  const u = (BASE_S - s) / SEG - 0.5; // bone centres at integers
  if (u < 0) { const k = clamp(-u / 1.3); return [[B.neck0, 1 - k], [B.body, k]]; }
  if (u >= 9) { const d = s - HEAD_S, k = ss(0.0, 0.032, 0.012 - d); return [[B.neck0 + 9, 1 - k], [B.head, k]]; }
  const i = Math.floor(u), f = u - i; return [[B.neck0 + i, 1 - f], [B.neck0 + i + 1, f]];
}
const legPath = catmull([[0.142, 1.3, 0.03], [0.15, 1.19, 0.055], [0.157, 1.06, 0.075], [0.159, 0.92, 0.072], [0.153, 0.76, 0.025], [0.146, 0.63, -0.03], [J.ankle[0], 0.55, -0.055], [0.1415, 0.49, -0.05], V.lerp(J.ankle, J.mtp, 0.22), V.lerp(J.ankle, J.mtp, 0.5), V.lerp(J.ankle, J.mtp, 0.82), [J.mtp[0], 0.0395, J.mtp[2] - 0.0005]], 2400);
const shank = (p) => ss(0.045, 0.098, p[1]) * ss(0.055, 0.012, p[2] - J.mtp[2] - 0.35 * Math.max(0, p[1] - 0.09)); // share of the shin bone around the toe joint, the same for shin and toes
const knuckle = (p, o) => { const k = atJoint(p); if (k <= 0) return o; const [a, b, id] = voro(p[0] / 0.0062, p[1] / 0.0066, p[2] / 0.0062, 33), cell = ss(0.03, 0.3, b - a), r = [0.0009 * cell, 0.3, 0.44 + 0.12 * cell + 0.12 * (id - 0.5), 0.6, 0.62 - 0.1 * cell]; return o.map((v, i) => mix(v, r[i], k)); };
export function legWeights(p, side = 'L') {
  const y = p[1], b = (n) => B[n + side];
  if (y > 1.0) { const k = ss(1.0, 1.2, y), h = ss(1.14, 1.27, y); return [[b('tibia'), (1 - k)], [b('femur'), k * (1 - h * 0.7)], [B.body, k * h * 0.7]]; }
  if (y > 0.35) { const d = V.sub(p, J.ankle), ax = V.norm(V.add(V.norm(V.sub(J.knee, J.ankle)), V.norm(V.sub(J.ankle, J.mtp)))), t = V.dot(d, ax), k = ss(-0.035, 0.035, t); return [[b('tibia'), k], [b('tarsus'), 1 - k]]; }
  const k = shank(p); return [[b('tarsus'), k], [b('toe3a'), 1 - k]];
}
// ---- surface detail: returns [height m, flush 0..1, tone 0..1 (.5 neutral), keratin 0..1, roughness 0..1]
const pores = (p, cell, r) => { const [f] = voro(p[0] / cell, p[1] / cell, p[2] / cell, 5); return Math.max(0, 1 - f / r) ** 1.5; };
const leather = (p, cell, s = 9) => { const w = [fbm3(p[0] * 90, p[1] * 90, p[2] * 90, 2, 3) * 0.35, fbm3(p[0] * 90, p[1] * 90, p[2] * 90, 2, 13) * 0.35]; const [a, b] = voro(p[0] / cell + w[0], p[1] / cell + w[1], p[2] / cell, s); return clamp((b - a) * 2.2); }; // 0 in cracks
function detHead(p, th, s) {
  const q = V.sub(p, HO), ax = Math.abs(q[0]), up = Math.sin(th);
  if (s > HEAD_S + 0.03 || q[1] < -0.055) return detNeck(p, th, s);
  const fold = (n, w) => 1 - ss(0, w, Math.abs(n)), beak = ss(0.024, 0.040, q[2] - 0.010 * Math.cos(ax * 60) + 0.005 * noise3(q[0] * 130, q[1] * 130, 4, 80));
  // folds: rings round the eye, crow's feet behind it, creases that fan out from the corner of the mouth
  const ey = q[1] - EYE.c[1], ez = q[2] - EYE.c[2], e = V.len([ax - EYE.c[0], ey, ez]), ea = Math.atan2(ey, ez), ca = Math.cos(ea), sa = Math.sin(ea), rim = ss(0.052, 0.030, e), wp = noise3(q[0] * 70, q[1] * 70, q[2] * 70, 81);
  const c1 = fold(noise3(e * 560 + 1.3 * wp, ca * 1.6, sa * 1.6, 82), 0.34) * ss(0.055, 0.034, e) * (0.45 + 0.55 * ss(-0.4, 0.4, noise3(ca * 2.5, sa * 2.5, e * 60, 83))), c2 = fold(noise3(ca * 7, sa * 7, e * 70 + wp, 84), 0.26) * ss(0.064, 0.034, e) * ss(0.1, -0.7, ca);
  const my = q[1] - mouthY(q[2]), mz = q[2] + 0.010, m = Math.hypot(my, mz), c3 = fold(noise3(my / m * 3.4, mz / m * 3.4, m * 130 + wp, 85), 0.3) * ss(0.03, 0.006, m);
  const wr = fold(noise3(q[0] * 210, q[1] * 380, q[2] * 170, 2), 0.24), po = pores(p, 0.0021, 0.4), fine = leather(p, 0.0016), skin = 1 - beak, crown = ss(0.010, 0.030, q[1]) * ss(0.034, 0.010, q[2]);
  const m1 = fbm3(q[0] * 48, q[1] * 48, q[2] * 48, 3, 86), m2 = fbm3(q[0] * 150, q[1] * 150, q[2] * 150, 3, 87);
  let h = skin * (0.00013 * fine - 0.00036 * c1 - 0.00030 * c2 - 0.00042 * c3 - 0.00006 * wr - 0.00019 * po - 0.00012 * ss(0.1, 0.6, m2));
  // horn: long streaks, chips, the groove beside the ridge, a worn edge and the nail
  const str = fbm3(q[0] * 620, q[1] * 620, q[2] * 24, 3, 8), chip = fbm3(q[0] * 190, q[1] * 190, q[2] * 110, 4, 6), t = clamp((q[2] - 0.02) / 0.117), gape = Math.abs(my), wear = ss(0.0062, 0.0016, gape + 0.0016 * chip) * ss(0.01, 0.03, q[2]);
  const nail = V.len([q[0], (q[1] + 0.012) * 0.7, q[2] - 0.129]), ng = ss(0.0019, 0, Math.abs(nail - 0.0185)) * beak, gr = Math.exp(-(((ax - mix(0.0200, 0.0125, t)) / 0.0011) ** 2)) * ss(0.045, 0.06, q[2]) * ss(0.12, 0.108, q[2]) * (q[1] > -0.016 ? 1 : 0), pits = pores(p, 0.0046, 0.22) * beak;
  h += beak * (0.00024 * str + 0.00016 * chip - 0.00025 * pits - 0.0004 * gr) - 0.0004 * ng;
  const aq = [ax, q[1], q[2]], fl2 = (v) => [v[0], 0, v[2]], aq0 = fl2(aq), nos = q[1] > -0.006 && q[2] > 0.054 ? Math.min(segD(aq0, fl2(NOS[0]), fl2(NOS[1])), segD(aq0, fl2(NOS[1]), fl2(NOS[2]))) : 1, ear = Math.hypot(q[1] - EAR[1], (q[2] - EAR[2]) * 1.25), slit = ss(0.0019, 0.0003, gape) * ss(-0.016, -0.004, q[2]) * ss(0.018, 0.022, ax + q[2] * 0.05), tip = nail < 0.0185 ? beak : 0;
  const flush = clamp(beak * (0.16 + 0.36 * chip + 0.26 * str + 0.34 * ss(-0.005, -0.016, q[1]) - 0.3 * wear - 0.2 * tip) + skin * (0.10 * ss(0.05, 0.45, m1) + 0.05 * rim + 0.10 * ss(0.022, 0.006, m)));
  const tone = 0.53 + skin * (0.05 * (fine - 0.6) + 0.17 * m1 + 0.12 * m2 - 0.17 * c1 - 0.13 * c2 - 0.18 * c3 - 0.025 * wr - 0.13 * po - 0.13 * crown * (0.7 + 0.6 * m2)) + beak * (0.30 * str + 0.20 * chip - 0.20 * gr + 0.15 * wear + 0.08 * tip - 0.10 * pits - 0.06) - 0.09 * ng - 0.05 * ss(0.005, 0.001, nos) - 0.45 * ss(0.0095, 0.0045, ear) - 0.42 * slit;
  void up; return [h, flush, clamp(tone), beak * 0.85, mix(0.66 + 0.08 * po + 0.06 * c1, clamp(0.42 + 0.22 * chip + 0.12 * wear, 0.3, 0.8), beak)];
}
function detNeck(p, th, s) {
  const t = clamp((s - HEAD_S) / (BASE_S - HEAD_S)), c = Math.cos(th), sn = Math.sin(th);
  const w = 0.0045 * noise3(p[0] * 22, p[1] * 14, p[2] * 22, 4) + 0.0011 * noise3(p[0] * 110, p[1] * 60, p[2] * 110, 5), k = mix(0.0052, 0.0085, t), am = 0.35 + 0.65 * ss(-0.3, 0.5, fbm3(p[0] * 20, p[1] * 9, p[2] * 20, 2, 14)), r1 = Math.abs(noise3(c * 0.9, sn * 0.9, (s + w) / k, 6)), r2 = Math.abs(noise3(c * 2.2, sn * 2.2, (s + w * 1.4) / (k * 0.33), 7));
  const cr = (1 - ss(0, 0.2, r1)) * am, cr2 = (1 - ss(0, 0.24, r2)) * am, po = pores(p, 0.0052, 0.24), fine = leather(p, 0.0019);
  const gv = Math.exp(-(((sn + 0.42) / 0.2) ** 2)) * ss(0.02, 0.2, t), h = -0.0016 * gv * (0.5 + t) - 0.00042 * cr * (0.7 + 0.8 * t) - 0.00017 * cr2 + 0.00030 * po + 0.00007 * fine, blot = fbm3(p[0] * 16, p[1] * 11, p[2] * 16, 3, 15);
  return [h, clamp(0.02 + 0.08 * ss(0.1, 0.5, blot) + 0.14 * ss(0.35, -0.6, sn) * (1 - t)), clamp(0.49 - 0.10 * cr - 0.05 * cr2 - 0.15 * po + 0.05 * blot + 0.04 * (fine - 0.5) - 0.05 * gv), 0, 0.64 - 0.08 * po + 0.06 * cr];
}
function scute(f, soft = 0.13) { const e = Math.min(f, 1 - f); return ss(0, soft, e); }
function detLeg(p, th, s) {
  const y = p[1], front = -Math.sin(th), t = clamp((J.ankle[1] - y) / (J.ankle[1] - J.mtp[1])); // t along the tarsus
  const tarsal = ss(J.ankle[1] + 0.12, J.ankle[1] + 0.02, y);
  // skin of the thigh and shank
  const big = fbm3(p[0] * 13, p[1] * 7 + 2 * noise3(p[0] * 9, p[1] * 9, p[2] * 9), p[2] * 13, 3, 21), wq = Math.abs(noise3(p[0] * 30 + big, p[1] * 95 + 2 * big, p[2] * 30, 22)), fold = 1 - ss(0, 0.24, wq), wv = Math.abs(noise3(p[0] * 75, p[1] * 30, p[2] * 75, 23));
  const po = pores(p, 0.0165, 0.24), po2 = pores(p, 0.0085, 0.24), fine = leather(p, 0.0042), kn = ss(0.1, 0.02, Math.abs(y - J.ankle[1] - 0.01));
  const sk = [-0.0014 * fold * (0.4 + 0.6 * ss(0.3, -0.4, front)) - 0.0005 * (1 - ss(0, 0.2, wv)) + 0.0013 * po + 0.0004 * po2 + 0.00035 * fine, 0.02 + 0.14 * ss(0, 0.5, big), 0.5 - 0.16 * fold + 0.2 * big + 0.1 * po + 0.05 * (fine - 0.5), 0, 0.6 - 0.06 * fine];
  if (tarsal <= 0) return sk;
  // scales
  const [a, b, id] = voro(p[0] / 0.0066, p[1] / 0.0078, p[2] / 0.0066, 31), cell = ss(0.03, 0.3, b - a), ret = [0.0011 * cell + 0.0002 * fbm3(p[0] * 600, p[1] * 600, p[2] * 600, 2), 0.18, 0.44 + 0.12 * cell + 0.14 * (id - 0.5), 0.45, 0.62 - 0.12 * cell];
  const pitch = mix(0.0128, 0.0185, Math.sin(Math.PI * clamp(t))) , ang = Math.acos(clamp(front, -1, 1)) * (Math.cos(th) > 0 ? 1 : -1), wob = 0.0022 * noise3(ang * 1.5, y * 40, 3, 41) + ang * ang * 0.0016, yy = (y + wob) / 0.0158, n = Math.floor(yy), sf = yy - n, idn = noise3(n * 7.7, 1.5, 2, 43);
  const plate = scute(sf, 0.1), grain = fbm3(p[0] * 260, p[1] * 900, p[2] * 260, 3, 45), sc = [0.0019 * plate + 0.0007 * plate * (1 - sf) + 0.00025 * grain, 0.75 + 0.2 * idn, 0.36 + 0.2 * plate + 0.13 * idn + 0.12 * grain, 0.9, 0.43 + 0.14 * grain + 0.15 * (1 - plate)];
  void pitch; const fw = ss(0.95, 0.72, Math.abs(ang) + 0.06 * idn) * ss(J.ankle[1] - 0.005, J.ankle[1] - 0.04, y), edge = 1 - ss(0.0, 0.09, Math.abs(Math.abs(ang) - 0.84)) * (fw > 0.02 ? 1 : 0) * 0.5;
  const o = ret.map((v, i) => mix(v, sc[i], fw)); o[0] *= edge; o[2] -= (1 - edge) * 0.15;
  const cre = kn * (1 - ss(0, 0.25, Math.abs(noise3(p[0] * 20, p[1] * 130, p[2] * 20, 51)))) * (1 - fw); o[0] -= 0.0016 * cre; o[2] -= 0.12 * cre;
  return sk.map((v, i) => mix(v, o[i], tarsal));
}
function detToe(p, th, s, L, spec) {
  const up = -Math.sin(th), d = V.dot(V.sub(p, spec.o), spec.dir), clawk = ss(spec.claw - 0.003, spec.claw + 0.002, d);
  const [a, b, id] = voro(p[0] / 0.0055, p[1] / 0.0055, p[2] / 0.0055, 61), cell = ss(0.03, 0.32, b - a), pad = ss(-0.25, -0.7, up);
  const yy = (d + 0.002 * noise3(p[0] * 60, 0, p[2] * 60, 62)) / 0.0102, n = Math.floor(yy), sf = yy - n, idn = noise3(n * 5.1, 3, 1, 63), plate = scute(sf, 0.13), grain = fbm3(p[0] * 500, p[1] * 500, p[2] * 200, 3, 64), fw = ss(0.3, 0.55, up);
  const re = [0.0010 * cell, 0.2, 0.42 + 0.12 * cell + 0.14 * (id - 0.5) - 0.1 * pad, 0.5, 0.66], sc = [0.0016 * plate + 0.0005 * plate * (1 - sf), 0.65 + 0.2 * idn, 0.36 + 0.2 * plate + 0.12 * idn + 0.1 * grain, 0.9, 0.46 + 0.12 * grain], cl = [0.0004 * grain, 0.0, 0.03 + 0.10 * grain + 0.12 * ss(spec.claw + 0.01, spec.claw + 0.06, d), 1, 0.36 + 0.14 * grain];
  return re.map((v, i) => mix(mix(v, sc[i], fw), cl[i], clawk));
}
const detJaw = (p, th, s) => { const q = V.sub(p, HO), chip = fbm3(q[0] * 190, q[1] * 190, q[2] * 110, 4, 6), str = fbm3(q[0] * 620, q[1] * 620, q[2] * 24, 3, 8), inn = ss(0.75, 0.95, Math.sin(th)) * ss(0.118, 0.098, q[2]), k = ss(0.0, 0.03, q[2]), wear = ss(0.005, 0.0012, mouthY(q[2]) - q[1] + 0.0014 * chip) * (1 - inn) * k; return [0.00015 * chip + 0.00014 * str, clamp(0.26 * k + 0.32 * chip + 0.2 * str - 0.2 * wear + inn), 0.48 + 0.18 * chip + 0.18 * str + 0.14 * wear - 0.1 * inn, 0.7 * k, mix(0.46 + 0.2 * chip, 0.3, inn)]; };

// ---- lofting ----
const PART = [];
function loft(name, { path, s0, s1, spacing, segs, sdf, rect, det, weights, bend = 0.12, capA = false, capB = false, start = -Math.PI / 2, disp = 1, cls = [0, 0], dorsal }) {
  const S = []; for (let s = s0; s < s1;) { S.push(s); s += spacing(s); } S.push(s1); S.unshift(s0); S.push(s1);
  const R = S.length, C = segs + 1, P = new Float32Array(R * C * 3), N = new Float32Array(R * C * 3), D = new Float32Array(R * C), ok = [];
  for (let i = 0; i < R; i++) {
    const c = path.at(S[i]), T = path.tan(S[i]), X = V.norm(V.sub([1, 0, 0], V.mul(T, T[0]))), Y = dorsal ? V.norm(V.cross(X, T)) : V.cross(X, T);
    for (let j = 0; j < C; j++) {
      const th = start + (j % segs) / segs * Math.PI * 2, d = V.add(V.mul(X, Math.cos(th)), V.mul(Y, Math.sin(th))); let a = 0, b = bend, st = 0.0025, f0 = sdf(c); ok[i] = f0 < 0;
      if (f0 < 0) { for (let r = st; r <= bend; r += st) { if (sdf(V.mad(c, d, r)) > 0) { b = r; a = r - st; break; } a = r; } for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (sdf(V.mad(c, d, m)) > 0) b = m; else a = m; } } else b = 0; if (i === 0 || i === R - 1) b = 0;
      const p = V.mad(c, d, b), n = f0 < 0 && b > 0 ? grad(sdf, p) : V.mul(T, i ? 1 : -1), k = i * C + j; P.set(p, k * 3); N.set(n, k * 3); D[k] = b;
    }
  }
  if (name === 'head') for (let i = 0; i < R * C; i++) { const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], q = [Math.abs(p[0]) - EYE.c[0], p[1] - HO[1] - EYE.c[1], p[2] - HO[2] - EYE.c[2]], l = V.len(q); if (l > 0.056) continue; const a = V.dot(q, EYE.axis) / l, y = (q[1] - EYE.axis[1] * a * l) / l, sn = clamp(y / Math.sqrt(Math.max(1e-6, 1 - a * a)), -1, 1), cs = Math.sqrt(1 - sn * sn), op = Math.asin(Math.hypot(cs * LID.a, sn * (sn > 0 ? LID.u : LID.l)) / EYE.r), k = 1 - ss(op + 0.08, op + 0.26, Math.acos(clamp(a, -1, 1))); if (k > 0) { const w = mix(l, EYE.r - 0.003, k) / l; P[i * 3] = Math.sign(p[0]) * (EYE.c[0] + q[0] * w); P[i * 3 + 1] = HO[1] + EYE.c[1] + q[1] * w; P[i * 3 + 2] = HO[2] + EYE.c[2] + q[2] * w; } }
  const part = { name, R, C, S, P, N, rect, det, weights, start, cls, idx: [], capA, capB, disp };
  // outward displacement of the visible folds, then triangles
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const k = (i * C + j) * 3, p = [P[k], P[k + 1], P[k + 2]], th = start + (j % segs) / segs * Math.PI * 2, h = det(p, th, S[i])[0] * disp; P[k] += N[k] * h; P[k + 1] += N[k + 1] * h; P[k + 2] += N[k + 2] * h; }
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < segs; j++) { const a = i * C + j, b = a + 1, c = a + C, d = c + 1; part.idx.push(a, c, b, b, c, d); }
  PART.push(part); return part;
}
const headSpacing = (s) => s < 0.012 ? 0.0009 : s < HEAD_S + 0.01 ? 0.0017 : mix(0.0035, 0.0105, ss(HEAD_S, HEAD_S + 0.1, s));
export function buildSkin() {
  loft('head', { path: neckCurve, s0: 0.0012, s1: neckCurve.L - 0.03, spacing: headSpacing, segs: 128, sdf: sdSkull, rect: [0.002, 0.002, 0.498, 0.998], det: detHead, weights: (p, s) => neckWeights(s), cls: [0, 0] });
  const jy = (z) => mouthY(z) - 0.0002 - mix(0.0165, 0.0065, ss(0, 0.75, clamp((z + 0.02) / 0.153))) / 2, jp = catmull([0.1325, 0.12, 0.1, 0.075, 0.05, 0.025, 0, -0.03].map((z) => [0, HO[1] + jy(z), HO[2] + z]), 700);
  loft('jaw', { path: jp, s0: 0.0008, s1: jp.L - 0.002, spacing: (s) => (s < 0.012 ? 0.0012 : 0.004), segs: 40, sdf: sdJaw, rect: [0.842, 0.72, 0.998, 0.858], det: detJaw, weights: () => [[B.jaw, 1]], cls: [0, 0] });
  loft('legL', { path: legPath, s0: 0, s1: legPath.L, spacing: (s) => mix(0.009, 0.0036, ss(0.5, 0.68, s)), segs: 72, sdf: blended(sdLeg), rect: [0.502, 0.002, 0.838, 0.998], det: (p, th, s) => knuckle(p, detLeg(p, th, s)), weights: (p) => legWeights(p), bend: 0.24, start: Math.PI / 2, dorsal: true, cls: [1, 0], disp: 1.15 });
  const t3 = catmull([[J.mtp[0] - 0.012, 0.047, J.mtp[2] - 0.0275], [J.mtp[0] - 0.012, 0.04, J.mtp[2] + 0.02], [J.mtp[0] - 0.016, 0.03, J.mtp[2] + 0.1], [J.mtp[0] - 0.022, 0.0235, J.mtp[2] + 0.18], [J.mtp[0] - 0.025, 0.014, J.mtp[2] + 0.222], [J.mtp[0] - 0.027, 0.0075, J.mtp[2] + 0.2495]], 500), t4 = catmull([[J.mtp[0] + 0.012, 0.04, J.mtp[2] - 0.018], [J.mtp[0] + 0.016, 0.037, J.mtp[2] + 0.012], [J.mtp[0] + 0.036, 0.026, J.mtp[2] + 0.05], [J.mtp[0] + 0.054, 0.019, J.mtp[2] + 0.088], [J.mtp[0] + 0.066, 0.0165, J.mtp[2] + 0.118], [J.mtp[0] + 0.0747, 0.0088, J.mtp[2] + 0.1425]], 400);
  const o3 = [J.mtp[0] - 0.012, 0.03, J.mtp[2]], tw = (n, z) => (p) => { const k = ss(z - 0.02, z + 0.02, p[2]), h = shank(p), f = 1 - h; if (n === 3) return [[B.tarsusL, h], [B.toe3aL, f * (1 - k)], [B.toe3bL, f * k]]; const q = ss(0.012, 0.045, Math.hypot(p[0] - J.mtp[0], p[2] - J.mtp[2])); return [[B.tarsusL, h], [B.toe3aL, f * (1 - q)], [B.toe4L, f * q]]; };
  loft('toe3L', { path: t3, s0: 0.001, s1: t3.L - 0.0006, spacing: (s) => (s < 0.01 || s > t3.L - 0.02 ? 0.002 : 0.0045), segs: 44, sdf: blended(sdToe3), rect: [0.842, 0.002, 0.998, 0.498], det: (p, th, s) => knuckle(p, detToe(p, th, s, t3.L, { o: o3, dir: [0, 0, 1], claw: 0.196 })), weights: tw(3, J.mtp[2] + 0.1), start: -Math.PI / 2, cls: [1, 0] });
  const d4 = V.norm([0.45, 0, 1]);
  // toe 4 is modelled along its own axis: use a field sheared towards that axis
  const sd4 = blended(sdToe4), t4b = t4; void t4b;
  loft('toe4L', { path: catmull([[J.mtp[0] + 0.013, 0.044, J.mtp[2] - 0.0235], [J.mtp[0] + 0.02, 0.036, J.mtp[2] + 0.012], [J.mtp[0] + 0.034, 0.027, J.mtp[2] + 0.045], [J.mtp[0] + 0.05, 0.0215, J.mtp[2] + 0.08], [J.mtp[0] + 0.064, 0.0175, J.mtp[2] + 0.113], [J.mtp[0] + 0.0752, 0.0088, J.mtp[2] + 0.1415]], 400), s0: 0.001, s1: 0.1775, spacing: (s) => (s < 0.01 || s > 0.155 ? 0.002 : 0.0045), segs: 36, sdf: sd4, rect: [0.842, 0.502, 0.998, 0.718], det: (p, th, s) => knuckle(p, detToe(p, th, s, 0.17, { o: [J.mtp[0] + 0.014, 0.03, J.mtp[2]], dir: d4, claw: 0.128 })), weights: tw(4, 0), start: -Math.PI / 2, cls: [1, 0] });
  lids();
  const bp = catmull([[0, 1.36, 0.66], [0, 1.33, 0.4], [0, 1.31, 0], [0, 1.34, -0.4], [0, 1.27, -0.73]], 600), zero = () => [0, 0, 0.5, 0, 0.8];
  loft('body', { path: bp, s0: 0.02, s1: bp.L - 0.01, spacing: () => 0.05, segs: 32, sdf: sdBody, rect: [0.6, 0.02, 0.62, 0.04], det: zero, weights: (p) => { const k = ss(-0.5, -0.66, p[2]); return [[B.body, 1 - k], [B.tail1, k]]; }, bend: 0.4, disp: 0, cls: [0, 1] });
  const wp = catmull([J.shoulder, J.elbow, J.wrist, J.wtip], 400), sw = (p) => Math.min(cone(p, J.shoulder, J.elbow, 0.05, 0.036), cone(p, J.elbow, J.wrist, 0.036, 0.022), cone(p, J.wrist, J.wtip, 0.022, 0.012));
  loft('wingL', { path: wp, s0: 0, s1: wp.L, spacing: () => 0.03, segs: 12, sdf: sw, rect: [0.6, 0.02, 0.62, 0.04], det: zero, weights: (p, s) => wingW(s), bend: 0.1, disp: 0, cls: [0, 1], start: 0 });
  // mirror the paired parts
  for (const p of [...PART]) if (p.name.endsWith('L')) { const P = p.P.slice(), N = p.N.slice(); for (let i = 0; i < P.length; i += 3) { P[i] = -P[i]; N[i] = -N[i]; } const idx = []; for (let i = 0; i < p.idx.length; i += 3) idx.push(p.idx[i], p.idx[i + 2], p.idx[i + 1]); const w = p.weights; PART.push({ ...p, name: p.name.slice(0, -1) + 'R', P, N, idx, mirrored: true, weights: (q, s, a, b) => w([-q[0], q[1], q[2]], s, a, b).map(([bn, k]) => [B[BONES[bn].replace(/L$/, 'R')], k]) }); }
  return PART;
}
const e1 = V.len(V.sub(J.elbow, J.shoulder)), e2 = e1 + V.len(V.sub(J.wrist, J.elbow));
export const wingW = (s) => { const k = ss(e1 - 0.05, e1 + 0.05, s), m = ss(e2 - 0.04, e2 + 0.04, s); return [[B.wing0L, 1 - k], [B.wing1L, k * (1 - m)], [B.wing2L, k * m]]; };
// Eyelids: a ring of skin that hugs the eyeball. Upper half follows lidU, lower half lidL.
export const LID = { a: 0.0176, u: 0.0128, l: 0.0130 }; // half opening: length, above, below, metres on the eyeball
function lids() {
  const c = V.add(HO, EYE.c), ax = EYE.axis, up = V.norm(V.sub([0, 1, 0], V.mul(ax, ax[1]))), fw = V.cross(up, ax), seg = 72, rows = [[-0.0002, 0], [-0.0004, 0.0011], [0.0, 0.0019], [0.0009, 0.0024], [0.0022, 0.0025], [0.0036, 0.0024], [0.0052, 0.0022], [0.0068, 0.002], [0.0086, 0.0018]].map(([d, h]) => [d / 0.0285, EYE.r + h]); // [distance out from the rim, radius]
  const R = rows.length, C = seg + 1, P = new Float32Array(R * C * 3), N = new Float32Array(R * C * 3), W = []; const f = V.dot(fw, [0, 0, 1]) > 0 ? fw : V.mul(fw, -1);
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
    const th = (j % seg) / seg * Math.PI * 2, co = Math.cos(th), si = Math.sin(th), tilt = -0.0016 * co, rx = LID.a + (si < 0 ? 0 : 0), ry = si > 0 ? LID.u : LID.l, px = co * rx, py = si * ry + tilt, r = rows[i][1] + 0.00022 * Math.sin(th * 9 + i) * (i > 4 ? 1 : 0), m = Math.hypot(px, py), g = Math.asin(Math.min(0.995, m / EYE.r)) + rows[i][0];
    const d = V.add(V.mul(ax, Math.cos(g)), V.mul(V.add(V.mul(f, px / m), V.mul(up, py / m)), Math.sin(g))); let rr = r - (i === 4 && si > 0 ? 0.0009 * si : 0); // fold of the upper lid
    if (i > 3) { let lo = EYE.r * 0.9, hi = 0.05; for (let k = 0; k < 16; k++) { const md = (lo + hi) / 2; if (sdHead(V.mad(c, d, md)) > 0) hi = md; else lo = md; } rr = mix(rr, lo + (i === R - 1 ? -0.0007 : 0.00025), ss(3, 6, i)); } // the skin runs on into the head, no ring
    P.set(V.mad(c, d, rr), (i * C + j) * 3); W.push([i, si]);
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const g = (a, b) => { const k = (clamp(a, 0, R - 1) * C + ((b + seg) % seg)) * 3; return [P[k], P[k + 1], P[k + 2]]; }, k = (i * C + j) * 3, n = V.norm(V.cross(V.sub(g(i + 1, j), g(i - 1, j)), V.sub(g(i, j + 1), g(i, j - 1)))), out = V.sub(g(i, j), c); N.set(V.dot(n, out) + (i < 1 ? 1 : 0) < 0 ? V.mul(n, -1) : n, k); }
  const idx = []; for (let i = 0; i < R - 1; i++) for (let j = 0; j < seg; j++) { const a = i * C + j, b = a + 1, e = a + C, d = e + 1, A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], Bq = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], E = [P[e * 3], P[e * 3 + 1], P[e * 3 + 2]], n = V.cross(V.sub(Bq, A), V.sub(E, A)); V.dot(n, V.sub(A, c)) + (i < 2 ? 1e-9 : 0) > 0 ? idx.push(a, b, e, b, d, e) : idx.push(a, e, b, b, e, d); }
  const det = (p, th, s) => { const e = s * (rows.length - 1), li = 1 - ss(1.6, 4.6, e), wr = Math.abs(noise3(Math.cos(th) * 3, Math.sin(th) * 3, e * 1.4, 71)); const cr = Math.abs(noise3(Math.cos(th) * 6, Math.sin(th) * 6, 5, 72)), cw = (1 - ss(0, 0.35, cr)) * (1 - li); const o = [-0.0005 * (1 - ss(0, 0.3, wr)) * (1 - li) - 0.0003 * cw, 0.02 + 0.02 * li, 0.42 - 0.42 * li - 0.2 * (1 - ss(0, 0.25, wr)) - 0.12 * cw, 0, 0.56 - 0.26 * li], hd = detHead(p, 0, 0), ko = ss(3.4, 6.5, e); return o.map((v, i) => mix(v, hd[i], ko)); };
  PART.push({ name: 'lidL', R, C, S: rows.map((_, i) => i / (R - 1)), P, N, idx, rect: [0.842, 0.862, 0.998, 0.998], det, start: 0, cls: [0, 0], lid: true, weights: (p, s, i, j) => { const si = Math.sin((j % seg) / seg * Math.PI * 2), w = (1 - ss(1, 8, i)) * ss(0.0, 0.55, Math.abs(si)); return [[si > 0 ? B.lidUL : B.lidLL, w], [B.head, 1 - w]]; } });
}
const bodyEnv = (p) => { const d = sdBody(p) - 0.055; return d; }, sdAll = (p) => { const q = [Math.abs(p[0]), p[1], p[2]]; let d = p[1] > 1.2 ? Math.min(sdSkull(p)) : 9; if (p[1] < 1.45) d = Math.min(d, sdLeg(q)); if (p[1] < 0.15) d = Math.min(d, sdToe3(q), sdToe4(q)); return Math.min(d, bodyEnv(p)); };
export function ao(p, n) { let o = 0, w = 0; for (const h of [0.008, 0.02, 0.045, 0.09, 0.16]) { const k = 1 / (1 + h * 14); o += k * clamp((h - sdAll(V.mad(p, n, h))) / h, 0, 1); w += k; } return clamp(1 - 0.95 * o / w); }
export function thickness(p, n) { let c = 0; for (const h of [0.004, 0.01, 0.02, 0.035, 0.055]) c += sdAll(V.mad(p, n, -h)) > -0.001 ? 1 : 0; return c / 5; } // 1 thin .. 0 thick

export function skinAtlas(size) { // -> { nr: RGB normal.xy + roughness, col: RGB flush, tone, keratin }
  const Ht = new Float32Array(size * size), col = new Uint8Array(size * size * 3).fill(128), rough = new Uint8Array(size * size).fill(150), nr = new Uint8Array(size * size * 3); for (let i = 0; i < nr.length; i += 3) { nr[i] = nr[i + 1] = 128; nr[i + 2] = 150; }
  for (const pt of PART) {
    if (pt.mirrored || pt.cls[1]) continue; const [u0, v0, u1, v1] = pt.rect, x0 = Math.floor(u0 * size) - 2, x1 = Math.ceil(u1 * size) + 2, y0 = Math.floor(v0 * size) - 2, y1 = Math.ceil(v1 * size) + 2, { R, C, P } = pt, W = x1 - x0, HH = y1 - y0, pos = new Float32Array(W * HH * 3), h = new Float32Array(W * HH), seg = C - 1;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const u = (((x + 0.5) / size - u0) / (u1 - u0)), v = clamp(((y + 0.5) / size - v0) / (v1 - v0)), fu = ((u % 1 + 1) % 1) * seg, fv = v * (R - 1), j = Math.min(seg - 1, Math.floor(fu)), i = Math.min(R - 2, Math.floor(fv)), a = fu - j, b = fv - i, k = (i * C + j) * 3, p = [0, 1, 2].map((c) => mix(mix(P[k + c], P[k + 3 + c], a), mix(P[k + C * 3 + c], P[k + C * 3 + 3 + c], a), b));
      const o = pt.det(p, pt.start + ((u % 1 + 1) % 1) * Math.PI * 2, mix(pt.S[i], pt.S[i + 1], b)), q = (y - y0) * W + x - x0; pos.set(p, q * 3); h[q] = o[0]; if (x < 0 || y < 0 || x >= size || y >= size) continue; const t = y * size + x; col[t * 3] = clamp(o[1]) * 255; col[t * 3 + 1] = clamp(o[2]) * 255; col[t * 3 + 2] = clamp(o[3]) * 255; rough[t] = clamp(o[4]) * 255;
    }
    for (let y = 1; y < HH - 1; y++) for (let x = 1; x < W - 1; x++) { const q = y * W + x, X = x + x0, Y = y + y0; if (X < 0 || Y < 0 || X >= size || Y >= size) continue; const L = (a, b) => Math.max(5e-5, Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2])), dx = clamp((h[q + 1] - h[q - 1]) / L(q + 1, q - 1), -1.6, 1.6), dy = clamp((h[q + W] - h[q - W]) / L(q + W, q - W), -1.6, 1.6), l = Math.hypot(dx, dy, 1), t = (Y * size + X) * 3; nr[t] = (-dx / l * 0.5 + 0.5) * 255; nr[t + 1] = (-dy / l * 0.5 + 0.5) * 255; nr[t + 2] = rough[Y * size + X]; }
  }
  return { nr, col };
}
