// The Atlantic at Mouille Point. createSea(ctx) -> { update(dt, frame), rocks, field, group }
//   1 ripples: two tiles of about 45 waves each, summed on the GPU every frame into slope + slope² (mip-mapped). The second moment gives the
//     true roughness of whatever a pixel no longer shows, so the glitter widens with distance and never sparkles or crawls.
//   2 water: a fan of vertices from the camera to beyond the horizon, opaque, so depth, haze, AO and temporal AA work as for the land.
//   3 sheets: run-up, wet film and foam on the sand, drawn through the depth buffer on top of whatever ground is there.
//   4 spray: soft quads thrown from the breaking crests, no CPU work.
import * as THREE from 'three';
import { hazeUniforms, HAZE_GLSL } from '../../render/haze.js';
import { mulberry32 } from '../../../shared/rng.js';
import { buildField, FIELD } from './sea-field.js';
import { SEA_GLSL } from './sea-glsl.js';
import { placeRocks, buildRocks } from './sea-rocks.js';

const TILE = [83, 11.7], NW = 46;
const LIGHT_GLSL = /* glsl */`
uniform sampler2D uFoam, uRipA0, uRipA1, uRipB0, uRipB1;
mat2 sRot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// mean slope (xy) and what is left of its variance (zw = along x, along z), and the height of the long tile
void ripples(vec2 p, vec2 dx, vec2 dy, out vec2 m, out vec2 v, out float h, float fine) {
  vec4 a0 = textureGrad(uRipA0, p / ${TILE[0].toFixed(1)}, dx / ${TILE[0].toFixed(1)}, dy / ${TILE[0].toFixed(1)}), b0 = textureGrad(uRipB0, p / ${TILE[0].toFixed(1)}, dx / ${TILE[0].toFixed(1)}, dy / ${TILE[0].toFixed(1)});
  vec4 a1 = textureGrad(uRipA1, p / ${TILE[1].toFixed(1)}, dx / ${TILE[1].toFixed(1)}, dy / ${TILE[1].toFixed(1)}), b1 = textureGrad(uRipB1, p / ${TILE[1].toFixed(1)}, dx / ${TILE[1].toFixed(1)}, dy / ${TILE[1].toFixed(1)});
  m = a0.xy + a1.xy * fine; v = max(b0.xy - a0.xy * a0.xy, 0.0) + max(b1.xy - a1.xy * a1.xy, 0.0) * fine * fine; h = a0.z; }
// sun and sky mirrored by a rough water surface. slope = mean slope, var = variance of the slopes inside the pixel
vec3 seaMirror(vec3 V, vec2 slope, vec2 var, float sun, out float F) {
  var += 0.0022; vec2 vh = normalize(V.xz + 1e-5); float mu = max(V.y, 0.0) / max(length(V.xz), 1e-3), sv = var.x * vh.x * vh.x + var.y * vh.y * vh.y, sg = sqrt(sv);
  vec2 se = slope - vh * sv / (mu + 0.8 * sg); vec3 n = normalize(vec3(-se.x, 1.0, -se.y)); float nv = clamp(dot(n, V), 0.02, 1.0); F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 6.0 * sg);
  vec3 R = reflect(-V, n); R.y = abs(R.y) + 0.004; vec3 sky = karooSky(normalize(R)) * 0.6 + 0.4 * karooSky(normalize(R + vec3(0.0, sg * 1.3, 0.0)));
  vec3 Hv = normalize(V + uSunDir); float hy = max(Hv.y, 1e-3); vec2 z = -Hv.xz / hy - slope, q = z * z / (2.0 * var); float p = exp(-min(q.x + q.y, 40.0)) / (6.2831853 * sqrt(var.x * var.y));
  float fs = 0.02 + 0.98 * pow(1.0 - clamp(dot(Hv, V), 0.0, 1.0), 5.0), gl = p * fs / (4.0 * hy * hy * hy * hy * max(V.y + 0.6 * sg, 0.05)); return sky * F + uSunColor * sun * min(gl, 6.0); }
// two sizes of lace over each other, thin parts half transparent, edges eaten by bubbles. R of the texture is spread evenly, so cov = share covered
float foamMask(float cov, vec3 a, vec3 b, float blur) { float l = mix(a.r, b.r, 0.34) + (b.g - 0.5) * 0.16, w = mix(0.30, 0.16, cov); float k = smoothstep(1.0 - cov, 1.0 - cov + w, mix(0.5, l, 1.12)); k *= mix(0.55 + 0.6 * a.g, 1.0, smoothstep(0.35, 0.9, cov)); return clamp(mix(k, cov * 0.8, blur), 0.0, 1.0) * smoothstep(0.0, 0.05, cov); }
vec3 foamTex2(vec2 p, vec2 dx, vec2 dy) { const mat2 r = mat2(0.79, 0.61, -0.61, 0.79); return textureGrad(uFoam, r * p / 3.3, r * dx / 3.3, r * dy / 3.3).rgb; }
vec3 foamLight(vec3 n, float sh) { return (uSunColor * sh * (0.25 + 0.75 * max(dot(n, uSunDir), 0.0)) * 0.31831 + karooAmbient(n)) * vec3(0.84, 0.855, 0.86); }
`;
const WATER_VERT = HAZE_GLSL + SEA_GLSL + /* glsl */`
uniform vec4 uFan; uniform sampler2D uRipA0; varying vec2 vP; varying vec3 vW; varying float vFar;
void main() {
  float a = uFan.z + position.x * uFan.w, r = position.y; vec2 p = uFan.xy + vec2(sin(a), cos(a)) * r; vP = p; vec2 uv = seaUv(p); float y = 0.0; vec2 q = p;
  if (r < 900.0) { float k = smoothstep(900.0, 500.0, r), sw = textureLod(uRipA0, p / ${TILE[0].toFixed(1)}, max(0.0, log2(r * 0.012 / 0.32))).z; y = sw * k;
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) { vec4 b = textureLod(uBed, uv, 0.0); if (b.g > 2.2) y = -3.0; else { Surf s = seaSurf(p, b); vec2 d = normalize(textureLod(uFlow, uv, 0.0).rg - 0.5); y = sw * k * smoothstep(0.2, 3.0, s.dep) + s.h; q += d * s.thin * 0.55 * s.h; float cl = sNoise(p * 1.3 + uTime * 1.1) + 0.5 * sNoise(p * 3.1 - uTime * 1.7); y += s.roll * (cl - 0.55) * 0.34 * min(s.dep + 0.2, 1.0); } } }
  vW = vec3(q.x, y, q.y); vFar = r; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); if (r > 3000.0) gl_Position.z = min(gl_Position.z, gl_Position.w * 0.9999995); }`;
