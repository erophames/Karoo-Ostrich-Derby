// node tools/polyhaven-list.mjs <set.json> : looks up names and sizes only (downloads nothing), writes <set>.files.json = [{url,size,md5,out}]
import fs from 'node:fs';
const f = process.argv[2], set = JSON.parse(fs.readFileSync(f)), out = [], miss = [];
const get = async (id) => { const r = await fetch('https://api.polyhaven.com/files/' + id, { headers: { 'user-agent': 'asset-list-script/1.0' } }); return r.ok ? r.json() : null; };
const jobs = [...set.tex.map((i) => ['tex', i]), ...set.models.map((i) => ['models', i])];
const add = (kind, id, name, o) => out.push({ kind, id, url: o.url, size: o.size, md5: o.md5, out: `assets-src/polyhaven/${kind}/${id}/${name}` });
await Promise.all(Array.from({ length: 5 }, async () => { for (let j; (j = jobs.shift());) { const [kind, id] = j, d = await get(id); if (!d) { miss.push(id); continue; }
  if (kind === 'tex') { for (const m of ['Diffuse', 'nor_gl', 'arm']) { const o = (d[m]?.['2k'] || d[m]?.['1k'])?.jpg; if (o) add(kind, id, o.url.split('/').pop(), o); else miss.push(id + ' ' + m); } }
  else { const g = (d.gltf?.['1k'] || d.gltf?.['2k'])?.gltf; if (!g) { miss.push(id); continue; } add(kind, id, g.url.split('/').pop(), g); for (const [p, o] of Object.entries(g.include || {})) add(kind, id, p, o); } } }));
fs.writeFileSync(f.replace('.json', '.files.json'), JSON.stringify(out, null, 1));
const by = {}; for (const o of out) by[o.kind + ' ' + o.id] = (by[o.kind + ' ' + o.id] || 0) + o.size; for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log((v / 1e6).toFixed(1).padStart(7), 'MB', k);
console.log('files', out.length, 'total', (out.reduce((a, o) => a + o.size, 0) / 1e6).toFixed(0), 'MB', 'missing', miss);
