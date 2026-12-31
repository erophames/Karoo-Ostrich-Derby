// Multiplayer client. Same public interface as LocalSession plus the lobby.
//
//   const session = await connect({ mode: 'quick'|'host'|'join', room, name, breed, laps, track, heights, onStart, onLobby, onClose })
//   connect() REJECTS with an Error whose .message can be shown to the player ("No room with code KRBT").
//
// The LOBBY object, passed to onLobby(lobby) on every change (also at session.lobby):
// {
//   room: 'KRBT',            4-letter code to give to friends
//   isPublic: false,         true for quick match rooms
//   isHost: true,            you may call start(), setLaps(), setBotsFill()
//   you: 'p1',               your player id, the same id as the racer in the race
//   players: [{ id, name, breed, ready, isBot, isHost, connected, ping }],
//                            people first, then the bots that will fill the grid (isBot: true). ping in ms, or null
//   laps: 2, botsFill: true, maxPlayers: 8,
//   state: 'lobby'|'race'|'results',
//   countdown: null | 3      seconds until the race starts by itself (all ready, or quick match), null = not counting
//   waiting: false           true if a race is on and you joined late (you watch it, and race in the next one)
// }
// onLobby is only called while the lobby screen should be visible (state 'lobby'). During a race session.lobby still updates.
// onStart() is called when a race begins (also a rematch, also when you come in as a spectator). onClose(why) when it is over for good.
//
// Lobby methods: setReady(bool) setBreed(id) setName(text) start() rematch() backToLobby() leave() setLaps(n) setBotsFill(bool)
// Extra fields:  lobby, ping (ms), spectating (bool), reconnecting (bool), results (array|null, after 'raceover')
// rematch(): the host starts a new race at once. Others vote; when everyone has voted it starts too.
//
// HOW IT STAYS SMOOTH
//  * Time. A = newest server tick as it arrives here (best case, jitter removed). R = A - ~100 ms: snapshots are interpolated at R.
//    P = A + lead: the tick our input will be used for on the server. `lead` is steered by what the server reports about our inputs.
//  * Our own bird is simulated at P with the shared sim, at once, and re-simulated from every snapshot (inputs carry their tick).
//    What is left of an error is melted away over ~0.15 s, so a correction never looks like a jump.
//  * Other birds: pose (lean, speed, jump height) interpolated at R; place on the track = newest snapshot carried on along the bend to P,
//    differences melted. (Measured: half the error of carrying on from R.) So a rival that LOOKS beside you IS beside you on
//    the server when your kick arrives there. Bodies of others push us in the prediction too.
//  * Events come once (numbered), positioned at the bird as it is shown here. Our own jump and swing do not wait for the server.
import * as SIM from '../../shared/sim.js';
import { resolveAttacks, isDown, isAttack } from '../../shared/combat.js';
import { TICK, DEFAULT_LAPS, strideLength } from '../../shared/config.js';
import { wrapAngle, clamp, lerp } from '../../shared/rng.js';
import { PROTOCOL_VERSION, MAX_INPUTS, cleanRoom, packInput, unpackInput, encodeInputs, decodeSnapshot } from '../../server/protocol.js';

const { RaceSim, NO_INPUT } = SIM, HISTORY = 128, EDGES = ['kick', 'slamL', 'slamR', 'jump'], SEAT = 'ostrich.seat', GRACE = 20000;
const BLEND = 0.15, SNAP_DIST = 9, MAX_AHEAD = 0.6;
const OWN_LERP = ['speed', 'vx', 'vy', 'vz', 'lean', 'steer', 'stamina', 'health', 'animT', 'air', 'skid', 'slip', 'yawRate', 'grade', 'draft', 'cdKick', 'cdSlam', 'progress'];
const CLOCK = { now: () => performance.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t) };
const store = () => { try { return globalThis.sessionStorage; } catch { return null; } };
const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export async function connect(opts) {
  const s = new NetSession(opts);
  try { await s.open(); return s; } catch (e) { s.dispose(); if (s.other && opts.onOtherTrack) { opts.onOtherTrack(s.other); return null; } opts.onClose?.(e.message); throw e; }
}

