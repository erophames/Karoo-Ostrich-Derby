// Small building kit for the props: bevelled boxes, beams, poles, corrugated sheets, hair-thin wires, and weathered materials.
import * as THREE from 'three'; import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'; import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../shared/rng.js'; import { hazeUniforms, HAZE_GLSL } from '../render/haze.js';
export const rnd = mulberry32(4242); const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
export function finish(g, col = [1, 1, 1], age = 0.5, scale = 1) { // non-indexed, planar UVs in metres along the longest side, colour + age per piece
  g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = g.attributes.normal, N = p.count, uv = new Float32Array(N * 2), c = new Float32Array(N * 4); g.computeBoundingBox(); g.boundingBox.getSize(v); const L = v.y >= v.x && v.y >= v.z ? 1 : v.x >= v.z ? 0 : 2, o = [(L + 1) % 3, (L + 2) % 3], ou = rnd(), ov = rnd(), q = 0.88 + rnd() * 0.24;
  for (let i = 0; i < N; i++) { const a = [p.getX(i), p.getY(i), p.getZ(i)], m = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))], side = m[o[0]] > m[o[1]] ? o[1] : o[0]; uv[i * 2] = a[side] / scale + ou; uv[i * 2 + 1] = a[L] / scale + ov; c.set([col[0] * q, col[1] * q, col[2] * q, age], i * 4); }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', p.clone()); r.setAttribute('normal', n.clone()); r.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); r.setAttribute('color', new THREE.BufferAttribute(c, 4)); return r;
}
export const box = (w, h, d, b = 0.01, col, age) => finish(new RoundedBoxGeometry(w, h, d, 1, Math.min(b, w * 0.45, h * 0.45, d * 0.45)), col, age);
export function log(r0, r1, h, col, age, seg = 10) { const g = new THREE.CylinderGeometry(r1, r0, h, seg, 5), p = g.attributes.position, s = rnd() * 50; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.06 * Math.sin(p.getX(i) * 40 + y * 3 + s); p.setXYZ(i, p.getX(i) * k + 0.25 * r0 * Math.sin(y * 1.7 + s), y, p.getZ(i) * k + 0.25 * r0 * Math.cos(y * 1.3 + s)); } g.computeVertexNormals(); return finish(g, col, age); }
export const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)));
export function between(g, a, b) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A).normalize(); return g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(up, d), new THREE.Vector3(1, 1, 1))); }
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const beam = (a, b, w, d = w, col, age, bevel = 0.004) => between(box(w, dist(a, b), d, bevel, col, age), a, b);
export function sheet(w, h, col, age, bend = 0, wave = 0.076, amp = 0.009) { // corrugated iron, waves across w, real thickness
  const nx = Math.max(8, Math.round(w / wave * 6)), g = new THREE.PlaneGeometry(w, h, nx, 4), p = g.attributes.position, s = rnd() * 9; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.sin((x / wave) * Math.PI * 2) * amp + 0.012 * Math.sin(x * 1.9 + y * 2.3 + s) + bend * y * y); } g.computeVertexNormals();
  const b = g.clone(); { const q = b.attributes.position, n = b.attributes.normal; for (let i = 0; i < q.count; i++) { q.setZ(i, q.getZ(i) - 0.0018); n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); } const ix = b.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } } return mergeGeometries([finish(g, col, age), finish(b, col, age)]);
}
export class Pile { constructor() { this.m = {}; } add(k, ...g) { (this.m[k] ||= []).push(...g); return this; } // geometries by material, merged at the end
  mesh(mats, M = new THREE.Matrix4(), o = {}) { const G = new THREE.Group(); for (const k in this.m) { const g = mergeGeometries(this.m[k]); if (!g) throw new Error('merge ' + k); g.applyMatrix4(M); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mats[k]); m.castShadow = o.cast ?? true; m.receiveShadow = true; m.name = (o.name || 'prop') + ' ' + k; G.add(m); } return G; } }
