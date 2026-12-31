import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, track, landscape } from './simHelpers.mjs';
import { capsuleGap, RACER_KEYS } from '../shared/sim.js';
import { isDown } from '../shared/combat.js';
import { mulberry32 } from '../shared/rng.js';
import { MAX_RACERS, OSTRICH } from '../shared/config.js';
const ANIMS = ['run', 'kick', 'slamL', 'slamR', 'jump', 'stumble', 'fall', 'getup', 'victory'], JUNK = [NaN, undefined, null, Infinity, -1e30, 'x', {}];
export const fuzz = (part) => test(`50 fuzzed races, part ${part}: finite state, legal ranges, no overlap`, () => {
  let worst = 9, falls = 0;
  for (let k = 0; k < 50; k++) {
    const seed = 1 + part * 50 + k, rnd = mulberry32(seed), n = 1 + Math.floor(rnd() * MAX_RACERS), sim = makeSim({ seed, n, heights: landscape, difficulty: ['easy', 'normal', 'hard'][k % 3] }), held = sim.racers.map(() => ({})), m = new Map();
    for (const r of sim.racers) r.isBot = rnd() < 0.25;
    for (let t = 0; t < 1500; t++) {
      sim.racers.forEach((r, i) => {
        if (rnd() < 0.04) held[i] = { steer: rnd() * 2 - 1, throttle: rnd() < 0.8 ? 1 : rnd(), brake: rnd() < 0.1 ? 1 : 0, sprint: rnd() < 0.5 };
        const inp = { ...held[i], ...(i % 4 ? { steer: (held[i].steer || 0) * 0.3 + Math.sin(track.sample(r.s + 14).yaw - r.yaw) * 2 - r.lateral * 0.06 } : null), kick: rnd() < 0.03, slamL: rnd() < 0.03, slamR: rnd() < 0.03, jump: rnd() < 0.02 };
        if (rnd() < 0.003) inp[['steer', 'throttle', 'brake'][Math.floor(rnd() * 3)]] = JUNK[Math.floor(rnd() * JUNK.length)]; // a hostile client
        if (rnd() < 0.01) m.delete(r.id); else m.set(r.id, inp);
      });
      sim.step(1 / 60, m); for (const e of sim.drainEvents()) if (e.type === 'fall') falls++;
      for (const r of sim.racers) {
        for (const key of RACER_KEYS) if (typeof r[key] === 'number' && !Number.isFinite(r[key])) assert.fail(`${key}=${r[key]} seed ${seed} tick ${t}`);
        if (!(r.stamina >= 0 && r.stamina <= 1 && r.health >= 0 && r.health <= 1 && r.cdKick >= 0 && r.cdKick <= 1 && Math.abs(r.lean) <= 1.001 && ANIMS.includes(r.anim) && Math.hypot(r.vx, r.vz) < 32 && Math.abs(r.lateral) < 70)) assert.fail(`range seed ${seed} tick ${t} ${JSON.stringify(r)}`);
        if (r.grounded ? Math.abs(r.y - sim.heights.heightAt(r.x, r.z)) > 1e-6 : r.air > 2.5) assert.fail(`height seed ${seed} tick ${t} air ${r.air}`);
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const a = sim.racers[i], b = sim.racers[j]; if (isDown(a.anim) || isDown(b.anim) || Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > 4) continue; const g = capsuleGap(a, b); if (g < worst) worst = g; }
    }
  }
  assert.ok(worst > OSTRICH.radius * 2 - 0.03, `bodies overlap: gap ${worst}`); assert.ok(falls > 0);
});