export class NetSession {
  constructor({ mode = 'quick', room = '', name = '', breed, laps, track, heights, onStart, onLobby, onClose, url, WebSocket: WS = globalThis.WebSocket, clock = CLOCK }) {
    Object.assign(this, { mode, name, breed, wantLaps: laps, track, heights, onStart, onLobby, onClose, url: url || wsUrl(), WS, clock, now: clock.now });
    this.code = cleanRoom(room); this.lobby = null; this.you = null; this.token = null; this.ping = null; this.race = null; this.results = null; this.reconnecting = false; this.spectating = false;
    this.racers = []; this.out = []; this.lastEvent = 0; this.edge = {}; this.closed = false; this.timers = new Set(); this.last = this.now();
    this.net = { corrections: 0, lastError: 0, late: 0 }; // for tests and the debug overlay
  }
  // ---- LocalSession interface
  get playerId() { return this.race ? (this.race.slot >= 0 ? this.race.roster[this.race.slot].id : this.follow()) : 'lobby:' + this.you; }
  get laps() { return this.race?.laps ?? this.lobby?.laps ?? DEFAULT_LAPS; }
  get phase() { const g = this.race; return !g ? 'idle' : this.results ? 'finish' : !g.newest ? g.phase : g.newest.phase === 'countdown' && this.viewTime() >= g.goTick * TICK ? 'race' : g.newest.phase; }
  get countdown() { const g = this.race; return !g ? 0 : !g.newest ? g.countdown : g.newest.phase === 'countdown' ? Math.max(0, g.goTick * TICK - this.viewTime()) : 0; }
  get raceTime() { const g = this.race, n = g?.newest; if (!n) return 0; const t = this.viewTime(); return Math.max(0, n.phase === 'countdown' ? t - g.goTick * TICK : n.raceTime + t - n.t); }
  drainEvents() { const e = this.out; this.out = []; return e; }
  dispose() { if (this.closed) return; this.leave(); }

  // ---- lobby methods
  setReady(on) { this.send({ t: 'ready', on: !!on }); }
  setBreed(id) { this.breed = id; this.send({ t: 'breed', id }); }
  setName(name) { this.name = name; this.send({ t: 'name', name }); }
  setLaps(n) { this.send({ t: 'laps', n }); }
  setBotsFill(on) { this.send({ t: 'bots', on: !!on }); }
  start() { this.send({ t: 'start' }); }
  rematch() { this.send({ t: 'rematch' }); }
  backToLobby() { this.send({ t: 'lobby' }); }
  leave() { if (this.closed) return; this.send({ t: 'leave' }); this.forget(); this.closed = true; this.stopTimers(); const w = this.ws; this.ws = null; try { w?.close(1000); } catch { /* already closed */ } }

