// Race simulation. Authoritative on the server, replayed on the client for prediction.
// Pure JS: no DOM, no clock, no Math.random. Same constructor args + same inputs = same race, bit for bit.
//
//   const sim = new RaceSim({ track, heights, racers: [{ id, name, breed, isBot }], seed, laps, difficulty: 'normal' })
//   sim.step(TICK, inputs: Map(id -> input)); sim.drainEvents()
//   sim.serialize() -> compact JSON-able object; sim.restore(state) on a sim with the same racers continues exactly. Drain events first.
//   sim.stepRacer(racer, input, dt) = own movement only: running, jump, stamina, attack start, timers, s / lateral / progress.
//       It does NOT do bodies, hits, drafting, ranking, laps, finish or respawn: those need everybody and live in step().
//   sim.serializeRacer(r) / sim.restoreRacer(r, arr): the same for one bird.
//
// Racer fields beyond docs/ARCHITECTURE.md: cdKick, cdSlam (1 -> 0 remaining), invuln (s), draft 0..1, winded, skid 0..1 (brake or drift, for dust),
// slip (m/s to the left), wrongWay, air (m above ground), hits, hitsTaken, falls, bestLap, boost (s left of a perfect start).
import { TICK, strideLength, DEFAULT_LAPS, OSTRICH, SEED } from './config.js';
import { wrapAngle, clamp, smoothstep, lerp } from './rng.js';
import { breedById } from './roster.js';
import { ANIM, ATTACK, INVULN, REGEN, startAttack, resolveAttacks, isDown } from './combat.js';
import { createBrain, drive, cruiseHome } from './ai.js';
export { ANIM, ATTACK } from './combat.js';

export const NO_INPUT = Object.freeze({ steer: 0, throttle: 0, brake: 0, sprint: false, jump: false, kick: false, slamL: false, slamR: false });
export const PHYS = {
  gravity: 13, jumpSpeed: 5.3, jumpCooldown: 0.5, brake: 8.5, maxYawRate: 2.5,
  bodyHalf: 0.45,               // collision capsule: half length along the heading, radius is OSTRICH.radius
  veldLimit: 45, lostTime: 3.5, finishGrace: 45, tapBuffer: 0.18,
};
const PARAMS = new Map();
// Everything a breed changes, from the 0..1 stats in roster.js
export function breedParams(breed) {
  let p = PARAMS.get(breed); if (p) return p;
  const s = breedById(breed).stats, f = (k, a, b) => lerp(a, b, clamp((s[k] - 0.45) / 0.55, 0, 1));
  const sprint = f('speed', 18.85, OSTRICH.topSpeed);
  p = { sprint, cruise: sprint * 0.86, accel: f('accel', 4.1, 5.5), sprintSecs: f('stamina', 9.4, 12.6), recover: f('stamina', 1 / 23, 1 / 18),
    grip: f('agility', 5.6, 7.3), turn: f('agility', 0.92, 1.12), hit: f('strength', 0.84, 1.24), frail: f('strength', 1.12, 0.84), mass: f('strength', 100, 150) };
  PARAMS.set(breed, p); return p;
}
export const maxYawRate = (P, v) => Math.min(PHYS.maxYawRate, (P.grip * 1.42) / Math.max(1, v)) * P.turn;

// state that changes during a race. Order = wire order of serialize().
export const RACER_KEYS = ['x', 'y', 'z', 'yaw', 'speed', 'vx', 'vy', 'vz', 'grounded', 'steer', 'lean', 'stamina', 'health', 'stride', 'sprinting', 'anim', 'animT', 's', 'lateral', 'lap', 'progress', 'place',
  'finished', 'finishTime', 'isBot', 'yawRate', 'slip', 'skid', 'grade', 'air', 'cdKick', 'cdSlam', 'cdJump', 'invuln', 'winded', 'draft', 'struck', 'buf', 'bufT', 'hurtT', 'bumpT', 'lostT', 'wrongWay', 'rev', 'boost',
  'hits', 'hitsTaken', 'falls', 'missed', 'lapStart', 'bestLap', 'lastHitBy', 'steady'];
const num = (x) => (x > -1e9 && x < 1e9 ? +x : 0); // NaN, undefined, strings and Infinity become 0
const I = { steer: 0, throttle: 0, brake: 0, sprint: false, jump: false, kick: false, slamL: false, slamR: false };
const BUF = ['', 'kick', 'slamL', 'slamR', 'jump'];
const P0 = {}, P1 = {};

