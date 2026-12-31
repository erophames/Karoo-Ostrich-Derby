// Rooms: lobby state, the authoritative race, bots, reconnects. Knows nothing about HTTP or sockets:
// a member has a `conn` with send(stringOrBytes) and a `full` flag (true = the line is choked, skip snapshots).
import { randomInt, randomBytes } from 'node:crypto';
import { RaceSim, NO_INPUT } from '../shared/sim.js';
import { TICK, NET_HZ, MAX_RACERS, DEFAULT_LAPS } from '../shared/config.js';
import { ROSTER } from '../shared/roster.js';
import { ROOM_LETTERS, MAX_LAPS, PHASES, EDGE_FLAGS, unpackInput, encodeShared, finishSnapshot, makeSchema, cleanName } from './protocol.js';

const BOT_NAMES = ['Oom Piet', 'Tannie Sarie', 'Koos Vleis', 'Bakkies', 'Lientjie', 'Dirkie', 'Ouma Hettie', 'Fanus', 'Swaer', 'Blikkies'];
const SNAP_EVERY = Math.max(1, Math.round(1 / TICK / NET_HZ)), RING = 128;
export const GRACE = 20;             // seconds a dropped player keeps the seat
const AFK_TICKS = 90;                // no input for this long: a bot steers until input comes back
const RESULT_TIME = 45;              // seconds, then everyone goes back to the lobby
const AUTO_PUBLIC = 20, AUTO_READY = 3; // seconds until an automatic start
const isBreed = (b) => typeof b === 'string' && ROSTER.some((r) => r.id === b);

export class Room {
  constructor(code, { isPublic, laps, track, world, now, log = console.error }) {
    Object.assign(this, { code, isPublic, track: track || world.track.id, world, now, log, members: [], nextId: 1, state: 'lobby', host: null, botsFill: true, sim: null, countAt: 0, lastCount: null, dirty: true, evN: 0, evLog: [], resultsAt: 0, debt: 0, cpu: 0, simTicks: 0 });
    this.laps = this.validLaps(laps);
  }
  validLaps(n) { return Number.isInteger(n) ? Math.min(MAX_LAPS, Math.max(1, n)) : DEFAULT_LAPS; }
  get connected() { return this.members.filter((m) => m.conn); }
  get full() { return this.members.length >= MAX_RACERS; }

  // ---- members
  add(conn, { name, breed }) {
    let n = cleanName(name, `Rider ${this.nextId}`), base = n, k = 2; while (this.members.some((m) => m.name === n)) n = `${base.slice(0, 13)} ${k++}`;
    const m = { id: 'p' + this.nextId++, token: randomBytes(18).toString('base64url'), name: n, breed: isBreed(breed) ? breed : ROSTER[randomInt(ROSTER.length)].id, ready: false, vote: false, conn, rtt: null, dropAt: 0, slot: -1 };
    this.resetInput(m); this.members.push(m); this.host ??= m.id; this.resetCountdown(); this.dirty = true;
    this.greet(m, false); return m;
  }
  greet(m, resumed, lastEvent = 0) {
    this.send(m, { t: 'joined', you: m.id, token: m.token, room: this.code, track: this.track, resumed });
    this.send(m, { t: 'lobby', lobby: this.lobbyFor(m) });
    if (!this.sim) return;
    this.send(m, this.startMessage(m, resumed));
    if (resumed) for (const e of this.evLog) if (e.n > lastEvent) this.send(m, e);
  }
  resume(m, conn, lastEvent) {
    const old = m.conn; m.conn = conn; m.dropAt = 0; this.resetInput(m); if (old && old !== conn) old.replaced();
    if (this.sim && m.slot >= 0) this.setBot(m, false);
    this.host ??= m.id; this.dirty = true; this.greet(m, true, Number.isInteger(lastEvent) ? lastEvent : 0);
  }
  drop(m) { // the line broke: a bot rides on, the seat stays free for GRACE seconds
    m.conn = null; m.dropAt = this.now(); m.rtt = null; m.ready = false; this.setBot(m, true); this.migrate(m); this.dirty = true;
    if (this.state === 'results') this.checkVotes();
  }
  remove(m) {
    this.setBot(m, true); const i = this.members.indexOf(m); if (i >= 0) this.members.splice(i, 1); m.conn = null; m.slot = -1; this.migrate(m); this.dirty = true;
    if (this.state === 'results') this.checkVotes();
  }
  migrate(m) { if (this.host === m.id) this.host = this.connected[0]?.id ?? this.members.find((x) => x !== m)?.id ?? null; }
  resetInput(m) { m.ring = Array.from({ length: RING }, () => ({ tick: -1, p: null })); m.last = null; m.newest = 0; m.lastAt = this.sim?.tick ?? 0; m.edges = 0; m.auto = false; m.late = 0; }