  // ---- connection
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  after(ms, f) { const t = this.clock.setTimeout(() => { this.timers.delete(t); f(); }, ms); this.timers.add(t); return t; }
  stopTimers() { for (const t of this.timers) this.clock.clearTimeout(t); this.timers.clear(); this.clock.clearInterval(this.pinger); }
  remember() { try { store()?.setItem(SEAT, JSON.stringify({ room: this.code, token: this.token, at: Date.now() })); } catch { /* private window */ } }
  forget() { try { store()?.removeItem(SEAT); } catch { /* private window */ } }
  open(resume = false) {
    let seat = null; if (!resume && this.mode !== 'host') { try { seat = JSON.parse(store()?.getItem(SEAT)); } catch { /* none */ } if (seat && (Date.now() - seat.at > GRACE + 5000 || (this.mode === 'join' && seat.room !== this.code))) seat = null; }
    return new Promise((ok, bad) => {
      let done = false; const w = (this.ws = new this.WS(this.url)); w.binaryType = 'arraybuffer';
      const fail = (msg, code) => { if (done) return; done = true; this.clock.clearTimeout(limit); this.timers.delete(limit); if (this.ws === w) this.ws = null; try { w.close(); } catch { /* not open */ } bad(Object.assign(new Error(msg), { code })); };
      const limit = this.after(8000, () => fail('The game server does not answer'));
      w.onopen = () => this.send(resume ? { t: 'resume', v: PROTOCOL_VERSION, room: this.code, token: this.token, last: this.lastEvent }
        : { t: 'join', v: PROTOCOL_VERSION, mode: this.mode, room: seat?.room || this.code, token: seat?.token, name: this.name, breed: this.breed, laps: this.wantLaps, track: this.track.id });
      w.onmessage = (m) => {
        if (this.ws !== w) return;
        if (typeof m.data !== 'string') return this.onSnapshot(m.data);
        let d; try { d = JSON.parse(m.data); } catch { return; }
        if (!done) {
          if (d.t === 'err' || d.t === 'closed') return fail(d.msg, d.code);
          if (d.t === 'joined' && d.track !== this.track.id) { this.send({ t: 'leave' }); this.forget(); fail('That race is on another track', 'track'); return void (this.other = { track: d.track, room: d.room }); }
          if (d.t === 'joined') { done = true; this.clock.clearTimeout(limit); this.timers.delete(limit); this.you = d.you; this.token = d.token; this.code = d.room; this.reconnecting = false; this.remember(); this.startPing(); ok(this); return; }
        }
        // the caller gets the session before the first callback
        if (this.ready) this.onMessage(d); else (this.early ??= (this.clock.setTimeout(() => { this.ready = true; const q = this.early; this.early = null; for (const x of q) this.onMessage(x); }, 0), [])).push(d);
      };
      w.onerror = () => {};
      w.onclose = (e) => { if (!done) return fail('The game server is not reachable'); if (this.ws === w) { this.ws = null; this.lost(e); } };
    });
  }
  end(why) { if (this.closed) return; this.closed = true; this.stopTimers(); this.forget(); const w = this.ws; this.ws = null; try { w?.close(1000); } catch { /* closed */ } this.onClose?.(why); }
  lost(e) {
    this.clock.clearInterval(this.pinger); if (this.closed) return;
    if (e.code === 1000 || e.code === 4001) return this.end('You left the room');
    this.reconnecting = true; this.ping = null; const until = this.now() + GRACE;
    const again = () => { if (this.closed) return; this.open(true).catch((x) => { if (x.code || this.now() > until) this.end(x.code ? x.message : 'Connection lost'); else this.after(700, again); }); };
    this.after(150, again);
  }
  startPing() {
    this.clock.clearInterval(this.pinger); let n = 0; const beat = () => { n++; if (n < 6 || n % 5 === 0) { this.send({ t: 'ping', c: this.now(), rtt: this.ping }); if (n % 25 === 0) this.remember(); } };
    beat(); this.pinger = this.clock.setInterval(beat, 200); this.pinger?.unref?.();
  }
  onMessage(d) {
    if (this.closed) return;
    if (d.t === 'pong') { const r = this.now() - d.c; this.ping = Math.round(this.ping == null ? r : this.ping + (r - this.ping) * 0.25); }
    else if (d.t === 'lobby') this.onLobbyState(d.lobby);
    else if (d.t === 'start') this.onRace(d);
    else if (d.t === 'ev') this.onEvents(d);
    else if (d.t === 'closed') this.end(d.msg);
    else if (d.t === 'err') console.warn('[net]', d.msg);
  }
  onLobbyState(l) {
    this.lobby = l;
    if (l.state !== 'lobby') return;
    if (this.race) { this.race = null; this.results = null; this.spectating = false; this.out = []; }
    this.lineUp(); this.onLobby?.(l);
  }
  // In the lobby everyone stands on the start line with the bird they picked.
  lineUp() {
    const list = this.lobby.players.filter((p) => !p.isBot), old = new Map(this.racers.map((r) => [r.id, r]));
    this.racers = list.map((p, i) => {
      const t = this.track.sample(6), lat = ((list.length - 1) / 2 - i) * Math.min(2.4, (t.width - 2) / list.length), x = t.x + Math.cos(t.yaw) * lat, z = t.z - Math.sin(t.yaw) * lat, id = 'lobby:' + p.id;
      return { ...idle(), animT: i * 1.7, ...old.get(id), id, name: p.name, breed: p.breed, number: i + 1, isBot: false, x, y: this.heights.heightAt(x, z), z, yaw: t.yaw, s: 6, lateral: lat, place: i + 1 };
    });
  }

