// Constants shared by client, server and tests. No three.js imports in shared/.
export const TICK = 1 / 60;          // simulation step, seconds
export const NET_HZ = 20;            // server snapshots per second
export const MAX_RACERS = 8;
export const DEFAULT_LAPS = 2;
export const WORLD_SIZE = 3200;      // metres, terrain is centred on 0,0
export const SEED = 1887;
export const OSTRICH = {
  height: 2.45,        // metres to top of head
  hip: 1.25,           // hip height
  radius: 0.55,        // body collision radius
  topSpeed: 19.5,      // m/s, about 70 km/h
};
// Stride length (metres for a full L+R cycle) as function of speed. Sim, animation, dust and audio
// all derive foot contact from the same phase so they can never drift apart.
export const strideLength = (v) => 1.5 + 0.34 * Math.max(0, v);
// stride phase is in cycles (0..1 = full L+R cycle, unwrapped). Left foot lands at phase n+0.0, right at n+0.5.
export function footfalls(prev, now) {
  const out = [];
  for (let k = Math.floor(prev * 2) + 1; k <= Math.floor(now * 2); k++) out.push(((k % 2) + 2) % 2); // 0 = left, 1 = right
  return out;
}
