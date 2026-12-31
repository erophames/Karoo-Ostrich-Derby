// Materials for instanced plants, stones and their billboards: wind, LOD dither, leaf back light, dust and contact shade at the foot.
import * as THREE from 'three';
const VERT_PARS = /* glsl */`
attribute vec4 iA; attribute vec4 iB; // world x,y,z,scale | yaw, lean x, lean z, random
uniform vec3 uEye, uWind; uniform float uTime; uniform vec4 uLod; uniform vec2 uSway;
varying vec4 vTint; varying vec2 vKeep; varying float vFoot;
vec2 lodKeep(float d) { return vec2(uLod.x > 0.0 ? smoothstep(uLod.x * 0.86, uLod.x * 1.1, d) : 1.0, smoothstep(uLod.y * uLod.z, uLod.y * 1.1, d)); }
vec3 turn(vec3 p, float yaw, vec3 up) { float s = sin(yaw), c = cos(yaw); p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); vec3 a = vec3(up.z, 0.0, -up.x); return p * up.y + cross(a, p) + a * dot(a, p) / (1.0 + up.y); }
vec3 gust(vec3 at, float h, float stiff) { float w = dot(at.xz, vec2(0.13, 0.09)); float g = 0.5 + 0.5 * sin(uTime * 0.7 - w * 2.0 + sin(w * 0.7 + uTime * 0.23) * 2.0), f = sin(uTime * (3.1 + iB.w * 2.0) + iB.w * 40.0 + h * 5.0); return vec3(uWind.x, 0.0, uWind.z) * stiff * stiff * h * uSway.x * (0.055 * g + 0.028 * f * (0.35 + g)); }
`;
const FRAG_PARS = /* glsl */`
varying vec4 vTint; varying vec2 vKeep; varying float vFoot; uniform vec4 uTintSat; uniform vec3 uDust;
float ditherIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 regrade(vec3 c) { float l = dot(c, vec3(0.3, 0.55, 0.15)); c = mix(vec3(l), c, uTintSat.a) * uTintSat.rgb; // species grade, then this plant's own shade
  c *= 0.78 + 0.5 * vTint.x; c = mix(c, dot(c, vec3(0.34, 0.5, 0.16)) * vec3(1.18, 0.98, 0.70), vTint.y); return c; }
`;
const LEAF_LIGHT = /* glsl */`
#ifdef LEAFY
{ float NoL = dot(geometryNormal, directionalLights[0].direction), fwd = pow(clamp(dot(-geometryViewDir, directionalLights[0].direction), 0.0, 1.0), 5.0);
  vec3 through = material.diffuseColor * vec3(1.12, 1.0, 0.66) * vLeaf * (clamp(-NoL * 0.85 + 0.15, 0.0, 1.0) * 0.50 + fwd * 0.55);
  reflectedLight.directDiffuse += through * directionalLights[0].color * karooSun * RECIPROCAL_PI * mix(0.25, 1.0, vAo); }
#endif
reflectedLight.directDiffuse *= mix(0.45, 1.0, vAo); reflectedLight.directSpecular *= vAo * vAo;`;
const shared = (ctx) => ({ uTime: ctx.uniforms.uTime, uWind: ctx.uniforms.uWind, uEye: { value: new THREE.Vector3() }, uDust: { value: new THREE.Color(0.27, 0.15, 0.085) }, uSunDir: ctx.uniforms.uSunDir });
// leaves do not need the wide penumbra search the ground gets
const cheapShadow = (m, taps) => { const f = m.onBeforeCompile; m.onBeforeCompile = function (s, r) { f.call(this, s, r); s.fragmentShader = s.fragmentShader.replace(/#define KAROO_SHADOW_TAPS \d+/, `#define KAROO_NO_PCSS\n#define KAROO_SHADOW_TAPS ${taps}`); }; return m; };
let common = null; export const commonUniforms = (ctx) => common ||= shared(ctx);
const APPLY_NORMAL = 'vec3 up = normalize(vec3(iB.y * 2.0 - 1.0, 1.0, iB.z * 2.0 - 1.0)); float yaw = iB.x * 6.2831853; vec3 objectNormal = turn(normal, yaw, up);';
const applyPos = (plant) => /* glsl */`vec3 lp = position * iA.w; vec3 transformed = turn(lp, yaw, up); float eyeD = distance(uEye, iA.xyz); float lodD = eyeD / (0.35 + 0.65 * iA.w);
${plant ? 'transformed += gust(iA.xyz, lp.y, color.b * 0.6 + 0.4);' : ''} transformed += iA.xyz; vKeep = lodKeep(lodD); if (vKeep.x <= 0.0 || vKeep.y >= 1.0) transformed = vec3(0.0, -1e5, 0.0);
vTint = vec4(fract(iB.w * 7.31), smoothstep(0.80, 1.0, fract(iB.w * 13.7)) * 0.85 + 0.12 * fract(iB.w * 3.3), 0.0, 0.0); vFoot = ${plant ? 'lp.y' : 'lp.y * uSway.y / iA.w'};`;
const DISCARD = 'float dz = ditherIGN(gl_FragCoord.xy); if (dz >= vKeep.x && vKeep.x < 1.0 || dz < vKeep.y) discard;';
const SHARP = 'diffuseColor.a = clamp((diffuseColor.a - 0.42) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);';
// near mesh material. o: {type, src (glTF material), lod vec4}
export function meshMaterial(ctx, { type, src, lod, normalMap }) {
  const U = { ...commonUniforms(ctx), uLod: { value: lod }, uSway: { value: new THREE.Vector2(type.sway || 0, 0.10 / (type.r * 0.6)) }, uTintSat: { value: new THREE.Vector4(...type.tint, type.sat) } }, cut = src.alphaTest > 0;
  const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: normalMap ? src.normalMap : null, roughness: type.plant ? 0.72 : 0.92, metalness: 0, side: type.plant ? THREE.DoubleSide : THREE.FrontSide, vertexColors: false, alphaTest: cut ? 0.5 : 0 });
  if (cut) { m.defines ||= {}; }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U); const pl = type.plant;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${pl ? 'attribute vec4 color; varying float vAo, vLeaf; varying vec3 vCrown;' : ''}\n${VERT_PARS}`).replace('#include <beginnormal_vertex>', APPLY_NORMAL).replace('#include <begin_vertex>', applyPos(pl) + (pl ? `\nvAo = color.r; vLeaf = color.g; vCrown = mat3(viewMatrix) * normalize(turn(normalize(vec3(lp.x, lp.y * 0.55 + ${(type.r * 0.25).toFixed(3)}, lp.z) + 1e-4), yaw, up));` : ''));
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\n${pl ? '#define LEAFY\nvarying float vAo, vLeaf; varying vec3 vCrown;' : ''}\n${FRAG_PARS}`).replace('#include <map_fragment>', `#include <map_fragment>\n${DISCARD}\ndiffuseColor.rgb = regrade(diffuseColor.rgb);${cut ? SHARP : ''}
      ${pl ? 'diffuseColor.rgb = mix(uDust, diffuseColor.rgb, 0.80 + 0.2 * smoothstep(0.0, 0.22, vFoot));' : 'float gDustW = (1.0 - smoothstep(0.0, 0.10 + 0.10 * vTint.x, vFoot)) * 0.75; diffuseColor.rgb = mix(diffuseColor.rgb, uDust, gDustW);'}`);
    if (pl) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, normalize(vCrown), 0.45 * vLeaf));');
    f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${pl ? LEAF_LIGHT : ''}`).replace('#include <aomap_fragment>', `${pl ? 'reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo * vAo;' : '{ float ft = mix(0.5, 1.0, smoothstep(0.0, 0.09, vFoot)); reflectedLight.indirectDiffuse *= ft; reflectedLight.indirectSpecular *= ft; }'}\n#include <aomap_fragment>`);
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `plant${type.plant ? 1 : 0}${cut ? 1 : 0}${(type.r * 0.25).toFixed(3)}`; ctx.patchMaterial(m); cheapShadow(m, 4);
  const d = new THREE.MeshDepthMaterial({ map: cut ? src.map : null, alphaTest: cut ? 0.45 : 0, side: THREE.DoubleSide });
  d.onBeforeCompile = (s) => { Object.assign(s.uniforms, U, { uLod: { value: new THREE.Vector4(0, 1e5, 1, 0) } }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${type.plant ? 'attribute vec4 color;' : ''}\n${VERT_PARS}`).replace('#include <begin_vertex>', APPLY_NORMAL + applyPos(type.plant).replace('vKeep.x <= 0.0 || vKeep.y >= 1.0', `eyeD / (0.35 + 0.65 * iA.w) > uLod.y`)); };
  d.customProgramCacheKey = () => `plantdepth${type.plant ? 1 : 0}${cut ? 1 : 0}`; return { material: m, depth: d };
}
// one draw for every far plant
const IMP_VERT = /* glsl */`
attribute vec4 iC; uniform vec4 uImp[NT]; uniform vec4 uImpG[NT]; uniform vec4 uImpT[NT]; varying vec2 vUvI; varying float vYaw; varying vec4 vGrade;
`;
const impPos = (shadow) => /* glsl */`
int ty = int(iC.x * 255.0 + 0.5); vec4 G = uImp[ty], Q = uImpG[ty]; float sc = iA.w, eyeD = distance(uEye, iA.xyz), lodD = eyeD / (0.35 + 0.65 * sc);
vec3 base = iA.xyz + vec3(0.0, G.y * sc, 0.0), vd = ${shadow ? 'uSunDir' : 'normalize(uEye - base)'}; float az = atan(vd.x, vd.z), yaw = iB.x * 6.2831853, fr = mod(floor((az - yaw) / 0.78539816 + 0.5 + (iB.w - 0.5) * 0.6), 8.0), k = vd.y > 0.42 ? 1.0 : 0.0, el = k > 0.5 ? 0.75 : 0.14;
vec3 hd = normalize(vec3(vd.x, 0.0, vd.z)), rt = vec3(hd.z, 0.0, -hd.x), dk = hd * cos(el) + vec3(0.0, sin(el), 0.0), uu = cross(dk, rt);
vec2 hs = vec2(min(0.5, G.w * 1.06 / G.x), min(0.5, (G.z * 0.5 * cos(el) + G.w * sin(el)) * 1.06 / G.x)), pq = position.xy * hs; // cropped quad
vec3 transformed = base + (rt * pq.x + uu * pq.y) * G.x * sc ${shadow ? '- hd * G.w * sc * 0.45' : ''}; transformed.xz += (iB.yz * 2.0 - 1.0) * (transformed.y - iA.y); transformed += gust(iA.xyz, max(0.0, transformed.y - iA.y), 0.55) * Q.z;
vUvI = vec2((Q.x * 8.0 + fr + 0.5 + pq.x) / 16.0, 1.0 - (Q.y * 2.0 + k + 0.5 - pq.y) * 128.0 / Q.w); vYaw = yaw;
float n0 = uImpT[ty].w, end = uImpG[ty].z; vKeep = vec2(smoothstep(n0 * 0.86, n0 * 1.1, lodD), smoothstep(iC.y * 1000.0 * 0.8, iC.y * 1000.0, eyeD));
if (${shadow ? 'eyeD > min(iC.y * 1000.0, 130.0)' : 'vKeep.x <= 0.0 || vKeep.y >= 1.0'}) transformed = vec3(0.0, -1e5, 0.0);
vTint = vec4(fract(iB.w * 7.31), smoothstep(0.80, 1.0, fract(iB.w * 13.7)) * 0.85 + 0.12 * fract(iB.w * 3.3), 0.0, 0.0); vGrade = uImpT[ty + 0]; vFoot = transformed.y - iA.y;
`;
export function impostorMaterial(ctx, { alb, nor, types, meta }) {
  const n = types.length, U = { ...commonUniforms(ctx), uLod: { value: new THREE.Vector4() }, uSway: { value: new THREE.Vector2(1, 0) }, tImpN: { value: nor },
    uImp: { value: types.map((t) => { const m = meta.items[`${t.asset}:${t.v}`]; return m ? new THREE.Vector4(m.S, m.cy, m.h, m.R) : new THREE.Vector4(1, 0, 0, 0); }) }, uImpG: { value: types.map((t) => { const m = meta.items[`${t.asset}:${t.v}`]; return m ? new THREE.Vector4(m.col, m.row, t.sway, meta.height) : new THREE.Vector4(0, 0, 0, 1); }) },
    uImpT: { value: types.map((t) => new THREE.Vector4(...t.tint, t.lod[1])) }, uImpS: { value: types.map((t) => t.sat) } };
  const vPars = `#include <common>\n#define NT ${n}\nuniform float uImpS[NT];\n${VERT_PARS}${IMP_VERT}uniform vec3 uSunDir;`;
  const m = new THREE.MeshStandardMaterial({ map: alb, roughness: 0.8, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 }); m.name = 'plant billboards';
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', vPars).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);').replace('#include <begin_vertex>', impPos(false) + '\nvGrade = vec4(uImpT[ty].rgb, uImpS[ty]);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#define LEAFY\nuniform sampler2D tImpN; varying vec2 vUvI; varying float vYaw; varying vec4 vGrade; float vAo = 1.0, vLeaf = 0.8;\n${FRAG_PARS.replace(/uTintSat/g, 'vGrade').replace('uniform vec4 vGrade;', '')}`)
      .replace('#include <map_fragment>', `${DISCARD} diffuseColor = texture2D(map, vUvI); ${SHARP} diffuseColor.rgb = regrade(diffuseColor.rgb); diffuseColor.rgb = mix(uDust, diffuseColor.rgb, 0.85 + 0.15 * smoothstep(0.0, 0.22, vFoot));`)
      .replace('#include <normal_fragment_maps>', 'vec3 iN = texture2D(tImpN, vUvI).xyz * 2.0 - 1.0; iN.y += 0.25; { float s = sin(vYaw), c = cos(vYaw); iN = vec3(c * iN.x + s * iN.z, iN.y, c * iN.z - s * iN.x); } normal = normalize(mat3(viewMatrix) * iN);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${LEAF_LIGHT}`).replace('#include <aomap_fragment>', '{ float ft = mix(0.5, 1.0, smoothstep(0.0, 0.3, vFoot)); reflectedLight.indirectDiffuse *= ft; }\n#include <aomap_fragment>'); };
  m.customProgramCacheKey = () => 'plantimp' + n; ctx.patchMaterial(m); cheapShadow(m, 2);
  const d = new THREE.MeshDepthMaterial({ map: alb, alphaTest: 0.35, side: THREE.DoubleSide });
  d.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', vPars).replace('#include <begin_vertex>', impPos(true)); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vUvI;').replace('#include <map_fragment>', 'diffuseColor = texture2D(map, vUvI);'); };
  d.customProgramCacheKey = () => 'plantimpdepth' + n; return { material: m, depth: d };
}
