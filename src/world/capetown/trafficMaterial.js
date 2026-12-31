// Paint, plastic, chrome, lamps, tyres and glass of the vehicles: one opaque and one glass material per kind of vehicle (they differ in the panel map only). Built by tools/capetown-taxi.
// Vertex data: aC = colour (square root) + shade, aM = roughness, metal, kind * 16, sticker flag. Per vehicle: iPaint = rgb + metal flake, iWear = dirt, dents, sticker set (-1 none), seed, iLamp = headlights, brake, indicator, plate seed.
import * as THREE from 'three'; import { cityLight, CITY_LIGHT_GLSL } from './cityLight.js';
const load = (u, srgb, pre = false) => new Promise((ok, no) => new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: pre ? 'premultiply' : 'none', colorSpaceConversion: 'none' }).load(u, (b) => { const t = new THREE.Texture(b); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; ok(t); }, undefined, no));
const PARS_V = /* glsl */`
attribute vec4 aC, aM, iPaint, iWear, iLamp; varying vec3 vO, vON, vAy, vAz; varying vec4 vC, vMat; flat varying vec4 vPaint, vWear, vLamp; varying vec3 vWp;`;
const MAIN_V = /* glsl */`#include <begin_vertex>
  vO = position * 1e-4; vON = normal; vC = aC; vMat = aM; vPaint = iPaint; vWear = iWear; vLamp = iLamp;`;
const LATE_V = /* glsl */`#include <project_vertex>
  { mat3 m = mat3(modelViewMatrix) * mat3(instanceMatrix); vAy = m * vec3(0.0, 1.0, 0.0); vAz = m * vec3(0.0, 0.0, 1.0); vWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; }`;
