// node tools/rocketbox-get.mjs <tree.json> previews|moves|people [Name ...]   Downloads the approved Microsoft Rocketbox files (MIT) to assets-src/rocketbox. Checks size and git sha1, skips what is there.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const [treeFile, what, ...names] = process.argv.slice(2), root = path.resolve('assets-src/rocketbox') + path.sep, tree = JSON.parse(fs.readFileSync(treeFile)).tree.filter((t) => t.type === 'blob');
const MAX_PEOPLE = 12, sha = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const pick = {
  previews: (t) => /^Assets\/Avatars\/(Adults|Professions\/(Sports|Business|Delivery|Security))/.test(t.path) && /\.png$/.test(t.path),
  moves: (t) => /all_animations_max_motextr_static\/(f|m)_(cheer_0[1-5]|claphands_0[12]|wave_0[12]|idle_neutral_0[12])\.max\.fbx$/.test(t.path),
  people: (t) => /^Assets\/Avatars\/Adults\//.test(t.path) && names.includes(t.path.split('/')[3]) && ((/\/Export\/.*\.fbx$/i.test(t.path) && !/facial/i.test(t.path)) || /(color|normal)\.tga$/i.test(t.path)),
}[what];
if (!pick || names.length > MAX_PEOPLE) throw new Error('previews, moves, or people with at most 12 names');
const list = tree.filter(pick).concat(what === 'previews' ? tree.filter((t) => /^LICENSE/i.test(t.path)) : []), q = list.slice(), bad = []; let ok = 0, bytes = 0;
console.log(what, list.length, 'files', (list.reduce((s, t) => s + t.size, 0) / 1e6).toFixed(0), 'MB');
await Promise.all(Array.from({ length: 6 }, async () => { for (let t; (t = q.shift());) {
  const p = path.resolve(root, t.path.replace(/^Assets\//, '')); if (!p.startsWith(root)) { bad.push('refused ' + t.path); continue; }
  if (fs.existsSync(p) && fs.statSync(p).size === t.size && sha(fs.readFileSync(p)) === t.sha) { ok++; continue; }
  try { const r = await fetch('https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/HEAD/' + t.path.split('/').map(encodeURIComponent).join('/'), { headers: { 'user-agent': 'asset-list-script/1.0' } }), b = Buffer.from(await r.arrayBuffer()); if (!r.ok || sha(b) !== t.sha) { bad.push(`${r.status} ${b.length}/${t.size} ${t.path}`); continue; } fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); ok++; bytes += b.length; } catch (e) { bad.push(e.message + ' ' + t.path); } } }));
console.log('good', ok, 'of', list.length, (bytes / 1e6).toFixed(0), 'MB', bad); process.exit(bad.length ? 1 : 0);