const WATER_FRAG = HAZE_GLSL + SEA_GLSL + LIGHT_GLSL + /* glsl */`
uniform mat4 projectionMatrix; varying vec2 vP; varying vec3 vW; varying float vFar;
void main() {
  vec3 V = cameraPosition - vW; float dist = length(V); V /= dist; vec2 dx = dFdx(vP), dy = dFdy(vP), uv = seaUv(vP); float px = max(length(dx), length(dy));
  Surf s; s.h = s.dh = s.roll = s.trail = s.lip = s.thin = 0.0; s.dep = 9.0; vec2 dir = vec2(0.5, 0.85); vec4 flow = vec4(0.5, 0.5, 0.0, 0.0); float sd = -200.0;
  bool shoreZone = uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0;
  if (shoreZone) { vec4 b = textureLod(uBed, uv, 0.0); s = seaSurf(vP, b); flow = textureLod(uFlow, uv, 0.0); dir = normalize(flow.rg - 0.5); sd = b.b; }
  float fine = mix(1.0, 0.45, flow.b) * mix(0.6, 1.0, smoothstep(0.3, 3.0, s.dep)) * (0.8 + 0.5 * mix(sNoise(vP / 60.0 + uTime * 0.02), 0.5, smoothstep(3.0, 14.0, px))); vec2 m, v; float hl; ripples(vP, dx, dy, m, v, hl, fine); m *= smoothstep(0.0, 2.5, s.dep) * 0.6 + 0.4; m += dir * s.dh;
  float sh = karooShadow(vW + vec3(0.0, 0.05, 0.0)); vec3 up = vec3(0.0, 1.0, 0.0), n = normalize(vec3(-m.x, 1.0, -m.y)), Ed = uSunColor * sh * uSunDir.y + karooAmbient(up) * 3.14159;
  // colour out of the water: deep blue-green, milky and lighter where the sand is stirred up, brown over kelp
  float sand = smoothstep(3.2, 0.2, s.dep); vec3 refl = mix(vec3(0.0045, 0.022, 0.030), vec3(0.018, 0.062, 0.062), smoothstep(9.0, 2.5, s.dep)); refl = mix(refl, vec3(0.115, 0.135, 0.108), sand * 0.8 * (0.75 + 0.5 * sNoise(vP / 6.0 - dir * uTime * 0.2)));
  refl = mix(refl, vec3(0.020, 0.017, 0.007), flow.b * 0.85); vec3 body = refl * Ed * 0.31831;
  vec3 E = (uSunColor * sh * (0.35 + 0.65 * max(dot(n, uSunDir), 0.0)) + karooAmbient(n) * 3.14159) * 0.31831; body = mix(body, vec3(0.045, 0.165, 0.135) * E, s.thin * 0.85); { float bk = max(dot(normalize(-V.xz), normalize(uSunDir.xz)), 0.0); body += vec3(0.050, 0.200, 0.150) * uSunColor * sh * 0.31831 * s.thin * bk * bk * 0.6; } /* light through the thin top of a wave, strongest against the sun */
  float F; vec3 col = seaMirror(V, m, v + vec2(s.roll * 0.03), sh, F); col += body * (1.0 - F);
  // foam
  vec2 fp = vP / 8.0 - dir * (0.06 * sin(uTime * 0.68 + vP.x * 0.1)), fx = dx / 8.0, fy = dy / 8.0; vec3 t = textureGrad(uFoam, fp, fx, fy).rgb; float bl = smoothstep(0.05, 0.40, sqrt(length(dx) * length(dy))), str = sNoise(vec2(dot(vP, vec2(-dir.y, dir.x)) / 22.0, dot(vP, dir) / 7.0) + uTime * 0.03);
  float cov = max(max(s.roll * 1.05, s.trail * 0.92), s.lip); cov = max(cov, 0.42 * smoothstep(2.0, 0.2, s.dep) * step(0.001, s.dep) + 0.26 * smoothstep(0.62, 0.95, str) * smoothstep(-60.0, -22.0, sd) * (1.0 - bl)); cov = max(cov, smoothstep(0.35, 1.0, flow.a) * (0.45 + 0.5 * exp(-fract((uTime - 1.0) / SEA_T + vP.x * 0.05) * 3.0)));
  if (shoreZone && s.dep < 0.01) cov = max(cov, 0.4);
  vec3 t2 = foamTex2(vP - dir * uTime * 0.05, dx, dy); float fm = foamMask(clamp(cov, 0.0, 1.0), t, t2, bl), thick = smoothstep(0.55, 1.0, cov), lump = 0.5; if (s.roll > 0.02) { vec2 q = vP - dir * uTime * 1.6; lump = sNoise(q * vec2(1.1) + uTime * 0.5) * 0.55 + sNoise(q * 3.3 - uTime * 0.8) * 0.45; vec2 st = vec2(dot(vP, vec2(-dir.y, dir.x)) * 2.4, dot(vP, dir) * 0.5 + uTime * 0.9); lump = mix(lump, sNoise(st), 0.45 * smoothstep(0.0, 0.5, abs(s.dh))); }
  { float air = smoothstep(0.15, 0.95, cov) * 0.55; col = mix(col, vec3(0.16, 0.24, 0.225) * Ed * 0.31831 * (1.0 - F) + seaMirror(V, m, v + 0.02, sh, F) , air); } // water full of air bubbles between the foam
  if (fm > 0.004) { float e = max(px, 0.03) / 8.0, bx = textureGrad(uFoam, fp + vec2(e, 0.0), fx, fy).b - t.b, bz = textureGrad(uFoam, fp + vec2(0.0, e), fx, fy).b - t.b; vec2 bs = vec2(bx, bz) / (e * 8.0) * mix(0.05, 0.20, thick);
    vec3 fnm = normalize(vec3(-m.x * 0.7 - bs.x, 1.0, -m.y * 0.7 - bs.y)); col = mix(col, foamLight(fnm, sh) * mix(0.62, 1.0, thick) * mix(0.66 + 0.52 * mix(t.g, t2.g, 0.5), (0.66 + 0.18 * t.b + 0.16 * t2.b + 0.14 * t2.g) * mix(1.0, mix(0.62, 1.12, smoothstep(0.22, 0.72, lump)) * mix(0.78, 1.0, smoothstep(0.0, 0.45 * max(s.h, 0.3), vW.y)), smoothstep(0.1, 0.8, s.roll)), thick), fm * mix(0.80, 0.97, thick) * mix(1.0, smoothstep(0.02, 0.30, lump), 0.5 * s.roll * (1.0 - thick * 0.6))); }
  // kelp heads: dark glossy lines at the surface
  if (flow.b > 0.02) { float kp = smoothstep(0.62, 0.72, textureGrad(uFoam, vP / 5.0, dx / 5.0, dy / 5.0).b + 0.2 * flow.b) * flow.b * (1.0 - bl); col = mix(col, vec3(0.055, 0.040, 0.014) * Ed * 0.31831 + col * 0.25, kp * 0.8); }
  float far = smoothstep(2500.0, 14000.0, vFar), row = max(cameraPosition.y, 0.5) / vFar * projectionMatrix[1][1] * 450.0; far = max(far, 1.1 - smoothstep(0.2, 2.6, row)); /* row = pixels under the horizon: the last two melt into the sky */ if (far > 0.0) col = mix(col, karooSky(normalize(vec3(-V.x, 0.035, -V.z))) * uHazeTint, far * 0.8);
  gl_FragColor = vec4(col, 0.35); }`;
