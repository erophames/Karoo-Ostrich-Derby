// Footprints that stay. Two-toed prints, thrown sand, toe drags and body slides, for the whole race.
// createDecals(ctx) -> { update(dt, frame), reset(), add(...) }
//
// Storage is separate from drawing. Every mark lives in a CPU ring (28,672 slots on high) linked into a 12 m grid. Each frame only the cells
// inside the view and within 85 m are copied to a small instance buffer, so a mark on the far side of the track costs nothing.
//   Slots: 8 birds x 3 laps x 1897 m, one print per half stride (strideLength(17) / 2 = 3.6 m) = 12,600 prints, with about 1.95 marks per print (measured: 8,950 marks a lap) = 26,900.
// Drawing: each mark is projected through the depth buffer, so it follows any terrain mesh without z-fighting. It MULTIPLIES the lit ground
// by (light on the dented ground / light on flat ground), so the ground keeps its texture, shadows and colour. Near: relief + a real shadow
// marched towards the sun. Far (a print is thinner than a pixel): a soft dark dot of at least pixel size, so nothing shimmers.
import * as THREE from 'three';
import { hazeUniforms, HAZE_GLSL } from '../render/haze.js';
import { mulberry32 } from '../../shared/rng.js';

const KIND = { print: 0, fling: 1, drag: 2, slide: 3 }, DIM = [[0.26, 0.36], [0.24, 0.36], [0.15, 0.5], [0.55, 0.85]]; // half width, half length in metres
const DEPTH = { road: 1.12, verge: 1.08, veld: 1.32, sand: 1.35, grass: 0.5, tar: 0, paving: 0 }, H = 0.055; // H: metres for a stored height of 1

