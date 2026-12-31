// Sun, sky, ambient light and shadows. Loaded first.
// - Sky: gradient measured from the Karoo HDRI "aarfontein_dirt_road" (see bake/bake-sky.mjs), already turned so that the sun stands where the race needs it.
//   The sun disc is NOT in that map. It is an analytic light with the irradiance measured from the disc pixels, so nothing is counted twice.
// - Ambient: PMREM of that sky plus sunlit red ground below the horizon, so undersides get warm bounce and shadows get blue sky.
// - Shadows: 4 cascades in one atlas, drawn through three's own shadow renderer (instancing, skinning, alpha test, customDepthMaterial all work).
//   Penumbra follows the distance to the blocker. Koppies beyond the cascades use a baked shadow-height map.
//   Casters only need castShadow = true. Alpha cards: give the material map/alphaMap + alphaTest, or your own customDepthMaterial.
// - ctx.patchMaterial(mat): call after setting your own onBeforeCompile / customProgramCacheKey. Uses 4 texture units (+2 of three's own: envMap, dfgLUT), so keep 10 or fewer.
//   In your own fragment code after <lights_fragment_begin> you may use: float karooSun (sun visibility at this pixel), vec3 karooWp (world position), vec3 karooNg (world normal).
//   Opaque materials: gl_FragColor.a is overwritten with the ambient share of the light. The pipeline uses it so that AO darkens ambient light only.
import * as THREE from 'three';
import { WORLD_SIZE } from '/shared/config.js';
import { hazeUniforms, HAZE_GLSL, SHADOW_FRAG_GLSL, CASCADES } from '/src/render/haze.js';

const PRESET = {
  low: { map: 1024, splits: [16, 50, 130, 330], taps: 5, block: 4, cirrus: 0 },
  medium: { map: 1536, splits: [15, 46, 130, 380], taps: 7, block: 6 },
  high: { map: 2048, splits: [13, 42, 130, 420], taps: 9, block: 7 },
  ultra: { map: 3072, splits: [13, 42, 140, 480], taps: 14, block: 10 },
};
export const LIGHT = { sunGain: 1.0, skyGain: 1.05, soil: [0.36, 0.215, 0.135] };