const SHEET_VERT = 'attribute vec3 iPos; varying vec4 vC; varying vec2 vCell; uniform float uCell; void main() { vCell = iPos.xy; vC = projectionMatrix * viewMatrix * vec4(iPos.x + (position.x * 0.5 + 0.5) * uCell, iPos.z + position.y * 1.6, iPos.y + (position.z * 0.5 + 0.5) * uCell, 1.0); gl_Position = vC; }';
const SHEET_FRAG = HAZE_GLSL + SEA_GLSL + LIGHT_GLSL + /* glsl */`
uniform sampler2D uDepth; uniform vec2 uNF; uniform mat4 projectionMatrix; uniform float uCell; varying vec4 vC; varying vec2 vCell;
void main() {
  vec2 nd = vC.xy / vC.w; float dd = textureLod(uDepth, nd * 0.5 + 0.5, 0.0).r, zz = uNF.x * uNF.y / (uNF.y - dd * (uNF.y - uNF.x));
  vec3 vv = vec3((nd.x + projectionMatrix[2][0]) / projectionMatrix[0][0] * zz, (nd.y + projectionMatrix[2][1]) / projectionMatrix[1][1] * zz, -zz), wp = cameraPosition + vv * mat3(viewMatrix); vec2 p = wp.xz, cl = (p - vCell) / uCell;
  if (cl.x < 0.0 || cl.y < 0.0 || cl.x >= 1.0 || cl.y >= 1.0 || wp.y > 1.75 || wp.y < -0.9) discard;
  vec4 b = textureLod(uBed, seaUv(p), 0.0); float near = smoothstep(0.30, 0.13, wp.y - b.g); { vec3 gn = cross(dFdx(wp), dFdy(wp)); near *= mix(smoothstep(0.70, 0.90, abs(gn.y) / max(length(gn), 1e-9)), 1.0, smoothstep(45.0, 90.0, zz)); } if (near < 0.004) discard; /* the ground only: no foam painted on rocks and birds */ vec3 V = normalize(cameraPosition - wp); float px = zz / (projectionMatrix[1][1] * 780.0), py = px / max(V.y, 0.03); vec2 vh = normalize(V.xz + 1e-5), dx = vec2(vh.y, -vh.x) * px, dy = vh * py;
  float al = seaAlong(p), g = max(wp.y, -0.12), wob = 0.10 * (sNoise(p / 2.3) - 0.5) + 0.05 * (sNoise(p / 0.7) - 0.5), u0 = (uTime - b.a) / SEA_T + seaJit(al), n0 = floor(u0), Td = 7.4;
  float since = 1e3, th = 0.0, edge = 1e3, rise = 0.0, rem = 0.0;
  for (int i = 0; i < 3; i++) { float n = n0 - float(i), a = (u0 - n) * SEA_T, R = min(seaAmp(n, al) * 0.55 * (0.62 + 0.76 * sNoise(vec2(al / 10.0, n * 5.3))) + 0.06, 1.08), gg = g + wob, x = a / Td, eta = 4.0 * R * x * (1.0 - x);
    if (x < 1.0 && gg < eta) { since = 0.0; th = max(th, eta - gg); edge = (eta - gg) / 0.085; rise = 1.0 - smoothstep(0.35, 0.62, x); }
    else if (gg < R) { float xc = 0.5 * (1.0 + sqrt(1.0 - max(gg, 0.0) / R)), sc = a - xc * Td; if (sc > 0.0) since = min(since, sc); }
    if (a > Td * 0.45) rem = max(rem, exp(-pow((gg - R * 0.985) / 0.014, 2.0)) * exp(-(a - Td * 0.45) / 7.0)); }
  float lobe = 1.0 - abs(2.0 * sNoise(vec2(al / 9.0, 5.0)) - 1.0), hi = 0.86 + 0.26 * (sNoise(vec2(al / 23.0, 1.0)) - 0.5) + 0.20 * lobe + wob * 0.5, wet = 0.62 * smoothstep(hi + 0.012, hi - 0.022, g) + 0.38 * smoothstep(hi, hi - 0.30, g); if (wet < 0.004 && since > 900.0) discard;
  float film = since < 0.01 ? 1.0 : exp(-since / 5.5), damp = mix(0.10, 0.85, smoothstep(hi - 0.01, hi - 0.26, g)) * wet * (0.70 + 0.6 * sNoise(p / 1.9)), gloss = max(film, damp), sh = karooShadow(wp + vec3(0.0, 0.04, 0.0));
  vec2 m, v; float hl; ripples(p * 1.4, dx * 1.4, dy * 1.4, m, v, hl, 1.0); float cover = since < 0.01 ? smoothstep(0.0, 0.05, th) : 0.0; m *= mix(0.05, 0.42, cover); v = v * mix(0.01, 0.18, cover) + mix(0.0012, -0.0016, film); float F; vec3 mir = seaMirror(V, m, v, sh, F);
  vec3 Ed = uSunColor * sh * uSunDir.y + karooAmbient(vec3(0.0, 1.0, 0.0)) * 3.14159, add = mir * gloss; float tr = mix(1.0, 0.52, wet) * (1.0 - F * gloss), milk = cover * smoothstep(0.02, 0.30, th) * 0.75; tr *= 1.0 - milk; add += vec3(0.125, 0.135, 0.105) * Ed * 0.31831 * milk * (1.0 - F);
  // foam: a thick lip at the front while it climbs, lace behind it, thin lines where it turned round
  vec2 fp = p / 8.0 + vec2(0.0, 0.02 * rise); vec3 t = textureGrad(uFoam, fp, dx / 8.0, dy / 8.0).rgb; float bl = smoothstep(0.05, 0.40, sqrt(px * py)), cov = 0.0;
  if (since < 0.01) { cov = mix(0.34, 0.62, rise) * smoothstep(9.0, 1.0, edge) + 0.26; cov = max(cov, (0.55 + 0.5 * rise) * smoothstep(0.55 + 0.7 * rise, 0.0, edge)); cov *= smoothstep(0.0, 0.03, edge); }
  else cov = max(0.40 * exp(-since / 1.6), rem * 0.72);
  vec3 t2 = foamTex2(p, dx, dy); float fm = foamMask(clamp(cov, 0.0, 1.0), t, t2, bl) * 0.94, thick = smoothstep(0.6, 1.0, cov); vec3 fl = foamLight(normalize(vec3((t.b - 0.5) * 0.3, 1.0, (t.g - 0.5) * 0.3)), sh) * mix(0.66, 1.0, thick) * (0.68 + 0.5 * mix(t.g, t2.g, 0.5)); tr *= 1.0 - fm; add = mix(add, fl, fm);
  vec3 kT, kS; karooAir(wp, kT, kS); gl_FragColor = vec4((add * kT + kS * (1.0 - tr)) * near, mix(1.0, tr, near)); }`;

