// Wire format, shared by the server (Node) and src/net/NetSession.js (browser). No imports from Node here.
//
// TEXT frames are JSON objects with a `t` field.
//   client -> server: join {v,mode,room,name,breed,laps,track,token} | resume {v,room,token,last} | ready {on} | breed {id} | name {name}
//                     laps {n} | bots {on} | start | rematch | lobby | leave | ping {c,rtt}
//   server -> client: joined {you,token,room,track,resumed} | lobby {lobby} | start {...race} | ev {n,tick,e:[events]} | pong {c}
//                     err {code,msg} (request refused) | closed {msg} (seat is gone, do not reconnect)
//
// BINARY frames, little endian. First byte is the kind.
// INPUT (client -> server), 6 + 4n bytes, sent once per client tick:
//   u8 kind=1 | u32 newest tick | u8 n (1..MAX_INPUTS) | n x { i8 steer*127, u8 throttle*255, u8 brake*255, u8 flags }
//   newest first; entry k belongs to tick (newest-k). Every input is meant for one exact simulation tick.
//   Older ticks are repeated until a snapshot confirms them, so a lost packet or a short stall loses nothing.
// SNAPSHOT (server -> client), 17 + 37 per racer + own block, NET_HZ times a second:
//   u8 kind=2 | u32 tick | u8 phase | f32 raceTime | f32 countdown | u8 racers | i8 lead (ticks between your newest input and `tick`) | u8 flags
//   racer (37 bytes): i24 x/1024 | i24 z/1024 | u16 (y+100)*100 | u16 yaw | i16 speed*512 | i16 vx*512 | i16 vy*512 | i16 vz*512
//                     i8 steer | i8 lean | u8 stamina | u8 health | u24 stride*1024 | u8 bits | u8 anim | u16 animT ms
//                     i24 progress*128 | u8 lap | u8 place | u24 finishTime ms
//   own block (only for the bird of this client, needed for prediction): u8 slot (255 = none, spectator),
//             then every field of `schema` (sent in `start`): nums as f32, bools as bits, strs as u8 length + ascii.
export const PROTOCOL_VERSION = 2;
export const MSG_INPUT = 1, MSG_SNAPSHOT = 2;
export const MAX_INPUTS = 24, MAX_NAME = 16, MAX_LAPS = 5;
export const PHASES = ['idle', 'countdown', 'race', 'finish'];
export const ANIMS = ['run', 'idle', 'walk', 'kick', 'slamL', 'slamR', 'jump', 'stumble', 'fall', 'getup', 'victory'];
export const HEADER_BYTES = 17, RACER_BYTES = 37;
const B_GROUNDED = 1, B_SPRINT = 2, B_FINISHED = 4, B_BOT = 8;
const F_SPRINT = 1, F_JUMP = 2, F_KICK = 4, F_SLAML = 8, F_SLAMR = 16;
export const EDGE_FLAGS = F_JUMP | F_KICK | F_SLAML | F_SLAMR;
const TAU = Math.PI * 2;
const num = (x) => (Number.isFinite(x) ? x : 0);
const ci = (x, lo, hi) => { x = Math.round(num(x)); return x < lo ? lo : x > hi ? hi : x; };

// ---- inputs. The client predicts with the DEQUANTISED value, so both sides simulate the very same numbers.
export const packInput = (i = {}) => ({
  steer: ci(num(i.steer) * 127, -127, 127), throttle: ci(num(i.throttle) * 255, 0, 255), brake: ci(num(i.brake) * 255, 0, 255),
  flags: (i.sprint ? F_SPRINT : 0) | (i.jump ? F_JUMP : 0) | (i.kick ? F_KICK : 0) | (i.slamL ? F_SLAML : 0) | (i.slamR ? F_SLAMR : 0),
});
export const unpackInput = (p, flags = p.flags) => ({
  steer: p.steer / 127, throttle: p.throttle / 255, brake: p.brake / 255, sprint: !!(flags & F_SPRINT),
  jump: !!(flags & F_JUMP), kick: !!(flags & F_KICK), slamL: !!(flags & F_SLAML), slamR: !!(flags & F_SLAMR),
});
export function encodeInputs(tick, list) { // list: packed inputs, newest first
  const n = Math.min(list.length, MAX_INPUTS), v = new DataView(new ArrayBuffer(6 + 4 * n));
  v.setUint8(0, MSG_INPUT); v.setUint32(1, tick, true); v.setUint8(5, n);
  for (let k = 0; k < n; k++) { const p = list[k], o = 6 + 4 * k; v.setInt8(o, p.steer); v.setUint8(o + 1, p.throttle); v.setUint8(o + 2, p.brake); v.setUint8(o + 3, p.flags); }
  return v.buffer;
}
// Returns null for anything that is not exactly well formed.
export function decodeInputs(buf) {
  const v = view(buf); if (v.byteLength < 10 || v.getUint8(0) !== MSG_INPUT) return null;
  const n = v.getUint8(5); if (n < 1 || n > MAX_INPUTS || v.byteLength !== 6 + 4 * n) return null;
  const list = [];
  for (let k = 0; k < n; k++) { const o = 6 + 4 * k; list.push({ steer: Math.max(-127, v.getInt8(o)), throttle: v.getUint8(o + 1), brake: v.getUint8(o + 2), flags: v.getUint8(o + 3) & 31 }); }
  return { tick: v.getUint32(1, true), list };
}

