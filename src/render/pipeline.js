// Final image. All passes work on linear HDR half-float targets.
//   1 opaque scene (+ sky)            -> main (depth texture = ctx.depthTexture, standard perspective depth, camera.near/far, NEAREST)
//   2 half-res ambient occlusion + contact shadow from depth
//   3 composite: AO on the ambient share only (materials store it in alpha), contact shadow on the sun share, aerial haze
//   4 transparent meshes of the scene (three's transparent list), depth-tested; may READ ctx.uniforms.uDepth (soft particles). They add their own haze.
//   5 ctx.systems.dust.renderPass({ renderer, input, output, depthTexture, width, height, frame }) if it exists: reads input, writes the complete image to output
//   6 temporal AA (camera reprojection + rigid motion of every racer), 7 motion blur, 8 depth of field for long lenses,
//   9 bloom + sun shafts, 10 exposure, sharpening, filmic curve with grade, vignette, grain -> canvas
// Uniforms for others: uDepth, uDepthTexel (1/size), uCamNearFar. Tuning: ctx.systems.pipeline.grade.
import { createBirdMotion, BIRD_VELOCITY_GLSL } from './birdMotion.js';
import { createGovernor } from './governor.js';
import * as THREE from 'three';
import { hazeUniforms, HAZE_GLSL } from './haze.js';