// spray: every quad belongs to a column of the coast and to a wave; it lives while that wave breaks there. Columns and the depth at which the wave breaks come from the field.
const SPRAY_VERT = HAZE_GLSL + SEA_GLSL + /* glsl */`
attribute vec4 iA; attribute vec4 iB; varying vec2 vQ; varying vec4 vS; varying vec3 vW; varying float vZ;
void main() {
  vQ = position.xy; vec2 base = iA.xy; float al = seaAlong(base), life = 0.75 + 0.9 * iB.y, birth = iB.x; // birth 0..1 over the surf zone: iA.zw = way of the crest (m) towards the beach
  float u = (uTime - iB.z - birth * iB.w) / SEA_T + seaJit(al), n = floor(u), a = (u - n) * SEA_T; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if (a > life) return;
  vec2 p0 = base + iA.zw * birth; vec4 b = textureLod(uBed, seaUv(p0), 0.0); float H, br, st; seaWave(n, al, max(-b.g, 0.0), H, br, st); if (br < 0.05 || br > 0.995 && sHash(vec2(iB.y, n)) > 0.35 || H < 0.28) return;
  vec2 d = normalize(iA.zw); float r1 = sHash(vec2(n, iB.y * 91.0)), r2 = sHash(vec2(iB.y * 37.0, n + 3.0)), r3 = sHash(vec2(iB.x * 71.0, n + 7.0)), up = (0.9 + 2.3 * r1 * r1) * sqrt(H), dr = 1.6;
  vec2 v0 = d * (3.2 + 1.8 * r2) + vec2(-d.y, d.x) * (r3 - 0.5) * 1.5, wind = vec2(2.6, 1.2); float k = (1.0 - exp(-dr * a)) / dr; vec3 w = vec3(p0.x, H * 0.85 + 0.05, p0.y); w.xz += v0 * k + wind * (a - k); w.y += (up + 9.81 / dr) * k - 9.81 / dr * a;
  float s = (0.16 + 0.34 * r3 + 0.75 * a) * (0.6 + 0.5 * H); vec3 X = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), Y = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); w += (X * position.x * 1.25 + Y * position.y) * s;
  vS = vec4(r1, r2, smoothstep(0.0, 0.08, a) * pow(1.0 - a / life, 1.4), s); vW = w; vec4 c = viewMatrix * vec4(w, 1.0); vZ = -c.z; gl_Position = projectionMatrix * c; }`;