// ---- own bird: a full copy of the simulation state, described by a schema so that new fields in shared/sim.js just work
const STATIC = new Set(['id', 'name', 'breed', 'number', 'isBot']);
export function makeSchema(state) {
  const s = { nums: [], bools: [], strs: [], json: [] };
  for (const [k, v] of Object.entries(state)) {
    if (STATIC.has(k) || typeof v === 'function') continue;
    if (typeof v === 'number') s.nums.push(k); else if (typeof v === 'boolean') s.bools.push(k); else if (typeof v === 'string') s.strs.push(k); else if (v !== undefined) s.json.push(k);
  }
  return s;
}
function ownSize(st, schema) {
  let n = 1 + schema.nums.length * 4 + Math.ceil(schema.bools.length / 8);
  const strs = schema.strs.map((k) => String(st[k] ?? '')).concat(schema.json.map((k) => JSON.stringify(st[k] ?? null)));
  for (const s of strs) n += 1 + Math.min(255, s.length);
  return [n, strs];
}
function writeOwn(v, o, slot, st, schema, strs) {
  v.setUint8(o++, slot);
  for (const k of schema.nums) { v.setFloat32(o, st[k] ?? NaN, true); o += 4; }
  for (let i = 0; i < schema.bools.length; i += 8) { let b = 0; for (let j = 0; j < 8 && i + j < schema.bools.length; j++) if (st[schema.bools[i + j]]) b |= 1 << j; v.setUint8(o++, b); }
  for (const s of strs) { const l = Math.min(255, s.length); v.setUint8(o++, l); for (let i = 0; i < l; i++) v.setUint8(o++, s.charCodeAt(i) & 255); }
  return o;
}
function readOwn(v, o, schema) {
  const st = {};
  for (const k of schema.nums) { st[k] = v.getFloat32(o, true); o += 4; }
  for (let i = 0; i < schema.bools.length; i += 8) { const b = v.getUint8(o++); for (let j = 0; j < 8 && i + j < schema.bools.length; j++) st[schema.bools[i + j]] = !!(b & (1 << j)); }
  const str = () => { const l = v.getUint8(o++); let s = ''; for (let i = 0; i < l; i++) s += String.fromCharCode(v.getUint8(o++)); return s; };
  for (const k of schema.strs) st[k] = str();
  for (const k of schema.json) { try { st[k] = JSON.parse(str()); } catch { st[k] = null; } }
  return st;
}

// ---- snapshots
const set24 = (v, o, x) => { v.setUint16(o, x & 0xffff, true); v.setUint8(o + 2, (x >> 16) & 255); };
const get24u = (v, o) => v.getUint16(o, true) | (v.getUint8(o + 2) << 16);
const get24 = (v, o) => (get24u(v, o) << 8) >> 8;
const view = (b) => (b instanceof ArrayBuffer ? new DataView(b) : new DataView(b.buffer, b.byteOffset, b.byteLength));

