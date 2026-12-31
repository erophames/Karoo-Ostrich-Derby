// node blender/ostrich-build/build.mjs [--tex 2048] [--notex]   ->  public/models/ostrich.{json,bin}, ostrich_*.webp
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp'; import { MeshoptSimplifier } from 'meshoptimizer';
import { V, clamp, mix, ss, J, HO, EYE, neckCurve, HEAD_S, sdBody, sdNeck, smin, noise3, grad } from './shape.mjs';
import { buildSkin, skinAtlas, ao, thickness, BONES, B, BASE_S, neckJoints } from './skin.mjs'; import { buildFeathers, featherAtlas, CLOTH } from './feathers.mjs';
const a = process.argv, arg = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a[i + 1]; }, OUT = path.resolve(import.meta.dirname, '../../public/models'); fs.mkdirSync(OUT, { recursive: true });
const chunks = [], head = { bones: BONES, joints: J, neck: neckJoints, eye: { c: V.add(HO, EYE.c), r: EYE.r, axis: EYE.axis }, meshes: {} }; let off = 0;
const put = (arr, size, norm) => { while (off % 4) { chunks.push(Buffer.alloc(1)); off++; } const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), r = { t: arr.constructor.name, o: off, n: arr.length, s: size, norm: !!norm }; chunks.push(b); off += b.length; return r; };
const s8 = (v) => Int8Array.from(v, (x) => Math.round(clamp(x, -1, 1) * 127)), u8 = (v) => Uint8Array.from(v, (x) => Math.round(clamp(x) * 255)), u16 = (v) => Uint16Array.from(v, (x) => Math.round(clamp(x) * 65535));
const pad4 = (v) => { const o = []; for (let i = 0; i < v.length; i += 3) o.push(v[i], v[i + 1], v[i + 2], 0); return o; };
function weights8(sw) { const o = new Uint8Array(sw.length); for (let i = 0; i < sw.length; i += 4) { let s = 0, m = 0; for (let k = 0; k < 4; k++) { o[i + k] = Math.round(sw[i + k] * 255); s += o[i + k]; if (sw[i + k] > sw[i + m]) m = k; } o[i + m] += 255 - s; } return o; }
function compact(M, lodIdx) { // keep used vertices, in first-use order
  const map = new Map(), order = [], idx = lodIdx.map((L) => Uint32Array.from(L, (v) => { let q = map.get(v); if (q === undefined) { q = order.length; map.set(v, q); order.push(v); } return q; })), pick = (arr, s) => { const o = []; for (const v of order) for (let k = 0; k < s; k++) o.push(arr[v * s + k]); return o; };
  return { idx, pick, n: order.length };
}
function write(name, M, lodIdx, extra, softAt) { const c = compact(M, lodIdx), all = c.idx.flatMap((i) => [...i]), lods = []; let o = 0; c.idx.forEach((i, L) => { const x = softAt ? softAt[L][2] : 0; lods.push([o + x, i.length - x, softAt ? o + x + softAt[L][0] : o, softAt ? softAt[L][1] : i.length, x]); o += i.length; });
  const m = { lods, verts: c.n, attrs: { position: put(Float32Array.from(c.pick(M.pos, 3)), 3), normal: put(s8(pad4(c.pick(M.nor, 3))), 4, true), uv: put(u16(c.pick(M.uv, 2)), 2, true), skinIndex: put(Uint8Array.from(c.pick(M.si, 4)), 4), skinWeight: put(weights8(c.pick(M.sw, 4)), 4, true) }, index: put(c.n < 65536 ? Uint16Array.from(all) : Uint32Array.from(all), 1) };
  for (const [k, [arr, s, signed]] of Object.entries(extra)) m.attrs[k] = put(signed ? s8(c.pick(arr, s)) : u8(c.pick(arr, s)), s, true); head.meshes[name] = m; console.log(name, 'verts', c.n, 'tris', lods.map((l) => l[1] / 3).join(' / ')); }

