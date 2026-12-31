// The veld: about half a million plants and stones in 32 m cells. Each frame the visible cells are copied into one instance buffer per species and LOD.
import * as THREE from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { TYPES, CELL, signature, cellList } from './species.js'; import { meshMaterial, impostorMaterial, commonUniforms } from './plantMaterial.js';
const Q = { low: 0.55, medium: 0.8, high: 1, ultra: 1.35 };
export const modelLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
export function plainGeometry(mesh, keepColor) { // quantised glTF -> float, node transform baked in
  const g = new THREE.BufferGeometry(), s = mesh.geometry; mesh.updateWorldMatrix(true, false); for (const k of ['position', 'normal', 'uv', 'color']) { const a = s.attributes[k]; if (!a || (k === 'color' && !keepColor)) continue; if (k === 'color') { const c = new Uint8Array(a.count * 4); for (let i = 0; i < a.count * 4; i++) c[i] = Math.round(a.getComponent((i / 4) | 0, i % 4) * 255); g.setAttribute(k, new THREE.BufferAttribute(c, 4, true)); continue; } const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); }
  g.setIndex(s.index.clone()); g.applyMatrix4(mesh.matrixWorld); return g;
}
export async function createScatter(ctx) {
  const { scene, track } = ctx, k = Q[ctx.quality] || 1, U = commonUniforms(ctx), aniso = Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy());
  const SHADOW_REACH = 95, names = [...new Set(TYPES.map((t) => t.asset))], group = new THREE.Group(); group.name = 'scatter'; scene.add(group);
  const texL = new THREE.TextureLoader(), placing = load(ctx.heights).then((c) => c || place(track));
  const [gltfs, meta, alb, nor] = await Promise.all([Promise.all(names.map((n) => modelLoader.loadAsync(`/models/world/${n}.glb`))), fetch('/tex/ground/plants.json').then((r) => r.json()), texL.loadAsync('/tex/ground/plants_alb.webp'), texL.loadAsync('/tex/ground/plants_nor.webp')]);
  alb.colorSpace = THREE.SRGBColorSpace; alb.anisotropy = nor.anisotropy = aniso; const lib = Object.fromEntries(names.map((n, i) => [n, gltfs[i].scene]));
  // --- one Bin per species and LOD, plus one for all billboards
  class Bin { constructor(geo, mats, wide) { this.wide = wide; this.cap = 0; this.n = 0; this.g = new THREE.InstancedBufferGeometry(); this.g.index = geo.index; for (const a in geo.attributes) this.g.setAttribute(a, geo.attributes[a]); this.mesh = new THREE.Mesh(this.g, mats.material); this.mesh.customDepthMaterial = mats.depth; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.receiveShadow = true; group.add(this.mesh); this.nS = 0; this.mesh.onBeforeShadow = () => { this.g.instanceCount = this.nS; }; this.mesh.onAfterShadow = () => { this.g.instanceCount = this.n; }; this.grow(wide ? 65536 : 512); }
    grow(n) { let c = Math.max(256, this.cap); while (c < n) c *= 2; if (c === this.cap) return; const old = this.A, ob = this.B, oc = this.C; this.cap = c; this.A = new Float32Array(c * 4); this.B = new Uint8Array(c * 4); if (old) { this.A.set(old); this.B.set(ob); } if (this.wide) { this.C = new Uint8Array(c * 4); if (oc) this.C.set(oc); }
      this.g.dispose(); const at = (nm, a, nz) => { const b = new THREE.InstancedBufferAttribute(a, 4, nz); b.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(nm, b); return b; }; this.a = at('iA', this.A, false); this.b = at('iB', this.B, true); if (this.wide) this.c = at('iC', this.C, true); }
    one(src, i) { if (this.n === this.cap) this.grow(this.n + 1); const o = this.n++ * 4, p = i * 4; for (let k = 0; k < 4; k++) { this.A[o + k] = src.A[p + k]; this.B[o + k] = src.B[p + k]; if (this.wide) this.C[o + k] = src.C[p + k]; } }
    // casters close enough to matter sit first in the buffer, so the shadow pass draws only them
    near1(src, i) { this.one(src, i); const a = this.nS++ * 4, b = (this.n - 1) * 4; if (a !== b) for (let k = 0; k < 4; k++) { let t = this.A[a + k]; this.A[a + k] = this.A[b + k]; this.A[b + k] = t; t = this.B[a + k]; this.B[a + k] = this.B[b + k]; this.B[b + k] = t; } }
    push(src, s, e) { const m = e - s; if (this.n + m > this.cap) this.grow(this.n + m); this.A.set(src.A.subarray(s * 4, e * 4), this.n * 4); this.B.set(src.B.subarray(s * 4, e * 4), this.n * 4); if (this.wide) this.C.set(src.C.subarray(s * 4, e * 4), this.n * 4); this.n += m; }
    flush() { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; for (const [b] of [[this.a], [this.b], [this.c]]) if (b && this.n) { b.clearUpdateRanges(); b.addUpdateRange(0, this.n * 4); b.needsUpdate = true; } } }
  const bins = TYPES.map((t) => { const root = lib[t.asset], out = [], K = 3; for (let l = 0; l < K; l++) { const node = root.getObjectByName(`v${t.v}_LOD${l}`); if (!node) break; let mesh = null; node.traverse((o) => { if (o.isMesh) mesh ||= o; }); out.push(mesh); }
    const D = [t.lod[0] * k, t.lod[1] * k, t.end * k], near = [0, ...D], last = out.length - 1; t.far = D[2]; t.D = D;
    return out.map((mesh, l) => { const src = mesh.material; for (const x of [src.map, src.normalMap]) if (x) x.anisotropy = aniso; const n0 = near[l], n1 = l === last && !t.imp ? D[2] : near[l + 1], geo = plainGeometry(mesh, t.plant), b = new Bin(t.flat && t.asset.includes('trunk') ? geo.rotateZ(Math.PI / 2 - 0.06).translate(1, 0.13, 0) : geo, meshMaterial(ctx, { type: t, src, lod: new THREE.Vector4(n0, n1, l === last && !t.imp ? 0.8 : 0.86, 0), normalMap: l === 0 || (!t.plant && l === 1) })); b.mesh.name = `${t.asset} v${t.v} LOD${l}`;
      b.near = n0; b.end = n1; b.mesh.renderOrder = 1 + l * 0.5; b.cast = !t.shadowless && !t.imp && l === last; b.mesh.castShadow = b.cast; if (b.cast) { t.reach = Math.min(SHADOW_REACH, D[2], Math.max(16, t.r * 110)); b.mesh.frustumCulled = true; b.mesh.boundingSphere = new THREE.Sphere(U.uEye.value, t.reach + t.r * 2); } return b; }); });
  for (const t of TYPES) t.lodK = [t.lod[0] * k, t.lod[1] * k];
  const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); quad.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(12).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); quad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8), 2)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const imp = new Bin(quad, impostorMaterial(ctx, { alb, nor, types: TYPES.map((t) => ({ ...t, lod: t.lodK })), meta }), true); imp.mesh.name = 'plant billboards'; imp.mesh.castShadow = true; imp.mesh.renderOrder = 3;
  // --- cells
  // every plant has its own last distance, and each run is sorted by it: far cells draw only the first part of a run, so the veld thins out without steps
  const cells = await placing; let total = 0; const canopyDone = canopyMap(ctx, cells);
  for (const c of cells) { let far = 0; const { A, B, C } = c; for (const r of c.runs) { const T = TYPES[r.t], m = r.e - r.s; total += m; const end = new Float32Array(m), ord = Array.from({ length: m }, (_, i) => i); for (let i = 0; i < m; i++) { const q = (r.s + i) * 4, u = ((B[q] * 7 + B[q + 3] * 13 + B[q + 1]) % 256) / 255; end[i] = Math.min(1000, T.far * (0.35 + 0.65 * A[q + 3]) * (T.imp ? 0.22 + 0.78 * u * u : 0.6 + 0.4 * u)); } ord.sort((p, q) => end[q] - end[p]); const a = A.slice(r.s * 4, r.e * 4), b = B.slice(r.s * 4, r.e * 4); r.end = new Float32Array(m); ord.forEach((o, i) => { const q = (r.s + i) * 4; for (let k = 0; k < 4; k++) { A[q + k] = a[o * 4 + k]; B[q + k] = b[o * 4 + k]; } C[q] = r.t; C[q + 1] = Math.max(1, Math.round(end[o] / 1000 * 255)); r.end[i] = end[o]; }); far = Math.max(far, r.end[0]); } c.far = far; }
  const canopy = canopyDone; ctx.systems.terrain?.materials.setCanopy?.(canopy);
  console.log(`[scatter] ${total} things in ${cells.length} cells`);
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), sp = new THREE.Sphere(new THREE.Vector3(), CELL * 0.72 + 4), view = new THREE.Matrix4(); let lastKey = '';
  const vis = [];
  function update() {
    const cam = ctx.camera; cam.updateMatrixWorld(); U.uEye.value.setFromMatrixPosition(cam.matrixWorld); const e = U.uEye.value;
    const key = `${(e.x * 2) | 0},${(e.y * 2) | 0},${(e.z * 2) | 0},${cam.quaternion.toArray().map((v) => (v * 90) | 0)},${cam.fov | 0}`; if (key === lastKey) return; lastKey = key;
    view.copy(cam.matrixWorld).invert(); fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, view)); for (const l of bins) for (const b of l) b.n = b.nS = 0; imp.n = 0;
    const m = cam.matrixWorld.elements, rx = m[0], ry = m[1], rz = m[2], fx = -m[8], fy = -m[9], fz = -m[10], tanH = Math.tan(cam.fov * Math.PI / 360) * cam.aspect;
    vis.length = 0; for (const c of cells) {
      const dx = c.x - e.x, dz = c.z - e.z, d = Math.sqrt(dx * dx + dz * dz), d0 = Math.max(0, d - CELL * 0.71); if (d0 > c.far) continue;
      sp.center.set(c.x, c.y, c.z); sp.radius = CELL * 0.72 + 4 + c.h; c.seen = fr.intersectsSphere(sp); if (!c.seen && d0 > 26) continue; c.d0 = d0; vis.push(c); // near cells stay: their shadows may enter the view
    }
    vis.sort((a, b) => a.d0 - b.d0); let shadowing = true;
    for (const c of vis) { const { d0, seen } = c;
      if (shadowing && d0 > SHADOW_REACH) { shadowing = false; imp.nS = imp.n; }
      for (const r of c.runs) {
        if (d0 > r.end[0]) continue; const T = TYPES[r.t], bl = bins[r.t], kMax = 0.35 + 0.65 * r.max; let hi = r.e - r.s; if (r.end[hi - 1] < d0) { let lo = 0; while (lo < hi) { const m = (lo + hi) >> 1; if (r.end[m] >= d0) lo = m + 1; else hi = m; } }
        if (!(d0 < T.reach) && (d0 / kMax > T.D[1] * 1.1 || bl.length === 1)) { if (seen) (T.imp ? imp : bl[bl.length - 1]).push(c, r.s, r.s + hi); continue; }
        for (let i = r.s; i < r.s + hi; i++) { // near cell: decide per plant
          const x = c.A[i * 4] - e.x, y = c.A[i * 4 + 1] - e.y, z = c.A[i * 4 + 2] - e.z, sc = c.A[i * 4 + 3], D = Math.sqrt(x * x + y * y + z * z), L = D / (0.35 + 0.65 * sc), rad = T.r * sc * 2.2 + 0.4, dep = x * fx + y * fy + z * fz, front = dep > -rad && Math.abs(x * rx + y * ry + z * rz) < (dep + rad) * tanH + rad * 1.6;
          if (!front && D > 30) continue;
          for (const b of bl) if (L < b.end * 1.1 && (b.cast || (front && L > b.near * 0.85))) { if (b.cast && D < T.reach) b.near1(c, i); else if (front) b.one(c, i); }
          if (T.imp) imp.one(c, i); // near plants are here too: the billboard throws their shadow
        }
      }
    }
    if (shadowing) imp.nS = imp.n;
    for (const l of bins) for (const b of l) b.flush(); imp.flush();
  }
  return { group, bins, imp, cells, canopy, update, dispose() { scene.remove(group); } };
}
// Positions come from a baked file (tools/optimize-scatter.mjs). If the heights or species changed since, they are placed again in workers.
async function load(H) {
  try { const r = await fetch('/models/world/scatter.bin'); if (!r.ok) return null; const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))); if (head.sig !== signature(H)) { console.warn('[scatter] scatter.bin is stale, run: node tools/optimize-scatter.mjs'); return null; }
    let o = Math.ceil((4 + n) / 4) * 4; const N = head.n, X = new Uint16Array(b, o, N), Z = new Uint16Array(b, o + N * 2, N), Y = new Uint16Array(b, o + N * 4, N), B8 = new Uint8Array(b, o + N * 6, N * 5); let k = 0;
    return head.cells.map(([a, c, y0, runs]) => { let m = 0; for (const q of runs) m += q[1]; const A = new Float32Array(m * 4), B = new Uint8Array(m * 4), C = new Uint8Array(m * 4), R = []; let i = 0, hi = -1e9; for (const [t, cnt] of runs) { const run = { t, s: i, e: i + cnt, min: 9, max: 0 }; for (let e = i + cnt; i < e; i++, k++) { const y = y0 + Y[k] * 0.002, sc = B8[k * 5] / 64; A[i * 4] = (a + X[k] / 65535) * CELL; A[i * 4 + 1] = y; A[i * 4 + 2] = (c + Z[k] / 65535) * CELL; A[i * 4 + 3] = sc; B[i * 4] = B8[k * 5 + 1]; B[i * 4 + 1] = B8[k * 5 + 2]; B[i * 4 + 2] = B8[k * 5 + 3]; B[i * 4 + 3] = B8[k * 5 + 4]; if (y > hi) hi = y; if (sc < run.min) run.min = sc; if (sc > run.max) run.max = sc; } R.push(run); }
      return { x: (a + 0.5) * CELL, z: (c + 0.5) * CELL, y: (y0 + hi) / 2, h: (hi - y0) / 2, A, B, C, runs: R }; });
  } catch (e) { console.warn('[scatter] no baked file', e); return null; }
}
async function place(track) {
  const jobs = cellList(track);
  const packs = []; for (let i = 0; i < jobs.length; i += 24) packs.push({ i, cells: jobs.slice(i, i + 24) }); const out = [], W = Math.min(6, Math.max(2, (navigator.hardwareConcurrency || 4) - 2)); let left = packs.length;
  await new Promise((done, fail) => { for (let w = 0; w < W; w++) { const wk = new Worker(new URL('./scatterWorker.js', import.meta.url), { type: 'module' }), go = () => { const p = packs.shift(); if (p) wk.postMessage(p); else wk.terminate(); }; wk.onerror = (e) => fail(new Error('scatter worker: ' + e.message)); wk.onmessage = ({ data }) => { data.r.forEach((r, i) => { if (r.length) out.push(unpack(data.cells[i], r)); }); if (!--left) done(); go(); }; go(); } });
  return out;
}
function unpack([a, b], r) { // sort by species so each species is one run
  const n = r.length / 9, idx = [...Array(n).keys()].sort((p, q) => r[p * 9] - r[q * 9]), A = new Float32Array(n * 4), B = new Uint8Array(n * 4), C = new Uint8Array(n * 4), runs = []; let y0 = 1e9, y1 = -1e9;
  idx.forEach((s, i) => { const o = s * 9; A.set(r.subarray(o + 1, o + 5), i * 4); for (let k = 0; k < 4; k++) B[i * 4 + k] = r[o + 5 + k]; y0 = Math.min(y0, r[o + 2]); y1 = Math.max(y1, r[o + 2]); const t = r[o], sc = r[o + 4]; let c = runs[runs.length - 1]; if (!c || c.t !== t) runs.push(c = { t, s: i, e: i, min: 9, max: 0 }); c.e = i + 1; c.min = Math.min(c.min, sc); c.max = Math.max(c.max, sc); });
  return { x: (a + 0.5) * CELL, z: (b + 0.5) * CELL, y: (y0 + y1) / 2, h: (y1 - y0) / 2, A, B, C, runs };
}
// Top view of the vegetation: R = bush shade, G = straw. The ground uses it for contact shade, litter, and for the look of the veld beyond the last instance.
function canopyMap(ctx, cells) {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const c of cells) { x0 = Math.min(x0, c.x - CELL / 2); z0 = Math.min(z0, c.z - CELL / 2); x1 = Math.max(x1, c.x + CELL / 2); z1 = Math.max(z1, c.z + CELL / 2); }
  const t = 0.5, W = Math.ceil((x1 - x0) / t), H = Math.ceil((z1 - z0) / t), d = new Uint8Array(W * H * 2);
  for (const c of cells) for (const r of c.runs) { const T = TYPES[r.t], ch = T.sway > 1.5 ? 1 : 0; if (T.r < 0.12 && !T.plant) continue; for (let i = r.s; i < r.e; i++) { const R = T.r * c.A[i * 4 + 3], rad = Math.max(0.55, R * 1.35), px = (c.A[i * 4] - x0) / t - 0.5, pz = (c.A[i * 4 + 2] - z0) / t - 0.5, q = rad / t, pk = Math.min(1, 0.35 + R * 1.3) * (T.plant ? 1 : 0.8) * 255;
    for (let z = Math.max(0, Math.ceil(pz - q)); z <= Math.min(H - 1, pz + q); z++) for (let x = Math.max(0, Math.ceil(px - q)); x <= Math.min(W - 1, px + q); x++) { const u = ((x - px) ** 2 + (z - pz) ** 2) / (q * q); if (u >= 1) continue; const o = (z * W + x) * 2 + ch, v = pk * (1 - u) * (1 - u * 0.3); d[o] = Math.min(255, d[o] + v * (1 - d[o] / 300)); } } }
  const tex = new THREE.DataTexture(d, W, H, THREE.RGFormat); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.unpackAlignment = 1; tex.anisotropy = 2; tex.needsUpdate = true; return { tex, rect: new THREE.Vector4(x0, z0, 1 / (W * t), 1 / (H * t)) };
}