  // ---- messages. Everything here comes from the network: check types, ignore nonsense.
  handle(m, d) {
    const host = m.id === this.host;
    switch (d.t) {
      case 'ready': m.ready = d.on === true; break;
      case 'breed': if (isBreed(d.id)) m.breed = d.id; break;
      case 'name': { const n = cleanName(d.name, m.name); if (!this.members.some((x) => x !== m && x.name === n)) m.name = n; break; }
      case 'laps': if (host && this.state === 'lobby') this.laps = this.validLaps(d.n); break;
      case 'bots': if (host) this.botsFill = d.on === true; break;
      case 'start': if (!host) return this.send(m, { t: 'err', code: 'host', msg: 'Only the host can start the race' }); if (this.state === 'lobby') this.start(); break;
      case 'rematch': if (this.state === 'race' && this.sim.racers[m.slot]?.finished) { m.vote = true; break; } if (this.state !== 'results') break; m.vote = true; if (host) this.start(); else this.checkVotes(); break;
      case 'lobby': if (host && this.state !== 'lobby') this.toLobby(); break;
      default: return;
    }
    this.dirty = true;
  }
  checkVotes() { const c = this.connected; if (c.length && c.every((m) => m.vote)) this.start(); }
  input(m, msg) {
    const sim = this.sim; if (!sim || m.slot < 0) return;
    for (let k = msg.list.length - 1; k >= 0; k--) { // oldest first
      const tick = msg.tick - k, p = msg.list[k]; if (tick <= sim.tick - 60 || tick > sim.tick + 60) continue;
      const e = m.ring[tick % RING]; if (e.tick === tick) continue; // seen before
      e.tick = tick; e.p = p; if (tick > m.newest) m.newest = tick;
      if (tick <= sim.tick) { m.late++; m.edges |= p.flags & EDGE_FLAGS; m.last = p; } // too late for its tick, but a tap is never lost
      m.lastAt = sim.tick; if (m.auto) { m.auto = false; this.setBot(m, false); }
    }
  }
  inputFor(m) {
    const sim = this.sim, t = sim.tick + 1, e = m.ring[t % RING]; let p = m.last, flags = p ? p.flags & ~EDGE_FLAGS : 0;
    if (e.tick === t) { p = m.last = e.p; flags = p.flags; }
    if (m.edges) { flags |= m.edges; m.edges = 0; }
    const quiet = sim.tick - m.lastAt; if (quiet > AFK_TICKS && !m.auto && sim.phase === 'race' && m.conn) { m.auto = true; this.setBot(m, true); }
    if (!p) return NO_INPUT;
    const i = unpackInput(p, flags); if (quiet > 15) i.steer = 0; return i;
  }
  setBot(m, on) { if (!this.sim || m.slot < 0) return; const r = this.sim.racers[m.slot]; if (this.sim.setBot) this.sim.setBot(r.id, on); else r.isBot = on; }

