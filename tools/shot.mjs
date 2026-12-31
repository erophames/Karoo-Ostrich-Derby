// Screenshot tool. One GPU browser at a time (file lock) so parallel agents do not choke the machine.
// node tools/shot.mjs OUT.png "shot=race&t=12&cam=side" [--w 1600 --h 900 --page / --eval "js" --timeout 90]
// Several shots in one browser: node tools/shot.mjs a.png "q1" b.png "q2" ...
import { chromium } from 'playwright-core'; import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2), opt = {}, pos = []; for (let i = 0; i < a.length; i++) a[i].startsWith('--') ? (opt[a[i].slice(2)] = a[++i]) : pos.push(a[i]);
const W = +(opt.w || 1600), H = +(opt.h || 900), base = opt.base || 'http://localhost:5190', T = (+(opt.timeout || 45)) * 1000, lock = '/private/tmp/claude-501/ostrich-shot.lock';
const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
fs.mkdirSync(path.dirname(lock), { recursive: true });
for (;;) { try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch { const p = +(fs.existsSync(lock) ? fs.readFileSync(lock, 'utf8') || 0 : 0); if (p && !alive(p)) { try { fs.unlinkSync(lock); } catch {} continue; } await new Promise((r) => setTimeout(r, 250 + Math.random() * 300)); } }
const free = () => { try { if (fs.readFileSync(lock, 'utf8') === String(process.pid)) fs.unlinkSync(lock); } catch {} }; process.on('exit', free); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
// HMR is off, so Vite caches the import.meta.glob list in loadSystem.js. Touch it when a newer src file exists, so new modules are found.
{ const ls = 'src/core/loadSystem.js', src = path.resolve('src'); const born = Math.max(...fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => { try { return fs.statSync(path.join(src, f)).birthtimeMs; } catch { return 0; } }));
  if (born > fs.statSync(ls).mtimeMs) { const n = new Date(); fs.utimesSync(ls, n, n); await new Promise((r) => setTimeout(r, 300)); } }
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] }); let fail = 0;
for (let i = 0; i < pos.length; i += 2) {
  const out = pos[i], q = pos[i + 1] || '', p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), log = [];
  p.on('console', (m) => log.push(`[${m.type()}] ${m.text()}`)); let dead; const died = new Promise((_, rej) => { dead = rej; }); died.catch(() => {});
  p.on('pageerror', (e) => log.push('[pageerror] ' + e.message)); p.on('response', (r) => { if (r.status() >= 500) dead(new Error(`${r.status()} ${r.url()} (syntax or import error, see it with: curl -s '${r.url()}' | head)`)); }); const t0 = Date.now();
  try {
    await p.goto(`${base}${opt.page || '/'}?${q}`, { timeout: T }); await Promise.race([died, p.waitForFunction(() => window.__ready || window.__error, null, { timeout: T, polling: 100 })]);
    if (opt.eval) console.log('eval:', JSON.stringify(await p.evaluate(opt.eval)));
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); await p.screenshot({ path: out }); const st = await p.evaluate(() => window.__stats); console.log(`${out}  ${Date.now() - t0} ms  ${JSON.stringify(st || {})}`);
  } catch (e) { fail = 1; console.log(`${out} FAILED: ${e.message.split('\n')[0]}`); }
  const bad = log.filter((l) => /error|warn|FAILED/i.test(l) && !/is missing|GPU stall|favicon/.test(l)); if (bad.length) console.log([...new Set(bad)].slice(0, 12).join('\n').slice(0, 5000)); await p.close();
}
await b.close(); free(); process.exit(fail);
