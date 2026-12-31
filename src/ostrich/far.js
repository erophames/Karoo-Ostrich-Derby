// Very far wild ostriches: poses baked on the CPU into plain geometries for InstancedMesh, plus one shared material.
import * as THREE from 'three';
import { Rig } from './rig.js';
import { strideLength } from '../../shared/config.js';
import { thicken } from './materials.js';
import { breedById } from '../../shared/roster.js';
const flat = { heightAt: () => 0, normalAt: (x, z, o = {}) => Object.assign(o, { x: 0, y: 1, z: 0 }) };
const POSES = { stand: {}, alert: { up: 0.1 }, graze: { graze: 1 }, preen: { preen: 1 }, excited: { excite: 1, up: 0.05 }, run0: { v: 6.5, ph: 0 }, run1: { v: 6.5, ph: 0.25 }, run2: { v: 6.5, ph: 0.5 }, run3: { v: 6.5, ph: 0.75 } };

export function createFar(model, shared, mats, patch) {
  const cache = new Map(); let mat, depth;
  function farGeometry(pose = 'stand', sex = 'cock') {
    const key = pose + sex; if (cache.has(key)) return cache.get(key); const p = POSES[pose] || POSES.stand, rig = new Rig(shared, 7, flat), v = p.v || 0, r = { x: 0, y: 0, z: 0, yaw: 0, speed: v, vx: 0, vy: 0, vz: v, grounded: true, lean: 0, stride: 0, anim: 'run', animT: 0, graze: p.graze || 0, excite: p.excite || 0, preen: p.preen || 0 };
    rig.v.neckUp = p.up || 0; const st = (dt) => { r.z += v * dt; r.stride += v / strideLength(v) * dt; rig.update(dt, r); }; for (let i = 0; i < 240; i++) st(1 / 60); if (v) for (let i = 0; i < 2000 && Math.abs(((r.stride - p.ph) % 1 + 1) % 1) > 0.012; i++) st(1 / 480);
    const c = breedById(sex === 'hen' ? 'vaalhen' : 'swartberg').colors, C = (h) => new THREE.Color(h), body = C(c.body), plume = C(c.plume).multiplyScalar(0.5), red = C('#a5604c'), skin = C(c.skin), leg = C(c.leg), dark = C('#120d0a'), pos = [], nor = [], col = [], uv = [], idx = [], m = rig.m, a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3(), t = new THREE.Color(), eye = shared.eye;
    if (sex !== 'hen') for (const k of [skin, leg]) k.lerp(red, 0.32).multiplyScalar(0.84);
    for (const name of ['skin', 'feather']) {
      const g = model.geo[name], A = g.attributes, [off, len] = g.userData.lods[3], map = new Map(), I = g.index.array;
      for (let i = off; i < off + len; i++) { const k = I[i]; let o = map.get(k); if (o === undefined) { o = pos.length / 3; map.set(k, o); a.set(0, 0, 0); b.set(0, 0, 0); const x = A.position.getX(k), y = A.position.getY(k), z = A.position.getZ(k), nx = A.normal.getX(k), ny = A.normal.getY(k), nz = A.normal.getZ(k);
        for (let j = 0; j < 4; j++) { const w = A.skinWeight.getComponent(k, j); if (!w) continue; const e = A.skinIndex.getComponent(k, j) * 16; a.x += w * (m[e] * x + m[e + 4] * y + m[e + 8] * z + m[e + 12]); a.y += w * (m[e + 1] * x + m[e + 5] * y + m[e + 9] * z + m[e + 13]); a.z += w * (m[e + 2] * x + m[e + 6] * y + m[e + 10] * z + m[e + 14]); b.x += w * (m[e] * nx + m[e + 4] * ny + m[e + 8] * nz); b.y += w * (m[e + 1] * nx + m[e + 5] * ny + m[e + 9] * nz); b.z += w * (m[e + 2] * nx + m[e + 6] * ny + m[e + 10] * nz); }
        b.normalize(); pos.push(a.x, a.y, a.z); nor.push(b.x, b.y, b.z);
        if (name === 'skin') { const s = A.aSkin; t.copy(skin).lerp(leg, s.getZ(k)).multiplyScalar(0.55 + 0.45 * s.getX(k)); if (q.set(Math.abs(x), y, z).distanceTo(eye) < 0.03) t.lerp(dark, 0.9); const plumed = Math.max(s.getW(k), Math.abs(x) > 0.05 && s.getZ(k) > 0.5 ? Math.min(1, Math.max(0, (y - 0.82) / 0.1)) : 0); t.lerp(body, plumed); uv.push(-1, -1 - plumed); }
        else { const f = A.aFx, cls = Math.round(f.getX(k) * 3), rn = f.getY(k); t.copy(cls > 2 ? plume : cls === 2 ? skin : body).multiplyScalar((0.75 + 0.5 * rn) * (0.4 + 0.6 * f.getZ(k))); uv.push(A.uv.getX(k), A.uv.getY(k)); }
        col.push(t.r, t.g, t.b); } idx.push(o); }
    }
    const g = new THREE.BufferGeometry(), F = (x, n) => new THREE.Float32BufferAttribute(x, n); g.setAttribute('position', F(pos, 3)); g.setAttribute('normal', F(nor, 3)); g.setAttribute('color', F(col, 3)); g.setAttribute('uv', F(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); g.name = 'ostrich-far-' + pose + '-' + sex; cache.set(key, g); return g;
  }
  const cut = 'if (vFuv.x >= 0.0) { vec2 fd = vFuv * uFeatherSize; float lod = max(0.0, 0.5 * log2(max(dot(dFdx(fd), dFdx(fd)), dot(dFdy(fd), dFdy(fd))) + 1e-6)); vec3 ft = texture2D(uFeather, vFuv).rgb; if (ft.r * (1.0 + 0.2 * lod) < 0.45) discard; TONE }';
  const mottle = ' else { vec3 q = vRp * vec3(26.0, 34.0, 11.0); float n = sin(q.x + 2.1 * sin(q.z * 1.3 + q.y)) * sin(q.y + 1.7 * sin(q.x * 0.9 + q.z)) * 0.5 + 0.5; diffuseColor.rgb *= mix(1.0, mix(0.4, 1.25, n), clamp(-1.0 - vFuv.y, 0.0, 1.0)); }'; // plumage tone on the body between the cards
  const hook = (vs, tone) => function (s) { Object.assign(s.uniforms, mats.shared); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFuv; varying vec3 vRp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFuv = uv; vRp = position;'); if (vs) s.vertexShader = s.vertexShader.replace('#include <project_vertex>', thicken('(uv.x < 0.0 ? clamp(2.0 + uv.y, 0.0, 1.0) : 0.0)')); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFuv; varying vec3 vRp; uniform sampler2D uFeather; uniform vec2 uFeatherSize;').replace('#include <map_fragment>', cut.replace('TONE', tone) + (tone ? mottle : '')).replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
  function farMaterial() { if (mat) return mat; mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }); mat.name = 'ostrich-far'; mat.onBeforeCompile = hook(1, 'diffuseColor.rgb *= mix(0.25, 1.35, ft.g * ft.g);'); mat.customProgramCacheKey = () => 'ostrich-far'; patch(mat); return mat; }
  function farDepthMaterial() { if (depth) return depth; depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); depth.onBeforeCompile = hook(0, ''); depth.customProgramCacheKey = () => 'ostrich-far-depth'; return depth; }
  return { farGeometry, farMaterial, farDepthMaterial };
}