const Q = new URLSearchParams(location.search), HF = THREE.HalfFloatType;
const PRESET = {
  low: { ao: 0, contact: 0, mb: 0, dof: 0, shafts: 0, scale: 0.85 },
  medium: { ao: 1, steps: 3, contact: 6, mb: 6, dof: 14, shafts: 1, scale: 1 },
  high: { ao: 2, steps: 4, contact: 10, mb: 8, dof: 28, shafts: 1, scale: 1 },
  ultra: { ao: 3, steps: 6, contact: 14, mb: 12, dof: 48, shafts: 1, scale: 1 },
};
const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform vec2 uRes; uniform vec4 uProj; uniform vec2 uNF; uniform float uFrame;
in vec2 vUv;
float linZ(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); } // positive view depth
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0 + uProj.zw) * uProj.xy * z, -z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;
export async function createPipeline(ctx) {
  const { renderer, scene, camera } = ctx, P = PRESET[ctx.quality] || PRESET.high, shot = Q.has('shot') || Q.has('lab');
  const CITY = ctx.track?.id === 'capetown'; // from the open beach into a street in shade: a longer range for the auto exposure
  const grade = { exposure: 1.0, contrast: 1.2, saturation: 1.12, bloom: 0.045, vignette: 0.22, grain: 0.012, sharpen: 0.35, shafts: 1, ao: 1, shutter: 1 / 100, dof: null, focus: null };
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri), fsScene = new THREE.Scene(), fsCam = new THREE.Camera(); quad.frustumCulled = false; fsScene.add(quad); fsScene.matrixWorldAutoUpdate = false;
  const shared = { uRes: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector4() }, uNF: { value: new THREE.Vector2() }, uFrame: { value: 0 }, tDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uCurVP: { value: new THREE.Matrix4() },
    uRacA: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uRacN: { value: 0 }, tVel: { value: null } }, motion = createBirdMotion(ctx, shared);
  const pass = (frag, uniforms = {}, defines = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, defines, uniforms: { ...shared, ...uniforms }, vertexShader: 'out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: COMMON + frag });
  const prof = Q.has('prof') ? {} : null, sync = new Uint8Array(4); // ?prof=1: ctx.prof = ms per pass, measured with a GPU sync after each one
  const syncF = new Float32Array(4), mark = (n, f, t) => { if (!prof) return f(); const g = renderer.getContext(), wait = (t) => { renderer.setRenderTarget(t); const fl = t && t.texture.type !== THREE.UnsignedByteType; g.readPixels(0, 0, 1, 1, g.RGBA, fl ? g.FLOAT : g.UNSIGNED_BYTE, fl ? syncF : sync); }; const r = renderer.getRenderTarget(); if (mark.last !== undefined) wait(mark.last); renderer.setRenderTarget(r); const a = performance.now(); f(); wait(t); mark.last = t; renderer.setRenderTarget(r); (prof[n] ||= []).push(performance.now() - a); ctx.prof = prof; };
  const run = (mat, target, w, h) => mark(mat.name, () => draw(mat, target, w, h), target), draw = (mat, target, w, h) => { shared.uRes.value.set(w ?? target.width, h ?? target.height); quad.material = mat; renderer.setRenderTarget(target); renderer.render(fsScene, fsCam); };
  const T = (n) => ({ [n]: { value: null } });

  // ---------------------------------------------------------------- passes
  const mAO = pass(/* glsl */`
    uniform sampler2D tDepth; uniform vec3 uSunV; uniform float uAoR; layout(location = 0) out vec4 o;
    vec3 at(vec2 uv) { return viewPos(uv, linZ(textureLod(tDepth, uv, 0.0).r)); }
    void main() {
      ivec2 fp = ivec2(gl_FragCoord.xy) * 2; float d = texelFetch(tDepth, fp, 0).r; vec2 full = vec2(textureSize(tDepth, 0)), uv = (vec2(fp) + 0.5) / full, px = 1.0 / full;
      float z = linZ(d); if (d >= 1.0 || z > 260.0) { o = vec4(1.0, 1.0, 0.0, 1.0); return; }
      vec3 p = viewPos(uv, z), V = normalize(-p);
      vec3 r1 = at(uv + vec2(px.x, 0.0)) - p, r2 = p - at(uv - vec2(px.x, 0.0)), u1 = at(uv + vec2(0.0, px.y)) - p, u2 = p - at(uv - vec2(0.0, px.y));
      vec3 N = normalize(cross(abs(r1.z) < abs(r2.z) ? r1 : r2, abs(u1.z) < abs(u2.z) ? u1 : u2)); if (dot(N, V) < 0.0) N = -N;
      p += N * z * 0.0012;
      float n1 = ign(gl_FragCoord.xy + uFrame * 5.588238), n2 = fract(n1 * 7.31 + ign(gl_FragCoord.yx + 17.0 + uFrame * 3.1)), vis = 1.0;
      #if AO_SLICES > 0
      float R = uAoR * (1.0 + z * 0.03), rad = clamp(R / (z * uProj.y) * 0.5, 4.0 * px.y, 0.16); vis = 0.0; vec2 asp = vec2(px.x / px.y, 1.0);
      for (int s = 0; s < AO_SLICES; s++) {
        float phi = (float(s) + n1) * 3.14159265 / float(AO_SLICES); vec2 om = vec2(cos(phi), sin(phi));
        vec3 D = vec3(om, 0.0), oD = D - dot(D, V) * V, ax = cross(D, V), pN = N - ax * dot(N, ax) / max(dot(ax, ax), 1e-5); float pl = length(pN);
        float sg = sign(dot(oD, pN)), cn = clamp(dot(pN, V) / max(pl, 1e-5), 0.0, 1.0), n = sg * acos(cn); float h[2];
        for (int k = 0; k < 2; k++) { float dirS = k == 0 ? -1.0 : 1.0, lo = cos(n + dirS * 1.5707963), hc = lo;
          for (int j = 0; j < AO_STEPS; j++) { float t = (float(j) + n2) / float(AO_STEPS); t = t * t + 0.02; vec2 so = om * asp * dirS * rad * t; vec3 sp = at(uv + so) - p; float len = length(sp), c = dot(sp, V) / max(len, 1e-4), w = clamp(1.6 - len / R * 1.6, 0.0, 1.0); hc = max(hc, mix(lo, c, w)); }
          h[k] = acos(clamp(hc, -1.0, 1.0)); }
        float h0 = n + max(-h[0] - n, -1.5707963), h1 = n + min(h[1] - n, 1.5707963);
        vis += pl * 0.25 * ((cn + 2.0 * h0 * sin(n) - cos(2.0 * h0 - n)) + (cn + 2.0 * h1 * sin(n) - cos(2.0 * h1 - n)));
      }
      vis = clamp(vis / float(AO_SLICES), 0.03, 1.0); vis = mix(vis, 1.0, smoothstep(120.0, 260.0, z));
      #endif
      float con = 1.0;
      #if CONTACT > 0
      if (z < 60.0 && dot(N, uSunV) > -0.1) { float L = 0.10 + z * 0.016, thick = 0.06 + z * 0.012;
        for (int j = 0; j < CONTACT; j++) { float t = (float(j) + n2 + 0.15) / float(CONTACT); vec3 q = p + uSunV * L * t; vec2 suv = vec2(q.xy / (-q.z) / uProj.xy) - uProj.zw; suv = suv * 0.5 + 0.5; if (any(lessThan(suv, vec2(0.0))) || any(greaterThan(suv, vec2(1.0)))) break;
          float sz = linZ(textureLod(tDepth, suv, 0.0).r), dz = -q.z - sz; if (dz > 0.004 + z * 0.0012 && dz < thick) { con = smoothstep(0.5, 1.0, t) * 0.7; break; } }
        con = mix(con, 1.0, smoothstep(35.0, 60.0, z)); }
      #endif
      o = vec4(vis, con, fract(z * 0.25), 1.0); // z is recomputed in the blur
    }`, { uSunV: { value: new THREE.Vector3() }, uAoR: { value: 0.85 } }, { AO_SLICES: P.ao, AO_STEPS: P.steps || 1, CONTACT: P.contact });
  const mBlur = pass(/* glsl */`
    uniform sampler2D tDepth, tAo; layout(location = 0) out vec4 o;
    void main() { ivec2 c = ivec2(gl_FragCoord.xy), m = textureSize(tAo, 0) - 1; float z = linZ(texelFetch(tDepth, c * 2, 0).r); vec2 s = vec2(0.0); float w = 0.0;
      float zx = linZ(texelFetch(tDepth, min(c + ivec2(1, 0), m) * 2, 0).r) - z, zy = linZ(texelFetch(tDepth, min(c + ivec2(0, 1), m) * 2, 0).r) - z; if (abs(zx) > z * 0.03) zx = 0.0; if (abs(zy) > z * 0.03) zy = 0.0;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { ivec2 q = clamp(c + ivec2(x, y), ivec2(0), m); float k = linZ(texelFetch(tDepth, q * 2, 0).r), e = exp(-abs(k - z - zx * float(x) - zy * float(y)) / (z * 0.006 + 0.01)); s += texelFetch(tAo, q, 0).rg * e; w += e; }
      o = vec4(w > 0.01 ? s / w : texelFetch(tAo, c, 0).rg, 0.0, 1.0); }`, T('tAo'));
  const mComp = pass(HAZE_GLSL + /* glsl */`
    uniform sampler2D tDepth, tAo, tCol; uniform mat4 uInvVP; uniform float uAoAmt; layout(location = 0) out vec4 o;
    void main() { ivec2 c = ivec2(gl_FragCoord.xy); vec4 col = texelFetch(tCol, c, 0); float d = texelFetch(tDepth, c, 0).r; if (d >= 1.0) { o = vec4(col.rgb, 1.0); return; }
      #ifdef USE_AO
      float z = linZ(d); vec2 hs = vec2(textureSize(tAo, 0)), f = gl_FragCoord.xy * 0.5 - 0.25; ivec2 b = ivec2(floor(f - 0.25)); vec2 fr = fract(f - 0.25), a = vec2(0.0); float w = 0.0;
      for (int i = 0; i < 4; i++) { ivec2 k = ivec2(i & 1, i >> 1), q = clamp(b + k, ivec2(0), ivec2(hs) - 1); float dz = abs(linZ(texelFetch(tDepth, q * 2, 0).r) - z), e = (k.x == 1 ? fr.x : 1.0 - fr.x) * (k.y == 1 ? fr.y : 1.0 - fr.y) / (0.002 + dz / z * 4.0) + 1e-5; a += texelFetch(tAo, q, 0).rg * e; w += e; }
      a /= w; a.x = mix(1.0, a.x, uAoAmt); vec3 al = vec3(0.42, 0.30, 0.22), ma = max(vec3(a.x), ((a.x * (2.0404 * al - 0.3324) + (-4.7951 * al + 0.6417)) * a.x + (2.7552 * al + 0.6903)) * a.x);
      col.rgb *= col.a * ma + (1.0 - col.a) * mix(1.0, a.y, 0.85) * mix(1.0, a.x, 0.25);
      #endif
      vec4 w4 = uInvVP * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0); o = vec4(karooHaze(col.rgb, w4.xyz / w4.w), 1.0); }`, { ...hazeUniforms, ...T('tAo'), ...T('tCol'), uAoAmt: { value: 1 } }, P.ao || P.contact ? { USE_AO: 1 } : {});
  const mVel = pass(BIRD_VELOCITY_GLSL + /* glsl */`
    uniform sampler2D tDepth; layout(location = 0) out vec4 o; void main() { vec3 v = velocityAt(vUv, texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r); o = vec4(v, birdFade); }`);
  const mTaa = pass(/* glsl */`
    uniform sampler2D tDepth, tCol, tHist, tVel; uniform float uReset; uniform vec4 uFaded; /* box on the screen that holds the see-through rivals: min, max */ /* out alpha = anti-aliased 1/view depth, so later passes know the soft edges */ uniform vec2 uJit; layout(location = 0) out vec4 o;
    vec3 enc(vec3 c) { c /= 1.0 + max(c.r, max(c.g, c.b)); return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * (c.r - c.b), -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
    vec3 dec(vec3 y) { vec3 c = vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); return max(c, 0.0) / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }
    vec3 hist(vec2 uv) { vec2 s = uv * uRes, t = floor(s - 0.5) + 0.5, f = s - t, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2, p0 = (t - 1.0) / uRes, p3 = (t + 2.0) / uRes, p12 = (t + w2 / w12) / uRes;
      vec4 r = vec4(textureLod(tHist, vec2(p12.x, p0.y), 0.0).rgb, 1.0) * w12.x * w0.y + vec4(textureLod(tHist, vec2(p0.x, p12.y), 0.0).rgb, 1.0) * w0.x * w12.y + vec4(textureLod(tHist, p12, 0.0).rgb, 1.0) * w12.x * w12.y + vec4(textureLod(tHist, vec2(p3.x, p12.y), 0.0).rgb, 1.0) * w3.x * w12.y + vec4(textureLod(tHist, vec2(p12.x, p3.y), 0.0).rgb, 1.0) * w12.x * w3.y; return max(r.rgb / r.a, 0.0); }
    // A see-through rival is a net of holes over the background. Both move differently, so one history cannot hold them. Take bird and background apart inside 5 x 5 pixels, average each, mix them with the real fade.
    // Returns false where no such bird is near. The rest is then the usual temporal AA with a clamp that knows nothing of the net.
    bool seeThrough(ivec2 c, ivec2 mx) { vec3 B = vec3(0.0), G = vec3(0.0), B2 = vec3(0.0), G2 = vec3(0.0); vec2 vB = vec2(0.0), vG = vec2(0.0); float wB = 0.0, wG = 0.0, cB = 0.0, sure = 0.0, n = 0.0, fd = 1.0, fm = 0.0, zB = 0.0, zG = 0.0;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { ivec2 q = clamp(c + ivec2(x, y), ivec2(0), mx); vec4 v = texelFetch(tVel, q, 0); vec3 s = enc(min(texelFetch(tCol, q, 0).rgb, 4000.0)); float r2 = float(x * x + y * y), k = exp(-0.3 * r2), z = 1.0 / linZ(texelFetch(tDepth, q, 0).r); n += k; ivec2 hc = q / DUST_DIV; bool odd = ((hc.x + hc.y) & 1) == 1; /* the small dust picture takes the nearest depth in odd cells and the farthest in even ones (fx/billows.js): a hole has the right dust for sure in an even cell, a bird pixel in an odd one */
        if (v.w < 0.985) { cB += k; k *= odd ? 1.0 : 0.05; B += s * k; B2 += s * s * k; vB += v.xy * k; zB += z * k; wB += k; fd = min(fd, v.w); fm = max(fm, v.w); } else { k = (exp(-0.7 * r2) + 1e-3) * (odd ? 0.01 : 1.0); if (!odd) sure += 1.0; G += s * k; G2 += s * s * k; vG += v.xy * k; zG += z * k; wG += k; } }
      if (wB <= 0.0) return false; B /= wB; B2 /= wB; vB /= wB; zB /= wB; if (wG > 0.0) { G /= wG; G2 /= wG; vG /= wG; zG /= wG; } else { G = B; G2 = B2; vG = vB; zG = zB; } float blind = sure > 0.5 ? 0.0 : 1.0; /* no good hole in sight: only the history knows the background */
      bool two = fm - fd > 0.04; /* two such birds behind each other: the dots share the pixels in the right proportion, so count them */ float a = two ? min(cB / n, fm) : fd * clamp(cB / (n * max(fd, 0.02) * 0.4), 0.0, 1.0); vec3 C = mix(G, B, a), ext = sqrt(max(G2 - G * G, 0.0)) * (1.0 - a) + sqrt(max(B2 - B * B, 0.0)) * a * 0.5 + (two ? 0.12 * abs(B - G) : vec3(0.0)) + 0.004; vec2 pu = vUv - (a > 0.5 ? vB : vG); float iz = a > 0.5 ? zB : zG;
      if (uReset < 0.5 && all(greaterThan(pu, vec2(0.0))) && all(lessThan(pu, vec2(1.0)))) { vec3 h = enc(hist(pu)), k = (h - C) / ext; float mk = max(abs(k.x), max(abs(k.y), abs(k.z))); if (mk > 1.0 && blind < 0.5) h = C + (h - C) / mk; C = mix(h, C, blind > 0.5 ? 0.02 : 0.14); }
      o = vec4(dec(C), iz); return true; }
    void main() { ivec2 c = ivec2(gl_FragCoord.xy), mx = ivec2(uRes) - 1; bool nearFaded = all(greaterThan(vUv, uFaded.xy)) && all(lessThan(vUv, uFaded.zw)); if (nearFaded && seeThrough(c, mx)) return; vec3 m1 = vec3(0.0), m2 = vec3(0.0), cur = vec3(0.0), lo = vec3(9.0), hi = vec3(-9.0); float wc = 0.0, dm = 1.0, iz = 0.0, i0 = 9e9, i1 = 0.0; ivec2 dp = c;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 q = clamp(c + ivec2(x, y), ivec2(0), mx); vec3 s = enc(min(texelFetch(tCol, q, 0).rgb, 4000.0)); m1 += s; m2 += s * s; vec2 e = vec2(x, y) - uJit; float w = exp(-2.2 * dot(e, e)); cur += s * w; wc += w; float d = texelFetch(tDepth, q, 0).r, v = 1.0 / linZ(d); iz += v * w; i0 = min(i0, v); i1 = max(i1, v); if (d < dm) { dm = d; dp = q; } }
      cur /= wc; iz /= wc; m1 /= 9.0; vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0)); vec3 vb = texelFetch(tVel, dp, 0).xyz; float bird = step(0.01, vb.z); vec2 vel = vb.xy, pu = vUv - vel; float sp = length(vel * uRes);
      if (uReset > 0.5 || any(lessThan(pu, vec2(0.0))) || any(greaterThan(pu, vec2(1.0)))) { o = vec4(dec(cur), iz); return; }
      vec3 h = enc(hist(pu)); float g = mix(1.25, 0.9, clamp(sp / 24.0 + bird * 0.4, 0.0, 1.0)); vec3 ext = sd * g + 1e-4, k = (h - m1) / ext; float mk = max(abs(k.x), max(abs(k.y), abs(k.z))); if (mk > 1.0) h = m1 + (h - m1) / mk;
      float a = mix(0.07, 0.16, clamp(sp / 40.0, 0.0, 1.0)); a = max(a, bird * 0.1); if (nearFaded && bird < 0.5) a = max(a, 0.25); /* a faint neck leaves a faint trail that the clamp cannot see */ o = vec4(dec(mix(h, cur, a)), mix(clamp(textureLod(tHist, pu, 0.0).a, i0, i1), iz, a)); }`, { ...T('tCol'), ...T('tHist'), uReset: { value: 1 }, uFaded: { value: new THREE.Vector4(2, 2, -1, -1) }, uJit: { value: new THREE.Vector2() } }, { DUST_DIV: ctx.quality === 'low' ? 3 : 2 /* same as resDiv in fx/billows.js */ });
  // Motion blur. Birds use their own limb motion and only a share of it, so a bird that keeps up with the camera stays sharp. Ground and plants are blurred in full.
  const mMb = pass(/* glsl */`
    uniform sampler2D tDepth, tCol, tVel; uniform float uShut; layout(location = 0) out vec4 o;
    void main() { vec4 t0 = textureLod(tCol, vUv, 0.0); vec3 m = texelFetch(tVel, ivec2(gl_FragCoord.xy), 0).xyz; bool bird = m.z > 0.01; vec2 v = m.xy * uShut * (bird ? m.z : 1.0); float l = length(v * uRes); if (l < 0.7) { o = t0; return; }
      float lm = uRes.y * (bird ? 0.014 : 0.024); if (l > lm) { v *= lm / l; l = lm; } float n = ign(gl_FragCoord.xy + uFrame * 3.17) - 0.5, z = linZ(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r); vec3 c0 = t0.rgb, s = c0; float w = 1.0;
      for (int i = 0; i < MB; i++) { float t = (float(i) + 0.5 + n) / float(MB) - 0.5; vec2 u = vUv + v * t; vec3 m2 = texelFetch(tVel, ivec2(clamp(u, 0.0, 0.9999) * uRes), 0).xyz; float k = bird ? step(0.01, m2.z) : m2.z > 0.01 ? 0.03 : clamp(length(m2.xy * uRes) * uShut / max(l, 1.0) * 1.4, 0.0, 1.0); s += textureLod(tCol, u, 0.0).rgb * k; w += k; }
      float iz = 1.0 / z, edge = smoothstep(0.04, 0.4, abs(t0.a - iz) / max(t0.a, iz)); o = vec4(mix(s / w, c0, edge), t0.a); }`, { ...T('tCol'), uShut: { value: 0.5 } }, { MB: P.mb || 1 });
  const mDof = pass(/* glsl */`
    uniform sampler2D tDepth, tCol; uniform vec3 uDof; layout(location = 0) out vec4 o; // focus distance, strength (px at infinity * m), max px
    float coc(float iz) { float s = uDof.y * (1.0 / uDof.x - iz); float a = max(abs(s) - uDof.y * 0.006, 0.0); return min(a, uDof.z) * sign(s); }
    void main() { vec4 t0 = textureLod(tCol, vUv, 0.0); float iz = t0.a, c = coc(iz), n = ign(gl_FragCoord.xy + uFrame * 2.7) * 6.2831853, nz = iz, near = 0.0; vec2 px = 1.5 / uRes;
      /* a half covered edge pixel between a near and a far surface has a depth that looks in focus: give it the blur of the near surface */
      for (int i = 0; i < 4; i++) { vec2 u = vUv + (i < 2 ? vec2(float(i) * 2.0 - 1.0, 0.0) : vec2(0.0, float(i) * 2.0 - 5.0)) * px; nz = max(nz, max(textureLod(tCol, u, 0.0).a, 1.0 / linZ(textureLod(tDepth, u, 0.0).r))); }
      float cn = coc(nz); if (cn < -0.8) { c = cn; iz = nz; } float w = 1.0 / max(1.0, c * c * 0.12); vec3 s = min(t0.rgb, 60.0) * w;
      for (int i = 1; i <= DOF; i++) { float r = sqrt((float(i) - 0.3) / float(DOF)) * uDof.z, t = float(i) * 2.3999632 + n; vec2 u = vUv + vec2(cos(t), sin(t)) * r / 900.0 * vec2(uRes.y / uRes.x, 1.0); vec4 q = textureLod(tCol, u, 0.0); float c2 = coc(q.a); vec3 k = min(q.rgb, 60.0);
        float a = abs(c2); if (q.a < iz) a = min(a, abs(c) * 1.05); float m = smoothstep(r - 1.2, r + 0.6, a) / max(1.0, a * a * 0.12); s += k * m; w += m; if (c2 < -0.8 && r < a) near += uDof.z * uDof.z / (a * a); }
      o = vec4(mix(t0.rgb, s / w, max(smoothstep(0.2, 1.4, abs(c)), smoothstep(0.0, 0.5, near / float(DOF)))), 1.0); }`, { ...T('tCol'), uDof: { value: new THREE.Vector3(6, 0, 12) } }, { DOF: P.dof || 1 });
  const mDown = pass(/* glsl */`
    uniform sampler2D tCol; uniform float uFirst; layout(location = 0) out vec4 o;
    vec3 k(vec2 u) { vec3 c = textureLod(tCol, u, 0.0).rgb; return min(c, 900.0); } vec4 q(vec3 a, vec3 b, vec3 c, vec3 d) { vec3 m = (a + b + c + d) * 0.25; float w = uFirst > 0.5 ? 1.0 / (1.0 + lum(m) * 0.02) : 1.0; return vec4(m, 1.0) * w; }
    void main() { vec2 t = 1.0 / vec2(textureSize(tCol, 0)); vec3 a = k(vUv + t * vec2(-2, 2)), b = k(vUv + t * vec2(0, 2)), c = k(vUv + t * vec2(2, 2)), d = k(vUv + t * vec2(-2, 0)), e = k(vUv), f = k(vUv + t * vec2(2, 0)), g = k(vUv + t * vec2(-2, -2)), h = k(vUv + t * vec2(0, -2)), i = k(vUv + t * vec2(2, -2)), j = k(vUv + t * vec2(-1, 1)), l = k(vUv + t * vec2(1, 1)), m = k(vUv + t * vec2(-1, -1)), n = k(vUv + t * vec2(1, -1));
      vec4 s = q(j, l, m, n) * 0.5 + (q(a, b, d, e) + q(b, c, e, f) + q(d, e, g, h) + q(e, f, h, i)) * 0.125; o = vec4(s.rgb / s.a, 1.0); }`, { ...T('tCol'), uFirst: { value: 0 } });
  const mUp = pass(/* glsl */`
    uniform sampler2D tCol, tLow; uniform float uMix; layout(location = 0) out vec4 o;
    void main() { vec2 t = 1.0 / vec2(textureSize(tLow, 0)); vec3 s = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += textureLod(tLow, vUv + t * vec2(x, y), 0.0).rgb * float((2 - abs(x)) * (2 - abs(y))); o = vec4(mix(textureLod(tCol, vUv, 0.0).rgb, s / 16.0, uMix), 1.0); }`, { ...T('tCol'), ...T('tLow'), uMix: { value: 0.5 } });
  const mShaft = pass(/* glsl */`
    uniform sampler2D tCol, tDepth; uniform vec3 uSunUv; uniform float uSecond; layout(location = 0) out vec4 o; // first: sky seen from here toward the sun
    void main() { vec2 dv = (uSunUv.xy - vUv); float n = ign(gl_FragCoord.xy + uFrame * 1.7), s = 0.0, w = 0.0, stepL = uSecond > 0.5 ? 0.09 : 0.75;
      for (int i = 0; i < 14; i++) { float t = (float(i) + n) / 14.0; vec2 u = vUv + dv * t * stepL; float k = uSecond > 0.5 ? 1.0 : 1.0 - 0.75 * t, v;
        if (uSecond > 0.5) v = textureLod(tCol, u, 0.0).r; else { vec2 a = (u - uSunUv.xy) * vec2(uRes.x / uRes.y, 1.0); v = step(1.0, textureLod(tDepth, u, 0.0).r) / (1.0 + dot(a, a) * 14.0); if (any(greaterThan(abs(u - 0.5), vec2(0.5)))) v = 0.35 / (1.0 + dot(a, a) * 14.0); } s += v * k; w += k; }
      o = vec4(vec3(s / w), 1.0); }`, { ...T('tCol'), uSunUv: { value: new THREE.Vector3() }, uSecond: { value: 0 } });
  const mMeter = pass(/* glsl */`
    uniform sampler2D tCol, tPrev; uniform float uK; uniform vec3 uEye; layout(location = 0) out vec4 o;
    void main() { float s = 0.0, w = 0.0; for (int y = 0; y < 8; y++) for (int x = 0; x < 12; x++) { vec2 u = (vec2(x, y) + 0.5) / vec2(12.0, 8.0), c = u - vec2(0.5, 0.42); float k = exp(-5.0 * dot(c, c)); s += log2(clamp(lum(textureLod(tCol, u, 0.0).rgb), 0.02, 3.0)) * k; w += k; } float v = s / w; vec2 pp = texelFetch(tPrev, ivec2(0), 0).rg; float p = pp.r; if (uEye.x > 0.0 && uK < 1.0) { float q = mix(pp.g, v, uEye.x); o = vec4(mix(p, q, q > p ? uEye.y : uEye.z), q, 0.0, 1.0); return; } /* an eye: a soft start, quicker towards the light than into the shade */
      o = vec4(uK >= 1.0 ? v : mix(p, v, uK)); }`, { ...T('tCol'), ...T('tPrev'), uK: { value: 1 }, uEye: { value: new THREE.Vector3() } });
  const mFinal = pass(/* glsl */`
    uniform vec2 uGrade; uniform vec3 uToe; uniform vec4 uAe; // contrast, saturation; auto exposure: metered level that stays as it is (log2), strength, most down, most up
    vec3 curve(vec3 x) { // Uchimura (Gran Turismo) curve: straight middle, real blacks, long shoulder
      const float a = 1.0, m = 0.22, l = 0.4; float c = uGrade.x, l0 = (1.0 - m) * l / a, S0 = m + l0, S1 = m + a * l0, C2 = a / (1.0 - S1);
      vec3 w0 = 1.0 - smoothstep(vec3(0.0), vec3(m), x), w2 = step(vec3(S0), x), w1 = 1.0 - w0 - w2; return m * pow(x / m, vec3(c)) * w0 + (m + a * (x - m)) * w1 + (1.0 - (1.0 - S1) * exp(-C2 * (x - S0))) * w2; }
    vec3 film(vec3 c) { float l = lum(c); c = max(vec3(0.0), l + (c - l) * uGrade.y); c = mix(c, 0.5 + 0.5 * log(1.0 + max(c - 0.5, 0.0) / 0.5), step(vec3(0.5), c)); /* long highlight roll-off: white feathers in full sun keep their structure */ float p = max(c.r, max(c.g, c.b)); // film dyes lose colour in the highlights and keep it in the middle
      c = mix(c, vec3(lum(c)), 0.4 * smoothstep(0.9, 2.4, p)); c = mat3(0.93, 0.04, 0.03, 0.05, 0.91, 0.05, 0.02, 0.05, 0.92) * c; vec3 t = curve(c); l = lum(t);
      return clamp(t * mix(uToe, vec3(1.0), smoothstep(0.0, 0.22, l)) * mix(vec3(1.0), vec3(1.012, 1.0, 0.972), smoothstep(0.3, 0.9, l)), 0.0, 1.0); }
    uniform sampler2D tCol, tBloom, tShaft, tMeter, tDbg; uniform vec4 uFx; uniform vec4 uFx2; uniform vec3 uShaftCol; uniform vec2 uOut; uniform float uDbg; layout(location = 0) out vec4 o;
    vec3 cat(vec2 uv) { vec2 R = vec2(textureSize(tCol, 0)), s = uv * R, t = floor(s - 0.5) + 0.5, f = s - t, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2, p0 = (t - 1.0) / R, p3 = (t + 2.0) / R, p = (t + w2 / w12) / R;
      vec4 r = vec4(textureLod(tCol, vec2(p.x, p0.y), 0.0).rgb, 1.0) * w12.x * w0.y + vec4(textureLod(tCol, vec2(p0.x, p.y), 0.0).rgb, 1.0) * w0.x * w12.y + vec4(textureLod(tCol, p, 0.0).rgb, 1.0) * w12.x * w12.y + vec4(textureLod(tCol, vec2(p3.x, p.y), 0.0).rgb, 1.0) * w3.x * w12.y + vec4(textureLod(tCol, vec2(p.x, p3.y), 0.0).rgb, 1.0) * w12.x * w3.y; return max(r.rgb / r.a, 0.0); }
    float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() { vec2 px = 1.0 / vec2(textureSize(tCol, 0)); vec3 c = abs(uOut.x - 1.0 / px.x) < 0.5 ? textureLod(tCol, vUv, 0.0).rgb : cat(vUv);
      vec3 n = textureLod(tCol, vUv + vec2(0, px.y), 0.0).rgb, s = textureLod(tCol, vUv - vec2(0, px.y), 0.0).rgb, e = textureLod(tCol, vUv + vec2(px.x, 0), 0.0).rgb, w = textureLod(tCol, vUv - vec2(px.x, 0), 0.0).rgb;
      float lc = lum(c), ln = lum(n), ls = lum(s), le = lum(e), lw = lum(w), mn = min(lc, min(min(ln, ls), min(le, lw))), mxl = max(lc, max(max(ln, ls), max(le, lw))), sh = clamp((lc - (ln + ls + le + lw) * 0.25) * uFx2.x * 1.6, -(lc - mn) * 0.5 - lc * 0.05, (mxl - lc) * 0.5 + lc * 0.05); c *= max(0.0, 1.0 + sh / max(lc, 1e-4)); // clamped sharpening, no halos
      c = mix(c, textureLod(tBloom, vUv, 0.0).rgb, uFx.y); c += uShaftCol * textureLod(tShaft, vUv, 0.0).r;
      float ev = exp2(clamp((uAe.x - texelFetch(tMeter, ivec2(0), 0).r) * uAe.y, uAe.z, uAe.w)); vec2 q = (vUv - 0.5) * vec2(uOut.x / uOut.y, 1.0) / 1.02; float vg = 1.0 / pow(1.0 + dot(q, q) * uFx.z, 2.0);
      c = film(c * uFx.x * ev * vg);
      c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      float g = h12(gl_FragCoord.xy + mod(uFrame, 61.0) * 7.13) + h12(gl_FragCoord.xy * 1.37 + 91.0 + mod(uFrame, 53.0) * 3.7) - 1.0, l = lum(c); c += g * uFx.w * (0.35 + 1.3 * sqrt(max(l, 0.0)) * (1.0 - l)) + (h12(gl_FragCoord.yx + 5.0) - 0.5) / 255.0;
      if (uDbg > 0.5) { vec4 dd = texture(tDbg, vUv); c = uDbg < 1.5 ? vec3(dd.r) : uDbg < 2.5 ? vec3(dd.g) : dd.rgb; } o = vec4(c, 1.0); }`,
  { ...T('tCol'), ...T('tBloom'), ...T('tShaft'), ...T('tMeter'), ...T('tDbg'), uDbg: { value: 0 }, uFx: { value: new THREE.Vector4() }, uFx2: { value: new THREE.Vector4() }, uGrade: { value: new THREE.Vector2() }, uToe: { value: new THREE.Vector3(...(CITY ? [1.005, 1.0, 0.99] : [0.96, 0.995, 1.06])) }, uAe: { value: new THREE.Vector4(...(CITY ? [-1.75, 0.55, -0.55, 1.2] : [-1.75, 0.45, -0.55, 0.45])) }, uShaftCol: { value: new THREE.Color() }, uOut: { value: new THREE.Vector2() } });

  Object.entries({ mAO, mBlur, mComp, mVel, mTaa, mMb, mDof, mDown, mUp, mShaft, mMeter, mFinal }).forEach(([k, m]) => { m.name = k; });
  // ---------------------------------------------------------------- targets
  const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: HF, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...o });
  const main = rt({ depthBuffer: true }), lit = rt({ depthBuffer: true }), tmp = [rt(), rt()], hist = [rt(), rt()], vel = rt({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), aoA = rt({ type: THREE.UnsignedByteType }), aoB = rt({ type: THREE.UnsignedByteType }), LV = 6, down = Array.from({ length: LV }, () => rt()), up = Array.from({ length: LV - 1 }, () => rt()), sh = [rt({ type: THREE.UnsignedByteType }), rt({ type: THREE.UnsignedByteType })], meter = [rt({ type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), rt({ type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })];
  for (const t of [main, lit]) { t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); t.depthTexture.format = THREE.DepthFormat; t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter; } meter.forEach((m) => m.setSize(1, 1));
  shared.tDepth.value = main.depthTexture; shared.tVel.value = vel.texture; ctx.depthTexture = main.depthTexture; Object.assign(ctx.uniforms, { uDepth: shared.tDepth, uDepthTexel: { value: new THREE.Vector2() }, uCamNearFar: shared.uNF });
  let W = 0, H = 0, scale = P.scale, reset = 1, fi = 0; const out = new THREE.Vector2();
  function resize() { renderer.getDrawingBufferSize(out); W = Math.max(8, Math.round(out.x * scale / 2) * 2); H = Math.max(8, Math.round(out.y * scale / 2) * 2); for (const t of [main, lit, vel, ...tmp, ...hist]) t.setSize(W, H); aoA.setSize(W / 2, H / 2); aoB.setSize(W / 2, H / 2);
    let w = W, h = H; for (let i = 0; i < LV; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); down[i].setSize(w, h); up[i]?.setSize(w, h); } sh.forEach((t) => t.setSize(Math.max(2, W >> 2), Math.max(2, H >> 2))); ctx.uniforms.uDepthTexel.value.set(1 / W, 1 / H); reset = 1; }
  resize();

  // ---------------------------------------------------------------- opaque / transparent split: filter three's own render list after sorting
  const list = renderer.renderLists.get(scene, 0), sort0 = list.sort; let only = null;
  list.sort = function (a, b) { sort0.call(this, a, b); if (only === 'opaque') list.transparent.length = 0; else if (only === 'transparent') { list.opaque.length = 0; list.transmissive.length = 0; } };
  const gl = renderer.getContext(), fb = (t) => renderer.properties.get(t).__webglFramebuffer; let hasT = true;
  function copyDepth() { renderer.setRenderTarget(null); renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb(main)); renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb(lit)); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST); renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null); renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null); renderer.setRenderTarget(null); }

  // ---------------------------------------------------------------- dynamic resolution (never in screenshots)
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), dyn = !shot && Q.get('dyn') !== '0', qs = [], gov = createGovernor({ max: P.scale }); let gpu = 0, lastT = performance.now();
  function governor() { if (!dyn) return; const now = performance.now(), ms = now - lastT; lastT = now;
    if (ext) while (qs.length && gl.getQueryParameter(qs[0], gl.QUERY_RESULT_AVAILABLE)) { const q = qs.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - gpu) * (gpu ? 0.15 : 1); gl.deleteQuery(q); }
    if (gov.step(gpu, ms)) { scale = gov.scale; gpu = 0; resize(); } }

  const VP = new THREE.Matrix4(), prevVP = new THREE.Matrix4(), PM = new THREE.Matrix4(), v3 = new THREE.Vector3(), halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

  // focus on the head or the body of the racer nearest to the middle of the picture (view depth, player preferred)
  const fv = new THREE.Vector3(); let focus = 0;
  function autofocus(frame) { let best = 1e9, z = 8; for (const r of frame.racers) for (let k = 0; k < 2; k++) { const a = frame.actors?.get(r.id); if (k && a?.getHeadWorld) a.getHeadWorld(fv); else fv.set(r.x + Math.sin(r.yaw) * 0.8 * k, r.y + (k ? 2.35 : 1.25), r.z + Math.cos(r.yaw) * 0.8 * k); fv.applyMatrix4(camera.matrixWorldInverse); if (fv.z > -0.4) continue;
      const e = Math.hypot(fv.x / -fv.z * PM.elements[0] * 1.7, fv.y / -fv.z * PM.elements[5]), s = (e > 1.5 ? e * 4 : e) + (r.id === frame.playerId ? 0 : 0.6) + -fv.z * 0.01; if (s < best) { best = s; z = -fv.z; } } focus = reset || !focus ? z : focus + (z - focus) * 0.12; return focus; }

  const fadedPos = new THREE.Vector3(); function fadedBox(frame, box) { // where on the screen are see-through rivals? A box of 2.3 x 2.8 m round each one
    box.set(2, 2, -1, -1); if (ctx.noFadeMix) return; /* only for measuring */ for (const r of frame.racers || []) { const f = frame.actors?.get(r.id)?.nearFade?.value ?? 1; if (f >= 0.985 || f < 0.02) continue; const e = PM.elements; for (let k = 0; k < 8; k++) { fadedPos.set(r.x + (k & 1 ? 1.15 : -1.15), r.y + (k & 2 ? 2.7 : -0.1), r.z + (k & 4 ? 1.15 : -1.15)).applyMatrix4(camera.matrixWorldInverse); const w = Math.max(0.15, -fadedPos.z), x = 0.5 + 0.5 * e[0] * fadedPos.x / w, y = 0.5 + 0.5 * e[5] * fadedPos.y / w; box.x = Math.min(box.x, x); box.y = Math.min(box.y, y); box.z = Math.max(box.z, x); box.w = Math.max(box.w, y); } } }
  try { Object.assign(grade, JSON.parse(Q.get('grade') || '{}')); } catch { /* only a debug switch: ?grade={"shutter":0} */ }
  const dbg = { ao: 1, contact: 2, bloom: 3 }[Q.get('dbg')] || 0;
  function render(dt, frame) {
    governor(); let query = null; if (dyn && ext && fi % 8 === 0 && qs.length < 4) { query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); }
    fi++; const auto = renderer.autoClear, auto2 = scene.matrixWorldAutoUpdate; renderer.autoClear = false;
    camera.updateMatrixWorld(); PM.copy(camera.projectionMatrix); VP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); // no jitter: used for velocity
    if (reset) prevVP.copy(VP);
    const jx = (halton(fi % 16 + 1, 2) - 0.5), jy = (halton(fi % 16 + 1, 3) - 0.5); camera.projectionMatrix.elements[8] += jx * 2 / W; camera.projectionMatrix.elements[9] += jy * 2 / H; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const e = camera.projectionMatrix.elements; shared.uProj.value.set(1 / e[0], 1 / e[5], e[8], e[9]); shared.uNF.value.set(camera.near, camera.far); shared.uFrame.value = fi % 256; hazeUniforms.uShadowNoise.value = fi % 64; hazeUniforms.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    shared.uInvVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(); shared.uCurVP.value.copy(VP); shared.uPrevVP.value.copy(prevVP); motion(frame);
    // 1 opaque
    only = 'opaque'; renderer.setRenderTarget(main); renderer.setClearColor(0, 1); renderer.clear(true, true, false); mark('opaque+shadows', () => renderer.render(scene, camera), main); only = null;
    // 2-3 occlusion and haze
    if (P.ao || P.contact) { mAO.uniforms.uSunV.value.copy(hazeUniforms.uSunDir.value).transformDirection(camera.matrixWorldInverse); run(mAO, aoA); mBlur.uniforms.tAo.value = aoA.texture; run(mBlur, aoB); }
    mComp.uniforms.tAo.value = aoB.texture; mComp.uniforms.tCol.value = main.texture; mComp.uniforms.uAoAmt.value = grade.ao; run(mComp, lit); copyDepth();
    // 4 transparent
    only = 'transparent'; scene.matrixWorldAutoUpdate = false; renderer.setRenderTarget(lit); mark('transparent', () => renderer.render(scene, camera), lit); only = null; scene.matrixWorldAutoUpdate = auto2;
    // 5 dust
    let cur = lit; const dust = ctx.systems.dust;
    if (dust?.renderPass) { try { const inp = cur; mark('dust', () => dust.renderPass({ renderer, input: inp, output: tmp[0], depthTexture: main.depthTexture, width: W, height: H, frame }), tmp[0]); cur = tmp[0]; } catch (err) { if (!render.warned) { render.warned = true; console.error('[pipeline] dust.renderPass failed', err); } } renderer.autoClear = false; }
    camera.projectionMatrix.copy(PM); camera.projectionMatrixInverse.copy(PM).invert();
    // 6 temporal AA (velocity comes from the un-jittered matrices)
    shared.uInvVP.value.copy(VP).invert(); run(mVel, vel);
    const hi = hist[fi & 1], lo = hist[1 - (fi & 1)]; mTaa.uniforms.tCol.value = cur.texture; mTaa.uniforms.tHist.value = lo.texture; mTaa.uniforms.uReset.value = reset; fadedBox(frame, mTaa.uniforms.uFaded.value); mTaa.uniforms.uJit.value.set(jx, jy).negate(); run(mTaa, hi); cur = hi;
    // 7 motion blur
    if (P.mb && dt > 1e-4 && !reset) { mMb.uniforms.uShut.value = Math.min(1, grade.shutter / Math.max(dt, 1 / 240)); mMb.uniforms.tCol.value = cur.texture; run(mMb, tmp[1]); cur = tmp[1]; }
    // 8 depth of field: a long lens has a shallow focus, the wide racing camera has almost none
    const fd = grade.focus ?? autofocus(frame), ds = grade.dof ?? THREE.MathUtils.clamp((50 - camera.fov) / 16, 0, 1) * 46 * Math.min(1, fd / 5);
    if (P.dof && ds > 0.5) { mDof.uniforms.uDof.value.set(fd, ds, Math.min(16, ds / fd * 1.02 + 1)); mDof.uniforms.tCol.value = cur.texture; const t = cur === tmp[1] ? tmp[0] : tmp[1]; run(mDof, t); cur = t; }
    // 9 bloom, shafts, meter
    let src = cur; for (let i = 0; i < LV; i++) { mDown.uniforms.tCol.value = src.texture; mDown.uniforms.uFirst.value = i ? 0 : 1; run(mDown, down[i]); src = down[i]; }
    let low = down[LV - 1]; for (let i = LV - 2; i >= 0; i--) { mUp.uniforms.tCol.value = down[i].texture; mUp.uniforms.tLow.value = low.texture; mUp.uniforms.uMix.value = 0.68; run(mUp, up[i]); low = up[i]; }
    const mt = meter[fi & 1]; mMeter.uniforms.tCol.value = down[3].texture; mMeter.uniforms.tPrev.value = meter[1 - (fi & 1)].texture; mMeter.uniforms.uK.value = reset ? 1 : 1 - Math.exp(-dt * 1.6); if (CITY) mMeter.uniforms.uEye.value.set(1 - Math.exp(-dt * 3), 1 - Math.exp(-dt * 1.8), 1 - Math.exp(-dt * 1.1)); run(mMeter, mt, 1, 1);
    const sd = hazeUniforms.uSunDir.value; v3.copy(sd).transformDirection(camera.matrixWorldInverse); let sAmt = 0; if (P.shafts && v3.z < -0.05) { const sx = v3.x / -v3.z * PM.elements[0], sy = v3.y / -v3.z * PM.elements[5]; sAmt = grade.shafts * THREE.MathUtils.smoothstep(-v3.z, 0.25, 0.85) * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(sx), Math.abs(sy)), 1.1, 2.2));
      if (sAmt > 0.01) { mShaft.uniforms.uSunUv.value.set(sx * 0.5 + 0.5, sy * 0.5 + 0.5, 0); mShaft.uniforms.uSecond.value = 0; mShaft.uniforms.tCol.value = cur.texture; run(mShaft, sh[0]); mShaft.uniforms.uSecond.value = 1; mShaft.uniforms.tCol.value = sh[0].texture; run(mShaft, sh[1]); } }
    // 10 final
    const u = mFinal.uniforms; u.tCol.value = cur.texture; u.tBloom.value = up[0].texture; u.tShaft.value = sh[1].texture; u.tMeter.value = mt.texture; u.tDbg.value = dbg === 3 ? up[0].texture : aoB.texture; u.uDbg.value = dbg; u.uFx.value.set(grade.exposure, grade.bloom, grade.vignette, grade.grain); u.uFx2.value.set(grade.sharpen, 0, 0, 0); u.uGrade.value.set(grade.contrast, grade.saturation); u.uShaftCol.value.copy(hazeUniforms.uSunColor.value).multiplyScalar(0.02 * sAmt); u.uOut.value.copy(out);
    run(mFinal, null, out.x, out.y);
    prevVP.copy(VP); reset = 0; renderer.autoClear = auto; if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(query); }
  }
  return { render, setSize: resize, grade, cut() { reset = 1; }, get scale() { return scale; }, get gpuMs() { return gpu; }, targets: { main, lit, hist, aoB, meter } };
}
