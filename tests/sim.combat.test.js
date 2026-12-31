import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, track, heights } from './simHelpers.mjs';
import { ANIM, ATTACK } from '../shared/combat.js';
import { NO_INPUT } from '../shared/sim.js';
// Two birds side by side on the first straight, both at speed v. The victim sits at `dist`, `angle` (0 = ahead, + = left) of the attacker.
function duel(kind, dist, angle, { v = 16, a = 'swartberg', b = 'swartberg', ticks = 45, setup } = {}) {
  const sim = makeSim({ racers: [{ id: 'a', name: 'a', breed: a, isBot: false }, { id: 'b', name: 'b', breed: b, isBot: false }] }), m = new Map(); while (sim.phase === 'countdown') sim.step(); sim.drainEvents();
  const [A, B] = sim.racers, p = track.sample(60), put = (r, x, z) => { Object.assign(r, { x, z, y: heights.heightAt(x, z), yaw: p.yaw, speed: v, vx: Math.sin(p.yaw) * v, vz: Math.cos(p.yaw) * v, s: 60, stamina: 1 }); for (let i = 0; i < 40; i++) sim.locate(r); };
  put(A, p.x, p.z); put(B, p.x + Math.sin(p.yaw + angle) * dist, p.z + Math.cos(p.yaw + angle) * dist); setup?.(B, A);
  const thr = v / sim.params[0].cruise, thrB = v / sim.params[1].cruise, ev = [];
  for (let i = 0; i < ticks; i++) { m.set('a', { ...NO_INPUT, throttle: thr, [kind]: i === 0 }); m.set('b', { ...NO_INPUT, throttle: thrB }); sim.step(1 / 60, m); for (const e of sim.drainEvents()) ev.push({ ...e, tick: i }); }
  return { sim, A, B, ev, hit: ev.find((e) => e.type === 'hit'), swing: ev.find((e) => e.type === 'swing') };
}
const deg = Math.PI / 180;
test('kick connects only inside the forward cone and reach', () => {
  for (let d = 0; d < 360; d += 10) for (const dist of [2.6, 3.4, 4.6]) {
    const off = Math.min(d, 360 - d) * deg, r = duel('kick', dist, d * deg);
    if (dist > ATTACK.kick.reach + 0.5 || off > ATTACK.kick.half + 0.2) assert.ok(!r.hit, `hit at ${d} deg ${dist} m`);
    if (dist < ATTACK.kick.reach - 0.2 && off < ATTACK.kick.half - 0.15) assert.ok(r.hit, `no hit at ${d} deg ${dist} m`);
    assert.ok(r.swing);
  }
});
test('slams connect only on their own side', () => {
  for (const [kind, sg] of [['slamL', 1], ['slamR', -1]]) {
    assert.ok(duel(kind, 1.7, 90 * deg * sg).hit); assert.ok(!duel(kind, 1.7, -90 * deg * sg).hit); assert.ok(!duel(kind, 3.4, 90 * deg * sg).hit); assert.ok(!duel(kind, 2.2, 0).hit);
    const { hit, B } = duel(kind, 1.7, 90 * deg * sg, { ticks: 30 }); assert.equal(hit.kind, kind); assert.ok(B.lateral * sg > 2.1, `pushed to ${B.lateral}`);
  }
});
test('contact comes at the time in ANIM, at chest height', () => {
  for (const [kind, ang] of [['kick', 0], ['slamL', 90 * deg]]) { const { hit, swing, B } = duel(kind, kind === 'kick' ? 2.8 : 1.6, ang); assert.ok(Math.abs((hit.tick - swing.tick) / 60 - ANIM[kind].contact) <= 1.01 / 60, `${(hit.tick - swing.tick) / 60}`); assert.ok(Math.abs(hit.y - B.y - 1.3) < 0.6); assert.ok(hit.power > 0 && hit.power <= 1); }
});
test('damage: first hit is a stumble, an empty bird falls, gets up and is safe for a while', () => {
  const one = duel('kick', 2.8, 0); assert.ok(one.ev.some((e) => e.type === 'stumble')); assert.ok(one.B.health < 0.75 && one.B.health > 0.1);
  const { sim, B, ev } = duel('kick', 2.8, 0, { ticks: 20, setup: (b) => { b.health = 0.1; } }); assert.ok(ev.some((e) => e.type === 'fall')); assert.equal(B.anim, 'fall');
  const seen = new Set(); let t = 0; while (B.anim !== 'run' && t < 300) { seen.add(B.anim); sim.step(); t++; } assert.deepEqual([...seen], ['fall', 'getup']); assert.ok(Math.abs(t / 60 - ANIM.fall.dur - ANIM.getup.dur) < 0.12); assert.ok(B.invuln > 1.8); assert.ok(B.health >= 0.7);
});
test('jump dodges a kick, invulnerable and fallen birds are not hit', () => {
  const air = (b) => { b.grounded = false; b.vy = 4; b.air = 0.8; b.y += 0.8; b.anim = 'jump'; };
  assert.ok(!duel('kick', 2.8, 0, { setup: air }).hit); assert.ok(duel('slamL', 1.6, 90 * deg, { setup: air }).hit);
  assert.ok(!duel('kick', 2.8, 0, { setup: (b) => { b.invuln = 1; } }).hit); assert.ok(!duel('kick', 2.8, 0, { setup: (b) => { b.anim = 'fall'; b.animT = 0; } }).hit);
});
test('cooldowns run from 1 to 0, a missed kick costs speed, a second kick waits', () => {
  const miss = duel('kick', 12, 0), hit = duel('kick', 2.8, 0); assert.ok(miss.A.speed < hit.A.speed + 0.01 && miss.A.speed < 15.6, `${miss.A.speed}`); assert.ok(miss.A.cdKick > 0.5 && miss.A.cdKick < 1); assert.equal(miss.A.cdSlam, 0);
  const { sim, A } = miss; const m = new Map([['a', { ...NO_INPUT, kick: true, throttle: 1 }]]); let n = 0; for (let i = 0; i < 60 * 6; i++) { sim.step(1 / 60, m); n += sim.drainEvents().filter((e) => e.type === 'swing').length; } assert.ok(n === 2 || n === 3, `${n} swings in 6 s`); assert.ok(A.missed >= 2);
});
test('strength and closing speed change the power', () => {
  const p = (a, b, o) => duel('kick', 2.8, 0, { a, b, ...o }).hit.power; assert.ok(p('bloubul', 'witveer') > p('swartberg', 'swartberg')); assert.ok(p('swartberg', 'swartberg') > p('witveer', 'bloubul'));
  assert.ok(p('swartberg', 'swartberg', { setup: (b) => { b.vx *= 0.8; b.vz *= 0.8; } }) > p('swartberg', 'swartberg'));
});
