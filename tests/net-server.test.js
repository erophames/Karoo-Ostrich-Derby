// The real server process code over real sockets: static files, limits, bad clients, shutdown.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import net from 'node:net'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process';
import { serve, raw, sleep, until } from './net-helpers.js';
import { encodeInputs, packInput } from '../server/protocol.js';
const get = (port, p, headers = {}, method = 'GET') => new Promise((ok, bad) => { const r = http.request({ port, path: p, headers, method, host: '127.0.0.1' }, (res) => { const b = []; res.on('data', (x) => b.push(x)); res.on('end', () => ok({ code: res.statusCode, h: res.headers, body: Buffer.concat(b) })); }); r.on('error', bad); r.end(); });

test('static files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostrich-')), d = path.join(dir, 'dist'); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); fs.mkdirSync(d + '/assets', { recursive: true }); fs.writeFileSync(dir + '/secret.txt', 'secret'); fs.writeFileSync(d + '/.env', 'secret');
  const srv0 = await serve(t, { dist: path.join(dir, 'nothing') }); assert.equal((await get(srv0.port, '/')).code, 503);
  fs.writeFileSync(d + '/index.html', '<h1>hi</h1>'.repeat(100)); fs.writeFileSync(d + '/assets/main-Ab3_x9Zq.js', 'let a=1;'.repeat(200)); for (const n of ['a.glb', 'a.hdr', 'a.webp', 'a.wasm']) fs.writeFileSync(`${d}/${n}`, Buffer.alloc(3000, 7)); fs.symlinkSync(dir + '/secret.txt', d + '/link.txt');
  const srv = await serve(t, { dist: d }), g = (...a) => get(srv.port, ...a);
  const html = await g('/', { 'accept-encoding': 'gzip, br' }); assert.equal(html.code, 200); assert.match(html.h['content-type'], /text\/html/); assert.equal(html.h['content-encoding'], 'br'); assert.equal(html.h['cache-control'], 'no-cache'); assert.match(zlib.brotliDecompressSync(html.body).toString(), /^<h1>hi/);
  const js = await g('/assets/main-Ab3_x9Zq.js', { 'accept-encoding': 'gzip' }); assert.equal(js.h['content-encoding'], 'gzip'); assert.match(js.h['cache-control'], /immutable/); assert.match(js.h['content-type'], /javascript/);
  for (const [n, m] of [['glb', 'model/gltf-binary'], ['hdr', 'image/vnd.radiance'], ['webp', 'image/webp'], ['wasm', 'application/wasm']]) { const r = await g('/a.' + n); assert.equal(r.h['content-type'], m); assert.equal(r.body.length, 3000); }
  assert.equal((await g('/a.glb', { 'if-none-match': (await g('/a.glb')).h.etag })).code, 304); const part = await g('/a.glb', { range: 'bytes=10-19' }); assert.equal(part.code, 206); assert.equal(part.body.length, 10); assert.equal((await g('/a.glb', { range: 'bytes=9000-' })).code, 416);
  for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/.env', '/link.txt', '/%00', '/..\\secret.txt', '//etc/passwd', '/nope.js']) { const r = await g(p); assert.ok(r.code >= 400, p + ' ' + r.code); assert.doesNotMatch(r.body.toString(), /secret/); }
  assert.equal((await g('/%zz')).code, 400); assert.equal((await g('/', {}, 'POST')).code, 405); assert.equal((await g('/', {}, 'HEAD')).body.length, 0); assert.equal(JSON.parse((await g('/healthz')).body).ok, true);
});

