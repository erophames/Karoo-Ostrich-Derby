// Bot riders. Everything a bot remembers is in its flat `brain` object, so it can be serialized. Random numbers come from sim.rand().
import { clamp, wrapAngle, lerp } from './rng.js';
import { breedParams, maxYawRate } from './sim.js';
import { ATTACK, canHit, isDown, zoneScore } from './combat.js';

// pace: share of the top speed a bot asks for. corner: share of the grip it dares to use. fight: attack rate. heat: seconds before a human may be attacked again by any bot.
export const DIFFICULTY = {
  easy: { pace: 0.928, corner: 0.8, fight: 0.3, heat: 10, mistakes: 1.8, sprint: 0.45, start: 0.05, dodge: 0.02 },
  normal: { pace: 0.948, corner: 0.9, fight: 0.55, heat: 6, mistakes: 1, sprint: 0.25, start: 0.25, dodge: 0.12 },
  hard: { pace: 1, corner: 0.98, fight: 0.85, heat: 3, mistakes: 0.45, sprint: 0.12, start: 0.6, dodge: 0.35 },
};
// fight: how often. dirty: likes slams, in corners too. draft: looks for the slipstream. risk: corner speed. gap: room it leaves.
export const PERSONALITY = {
  aggressive: { fight: 1.5, slam: 0.6, draft: 0.5, risk: 1.03, gap: 1.6 },
  cautious: { fight: 0.35, slam: 0.4, draft: 0.4, risk: 0.95, gap: 2.2 },
  dirty: { fight: 1.35, slam: 1.7, draft: 0.4, risk: 1, gap: 1.35 },
  tactical: { fight: 0.75, slam: 0.8, draft: 1.3, risk: 1, gap: 1.8 },
};
const NAMES = Object.keys(PERSONALITY), THINK = 6, NODE = 4;

// --- racing line: a tight string inside the road, plus the cornering speed it allows for a grip of 1 m/s2
const LINES = new WeakMap();
export function racingLine(track) {
  let l = LINES.get(track); if (l) return l;
  const n = Math.round(track.length / NODE), h = track.length / n, off = new Float64Array(n), px = [], pz = [], lx = [], lz = [], lim = [], t = {};
  for (let i = 0; i < n; i++) { track.sample(i * h, t); px.push(t.x); pz.push(t.z); lx.push(Math.cos(t.yaw)); lz.push(-Math.sin(t.yaw)); lim.push(t.width / 2 - 2.1); }
  const X = (i) => px[i] + lx[i] * off[i], Z = (i) => pz[i] + lz[i] * off[i];
  for (const [k, passes] of [[16, 60], [8, 120], [4, 160], [2, 160]]) for (let p = 0; p < passes; p++) for (let i = 0; i < n; i++) {
    const a = (i + n - k) % n, b = (i + k) % n; off[i] = clamp(off[i] + 0.6 * (((X(a) + X(b)) / 2 - X(i)) * lx[i] + ((Z(a) + Z(b)) / 2 - Z(i)) * lz[i]), -lim[i], lim[i]);
  }
  for (let p = 0; p < 6; p++) for (let i = 0; i < n; i++) off[i] = (off[(i + n - 1) % n] + 2 * off[i] + off[(i + 1) % n]) / 4;
  const speed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i + n - 3) % n, b = (i + 3) % n, y0 = Math.atan2(X(i) - X(a), Z(i) - Z(a)), y1 = Math.atan2(X(b) - X(i), Z(b) - Z(i));
    speed[i] = Math.sqrt(1 / Math.max(1e-4, Math.abs(wrapAngle(y1 - y0)) / (3 * h)));
  }
  l = { n, h, off, speed, at: (arr, s) => { const f = track.mod(s) / h, i = Math.floor(f) % n; return lerp(arr[i], arr[(i + 1) % n], f - Math.floor(f)); } };
  LINES.set(track, l); return l;
}
// Highest speed now that still lets the bird make every corner in the next 45 m
export function cornerSpeed(track, s, v, grip, brake = 3.2) {
  const L = racingLine(track); let m = 99;
  for (let d = 0; d <= 45; d += 9) { const c = L.at(L.speed, s + d) * grip; m = Math.min(m, Math.sqrt(c * c + 2 * brake * d)); }
  return m;
}

