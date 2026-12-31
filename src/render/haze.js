// Shared sun, shadow, haze and sky lookups. One set of uniform OBJECTS, used by every material and by the pipeline.
//
//   import { hazeUniforms, HAZE_GLSL } from '../render/haze.js';
//   new THREE.ShaderMaterial({ uniforms: { ...hazeUniforms, mine: { value: 1 } }, vertexShader: HAZE_GLSL + ..., fragmentShader: HAZE_GLSL + ... })
//   (spread copies the references, do NOT use UniformsUtils.clone/merge). GLSL3 is not needed, three converts ShaderMaterial for you.
//
// All functions work in VERTEX and FRAGMENT shaders (no derivatives, explicit LOD). Positions are WORLD space metres.
//   float karooShadow(vec3 wp)          sun visibility 0..1, one hardware-PCF tap + baked koppie shadow. Cheap: use it per vertex or per fragment.
//   float karooShadowDither(vec3 wp, float r, float rnd)  the same, sampled at a random offset within r metres (rnd 0..1). Good for soft shadows in dust.
//   vec4  karooHazeST(vec3 wp)          rgb = light added by the air between camera and wp, a = mean transmittance.
//   vec3  karooHaze(vec3 col, vec3 wp)  col * T + inscatter (T per channel). For premultiplied or additive sprites: rgb*T, then add karooHazeST(wp).rgb * alpha.
//   vec3  karooSky(vec3 dir)            sky radiance without the sun disc.
//   vec3  karooAmbient(vec3 n)          diffuse ambient RADIANCE for normal n (sky above, red ground bounce below). Lit colour = albedo * karooAmbient(n).
//   float karooPhase(float c, float g)  Henyey-Greenstein, normalised to integrate to 1 over the sphere.
// Units: uSunColor is irradiance at normal incidence (about 10, NOT 1). Lambert: albedo/PI * uSunColor * NdotL * shadow.
//   Single scatter in dust: albedo * uSunColor * shadow * karooPhase(dot(viewDirFromCamera, uSunDir), g) + albedo * karooAmbient(up).
// The opaque scene gets haze in the pipeline (from depth). Anything drawn after it (transparent, dust) must apply haze itself:
//   ctx.patchMaterial does that for transparent built-in materials.
import * as THREE from 'three';

export const CASCADES = 4;
const v4 = () => Array.from({ length: CASCADES }, () => new THREE.Vector4());
const white = (type, data, fmt) => { const t = new THREE.DataTexture(data, 1, 1, fmt, type); t.needsUpdate = true; return t; };
export const hazeUniforms = {
  uSunDir: { value: new THREE.Vector3(-0.88, 0.26, 0.39).normalize() },
  uSunColor: { value: new THREE.Color(12, 10, 7.2) },
  uCamPos: { value: new THREE.Vector3() },
  uShadowAtlas: { value: null },          // sampler2DShadow, 2x2 cascades
  uShadowBlockers: { value: white(THREE.FloatType, new Float32Array([1, 0, 0, 1]), THREE.RGBAFormat) }, // small raw-depth copy for the penumbra search
  uTerrainShadow: { value: white(THREE.FloatType, new Float32Array([-1e4, 1, 0, 1]), THREE.RGBAFormat) }, // R = height of the shadow surface, G = penumbra half height
  uTerrainShadowSize: { value: 3200 },
  uLightView: { value: new THREE.Matrix4() },
  uCasc: { value: v4() },                 // light-space centre x, y, radius, top z
  uCascR: { value: v4() },                // 1/depth range, texel size in metres, fade, enabled
  uShadowTexel: { value: 1 / 4096 },
  uShadowCity: { value: 0 },              // 1: the baked map repeats what the cascades draw (houses) and takes over only where they end. 0: it holds other shadows (koppies) and is multiplied
  uShadowNoise: { value: 0 },             // changes per frame when temporal AA runs
  uSkyLut: { value: white(THREE.FloatType, new Float32Array([0.4, 0.55, 0.8, 1]), THREE.RGBAFormat) },
  uHazeBeta: { value: new THREE.Vector3(2.1e-4, 2.5e-4, 3.3e-4) },
  uHazeH: { value: 70 }, uHazeY: { value: 0 },
  uHazeTint: { value: new THREE.Color(1, 1, 1) },
  uAmbSky: { value: new THREE.Color(0.2, 0.3, 0.5) }, uAmbGround: { value: new THREE.Color(0.22, 0.13, 0.08) }, uAmbSun: { value: new THREE.Color(0.1, 0.09, 0.07) },
};