function textures() { // 4 layers. RG = slope / 1.5, B = height (0.5 = flat), A = how much the soil is disturbed
  const N = 256, d = new Uint8Array(N * N * 4 * 4), h = new Float32Array(N * N), m = new Float32Array(N * N);
  const rnd = (p, q, i) => { const t = Math.sin(p * 127.1 + q * 311.7 + i * 7) * 43758.5453; return t - Math.floor(t); };
  const vn = (X, Y, i) => { const p = Math.floor(X), q = Math.floor(Y); let u = X - p, w = Y - q; u *= u * (3 - 2 * u); w *= w * (3 - 2 * w); return (rnd(p, q, i) * (1 - u) + rnd(p + 1, q, i) * u) * (1 - w) + (rnd(p, q + 1, i) * (1 - u) + rnd(p + 1, q + 1, i) * u) * w - 0.5; };
  const no = (x, y, f = 22) => vn(x * f, y * f, 0) + 0.55 * vn(x * f * 2.2, y * f * 2.2, 1) + 0.3 * vn(x * f * 4.9, y * f * 4.9, 2); // x, y in metres
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, gs = (x, w) => Math.exp(-(x * x) / (w * w));
  const cap = (x, y, ax, ay, bx, by, ra, rb) => { const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))); return Math.hypot(px - dx * t, py - dy * t) - (ra + (rb - ra) * t); };
  const F = [
    (x, y, n) => { // 25 % larger than life: 26 cm. Big inner toe with pads and nail, small outer toe (+x)
      const U = 0.2, X = x / U + n * 0.055, Y = y / U + n * 0.05, big = Math.min(cap(X, Y, -0.10, -0.42, -0.08, 0.08, 0.18, 0.165), cap(X, Y, -0.08, 0.12, -0.05, 0.40, 0.16, 0.125), cap(X, Y, -0.045, 0.50, -0.03, 0.70, 0.065, 0.025)), small = Math.min(cap(X, Y, 0.16, -0.34, 0.34, 0.03, 0.12, 0.105), cap(X, Y, 0.35, 0.07, 0.43, 0.20, 0.09, 0.05)), e = Math.min(big, small);
      const pit = ss(0.02, -0.10, e), pads = Math.cos(Y * 14) * 0.07 * pit, rim = gs(e - 0.10, 0.075) * (0.42 + n * 0.8 + 0.28 * ss(0.3, -0.7, Y)), fan = gs(X + 0.02, 0.42 + 0.22 * ss(-0.8, -1.6, Y)) * ss(-0.55, -0.82, Y) * ss(-1.7, -1.0, Y) * Math.max(0, 0.34 + n * 1.5);
      return [-pit * (0.72 + 0.24 * ss(-0.3, 0.5, Y)) + pads + rim * 0.62 + fan * 0.75, Math.min(1, pit + rim * 0.9 + fan * 1.3)]; },
    (x, y, n) => { // sand thrown out behind the toes: a short gouge in front, a ragged fan of clods behind
      const g = ss(0.075, 0.02, Math.abs(x + n * 0.02)) * ss(0.1, 0.18, y) * ss(0.33, 0.24, y), w = 0.05 + 0.13 * ss(0.15, -0.3, y), r = gs(x + n * 0.05, w) * ss(-0.34, -0.12, y) * ss(0.2, 0.06, y), cl = Math.max(0, no(x + 3, y * 0.7, 34) * 1.5 + 0.12), st = 0.5 + 0.5 * Math.cos(Math.atan2(x, 0.3 - y) * 34 + n * 3);
      return [-0.42 * g + r * (0.16 + cl * 1.05 + st * 0.16 * r), Math.min(1, g + r * (0.55 + cl))]; },
    (x, y, n) => { // toe drag: two furrows, sand heaped at the front end
      const o = ss(-0.48, -0.2, y) * ss(0.44, 0.3, y), a = Math.abs(x + 0.02 + n * 0.012) - 0.034, b = Math.abs(x - 0.072 + n * 0.012) - 0.018, e = Math.min(a, b), p = ss(0.006, -0.018, e) * o; return [-0.58 * p + 0.34 * gs(e - 0.018, 0.014) * o * (0.8 + n) + 0.7 * gs(x, 0.075) * gs(y - 0.41, 0.045) * (1 + n), Math.min(1, p + 0.6 * gs(e - 0.018, 0.02) * o + gs(x, 0.08) * gs(y - 0.41, 0.06))]; },
    (x, y, n) => { // body slide: a wide shallow trough, combed by feathers, with a berm on both sides
      const o = ss(-0.84, -0.5, y) * ss(0.84, 0.5, y), e = Math.abs(x + n * 0.05) - 0.34 - 0.03 * Math.sin(y * 9), p = ss(0.03, -0.14, e) * o, comb = (vn(x * 95, y * 2.2, 5) + 0.6 * vn(x * 210, y * 3, 6)) * 0.42; return [-0.5 * p + comb * p + 0.62 * gs(e - 0.055, 0.05) * o * (0.8 + n * 1.3), Math.min(1, p + gs(e - 0.05, 0.07) * o)]; },
  ];
  for (let L = 0; L < 4; L++) { const [hw, hl] = DIM[L], dx = 2 * hw / N, dy = 2 * hl / N, at = (i, j) => h[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) * dx - hw, y = (j + 0.5) * dy - hl, b = Math.min(i, j, N - 1 - i, N - 1 - j) / 22, ed = b > 1 ? 1 : b * b * (3 - 2 * b), v = F[L](x, y, no(x + L, y)); h[j * N + i] = v[0] * ed; m[j * N + i] = v[1] * ed; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (L * N * N + j * N + i) * 4, q = (v) => 127.5 + Math.max(-1, Math.min(1, v)) * 127; d[o] = q((at(i + 1, j) - at(i - 1, j)) * H / (2 * dx) / 1.5); d[o + 1] = q((at(i, j + 1) - at(i, j - 1)) * H / (2 * dy) / 1.5); d[o + 2] = q(at(i, j)); d[o + 3] = m[j * N + i] * 255; } }
  const t = new THREE.DataArrayTexture(d, N, N, 4); t.format = THREE.RGBAFormat; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