export function createBrain(sim, r, i) {
  return { kind: NAMES[(sim.seed + i + Math.floor(sim.rand() * 4)) % 4], skill: lerp(0.98, 1.02, sim.rand()), taste: lerp(-1, 1, sim.rand()), startSkill: DIFFICULTY[sim.difficulty]?.start ?? 0.25,
    delta: 0, want: 0, sprint: false, spare: lerp(0.15, 0.4, sim.rand()), errT: 0, err: 0, wait: lerp(3, 7, sim.rand()), act: 0, grudge: 0, heat: 0, pace: 1 };
}
const OUT = { steer: 0, throttle: 0, brake: 0, sprint: false, jump: false, kick: false, slamL: false, slamR: false }, T = {}, T2 = {};
const clear = (o) => { o.steer = o.throttle = o.brake = 0; o.sprint = o.jump = o.kick = o.slamL = o.slamR = false; return o; };

function steerTo(sim, r, P, lateral, look) { // pure pursuit
  const p = sim.track.sample(r.s + look, T), dx = p.x + Math.cos(p.yaw) * lateral - r.x, dz = p.z - Math.sin(p.yaw) * lateral - r.z;
  const err = wrapAngle(Math.atan2(dx, dz) - r.yaw), v = Math.max(3, r.speed);
  if (Math.abs(err) > 1.4) return Math.sign(err);
  return clamp((2 * v * Math.sin(err)) / Math.max(4, Math.hypot(dx, dz)) / maxYawRate(P, v), -1, 1);
}
const ahead = (sim, a, b) => { const L = sim.track.length; let d = (b.s - a.s) % L; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; return d; };

export function drive(sim, r, i, dt) {
  const b = sim.brains[i], D = DIFFICULTY[sim.difficulty] || DIFFICULTY.normal, C = PERSONALITY[b.kind], P = breedParams(r.breed), o = clear(OUT), L = racingLine(sim.track);
  if (sim.phase === 'countdown') return o;
  b.wait = Math.max(0, b.wait - dt); b.heat = Math.max(0, b.heat - dt / D.heat);
  if (b.errT > 0) { b.errT -= dt; if (b.errT <= 0) b.err = 0; }
  if ((sim.tick + i) % THINK === 0) think(sim, r, i, b, D, C, P, L);
  b.delta += clamp(b.want + b.err - b.delta, -3.2 * dt, 3.2 * dt);
  const look = 5 + r.speed * 0.55, hw = sim.track.sample(r.s + look, T2).width / 2 - 0.9;
  o.steer = steerTo(sim, r, P, clamp(L.at(L.off, r.s + look) + b.delta, -hw, hw), look);
  // speed
  const safe = cornerSpeed(sim.track, r.s, r.speed, Math.sqrt(P.grip) * Math.sqrt(D.corner * C.risk * (b.errT > 0 ? 1.12 : 1)));
  o.sprint = b.sprint && safe > P.cruise * 0.97;
  const top = o.sprint ? P.sprint : P.cruise, pace = top * D.pace * b.skill * b.pace;
  o.throttle = clamp(Math.min(pace, safe) / top, 0, 1);
  if (r.speed > safe + 1) o.brake = clamp((r.speed - safe) / 5, 0, 0.8);
  if (r.lostT > 1 && r.speed < 1) { o.steer = b.taste > 0 ? 1 : -1; o.throttle = 1; o.brake = 0; }
  if (b.act) { if (b.act === 1) o.kick = true; else if (b.act === 2) o.slamL = true; else if (b.act === 3) o.slamR = true; else o.jump = true; b.act = 0; }
  return o;
}