  // ---- race
  onRace(d) {
    const sim = new RaceSim({ track: this.track, heights: this.heights, racers: d.racers, laps: d.laps, seed: d.seed });
    this.race = { slot: d.slot, schema: d.schema, roster: d.racers, laps: d.laps, phase: d.phase, countdown: d.countdown, goTick: d.tick + Math.round(d.countdown / TICK), snaps: [], newest: null, sim, me: d.slot >= 0 ? sim.racers[d.slot] : null, prev: {}, predicting: false,
      tick: 0, P: 0, A: null, delay: 0.1, arr: [], leads: [], hist: Array.from({ length: HISTORY }, () => ({ tick: -1, p: null })), lastInput: packInput(NO_INPUT), pendingOwn: null, err: d.racers.map(() => ({ x: 0, z: 0, yaw: 0, stride: 0 })), late: [], goSent: d.phase !== 'countdown', mine: new Map(), hold: null, followId: null, followAt: 0 };
    this.spectating = d.slot < 0; this.edge = {}; if (!d.resumed) this.lastEvent = d.n; else if (this.lastEvent === 0 && d.results) this.results = d.results;
    if (d.resumed && this.racers.length === d.racers.length && this.racers[0]?.id === d.racers[0].id) return; // same race goes on
    this.results = d.results; this.out = [];
    this.racers = sim.racers.map((r) => ({ ...r })); this.onStart?.();
  }
  follow() { // spectators look at the leader, but do not hop between birds all the time
    const g = this.race, now = this.now(); if (!g.followId || now > g.followAt) { const lead = this.racers.find((r) => r.place === 1) || this.racers[0]; g.followId = lead.id; g.followAt = now + 6000; } return g.followId;
  }
  onSnapshot(buf) {
    const g = this.race; if (!g) return; const s = decodeSnapshot(buf, g.schema); if (!s || s.racers.length !== g.roster.length || (g.newest && s.tick <= g.newest.tick)) return;
    s.t = s.tick * TICK;
    for (const [i, r] of s.racers.entries()) { r.s = this.track.mod(r.progress); this.motion(r, g.newest?.racers[i], g.newest ? s.t - g.newest.t : 0); r.air = r.grounded ? 0 : Math.max(0, r.y - this.heights.heightAt(r.x, r.z)); }
    if (s.phase === 'countdown') g.goTick = s.tick + Math.max(1, Math.round(s.countdown / TICK));
    const at = this.now() / 1000; g.arr.push(s.t - at); if (g.arr.length > 80) g.arr.shift();
    if (s.lead > -127 && g.A !== null) { g.leads.push(s.lead - (g.P - (at + g.A)) / TICK); if (g.leads.length > 60) g.leads.shift(); }
    g.snaps.push(s); if (g.snaps.length > 40) g.snaps.shift(); g.newest = s; if (s.own) g.pendingOwn = s;
  }
  viewTime() { const g = this.race; return g.predicting ? g.P - TICK : g.P; }

  // Clocks. Everything glides: a clock runs at most 8 % faster or slower, unless it is far off.
  clocks(dt) {
    const g = this.race, at = this.now() / 1000, best = Math.max(...g.arr);
    const glide = (v, want, far = 0.35) => (Math.abs(want - v) > far ? want : v + clamp(want - v, -0.08 * dt, 0.08 * dt));
    g.A = g.A === null ? best : glide(g.A, best);
    if (g.arr.length > 8) { const lateness = g.arr.map((x) => best - x).sort((a, b) => a - b); g.delay += clamp(clamp(lateness[Math.floor(lateness.length * 0.93)] + 0.06, 0.1, 0.22) - g.delay, -0.04 * dt, 0.08 * dt); }
    let lead = clamp((this.ping ?? 60) / 1000, 0, 0.4) + 0.045;
    if (g.leads.length > 6) { const l = [...g.leads].sort((a, b) => a - b); lead = clamp((2 - l[Math.floor(l.length * 0.1)]) * TICK, 0, 0.45); }
    if (g.slot < 0) lead = 0; const A = at + g.A;
    g.D = g.D === undefined || Math.abs(lead - g.D) > 0.4 ? lead : glide(g.D, lead);
    const P = Math.min(A + g.D, g.newest.t + 1.2); // on a dead line the world stops soon
    if (P - g.P > 0.5 || P < g.P - 0.5) { g.P = P; g.jumped = true; g.leads = []; } else g.P = Math.max(g.P, P);
    g.R = A - g.delay;
  }

