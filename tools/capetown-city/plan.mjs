// Where every building stands: real outlines (OpenStreetMap), cut free of the course, plus invented houses that close the gaps along the four streets.
import fs from 'node:fs'; import { mulberry32, clamp } from '../../shared/rng.js'; import { createTrack } from '../../shared/track.js'; import { createHeights } from '../../shared/heights.js'; import { cityToGame, coastToGame, shore } from '../../shared/capetown.js';
export const track = createTrack('capetown'), heights = createHeights(track), GAP = 0.3; // GAP = free space between the bird's limit and the first stone
const q = {}, o = {}, C0 = [-33.913, 18.4155], X = (l) => (l - C0[1]) * 111320 * Math.cos(C0[0] * Math.PI / 180), Z = (a) => -(a - C0[0]) * 110920;
export const K = Math.round(heights.zones.cityFrom - 822.3), at0 = (s) => s + K; // numbers in the town were drawn when cityFrom was 822.3
export const limit = (s) => track.sample(s, o).width / 2 + track.wall(s);
export const at = (s, lat) => { track.sample(s, o); return [o.x + Math.cos(o.yaw) * lat, o.z - Math.sin(o.yaw) * lat]; };
export const clear = (x, z) => { track.project(x, z, q, 90); return q.dist === Infinity ? 90 : Math.min(q.dist, Math.abs(q.lateral) < q.dist ? q.dist : 1e9) - q.width / 2 - track.wall(q.s); }; // metres between a point and the bird's limit
export const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const b = p[(i + 1) % p.length]; a += p[i][0] * b[1] - b[0] * p[i][1]; } return a / 2; };
export const inside = (x, z, p) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
export const segDist = (x, z, a, b) => { const ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1); return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t); };
const tidy = (p) => { let r = p.filter((a, i) => { const b = p[(i + 1) % p.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.25; }); r = r.filter((b, i) => { const a = r[(i + r.length - 1) % r.length], c = r[(i + 1) % r.length], x = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); return Math.abs(x) > 0.06 * Math.hypot(c[0] - a[0], c[1] - a[1]); }); return area(r) < 0 ? r.reverse() : r; };
const cut = (p, nx, nz, d) => { const r = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], da = a[0] * nx + a[1] * nz - d, db = b[0] * nx + b[1] * nz - d; if (da >= 0) r.push(a); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); r.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return r; };
const steps = (p, m) => { const r = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / m)); for (let k = 0; k < n; k++) r.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } return r; };
function free(p) { // cut off whatever stands on the course
  for (let pass = 0; pass < 12; pass++) {
    let worst = GAP - 0.02, w = null; for (const [x, z] of steps(p, 1.2)) { const c = clear(x, z); if (c < worst) { worst = c; w = [x, z]; } } if (!w) return p;
    let cx = 0, cz = 0; for (const a of p) { cx += a[0] / p.length; cz += a[1] / p.length; } track.project(w[0], w[1], q, 90); track.sample(q.s, o); const nx0 = Math.cos(o.yaw), nz0 = -Math.sin(o.yaw), side = Math.sign((cx - o.x) * nx0 + (cz - o.z) * nz0) || 1, nx = nx0 * side, nz = nz0 * side;
    p = tidy(cut(p, nx, nz, o.x * nx + o.z * nz + o.width / 2 + track.wall(q.s) + GAP)); if (p.length < 3 || Math.abs(area(p)) < 50) return null;
  } return null;
}
export function plan() {
  const osm = JSON.parse(fs.readFileSync('assets-src/osm/capetown/capetown.json')), rnd = mulberry32(77), R = (a, b) => a + rnd() * (b - a), out = [], roads = [], S = (p) => { let c = 1e9; for (const [x, z] of steps(p, 2)) c = Math.min(c, clear(x, z)); return c; };
  for (const e of osm.elements) {
    if (!e.geometry) continue; const g = e.tags || {}, m = e.geometry.map((a) => [X(a.lon), Z(a.lat)]);
    if (g.highway) { if (m.some(([x, z]) => x > -400 && x < 1900 && z > 250 && z < 1700)) roads.push({ kind: g.highway.replace('_link', ''), name: g.name, p: m.map((a) => cityToGame(...a)) }); continue; }
    if (!g.building || m.length < 4) continue; const c = m.reduce((a, b) => [a[0] + b[0] / m.length, a[1] + b[1] / m.length], [0, 0]), coast = c[1] < -700 && c[0] < -300 && c[0] > -1750, city = c[0] > -350 && c[0] < 1750 && c[1] > 300 && c[1] < 1500 && (c[1] > 420 || c[0] < 1200); if (!coast && !city) continue;
    let p = tidy(m.slice(0, -1).map((a) => (coast ? coastToGame : cityToGame)(...a))); if (p.length < 3) continue; const h = parseFloat(g.height) || 3.45 * (parseFloat(g['building:levels']) || 2) + 1.5, min = 3.45 * (parseFloat(g['building:min_level']) || 0), n0 = Math.abs(area(p));
    if (coast) { const near = S(p); if (near < 14) continue; const [x, z] = coastToGame(...c); track.project(x, z, q, 400); if (shore(x, z) < 30) continue; }
    p = free(p); if (!p || Math.abs(area(p)) < 60 || Math.abs(area(p)) < n0 * 0.12) continue;
    let sh = 1e9; for (const a of p) sh = Math.min(sh, shore(...a)); if (sh < 25) continue;
    out.push({ p, h: Math.max(4, h), min, real: true, coast, name: g.name, kind: g.building, levels: +g['building:levels'] || 0 });
  }
  // a building part that stands inside another outline and is lower than it is hidden: drop it
  for (let i = out.length - 1; i >= 0; i--) { const b = out[i]; if (out.some((a) => a !== b && a.h >= b.h && Math.abs(area(a.p)) > Math.abs(area(b.p)) && b.p.every((v) => inside(v[0], v[1], a.p)))) out.splice(i, 1); }
  // single blocks of the shifted city that would stand alone on the Green Point lawn
  for (let i = out.length - 1; i >= 0; i--) { const b = out[i], c = b.p.reduce((a, v) => [a[0] + v[0] / b.p.length, a[1] + v[1] / b.p.length], [0, 0]); if (!b.coast && c[0] > -650 && c[0] < -150 && c[1] > -150 && c[1] < 330 && b.p.every((v) => clear(...v) > 30)) out.splice(i, 1); }
  // --- side streets that meet the course
  const from = at0(742), to = at0(1846), cross = [];
  for (const r of roads) for (let i = 0; i + 1 < r.p.length; i++) { const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let last = null;
    for (let d = 0; d <= L; d += 1) { track.project(a[0] + ux * d, a[1] + uz * d, q, 60); const side = q.dist === Infinity ? 0 : Math.sign(q.lateral); if (last !== null && side && last && side !== last && q.dist < 3) { const ang = Math.abs(ux * Math.cos(q.yaw) - uz * Math.sin(q.yaw)); if (ang > 0.6 && q.s > from + 60 && q.s < to) cross.push({ s: q.s, kind: r.kind, name: r.name, ux, uz }); } last = side; } }
  cross.sort((a, b) => a.s - b.s); const X2 = []; for (const c of cross) { const l = X2[X2.length - 1]; if (l && c.s - l.s1 < 16) { l.s1 = c.s; l.name ||= c.name; } else X2.push({ ...c, s0: c.s, s1: c.s }); }
  const W = { primary: 13, secondary: 13, tertiary: 11, residential: 8.5, pedestrian: 7, motorway: 14 }; for (const c of X2) { c.s = (c.s0 + c.s1) / 2; c.w = Math.min(20, (W[c.kind] || 8) + (c.s1 - c.s0)); }
  // --- the street wall. Where does something real already stand at the line?
  const lots = [], squares = [], opens = [];
  for (const side of [1, -1]) {
    const N = Math.ceil(to - from), cov = new Uint8Array(N); // 0 empty, 1 real front, 2 side street, 3 square
    for (const c of X2) for (let s = Math.floor(c.s - c.w / 2); s <= c.s + c.w / 2; s++) if (cov[s - from] !== undefined) cov[s - from] = 2;
    for (let i = 0; i < N; i++) { const s = from + i, cu = track.sample(s, o).curvature; if (Math.abs(cu) > 0.0135 && Math.sign(cu) === side && s > at0(840)) cov[i] = 3; }
    for (let i = 0; i < N; i++) if (!cov[i]) { const L = limit(from + i); for (let e = 0.4; e < 3.4; e += 0.4) { const [x, z] = at(from + i, side * (L + GAP + e)); if (out.some((b) => b.real && inside(x, z, b.p))) { cov[i] = 1; break; } } }
    for (let i = 0; i < N;) { let j = i; while (j < N && cov[j] === cov[i]) j++; const a = from + i, b = from + j; if (cov[i] === 2) opens.push({ side, a, b }); if (cov[i] === 3) squares.push({ side, a, b });
      if (cov[i] === 0 && b - a > 1.5) { // split into plots
        let s = a; const tot = b - a, n = Math.max(1, Math.round(tot / R(11, 17))), ws = Array.from({ length: n }, () => R(0.7, 1.35)), sum = ws.reduce((x, y) => x + y, 0); for (let k = 0; k < n; k++) { const e = s + ws[k] / sum * tot; lots.push({ side, a: s, b: e, corner: (k === 0 && cov[i - 1] !== 1) || (k === n - 1 && cov[j] !== 1) }); s = e; } }
      i = j; }
  }
  const make = (l, back = 0) => { const L = (s) => l.side * (limit(s) + GAP + back), set = l.set || 0, A = at(l.a, L(l.a) + l.side * set), B = at(l.b, L(l.b) + l.side * set); let nx = -(B[1] - A[1]), nz = B[0] - A[0]; const len = Math.hypot(nx, nz); nx /= len; nz /= len; const m = at((l.a + l.b) / 2, L((l.a + l.b) / 2)), c = at((l.a + l.b) / 2, 0); if ((m[0] - c[0]) * nx + (m[1] - c[1]) * nz < 0) { nx = -nx; nz = -nz; }
    let push = 0; for (let k = 0; k <= 8; k++) { const x = A[0] + (B[0] - A[0]) * k / 8, z = A[1] + (B[1] - A[1]) * k / 8; push = Math.max(push, GAP + back - clear(x, z)); } if (push > 0) { A[0] += nx * push; A[1] += nz * push; B[0] += nx * push; B[1] += nz * push; }
    for (let d = l.depth; d > 5; d -= 1) { const p = tidy([A, B, [B[0] + nx * d, B[1] + nz * d], [A[0] + nx * d, A[1] + nz * d]]); if (steps(p, 1.5).every(([x, z]) => clear(x, z) > GAP - 0.03)) return p; } return null; };
  for (const l of lots) { l.depth = R(16, 26); l.set = rnd() < 0.3 ? R(0.1, 0.5) : 0; { const k = Math.sin(l.a * 12.9898 + l.side * 78.233) * 43758.5453, f = k - Math.floor(k), w = l.b - l.a, bend = Math.abs(track.sample((l.a + l.b) / 2, o).curvature) > 0.006; if (w > 8 && w < 24 && !bend && f < 0.3) { l.court = ['cafe', 'hawker', 'people', 'bins', 'cafe', 'green', 'hawker', 'bikes', 'people'][Math.floor(f * 30)]; l.set = l.court === 'people' ? 3.4 : 2.5; } } const p = make(l); if (!p) continue; out.push({ p, h: 0, lot: l, side: l.side, s: (l.a + l.b) / 2, front: true, corner: l.corner }); }
  // houses round the squares stand back
  for (const c of squares) { const n = Math.max(1, Math.round((c.b - c.a) * 0.62 / 14)); for (let k = 0; k < n; k++) { const l = { side: c.side, a: c.a + (c.b - c.a) * k / n, b: c.a + (c.b - c.a) * (k + 1) / n, depth: 18 }; const p = make(l, 11); if (p && Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) > 5) out.push({ p, h: 0, lot: l, side: c.side, s: (l.a + l.b) / 2, square: true }); } }
  // --- the rest of the town behind: plots in the direction of the street grid
  const ca = Math.cos(-0.75), sa = Math.sin(-0.75), RD = []; for (const r of roads) if (!/pedestrian/.test(r.kind)) for (let i = 0; i + 1 < r.p.length; i++) RD.push([r.p[i], r.p[i + 1], /motorway/.test(r.kind) ? 15 : /primary/.test(r.kind) ? 11 : 8.5]);
  const CELL = 60, grid = new Map(), key = (a, b) => a * 4096 + b; RD.forEach((r) => { const [a, b] = r; for (let i = Math.floor((Math.min(a[0], b[0]) - 20) / CELL); i <= (Math.max(a[0], b[0]) + 20) / CELL; i++) for (let j = Math.floor((Math.min(a[1], b[1]) - 20) / CELL); j <= (Math.max(a[1], b[1]) + 20) / CELL; j++) { const k = key(i + 2000, j + 2000); (grid.get(k) || grid.set(k, []).get(k)).push(r); } });
  const roadFree = (x, z) => { for (const [a, b, w] of grid.get(key(Math.floor(x / CELL) + 2000, Math.floor(z / CELL) + 2000)) || []) if (segDist(x, z, a, b) < w) return false; return true; }, boxes = out.map((b) => ({ b, lo: [Math.min(...b.p.map((v) => v[0])), Math.min(...b.p.map((v) => v[1]))], hi: [Math.max(...b.p.map((v) => v[0])), Math.max(...b.p.map((v) => v[1]))] })), hit = (x, z) => boxes.some((k) => x > k.lo[0] && x < k.hi[0] && z > k.lo[1] && z < k.hi[1] && inside(x, z, k.b.p));
  for (let u = -900; u < 1100; u += 17) for (let v = -900; v < 1100; v += 15) { const jx = R(-1.5, 1.5), cx = 100 + u * ca - (v + jx) * sa, cz = 300 + u * sa + (v + jx) * ca, bo = false, w = R(13, 17) / 2, d = R(11, 15) / 2;
    if (cx < -620 || cx > 900 || cz < -240 || (cz < -20 && (cx < 250 || clear(cx, cz) < 22)) || cz > 720 || clear(cx, cz) > 84 || (cx > -650 && cx < -150 && cz > -150 && cz < 330) || rnd() < 0.05) continue; const p = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => [cx + a * ca - b * sa, cz + a * sa + b * ca]), st = steps(p, 5).concat([[cx, cz]]); if (!st.every(([x, z]) => roadFree(x, z) && !hit(x, z) && clear(x, z) > 9)) continue; if (shore(cx, cz) < 80) continue;
    out.push({ p: tidy(p), h: 0, back: true, bo }); }
  for (const b of out) { b.p = tidy(b.p); let near = 1e9, s = 0, cx = 0, cz = 0; for (const [x, z] of steps(b.p, 2)) { const c = clear(x, z); if (c < near) { near = c; s = q.s; } } for (const a of b.p) { cx += a[0] / b.p.length; cz += a[1] / b.p.length; } b.near = near; b.s ??= s; { const t = track.sample(s, o), lat = (cx / 1 - o.x) * Math.cos(o.yaw) - (cz - o.z) * Math.sin(o.yaw); b.row = Math.sign(lat); b.sunRow = near < 5 && lat < 0 && s > at0(806) && s < at0(1290); } b.c = [cx, cz]; b.area = Math.abs(area(b.p)); }
  // Table Mountain ends the view down Long Street: nothing behind the bend may stand higher than about 4 degrees in the line of the street
  for (let s = at0(830); s < at0(1240); s += 10) { track.sample(s, o); const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw); for (const b of out) { let a0 = 9, a1 = -9, d = 1e9; for (const [x, z] of steps(b.p, 8)) { const f = (x - o.x) * fx + (z - o.z) * fz, l = (x - o.x) * fz - (z - o.z) * fx; d = Math.min(d, f); a0 = Math.min(a0, Math.atan2(l, f)); a1 = Math.max(a1, Math.atan2(l, f)); } if (d > 170 && a1 > -0.075 && a0 < 0.075) b.maxH = Math.min(b.maxH ?? 1e9, Math.max(9, d * 0.062)); } }
  return { buildings: out, cross: X2, squares, opens, roads, from, to };
}
