// Ostrich materials: bare skin with fake subsurface scattering, feather strands (Kajiya-Kay plus back light), wet eyes, race cloth.
import * as THREE from 'three';

const NOISE = /* glsl */`
float oh(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float on3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(oh(i), oh(i + vec3(1,0,0)), f.x), mix(oh(i + vec3(0,1,0)), oh(i + vec3(1,1,0)), f.x), f.y), mix(mix(oh(i + vec3(0,0,1)), oh(i + vec3(1,0,1)), f.x), mix(oh(i + vec3(0,1,1)), oh(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
// Replaces the direct light function. Runs inside three's own light loop, so shadows and every light type keep working.
const wrapDirect = (body) => /* glsl */`#include <lights_physical_pars_fragment>
void RE_Direct_Ostrich(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) { ${body} }
#undef RE_Direct
#define RE_Direct RE_Direct_Ostrich
`;
const FEATHER_DEFORM_PARS = /* glsl */`attribute vec4 aFlow; attribute vec4 aFx; uniform vec3 uLag; uniform vec4 uMotion;`; // uMotion: time, flutter, seed, -
const FEATHER_DEFORM = /* glsl */`{ float fw = aFlow.w, ph = uMotion.x * (7.0 + 9.0 * aFx.y) + aFx.y * 47.0 + uMotion.z + dot(position, vec3(6.0, 4.0, 8.0));
  transformed += uLag * fw * (0.55 + 0.9 * aFx.y) + vec3(sin(ph), sin(ph * 1.31 + 1.0), cos(ph * 0.87)) * (uMotion.y * fw); }`;
// far away the bare neck and legs get thinner than two pixels and vanish: push them out along the normal so that they stay visible
export const thicken = (w) => `#include <project_vertex>\n{ float gd = -mvPosition.z, gw = clamp(gd * 1.3 / (projectionMatrix[1][1] * 900.0) - 0.006, 0.0, 0.05) * ${w}; mvPosition.xyz += normalize(transformedNormal) * gw; gl_Position = projectionMatrix * mvPosition; }`;
const FEATHER_ALPHA = /* glsl */`vec3 fTex = texture2D(uFeather, vFuv).rgb; vec2 fd = vFuv * uFeatherSize; float fLod = max(0.0, 0.5 * log2(max(dot(dFdx(fd), dFdx(fd)), dot(dFdy(fd), dFdy(fd))) + 1e-6)); bool hair = vFuv.x > 0.75 && vFuv.y > 0.5; float fA = fTex.r * (hair ? 1.0 : 1.0 + fLod * 0.17);`;

