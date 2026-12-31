// node tools/polyhaven-get.mjs <set.files.json> : downloads the approved list, checks size and md5, skips what is already there.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const list = JSON.parse(fs.readFileSync(process.argv[2])), root = path.resolve('assets-src/polyhaven') + path.sep, md5 = (b) => createHash('md5').update(b).digest('hex'); let ok = 0, bytes = 0; const bad = [], q = list.slice();
await Promise.all(Array.from({ length: 8 }, async () => { for (let o; (o = q.shift());) {
  const p = path.resolve(o.out), host = new URL(o.url).hostname; if (!p.startsWith(root) || host !== 'dl.polyhaven.org') { bad.push('refused ' + o.url + ' ' + o.out); continue; }
  if (fs.existsSync(p) && md5(fs.readFileSync(p)) === o.md5) { ok++; continue; }
  try { const r = await fetch(o.url, { headers: { 'user-agent': 'asset-list-script/1.0' } }), b = Buffer.from(await r.arrayBuffer()); if (!r.ok || md5(b) !== o.md5) { bad.push(r.status + ' ' + o.out); continue; } fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); ok++; bytes += b.length; } catch (e) { bad.push(e.message + ' ' + o.out); } } }));
console.log('good', ok, 'of', list.length, (bytes / 1e6).toFixed(0), 'MB', bad);
