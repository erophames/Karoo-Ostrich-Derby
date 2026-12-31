// Numbers shared by the mountain bake (tools/optimize-capetown-land-far.mjs) and the mountain in the game (terrainFar.js).
export const FAR = { x0: -4096, z0: -2048, size: 8192, k: 0.85, cx: 30, cz: 180 };                                   // whole area in game metres
export const PANO = { x: 100, y: 8, z: 60, w: 8192, h: 1344, a0: -1.02, a1: 0.60, e0: 0.004, e1: 0.27, r0: 2100, r1: 7000 }; // seen from here: angle from south (+ = east), tangent of the height angle, distance
export const NEAR = { x0: -2360, z0: 180, size: 2560, n: 2048 };                                                       // plan of Signal Hill
export function farToMap(x, z) { // game metres -> map metres (from 33.913 S, 18.4155 E). Signal Hill is pushed south, away from the moved coast
  { // Table Mountain and Devil's Peak are turned 14 degrees west about the city, so that the flat top stands at the end of Long Street. Lion's Head and Signal Hill stay
    const dx = x - 300, r = Math.hypot(dx, z), a = Math.atan2(dx, z) * 180 / Math.PI, sm = (p, q, v) => { const t = Math.min(1, Math.max(0, (v - p) / (q - p))); return t * t * (3 - 2 * t); }, b = (a + 14 * sm(1200, 3000, r) * Math.min(1, Math.max(0, (a + 46) / 8)) * (1 - sm(15, 85, a))) * Math.PI / 180; x = 300 + Math.sin(b) * r; z = Math.cos(b) * r; }
  const qx = FAR.cx + (x - FAR.cx) / FAR.k, qz = FAR.cz + (z - FAR.cz) / FAR.k, mz = qz < 1120 ? qz - 420 : qz > 3773 ? qz + 427 : 700 + (qz - 1120) * (3500 / 2653), T = Math.min(1, Math.max(0, (mz - 700) / 3500)); return [qx + 170 + 350 * T, mz];
}
