// Attacks: tables, attack start (part of a bird's own movement, so clients can predict it) and contact resolution (server only).
// Pure JS, deterministic, no allocations in the hot path.
import { clamp, wrapAngle } from './rng.js';

// Seconds. `contact` = moment the foot or wing connects, for animation, sound and the 'hit' event.
export const ANIM = {
  kick: { dur: 0.55, contact: 0.22 }, slamL: { dur: 0.5, contact: 0.18 }, slamR: { dur: 0.5, contact: 0.18 },
  stumble: { dur: 0.7 }, fall: { dur: 1.1 }, getup: { dur: 0.8 },
  jump: { dur: 0.85 }, // nominal, the bird is in 'jump' for as long as it is airborne
  victory: { dur: Infinity },
};
// reach = centre to centre in metres. A hit lands on the first tick inside [contact, contact + active] with a victim in the zone.
export const ATTACK = {
  kick: { reach: 3.7, centre: 0, half: 0.62, active: 0.11, cooldown: 2.8, cost: 0.07, damage: 0.74, push: 3.4, slow: 0.42 },
  slamL: { reach: 2.25, centre: Math.PI / 2, half: 0.95, active: 0.12, cooldown: 1.5, cost: 0.045, damage: 0.46, push: 5.2, slow: 0.16 },
  slamR: { reach: 2.25, centre: -Math.PI / 2, half: 0.95, active: 0.12, cooldown: 1.5, cost: 0.045, damage: 0.46, push: 5.2, slow: 0.16 },
};
export const INVULN = { hit: 1.35, getup: 2 };
export const REGEN = { delay: 3.5, rate: 1 / 20, afterFall: 0.7 };
export const isAttack = (a) => a === 'kick' || a === 'slamL' || a === 'slamR';
export const isDown = (a) => a === 'fall' || a === 'getup';

// Called from stepRacer. Returns true when the attack started.
export function startAttack(r, kind, events, force = false) {
  const kick = kind === 'kick', cd = kick ? r.cdKick : r.cdSlam;
  if (!force && (cd > 0 || r.anim !== 'run' || !r.grounded || r.finished)) return false;
  if (force && (isDown(r.anim) || (r.anim === kind && r.animT < 0.3))) return false; // a forced input may be held for some ticks
  r.anim = kind; r.animT = 0; r.struck = false; if (kick) r.cdKick = 1; else r.cdSlam = 1;
  r.stamina = Math.max(0, r.stamina - ATTACK[kind].cost);
  if (!kick) { const d = kind === 'slamL' ? 2.1 : -2.1; r.vx += Math.cos(r.yaw) * d; r.vz -= Math.sin(r.yaw) * d; } // lunge
  events.push({ type: 'swing', id: r.id, kind, x: r.x, y: r.y + 1.3, z: r.z });
  return true;
}

// Is v inside a's attack zone? Returns 0 (no) .. 1 (dead centre, close).
export function zoneScore(a, v, kind) {
  const A = ATTACK[kind], dx = v.x - a.x, dz = v.z - a.z, d2 = dx * dx + dz * dz;
  if (d2 > A.reach * A.reach || d2 < 1e-6) return 0;
  const d = Math.sqrt(d2), off = Math.abs(wrapAngle(Math.atan2(dx, dz) - a.yaw - A.centre));
  if (off > A.half) return 0;
  return clamp(1 - 0.55 * (off / A.half) - 0.25 * (d / A.reach), 0.05, 1);
}
// A kick passes under a bird that is well off the ground. A slam still connects.
export const canHit = (v, kind) => !v.finished && v.invuln <= 0 && !isDown(v.anim) && !(kind === 'kick' && !v.grounded && v.air > 0.45);

export function hitPower(a, v, kind, score, B, V) {
  const fx = Math.sin(a.yaw + ATTACK[kind].centre), fz = Math.cos(a.yaw + ATTACK[kind].centre);
  const closing = (a.vx - v.vx) * fx + (a.vz - v.vz) * fz;
  return clamp((0.5 + 0.32 * score) * B.hit * V.frail * clamp(1 + closing * 0.045, 0.8, 1.35), 0.15, 1);
}

export function applyHit(a, v, kind, power, events) {
  const A = ATTACK[kind]; let dx = v.x - a.x, dz = v.z - a.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  if (kind === 'kick') { // mostly sideways, so that a kick from behind does not help the victim forward
    const lx = Math.cos(v.yaw), lz = -Math.sin(v.yaw), side = dx * lx + dz * lz >= 0 ? 1 : -1;
    dx = dx * 0.35 + lx * side * 0.94; dz = dz * 0.35 + lz * side * 0.94;
  }
  const keep = 1 - A.slow * power, push = A.push * (0.45 + 0.75 * power) * (v.grounded ? 1 : 1.3);
  v.vx = v.vx * keep + dx * push; v.vz = v.vz * keep + dz * push;
  v.health = Math.max(0, v.health - A.damage * power); v.hurtT = 0; v.hitsTaken++; a.hits++; v.lastHitBy = a.id;
  a.stamina = Math.min(1, a.stamina + A.cost + 0.05);
  events.push({ type: 'hit', attacker: a.id, victim: v.id, kind, x: v.x - dx * 0.4, y: v.y + 1.3, z: v.z - dz * 0.4, power });
  v.animT = 0; v.yawRate += (dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw)) * power * 0.5;
  if (v.health <= 0) { v.anim = 'fall'; v.falls++; v.invuln = ANIM.fall.dur + ANIM.getup.dur + INVULN.getup; events.push({ type: 'fall', id: v.id, x: v.x, y: v.y, z: v.z }); }
  else { v.anim = 'stumble'; v.invuln = INVULN.hit; events.push({ type: 'stumble', id: v.id }); }
}

export function resolveAttacks(racers, params, events, onHit) {
  for (let i = 0; i < racers.length; i++) {
    const a = racers[i]; if (!isAttack(a.anim) || a.struck) continue;
    const kind = a.anim, A = ATTACK[kind], c = ANIM[kind].contact;
    if (a.animT < c - 1e-9 || a.animT > c + A.active) continue; // the price of a miss is paid in stepRacer
    let best = 0, bj = -1;
    for (let j = 0; j < racers.length; j++) if (j !== i && canHit(racers[j], kind)) { const q = zoneScore(a, racers[j], kind); if (q > best) { best = q; bj = j; } }
    if (bj < 0) continue;
    const v = racers[bj]; a.struck = true;
    applyHit(a, v, kind, hitPower(a, v, kind, best, params[i], params[bj]), events); onHit?.(a, v, kind);
  }
}
