// Cape Town: the beach at Mouille Point and four city streets. Shapes from OpenStreetMap (ODbL), see tools/osm-map.mjs.
// Frame: x = east, z = south, metres. Sea road and coast stand where they really are. The city is moved 2 km towards the sea (CITY), so that a lap is 2.4 km and not 7.
import { smoothstep, lerp, clamp } from './rng.js';
export const ORIGIN = [-720, -1180];                       // game = map - ORIGIN   (map: metres from 33.913 S, 18.4155 E)
export const CITY = [-1240, -1607];                        // city game = map + CITY - ORIGIN
export const cityToGame = (x, z) => [x + CITY[0] - ORIGIN[0], z + CITY[1] - ORIGIN[1]], coastToGame = (x, z) => [x - ORIGIN[0], z - ORIGIN[1]];
const c = (x, z, w, r) => [...cityToGame(x, z), w, r], b = (x, z, w, r) => [...coastToGame(x, z), w, r];
// corners of the road: x, z, width, bend radius. The start line is at the first point.
export const CAPETOWN_LINE = [
  b(-950, -1474, 16, 120), b(-819, -1481, 16, 160), b(-723, -1511, 16, 160), b(-495, -1522, 15, 90), b(-372, -1452, 14, 90), // beach, 28 m from the water line, then up to Beach Road
  b(-262, -1322, 14, 46), c(859, 483, 13, 160), c(645, 712, 14, 34), c(530, 610, 14, 34), c(390, 748, 14, 38),               // Long Street, Riebeek Street, Bree Street
  c(259, 590, 15, 120), b(-1105, -1135, 14, 70), b(-1165, -1300, 14, 58), b(-1075, -1467, 15, 60),                              // Strand Street, then back to the sea
];
// Real water line, west to east. The sea is north of it (z smaller).
const COAST = [[-2200, -1000], [-1700, -1180], [-1597, -1303], [-1585, -1365], [-1550, -1397], [-1507, -1404], [-1396, -1369], [-1354, -1368], [-1196, -1424], [-1165, -1442], [-1123, -1491], [-1075, -1510], [-1040, -1496], [-964, -1502], [-887, -1504], [-813, -1512], [-768, -1525],
  [-715, -1546], [-683, -1555], [-652, -1545], [-604, -1540], [-557, -1548], [-510, -1561], [-449, -1577], [-316, -1575], [-258, -1540], [-133, -1538], [-29, -1534], [120, -1500], [420, -1430], [900, -1380], [1600, -1300]].map(([x, z]) => coastToGame(x, z));
// Metres from the water line: > 0 on land, < 0 in the sea.
export function shore(x, z) {
  let d2 = Infinity, side = 1;
  for (let i = 0; i + 1 < COAST.length; i++) { const [ax, az] = COAST[i], [bx, bz] = COAST[i + 1], ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1), px = x - ax - ex * t, pz = z - az - ez * t, d = px * px + pz * pz; if (d < d2 - 1e-9) { d2 = d; side = ex * (z - az) - ez * (x - ax) >= 0 ? 1 : -1; } }
  if (x < COAST[0][0]) side = z > COAST[0][1] ? 1 : -1; else if (x > COAST[COAST.length - 1][0]) side = z > COAST[COAST.length - 1][1] ? 1 : -1;
  return side * Math.sqrt(d2);
}
export const SEA_LEVEL = 0;
// Parts of the lap in metres from the start, found once per track: where the bird runs on sand, on the sea road and between the houses.
export function zones(track) {
  const at = (x, z) => track.project(x, z, {}).s, A = CAPETOWN_LINE;
  return { sandFrom: track.mod(-70), sandTo: at(A[3][0], A[3][1]) + 10, cityFrom: at(A[5][0], A[5][1]) + 45, cityTo: at(A[10][0], A[10][1]) };
}
const within = (s, a, b) => (a <= b ? s >= a && s <= b : s >= a || s <= b);
// Room beside the road before a solid wall (house fronts, barriers). null = open.
export function CAPETOWN_WALL(track) { const Z = zones(track); return (s) => (within(s, Z.cityFrom, Z.cityTo) ? 3.4 : 7); }

