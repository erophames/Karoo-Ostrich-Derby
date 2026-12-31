import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, runRace, track, landscape } from './simHelpers.mjs';
import { NO_INPUT } from '../shared/sim.js';
import { applyHit, canHit } from '../shared/combat.js';

test('finished birds stop off the racing line, the winner celebrates', () => {
  const sim = makeSim({ seed: 2, laps: 1, heights: landscape }); runRace(sim); for (let i = 0; i < 1200; i++) sim.step();
  for (const r of sim.racers) { assert.ok(r.speed < 0.5, `${r.id} ${r.speed}`); assert.ok(Math.abs(r.lateral) > 3); assert.equal(r.anim, r.place === 1 ? 'victory' : 'run'); }
});
test('an idle player gets dnf 45 s after the first finisher', () => {
  const sim = makeSim({ seed: 3, laps: 1, human: 5, heights: landscape }); runRace(sim); const me = sim.results.find((r) => r.id === 'r5');
  assert.equal(me.dnf, true); assert.equal(me.time, null); assert.equal(me.place, 8); assert.ok(Math.abs(sim.raceTime - sim.firstFinish - 45) < 0.1);
});
test('a bird that runs the wrong way or far into the veld is brought back', () => {
  for (const mode of ['back', 'veld']) {
    const sim = makeSim({ racers: [{ id: 'a', name: 'a', breed: 'stoffel', isBot: false }] }), r = sim.racers[0], m = new Map(); let back = 0, max = 0, warned = false;
    for (let i = 0; i < 60 * 40; i++) { const y = track.sample(r.s).yaw + (mode === 'back' ? Math.PI : 1.5), e = Math.atan2(Math.sin(y - r.yaw), Math.cos(y - r.yaw)); m.set('a', { ...NO_INPUT, throttle: 1, steer: Math.max(-1, Math.min(1, e * 2)) || 0.5 }); sim.step(1 / 60, m); warned ||= r.wrongWay; max = Math.max(max, Math.abs(r.lateral)); for (const e of sim.drainEvents()) if (e.type === 'respawn') back++; }
    assert.ok(back >= 1, mode); assert.ok(max < 62, `${mode} ${max}`); if (mode === 'back') assert.ok(warned);
  }
});
test('cutting corners through the veld does not pay', () => {
  const lap = (cut) => { const sim = makeSim({ laps: 1, heights: landscape, racers: [{ id: 'a', name: 'a', breed: 'swartberg', isBot: false }] }), r = sim.racers[0], m = new Map();
    while (!r.finished && sim.time < 300) { const p = track.sample(r.s + 14), lat = Math.abs(p.curvature) > 1 / 160 ? Math.sign(p.curvature) * cut : 0, y = Math.atan2(p.x + Math.cos(p.yaw) * lat - r.x, p.z - Math.sin(p.yaw) * lat - r.z) - r.yaw; m.set('a', { ...NO_INPUT, throttle: 1, steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(y), Math.cos(y)) * 3)) }); sim.step(1 / 60, m); } return r.finishTime; };
  const road = lap(3); for (const cut of [10, 14, 20, 30, 42]) assert.ok(lap(cut) > road + 1, `cut ${cut}`);
});
test('no stun-lock: even when somebody hits at every legal moment, the victim always gets time to run and act', () => {
  const sim = makeSim({ seed: 4, n: 2, human: 0 }), [v, a] = sim.racers, m = new Map([['r0', { ...NO_INPUT, throttle: 1 }]]); let free = 99, min = 99, afterFall = 99, fell = false, hits = 0, falls = 0;
  for (let i = 0; i < 60 * 60; i++) {
    sim.step(1 / 60, m); sim.drainEvents(); if (sim.phase !== 'race') continue; if (v.anim === 'run') free += 1 / 60;
    if (canHit(v, 'kick')) { if (hits) { min = Math.min(min, free); if (fell) afterFall = Math.min(afterFall, free); } applyHit(a, v, 'kick', 0.8, sim.events); hits++; free = 0; fell = v.anim === 'fall'; if (fell) falls++; }
  }
  assert.ok(hits > 20 && falls > 3, `${hits} ${falls}`); assert.ok(min > 0.6, `only ${min} s between hits`); assert.ok(afterFall > 1.9, `only ${afterFall} s after a fall`);
});
test('8 racers stay under 0.15 ms per step (CPU time, on the real land)', () => {
  const best = Math.min(...[1, 2, 3].map((seed) => { const sim = makeSim({ seed }); for (let i = 0; i < 600; i++) sim.step(); const a = process.cpuUsage(); for (let i = 0; i < 3000; i++) sim.step(); return process.cpuUsage(a).user / 3000 / 1000; }));
  assert.ok(best < 0.15, `${best} ms`);
});
