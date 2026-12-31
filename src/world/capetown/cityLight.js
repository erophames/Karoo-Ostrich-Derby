// Light on the ground between the houses, for everybody: share of open sky and light bounced from sunny walls, baked from the real house blocks (5 m grid, 1.2 m above the ground).
//   import { cityLight, CITY_LIGHT_GLSL } from './cityLight.js';   const U = await cityLight(ctx);   Object.assign(shader.uniforms, U)
//   vec2 g = cityGi(worldPos);  // x = sky share (1 in the open), y = bounce (0 in the open)
//   after <lights_fragment_end>:  reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * g.x + diffuseColor.rgb * uBounce * g.y;  reflectedLight.indirectSpecular *= g.x;
// On the CPU: (await cityLight(ctx)).at(x, z) -> sky share.
import * as THREE from 'three'; let P = null;
export const CITY_LIGHT_GLSL = /* glsl */`
uniform sampler2D tCityGi; uniform vec3 uBounce;
vec2 cityGi(vec3 wp) { vec2 u = (wp.xz - vec2(-960.0, -460.0)) / vec2(2000.0, 1300.0), e = smoothstep(vec2(0.0), vec2(0.03), u) * (1.0 - smoothstep(vec2(0.97), vec2(1.0), u)); vec2 g = texture2D(tCityGi, u).rg; g.x *= 1.0 + 0.7 * (1.0 - g.x); g.y = g.y * g.y * 0.5; return mix(vec2(1.0, 0.0), g, e.x * e.y); }
`;
export function cityLight(ctx) { return P ||= (async () => { const b = new Uint8Array(await (await fetch('/models/capetown/city_ground.bin')).arrayBuffer()), W = 400, H = 260, t = new THREE.DataTexture(b, W, H, THREE.RGFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; const s = ctx.uniforms.uSunColor.value; const U = { tCityGi: { value: t }, uBounce: { value: new THREE.Color(s.r, s.g * 0.93, s.b * 0.82).multiplyScalar(1 / Math.PI) } }; Object.defineProperty(U, 'at', { enumerable: false, value: (x, z) => { const i = Math.floor((x + 960) / 5), j = Math.floor((z + 460) / 5); return i < 0 || j < 0 || i >= W || j >= H ? 1 : b[(j * W + i) * 2] / 255; } }); return U; })(); }