export async function createLighting(ctx) {
  const { renderer, scene, uniforms } = ctx, P = PRESET[ctx.quality] || PRESET.high, U = hazeUniforms;
  const [meta, bin] = await Promise.all([fetch('/hdri/sky.json').then((r) => r.json()), fetch('/hdri/sky.bin').then((r) => r.arrayBuffer())]);
  // ------------------------------------------------------------------ sun and sky
  const px = new Uint16Array(bin), fromHalf = THREE.DataUtils.fromHalfFloat, toHalf = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) px[i + c] = toHalf(fromHalf(px[i + c]) * LIGHT.skyGain);
  const sky = new THREE.DataTexture(px, meta.w, meta.h, THREE.RGBAFormat, THREE.HalfFloatType);
  sky.wrapS = THREE.RepeatWrapping; sky.wrapT = THREE.ClampToEdgeWrapping; sky.minFilter = sky.magFilter = THREE.LinearFilter; sky.needsUpdate = true;
  const clouds = await new THREE.TextureLoader().loadAsync('/hdri/clouds.webp'); clouds.wrapS = THREE.RepeatWrapping; clouds.anisotropy = 4;
  U.uSkyLut.value = sky; U.uSunDir.value.fromArray(meta.sunDir).normalize(); U.uSunColor.value.setRGB(...meta.sunColor.map((v) => v * LIGHT.sunGain), THREE.LinearSRGBColorSpace);
  Object.assign(uniforms, U); // everybody shares the same uniform objects from here on (uSunDir, uSunColor, haze, shadows)
  const sunDir = U.uSunDir.value, sunCol = U.uSunColor.value;
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.color.copy(sunCol).multiplyScalar(1 / 10); sun.intensity = 10; sun.position.copy(sunDir).multiplyScalar(1000); sun.castShadow = false; sun.name = 'sun'; scene.add(sun, sun.target);

  const at = (x, y) => { const i = (Math.min(meta.h - 1, y) * meta.w + ((x % meta.w) + meta.w) % meta.w) * 4; return [0, 1, 2].map((c) => fromHalf(px[i + c])); };
  const eSky = [0, 0, 0]; // sky irradiance on level ground
  for (let y = 0; y < meta.h; y++) { const e0 = (y / meta.h) ** 2 * Math.PI / 2, e1 = ((y + 1) / meta.h) ** 2 * Math.PI / 2, dw = (Math.sin(e1) ** 2 - Math.sin(e0) ** 2) / 2 * (2 * Math.PI / meta.w); for (let x = 0; x < meta.w; x++) { const v = at(x, y); for (let c = 0; c < 3; c++) eSky[c] += v[c] * dw; } }
  const sunA = sunCol.toArray(), ground = [0, 1, 2].map((c) => LIGHT.soil[c] / Math.PI * (sunA[c] * sunDir.y + eSky[c]));
  U.uAmbSky.value.setRGB(...eSky.map((v) => v / Math.PI * 0.9), THREE.LinearSRGBColorSpace); U.uAmbGround.value.setRGB(...ground, THREE.LinearSRGBColorSpace); U.uAmbSun.value.setRGB(...eSky.map((v, c) => v / Math.PI * [0.42, 0.36, 0.28][c]), THREE.LinearSRGBColorSpace);

  const skyFrag = (env) => /* glsl */`${HAZE_GLSL}
    varying vec3 vDir; uniform sampler2D uClouds; uniform vec3 uGround; uniform float uCloud;
    void main() { vec3 d = normalize(vDir); vec3 c = karooSky(d);
    ${env ? `float g = smoothstep(0.012, -0.03, d.y); c = mix(c, uGround * mix(1.25, 1.0, clamp(-d.y * 3.0, 0.0, 1.0)), g);`
    : `float el = asin(clamp(d.y, -1.0, 1.0)) * 57.29578, u = atan(d.x, d.z) * 0.15915494 + 0.5;
       float ci = max(0.0, textureGrad(uClouds, vec2(0.18 - u, el / 60.0), dFdx(d.xz) * 0.2, dFdy(d.xz) * 0.2).r - 0.502) * step(0.0, el) * step(el, 59.0);
       float toSun = dot(d, uSunDir); c += c * ci * 1.4 * uCloud + uSunColor * ci * 0.10 * uCloud * (0.35 + karooPhase(toSun, 0.72) * 2.0);
       float a = acos(clamp(toSun, -1.0, 1.0)) * 57.29578; float disc = 1.0 - smoothstep(0.255, 0.285, a);
       c += uSunColor * disc * 90.0 * mix(0.55, 1.0, sqrt(max(0.0, 1.0 - a * a / 0.08)));`}
      gl_FragColor = vec4(c, 0.0); }`;
  const skyMat = (env) => new THREE.ShaderMaterial({ uniforms: { ...U, uClouds: { value: clouds }, uGround: { value: new THREE.Vector3(...ground) }, uCloud: { value: 1 } }, side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: env ? 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
      : 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0); gl_Position = p.xyww; }', fragmentShader: skyFrag(env) });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), skyMat(false)); dome.frustumCulled = false; dome.renderOrder = 1e4; dome.name = 'sky'; dome.matrixAutoUpdate = false; scene.add(dome); scene.background = null;
  const envScene = new THREE.Scene(), envMesh = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 48), skyMat(true)); envScene.add(envMesh);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(envScene, 0, 0.1, 50); pm.dispose(); envMesh.geometry.dispose();
  scene.environment = env.texture; scene.environmentIntensity = 1;

  // ------------------------------------------------------------------ baked koppie shadow
  bakeTerrainShadow(ctx, U, sunDir);

  // ------------------------------------------------------------------ cascades
  const size = P.map, atlas = new THREE.WebGLRenderTarget(size * 2, size * 2, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  atlas.depthTexture = new THREE.DepthTexture(size * 2, size * 2, THREE.UnsignedIntType); atlas.depthTexture.format = THREE.DepthFormat; atlas.depthTexture.compareFunction = THREE.LessEqualCompare; atlas.depthTexture.minFilter = atlas.depthTexture.magFilter = THREE.LinearFilter;
  atlas.scissorTest = true; renderer.initRenderTarget(atlas); U.uShadowAtlas.value = atlas.depthTexture; U.uShadowTexel.value = 1 / (size * 2);
  const bs = 1024, blockers = new THREE.WebGLRenderTarget(bs, bs, { format: THREE.RedFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }); blockers.scissorTest = true; U.uShadowBlockers.value = blockers.texture;
  const blockMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { d: { value: atlas.depthTexture }, k: { value: (size * 2) / bs } }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform highp sampler2D d; uniform float k; out vec4 o; void main() { ivec2 p = ivec2(floor(gl_FragCoord.xy) * k), h = ivec2(int(k * 0.5)); o = vec4(min(min(texelFetch(d, p, 0).r, texelFetch(d, p + h, 0).r), min(texelFetch(d, p + ivec2(h.x, 0), 0).r, texelFetch(d, p + ivec2(0, h.y), 0).r)), 0.0, 0.0, 1.0); }' });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const blockMesh = new THREE.Mesh(tri, blockMat), blockScene = new THREE.Scene(), blockCam = new THREE.Camera(); blockMesh.frustumCulled = false; blockScene.add(blockMesh);

  const basis = new THREE.Object3D(); const lv = new THREE.Camera(); lv.position.copy(sunDir); lv.lookAt(0, 0, 0); lv.position.set(0, 0, 0); lv.updateMatrixWorld(true); U.uLightView.value.copy(lv.matrixWorld).invert(); basis.quaternion.copy(lv.quaternion);
  const c3 = new THREE.Vector3(), tmpM = new THREE.Matrix4(), EXTRUDE = [70, 150, 300, 520], casc = [];
  for (let i = 0; i < CASCADES; i++) {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 100); cam.quaternion.copy(lv.quaternion); const frustum = new THREE.Frustum(), cell = [i & 1, i >> 1], vp = new THREE.Vector4(cell[0], cell[1], 1, 1), ext = new THREE.Vector2(2, 2);
    const shadow = { camera: cam, map: atlas, mapSize: new THREE.Vector2(size, size), autoUpdate: false, needsUpdate: true, getFrameExtents: () => ext, getViewportCount: () => 1, getViewport: () => vp, getCamera: () => cam, getFrustum: () => frustum,
      updateMatrices() { atlas.scissor.set(cell[0] * size, cell[1] * size, size, size); atlas.viewport.set(cell[0] * size, cell[1] * size, size, size); } };
    // A caster and its shadow share the same light-space x, y. If a finer cascade covers the caster completely, no receiver will ever read it here. Casters of only a few texels are dropped too.
    frustum.intersectsSphere = function (sp) { const R = sp.radius; if (R < U.uCascR.value[i].y * [0.8, 2.5, 3, 4][i]) return false; if (i) { const p = c3.copy(sp.center).applyMatrix4(U.uLightView.value); for (let j = 0; j < i; j++) { const q = U.uCasc.value[j]; if (Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) + R < q.z * 0.86) return false; } } return THREE.Frustum.prototype.intersectsSphere.call(this, sp); };
    casc.push({ cam, frustum, cell, light: { isDirectionalLight: true, shadow }, r: 0 });
  }
  const fwd = new THREE.Vector3(); let frameNo = 0, dirty = true;
  function fit(i, camera) {
    const k = casc[i], n = i ? P.splits[i - 1] * 0.9 : camera.near, f = P.splits[i], th = Math.tan(camera.fov * Math.PI / 360), k2 = th * th * (1 + camera.aspect ** 2);
    let cd, r; if (k2 >= (f - n) / (f + n)) { cd = f; r = f * Math.sqrt(k2); } else { cd = 0.5 * (f + n) * (1 + k2); r = 0.5 * Math.sqrt((f - n) ** 2 + 2 * (f * f + n * n) * k2 + (f + n) ** 2 * k2 * k2); }
    r = Math.min(r, f * 1.05); r = 2 ** (Math.ceil(Math.log2(r) * 6) / 6); if (k.r && r < k.r && r > k.r * 0.86) r = k.r; k.r = r; // the size changes in steps, so the texel grid stays still
    camera.getWorldDirection(fwd); c3.setFromMatrixPosition(camera.matrixWorld).addScaledVector(fwd, cd).applyMatrix4(U.uLightView.value);
    const tx = 2 * r / size, x = Math.round(c3.x / tx) * tx, y = Math.round(c3.y / tx) * tx, top = Math.ceil(c3.z + r + EXTRUDE[i]), range = Math.ceil(2 * r + EXTRUDE[i] + 40), cam = k.cam;
    cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0; cam.far = range; cam.position.set(x, y, top).applyQuaternion(lv.quaternion); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    k.frustum.setFromProjectionMatrix(tmpM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    U.uCasc.value[i].set(x, y, r, top); U.uCascR.value[i].set(1 / range, tx, 0, 1);
  }
  const sm = renderer.shadowMap, original = sm.render; sm.enabled = true;
  sm.render = function (lights, sc, camera) {
    if (sc !== scene || !dirty || !camera.isPerspectiveCamera) return original.call(sm, lights, sc, camera);
    dirty = false; const list = [];
    for (let i = 0; i < CASCADES; i++) { if (ctx.shadowMask !== undefined && !(ctx.shadowMask >> i & 1)) continue; const every = [1, 1, 2, 4][i]; if (frameNo > 2 && ctx.shadowStagger !== false && (frameNo + (i === 3 ? 1 : 0)) % every) continue; /* far cascades take turns, never both in one frame */ /* far cascades are refreshed in turns */ fit(i, camera); casc[i].light.shadow.needsUpdate = true; list.push(casc[i].light); }
    frameNo++; original.call(sm, list, sc, camera); if (ctx.shadowProbe) ctx.shadowProbe(i => { casc[i].light.shadow.needsUpdate = true; original.call(sm, [casc[i].light], sc, camera); });
    // raw depth copy for the penumbra search. The atlas is a comparison texture, so switch that off for one draw.
    const gl = renderer.getContext(), tex = renderer.properties.get(atlas.depthTexture).__webglTexture, rt = renderer.getRenderTarget(), auto = renderer.autoClear, set = (cmp, f) => { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, cmp); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); };
    set(gl.NONE, gl.NEAREST); renderer.autoClear = false;
    for (let i = 0; i < 2; i++) if (list.includes(casc[i].light)) { const [a, b] = casc[i].cell; blockers.scissor.set(a * bs / 2, b * bs / 2, bs / 2, bs / 2); renderer.setRenderTarget(blockers); renderer.render(blockScene, blockCam); }
    set(gl.COMPARE_REF_TO_TEXTURE, gl.LINEAR); renderer.autoClear = auto; renderer.setRenderTarget(rt);
  };

  // ------------------------------------------------------------------ material patch
  const begin = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= karooSun;');
  const done = new WeakSet();
  ctx.patchMaterial = (mat) => {
    if (!mat || done.has(mat)) return mat; done.add(mat);
    if (mat.shadowSide === null) mat.shadowSide = THREE.DoubleSide;
    if (mat.isShaderMaterial) { console.warn('patchMaterial: ShaderMaterial, use haze.js instead', mat.name); return mat; }
    const own = mat.onBeforeCompile, ownKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null, src = own.toString();
    mat.onBeforeCompile = function (s, r) {
      own.call(this, s, r);
      s.fragmentShader = s.fragmentShader.replace(/\buniform\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+([^;{}]+);/g, (all, names) => { const keep = names.split(',').filter((n) => !(n.trim().replace(/\[.*/, '') in U)); return keep.length === names.split(',').length ? all : keep.length ? all.replace(names, keep.join(',')) : ''; }); // materials may declare the same uniforms
      for (const k in U) s.uniforms[k] = U[k];
      const lit = s.fragmentShader.includes('#include <lights_fragment_begin>') || s.fragmentShader.includes('getDirectionalLightInfo( directionalLight, directLight );'), fwd = mat.transparent || !ctx.systems.pipelineReady;
      let f = s.fragmentShader; if (!f.includes('vViewPosition')) { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;').replace('#include <project_vertex>', '#include <project_vertex>\nvViewPosition = - mvPosition.xyz;'); f = f.replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;'); }
      f = f.replace('#include <common>', `#include <common>\n#define KAROO_SHADOW_TAPS ${mat.transparent ? 5 : P.taps}\n#define KAROO_BLOCKER_TAPS ${P.block}\n${HAZE_GLSL}${lit ? SHADOW_FRAG_GLSL : ''}\nvec3 karooWorldPos() { return ((vec4(-vViewPosition, 1.0) - viewMatrix[3]) * viewMatrix).xyz; }`);
      if (lit) {
        const std = f.includes('#include <lights_physical_fragment>');
        f = f.replace('#include <lights_fragment_begin>', begin).replace(/getDirectionalLightInfo\( directionalLight, directLight \);(?! directLight\.color \*= karooSun)/, '$& directLight.color *= karooSun;');
        f = f.replace('#include <lights_physical_fragment>', /* glsl */`#include <lights_physical_fragment>
          { vec3 kx = dFdx(normal), ky = dFdy(normal); float kv = min(0.5 * (dot(kx, kx) + dot(ky, ky)), 0.22), ka = material.roughness * material.roughness; material.roughness = min(1.0, sqrt(sqrt(ka * ka + kv)));
            material.specularF90 *= mix(1.0, 0.22, smoothstep(0.55, 0.95, material.roughness) * (1.0 - metalnessFactor)); /* rough dry surfaces shadow their own grazing reflection */ }`); // specular anti-aliasing
        f = f.replace('vec3 geometryPosition = - vViewPosition;', /* glsl */`vec3 karooWp = karooWorldPos(), karooNg = normalize((vec4(nonPerturbedNormal, 0.0) * viewMatrix).xyz);
          float karooFar = karooTerrainShadow(karooWp + vec3(0.0, 0.3, 0.0)), karooSun = karooSurfaceShadow(karooWp, karooNg);
          vec3 geometryPosition = - vViewPosition;`);
        f = f.replace('#include <aomap_fragment>', /* glsl */`#include <aomap_fragment>
          { // the ground that bounces light up is dark inside a koppie's shadow; reflections cannot come from below the surface
            vec3 kn = normalize((vec4(geometryNormal, 0.0) * viewMatrix).xyz); float kb = mix(mix(0.3, 1.0, karooFar), 1.0, smoothstep(-0.7, 0.5, kn.y)); vec3 kt = mix(vec3(0.8, 0.86, 0.95), vec3(1.0), karooFar);
            reflectedLight.indirectDiffuse *= kb * kt; reflectedLight.indirectSpecular *= kb;
            ${std ? `float kh = clamp(1.0 + 1.3 * dot(reflect(-geometryViewDir, geometryNormal), nonPerturbedNormal), 0.0, 1.0); reflectedLight.indirectSpecular *= kh * kh; reflectedLight.directSpecular *= smoothstep(-0.02, 0.12, dot(karooNg, uSunDir));` : ''} }`);
        if (!mat.transparent) f = f.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n{ vec3 ka = reflectedLight.indirectDiffuse${std ? ' + reflectedLight.indirectSpecular' : ''}; gl_FragColor.a = clamp(dot(ka, vec3(1.0)) / max(dot(outgoingLight, vec3(1.0)), 1e-5), 0.0, 1.0); }`);
      } else if (!mat.transparent) f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 0.3;');
      if (fwd) f = f.replace('#include <fog_fragment>', mat.blending === THREE.AdditiveBlending ? '{ vec3 kT, kS; karooAir(karooWorldPos(), kT, kS); gl_FragColor.rgb *= kT; }' : 'gl_FragColor.rgb = karooHaze(gl_FragColor.rgb, karooWorldPos());');
      s.fragmentShader = f;
    };
    mat.customProgramCacheKey = function () { return `${ownKey ? ownKey.call(this) : src}|karoo${mat.transparent ? 't' : 'o'}${mat.blending}${P.taps}${ctx.systems.pipelineReady ? 'p' : ''}`; };
    return mat;
  };
  if (!new URLSearchParams(location.search).get('skip')?.includes('pipeline')) ctx.systems.pipelineReady = true;

  return {
    sun, sky: dome, environment: env.texture, LIGHT, cascades: casc, uniforms: U,
    update() { U.uCamPos.value.setFromMatrixPosition(ctx.camera.matrixWorld.compose(ctx.camera.position, ctx.camera.quaternion, ctx.camera.scale)); dirty = true; },
  };
}

// For every map cell: the height below which a point is in the shadow of far terrain, and how soft that edge is.
function bakeTerrainShadow(ctx, U, sun) {
  const h = ctx.heights?.heightAt; if (!h) return; const t0 = performance.now(); for (let i = 0; i < 400; i++) h(i * 7 - 1400, i * 3 - 600);
  const us = (performance.now() - t0) / 0.4, N = us > 8 ? 200 : us > 4 ? 280 : 384, S = WORLD_SIZE, H = new Float32Array(N * N), step = S / N, out = new Uint16Array(N * N * 4), half = THREE.DataUtils.toHalfFloat;
  let hi = -1e9; for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) hi = Math.max(hi, H[z * N + x] = h((x + 0.5) * step - S / 2, (z + 0.5) * step - S / 2));
  const hl = Math.hypot(sun.x, sun.z), dx = sun.x / hl / step, dz = sun.z / hl / step, tn = sun.y / hl;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const y0 = H[z * N + x]; let best = -1e4, bd = 20;
    for (let d = 26; y0 + d * tn < hi + 2; d *= 1.055) { const fx = x + dx * d, fz = z + dz * d, ix = Math.floor(fx), iz = Math.floor(fz); if (ix < 0 || iz < 0 || ix >= N - 1 || iz >= N - 1) break;
      const a = fx - ix, b = fz - iz, i = iz * N + ix, v = (H[i] * (1 - a) + H[i + 1] * a) * (1 - b) + (H[i + N] * (1 - a) + H[i + N + 1] * a) * b - d * tn; if (v > best) { best = v; bd = d; } }
    const i = (z * N + x) * 4; out[i] = half(Math.max(best, y0 - 60)); out[i + 1] = half(0.5 + bd * 0.007); out[i + 3] = half(1);
  }
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; U.uTerrainShadow.value = t; U.uTerrainShadowSize.value = S;
  console.log(`[light] koppie shadows ${N}x${N} in ${(performance.now() - t0) | 0} ms`);
}
