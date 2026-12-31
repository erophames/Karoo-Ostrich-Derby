import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, runRace, averageHuman, haveWinner, winner, landscape, workers } from './simHelpers.mjs';
// 80 races on normal (24 were too few: 3 to 11 wins by luck alone) and 6 on easy, in 3 processes
const wins = (difficulty, from, n) => {
  let w = 0;
  for (let s = from; s < from + n; s++) {
    const sim = makeSim({ seed: s, human: 5, difficulty, heights: landscape }), pilot = averageHuman(sim, 'r5', s);
    runRace(sim, { inputs: (x, m) => m.set('r5', pilot()), until: haveWinner }); if (winner(sim).id === 'r5') w++;
  }
  return w;
};
if (process.argv[2] === '--worker') {
  const [difficulty, from, n] = process.argv[3].split(':'); process.stdout.write(JSON.stringify(wins(difficulty, Number(from), Number(n))));
} else {
  test('normal is beatable by an average keyboard player, but not at once. Easy is easy', async () => {
    const [a, b, easy] = await workers(import.meta.url, ['normal:1:40', 'normal:41:40', 'easy:1:6']), normal = (a + b) / 80;
    assert.ok(normal >= 0.15 && normal <= 0.65, `normal ${normal}`); assert.ok(easy >= 4, `easy ${easy} of 6`);
  });
}