const PARS_F = /* glsl */`
varying vec3 vO, vON, vAy, vAz; varying vec4 vC, vMat; flat varying vec4 vPaint, vWear, vLamp; varying vec3 vWp;
uniform sampler2D tShape, tLiv, tWear, tDigits; uniform vec4 uChart[4]; uniform vec2 uShapeSize; uniform float uPpm; uniform vec3 uSunDir2;
${CITY_LIGHT_GLSL}
vec2 tN; float tAO, tKind, tDust, tRough, tMetal; vec3 tEmit; int tCh; vec4 tSt;
vec4 sticker(int ch, vec3 o, float set, vec2 dx, vec2 dy) { // dx, dy: how the chart position changes per pixel
  if (set < 0.0) return vec4(0.0);
  if (ch < 2) { vec2 c = vec2(ch == 0 ? -o.z : o.z, o.y); if (abs(c.x) > 2.59 || c.y < 0.505 || c.y > 1.035) return vec4(0.0); float row = set * 2.0 + float(ch); vec2 k = vec2(${(2048 / 5.2).toFixed(4)}, ${(213 / 0.54).toFixed(4)}); vec2 p = vec2((c.x + 2.6) * k.x, (row + 1.0) * 213.0 - (c.y - 0.50) * k.y); return textureGrad(tLiv, p / vec2(2048.0, 2432.0), dx * k / vec2(2048.0, 2432.0), dy * k / vec2(2048.0, 2432.0)); }
  if (ch == 3) { vec2 c = vec2(-o.x, o.y); if (abs(c.x) > 0.79 || c.y < 0.46 || c.y > 2.19) return vec4(0.0); vec2 p = vec2(set * 484.0 + (c.x + 0.8) * 300.0, 1704.0 + 525.0 - (c.y - 0.45) * 300.0); return textureGrad(tLiv, p / vec2(2048.0, 2432.0), dx * 300.0 / vec2(2048.0, 2432.0), dy * 300.0 / vec2(2048.0, 2432.0)); }
  vec2 c = vec2(o.x, o.y); if (abs(c.x) > 0.695 || c.y < 1.745 || c.y > 1.905) return vec4(0.0); vec2 p = vec2(mod(set, 2.0) * 704.0 + (c.x + 0.7) * 500.0, 2240.0 + floor(set * 0.5) * 88.0 + 85.0 - (c.y - 1.74) * 500.0); return textureGrad(tLiv, p / vec2(2048.0, 2432.0), dx * 500.0 / vec2(2048.0, 2432.0), dy * 500.0 / vec2(2048.0, 2432.0));
}
vec3 plateColor(vec2 uv) { vec2 a = vec2(0.52, 0.112), p = uv * a; vec3 c = textureLod(tDigits, vec2(640.0 + uv.x * 384.0, (1.0 - uv.y) * 128.0) / vec2(1024.0, 256.0), 0.0).rgb; float h = 0.068, y = (p.y - 0.020) / h; if (y < 0.0 || y > 1.0) return c;
  float cw = h * 0.66, x = (p.x - 0.030) / cw; float i = floor(x), f = x - i; float s = vLamp.w; vec2 g; if (i < 0.0 || i > 9.0) return c; if (i < 2.0) g = vec2(22.0 + x * 48.0, 128.0); else if (i == 5.0 + 1.0) g = vec2(198.0 + f * 64.0, 128.0); else if (i == 2.0) return c; else { float d = floor(fract(sin(s * 91.7 + i * 17.3) * 4375.85) * 10.0); g = vec2(d * 64.0 + 4.0 + f * 56.0, 0.0); }
  float w = fwidth(p.x) / cw * 60.0; return min(c, textureLod(tDigits, (g + vec2(0.0, 18.0 + (1.0 - y) * 92.0)) / vec2(1024.0, 256.0), log2(max(w, 1.0))).rgb); }
`;
const SURFACE = /* glsl */`
  tKind = floor(vMat.b * 255.0 / 16.0 + 0.5); tRough = vMat.r; tMetal = vMat.g; tAO = vC.a; tEmit = vec3(0.0); tN = vec2(0.0); tSt = vec4(0.0);
  vec3 on = normalize(vON), col = vC.rgb * vC.rgb, an = abs(on); tCh = an.x > an.z ? (on.x > 0.0 ? 0 : 1) : (on.z > 0.0 ? 2 : 3); float ink = step(0.9, vMat.a);
  vec2 cx = dFdx(vO.zy), cy = dFdy(vO.zy), fx = dFdx(vO.xy), fy = dFdy(vO.xy); float fs = tCh == 0 || tCh == 3 ? -1.0 : 1.0; vec2 cc = tCh < 2 ? vO.zy : vO.xy, d1 = tCh < 2 ? cx : fx, d2 = tCh < 2 ? cy : fy; cc.x *= fs; d1.x *= fs; d2.x *= fs;
  if (ink > 0.5 && on.y < 0.8) { vec4 r = uChart[tCh]; vec2 p = (vec2(cc.x, -cc.y) - r.zw) * uPpm + r.xy; vec3 q = textureGrad(tShape, p / uShapeSize, vec2(d1.x, -d1.y) * uPpm / uShapeSize, vec2(d2.x, -d2.y) * uPpm / uShapeSize).rgb; tN = (q.rg * 2.0 - 1.0) * vec2(fs, 1.0) * 1.1; tN *= step(0.03, abs(tN)); tAO *= q.b; }
  if (ink > 0.5) tSt = sticker(tCh, vO, vWear.z, d1, d2);
  // ---- wear: dust low down and behind the wheels, streaks of rain, mud
  vec2 wu = tCh < 2 ? vO.zy : vO.xy; wu += vWear.w * vec2(3.7, 0.0); vec3 w0 = texture2D(tWear, wu * vec2(0.42, 0.40)).rgb, w1 = texture2D(tWear, wu * vec2(1.9, 0.33) + 0.3).rgb, w2 = texture2D(tWear, (abs(on.y) > 0.7 ? vO.xz : wu) * 1.7 + 0.6).rgb;
  float low = 1.0 - smoothstep(0.22, 0.95, vO.y + (w0.r - 0.5) * 0.55), rear = tCh == 3 ? 0.35 : 0.0, flat_ = smoothstep(0.75, 0.97, on.y);
  tDust = vWear.x * clamp(low * (0.55 + 0.7 * w2.r) + rear * w0.r + (w1.g - 0.42) * 0.42 * (1.0 - flat_) + 0.09 + flat_ * (0.16 + 0.35 * w0.r) + w2.b * low * 0.6, 0.0, 1.0);`;
