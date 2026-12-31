// 15 complete races, split over the files sim.full1..3 so that they run in parallel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, runRace, landscape } from './simHelpers.mjs';
export const fullRaces = (from, to) => test(`full bot races ${from} to ${to}: everyone finishes, order and results are right, laps take 1.5 to 2 min`, () => {
  for (let seed = from; seed <= to; seed++) {
    const sim = makeSim({ seed, difficulty: ['easy', 'normal', 'hard'][seed % 3], heights: landscape }), ev = runRace(sim), res = sim.results;
    assert.equal(ev.filter((e) => e.type === 'raceover').length, 1); assert.equal(ev.filter((e) => e.type === 'go').length, 1); assert.equal(ev.filter((e) => e.type === 'finish').length, 8, `seed ${seed}`);
    res.forEach((r, i) => { assert.equal(r.place, i + 1); assert.equal(r.dnf, false); if (i) assert.ok(r.time >= res[i - 1].time); assert.ok(r.bestLap > 90 && r.bestLap < 125, `lap ${r.bestLap}`); assert.ok(r.time > 190 && r.time < 250); });
    assert.deepEqual(ev.filter((e) => e.type === 'finish').map((e) => e.place), [1, 2, 3, 4, 5, 6, 7, 8]);
  }
});