export const HAZE_GLSL = /* glsl */`
#ifndef KAROO_HAZE
#define KAROO_HAZE
#define KAROO_CASCADES ${CASCADES}
uniform vec3 uSunDir, uSunColor, uCamPos, uHazeBeta, uHazeTint, uAmbSky, uAmbGround, uAmbSun;
uniform highp sampler2DShadow uShadowAtlas;
uniform highp sampler2D uShadowBlockers, uTerrainShadow, uSkyLut;
uniform mat4 uLightView;
uniform vec4 uCasc[KAROO_CASCADES], uCascR[KAROO_CASCADES];
uniform float uTerrainShadowSize, uShadowTexel, uShadowNoise, uShadowCity, uHazeH, uHazeY;
vec2 karooCell(int i) { return vec2(float(i & 1), float(i >> 1)) * 0.5; }
float karooTerrainShadow(vec3 wp) {
  vec2 t = textureLod(uTerrainShadow, wp.xz / uTerrainShadowSize + 0.5, 0.0).rg;
  return smoothstep(-t.y, t.y, wp.y - t.x);
}
float karooCascadeTap(int i, vec2 ndc, float d) { return textureLod(uShadowAtlas, vec3(karooCell(i) + (ndc * 0.5 + 0.5) * 0.5, d), 0.0); }
float karooShadowLs(vec3 lp, float beyond) {
  for (int i = 0; i < KAROO_CASCADES; i++) {
    vec2 ndc = (lp.xy - uCasc[i].xy) / uCasc[i].z;
    if (max(abs(ndc.x), abs(ndc.y)) < 0.985 && (uCasc[i].w - lp.z) * uCascR[i].x < 0.995) { // beyond the far plane: ask the next cascade (Metal does not clamp the depth reference)
      float d = (uCasc[i].w - lp.z) * uCascR[i].x, f = i == KAROO_CASCADES - 1 ? smoothstep(0.8, 0.98, max(abs(ndc.x), abs(ndc.y))) : 0.0;
      return mix(karooCascadeTap(i, ndc, d - uCascR[i].y * 1.5 * uCascR[i].x), beyond, f);
    }
  }
  return beyond;
}
float karooShadowAt(vec3 lp, vec3 wp) { float far = karooTerrainShadow(wp); return uShadowCity > 0.5 ? karooShadowLs(lp, far) : karooShadowLs(lp, 1.0) * far; }
float karooShadow(vec3 wp) { return karooShadowAt((uLightView * vec4(wp, 1.0)).xyz, wp); }
float karooShadowDither(vec3 wp, float r, float rnd) {
  vec3 lp = (uLightView * vec4(wp, 1.0)).xyz; float a = rnd * 6.2831853 * 7.0; lp.xy += vec2(cos(a), sin(a)) * r * sqrt(rnd);
  return karooShadowAt(lp, wp);
}
vec3 karooSky(vec3 dir) {
  float el = asin(clamp(dir.y, 0.0, 1.0)) * 0.63661977;
  return textureLod(uSkyLut, vec2(atan(dir.x, dir.z) * 0.15915494 + 0.5, sqrt(el)), 0.0).rgb;
}
void karooAir(vec3 wp, out vec3 T, out vec3 S) {
  vec3 d = wp - uCamPos; float L = max(length(d), 1e-3); vec3 dir = d / L;
  float k = d.y / uHazeH, f = abs(k) > 1e-3 ? (1.0 - exp(-clamp(k, -8.0, 40.0))) / k : 1.0;
  float o = L * f * exp(-max(uCamPos.y - uHazeY, -40.0) / uHazeH);
  T = exp(-uHazeBeta * o);
  S = karooSky(normalize(vec3(dir.x, max(dir.y, 0.0) + 0.035, dir.z))) * uHazeTint * mix(vec3(1.0), vec3(1.14, 1.0, 0.80), pow(max(dot(dir, uSunDir), 0.0), 5.0)) * (1.0 - T);
}
vec4 karooHazeST(vec3 wp) { vec3 T, S; karooAir(wp, T, S); return vec4(S, dot(T, vec3(0.3333))); }
vec3 karooHaze(vec3 col, vec3 wp) { vec3 T, S; karooAir(wp, T, S); return col * T + S; }
vec3 karooAmbient(vec3 n) { return mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) + uAmbSun * (0.5 + 0.5 * dot(n, uSunDir)); }
float karooPhase(float c, float g) { float g2 = g * g; return 0.0795775 * (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5); }
#endif
`;

