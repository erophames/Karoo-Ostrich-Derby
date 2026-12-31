// node tools/capetown-taxi/build.mjs [mesh] [tex] : builds the minibus, hatchback and bakkie with three levels of detail, and paints their textures.
// Out: public/models/capetown/taxi.{json,bin}, public/tex/capetown/taxi_{shape,livery,wear,digits}.webp
import fs from 'node:fs'; import { MeshoptSimplifier as Q, MeshoptEncoder as E } from 'meshoptimizer'; import { clamp, smooth } from './mesh.mjs'; import { wheel, K } from './parts.mjs';
const what = process.argv.slice(2), all = !what.length, OUT = 'public/models/capetown/taxi'; await Promise.all([Q.ready, E.ready]);
const S = 10000, ERR = [{ dense: 0.0009, small: 0.0012, w: 0.03, ws: 0.006 }, { dense: 0.006, small: 0.006, w: 0.03, ws: 0.008 }, { dense: 0.02, small: 0.03, w: 0.02, ws: 0.01 }];
function reduce(q, L) { // one piece: indices for this level of detail
  const n = q.p.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3); q.p.forEach((p, i) => P.set(p, i * 3)); q.n.forEach((p, i) => N.set(p, i * 3)); const I = Uint32Array.from(q.t.flat()); const e = ERR[L], tol = Math.max(q.m.tol || 0, q.m.in ? [0.004, 0.02, 0.05][L] : q.dense ? e.dense : e.small);
  const [o] = Q.simplifyWithAttributes(I, P, 3, N, 3, Array(3).fill(q.dense ? e.w : e.ws), null, 0, tol, ['ErrorAbsolute', ...(q.dense && L < 2 ? [] : ['Prune'])]); return o;
}
export function pack(buf, L, extra = []) {
  const vs = [], ix = []; let count = 0;
  for (const q of [...buf.pieces, ...extra]) { if (q.m.lod < L) continue; const I = reduce(q, L), map = new Map(), m = q.m; if (!I.length) continue; if (process.env.DBG && L === 0 && I.length > 1200) console.log(m.k, m.c.map((v) => v.toFixed(2)).join(), m.lod, q.dense, q.t.length, I.length / 3);
    for (const i of I) { let k = map.get(i); if (k === undefined) { k = count++; map.set(i, k); const [x, y, z] = q.p[i], n = q.n[i]; let ao = m.ao; if (m.in) ao *= 0.16 + 0.4 * smooth(0.5, 1.6, y); else if (buf.car) ao *= 0.45 + 0.55 * smooth(0.2, 0.75, y);
      const c = m.k === K.plate ? [...q.uv[i], 0] : m.c.map((v) => Math.sqrt(clamp(v))); vs.push([Math.round(x * S), Math.round(y * S), Math.round(z * S), 0, ...n.map((v) => Math.round(clamp(v, -1, 1) * 32767)), 0, ...[...c, clamp(ao)].map((v) => Math.round(v * 255)), Math.round(m.r * 255), Math.round(m.m * 255), m.k * 16, m.ch ? (m.ch === 5 ? 128 : 255) : 0]); } ix.push(k); } }
  if (!count) return null; let I = Uint32Array.from(ix); const [re, nv] = E.reorderMesh(I, true, true), b = new ArrayBuffer(nv * 24), d = new DataView(b); vs.forEach((v, i) => { const o = re[i] * 24; if (re[i] === 0xffffffff) return; for (let k = 0; k < 8; k++) d.setInt16(o + k * 2, v[k], true); for (let k = 0; k < 8; k++) d.setUint8(o + 16 + k, v[8 + k]); });
  return { vn: nv, in: I.length, v: E.encodeVertexBuffer(new Uint8Array(b), nv, 24), i: E.encodeIndexBuffer(new Uint8Array(I.buffer), I.length, 4) };
}
if (all || what.includes('mesh')) {
  const { charts } = await import('./charts.mjs'), J = { scale: S, kinds: {}, wheels: {}, charts: Object.fromEntries(Object.entries(charts).map(([k, c]) => [k, { ...c, rows: c.rows.map(({ svg, ...r }) => r) }])) }, bin = []; let off = 0; const put = (p) => { if (!p) return null; const o = { vn: p.vn, in: p.in, v: [off, p.v.length] }; bin.push(p.v); off += p.v.length; o.i = [off, p.i.length]; bin.push(p.i); off += p.i.length; return o; };
  for (const [kind, file] of [['van', './van.mjs'], ['hatch', './hatch.mjs'], ['bakkie', './bakkie.mjs']]) { const t = Date.now(), { spec, parts } = (await import(file)).build(); J.kinds[kind] = { spec, lods: [] }; for (const b of Object.values(parts)) b.car = true;
    for (let L = 0; L < 3; L++) { const o = {}; for (const k in parts) { if (L === 2 && k !== 'body' && k !== 'door') continue; const dark = L === 2 && { body: 'glass', door: 'doorGlass' }[k]; o[k] = put(pack(parts[k], L, dark && parts[dark] ? parts[dark].pieces.filter((q) => q.m.lod >= 2).map((q) => ({ ...q, m: { ...q.m, ch: 0, c: [0.012, 0.014, 0.015] } })) : [])); } J.kinds[kind].lods.push(o); console.log(kind, L, Object.entries(o).filter(([, p]) => p).map(([k, p]) => `${k} ${p.in / 3}`).join('  ')); } console.log(Date.now() - t, 'ms'); }
  for (const [k, o] of [['steel', {}], ['cover', { r: 0.292, w: 0.17, R: 0.178, style: 'cover' }], ['alloy', { r: 0.292, w: 0.18, R: 0.19, style: 'alloy' }], ['big', { r: 0.36, w: 0.22, R: 0.205 }]]) { const w = wheel(o); J.wheels[k] = { r: o.r || 0.33, lods: [0, 1, 2].map((L) => { if (L === 2) for (const q of w.pieces) if (q.dense || q.m.k === K.tyre) q.m.lod = 2; return put(pack(w, L)); }) }; console.log('wheel', k, J.wheels[k].lods.map((p) => p.in / 3).join(' ')); }
  fs.writeFileSync(OUT + '.bin', Buffer.concat(bin.map((b) => Buffer.from(b)))); fs.writeFileSync(OUT + '.json', JSON.stringify(J)); console.log('bin', (off / 1024) | 0, 'KB');
}
if (all || what.includes('tex')) await (await import('./paint.mjs')).paint();
