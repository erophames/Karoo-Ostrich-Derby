// The game on Cloudflare: files come from dist/ (Workers static assets), multiplayer runs in one Durable Object.
// One object holds all rooms, so a room code works from everywhere. It sleeps when nobody plays. Settings: wrangler.jsonc. How to: docs/CLOUDFLARE.md
import { DurableObject } from 'cloudflare:workers';
import { createHub, originAllowed } from '../server/hub.js';

const BEAT = 5000;

export class GameServer extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); const maxRooms = Number(env.MAX_ROOMS) || 12;
    // A Worker cannot send a WebSocket ping, so only messages show that a player is alive. The page sends one each second, but a hidden page may do so only once a minute.
    this.hub = createHub({ maxRooms, limits: { conns: maxRooms * 10 }, deadAfter: 90000 }); this.hub.rooms.stopIdle = true;
    this.origins = String(env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean); this.born = Date.now();
  }
  fetch(req) {
    const { hub } = this, no = (code, text) => new Response(text, { status: code });
    if (new URL(req.url).pathname === '/healthz') return Response.json({ ok: true, rooms: hub.rooms.map.size, players: hub.conns.size, uptime: Math.round((Date.now() - this.born) / 1000) }, { headers: { 'Cache-Control': 'no-store' } });
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return no(426, 'This address is for the game only');
    if (!originAllowed(Object.fromEntries(req.headers), this.origins)) return no(403, 'Forbidden');
    const ip = req.headers.get('CF-Connecting-IP') || '?'; if (hub.crowded(ip)) return no(429, 'Too Many Requests');
    const { 0: client, 1: ws } = new WebSocketPair(); ws.binaryType = 'arraybuffer'; ws.accept();
    let player = null; const shut = (code, why) => { try { ws.close(code, why); } catch { /* closed already */ } };
    player = hub.accept({ get open() { return ws.readyState === 1; }, buffered: 0, send(d) { ws.send(d); }, close: shut, ping() {}, terminate() { shut(1011, 'gone'); player.closed(); } }, ip); // a dead line may never send its close event
    ws.addEventListener('message', (m) => { player.message(m.data, typeof m.data !== 'string'); hub.rooms.wake(); });
    ws.addEventListener('close', () => player.closed()); ws.addEventListener('error', () => player.closed());
    this.beat ??= setInterval(() => { hub.beat(); if (!hub.conns.size) { clearInterval(this.beat); this.beat = null; } }, BEAT);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  fetch(req, env) { // only /ws, /healthz and addresses that are not a file come here
    const p = new URL(req.url).pathname;
    return p === '/ws' || p === '/healthz' ? env.GAME.getByName('main').fetch(req) : env.ASSETS.fetch(req);
  },
};
