// Table Mountain, Devil's Peak, Lion's Head and Signal Hill. Baked by tools/optimize-capetown-land-far.mjs from the real height file: colour, sun (with shadows) and sky share.
// Only a picture: the race simulation knows nothing about it. Far slopes carry a panorama seen from the middle of the course, Signal Hill a plan from above.
import * as THREE from 'three'; import { FAR, PANO, NEAR } from './terrainFarMap.js';
const DIR = '/tex/capetown/ground/', f3 = (v) => v.toFixed(5);
// Streets, yards, gardens and house shadows of the town around the course, baked by the city: R 255 tar, 150 paving, 60 dry earth, 0 = nothing; G sun; B garden green
let town = null; export const townMap = () => (town ||= new THREE.TextureLoader().loadAsync('/tex/capetown/city_town.webp').then((t) => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; }));
export const TOWN_GLSL = /* glsl */`uniform sampler2D tTown; vec4 townAt(vec2 p) { vec2 u = (p + vec2(2600.0, 300.0)) / vec2(4800.0, 4000.0), b = min(u, 1.0 - u); vec3 t = texture2D(tTown, u).rgb; return vec4(t, step(0.0, min(b.x, b.y)) * smoothstep(0.08, 0.18, t.r)); } /* a = how much town */`;
export async function createFar(ctx, noise) {
  const tex = (u, kind) => new THREE.TextureLoader().loadAsync(`${DIR}${u}.webp`).then((t) => { t.flipY = false; t.colorSpace = kind === 'colour' ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (kind === 'grey') t.format = THREE.RedFormat; t.anisotropy = 4; t.needsUpdate = true; return t; });
  const bytes = async (u) => { const r = await fetch(DIR + u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.arrayBuffer(); };
  const [pc, pl, ps, nc, nl, ns, fc, fl, tw, bin, trees, sky] = await Promise.all([tex('far_pc', 'colour'), tex('far_pl', 'grey'), tex('far_ps', 'grey'), tex('far_nc', 'colour'), tex('far_nl', 'grey'), tex('far_ns', 'grey'), tex('far_c', 'colour'), tex('far_l'), townMap(), bytes('far.bin'), bytes('far_t.bin'), fetch('/hdri/capetown/sky.json').then((r) => r.json())]);
  const S = new THREE.Vector3(...sky.sunDir), N0 = S.clone().multiplyScalar(0.6).add(new THREE.Vector3(0, 0.55, 0)).normalize(); // the sun is baked: one normal for all, and the baked light instead of its cosine
  if (ctx.uniforms.uSunDir && ctx.uniforms.uSunDir.value.dot(S) < 0.9995) console.warn('mountain: the sun has moved. Run tools/optimize-capetown-land-far.mjs again');
  // --- material
  const U = { tPC: { value: pc }, tPL: { value: pl }, tPS: { value: ps }, tNC: { value: nc }, tNL: { value: nl }, tNS: { value: ns }, tFC: { value: fc }, tFL: { value: fl }, tFD: { value: noise }, tTown: { value: tw }, uFarAir: { value: new THREE.Vector3(1.4e-5, 1.9e-5, 2.7e-5) } };
  const LIGHT = `#include <lights_fragment_end>\nreflectedLight.directDiffuse *= farSun / ${f3(N0.dot(S))}; reflectedLight.indirectDiffuse *= farSky;`, NORMAL = `vec3 normal = normalize((viewMatrix * vec4(${f3(N0.x)}, ${f3(N0.y)}, ${f3(N0.z)}, 0.0)).xyz); vec3 nonPerturbedNormal = normal;`;
  const AIR = `{ vec3 fd = vFar - cameraPosition; float fl = length(fd); vec3 fT = exp(-uFarAir * fl); /* a little clean blue air. The pipeline adds the low, warm haze */
      outgoingLight = outgoingLight * fT + karooSky(normalize(vec3(fd.x, abs(fd.y) + 0.12 * fl, fd.z))) * (1.0 - fT); }\n#include <opaque_fragment>`;
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, color: 0xffffff }); mat.name = 'mountain';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPano; varying vec3 vFar; varying float vPano;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFar = position; vPano = aPano;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFar; varying float vPano; uniform sampler2D tPC, tPL, tPS, tNC, tNL, tNS, tFC, tFL, tFD; uniform vec3 uFarAir; float farSun, farSky; ${TOWN_GLSL}`)
      .replace('#include <map_fragment>', `
        vec3 pd = vFar - vec3(${f3(PANO.x)}, ${f3(PANO.y)}, ${f3(PANO.z)}); float pr = length(pd.xz); vec2 puv = vec2((atan(pd.x, pd.z) - (${f3(PANO.a0)})) / ${f3(PANO.a1 - PANO.a0)}, 1.0 - (pd.y / pr - ${f3(PANO.e0)}) / ${f3(PANO.e1 - PANO.e0)});
        vec2 nuv = (vFar.xz - vec2(${f3(NEAR.x0)}, ${f3(NEAR.z0)})) / ${f3(NEAR.size)}, fuv = (vFar.xz - vec2(${f3(FAR.x0)}, ${f3(FAR.z0)})) / ${f3(FAR.size)}, nb = min(nuv, 1.0 - nuv);
        float kn = smoothstep(0.0, 0.03, min(nb.x, nb.y)); vec4 d0 = texture2D(tFD, vFar.xz / 19.0), d1 = texture2D(tFD, vFar.xz / 71.0); float fine = 1.0 - smoothstep(0.5, 2.0, length(fwidth(vFar.xz)) * 0.5);
        vec3 fcol = mix(texture2D(tFC, fuv).rgb, texture2D(tNC, nuv).rgb, kn), fli = texture2D(tFL, fuv).rgb; float su = mix(fli.r, texture2D(tNL, nuv).r, kn), sk = mix(fli.g, texture2D(tNS, nuv).r, kn);
        fcol *= 1.0 + ((d0.r - 0.5) * 0.9 + (d1.g - 0.5) * 0.5) * fine; su *= 1.0 + (d0.g - 0.5) * 0.5 * fine; float pw = smoothstep(0.35, 0.65, vPano);
        diffuseColor.rgb = mix(fcol, texture2D(tPC, puv).rgb, pw); farSun = mix(su, texture2D(tPL, puv).r, pw); farSun *= farSun; farSky = mix(sk, texture2D(tPS, puv).r, pw);
        vec4 tw = townAt(vFar.xz); { float hill = step(vFar.x, -100.0) * step(vFar.z, 1900.0); tw.a *= 1.0 - smoothstep(mix(94.0, 55.0, hill), mix(102.0, 60.0, hill), vFar.y); } if (tw.a > 0.0) { vec3 tc = mix(vec3(0.185, 0.160, 0.115), vec3(0.200, 0.190, 0.172), smoothstep(0.30, 0.50, tw.r)); tc = mix(tc, vec3(0.105, 0.104, 0.104), smoothstep(0.68, 0.88, tw.r)); tc = mix(tc, vec3(0.085, 0.105, 0.036), tw.b); tc *= 0.85 + 0.3 * d1.r + (d0.g - 0.5) * 0.3 * fine;
          diffuseColor.rgb = mix(diffuseColor.rgb, tc, tw.a); farSun = mix(farSun, min(1.0, max(farSun, 0.25)) * tw.g, tw.a); farSky = mix(farSky, 0.8 * (0.6 + 0.4 * tw.g), tw.a); }`)
      .replace('#include <normal_fragment_begin>', NORMAL).replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 0.0; material.specularColor = vec3(0.0);')
      .replace('#include <lights_fragment_end>', LIGHT).replace('#include <opaque_fragment>', AIR);
  };
  mat.customProgramCacheKey = () => 'capetown-far-12'; ctx.patchMaterial(mat);
  // --- mesh
  const n = new Uint32Array(bin, 0, 1)[0], sizes = new Uint32Array(bin, 4, n * 2); let nv = 0, ni = 0; for (let i = 0; i < n; i++) { nv += sizes[i * 2]; ni += sizes[i * 2 + 1]; }
  const o = 4 + n * 8, P = new Uint16Array(bin, o, nv * 3), I = new Uint16Array(bin, o + nv * 6, ni), PW = new Uint8Array(bin, o + nv * 6 + ni * 2, nv), group = new THREE.Group(); group.name = 'mountain'; let v0 = 0, i0 = 0;
  for (let k = 0; k < n; k++) {
    const V = sizes[k * 2], Q = sizes[k * 2 + 1], pos = new Float32Array(V * 3), nrm = new Int8Array(V * 4); for (let i = 0; i < V; i++) { pos[i * 3] = FAR.x0 + P[(v0 + i) * 3] / 65535 * FAR.size; pos[i * 3 + 1] = P[(v0 + i) * 3 + 1] * 0.02 - 10; pos[i * 3 + 2] = FAR.z0 + P[(v0 + i) * 3 + 2] / 65535 * FAR.size; nrm[i * 4 + 1] = 127; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true)); geo.setAttribute('aPano', new THREE.BufferAttribute(PW.slice(v0, v0 + V), 1, true)); geo.setIndex(new THREE.BufferAttribute(I.slice(i0, i0 + Q), 1)); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat); m.name = 'mountain'; m.castShadow = false; m.receiveShadow = false; m.matrixAutoUpdate = false; m.renderOrder = 6; group.add(m); v0 += V; i0 += Q;
  }
  const count = plant(ctx, group, new Int16Array(trees), { U, LIGHT, AIR });
  return { group, material: mat, tris: ni / 3 + count * 2, update() {} };
}
// Trees on Signal Hill, 300 m to 2 km away: upright cards that turn to the camera, two drawings (stone pine, round gum tree)
function plant(ctx, group, D, { U, LIGHT, AIR }) {
  const W = 128, cv = new OffscreenCanvas(W * 2, W), g = cv.getContext('2d'); let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 2; k++) {
    g.save(); g.translate(k * W, 0); g.strokeStyle = '#4a3f34'; g.lineCap = 'round'; const limb = (a, b, c, d, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + c) / 2 + 3, (b + d) / 2 + 4, c, d); g.stroke(); };
    if (k === 0) { limb(64, 127, 62, 66, 6); for (let i = 0; i < 7; i++) limb(63, 78 - i * 2, 22 + i * 14, 48, 3); } else { limb(64, 127, 64, 80, 7); limb(64, 90, 38, 62, 4); limb(64, 90, 90, 60, 4); }
    const blobs = []; for (let i = 0; i < 420; i++) { const a = rnd() * 6.283, q = Math.sqrt(rnd()), x = 64 + Math.cos(a) * q * (k ? 50 : 60), y = (k ? 52 : 38) + Math.sin(a) * q * (k ? 44 : 23) * (Math.sin(a) > 0 && !k ? 0.55 : 1); blobs.push([x, y, 3 + rnd() * 5]); } blobs.sort((a, b) => b[1] - a[1]);
    for (const [x, y, q] of blobs) { const l = 0.55 + 0.6 * rnd() + (k ? 0.1 : 0); g.fillStyle = `rgb(${(k ? 74 : 60) * l | 0},${(k ? 84 : 76) * l | 0},${(k ? 48 : 42) * l | 0})`; g.beginPath(); g.ellipse(x, y, q * 1.25, q * 0.8, rnd() * 0.8 - 0.4, 0, 7); g.fill(); } g.restore();
  }
  { const d = g.getImageData(0, 0, W * 2, W), a = d.data; for (let i = 0; i < a.length; i += 4) if (a[i + 3] < 8) { a[i] = 48; a[i + 1] = 58; a[i + 2] = 34; a[i + 3] = 1; } g.putImageData(d, 0, 0); } // no dark rim in the small mip levels
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 2; const n = D.length / 4, geo = new THREE.InstancedBufferGeometry(), A = new Float32Array(n * 4), K = new Float32Array(n); for (let i = 0; i < n; i++) { const k = D[i * 4 + 3] >= 5000 ? 1 : 0; A.set([D[i * 4] / 4, D[i * 4 + 2] / 20, D[i * 4 + 1] / 4, (D[i * 4 + 3] - k * 5000) / 100], i * 4); K[i] = k + ((i * 0.618) % 1) * 0.99; }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('aTree', new THREE.InstancedBufferAttribute(A, 4)); geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(K, 1)); geo.instanceCount = n; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-1000, 100, 1000), 2200);
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, map, alphaTest: 0.38, side: THREE.DoubleSide }); mat.name = 'far trees';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uFarAir: U.uFarAir, tNL: U.tNL });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTree; attribute float aKind; varying vec3 vFar, vTn; varying vec2 vTs; uniform sampler2D tNL;')
      .replace('#include <uv_vertex>', 'float tk = floor(aKind), tv = fract(aKind); vMapUv = vec2((tk + (tv > 0.5 ? uv.x : 1.0 - uv.x)) * 0.5, uv.y);')
      .replace('#include <begin_vertex>', `vec2 tc = normalize(cameraPosition.xz - aTree.xz), tr = vec2(-tc.y, tc.x); float th = aTree.w * (0.85 + 0.3 * fract(tv * 7.3)); vec3 transformed = aTree.xyz + vec3(tr.x, 0.0, tr.y) * position.x * th * (tk < 0.5 ? 1.25 : 1.0) + vec3(0.0, position.y * th * 1.05 - 0.5, 0.0);
        vFar = transformed; vTn = vec3(tr.x, 0.0, tr.y) * position.x * 1.7 + vec3(0.0, uv.y * 1.6 - 0.75, 0.0) + vec3(tc.x, 0.0, tc.y) * 0.45; float ts = textureLod(tNL, (aTree.xz - vec2(${f3(NEAR.x0)}, ${f3(NEAR.z0)})) / ${f3(NEAR.size)}, 2.0).r; vTs = vec2(smoothstep(0.10, 0.36, ts), 0.8 + 0.4 * fract(tv * 13.1));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFar, vTn; varying vec2 vTs; uniform vec3 uFarAir; float farSun, farSky;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTs.y;')
      .replace('#include <normal_fragment_begin>', 'vec3 tn = normalize(vTn); vec3 normal = normalize((viewMatrix * vec4(tn, 0.0)).xyz); vec3 nonPerturbedNormal = normal; farSun = vTs.x * (0.35 + 0.65 * smoothstep(-0.4, 0.5, tn.y + 0.3)); farSky = 0.45 + 0.4 * tn.y;').replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 0.0; material.specularColor = vec3(0.0);')
      .replace('#include <lights_fragment_end>', LIGHT.replace(/ \/ [\d.]+;/, ';')).replace('#include <opaque_fragment>', AIR);
  };
  mat.customProgramCacheKey = () => 'capetown-far-trees-2'; ctx.patchMaterial(mat);
  const m = new THREE.Mesh(geo, mat); m.name = 'mountain trees'; m.castShadow = false; m.receiveShadow = false; m.matrixAutoUpdate = false; m.renderOrder = 5.9; group.add(m); return n;
}