const SPRAY_FRAG = HAZE_GLSL + /* glsl */`
uniform sampler2D uFoam, uDepth; uniform vec2 uNF; varying vec2 vQ; varying vec4 vS; varying vec3 vW; varying float vZ;
void main() { float r = dot(vQ, vQ); if (r > 1.0) discard; vec3 t = texture2D(uFoam, vS.xy * 7.0 + vQ * vS.w * 0.16).rgb; float dens = (1.0 - r) * smoothstep(0.30 + 0.25 * r, 0.95, t.b * 0.7 + t.g * 0.5) * vS.z;
  float dd = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r, zz = uNF.x * uNF.y / (uNF.y - dd * (uNF.y - uNF.x)); dens *= clamp((zz - vZ) / 0.35 + 0.15, 0.0, 1.0); if (dens < 0.004) discard;
  vec3 V = normalize(cameraPosition - vW); float ph = 0.55 + 1.6 * pow(max(dot(-V, uSunDir), 0.0), 6.0); vec3 c = uSunColor * karooShadow(vW) * 0.31831 * ph + karooAmbient(vec3(0.0, 1.0, 0.0)) * 0.8, kT, kS; karooAir(vW, kT, kS); gl_FragColor = vec4(c * kT + kS, min(dens * 0.75, 0.9)); }`;

