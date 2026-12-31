// Shared by the sim tests and tests/simulate.mjs
import { createTrack } from '../shared/track.js';
import { createHeights } from '../shared/heights.js';
import { ROSTER } from '../shared/roster.js';
import { RaceSim, breedParams, maxYawRate } from '../shared/sim.js';
import { racingLine, cornerSpeed } from '../shared/ai.js';
import { mulberry32, wrapAngle, clamp } from '../shared/rng.js';
import { TICK } from '../shared/config.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export const track = createTrack(), heights = createHeights(track);
// The same land, read from a 1 m grid that is filled on first use (bilinear). Same slopes, within centimetres, about 10 times cheaper.
// For races where the height function itself is not under test. Outside the box it asks the real one.
export const landscape = (() => {
  const X0 = -90, Z0 = -520, W = 530, D = 920, g = new Float64Array(W * D).fill(NaN);
  const at = (i, j) => { const k = j * W + i, v = g[k]; return v === v ? v : (g[k] = heights.heightAt(X0 + i, Z0 + j)); };
  return { ...heights, heightAt(x, z) {
    const u = x - X0, w = z - Z0; if (!(u >= 0 && w >= 0 && u < W - 1 && w < D - 1)) return heights.heightAt(x, z);
    const i = u | 0, j = w | 0, a = u - i, b = w - j; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  } };
})();
export const grid = (seed, { human = -1, n = 8, breeds } = {}) => { // random breeds, seeded
  const rnd = mulberry32(seed * 7919 + 13);
  return Array.from({ length: n }, (_, i) => ({ id: 'r' + i, name: 'R' + i, breed: breeds ? breeds[i % breeds.length] : ROSTER[Math.floor(rnd() * ROSTER.length)].id, isBot: i !== human }));
};
export const makeSim = (o = {}) => new RaceSim({ track, heights: o.heights || heights, racers: o.racers || grid(o.seed ?? 1, o), seed: o.seed ?? 1, laps: o.laps ?? 2, difficulty: o.difficulty });
export function runRace(sim, { inputs, maxT = 420, onStep, until } = {}) {
  const ev = []; const map = new Map();
  while (sim.phase !== 'finish' && sim.time < maxT && !until?.(sim)) { inputs?.(sim, map); sim.step(TICK, map); const e = sim.drainEvents(); for (const x of e) ev.push(x); onStep?.(sim, e); }
  return ev;
}
// Keyboard player of average skill: keys are on or off, 0.22 s late, wide lines, sprints on feeling, forgets the corner now and then.
export function averageHuman(sim, id, seed, skill = 0) {
  const rnd = mulberry32(seed), r = sim.racers.find((x) => x.id === id), P = breedParams(r.breed), L = racingLine(track), q = [], late = Math.round((0.22 - skill * 0.1) * 60);
  let steer = 0, sprint = false, wobble = 0, wT = 0, nextAttack = 5, brake = 0;
  return () => {
    const o = { steer: 0, throttle: 1, brake: 0, sprint: false, jump: false, kick: false, slamL: false, slamR: false };
    if ((wT -= TICK) <= 0) { wT = 1 + rnd() * 2; wobble = (rnd() - 0.5) * (5 - skill * 3); }
    const look = 6 + r.speed * 0.6, p = track.sample(r.s + look); let lat = L.at(L.off, r.s + look) * (0.55 + skill * 0.4) + wobble;
    for (const o2 of sim.racers) if (o2 !== r) { const d = o2.progress - r.progress; if (d > 0 && d < 9 && Math.abs(o2.lateral - r.lateral) < 1.3) lat += o2.lateral > 0 ? -2.4 : 2.4; }
    lat = clamp(lat, -p.width / 2 + 1, p.width / 2 - 1);
    const err = wrapAngle(Math.atan2(p.x + Math.cos(p.yaw) * lat - r.x, p.z - Math.sin(p.yaw) * lat - r.z) - r.yaw);
    q.push(err); const e = q.length > late ? q.shift() : 0, w = Math.abs(e) > 0.055 ? Math.sign(e) : 0;
    steer += (w - steer) * Math.min(1, TICK * (w === 0 ? 12 : 7)); o.steer = steer;
    const safe = cornerSpeed(track, r.s, r.speed, Math.sqrt(P.grip * (1.02 + skill * 0.05)), 4.5);
    if (sprint ? r.stamina < 0.06 + (1 - skill) * 0.08 : r.stamina > 0.55) sprint = !sprint; o.sprint = sprint && safe > P.cruise; if (r.speed > safe + 0.8) { o.throttle = 0; brake = r.speed > safe + 2 ? 1 : 0; } else brake = 0; o.brake = brake;
    if (sim.raceTime > nextAttack) for (const v of sim.racers) if (v !== r && !v.finished) {
      const dx = v.x - r.x, dz = v.z - r.z, f = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw), l = dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw);
      if (f > 1.5 && f < 3.6 && Math.abs(l) < 1.6) o.kick = true; else if (Math.abs(f) < 1.3 && Math.abs(l) < 2.2) o[l > 0 ? 'slamL' : 'slamR'] = true; else continue; nextAttack = sim.raceTime + 3 + rnd() * 5; break;
    }
    return o;
  };
}
export const haveWinner = (sim) => sim.finishedCount > 0; // for `until`: nobody can win any more
export const winner = (sim) => sim.racers[sim.order[0]];
export { maxYawRate };
// Runs a test file again as `node file --worker <arg>`, one process per arg, and parses the JSON that each one prints.
export const workers = (url, args) => Promise.all(args.map((arg) => new Promise((ok, no) => {
  const p = spawn(process.execPath, [fileURLToPath(url), '--worker', String(arg)], { env: { ...process.env, NODE_TEST_CONTEXT: '' } }); let t = '';
  p.stdout.on('data', (d) => (t += d)); p.on('error', no); p.on('close', (code) => { try { ok(JSON.parse(t)); } catch { no(new Error(`worker ${arg} ended with code ${code}: ${t.slice(0, 300)}`)); } });
})));
