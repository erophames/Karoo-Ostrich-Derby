// The Cloudflare server (worker/index.js) in the local Cloudflare runtime. Needs no login. The rules themselves are tested in net-server.test.js.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { unstable_startWorker } from 'wrangler';
import { raw, autopilot, sleep, until } from './net-helpers.js';
import { PROTOCOL_VERSION } from '../server/protocol.js';

test('the Cloudflare server: files, a race, a lost line, bad clients', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostrich-')); fs.mkdirSync(dir + '/assets'); fs.writeFileSync(dir + '/index.html', '<h1>hi</h1>'); fs.writeFileSync(dir + '/assets/a-12345678.js', 'let a;'); fs.copyFileSync('public/_headers', dir + '/_headers');
  const w = await unstable_startWorker({ config: 'wrangler.jsonc', build: { custom: { command: undefined } }, assets: dir, dev: { server: { hostname: '127.0.0.1', port: 0 }, inspector: false, persist: false, watch: false, logLevel: 'error' } });
  t.after(async () => { await w.dispose(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = String(await w.url).replace(/\/$/, ''), url = base.replace('http', 'ws') + '/ws', health = async () => (await fetch(base + '/healthz')).json();
  assert.match(await (await fetch(base + '/')).text(), /hi/); assert.match((await fetch(base + '/assets/a-12345678.js')).headers.get('cache-control'), /^public, max-age=31536000, immutable$/); assert.equal((await fetch(base + '/nope.js')).status, 404); assert.equal((await fetch(base + '/ws')).status, 426);

  const a = await raw(url, { mode: 'host', name: 'A', laps: 1 }), b = await raw(url, { mode: 'join', room: a.room, name: 'B' }); assert.equal(b.room, a.room); autopilot(a, 1); autopilot(b, -1);
  assert.equal((await raw(url, { mode: 'join', room: 'QQ' })).last('err').code, 'noroom');
  a.send({ t: 'start' }); await a.wait('start'); await b.wait('start'); await until(() => a.snap?.phase === 'race', 9000, 'go');
  const t0 = a.snap.tick, n0 = a.snaps.length, p0 = a.snap.own.progress, at = performance.now(); await sleep(4000); const secs = (performance.now() - at) / 1000;
  assert.ok(Math.abs((a.snap.tick - t0) / secs - 60) < 4, `60 ticks a second, got ${(a.snap.tick - t0) / secs}`); assert.ok(Math.abs((a.snaps.length - n0) / secs - 20) < 3, '20 snapshots a second'); assert.ok(a.snap.own.progress - p0 > 20, 'the bird runs');

  b.ws.close(); await a.wait('lobby', (m) => m.lobby.players.some((p) => p.name === 'B' && !p.connected)); // comes back to the same seat
  const b2 = await raw(url); b2.send({ t: 'resume', v: PROTOCOL_VERSION, room: b.room, token: b.token, last: 0 }); await b2.wait('joined', (m) => m.resumed && m.you === b.you); autopilot(b2, -1); await until(() => b2.snaps.length > 5, 4000, 'the race goes on for B');

  const bad = async (what, code) => { const c = await raw(url, { mode: 'join', room: a.room, name: 'Bad' }); assert.ok(c.you); c.send(what); await until(() => c.closed, 5000, 'thrown out'); assert.equal(c.closed.code, code); };
  await bad('{not json', 4002); await bad(new Uint8Array([1, 2, 3]), 4002); await bad('x'.repeat(5000), 1009);
  assert.equal((await raw(url, null, { origin: 'https://evil.example' })).ws.readyState, 3); assert.equal((await health()).rooms, 1); assert.equal(a.closed, null);

  a.send({ t: 'leave' }); b2.send({ t: 'leave' }); await until(() => a.closed && b2.closed, 4000, 'left'); await sleep(300); assert.equal((await health()).rooms, 0, 'the empty room is gone');
  const c = await raw(url, { mode: 'quick', name: 'C' }); assert.ok(c.you, 'it wakes up again'); await c.wait('lobby', (m) => m.lobby.countdown < 19, 5000); c.ws.close();
});