export function createMaterials(tex) {
  const shared = { uFeather: { value: tex.feather }, uFeatherSize: { value: new THREE.Vector2(tex.feather.image.width, tex.feather.image.height) }, uSkinNR: { value: tex.skinNR }, uSkinCol: { value: tex.skinCol } };
  const C = (c) => new THREE.Color(c);
  function bird(breed, number, seed, wild = null) { // wild: { young } = natural variation, no cloth
    const c = wild ? vary(breed, seed, wild) : breed.colors, hen = breed.sex === 'hen', light = C(c.body).getHSL({}).l > 0.6, dirty = breed.id === 'stoffel' ? 1.0 : wild ? 0.75 : 0.55;
    const u = { uLag: { value: new THREE.Vector3() }, uMotion: { value: new THREE.Vector4(0, 0.02, seed % 97, 0) }, uBody: { value: C(c.body) }, uPlume: { value: C(c.plume) }, uSkin: { value: C(c.skin) }, uLeg: { value: C(c.leg) }, uFlush: { value: C(c.flush) },
      uHair: { value: C(light ? '#e6ddcf' : hen ? '#8d7f70' : breed.id === 'bloubul' ? '#8a8a8c' : '#b9ab9b') }, uDust: { value: C('#b08055') }, uDustAmt: { value: dirty }, uFlushAmt: { value: hen ? 0.35 : 1 }, uSeed: { value: (seed * 0.618) % 1 * 10 }, uExert: { value: 0 } };
    const base = (m, name, hook) => { m.name = 'ostrich-' + name; m.onBeforeCompile = hook; m.customProgramCacheKey = () => 'ostrich-' + name; m.userData.u = u; return m; };
    const put = (s, m) => { Object.assign(s.uniforms, shared, m.userData.u); };

    // ---------------------------------------------------------------- skin, beak, legs
    const skin = base(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 }), 'skin', function (s) {
      put(s, this);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSkin; varying vec4 vSk; varying vec2 vSuv; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSk = aSkin; vSuv = uv; vRest = position;').replace('#include <project_vertex>', thicken('(1.0 - aSkin.w) * mix(1.0, 0.45, smoothstep(2.27, 2.31, position.y))'));
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vSk; varying vec2 vSuv; varying vec3 vRest; uniform sampler2D uSkinNR, uSkinCol; uniform vec3 uBody, uSkin, uLeg, uFlush, uDust, uHair; uniform float uDustAmt, uFlushAmt, uSeed, uExert; uniform vec4 uMotion; vec3 oThin; float oRough, oFuzz;${NOISE}`)
        .replace('#include <lights_physical_pars_fragment>', wrapDirect(/* glsl */`
          RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
          float nl = dot(geometryNormal, directLight.direction); vec3 w = mix(vec3(0.17, 0.12, 0.105), vec3(0.27, 0.14, 0.10), vSk.y); // red light travels further under the skin
          float ns = dot(normalize(vNormal), directLight.direction); vec3 soft = max(vec3(0.0), (ns + w) / ((1.0 + w) * (1.0 + w))) - max(0.0, ns); reflectedLight.directDiffuse += directLight.color * max(soft, vec3(-0.04)) * material.diffuseColor * RECIPROCAL_PI * (1.0 - vSk.w);
          float bl = pow(saturate(dot(geometryViewDir, -directLight.direction)), 3.0) + 0.05 * saturate(-nl); reflectedLight.directDiffuse += directLight.color * uHair * oFuzz * (0.55 * saturate(nl * 0.6 + 0.5) + 1.6 * bl) * RECIPROCAL_PI; /* down catches the light at the outline */ reflectedLight.directDiffuse += directLight.color * bl * oThin * RECIPROCAL_PI;`))
        .replace('#include <map_fragment>', /* glsl */`
          vec3 k = texture2D(uSkinCol, vSuv).rgb; float leg = vSk.z, under = max(vSk.w, leg * smoothstep(0.88, 0.97, vRest.y) * step(1.5, uMotion.w)), kera = k.b; vec3 q = vRest * 1.0 + uSeed;
          float n1 = on3(q * 9.0), headM = (1.0 - leg) * smoothstep(2.26, 2.31, vRest.y), n2 = on3(q * 38.0), n3 = on3(q * 170.0);
          vec3 col = mix(uSkin, uLeg, leg); float cl = dot(col, vec3(0.3, 0.5, 0.2)); col = mix(col, cl * vec3(1.0, 0.95, 0.9), 0.42); float mot = on3(q * 21.0 + 3.0) * 0.6 + n2 * 0.4; col *= mix(vec3(1.0), mix(vec3(0.66, 0.62, 0.62), vec3(1.16, 1.12, 1.08), smoothstep(0.25, 0.75, mot)), mix(0.28, 0.9, leg)); col = mix(col, col * vec3(1.04, 0.86, 0.82), n1 * 0.5); col = mix(col, vec3(dot(uHair, vec3(0.33))) * vec3(1.0, 0.96, 0.9), 0.24 * (1.0 - leg) * n3 * (1.0 - kera) + 0.10 * leg * n3 * smoothstep(0.55, 0.8, vRest.y)); // blood under the skin
          float fl = k.r * mix(0.72, 1.0, n1) * uFlushAmt * (0.8 + 0.35 * uExert); col = mix(col, uFlush, saturate(fl * mix(0.95, 0.8, leg)));
          col = mix(col, mix(col, vec3(0.36, 0.30, 0.235), 0.72), kera * (1.0 - 0.8 * k.r) * 0.72); { float st = on3(vec3(vRest.x * 620.0, vRest.y * 620.0, vRest.z * 34.0)) * 0.6 + on3(vec3(vRest.x * 1500.0, vRest.y * 1500.0, vRest.z * 90.0)) * 0.4; col *= mix(1.0, mix(0.72, 1.2, st), kera * (1.0 - leg)); } // horn, streaked along its length
          { vec2 np = vec2(abs(vRest.x), vRest.z - 0.765), a0 = vec2(0.0178, 0.060), b0 = vec2(0.0172, 0.073), c0 = vec2(0.0150, 0.087); float h0 = saturate(dot(np - a0, b0 - a0) / dot(b0 - a0, b0 - a0)), h1 = saturate(dot(np - b0, c0 - b0) / dot(c0 - b0, c0 - b0)); float nd = min(length(np - mix(a0, b0, h0)) - mix(0.0003, 0.0014, h0), length(np - mix(b0, c0, h1)) - mix(0.0014, 0.0002, h1)), up0 = smoothstep(2.336, 2.341, vRest.y) * (1.0 - leg); col *= mix(1.0, 0.10, up0 * smoothstep(0.0005, -0.0007, nd)) * mix(1.0, 0.72, up0 * smoothstep(0.0035, 0.0, nd)); } /* nostril slits */
          col *= mix(0.28, 1.72, k.g); col *= 0.86 + 0.2 * n2 + 0.12 * (n3 - 0.5);
          float low = smoothstep(0.62, 0.02, vRest.y), dn = saturate(low * 1.25 - 0.55 + 0.75 * n2 * n1 + 0.3 * n3 + 0.35 * (0.5 - k.g)) + 0.10 * leg * n1 * n2;
          float dust = saturate(dn) * uDustAmt * leg; col = mix(col, uDust * (0.75 + 0.45 * n3), min(0.82, dust));
          col *= mix(0.18, 1.0, smoothstep(0.02, 0.24, k.g + leg)); col = mix(col, uBody * mix(0.22, 0.75, max(uMotion.w * 0.5, 0.7 * smoothstep(0.03, 0.2, dot(uBody, vec3(0.33))))), under); col *= mix(0.72, 1.0, max(leg, k.r)); diffuseColor.rgb = col; { float dn2 = (1.0 - leg) * (1.0 - under) * (1.0 - kera) * smoothstep(2.40, 2.28, vRest.y), nv = saturate(dot(normalize(vNormal), normalize(vViewPosition))), fz = on3(vec3(vRest.x * 1150.0, vRest.y * 260.0, vRest.z * 1150.0)) * 0.6 + on3(vec3(vRest.x * 2300.0, vRest.y * 620.0, vRest.z * 2300.0) + 7.0) * 0.4; // short down lying along the neck
            oFuzz = (1.0 - leg) * (1.0 - under) * (1.0 - kera) * smoothstep(0.1, 0.35, k.g) * pow(1.0 - nv, 3.0) * mix(1.0, 0.5, smoothstep(2.28, 2.36, vRest.y)); col = mix(col, uHair * (0.35 + 0.75 * fz), dn2 * saturate(0.13 * smoothstep(0.30, 0.80, fz) + 0.45 * pow(1.0 - nv, 2.5))); } { float hm = headM * (1.0 - kera), b1 = on3(q * 46.0 + 2.0), b2 = on3(q * 105.0 + 5.0); col *= mix(vec3(1.0), mix(vec3(1.10, 0.84, 0.80), vec3(0.86, 0.93, 0.98), smoothstep(0.3, 0.7, b1 * 0.65 + b2 * 0.35)), 0.75 * hm); float hd = (1.0 - leg) * (1.0 - under) * uDustAmt * saturate(0.55 * smoothstep(0.35, 0.8, on3(q * 17.0 + 11.0)) * (0.4 + b2) + 0.35 * smoothstep(0.2, 0.9, normalize(vNormal).y) * b1); col = mix(col, uDust * 0.95, 0.5 * hd * smoothstep(0.1, 0.3, k.g)); }
          diffuseColor.rgb = col; oRough = dust; oThin = vec3(0.75, 0.16, 0.07) * vSk.y * (1.0 - kera) * (1.0 - leg * 0.9) * 0.4 * (1.0 - under);`)
        .replace('#include <roughnessmap_fragment>', /* glsl */`vec3 nr = texture2D(uSkinNR, vSuv).rgb; float roughnessFactor = mix(clamp(nr.b + 0.16 * (n2 - 0.5), 0.2, 0.95), 0.95, max(oRough * 0.85, under));`)
        .replace('#include <normal_fragment_maps>', /* glsl */`{ vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vSuv), st1 = dFdy(vSuv); vec3 c1 = cross(q1, normal), c0 = cross(normal, q0), T = c1 * st0.x + c0 * st1.x, Bt = c1 * st0.y + c0 * st1.y; float det = max(dot(T, T), dot(Bt, Bt)), sc = det == 0.0 ? 0.0 : inversesqrt(det);
          vec2 nm = (nr.rg - 0.50196) * 2.0 * (1.0 + 0.45 * (1.0 - vSk.z)) * (1.0 - under) * (1.0 - 0.45 * oRough); nm += vec2(n3 - on3(q * 170.0 + 9.1), n2 - 0.5) * 0.10 * (1.0 - under); normal = normalize(normal * sqrt(max(0.05, 1.0 - dot(nm, nm))) + (T * nm.x + Bt * nm.y) * sc); }`)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vSk.x * mix(vec3(1.0), vec3(1.0, 0.93, 0.9), 1.0 - vSk.x); reflectedLight.indirectSpecular *= vSk.x * vSk.x; reflectedLight.directDiffuse *= mix(0.45, 1.0, vSk.x); reflectedLight.directSpecular *= vSk.x;\n#include <aomap_fragment>');
    });

    // ---------------------------------------------------------------- feathers: an opaque core and a soft blended fringe
    const feather = (fringe) => base(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0, side: THREE.DoubleSide, transparent: fringe, depthWrite: !fringe }), fringe ? 'fringe' : 'feather', function (s) {
      put(s, this);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${FEATHER_DEFORM_PARS} varying vec4 vFx; varying vec2 vFuv; varying vec3 vStr, vRest; varying float vTip; varying vec2 vNz; uniform float uSeed;${NOISE}`)
        .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvStr = normalMatrix * mat3(skinMatrix) * aFlow.xyz;')
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>\nvFx = aFx; vFuv = uv; vRest = position; vTip = aFlow.w; vNz = vec2(on3((position + uSeed) * 7.0), on3((position + uSeed) * 31.0)); ${FEATHER_DEFORM}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vFx; varying vec2 vFuv; varying vec3 vStr, vRest; varying float vTip; varying vec2 vNz; uniform sampler2D uFeather; uniform vec2 uFeatherSize; uniform vec4 uMotion; uniform vec3 uBody, uPlume, uHair, uDust; uniform float uDustAmt, uSeed; vec3 oStr, oTrans; float oAO, oSpec;${NOISE}`)
        .replace('#include <lights_physical_pars_fragment>', wrapDirect(/* glsl */`
          vec3 L = directLight.direction, Vv = geometryViewDir, Hh = normalize(L + Vv); float nl = dot(geometryNormal, L), tl = dot(oStr, L), sinTL = sqrt(max(0.0, 1.0 - tl * tl));
          float dif = saturate((nl + 0.3) / 1.69) * mix(0.75, 1.0, sinTL);
          float th1 = dot(normalize(oStr + geometryNormal * 0.12), Hh), th2 = dot(normalize(oStr - geometryNormal * 0.16), Hh); float s1 = pow(sqrt(max(0.0, 1.0 - th1 * th1)), 70.0), s2 = pow(sqrt(max(0.0, 1.0 - th2 * th2)), 16.0);
          float vis = saturate(nl * 1.6 + 0.35); vec3 spec = (vec3(0.042, 0.039, 0.036) * s1 + material.diffuseColor * 0.5 * s2 + vec3(0.0052, 0.0046, 0.0040) * s2) * vis * oSpec;
          float bk = saturate(dot(Vv, -L)); float tr = (0.30 * saturate(0.35 - nl) + 1.9 * pow(bk, 5.0) + 0.45 * bk * bk);
          reflectedLight.directDiffuse += directLight.color * oAO * (material.diffuseColor * RECIPROCAL_PI * dif + spec + oTrans * tr * RECIPROCAL_PI);`))
        .replace('#include <map_fragment>', /* glsl */`${FEATHER_ALPHA}
          float strk2 = on3(vec3(vFuv.x * 330.0, vFuv.y * 22.0, vFx.y * 70.0)); if (!hair) fA *= mix(1.0, mix(0.62, 1.22, strk2), smoothstep(0.2, 1.6, fLod)); else if (vFx.x > 0.5) fA *= mix(1.0, 0.42, smoothstep(0.25, 0.75, abs(dot(normalize(vNormal), normalize(vViewPosition))))); // gaps between the barbs that survive in the distance
          ${fringe ? 'if (fA >= 0.5 || fA < 0.05) discard; diffuseColor.a = smoothstep(0.04, 0.55, fA) * 0.92;' : `float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uMotion.x * 60.0), 64.0), vec2(0.06711056, 0.00583715)))); if (fA < (hair ? mix(0.12, 0.88, ign) : 0.5)) discard;`}
          float cls = floor(vFx.x * 3.0 + 0.5), rn = vFx.y, tone = fTex.g, n1 = vNz.x, n2 = vNz.y;
          float lum = dot(uBody, vec3(0.33)), pale = smoothstep(0.03, 0.2, lum); vec3 bodyC = uBody * mix(mix(0.72, 0.84, pale), mix(1.35, 1.1, pale), rn); bodyC = mix(bodyC, mix(vec3(0.034, 0.022, 0.0145), bodyC * 1.15, smoothstep(0.02, 0.2, lum)), 0.5 * smoothstep(0.35, 0.95, vFx.w) * smoothstep(0.1, 0.8, vTip + 0.35 * n2)); // sun-bleached brown tips
          vec3 plumeC = uPlume * mix(0.50, 0.68, rn); plumeC = mix(plumeC, plumeC * vec3(0.72, 0.52, 0.36), 0.55 * smoothstep(0.55, 0.95, vFx.w) + 0.2 * n1); // earth stains
          vec3 col = cls < 0.5 ? bodyC : cls < 1.5 ? mix(vec3(0.010, 0.008, 0.007), vec3(0.075, 0.056, 0.042), vFx.w) : cls < 2.5 ? mix(uBody * 1.3, uHair * mix(0.62, 0.95, rn), smoothstep(1.50, 1.64, vRest.y)) : plumeC;
          float strk = on3(vec3(vFuv.x * 130.0, vFuv.y * 11.0, rn * 40.0)); // clumps of barbs keep their detail at a distance
          bool down = cls > 1.5 && cls < 2.5; col *= down ? 0.95 : mix(0.36, 1.26, tone) * mix(0.52, 1.36, strk * 0.6 + strk2 * 0.4);
          float dust = uDustAmt * (cls > 0.5 && cls < 1.5 ? 0.0 : 1.0) * (lum < 0.03 ? 0.5 : 1.0) * saturate(0.08 + 0.75 * smoothstep(1.25, 0.85, vRest.y) * n2 + 0.42 * smoothstep(0.45, 0.8, n1) * n2 + 0.10 * smoothstep(0.5, 1.0, normalize(vNormal).y)); col = mix(col, uDust * (0.5 + 0.7 * tone), dust * 0.42);
          diffuseColor.rgb = col; oAO = mix(vFx.z, 1.0, cls < 0.5 ? 0.42 * pale : 0.15) * mix(0.62, 1.0, tone); if (down) oAO = 1.0; oSpec = (cls > 2.5 ? 0.6 : cls > 0.5 && cls < 1.5 ? 0.22 : 1.0) * mix(0.12, 1.75, tone * tone * smoothstep(0.2, 0.75, strk2)); oTrans = mix(sqrt(max(col, vec3(0.0))) * col * 0.5 + col * 0.6, vec3(0.032, 0.016, 0.007), cls < 0.5 ? 0.3 : 0.0) * (cls > 1.5 && cls < 2.5 ? 0.45 : 1.0) * mix(1.25, 0.6, tone);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 0.78;')
        .replace('#include <normal_fragment_begin>', /* glsl */`float faceDirection = 1.0; vec3 normal = normalize(vNormal); { vec3 vd = normalize(vViewPosition); float f = dot(normal, vd); normal = normalize(normal - vd * min(0.0, f - 0.05)); }
          vec3 st = normalize(vStr); { float an = (fTex.b - 0.5) * 3.14159 * 0.8; vec3 sd = normalize(cross(normal, st)); oStr = normalize(st * cos(an) + sd * sin(an)); normal = normalize(normal + sd * sin(an) * 0.35 + (tone - 0.6) * 0.3 * st); } vec3 nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= oAO * oAO; reflectedLight.indirectDiffuse += oTrans * 0.12 * oAO * reflectedLight.indirectDiffuse; reflectedLight.indirectSpecular *= 0.4 * oAO * oAO;\n#include <aomap_fragment>');
    });

    // ---------------------------------------------------------------- eyes
    const eye = base(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, specularIntensity: 0.05 }), 'eye', function (s) {
      put(s, this); s.vertexShader = s.vertexShader.replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvAxis = normalMatrix * mat3(skinMatrix) * aAxis;').replace('#include <common>', '#include <common>\nvarying vec2 vE; varying float vUpper;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = uv; vUpper = aUpper;').replace('varying vec2 vE;', 'attribute float aUpper; attribute vec3 aAxis; varying vec3 vAxis; varying vec2 vE;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vE; varying float vUpper; varying vec3 vAxis;${NOISE}`).replace('#include <lights_physical_pars_fragment>', wrapDirect(/* glsl */`
          RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
          // the cornea is more curved than the ball it sits on, so the sun shows as one small sharp point
          vec3 cax = normalize(vAxis), cn = normalize(cax + (geometryNormal - cax) * 1.75), hv = normalize(directLight.direction + geometryViewDir); float ang = acos(clamp(dot(cn, hv), -1.0, 1.0)), px = max(length(fwidth(cn)), 1e-4);
          reflectedLight.directSpecular += directLight.color * (smoothstep(0.050 + px * 0.6, 0.040 - px * 0.2, ang) * 0.9 + 0.012 * exp(-ang * ang * 60.0));`)).replace('#include <map_fragment>', /* glsl */`
        float r = vE.x, a = vE.y; float fib = on3(vec3(cos(a) * 14.0, sin(a) * 14.0, r * 5.0)) * 0.6 + on3(vec3(cos(a) * 42.0, sin(a) * 42.0, r * 9.0)) * 0.4;
        vec3 iris = mix(vec3(0.011, 0.0052, 0.003), vec3(0.026, 0.0115, 0.0055), fib * smoothstep(0.42, 0.62, r)); iris *= mix(1.0, 0.2, smoothstep(0.62, 0.80, r));
        vec3 col = mix(vec3(0.0012), iris, smoothstep(0.42, 0.48, r + 0.015 * fib)); col = mix(col, vec3(0.010, 0.007, 0.006), smoothstep(0.80, 0.90, r)); diffuseColor.rgb = col;`)
        .replace('#include <aomap_fragment>', 'float eo = mix(1.0, 0.32, smoothstep(0.15, 0.95, vUpper)); reflectedLight.indirectDiffuse *= eo; reflectedLight.directDiffuse *= eo; float ry = dot(reflect(-normalize(vViewPosition), normalize(vNormal)), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); clearcoatSpecularIndirect *= mix(1.2, 0.2, smoothstep(0.35, 0.95, vUpper)) * mix(0.2, 1.0, smoothstep(-0.08, 0.10, ry)) * mix(1.0, 0.35, smoothstep(0.6, 0.95, r)); // sky above, dark ground below, the lid in between reflectedLight.indirectSpecular *= 0.2;\n#include <aomap_fragment>');
    });

    // ---------------------------------------------------------------- race cloth
    const cloth = base(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0, side: THREE.DoubleSide, map: wild ? null : clothTexture(breed.cloth, number) }), 'cloth', function (s) {
      put(s, this);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCloth; uniform vec3 uLag; uniform vec4 uMotion; varying vec2 vCl;').replace('#include <skinning_vertex>', /* glsl */`#include <skinning_vertex>
        { vCl = uv; float cw = aCloth.x * aCloth.x, ph = uMotion.x * 11.0 - aCloth.y * 7.0 + uMotion.z + (uv.x > 0.5 ? 2.0 : 0.0); transformed += (uLag * 0.05 + mat3(skinMatrix) * vec3((uv.x > 0.5 ? 1.0 : -1.0) * (0.4 + 0.6 * sin(ph)) * uMotion.y * 0.16, 0.0, 0.0)) * cw; }`).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vCl; uniform vec3 uDust; uniform float uDustAmt, uSeed;${NOISE}`).replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        vec2 wv = vCl * vec2(520.0, 260.0); float wa = saturate(1.0 - fLodW(wv) * 0.8), we = sin(wv.x * 6.2832) * sin(wv.y * 6.2832); float n1 = on3(vec3(vCl * vec2(9.0, 5.0), uSeed)), n2 = on3(vec3(vCl * vec2(60.0, 32.0), uSeed));
        diffuseColor.rgb *= (1.0 + 0.16 * we * wa) * (0.82 + 0.26 * n1); float ed = min(min(vCl.x, 1.0 - vCl.x) * 2.0, min(vCl.y, 1.0 - vCl.y)); diffuseColor.rgb = mix(diffuseColor.rgb, uDust * 0.8, uDustAmt * saturate(0.12 + 0.5 * n1 * n2 + 0.55 * smoothstep(0.35, 0.0, ed) * n2)); if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`).replace(NOISE, `${NOISE} float fLodW(vec2 p) { return max(length(dFdx(p)), length(dFdy(p))); }`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(on3(vec3(vCl * vec2(17.0, 9.0), 1.0)) - 0.5, on3(vec3(vCl * vec2(17.0, 9.0), 5.0)) - 0.5, 0.0, 0.0)).xyz * 0.35);');
    });
    // ---------------------------------------------------------------- shadow pass for the cutout cards
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); depth.name = 'ostrich-feather-depth'; depth.userData.u = u;
    depth.onBeforeCompile = function (s) { put(s, this); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${FEATHER_DEFORM_PARS} varying vec2 vFuv;`).replace('#include <skinning_vertex>', `#include <skinning_vertex>\nvFuv = uv; ${FEATHER_DEFORM}`); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFuv; uniform sampler2D uFeather; uniform vec2 uFeatherSize;').replace('#include <map_fragment>', `${FEATHER_ALPHA} if (fA < 0.45) discard;`); };
    depth.customProgramCacheKey = () => 'ostrich-feather-depth';
    return { u, skin, feather: feather(false), fringe: feather(true), eye, cloth, depth, dispose() { for (const m of [this.skin, this.feather, this.fringe, this.eye, this.cloth, this.depth]) m.dispose(); this.cloth.map?.dispose(); } };
  }
  return { bird, shared };
}

