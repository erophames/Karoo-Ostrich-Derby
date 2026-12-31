// How far is what the player sees from what the server decides, on a good line and on bad ones?
import test from 'node:test'; import assert from 'node:assert/strict';
import { createWorld, pilot, pct, f2 } from './net-helpers.js';
import { TICK } from '../shared/config.js';
import { wrapAngle } from '../shared/rng.js';

async function run(label, net, secs = 40) {
  const w = createWorld(net); let started = 0;
  const s = await w.join({ onStart: () => started++ }); await w.clock.until(() => s.lobby); s.start(); await w.clock.until(() => started);
  const room = [...w.rooms.map.values()][0], truth = new Map(), serverEvents = [], step = room.step, send = room.sendEvents;
  room.step = function () { step.call(this); if (this.sim) truth.set(this.sim.tick, this.sim.racers.map((r) => [r.x, r.z, r.yaw, r.y])); }; room.sendEvents = function (l) { serverEvents.push(...l.map((e) => ({ ...e }))); send.call(this, l); };
  const seen = [], events = [], jump = [], feet = [], others = []; let taps = 0, lastTap = 0, prev = null;
  const stop = w.play(s, (x, dt, time) => {
    const me = x.racers.find((r) => r.id === x.playerId); if (!me) return; const i = pilot(me, 1, time);
    if (x.phase === 'race' && taps >= 0 && x.raceTime > 2 && time - lastTap > 1.7 && me.anim === 'run' && me.cdKick === 0 && me.cdSlam === 0 && !me.cdJump) { lastTap = time; i[['kick', 'jump', 'slamL', 'slamR'][taps++ % 4]] = true; }
    return i;
  });
  s.after_ = (dt) => {
    events.push(...s.drainEvents()); if (!s.race.newest || s.phase !== 'race') return; const view = s.viewTime() / TICK, slot = s.race.slot, now = s.racers.map((r) => ({ x: r.x, z: r.z, yaw: r.yaw, stride: r.stride, vx: r.vx, vz: r.vz }));
    seen.push({ view, slot, now });
    if (prev) now.forEach((r, i) => { const real = view - prev.view; if (real <= 0) return; const d = Math.hypot(r.x - prev.now[i].x - r.vx * real * TICK, r.z - prev.now[i].z - r.vz * real * TICK); (i === slot ? jump : others).push(d); feet.push(r.stride - prev.now[i].stride); }); prev = { view, now };
  };
  await w.clock.until(() => s.phase === 'race'); await w.clock.run(secs * 1000); room.step = step; w.rooms.pump(); taps = -taps; await w.clock.run(1000); taps = -taps; stop(); s.dispose();
  const own = [], rest = [], along = [], side = [], yaw = [];
  for (const { view, slot, now } of seen) { const a = truth.get(Math.floor(view)), b = truth.get(Math.floor(view) + 1); if (!a || !b) continue; const u = view - Math.floor(view);
    now.forEach((r, i) => { const dx = r.x - (a[i][0] + (b[i][0] - a[i][0]) * u), dz = r.z - (a[i][1] + (b[i][1] - a[i][1]) * u), d = Math.hypot(dx, dz), y = a[i][2]; if (i === slot) { own.push(d); yaw.push(Math.abs(wrapAngle(r.yaw - a[i][2]))); } else { rest.push(d); along.push(Math.abs(dx * Math.sin(y) + dz * Math.cos(y))); side.push(Math.abs(dx * Math.cos(y) - dz * Math.sin(y))); } }); }
  const id = s.you, mine = (l, k) => l.filter((e) => k.includes(e.type) && e.id === id).length, hits = (l) => l.filter((e) => e.type === 'hit').length;
  const r = { frames: own.length, own50: pct(own, 0.5), own95: pct(own, 0.95), ownMax: Math.max(...own), rest50: pct(rest, 0.5), rest95: pct(rest, 0.95), side95: pct(side, 0.95), jump99: pct(jump, 0.99), jumpMax: Math.max(...jump), others99: pct(others, 0.99), othersMax: Math.max(...others), feetBack: feet.filter((x) => x < 0 && x > -1.5).length,
    taps, swings: [mine(events, ['swing', 'jump']), mine(serverEvents, ['swing', 'jump'])], hits: [hits(events), hits(serverEvents)], delay: s.race?.delay, lead: s.race?.D };
  console.log(`${label}: own bird error m p50 ${f2(r.own50)} p95 ${f2(r.own95)} max ${f2(r.ownMax)} | rivals p50 ${f2(r.rest50)} p95 ${f2(r.rest95)} (sideways p95 ${f2(r.side95)}) | step off smooth path cm: own p99 ${f2(r.jump99 * 100)} max ${f2(r.jumpMax * 100)}, rivals p99 ${f2(r.others99 * 100)} max ${f2(r.othersMax * 100)} | taps ${taps} shown ${r.swings[0]} server ${r.swings[1]} | hits shown ${r.hits[0]} server ${r.hits[1]} | buffer ${Math.round(r.delay * 1000)} ms lead ${Math.round(r.lead * 1000)} ms | ${r.frames} frames`);
  return r;
}
function check(r, own95, step) {
  assert.ok(r.frames > 300); assert.ok(r.own95 < own95, `own p95 ${r.own95}`); assert.ok(r.jumpMax < step, `own step ${r.jumpMax}`); assert.equal(r.feetBack, 0);
  assert.ok(r.taps >= 5); assert.ok(r.swings[1] >= r.swings[0] - 1, 'every tap we showed also happened on the server'); assert.ok(Math.abs(r.hits[0] - r.hits[1]) <= 1);
}
const bad = { ping: 100, jitter: 20, loss: 0.02 };
test('good line, 4 ms', async () => check(await run('4 ms, no loss    ', { ping: 4, jitter: 1 }), 0.25, 0.3));
test('100 ms ping, 20 ms jitter, 2 % loss, TCP', async () => check(await run('100/20/2% stalls ', bad), 0.6, 0.4));
test('100 ms ping, 20 ms jitter, 2 % loss, packets gone', async () => check(await run('100/20/2% dropped', { ...bad, mode: 'drop', seed: 3 }), 0.6, 0.4));
test('200 ms ping, 40 ms jitter, 4 % loss, TCP', async () => check(await run('200/40/4% stalls ', { ping: 200, jitter: 40, loss: 0.04, seed: 5 }), 1.6, 0.6));