test('bad clients are thrown out, the others do not notice', async (t) => {
  const errors = [], srv = await serve(t, { warn: (...a) => errors.push(a), maxRooms: 3 }), good = await raw(srv.url, { mode: 'host', name: 'Good', laps: 1 }); good.send({ t: 'start' }); await good.wait('start');
  const bad = async (what, code) => { const c = await raw(srv.url, { mode: 'join', room: good.room, name: 'Bad' }); assert.ok(c.you, what); await what(c); await until(() => c.closed, 5000, String(what)); if (code) assert.equal(c.closed.code, code, String(what)); await until(() => srv.conns.size === 1); };
  await bad((c) => c.send('{not json'), 4002); await bad((c) => c.send('null'), 4002); await bad((c) => c.send('[]'), 4002); await bad((c) => c.send('{"t":5}'), 4002);
  await bad((c) => c.send('x'.repeat(5000)), 1009); await bad((c) => c.send(new Uint8Array(40000)), 1009); await bad((c) => c.send(new Uint8Array([1, 2, 3])), 4002); await bad((c) => c.send(new Uint8Array(200).fill(1)), 4002); await bad((c) => c.send(new Uint8Array(0)), 4002);
  await bad((c) => { for (let i = 0; i < 600; i++) c.send(encodeInputs(i, [packInput({ throttle: 1 })])); }, 4008); await bad((c) => { for (let i = 0; i < 200; i++) c.send({ t: 'name', name: 'n' + i }); }, 4008);
  // nonsense of the right form is ignored
  const odd = await raw(srv.url, { mode: 'join', room: good.room, name: { a: 1 }, breed: 77 });
  for (const m of [{ t: '__proto__' }, { t: 'constructor' }, { t: 'laps', n: 1e9 }, { t: 'laps', n: 'x' }, { t: 'breed', id: null }, { t: 'name', name: [] }, { t: 'ready' }, { t: 'start' }, { t: 'rematch' }, { t: 'lobby' }, { t: 'ping', c: 'x', rtt: 'y' }, { t: 'join', v: 1, mode: 'host' }]) odd.send(m);
  for (const tick of [0, 4294967295, 2 ** 31]) odd.send(encodeInputs(tick, [packInput({ steer: NaN, throttle: 99 })])); await odd.wait('pong'); assert.equal(odd.closed, null); assert.equal(good.last('lobby').lobby.laps, 1); odd.ws.close();
  // broken HTTP and half-open lines
  const s = net.connect(srv.port, '127.0.0.1'); s.on('error', () => {}); s.write('GARBAGE\r\n\r\n'); const s2 = net.connect(srv.port, '127.0.0.1'); s2.on('error', () => {}); s2.write('GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: bad\r\nSec-WebSocket-Version: 13\r\n\r\n'); await sleep(100); s.destroy(); s2.destroy();
  const n = good.snaps.length; await until(() => good.snaps.length > n + 5, 8000, 'the race goes on'); assert.equal(good.closed, null); assert.deepEqual(errors, []);
  // no more than maxRooms, wrong codes, old version
  for (let i = 0; i < 2; i++) assert.ok((await raw(srv.url, { mode: 'host' })).you); const full = await raw(srv.url, { mode: 'host' }); assert.equal(full.last('err').code, 'busy'); assert.equal((await raw(srv.url, { mode: 'join', room: 'QQ' })).last('err').code, 'noroom'); assert.equal((await raw(srv.url, { mode: 'quick', v: 0 })).last('err').code, 'version');
});

test('who may connect', async (t) => {
  const srv = await serve(t, { limits: { perIp: 6 } }), can = async (origin) => { const c = await raw(srv.url, null, origin ? { origin } : undefined); const ok = c.ws.readyState === 1; c.ws.close(); await until(() => srv.conns.size === 0); return ok; };
  for (const o of [undefined, 'http://localhost:5190', 'http://192.168.0.20:8787', 'http://10.1.2.3', 'http://mac.local:8787']) assert.equal(await can(o), true, o); for (const o of ['https://evil.example', 'http://192.168.0.20.evil.example', 'http://127.0.0.1.evil.example', 'null']) assert.equal(await can(o), false, o);
  const l = await Promise.all(Array.from({ length: 8 }, () => raw(srv.url))); assert.equal(l.filter((c) => c.ws.readyState === 1).length, 6, 'limit per address');
});

test('quick match shares a public room, private rooms stay private, a full room says so', async (t) => {
  const srv = await serve(t), host = await raw(srv.url, { mode: 'host' }), a = await raw(srv.url, { mode: 'quick', name: 'A' }), b = await raw(srv.url, { mode: 'quick', name: 'B' });
  assert.equal(a.room, b.room); assert.notEqual(a.room, host.room); await b.wait('lobby', (m) => m.lobby.countdown > 0); const l = b.last('lobby').lobby; assert.equal(l.isPublic, true); assert.equal(l.players.filter((p) => !p.isBot).length, 2);
  for (let i = 0; i < 7; i++) assert.ok((await raw(srv.url, { mode: 'join', room: host.room })).you); assert.equal((await raw(srv.url, { mode: 'join', room: host.room })).last('err').code, 'full');
});

test('SIGTERM: players are told, the process ends', async () => {
  const p = spawn(process.execPath, [new URL('../server/index.js', import.meta.url).pathname], { env: { ...process.env, PORT: '18791', HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; p.stdout.on('data', (d) => { out += d; });
  try { await until(() => /ready/.test(out), 15000, 'server start'); const c = await raw('ws://127.0.0.1:18791/ws', { mode: 'host' }); p.kill('SIGTERM'); await until(() => p.exitCode !== null, 6000, 'exit'); assert.equal(p.exitCode, 0); assert.ok(c.last('closed')); } finally { if (p.exitCode === null) p.kill('SIGKILL'); }
});
