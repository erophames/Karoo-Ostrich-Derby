// Feather cards on the body, wings, tail, neck collar, neck bristles, crown wisps, lashes. Plus the feather texture atlas.
import { V, clamp, mix, ss, rng, noise3, fbm3, J, HO, EYE, neckCurve, HEAD_S, sdBody, sdNeck, sdSkull, sdLeg, smin, grad } from './shape.mjs';
import { B, BASE_S, neckWeights, wingW, legWeights, LID } from './skin.mjs';
const G = [0, -1, 0], onBody = (p) => smin(sdBody(p), sdNeck(p), 0.05);
export const CLOTH = { z0: -0.17, z1: 0.235, a: 1.28 }; // saddle cloth: fore-aft range and half angle from the top
export const underCloth = (p, d) => { for (const t of [0.02, 0.05, 0.08, 0.11, 0.14, 0.17, 0.2, 0.23, 0.26]) if (clothInside(V.mad(p, d, t), 0.01)) return true; return false; };
export function clothInside(p, m = 0) { const a = Math.abs(Math.atan2(p[0], p[1] - 1.3)); const z = p[2] + 0.02 * Math.min(1, a / CLOTH.a) ** 3; return z > CLOTH.z0 + m && z < CLOTH.z1 - m && a < CLOTH.a - m * 3; }
const CELLS = 4, ROWS = 2; export const cellRect = (c) => { if (c > 6) return c === 7 ? [0.753, 0.502, 0.872, 0.998] : [0.878, 0.502, 0.997, 0.998]; /* 7: fine hairs, 8: one thick lash */ const x = c % CELLS, y = Math.floor(c / CELLS); return [x / CELLS + 0.002, y / ROWS + 0.002, (x + 1) / CELLS - 0.002, (y + 1) / ROWS - 0.002]; };

