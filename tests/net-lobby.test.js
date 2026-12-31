// Rooms, lobby, host change, reconnect, rematch. Virtual time, real Room and NetSession code.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createWorld, pilot } from './net-helpers.js';
const line = { ping: 60, jitter: 10 };
const drive = (w, s, lane) => { s.log = []; s.after_ = () => s.log.push(...s.drainEvents()); return w.play(s, (x) => { const me = x.racers.find((r) => r.id === x.playerId); return me && x.phase !== 'idle' ? pilot(me, lane, x.raceTime) : null; }); };
const room0 = (w) => [...w.rooms.map.values()][0];

test('lobby: join by code, names, birds, ready, host rights, automatic start', async () => {
  const w = createWorld(line), seen = []; let started = 0;
  const a = await w.join({ name: ' <b>Fabian</b>\u202e ', laps: 1, onLobby: (l) => seen.push(l), onStart: () => started++ }); await w.clock.until(() => a.lobby);
  assert.match(a.lobby.room, /^[BCDFGHJKMNPQRSTVWXZ]{4}$/); assert.equal(a.lobby.isHost, true); assert.equal(a.lobby.laps, 1); assert.equal(a.lobby.players[0].name, 'bFabian/b'); assert.equal(a.lobby.players.length, 8); assert.equal(a.lobby.players.filter((p) => p.isBot).length, 7);
  await assert.rejects(w.join({ mode: 'join', room: 'ZZZZ' }).catch((e) => { throw e; }));
  const b = await w.join({ mode: 'join', room: a.lobby.room.toLowerCase(), name: 'bFabian/b', onStart: () => started++ }); await w.clock.until(() => a.lobby.players.filter((p) => !p.isBot).length === 2);
  assert.notEqual(a.lobby.players[0].name, a.lobby.players[1].name, 'names are unique'); assert.equal(b.lobby.isHost, false); assert.equal(b.racers.length, 2, 'the lobby line-up'); assert.ok(b.racers.some((r) => r.id === b.playerId));
  b.setBreed('bloubul'); b.setBreed('dragon'); b.setLaps(5); b.start(); a.setBotsFill(false); await w.clock.run(500);
  assert.equal(a.lobby.players[1].breed, 'bloubul'); assert.equal(a.lobby.laps, 1); assert.equal(a.lobby.state, 'lobby', 'a guest cannot start'); assert.equal(a.lobby.players.length, 2);
  a.setReady(true); await w.clock.run(300); assert.equal(a.lobby.countdown, null); b.setReady(true); await w.clock.run(300); assert.equal(a.lobby.countdown, 3); b.setReady(false); await w.clock.run(300); assert.equal(a.lobby.countdown, null, 'countdown stops when someone is not ready');
  b.setReady(true); const n = seen.length; await w.clock.run(3400); assert.equal(started, 2); assert.equal(a.phase, 'countdown'); assert.equal(a.racers.length, 2); assert.equal(a.playerId, a.you);
  assert.ok(seen.length >= n + 3); assert.ok(seen.every((l) => l.state === 'lobby'), 'onLobby is silent during a race');
});

test('race: late guest watches, host leaves, a bot takes the bird, results, rematch', async () => {
  const w = createWorld({ ...line, loss: 0.02 }); let lateStart = 0, starts = 0;
  const a = await w.join({ laps: 1 }), b = await w.join({ mode: 'join', room: a.code, onStart: () => starts++ }); await w.clock.until(() => b.lobby); a.start(); await w.clock.until(() => starts);
  drive(w, a, 2); drive(w, b, -2); await w.clock.until(() => b.phase === 'race'); assert.ok(b.log.length === 0 || b.log[0].type === 'go'); await w.clock.run(8000);
  const me = b.racers.find((r) => r.id === b.playerId); assert.ok(me.speed > 10, `speed ${me.speed}`); assert.ok(b.racers.some((r) => r.isBot && r.speed > 10));
  const c = await w.join({ mode: 'join', room: a.code, name: 'Late', onStart: () => lateStart++ }); await w.clock.until(() => lateStart); drive(w, c, 0); await w.clock.run(1000);
  assert.equal(c.spectating, true); assert.equal(c.lobby.waiting, true); assert.ok(c.racers.find((r) => r.id === c.playerId).speed > 5, 'follows a running bird');
  const gone = a.you; a.leave(); await w.clock.run(600); assert.equal(b.lobby.isHost, true, 'host moved on'); assert.equal(b.racers.find((r) => r.id === gone).isBot, true); assert.ok(b.racers.find((r) => r.id === gone).speed > 5);
  await w.clock.until(() => b.results, 260000); await w.clock.run(200);
  for (const s of [b, c]) { const L = s.log; assert.equal(L.filter((e) => e.type === 'raceover').length, 1); assert.equal(L.filter((e) => e.type === 'lap' && e.id === b.you).length, 1); assert.equal(L.filter((e) => e.type === 'finish' && e.id === b.you).length, 1); assert.equal(L.filter((e) => e.type === 'finish').length, s.results.filter((r) => !r.dnf).length); }
  assert.equal(b.log.filter((e) => e.type === 'go').length, 1); assert.deepEqual(b.results, c.results); assert.equal(b.phase, 'finish'); await w.clock.until(() => b.lobby.state === 'results');
  b.log.length = 0; c.rematch(); await w.clock.run(300); assert.equal(starts, 1, 'one vote is not enough'); b.rematch(); await w.clock.until(() => starts === 2); await w.clock.run(4500);
  assert.equal(c.spectating, false, 'the late guest races now'); assert.equal(c.phase, 'race'); assert.equal(b.results, null); assert.equal(b.log.filter((e) => e.type === 'go').length, 1); assert.ok(b.racers.find((r) => r.id === b.you).raceTime !== 0);
  b.backToLobby(); await w.clock.run(400); assert.equal(c.phase, 'idle'); assert.equal(c.lobby.state, 'lobby'); assert.equal(c.racers.length, 2);
  b.leave(); c.leave(); await w.clock.run(400); assert.equal(w.rooms.map.size, 0, 'an empty room goes away');
});

