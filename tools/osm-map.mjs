// node tools/osm-map.mjs <osm.json> <out.png> [lat0,lon0,lat1,lon1] : draws an OpenStreetMap extract from above, 100 m grid, so a route can be picked by eye.
import fs from 'node:fs'; import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const [, , file, out, box] = process.argv, d = JSON.parse(fs.readFileSync(file)), C = [-33.913, 18.4155];
const X = (o) => (o - C[1]) * 111320 * Math.cos(C[0] * Math.PI / 180), Y = (a) => -(a - C[0]) * 110920; // metres, east and south
const b = (box || '-33.930,18.395,-33.896,18.436').split(',').map(Number), x0 = X(b[1]), x1 = X(b[3]), y0 = Y(b[2]), y1 = Y(b[0]);
const col = { motorway: '#e07', trunk: '#e50', primary: '#f80', secondary: '#db0', tertiary: '#5a5' }, seen = new Set(); let s = '', t = '';
for (const e of d.elements) { if (!e.geometry) continue; const g = e.tags || {}, p = e.geometry.map((q) => `${X(q.lon).toFixed(1)},${Y(q.lat).toFixed(1)}`).join(' ');
  if (g.building) { const h = parseFloat(g.height) || 3.4 * (parseFloat(g['building:levels']) || 2); s += `<polygon points="${p}" fill="hsl(${220 - Math.min(200, h * 2)},60%,65%)"/>`; }
  else if (g.natural === 'coastline') s += `<polyline points="${p}" fill="none" stroke="#00f" stroke-width="8"/>`; else if (g.leisure || g.natural) s += `<polygon points="${p}" fill="#bdb"/>`;
  else if (g.highway) { s += `<polyline points="${p}" fill="none" stroke="${col[g.highway.replace('_link', '')] || '#999'}" stroke-width="7"/>`; const m = e.geometry[e.geometry.length >> 1], n = g.name; if (n && !seen.has(n + Math.round(X(m.lon) / 500) + Math.round(Y(m.lat) / 500))) { seen.add(n + Math.round(X(m.lon) / 500) + Math.round(Y(m.lat) / 500)); t += `<text x="${X(m.lon)}" y="${Y(m.lat)}" font-size="${(x1 - x0) / 130}">${n.replace(/&/g, '+')}</text>`; } } }
let grid = ''; for (let x = Math.ceil(x0 / 200) * 200; x < x1; x += 200) grid += `<path d="M${x} ${y0}V${y1}" stroke="#0002" stroke-width="2"/><text x="${x}" y="${y0 + 40}" font-size="30" fill="red">${x}</text>`; for (let y = Math.ceil(y0 / 200) * 200; y < y1; y += 200) grid += `<path d="M${x0} ${y}H${x1}" stroke="#0002" stroke-width="2"/><text x="${x0}" y="${y}" font-size="30" fill="red">${y}</text>`;
const br = await chromium.launch({ channel: 'chrome', headless: true }), pg = await br.newPage({ viewport: { width: 1600, height: Math.round(1600 * (y1 - y0) / (x1 - x0)) } });
await pg.setContent(`<body style="margin:0"><svg width="100%" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}">${s}${grid}${t}</svg>`); await pg.screenshot({ path: out }); await br.close();
