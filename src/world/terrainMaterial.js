// Ground shader: height-blended scanned soils in two texture arrays, offset-randomised tiling, macro colour, triplanar rock, relief near the camera.
import * as THREE from 'three';
export const L = 8, SIZE = 1024; // layers: 0 compact sand, 1 red laterite, 2 gravelly sand, 3 rocky trail, 4 stony veld, 5 cracked mud, 6 rock face, 7 scree
const lin = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
async function loadLayers(aniso) {
  const mk = (srgb) => { const t = new THREE.DataArrayTexture(new Uint8Array(SIZE * SIZE * 4 * L), SIZE, SIZE, L); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; return t; };
  const C = mk(true), D = mk(false), P = SIZE * SIZE, mean = [];
  const img = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); };
  const cv = new OffscreenCanvas(SIZE * 4, SIZE), g = cv.getContext('2d', { willReadFrequently: true });
  await Promise.all([...Array(L).keys()].map(async (l) => {
    const [c, d] = await Promise.all([img(`/tex/ground/${l}_c.webp`), img(`/tex/ground/${l}_d.webp`)]);
    g.drawImage(c, 0, 0); const a = g.getImageData(0, 0, SIZE, SIZE).data; g.drawImage(d, 0, 0); const b = g.getImageData(0, 0, SIZE * 4, SIZE).data, o = l * P * 4, m = [0, 0, 0]; c.close(); d.close();
    for (let i = 0; i < P; i++) { const q = ((i / SIZE) | 0) * SIZE * 4 + (i % SIZE), k = o + i * 4; C.image.data[k] = a[i * 4]; C.image.data[k + 1] = a[i * 4 + 1]; C.image.data[k + 2] = a[i * 4 + 2]; C.image.data[k + 3] = b[(q + 2 * SIZE) * 4]; D.image.data[k] = b[q * 4]; D.image.data[k + 1] = b[(q + SIZE) * 4]; D.image.data[k + 2] = b[(q + 2 * SIZE) * 4]; D.image.data[k + 3] = b[(q + 3 * SIZE) * 4]; if (i % 61 === 0) { m[0] += a[i * 4]; m[1] += a[i * 4 + 1]; m[2] += a[i * 4 + 2]; } }
    const n = Math.ceil(P / 61); mean[l] = lin(m[0] / n, m[1] / n, m[2] / n);
  }));
  C.needsUpdate = D.needsUpdate = true; return { C, D, mean };
}
// tileable smooth noise: R,G,B three independent fields, A = bush-like blobs
function noiseTexture() {
  const S = 512, d = new Uint8Array(S * S * 4); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const field = (cells) => { const g = Float32Array.from({ length: cells * cells }, rnd); return (x, y) => { const u = (x / S) * cells, v = (y / S) * cells, i = u | 0, j = v | 0, a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), w = (p, q) => g[(q % cells) * cells + (p % cells)]; return (w(i, j) * (1 - s) + w(i + 1, j) * s) * (1 - t) + (w(i, j + 1) * (1 - s) + w(i + 1, j + 1) * s) * t; }; };
  for (let c = 0; c < 3; c++) { const f = [field(16), field(32), field(64), field(128)]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) d[(y * S + x) * 4 + c] = (f[0](x, y) * 0.5 + f[1](x, y) * 0.26 + f[2](x, y) * 0.15 + f[3](x, y) * 0.09) * 255; }
  const A = new Float32Array(S * S); for (let i = 0; i < 1500; i++) { const cx = rnd() * S, cy = rnd() * S, r = 2.5 + rnd() * rnd() * 7, h = 0.6 + rnd() * 0.4; for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) { const q = Math.hypot(x, y) / r; if (q < 1) { const p = ((cy + y + S) % S | 0) * S + ((cx + x + S) % S | 0); A[p] = Math.max(A[p], h * (1 - q * q * q)); } } }
  for (let i = 0; i < S * S; i++) d[i * 4 + 3] = A[i] * 255;
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 1; t.needsUpdate = true; return t;
}
const FRAG_PARS = /* glsl */`
precision highp sampler2DArray;
varying vec3 vGP; varying vec3 vGN; varying vec3 vGR; varying vec3 vGM;
uniform sampler2DArray tGC, tGD; uniform sampler2D tGN; uniform vec3 uGMean[8]; uniform vec3 uSunDir; uniform sampler2D tCan; uniform vec4 uCan; uniform float uLen;
vec3 gAlb, gNrm; float gRough, gAO, gSun;
vec3 gUv; vec3 gCd; vec4 gDd; float gHd;
vec3 gBest; float gBestW, gBestT; bool gFar; float gK; // tiling cell, from low frequency noise
void gTap(int l, vec2 uv, vec2 dx, vec2 dy) { // two randomly offset taps, blended where the noise index changes
  float k = gK * 9.0 + float(l) * 3.1, i = floor(k), f = fract(k); vec2 oa = fract(sin(vec2(3.1, 7.7) * i) * 43.7), ob = fract(sin(vec2(3.1, 7.7) * (i + 1.0)) * 43.7); vec3 L0 = vec3(uv + oa, float(l)), L1 = vec3(uv + ob, float(l));
  float t = smoothstep(0.32, 0.68, f); gUv = t < 0.5 ? L0 : L1;
  if (t <= 0.0 || t >= 1.0) { vec3 q = t <= 0.0 ? L0 : L1; vec4 c = textureGrad(tGC, q, dx, dy); gCd = c.rgb; gHd = c.a; gDd = textureGrad(tGD, q, dx, dy); }
  else { vec4 a = textureGrad(tGC, L0, dx, dy), b = textureGrad(tGC, L1, dx, dy); t = smoothstep(0.0, 1.0, clamp((t - 0.5 + (b.a - a.a) * 0.6) * 1.8 + 0.5, 0.0, 1.0)); gCd = mix(a.rgb, b.rgb, t); gHd = mix(a.a, b.a, t); gDd = mix(textureGrad(tGD, L0, dx, dy), textureGrad(tGD, L1, dx, dy), t); }
}
vec3 gSumC; vec2 gSumN; float gSumW, gSumAO, gSumH;
void gLayer(int l, float w, float tile, vec3 col, float keep, float nk, vec2 p, vec2 dx, vec2 dy) {
  if (w < 0.02) return; if (gFar) { gSumC += col * w; gSumAO += w; gSumH += 0.5 * w; gSumW += w; return; }
  gTap(l, p / tile, dx / tile, dy / tile);
  vec3 c = mix(pow(gCd / uGMean[l], vec3(1.35)) * col, gCd, keep); float ww = w * exp2((gHd - 0.5) * 7.0 * (1.0 - w)); // stones stick out of the softer layer
  gSumC += c * ww; gSumN += (gDd.rg * 2.0 - 1.0) * nk * ww; gSumAO += gDd.a * ww; gSumH += gHd * ww; gSumW += ww; if (ww > gBestW) { gBestW = ww; gBest = gUv; gBestT = tile; }
}
`;
const FRAG_MAIN = /* glsl */`
{
  vec3 N = normalize(vGN); vec2 p = vGP.xz, dx = dFdx(p), dy = dFdy(p); float cd = length(cameraPosition - vGP);
  vec4 m0 = texture2D(tGN, p / 510.0), m1 = texture2D(tGN, p / 97.0 + 0.31), m2 = texture2D(tGN, p.yx / 23.0 + 0.7);
  gK = texture2D(tGN, p / 71.0).g; gFar = cd > 170.0 + 30.0 * m2.g;
  float half_ = vGR.y / 1000.0, lat = vGR.x / 200.0, edge = abs(lat) - half_ + (m2.r - 0.5) * 1.6 + (m1.b - 0.5) * 1.2;
  float steep = 1.0 - N.y, ledgeN = texture2D(tGN, vec2(vGP.y / 88.0 + m0.r * 0.10, 0.37)).r, pan = vGM.x, river = vGM.y, hollow = max(0.0, vGM.z * 2.0 - 1.0);
  float roadW = 1.0 - smoothstep(-0.7, 0.6, edge), bermW = smoothstep(-0.7, 0.6, edge) * (1.0 - smoothstep(2.0, 5.5, edge));
  // the road, drawn by its own coordinates: grader streaks, wheel tracks, windrows of loose gravel between them
  float along = vGR.z / 12.0; vec2 ra = vec2(lat, along); float wob = (textureLod(tGN, vec2(along / 700.0, 0.13), 0.0).g - 0.5) * 3.0, wander = wob * 0.8 + (textureLod(tGN, vec2(along / 160.0, 0.71), 0.0).r - 0.5) * 1.1 + (m2.b - 0.5) * 0.10; vec2 rx = dFdx(ra), ry = dFdy(ra); vec4 gx = vec4(rx.x / 19.0, rx.x / 5.3, rx.y / 900.0, rx.y / 260.0), gy = vec4(ry.x / 19.0, ry.x / 5.3, ry.y / 900.0, ry.y / 260.0); vec4 st = vec4(0.5), st2 = vec4(0.5); if (roadW > 0.0) { st = textureGrad(tGN, vec2((lat + wander) / 19.0, along / 900.0), gx.xz, gy.xz); st2 = textureGrad(tGN, vec2((lat + wander) / 5.3 + 0.3, along / 260.0 + 0.6), gx.yw, gy.yw); }
  float r1 = abs(abs(abs(lat + wob) - half_ * 0.42) - 0.82), rutN = r1 + (m2.g - 0.5) * 0.30 + (st2.r - 0.5) * 0.35, rut = (1.0 - smoothstep(0.10, 0.42, rutN)) * roadW;
  float row = smoothstep(0.52, 0.66, st.g * 0.55 + st2.b * 0.45), loose = roadW * clamp(row * 0.9 + smoothstep(half_ * 0.70, half_, abs(lat)) * 0.8 + smoothstep(0.55, 0.7, m2.b * 0.5 + m1.g * 0.5) * 0.4, 0.0, 1.0) * (1.0 - rut * 0.92);
  float mid = (1.0 - smoothstep(0.25, 1.1, abs(lat + wob * 0.6) + (m2.r - 0.5) * 1.1)) * roadW; loose = max(loose, mid * smoothstep(0.35, 0.55, st2.g)); // gravel left standing in the middle
  float wash = sin(along * 8.2 + (m2.r - 0.5) * 7.0 + lat * 0.35) * smoothstep(0.50, 0.64, m1.g * 0.6 + st.b * 0.4) * roadW * (1.0 - loose * 0.7); // corrugations
  float packed = mix(0.25, 1.0, smoothstep(0.46, 0.62, m1.r * 0.6 + m0.b * 0.4)) * mix(0.12, 1.0, smoothstep(0.44, 0.66, st.b * 0.6 + st.r * 0.4)); float relief = (-0.022 * rut + (0.022 * loose + 0.012 * (st2.g - 0.5)) * packed + 0.0075 * wash) * max(roadW, bermW * 0.6) * (1.0 - smoothstep(25.0, 70.0, cd));
  float veld = (1.0 - roadW - bermW) * (1.0 - pan) * (1.0 - river);
  float scree = smoothstep(0.045, 0.16, steep + (m1.r - 0.5) * 0.10), cliff = smoothstep(0.20, 0.34, steep + (m2.r - 0.5) * 0.10); cliff = max(cliff, smoothstep(0.62, 0.66, ledgeN) * smoothstep(0.03, 0.07, steep) * smoothstep(0.44, 0.52, m1.b * 0.6 + m0.b * 0.4) * smoothstep(8.0, 16.0, vGP.y));
  float stony = smoothstep(0.44, 0.60, m0.r * 0.55 + m1.g * 0.45);
  // target colours, linear and physically dry
  vec3 red = mix(vec3(0.285, 0.142, 0.074), vec3(0.330, 0.190, 0.108), smoothstep(0.35, 0.65, m0.g)), pale = vec3(0.375, 0.245, 0.150), dark = vec3(0.175, 0.112, 0.074);
  vec3 cRoad = mix(vec3(0.330, 0.188, 0.112), vec3(0.300, 0.160, 0.092), m0.b);
  gSun = 1.0; gBestW = 0.0; gBest = vec3(0.0); gBestT = 2.0; gSumC = vec3(0.0); gSumN = vec2(0.0); gSumW = 1e-5; gSumAO = 0.0; gSumH = 0.0;
  gLayer(0, roadW * (1.0 - loose), 2.6, mix(cRoad, vec3(0.40, 0.275, 0.18), smoothstep(0.5, 0.7, st.r * 0.5 + m1.b * 0.5) * 0.6) * (0.96 + rut * 0.24 + (st.r - 0.5) * 0.34 + (st2.g - 0.5) * 0.18 + 0.05 * wash), 0.12, 0.9 - rut * 0.45, p, dx, dy);
  gLayer(3, loose + bermW * 0.35, 1.9, cRoad * (0.80 + 0.12 * m2.r), 0.2, 1.0, p, dx, dy);
  gLayer(2, bermW * 0.65 + river * (1.0 - pan), 1.7, mix(cRoad * 1.02, vec3(0.40, 0.27, 0.17), river), 0.1, 1.0, p, dx, dy);
  gLayer(4, veld * (1.0 - stony) * (1.0 - scree), 2.4, mix(red, pale, smoothstep(0.55, 0.75, m1.b) * 0.7), 0.15, 1.0, p, dx, dy);
  gLayer(1, veld * stony * (1.0 - scree), 2.1, mix(red, dark, 0.45), 0.1, 1.0, p, dx, dy);
  gLayer(5, pan, 2.3, vec3(0.43, 0.315, 0.215), 0.1, 1.0, p, dx, dy);
  float hill = smoothstep(4.0, 22.0, vGP.y + (m1.r - 0.5) * 10.0); gLayer(7, veld * scree * (1.0 - cliff), 4.0, mix(mix(dark, red, 0.35 + 0.3 * m1.r), vec3(0.150, 0.112, 0.078) * (0.8 + 0.5 * m0.g), hill * 0.85), 0.3, 1.0, p, dx, dy);
  vec2 tn = gSumN / gSumW; gAlb = gSumC / gSumW; gAO = gSumAO / gSumW; float gh = gSumH / gSumW;
  vec3 n = normalize(N + vec3(tn.x, 0.0, -tn.y) * 1.25);
  if (cd < 70.0) { vec3 P1 = dFdx(vGP), P2 = dFdy(vGP); vec3 R1 = cross(P2, N), R2 = cross(N, P1); float dt = dot(P1, R1); vec3 g = sign(dt) * (dFdx(relief) * R1 + dFdy(relief) * R2); n = normalize(n - g / max(abs(dt), 1e-7) * (1.0 - smoothstep(35.0, 70.0, cd))); }
  if (cd < 14.0) { // small stones throw small shadows towards the camera side
    vec2 sd = uSunDir.xz / max(length(uSunDir.xz), 1e-3), dl = dx / gBestT, dm = dy / gBestT; float lo = 0.5 * log2(max(dot(dl, dl), dot(dm, dm)) * 1048576.0), h0 = textureLod(tGC, gBest, lo).a, up = uSunDir.y / max(length(uSunDir.xz), 1e-3) / 0.045, oc = 0.0; // 4.5 cm of relief
    float jit = 0.7 + 0.6 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 1; i <= 4; i++) { float t = 0.008 * float(i * i) * 0.85 * jit + 0.006; float hh = textureLod(tGC, gBest + vec3(sd * t / gBestT, 0.0), lo).a; oc = max(oc, (hh - h0 - t * up) * 5.0); }
    gSun *= 1.0 - clamp(oc, 0.0, 0.85) * (1.0 - smoothstep(8.0, 14.0, cd)); }
  if (cliff > 0.004) { // rock face from the two side directions
    vec3 q = vGP * vec3(1.0, -1.0, 1.0); vec2 s = smoothstep(0.2, 0.8, vec2(abs(N.x), abs(N.z)) / max(abs(N.x), abs(N.z)) - 0.2 + (m2.g - 0.5) * 0.4); s /= s.x + s.y; float T = 6.0;
    vec3 a = vec3(0.0), b = vec3(0.0), an = vec3(0.0), bn = vec3(0.0); float ao = 0.0;
    if (s.x > 0.01) { gTap(6, q.zy / T, dFdx(q.zy) / T, dFdy(q.zy) / T); a = gCd; an = vec3(0.0, gDd.g * 2.0 - 1.0, gDd.r * 2.0 - 1.0); ao += gDd.a * s.x; }
    if (s.y > 0.01) { gTap(6, q.xy / T, dFdx(q.xy) / T, dFdy(q.xy) / T); b = gCd; bn = vec3(gDd.r * 2.0 - 1.0, gDd.g * 2.0 - 1.0, 0.0); ao += gDd.a * s.y; }
     vec3 rock = (a * s.x + b * s.y) / uGMean[6] * mix(vec3(0.115, 0.080, 0.057), vec3(0.235, 0.178, 0.125), smoothstep(0.58, 0.64, ledgeN));
    gAlb = mix(gAlb, rock, cliff); n = normalize(mix(n, normalize(N + an * s.x + bn * s.y), cliff)); gAO = mix(gAO, ao, cliff);
  }
  float macro = 0.80 + 0.40 * (m0.r * 0.4 + m1.r * 0.35 + m2.r * 0.25); gAlb *= macro * (1.0 - hollow * 0.42) * (1.0 + 0.30 * max(0.0, 1.0 - vGM.z * 2.0) * smoothstep(60.0, 200.0, cd));
  { // plants seen from above: shade and litter at their feet; beyond the last instance they become the colour of the veld
    vec2 cu = (p - uCan.xy) * uCan.zw; float inside = step(0.0, min(cu.x, cu.y)) * step(max(cu.x, cu.y), 1.0); vec2 cv = texture2D(tCan, cu).rg * inside;
    float farK = smoothstep(120.0, 420.0, cd), wild = (1.0 - inside) * (1.0 - cliff) * clamp(texture2D(tGN, p / 310.0).a * 0.9 + texture2D(tGN, p / 127.0).a * 0.6, 0.0, 1.0) * smoothstep(0.25, 0.6, m1.r) * 0.85; wild = max(wild, (1.0 - inside) * (1.0 - cliff) * 0.28); // whole slope greys to olive
    gAlb = mix(gAlb, vec3(0.115, 0.080, 0.052), cv.r * 0.45 * (1.0 - farK)); gAlb = mix(gAlb, vec3(0.30, 0.205, 0.115), cv.g * 0.25);
    gAlb = mix(gAlb, vec3(0.088, 0.078, 0.046), max(clamp(cv.r * 1.5, 0.0, 0.85) * farK, wild)); gAO *= 1.0 - 0.6 * cv.r; gSun *= 1.0 - 0.35 * cv.r * farK; }
  { float sl = along - floor(along / uLen + 0.5) * uLen, wob2 = (m2.g - 0.5) * 0.10; // lime line, thrown by hand, kicked about in the middle
    float ln = 1.0 - smoothstep(0.17, 0.26 + 0.12 * m2.r, abs(sl + wob2)), pw = 1.0 - smoothstep(0.2, 0.95, abs(sl + wob2)); float worn = smoothstep(0.30, 0.52, st2.r * 0.35 + m2.b * 0.35 + gh * 0.45); gAlb = mix(gAlb, vec3(0.60, 0.575, 0.52), roadW * max(ln * (0.35 + 0.6 * worn), pw * 0.16 * worn)); }
  gNrm = n; gRough = clamp(0.93 + (gh - 0.5) * 0.08 - rut * 0.05, 0.8, 1.0); gAO = mix(1.0, gAO, 0.9) * (1.0 - hollow * 0.5);
}
diffuseColor.rgb = gAlb;
`;
export function terrainMaterial(ctx) {
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  const u = { tGC: { value: null }, tGD: { value: null }, tGN: { value: noiseTexture() }, uGMean: { value: Array.from({ length: 8 }, () => new THREE.Color(0.3, 0.2, 0.1)) }, uSunDir: ctx.uniforms.uSunDir, tCan: { value: blank }, uLen: { value: ctx.track.length }, uCan: { value: new THREE.Vector4(0, 0, 1, 1) } };
  const make = (far) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }); m.name = far ? 'ground far' : 'ground';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRoad; attribute vec4 aMask; varying vec3 vGP; varying vec3 vGN; varying vec3 vGR; varying vec3 vGM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGP = position; vGN = normal; vGR = aRoad.xyz; vGM = aMask.xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS).replace('#include <map_fragment>', FRAG_MAIN)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNrm, 0.0)).xyz);')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO; reflectedLight.directDiffuse *= gSun; reflectedLight.directSpecular *= gSun;\n#include <aomap_fragment>');
    };
    m.customProgramCacheKey = () => 'ground' + far; return ctx.patchMaterial(m) || m;
  };
  const ready = loadLayers(Math.min({ low: 1, medium: 2, high: 3, ultra: 8 }[ctx.quality] || 3, ctx.renderer.capabilities.getMaxAnisotropy())).then(({ C, D, mean }) => { u.tGC.value = C; u.tGD.value = D; u.uGMean.value = mean; });
  return { near: make(false), far: make(true), uniforms: u, ready, setCanopy({ tex, rect }) { u.tCan.value = tex; u.uCan.value = rect; } };
}
