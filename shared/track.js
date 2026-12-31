// Closed race track. Pure maths, runs in browser and Node.
// Convention: +y up. yaw 0 faces +z, forward = (sin yaw, cos yaw). lateral > 0 is to the LEFT of travel
// (left = (cos yaw, -sin yaw)), so turning left INCREASES yaw.
import { lerp } from './rng.js';
import { trackDef } from './tracks.js';
const N = 2048;
function catmull(p0, p1, p2, p3, t) { // centripetal is not needed, points are well spaced
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}
// Straight streets joined by round bends: [x, z, width, bend radius] per corner. Points every ~0.4 m, then smoothed so that a bend begins softly.
function streets(P) {
  const n = P.length, pts = [], legs = P.map((p, i) => { // cut each corner
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], ux = p[0] - a[0], uz = p[1] - a[1], vx = b[0] - p[0], vz = b[1] - p[1], lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz), turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
    const t = Math.min(p[3] * Math.tan(Math.abs(turn) / 2), lu * 0.48, lv * 0.48); return { p, t, turn, r: t / Math.max(1e-6, Math.tan(Math.abs(turn) / 2)), ux: ux / lu, uz: uz / lu, vx: vx / lv, vz: vz / lv }; });
  for (let i = 0; i < n; i++) {
    const A = legs[i], B = legs[(i + 1) % n], p = A.p, m = Math.max(2, Math.ceil(A.r * Math.abs(A.turn) / 0.4)), sg = Math.sign(A.turn), sx = p[0] - A.ux * A.t, sz = p[1] - A.uz * A.t, cx = sx - A.uz * A.r * sg, cz = sz + A.ux * A.r * sg;
    for (let k = 0; k < m; k++) { const g = (A.turn * k) / m, dx = sx - cx, dz = sz - cz; pts.push([cx + dx * Math.cos(g) - dz * Math.sin(g), cz + dx * Math.sin(g) + dz * Math.cos(g), p[2]]); }
    const ex = p[0] + A.vx * A.t, ez = p[1] + A.vz * A.t, fx = B.p[0] - B.ux * B.t, fz = B.p[1] - B.uz * B.t, len = Math.hypot(fx - ex, fz - ez), q = Math.max(1, Math.ceil(len / 0.4)); for (let k = 0; k < q; k++) { const u = k / q; pts.push([lerp(ex, fx, u), lerp(ez, fz, u), lerp(p[2], B.p[2], u)]); }
  }
  let out = pts; const M = pts.length, W = 14; for (let pass = 0; pass < 3; pass++) { const s = [0, 0, 0], r = []; for (let k = -W; k <= W; k++) for (let c = 0; c < 3; c++) s[c] += out[(k + M) % M][c]; for (let i = 0; i < M; i++) { r.push(s.map((v) => v / (2 * W + 1))); for (let c = 0; c < 3; c++) s[c] += out[(i + W + 1) % M][c] - out[(i - W + M) % M][c]; } out = r; }
  return out;
}
export function createTrack(id) {
  const def = trackDef(id), CTRL = def.ctrl, n = CTRL ? CTRL.length : 0, raw = CTRL ? [] : streets(def.line), FINE = 400;
  for (let i = 0; i < n; i++) for (let k = 0; k < FINE; k++) {
    const g = (j, c) => CTRL[(i + j + n) % n][c], t = k / FINE;
    raw.push([0, 1, 2].map((c) => c === 2 ? lerp(g(0, 2), g(1, 2), t) : catmull(g(-1, c), g(0, c), g(1, c), g(2, c), t)));
  }
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1], b = raw[i % raw.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const length = cum[raw.length];
  const px = new Float64Array(N), pz = new Float64Array(N), pw = new Float64Array(N), yaw = new Float64Array(N), curv = new Float64Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    const d = (i / N) * length; while (cum[j + 1] < d) j++;
    const t = (d - cum[j]) / (cum[j + 1] - cum[j]), a = raw[j], b = raw[(j + 1) % raw.length];
    px[i] = lerp(a[0], b[0], t); pz[i] = lerp(a[1], b[1], t); pw[i] = lerp(a[2], b[2], t);
  }
  for (let i = 0; i < N; i++) { const a = (i + N - 1) % N, b = (i + 1) % N; yaw[i] = Math.atan2(px[b] - px[a], pz[b] - pz[a]); }
  for (let i = 0; i < N; i++) { const a = (i + N - 4) % N, b = (i + 4) % N, d = yaw[b] - yaw[a]; curv[i] = Math.atan2(Math.sin(d), Math.cos(d)) / (8 * length / N); }
  // spatial grid for fast nearest lookups
  const CELL = 40, grid = new Map(), key = (a, b) => a * 73856093 ^ b * 19349663;
  for (let i = 0; i < N; i++) { const k = key(Math.floor(px[i] / CELL), Math.floor(pz[i] / CELL)); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
  const mod = (s) => (s >= 0 && s < length ? s : ((s % length) + length) % length);
  // Position on the track. s in metres. out: {x,z,yaw,width,curvature} (curvature > 0 = left turn, 1/m)
  function sample(s, out = {}) {
    const f = (mod(s) / length) * N, i = Math.floor(f) % N, j = (i + 1) % N, t = f - Math.floor(f);
    out.x = lerp(px[i], px[j], t); out.z = lerp(pz[i], pz[j], t); out.width = lerp(pw[i], pw[j], t);
    const d = Math.atan2(Math.sin(yaw[j] - yaw[i]), Math.cos(yaw[j] - yaw[i])); out.yaw = yaw[i] + d * t; out.curvature = lerp(curv[i], curv[j], t);
    return out;
  }
  // Nearest track point. returns {s, lateral, dist, width, yaw}. maxDist: give up beyond (dist = Infinity).
  function project(x, z, out = {}, maxDist = 1e9) {
    let best = -1, bd = Infinity; const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    const rings = Math.min(3, Math.ceil(maxDist / CELL));
    for (let r = 0; r <= rings; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
        const l = grid.get(key(cx + a, cz + b)); if (!l) continue;
        for (const i of l) { const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
      }
      if (best >= 0 && Math.sqrt(bd) < r * CELL) break;
    }
    if (best < 0) {
      if (maxDist < 1e9) { out.s = 0; out.lateral = 0; out.dist = Infinity; out.width = 12; out.yaw = 0; return out; }
      for (let i = 0; i < N; i++) { const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    const y = yaw[best], dx = x - px[best], dz = z - pz[best], along = dx * Math.sin(y) + dz * Math.cos(y);
    out.s = mod((best / N) * length + along); out.lateral = dx * Math.cos(y) - dz * Math.sin(y);
    out.dist = Math.sqrt(bd) < 3 ? Math.abs(out.lateral) : Math.sqrt(bd); out.width = pw[best]; out.yaw = y; return out;
  }
  const track = { id: def.id, name: def.name, length, sample, project, mod, N, px, pz, startS: 0, wall: null }; if (def.wall) track.wall = def.wall(track);
  return track;
}