  // ---- race
  start() {
    for (const m of [...this.members]) if (!m.conn) this.remove(m);
    if (!this.members.length) return;
    const list = this.members.map((m) => ({ id: m.id, name: m.name, breed: m.breed, isBot: false }));
    if (this.botsFill) for (let i = 0; list.length < MAX_RACERS; i++) list.push({ id: 'bot' + (i + 1), name: BOT_NAMES[(i + this.evN) % BOT_NAMES.length], breed: ROSTER[(i + randomInt(ROSTER.length)) % ROSTER.length].id, isBot: true });
    for (let i = list.length - 1; i > 0; i--) { const j = randomInt(i + 1); [list[i], list[j]] = [list[j], list[i]]; } // fair grid
    this.sim = new RaceSim({ ...this.world, racers: list, laps: this.laps, seed: randomInt(1, 2 ** 31 - 1) });
    this.schema = makeSchema(this.sim.racers[0]); this.state = 'race'; this.results = null; this.evLog = []; this.countAt = 0; this.debt = 0; this.maxTicks = this.sim.tick + (this.laps * 300 + 120) / TICK;
    for (const m of this.members) { m.slot = this.sim.racers.findIndex((r) => r.id === m.id); m.vote = false; m.ready = false; this.resetInput(m); }
    this.dirty = true; this.flushLobby(); for (const m of this.members) this.send(m, this.startMessage(m, false));
  }
  startMessage(m, resumed) {
    const s = this.sim; return { t: 'start', resumed, tick: s.tick, tickDt: TICK, phase: s.phase, countdown: s.countdown, raceTime: s.raceTime, laps: s.laps, seed: s.seed, slot: m.slot, schema: this.schema, n: resumed ? 0 : this.evN,
      racers: s.racers.map((r) => ({ id: r.id, name: r.name, breed: r.breed, number: r.number, isBot: r.isBot })), results: this.results || null };
  }
  toLobby() { this.sim = null; this.results = null; this.state = 'lobby'; for (const m of this.members) { m.slot = -1; m.vote = false; m.ready = false; } this.resetCountdown(); this.dirty = true; }
  step() { // one simulation tick
    const sim = this.sim, inputs = new Map();
    for (const m of this.members) if (m.slot >= 0) inputs.set(m.id, this.inputFor(m));
    sim.step(TICK, inputs); this.simTicks++;
    const ev = sim.drainEvents(); if (ev.length) this.sendEvents(ev);
    if (sim.tick % SNAP_EVERY === 0) this.snapshot();
    if (this.state === 'race' && sim.tick > this.maxTicks) { this.log(`[room ${this.code}] race took too long`); this.toLobby(); }
  }
  sendEvents(list) {
    const e = [], byId = new Map(this.sim.racers.map((r) => [r.id, r])); let over = false;
    for (const x of list) {
      if (x.type === 'raceover') { this.results = x.results; this.state = 'results'; this.resultsAt = this.now(); this.dirty = true; over = true; }
      const o = { ...x }, r = byId.get(x.victim ?? x.id ?? x.a);
      if (r && Number.isFinite(x.x)) { o.x = +(x.x - r.x).toFixed(2); o.y = +((x.y ?? r.y) - r.y).toFixed(2); o.z = +(x.z - r.z).toFixed(2); o.rel = r.id; } // place relative to the bird, the client puts it where it SHOWS that bird
      e.push(o);
    }
    const msg = { t: 'ev', n: ++this.evN, tick: this.sim.tick, e }, keep = e.filter((x) => ['lap', 'finish', 'raceover'].includes(x.type));
    if (keep.length) this.evLog.push({ ...msg, e: keep });
    this.broadcast(msg); if (over) this.checkVotes(); // riders who were home early may have voted already
  }
  snapshot() {
    const shared = encodeShared(this.sim);
    for (const m of this.members) if (m.conn && !m.conn.full) m.conn.send(finishSnapshot(shared, m.newest ? m.newest - this.sim.tick : -128, m.slot, m.slot < 0 ? null : this.sim.racers[m.slot], this.schema));
  }

