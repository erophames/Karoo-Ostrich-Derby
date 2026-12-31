// Eight people race over real sockets, faster than real time. Also: how big are snapshots, what does a room cost.
import test from 'node:test'; import assert from 'node:assert/strict';
import { serve, raw, autopilot, until, createWorld, pilot } from './net-helpers.js';
import { TICK, NET_HZ } from '../shared/config.js';

test('eight clients, one full lap over real sockets', { timeout: 60000 }, async (t) => {
  const scale = 8, srv = await serve(t, { timeScale: scale }), c = [await raw(srv.url, { mode: 'host', name: 'P1', laps: 1 })];
  for (let i = 1; i < 8; i++) c.push(await raw(srv.url, { mode: 'join', room: c[0].room, name: 'P' + (i + 1) }));
  c.forEach((x, i) => autopilot(x, (i - 3.5) * 1.6)); c[0].send({ t: 'start' }); const over = (x) => x.msgs.find((m) => m.t === 'ev' && m.e.some((e) => e.type === 'raceover'));
  await until(() => c.every(over), 55000, 'race over'); const room = [...srv.rooms.map.values()][0], results = c.map((x) => over(x).e.find((e) => e.type === 'raceover').results);
  for (const r of results) assert.deepEqual(r, results[0]); assert.equal(results[0].length, 8); assert.ok(results[0].every((r) => !r.isBot)); assert.ok(results[0].filter((r) => !r.dnf).length >= 6, 'most of them finish'); assert.deepEqual(results[0].map((r) => r.place), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const x of c) { const n = x.msgs.filter((m) => m.t === 'ev').map((m) => m.n); assert.deepEqual(n, n.map((_, i) => n[0] + i), 'every event once and in order'); }
  const size = c[0].snaps.reduce((a, b) => a + b) / c[0].snaps.length, secs = room.simTicks * TICK, cpu = (room.cpu / 1000 / secs) * 100;
  console.log(`race of 8: ${secs.toFixed(0)} s of race, winner ${results[0][0].time.toFixed(1)} s | snapshot ${size.toFixed(0)} bytes, ${(size * NET_HZ / 1024).toFixed(1)} KB/s per player | server CPU per room ${cpu.toFixed(2)} % of one core at real speed`);
  assert.ok(size < 700); assert.ok(cpu < 6);
});
test('eight full clients on a bad line agree with each other', async () => {
  const w = createWorld({ ping: 100, jitter: 20, loss: 0.02 }), a = await w.join({ laps: 1 }), all = [a]; for (let i = 1; i < 8; i++) all.push(await w.join({ mode: 'join', room: a.code, name: 'P' + i })); await w.clock.until(() => all.every((s) => s.lobby)); a.start();
  all.forEach((s, i) => { s.log = []; s.after_ = () => s.log.push(...s.drainEvents()); w.play(s, (x) => { const me = x.racers.find((r) => r.id === x.playerId); return x.phase === 'idle' ? null : pilot(me, (i - 3.5) * 1.5, x.raceTime); }); });
  await w.clock.until(() => all.every((s) => s.phase === 'race')); await w.clock.run(40000); const room = [...w.rooms.map.values()][0];
  for (const s of all) { assert.equal(s.log.filter((e) => e.type === 'go').length, 1); assert.deepEqual([...s.racers].sort((p, q) => p.place - q.place).map((r) => r.place), [1, 2, 3, 4, 5, 6, 7, 8]); for (const r of s.racers) { const x = room.sim.racers.find((q) => q.id === r.id); assert.ok(Math.hypot(r.x - x.x, r.z - x.z) < 8, `${r.id} ${Math.hypot(r.x - x.x, r.z - x.z)}`); } }
});
