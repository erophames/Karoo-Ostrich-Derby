// Game server: static files from dist/ plus multiplayer on /ws.   PORT=8787 node server/index.js
import http from 'node:http'; import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createTrack } from '../shared/track.js';
import { trackDef } from '../shared/tracks.js';
import { createHeights } from '../shared/heights.js';
import { createStatic } from './static.js';
import { Rooms } from './rooms.js';
import { PROTOCOL_VERSION, cleanRoom, decodeInputs } from './protocol.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const LIMITS = { payload: 2048, msgs: 180, burst: 360, json: 25, jsonBurst: 60, conns: 1000, perIp: 40, joins: 40, idle: 15 }; // msgs/json: per second. joins: tries per minute per address
const PRIVATE = /^(localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[(::1|f[cde][0-9a-f]{2}:.*)\])$/i;

export function originAllowed(req, extra = []) {
  const o = req.headers.origin; if (!o) return true; // not a browser
  let h; try { h = new URL(o).hostname; } catch { return false; }
  const own = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean).map((x) => { try { return new URL('http://' + String(x).split(',')[0].trim()).hostname; } catch { return ''; } });
  return own.includes(h) || PRIVATE.test(h) || extra.includes(h) || extra.includes(o);
}

export async function createGameServer({ port = 8787, host, dist = path.join(here, '../dist'), maxRooms = 100, timeScale = 1, allowedOrigins = [], trustProxy = false, limits = {}, log = console.log, warn = console.error, heartbeat = 5000 } = {}) {
  const L = { ...LIMITS, ...limits }, worlds = new Map(), worldFor = (id) => { const k = trackDef(id).id; if (!worlds.has(k)) { const track = createTrack(k); worlds.set(k, { track, heights: createHeights(track) }); } return worlds.get(k); }, rooms = new Rooms({ worldFor, maxRooms, timeScale, log: warn });
  const serve = createStatic(dist), perIp = new Map(), joins = new Map(), conns = new Set(), stats = { bytesOut: 0, msgsIn: 0, kicked: 0 }; let closing = null;
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.map.size, players: conns.size, uptime: Math.round(process.uptime()) })); }
    serve(req, res).catch((e) => { warn('[http]', e.message); if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  server.on('clientError', (e, s) => { if (s.writable) s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else s.destroy(); });
  server.headersTimeout = 15000; server.requestTimeout = 30000;
  const wss = new WebSocketServer({ noServer: true, maxPayload: L.payload, perMessageDeflate: false, clientTracking: false });
  wss.on('error', (e) => warn('[ws]', e.message));
  const ipOf = (req) => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const no = (code, text) => { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
    try {
      if (closing) return no(503, 'Service Unavailable');
      if (req.url.split('?')[0] !== '/ws') return no(404, 'Not Found');
      if (!originAllowed(req, allowedOrigins)) return no(403, 'Forbidden');
      const ip = ipOf(req); if (conns.size >= L.conns || (perIp.get(ip) || 0) >= L.perIp) return no(429, 'Too Many Requests');
      wss.handleUpgrade(req, socket, head, (ws) => accept(ws, ip));
    } catch (e) { warn('[upgrade]', e.message); socket.destroy(); }
  });

  function accept(ws, ip) {
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    let room = null, me = null, tokens = L.burst, jsonTokens = L.jsonBurst, at = performance.now(), gone = false, seen = performance.now(); const born = seen;
    const conn = {
      get full() { return ws.bufferedAmount > 65536; },
      send(d) { if (ws.readyState !== 1) return; if (ws.bufferedAmount > 1 << 20) return ws.terminate(); stats.bytesOut += d.length; try { ws.send(d); } catch { ws.terminate(); } },
      replaced() { room = me = null; this.send(JSON.stringify({ t: 'closed', msg: 'You joined from another window' })); ws.close(4001, 'replaced'); },
      beat(now) { if (now - seen > heartbeat * 3 || (!me && now - born > L.idle * 1000)) return ws.terminate(); if (ws.readyState === 1) ws.ping(); },
      shutdown() { this.send(JSON.stringify({ t: 'closed', msg: 'The server was stopped' })); ws.close(1012, 'restart'); }, kill() { ws.terminate(); },
    };
    conns.add(conn);
    const expel = () => { if (me && me.conn === conn) room.remove(me); room = me = null; }; // broke the rules: no seat is kept
    const kick = (code, why) => { stats.kicked++; expel(); ws.close(code, why); setTimeout(() => ws.terminate(), 1000).unref(); };
    const refuse = (code, msg) => conn.send(JSON.stringify({ t: 'err', code, msg }));
    ws.on('pong', () => { seen = performance.now(); });
    ws.on('error', (e) => { if (String(e.code).startsWith('WS_ERR')) expel(); }); // a close event follows
    ws.on('close', () => { if (gone) return; gone = true; conns.delete(conn); const n = perIp.get(ip) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip); if (me && me.conn === conn) room.drop(me); room = me = null; });
    ws.on('message', (data, isBinary) => {
      if (ws.readyState !== 1) return;
      try {
        const now = performance.now(), dt = (now - at) / 1000; at = seen = now; stats.msgsIn++;
        tokens = Math.min(L.burst, tokens + dt * L.msgs * timeScale); jsonTokens = Math.min(L.jsonBurst, jsonTokens + dt * L.json);
        if (--tokens < 0) return kick(4008, 'too many messages');
        if (isBinary) { const m = decodeInputs(data); if (!m) return kick(4002, 'bad message'); if (me) room.input(me, m); return; }
        if (--jsonTokens < 0) return kick(4008, 'too many messages');
        let d; try { d = JSON.parse(data.toString()); } catch { return kick(4002, 'bad message'); }
        if (!d || typeof d !== 'object' || typeof d.t !== 'string') return kick(4002, 'bad message');
        if (d.t === 'ping') { if (me && Number.isFinite(d.rtt)) me.rtt = Math.max(0, Math.min(9999, Math.round(d.rtt))); return conn.send(JSON.stringify({ t: 'pong', c: Number.isFinite(d.c) ? d.c : 0 })); }
        if (d.t === 'join' || d.t === 'resume') return enter(d);
        if (!me) return;
        if (d.t === 'leave') { room.remove(me); room = me = null; return ws.close(1000, 'bye'); }
        room.handle(me, d);
      } catch (e) { warn('[message]', e); kick(1011, 'fault'); }
    });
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
  }

  const beat = setInterval(() => { const now = performance.now(), minute = Math.floor(now / 60000); for (const c of conns) c.beat(now); for (const [k, j] of joins) if (j.minute !== minute) joins.delete(k); }, heartbeat);
  await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, host, () => { server.off('error', bad); ok(); }); });
  server.on('error', (e) => warn('[server]', e.message)); rooms.run();
  const close = () => (closing ??= new Promise((done) => {
    clearInterval(beat); rooms.stop(); for (const c of conns) c.shutdown(); server.close(() => done()); server.closeIdleConnections();
    setTimeout(() => { for (const c of conns) c.kill(); server.closeAllConnections(); }, 800).unref();
  }));
  return { server, port: server.address().port, rooms, stats, conns, close };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = process.env, port = Number(env.PORT) || 8787;
  process.on('uncaughtException', (e) => console.error('[fault]', e)); process.on('unhandledRejection', (e) => console.error('[fault]', e));
  const s = await createGameServer({ port, host: env.HOST || undefined, ...(env.DIST ? { dist: env.DIST } : {}), maxRooms: Number(env.MAX_ROOMS) || 100, trustProxy: env.TRUST_PROXY === '1', allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean) })
    .catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: PORT=8788 npm start` : e); process.exit(1); });
  console.log(`Karoo Ostrich Derby is ready\n  This computer:  http://localhost:${s.port}`);
  for (const l of Object.values(os.networkInterfaces())) for (const a of l) if (a.family === 'IPv4' && !a.internal) console.log(`  Same Wi-Fi:     http://${a.address}:${s.port}`);
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log('Stopping'); s.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
}
