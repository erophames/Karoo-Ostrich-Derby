// Ballistic debris: grit, stones, soil clods, bits of dry grass. Written once at birth, moved entirely in the vertex shader (two bounces, then rest).
import * as THREE from 'three';
import { hazeUniforms, HAZE_GLSL } from '../render/haze.js';
export const GRIT = { sand: 0, stone: 1, clod: 2, grass: 3 };
const VERT = HAZE_GLSL + /* glsl */`
attribute vec4 gA, gB, gC, gD; // start xyz, birth time | velocity, size | ground height, slope x, slope z, life | tint, kind.seed
uniform float uTime; varying vec3 vC, vP; varying float vSh;
void main() {
  float t = uTime - gA.w, life = gC.w; if (t < 0.0 || t > life || gB.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float kind = floor(gD.w), seed = fract(gD.w), drag = kind > 2.5 ? 2.6 : kind < 0.5 ? 1.5 : 0.35, g = kind > 2.5 ? 2.2 : 9.81;
  vec3 p = gA.xyz, v = gB.xyz; float left = t, rest = 0.0, e = kind > 2.5 ? 0.0 : kind > 1.5 ? 0.16 : 0.34; float spin = 1.0;
  for (int i = 0; i < 3; i++) {
    float gy = gC.x + (p.x - gA.x) * gC.y + (p.z - gA.z) * gC.z, vg = v.y - (v.x * gC.y + v.z * gC.z) * 0.8, h = max(p.y - gy, 0.0), hit = (vg + sqrt(vg * vg + 2.0 * g * h)) / g, dt = min(left, hit), k = (1.0 - exp(-drag * dt)) / drag;
    p.x += v.x * k; p.z += v.z * k; p.y += v.y * dt - 0.5 * g * dt * dt; v.xz *= exp(-drag * dt); v.y -= g * dt; left -= dt;
    if (left <= 0.0) break;
    p.y = gC.x + (p.x - gA.x) * gC.y + (p.z - gA.z) * gC.z; v = vec3(v.x * 0.52, -v.y * e, v.z * 0.52); if (i == 1) v.y *= 0.5; spin *= 0.6; if (i == 2) { rest = 1.0; v = vec3(0.0); }
  }
  float gy = gC.x + (p.x - gA.x) * gC.y + (p.z - gA.z) * gC.z, s = gB.w; p.y = max(p.y, gy + s * 0.3); p.y -= smoothstep(life - 1.2, life, t) * s * 2.0;
  vec3 q = position * s * (0.75 + 0.5 * fract(position.yzx * 7.3 + seed * 5.0)); if (kind > 2.5) q *= vec3(3.2 + seed * 2.0, 0.16, 0.22);
  float a = seed * 50.0 + (rest > 0.5 ? 0.0 : t * (4.0 + seed * 22.0) * spin), b = seed * 31.0 + (rest > 0.5 ? 0.0 : t * (3.0 + seed * 9.0) * spin); float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  q.xy = mat2(ca, sa, -sa, ca) * q.xy; q.yz = mat2(cb, sb, -sb, cb) * q.yz; if (rest > 0.5 && kind > 2.5) q.y *= 0.1;
  vec3 wp = p + q; wp += v * (dot(q, v) > 0.0 ? 0.0 : -0.0026); // shutter smear
  vSh = karooShadow(p + vec3(0.0, s + 0.02, 0.0)); vC = gD.rgb; vP = wp; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const FRAG = HAZE_GLSL + /* glsl */`varying vec3 vC, vP; varying float vSh; void main() { vec3 n = normalize(cross(dFdx(vP), dFdy(vP))); if (dot(n, cameraPosition - vP) < 0.0) n = -n; float nl = max(dot(n, uSunDir), 0.0);
  gl_FragColor = vec4(vC * (uSunColor * 0.31831 * vSh * (nl * 0.9 + 0.1) + karooAmbient(n)), 1.0);
#include <colorspace_fragment>
}`;
export function createGrit(ctx) {
  const MAX = { low: 700, medium: 1800, high: 3600, ultra: 6000 }[ctx.quality] || 3600, g = new THREE.InstancedBufferGeometry(), b = new THREE.IcosahedronGeometry(0.5, 0); g.setAttribute('position', b.getAttribute('position'));
  const names = ['gA', 'gB', 'gC', 'gD'], arr = new Float32Array(MAX * 16), ib = new THREE.InstancedInterleavedBuffer(arr, 16); ib.setUsage(THREE.DynamicDrawUsage); names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4))); g.instanceCount = MAX;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...hazeUniforms, uTime: ctx.uniforms.uTime }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide })); mesh.frustumCulled = false; ctx.scene.add(mesh);
  let head = 0, lo = MAX, hi = -1, wrapped = false, top = 0, lastEnd = 0;
  return {
    max: MAX, mesh,
    add(x, y, z, vx, vy, vz, size, gy, gx, gz, life, r, gg, bb, kind) {
      const o = head * 16; arr[o] = x; arr[o + 1] = y; arr[o + 2] = z; arr[o + 3] = ctx.uniforms.uTime.value; arr[o + 4] = vx; arr[o + 5] = vy; arr[o + 6] = vz; arr[o + 7] = size; arr[o + 8] = gy; arr[o + 9] = gx; arr[o + 10] = gz; arr[o + 11] = life; arr[o + 12] = r; arr[o + 13] = gg; arr[o + 14] = bb; arr[o + 15] = kind + Math.random() * 0.998;
      if (head < lo) lo = head; if (head > hi) hi = head; if (++head > top) top = head; if (head >= MAX) { head = 0; } lastEnd = Math.max(lastEnd, ctx.uniforms.uTime.value + life);
    },
    flush() { mesh.visible = lastEnd > ctx.uniforms.uTime.value; g.instanceCount = top; if (hi >= lo) { ib.clearUpdateRanges(); ib.addUpdateRange(lo * 16, (hi - lo + 1) * 16); ib.needsUpdate = true; lo = MAX; hi = -1; } },
    reset() { arr.fill(0); head = 0; top = 0; lastEnd = 0; ib.clearUpdateRanges(); ib.needsUpdate = true; lo = MAX; hi = -1; },
  };
}
