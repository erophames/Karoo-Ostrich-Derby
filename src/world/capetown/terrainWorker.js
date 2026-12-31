// Builds one chunk of Cape Town ground: positions, normals, track coordinates, distance to the water line and masks. Same height function as the race.
import { createTrack } from '../../../shared/track.js';
import { createHeights } from '../../../shared/heights.js';
import { smoothstep } from '../../../shared/rng.js';
import { shore } from '../../../shared/capetown.js';
const track = createTrack('capetown'), H = createHeights(track), q = {};
// The real Beach Road runs beside the beach, between the lawn and the flats. Signed distance (+ = land side) and metres along it go to the shader. From OpenStreetMap.
export const BEACH_ROAD = [[-638, -111], [-454, -175], [-298, -229], [-213, -259], [-152, -275], [-13, -289], [65, -297], [142, -305], [231, -314], [272, -318]];
let run = 0; const LEGS = BEACH_ROAD.slice(1).map(([bx, bz], i) => { const [ax, az] = BEACH_ROAD[i], l = Math.hypot(bx - ax, bz - az), o = [ax, az, (bx - ax) / l, (bz - az) / l, l, run]; run += l; return o; });
function beachRoad(x, z, out) { let b = 1e18; for (const [ax, az, ux, uz, l, s] of LEGS) { const px = x - ax, pz = z - az, t = Math.max(0, Math.min(l, px * ux + pz * uz)), dx = px - ux * t, dz = pz - uz * t, d = dx * dx + dz * dz; if (d < b) { b = d; out[0] = Math.sqrt(d) * (ux * pz - uz * px >= 0 ? 1 : -1); out[1] = s + t; } } }
// The kerb stones are meshes of the city. The step of the ground mesh starts 0.4 m behind their edge, or the coarse grid would stick out in front of them. The race uses heightAt without this.
function meshHeight(x, z) {
  const y = H.heightAt(x, z); track.project(x, z, q, 70); if (q.dist > 12) return y; const d = Math.min(q.dist, Math.abs(q.lateral)) - q.width / 2;
  return d <= 0 || d > 0.6 ? y : y - H.KERB * (1 - H.sandy(q.s)) * (smoothstep(0, 0.12, d) - smoothstep(0.4, 0.52, d));
}
export function buildChunk({ x0, z0, size, n }) {
  const m = n + 1, w = n + 3, e = size / n, hs = new Float32Array(w * w), pos = new Float32Array(m * m * 3), nor = new Int8Array(m * m * 4), road = new Int16Array(m * m * 4), mask = new Uint8Array(m * m * 4), shoreRoad = new Int16Array(m * m * 2), br = [0, 0];
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) hs[j * w + i] = meshHeight(x0 + (i - 1) * e, z0 + (j - 1) * e);
  let lo = Infinity, hi = -Infinity; track.project(x0 + size / 2, z0 + size / 2, q); const sMid = q.s, LL = track.length, Z = H.zones;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const k = j * m + i, c = (j + 1) * w + i + 1, y = hs[c], x = x0 + i * e, z = z0 + j * e, hx = hs[c - 1], hX = hs[c + 1], hz = hs[c - w], hZ = hs[c + w];
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z; lo = Math.min(lo, y); hi = Math.max(hi, y);
    const nx = hx - hX, nz = hz - hZ, l = Math.hypot(nx, 2 * e, nz); nor[k * 4] = (nx / l) * 127; nor[k * 4 + 1] = ((2 * e) / l) * 127; nor[k * 4 + 2] = (nz / l) * 127;
    track.project(x, z, q, 70); const none = q.dist === Infinity, lat = none ? 150 : Math.min(150, q.dist < 12 ? Math.abs(q.lateral) : q.dist); let ds = q.s - sMid; if (ds > LL / 2) ds -= LL; else if (ds < -LL / 2) ds += LL;
    road[k * 4] = (!none && q.lateral < 0 ? -lat : lat) * 200; road[k * 4 + 1] = none ? 14000 : q.width * 1000; road[k * 4 + 2] = Math.max(-32000, Math.min(32000, none ? 0 : (sMid + ds) * 12)); // metres * 200, metres * 1000, metres along * 12
    road[k * 4 + 3] = Math.max(-160, Math.min(160, shore(x, z))) * 200; // metres from the water line * 200
    beachRoad(x, z, br); shoreRoad[k * 2] = Math.max(-600, Math.min(600, br[0])) * 50; shoreRoad[k * 2 + 1] = br[1] * 20;
    const u = track.mod(q.s - Z.cityFrom + 30), city = !none && u < track.mod(Z.cityTo - Z.cityFrom) + 40;
    mask[k * 4] = none ? 0 : H.sandy(q.s) * 255; mask[k * 4 + 1] = city ? 255 : 0; mask[k * 4 + 2] = 127 + Math.max(-1, Math.min(1, (hx + hX + hz + hZ - 4 * y) / e)) * 127;
  }
  return { pos, nor, road, mask, shoreRoad, lo, hi };
}
self.onmessage = (ev) => { const r = buildChunk(ev.data); self.postMessage({ id: ev.data.id, ...r }, [r.pos.buffer, r.nor.buffer, r.road.buffer, r.mask.buffer, r.shoreRoad.buffer]); };
