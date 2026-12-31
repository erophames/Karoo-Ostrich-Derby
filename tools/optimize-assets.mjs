// Turns the raw scans (assets-src/polyhaven/models) into small GLBs with LODs in public/models/world.
//   node tools/optimize-assets.mjs [name ...]      then: node tools/optimize-bake.mjs (impostors, rock layers)
// Plants: every leaf is a separate island. Leaves are first thinned to a few triangles each, then whole leaves are dropped at random and the survivors grow, so the crown stays full.
// Vertex colour: r = ambient occlusion inside the crown, g = leaf (1) or wood (0), b = stiffness 0..1
import { NodeIO, Document } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'; import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer'; import sharp from 'sharp'; import fs from 'node:fs'; import { mulberry32, smoothstep, clamp } from '../shared/rng.js';
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const CAPE = process.argv.includes('--cape'); // node tools/optimize-assets.mjs --cape [name ...] : the Cape Town set, into public/models/capetown
const SRC = 'assets-src/polyhaven/models/', OUT = CAPE ? 'public/models/capetown/' : 'public/models/world/'; fs.mkdirSync(OUT, { recursive: true });
const plant = (nodes, lods, o = {}) => ({ kind: 'plant', nodes, lods, tex: 1024, ...o }), rock = (nodes, lods, o = {}) => ({ kind: 'rock', nodes, lods, tex: 1024, ...o });
export const ASSETS = CAPE ? {
  coast_rocks_05: rock(['coast'], [9000, 1800, 350], { keepOrigin: true }), coast_rocks_01: rock(['coast'], [16000, 4000, 900], { keepOrigin: true }), coast_rocks_02: rock(['coast'], [16000, 4000, 900], { keepOrigin: true }), coast_rocks_03: rock(['coast'], [14000, 3500, 800], { keepOrigin: true }),
  grass_medium_01: plant(['_a', '_b', '_c'], [1500, 400], { tex: 512 }),
} : {
  searsia_burchellii: plant(['medium', 'small'], [11000, 2600]), searsia_lucida: plant(['_b_', '_d_', '_e_', '_g_'], [8000, 1800]), wild_rooibos_bush: plant(['_a', '_b', '_c', '_d'], [4200, 1100]),
  othonna_cerarioides: plant(['_b', '_c', '_d', '_f'], [6500, 1500]), didelta_spinosa: plant(['medium', 'small'], [8000, 1800]), leipoldtia_schultzei: plant(['Medium', 'Small'], [7000, 1500]),
  cheiridopsis_succulent: plant(['_c_', '_e_', '_h_'], [3500, 800], { tex: 512, solid: true }), flower_gazania: plant(['_d_', '_h_', '_e_'], [1400, 400], { tex: 512 }),
  quiver_tree_01: plant(['quiver'], [26000, 5000], { solid: true }), quiver_tree_02: plant(['quiver'], [16000, 3500], { solid: true }),
  dead_quiver_branch_01: rock(['dead'], [2200, 400], { tex: 512 }), dead_quiver_trunk: rock(['dead'], [2600, 450], { tex: 512 }), dry_quiver_leaf: rock(['_a'], [500, 120], { tex: 256 }),
  namaqualand_boulder_02: rock(['b'], [5000, 900, 160]), namaqualand_boulder_03: rock(['b'], [5000, 900, 160]), namaqualand_boulder_04: rock(['b'], [5000, 900, 160]), namaqualand_boulder_05: rock(['b'], [3600, 700, 120]), namaqualand_boulder_06: rock(['b'], [3600, 700, 120]),
  namaqualand_boulders_01: rock(['_a', '_b'], [1800, 400, 80]), namaqualand_rocks_01: rock(['_a', '_b', '_c', '_d'], [700, 160, 40], { tex: 512 }), namaqualand_stones_01: rock(['_a', '_b', '_c', '_d', '_e'], [260, 70, 20], { tex: 512 }),
  namaqualand_cliff_01: rock(['d'], [12000, 2500, 500]), namaqualand_cliff_02: rock(['d'], [20000, 4000, 800]),
  old_tyre: rock(['old'], [2880, 600], { tex: 512, keepOrigin: true }), modular_electricity_poles: rock(['preset_02'], [14000, 2500, 420], { tex: 1024, merge: true }),
};
// ---------- textures: key out the black background, spread leaf colour into it
async function loadTex(img, size) { const { data } = await sharp(Buffer.from(img)).resize(size, size, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return data; }
function keyAlpha(rgb, S) {
  const bg = new Uint8Array(S * S), seen = new Uint8Array(S * S), a = Buffer.alloc(S * S, 255), dark = (i) => Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) < 20;
  for (let i = 0; i < S * S; i++) if (!seen[i] && dark(i)) { const st = [i], c = []; seen[i] = 1; while (st.length) { const p = st.pop(); c.push(p); const x = p % S, y = (p / S) | 0; for (const q of [x ? p - 1 : -1, x < S - 1 ? p + 1 : -1, y ? p - S : -1, y < S - 1 ? p + S : -1]) if (q >= 0 && !seen[q] && dark(q)) { seen[q] = 1; st.push(q); } } if (c.length > S * S * 0.0004) for (const p of c) bg[p] = 1; }
  let any = 0; for (let i = 0; i < S * S; i++) if (bg[i]) { a[i] = 0; any++; }
  // push colour outwards
  let cur = Uint8Array.from(bg, (v) => 1 - v); const erode = cur.slice(); for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { const p = y * S + x; if (cur[p] && !(cur[p - 1] && cur[p + 1] && cur[p - S] && cur[p + S])) erode[p] = 0; } cur = erode;
  for (let k = 0; k < 48 && any; k++) { const nx = cur.slice(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const p = y * S + x; if (cur[p]) continue; let r = 0, g = 0, b = 0, n = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const q = Y * S + X; if (cur[q]) { r += rgb[q * 3]; g += rgb[q * 3 + 1]; b += rgb[q * 3 + 2]; n++; } } if (n) { rgb[p * 3] = r / n; rgb[p * 3 + 1] = g / n; rgb[p * 3 + 2] = b / n; nx[p] = 1; } } cur = nx; }
  return { a, any };
}
// ---------- geometry
function readNode(node) { // world space, one entry per primitive
  const out = [], M = node.getWorldMatrix(), tp = (v, w) => [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12] * w, M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13] * w, M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14] * w];
  for (const p of node.getMesh().listPrimitives()) {
    const P = p.getAttribute('POSITION'), Nn = p.getAttribute('NORMAL'), U = p.getAttribute('TEXCOORD_0'), n = P.getCount(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), v = [];
    for (let i = 0; i < n; i++) { const a = tp(P.getElement(i, v), 1); pos.set(a, i * 3); const b = tp(Nn.getElement(i, v), 0), l = Math.hypot(...b) || 1; nor.set(b.map((q) => q / l), i * 3); U.getElement(i, v); uv[i * 2] = v[0]; uv[i * 2 + 1] = v[1]; }
    out.push({ pos, nor, uv, idx: Uint32Array.from(p.getIndices().getArray()), mat: p.getMaterial() });
  } return out;
}
const cat = (list) => { let nv = 0, ni = 0; for (const g of list) { nv += g.pos.length / 3; ni += g.idx.length; } const o = { pos: new Float32Array(nv * 3), nor: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), col: new Float32Array(nv * 4).fill(1), idx: new Uint32Array(ni) }; let a = 0, b = 0; for (const g of list) { o.pos.set(g.pos, a * 3); o.nor.set(g.nor, a * 3); o.uv.set(g.uv, a * 2); if (g.col) o.col.set(g.col, a * 4); for (let i = 0; i < g.idx.length; i++) o.idx[b + i] = g.idx[i] + a; a += g.pos.length / 3; b += g.idx.length; } return o; };
function compact(g) { const [remap, n] = MeshoptEncoder.reorderMesh(g.idx, true, false), pick = (a, c) => { const o = new Float32Array(n * c); for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < c; k++) o[remap[i] * c + k] = a[i * c + k]; return o; }; return { pos: pick(g.pos, 3), nor: pick(g.nor, 3), uv: pick(g.uv, 2), col: g.col ? pick(g.col, 4) : undefined, idx: g.idx }; } // reorderMesh rewrites idx in place
function simplify(g, tris, { err = 1, lock = false, prune = false } = {}) {
  const target = Math.max(1, Math.round(tris)) * 3; if (g.idx.length <= target) return { ...g, idx: g.idx.slice() };
  const at = new Float32Array((g.pos.length / 3) * 5); for (let i = 0; i < g.pos.length / 3; i++) { at.set(g.nor.subarray(i * 3, i * 3 + 3), i * 5); at[i * 5 + 3] = g.uv[i * 2]; at[i * 5 + 4] = g.uv[i * 2 + 1]; }
  let [idx] = MeshoptSimplifier.simplifyWithAttributes(g.idx, g.pos, 3, at, 5, [0.3, 0.3, 0.3, 0.6, 0.6], null, target, err, [...(lock ? ['LockBorder'] : []), ...(prune ? ['Prune'] : [])]);
  if (idx.length > target * 1.25) { const r = MeshoptSimplifier.simplifyWithAttributes(g.idx, g.pos, 3, at, 5, [0.05, 0.05, 0.05, 0.05, 0.05], null, target, err, ['Permissive']); if (r[0].length < idx.length) idx = r[0]; }
  return { ...g, idx };
}
function islands(g) { // union find over welded positions
  const n = g.pos.length / 3, par = new Int32Array(n).map((_, i) => i), find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, m = new Map();
  for (let i = 0; i < n; i++) { const k = Math.round(g.pos[i * 3] * 5e4) + '_' + Math.round(g.pos[i * 3 + 1] * 5e4) + '_' + Math.round(g.pos[i * 3 + 2] * 5e4), o = m.get(k); if (o === undefined) m.set(k, i); else par[find(i)] = find(o); }
  for (let t = 0; t < g.idx.length; t += 3) { const a = find(g.idx[t]), b = find(g.idx[t + 1]), c = find(g.idx[t + 2]); par[a] = b; par[find(c)] = find(b); }
  const by = new Map(); for (let t = 0; t < g.idx.length; t += 3) { const r = find(g.idx[t]); (by.get(r) || by.set(r, []).get(r)).push(g.idx[t], g.idx[t + 1], g.idx[t + 2]); }
  return [...by.values()].map((idx) => { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const i of idx) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], g.pos[i * 3 + k]); hi[k] = Math.max(hi[k], g.pos[i * 3 + k]); } return { idx, lo, hi, size: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) }; });
}
function thin(g, tris, rnd, maxGrow = 1.9) { // keep random islands, grow survivors about their own centre
  const total = g.idx.length / 3; if (total <= tris) return g; const isl = islands(g), keep = tris / total, out = [], pos = g.pos.slice(), grow = Math.min(maxGrow, Math.sqrt(1 / keep));
  for (const s of isl) s.r = rnd() / Math.pow(s.size + 1e-4, 0.35); isl.sort((a, b) => a.r - b.r); let n = 0; // larger leaves survive a bit more often
  for (const s of isl) { if (n + s.idx.length / 3 > tris) continue; n += s.idx.length / 3; const c = [0, 1, 2].map((k) => (s.lo[k] + s.hi[k]) / 2), done = new Set(); for (const i of s.idx) { out.push(i); if (done.has(i)) continue; done.add(i); for (let k = 0; k < 3; k++) pos[i * 3 + k] = c[k] + (g.pos[i * 3 + k] - c[k]) * grow; } }
  return { ...g, pos, idx: Uint32Array.from(out) };
}
function shade(g, H, R, leaf, solid) { // crown occlusion: dark low and deep inside, light at the shell
  const n = g.pos.length / 3; g.col = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const y = clamp(g.pos[i * 3 + 1] / H, 0, 1), r = Math.hypot(g.pos[i * 3], g.pos[i * 3 + 2]) / R, sh = Math.hypot(r, (y - 0.25) * 1.25); const ao = solid ? 0.35 + 0.65 * smoothstep(-0.02, 0.35, y) : clamp(0.28 + 0.85 * smoothstep(0.1, 1, sh) * (0.5 + 0.5 * smoothstep(0, 0.35, y)), 0, 1); g.col.set([ao, leaf, solid ? 0 : clamp(y, 0, 1), 1], i * 4); } return g;
}
async function build(name) {
  const cfg = ASSETS[name], src = await io.read(fs.existsSync(`${SRC}${name}/${name}.gltf`) ? `${SRC}${name}/${name}.gltf` : `${SRC}${name}/${name}_1k.gltf`), rnd = mulberry32(name.length * 977), doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(name), S = cfg.tex; doc.createExtension(EXTTextureWebP).setRequired(true);
  // distinct texture sets become columns of one atlas
  const mats = [], setOf = new Map(); for (const m of src.getRoot().listMaterials()) { const key = m.getBaseColorTexture().getURI(); let i = mats.findIndex((q) => q.key === key); if (i < 0) { i = mats.length; mats.push({ key, m }); } setOf.set(m, i); }
  const K = mats.length, rgba = [], nrm = []; let hasA = false;
  for (const { m } of mats) { const d = await loadTex(m.getBaseColorTexture().getImage(), S), key = cfg.kind === 'plant' ? keyAlpha(d, S) : { a: Buffer.alloc(S * S, 255), any: 0 }; hasA ||= key.any > 0; const o = Buffer.alloc(S * S * 4); for (let i = 0; i < S * S; i++) { o[i * 4] = d[i * 3]; o[i * 4 + 1] = d[i * 3 + 1]; o[i * 4 + 2] = d[i * 3 + 2]; o[i * 4 + 3] = key.a[i]; } rgba.push(o); nrm.push(await loadTex(m.getNormalTexture().getImage(), S)); }
  const comp = async (list, ch) => sharp({ create: { width: S * K, height: S, channels: ch, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(await Promise.all(list.map(async (d, i) => ({ input: await sharp(d, { raw: { width: S, height: S, channels: ch } }).png().toBuffer(), left: i * S, top: 0 })))).png().toBuffer();
  const col = await sharp(await comp(rgba, 4)).webp({ quality: 84, alphaQuality: 90, exact: true, effort: 5 }).toBuffer(), nor = await sharp(await comp(nrm, 3)).resize(cfg.kind === 'plant' ? (S * K) / 2 : S * K).webp({ quality: 82, smartSubsample: true, effort: 5 }).toBuffer();
  const mat = doc.createMaterial(name).setBaseColorTexture(doc.createTexture('c').setImage(col).setMimeType('image/webp')).setNormalTexture(doc.createTexture('n').setImage(nor).setMimeType('image/webp')).setRoughnessFactor(cfg.kind === 'plant' ? 0.75 : 0.95).setMetallicFactor(0).setDoubleSided(cfg.kind === 'plant'); if (hasA) mat.setAlphaMode('MASK').setAlphaCutoff(0.5);
  const all = src.getRoot().listNodes().filter((n) => n.getMesh()), groups = cfg.merge ? [cfg.nodes.flatMap((q) => all.filter((n) => n.getName().includes(q)))] : cfg.nodes.map((q) => [all.find((n) => n.getName().replace(name, name.startsWith('quiver') || name.startsWith('dead') || name.startsWith('old') || q.length < 2 ? name : '').includes(q)) || all[0]]);
  let vi = 0; for (const nodes of groups) {
    let parts = nodes.flatMap(readNode); for (const g of parts) { const k = setOf.get(g.mat); if (K > 1) for (let i = 0; i < g.uv.length; i += 2) g.uv[i] = (clamp(g.uv[i], 0, 1) + k) / K; }
    // stand it on its foot
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const g of parts) for (let i = 0; i < g.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], g.pos[i]); hi[i % 3] = Math.max(hi[i % 3], g.pos[i]); }
    let cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2; if (cfg.kind === 'plant') { let sx = 0, sz = 0, n = 0; for (const g of parts) for (let i = 0; i < g.pos.length; i += 3) if (g.pos[i + 1] < lo[1] + (hi[1] - lo[1]) * 0.08) { sx += g.pos[i]; sz += g.pos[i + 2]; n++; } cx = sx / n; cz = sz / n; }
    if (!cfg.keepOrigin) for (const g of parts) for (let i = 0; i < g.pos.length; i += 3) { g.pos[i] -= cx; g.pos[i + 2] -= cz; if (cfg.kind === 'rock' && !cfg.merge) g.pos[i + 1] -= lo[1]; }
    const H = hi[1] - Math.max(0, lo[1]), R = Math.max(hi[0] - lo[0], hi[2] - lo[2]) / 2, info = [];
    // plants: split wood (few big islands) from leaves (many small ones)
    let wood = [], leaf = []; if (cfg.kind === 'plant' && !cfg.solid) for (const g of parts) { const isl = islands(g), w = [], l = []; for (const s of isl) (s.size > 0.33 * H || isl.length < 6 ? w : l).push(...s.idx); if (w.length) wood.push(compact({ ...g, idx: Uint32Array.from(w) })); if (l.length) leaf.push(compact({ ...g, idx: Uint32Array.from(l) })); } else wood = parts.map((g) => compact(g));
    wood = wood.length ? cat(wood) : null; leaf = leaf.length ? cat(leaf) : null; const nLeaf = leaf ? islands(leaf).length : 0;
    cfg.lods.forEach((full, li) => {
      const T = vi === 0 || cfg.kind === 'rock' ? full : full * clamp(H * R / (build.h0 || H * R), 0.35, 1), list = [];
      if (leaf) { const wt = wood ? Math.min(wood.idx.length / 3, T * 0.22) : 0, lt = T - wt, per = li ? 2.6 : 5; let l = simplify(leaf, Math.max(lt, Math.min(leaf.idx.length / 3, nLeaf * per)), { err: 1 }); l = thin(l, lt, rnd, li ? 2.6 : 1.8); list.push(shade(compact(l), H, R, 1)); if (wood) list.push(shade(compact(thin(simplify(wood, wt, { prune: true }), wt * 1.3, rnd, 1)), H, R, 0)); }
      else { let g = simplify(wood, T, { prune: cfg.kind === 'plant' && !li }); if (g.idx.length < T * 1.2) { const e = simplify(wood, T, { err: 0.4 }); if (e.idx.length > g.idx.length) g = e; } if (g.idx.length / 3 > T * 1.3) g = thin(g, T, rnd, 1.6); g = compact(g); if (cfg.kind === 'plant') shade(g, H, R, name.startsWith('quiver') ? 0.25 : 0.5, true); list.push(g); }
      const g = cat(list), n = g.pos.length / 3, acc = (type, a, norm) => doc.createAccessor().setType(type).setArray(a).setNormalized(!!norm).setBuffer(buf), prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', g.pos)).setAttribute('NORMAL', acc('VEC3', g.nor)).setAttribute('TEXCOORD_0', acc('VEC2', g.uv)).setIndices(acc('SCALAR', n < 65536 ? Uint16Array.from(g.idx) : g.idx)).setMaterial(mat);
      if (cfg.kind === 'plant') prim.setAttribute('COLOR_0', acc('VEC4', Uint8Array.from(g.col, (v) => clamp(v, 0, 1) * 255), true));
      scene.addChild(doc.createNode(`v${vi}_LOD${li}`).setMesh(doc.createMesh().addPrimitive(prim))); info.push(g.idx.length / 3);
    }); if (vi === 0) build.h0 = H * R;
    console.log(`  ${name} v${vi} ${nodes[0].getName()} leaves ${nLeaf} H ${H.toFixed(2)} R ${R.toFixed(2)} tris ${info.join(' / ')}`); vi++;
  }
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeTexcoord: 13 })); await io.write(`${OUT}${name}.glb`, doc); console.log(name, (fs.statSync(`${OUT}${name}.glb`).size / 1e6).toFixed(2), 'MB');
}
// Bushman grass: real curved blades and feathery seed heads, straw coloured. No scan of dry tufts was available.
async function buildGrass() {
  const name = 'dry_grass', doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(name), rnd = mulberry32(5), W = 128, H = 256; doc.createExtension(EXTTextureWebP).setRequired(true);
  const px = Buffer.alloc(W * H * 4, 255), nx = Buffer.alloc(W * H * 3), pal = [[196, 163, 104], [178, 146, 96], [205, 180, 128], [150, 128, 92], [167, 150, 98], [214, 196, 160], [140, 112, 78], [188, 152, 88]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = pal[(x / 16) | 0], v = y / H, f = 0.78 + 0.3 * smoothstep(1, 0.2, v) + 0.09 * Math.sin(x * 2.4) + (rnd() - 0.5) * 0.09, q = (y * W + x) * 4; for (let k = 0; k < 3; k++) px[q + k] = clamp(c[k] * f * (k === 2 ? 0.95 : 1), 0, 255); const t = ((x % 16) - 7.5) / 8; nx[(y * W + x) * 3] = 127 + t * 90; nx[(y * W + x) * 3 + 1] = 127; nx[(y * W + x) * 3 + 2] = 230; }
  const mat = doc.createMaterial(name).setBaseColorTexture(doc.createTexture('c').setImage(await sharp(px, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90 }).toBuffer()).setMimeType('image/webp')).setNormalTexture(doc.createTexture('n').setImage(await sharp(nx, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 90 }).toBuffer()).setMimeType('image/webp')).setRoughnessFactor(0.7).setMetallicFactor(0).setDoubleSided(true).setAlphaMode('MASK');
  const KIND = [{ n: 95, h: 0.34, r: 0.05, lean: 0.75, w: 0.0036, head: 0 }, { n: 80, h: 0.52, r: 0.045, lean: 0.55, w: 0.0034, head: 0.4 }, { n: 60, h: 0.16, r: 0.04, lean: 1.0, w: 0.0034, head: 0 }];
  KIND.forEach((K, vi) => [1, 0.3].forEach((q, li) => {
    const r = mulberry32(40 + vi), P = [], N = [], U = [], C = [], I = [], n = Math.round(K.n * q), grow = li ? 1.9 : 1, q0 = 0;
    const strip = (o, d, len, w, droop, col, v0, v1, stiff, S = li ? 2 : 4) => { const b = P.length / 3; let p = o.slice(), dir = d.slice(); const side = [d[2], 0, -d[0]], sl = Math.hypot(...side) || 1; for (let s = 0; s <= S; s++) { const t = s / S, ww = w * (1 - t * t * 0.92), h = p[1]; for (const e of [-1, 1]) { P.push(p[0] + side[0] / sl * ww * e, p[1], p[2] + side[2] / sl * ww * e); N.push(dir[0] * 0.3, 0.75, dir[2] * 0.3); U.push((col * 16 + 8 + e * 6.5) / W, 1 - (v0 + (v1 - v0) * t)); C.push(clamp(0.3 + h * 4.5, 0, 1), 1, clamp(h * 1.8 * stiff, 0, 1), 1); } if (s < S) { const a = b + s * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } const st = len / S; p = [p[0] + dir[0] * st, p[1] + dir[1] * st, p[2] + dir[2] * st]; dir[1] -= droop / S; const l = Math.hypot(...dir); dir = dir.map((v) => v / l); } return p; };
    for (let i = 0; i < n; i++) { const a = r() * 6.283, rr = Math.sqrt(r()) * K.r, ln = (0.12 + r() * 0.88) * K.lean, a2 = a + (r() - 0.5) * 1.2, d = [Math.sin(a2) * ln, 1, Math.cos(a2) * ln], l = Math.hypot(...d), len = K.h * (0.5 + r() * 0.6), col = (r() * 8) | 0, tip = strip([Math.sin(a) * rr, -0.02, Math.cos(a) * rr], d.map((v) => v / l), len, K.w * grow, 0.5 + r() * 0.9, col, 0, 1, 1);
      if (r() < K.head) for (let k = 0; k < (li ? 2 : 7); k++) { const b = r() * 6.283; strip([tip[0], tip[1] - k * 0.011, tip[2]], [Math.sin(b) * 0.6, 0.7, Math.cos(b) * 0.6], 0.035 * (li ? 1.6 : 1), 0.0016 * grow, 0.8, 5, 0.5, 1, 1, 1); } }
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]); N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    const acc = (t, a, nm) => doc.createAccessor().setType(t).setArray(a).setNormalized(!!nm).setBuffer(buf); scene.addChild(doc.createNode(`v${vi}_LOD${li}`).setMesh(doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', acc('VEC3', Float32Array.from(P))).setAttribute('NORMAL', acc('VEC3', Float32Array.from(N))).setAttribute('TEXCOORD_0', acc('VEC2', Float32Array.from(U))).setAttribute('COLOR_0', acc('VEC4', Uint8Array.from(C, (v) => v * 255), true)).setIndices(acc('SCALAR', Uint16Array.from(I))).setMaterial(mat))));
    console.log(`  ${name} v${vi} LOD${li} tris ${I.length / 3}`);
  }));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeTexcoord: 13 })); await io.write(`${OUT}${name}.glb`, doc);
}
const only = process.argv.slice(2).filter((v) => v !== '--cape'); for (const n of only.length ? only : [...(CAPE ? [] : ['dry_grass']), ...Object.keys(ASSETS)]) { build.h0 = 0; await (n === 'dry_grass' ? buildGrass() : build(n)); }