  // ---- lobby
  resetCountdown() { this.countAt = this.isPublic && this.state === 'lobby' && this.members.length ? this.now() + AUTO_PUBLIC * 1000 : 0; this.allReady = false; }
  count() { return this.state === 'lobby' && this.countAt ? Math.max(0, Math.ceil((this.countAt - this.now()) / 1000)) : null; }
  update() { // about 10 times a second
    const now = this.now();
    for (const m of [...this.members]) if (!m.conn && now - m.dropAt > GRACE * 1000) this.remove(m);
    if (this.state === 'lobby') {
      const c = this.connected, all = c.length > 0 && c.every((m) => m.ready) && (c.length > 1 || this.isPublic);
      if (all !== this.allReady) { this.allReady = all; if (all) this.countAt = Math.min(this.countAt || Infinity, now + AUTO_READY * 1000); else if (this.isPublic) this.countAt = now + AUTO_PUBLIC * 1000; else this.countAt = 0; }
      if (this.countAt && now >= this.countAt) { if (c.length) this.start(); else this.resetCountdown(); }
    } else if (this.state === 'results' && now - this.resultsAt > RESULT_TIME * 1000) this.toLobby();
    const k = this.count(); if (k !== this.lastCount) { this.lastCount = k; this.dirty = true; }
    if (this.dirty) this.flushLobby();
  }
  flushLobby() { this.dirty = false; for (const m of this.members) if (m.conn) this.send(m, { t: 'lobby', lobby: this.lobbyFor(m) }); }
  lobbyFor(m) {
    const players = this.members.map((x) => ({ id: x.id, name: x.name, breed: x.breed, ready: x.ready, isBot: false, isHost: x.id === this.host, connected: !!x.conn, ping: x.rtt }));
    if (this.botsFill) for (let i = 0; players.length < MAX_RACERS; i++) players.push({ id: 'bot' + (i + 1), name: BOT_NAMES[i], breed: ROSTER[(i + 1) % ROSTER.length].id, ready: true, isBot: true, isHost: false, connected: true, ping: null });
    return { room: this.code, track: this.track, isPublic: this.isPublic, isHost: m.id === this.host, you: m.id, players, laps: this.laps, botsFill: this.botsFill, maxPlayers: MAX_RACERS, state: this.state, countdown: this.count(), waiting: this.state !== 'lobby' && m.slot < 0 };
  }
  send(m, o) { m.conn?.send(JSON.stringify(o)); }
  broadcast(o) { const s = JSON.stringify(o); for (const m of this.members) m.conn?.send(s); }
}

export class Rooms {
  constructor({ worldFor, maxRooms = 100, now = () => performance.now(), timeScale = 1, log = console.error }) { Object.assign(this, { worldFor, maxRooms, now, timeScale, log, map: new Map(), last: now(), slowAt: 0, lag: 0 }); }
  create(opts) {
    if (this.map.size >= this.maxRooms) return null;
    let code; do code = Array.from({ length: 4 }, () => ROOM_LETTERS[randomInt(ROOM_LETTERS.length)]).join(''); while (this.map.has(code));
    const r = new Room(code, { ...opts, world: this.worldFor(opts.track), now: this.now, log: this.log }); this.map.set(code, r); return r;
  }
  quick(track) { let best = null; for (const r of this.map.values()) if (r.isPublic && r.track === track && r.state !== 'race' && !r.full && r.connected.length && (!best || score(r) > score(best))) best = r; return best; }
  // Fixed 60 Hz steps from a wall clock: late timers are paid back, a long freeze is not (max 1/4 s).
  pump() {
    const now = this.now(), dt = ((now - this.last) / 1000) * this.timeScale; this.last = now;
    for (const r of this.map.values()) {
      const c0 = performance.now();
      try {
        if (r.sim) { r.debt = Math.min(r.debt + dt, Math.max(0.25, 0.05 * this.timeScale)); while (r.sim && r.debt >= TICK) { r.debt -= TICK; r.step(); } }
      } catch (e) { this.log(`[room ${r.code}] race stopped`, e); r.toLobby(); r.broadcast({ t: 'err', code: 'sim', msg: 'The race stopped because of a fault' }); }
      r.cpu += performance.now() - c0;
    }
    if (now - this.slowAt > 100) {
      this.slowAt = now;
      for (const r of this.map.values()) { try { r.update(); } catch (e) { this.log(`[room ${r.code}] update failed`, e); } if (!r.members.length) this.map.delete(r.code); }
    }
  }
  run() { if (this.stopped) return; this.pump(); if (this.stopIdle && !this.map.size) { this.timer = null; return; } this.timer = setTimeout(() => this.run(), this.map.size ? 4 : 25); }
  wake() { if (this.timer) return; this.last = this.now(); this.run(); } // for hosts that sleep between races (stopIdle): call it after a message
  stop() { this.stopped = true; clearTimeout(this.timer); }
}
const score = (r) => (r.state === 'lobby' ? 100 : 0) + r.connected.length;
