import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, averageHuman, runRace, grid, track, landscape } from './simHelpers.mjs';
import { isAttack, isDown } from '../shared/combat.js';
import { NO_INPUT, RACER_KEYS } from '../shared/sim.js';
const dump = (s) => JSON.stringify(s.serialize());

test('same seed and same inputs give the same race, bit for bit', () => {
  const run = () => { const sim = makeSim({ seed: 42, human: 5, laps: 1 }), pilot = averageHuman(sim, 'r5', 9); const ev = runRace(sim, { inputs: (s, m) => m.set('r5', pilot()) }); return dump(sim) + JSON.stringify(ev); };
  assert.equal(run(), run());
});
test('another seed gives another race', () => {
  const racers = grid(1), end = (seed) => { const s = makeSim({ seed, racers }); for (let i = 0; i < 1500; i++) s.step(); return dump(s); };
  assert.notEqual(end(1), end(2));
});
test('serialize / restore in the middle of a fight continues exactly', () => {
  let fights = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const a = makeSim({ seed, laps: 1, heights: landscape }); let cuts = 0;
    for (let i = 0; i < 9000 && a.phase !== 'finish'; i++) {
      a.step(); a.drainEvents();
      const hot = a.racers.some((r) => isAttack(r.anim) && !r.struck) && a.racers.some((r) => r.anim === 'stumble' || isDown(r.anim) || !r.grounded);
      if (!hot || cuts >= 2 || i % 7) continue; cuts++; fights++;
      const wire = JSON.parse(dump(a)), b = makeSim({ seed: 999, racers: a.racers.map(({ id, name, breed, isBot }) => ({ id, name, breed, isBot })), laps: 1, heights: landscape }).restore(wire), c = makeSim({ seed, laps: 1, heights: landscape }).restore(wire);
      for (let k = 0; k < 400; k++) { b.step(); c.step(); }
      assert.deepEqual(b.drainEvents(), c.drainEvents());
      assert.equal(dump(b), dump(c));
      const ref = makeSim({ seed, laps: 1, heights: landscape }); for (let k = 0; k < i + 1 + 400; k++) ref.step(); // never interrupted
      assert.equal(dump(b), dump(ref), `seed ${seed} tick ${i}`);
    }
  }
  assert.ok(fights >= 4, `only ${fights} fights were cut`);
});
test('RACER_KEYS holds every field that changes', () => {
  const sim = makeSim({ seed: 3 }), before = sim.racers.map((r) => ({ ...r }));
  for (let i = 0; i < 4000; i++) sim.step();
  for (const [i, r] of sim.racers.entries()) for (const k of Object.keys(r)) if (!Object.is(r[k], before[i][k])) assert.ok(RACER_KEYS.includes(k), k);
});
test('stepRacer alone predicts a bird that touches nobody', () => {
  const mk = () => makeSim({ racers: [{ id: 'a', name: 'a', breed: 'vaalhen', isBot: false }] }), server = mk(), client = mk(), m = new Map();
  for (let i = 0; i < 200; i++) { server.step(); client.step(); }
  for (let i = 0; i < 900; i++) {
    const inp = { ...NO_INPUT, throttle: 1, sprint: i % 300 < 120, steer: Math.max(-1, Math.min(1, track.sample(server.racers[0].s + 14).yaw - server.racers[0].yaw - server.racers[0].lateral * 0.04)) + Math.sin(i / 30) * 0.2, jump: i % 200 === 50, kick: i % 170 === 20, slamL: i % 310 === 9 };
    m.set('a', inp); server.step(1 / 60, m); client.stepRacer(client.racers[0], inp, 1 / 60);
  }
  for (const k of ['x', 'y', 'z', 'yaw', 'speed', 'stamina', 'stride', 'animT', 'progress']) assert.equal(client.racers[0][k], server.racers[0][k], k);
});
test('forceInput works on a bot and on cooldown', () => {
  const sim = makeSim({ seed: 5 }); for (let i = 0; i < 700; i++) sim.step(); sim.drainEvents(); const r = sim.racers[2]; r.cdKick = 0.9; r.anim = 'run'; r.grounded = true;
  for (let i = 0; i < 3; i++) { sim.forceInput('r2', { kick: true }); sim.step(); }
  assert.equal(r.anim, 'kick'); assert.equal(sim.drainEvents().filter((e) => e.type === 'swing' && e.id === 'r2').length, 1);
});
