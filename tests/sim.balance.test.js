import test from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER } from '../shared/roster.js';
import { makeSim, runRace, haveWinner, winner, landscape, workers } from './simHelpers.mjs';
// 240 races in 6 processes, each stops at the winner. Target is 10 to 24 % (tests/simulate.mjs --races 500); these limits leave room for the 3 % sampling noise.
if (process.argv[2] === '--worker') {
  const from = Number(process.argv[3]), out = {};
  for (let s = from; s < from + 40; s++) {
    const sim = makeSim({ seed: s, heights: landscape }); runRace(sim, { until: haveWinner });
    for (const r of sim.racers) { const b = (out[r.breed] ||= [0, 0]); b[0]++; if (r === winner(sim)) b[1]++; }
  }
  process.stdout.write(JSON.stringify(out));
} else {
  test('every breed wins 7 to 28 % of 240 mixed bot races', async () => {
    const all = await workers(import.meta.url, [10001, 20001, 30001, 40001, 50001, 60001]), rate = {}; let sum = 0;
    for (const b of ROSTER) { const n = all.reduce((s, x) => [s[0] + x[b.id][0], s[1] + x[b.id][1]], [0, 0]); sum += rate[b.id] = n[1] / n[0]; }
    for (const k in rate) { const p = rate[k] / sum; assert.ok(p > 0.07 && p < 0.28, `${k} wins ${(100 * p).toFixed(1)} %`); }
  });
}
