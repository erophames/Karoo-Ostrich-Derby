// Builds one terrain chunk: positions, normals, track coordinates and masks. Same height function as the game.
import { createTrack } from '../../shared/track.js';
import { createHeights, noise2, PAN, riverZ } from '../../shared/heights.js';
import { smoothstep } from '../../shared/rng.js';
const track = createTrack(globalThis.name), H = createHeights(track), q = {};
export function buildChunk({ x0, z0, size, n }) {
  const m = n + 1, w = n + 3, e = size / n, hs = new Float32Array(w * w), pos = new Float32Array(m * m * 3), nor = new Int8Array(m * m * 4), road = new Int16Array(m * m * 4), mask = new Uint8Array(m * m * 4);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) hs[j * w + i] = H.heightAt(x0 + (i - 1) * e, z0 + (j - 1) * e);
  let lo = Infinity, hi = -Infinity; track.project(x0 + size / 2, z0 + size / 2, q); const sMid = q.s, LL = track.length;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const k = j * m + i, c = (j + 1) * w + i + 1, y = hs[c], x = x0 + i * e, z = z0 + j * e, hx = hs[c - 1], hX = hs[c + 1], hz = hs[c - w], hZ = hs[c + w];
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z; lo = Math.min(lo, y); hi = Math.max(hi, y);
    const nx = hx - hX, nz = hz - hZ, l = Math.hypot(nx, 2 * e, nz); nor[k * 4] = (nx / l) * 127; nor[k * 4 + 1] = ((2 * e) / l) * 127; nor[k * 4 + 2] = (nz / l) * 127;
    track.project(x, z, q, 70); const lat = q.dist === Infinity ? 150 : Math.min(150, q.dist < 12 ? Math.abs(q.lateral) : q.dist);
    let ds = q.s - sMid; if (ds > LL / 2) ds -= LL; else if (ds < -LL / 2) ds += LL;
    road[k * 4] = (q.lateral < 0 ? -lat : lat) * 200; road[k * 4 + 1] = q.width * 1000; road[k * 4 + 2] = Math.max(-32000, Math.min(32000, (sMid + ds) * 12)); // metres * 200, metres * 1000, metres along * 12
    const pd = Math.hypot(x - PAN[0], z - PAN[1]) + 9 * noise2(x / 11, z / 11, 4) + 4 * noise2(x / 3.7, z / 3.7, 14), pan = 1 - smoothstep(PAN[2] * 0.72, PAN[2] * 1.15, pd);
    const rv = Math.abs(x) < 850 ? 1 - smoothstep(3.5, 8.5, Math.abs(z - riverZ(x)) * 0.86 + 1.5 * noise2(x / 9, z / 9, 15)) : 0;
    const curv = (hx + hX + hz + hZ - 4 * y) / (e * e), cl = Math.max(-1, Math.min(1, curv * (e > 1.5 ? e * 2.4 : Math.max(1, e) * 0.9))); // > 0 hollow, < 0 ridge
    mask[k * 4] = pan * 255; mask[k * 4 + 1] = rv * 255; mask[k * 4 + 2] = 127 + cl * 127; mask[k * 4 + 3] = 0;
  }
  return { pos, nor, road, mask, lo, hi };
}
self.onmessage = (ev) => { const r = buildChunk(ev.data); self.postMessage({ id: ev.data.id, ...r }, [r.pos.buffer, r.nor.buffer, r.road.buffer, r.mask.buffer]); };