// ---- skin
console.time('skin'); const parts = buildSkin(); await MeshoptSimplifier.ready;
const S = { pos: [], nor: [], uv: [], si: [], sw: [], fx: [] }, lodI = [[], [], [], []];
const target = { head: [7600, 2300, 560, 230], jaw: [700, 200, 60, 20], leg: [3700, 1300, 380, 130], toe3: [1300, 560, 90, 30], toe4: [760, 320, 60, 16], lid: [860, 240, 0, 0], body: [900, 600, 400, 110], wing: [240, 120, 60, 24] };
for (const p of parts) {
  const base = S.pos.length / 3, n = p.R * p.C, [u0, v0, u1, v1] = p.rect, at = [], cache = [];
  for (let i = 0; i < p.R; i++) for (let j = 0; j < p.C; j++) { const k = i * p.C + j, P = [p.P[k * 3], p.P[k * 3 + 1], p.P[k * 3 + 2]], N = [p.N[k * 3], p.N[k * 3 + 1], p.N[k * 3 + 2]]; S.pos.push(...P); S.nor.push(...N); S.uv.push(mix(u0, u1, j / (p.C - 1)), mix(v0, v1, i / (p.R - 1)));
    const w = p.weights(P, p.S[i], i, j).filter((x) => x[1] > 0.004).sort((x, y) => y[1] - x[1]).slice(0, 4); let s = 0; for (const x of w) s += x[1]; for (let q = 0; q < 4; q++) { S.si.push(w[q]?.[0] ?? 0); S.sw.push((w[q]?.[1] ?? 0) / s); }
    if (j < p.C - 1) cache[j] = p.lid ? [mix(0.3, 1, ss(0, 3.4, i)) * mix(1, ao(P, N), ss(3.5, 6, i)), 0.04] : p.cls[1] ? [0.3, 0] : [ao(P, N), p.mirrored || true ? thickness(P, N) : 0]; const [o, th] = cache[j % (p.C - 1)]; S.fx.push(o, th, p.cls[0], p.name.startsWith('leg') ? ss(0.99, 1.09, P[1]) * 0.96 : p.name === 'head' ? 0.96 * ss(BASE_S + 0.0, BASE_S + 0.05, p.S[i]) : p.cls[1]); at.push(...N, o); }
  const pos = p.P, key = Object.keys(target).find((k) => p.name.startsWith(k)); let src = Uint32Array.from(p.idx); const lock = null;
  // weld-free simplification: the UV seam is seen as an attribute seam
  target[key].forEach((t, L) => { let r = src; if (t * 3 < src.length && t) [r] = MeshoptSimplifier.simplifyWithAttributes(src, pos, 3, Float32Array.from(at), 4, [0.6, 0.6, 0.6, 0.35], lock, t * 3, 0.05, []); if (!t) r = []; for (const v of r) lodI[L].push(v + base); });
}
write('skin', S, lodI, { aSkin: [S.fx, 4] }); console.timeEnd('skin');
// ---- feathers
console.time('feathers'); const FL = [0, 1, 2, 3].map((l) => buildFeathers(l)), Fm = { pos: [], nor: [], uv: [], si: [], sw: [], flow: [], fx: [] }, fi = [], fs0 = []; for (const f of FL) { const b = Fm.pos.length / 3; for (const k in Fm) for (const v of f[k]) Fm[k].push(v); fi.push([...f.near, ...f.idx, ...f.soft, ...f.wild].map((v) => v + b)); fs0.push([f.idx.length, f.idx.length + f.soft.length, f.near.length]); console.log(JSON.stringify(f.stats)); }
{ const f4 = []; for (let i = 0; i < Fm.flow.length; i += 4) f4.push(Fm.flow[i], Fm.flow[i + 1], Fm.flow[i + 2], Fm.flow[i + 3]); write('feather', Fm, fi, { aFlow: [f4, 4, true], aFx: [Fm.fx, 4] }, fs0); } console.timeEnd('feathers');
// ---- saddle cloth
{ const M = { pos: [], nor: [], uv: [], si: [], sw: [], flow: [] }, NX = 48, NZ = 20, sheet = (p) => sdBody(p), idx = [[], [], []], P = [];
  for (let i = 0; i <= NZ; i++) for (let j = 0; j <= NX; j++) { const u = j / NX * 2 - 1, v = i / NZ, an = u * CLOTH.a, z = mix(CLOTH.z0 - 0.012, CLOTH.z1 + 0.012, v) - 0.02 * Math.abs(u) ** 3 , c = [0, 1.3, z], d = [Math.sin(an), Math.cos(an), 0]; let lo = 0, hi = 0.5; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (sheet(V.mad(c, d, m)) > 0) hi = m; else lo = m; }
      const hem = Math.abs(u) ** 6, wr = 0.007 * noise3(u * 3.4, v * 1.3, 2) + 0.0035 * noise3(u * 9, v * 3, 5) + hem * 0.006 * Math.sin(v * 17 + u * 4) + 0.007 * Math.sin(v * Math.PI * 2.2 + u * 2) * Math.abs(u); P.push(V.mad(c, d, lo + 0.046 - 0.008 * Math.abs(u) ** 3 - 0.014 * (1 - ss(0, 0.14, v)) - 0.005 * ss(0.86, 1, v) + wr * 1.5 - 0.011 * (1 - ss(0, 0.05, Math.min(v, 1 - v))))); M.uv.push(j / NX, v); }
  const W = NX + 1, g = (i, j) => P[clamp(i, 0, NZ) * W + clamp(j, 0, NX)]; for (let i = 0; i <= NZ; i++) for (let j = 0; j <= NX; j++) { M.pos.push(...g(i, j)); M.nor.push(...V.norm(V.cross(V.sub(g(i + 1, j), g(i - 1, j)), V.sub(g(i, j + 1), g(i, j - 1))))); M.si.push(B.body, 0, 0, 0); M.sw.push(1, 0, 0, 0); const u = Math.abs(j / NX * 2 - 1); M.flow.push(ss(0.45, 1, u), i / NZ, 0, 0); }
  [1, 2, 4].forEach((st, L) => { for (let i = 0; i < NZ; i += st) for (let j = 0; j < NX; j += st) { const e = Math.min(NZ, i + st), f = Math.min(NX, j + st), q = (x, y) => x * W + y; idx[L].push(q(i, j), q(e, j), q(i, f), q(i, f), q(e, j), q(e, f)); } });
  // make the normals point outwards
  const m = (Math.floor(NZ / 2) * W + NX / 2) * 3; if (M.nor[m + 1] < 0) { for (let i = 0; i < M.nor.length; i++) M.nor[i] = -M.nor[i]; } const [q0, q1, q2] = idx[0].slice(0, 3).map((i) => P[i]); if (V.dot(V.cross(V.sub(q1, q0), V.sub(q2, q0)), V.sub(q0, [0, 1.3, q0[2]])) < 0) for (const L of idx) for (let i = 0; i < L.length; i += 3) [L[i + 1], L[i + 2]] = [L[i + 2], L[i + 1]];
  write('cloth', M, idx, { aCloth: [M.flow, 4] }); }
fs.writeFileSync(path.join(OUT, 'ostrich.bin'), Buffer.concat(chunks)); fs.writeFileSync(path.join(OUT, 'ostrich.json'), JSON.stringify(head)); console.log('bin', (off / 1e6).toFixed(2), 'MB');
if (!a.includes('--notex')) {
  const T = +arg('tex', 2048); if (!a.includes('--nofeathertex')) { console.time('feather tex'); await sharp(Buffer.from(featherAtlas(T)), { raw: { width: T, height: T, channels: 3 } }).webp({ quality: 88 }).toFile(path.join(OUT, 'ostrich_feather.webp')); console.timeEnd('feather tex'); }
  if (!a.includes('--noskintex')) { console.time('skin tex'); const s = skinAtlas(T); await sharp(Buffer.from(s.nr), { raw: { width: T, height: T, channels: 3 } }).webp({ quality: 90 }).toFile(path.join(OUT, 'ostrich_skin_nr.webp')); await sharp(Buffer.from(s.col), { raw: { width: T, height: T, channels: 3 } }).webp({ quality: 86 }).toFile(path.join(OUT, 'ostrich_skin_col.webp')); console.timeEnd('skin tex'); }
}