  update(dt, input = NO_INPUT) {
    const now = this.now(), real = Math.min(0.5, Math.max(0, (now - this.last) / 1000)); this.last = now; // wall time: a hit-stop must not slow the race down
    const g = this.race;
    if (!g) { for (const r of this.racers) r.animT += dt; return; }
    for (const k of EDGES) if (input[k]) this.edge[k] = true;
    if (!g.newest) return;
    this.clocks(real);
    if (g.me) this.predict(input);
    this.show(real); this.release();
  }

  // ---- our own bird
  predict(input) {
    const g = this.race, own = g.newest.racers[g.slot], canPredict = !own.finished && !own.isBot && g.newest.phase !== 'finish';
    if (canPredict !== g.predicting) { g.predicting = canPredict; g.joltMe = true; if (canPredict) g.jumped = true; }
    const want = Math.floor(g.P / TICK);
    if (g.jumped) { g.jumped = false; g.tick = 0; g.pendingOwn = g.newest.own ? g.newest : g.pendingOwn; }
    const s = g.pendingOwn; g.pendingOwn = null;
    if (s) {
      const fresh = g.tick === 0, before = fresh ? null : { x: g.me.x, z: g.me.z, yaw: g.me.yaw, stride: g.me.stride };
      if (fresh) g.tick = Math.max(s.tick, want);
      Object.assign(g.me, s.own); g.sim.phase = s.phase;
      for (let t = s.tick + 1; t <= g.tick; t++) this.tickMe(t, s);
      if (s.tick >= g.tick) { g.tick = s.tick; Object.assign(g.prev, g.me); }
      if (fresh) Object.assign(g.prev, g.me); g.sim.events = [];
      if (before && canPredict) { // hide the correction, then melt it
        const e = g.err[g.slot], dx = before.x - g.me.x, dz = before.z - g.me.z, d = Math.hypot(dx, dz); this.net.lastError = d; if (d > 0.02) this.net.corrections++;
        if (d < SNAP_DIST) { e.x += dx; e.z += dz; e.yaw = wrapAngle(e.yaw + wrapAngle(before.yaw - g.me.yaw)); e.stride += clamp(before.stride - g.me.stride, -1, 1); } else e.x = e.z = e.yaw = e.stride = 0;
        if (s.tick === g.tick) { g.prev.x = g.me.x - g.me.vx * TICK; g.prev.z = g.me.z - g.me.vz * TICK; }
      }
    }
    if (!g.tick) return;
    let fresh = 0;
    while (g.tick < want) {
      const t = ++g.tick, p = packInput({ ...input, ...this.edge }), h = g.hist[t % HISTORY]; this.edge = {}; h.tick = t; h.p = p; g.lastInput = p; fresh++;
      if (canPredict) { this.tickMe(t, g.newest); this.ownEvents(); }
    }
    if (fresh && this.ws?.readyState === 1 && this.ws.bufferedAmount < 16384) {
      const list = []; for (let t = g.tick; t > g.newest.tick - 3 && list.length < Math.min(MAX_INPUTS, 16 + fresh); t--) { const h = g.hist[t % HISTORY]; if (h.tick !== t) break; list.push(h.p); }
      if (list.length) this.ws.send(encodeInputs(g.tick, list));
    }
  }
  tickMe(t, snap) { // one tick of the shared sim for us; the others are carried along so that we can bump into them
    const g = this.race, sim = g.sim, me = g.me, h = g.hist[t % HISTORY]; Object.assign(g.prev, me);
    if (sim.phase === 'countdown' && t >= g.goTick) sim.go();
    const inp = unpackInput(h.tick === t ? h.p : { ...g.lastInput, flags: g.lastInput.flags & 1 });
    sim.stepRacer(me, inp, TICK, sim.params?.[g.slot]);
    if (!sim.bodies) return;
    const dt = t * TICK - snap.t;
    snap.racers.forEach((r, i) => { if (i === g.slot) return; const o = sim.racers[i]; Object.assign(o, r); o.invuln = 0; if (isAttack(o.anim)) o.anim = 'run'; this.carry(o, dt); });
    sim.bodies(TICK); if (sim.phase === 'race' && isAttack(me.anim)) resolveAttacks(sim.racers, sim.params, []);
  }
  ownEvents() {
    const g = this.race, id = g.me.id, now = this.now();
    for (const e of g.sim.drainEvents()) {
      if (e.type === 'go') { if (!g.goSent) { g.goSent = true; this.out.push(e); } }
      else if (e.id === id && ['swing', 'jump', 'land'].includes(e.type)) this.out.push(e);
      else if (e.type === 'bump' && (e.a === id || e.b === id)) { const other = e.a === id ? e.b : e.a; if (now - (g.mine.get(other) ?? -1e9) > 400) this.out.push(e); g.mine.set(other, now); }
    }
  }
  // Track-relative speed and acceleration of a snapshot racer (`p` = the same bird one snapshot earlier).
  motion(r, p, dt) {
    const c = this.track.sample(r.s, A0), sn = Math.sin(c.yaw), cs = Math.cos(c.yaw); r.lateral = (r.x - c.x) * cs - (r.z - c.z) * sn;
    r.along = r.vx * sn + r.vz * cs; r.side = r.vx * cs - r.vz * sn; r.aAlong = r.aSide = 0; if (!p || dt <= 0 || dt > 0.3) return;
    const a = (r.along - p.along) / dt, b = (r.side - p.side) / dt; if (Math.abs(a) < 14) r.aAlong = clamp(a, -13, 8); if (Math.abs(b) < 16) r.aSide = b; // more than that is a hit, and does not go on
    if (r.anim === 'fall' && r.along > 0.5) r.aAlong = -13; if (r.anim === 'getup') r.aAlong = 0;
  }
  // Move such a racer `dt` seconds on, along the bend of the track.
  carry(r, dt) {
    if (dt <= 0) return r; const T = this.track, a = T.sample(r.s, A0), stop = r.aAlong < 0 && r.along > 0 ? Math.min(dt, r.along / -r.aAlong) : dt, t2 = Math.min(dt, 0.35);
    const ds = (r.along * stop + 0.5 * r.aAlong * stop * Math.min(stop, 0.4)) / Math.max(0.4, 1 - r.lateral * a.curvature), lat = r.lateral + r.side * t2 + 0.4 * r.aSide * t2 * t2, b = T.sample(r.s + ds, B0);
    r.x += b.x + Math.cos(b.yaw) * lat - (a.x + Math.cos(a.yaw) * r.lateral); r.z += b.z - Math.sin(b.yaw) * lat - (a.z - Math.sin(a.yaw) * r.lateral);
    if (Math.abs(r.along) > 1) r.yaw = wrapAngle(r.yaw + wrapAngle(b.yaw - a.yaw));
    const al = r.along + r.aAlong * Math.min(stop, 0.4), si = r.side + r.aSide * t2 * 0.8; r.vx = Math.sin(b.yaw) * al + Math.cos(b.yaw) * si; r.vz = Math.cos(b.yaw) * al - Math.sin(b.yaw) * si;
    r.s = T.mod(r.s + ds); r.progress += ds; r.lateral = lat; if (r.speed > 0.05) r.stride += (Math.max(0, al) / strideLength(al)) * dt * (r.grounded ? 1 : 0.35); return r;
  }

