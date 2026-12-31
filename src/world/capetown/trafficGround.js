// Is the ground hard (tar or paving) here? Same rules as terrainMaterial.js ("where is what"), without its noise: where the noise could show grass or sand the answer is no.
// cover = (x, z) => [r, g, b] 0..255 from public/tex/capetown/ground/cover.webp, 1 m per pixel, x and z from -1024 to 1024.
import { shore } from '../../../shared/capetown.js';
export const BEACH_ROAD = [[-638, -111], [-454, -175], [-298, -229], [-213, -259], [-152, -275], [-13, -289], [65, -297], [142, -305], [231, -314], [272, -318]]; // same line as terrainWorker.js (a worker, so it cannot be imported here)
export function hardGround({ track, heights, cover }) {
  const q = {}, Z = heights.zones, beachRoad = (x, z) => { let b = 1e9, r = 1e9; for (let i = 1; i < BEACH_ROAD.length; i++) { const [ax, az] = BEACH_ROAD[i - 1], [bx, bz] = BEACH_ROAD[i], l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l, px = x - ax, pz = z - az, t = Math.max(0, Math.min(l, px * ux + pz * uz)), d = Math.hypot(px - ux * t, pz - uz * t); if (d < b) { b = d; r = d * (ux * pz - uz * px >= 0 ? 1 : -1); } } return r; };
  return (x, z) => {
    track.project(x, z, q, 70); const none = q.dist === Infinity, lat = none ? 150 : q.lateral, e = none ? 150 : (q.dist < 12 ? Math.abs(lat) : q.dist) - q.width / 2, sandy = none ? 0 : heights.sandy(q.s), city = !none && track.mod(q.s - Z.cityFrom + 30) < track.mod(Z.cityTo - Z.cityFrom) + 38;
    if (sandy > 0.01 && e < 18) return false; if (e < 2.9) return true; const joins = x > 100 && lat >= 0, bl = beachRoad(x, z);
    if (e > 3 && !joins && bl > -12.4 && bl < 10) return true; if (shore(x, z) < 50) return false; if (city && e < 5) return true;
    const c = cover(x, z); if (c[2] > 215) return true; return c[0] > 145 && (city || e > 3.1) && !(bl < 0 && bl > -16) && !(x > 225 && z < -190 && lat >= 0 && e < 40);
  };
}
export async function loadCover() { // 8 bit picture -> look-up. Only the part around the course is kept.
  const r = await fetch('/tex/capetown/ground/cover.webp'); if (!r.ok) throw new Error('cover.webp ' + r.status); const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), X = 324, Y = 624, W = 1300, H = 900, c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }); c.drawImage(b, -X, -Y); b.close(); const d = c.getImageData(0, 0, W, H).data;
  return (x, z) => { const i = Math.floor(x + 1024) - X, j = Math.floor(z + 1024) - Y; if (i < 0 || j < 0 || i >= W || j >= H) return [0, 0, 0]; const k = (j * W + i) * 4; return [d[k], d[k + 1], d[k + 2]]; };
}
