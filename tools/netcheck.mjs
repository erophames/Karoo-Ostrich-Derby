// Two browser pages join one room and race. Pictures go to shots/net/.
// node tools/netcheck.mjs [--secs 14] [--w 1280 --h 720] [--q medium] [--base http://localhost:5190] [--skip scatter,dust]
// Starts server/index.js on 8787 if nobody listens there (vite sends /ws to it) and stops that one again. Uses the same lock as tools/shot.mjs.
import { chromium } from 'playwright-core'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const a = process.argv.slice(2), opt = {}; for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) opt[a[i].slice(2)] = a[++i];
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'shots/net'), W = +(opt.w || 1280), H = +(opt.h || 720), base = opt.base || 'http://localhost:5190', secs = +(opt.secs || 14), lock = '/private/tmp/claude-501/ostrich-shot.lock';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(path.dirname(lock), { recursive: true });
for (;;) { try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch { const p = +(fs.existsSync(lock) ? fs.readFileSync(lock, 'utf8') || 0 : 0); if (p && !alive(p)) { try { fs.unlinkSync(lock); } catch { /* someone was faster */ } continue; } await sleep(250 + Math.random() * 300); } }
let server = null, browser = null;
const end = () => { try { if (fs.readFileSync(lock, 'utf8') === String(process.pid)) fs.unlinkSync(lock); } catch { /* not ours */ } if (server && server.exitCode === null) server.kill('SIGTERM'); };
process.on('exit', end); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
let code = 0;
try {
  const up = async () => { try { return (await fetch('http://127.0.0.1:8787/healthz')).ok; } catch { return false; } };
  if (!(await up())) { server = spawn(process.execPath, [path.join(root, 'server/index.js')], { stdio: ['ignore', 'ignore', 'inherit'] }); for (let i = 0; i < 100 && !(await up()); i++) await sleep(100); }
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const open = async (who) => {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), p = await ctx.newPage(); p.who = who; p.log = [];
    p.on('console', (m) => { if (/error|warn/.test(m.type())) p.log.push(`[${who} ${m.type()}] ${m.text()}`); }); p.on('pageerror', (e) => p.log.push(`[${who} pageerror] ${e.message}`));
    await p.goto(`${base}/?q=${opt.q || 'medium'}${opt.skip ? '&skip=' + opt.skip : ''}`, { timeout: 60000 }); await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 120000, polling: 200 }); const e = await p.evaluate(() => window.__error); if (e) throw new Error(`${who}: ${e}`); return p;
  };
  const A = await open('A'), B = await open('B'), join = (p, o) => p.evaluate(async (o) => { const s = await window.__game.actions.startNet(o); return s && { room: s.code, you: s.you }; }, o);
  const host = await join(A, { mode: 'host', name: 'Fabian', breed: 'rooinek', laps: 1 }); if (!host) throw new Error('A could not host'); const guest = await join(B, { mode: 'join', room: host.room, name: 'Guest', breed: 'bloubul', laps: 1 }); if (!guest) throw new Error('B could not join'); console.log('room', host.room);
  await sleep(2500); for (const p of [A, B]) await p.screenshot({ path: `${out}/lobby-${p.who.toLowerCase()}.png` });
  await A.evaluate(() => window.__game.session.start()); for (const p of [A, B]) await p.waitForFunction(() => window.__game.session?.phase === 'race', null, { timeout: 30000, polling: 100 });
  // a logger in both pages: where is every bird at which server tick
  for (const p of [A, B]) { await p.evaluate(() => { const g = window.__game, L = (window.__netlog = { pos: [], ev: {}, frames: 0, t0: performance.now() }); const f = () => { const s = g.session; if (!s?.race) return; L.frames++; L.pos.push([s.viewTime(), Object.fromEntries(s.racers.map((r) => [r.id, [r.x, r.z]]))]); for (const e of g.frame.events) L.ev[e.type] = (L.ev[e.type] || 0) + 1; requestAnimationFrame(f); }; requestAnimationFrame(f); }); await p.keyboard.down('KeyW'); }
  for (let i = 0; i < secs; i++) { await sleep(1000); if (i % 3 === 1) await (i % 2 ? A : B).keyboard.press(['KeyF', 'Space', 'KeyQ', 'KeyE'][i % 4]); }
  await Promise.all([A, B].map((p) => p.screenshot({ path: `${out}/race-${p.who.toLowerCase()}.png` })));
  const res = await Promise.all([A, B].map((p) => p.evaluate(() => { const s = window.__game.session, L = window.__netlog; return { me: s.playerId, phase: s.phase, time: s.raceTime, place: s.racers.find((r) => r.id === s.playerId).place, ping: s.ping, lead: s.race.D, fps: L.frames / ((performance.now() - L.t0) / 1000), corrections: s.net.corrections, ev: L.ev, pos: L.pos }; })));
  // the same bird at the same server time, seen on both pages
  const at = (pos, id, t) => { let i = pos.findIndex((x) => x[0] > t); if (i < 1) return null; const [t0, a0] = pos[i - 1], [t1, a1] = pos[i], u = (t - t0) / (t1 - t0 || 1); return [0, 1].map((k) => a0[id][k] + (a1[id][k] - a0[id][k]) * u); };
  for (const [i, r] of res.entries()) { const o = res[1 - i], d = []; for (const [t, all] of r.pos) { const q = at(o.pos, o.me, t); if (q && t > 4) d.push(Math.hypot(all[o.me][0] - q[0], all[o.me][1] - q[1])); } d.sort((x, y) => x - y); const { pos, ...rest } = r; console.log('AB'[i], JSON.stringify(rest), `| the other player is drawn ${d[d.length >> 1]?.toFixed(2)} m (p95 ${d[Math.floor(d.length * 0.95)]?.toFixed(2)} m) from where he sees himself`); }
  const log = [...new Set([...A.log, ...B.log])].filter((l) => !/GPU stall|favicon|is missing/.test(l)); if (log.length) console.log(log.slice(0, 12).join('\n').slice(0, 3000));
} catch (e) { code = 1; console.log('FAILED:', e.message.split('\n')[0]); }
await browser?.close(); end(); process.exit(code);