  // ---- what the game sees
  show(dt) {
    const g = this.race, N = g.snaps, n = g.newest; let k = N.length - 1; while (k > 0 && N[k].t > g.R) k--;
    const a = N[k], b = N[k + 1] || a, base = clamp(g.R, a.t, b.t), u = b === a ? 0 : (base - a.t) / (b.t - a.t), ahead = clamp(this.viewTime() - n.t, 0, MAX_AHEAD), melt = Math.exp(-dt / BLEND);
    const news = g.shown !== n, age = clamp(this.now() / 1000 + g.A - n.t, 0, 0.5), al = clamp(g.P / TICK - g.tick, 0, 1); g.shown = n;
    for (let i = 0; i < this.racers.length; i++) {
      const o = this.racers[i], e = g.err[i], c = n.racers[i], ox = o.x, oz = o.z, oyaw = o.yaw, ostride = o.stride, first = !o.seen, mine = i === g.slot && g.predicting && g.tick > 0;
      if (mine) {
        const m = g.me, p = g.prev; Object.assign(o, m);
        for (const f of OWN_LERP) if (typeof m[f] === 'number' && !(f === 'animT' && m.anim !== p.anim)) o[f] = p[f] + (m[f] - p[f]) * al;
        o.x = lerp(p.x, m.x, al); o.z = lerp(p.z, m.z, al); o.yaw = wrapAngle(p.yaw + wrapAngle(m.yaw - p.yaw) * al); o.stride = lerp(p.stride, m.stride, al); o.place = c.place; this.holdAnim(o, dt);
      } else {
        const p = a.racers[i], q = b.racers[i]; Object.assign(o, c); this.carry(o, ahead); // where it is: newest snapshot, carried on
        for (const f of ['speed', 'vy', 'lean', 'steer', 'stamina', 'health', 'air']) o[f] = lerp(p[f], q[f], u); // how it holds itself: interpolated
        o.grounded = u < 1 ? p.grounded : q.grounded; const jump = c.anim === 'jump' || p.anim === 'jump'; if (jump) o.anim = p.anim; o.animT = jump ? p.animT + base - a.t : c.animT + age; // an attack shows at once, a jump goes with its height
      }
      o.isBot = c.isBot;
      if (first) o.seen = true; else if (mine ? g.joltMe : news || (i === g.slot && g.joltMe)) this.absorb(e, o, ox, oz, oyaw, ostride, dt);
      e.x *= melt; e.z *= melt; e.yaw *= melt; e.stride *= melt;
      o.x += e.x; o.z += e.z; o.yaw = wrapAngle(o.yaw + e.yaw); o.stride += e.stride; if (!first && o.stride < ostride && ostride - o.stride < 1.5) o.stride = ostride; // feet never run backwards
      o.y = this.heights.heightAt(o.x, o.z) + (o.air || 0);
    }
    g.joltMe = false;
  }
  // A new snapshot (or a change of driver) moved the target off the path the bird was on: stay on the path, melt the difference.
  absorb(e, o, ox, oz, oyaw, ostride, dt) {
    const dx = ox + o.vx * dt - o.x, dz = oz + o.vz * dt - o.z; if (Math.hypot(dx, dz) > SNAP_DIST) { e.x = e.z = e.yaw = e.stride = 0; return; }
    e.x = dx; e.z = dz; e.yaw = wrapAngle(oyaw - o.yaw); e.stride = clamp(ostride + (Math.max(0, o.speed) / strideLength(o.speed)) * dt - o.stride, -1, 1);
  }
  // If the server used our tap a few ticks later than we did, the replay loses the animation for a moment. Keep showing it.
  holdAnim(o, dt) {
    const g = this.race, h = g.hold, act = o.anim === 'jump' || isAttack(o.anim);
    if (h && o.anim === h.anim) { if (o.animT < h.t && h.t - o.animT < 0.3) o.animT = h.t + dt * 0.5; h.t = o.animT; h.gap = 0; return; }
    if (h && o.anim === 'run' && h.t < 0.3 && h.gap < 0.2) { h.gap += dt; h.t += dt; o.anim = h.anim; o.animT = h.t; return; }
    g.hold = act ? { anim: o.anim, t: o.animT, gap: 0 } : null;
  }