function flowAt(p, n) { // direction plumes lie in on the body
  const side = ss(0.05, 0.3, Math.abs(n[0])), low = ss(1.45, 1.05, p[1]), chest = ss(0.3, 0.55, p[2]), rear = ss(-0.3, -0.6, p[2]);
  const want = [n[0] * 0.15, -(0.3 + 0.55 * side + 0.8 * low + 0.5 * chest + 0.2 * rear), -1 + 0.35 * low + 0.25 * chest]; const d = V.sub(want, V.mul(n, V.dot(want, n))); return V.norm(d);
}
const sdPl = (p) => { const b = sdBody(p); if (Math.abs(b) > 0.25 && b < 0 || p[1] > 1.3 || p[1] < 0.9 || p[2] < -0.3) return b; const q = [Math.abs(p[0]), p[1], p[2]]; return smin(b, sdLeg(q) + 0.35 * ss(1.09, 1.0, p[1]), 0.03); };
function scatterBody(count, r0, rnd) { // dart throwing on the body field
  const pts = [], cell = new Map(), key = (p) => p.map((v) => Math.floor(v / 0.06)).join();
  for (let tries = 0; tries < 70000 && pts.length < count; tries++) {
    const z = mix(-0.74, 0.62, rnd()), a = rnd() * Math.PI * 2, c = [0, z > 0 ? 1.305 : 1.33, z], d = [Math.cos(a), Math.sin(a), 0]; let lo = 0, hi = 0.45; if (sdBody(c) > 0) continue; for (let i = 0; i < 11; i++) { const m = (lo + hi) / 2; if (sdPl(V.mad(c, d, m)) > 0) hi = m; else lo = m; }
    const p = V.mad(c, d, lo); if (rnd() > lo / 0.3) continue;
    if (sdNeck(p) < 0.012 && p[2] > 0.47) continue; const q = [Math.abs(p[0]), p[1], p[2]]; void q;
    const r = r0 * (1 + 0.4 * ss(1.12, 1.05, p[1])) * (1 - 0.2 * ss(0.35, 0.6, p[2])); let ok = true; const k = p.map((v) => Math.floor(v / 0.06)); for (let i = -1; i < 2 && ok; i++) for (let j = -1; j < 2 && ok; j++) for (let l = -1; l < 2 && ok; l++) for (const o of cell.get([k[0] + i, k[1] + j, k[2] + l].join()) || []) if (V.len(V.sub(o, p)) < r) { ok = false; break; }
    if (!ok) continue; const n = grad(sdPl, p, 0.004); pts.push([p, n]); const kk = key(p); cell.has(kk) ? cell.get(kk).push(p) : cell.set(kk, [p]);
  } return pts;
}
export function buildFeathers(L3) { const far = L3 > 2, lod = Math.min(2, L3); // 0 near .. 2 far, 3 = very far version for instancing
  const rnd = rng(77 + L3), M = { pos: [], nor: [], uv: [], si: [], sw: [], flow: [], fx: [], idx: [], soft: [], wild: [], near: [] }, R = (a, b) => a + (b - a) * rnd(), LW = [1, 1.5, 1.95, 2.9][L3], LN = [1, 0.42, 0.2, 0.075][L3];
  const stats = {}; let group = '';
  function card({ p, n, dir, len, width, lift = 0.35, droop = 1.2, curl = 0, roll = 0, cup = 0.16, cell = 0, cls = 0, w, segs = 4, across = 2, keep = null, press = 0, tone = null, sink = 0.006, flex = 1, near = false, ao0 = 0.25, bend = 0.6, taper = 0, soft = false, wild = false }) {
    if (lod === 1) { segs = Math.max(1, Math.ceil(segs * 0.62)); across = 1; } if (lod === 2) { segs = Math.min(2, segs); across = 1; }
    let d = V.norm(V.add(V.mul(dir, Math.cos(lift)), V.mul(n, Math.sin(lift)))), c = V.mad(p, n, -sink); const [u0, v0, u1, v1] = cellRect(cell), base = M.pos.length / 3, ds = len / segs, rn = rnd(), tn = tone ?? rnd(), flip = rnd() < 0.5;
    let side = V.norm(V.cross(d, n)); side = V.rot(side, d, roll); const C = across + 1;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; let cn = V.norm(V.cross(side, d)); if (V.dot(cn, n) < 0) cn = V.mul(cn, -1);
      const wd = width * (1 - taper * t);
      for (let j = 0; j < C; j++) {
        const e = j / (C - 1) * 2 - 1, q = V.add(V.mad(c, side, e * wd * 0.5), V.mul(cn, -Math.abs(e) * cup * wd)); const nn = V.norm(V.add(V.add(V.mul(n, bend), V.mul(cn, 1 - bend)), V.add(V.mul(side, e * 0.45), V.mul(d, 0.25 * t))));
        M.pos.push(...q); M.nor.push(...nn); M.uv.push(mix(u0, u1, flip ? 1 - j / (C - 1) : j / (C - 1)), mix(v0, v1, t)); M.flow.push(d[0], d[1], d[2], Math.min(1, len * t * t / 0.5 * flex)); M.fx.push(cls / 3, rn, mix(ao0, 1, ss(0, 0.75, t)), tn);
        const ww = typeof w === 'function' ? w(q, t) : w; const s = ww.slice().sort((a, b) => b[1] - a[1]).slice(0, 4); let sum = 0; for (const x of s) sum += x[1]; for (let k = 0; k < 4; k++) { M.si.push(s[k]?.[0] ?? 0); M.sw.push((s[k]?.[1] ?? 0) / sum); }
      }
      if (i === segs) break;
      d = V.norm(V.add(d, V.mul(G, droop * ds * (1 - Math.abs(d[1]) * 0.6)))); if (curl) d = V.rot(d, side, curl * ds * (0.4 + 1.6 * t)); let nx = V.mad(c, d, ds);
      if (keep) { const h = keep(nx), want = 0.008 + press * t; if (h < want) { const g = grad(keep, nx, 0.004); nx = V.mad(nx, g, Math.min(0.09, want - h)); d = V.norm(V.sub(nx, c)); nx = V.mad(c, d, ds); } }
      side = V.norm(V.sub(side, V.mul(d, V.dot(side, d)))); c = nx;
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < across; j++) { const a = base + i * C + j; (near ? M.near : wild ? M.wild : soft ? M.soft : M.idx).push(a, a + 1, a + C, a + 1, a + C + 1, a + C); } stats[group] = (stats[group] || 0) + segs * across * 2;
  }
  const wBody = (p) => { const k = ss(-0.48, -0.66, p[2]); return [[B.body, 1 - k], [B.tail1, k]]; };
  const thighW = (p0) => (p, t) => { const q = [Math.abs(p[0]), p[1], p[2]], near = ss(0.09, 0.0, sdLeg(q)) * ss(0.95, 0.65, p0[1] - 0.3), s = p[0] > 0 ? 'L' : 'R', k = 0.85 * near * (0.6 + 0.4 * t); return [[B.body, 1 - k], [B['femur' + s], k * 0.6], [B['tibia' + s], k * 0.4]]; };
  // ---- body plumes
  group = 'body'; const pts = scatterBody(Math.round(2600 * LN), 0.0238 * (lod ? [1, 1.52, 2.15, 3.5][L3] : 1), rnd);
  for (const [p, n] of pts) {
    const back = ss(0.2, 0.9, n[1]), belly = ss(0.45, 0.95, -n[1]), chest = ss(0.3, 0.6, p[2]), rump = ss(-0.25, -0.6, p[2]), hem = ss(1.24, 1.08, p[1]) * (1 - belly); const bare = clothInside(p, 0.03); // bare: under the race cloth, only wild birds have plumes there
    const under = underCloth(p, flowAt(p, n)), dir0 = flowAt(p, n), yaw = R(-0.38, 0.38), dir = V.rot(dir0, n, yaw);
    let len = mix(0.2, 0.14, chest) * R(0.75, 1.25); len = mix(len, R(0.2, 0.27), Math.max(rump * 0.8, hem * 0.75)); len *= 1 - 0.45 * belly; if (under || bare) card({ p, n, dir, len: len * R(0.8, 1), width: len * R(0.52, 0.7) * LW, bend: 0.8, lift: R(0.08, 0.26), droop: R(1.2, 3), curl: R(-1.4, 1.6), roll: R(-0.5, 0.5), cup: R(0.1, 0.2), cell: Math.floor(rnd() * 3), cls: 0, w: wBody(p), keep: sdPl, press: 0.02 + 0.03 * rnd(), segs: 3, across: 2, ao0: 0.12, wild: true }); if (bare) continue; if (under) { let L = 0; while (L < 0.27 && !clothInside(V.mad(p, dir0, L), 0.0)) L += 0.01; len = Math.min(len, L + 0.028); if (len < 0.035) continue; }
    const top = back * ss(0.1, -0.2, p[2]), wild = rnd() < mix(0.17, 0.42, lod ? 0 : top) && !under, keep = sdPl; // loose airy feathers break the outline of the back
    card({ p, n, dir, len: len * (wild ? 1.12 : 1), width: len * R(0.56, 0.78) * LW, bend: 0.8, lift: under ? 0.02 : (R(0.16, 0.42) + (wild ? 0.3 : 0) - 0.1 * back) * (1 - 0.45 * top), droop: R(1.2, 3.2) + 1.5 * hem + 2 * top, curl: R(-1.6, 2.2) * (wild ? 2 : 1), roll: R(-0.5, 0.5), cup: R(0.1, 0.24), cell: wild && !lod && rnd() < 0.4 + 0.5 * top ? 3 : Math.floor(rnd() * 3), cls: 0, w: thighW(p), keep, press: under ? 0.004 : 0.045 * rnd() + 0.012, segs: under ? 2 : len > 0.2 ? 4 : 3, across: under ? 1 : 2, ao0: 0.12, soft: !under && (wild || len > 0.15) });
  }
  if (lod < 2) { group = 'stray'; const ns = lod ? 110 : 420; for (let i = 0; i < ns; i++) { // thin single filaments that break up the outline
    const [p, n] = pts[Math.floor(rnd() * pts.length)]; if (clothInside(p, -0.05) || underCloth(p, flowAt(p, n))) continue; const dir = V.rot(flowAt(p, n), n, R(-0.8, 0.8)), len = R(0.16, 0.3);
    card({ p: V.mad(p, n, 0.03), n, dir, len, width: len * R(0.5, 0.8), lift: R(0.3, 0.85), droop: R(2, 7), curl: R(-5, 6), roll: R(-1.2, 1.2), cell: 3, cls: 0, w: thighW(p), segs: 3, across: 1, bend: 0.7, ao0: 0.6, soft: true }); } }
  // ---- collar where the bare neck starts
  group = 'collar'; const nc = Math.round((lod ? 400 : 520) * LN); for (let i = 0; i < nc; i++) {
    const f = Math.pow((i + rnd()) / nc, 0.8), a = R(0, Math.PI * 2), s = BASE_S - 0.085 + 0.24 * f + 0.02 * Math.sin(a * 3 + 1) + 0.012 * Math.sin(a * 7), c = neckCurve.at(s), T = neckCurve.tan(s), X = [1, 0, 0], Y = V.cross(X, T), d = V.add(V.mul(X, Math.cos(a)), V.mul(Y, Math.sin(a))); let lo = 0, hi = 0.3; if (onBody(c) > 0) continue; for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (onBody(V.mad(c, d, m)) > 0) hi = m; else lo = m; } if (lo > 0.24) continue;
    const p = V.mad(c, d, lo), n = grad(onBody, p, 0.004), tz = V.norm(V.sub(T, V.mul(n, V.dot(T, n)))), dir = V.rot(tz, n, R(-0.35, 0.35)), len = mix(0.045, 0.13, ss(0, 0.6, f)) * R(0.8, 1.25);
    card({ p, n, dir, len, width: len * R(0.55, 0.85) * LW, lift: R(0.06, 0.42), droop: R(1, 4), curl: R(-4, 5), roll: R(-0.9, 0.9), cell: !lod && rnd() < 0.3 ? 3 : Math.floor(rnd() * 3), cls: 0, w: neckWeights(s), keep: onBody, press: 0.02, segs: 2, across: 2, ao0: 0.25, soft: true });
  }
  // ---- wings (left, then mirrored)
  for (const S of [1, -1]) {
    const sd = S > 0 ? 0 : 3, Wt = (s) => wingW(s).map(([b, k]) => [b + sd, k]), mir = (v) => [v[0] * S, v[1], v[2]], P = [J.shoulder, J.elbow, J.wrist, J.wtip], L = [0]; for (let i = 1; i < 4; i++) L.push(L[i - 1] + V.len(V.sub(P[i], P[i - 1])));
    const at = (s) => { let i = 0; while (i < 2 && s > L[i + 1]) i++; return V.lerp(P[i], P[i + 1], clamp((s - L[i]) / (L[i + 1] - L[i]))); }, keep = (q) => sdBody(q) - 0.035;
    group = 'plumes'; const rows = [[26, 0.40, 0.0, 1], [26, 0.33, 0.014, 1], [24, 0.25, 0.028, 1], [16, 0.17, 0.036, 1]]; // white wing plumes in three layers
    for (const [cnt, ln, off] of rows) { const m = Math.max(3, Math.round(cnt * mix(1, LN, 0.75))); for (let i = 0; i < m; i++) {
      const f = (i + R(0.1, 0.9)) / m, s = mix(L[1] * 0.4, L[3], Math.pow(f, 0.85)), p = V.add(at(s), [off + R(-0.008, 0.012), R(-0.02, 0.01), 0]), dir = V.norm([R(-0.02, 0.2), mix(-1.0, -0.5, f * f) + R(-0.14, 0.14), mix(-0.22, -0.9, f * f) + R(-0.16, 0.16)]), len = ln * mix(0.78, 1.1, f) * R(0.86, 1.14);
      card({ p: mir(p), n: mir(V.norm([0.92, 0.3, 0.05])), dir: mir(dir), len, width: Math.max(0.1, len * R(0.40, 0.54)) * mix(1, LW, 0.6), bend: 0.45, lift: R(0.0, 0.3), droop: R(1.6, 5.0), curl: R(-3, 5.5), roll: R(-0.7, 0.7), cup: R(0.1, 0.22), cell: rnd() < 0.5 ? 4 : 5, cls: 3, w: Wt(s), keep: (q) => keep([q[0], q[1], q[2]]), press: 0.03, segs: 5, across: 2, ao0: 0.35, soft: true }); } }
    group = 'coverts'; const mc = Math.round(130 * LN); for (let i = 0; i < mc; i++) {
      const s = L[3] * Math.pow(rnd(), 0.85) * 0.93, up = R(-1, 1), p = V.add(at(s), [0.012 + 0.02 * (1 - up * up), 0.045 * up, 0.0]), n = V.norm([1, 0.75 * up, 0.0]), dir = V.norm([0, -0.62 + R(-0.25, 0.25), -0.75 + R(-0.2, 0.2)]), len = R(0.14, 0.215); if (clothInside(p, -0.03)) continue;
      card({ p: mir(p), n: mir(n), dir: mir(dir), len, width: len * R(0.46, 0.6) * LW, lift: R(0.12, 0.4), droop: R(1, 3), curl: R(-1.5, 2.5), roll: R(-0.5, 0.5), cell: Math.floor(rnd() * 3), cls: 0, w: Wt(s), keep, press: 0.03, segs: 3, across: 2, ao0: 0.15 }); }
  }
  // ---- tail: a drooping bush
  group = 'tail'; const mt = Math.round(125 * mix(1, LN, 0.8)); for (let i = 0; i < mt; i++) {
    const a = R(-1, 1), layer = rnd(), f = rnd(), p = V.add(V.lerp([0, 1.41, -0.56], [0, 1.27, -0.7], f), [a * 0.075, R(-0.02, 0.02) - 0.03 * a * a, 0]), dir = V.norm([a * 0.42 + R(-0.12, 0.12), mix(0.1, -0.75, f) + R(-0.2, 0.2), -1]), n = V.norm([a * 0.7, 0.8, -0.25 * f]), len = R(0.18, 0.38), k = ss(0.1, 0.9, f);
    card({ p, n, dir, len, width: len * R(0.42, 0.6) * mix(1, LW, 0.6), bend: 0.45, lift: R(-0.1, 0.45), droop: R(3.5, 8), curl: R(-3.5, 3.5), roll: R(-0.8, 0.8), cup: R(0.12, 0.26), cell: rnd() < 0.4 ? 6 : 4 + (rnd() < 0.5), cls: 3, tone: layer * 0.75, w: [[B.tail1, 1 - k], [B.tail2, k]], segs: 5, across: 2, ao0: 0.3, soft: true }); }
  // ---- hair on head and neck, drawn only close to the camera: dark bristles on crown and nape, short pale down that shows at the outline
  if (lod < 2) {
    const onSkin = (s, a) => { const c = neckCurve.at(s), T = neckCurve.tan(s), X = [1, 0, 0], Y = V.cross(X, T), d = V.add(V.mul(X, Math.cos(a)), V.mul(Y, Math.sin(a))); let lo = 0, hi = 0.12; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (sdSkull(V.mad(c, d, m)) > 0) hi = m; else lo = m; }
      const p = V.mad(c, d, lo), n = grad(sdSkull, p); if (lo > 0.1 || V.len(V.sub([Math.abs(p[0]), p[1], p[2]], V.add(HO, EYE.c))) < 0.0335) return null; return { p, n, T: V.norm(V.sub(T, V.mul(n, V.dot(T, n)))), q: V.sub(p, HO) }; };
    group = 'bristle'; const nb = lod ? 60 : 1250; for (let i = 0; i < nb; i++) { const f = rnd(), s = mix(HEAD_S - 0.080, HEAD_S + 0.10, f), a = Math.PI / 2 + R(-1, 1) * mix(1.15, 0.8, f), k = onSkin(s, a); if (!k || k.q[2] > 0.026) continue; const cr = 1 - ss(0.38, 0.55, f);
      const len = mix(R(0.012, 0.026), R(0.007, 0.017), cr) * (rnd() < 0.12 ? 1.3 : 1);
      card({ ...k, dir: V.rot(k.T, k.n, R(-0.5, 0.5)), len, width: lod ? 0.0035 : R(0.0006, 0.0010), lift: R(0.2, 0.85), droop: R(-3, 12), curl: R(-30, 42), roll: R(-1.5, 1.5), cup: 0, sink: 0.0005, flex: 3, near: !lod, cell: 8, cls: 1, tone: R(0.3, 1), w: neckWeights(s), segs: 2, across: 1, ao0: 0.9, bend: 0.7 }); }
    if (!lod) { group = 'down'; for (let i = 0; i < 2800; i++) { // little fins that stand along the neck: rooted in the skin, seen from the side at the outline, edge-on elsewhere
      const f = rnd(), s = f < 0.16 ? mix(HEAD_S - 0.07, HEAD_S, rnd()) : mix(HEAD_S, BASE_S + 0.02, Math.pow(rnd(), 1.25)), a = rnd() * Math.PI * 2, k = onSkin(s, a); if (!k || k.q[2] > 0.028) continue; const head = s < HEAD_S; if (head && k.q[1] > 0.02) continue;
      const T = V.rot(k.T, k.n, R(-0.55, 0.55)), len = head ? R(0.0025, 0.005) : R(0.006, 0.0125) * mix(0.7, 1.25, ss(HEAD_S, HEAD_S + 0.4, s)), w = R(0.010, 0.016), lean = R(0.7, 1.7), segs = len > 0.0065 ? 2 : 1, [u0, v0, u1, v1] = cellRect(7), base = M.pos.length / 3, rn = rnd(), flip = rnd() < 0.5, ww = neckWeights(s), side = V.norm(V.cross(k.T, k.n)), sl = R(-0.25, 0.25);
      for (let r = 0; r <= segs; r++) { const t = r / segs, up = Math.sin(t * 1.25) * 0.8, back = lean * t * t * 0.75 + 0.25 * t, dd = V.norm(V.add(V.mul(k.n, 0.7), V.mul(T, 0.4 + lean * t))); for (let j = 0; j < 2; j++) { let p = V.mad(k.p, T, (j - 0.5) * w * (1 - 0.15 * t)); p = V.mad(V.mad(V.mad(p, k.n, len * up - 0.0006), T, len * back), side, sl * len * t); M.pos.push(...p); M.nor.push(...V.norm(V.add(k.n, V.mul(side, sl)))); M.uv.push(mix(u0, u1, flip ? 1 - j : j), mix(v0, v1, t)); M.flow.push(...dd, Math.min(1, len * t * t)); M.fx.push(2 / 3, rn, mix(0.85, 1, t), rnd()); for (let q = 0; q < 4; q++) { M.si.push(ww[q]?.[0] ?? 0); M.sw.push(ww[q]?.[1] ?? 0); } } }
      for (let r = 0; r < segs; r++) { const b = base + r * 2; M.near.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } stats.down = (stats.down || 0) + segs * 2; } }
    group = 'lash'; const c = V.add(HO, EYE.c), ax = EYE.axis, up = V.norm(V.sub([0, 1, 0], V.mul(ax, ax[1]))), f0 = V.cross(up, ax), f = f0[2] > 0 ? f0 : V.mul(f0, -1), nl = lod ? 16 : 92;
    for (const S of [1, -1]) for (let i = 0; i < nl; i++) { const row = i % 2, th = mix(0.10, 3.04, (i + R(0.2, 0.8)) / nl), px = Math.cos(th) * LID.a, py = Math.sin(th) * LID.u - 0.0016 * Math.cos(th), r = EYE.r + (row ? 0.0024 : 0.0016), m = Math.hypot(px, py), g = Math.asin(m / EYE.r) + (row ? 0.05 : 0.015) + R(0, 0.03), q = V.mad(c, V.add(V.mul(ax, Math.cos(g)), V.mul(V.add(V.mul(f, px / m), V.mul(up, py / m)), Math.sin(g))), r), mm = (v) => [v[0] * S, v[1], v[2]];
      const out = V.norm(V.add(V.mul(ax, 1), V.add(V.mul(f, Math.cos(th) * 0.8 + R(-0.14, 0.14)), V.mul(up, 0.42 + 0.2 * row)))), wl = ss(0, 0.55, Math.sin(th)); card({ p: mm(q), n: mm(up), dir: mm(out), len: R(0.017, 0.027) * (0.6 + 0.4 * Math.sin(th)), width: 0.0040 * (lod ? 1.8 : 1), tone: 0, lift: R(-0.1, 0.1), droop: R(4, 12), curl: R(4, 16), roll: R(-0.4, 0.4), cup: 0, cell: 8, cls: 1, w: [[S > 0 ? B.lidUL : B.lidUR, wl], [B.head, 1 - wl]], segs: 3, across: 1, ao0: 1, bend: 0.5 }); }
  }
  return { ...M, stats };
}