export function createCapeTownHeights(track, { fbm, noise2 }) {
  const Z = zones(track), q = {}, tmp = {};
  function base(x, z) { // natural ground: sea bed, beach, then a slow climb to the city
    const d = shore(x, z) + 5 * noise2(x / 46, z / 46, 11) + 1.2 * noise2(x / 9, z / 9, 12);
    if (d < 0) return Math.max(-9, d > -20 ? d * 0.08 : -1.6 + (d + 20) * 0.05) + 0.03 * noise2(x / 5, z / 5, 13) * Math.min(1, -d / 6);
    const up = clamp((z + 60) / 900, 0, 1.6);
    const beach = d < 18 ? d * 0.08 : 2.5 - 1.06 * Math.exp((18 - d) * 0.0755); // 8 % at the water line, so that the waves run up and drain
    return beach + 1.1 * smoothstep(34, 80, d) + 13 * up * up * smoothstep(40, 160, d) + fbm(x / 210, z / 210, 3, 5) * 0.8 * smoothstep(20, 120, d) + 0.05 * noise2(x / 4, z / 4, 14) * smoothstep(8, 20, d) * (1 - smoothstep(60, 90, d));
  }
  const M = 640, road = new Float64Array(M); for (let i = 0; i < M; i++) { track.sample((i / M) * track.length, tmp); road[i] = base(tmp.x, tmp.z); }
  for (let p = 0; p < 60; p++) { const k = road.slice(); for (let i = 0; i < M; i++) road[i] = (k[(i + M - 1) % M] + 2 * k[i] + k[(i + 1) % M]) / 4; }
  const roadH = (s) => { const f = (track.mod(s) / track.length) * M, i = Math.floor(f), t = f - i, p0 = road[(i + M - 1) % M], p1 = road[i % M], p2 = road[(i + 1) % M], p3 = road[(i + 2) % M]; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); };
  const sandy = (s) => { // 1 on the beach, 0 on tar, with 14 m of blown sand between
    const L = track.length, a = Z.sandFrom, len = track.mod(Z.sandTo - a), u = track.mod(s - a); return u < len ? smoothstep(0, 14, u) * (1 - smoothstep(len - 14, len, u)) : 0; };
  const KERB = 0.13;
  function heightAt(x, z) {
    track.project(x, z, q, 60); if (q.dist > 48) return base(x, z);
    const half = q.width / 2, d = q.dist < 22 ? Math.min(q.dist, Math.abs(q.lateral)) : q.dist, e = d - half, sd = sandy(q.s);
    const crown = 0.09 * (1 - Math.min(1, (d / half) * (d / half))), kerb = KERB * smoothstep(0, 0.12, e), k = smoothstep(half + 6, half + 38, q.dist);
    const beach = noise2(x / 2.6, z / 2.6, 21) * 0.035 + noise2(x / 8, z / 8, 22) * 0.06; // trodden sand
    const r = roadH(q.s) + crown + kerb, n = k > 0 || sd > 0 ? base(x, z) : 0, y = k <= 0 ? r : lerp(r, n, k);
    return sd > 0 ? lerp(y, n + beach * (1 - k), sd) : y; // on the beach the road lies on the natural slope, nothing hides the surf
  }
  function normalAt(x, z, out = {}) { const e = 0.4, hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e), l = Math.hypot(hx, 2 * e, hz); out.x = -hx / l; out.y = (2 * e) / l; out.z = -hz / l; return out; }
  // 'tar' | 'paving' | 'sand' | 'grass'
  function surfaceAt(x, z) {
    track.project(x, z, q, 70); const e = q.dist - q.width / 2, near = q.dist !== Infinity;
    if (near && e < 7 && sandy(q.s) > 0.45) return 'sand'; if (near && e < 0) return 'tar'; if (near && e < 5) return 'paving'; return shore(x, z) < 36 ? 'sand' : 'grass';
  }
  return { heightAt, normalAt, surfaceAt, sandy, zones: Z, base, KERB };
}
