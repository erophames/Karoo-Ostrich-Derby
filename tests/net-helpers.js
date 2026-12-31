// Helpers for tests/net*.test.js. Every test file starts its own server on a free port, inside its own process.
import { createGameServer } from '../server/index.js';
import { Rooms } from '../server/rooms.js';
import { connect } from '../src/net/NetSession.js';
import { createTrack } from '../shared/track.js';
import { createHeights } from '../shared/heights.js';
import { wrapAngle, clamp, mulberry32 } from '../shared/rng.js';
import { NO_INPUT } from '../shared/sim.js';
import { PROTOCOL_VERSION, packInput, encodeInputs, decodeSnapshot, decodeInputs } from '../server/protocol.js';
export const track = createTrack(), heights = createHeights(track);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(f, ms = 4000, what = String(f)) { const t = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t > ms) throw new Error('Timeout: ' + what); await sleep(5); } }
export async function serve(t, opts = {}) { const s = await createGameServer({ port: 0, host: '127.0.0.1', log: () => {}, ...opts }); s.url = `ws://127.0.0.1:${s.port}/ws`; t?.after(() => s.close()); return s; }

// A raw client that speaks the protocol.
export async function raw(url, join, headers) {
  const ws = new WebSocket(url, headers ? { headers } : undefined), c = { ws, msgs: [], snaps: [], bytes: 0, closed: null }; ws.binaryType = 'arraybuffer';
  c.send = (o) => ws.readyState === 1 && ws.send(typeof o === 'string' || o instanceof ArrayBuffer || ArrayBuffer.isView(o) ? o : JSON.stringify(o));
  c.last = (type) => c.msgs.findLast((m) => m.t === type); c.wait = (type, f = () => true, ms) => until(() => c.msgs.findLast((m) => m.t === type && f(m)), ms, `message ${type}`);
  ws.onmessage = (m) => { if (typeof m.data === 'string') { const d = JSON.parse(m.data); c.msgs.push(d); if (d.t === 'joined') { c.you = d.you; c.token = d.token; c.room = d.room; } if (d.t === 'start') c.race = d; } else { c.bytes += m.data.byteLength; c.snap = decodeSnapshot(m.data, c.race?.schema); c.snaps.push(m.data.byteLength); c.onsnap?.(c.snap); } };
  ws.onclose = (e) => { c.closed = e; }; ws.onerror = () => {};
  await until(() => ws.readyState === 1 || c.closed, 4000, 'open'); if (join) { c.send({ t: 'join', v: PROTOCOL_VERSION, ...join }); await until(() => c.last('joined') || c.last('err') || c.closed, 4000, 'join answer'); }
  return c;
}
// Steers along the track. r needs x, z, yaw, s or progress, speed.
export function pilot(r, lane = 0, t = 0) {
  const s = r.s ?? track.mod(r.progress), look = track.sample(s + 6 + r.speed * 0.55), lat = clamp(lane, -look.width / 2 + 2, look.width / 2 - 2);
  const tx = look.x + Math.cos(look.yaw) * lat, tz = look.z - Math.sin(look.yaw) * lat, err = wrapAngle(Math.atan2(tx - r.x, tz - r.z) - r.yaw);
  return { ...NO_INPUT, steer: clamp(err * 2.4, -1, 1), throttle: 1, sprint: t % 14 < 6 };
}
export function autopilot(c, lane) { // raw client that drives itself, sends the next ticks ahead of time
  c.onsnap = (s) => { if (!s?.own) return; const p = packInput(pilot(s.own, lane, s.raceTime)); c.send(encodeInputs(s.tick + 12, Array(12).fill(p))); };
}
// ---- Virtual time: the real Room and the real NetSession on a simulated line. Same numbers on every machine, much faster than real time.
export function createClock() {
  let t = 1000, id = 0; const q = new Map();
  const clock = { now: () => t, setTimeout: (f, ms = 0) => { q.set(++id, { at: t + Math.max(0, ms), f }); return id; }, clearTimeout: (i) => q.delete(i), setInterval: (f, ms) => { const me = ++id, go = () => { q.set(me, { at: t + ms, f: () => { go(); f(); } }); }; go(); return me; }, clearInterval: (i) => q.delete(i),
    async run(ms) { const end = t + ms; for (;;) { let k = -1, at = Infinity; for (const [i, e] of q) if (e.at < at || (e.at === at && i < k)) { at = e.at; k = i; } if (at > end) break; const e = q.get(k); q.delete(k); t = Math.max(t, at); e.f(); await null; await null; await null; } t = end; },
    async until(f, ms = 30000) { const end = t + ms; while (!f()) { if (t > end) throw new Error('Timeout (virtual): ' + f); await this.run(5); } } };
  return clock;
}
// A line with delay, jitter and loss. mode 'tcp': a lost packet arrives late and holds up everything behind it (what a browser really sees).
// mode 'drop': lost binary packets never arrive and jitter can reorder them.
export function createWorld({ ping = 0, jitter = 0, loss = 0, mode = 'tcp', seed = 7 } = {}) {
  const clock = createClock(), rnd = mulberry32(seed), rooms = new Rooms({ worldFor: () => ({ track, heights }), now: clock.now, log: (...a) => { throw new Error(a.join(' ')); } }), stat = { sent: 0, lost: 0 };
  clock.setInterval(() => rooms.pump(), 4);
  class Line {
    constructor() { this.readyState = 0; this.at = [0, 0]; this.bufferedAmount = 0; clock.setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, ping); }
    post(dir, text, f) {
      stat.sent++; const now = clock.now(), lost = rnd() < loss; let at = now + ping / 2 + (rnd() * 2 - 1) * jitter; if (lost) stat.lost++;
      if (mode === 'drop' && !text) { if (lost) return; } else { if (lost) at += ping + 50; at = this.at[dir] = Math.max(at, this.at[dir] + 0.001); } // TCP sees the hole after about 3 more packets, then sends again
      clock.setTimeout(f, at - now);
    }
    send(d) { this.post(0, typeof d === 'string', () => this.serverGets(d)); }
    serverGets(d) {
      if (this.lost) return; const down = (m) => this.post(1, typeof m === 'string', () => { if (!this.dead) this.onmessage?.({ data: typeof m === 'string' ? m : m.buffer }); });
      if (typeof d !== 'string') { if (this.me) this.room.input(this.me, decodeInputs(d)); return; } const m = JSON.parse(d); this.conn ??= { full: false, send: down, replaced() {} };
      if (m.t === 'ping') { if (this.me) this.me.rtt = m.rtt; return down(JSON.stringify({ t: 'pong', c: m.c })); }
      if (m.t === 'join') { this.room = m.mode === 'join' ? rooms.map.get(m.room) : rooms.create({ isPublic: false, laps: m.laps }); this.me = this.room.add(this.conn, m); }
      else if (m.t === 'resume') { this.room = rooms.map.get(m.room); this.me = this.room?.members.find((x) => x.token === m.token); if (this.me) this.room.resume(this.me, this.conn, m.last); else down(JSON.stringify({ t: 'err', code: 'gone', msg: 'gone' })); }
      else if (m.t === 'leave') { this.room.remove(this.me); this.me = null; } else this.room.handle(this.me, m);
    }
    close(code = 1000) { this.readyState = 3; this.dead = true; }
    cut() { this.dead = this.lost = true; this.readyState = 3; if (this.me) this.room.drop(this.me); this.onclose?.({ code: 1006 }); }
  }
  const join = (o = {}) => { const p = connect({ url: 'x', WebSocket: Line, clock, track, heights, mode: 'host', name: 'Tester', breed: 'swartberg', ...o }); let r = null, e = null; p.then((x) => { r = x; }, (x) => { e = x; }); return clock.until(() => r || e).then(() => { if (e) throw e; return r; }); };
  // like a page at ~60 fps with uneven frames
  const play = (s, step) => { let on = true, last = clock.now(); const t0 = last, frame = () => { if (!on) return; const n = clock.now(), dt = (n - last) / 1000; last = n; const i = step?.(s, dt, (n - t0) / 1000); s.update(dt, i || NO_INPUT); s.after_?.(dt); clock.setTimeout(frame, 16.7 + (rnd() - 0.5) * 3); }; frame(); return () => { on = false; }; };
  return { clock, rooms, stat, join, play };
}
export const session = (url, o = {}) => connect({ url, track, heights, mode: 'host', name: 'Tester', breed: 'swartberg', ...o });
export const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))] ?? 0; };
export const f2 = (x) => x.toFixed(2);
