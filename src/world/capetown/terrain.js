// Cape Town ground. Same static quadtree as the Karoo: detail depends on the distance to the TRACK (the camera is always near it), so nothing pops and edges are stitched.
import * as THREE from 'three';
import { terrainMaterial, noiseTexture } from './terrainMaterial.js';
import { createFar } from './terrainFar.js';
import { shore } from '../../../shared/capetown.js';
const N = 128, ROOT = 4096, MIN = 64;
export async function createTerrain(ctx) {
  const t0 = performance.now();
  const { scene, track, heights } = ctx, mats = terrainMaterial(ctx);
  const group = new THREE.Group(); group.name = 'terrain'; scene.add(group);
  // --- quadtree
  const tx = [], tz = []; for (let i = 0; i < track.N; i += 8) { tx.push(track.px[i]); tz.push(track.pz[i]); }
  const dist = (x, z, s) => { let b = 1e18; for (let i = 0; i < tx.length; i++) { const dx = Math.max(x - tx[i], 0, tx[i] - x - s), dz = Math.max(z - tz[i], 0, tz[i] - z - s), d = dx * dx + dz * dz; if (d < b) b = d; } return Math.sqrt(b); };
  const LIM = { 128: 24, 256: 90, 512: 330, 1024: 700, 2048: 1e9, 4096: 1e9 }, leaves = new Map(), id = (x, z, s) => `${x},${z},${s}`;
  const split = (x, z, s) => { leaves.delete(id(x, z, s)); const h = s / 2; for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) add(x + a, z + b, h); };
  const add = (x, z, s) => { leaves.set(id(x, z, s), [x, z, s]); if (s > MIN && dist(x, z, s) < LIM[s]) split(x, z, s); };
  const O = -ROOT / 2; add(O, O, ROOT);
  // --- one shared index buffer with four densities. Skirts hide the joints between chunks of different density.
  const V = N + 1, ix = [], ranges = [], per = []; for (let i = 0; i < N; i++) per.push(i); for (let j = 0; j < N; j++) per.push(j * V + N); for (let i = N; i > 0; i--) per.push(N * V + i); for (let j = N; j > 0; j--) per.push(j * V); // clockwise ring
  for (const st of [1, 2, 4, 8]) { const s0 = ix.length; for (let j = 0; j < N; j += st) for (let i = 0; i < N; i += st) { const a = j * V + i, b = a + st, c = a + st * V, d = c + st; if (((i + j) / st) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b); } for (let i = 0; i < per.length; i += st) { const k = (i + st) % per.length, a = per[i], b = per[k], c = V * V + i, d = V * V + k; ix.push(a, b, c, b, d, c); } ranges.push([s0, ix.length - s0]); }
  const index = new THREE.BufferAttribute(new Uint16Array(ix), 1), withSkirt = (a, n, drop) => { const o = new a.constructor((V * V + per.length) * n); o.set(a); per.forEach((q, i) => { for (let k = 0; k < n; k++) o[(V * V + i) * n + k] = a[q * n + k]; if (drop) o[(V * V + i) * n + 1] -= drop; }); return o; }, chunks = [];
  // --- build in workers
  const list = [...leaves.values()].filter(([x, z, s]) => ![0, 0.5, 1].every((a) => [0, 0.5, 1].every((b) => shore(x + a * s, z + b * s) < -90))), jobs = list.map(([x0, z0, size], i) => ({ id: i, x0, z0, size, n: N })), W = Math.min(6, Math.max(2, (navigator.hardwareConcurrency || 4) - 2));
  await new Promise((done, fail) => {
    let left = jobs.length; const next = jobs.slice().sort((a, b) => a.size - b.size);
    for (let w = 0; w < W; w++) {
      const wk = new Worker(new URL('./terrainWorker.js', import.meta.url), { type: 'module', name: 'capetown ground' }), go = () => { const j = next.shift(); if (j) wk.postMessage(j); else wk.terminate(); };
      wk.onerror = (e) => fail(new Error('terrain worker: ' + e.message));
      wk.onmessage = ({ data }) => { place(data); if (!--left) done(); go(); }; go();
    }
  });
  function place(d) {
    const [x, z, s] = list[d.id], g = new THREE.BufferGeometry(), sk = Math.max(0.25, s * 0.012);
    g.setAttribute('position', new THREE.BufferAttribute(withSkirt(d.pos, 3, sk), 3)); g.setAttribute('normal', new THREE.BufferAttribute(withSkirt(d.nor, 4), 4, true)); g.setAttribute('aRoad', new THREE.BufferAttribute(withSkirt(d.road, 4), 4)); g.setAttribute('aMask', new THREE.BufferAttribute(withSkirt(d.mask, 4), 4, true)); g.setAttribute('aShoreRoad', new THREE.BufferAttribute(withSkirt(d.shoreRoad, 2), 2)); g.setIndex(index); g.setDrawRange(...ranges[0]);
    const c = new THREE.Vector3(x + s / 2, (d.lo + d.hi) / 2, z + s / 2); g.boundingSphere = new THREE.Sphere(c, Math.hypot(s / 2, s / 2, (d.hi - d.lo) / 2)); g.boundingBox = new THREE.Box3(new THREE.Vector3(x, d.lo, z), new THREE.Vector3(x + s, d.hi, z + s));
    const m = new THREE.Mesh(g, s <= 256 ? mats.near : mats.far); m.name = `ground ${s}`; m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false; m.renderOrder = 5 + Math.log2(s) * 0.1; group.add(m); chunks.push(m); // drawn after the opaque foreground. No cast: slopes are flatter than the sun, and hills use the baked shadow
    m.userData.cell = s / N;
  }
  const Q = { low: 0.020, medium: 0.016, high: 0.012, ultra: 0.006 }[ctx.quality] || 0.012;
  function update() { far?.update(); const e = ctx.camera.position; for (const m of chunks) { const bd = m.geometry.boundingBox.distanceToPoint(e), want = bd * Q / m.userData.cell; m.renderOrder = 5 + bd * 1e-4; const l = want < 2 ? 0 : want < 4 ? 1 : want < 8 ? 2 : 3; m.geometry.setDrawRange(...ranges[l]); } }
  const [far] = await Promise.all([createFar(ctx, noiseTexture()).catch((e) => { console.error('mountain', e); return null; }), mats.ready]); if (far) group.add(far.group);
  console.log(`[capetown ground] ${list.length} chunks, ${(list.length * N * N * 2 / 1e6).toFixed(2)} M tris total, mountain ${far?.tris | 0}, ${(performance.now() - t0) | 0} ms`);
  return { group, materials: mats, update, dispose() { group.traverse((o) => o.geometry?.dispose()); scene.remove(group); } };
}
