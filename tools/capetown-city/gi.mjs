// Light that a wall gets inside the street canyon: share of open sky, light bounced from sunny walls and tar, height of the skyline opposite. Ray marching over a 1 m height map of the town.
import { inside } from './plan.mjs'; import fs from 'node:fs';
export const sun = (() => { const m = JSON.parse(fs.readFileSync('public/hdri/capetown/sky.json')); const l = Math.hypot(...m.sunDir); return m.sunDir.map((v) => v / l); })();
export function createGI(buildings, heightAt) {
  const x0 = -960, z0 = -460, W = 2000, H = 1300, top = new Float32Array(W * H), gnd = new Float32Array(W * H), C = 8, cw = W / C + 1, g8 = new Float32Array(cw * (H / C + 2));
  for (let j = 0; j < H / C + 2; j++) for (let i = 0; i < cw; i++) g8[j * cw + i] = heightAt(x0 + i * C, z0 + j * C);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = i / C | 0, b = j / C | 0, u = i / C - a, v = j / C - b, k = b * cw + a; gnd[j * W + i] = top[j * W + i] = (g8[k] * (1 - u) + g8[k + 1] * u) * (1 - v) + (g8[k + cw] * (1 - u) + g8[k + cw + 1] * u) * v; }
  for (const b of buildings) { if (b.min > 4) continue; let lx = 1e9, hx = -1e9, lz = 1e9, hz = -1e9; for (const [x, z] of b.p) { lx = Math.min(lx, x); hx = Math.max(hx, x); lz = Math.min(lz, z); hz = Math.max(hz, z); } for (let j = Math.max(0, Math.floor(lz - z0)); j <= Math.min(H - 1, hz - z0); j++) for (let i = Math.max(0, Math.floor(lx - x0)); i <= Math.min(W - 1, hx - x0); i++) if (inside(x0 + i + 0.5, z0 + j + 0.5, b.p)) top[j * W + i] = Math.max(top[j * W + i], b.top); }
  const at = (x, z) => { const i = Math.floor(x - x0), j = Math.floor(z - z0); return i < 0 || j < 0 || i >= W || j >= H ? -1e3 : top[j * W + i]; }, ground = (x, z) => { const i = Math.floor(x - x0), j = Math.floor(z - z0); return i < 0 || j < 0 || i >= W || j >= H ? 4 : gnd[j * W + i]; };
  const hl = Math.hypot(sun[0], sun[2]), sx = sun[0] / hl, sz = sun[2] / hl, st = sun[1] / hl;
  const lit = (x, y, z) => { for (let d = 1.6; d < 560; d += Math.max(0.9, d * 0.05)) { const h = y + d * st; if (h > 150) return 1; if (at(x + sx * d, z + sz * d) > h) return 0; } return 1; };
  const DIR = []; for (let a = 0; a < 12; a++) for (let e = 0; e < 5; e++) { const u = (e + 0.5) / 5, th = Math.asin(Math.sqrt(u)), ph = (a + (e % 2) * 0.5) / 12 * Math.PI * 2; DIR.push([Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)]); } // cosine weighted round z
  // returns [sky 0..1, bounce 0..1 (share of the full sun irradiance), tan of the skyline]
  function probe(x, y, z, nx, ny, nz) {
    let sky = 0, bo = 0, hor = 0; const up = Math.abs(ny) > 0.9, tx = up ? 1 : nz, tz = up ? 0 : -nx, bx = up ? 0 : 0, by = up ? 0 : 1, bz = up ? 1 : 0;
    for (const [a, b, c] of DIR) { const dx = a * tx + b * bx + c * nx, dy = b * by + c * ny, dz = a * tz + b * bz + c * nz; let hit = 0;
      for (let d = 1.4; d < 420; d *= 1.22) { const X = x + dx * d, Y = y + dy * d, Z = z + dz * d; if (Y > 160) break; const h = at(X, Z); if (h > Y) { const g = ground(X, Z), floor = Y <= g + 1.2 || h <= g + 0.6; hit = 1;
        if (floor) { const t = dy < -1e-3 ? Math.min(d, (y - g) / -dy) : d, L = lit(x + dx * t, g + 0.3, z + dz * t); bo += 0.17 * sun[1] * L; sky += 0.05; } else { const X0 = x + dx * d / 1.22, Z0 = z + dz * d / 1.22, l = Math.hypot(dx, dz) || 1, f = Math.max(0.12, -(sx * dx + sz * dz) / l); bo += 0.42 * hl * f * lit(X0, Y, Z0); sky += 0.17; } break; } }
      if (!hit) { if (dy > 0) sky += 1; else { sky += 0.1; bo += 0.17 * sun[1]; } } }
    for (let k = -3; k <= 3; k++) { const a = k * 0.3, dx = nx * Math.cos(a) + tx * Math.sin(a), dz = nz * Math.cos(a) + tz * Math.sin(a); for (let d = 3; d < 420; d *= 1.18) hor = Math.max(hor, (at(x + dx * d, z + dz * d) - y) / d * (1 - Math.abs(k) * 0.12)); }
    return [Math.min(1, sky / DIR.length), bo / DIR.length * 1.3, Math.max(0, hor)];
  }
  return { probe, lit, at, ground, x0, z0, W, H };
}