export async function createSea(ctx) {
  const { renderer, scene } = ctx, q = ctx.quality, group = new THREE.Group(); group.name = 'sea'; scene.add(group);
  const rocks = placeRocks(ctx), t0 = performance.now(), field = buildField(ctx, rocks); console.log(`[sea] shore field in ${(performance.now() - t0) | 0} ms`);
  const foam = await new THREE.TextureLoader().loadAsync('/tex/capetown/sea_foam.webp'); try { group.add(await buildRocks(ctx, rocks)); } catch (err) { console.warn('[sea] rocks: ' + err.message); } foam.wrapS = foam.wrapT = THREE.RepeatWrapping; foam.anisotropy = 8; foam.colorSpace = THREE.NoColorSpace;
  // ---------------------------------------------------------------- ripples
  const RES = { low: 128, medium: 192, high: 256, ultra: 384 }[q] || 256, R = mulberry32(31), G = 9.81, wind = Math.atan2(0.9, 0.45); // towards the south-east
  const waves = TILE.map((L, c) => { const k = [], w = []; let sum = 0; for (let i = 0; i < NW; i++) { const lo = c ? 2 : 2, hi = c ? 40 : 21, n = lo * Math.pow(hi / lo, Math.pow((i + R()) / NW, 0.9)), a = wind + (R() + R() - 1) * (c ? 1.7 : 1.05), nx = Math.round(Math.cos(a) * n), nz = Math.round(Math.sin(a) * n); const kx = nx * 2 * Math.PI / L, kz = nz * 2 * Math.PI / L, K = Math.hypot(kx, kz) || 1, s = K ? 1 : 0; k.push(new THREE.Vector4(nx, nz, Math.sqrt(G * K + 7.4e-5 * K ** 3), R() * 6.2832)); w.push(s); sum += 0.5; }
    const slope = c ? 0.0105 : 0.0080, a = Math.sqrt(slope / sum); return { k, amp: k.map((v, i) => { const K = Math.hypot(v.x, v.y) * 2 * Math.PI / L; return v.x || v.y ? a / K : 0; }), L }; });
  const ripRT = TILE.map(() => { const t = new THREE.WebGLRenderTarget(RES, RES, { count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, anisotropy: 8 }); for (const x of t.textures) { x.generateMipmaps = true; x.anisotropy = 8; } return t; });
  const time = ctx.uniforms.uTime, ripMat = waves.map((w) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, defines: { NW }, uniforms: { uTime: time, uK: { value: w.k }, uAmp: { value: w.amp }, uL: { value: w.L } }, vertexShader: 'out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`in vec2 vUv; uniform float uTime, uL, uAmp[NW]; uniform vec4 uK[NW]; layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
      void main() { vec2 s = vec2(0.0); float h = 0.0; for (int i = 0; i < NW; i++) { float ph = 6.2831853 * fract(dot(uK[i].xy, vUv)) - uK[i].z * uTime + uK[i].w, c = cos(ph), n = sin(ph); h += uAmp[i] * n; s += uK[i].xy * (uAmp[i] * c); } s *= 6.2831853 / uL; a = vec4(s, h, 0.0); b = vec4(s * s, s.x * s.y, 0.0); }` }));
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); const quad = new THREE.Mesh(tri), qs = new THREE.Scene(), qc = new THREE.Camera(); quad.frustumCulled = false; qs.add(quad);
  // ---------------------------------------------------------------- water
  const U = { ...hazeUniforms, uTime: time, uBed: { value: field.bed }, uFlow: { value: field.flow }, uFoam: { value: foam }, uRipA0: { value: ripRT[0].textures[0] }, uRipB0: { value: ripRT[0].textures[1] }, uRipA1: { value: ripRT[1].textures[0] }, uRipB1: { value: ripRT[1].textures[1] }, uFan: { value: new THREE.Vector4() }, uDepth: { value: null }, uNF: { value: new THREE.Vector2() } };
  const D = { low: 0.6, medium: 0.8, high: 1, ultra: 1.3 }[q] || 1, NA = Math.round(290 * D), rr = [0.5, 3]; for (let r = 5; r < 45000;) { rr.push(r); r *= 1 + (r < 14 ? 0.05 : r < 130 ? 0.0115 : r < 600 ? 0.03 : 0.09) / D; } const pos = new Float32Array(rr.length * (NA + 1) * 3), ix = new Uint32Array((rr.length - 1) * NA * 6); let o = 0;
  rr.forEach((r, j) => { for (let i = 0; i <= NA; i++) { pos[o++] = (i / NA) * 2 - 1; pos[o++] = r; pos[o++] = 0; } }); o = 0; for (let j = 0; j + 1 < rr.length; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; ix[o++] = a; ix[o++] = a + 1; ix[o++] = b; ix[o++] = b; ix[o++] = a + 1; ix[o++] = b + 1; }
  const fan = new THREE.BufferGeometry(); fan.setAttribute('position', new THREE.BufferAttribute(pos, 3)); fan.setIndex(new THREE.BufferAttribute(ix, 1));
  const water = new THREE.Mesh(fan, new THREE.ShaderMaterial({ name: 'sea', uniforms: U, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, side: THREE.DoubleSide })); water.frustumCulled = false; water.renderOrder = 7; water.name = 'sea water'; water.matrixAutoUpdate = false; group.add(water);
  // ---------------------------------------------------------------- sheets on the sand
  const CELL = 10, cells = [], F = FIELD, seen = new Set(), e = F.w / F.nx; for (let j = 0; j < F.nz; j++) for (let i = 0; i < F.nx; i++) { const g = field.data[(j * F.nx + i) * 4 + 1], d = field.data[(j * F.nx + i) * 4 + 2]; if (g < -0.7 || g > 1.5 || Math.abs(d) > 40) continue; const a = Math.floor((F.x0 + (i + 0.5) * e) / CELL), b = Math.floor((F.z0 + (j + 0.5) * e) / CELL), k = a * 4096 + b; if (!seen.has(k)) { seen.add(k); cells.push([a * CELL, b * CELL]); } }
  const box = new THREE.BoxGeometry(2, 2, 2), sg = new THREE.InstancedBufferGeometry(); sg.setIndex(box.index); sg.setAttribute('position', box.getAttribute('position')); const ip = new THREE.InstancedBufferAttribute(new Float32Array(cells.length * 3), 3); ip.setUsage(THREE.DynamicDrawUsage); sg.setAttribute('iPos', ip); sg.instanceCount = 0;
  const sheet = new THREE.Mesh(sg, new THREE.ShaderMaterial({ name: 'sea sheets', uniforms: { ...U, uCell: { value: CELL } }, vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })); sheet.frustumCulled = false; sheet.renderOrder = -30; sheet.name = 'sea sheets'; sheet.visible = false; group.add(sheet);

  // ---------------------------------------------------------------- spray
  const NS = { low: 0, medium: 2600, high: 5200, ultra: 9000 }[q] ?? 5200, SA = [], SB = [], line = [], fw = field.flow.image.data; for (let j = 0; j < F.nz; j++) for (let i = 0; i < F.nx; i++) { const g = field.data[(j * F.nx + i) * 4 + 1], d = field.data[(j * F.nx + i) * 4 + 2], x = F.x0 + (i + 0.5) * e; if (g < -1.7 && g > -2.0 && d < 0 && x > -560 && x < 480) line.push([i, j]); }
  for (let i = 0; i < NS && line.length; i++) { const [a, b] = line[(R() * line.length) | 0], k = (b * F.nx + a) * 4, dx = fw[k] / 127.5 - 1, dz = fw[k + 1] / 127.5 - 1, x = F.x0 + (a + R()) * e, z = F.z0 + (b + R()) * e, w = 13, T0 = field.data[k], T1 = field.at(x + dx * w, z + dz * w, 0); SA.push(x, z, dx * w, dz * w); SB.push(R(), R(), T0, Math.max(2, T1 - T0)); }
  const pg = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(2, 2); pg.setIndex(pl.index); pg.setAttribute('position', pl.getAttribute('position')); pg.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(SA), 4)); pg.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(SB), 4)); pg.instanceCount = SA.length / 4;
  const spray = new THREE.Mesh(pg, new THREE.ShaderMaterial({ name: 'sea spray', uniforms: U, vertexShader: SPRAY_VERT, fragmentShader: SPRAY_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide })); spray.frustumCulled = false; spray.renderOrder = -20; spray.name = 'sea spray'; spray.visible = SA.length > 0; group.add(spray);

  const Z = ctx.heights.zones, fr = new THREE.Frustum(), pm = new THREE.Matrix4(), bb = new THREE.Box3(), dir = new THREE.Vector3(), tr = {};
  return { group, rocks, field, water, sheet, spray, uniforms: U,
    update() {
      const cam = ctx.camera; cam.updateMatrixWorld(); const x = cam.position.x, z = cam.position.z, y = cam.position.y; ctx.track.project(x, z, tr, 60); const inCity = tr.dist < 40 && tr.s > Z.cityFrom + 60 && tr.s < Z.cityTo - 60 && y < 14; group.visible = !inCity; if (inCity) return;
      const rt = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = false; for (let i = 0; i < 2; i++) { quad.material = ripMat[i]; renderer.setRenderTarget(ripRT[i]); renderer.render(qs, qc); } renderer.setRenderTarget(rt); renderer.autoClear = ac;
      cam.getWorldDirection(dir); const flat = Math.hypot(dir.x, dir.z), half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect) * 1.02 + 0.03, up = Math.tan(cam.fov * Math.PI / 360); U.uFan.value.set(x, z, Math.atan2(dir.x, dir.z), Math.abs(dir.y) + up * flat > 0.95 ? Math.PI : Math.min(Math.PI, Math.atan(Math.tan(half) * 1 / Math.max(0.2, flat - Math.abs(dir.y) * up)))); 
      fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse.copy(cam.matrixWorld).invert())); let n = 0; for (const [a, b] of cells) { if ((a - x) ** 2 + (b - z) ** 2 > 420 * 420) continue; bb.min.set(a, -1, b); bb.max.set(a + CELL, 1.8, b + CELL); if (!fr.intersectsBox(bb)) continue; ip.setXYZ(n++, a, b, 0.3); }
      sg.instanceCount = n; ip.clearUpdateRanges(); ip.addUpdateRange(0, n * 3); ip.needsUpdate = n > 0; const D0 = ctx.uniforms.uDepth?.value; if (D0) U.uDepth.value = D0; U.uNF.value.set(cam.near, cam.far); sheet.visible = n > 0 && !!D0;
    },
    dispose() { scene.remove(group); } };
}
