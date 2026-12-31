// What grows and lies where. Shared by scatter.js (drawing) and scatterWorker.js (placing). Order matters: the index is the type id.
// lod: distance in metres at scale 1 where LOD0 -> LOD1 and LOD1 -> last LOD/impostor, end: gone. imp: has an impostor.
const P = (asset, v, r, lod, end, o = {}) => ({ asset, v, r, lod, end, imp: true, plant: true, sway: 1, tint: [1, 1, 1], sat: 1, ...o });
const R = (asset, v, r, lod, end, o = {}) => ({ asset, v, r, lod, end, imp: false, plant: false, tint: [1, 1, 1], sat: 1, sink: 0.16, ...o });
const OLIVE = [0.96, 0.92, 0.86], BOSSIE = [2.05, 1.78, 1.62], STONE = [0.84, 0.71, 0.60];
export const TYPES = [
  P('searsia_burchellii', 0, 1.7, [20, 50], 460, { tint: OLIVE, sat: 0.62, sway: 0.5 }), P('searsia_burchellii', 1, 1.1, [18, 42], 400, { tint: OLIVE, sat: 0.6, sway: 0.5 }),
  P('searsia_lucida', 0, 0.75, [17, 40], 380, { tint: OLIVE, sat: 0.55, sway: 0.6 }), P('searsia_lucida', 1, 0.55, [14, 32], 330, { tint: OLIVE, sat: 0.5, sway: 0.6 }), P('searsia_lucida', 2, 0.5, [12, 27], 300, { tint: OLIVE, sat: 0.5, sway: 0.6 }), P('searsia_lucida', 3, 0.2, [10, 20], 170, { tint: OLIVE, sat: 0.5 }),
  P('wild_rooibos_bush', 0, 0.42, [12, 26], 280, { tint: BOSSIE, sat: 0.5 }), P('wild_rooibos_bush', 1, 0.26, [11, 23], 240, { tint: BOSSIE, sat: 0.55 }), P('wild_rooibos_bush', 2, 0.24, [10, 21], 220, { tint: BOSSIE, sat: 0.6 }), P('wild_rooibos_bush', 3, 0.19, [9, 19], 200, { tint: BOSSIE, sat: 0.5 }),
  P('othonna_cerarioides', 0, 0.5, [15, 34], 330, { tint: [1, 0.98, 0.9], sat: 0.55, sway: 0.4 }), P('othonna_cerarioides', 1, 0.45, [14, 30], 300, { tint: [1, 0.98, 0.9], sat: 0.55, sway: 0.4 }), P('othonna_cerarioides', 2, 0.32, [11, 25], 260, { tint: [1, 0.98, 0.88], sat: 0.5, sway: 0.4 }), P('othonna_cerarioides', 3, 0.22, [9, 19], 200, { tint: [1, 0.98, 0.88], sat: 0.5, sway: 0.4 }),
  P('didelta_spinosa', 0, 0.75, [15, 34], 330, { tint: [0.74, 0.70, 0.72], sat: 0.5, sway: 0.5 }), P('didelta_spinosa', 1, 0.5, [12, 27], 260, { tint: [0.74, 0.70, 0.72], sat: 0.5, sway: 0.5 }),
  P('leipoldtia_schultzei', 0, 0.32, [9, 18], 110, { tint: [1.05, 0.95, 0.85], sat: 0.8, sway: 0.2 }), P('leipoldtia_schultzei', 1, 0.3, [9, 18], 110, { tint: [1.05, 0.95, 0.85], sat: 0.7, sway: 0.2 }),
  P('quiver_tree_01', 0, 0.6, [22, 60], 700, { sway: 0.06, sat: 0.85 }), P('quiver_tree_02', 0, 0.45, [18, 45], 600, { sway: 0.06, sat: 0.8 }),
  P('dry_grass', 0, 0.16, [8, 17], 150, { sway: 2.2, tint: [0.84, 0.78, 0.70], sat: 0.8 }), P('dry_grass', 1, 0.14, [8, 17], 150, { sway: 2.4, tint: [0.84, 0.78, 0.70], sat: 0.8 }), P('dry_grass', 2, 0.1, [6, 13], 90, { sway: 2, tint: [0.80, 0.74, 0.66], sat: 0.8 }),
  P('cheiridopsis_succulent', 0, 0.13, [6, 14], 32, { imp: false, sway: 0, sat: 0.7 }), P('cheiridopsis_succulent', 1, 0.2, [7, 16], 40, { imp: false, sway: 0, sat: 0.7 }), P('cheiridopsis_succulent', 2, 0.3, [8, 19], 45, { imp: false, sway: 0, sat: 0.7 }),
  R('namaqualand_boulder_02', 0, 1.25, [16, 60], 800), R('namaqualand_boulder_03', 0, 1.4, [18, 65], 900, { sat: 0.8 }), R('namaqualand_boulder_04', 0, 1.2, [18, 65], 900, { sat: 0.8 }), R('namaqualand_boulder_05', 0, 0.6, [10, 38], 420, { tint: [0.46, 0.375, 0.315] }), R('namaqualand_boulder_06', 0, 0.55, [10, 38], 420),
  R('namaqualand_boulders_01', 0, 0.26, [7, 26], 220, { tint: [0.82, 0.74, 0.68] }), R('namaqualand_boulders_01', 1, 0.26, [7, 26], 220, { tint: [0.82, 0.74, 0.68] }),
  ...[0, 1, 2, 3].map((v) => R('namaqualand_rocks_01', v, 0.1, [4, 13], 75, { tint: STONE, sat: 0.38 })), ...[0, 1, 2, 3, 4].map((v) => R('namaqualand_stones_01', v, 0.05, [3, 8], 34, { tint: STONE, sat: 0.6, shadowless: true })),
  R('dead_quiver_branch_01', 0, 0.2, [8, 24], 90, { flat: true, sink: 0.03 }), R('dead_quiver_trunk', 0, 0.3, [12, 40], 200, { flat: true, sink: 0.02, tint: [0.66, 0.60, 0.53] }),
  R('namaqualand_cliff_01', 0, 3.6, [14, 60], 1200, { tint: [0.82, 0.72, 0.66], sink: 0.12 }), R('namaqualand_cliff_02', 0, 8, [14, 60], 1200, { tint: [0.92, 0.84, 0.78], sink: 0.1 }),
];
export const id = (asset, v = 0) => { const i = TYPES.findIndex((t) => t.asset === asset && t.v === v); if (i < 0) throw new Error('species ' + asset + v); return i; };
export const CELL = 32, REACH = 430; // plants stand up to REACH metres from the track
export const signature = (H) => { let a = 0; for (let i = 0; i < 60; i++) a += H.heightAt(Math.sin(i * 1.7) * 400 + 150, Math.cos(i * 2.3) * 430 - 60) * (1 + i * 0.01); return `${a.toFixed(3)}|${TYPES.length}|${CELL}|${REACH}`; };
export function cellList(track) {
  const pts = []; for (let i = 0; i < track.N; i += 8) pts.push([track.px[i], track.pz[i]]); const jobs = [], lim = (REACH + CELL * 0.7) ** 2; let lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const [x, z] of pts) { lo = [Math.min(lo[0], x), Math.min(lo[1], z)]; hi = [Math.max(hi[0], x), Math.max(hi[1], z)]; }
  for (let a = Math.floor((lo[0] - REACH) / CELL); a <= (hi[0] + REACH) / CELL; a++) for (let b = Math.floor((lo[1] - REACH) / CELL); b <= (hi[1] + REACH) / CELL; b++) { const x = (a + 0.5) * CELL, z = (b + 0.5) * CELL; if (pts.some(([p, q]) => (p - x) ** 2 + (q - z) ** 2 < lim)) jobs.push([a, b]); } return jobs;
}
// The jackal-proof fence: distance from the road edge at s. Right side all round, left side only on the main straight
export const fenceOff = (s, side) => (side < 0 ? 6.6 : 8.2) + 0.8 * Math.sin(s / 47) + 0.35 * Math.sin(s / 19);
// Trampled clearings behind it where wild ostriches come to stand. spectators.js picks about half of them per race, the scatter leaves them open.
// One every 43 m: on the outside of bends, where the runners look, and on alternate sides of the straights. [s, side]
export function gladeSites(track) {
  const o = {}, l = [[-36, -1], [-4, -1], [40, 1], [70, -1], [108, 1], [150, -1], [195, 1]]; for (let i = 0, s = 238; s < track.length - 60; s += 43, i++) { const c = track.sample(s + 20, o).curvature; l.push([s, Math.abs(c) > 0.0035 && i % 5 !== 3 ? -Math.sign(c) : (i >> 1) & 1 ? 1 : -1]); }
  return l.map(([s, side]) => { const at = (q, d) => { const p = track.sample((q + track.length) % track.length, o), l = side * (p.width / 2 + d); return [p.x + Math.cos(p.yaw) * l, p.z - Math.sin(p.yaw) * l]; }, d = side < 0 ? 9.6 : s < 336 ? 11.2 : 8.4; return { s, side, a: at(s, d), b: at(s - 26, 3), e: at(s + 32, d + 13) }; }); // a: where they stand, b: towards the road the way the runners come, e: open ground behind them, so that they stand out against bare sand
}
