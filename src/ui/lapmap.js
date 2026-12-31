// A small drawing of the lap, north up, from the real course. lapMap(track) -> svg
import { svg } from './dom.js';
export function lapMap(track, W = 190, H = 136, pad = 12) {
  const P = [], n = 150; let cx = 0, cz = 0; for (let i = 0; i < n; i++) { const p = track.sample((i / n) * track.length); P.push([p.x, p.z]); cx += p.x / n; cz += p.z / n; }
  const lo = [0, 1].map((k) => Math.min(...P.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...P.map((p) => p[k]))), k = Math.min((W - 2 * pad) / (hi[0] - lo[0]), (H - 2 * pad) / (hi[1] - lo[1])), at = ([x, z]) => [W / 2 + (x - (lo[0] + hi[0]) / 2) * k, H / 2 + (z - (lo[1] + hi[1]) / 2) * k];
  const d = 'M' + P.map((p) => at(p).map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z', s = track.sample(0), [x, y] = at([s.x, s.z]), dx = Math.sin(s.yaw), dy = Math.cos(s.yaw), out = -dy * (x - at([cx, cz])[0]) + dx * (y - at([cx, cz])[1]) > 0 ? 1 : -1, l = (a, b) => `${(x + dx * a - dy * b).toFixed(1)} ${(y + dy * a + dx * b).toFixed(1)}`;
  // the road with its two edges, a bar at the start line and an arrow outside the loop for the way they run
  return svg(`0 0 ${W} ${H}`, `<path d="${d}" class="edge"/><path d="${d}" class="bed"/><path d="M${l(0, -7.5)}L${l(0, 7.5)}" class="line"/><path d="M${l(24, out * 10)}L${l(12, out * 15.5)}L${l(12, out * 4.5)}ZM${l(1, out * 10)}L${l(13, out * 10)}" class="way"/>`, 'lap');
}