// ---- texture: R alpha, G strand tone/height, B strand angle relative to the shaft (0.5 = along the feather)
export function featherAtlas(size) {
  const W = size / CELLS, Hh = size / ROWS, k = W / 512, out = new Uint8Array(size * size * 3); const rnd = rng(5), R = (a, b) => a + (b - a) * rnd();
  for (let c = 0; c < 8; c++) {
    const A = new Float32Array(W * Hh), D = new Float32Array(W * Hh).fill(0.35), F = new Float32Array(W * Hh);
    const dab = (x, y, r, a, tone, ang) => { const x0 = Math.max(2, Math.floor(x - r * 2)), x1 = Math.min(W - 3, Math.ceil(x + r * 2)), y0 = Math.max(2, Math.floor(y - r * 2)), y1 = Math.min(Hh - 3, Math.ceil(y + r * 2)); for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const d = ((i - x) ** 2 + (j - y) ** 2) / (r * r), g = a * Math.exp(-d * 1.6); if (g < 0.01) continue; const q = j * W + i; A[q] = A[q] + (1 - A[q]) * g; const m = Math.min(1, g * 1.4); D[q] += (tone - D[q]) * m; F[q] += (ang - F[q]) * m; } };
    const stroke = (x, y, ang, len, r0, r1, a, tone, bendF, fuzz) => { const st = 1.1 * k, n = Math.max(2, Math.round(len / st)); for (let i = 0; i < n; i++) { const t = i / n; ang = bendF ? bendF(ang, t, st) : ang; x += Math.sin(ang) * st; y += Math.cos(ang) * st; dab(x, y, mix(r0, r1, t), a, tone, ang); if (fuzz && i % 3 === 0) for (const s of [-1, 1]) if (rnd() < 0.8) { const fl = fuzz * k * R(0.5, 1.3) * (1 - 0.5 * t); let fx = x, fy = y; const fa = ang + s * R(0.5, 1.1), fs = 1.3 * k, fn = fl / fs; for (let q = 0; q < fn; q++) { fx += Math.sin(fa) * fs; fy += Math.cos(fa) * fs; dab(fx, fy, 0.75 * k, 0.42 * (1 - q / fn * 0.7), tone * 0.92, fa); } } } };
    if (c === 7) { for (let i = 0; i < 8; i++) { const cv = R(-0.8, 0.8) / Hh; stroke(W * 0.25 + (i - 3.5) / 8 * 0.4 * W, 3, R(-0.09, 0.09), Hh * R(0.45, 0.95), 5.5 * k, 1.8 * k, 0.95, R(0.5, 1), (a, t, s) => a + cv * s, 0); } stroke(W * 0.75, 2, 0, Hh * 0.96, 62 * k, 13 * k, 1, 0.7, null, 0); }
    else {
      const big = c >= 4, loose = [1.15, 1, 1.35, 1.8, 1.1, 1.35, 1.5][c], barbs = c === 3 ? 34 : big ? 185 : 150, sd = 31 * c + 3;
      stroke(W / 2, 0, 0, Hh * 0.9, (big ? 3.6 : 2.8) * k, 0.9 * k, 0.95, 0.9, (a, t, s) => a + noise3(t * 4, sd, 1) * 0.0016 * s / k, 0);
      const order = []; for (let i = 0; i < barbs * 2; i++) order.push(i); order.sort(() => rnd() - 0.5);
      for (const o of order) { const s = o % 2 ? 1 : -1, t = Math.pow((o >> 1) / barbs, big ? 1.08 : 1.22), y0 = Hh * mix(0.01, 0.88, t), gap = noise3(t * 13, s * 3, sd, 2); if (gap > 0.62 / loose && rnd() < 0.75) continue;
        const env = (0.62 + 0.38 * Math.abs(noise3(t * 5, s * 2, sd, 4)) * 2) * Math.min(1, 0.5 + t * 3.4) * Math.sqrt(Math.max(0.16, 1 - Math.pow(t, big ? 6 : 5))), cl = noise3(t * 9, s, sd, 3) * 0.34 * loose, a0 = s * (mix(1.18, big ? 0.46 : 0.62, Math.pow(t, 0.8)) + cl + R(-0.13, 0.13)), len = W * 0.5 * env * (rnd() < 0.12 ? R(1.1, 1.45) : R(0.55, 1.12)), wav = R(-1, 1) * 0.011 * loose, fr = R(0.6, 1.5), ph = R(0, 6.3), turn = -s * R(0.0008, 0.0046) * loose, end = rnd() < 0.3 ? R(-0.02, 0.02) : 0;
        stroke(W / 2, y0, a0, len, 1.55 * k, 0.75 * k, 0.72, R(0.42, 1), (a, q, st) => a + (turn + wav * Math.sin(q * 6 * fr + ph) + end * q * q) * st / k, big ? 9 : 8); }
    }
    // spread tone and angle into empty texels so mips do not pick up black
    for (let p = 0; p < 10; p++) { const D2 = D.slice(), F2 = F.slice(); for (let j = 1; j < Hh - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (A[q] > 0.05) continue; let sw = 0.0001, d = 0.0001 * D[q], f = 0.0001 * F[q]; for (const o of [-1, 1, -W, W]) { const w = A[q + o] + 0.001; sw += w; d += D[q + o] * w; f += F[q + o] * w; } D2[q] = d / sw; F2[q] = f / sw; } D.set(D2); F.set(F2); }
    const ox = (c % CELLS) * W, oy = Math.floor(c / CELLS) * Hh; for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const q = j * W + i, t = ((oy + j) * size + ox + i) * 3; out[t] = clamp(A[q]) * 255; out[t + 1] = clamp(D[q]) * 255; out[t + 2] = clamp(0.5 + Math.max(-1.55, Math.min(1.55, F[q])) / Math.PI) * 255; }
  }
  return out;
}