const OPAQUE = /* glsl */`{ ${SURFACE}
  vec3 dust = mix(vec3(0.33, 0.27, 0.20), vec3(0.42, 0.37, 0.30), w2.r);
  if (tKind < 0.5) { col *= vPaint.rgb; tMetal = vPaint.a * 0.62; tRough = mix(tRough, 0.36, vPaint.a); float old = smoothstep(0.55, 1.0, vWear.x);
    col = mix(col * (1.0 - tSt.a), col * 0.0 + tSt.rgb, tSt.a * 0.985 + 0.0) + vec3(0.0); if (tSt.a > 0.0) { col = mix(vPaint.rgb * vC.rgb * vC.rgb, tSt.rgb / max(tSt.a, 0.02), tSt.a); tMetal *= 1.0 - tSt.a; tRough = mix(tRough, 0.34, tSt.a); }
    tRough += old * 0.16 * w0.r; col *= 1.0 - old * 0.12 * w0.r; // sun-bleached clear coat
    float rust = old * smoothstep(0.72, 0.79, w2.r * 0.55 + w0.r * 0.35 + (1.0 - tAO) * 0.30 + 0.10 * (1.0 - smoothstep(0.25, 0.6, vO.y))); col = mix(col, mix(vec3(0.12, 0.035, 0.012), vec3(0.27, 0.10, 0.035), w2.r), rust); tRough = mix(tRough, 0.92, rust); tMetal *= 1.0 - rust; }
  else if (tKind == 2.0) tEmit = vec3(1.0, 0.80, 0.55) * vLamp.x * (tMetal > 0.5 ? 0.55 : 60.0);
  else if (tKind == 3.0) { vec2 q = tCh < 2 ? vO.zy : vO.xy; float rib = 0.5 + 0.5 * cos(q.y * 420.0), sp = 0.5 + 0.5 * cos(q.x * 420.0); float fade = 1.0 - smoothstep(0.004, 0.012, fwidth(q.y)); col *= mix(1.0, 0.55 + 0.9 * rib * sp, fade); tEmit = vec3(1.0, 0.035, 0.015) * (vLamp.x * 0.35 + vLamp.y * 5.0) * mix(1.0, 0.5 + rib * sp, fade); }
  else if (tKind == 4.0) { float rib = 0.5 + 0.5 * cos(vO.y * 420.0); col *= 0.6 + 0.7 * rib; tEmit = vec3(1.0, 0.32, 0.02) * vLamp.z * 7.0; }
  else if (tKind == 5.0) { col = plateColor(vC.rg); tAO = 1.0; tDust *= 0.8; }
  else if (tKind == 6.0) { float r = length(vO.yz), a = atan(vO.z, vO.y); float tread = smoothstep(uPpm - 0.006, uPpm - 0.001, r); float gr = max(smoothstep(0.004, 0.002, abs(abs(vO.x) - 0.022)), smoothstep(0.004, 0.002, abs(abs(vO.x) - 0.052))); gr = max(gr, smoothstep(0.75, 0.9, sin(a * 74.0 + abs(vO.x) * 60.0)) * step(0.05, abs(vO.x))); tAO *= 1.0 - 0.75 * gr * tread; float ring = smoothstep(0.0025, 0.0008, abs(r - uPpm * 0.76)) + smoothstep(0.0025, 0.0008, abs(r - uPpm * 0.90)); col *= 1.0 + ring * 0.6 * (1.0 - tread); float word = step(uPpm * 0.79, r) * step(r, uPpm * 0.87) * step(0.3, sin(a * 2.0)) * step(0.0, sin(a * 58.0 + sin(r * 900.0))); col *= 1.0 + 0.35 * word; }
  if (tKind == 6.0 || uIsWheel > 0.5) tDust = vWear.x * clamp(0.32 + 0.5 * w2.r + 0.3 * w2.b, 0.0, 0.85);
  tDust *= 1.0 - tMetal * 0.4; if (vC.a < 0.0) tDust = 0.0; col = mix(col, dust, tDust * 0.82); tRough = mix(tRough, 0.93, smoothstep(0.0, 0.55, tDust)); tMetal *= 1.0 - tDust * 0.9;
  diffuseColor.rgb = col * mix(0.35, 1.0, tAO); }`;
const GLASS = /* glsl */`{ ${SURFACE}
  float lens = step(0.4, vC.r); float dirty = tDust * 0.42 + w2.b * 0.05 * vWear.x + (1.0 - lens) * 0.025; if (tCh == 2 && vO.y > 1.1) { float wipe = min(length(vO.xy - vec2(0.42, 1.10)), length(vO.xy - vec2(-0.20, 1.10))); dirty *= mix(0.25, 1.0, smoothstep(0.60, 0.63, wipe)); }
  float a = mix(tCh == 2 ? 0.36 : 0.66, 0.03, lens); a = max(a, dirty); diffuseColor.rgb = mix(vec3(0.0), vec3(0.40, 0.35, 0.28), clamp(dirty / max(a, 0.01), 0.0, 1.0)) * a; if (tSt.a > 0.004) { diffuseColor.rgb = diffuseColor.rgb * (1.0 - tSt.a) + tSt.rgb; a = mix(a, 1.0, tSt.a); }
  diffuseColor.a = a; tRough = mix(0.045, 0.35, clamp(dirty * 1.5 + tSt.a, 0.0, 1.0)); tMetal = 0.0; tAO = 1.0; tEmit = vec3(1.0, 0.85, 0.62) * lens * vLamp.x * 0.35; }`;