// ---------- weathered materials. Vertex colour = paint, alpha = age (0 new .. 1 wreck)
const WORN = { // [base, metal, rough] under the paint layer
  wood: 'vec3 wc = diffuseColor.rgb; float g0 = dot(wc, vec3(0.333)); wc = mix(wc, vec3(g0) * vec3(1.06, 1.0, 0.93), 0.55 + 0.3 * wN.x) * 2.1; diffuseColor.rgb = wc * vPaint.rgb; wR = 0.9;',
  metal: 'float ru = smoothstep(1.16 - vPaint.a, 1.34 - vPaint.a, wN.x * 0.55 + wN.y * 0.45 + 0.25 * wS); vec3 rc = mix(vec3(0.13, 0.052, 0.026), vec3(0.23, 0.108, 0.055), wN.z); diffuseColor.rgb = mix(vPaint.rgb * (0.80 + 0.35 * wN.z), rc, ru); wM = 0.75 * (1.0 - ru); wR = mix(0.46 + 0.25 * wN.y, 0.95, ru);',
  paint: 'float ru = smoothstep(1.17 - vPaint.a, 1.22 - vPaint.a, wN.x * 0.6 + wN.y * 0.4 + 0.2 * wS), ed = smoothstep(1.02 - vPaint.a, 1.2 - vPaint.a, wN.x * 0.6 + wN.y * 0.4 + 0.2 * wS); vec3 rc = mix(vec3(0.19, 0.085, 0.045), vec3(0.24, 0.18, 0.13), wN.z); vec3 pc = vPaint.rgb * (0.82 + 0.25 * wN.z); pc = mix(pc, pc * vec3(0.72, 0.55, 0.42), ed * 0.7); diffuseColor.rgb = mix(pc, rc, ru); wR = mix(0.68, 0.95, ru);',
  plaster: 'diffuseColor.rgb = vPaint.rgb * (0.80 + 0.28 * wN.z) * mix(vec3(1.0), vec3(0.62, 0.48, 0.38), smoothstep(0.58, 0.80, wN.x * 0.5 + 0.5 * wS) * 0.6); wR = 0.95;',
  cloth: 'diffuseColor.rgb = vPaint.rgb * (0.75 + 0.35 * wN.z); wR = 0.95;', rubber: 'diffuseColor.rgb = vPaint.rgb * (0.7 + 0.5 * wN.z); wR = 0.85;',
};
export function wornMaterial(ctx, kind, opt = {}) {
  const T = ctx.systems.terrain?.materials.uniforms, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, side: THREE.DoubleSide, ...opt });
  m.onBeforeCompile = (s) => { s.uniforms.tGN = T ? T.tGN : { value: null }; s.uniforms.uTime = ctx.uniforms.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color; varying vec4 vPaint; varying vec3 vWp, vWn; uniform float uTime;').replace('#include <project_vertex>', '#include <project_vertex>\nvPaint = color; vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * objectNormal;');
    if (kind === 'cloth') s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fl = color.a; transformed += normal * fl * (0.09 * sin(uTime * 6.0 + position.x * 3.0 + position.z * 2.3 + position.y * 9.0) + 0.05 * sin(uTime * 9.7 + position.z * 5.0)); transformed.xz += vec2(0.10, 0.05) * fl * (0.6 + 0.4 * sin(uTime * 1.7 + position.z));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vPaint; varying vec3 vWp, vWn; uniform sampler2D tGN; float wM = 0.0, wR = 0.9;').replace('#include <color_fragment>', `
      vec3 wa = abs(normalize(vWn)); wa /= wa.x + wa.y + wa.z; vec3 wN = texture2D(tGN, vWp.zy * 0.31).rgb * wa.x + texture2D(tGN, vWp.xz * 0.31).rgb * wa.y + texture2D(tGN, vWp.xy * 0.31).rgb * wa.z; wN.x = mix(wN.x, (texture2D(tGN, vWp.zy * 1.7).r * wa.x + texture2D(tGN, vWp.xz * 1.7).r * wa.y + texture2D(tGN, vWp.xy * 1.7).r * wa.z), 0.4);
      float wS = texture2D(tGN, vec2((vWp.x + vWp.z) * 0.9, vWp.y * 0.05)).g; ${WORN[kind]} float wD = clamp(vWn.y, 0.0, 1.0) * 0.45 * smoothstep(0.35, 0.6, wN.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.18, 0.105), wD); wM *= 1.0 - wD; wR = mix(wR, 1.0, wD);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = wM;'); };
  m.customProgramCacheKey = () => 'worn ' + kind + (opt.map ? 'm' : '') + (opt.normalMap ? 'n' : ''); return ctx.patchMaterial(m) || m;
}
// ---------- wires: ribbons that never get thinner than a pixel, they fade instead
export class Wires { constructor() { this.p = []; this.q = []; this.r = []; this.i = []; }
  line(pts, r = 0.0016) { for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k + 1], n = this.p.length / 3; for (const [P, O, s] of [[a, b, 1], [a, b, -1], [b, a, -1], [b, a, 1]]) { this.p.push(...P); this.q.push(O[0] - P[0], O[1] - P[1], O[2] - P[2]); this.r.push(r * s); } this.i.push(n, n + 1, n + 2, n + 2, n + 1, n + 3); } }
  sag(a, b, drop, n = 10, r) { const pts = []; for (let i = 0; i <= n; i++) { const t = i / n; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]); } this.line(pts, r); return pts; }
  mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.q, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(this.r, 1)); g.setIndex(this.i); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = 'wires'; m.renderOrder = 50; return m; } }
export function wireMaterial(ctx) {
  const res = { value: 900 }; const m = new THREE.ShaderMaterial({ uniforms: { ...hazeUniforms, uH: res }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `${HAZE_GLSL}\nattribute vec3 aDir; attribute float aR; uniform float uH; varying float vA; varying vec3 vC;
      void main() { vec3 toC = uCamPos - position; float d = length(toC); vec3 t = normalize(aDir), s = normalize(cross(t, toC)); float px = 2.0 * d / (projectionMatrix[1][1] * uH), w = max(abs(aR), px * 0.62); vA = clamp(abs(aR) / w, 0.0, 1.0); vec3 p = position + s * w * sign(aR);
        vec3 V = toC / d, H = normalize(V + uSunDir); float th = dot(t, H), sp = pow(max(0.0, 1.0 - th * th), 60.0) * 0.5, df = sqrt(max(0.0, 1.0 - pow(dot(t, uSunDir), 2.0))) * 0.4; float sh = karooTerrainShadow(position);
        vC = karooHaze(vec3(0.30, 0.27, 0.24) * karooAmbient(vec3(0.0, 1.0, 0.0)) * 0.8 + uSunColor * sh * (vec3(0.26, 0.22, 0.18) * df * 0.318 + sp * 0.5 * vec3(0.55, 0.5, 0.45)), position); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: 'varying float vA; varying vec3 vC; void main() { gl_FragColor = vec4(vC, vA); }' });
  m.userData.res = res; return m;
}
