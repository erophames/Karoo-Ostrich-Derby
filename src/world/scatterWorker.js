// Places plants and stones for a list of cells. Pure maths, deterministic.
import { createTrack } from '../../shared/track.js'; import { createHeights, noise2, fbm, PAN, riverZ, KOPPIES } from '../../shared/heights.js'; import { mulberry32, smoothstep, clamp } from '../../shared/rng.js';
import { TYPES, id, CELL, gladeSites } from './species.js';
const track = createTrack(globalThis.name), H = createHeights(track), q = {};
const near = []; for (let i = 0; i < track.N; i += 8) near.push(track.px[i], track.pz[i]);
const roughDist = (x, z) => { let b = 1e18; for (let i = 0; i < near.length; i += 2) { const d = (near[i] - x) ** 2 + (near[i + 1] - z) ** 2; if (d < b) b = d; } return Math.sqrt(b); };
const T = { burA: id('searsia_burchellii', 0), burB: id('searsia_burchellii', 1), luc: id('searsia_lucida', 0), roo: id('wild_rooibos_bush', 0), oth: id('othonna_cerarioides', 0), did: id('didelta_spinosa', 0), lei: id('leipoldtia_schultzei', 0), qui: id('quiver_tree_01'), qui2: id('quiver_tree_02'), gra: id('dry_grass', 0), che: id('cheiridopsis_succulent', 0), big: id('namaqualand_boulder_02'), mid: id('namaqualand_boulder_05'), bou: id('namaqualand_boulders_01', 0), rock: id('namaqualand_rocks_01', 0), st: id('namaqualand_stones_01', 0), branch: id('dead_quiver_branch_01'), trunk: id('dead_quiver_trunk'), cliff: id('namaqualand_cliff_01') };
const SMALL = KOPPIES.filter((k) => k[3] < 40);
// scanned rock faces around the rim of the small koppies: [type, x, z, yaw, scale]
const RIM = []; { const r = mulberry32(77); for (const [kx, kz, R, KH, cap] of SMALL) for (let a = r(); a < 6.28; a += (0.42 + r() * 0.75) * 60 / R) { let best = 0, br = 0; const sx = Math.sin(a), cz2 = Math.cos(a); for (let d = R * 0.08; d < R * 0.75; d += 1.2) { const g = H.heightAt(kx + sx * d, kz + cz2 * d) - H.heightAt(kx + sx * (d + 2.4), kz + cz2 * (d + 2.4)); if (g > best) { best = g; br = d; } } if (best < 0.7) continue; const s = Math.min(0.85, 0.3 + best * 0.2) * (0.75 + r() * 0.5), big = r() < 0.22 && KH > 14; const d = br + 1.6 + s; RIM.push([T.cliff + (big ? 1 : 0), kx + sx * d, kz + cz2 * d, ((a + (r() - 0.5) * 0.5) / 6.2831853 + 1) % 1, big ? s * 0.6 : s]); } }
// swept yards: farmhouse, windpumps (must match props.js)
const YARD = [[-16, -4, 5.5], [-6, 1.5, 7.5], [0, 2.5, 8], [6, 1.5, 7.5]].map(([a, b, r]) => [-118 + a * Math.cos(1.35) + b * Math.sin(1.35), 40 - a * Math.sin(1.35) + b * Math.cos(1.35), r]); for (const [s, d, w] of [[118, 24, -0.7], [1180, 38, 2.0]]) { const p = track.sample(s), l = -(p.width / 2 + d); const wx = p.x + Math.cos(p.yaw) * l, wz = p.z - Math.sin(p.yaw) * l; for (const [a, b, r] of [[0, 0, 2.6], [6.2, 1.5, 4.6], [1.5, 5.8, 2.4]]) YARD.push([wx + a * Math.cos(w) + b * Math.sin(w), wz - a * Math.sin(w) + b * Math.cos(w), r]); }
const GL = gladeSites(track).map(({ a, b, e }) => [...a, ...b, ...e]);
export function placeCell(cx, cz) {
  const glades = GL.filter(([ax, az, bx, bz, ex, ez]) => { const mx = (cx + 0.5) * CELL, mz = (cz + 0.5) * CELL; return mx > Math.min(ax, bx, ex) - 32 && mx < Math.max(ax, bx, ex) + 32 && mz > Math.min(az, bz, ez) - 32 && mz < Math.max(az, bz, ez) + 32; });
  const inGlade = (x, z) => { for (const [ax, az, bx, bz, ex, ez] of glades) { { const fx = ex - ax, fz = ez - az, u = Math.min(1, Math.max(0, ((x - ax) * fx + (z - az) * fz) / (fx * fx + fz * fz))), w = 7 + 2.8 * noise2(x / 7, z / 7, 42); if ((x - ax - fx * u) ** 2 + (z - az - fz * u) ** 2 < w * w) return true; } const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), r = 7 - 3 * t + 2.2 * noise2(x / 5, z / 5, 41); if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < r * r) return true; } return false; };
  const yards = YARD.filter(([x, z, r]) => Math.abs(x - (cx + 0.5) * CELL) < CELL / 2 + r && Math.abs(z - (cz + 0.5) * CELL) < CELL / 2 + r);
  const rnd = mulberry32((cx * 73856093) ^ (cz * 19349663) ^ 0x5bd1), out = [], X0 = cx * CELL, Z0 = cz * CELL, mid = roughDist(X0 + CELL / 2, Z0 + CELL / 2), A = CELL * CELL;
  const site = (x, z) => { track.project(x, z, q, 70); const near = q.dist !== Infinity, e = near ? q.dist - q.width / 2 : mid; let kop = 0; for (const [kx, kz, R] of SMALL) { const d = Math.hypot(x - kx, z - kz) / R; if (d < 1.25) kop = Math.max(kop, 1 - smoothstep(0.85, 1.25, d)); }
    const pd = Math.hypot(x - PAN[0], z - PAN[1]), pan = 1 - smoothstep(PAN[2] * 0.85, PAN[2] * 1.25, pd + 6 * noise2(x / 11, z / 11, 4)), rd = Math.abs(z - riverZ(x)) * 0.86, river = Math.abs(x) < 850 ? 1 - smoothstep(4, 8, rd) : 0, bank = Math.abs(x) < 850 ? smoothstep(4.5, 8, rd) * (1 - smoothstep(11, 22, rd)) : 0;
    return { e, kop, pan, river, bank, clump: fbm(x / 13, z / 13, 2, 201), patch: fbm(x / 58, z / 58, 2, 202), stony: smoothstep(-0.05, 0.35, fbm(x / 34, z / 34, 2, 203)) }; };
  const n = { x: 0, y: 1, z: 0 }, GN = 12, ge = CELL / GN, gh = new Float64Array((GN + 3) ** 2); for (let j = 0; j < GN + 3; j++) for (let i = 0; i < GN + 3; i++) gh[j * (GN + 3) + i] = H.heightAt(X0 + (i - 1) * ge, Z0 + (j - 1) * ge);
  const slopeAt = (x, z) => { const i = Math.min(GN, Math.max(0, Math.round((x - X0) / ge))) + 1, j = Math.min(GN, Math.max(0, Math.round((z - Z0) / ge))) + 1, k = j * (GN + 3) + i, a = (gh[k - 1] - gh[k + 1]) / (2 * ge), b = (gh[k - GN - 3] - gh[k + GN + 3]) / (2 * ge), l = Math.hypot(a, 1, b); n.x = a / l; n.y = 1 / l; n.z = b / l; return 1 - n.y; };
  const put = (type, x, z, s, o = {}) => { if (glades.length && TYPES[type].r * s > 0.14 && inGlade(x, z) && (TYPES[type].r * s > 0.32 || rnd() < 0.8)) return; for (const [yx, yz, r] of yards) if ((x - yx) ** 2 + (z - yz) ** 2 < r * r) return; const t = TYPES[type], y = H.heightAt(x, z), k = o.align ?? (t.plant ? 0.25 : 0.85), j = o.tilt ?? (t.plant ? 0.10 : 0.22); const lx = clamp(n.x / n.y * k + (rnd() - 0.5) * 2 * j, -1, 1), lz = clamp(n.z / n.y * k + (rnd() - 0.5) * 2 * j, -1, 1);
    out.push(type, x, y - (t.plant ? 0.015 + 0.02 * s : t.sink * t.r * s) - (1 - n.y) * t.r * s * 0.8, z, s, (rnd() * 256) | 0, Math.round((lx * 0.5 + 0.5) * 255), Math.round((lz * 0.5 + 0.5) * 255), (rnd() * 256) | 0); if (o.yaw !== undefined) out[out.length - 4] = (o.yaw * 256) | 0; };
  for (const [t, x, z, yaw, s] of RIM) if (Math.floor(x / CELL) === cx && Math.floor(z / CELL) === cz) { put(t, x, z, s, { yaw, align: 0, tilt: 0.04 }); }
  const each = (dens, f) => { const N = dens * A, m = Math.floor(N) + (rnd() < N % 1 ? 1 : 0); for (let i = 0; i < m; i++) { const x = X0 + rnd() * CELL, z = Z0 + rnd() * CELL; f(x, z, site(x, z)); } };
  const pick = (base, w) => { let r = rnd() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return base + i; return base; };
  const far = smoothstep(70, 170, mid);
  // --- shrubs
  each(mid < 66 ? 3.7 : 1.15 - 0.80 * far, (x, z, c) => {
    const verge = smoothstep(2.6, 7.5, c.e + noise2(x / 13, z / 13, 26) * 3.5) * smoothstep(1.9, 2.8, c.e); if (rnd() > verge * (1 - c.pan) * (1 - c.river)) return;
    // islands of bush with bare lanes between them, not an even hedge
    const lane = Math.abs(noise2(x / 9.5 + 40, z / 9.5, 31)) + 0.35 * Math.abs(noise2(x / 3.7, z / 3.7, 32)), gap = smoothstep(0.05, 0.22, lane) * smoothstep(-0.48, 0.0, noise2(x / 6.2, z / 6.2, 33) + c.patch * 0.4), tall = noise2(x / 7.5, z / 7.5, 34);
    const p = (0.06 + 0.94 * smoothstep(-0.27, 0.33, c.clump + c.patch * 0.5)) * (0.10 + 0.90 * gap); if (rnd() > p) return;
    const sl = slopeAt(x, z); if (rnd() < smoothstep(0.12, 0.3, sl)) return;
    const grow = (0.42 + rnd() * rnd() * 1.45) * (0.72 + 0.72 * smoothstep(-0.35, 0.55, tall)) + far * 0.3, r = rnd(), rocky = Math.max(c.kop, c.stony * 0.7);
    if (rnd() < c.bank * 0.35) return put(rnd() < 0.3 ? T.burA : rnd() < 0.5 ? T.burB : T.luc + ((rnd() * 3) | 0), x, z, 0.7 + rnd() * 0.5);
    if (c.e > 9 && r < 0.012 + far * 0.02) return put(rnd() < 0.35 ? T.burA : T.burB, x, z, 0.55 + rnd() * 0.5);
    if (r < 0.55) return put(pick(T.roo, [3, 2.4, 2, 1.6]), x, z, grow * 1.02);
    if (r < 0.56 + 0.18 * rocky) return put(pick(T.oth, [0.3, 0.6, 1.4, 2]), x, z, grow * 0.72);
    if (r < 0.80) return put(pick(T.luc, [0.12, 0.4, 1.2, 1.8]), x, z, grow * 0.68);
    if (r < 0.85) return put(pick(T.did, [0.4, 1.2]), x, z, grow * 0.6);
    if (mid < 130) return put(pick(T.lei, [0.5, 1.5]), x, z, 0.7 + rnd() * 0.7); put(T.roo, x, z, grow);
  });
  // --- grass: runoff fringe along the road, tongues between the bushes
  if (mid < 190) each(mid < 60 ? 3.4 : mid < 110 ? 1.4 : 0.5, (x, z, c) => {
    if (c.e < 1.9 || c.pan > 0.5 || c.river > 0.6) return; const wa = c.e + noise2(x / 11, z / 11, 23) * 5 + noise2(x / 3.1, z / 3.1, 24) * 2.2, fringe = smoothstep(1.6, 5.5, wa) * (1 - smoothstep(6.5, 15, wa)), f = Math.max(fringe * smoothstep(-0.25, 0.45, c.clump + noise2(x / 6, z / 6, 25) * 0.8) * 0.8, smoothstep(-0.02, 0.5, c.patch - c.clump * 0.35) * 0.62, 0.05, c.bank * 0.5) * smoothstep(2.0, 3.6, c.e); if (rnd() > f) return;
    slopeAt(x, z); put(pick(T.gra, [2, 1.1 + c.bank, 2.6]), x, z, 0.7 + rnd() * 1.05);
  });
  // --- succulents between stones
  if (mid < 60) each(0.09, (x, z, c) => { if (c.e < 4 || rnd() > Math.max(c.stony, c.kop) * (1 - c.pan)) return; slopeAt(x, z); put(pick(T.che, [2, 1.4, 1]), x, z, 0.7 + rnd() * 0.7); });
  // --- pebbles and stones
  if (mid < 48) each(3.6, (x, z, c) => { if (c.e < 0.4 || c.pan > 0.4) return; const berm = 1 - smoothstep(3, 7, c.e); if (rnd() > Math.max(berm * 0.8, c.stony * 0.75, c.river * 0.8, c.kop, 0.10)) return; slopeAt(x, z); put(T.st + ((rnd() * 5) | 0), x, z, (0.35 + rnd() * rnd() * 1.5) * (c.e < 1.6 ? 0.6 : 1)); });
  if (mid < 30) each(3.2, (x, z, c) => { const a = -c.e; if (a < 0.1) return; const h = q.width / 2, row = Math.max(1 - smoothstep(0.3, 1.2, q.dist), smoothstep(h * 0.6, h, q.dist) * 0.9, 0.06); if (rnd() > row * (0.55 + noise2(x / 5, z / 5, 9))) return; slopeAt(x, z); put(T.st + ((rnd() * 5) | 0), x, z, 0.14 + rnd() * rnd() * 0.32); }); // gravel, all under 3 cm
  if (mid < 110) each(0.42, (x, z, c) => { if (c.e < 3 || c.pan > 0.3) return; if (rnd() > Math.max(c.stony * c.stony * 0.65, c.kop * 0.9, c.river * 0.25, 0.03)) return; slopeAt(x, z); put(T.rock + ((rnd() * 4) | 0), x, z, 0.45 + rnd() * rnd() * 1.9); });
  if (mid < 240) each(0.11, (x, z, c) => { if (c.e < 5 || c.pan > 0.2) return; const sl = slopeAt(x, z), k = smoothstep(0.02, 0.12, sl); if (rnd() > Math.max(c.kop * 0.75, k * 0.8, smoothstep(0.55, 1, c.stony) * smoothstep(0.1, 0.5, c.clump) * 0.4, c.bank * 0.1, 0.004)) return; put(T.bou + ((rnd() * 2) | 0), x, z, 0.5 + rnd() * rnd() * 1.9, { tilt: 0.3 }); });
  each(0.022, (x, z, c) => { if (c.e < 7 || c.pan > 0.2) return; const sl = slopeAt(x, z), k = smoothstep(0.03, 0.14, sl); if (rnd() > Math.max(c.kop * 0.85, k * 0.7, 0.008)) return; put(rnd() < 0.72 ? T.mid + ((rnd() * 2) | 0) : T.big + ((rnd() * 3) | 0), x, z, 0.45 + rnd() * rnd() * 1.1, { tilt: 0.28 }); });
  // --- landmarks
  each(0.0011, (x, z, c) => { if (c.kop < 0.5 || c.e < 12) return; const sl = slopeAt(x, z); if (sl > 0.16) return; put(rnd() < 0.8 ? T.qui : T.qui2, x, z, 1.15 + rnd() * 0.75, { align: 0.05, tilt: 0.07 }); });
  if (mid < 90) each(0.0035, (x, z, c) => { if (c.e < 6 || c.pan > 0.5) return; slopeAt(x, z); put(rnd() < 0.75 ? T.branch : T.trunk, x, z, 0.7 + rnd() * 0.5); });
  return Float32Array.from(out);
}
if (typeof self !== 'undefined' && typeof window === 'undefined') self.onmessage = ({ data }) => { const r = data.cells.map(([x, z]) => placeCell(x, z)); self.postMessage({ i: data.i, cells: data.cells, r }, r.map((a) => a.buffer)); };