  // ---- events
  onEvents(d) {
    const g = this.race; if (!g || d.n <= this.lastEvent) return; this.lastEvent = d.n; const me = g.me?.id, now = this.now();
    for (const e of d.e) {
      if (e.type === 'raceover') this.results = e.results;
      if (e.type === 'go') { if (g.goSent) continue; g.goSent = true; }
      if (g.predicting && e.id === me && ['swing', 'jump', 'land'].includes(e.type)) continue; // shown already
      if (e.type === 'bump' && (e.a === me || e.b === me)) { const other = e.a === me ? e.b : e.a; if (now - (g.mine.get(other) ?? -1e9) < 700) continue; }
      const wait = (e.type === 'jump' || e.type === 'land') && e.id !== me; g.late.push({ e, t: wait ? d.tick * TICK : -1 });
    }
  }
  release() {
    const g = this.race; if (!g.late.length) return;
    g.late = g.late.filter(({ e, t }) => {
      if (t > g.R) return true; const { rel, ...o } = e, r = rel && this.racers.find((x) => x.id === rel);
      if (r) { o.x += r.x; o.y += r.y; o.z += r.z; } this.out.push(o); return false;
    });
  }
}

const A0 = {}, B0 = {};
const idle = () => ({ speed: 0, vx: 0, vy: 0, vz: 0, grounded: true, steer: 0, lean: 0, stamina: 1, health: 1, stride: 0, sprinting: false, anim: 'run', animT: 0, lap: 0, progress: 0, finished: false, finishTime: 0, air: 0 });
