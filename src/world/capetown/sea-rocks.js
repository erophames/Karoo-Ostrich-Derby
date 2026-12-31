// Dark slate that stands in the water off Mouille Point. placeRocks(ctx) -> [{ x, z, r, top, ... }] (before the shore field is built), buildRocks(ctx, list) -> meshes.
import * as THREE from 'three';
import { mulberry32 } from '../../../shared/rng.js';
import { modelLoader, plainGeometry } from '../scatter.js';
// [s, metres of water line shifted outwards, stones, size]
const REEFS = [[96, 7, 7, 1.0], [236, 10, 6, 1.1], [352, 6, 8, 1.15], [452, 9, 9, 1.3], [505, 7, 7, 1.1], [2400, 9, 6, 1.0], [2350, 6, 7, 1.2]];
export function placeRocks(ctx) {
  const rnd = mulberry32(77), H = ctx.heights.heightAt, L = ctx.track.length, out = [], sm = {};
  for (const [s, off, n, size] of REEFS) { const p = ctx.track.sample((s + L) % L, sm), cx = Math.cos(p.yaw), cz = -Math.sin(p.yaw), x = p.x, z = p.z, yaw = p.yaw; let lat = 14; while (lat < 130 && H(x + cx * lat, z + cz * lat) > 0) lat += 1; if (lat >= 130) continue;
    for (let i = 0; i < n; i++) { const o = lat + off * (0.35 + rnd() * 1.5), a = (rnd() + rnd() - 1) * 17, k = i < 2 ? 1 : 0.35 + rnd() * 0.5, sc = size * k * (0.8 + rnd() * 0.5), rx = x + cx * o + Math.sin(yaw) * a, rz = z + cz * o + Math.cos(yaw) * a, g = H(rx, rz); if (g > 0.1) continue; const outcrop = i < 3, up = outcrop ? 1.08 * sc * 1.5 : 0;
      const base = outcrop ? -0.30 * sc - 0.35 : Math.max(g - 0.1, -0.35 * sc); /* the outcrop is an open sheet: its rim must stay under the troughs */ out.push({ x: rx, z: rz, r: sc * (outcrop ? 2.0 : 0.9), y: base, sc: sc * 1.5, yaw: rnd() * 6.28, tilt: (rnd() - 0.5) * (outcrop ? 0.09 : 0.3), outcrop, top: base + up }); } }
  return out;
}
export async function buildRocks(ctx, list) {
  const group = new THREE.Group(); group.name = 'sea rocks'; const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), rnd = mulberry32(5);
  const files = [['/models/capetown/coast_rocks_05.glb', (r) => r.outcrop, 1], ['/models/world/namaqualand_boulder_03.glb', (r, i) => !r.outcrop && i % 2, 0], ['/models/world/namaqualand_boulder_05.glb', (r, i) => !r.outcrop && !(i % 2), 0]];
  await Promise.all(files.map(async ([url, pick, open]) => { const own = list.filter(pick); if (!own.length) return; const g = await modelLoader.loadAsync(url); let mesh = null; g.scene.traverse((o) => { if (o.isMesh && (/LOD1/.test(o.name) || /LOD1/.test(o.parent?.name || '') || !mesh)) mesh = o; });
    const geo = plainGeometry(mesh); geo.computeBoundingBox(); const b = geo.boundingBox, size = Math.max(b.max.x - b.min.x, b.max.z - b.min.z), unit = open ? 1 : 1.5 / size; if (!open) geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    const src = mesh.material, mat = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, roughness: 0.9, side: open ? THREE.DoubleSide : THREE.FrontSide }); mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vRkY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRkY = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRkY;').replace('#include <map_fragment>', `#include <map_fragment>
        float rkL = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); diffuseColor.rgb = mix(vec3(rkL), diffuseColor.rgb, 0.18) * vec3(0.62, 0.64, 0.68); float rkW = 1.0 - smoothstep(0.55, 1.05, vRkY + rkL * 1.4 - 0.2); // wet and dark up to the splash line, a green-black band of weed at the water
        diffuseColor.rgb *= mix(1.0, 0.36, rkW); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.020, 0.024, 0.010), (1.0 - smoothstep(0.10, 0.42, vRkY + rkL * 0.8 - 0.1)) * 0.7);`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.92, 0.26, rkW);'); }; mat.customProgramCacheKey = () => 'sea rock';
    const m = new THREE.InstancedMesh(geo, ctx.patchMaterial(mat) || mat, own.length); m.name = 'sea rocks'; m.castShadow = m.receiveShadow = true; own.forEach((r, i) => { const k = r.sc * unit; m.setMatrixAt(i, M.compose(V.set(r.x, r.y, r.z), Q.setFromEuler(E.set(r.tilt, r.yaw, r.tilt * 0.7)), S.set(k, k * (0.9 + rnd() * 0.3), k))); m.setColorAt(i, C.setScalar(0.8 + rnd() * 0.4)); }); m.computeBoundingSphere(); group.add(m); }));
  return group;
}