test('riders who are home early can vote for the next race before the last bird is in', async () => {
  const w = createWorld(line); let starts = 0; const a = await w.join({ laps: 1 }), b = await w.join({ mode: 'join', room: a.code, onStart: () => starts++ }); await w.clock.until(() => b.lobby); a.start(); await w.clock.until(() => starts); drive(w, a, 2); drive(w, b, -2);
  const r = room0(w), sim = r.sim, home = (s) => sim.racers.find((x) => x.id === s.you).finished; b.rematch(); await w.clock.run(300); assert.equal(r.members[1].vote, false, 'no vote while still racing');
  for (const x of sim.racers) if (x.isBot) x.progress -= 60; // the bots come in last
  await w.clock.until(() => home(a) && home(b), 260000); assert.equal(r.state, 'race'); a.rematch(); b.rematch(); await w.clock.run(300); assert.equal(starts, 1, 'the bots may finish first'); assert.equal(r.members.every((m) => m.vote), true);
  await w.clock.until(() => starts === 2, 90000); a.leave(); b.leave(); await w.clock.run(400);
});

test('reconnect within 20 s gives the same bird back, later it is gone', async () => {
  const w = createWorld(line); let why = null, starts = 0; const a = await w.join({ laps: 1 }), b = await w.join({ mode: 'join', room: a.code, onStart: () => starts++, onClose: (x) => { why = x; } }); await w.clock.until(() => b.lobby); a.start(); await w.clock.until(() => starts); drive(w, a, 2); drive(w, b, -2);
  await w.clock.until(() => b.phase === 'race'); await w.clock.run(6000); const id = b.you, r = room0(w), bird = () => r.sim.racers.find((x) => x.id === id), WS = b.WS;
  b.WS = class { constructor() { this.readyState = 3; w.clock.setTimeout(() => this.onclose?.({ code: 1006 }), 50); } close() {} }; // no way back for now
  b.ws.cut(); await w.clock.run(200); assert.equal(b.reconnecting, true); assert.equal(bird().isBot, true, 'a bot rides'); assert.equal(a.lobby.players.find((p) => p.id === id).connected, false);
  const s0 = bird().progress; await w.clock.run(5000); assert.ok(bird().progress > s0 + 40, 'the bird keeps running'); b.WS = WS; await w.clock.run(1500);
  assert.equal(b.reconnecting, false); assert.equal(b.you, id); assert.equal(starts, 1, 'no second start'); assert.equal(bird().isBot, false); await w.clock.run(1000);
  const v = b.racers.find((x) => x.id === id); assert.ok(Math.hypot(v.x - bird().x, v.z - bird().z) < 8, 'back in place'); assert.ok(v.speed > 8);
  b.WS = class { constructor() { this.readyState = 3; w.clock.setTimeout(() => this.onclose?.({ code: 1006 }), 50); } close() {} }; b.ws.cut(); await w.clock.run(24000); assert.equal(why, 'Connection lost'); assert.equal(r.members.length, 1); assert.equal(bird().isBot, true);
});

test('a player whose page sleeps is steered by a bot until input comes back', async () => {
  const w = createWorld(line); const a = await w.join({ laps: 1 }); await w.clock.until(() => a.lobby); a.start(); let stop = drive(w, a, 1); await w.clock.until(() => a.phase === 'race'); await w.clock.run(3000); stop();
  const bird = () => room0(w).sim.racers.find((x) => x.id === a.you); await w.clock.run(3000); assert.equal(bird().isBot, true); await w.clock.run(3000); assert.ok(bird().speed > 8);
  stop = drive(w, a, 1); await w.clock.run(1500); assert.equal(bird().isBot, false); const v = a.racers.find((x) => x.id === a.you); assert.ok(v.speed > 8); assert.ok(Math.hypot(v.x - bird().x, v.z - bird().z) < 4); stop();
});
