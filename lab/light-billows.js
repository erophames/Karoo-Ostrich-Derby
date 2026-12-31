// Dust volume renderer: a CPU-simulated pool of soft billows, drawn as sorted, 6-way lit, motion-interpolated sprites.
// Works in two modes: renderPass() from the pipeline (half resolution, soft against depth, casts shadows) or, without a pipeline, as a
// normal transparent mesh in the scene.
import * as THREE from 'three';
import { hazeUniforms, HAZE_GLSL } from '/src/render/haze.js';

const STRIDE = 16, SM = 256, SM_HALF = 46; // dust shadow map: texels and half size in metres
export const SEQ = { burst: 0, roll: 1, jet: 2, drift: 3 };

async function bitmap(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`);
  const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); return g.getImageData(0, 0, b.width, b.height);
}
async function loadAtlas(base, maxAniso) {
  const [A, B, D] = await Promise.all(['a', 'b', 'd'].map((k) => bitmap(`${base}tex/fx_dust_${k}.avif`)));
  const W = A.width, n = W * W, a = A.data, b = B.data, d = D.data, m = 4, MW = W / m, mv = new Uint8Array(MW * MW * 2);
  // A = right, left, top, density. B = bottom, front, back, noise. Rows are flipped so that v goes up inside a cell row count from the top.
  for (let i = 0; i < n; i++) { const j = i * 4; a[j + 3] = d[j]; b[j + 3] = 255; }
  for (let y = 0; y < MW; y++) for (let x = 0; x < MW; x++) { let u = 0, v = 0; for (let q = 0; q < m; q++) for (let p = 0; p < m; p++) { const j = ((y * m + q) * W + x * m + p) * 4; u += d[j + 1]; v += d[j + 2]; } const o = (y * MW + x) * 2; mv[o] = u / 16; mv[o + 1] = v / 16; }
  const tex = (data, w, fmt, mip) => { const t = new THREE.DataTexture(data, w, w, fmt); t.magFilter = THREE.LinearFilter; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mip; t.anisotropy = maxAniso; t.needsUpdate = true; return t; };
  return { a: tex(new Uint8Array(a.buffer), W, THREE.RGBAFormat, true), b: tex(new Uint8Array(b.buffer), W, THREE.RGBAFormat, true), mv: tex(mv, MW, THREE.RGFormat, false) };
}
// Tileable erosion noise: R = billow fbm, G = finer fbm
function noiseTexture(N = 256) {
  const g = (f, s) => { const v = new Float32Array(f * f); let q = s * 7919 + 1; for (let i = 0; i < v.length; i++) { q = Math.imul(q ^ (q >>> 15), 2246822519) + 0x9e3779b9 | 0; v[i] = ((q ^ (q >>> 13)) >>> 0) / 4294967296; } return (x, y) => { const X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y); let a = X - i, b = Y - j; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b); const at = (p, r) => v[((p % f + f) % f) + ((r % f + f) % f) * f]; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; }; };
  const oc = [4, 8, 16, 32, 64, 128].map((f, i) => g(f, i + 1)), d = new Uint8Array(N * N * 2);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N; let a = 0, b = 0; for (let i = 0; i < 6; i++) { const q = oc[i](u, v); a += (1 - Math.abs(q * 2 - 1)) * [0.34, 0.27, 0.18, 0.12, 0.06, 0.03][i]; b += q * [0, 0, 0.3, 0.3, 0.25, 0.15][i]; } const o = (x + y * N) * 2; d[o] = a * 255; d[o + 1] = b * 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

const SPRITE_GLSL = /* glsl */`
attribute vec4 iA, iB, iC, iD; // xyz size | frame, density, rotation, aspect(sign = mirrored) | tint, seed | velocity, near fade distance
uniform sampler2D uDustSm; uniform mat4 uDustView; uniform vec4 uDustBox; // centre xy (light space), 1/half size
float dustShade(vec3 wp, float soft, float k) { // light left after the dust between wp and the sun
  vec3 l = (uDustView * vec4(wp, 1.0)).xyz; vec2 p = (l.xy - uDustBox.xy) * uDustBox.z; float e = max(abs(p.x), abs(p.y)); if (e > 1.0) return 1.0;
  vec4 s = textureLod(uDustSm, p * 0.5 + 0.5, 0.0); float z = s.g / max(s.r, 1e-3), sd = sqrt(max(s.b / max(s.r, 1e-3) - z * z, 0.0)) + soft;
  float infront = smoothstep(-1.0, 1.0, (z - (l.z - uDustBox.w)) / (sd * 1.6));
  return mix(exp(-s.r * infront * k), 1.0, smoothstep(0.75, 1.0, e));
}`;

const DUST_VERT = HAZE_GLSL + SPRITE_GLSL + /* glsl */`
uniform float uNear; uniform vec4 uFocus; uniform float uExposeFwd;
varying vec4 vUv; varying vec3 vFrame, vDirect, vAmbUp, vAmbSide, vAmbDown, vTint; varying vec4 vHaze, vW; varying vec3 vL0; varying vec3 vL1; varying vec4 vProj;
void main() {
  float size = iA.w, asp = abs(iB.w), flip = sign(iB.w); vec3 c = iA.xyz;
  vec3 vc = (viewMatrix * vec4(c, 1.0)).xyz; float dist = -vc.z, dens = iB.y;
  // never blind the player: thin out what comes near the lens
  float nf = smoothstep(uNear * 0.35, uNear + size * 0.9, length(vc) - size * 0.2); dens *= nf * nf;
  if (uFocus.w > 0.0) { // chase view: thin out what hangs between the lens and the player's bird (uFocus = its body, w = how much)
    vec3 fv = (viewMatrix * vec4(uFocus.xyz, 1.0)).xyz; float fd = max(-fv.z, 0.5), dz = max(dist, 0.4); vec2 dv = (vc.xy / dz - fv.xy / fd) * fd; float low = smoothstep(0.0, -1.2, dv.y), off = length(vec2(dv.x, dv.y * mix(1.0, 0.3, low))); // also over the road just behind it, where its fresh footprints are
    dens *= 1.0 - uFocus.w * (1.0 - smoothstep(0.5, 1.3 + size * 0.7 * min(fd / dz, 2.0), off)) * (1.0 - smoothstep(fd - 0.7, fd + 0.3 + max(uFocus.w - 0.7, 0.0) * 8.0, dist)); }
  if (dens < 0.004 || dist < -size) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), F = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float rot = iB.z, pix = floor((iB.x + 0.001) / 16.0);
  if (pix == 2.0) { vec2 v = (viewMatrix * vec4(iD.xyz, 0.0)).xy; float l = length(v); if (l > 0.02) { rot = atan(v.y, v.x); flip = 1.0; if (v.x < 0.0) { rot -= 3.14159265; flip = -1.0; } } asp = mix(1.0, asp, clamp(l / (length(iD.xyz) + 0.01), 0.0, 1.0)); }
  float cs = cos(rot), sn = sin(rot); vec2 q = position.xy, k = q * vec2(asp, 1.0) * size;
  vec2 o = vec2(k.x * cs - k.y * sn, k.x * sn + k.y * cs); vec3 wp = c + R * o.x + U * o.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); vProj = gl_Position;
  vUv = vec4(q.x * flip * 0.5 + 0.5, 0.5 - q.y * 0.5, wp.x * 0.31 + iC.w * 7.0, wp.y * 0.31 + wp.z * 0.23 + iC.w * 3.0);
  float base = pix * 16.0, f = clamp(iB.x - base, 0.0, 14.999); vFrame = vec3(base + floor(f), base + floor(f) + 1.0, fract(f));
  // sun in the frame of the sprite
  vec3 s = vec3(dot(uSunDir, R), dot(uSunDir, U), dot(uSunDir, F)); s.xy = vec2(s.x * cs + s.y * sn, -s.x * sn + s.y * cs); s.x *= flip;
  vec3 w = s * s; vL0 = vec3(s.x > 0.0 ? w.x : 0.0, s.x < 0.0 ? w.x : 0.0, s.y > 0.0 ? w.y : 0.0); vL1 = vec3(s.y < 0.0 ? w.y : 0.0, s.z > 0.0 ? w.z : 0.0, s.z < 0.0 ? w.z : 0.0);
  // sun visibility at a point pushed towards the sun side of the puff
  vec3 sp = c + (R * o.x + U * o.y) * 0.75; float sh = karooShadowDither(sp + uSunDir * size * 0.12, size * 0.3, fract(iC.w * 13.7 + position.x * 0.37 + position.y * 0.71));
  sh = 0.5 * (sh + karooShadow(sp)); sh = 0.2 + 0.8 * sh; // lit dust next to it scatters light into the shade
  sh *= 0.2 + 0.8 * dustShade(sp + uSunDir * size * 0.35, size * 0.5, 0.42);
  vec3 ray = normalize(wp - uCamPos); float cosA = dot(ray, uSunDir);
  float phase = 0.17 + 0.72 * karooPhase(cosA, 0.58) + 0.14 * karooPhase(cosA, 0.85) * uExposeFwd + 0.10 * karooPhase(cosA, -0.3);
  vDirect = uSunColor * sh * phase; vAmbUp = karooAmbient(vec3(0.0, 1.0, 0.0)); vAmbSide = karooAmbient(-F); vAmbDown = karooAmbient(vec3(0.0, -1.0, 0.0));
  vTint = iC.rgb; vHaze = karooHazeST(wp); vW = vec4(dens, dist, size, flip);
}`;
const DUST_FRAG = /* glsl */`
uniform sampler2D uAtA, uAtB, uAtMv, uNoise, uDepthTex; uniform vec4 uDepthInfo; // near, far, mode (0 none, 1 raw depth, 2 linear), soft scale
varying vec4 vUv; varying vec3 vFrame, vDirect, vAmbUp, vAmbSide, vAmbDown, vTint; varying vec4 vHaze, vW; varying vec3 vL0; varying vec3 vL1; varying vec4 vProj;
vec2 cell(vec2 uv, float f) { return (clamp(uv, 0.004, 0.996) + vec2(mod(f, 8.0), floor(f / 8.0))) * 0.125; }
void main() {
  vec2 p = vProj.xy / vProj.w * 0.5 + 0.5, uv = vUv.xy; float t = vFrame.z, soft = 1.0, r2 = dot(uv - 0.5, uv - 0.5) * 4.0;
  if (r2 > 1.0) discard;
  if (uDepthInfo.z > 0.5) {
    float d = texture2D(uDepthTex, p).r; if (uDepthInfo.z < 1.5) d = uDepthInfo.x * uDepthInfo.y / (uDepthInfo.y - d * (uDepthInfo.y - uDepthInfo.x));
    float bulge = sqrt(1.0 - r2) * vW.z * 0.5, z0 = vW.y + bulge; // thickness of the puff that is in front of the surface
    soft = clamp((d - (vW.y - bulge)) / (2.0 * bulge + 0.12), 0.0, 1.0); soft = soft * soft * (3.0 - 2.0 * soft); if (soft < 0.004) discard;
  }
  vec2 m0 = (texture2D(uAtMv, cell(uv, vFrame.x)).rg - 0.5) * 0.5, m1 = (texture2D(uAtMv, cell(uv, vFrame.y)).rg - 0.5) * 0.5;
  vec2 n = texture2D(uNoise, vUv.zw * 0.55).rg; vec2 wob = (n - 0.5) * 0.035;
  vec2 c0 = cell(uv - m0 * t + wob, vFrame.x), c1 = cell(uv + m1 * (1.0 - t) + wob, vFrame.y);
  vec4 a = mix(texture2D(uAtA, c0), texture2D(uAtA, c1), t);
  float x = a.a; x = clamp(x * (1.0 + (n.r + n.g - 1.0) * 1.5 * (1.0 - x)) - 0.006, 0.0, 0.992);
  float alpha = 1.0 - exp(log(1.0 - x) * vW.x * soft); if (alpha < 0.003) discard;
  vec4 b = mix(texture2D(uAtB, c0), texture2D(uAtB, c1), t);
  float dir = dot(a.rgb, vL0) + dot(b.rgb, vL1), side = 0.5 * (a.r + a.g);
  dir = mix(dir, 1.0, 0.12 * (1.0 - x));
  vec3 sun = vDirect * pow(vec3(dir), vec3(1.0, 1.1, 1.2)) * 1.08; // long paths redden
  vec3 amb = vAmbUp * (0.15 + 0.85 * a.b) * 0.66 + vAmbSide * (0.2 + 0.8 * side) * 0.46 + vAmbDown * b.r * 0.34;
  vec3 col = vTint * (sun + amb) * vec3(1.0);
  col = col * vHaze.a + vHaze.rgb;
  if (uDepthInfo.z < 0.5) col = pow(col / (1.0 + dot(col, vec3(0.333))), vec3(0.4545)); // no pipeline: straight to the canvas
  gl_FragColor = vec4(col * alpha, alpha);
}`;
const SHADOW_VERT = SPRITE_GLSL.replace(/uniform[\s\S]*$/, '') + /* glsl */`
uniform mat4 uDustView; uniform vec4 uDustBox; varying vec4 vP;
void main() { vec3 l = (uDustView * vec4(iA.xyz, 1.0)).xyz; vec2 p = (l.xy - uDustBox.xy + position.xy * iA.w * vec2(mix(1.0, abs(iB.w), 0.5), 1.0) * 0.85) * uDustBox.z; vP = vec4(position.xy, iB.y, l.z - uDustBox.w); gl_Position = vec4(p, 0.0, 1.0); }`;
const SHADOW_FRAG = /* glsl */`varying vec4 vP; void main() { float r = dot(vP.xy, vP.xy); if (r > 1.0) discard; float t = vP.z * 0.75 * (1.0 - r) * (1.0 - r); gl_FragColor = vec4(t, t * vP.w, t * vP.w * vP.w, 1.0); }`;
const QUAD_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// half-res helper: R = linear depth, G = sun light left after the dust
const DOWN_FRAG = HAZE_GLSL + SPRITE_GLSL.replace(/attribute[^\n]*\n/, '') + /* glsl */`
uniform sampler2D uDepthTex; uniform vec4 uDepthInfo; uniform mat4 uInvProj, uCamWorld; uniform vec2 uFull; varying vec2 vUv;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * DIV; ivec2 mx = ivec2(uFull) - 1; float a = texelFetch(uDepthTex, min(p, mx), 0).r, b = texelFetch(uDepthTex, min(p + ivec2(1, 0), mx), 0).r, c = texelFetch(uDepthTex, min(p + ivec2(0, 1), mx), 0).r, e = texelFetch(uDepthTex, min(p + 1, mx), 0).r;
  bool odd = ((int(gl_FragCoord.x) + int(gl_FragCoord.y)) & 1) == 1; float d = odd ? min(min(a, b), min(c, e)) : max(max(a, b), max(c, e));
  float z = uDepthInfo.x * uDepthInfo.y / (uDepthInfo.y - d * (uDepthInfo.y - uDepthInfo.x)), s = 1.0;
  if (z < 140.0) { vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vec3 wp = (uCamWorld * vec4(v.xyz / v.w, 1.0)).xyz; s = dustShade(wp, 0.25, 1.0); if (s < 0.985) s = mix(1.0, s, karooShadow(wp + uSunDir * 0.12)); else s = 1.0; }
  gl_FragColor = vec4(z, s, 0.0, 1.0);
}`;
const COMP_FRAG = HAZE_GLSL + /* glsl */`
uniform sampler2D uScene, uDust, uHalf, uDepthTex, uNoise; uniform vec4 uDepthInfo; uniform vec2 uHalfSize, uFull; uniform float uTime, uShimmer; uniform mat4 uInvProj, uCamWorld; varying vec2 vUv;
float lin(vec2 uv) { float d = textureLod(uDepthTex, uv, 0.0).r; return uDepthInfo.x * uDepthInfo.y / (uDepthInfo.y - d * (uDepthInfo.y - uDepthInfo.x)); }
void main() {
  float z = lin(vUv); vec2 uv = vUv;
  if (uShimmer > 0.0 && z > 70.0) { // heat shimmer: only light that grazes the hot ground far away
    vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 r = normalize((uCamWorld * vec4(v.xyz, 0.0)).xyz); float k = smoothstep(70.0, 260.0, z) * exp(-pow(abs(r.y + 0.004) * 42.0, 2.0)) * uShimmer;
    if (k > 0.01) { float az = atan(r.x, r.z) * 9.0; vec2 n = textureLod(uNoise, vec2(az, r.y * 26.0 - uTime * 0.21), 0.0).rg - 0.5, m = textureLod(uNoise, vec2(az * 2.3 + 0.4, r.y * 60.0 - uTime * 0.47), 0.0).rg - 0.5; vec2 o = (n + m * 0.7) * vec2(1.0, 2.4) * k * 1.9 / uFull; if (lin(vUv + o) > 60.0) uv += o; }
  }
  vec3 col = textureLod(uScene, uv, 0.0).rgb;
  // depth-aware upsampling of the half-res dust
  vec2 g = vUv * uHalfSize - 0.5, f = fract(g); ivec2 b = ivec2(floor(g)), mx = ivec2(uHalfSize) - 1; vec4 sum = vec4(0.0); float ws = 0.0, sh = 0.0;
  for (int i = 0; i < 4; i++) { ivec2 o = ivec2(i & 1, i >> 1), q = clamp(b + o, ivec2(0), mx); vec2 h = texelFetch(uHalf, q, 0).rg; float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 0.002; w *= 1.0 / (0.02 + abs(h.r - z) / z); sum += texelFetch(uDust, q, 0) * w; sh += h.g * w; ws += w; }
  sum /= ws; sh /= ws;
  col *= mix(vec3(0.34, 0.42, 0.56), vec3(1.0), sh); // the shadow of dust keeps the blue sky light
  gl_FragColor = vec4(col * (1.0 - sum.a) + sum.rgb, 1.0);
}`;

export async function createBillows(ctx) {
  const MAX = { low: 420, medium: 850, high: 1500, ultra: 2200 }[ctx.quality] || 1500, resDiv = { low: 3, medium: 2, high: 2, ultra: 2 }[ctx.quality] || 2;
  const at = await loadAtlas(import.meta.env?.BASE_URL || '/', 1), noise = noiseTexture(), R = ctx.renderer;
  const F = () => new Float32Array(MAX), X = F(), Y = F(), Z = F(), VX = F(), VY = F(), VZ = F(), AGE = F(), LIFE = F(), S0 = F(), S1 = F(), DEN = F(), ROT = F(), RV = F(), ASP = F(), FA = F(), FB = F(), G0 = F(), GX = F(), GZ = F(), OX = F(), OZ = F(), CR = F(), CG = F(), CB = F(), SEED = F(), DRAG = F(), RISE = F(), IN = F(), PH = F(), GROW = F(), WF = F();
  const SQ = new Uint8Array(MAX), alive = new Uint8Array(MAX), order = new Uint16Array(MAX), key = F(), free = new Uint16Array(MAX); let nAlive = 0, nFree = MAX; for (let i = 0; i < MAX; i++) free[i] = MAX - 1 - i;
  // 17 vertex disc: light is evaluated per vertex, so shadows of legs and bodies cut through the dust
  const pos = [0, 0, 0], idx = [], RN = 8; for (const r of [0.55, 1.03 / Math.cos(Math.PI / RN)]) for (let i = 0; i < RN; i++) pos.push(Math.cos(i / RN * 6.2831853) * r, Math.sin(i / RN * 6.2831853) * r, 0);
  for (let i = 0; i < RN; i++) { const j = (i + 1) % RN; idx.push(0, 1 + i, 1 + j, 1 + i, 1 + RN + i, 1 + RN + j, 1 + i, 1 + RN + j, 1 + j); }
  const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  const data = new Float32Array(MAX * STRIDE), ib = new THREE.InstancedInterleavedBuffer(data, STRIDE); ib.setUsage(THREE.DynamicDrawUsage); ['iA', 'iB', 'iC', 'iD'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4))); geo.instanceCount = 0;
  const hf = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false };
  const smRT = new THREE.WebGLRenderTarget(SM, SM, hf), dustRT = new THREE.WebGLRenderTarget(4, 4, hf), halfRT = new THREE.WebGLRenderTarget(4, 4, { ...hf, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const smU = { uDustSm: { value: smRT.texture }, uDustView: { value: new THREE.Matrix4() }, uDustBox: { value: new THREE.Vector4(0, 0, 1 / SM_HALF, 0) } }, depthInfo = { value: new THREE.Vector4(0.1, 6000, 0, 0) }, depthTex = { value: null };
  const uExposeFwd = { value: 1 }, blend = { transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  const mkDust = (extra) => new THREE.ShaderMaterial({ uniforms: { ...hazeUniforms, ...smU, uNear: { value: 3.2 }, uFocus: ctx.uniforms.uFocus || { value: new THREE.Vector4() }, uExposeFwd, uAtA: { value: at.a }, uAtB: { value: at.b }, uAtMv: { value: at.mv }, uNoise: { value: noise }, uDepthTex: depthTex, uDepthInfo: depthInfo }, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, ...blend, ...extra });
  const mat = mkDust({ depthTest: false, side: THREE.DoubleSide }), flatMat = mkDust({ depthTest: true, side: THREE.DoubleSide }); flatMat.uniforms.uDepthInfo = { value: new THREE.Vector4(0, 0, 0, 0) };
  const mesh = new THREE.Mesh(geo, mat), sMesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: smU, vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide }));
  sMesh.material.uniforms = { uDustView: smU.uDustView, uDustBox: smU.uDustBox };
  const sceneMesh = new THREE.Mesh(geo, flatMat); sceneMesh.renderOrder = 50; for (const m of [mesh, sMesh, sceneMesh]) m.frustumCulled = false; ctx.scene.add(sceneMesh);
  const wrap = (m) => { const s = new THREE.Scene(); s.matrixWorldAutoUpdate = false; s.add(m); return s; }, dustScene = wrap(mesh), smScene = wrap(sMesh);
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); const ocam = new THREE.Camera();
  const inv = { value: new THREE.Matrix4() }, cw = { value: new THREE.Matrix4() }, full = { value: new THREE.Vector2() };
  const quad = (fs, u) => { const m = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: u, vertexShader: QUAD_VERT, fragmentShader: fs, depthTest: false, depthWrite: false })); m.frustumCulled = false; return m; };
  const down = quad(DOWN_FRAG.replace('DIV', String(resDiv)), { ...hazeUniforms, ...smU, uDepthTex: depthTex, uDepthInfo: depthInfo, uInvProj: inv, uCamWorld: cw, uFull: full }), comp = quad(COMP_FRAG, { ...hazeUniforms, uScene: { value: null }, uDust: { value: dustRT.texture }, uHalf: { value: halfRT.texture }, uDepthTex: depthTex, uNoise: { value: noise }, uDepthInfo: depthInfo, uHalfSize: { value: new THREE.Vector2() }, uFull: full, uTime: ctx.uniforms.uTime, uShimmer: { value: ctx.quality === 'low' ? 0 : 1 }, uInvProj: inv, uCamWorld: cw });
  const downScene = wrap(down), compScene = wrap(comp); smRT.texture.name = 'dust.shadow'; dustRT.texture.name = 'dust.color';
  let hooked = 0, tNow = 0;

  // Reused parameter object: set fields, call spawn(p). No allocation.
  const P = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0.3, s1: 1, life: 1, dens: 1, seq: 0, f0: 0, f1: 15, asp: 1, drag: 2, rise: 0, fadeIn: 0.05, rotV: 0, rot: 0, g: 0, gx: 0, gz: 0, r: 0.6, gc: 0.4, b: 0.25, grow: 3, wind: 1 };
  const DEF = { ...P }, KEYS = Object.keys(DEF); const begin = () => { for (let i = 0; i < KEYS.length; i++) P[KEYS[i]] = DEF[KEYS[i]]; return P; };
  const only = new URLSearchParams(location.search).get('fxseq'); // debug: draw one kind of puff
  function spawn() {
    if (only !== null && P.seq !== +only) return -1;
    let i; if (nFree > 0) i = free[--nFree]; else { let best = 2, bi = 0; for (let k = 0; k < 24; k++) { const j = order[(Math.random() * nAlive) | 0], q = 1 - AGE[j] / LIFE[j]; if (q < best) { best = q; bi = j; } } if (best > 0.35) return -1; i = bi; alive[i] = 2; }
    if (alive[i] !== 2) order[nAlive++] = i; alive[i] = 1;
    X[i] = OX[i] = P.x; Y[i] = P.y; Z[i] = OZ[i] = P.z; VX[i] = P.vx; VY[i] = P.vy; VZ[i] = P.vz; AGE[i] = 0; LIFE[i] = P.life; S0[i] = P.s0; S1[i] = P.s1; DEN[i] = P.dens; SQ[i] = P.seq; FA[i] = P.f0; FB[i] = P.f1; ASP[i] = P.asp * (Math.random() < 0.5 ? -1 : 1); DRAG[i] = P.drag; RISE[i] = P.rise; IN[i] = P.fadeIn; ROT[i] = P.rot; RV[i] = P.rotV; G0[i] = P.g; GX[i] = P.gx; GZ[i] = P.gz; CR[i] = P.r; CG[i] = P.gc; CB[i] = P.b; SEED[i] = Math.random(); PH[i] = Math.random() * 6.283; GROW[i] = P.grow; WF[i] = P.wind; return i;
  }
  function update(dt, racers, cam) {
    tNow += dt; const w = ctx.uniforms.uWind.value, e = cam.matrixWorldInverse.elements, a = e[2], b = e[6], c = e[10], nr = racers.length; let n = 0;
    for (let k = 0; k < nAlive; k++) { const i = order[k]; AGE[i] += dt; if (AGE[i] >= LIFE[i]) { alive[i] = 0; free[nFree++] = i; continue; } order[n++] = i;
      const t = AGE[i] / LIFE[i], g = G0[i] + (X[i] - OX[i]) * GX[i] + (Z[i] - OZ[i]) * GZ[i], h = Math.max(0, Y[i] - g), kd = 1 - Math.exp(-DRAG[i] * dt), wk = WF[i] * Math.min(1, 0.3 + 0.32 * h), ph = PH[i], S = S0[i] + (S1[i] - S0[i]) * (1 - Math.exp(-GROW[i] * t)) / (1 - Math.exp(-GROW[i]));
      const cx = Math.sin(Y[i] * 1.1 + tNow * 0.7 + ph) + Math.sin(Z[i] * 0.45 + tNow * 0.31), cz = Math.sin(X[i] * 0.47 - tNow * 0.37 + ph) + Math.sin(Y[i] * 1.3 + ph * 2 - tNow * 0.5), q = 0.22 * Math.min(1, S * 0.6);
      VX[i] += (w.x * wk + cx * q - VX[i]) * kd; VZ[i] += (w.z * wk + cz * q - VZ[i]) * kd; VY[i] += (RISE[i] * (1 - t) + Math.sin(X[i] * 0.6 + Z[i] * 0.5 + ph) * 0.07 - VY[i]) * kd;
      for (let r = 0; r < nr; r++) { const o = racers[r], dx = X[i] - o.x, dz = Z[i] - o.z, d2 = dx * dx + dz * dz; if (d2 < 3.2 && h < 2.4 && o.speed > 2) { const f = (1 - d2 / 3.2) * Math.min(1, dt * 5) * 0.42; VX[i] += (o.vx - VX[i]) * f * 0.5 + dx * f * 2.2; VZ[i] += (o.vz - VZ[i]) * f * 0.5 + dz * f * 2.2; VY[i] += f * 0.8; } } // birds plough through and drag dust along
      X[i] += VX[i] * dt; Y[i] += VY[i] * dt; Z[i] += VZ[i] * dt; ROT[i] += RV[i] * dt; const lo = g + S * 0.2; if (Y[i] < lo) { Y[i] += (lo - Y[i]) * Math.min(1, dt * 12); if (VY[i] < 0) VY[i] = 0; }
      key[i] = a * X[i] + b * Y[i] + c * Z[i]; }
    nAlive = n;
    for (let k = 1; k < n; k++) { const v = order[k], q = key[v]; let j = k - 1; if (key[order[j]] <= q) continue; while (j >= 0 && key[order[j]] > q) { order[j + 1] = order[j]; j--; } order[j + 1] = v; } // almost sorted from the last frame
    for (let k = 0, o = 0; k < n; k++, o += STRIDE) { const i = order[k], t = AGE[i] / LIFE[i], gr = (1 - Math.exp(-GROW[i] * t)) / (1 - Math.exp(-GROW[i])), S = S0[i] + (S1[i] - S0[i]) * gr;
      const fi = Math.min(1, AGE[i] / IN[i]), fo = 1 - t, thin = S0[i] / S; let den = DEN[i] * (0.25 + 0.75 * thin) * fi * fi * (3 - 2 * fi) * fo * fo * (1 + 2 * t); // dilution by growth, then a smooth end
      data[o] = X[i]; data[o + 1] = Y[i]; data[o + 2] = Z[i]; data[o + 3] = S; data[o + 4] = SQ[i] * 16 + FA[i] + (FB[i] - FA[i]) * Math.min(0.999, Math.pow(t, 0.72)); data[o + 5] = den; data[o + 6] = ROT[i]; data[o + 7] = ASP[i]; data[o + 8] = CR[i]; data[o + 9] = CG[i]; data[o + 10] = CB[i]; data[o + 11] = SEED[i]; data[o + 12] = VX[i]; data[o + 13] = VY[i]; data[o + 14] = VZ[i]; data[o + 15] = 0; }
    geo.instanceCount = n; ib.clearUpdateRanges(); if (n) { ib.addUpdateRange(0, n * STRIDE); ib.needsUpdate = true; }
    sceneMesh.visible = !(hooked > 0 || ctx.systems.pipeline?.dustHook); if (hooked > 0) hooked--;
  }
  const sx = new THREE.Vector3(), sy = new THREE.Vector3(), sz = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), foc = new THREE.Vector3(), cc = new THREE.Color();
  function shadowMap(renderer) {
    sz.copy(hazeUniforms.uSunDir.value); sx.crossVectors(up, sz).normalize(); sy.crossVectors(sz, sx); smU.uDustView.value.set(sx.x, sx.y, sx.z, 0, sy.x, sy.y, sy.z, 0, sz.x, sz.y, sz.z, 0, 0, 0, 0, 1);
    ctx.camera.getWorldDirection(foc); foc.y = 0; foc.normalize().multiplyScalar(SM_HALF * 0.55).add(ctx.camera.position); foc.y = ctx.uniforms.uPlayerPos.value.y; foc.applyMatrix4(smU.uDustView.value);
    const tx = 2 * SM_HALF / SM; smU.uDustBox.value.set(Math.round(foc.x / tx) * tx, Math.round(foc.y / tx) * tx, 1 / SM_HALF, foc.z); renderer.setRenderTarget(smRT); renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false); if (geo.instanceCount) renderer.render(smScene, ocam);
  }
  function renderPass({ renderer, input, output, depthTexture, width, height }) {
    hooked = 3; sceneMesh.visible = false; const cam = ctx.camera, hw = Math.ceil(width / resDiv), hh = Math.ceil(height / resDiv); if (dustRT.width !== hw || dustRT.height !== hh) { dustRT.setSize(hw, hh); halfRT.setSize(hw, hh); }
    const ac = renderer.autoClear, sa = renderer.shadowMap.autoUpdate, ca = renderer.getClearAlpha(); renderer.getClearColor(cc); renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
    if (!ctx.systems.lighting) hazeUniforms.uCamPos.value.copy(cam.position);
    inv.value.copy(cam.projectionMatrixInverse); cw.value.copy(cam.matrixWorld); full.value.set(width, height); comp.material.uniforms.uHalfSize.value.set(hw, hh); depthTex.value = depthTexture; depthInfo.value.set(cam.near, cam.far, 1, 1);
    shadowMap(renderer); renderer.setRenderTarget(halfRT); renderer.render(downScene, ocam);
    depthTex.value = halfRT.texture; depthInfo.value.z = 2; renderer.setRenderTarget(dustRT); renderer.clear(true, false, false); if (geo.instanceCount) renderer.render(dustScene, cam);
    depthTex.value = depthTexture; depthInfo.value.z = 1; comp.material.uniforms.uScene.value = input.texture; renderer.setRenderTarget(output); renderer.render(compScene, ocam);
    renderer.setClearColor(cc, ca); renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sa;
  }
  function reset() { while (nAlive) { const i = order[--nAlive]; alive[i] = 0; free[nFree++] = i; } geo.instanceCount = 0; }
  return { geometryRef: geo, P: begin, spawn, update, renderPass, reset, get count() { return nAlive; }, max: MAX, noise, smUniforms: smU, uniforms: mat.uniforms, preShadow: shadowMap, isHooked: () => hooked > 0 };
}
