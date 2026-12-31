// Game server: static files from dist/ plus multiplayer on /ws.   PORT=8787 node server/index.js
import http from 'node:http'; import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStatic } from './static.js';
import { createHub, originAllowed } from './hub.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function createGameServer({ port = 8787, host, dist = path.join(here, '../dist'), maxRooms = 100, timeScale = 1, allowedOrigins = [], trustProxy = false, limits = {}, log = console.log, warn = console.error, heartbeat = 5000 } = {}) {
  const hub = createHub({ maxRooms, timeScale, limits, warn, deadAfter: heartbeat * 3 }), { rooms, conns, stats } = hub, serve = createStatic(dist); let closing = null;
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.map.size, players: conns.size, uptime: Math.round(process.uptime()) })); }
    serve(req, res).catch((e) => { warn('[http]', e.message); if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  server.on('clientError', (e, s) => { if (s.writable) s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else s.destroy(); });
  server.headersTimeout = 15000; server.requestTimeout = 30000;
  const wss = new WebSocketServer({ noServer: true, maxPayload: hub.limits.payload, perMessageDeflate: false, clientTracking: false });
  wss.on('error', (e) => warn('[ws]', e.message));
  const ipOf = (req) => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const no = (code, text) => { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
    try {
      if (closing) return no(503, 'Service Unavailable');
      if (req.url.split('?')[0] !== '/ws') return no(404, 'Not Found');
      if (!originAllowed(req.headers, allowedOrigins)) return no(403, 'Forbidden');
      const ip = ipOf(req); if (hub.crowded(ip)) return no(429, 'Too Many Requests');
      wss.handleUpgrade(req, socket, head, (ws) => accept(ws, ip));
    } catch (e) { warn('[upgrade]', e.message); socket.destroy(); }
  });

  function accept(ws, ip) {
    const player = hub.accept({ get open() { return ws.readyState === 1; }, get buffered() { return ws.bufferedAmount; }, send(d) { ws.send(d); }, close(code, why) { ws.close(code, why); }, terminate() { ws.terminate(); }, ping() { ws.ping(); } }, ip);
    ws.on('pong', player.pong); ws.on('message', player.message); ws.on('close', player.closed);
    ws.on('error', (e) => { if (String(e.code).startsWith('WS_ERR')) player.broken(); }); // a close event follows
  }

  const beat = setInterval(hub.beat, heartbeat);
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