function think(sim, r, i, b, D, C, P, L) {
  const R = sim.racers, tick = THINK / 60, off = L.at(L.off, r.s + 8), half = sim.track.sample(r.s + 8, T2).width / 2 - 1, total = sim.laps * sim.track.length, left = total - r.progress;
  // --- lane: cost of nine lanes across the road
  let best = 1e9, lane = off;
  for (let k = 0; k < 9; k++) {
    const c = -half + (k / 8) * 2 * half; let cost = Math.abs(c - off - b.taste * 0.7) * 0.2 + Math.abs(c - r.lateral) * 0.13;
    for (let j = 0; j < R.length; j++) {
      const q = R[j]; if (j === i || (q.finished && r.finished)) continue; const d = ahead(sim, r, q); if (d < -2.5 || d > 18) continue;
      const side = Math.abs(c - q.lateral), closing = r.speed - q.speed;
      if (side < C.gap) { const w = 1 - side / C.gap; cost += w * (isDown(q.anim) ? 9 : Math.abs(d) < 2.4 ? 4.5 : closing > -0.4 ? (1 - d / 18) * (2.2 + closing * 0.6) : 0.3); }
      if (d > 2.5 && d < 9 && side < 0.9 && !isDown(q.anim) && closing < 1.2 && left > 260) cost -= 0.75 * C.draft; // slipstream
    }
    if (cost < best) { best = cost; lane = c; }
  }
  b.want = lane - off;
  // --- stamina: sprint in long efforts, keep some for the last straight, then use everything
  const burn = r.stamina * P.sprintSecs * P.sprint;
  if (left < burn * 1.05) b.sprint = true;
  else if (b.sprint) { if (r.stamina < b.spare * 0.5 + D.sprint * 0.4) b.sprint = false; }
  else if (r.stamina > 0.62 + b.spare * 0.6 + D.sprint * 0.25 || (r.draft > 0.5 && r.stamina > 0.5)) b.sprint = true;
  // --- slight rubber band around the best human: at most 2.5 % faster or 3.5 % slower
  let hp = -1e9; for (const q of R) if (!q.isBot && q.progress > hp) hp = q.progress;
  b.pace = hp < -1e8 ? 1 : 1 + clamp((hp - r.progress) / (hp > r.progress ? 50 : 90), -1, 1) * (hp > r.progress ? 0.025 : 0.035);
  // --- small mistakes
  if (b.errT <= 0 && sim.rand() < (tick / 24) * D.mistakes) { b.errT = lerp(0.7, 1.6, sim.rand()); b.err = lerp(-2.6, 2.6, sim.rand()); }
  // --- attack
  if (r.anim !== 'run' || !r.grounded || r.stamina < 0.12) return;
  for (let j = 0; j < R.length; j++) { const q = R[j]; if (j !== i && q.anim === 'kick' && q.animT < 0.14 && zoneScore(q, r, 'kick') > 0 && sim.rand() < D.dodge) { b.act = 4; return; } }
  if (b.wait > 0 || left < 12 || r.progress < 30) return;
  let pick = 0, score = 0, target = -1;
  for (let j = 0; j < R.length; j++) {
    const q = R[j]; if (j === i || !canHit(q, 'kick') || Math.abs(q.x - r.x) + Math.abs(q.z - r.z) > 6) continue;
    const mood = (q.isBot ? 1 : sim.brains[j].heat > 0 ? 0 : 1) * (b.grudge === q.number ? 1.8 : 1) * (q.place < r.place ? 1.25 : 0.8) * (q.anim === 'stumble' ? 0.3 : 1);
    const k = r.cdKick <= 0 ? zoneScore(r, q, 'kick') * mood : 0, l = r.cdSlam <= 0 ? zoneScore(r, q, 'slamL') * mood * C.slam : 0, s = r.cdSlam <= 0 ? zoneScore(r, q, 'slamR') * mood * C.slam : 0;
    if (k > score) { score = k; pick = 1; target = j; } if (l > score) { score = l; pick = 2; target = j; } if (s > score) { score = s; pick = 3; target = j; }
  }
  if (score > 0.25 && sim.rand() < tick * 2.6 * C.fight * D.fight * score) {
    b.act = pick; b.wait = lerp(4, 10, sim.rand()) / (0.5 + C.fight * 0.5); if (R[target].number === b.grudge) b.grudge = 0; if (!R[target].isBot) sim.brains[target].heat = 1;
  }
}

// After the line: move to the side of the road, slow down, stop. The first bird runs furthest, so nobody runs into it. The winner celebrates.
export function cruiseHome(sim, r, i, dt) {
  const o = clear(OUT), P = breedParams(r.breed), past = r.progress - sim.laps * sim.track.length, stop = 112 - r.place * 6, half = sim.track.sample(r.s, T2).width / 2;
  if (r.anim === 'victory') return o;
  const left = stop - past; if (left < 0.4 || (r.speed < 0.5 && left < 3)) { o.brake = 1; if (r.speed < 0.3 && r.place === 1 && r.anim === 'run') { r.anim = 'victory'; r.animT = 0; } return o; }
  o.steer = steerTo(sim, r, P, (r.place % 2 ? 1 : -1) * (half + 0.4), 7 + r.speed * 0.6);
  const v = Math.min(P.cruise * 0.8, Math.sqrt(2 * 2.6 * left)); o.throttle = clamp(v / P.cruise, 0, 1); if (r.speed > v + 0.8) o.brake = clamp((r.speed - v) / 6, 0, 0.6); return o;
}