// The part that is the same for every client in the room. Make it once per snapshot, then finish it per client.
export function encodeShared(sim) {
  const R = sim.racers, v = new DataView(new ArrayBuffer(HEADER_BYTES + R.length * RACER_BYTES));
  v.setUint8(0, MSG_SNAPSHOT); v.setUint32(1, sim.tick, true); v.setUint8(5, Math.max(0, PHASES.indexOf(sim.phase)));
  v.setFloat32(6, num(sim.raceTime), true); v.setFloat32(10, num(sim.countdown), true); v.setUint8(14, R.length);
  let o = HEADER_BYTES;
  for (const r of R) {
    set24(v, o, ci(r.x * 1024, -8388608, 8388607)); set24(v, o + 3, ci(r.z * 1024, -8388608, 8388607)); v.setUint16(o + 6, ci((num(r.y) + 100) * 100, 0, 65535), true);
    v.setUint16(o + 8, Math.round((((num(r.yaw) % TAU) + TAU) % TAU) / TAU * 65536) & 65535, true);
    v.setInt16(o + 10, ci(r.speed * 512, -32768, 32767), true); v.setInt16(o + 12, ci(r.vx * 512, -32768, 32767), true); v.setInt16(o + 14, ci(r.vy * 512, -32768, 32767), true); v.setInt16(o + 16, ci(r.vz * 512, -32768, 32767), true);
    v.setInt8(o + 18, ci(r.steer * 127, -127, 127)); v.setInt8(o + 19, ci(r.lean * 127, -127, 127)); v.setUint8(o + 20, ci(r.stamina * 255, 0, 255)); v.setUint8(o + 21, ci(r.health * 255, 0, 255));
    set24(v, o + 22, ci(r.stride * 1024, 0, 16777215));
    v.setUint8(o + 25, (r.grounded ? B_GROUNDED : 0) | (r.sprinting ? B_SPRINT : 0) | (r.finished ? B_FINISHED : 0) | (r.isBot ? B_BOT : 0));
    v.setUint8(o + 26, Math.max(0, ANIMS.indexOf(r.anim))); v.setUint16(o + 27, ci(r.animT * 1000, 0, 65535), true);
    set24(v, o + 29, ci(r.progress * 128, -8388608, 8388607)); v.setUint8(o + 32, ci(r.lap, 0, 255)); v.setUint8(o + 33, ci(r.place, 0, 255)); set24(v, o + 34, ci(r.finishTime * 1000, 0, 16777215));
    o += RACER_BYTES;
  }
  return v.buffer;
}
export function finishSnapshot(shared, lead, slot, state, schema) {
  const [n, strs] = slot < 0 ? [1, null] : ownSize(state, schema), out = new Uint8Array(shared.byteLength + n), v = new DataView(out.buffer);
  out.set(new Uint8Array(shared)); v.setInt8(15, ci(lead, -128, 127));
  if (slot < 0) v.setUint8(shared.byteLength, 255); else writeOwn(v, shared.byteLength, slot, state, schema, strs);
  return out;
}
export function decodeSnapshot(buf, schema) {
  const v = view(buf); if (v.byteLength < HEADER_BYTES || v.getUint8(0) !== MSG_SNAPSHOT) return null;
  const n = v.getUint8(14), s = { tick: v.getUint32(1, true), phase: PHASES[v.getUint8(5)], raceTime: v.getFloat32(6, true), countdown: v.getFloat32(10, true), lead: v.getInt8(15), racers: [], own: null, ownSlot: -1 };
  let o = HEADER_BYTES;
  for (let i = 0; i < n; i++, o += RACER_BYTES) {
    const b = v.getUint8(o + 25); let yaw = (v.getUint16(o + 8, true) / 65536) * TAU; if (yaw > Math.PI) yaw -= TAU;
    s.racers.push({ x: get24(v, o) / 1024, z: get24(v, o + 3) / 1024, y: v.getUint16(o + 6, true) / 100 - 100, yaw,
      speed: v.getInt16(o + 10, true) / 512, vx: v.getInt16(o + 12, true) / 512, vy: v.getInt16(o + 14, true) / 512, vz: v.getInt16(o + 16, true) / 512,
      steer: v.getInt8(o + 18) / 127, lean: v.getInt8(o + 19) / 127, stamina: v.getUint8(o + 20) / 255, health: v.getUint8(o + 21) / 255, stride: get24u(v, o + 22) / 1024,
      grounded: !!(b & B_GROUNDED), sprinting: !!(b & B_SPRINT), finished: !!(b & B_FINISHED), isBot: !!(b & B_BOT),
      anim: ANIMS[v.getUint8(o + 26)] || 'run', animT: v.getUint16(o + 27, true) / 1000, progress: get24(v, o + 29) / 128, lap: v.getUint8(o + 32), place: v.getUint8(o + 33), finishTime: get24u(v, o + 34) / 1000 });
  }
  const slot = v.getUint8(o++); if (slot !== 255 && schema) { s.ownSlot = slot; s.own = readOwn(v, o, schema); }
  return s;
}

// Letters only, no vowels (no rude words) and nothing that looks or sounds like something else (I/1, O/0, L).
export const ROOM_LETTERS = 'BCDFGHJKMNPQRSTVWXZ';
export const cleanRoom = (s) => (typeof s === 'string' ? s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) : '');
export function cleanName(s, fallback = 'Rider') {
  if (typeof s !== 'string') return fallback;
  const t = [...s.slice(0, 200).normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}<>&"'`\\]/gu, '').replace(/\p{M}{3,}/gu, '').replace(/\s+/gu, ' ').trim()].slice(0, MAX_NAME).join('').trim();
  return t || fallback;
}