const VERT = /* glsl */`
attribute vec4 dA, dB, dC; // xyz, yaw | half width (sign mirrors), half length, layer, depth | freshness, opacity, slope of the ground along x and z
uniform float uResY; varying vec4 vA, vB, vP, vC; varying vec2 vS; varying float vFar;
void main() {
  float s = sin(dA.w), c = cos(dA.w); vec3 d = dA.xyz - cameraPosition; float dist = length(d), focal = projectionMatrix[1][1] * uResY * 0.5, px = dist / focal, py = px / max(-d.y / dist, 0.02); // metres of ground under one pixel, across and along the view
  vec2 v = normalize(d.xz + 1e-5), l = abs(vec2(v.x * c - v.y * s, v.x * s + v.y * c)), hw = vec2(abs(dB.x), dB.y); vFar = smoothstep(0.06, 0.20, py);
  vec2 big = max(hw * 0.8, 2.3 * (l * py + (1.0 - l) * px)), e = mix(hw, big, vFar); // far: at least about 4 pixels in each direction, with soft edges
  vA = dA; vB = vec4(e * vec2(sign(dB.x), 1.0), dB.zw); vC = vec4(dC.xy, hw.x * hw.y * 0.62 / (e.x * e.y), py);
  vec3 q = position * vec3(e.x, 0.13 + vFar * 0.1, e.y); vec2 o = vec2(q.x * c + q.z * s, -q.x * s + q.z * c); gl_Position = projectionMatrix * viewMatrix * vec4(dA.xyz + vec3(o.x, q.y + dot(o, dC.zw), o.y), 1.0); vP = gl_Position; vS = dC.zw; }`;