function vary(breed, seed, { young }) { // no two wild birds have quite the same tone
  const r = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }, o = {}; for (const k in breed.colors) o[k] = new THREE.Color(breed.colors[k]);
  const hen = breed.sex === 'hen'; if (hen) o.body.offsetHSL(r(1) * 0.012, r(2) * 0.05, r(3) * 0.075); else o.body.lerp(new THREE.Color('#3a2d22'), Math.max(0, r(1)) * 0.35); o.plume.offsetHSL(0, 0, -0.05 - 0.09 * Math.abs(r(4))); o.plume.lerp(new THREE.Color('#a98e6c'), 0.12 + 0.18 * Math.abs(r(5))); o.skin.offsetHSL(r(6) * 0.01, r(7) * 0.05, r(8) * 0.05); o.leg.offsetHSL(0, r(9) * 0.05, r(10) * 0.06); if (!hen) { o.skin.lerp(new THREE.Color('#a5604c'), 0.32).multiplyScalar(0.84); o.leg.lerp(new THREE.Color('#a5604c'), 0.3).multiplyScalar(0.84); } // cocks: redder and darker, so that they stand out from the sand
  if (young) { const b = new THREE.Color('#77644e'); o.body.lerp(b, 0.85); o.plume.lerp(b, 0.75); o.skin.lerp(new THREE.Color('#a59a86'), 0.6); o.leg.lerp(new THREE.Color('#9c8a78'), 0.6); o.flush.lerp(o.skin, 0.8); } return o;
}
function clothTexture(color, number) { // canvas x = across the back (right flank to left flank), y = rear to front
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), col = new THREE.Color(color), lum = col.getHSL({}).l, ink = lum > 0.6 ? '#1d1a17' : '#f3ede0';
  g.fillStyle = color; g.fillRect(0, 0, W, H); g.strokeStyle = ink; g.globalAlpha = 0.92; g.lineWidth = 13; g.strokeRect(20, 20, W - 40, H - 40); g.globalAlpha = 1;
  const put = (x, y, rot, size, plate) => { g.save(); g.translate(x, y); g.rotate(rot); if (plate) { g.fillStyle = ink; g.beginPath(); g.ellipse(0, 0, size * 0.6, size * 0.56, 0, 0, 7); g.fill(); } g.fillStyle = plate ? color : ink; g.font = `900 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(number), 0, size * 0.045); g.restore(); };
  put(W * 0.83, H / 2, -Math.PI / 2, 290, true); put(W * 0.17, H / 2, Math.PI / 2, 290, true); put(W / 2, H * 0.47, Math.PI, 270, true);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t;
}
