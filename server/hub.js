// Player lines: limits, bad clients, join and resume. Used by server/index.js (Node) and worker/index.js (Cloudflare).
// Knows nothing about HTTP or about one kind of socket. A `line` is { open, buffered, send(d), close(code, why), terminate(), ping() }.
import { createTrack } from '../shared/track.js';
import { trackDef } from '../shared/tracks.js';
import { createHeights } from '../shared/heights.js';
import { Rooms } from './rooms.js';
import { PROTOCOL_VERSION, cleanRoom, decodeInputs } from './protocol.js';

const LIMITS = { payload: 2048, msgs: 180, burst: 360, json: 25, jsonBurst: 60, conns: 1000, perIp: 40, joins: 40, idle: 15 }; // msgs/json: per second. joins: tries per minute per address
const PRIVATE = /^(localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[(::1|f[cde][0-9a-f]{2}:.*)\])$/i;

export function originAllowed(headers, extra = []) { // headers: plain object, names in lower case
  const o = headers.origin; if (!o) return true; // not a browser
  let h; try { h = new URL(o).hostname; } catch { return false; }
  const own = [headers.host, headers['x-forwarded-host']].filter(Boolean).map((x) => { try { return new URL('http://' + String(x).split(',')[0].trim()).hostname; } catch { return ''; } });
  return own.includes(h) || PRIVATE.test(h) || extra.includes(h) || extra.includes(o);
}

export function createHub({ maxRooms = 100, timeScale = 1, limits = {}, warn = console.error, deadAfter = 15000 } = {}) {
  const L = { ...LIMITS, ...limits }, worlds = new Map(), worldFor = (id) => { const k = trackDef(id).id; if (!worlds.has(k)) { const track = createTrack(k); worlds.set(k, { track, heights: createHeights(track) }); } return worlds.get(k); };
  const rooms = new Rooms({ worldFor, maxRooms, timeScale, log: warn }), perIp = new Map(), joins = new Map(), conns = new Set(), stats = { bytesOut: 0, msgsIn: 0, kicked: 0 };
  const crowded = (ip) => conns.size >= L.conns || (perIp.get(ip) || 0) >= L.perIp;

  // Returns what the owner of the socket must call: message(data, isBinary), pong(), broken() = the socket saw a rule broken, closed()
  function accept(line, ip) {
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    let room = null, me = null, tokens = L.burst, jsonTokens = L.jsonBurst, at = performance.now(), gone = false, seen = performance.now(); const born = seen;
    const conn = {
      get full() { return line.buffered > 65536; },
      send(d) { if (!line.open) return; if (line.buffered > 1 << 20) return line.terminate(); stats.bytesOut += d.length; try { line.send(d); } catch { line.terminate(); } },
      replaced() { room = me = null; this.send(JSON.stringify({ t: 'closed', msg: 'You joined from another window' })); line.close(4001, 'replaced'); },
      beat(now) { if (now - seen > deadAfter || (!me && now - born > L.idle * 1000)) return line.terminate(); if (line.open) line.ping(); },
      shutdown() { this.send(JSON.stringify({ t: 'closed', msg: 'The server was stopped' })); line.close(1012, 'restart'); }, kill() { line.terminate(); },
    };
    conns.add(conn);
    const expel = () => { if (me && me.conn === conn) room.remove(me); room = me = null; }; // broke the rules: no seat is kept
    const kick = (code, why) => { stats.kicked++; expel(); line.close(code, why); setTimeout(() => line.terminate(), 1000)?.unref?.(); };
    const refuse = (code, msg) => conn.send(JSON.stringify({ t: 'err', code, msg }));
    function enter(d) {
      if (me) return;
      if (d.v !== PROTOCOL_VERSION) return refuse('version', 'The game was updated. Please reload the page');
      const minute = Math.floor(performance.now() / 60000), j = joins.get(ip); if (!j || j.minute !== minute) joins.set(ip, { minute, n: 1 }); else if (++j.n > L.joins) return refuse('busy', 'Too many tries. Wait a minute');
      const code = cleanRoom(d.room), known = rooms.map.get(code), seat = known && typeof d.token === 'string' ? known.members.find((m) => m.token === d.token) : null;
      if (d.t === 'resume') { if (!seat) return refuse('gone', 'Your seat in the race is gone'); room = known; me = seat; return room.resume(me, conn, d.last); }
      if (seat && !seat.conn) { room = known; me = seat; return room.resume(me, conn, 0); } // page reload
      const track = trackDef(d.track).id;
      if (d.mode === 'join') { if (!known) return refuse('noroom', code.length === 4 ? `There is no room ${code}` : 'A room code has 4 letters'); if (known.full) return refuse('full', `Room ${code} is full`); room = known; }
      else if (d.mode === 'quick') room = rooms.quick(track) || rooms.create({ isPublic: true, laps: d.laps, track });
      else if (d.mode === 'host') room = rooms.create({ isPublic: false, laps: d.laps, track });
      else return refuse('mode', 'Unknown request');
      if (!room) return refuse('busy', 'The server is full. Try again later');
      me = room.add(conn, d);
    }
    return {
      pong() { seen = performance.now(); },
      broken: expel, // a close follows
      closed() { if (gone) return; gone = true; conns.delete(conn); const n = perIp.get(ip) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip); if (me && me.conn === conn) room.drop(me); room = me = null; },
      message(data, isBinary) {
        if (!line.open) return;
        try {
          const now = performance.now(), dt = (now - at) / 1000; at = seen = now; stats.msgsIn++;
          tokens = Math.min(L.burst, tokens + dt * L.msgs * timeScale); jsonTokens = Math.min(L.jsonBurst, jsonTokens + dt * L.json);
          if ((data.byteLength ?? data.length) > L.payload) return kick(1009, 'message too big');
          if (--tokens < 0) return kick(4008, 'too many messages');
          if (isBinary) { const m = decodeInputs(data); if (!m) return kick(4002, 'bad message'); if (me) room.input(me, m); return; }
          if (--jsonTokens < 0) return kick(4008, 'too many messages');
          let d; try { d = JSON.parse(data.toString()); } catch { return kick(4002, 'bad message'); }
          if (!d || typeof d !== 'object' || typeof d.t !== 'string') return kick(4002, 'bad message');
          if (d.t === 'ping') { if (me && Number.isFinite(d.rtt)) me.rtt = Math.max(0, Math.min(9999, Math.round(d.rtt))); return conn.send(JSON.stringify({ t: 'pong', c: Number.isFinite(d.c) ? d.c : 0 })); }
          if (d.t === 'join' || d.t === 'resume') return enter(d);
          if (!me) return;
          if (d.t === 'leave') { room.remove(me); room = me = null; return line.close(1000, 'bye'); }
          room.handle(me, d);
        } catch (e) { warn('[message]', e); kick(1011, 'fault'); }
      },
    };
  }
  const beat = () => { const now = performance.now(), minute = Math.floor(now / 60000); for (const c of conns) c.beat(now); for (const [k, j] of joins) if (j.minute !== minute) joins.delete(k); };
  return { limits: L, rooms, conns, stats, crowded, accept, beat };
}
