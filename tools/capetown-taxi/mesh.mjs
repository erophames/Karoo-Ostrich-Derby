// Small mesh kit for the vehicle builder: smooth bodies from an implicit function, exact cut lines, trims, rounded boxes, turned parts.
export const lin = (hex) => [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
export const V = { add: (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: (a) => Math.hypot(...a), norm: (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, lerp: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t) };
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export function spline(pts) { // natural cubic through [x, y] points, straight on outside
  const n = pts.length, x = pts.map((p) => p[0]), y = pts.map((p) => p[1]), u = new Array(n).fill(0), m = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) { const s = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1]), p = s * m[i - 1] + 2; m[i] = (s - 1) / p; u[i] = (6 * ((y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1])) / (x[i + 1] - x[i - 1]) - s * u[i - 1]) / p; }
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i];
  return (q) => { if (q <= x[0]) return y[0] + (q - x[0]) * ((y[1] - y[0]) / (x[1] - x[0])); if (q >= x[n - 1]) return y[n - 1] + (q - x[n - 1]) * ((y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2])); let k = 0; while (x[k + 1] < q) k++; const h = x[k + 1] - x[k], a = (x[k + 1] - q) / h, b = (q - x[k]) / h; return a * y[k] + b * y[k + 1] + ((a ** 3 - a) * m[k] + (b ** 3 - b) * m[k + 1]) * h * h / 6; };
}
export const rmax = (a, b, r) => { const u = Math.max(a + r, 0), v = Math.max(b + r, 0); return Math.min(Math.max(a, b), -r) + (u > 0 && v > 0 ? (u ** 2.3 + v ** 2.3) ** (1 / 2.3) : u + v); }; // round corner of radius r, a little softer than a circle
// ---- 2D shapes: signed distance, < 0 inside
export function poly(pts, r = 0) {
  let P = pts; const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0); if (area < 0) P = pts.slice().reverse(); const n = P.length;
  if (r) { const L = P.map((p, i) => { const q = P[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l; return [nx, ny, nx * p[0] + ny * p[1] + r]; }); P = P.map((_, i) => { const a = L[(i + n - 1) % n], b = L[i], d = a[0] * b[1] - a[1] * b[0]; return [(a[2] * b[1] - b[2] * a[1]) / d, (a[0] * b[2] - b[0] * a[2]) / d]; }); }
  return (x, y) => { let d = 1e9, inn = false; for (let i = 0, j = n - 1; i < n; j = i++) { const [ax, ay] = P[j], [bx, by] = P[i], ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)); d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t)); if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inn = !inn; } return (inn ? -d : d) - r; };
}
export const rect = (x0, x1, y0, y1, r) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], r);
// ---- surfaces
export function body(g) { // g(x, y, z) < 0 inside
  const e = 5e-4, grad = (p) => V.norm([g(p[0] + e, p[1], p[2]) - g(p[0] - e, p[1], p[2]), g(p[0], p[1] + e, p[2]) - g(p[0], p[1] - e, p[2]), g(p[0], p[1], p[2] + e) - g(p[0], p[1], p[2] - e)]);
  const ray = (o, d, far = 4) => { let a = 0, b = far; for (let i = 0; i < 34; i++) { const t = (a + b) / 2; g(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t) < 0 ? (a = t) : (b = t); } return V.add(o, d, a); };
  const snap = (p) => { for (let i = 0; i < 4; i++) { const n = grad(p), s = g(...p), h = 2e-4, q = V.add(p, n, h), k = (g(...q) - s) / h || 1; p = V.add(p, n, -clamp(s / k, -0.03, 0.03)); } return p; };
  return { g, grad, ray, snap, at: (p) => { const q = snap(p); return { p: q, n: grad(q) }; },
    side: (z, y, s = 1) => { const p = ray([0, y, z], [s, 0, 0]); return { p, n: grad(p) }; }, front: (x, y, z0 = 0, s = 1) => { const p = ray([x, y, z0], [0, 0, s]); return { p, n: grad(p) }; }, top: (x, z, y0 = 0.7) => { const p = ray([x, y0, z], [0, 1, 0]); return { p, n: grad(p) }; } };
}
export function shell(B, { za, zb, y0, ds = 0.02, fan = 60, nv = 170, phi0 = -1.05 }) {
  const cols = [], ns = Math.round((zb - za) / ds); for (let i = 0; i < ns; i++) cols.push([za + (zb - za) * i / ns, 0]); for (let i = 0; i < fan; i++) cols.push([zb, Math.PI * i / fan]); for (let i = 0; i < ns; i++) cols.push([zb - (zb - za) * i / ns, Math.PI]); for (let i = 0; i < fan; i++) cols.push([za, Math.PI + Math.PI * i / fan]);
  const S = { p: [], n: [], t: [], B }, M = 260, nu = cols.length;
  for (const [oz, a] of cols) { const pts = []; let L = [0]; for (let j = 0; j <= M; j++) { const f = phi0 + (Math.PI / 2 - phi0) * j / M, c = Math.cos(f); pts.push(B.ray([0, y0, oz], [Math.cos(a) * c, Math.sin(f), Math.sin(a) * c])); if (j) L.push(L[j - 1] + V.len(V.sub(pts[j], pts[j - 1]))); }
    for (let k = 0, j = 0; k <= nv; k++) { const w = L[M] * k / nv; while (j < M - 1 && L[j + 1] < w) j++; const p = B.snap(V.lerp(pts[j], pts[j + 1], (w - L[j]) / (L[j + 1] - L[j] || 1))); S.p.push(p); S.n.push(B.grad(p)); } }
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) { const a = i * (nv + 1) + k, b = ((i + 1) % nu) * (nv + 1) + k; tri(S, a, a + 1, b); tri(S, b, a + 1, b + 1); }
  return S;
}
export function tri(S, a, b, c) { const n = V.cross(V.sub(S.p[b], S.p[a]), V.sub(S.p[c], S.p[a])), l = V.len(n); if (l < 1e-9) return; S.t.push(V.dot(n, S.n[a]) >= 0 ? [a, b, c] : [a, c, b]); }
// Cuts a surface along f = 0. Returns { a: inside, b: outside, loops: [[{p, n}]] }
export function split(S, f, at = S.B?.at) {
  const D = S.p.map((p, i) => f(p, S.n[i])), mk = () => ({ p: [], n: [], t: [], B: S.B, map: new Map() }), A = mk(), O = mk(), cut = new Map(), next = new Map();
  const old = (M, i) => { let k = M.map.get(i); if (k === undefined) { k = M.p.length; M.p.push(S.p[i]); M.n.push(S.n[i]); M.map.set(i, k); } return k; };
  const mid = (i, j) => { const key = i < j ? i * 1e7 + j : j * 1e7 + i; if (!cut.has(key)) { const a = i < j ? i : j, b = i < j ? j : i; let pa = S.p[a], pb = S.p[b], fa = D[a], fb = D[b], q; const nm = V.norm(V.lerp(S.n[a], S.n[b], 0.5)); for (let k = 0; k < 6; k++) { q = V.lerp(pa, pb, clamp(fa / (fa - fb), 0.02, 0.98)); const c = f(q, nm); if (Math.abs(c) < 1e-5) break; if (c < 0 === fa < 0) { pa = q; fa = c; } else { pb = q; fb = c; } } cut.set(key, { key, ...(at ? at(q) : { p: q, n: nm }) }); } return cut.get(key); };
  const put = (M, v) => { if (typeof v === 'number') return old(M, v); let k = M.map.get('c' + v.key); if (k === undefined) { k = M.p.length; M.p.push(v.p); M.n.push(v.n); M.map.set('c' + v.key, k); } return k; }, add = (M, ...vs) => { for (let i = 1; i + 1 < vs.length; i++) M.t.push([put(M, vs[0]), put(M, vs[i]), put(M, vs[i + 1])]); };
  for (const t of S.t) { const s = t.map((i) => D[i] < 0), k = s.filter(Boolean).length; if (k === 3) add(A, ...t); else if (k === 0) add(O, ...t); else { const o = k === 1 ? s.indexOf(true) : s.indexOf(false), a = t[o], b = t[(o + 1) % 3], c = t[(o + 2) % 3], p = mid(a, b), q = mid(a, c); add(k === 1 ? A : O, a, p, q); add(k === 1 ? O : A, p, b, c, q); const [u, w] = k === 1 ? [p, q] : [q, p]; next.set(u.key, [u, w]); } }
  const loops = []; while (next.size) { const [k0] = next.keys(), l = []; let k = k0; while (next.has(k)) { const [u, w] = next.get(k); next.delete(k); l.push(u); k = w.key; if (!next.has(k) && k !== k0) l.push(w); } l.closed = k === k0; loops.push(l); }
  delete A.map; delete O.map; return { a: A, b: O, loops };
}
export function thin(l, tol = 0.0006, step = 0.3) { // fewer points on a loop, same line
  const keep = new Set([0, l.length - 1]), rec = (a, b) => { if (b - a < 2) return; const A = l[a].p, B = l[b].p, u = V.norm(V.sub(B, A)); let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const w = V.sub(l[i].p, A), d = V.len(V.sub(w, u.map((v) => v * V.dot(w, u)))); if (d > m) { m = d; k = i; } } if (m > tol || V.len(V.sub(A, B)) > step) { if (m <= tol) k = (a + b) >> 1; keep.add(k); rec(a, k); rec(k, b); } }; const h = l.length >> 1; if (l.closed) keep.add(h); l.closed ? (rec(0, h), rec(h, l.length - 1)) : rec(0, l.length - 1);
  const o = [...keep].sort((a, b) => a - b).map((i) => l[i]); o.closed = l.closed; if (o.closed && V.len(V.sub(o[0].p, o.at(-1).p)) < 0.004) o.pop(); return o;
}
export function even(l) { // smooths the small steps that cutting leaves
  let q = l; for (let r = 0; r < 2; r++) q = q.map((v, i) => { if (!l.closed && (i === 0 || i === l.length - 1)) return v; const a = q[(i + q.length - 1) % q.length], b = q[(i + 1) % q.length]; return { ...v, p: v.p.map((x, k) => x * 0.5 + (a.p[k] + b.p[k]) * 0.25) }; }); q.closed = l.closed; return q;
}
// ---- pieces with a finish. m = { c: linear colour, r: rough, m: metal, k: kind, ch: chart, ao, lod: kept up to this level }
export class Buf {
  constructor() { this.pieces = []; }
  piece(m) { const q = { p: [], n: [], t: [], uv: null, m: { r: 0.5, m: 0, k: 1, ch: 0, ao: 1, lod: 1, c: [0.5, 0.5, 0.5], ...m } }; this.pieces.push(q); return q; }
  surf(S, m, { off = 0, flip = false } = {}) { const q = this.piece(m); q.dense = true; S.p.forEach((p, i) => { q.p.push(V.add(p, S.n[i], off)); q.n.push(flip ? S.n[i].map((v) => -v) : S.n[i]); }); for (const t of S.t) q.t.push(flip ? [t[0], t[2], t[1]] : t.slice()); return q; }
  // section = [[across, up]] along a path of { p, n }
  sweep(path, section, m, { closed = path.closed, cap = false } = {}) {
    const q = this.piece(m), n = path.length, sn = section.map((s, i) => { const a = section[Math.max(0, i - 1)], b = section[Math.min(section.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
    path.forEach((v, i) => { const a = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)].p, b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)].p, d0 = V.norm(V.sub(v.p, a)), d1 = V.norm(V.sub(b, v.p)), T = V.norm(V.add(d0, d1)), N = V.norm(V.sub(v.n, T.map((x) => x * V.dot(v.n, T)))), X = V.cross(T, N), c = a === v.p || b === v.p ? 1 : clamp(1 / Math.max(0.5, Math.sqrt((1 + V.dot(d0, d1)) / 2)), 1, 1.6);
      section.forEach((s, j) => { q.p.push(V.add(V.add(v.p, X, s[0] * c), N, s[1])); q.n.push(V.norm(V.add(X.map((x) => x * sn[j][0]), N, sn[j][1]))); }); });
    const k = section.length; for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j + 1 < k; j++) { const a = i * k + j, b = ((i + 1) % n) * k + j; q.t.push([a, a + 1, b], [b, a + 1, b + 1]); }
    fixWinding(q);
    if (cap && !closed) for (const e of [0, n - 1]) { const c = q.p.length, T = V.norm(V.sub(path[e].p, path[e ? e - 1 : 1].p)); section.forEach((s, j) => { q.p.push(q.p[e * k + j]); q.n.push(T); }); for (let j = 1; j + 1 < k; j++) { const N = V.cross(V.sub(q.p[c + j], q.p[c]), V.sub(q.p[c + j + 1], q.p[c])); q.t.push(V.dot(N, T) > 0 ? [c, c + j, c + j + 1] : [c, c + j + 1, c + j]); } }
    return q;
  }
  tube(pts, r, m, seg = 8) { const path = pts.map((p) => ({ p })), sec = []; for (let i = 0; i <= seg; i++) { const a = -2 * Math.PI * i / seg; sec.push([Math.cos(a) * r, Math.sin(a) * r]); } let N = null; path.forEach((v, i) => { const T = V.norm(V.sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)])); if (!N) N = Math.abs(T[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]; N = V.norm(V.sub(N, T.map((x) => x * V.dot(N, T)))); v.n = N; }); return this.sweep(path, sec, m, { closed: false, cap: true }); }
  box(c, s, r, m, xf, seg = 2) { // rounded box, centre c, full sizes s
    const h = s.map((v) => v / 2), q = this.piece(m); r = Math.min(r, ...h.map((v) => v * 0.999)); const ax = h.map((v) => { const o = []; for (let i = 0; i <= seg; i++) o.push(-v + r * (1 - Math.tan((1 - i / seg) * Math.PI / 4))); return [...o, ...o.slice().reverse().map((x) => -x)]; });
    for (const [a, b, d, sg] of [[1, 2, 0, 1], [2, 1, 0, -1], [2, 0, 1, 1], [0, 2, 1, -1], [0, 1, 2, 1], [1, 0, 2, -1]]) { const A = ax[a], B = ax[b], o = q.p.length; for (const x of A) for (const y of B) { const p = [0, 0, 0]; p[a] = x; p[b] = y; p[d] = sg * h[d]; const i = p.map((v, k) => clamp(v, -h[k] + r, h[k] - r)), n = V.norm(V.sub(p, i)); q.p.push(V.add(i, n, r)); q.n.push(n); } const w = B.length; for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < w; j++) { const k = o + i * w + j; q.t.push([k, k + w, k + 1], [k + 1, k + w, k + w + 1]); } }
    if (xf) xform(q, xf); q.p = q.p.map((p) => V.add(p, c)); return q; }
  ball(c, s, m, xf, u = 16, w = 10) { const q = this.piece(m); for (let j = 0; j <= w; j++) for (let i = 0; i <= u; i++) { const a = Math.PI * j / w, b = 2 * Math.PI * i / u, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; q.p.push(n.map((v, k) => v * s[k])); q.n.push(V.norm(n.map((v, k) => v / s[k]))); } for (let j = 0; j < w; j++) for (let i = 0; i < u; i++) { const a = j * (u + 1) + i; q.t.push([a, a + 1, a + u + 1], [a + 1, a + u + 2, a + u + 1]); } fixWinding(q); if (xf) xform(q, xf); q.p = q.p.map((p) => V.add(p, c)); return q; }
  lathe(prof, m, { seg = 32, c = [0, 0, 0], axis = 'x', hard = [] } = {}) { // prof = [[along, radius]]
    const q = this.piece(m), P = [], nn = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [-(v[1] - u[1]) / l, (v[0] - u[0]) / l]; }; prof.forEach((p, i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)]; if (hard.includes(i)) { P.push([p, nn(a, p)]); P.push([p, nn(p, b), 1]); } else P.push([p, nn(a, b)]); });
    P.forEach(([p, n]) => { for (let i = 0; i <= seg; i++) { const t = 2 * Math.PI * i / seg, C = Math.cos(t), S = Math.sin(t), f = (v) => axis === 'x' ? [v[0], v[1] * C, v[1] * S] : axis === 'z' ? [v[1] * C, v[1] * S, v[0]] : [v[1] * S, v[0], v[1] * C]; q.p.push(V.add(f(p), c)); q.n.push(f(n)); } });
    for (let j = 0; j + 1 < P.length; j++) { if (P[j + 1][2]) continue; for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; q.t.push([a, b, a + 1], [a + 1, b, b + 1]); } } fixWinding(q); return q; }
  quad(a, b, c, d, m, uv) { const q = this.piece(m), n = V.norm(V.cross(V.sub(b, a), V.sub(d, a))); q.p.push(a, b, c, d); q.n.push(n, n, n, n); q.t.push([0, 1, 2], [0, 2, 3]); if (uv) q.uv = uv; return q; }
}
function fixWinding(q) { q.t = q.t.filter((t) => { const N = V.cross(V.sub(q.p[t[1]], q.p[t[0]]), V.sub(q.p[t[2]], q.p[t[0]])); if (V.len(N) < 1e-11) return false; if (V.dot(N, V.add(V.add(q.n[t[0]], q.n[t[1]]), q.n[t[2]])) < 0) [t[1], t[2]] = [t[2], t[1]]; return true; }); }
export function xform(q, { rx = 0, ry = 0, rz = 0, t = [0, 0, 0], mx = false, o = [0, 0, 0] }) { const R = (p) => { let [x, y, z] = p, c, s; c = Math.cos(rx); s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c]; c = Math.cos(ry); s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c]; c = Math.cos(rz); s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c]; return mx ? [-x, y, z] : [x, y, z]; }; q.p = q.p.map((p) => V.add(V.add(R(V.sub(p, o)), o), t)); q.n = q.n.map(R); if (mx) for (const k of q.t) [k[1], k[2]] = [k[2], k[1]]; return q; }