export class RaceSim {
  constructor({ track, heights, racers, seed = SEED, laps = DEFAULT_LAPS, difficulty = 'normal' }) {
    Object.assign(this, { track, heights, seed, laps, difficulty, tick: 0, time: 0, phase: 'countdown', countdown: 3, raceTime: 0, events: [], results: null, rngState: (seed * 2654435761) | 0, firstFinish: 0, finishedCount: 0 });
    this.racers = racers.map((r, i) => {
      const row = Math.floor(i / 4), s = -4 - row * 4 - (i % 4) * 0.35, p = track.sample(s), lat = ((i % 4) - 1.5) * Math.min(3.2, (p.width - 3) / 3.4);
      const x = p.x + Math.cos(p.yaw) * lat, z = p.z - Math.sin(p.yaw) * lat;
      return { id: r.id, name: r.name, breed: r.breed, number: i + 1, isBot: !!r.isBot, x, y: heights.heightAt(x, z), z, yaw: wrapAngle(p.yaw), speed: 0, vx: 0, vy: 0, vz: 0, grounded: true, steer: 0, lean: 0, stamina: 1, health: 1,
        stride: i * 0.13, sprinting: false, anim: 'run', animT: 0, s: track.mod(s), lateral: lat, lap: 0, progress: s, place: i + 1, finished: false, finishTime: 0,
        yawRate: 0, slip: 0, skid: 0, grade: 0, air: 0, cdKick: 0, cdSlam: 0, cdJump: 0, invuln: 0, winded: false, draft: 0, struck: false, buf: 0, bufT: 0, hurtT: 99, bumpT: 0, lostT: 0, wrongWay: false, rev: 0, boost: 0,
        hits: 0, hitsTaken: 0, falls: 0, missed: 0, lapStart: 0, bestLap: 0, lastHitBy: null, steady: 0 };
    });
    this.params = this.racers.map((r) => breedParams(r.breed));
    this.brains = this.racers.map((r, i) => createBrain(this, r, i));
    this.order = this.racers.map((_, i) => i); this.forced = {};
  }
  rand() { // mulberry32, state is part of serialize()
    let t = (this.rngState = (this.rngState + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), 1 | t); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // Overrides the input of one racer (bot or human) for the next step. A forced attack or jump ignores the cooldown.
  forceInput(id, partial) { this.forced[id] = { ...this.forced[id], ...partial }; }
  drainEvents() { const e = this.events; this.events = []; return e; }

  step(dt = TICK, inputs) {
    this.tick++; this.time += dt;
    if (this.phase === 'countdown') { this.countdown = Math.max(0, this.countdown - dt); if (this.countdown <= 1e-9) this.go(); } else this.raceTime += dt;
    const R = this.racers, n = R.length;
    for (let i = 0; i < n; i++) {
      const r = R[i], f = this.forced[r.id]; let inp;
      if (r.finished) inp = cruiseHome(this, r, i, dt); else if (r.isBot) inp = drive(this, r, i, dt); else inp = inputs?.get(r.id) || NO_INPUT;
      if (f) { inp = { ...inp, ...f, forced: true }; delete this.forced[r.id]; }
      this.stepRacer(r, inp, dt, this.params[i]);
    }
    this.bodies(dt);
    if (this.phase === 'race') resolveAttacks(R, this.params, this.events, (a, v) => { const b = this.brains[R.indexOf(v)]; b.grudge = a.number; b.heat = 1; });
    for (let i = 0; i < n; i++) { const r = R[i]; if (r.lostT > PHYS.lostTime) this.respawn(r); }
    if (this.phase !== 'countdown') this.rank(dt);
  }

  go() {
    this.phase = 'race'; this.countdown = 0; this.events.push({ type: 'go' });
    this.racers.forEach((r, i) => { if (r.isBot) r.rev = this.rand() < this.brains[i].startSkill ? 0.3 : 0; if (r.rev > 0 && r.rev < 0.55) r.boost = 1.1; }); // throttle pressed just before the start = perfect launch
  }

  // Own movement of one bird. Safe to call on a client for prediction.
  stepRacer(r, input, dt = TICK, P = breedParams(r.breed)) {
    I.steer = clamp(num(input.steer), -1, 1); I.throttle = clamp(num(input.throttle), 0, 1); I.brake = clamp(num(input.brake), 0, 1);
    I.sprint = !!input.sprint;
    const forced = !!input.forced, dec = (v, d) => (v > d ? v - d : 0);
    r.animT += dt; r.cdKick = dec(r.cdKick, dt / ATTACK.kick.cooldown); r.cdSlam = dec(r.cdSlam, dt / ATTACK.slamL.cooldown); r.cdJump = dec(r.cdJump, dt);
    r.invuln = dec(r.invuln, dt); r.boost = dec(r.boost, dt); r.bumpT = dec(r.bumpT, dt); r.hurtT = Math.min(99, r.hurtT + dt);
    if (r.hurtT > REGEN.delay && r.health < 1 && !isDown(r.anim)) r.health = Math.min(1, r.health + dt * REGEN.rate);

    if (this.phase === 'countdown') { // held at the line, can only look around and rev
      r.rev = I.throttle > 0.5 ? r.rev + dt : 0; r.steer = I.steer; r.yawRate = 0; r.speed = r.vx = r.vy = r.vz = 0; r.lean += (0 - r.lean) * Math.min(1, dt * 6); return;
    }
    // --- animation state
    const a = r.anim;
    if (a === 'fall') { if (r.animT >= ANIM.fall.dur) { r.anim = 'getup'; r.animT -= ANIM.fall.dur; } }
    else if (a === 'getup') { if (r.animT >= ANIM.getup.dur) { r.anim = 'run'; r.animT = 0; r.health = REGEN.afterFall; r.invuln = INVULN.getup; } }
    else if (a !== 'run' && a !== 'jump' && a !== 'victory' && r.animT >= ANIM[a].dur) { r.anim = r.grounded ? 'run' : 'jump'; r.animT = 0; }

    if (a === 'kick' && !r.struck && r.animT > ANIM.kick.contact + ATTACK.kick.active) { r.struck = true; r.vx *= 0.9; r.vz *= 0.9; r.missed++; } // a missed kick costs speed

    // --- actions, with a short buffer so that an early tap is not lost
    const tap = input.kick ? 1 : input.slamL ? 2 : input.slamR ? 3 : input.jump ? 4 : 0;
    if (tap) { r.buf = tap; r.bufT = PHYS.tapBuffer; } else if (r.bufT > 0) { r.bufT = dec(r.bufT, dt); if (r.bufT === 0) r.buf = 0; }
    let jumped = false;
    if (r.buf === 4) {
      if (r.grounded && !r.finished && (r.anim === 'run' || (forced && !isDown(r.anim))) && (r.cdJump <= 0 || forced)) {
        r.grounded = false; r.vy = PHYS.jumpSpeed + clamp(r.vy, 0, 1.5) * 0.5; r.anim = 'jump'; r.animT = 0; r.stamina = Math.max(0, r.stamina - 0.05); r.buf = 0; r.bufT = 0; jumped = true; this.events.push({ type: 'jump', id: r.id });
      }
    } else if (r.buf && startAttack(r, BUF[r.buf], this.events, forced)) { r.buf = 0; r.bufT = 0; }

    // --- surface
    const edge = Math.abs(r.lateral) - this.widthAt(r) / 2;
    const off = edge <= 0 ? 0 : edge < 4 ? 0.07 * smoothstep(0, 1.2, edge) : 0.07 + 0.21 * smoothstep(4, 7, edge) + 0.17 * smoothstep(9, 17, edge);
    const rough = clamp(off / 0.3, 0, 1);
    // --- what the bird is able to do now
    const down = isDown(r.anim), stumble = r.anim === 'stumble', swing = r.anim === 'kick', g = r.grounded;
    const throttle = down ? 0 : I.throttle, brake = down ? 0 : I.brake;
    let v = r.vx * Math.sin(r.yaw) + r.vz * Math.cos(r.yaw);
    if (r.stamina <= 0) r.winded = true; else if (r.winded && r.stamina > 0.22) r.winded = false;
    r.sprinting = I.sprint && !r.winded && throttle > 0.4 && brake < 0.2 && !stumble && !down && v > 3;
    // --- steering
    r.steer = down ? 0 : I.steer;
    const grip = P.grip * (1 - 0.3 * rough) * (brake > 0.5 ? 0.85 : 1) * (stumble ? 0.75 : 1) * (g ? 1 : 0.12);
    let want = r.steer * maxYawRate(P, v) * (g ? 1 : 0.35) * (stumble ? 0.4 : 1) * (1 + 0.22 * brake) * clamp(0.35 + v * 0.3, 0, 1) * (1 - 0.15 * rough);
    const road = this.track.sample(r.s, P0), err = wrapAngle(road.yaw - r.yaw), hands = 1 - Math.min(1, Math.abs(I.steer) * 4);
    if (hands > 0 && v > 4 && Math.abs(err) < 0.6 && edge < 3 && !down) want += hands * clamp(err * 0.8 + road.curvature * v * 0.55, -0.22, 0.22); // the bird half knows the road
    r.yawRate += (want - r.yawRate) * Math.min(1, dt * (8 + 4 * P.turn)); if (down) r.yawRate *= 0.9;
    r.yaw = wrapAngle(r.yaw + r.yawRate * dt);
    const sy = Math.sin(r.yaw), cy = Math.cos(r.yaw);
    v = r.vx * sy + r.vz * cy; let slip = r.vx * cy - r.vz * sy;
    const kill = grip * dt; slip = Math.abs(slip) <= kill ? 0 : slip - Math.sign(slip) * kill;
    if (g) v -= Math.min(Math.abs(v), Math.abs(slip) * 0.35 * dt) * Math.sign(v);
    // --- forward
    const top = (r.sprinting ? P.sprint : P.cruise) * (1 - off) * clamp(1 - r.grade * 0.75, 0.82, 1.03) * (1 + 0.03 * r.draft) * (stumble ? 0.72 : 1) * (r.winded ? 0.93 : 1) * (swing ? 0.96 : 1);
    if (g) {
      if (down) v = r.anim === 'fall' ? Math.sign(v) * Math.max(0, Math.abs(v) - 13 * dt) : 0;
      else {
        const vt = top * throttle, k = clamp(v / P.sprint, 0, 1);
        if (v < vt) v += Math.min((vt - v) * 2.2, P.accel * (1 - 0.68 * k * k) * (0.55 + 0.45 * throttle) * (1 + Math.min(1, r.boost) * 0.9) * (stumble ? 0.35 : 1) * (1 - 0.35 * rough)) * dt;
        else v -= Math.min((v - vt) * 1.1, 2.4 + 2.5 * rough) * dt;
        if (brake > 0 && v > 0) v = Math.max(0, v - brake * PHYS.brake * (1 - 0.3 * rough) * dt);
        if (v < 0) v = Math.min(0, v + 8 * dt);
        v -= clamp(r.grade, -0.3, 0.3) * 2.2 * dt * Math.min(1, v / 3);
      }
    }
    r.vx = sy * v + cy * slip; r.vz = cy * v - sy * slip;
    // --- stamina
    if (r.sprinting) r.stamina -= (dt / P.sprintSecs) * (1 - 0.42 * r.draft) * (1 + 0.5 * rough + clamp(r.grade, 0, 0.2) * 2);
    else r.stamina += dt * P.recover * (r.winded ? 0.8 : 1) * (1 + 0.35 * r.draft) * lerp(2.1, 1, smoothstep(0.35, 0.9, throttle)) * (1 - 0.5 * rough);
    r.stamina = clamp(r.stamina, 0, 1);
    // --- the veld gets soft and thorny, then the bird turns back by itself
    const far = Math.abs(r.lateral) - PHYS.veldLimit;
    if (far > 0) { const sg = -Math.sign(r.lateral), lx = Math.cos(road.yaw) * sg, lz = -Math.sin(road.yaw) * sg, out = -(r.vx * lx + r.vz * lz), push = Math.max(0, out) * Math.min(1, dt * (2 + far)) + Math.min(6, 1 + far) * dt; r.vx += lx * push; r.vz += lz * push; }
    // --- integrate
    r.x += r.vx * dt; r.z += r.vz * dt;
    const ground = this.heights.heightAt(r.x, r.z), moved = Math.hypot(r.vx, r.vz) * dt;
    if (r.grounded) {
      const dy = ground - r.y; r.y = ground; r.air = 0; r.vy = dy / dt;
      if (moved > 0.01) r.grade += (clamp((dy / moved) * Math.sign(v || 1), -0.4, 0.4) - r.grade) * Math.min(1, dt * 7);
    } else {
      if (!jumped) r.vy -= PHYS.gravity * dt; r.y += r.vy * dt; r.air = Math.max(0, r.y - ground);
      if (r.y <= ground) {
        const power = clamp(-r.vy / 8, 0, 1); r.y = ground; r.air = 0; r.grounded = true; r.cdJump = PHYS.jumpCooldown; r.vx *= 0.96; r.vz *= 0.96; r.vy = 0;
        if (r.anim === 'jump') { r.anim = 'run'; r.animT = 0; } this.events.push({ type: 'land', id: r.id, x: r.x, y: ground, z: r.z, power });
      }
    }
    // --- derived
    r.speed = r.vx * sy + r.vz * cy; r.slip = r.vx * cy - r.vz * sy;
    r.skid = r.grounded && r.speed > 2 ? clamp(Math.max(brake * r.speed / 9, (Math.abs(r.slip) - 0.4) / 2.5), 0, 1) : 0;
    r.lean += (clamp((r.yawRate * r.speed) / 9.5 - r.slip * 0.05, -1, 1) - r.lean) * Math.min(1, dt * 7);
    if (!down) r.stride += (Math.max(0, r.speed) / strideLength(r.speed)) * dt * (r.grounded ? 1 : 0.35);
    this.locate(r);
    // --- lost?
    const facing = Math.cos(road.yaw - r.yaw), wrong = facing < -0.25 && !down;
    const lost = !r.finished && (wrong || Math.abs(r.lateral) > PHYS.veldLimit || (I.throttle > 0.3 && r.speed < 1 && !down)); // backwards, far out, or stuck
    r.lostT = lost ? r.lostT + dt : dec(r.lostT, dt * 2); r.wrongWay = wrong && r.lostT > 0.7;
  }
  widthAt(r) { return this.track.sample(r.s, P1).width; }
  // Follow the centre line from the last known s. Continuous: s can never jump to another part of the track.
  locate(r) {
    const p = this.track.sample(r.s, P1), dx = r.x - p.x, dz = r.z - p.z, sn = Math.sin(p.yaw), cs = Math.cos(p.yaw);
    const ds = clamp((dx * sn + dz * cs) / Math.max(0.35, 1 - (dx * cs - dz * sn) * p.curvature), -1.5, 1.5);
    r.progress += ds; r.s = this.track.mod(r.s + ds);
    const q = this.track.sample(r.s, P1); r.lateral = (r.x - q.x) * Math.cos(q.yaw) - (r.z - q.z) * Math.sin(q.yaw);
    if (this.track.wall) { // house fronts and barriers: slide along them
      const lim = q.width / 2 + this.track.wall(r.s) - OSTRICH.radius, over = Math.abs(r.lateral) - lim;
      if (over > 0) { const g = Math.sign(r.lateral), lx = Math.cos(q.yaw) * g, lz = -Math.sin(q.yaw) * g, out = r.vx * lx + r.vz * lz; r.x -= lx * over; r.z -= lz * over; r.lateral = lim * g; if (out > 0) { r.vx -= lx * out * 1.15; r.vz -= lz * out * 1.15; } }
    }
  }

  // Bodies are capsules. Push apart, exchange momentum, and measure drafting on the way.
  bodies(dt) {
    const R = this.racers, n = R.length, H = PHYS.bodyHalf, D = OSTRICH.radius * 2, far = (D + 2 * H) ** 2;
    let near = 0; const race = this.phase !== 'countdown';
    for (let i = 0; i < n; i++) { DR[i] = 0; MV[i] = 0; }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = R[i], b = R[j], dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz; if (d2 > 121) continue;
      if (d2 < far + 1.5) { NEAR[near++] = i; NEAR[near++] = j; }
      if (race && a.speed > 8 && b.speed > 8) { // slipstream: 1.8 to 9 m behind, almost in line
        const al = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw), la = Math.abs(dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw));
        const bl = -(dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw)), lb = Math.abs(dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw));
        if (al > 1.8) DR[i] = Math.max(DR[i], (1 - smoothstep(6, 10, al)) * (1 - smoothstep(0.7, 1.7, la)));
        if (bl > 1.8) DR[j] = Math.max(DR[j], (1 - smoothstep(6, 10, bl)) * (1 - smoothstep(0.7, 1.7, lb)));
      }
    }
    for (let i = 0; i < n; i++) R[i].draft += (DR[i] - R[i].draft) * Math.min(1, dt * 3);
    for (let it = 0; it < 12; it++) {
      let any = false;
      for (let k = 0; k < near; k += 2) {
        const i = NEAR[k], j = NEAR[k + 1], a = R[i], b = R[j];
        if ((isDown(a.anim) && b.air > 0.55) || (isDown(b.anim) && a.air > 0.55)) continue; // jump over a fallen bird
        const d = capsuleGap(a, b, H); if (d >= D - 1e-4) continue; any = true;
        const ma = this.params[i].mass * (isDown(a.anim) ? 0.7 : 1), mb = this.params[j].mass * (isDown(b.anim) ? 0.7 : 1), wa = mb / (ma + mb), pen = D - d + 5e-4;
        a.x -= NX * pen * wa; a.z -= NZ * pen * wa; b.x += NX * pen * (1 - wa); b.z += NZ * pen * (1 - wa); MV[i] = MV[j] = 1;
        const rel = (a.vx - b.vx) * NX + (a.vz - b.vz) * NZ;
        if (rel > 0) {
          const imp = (rel * 1.25) / (1 / ma + 1 / mb); a.vx -= (NX * imp) / ma; a.vz -= (NZ * imp) / ma; b.vx += (NX * imp) / mb; b.vz += (NZ * imp) / mb;
          if (rel > 0.7 && race && (a.bumpT <= 0 || b.bumpT <= 0)) { a.bumpT = b.bumpT = 0.35; this.events.push({ type: 'bump', a: a.id, b: b.id, power: clamp(rel / 6, 0, 1), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 1.1, z: (a.z + b.z) / 2 }); }
        }
      }
      if (!any) break;
    }
    for (let i = 0; i < n; i++) if (MV[i]) {
      const r = R[i], ground = this.heights.heightAt(r.x, r.z); if (r.grounded) r.y = ground; r.air = Math.max(0, r.y - ground);
      r.speed = r.vx * Math.sin(r.yaw) + r.vz * Math.cos(r.yaw); r.slip = r.vx * Math.cos(r.yaw) - r.vz * Math.sin(r.yaw); this.locate(r);
    }
  }

  respawn(r) {
    const p = this.track.sample(r.s, P0), w = p.width / 2 - 1.5, base = clamp(r.lateral, -w, w); let best = base, room = -1;
    for (let k = 0; k < 7; k++) { // the free lane closest to where it left the road
      const lat = clamp(base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2.2, -w, w), x = p.x + Math.cos(p.yaw) * lat, z = p.z - Math.sin(p.yaw) * lat; let d = 9;
      for (const o of this.racers) if (o !== r) d = Math.min(d, Math.hypot(o.x - x, o.z - z)); if (d > room + 1e-6) { room = d; best = lat; } if (d >= 5) break;
    }
    r.x = p.x + Math.cos(p.yaw) * best; r.z = p.z - Math.sin(p.yaw) * best; r.y = this.heights.heightAt(r.x, r.z); r.yaw = wrapAngle(p.yaw); r.speed = 7; r.vx = Math.sin(r.yaw) * 7; r.vz = Math.cos(r.yaw) * 7;
    Object.assign(r, { vy: 0, grounded: true, air: 0, anim: 'run', animT: 0, lostT: 0, wrongWay: false, yawRate: 0, slip: 0, grade: 0, lateral: best, invuln: INVULN.getup }); this.events.push({ type: 'respawn', id: r.id, x: r.x, y: r.y, z: r.z });
  }

  rank(dt) {
    const R = this.racers, L = this.track.length, total = L * this.laps;
    for (let i = 0; i < R.length; i++) {
      const r = R[i]; if (r.finished) continue; const lap = Math.floor(r.progress / L);
      if (lap > r.lap && this.phase === 'race') {
        const at = this.raceTime - clamp((r.progress - lap * L) / Math.max(1, r.speed), 0, dt); // moment of the line inside this tick
        r.lap = lap; const lt = at - r.lapStart; r.lapStart = at; if (!r.bestLap || lt < r.bestLap) r.bestLap = lt; this.events.push({ type: 'lap', id: r.id, lap, time: lt });
        if (r.progress >= total) { r.finished = true; r.finishTime = at; r.sprinting = false; if (!this.firstFinish) this.firstFinish = at; }
      }
    }
    const o = this.order, before = (a, b) => (a.finished !== b.finished ? a.finished : a.finished ? a.finishTime < b.finishTime || (a.finishTime === b.finishTime && a.number < b.number) : a.progress > b.progress);
    for (let i = 1; i < o.length; i++) { const x = o[i]; let j = i - 1; while (j >= 0 && before(R[x], R[o[j]])) { o[j + 1] = o[j]; j--; } o[j + 1] = x; }
    for (let i = 0; i < o.length; i++) { const r = R[o[i]]; r.place = i + 1; if (r.finished && i >= this.finishedCount) { this.finishedCount = i + 1; this.events.push({ type: 'finish', id: r.id, place: i + 1, time: r.finishTime }); } }
    if (this.phase === 'race' && (this.finishedCount === R.length || (this.firstFinish && this.raceTime > this.firstFinish + PHYS.finishGrace))) {
      this.phase = 'finish'; // birds still out on the track get dnf and time null
      this.results = o.map((i) => { const r = R[i]; return { id: r.id, name: r.name, breed: r.breed, number: r.number, isBot: r.isBot, place: r.place, time: r.finished ? r.finishTime : null, dnf: !r.finished, bestLap: r.bestLap || null, hits: r.hits, hitsTaken: r.hitsTaken, falls: r.falls }; });
      this.events.push({ type: 'raceover', results: this.results });
    }
  }

  serializeRacer(r) { return RACER_KEYS.map((k) => (r[k] === true ? 1 : r[k] === false ? 0 : r[k])); }
  restoreRacer(r, a) { for (let i = 0; i < RACER_KEYS.length; i++) { const k = RACER_KEYS[i]; r[k] = BOOL.has(k) ? !!a[i] : a[i]; } return r; }
  serialize() {
    const { tick, time, phase, countdown, raceTime, rngState, firstFinish, finishedCount } = this;
    return { v: 1, g: [tick, time, phase, countdown, raceTime, rngState, firstFinish, finishedCount], racers: this.racers.map((r) => this.serializeRacer(r)), brains: this.brains.map((b) => ({ ...b })), order: [...this.order], forced: structuredCloneLite(this.forced), results: this.results && this.results.map((x) => ({ ...x })) };
  }
  restore(st) {
    [this.tick, this.time, this.phase, this.countdown, this.raceTime, this.rngState, this.firstFinish, this.finishedCount] = st.g;
    st.racers.forEach((a, i) => this.restoreRacer(this.racers[i], a)); st.brains.forEach((b, i) => { this.brains[i] = { ...b }; });
    this.order = [...st.order]; this.forced = structuredCloneLite(st.forced); this.results = st.results && st.results.map((x) => ({ ...x })); this.events = []; return this;
  }
}
const BOOL = new Set(['grounded', 'sprinting', 'finished', 'isBot', 'winded', 'struck', 'wrongWay']);
const structuredCloneLite = (o) => { const c = {}; for (const k in o) c[k] = { ...o[k] }; return c; };
const DR = new Float64Array(64), MV = new Uint8Array(64), NEAR = new Uint8Array(64 * 63);
let NX = 1, NZ = 0;
// Smallest distance between the two spines. Sets NX, NZ = unit vector a -> b.
export function capsuleGap(a, b, H = PHYS.bodyHalf) {
  const ux = Math.sin(a.yaw) * H, uz = Math.cos(a.yaw) * H, vx = Math.sin(b.yaw) * H, vz = Math.cos(b.yaw) * H, wx = b.x - a.x, wz = b.z - a.z;
  // crossing spines (only after a hard teleport): distance 0, push along the centres
  let best = Infinity, bx = wx, bz = wz;
  const den = ux * vz - uz * vx;
  if (Math.abs(den) > 1e-9) { const p = (wx * vz - wz * vx) / den, q = (wx * uz - wz * ux) / den; if (Math.abs(p) <= 1 && Math.abs(q) <= 1) best = 0; }
  if (best > 0) for (let e = 0; e < 4; e++) { // in 2D the minimum is always at one of the four end points
    let dx, dz; const sg = e & 1 ? 1 : -1;
    if (e < 2) { const px = sg * ux - wx, pz = sg * uz - wz, t = clamp((px * vx + pz * vz) / (H * H), -1, 1); dx = t * vx - px; dz = t * vz - pz; }
    else { const px = wx + sg * vx, pz = wz + sg * vz, t = clamp((px * ux + pz * uz) / (H * H), -1, 1); dx = px - t * ux; dz = pz - t * uz; }
    const d = dx * dx + dz * dz; if (d < best) { best = d; bx = dx; bz = dz; }
  }
  const l = Math.hypot(bx, bz); if (l > 1e-9) { NX = bx / l; NZ = bz / l; } else { NX = 1; NZ = 0; }
  return Math.sqrt(best);
}