// Fragment only: full quality filter for surfaces. Penumbra grows with the distance to the blocker.
export const SHADOW_FRAG_GLSL = /* glsl */`
#ifndef KAROO_SHADOW_TAPS
#define KAROO_SHADOW_TAPS 10
#define KAROO_BLOCKER_TAPS 7
#endif
float karooIGN(vec2 p) { return fract(52.9829189 * fract(dot(p + uShadowNoise * 5.588238, vec2(0.06711056, 0.00583715)))); }
vec2 karooVogel(int i, float n, float phi) { float r = sqrt((float(i) + 0.5) / n), t = float(i) * 2.3999632 + phi; return vec2(cos(t), sin(t)) * r; }
float karooSurfaceShadow(vec3 wp, vec3 n) {
  float far = karooTerrainShadow(wp + n * 0.3); if (far < 0.004 && uShadowCity < 0.5) return 0.0;
  float NoL = dot(n, uSunDir);
  vec3 lp = (uLightView * vec4(wp, 1.0)).xyz, ln = mat3(uLightView) * n;
  float ign = karooIGN(gl_FragCoord.xy), phi = ign * 6.2831853;
  vec2 slope = abs(ln.z) > 0.03 ? clamp(-ln.xy / ln.z, -5.0, 5.0) : vec2(0.0); // receiver plane, metres of z per metre
  if (ln.z < 0.0) slope = vec2(0.0);
  for (int i = 0; i < KAROO_CASCADES; i++) {
    float R = uCasc[i].z, tx = uCascR[i].y; vec2 a = abs(lp.xy - uCasc[i].xy) / R; float e = max(a.x, a.y);
    if (e > 0.985 - ign * 0.07 || (uCasc[i].w - lp.z) * uCascR[i].x > 0.995) continue; // outside, or behind the light camera's far plane
    vec3 q = lp + ln * tx * (1.0 + 1.5 * (1.0 - clamp(NoL, 0.0, 1.0)));
    vec2 c = q.xy - uCasc[i].xy, cell = karooCell(i) + 0.25; float inv = uCascR[i].x, bias = tx * 0.75, top = uCasc[i].w, k = 0.25 / R;
    vec2 lo = cell - 0.25 + uShadowTexel * 1.5, hi = cell + 0.25 - uShadowTexel * 1.5;
    float rad = tx * 1.1; 
    #ifndef KAROO_NO_PCSS
    if (i < 2) { // beyond 40 m a penumbra is smaller than a shadow texel
      float search = i == 0 ? 0.16 : 0.34, sum = 0.0, cnt = 0.0; search = max(search, tx * 2.5);
      for (int j = 0; j < KAROO_BLOCKER_TAPS; j++) {
        vec2 o = karooVogel(j, float(KAROO_BLOCKER_TAPS), phi) * search; float z = q.z + dot(o, slope) + bias + tx;
        float b = top - textureLod(uShadowBlockers, clamp(cell + (c + o) * k, lo, hi), 0.0).r / inv;
        if (b > z) { sum += b - q.z; cnt += 1.0; }
      }
      if (cnt < 0.5) return uShadowCity > 0.5 ? 1.0 : far;
      rad = clamp(sum / cnt * 0.0075, tx * 1.1, search);
    }
    #endif
    float s = 0.0;
    for (int j = 0; j < KAROO_SHADOW_TAPS; j++) {
      vec2 o = karooVogel(j, float(KAROO_SHADOW_TAPS), phi) * rad;
      s += textureLod(uShadowAtlas, vec3(clamp(cell + (c + o) * k, lo, hi), (top - (q.z + dot(o, slope) + bias)) * inv), 0.0);
    }
    s /= float(KAROO_SHADOW_TAPS);
    float outer = i == KAROO_CASCADES - 1 ? smoothstep(0.75, 0.9, e) : 0.0;
    return uShadowCity > 0.5 ? mix(s, far, outer) : mix(s, 1.0, outer) * far;
  }
  return far;
}
`;
