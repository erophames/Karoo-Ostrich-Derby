// node tests/simulate.mjs [--races 200] [--seed 1] [--laps 2] [--difficulty normal] [--human 0..1] [--verbose]
import { ROSTER } from '../shared/roster.js';
import { makeSim, runRace, averageHuman } from './simHelpers.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] ?? true; };
const races = Number(arg('races', 100)), seed0 = Number(arg('seed', 1)), laps = Number(arg('laps', 2)), difficulty = arg('difficulty', 'normal'), human = process.argv.includes('--human'), skill = Number(arg('human', 0));
const B = Object.fromEntries(ROSTER.map((r) => [r.id, { starts: 0, wins: 0, podium: 0, place: 0, time: 0, n: 0, hits: 0, falls: 0 }]));
let steps = 0, ms = 0, dnf = 0, gap = 0, lead = 0, hw = 0, hp = 0, resp = 0, laptimes = [];
for (let k = 0; k < races; k++) {
  const seed = seed0 + k, sim = makeSim({ seed, laps, difficulty, human: human ? 5 : -1 }), pilot = human && averageHuman(sim, 'r5', seed, skill); let leader = null;
  const a = performance.now(), ev = runRace(sim, { inputs: pilot ? (s, m) => m.set('r5', pilot()) : null, onStep: (s) => { const l = s.racers[s.order[0]].id; if (l !== leader) { leader = l; lead++; } } }); ms += performance.now() - a; steps += sim.tick;
  resp += ev.filter((e) => e.type === 'respawn').length; const res = sim.results || [];
  for (const r of res) { const b = B[r.breed]; if (r.dnf) dnf++; if (r.bestLap) laptimes.push(r.bestLap); if (human && r.id === 'r5') { hp += r.place; if (r.place === 1) hw++; continue; } b.starts++; b.place += r.place; if (r.place === 1) b.wins++; if (r.place < 4) b.podium++; if (r.time) { b.time += r.time; b.n++; } b.hits += r.hits; b.falls += r.falls; }
  if (res.length) gap += (res.filter((r) => !r.dnf).at(-1).time - res[0].time);
  if (k === 0 || process.argv.includes('--verbose')) { console.log(`Race ${seed}: winner ${res[0]?.name} (${res[0]?.breed})`); console.table(res.map((r) => ({ place: r.place, name: r.name, breed: r.breed, rider: sim.brains[r.number - 1].kind, time: r.time?.toFixed(2) ?? 'dnf', bestLap: r.bestLap?.toFixed(2), hits: r.hits, taken: r.hitsTaken, falls: r.falls }))); }
}
const total = Object.values(B).reduce((s, b) => s + b.wins / Math.max(1, b.starts), 0);
console.log(`\n${races} races, ${difficulty}, ${laps} laps. Win rate is corrected for the number of starts.`);
console.table(Object.fromEntries(Object.entries(B).map(([k, b]) => [k, { starts: b.starts, 'win %': +(100 * b.wins / b.starts / total).toFixed(1), 'podium %': +(100 * b.podium / b.starts).toFixed(1), 'avg place': +(b.place / b.starts).toFixed(2), 'avg time': +(b.time / b.n).toFixed(1), 'hits/race': +(b.hits / b.starts).toFixed(2), 'falls/race': +(b.falls / b.starts).toFixed(2) }])));
laptimes.sort((a, b) => a - b);
console.log(`best laps ${laptimes[0]?.toFixed(1)} / median ${laptimes[laptimes.length >> 1]?.toFixed(1)} s, first-to-last gap ${(gap / races).toFixed(1)} s, lead changes ${(lead / races).toFixed(1)}, respawns ${(resp / races).toFixed(2)}, dnf ${dnf}, ${(ms / steps * 1000).toFixed(0)} us per step`);
if (human) console.log(`average human (skill ${skill}): wins ${(100 * hw / races).toFixed(0)} %, average place ${(hp / races).toFixed(2)}`);
