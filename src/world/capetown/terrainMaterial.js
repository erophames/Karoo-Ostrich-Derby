// Cape Town ground shader: beach (dry, trodden, firm at the water), tar with paint and wear, paving, lawns. Scanned layers in two texture arrays, tiled with random offsets.
// The sea system draws the water, the dark wet sand and its gloss on top of this.
import * as THREE from 'three';
import { townMap, TOWN_GLSL } from './terrainFar.js';
import { cityLight, CITY_LIGHT_GLSL } from './cityLight.js';
const L = 8, SIZE = 1024, DIR = '/tex/capetown/ground/'; // 0 dry sand, 1 firm sand, 2 shelly sand, 3 smooth tar, 4 coarse tar, 5 paving slabs, 6 lawn, 7 coastal rock and moss
const img = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); };
async function loadLayers(aniso) {
  const mk = (srgb) => { const t = new THREE.DataArrayTexture(new Uint8Array(SIZE * SIZE * 4 * L), SIZE, SIZE, L); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; return t; };
  const C = mk(true), D = mk(false), P = SIZE * SIZE, mean = [], cv = new OffscreenCanvas(SIZE * 4, SIZE), g = cv.getContext('2d', { willReadFrequently: true });
  await Promise.all([...Array(L).keys()].map(async (l) => {
    const [c, d] = await Promise.all([img(`${DIR}${l}_c.webp`), img(`${DIR}${l}_d.webp`)]);
    g.drawImage(c, 0, 0); const a = g.getImageData(0, 0, SIZE, SIZE).data; g.drawImage(d, 0, 0); const b = g.getImageData(0, 0, SIZE * 4, SIZE).data, o = l * P * 4, m = [0, 0, 0]; let n = 0; c.close(); d.close();
    for (let i = 0; i < P; i++) { const q = ((i / SIZE) | 0) * SIZE * 4 + (i % SIZE), k = o + i * 4; for (let j = 0; j < 3; j++) C.image.data[k + j] = a[i * 4 + j]; C.image.data[k + 3] = b[(q + 2 * SIZE) * 4]; D.image.data[k] = b[q * 4]; D.image.data[k + 1] = b[(q + SIZE) * 4]; D.image.data[k + 2] = b[(q + 2 * SIZE) * 4]; D.image.data[k + 3] = b[(q + 3 * SIZE) * 4]; if (i % 61 === 0) { n++; for (let j = 0; j < 3; j++) m[j] += (a[i * 4 + j] / 255) ** 2.2; } }
    mean[l] = new THREE.Color(m[0] / n, m[1] / n, m[2] / n);
  }));
  C.needsUpdate = D.needsUpdate = true; return { C, D, mean };
}
export function noiseTexture() { // tileable: R, G, B three independent smooth fields, A = small round blobs
  const S = 512, d = new Uint8Array(S * S * 4); let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const field = (cells) => { const g = Float32Array.from({ length: cells * cells }, rnd); return (x, y) => { const u = (x / S) * cells, v = (y / S) * cells, i = u | 0, j = v | 0, a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), w = (p, q) => g[(q % cells) * cells + (p % cells)]; return (w(i, j) * (1 - s) + w(i + 1, j) * s) * (1 - t) + (w(i, j + 1) * (1 - s) + w(i + 1, j + 1) * s) * t; }; };
  for (let c = 0; c < 3; c++) { const f = [field(16), field(32), field(64), field(128)]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) d[(y * S + x) * 4 + c] = (f[0](x, y) * 0.5 + f[1](x, y) * 0.26 + f[2](x, y) * 0.15 + f[3](x, y) * 0.09) * 255; }
  const A = new Float32Array(S * S); for (let i = 0; i < 1900; i++) { const cx = rnd() * S, cy = rnd() * S, r = 3 + rnd() * 5, h = 0.6 + rnd() * 0.4; for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) { const q = Math.hypot(x, y * 0.8) / r; if (q < 1) { const p = ((cy + y + S) % S | 0) * S + ((cx + x + S) % S | 0); A[p] = Math.max(A[p], h * (1 - q * q)); } } }
  for (let i = 0; i < S * S; i++) d[i * 4 + 3] = A[i] * 255;
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
// Green Point park: sports fields [centre x, z, direction x, z, half length, half width, 0 football | 1 tennis courts]
export const FIELDS = [[-430, 170, 0.668, 0.744, 50, 32, 0], [-356, 252, 0.668, 0.744, 50, 32, 0], [-524, 66, 0.668, 0.744, 46, 30, 0], [-250, -34, 0.90, 0.436, 46, 29, 0], [-243, 84, 0.75, 0.661, 16, 25.5, 1]];
const FRAG_PARS = `#define FIELDS ${FIELDS.length}` + /* glsl */`
precision highp sampler2DArray;
varying vec3 vGP; varying vec3 vGN; varying vec4 vGR; varying vec3 vGM; varying vec2 vGB;
uniform sampler2DArray tGC, tGD; uniform sampler2D tGN, tCover; uniform vec3 uGMean[8]; uniform vec3 uSunDir; uniform float uLen;
${TOWN_GLSL}
vec3 gAlb, gNrm; float gRough, gAO, gSun;
vec3 gUv; vec3 gCd; vec4 gDd; float gHd; vec3 gBest; float gBestW, gBestT; bool gFar; float gK;
void gTap(int l, vec2 uv, vec2 dx, vec2 dy) {
  float k = gK * 9.0 + float(l) * 3.1, i = floor(k), f = fract(k); vec2 oa = fract(sin(vec2(3.1, 7.7) * i) * 43.7), ob = fract(sin(vec2(3.1, 7.7) * (i + 1.0)) * 43.7); vec3 L0 = vec3(uv + oa, float(l)), L1 = vec3(uv + ob, float(l));
  float t = smoothstep(0.32, 0.68, f); if (l == 5) { t = 0.0; L0 = vec3(uv, 5.0); } gUv = t < 0.5 ? L0 : L1;
  if (t <= 0.0 || t >= 1.0) { vec3 q = t <= 0.0 ? L0 : L1; vec4 c = textureGrad(tGC, q, dx, dy); gCd = c.rgb; gHd = c.a; gDd = textureGrad(tGD, q, dx, dy); }
  else { vec4 a = textureGrad(tGC, L0, dx, dy), b = textureGrad(tGC, L1, dx, dy); t = smoothstep(0.0, 1.0, clamp((t - 0.5 + (b.a - a.a) * 0.6) * 1.8 + 0.5, 0.0, 1.0)); gCd = mix(a.rgb, b.rgb, t); gHd = mix(a.a, b.a, t); gDd = mix(textureGrad(tGD, L0, dx, dy), textureGrad(tGD, L1, dx, dy), t); }
}
vec3 gSumC; vec2 gSumN; float gSumW, gSumR, gSumH;
void gLayer(int l, float w, float tile, vec3 col, float keep, float nk, float rough, vec2 p, vec2 dx, vec2 dy) {
  if (w < 0.02) return; if (gFar) { gSumC += col * w; gSumR += rough * w; gSumH += 0.5 * w; gSumW += w; return; }
  gTap(l, p / tile, dx / tile, dy / tile);
  vec3 c = mix(pow(gCd / uGMean[l], vec3(1.25)) * col, gCd, keep); float ww = w * exp2((gHd - 0.5) * 6.0 * (1.0 - w));
  gSumC += c * ww; gSumN += (gDd.rg * 2.0 - 1.0) * nk * ww; gSumR += clamp(rough + (gDd.a - 0.86) * 0.7, 0.05, 1.0) * ww; gSumH += gHd * ww; gSumW += ww; if (ww > gBestW) { gBestW = ww; gBest = gUv; gBestT = tile; }
}
float gBand(float x, float c, float hw, float aa) { return 1.0 - smoothstep(hw - aa, hw + aa, abs(x - c)); }
float gLine(float x, float hw, float aa) { return (1.0 - smoothstep(max(hw, aa) - aa, max(hw, aa) + aa, abs(x))) * min(1.0, hw / aa); }
uniform vec4 uField[FIELDS], uFieldS[FIELDS]; // centre x, z, direction | half length, half width, 0 football 1 tennis
vec2 gHash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
`;
const FRAG_MAIN = /* glsl */`
{
  vec3 N = normalize(vGN); vec2 p = vGP.xz, dx = dFdx(p), dy = dFdy(p); float cd = length(cameraPosition - vGP), fp = max(length(dx), length(dy));
  vec4 m0 = texture2D(tGN, p / 410.0), m1 = texture2D(tGN, p / 83.0 + 0.31), m2 = texture2D(tGN, p.yx / 19.0 + 0.7), m3 = texture2D(tGN, p / 4.3 + 0.17);
  gK = texture2D(tGN, p / 61.0).g; gFar = cd > 190.0 + 30.0 * m2.g;
  float half_ = vGR.y / 2000.0, lat = vGR.x / 200.0, along = vGR.z / 12.0, wl = vGR.w / 200.0, e = abs(lat) - half_, sandy = vGM.x, city = smoothstep(0.4, 0.6, vGM.y);
  vec2 cu = p / 2048.0 + 0.5; float inside = step(0.0, min(cu.x, cu.y)) * step(max(cu.x, cu.y), 1.0); vec3 cover = texture2D(tCover, cu).rgb * inside; cover.b = max(cover.b, (1.0 - inside) * smoothstep(0.42, 0.56, m1.b * 0.6 + m0.r * 0.4));
  // --- where is what
  float drift = (m2.r - 0.5) * 1.1 + (m3.g - 0.5) * 0.5, onRoad = 1.0 - smoothstep(-0.04, 0.04, e);
  float sandRoad = smoothstep(0.35, 0.62, sandy + drift * 0.55 * step(0.01, sandy) * step(sandy, 0.99)); // blown sand where the tar begins
  float edgeSand = smoothstep(1.4, 0.0, -e + drift * 1.2) * (1.0 - city) * smoothstep(0.42, 0.62, m1.g + 0.12 * m3.r) * onRoad; // and in the gutters
  float beach = 1.0 - smoothstep(34.0, 40.0, wl + (m1.r - 0.5) * 16.0 + drift * 2.0); beach = max(beach, sandy * (1.0 - smoothstep(9.0, 16.0, e + drift * 3.0)));
  float side = smoothstep(0.45, 0.55, cover.r) * (1.0 - onRoad);
  // Beach Road: four lanes with parking on both sides, kerbs, promenade on the sea side
  float bl = vGB.x / 50.0, ba = vGB.y / 20.0, ab = abs(bl), aaB = max(0.004, 0.7 * fwidth(bl)), aaA = max(0.004, 0.7 * fwidth(ba)), bk = step(3.0, e) * (1.0 - onRoad) * (1.0 - step(100.0, p.x) * step(0.0, lat)); // it ends where the race road joins it
  float bRoad = bk * (1.0 - smoothstep(6.5 - aaB, 6.5 + aaB, ab)), bKerb = bk * gBand(ab, 6.62, 0.11, aaB), bWalk = bk * smoothstep(6.5, 6.55, ab) * (1.0 - smoothstep(0.0, aaB + 0.02, ab - (bl < 0.0 ? 12.6 : 10.2)));
  side = ab < 6.5 ? bRoad : (bl < 0.0 && ab < 16.0 ? 0.0 : side * (1.0 - bWalk)); side *= max(city, step(3.1, e)) * (1.0 - step(225.0, p.x) * step(p.y, -190.0) * step(0.0, lat) * step(e, 40.0)); beach *= 1.0 - max(bRoad, bWalk);
  float urban = max(smoothstep(0.35, 0.65, cover.b + (m2.g - 0.5) * 0.7 + (m3.r - 0.5) * 0.35), city * (1.0 - smoothstep(5.0, 9.0, e)));
  vec4 town = townAt(p); town.a *= smoothstep(80.0, 95.0, e) * step(0.0, max(abs(p.x + 425.0) - 215.0, abs(p.y - 97.0) - 228.0)); /* not in the park */ float tTar = smoothstep(0.68, 0.88, town.r), tEarth = 1.0 - smoothstep(0.30, 0.50, town.r); side = mix(side, tTar, town.a); urban = mix(urban, (1.0 - tEarth) * (1.0 - town.b), town.a); beach *= 1.0 - town.a; // streets and yards of the city around the course
  float tar = max(onRoad * (1.0 - sandRoad), side * (1.0 - beach)), sand = (onRoad * sandRoad + (1.0 - onRoad) * beach) * (1.0 - tar); tar *= 1.0 - edgeSand * 0.85; sand = max(sand, edgeSand * 0.85 * onRoad * (1.0 - sandRoad));
  float rest = 1.0 - clamp(tar + sand, 0.0, 1.0), walk = (1.0 - smoothstep(3.0, 3.1, e)) * (1.0 - onRoad), pave = rest * max(max(urban, walk), bWalk), lawn = rest - pave;
  // --- track coordinates for everything that follows the road
  vec2 ra = vec2(lat, along), rx = dFdx(ra), ry = dFdy(ra); if (abs(rx.y) + abs(ry.y) > 40.0) { rx = vec2(0.0); ry = vec2(0.0); } float aaX = max(0.004, 0.7 * (abs(rx.x) + abs(ry.x))), aaY = max(0.004, 0.7 * (abs(rx.y) + abs(ry.y)));
  vec4 st = textureGrad(tGN, vec2(lat / 9.0, along / 97.0), vec2(rx.x / 9.0, rx.y / 97.0), vec2(ry.x / 9.0, ry.y / 97.0));
  float relief = 0.0; gSun = mix(1.0, town.g, town.a); gBestW = 0.0; gBest = vec3(0.0); gBestT = 2.0; gSumC = vec3(0.0); gSumN = vec2(0.0); gSumW = 1e-5; gSumR = 0.0; gSumH = 0.0;
  // --- beach. Firm sand below y = 1.2 m, wrack line near 1.35 m
  float firm = 1.0 - smoothstep(1.05, 1.45, vGP.y + (m2.b - 0.5) * 0.5);
  if (sand > 0.01) {
    vec3 dry = mix(vec3(0.520, 0.430, 0.310), vec3(0.600, 0.510, 0.385), smoothstep(0.35, 0.65, m1.g)); dry = mix(dry, vec3(0.44, 0.35, 0.25), smoothstep(0.55, 0.72, m0.b) * 0.5);
    float shells = smoothstep(0.52, 0.70, m1.r * 0.6 + m2.g * 0.4) * (1.0 - firm) * 0.8;
    gLayer(0, sand * (1.0 - firm) * (1.0 - shells), 1.7, dry, 0.0, 0.8, 0.95, p, dx, dy);
    gLayer(2, sand * (1.0 - firm) * shells, 2.6, dry * 0.93, 0.05, 0.8, 0.95, p, dx, dy);
    gLayer(1, sand * firm, 3.1, dry * 0.97, 0.0, 0.6, 0.93, p, dx, dy);
    // wind ripples: 11 cm apart, in patches, broken where birds and people walk
    float trod = onRoad * (1.0 - smoothstep(half_ * 0.55, half_ * 1.0, abs(lat) + drift * 2.0)) * sandy, rip = smoothstep(0.42, 0.60, m1.r * 0.5 + m0.g * 0.5) * (1.0 - firm) * (1.0 - trod * 0.85) * sand * mix(1.0, step(0.99, sandy), onRoad);
    vec2 wd = vec2(0.93, 0.37); float ph = dot(p, wd) * 58.0 + (m2.r - 0.5) * 34.0 + (m3.r - 0.5) * 7.0, rk = 1.0 - smoothstep(0.03, 0.09, fp); relief += rip * rk * 0.0085 * (sin(ph) + 0.35 * sin(2.0 * ph + 0.9));
    // old footprints and hollows
    float tk = (1.0 - firm * 0.85) * sand * smoothstep(0.38, 0.56, m2.b * 0.5 + trod * 0.45 + 0.12), dimp = 0.0; vec2 c1 = p / 0.62, ci = floor(c1);
    if (cd < 60.0) for (int i = 0; i < 4; i++) { vec2 o = ci + vec2(float(i & 1), float(i >> 1)) - step(fract(c1), vec2(0.5)), h = gHash2(o), q = (c1 - o - 0.25 - h * 0.5) * 0.62; float a = h.x * 6.283; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; float r = length(q * vec2(1.0, 0.55)) / (0.075 + 0.05 * h.y); r += (m3.g - 0.5) * 0.9; float dq = 0.35 + 0.65 * fract(h.x * 5.7); dimp += step(0.62, h.y) * dq * (-(1.0 - smoothstep(0.0, 1.15, r)) + 0.3 * exp(-(r - 1.3) * (r - 1.3) * 7.0)); }
    relief += tk * 0.017 * dimp + (m3.b - 0.5) * 0.016 * (1.0 - firm) * sand;
  }
  // --- tar
  float paint = 0.0; vec3 paintC = vec3(0.62, 0.62, 0.60);
  if (tar > 0.01) {
    float sl = along, col_ = floor((lat + 40.0) / 3.1), off = gHash2(vec2(col_, 3.0)).x; vec2 h = gHash2(vec2(col_, floor(sl / 17.0 + off)) + 7.0); float fx = fract((lat + 40.0) / 3.1) * 3.1, fy = fract(sl / 17.0 + off) * 17.0;
    // repaired trenches: narrow, along a lane or across the road, few, each with its own age
    float tw0 = 0.24 + 0.22 * h.x, tc0 = 0.7 + 1.7 * fract(h.x * 5.3), sd = max(abs(fx - tc0) - tw0, abs(fy - 8.5) - 2.0 - 6.0 * fract(h.x * 7.3)); float hasL = step(0.86, h.y); vec2 hx = gHash2(vec2(floor(sl / 71.0), 5.0)); float yx = fract(sl / 71.0) * 71.0 - 20.0 - 30.0 * hx.x, sx_ = max(abs(yx + lat * 0.06 * (hx.y - 0.5)) - 0.26 - 0.16 * hx.y, (hx.x > 0.5 ? lat : -lat) - half_ * (hx.y * 1.6 - 0.4)); float hasX = step(0.35, hx.y);
    sd = mix(9.0, sd, hasL); sd = min(sd, mix(9.0, sx_, hasX)) + (m3.r - 0.5) * 0.05; float has = onRoad, patch_ = has * (1.0 - smoothstep(-0.02, 0.02 + aaX * 0.5, sd)), seam = has * (1.0 - smoothstep(0.018, 0.04 + aaX, abs(sd)));
    float third = half_ * 0.6667, lc = city > 0.5 ? abs(mod(lat + half_, third) - third * 0.5) : abs(abs(lat) - half_ * 0.46), polish = (1.0 - smoothstep(0.10, 0.62, abs(lc - 0.78) + (st.r - 0.5) * 0.5)) * onRoad, oil = (1.0 - smoothstep(0.0, 0.7, lc)) * smoothstep(0.35, 0.65, st.b * 0.6 + m2.r * 0.4) * onRoad;
    float old = smoothstep(0.36, 0.66, m1.b * 0.72 + st.g * 0.28); vec3 tc = mix(vec3(0.104, 0.103, 0.103), vec3(0.142, 0.138, 0.131), old); tc = mix(tc, mix(vec3(0.055, 0.055, 0.058), vec3(0.155, 0.150, 0.142), step(0.55, fract(h.x * 3.1 + hx.x))), patch_ * 0.65); tc *= (1.0 - 0.16 * polish) * (1.0 - 0.22 * oil); tc = mix(tc, vec3(0.03), seam * 0.8);
    float dustK = smoothstep(half_ - 2.2, half_ - 0.1, abs(lat) + drift) * onRoad; tc = mix(tc, vec3(0.20, 0.175, 0.145), dustK * 0.45);
    float coarse = clamp(old * 0.8 - patch_, 0.0, 1.0), r = 0.90 - 0.17 * polish - 0.06 * patch_ - 0.10 * oil + 0.06 * dustK;
    gLayer(3, tar * (1.0 - coarse), 2.1, tc, 0.0, 0.9 - 0.4 * polish, r, p, dx, dy); gLayer(4, tar * coarse, 1.5, tc * 1.05, 0.0, 0.8 - 0.35 * polish, r + 0.03, p, dx, dy);
    relief += onRoad * (0.003 * patch_ - 0.004 * seam - 0.003 * polish);
    float k0 = abs(texture2D(tGN, p / 9.0 + 0.4).g - 0.5 + (m3.b - 0.5) * 0.05), k1 = abs(texture2D(tGN, p.yx / 6.1 + 0.1).r - 0.52 + (m3.r - 0.5) * 0.06), cr = (1.0 - smoothstep(0.0, 0.006 + fp * 0.06, min(k0, k1))) * smoothstep(0.50, 0.62, m1.r * 0.6 + st.b * 0.4) * (1.0 - patch_) * (1.0 - smoothstep(20.0, 60.0, cd)); gSumC *= 1.0 - 0.55 * cr * tar; relief -= 0.004 * cr * tar;
    { float gy = fract(sl / 36.0) * 36.0 - 18.0, gl = abs(lat) - half_ + 0.34, gr = (1.0 - smoothstep(0.0, 0.02 + aaY, abs(gy) - 0.42)) * (1.0 - smoothstep(0.0, 0.02 + aaX, abs(gl) - 0.24)) * onRoad * (1.0 - sandRoad); gSumC = mix(gSumC, vec3(0.055, 0.052, 0.05) * gSumW * mix(0.6, 0.35 + 1.1 * step(0.5, fract(gy / 0.12)), 1.0 - smoothstep(0.02, 0.06, aaY)), gr); /* drains at the kerb */
      float lit = (1.0 - smoothstep(0.0, 0.35 + 0.5 * m2.g, half_ - abs(lat))) * smoothstep(0.42, 0.62, m2.b * 0.6 + m3.r * 0.4) * onRoad * (1.0 - sandRoad); gSumC = mix(gSumC, vec3(0.115, 0.092, 0.062) * gSumW, lit * 0.7); } // leaves and dirt in the gutter
    // paint
    float wear = smoothstep(0.30, 0.62, gSumH / gSumW * 0.55 + m3.g * 0.35 + m2.b * 0.35 - polish * 0.16);
    if (city > 0.5) { paint = max(gBand(abs(lat), third * 0.5, 0.055, aaX) * step(fract(sl / 9.0), 0.36), gBand(abs(lat), half_ - 0.30, 0.05, aaX) * 0.8);
      vec2 a = vec2(mod(lat + half_, third) - third * 0.5, mod(sl, 62.0) - 20.0); float shaft = max(abs(a.x) - 0.075, abs(a.y + 0.9) - 1.5), head = max(abs(a.x) + (a.y - 2.0) * 0.32, 0.55 - a.y), ar = min(shaft, head * 0.9); paint = max(paint, (1.0 - smoothstep(-aaY * 0.5, aaY * 0.5, ar)) * step(abs(a.y), 3.0)); } // straight-on arrows
    else { paint = gBand(lat, 0.0, 0.055, aaX) * step(fract(sl / 12.0), 0.34); float yl = gBand(abs(lat), half_ - 0.42, 0.06, aaX); paintC = mix(paintC, vec3(0.62, 0.40, 0.055), step(paint, yl)); paint = max(paint, yl); }
    paint *= onRoad * (1.0 - sandRoad) * wear * tar;
    if (bRoad > 0.01) { float bay = floor(ba / 5.8), bf = fract(ba / 5.8) * 5.8, bp = max(gBand(bl, 0.0, 0.05, aaB) * step(fract(ba / 9.0), 0.4), max(gBand(ab, 4.15, 0.045, aaB) * 0.9, max(gBand(bf, 0.0, 0.05, aaA), gBand(bf, 5.8, 0.05, aaA)) * step(4.2, ab) * step(ab, 6.3)));
      paint = max(paint, bp * bRoad * wear); paintC = vec3(0.60, 0.60, 0.58); float hb = gHash2(vec2(bay, sign(bl) + 3.0)).x; vec2 od = vec2(ab - 5.3, bf - 1.4 - hb * 1.6); gSumC *= 1.0 - bRoad * 0.55 * smoothstep(0.55, 0.05, length(od) + (m3.r - 0.5) * 0.7) * step(0.25, hb); /* oil under parked cars */
      gSumC *= 1.0 - 0.14 * bRoad * (1.0 - smoothstep(0.2, 0.7, abs(abs(ab - 2.1) - 0.8))); }
  }
  if (pave > 0.01) { // slabs follow the road beside it
    vec3 pc = mix(vec3(0.300, 0.272, 0.235), vec3(0.235, 0.222, 0.205), smoothstep(0.4, 0.6, m1.b)) * (1.0 - 0.28 * smoothstep(0.4, 0.7, m2.r * 0.6 + m3.g * 0.4));
    gLayer(5, pave * bWalk, 3.0, pc * vec3(1.16, 1.13, 1.08), 0.12, 0.9, 0.80, vec2(ba, bl), dFdx(vec2(ba, bl)), dFdy(vec2(ba, bl))); gLayer(5, pave * (1.0 - bWalk) * walk, 3.2, pc, 0.12, 0.9, 0.78, vec2(along, lat), rx.yx, ry.yx); gLayer(3, pave * (1.0 - bWalk) * (1.0 - walk), 2.6, mix(vec3(0.17, 0.163, 0.15), pc * 0.8, 0.3), 0.0, 0.8, 0.88, p, dx, dy);
  }
  if (lawn > 0.01) {
    float scrub = 1.0 - smoothstep(46.0, 62.0, wl + (m1.g - 0.5) * 22.0), bald = smoothstep(0.52, 0.68, m1.r * 0.55 + m2.g * 0.45), mow = smoothstep(0.35, 0.65, sin(dot(p, vec2(0.62, 0.785)) * 0.9) * 0.5 + 0.5);
    vec3 gc = mix(vec3(0.078, 0.108, 0.030), vec3(0.140, 0.150, 0.050), smoothstep(0.35, 0.65, m1.b)) * (0.9 + 0.2 * mow); gc = mix(gc, vec3(0.27, 0.215, 0.115), bald * 0.55); 
    if (max(abs(p.x + 400.0) - 280.0, abs(p.y - 100.0) - 260.0) < 0.0) for (int i = 0; i < FIELDS; i++) { vec4 F = uField[i], S = uFieldS[i]; vec2 o = p - F.xy, f = vec2(dot(o, F.zw), dot(o, vec2(-F.w, F.z))), a = abs(f); float aa = max(0.004, 0.6 * fp), out_ = max(a.x - S.x, a.y - S.y); if (out_ > 6.0) continue;
      if (S.z < 0.5) { float in_ = 1.0 - smoothstep(3.0, 5.0, out_ + drift), stripe = smoothstep(-0.12, 0.12, sin(f.x * 0.5236)); vec3 fc = mix(vec3(0.066, 0.112, 0.028), vec3(0.102, 0.148, 0.042), stripe); fc = mix(fc, vec3(0.24, 0.19, 0.11), smoothstep(5.5, 1.0, length((a - vec2(S.x - 4.0, 0.0)) * vec2(1.0, 0.6)) + m2.g * 2.5) * 0.7); gc = mix(gc, fc * (0.85 + 0.3 * m2.r), in_);
        float ln = gLine(max(a.x - S.x, a.y - S.y), 0.06, aa); ln = max(ln, gLine(f.x, 0.06, aa) * step(a.y, S.y)); ln = max(ln, gLine(length(f) - 9.15, 0.06, aa)); ln = max(ln, gLine(max(S.x - 16.5 - a.x, a.y - 20.16), 0.06, aa) * step(a.x, S.x)); ln = max(ln, gLine(max(S.x - 5.5 - a.x, a.y - 9.16), 0.06, aa) * step(a.x, S.x)); gc = mix(gc, vec3(0.66), ln * 0.85); }
      else { float in_ = 1.0 - smoothstep(-aa, aa, out_ - 4.0); vec2 c = vec2(f.x, mod(f.y + S.y, 17.0) - 8.5), b = abs(c); float ct = 1.0 - smoothstep(-aa, aa, max(b.x - 11.9, b.y - 5.5)); vec3 fc = mix(vec3(0.055, 0.105, 0.065), vec3(0.060, 0.105, 0.165), ct); float ln = gLine(max(b.x - 11.9, b.y - 5.48), 0.04, aa); ln = max(ln, gLine(b.y - 4.11, 0.035, aa) * step(b.x, 11.9)); ln = max(ln, gLine(b.x - 6.4, 0.035, aa) * step(b.y, 4.11)); ln = max(ln, gLine(c.y, 0.035, aa) * step(b.x, 6.4)); gc = mix(gc, mix(fc * (0.9 + 0.2 * m2.r), vec3(0.62), ln), in_); } }
    gc = mix(gc, vec3(0.200, 0.170, 0.120), town.a * tEarth * (1.0 - town.b)); scrub *= 1.0 - town.a;
    gLayer(6, lawn * (1.0 - scrub), 1.9, gc, 0.05, 1.0, 0.92, p, dx, dy); gLayer(7, lawn * scrub * 0.6, 3.4, mix(vec3(0.20, 0.175, 0.105), vec3(0.13, 0.13, 0.055), m2.g), 0.15, 1.0, 0.92, p, dx, dy); gLayer(0, lawn * scrub * 0.4, 1.7, vec3(0.43, 0.35, 0.24), 0.0, 0.8, 0.95, p, dx, dy);
  }
  vec2 tn = gSumN / gSumW; gAlb = gSumC / gSumW; gRough = gSumR / gSumW; float gh = gSumH / gSumW; gAO = mix(1.0, 0.72 + 0.4 * gh, gFar ? 0.0 : 0.8);
  { float cp = bk * gBand(bl, -12.5, 0.16, aaB), kb = max(bKerb, cp); gAlb = mix(gAlb, vec3(0.36, 0.34, 0.305) * (0.8 + 0.4 * m3.g) * (1.0 - 0.45 * (1.0 - smoothstep(0.01, 0.03 + aaA, abs(fract(ba) - 0.5)))), kb); gRough = mix(gRough, 0.8, kb); relief += 0.03 * kb; gAlb *= 1.0 - 0.5 * bRoad * smoothstep(6.1, 6.5, ab) * smoothstep(0.35, 0.6, m2.r); } // kerb stones, coping of the promenade, dirt in the gutter
  gAlb = mix(gAlb, paintC * (0.85 + 0.25 * gh), paint); gRough = mix(gRough, 0.62, paint);
  { // wrack line: torn kelp and shells left by the last high tide
    float w0 = abs(vGP.y - 1.34 + (m2.r - 0.5) * 0.22 + (m1.b - 0.5) * 0.3) * 11.0, str = texture2D(tGN, vec2(p.x + p.y * 0.35, p.y * 2.6) / 2.9).r, w = (1.0 - smoothstep(0.3, 2.0, w0)) * smoothstep(0.55, 0.60, str * 0.62 + m1.r * 0.25 + m3.a * 0.16) * beach * (1.0 - onRoad * sandy * 0.8); gAlb = mix(gAlb, vec3(0.040, 0.029, 0.015), w * 0.92); gRough = mix(gRough, 0.5, w); relief += 0.02 * w;
    vec2 sc = p / 0.16, si = floor(sc), sh = gHash2(si); float shl = step(0.90 - 0.10 * (1.0 - smoothstep(0.0, 4.0, w0)), sh.x) * (1.0 - smoothstep(0.10, 0.16 + fp * 4.0, length((sc - si - 0.3 - sh.yx * 0.4) * vec2(1.0, 1.4)))) * sand * smoothstep(0.6, 1.1, vGP.y) * (1.0 - smoothstep(20.0, 45.0, cd)); gAlb = mix(gAlb, vec3(0.62, 0.55, 0.47) * (0.6 + 0.6 * sh.y), shl * 0.9); relief += 0.008 * shl; }
  vec3 n = normalize(N + vec3(tn.x, 0.0, -tn.y) * 1.1);
  if (cd < 80.0) { vec3 P1 = dFdx(vGP), P2 = dFdy(vGP); vec3 R1 = cross(P2, N), R2 = cross(N, P1); float dt = dot(P1, R1); vec3 g = sign(dt) * (dFdx(relief) * R1 + dFdy(relief) * R2); n = normalize(n - g / max(abs(dt), 1e-7) * (1.0 - smoothstep(40.0, 80.0, cd))); }
  if (cd < 12.0 && !gFar) { // grains and stones throw small shadows
    vec2 sd = uSunDir.xz / max(length(uSunDir.xz), 1e-3), dl = dx / gBestT, dm = dy / gBestT; float lo = 0.5 * log2(max(dot(dl, dl), dot(dm, dm)) * 1048576.0), h0 = textureLod(tGC, gBest, lo).a, up = uSunDir.y / max(length(uSunDir.xz), 1e-3) / mix(0.022, 0.006, tar), oc = 0.0, jit = 0.7 + 0.6 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 1; i <= 3; i++) { float t = 0.007 * float(i * i) * jit + 0.005, hh = textureLod(tGC, gBest + vec3(sd * t / gBestT, 0.0), lo).a; oc = max(oc, (hh - h0 - t * up) * 5.0); } gSun *= 1.0 - clamp(oc, 0.0, 0.7) * (1.0 - smoothstep(7.0, 12.0, cd)); }
  gAlb *= 0.84 + 0.32 * (m0.r * 0.4 + m1.r * 0.35 + m2.r * 0.25); gRough = clamp(gRough, 0.1, 1.0); gNrm = n;
}
diffuseColor.rgb = gAlb;
`;
export function terrainMaterial(ctx) {
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  const u = { tGC: { value: null }, tGD: { value: null }, tGN: { value: noiseTexture() }, tCover: { value: blank }, tTown: { value: blank }, uGMean: { value: Array.from({ length: L }, () => new THREE.Color(0.3, 0.2, 0.1)) }, uSunDir: ctx.uniforms.uSunDir, uLen: { value: ctx.track.length }, uField: { value: FIELDS.map((f) => new THREE.Vector4(...f.slice(0, 4))) }, uFieldS: { value: FIELDS.map((f) => new THREE.Vector4(f[4], f[5], f[6], 0)) } };
  const gi = {}, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }); m.name = 'cape ground';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, gi);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRoad; attribute vec4 aMask; attribute vec2 aShoreRoad; varying vec2 vGB; varying vec3 vGP; varying vec3 vGN; varying vec4 vGR; varying vec3 vGM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGP = position; vGN = normal; vGR = aRoad; vGM = aMask.xyz; vGB = aShoreRoad;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + CITY_LIGHT_GLSL + FRAG_PARS).replace('#include <map_fragment>', FRAG_MAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNrm, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'vec2 cGi = cityGi(vGP); reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * cGi.x + diffuseColor.rgb * uBounce * cGi.y; reflectedLight.indirectSpecular *= cGi.x; reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO; reflectedLight.directDiffuse *= gSun; reflectedLight.directSpecular *= gSun;\n#include <aomap_fragment>');
  };
  m.customProgramCacheKey = () => 'cape ground 8'; const mat = ctx.patchMaterial(m) || m;
  const ready = Promise.all([cityLight(ctx).then((g) => Object.assign(gi, g)), loadLayers(Math.min({ low: 1, medium: 2, high: 4, ultra: 8 }[ctx.quality] || 4, ctx.renderer.capabilities.getMaxAnisotropy())), new THREE.TextureLoader().loadAsync(DIR + 'cover.webp'), townMap()]).then(([, { C, D, mean }, c, t]) => { u.tTown.value = t; u.tGC.value = C; u.tGD.value = D; u.uGMean.value = mean; c.flipY = false; c.colorSpace = THREE.NoColorSpace; c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping; u.tCover.value = c; });
  return { near: mat, far: mat, uniforms: u, ready, setCanopy() {} };
}