const FRAG = HAZE_GLSL + /* glsl */`
precision highp sampler2DArray;
uniform float uPale; uniform sampler2D uDepth; uniform sampler2DArray uMap; uniform vec2 uNF; uniform mat4 projectionMatrix; uniform float uResY; varying vec4 vA, vB, vP, vC; varying vec2 vS; varying float vFar;
void main() {
  vec2 ndc = vP.xy / vP.w; float dd = textureLod(uDepth, ndc * 0.5 + 0.5, 0.0).r, z = uNF.x * uNF.y / (uNF.y - dd * (uNF.y - uNF.x));
  vec3 v = vec3((ndc.x + projectionMatrix[2][0]) / projectionMatrix[0][0] * z, (ndc.y + projectionMatrix[2][1]) / projectionMatrix[1][1] * z, -z), wp = cameraPosition + v * mat3(viewMatrix), q = wp - vA.xyz, nd = cross(dFdx(wp), dFdy(wp));
  // Ground only. The plane of a print is within 4 mm of the road mesh and 3 cm on the shoulders, so a foot or a shin in the box is cut off here.
  float up1 = q.y - dot(q.xz, vS), tol = 0.015 + 0.1 * min(length(vS), 0.17) + 0.012 * step(2.5, vB.z) + vFar * 0.05; if (up1 > tol || up1 < -0.07 - vFar * 0.05) discard;
  if (z < 16.0 && abs(dot(normalize(nd + 1e-12), normalize(vec3(-vS.x, 1.0, -vS.y)))) < 0.6) discard;
  float s = sin(vA.w), c = cos(vA.w); vec2 m = vec2(q.x * c - q.z * s, q.x * s + q.z * c), l = m / vB.xy; if (max(abs(l.x), abs(l.y)) > 0.995) discard;
  float T = karooHazeST(wp).a, k = vB.w, op = vC.y; vec3 f = vec3(1.0), far = vec3(1.0);
  if (vFar > 0.0) { float r = dot(l, l); float w = clamp(exp(-r * 2.2) * (1.0 - smoothstep(0.6, 1.0, r)) * sqrt(min(vC.z, 1.0)) * k * 1.35, 0.0, 1.0); far = abs(vB.z - 1.0) < 0.5 ? mix(vec3(1.0), mix(vec3(1.22, 1.19, 1.13), vec3(0.62, 0.56, 0.5), vC.x), w * 0.7) : mix(vec3(1.0), vec3(0.32, 0.29, 0.28), w * 0.95); }
  if (vFar < 1.0) {
    vec3 ray = normalize(wp - cameraPosition); float focal = projectionMatrix[1][1] * uResY * 0.5, px = z / focal; vec2 um = 0.5 / vB.xy, fw = normalize(ray.xz + 1e-5), lf = vec2(fw.x * c - fw.y * s, fw.x * s + fw.y * c), lr = vec2(lf.y, -lf.x);
    vec2 gx = lr * px * um, gy = lf * (px / max(-ray.y, 0.05)) * um, uv = l * 0.5 + 0.5; float dep = ${H.toFixed(3)} * k, L = vB.z;
    if (z < 14.0) { // look into the pit: step along the view ray until it meets the sunken ground
      vec2 st = lf * min(1.0 / max(-ray.y, 0.05) * length(ray.xz), 5.0) * um * dep / 6.0, u2 = uv; float a = 0.0, h0 = 0.0; for (int i = 0; i < 6; i++) { float hh = max(0.5 - textureGrad(uMap, vec3(u2, L), gx, gy).b, 0.0) * 2.0; if (hh <= a) break; h0 = hh; a += 1.0 / 6.0; u2 += st; } uv = mix(uv, u2, 1.0 - smoothstep(9.0, 14.0, z)); }
    vec4 t = textureGrad(uMap, vec3(uv, L), gx, gy); float h = (t.b - 0.5) * 2.0; vec2 g = (t.rg - 0.5) * 3.0 * k * vec2(sign(vB.x), 1.0);
    vec3 n = normalize(vec3(-(g.x * c + g.y * s), 1.0, -(-g.x * s + g.y * c))), up = vec3(0.0, 1.0, 0.0);
    // shadow of the wall and the rim, marched towards the sun
    vec2 sd = uSunDir.xz / max(length(uSunDir.xz), 0.01), sl = vec2(sd.x * c - sd.y * s, sd.x * s + sd.y * c) * um; float tn = uSunDir.y / max(length(uSunDir.xz), 0.01), lit = 1.0, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 0; i < 6; i++) { float x = (float(i) + 0.4 + j * 0.6) * 0.021, hs = (textureGrad(uMap, vec3(uv + sl * x, L), gx, gy).b - 0.5) * 2.0; lit = min(lit, 1.0 - smoothstep(-0.002, 0.006, (hs - h) * dep - x * tn)); }
    float sh = karooShadow(wp + uSunDir * 0.06), occ = 1.0 - clamp(-h, 0.0, 1.0) * 0.62 * min(k, 1.2);
    vec3 E1 = karooAmbient(n) * 3.14159 * occ + uSunColor * sh * max(dot(n, uSunDir), 0.0) * lit, E0 = karooAmbient(up) * 3.14159 + uSunColor * sh * max(uSunDir.y, 0.02); f = E1 / E0;
    vec3 soil = mix(mix(vec3(0.74, 0.70, 0.67), vec3(1.24, 1.20, 1.14), smoothstep(-0.12, 0.12, h)), mix(vec3(0.34, 0.29, 0.25), vec3(0.80, 0.72, 0.64), smoothstep(-0.2, 0.15, h)), vC.x); soil = mix(soil, mix(vec3(0.72, 0.69, 0.66), vec3(1.02, 1.0, 0.97), smoothstep(-0.2, 0.15, h)), uPale); occ = mix(occ, 1.0, uPale * 0.45); // pale beach sand: light bounces about in the pit, and it is dry all through
    if (uPale > 0.0) { f = (karooAmbient(n) * 3.14159 * occ + uSunColor * sh * (max(dot(n, uSunDir), 0.0) * lit + 0.05)) / E0; } // turned up fresh and dark, dries pale
    f = clamp(f * mix(vec3(1.0), soil, t.a * min(k, 1.0)), 0.07, 2.3); }
  f = mix(vec3(1.0), mix(f, far, vFar), op * T); gl_FragColor = vec4(f, 1.0); }`;