const NORMAL = /* glsl */`#include <normal_fragment_maps>
  { vec3 ay = normalize(vAy), az = normalize(vAz), ax = cross(ay, az), u = tCh < 2 ? az : ax; normal = normalize(normal + u * tN.x + ay * tN.y);
    vec3 q = vO * vec3(2.3, 2.9, 2.6) + vWear.w * 7.0; vec3 dn = vec3(sin(q.y * 2.1 + q.z * 1.3) , cos(q.z * 1.9 + q.y * 1.1) , sin(q.z * 2.7 - q.y * 1.7)); float dent = smoothstep(0.80, 0.96, sin(q.z * 1.31 + 1.7 * vWear.w) * sin(q.y * 1.57 + vWear.w)); vec3 de = vec3(0.0, cos(q.y * 9.0 + q.z * 3.0), sin(q.z * 8.0 - q.y * 2.0)); vec3 k = dn * 0.0075 + de * dent * 0.05; normal = normalize(normal + (ax * k.x + ay * k.y + az * k.z) * vWear.y * FLATNESS); }`;
export async function trafficMaterials(ctx, J, kinds) {
  const P = '/tex/capetown/taxi_', [liv, wear, digits, gi, ...shapes] = await Promise.all([load(P + 'livery.webp', true, true), load(P + 'wear.webp'), load(P + 'digits.webp', true), cityLight(ctx), ...kinds.map((k) => load(`${P}${k}.webp`))]);
  const make = (shape, C, glass, wheelR = 0) => { const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0 }); m.name = glass ? 'vehicle glass' : 'vehicle'; if (glass) { m.transparent = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.depthWrite = false; }
    const U = { tShape: { value: shape }, tLiv: { value: liv }, tWear: { value: wear }, tDigits: { value: digits }, uChart: { value: C ? C.rows.map((r) => new THREE.Vector4(r.px, r.py, r.x0, -(r.y0 + r.h))) : [0, 0, 0, 0].map(() => new THREE.Vector4()) }, uShapeSize: { value: C ? new THREE.Vector2(C.W, C.H) : new THREE.Vector2(1, 1) }, uPpm: { value: wheelR || C.ppm }, uIsWheel: { value: wheelR ? 1 : 0 } };
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U, gi); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + PARS_V).replace('#include <begin_vertex>', MAIN_V).replace('#include <project_vertex>', LATE_V);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uIsWheel;' + PARS_F).replace('#include <map_fragment>', glass ? GLASS : OPAQUE).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = tMetal;').replace('#include <normal_fragment_maps>', NORMAL.replace('FLATNESS', glass ? '0.35' : 'step(tKind, 0.5)')).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += tEmit;')
        .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        { vec2 g = cityGi(vWp); vec3 rv = normalize((vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz); float open = mix(smoothstep(0.15, 0.75, rv.y + (g.x - 0.5) * 0.9), 1.0, smoothstep(0.75, 0.98, g.x)); // houses stand in the way of the low sky
          reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse * g.x + diffuseColor.rgb * uBounce * g.y * (1.0 - metalnessFactor)) * tAO; reflectedLight.indirectSpecular = (reflectedLight.indirectSpecular * mix(0.45, 1.0, open) ) * smoothstep(0.0, 0.7, tAO);
          ${glass ? 'float fr = 0.04 + 0.96 * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0); diffuseColor.a = max(diffuseColor.a, fr);' : 'reflectedLight.directSpecular *= smoothstep(0.1, 0.6, tAO); reflectedLight.directDiffuse *= mix(0.5, 1.0, tAO);'} }`); };
    m.customProgramCacheKey = () => 'traffic' + (glass ? 'g' : 'o'); return ctx.patchMaterial(m); };
  const o = { wheel: {} }; kinds.forEach((k, i) => { o[k] = { opaque: make(shapes[i], J.charts[k], false), glass: make(shapes[i], J.charts[k], true) }; }); for (const k in J.wheels) o.wheel[k] = make(shapes[0], null, false, J.wheels[k].r); return o;
}
