import test from 'node:test'; import assert from 'node:assert/strict';
import { TRACKS } from '../shared/tracks.js'; import { createTrack } from '../shared/track.js'; import { createHeights } from '../shared/heights.js'; import { RaceSim } from '../shared/sim.js'; import { ROSTER } from '../shared/roster.js'; import { TICK } from '../shared/config.js';
import { serve, raw } from './net-helpers.js';
for (const def of TRACKS) test(`${def.id}: the road is closed, smooth and does not touch itself`, () => {
  const t = createTrack(def.id), o = {}, p = {}, q = {}; assert.equal(t.id, def.id); assert.ok(t.length > 1500 && t.length < 3500, `length ${t.length}`);
  for (let s = 0; s < t.length; s += 3) {
    t.sample(s, o); t.sample(s + 1, p); assert.ok(Math.abs(Math.hypot(p.x - o.x, p.z - o.z) - 1) < 0.05, `even steps at ${s}`); assert.ok(Math.abs(o.curvature) < 1 / 30, `bend too tight at ${s}: ${1 / o.curvature}`); assert.ok(o.width >= 10);
    t.project(o.x + Math.cos(o.yaw) * 4, o.z - Math.sin(o.yaw) * 4, q); const d = Math.abs(((q.s - s + t.length * 1.5) % t.length) - t.length / 2); assert.ok(d < 4 && Math.abs(q.lateral - 4) < 0.4, `side at ${s}: ds ${d} lateral ${q.lateral}`);
  }
});
test('capetown: eight bots finish a lap, nobody passes through a wall, sand and tar are where they belong', () => {
  const track = createTrack('capetown'), heights = createHeights(track), sim = new RaceSim({ track, heights, seed: 5, laps: 1, racers: ROSTER.concat(ROSTER.slice(0, 2)).map((b, i) => ({ id: 'b' + i, name: b.name, breed: b.id, isBot: true })) }), o = {}, seen = new Set(); let falls = 0, back = 0;
  for (let i = 0; i < 60 * 300 && sim.phase !== 'finish'; i++) { sim.step(TICK); for (const e of sim.drainEvents()) { if (e.type === 'fall') falls++; if (e.type === 'respawn') back++; }
    if (i % 10 === 0) for (const r of sim.racers) { track.sample(r.s, o); assert.ok(Math.abs(r.lateral) <= o.width / 2 + track.wall(r.s) + 0.3, `${r.id} is in a wall at ${r.s | 0}`); if (Math.abs(r.lateral) < o.width / 2 - 1) seen.add(heights.surfaceAt(r.x, r.z)); assert.ok(r.y > 1, 'above the sea'); } }
  assert.ok(sim.racers.every((r) => r.finished), sim.racers.filter((r) => !r.finished).map((r) => `${r.id} at ${r.s | 0}`).join()); assert.deepEqual([...seen].sort(), ['sand', 'tar']);
  const times = sim.racers.map((r) => r.finishTime); console.log(`      lap ${Math.min(...times).toFixed(0)} to ${Math.max(...times).toFixed(0)} s, falls ${falls}, brought back ${back}`); assert.ok(back <= 3, `brought back ${back}`);
});
test('online: a room keeps its track, quick match only joins people on the same track', async (t) => {
  const s = await serve(t), a = await raw(s.url, { mode: 'host', name: 'A', track: 'capetown' }); assert.equal(a.last('joined').track, 'capetown');
  const b = await raw(s.url, { mode: 'join', room: a.room, name: 'B', track: 'karoo' }); assert.equal(b.last('joined').track, 'capetown');
  const c = await raw(s.url, { mode: 'quick', name: 'C', track: 'karoo' }), d = await raw(s.url, { mode: 'quick', name: 'D', track: 'capetown' }), e = await raw(s.url, { mode: 'quick', name: 'E' });
  assert.notEqual(c.room, d.room); assert.equal(e.room, c.room); const f = await raw(s.url, { mode: 'host', name: 'F', track: '../../etc' }); assert.equal(f.last('joined').track, 'karoo');
});