export async function createDecals(ctx) {
  const q = ctx.quality, MAX = { low: 8192, medium: 18432, high: 28672, ultra: 36864 }[q] || 28672, VIS = { low: 900, medium: 1800, high: 3200, ultra: 5000 }[q] || 3200, FAR = { low: 45, medium: 65, high: 85, ultra: 100 }[q] || 85;
  // ---- storage
  const D = new Float32Array(MAX * 8), SL = new Float32Array(MAX * 2), born = new Float32Array(MAX), next = new Int32Array(MAX).fill(-1), prev = new Int32Array(MAX).fill(-1), cellOf = new Int32Array(MAX).fill(-1), CELL = 12, GN = 272, first = new Int32Array(GN * GN).fill(-1); let head = 0, count = 0, now = 0;
  function unlink(i) { const c = cellOf[i]; if (c < 0) return; if (prev[i] >= 0) next[prev[i]] = next[i]; else first[c] = next[i]; if (next[i] >= 0) prev[next[i]] = prev[i]; cellOf[i] = -1; }
  function add(x, y, z, yaw, w, l, kind, depth, age = 0) {
    const cx = Math.floor(x / CELL) + GN / 2, cz = Math.floor(z / CELL) + GN / 2; if (cx < 0 || cz < 0 || cx >= GN || cz >= GN) return; const i = head, o = i * 8, c = cz * GN + cx, E = 0.3, hg = ctx.heights.heightAt; unlink(i);
    SL[i * 2] = (hg(x + E, z) - hg(x - E, z)) / (2 * E); SL[i * 2 + 1] = (hg(x, z + E) - hg(x, z - E)) / (2 * E);
    D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = yaw; D[o + 4] = w; D[o + 5] = l; D[o + 6] = kind; D[o + 7] = depth; born[i] = now - age; cellOf[i] = c; prev[i] = -1; next[i] = first[c]; if (first[c] >= 0) prev[first[c]] = i; first[c] = i; head = (head + 1) % MAX; if (count < MAX) count++;
  }
  const mark = (kind, x, y, z, yaw, depth, size = 1, mirror = 1, age = 0, long = 1) => depth > 0.02 && add(x, y, z, yaw, DIM[kind][0] * size * mirror, DIM[kind][1] * size * long, kind, depth, age);
  // ---- drawing
  const box = new THREE.BoxGeometry(2, 2, 2), geo = new THREE.InstancedBufferGeometry(); geo.setIndex(box.index); geo.setAttribute('position', box.getAttribute('position'));
  const buf = new Float32Array(VIS * 12), ib = new THREE.InstancedInterleavedBuffer(buf, 12); ib.setUsage(THREE.DynamicDrawUsage); ['dA', 'dB', 'dC'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4))); geo.instanceCount = 0;
  const U = { ...hazeUniforms, uDepth: { value: null }, uPale: { value: ctx.track.id === 'karoo' ? 0 : 1 }, uMap: { value: textures() }, uNF: { value: new THREE.Vector2() }, uResY: { value: 900 } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -20; mesh.visible = false; ctx.scene.add(mesh);
  const stats = { cpu: 0, drawn: 0, stored: 0, max: MAX };
  function gather() { // near cells first ring by ring, so the cap only ever drops the farthest marks
    const cam = ctx.camera; cam.updateMatrixWorld(); const px = cam.matrixWorld.elements[12], pz = cam.matrixWorld.elements[14], m = cam.matrixWorld.elements; let fx = -m[8], fz = -m[10]; const fl = Math.hypot(fx, fz) || 1, flat = fl > 0.45; fx /= fl; fz /= fl; const tan = 1.15 / cam.projectionMatrix.elements[0], far2 = FAR * FAR, C0 = Math.floor(px / CELL) + GN / 2, C1 = Math.floor(pz / CELL) + GN / 2, R = Math.ceil(FAR / CELL); let n = 0;
    for (let r = 0; r <= R && n < VIS; r++) for (let a = -r; a <= r && n < VIS; a++) for (let b = -r; b <= r; b += Math.abs(a) === r || r === 0 ? 1 : 2 * r) {
      const cx = C0 + a, cz = C1 + b; if (cx < 0 || cz < 0 || cx >= GN || cz >= GN) continue; let i = first[cz * GN + cx]; if (i < 0) continue;
      if (flat && r > 1) { const dx = (cx - GN / 2 + 0.5) * CELL - px, dz = (cz - GN / 2 + 0.5) * CELL - pz, f = dx * fx + dz * fz, s = Math.abs(dx * fz - dz * fx); if (f < -CELL || s > Math.max(0, f) * tan + CELL * 1.2) continue; }
      for (; i >= 0 && n < VIS; i = next[i]) { const o = i * 8, dx = D[o] - px, dz = D[o + 2] - pz, d2 = dx * dx + dz * dz; if (d2 > far2) continue; const old = (head - 1 - i + MAX) % MAX / MAX, age = now - born[i], w = n * 12, d = Math.sqrt(d2) / FAR;
        buf[w] = D[o]; buf[w + 1] = D[o + 1]; buf[w + 2] = D[o + 2]; buf[w + 3] = D[o + 3]; buf[w + 4] = D[o + 4]; buf[w + 5] = D[o + 5]; buf[w + 6] = D[o + 6];
        buf[w + 7] = D[o + 7] * (0.8 + 0.2 * Math.exp(-age / 140)); // wind rounds the edges, slowly
        buf[w + 8] = Math.exp(-age / 8); buf[w + 9] = (d > 0.75 ? (1 - d) * 4 : 1) * (old > 0.94 ? (1 - old) / 0.06 : 1); buf[w + 10] = SL[i * 2]; buf[w + 11] = SL[i * 2 + 1]; n++; } }
    geo.instanceCount = n; ib.clearUpdateRanges(); if (n) { ib.addUpdateRange(0, n * 12); ib.needsUpdate = true; } return n;
  }
  // ---- the start line is never clean: birds have been led around here all afternoon
  function milling() {
    const R = mulberry32(77), t = {}; for (let p = 0; p < 15; p++) { ctx.track.sample(-17 + R() * 30, t); let la = (R() - 0.5) * (t.width - 2), x = t.x + Math.cos(t.yaw) * la, z = t.z - Math.sin(t.yaw) * la, yaw = t.yaw + (R() - 0.5) * (p % 3 ? 1.2 : 6), turn = (R() - 0.5) * 0.12, age = 30 + R() * 260, dep = 0.62 + R() * 0.3; const steps = 9 + (R() * 13 | 0);
      for (let i = 0; i < steps; i++) { const f = i & 1, o = f ? -0.13 : 0.13, X = x + Math.cos(yaw) * o, Z = z - Math.sin(yaw) * o; mark(KIND.print, X, ctx.heights.heightAt(X, Z), Z, yaw + (f ? -0.1 : 0.1) + (R() - 0.5) * 0.16, dep * (0.85 + R() * 0.3), 1, f ? -1 : 1, age - i * 0.6); x += Math.sin(yaw) * 0.72; z += Math.cos(yaw) * 0.72; yaw += turn + (R() - 0.5) * 0.14; } }
  }
  function reset() { first.fill(-1); next.fill(-1); prev.fill(-1); cellOf.fill(-1); head = count = 0; mem.clear(); milling(); }
  // ---- what the birds do
  const mem = new Map(), v = new THREE.Vector3(), rs = (a) => (Math.random() * 2 - 1) * a, find = (f, id) => { for (const r of f.racers) if (r.id === id) return r; return null; }; let phase = '';
  function step(f, r) {
    if (r && (r.anim === 'fall' || r.anim === 'getup')) return; const k = Math.min(1, f.speed / 19), turn = r ? Math.min(1, Math.abs(r.steer || 0) * k + Math.abs(r.slip || 0) * 0.3) : 0, skid = r?.skid || 0, side = f.foot ? -1 : 1, base = DEPTH[f.surface] ?? 0.8, go = r?.sprinting ? 0.14 : 0, m = r && mem.get(r.id), burst = m && m.launch > 0 ? 0.25 : 0; // the small toe points outwards
    if (!base) return; const dep = base * (0.78 + 0.2 * k + go + burst + 0.28 * turn + rs(0.07)), dir = f.speed > 1 ? Math.atan2(f.vx, f.vz) : f.yaw;
    mark(KIND.print, f.x, f.y, f.z, f.yaw + side * 0.09 + rs(0.05), dep, 0.97 + Math.random() * 0.06, side);
    if (Math.random() < 0.28 + 0.42 * k + go * 2 + burst * 2 + turn * 0.5) { const b = 0.30 + 0.1 * k, a = dir - (r?.steer || 0) * 0.35 * k + rs(0.16), L = 0.85 + 0.45 * k + burst; mark(KIND.fling, f.x - Math.sin(a) * b, f.y, f.z - Math.cos(a) * b, a, base * (0.55 + 0.4 * k + burst + 0.4 * turn), 0.85 + 0.3 * k + turn * 0.25, Math.random() < 0.5 ? -1 : 1, 0, L); }
    if (skid > 0.22) { const L = 0.7 + skid * 0.9; mark(KIND.drag, f.x + Math.sin(dir) * 0.3 * L, f.y, f.z + Math.cos(dir) * 0.3 * L, dir + rs(0.05), base * (0.6 + 0.5 * skid), 1, side, 0, L); }
  }
  function advance(dt, frame) {
      now += dt; if (frame.phase === 'countdown' && phase !== 'countdown') reset(); phase = frame.phase; // also covers online races and rematches
      for (const f of frame.footfalls) step(f, find(frame, f.id));
      for (const e of frame.events) { if (e.type === 'go') for (const r of frame.racers) { const m = mem.get(r.id); if (m) m.launch = 1.4; }
        if (e.type === 'land') { const r = find(frame, e.id); if (r) { const s = DEPTH[ctx.heights.surfaceAt(r.x, r.z)], c = Math.cos(r.yaw), n = Math.sin(r.yaw), a = frame.actors?.get(r.id); for (const i of [0, 1]) { const o = i ? -0.15 : 0.15; if (a?.getFootWorld) a.getFootWorld(i, v); else v.set(r.x + c * o, 0, r.z - n * o); const y = ctx.heights.heightAt(v.x, v.z), d = s * (1.15 + 0.35 * (e.power ?? 0.6)); mark(KIND.print, v.x, y, v.z, r.yaw + (i ? -0.12 : 0.12), d, 1.05, i ? -1 : 1); mark(KIND.fling, v.x - n * 0.3, y, v.z - c * 0.3, r.yaw + rs(0.2), d, 1.25, i ? -1 : 1, 0, 1.3); } } } }
      for (const r of frame.racers) { let m = mem.get(r.id); if (!m) mem.set(r.id, (m = { still: 0, sx: 1e9, sz: 1e9, fx: 1e9, fz: 1e9, launch: 0 })); if (m.launch > 0) m.launch -= dt;
        if (r.speed < 0.25 && r.grounded !== false && r.anim === 'run') { m.still += dt; if (m.still > 0.4 && Math.hypot(m.sx - r.x, m.sz - r.z) > 0.25) { m.sx = r.x; m.sz = r.z; const a = frame.actors?.get(r.id), s = DEPTH[ctx.heights.surfaceAt(r.x, r.z)]; if (a?.getFootWorld) for (const i of [0, 1]) { a.getFootWorld(i, v); mark(KIND.print, v.x, ctx.heights.heightAt(v.x, v.z), v.z, r.yaw + (i ? -0.1 : 0.1), s * 0.95, 1, i ? -1 : 1, 6); } } } else m.still = 0;
        if (r.anim === 'fall' && r.grounded !== false) { const w = Math.hypot(r.x - m.fx, r.z - m.fz); if (w > 0.6) { m.fx = r.x; m.fz = r.z; const s = DEPTH[ctx.heights.surfaceAt(r.x, r.z)], d = Math.hypot(r.vx, r.vz) > 0.5 ? Math.atan2(r.vx, r.vz) : r.yaw; mark(KIND.slide, r.x, r.y, r.z, d + rs(0.12), s * (0.34 + rs(0.08)), 0.92 + Math.random() * 0.2, Math.random() < 0.5 ? -1 : 1); } } }
  }
  milling();
  return {
    add, mark, KIND, mesh, stats, reset, gather,
    simulateOnly: advance, // tests: lay the marks of a frame without drawing
    update(dt, frame) {
      const t0 = performance.now(); advance(dt, frame);
      const D0 = ctx.uniforms.uDepth?.value; if (D0) U.uDepth.value = D0; U.uNF.value.set(ctx.camera.near, ctx.camera.far); U.uResY.value = D0?.image?.height || ctx.renderer.domElement.height;
      const n = gather(); mesh.visible = n > 0 && !!D0; stats.drawn = n; stats.stored = count; stats.cpu += (performance.now() - t0 - stats.cpu) * 0.05;
    },
  };
}
