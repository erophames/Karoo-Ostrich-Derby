// Loads public/models/ostrich.{json,bin} and builds the shared geometries. One index buffer holds all three levels of detail.
import * as THREE from 'three';
const T = { Float32Array, Int8Array, Uint8Array, Uint16Array, Uint32Array };
export async function loadModel(renderer) {
  const [meta, bin] = await Promise.all([fetch('/models/ostrich.json').then((r) => r.json()), fetch('/models/ostrich.bin').then((r) => r.arrayBuffer())]);
  const attr = (a) => new THREE.BufferAttribute(new T[a.t](bin, a.o, a.n), a.s, a.norm), geo = {}, sphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 2.2);
  for (const [name, m] of Object.entries(meta.meshes)) { const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(m.attrs)) g.setAttribute(k, attr(a)); g.setIndex(attr(m.index)); g.userData.lods = m.lods; g.boundingSphere = sphere; geo[name] = g; }
  geo.eye = eyes(meta); geo.eye.boundingSphere = sphere;
  const tl = new THREE.TextureLoader(), tex = async (u, an) => { const t = await tl.loadAsync(u); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = Math.min(an, renderer.capabilities.getMaxAnisotropy()); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  const [feather, skinNR, skinCol] = await Promise.all([tex('/models/ostrich_feather.webp', 4), tex('/models/ostrich_skin_nr.webp', 8), tex('/models/ostrich_skin_col.webp', 8)]);
  return { meta, geo, tex: { feather, skinNR, skinCol } };
}
function eyes(meta) { // two eyeballs with a slightly raised cornea. uv = (angle from the axis, polar angle)
  const pos = [], nor = [], uv = [], si = [], sw = [], up = [], axs = [], idx = [], c = meta.eye.c, r = meta.eye.r, head = meta.bones.indexOf('head'), RINGS = 15, SEG = 36, TM = 1.3, lods = [];
  for (const S of [1, -1]) {
    const ax = new THREE.Vector3(...meta.eye.axis), U = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y).normalize(), F = new THREE.Vector3().crossVectors(U, ax), b = pos.length / 3, prof = (t) => r * (1 + 0.06 * Math.pow(Math.max(0, 1 - (t / 0.86) ** 2), 1.3));
    const at = (i, j, o) => { const t = i / RINGS * TM, a = j / SEG * Math.PI * 2, R = prof(t); return o.set(0, 0, 0).addScaledVector(ax, Math.cos(t) * R).addScaledVector(F, Math.sin(t) * Math.cos(a) * R).addScaledVector(U, Math.sin(t) * Math.sin(a) * R); }, p = new THREE.Vector3(), q = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SEG; j++) {
      at(i, j, p); if (i === 0) n.copy(ax); else { at(i + 0.5, j, q).sub(at(i - 0.5, j, w)); at(i, j + 0.5, w); const w2 = at(i, j - 0.5, new THREE.Vector3()); w.sub(w2); n.crossVectors(q, w).normalize(); if (n.dot(p) < 0) n.negate(); }
      pos.push((p.x + c[0]) * S, p.y + c[1], p.z + c[2]); nor.push(n.x * S, n.y, n.z); uv.push(i / RINGS * TM, j / SEG * Math.PI * 2); up.push(p.dot(U) / r / 0.56); axs.push(ax.x * S, ax.y, ax.z); si.push(head, 0, 0, 0); sw.push(1, 0, 0, 0);
    }
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SEG; j++) { const a = b + i * (SEG + 1) + j, d = a + SEG + 1; S > 0 ? idx.push(a, d, a + 1, a + 1, d, d + 1) : idx.push(a, a + 1, d, a + 1, d + 1, d); }
  }
  const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', f(pos, 3)); g.setAttribute('normal', f(nor, 3)); g.setAttribute('uv', f(uv, 2)); g.setAttribute('aUpper', f(up, 1)); g.setAttribute('aAxis', f(axs, 3)); g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4)); g.setAttribute('skinWeight', f(sw, 4)); g.setIndex(idx);
  // face the triangles outwards whatever the axis handedness is
  const P = g.attributes.position, a = new THREE.Vector3().fromBufferAttribute(P, idx[600]), b = new THREE.Vector3().fromBufferAttribute(P, idx[601]), d = new THREE.Vector3().fromBufferAttribute(P, idx[602]), nn = b.sub(a).cross(d.sub(a)); if (nn.dot(new THREE.Vector3().fromBufferAttribute(g.attributes.normal, idx[600])) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); }
  lods.push([0, idx.length, 0, idx.length], [0, idx.length, 0, idx.length], [0, 0, 0, 0]); g.userData.lods = lods; return g;
}
