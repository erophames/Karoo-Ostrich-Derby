import * as THREE from 'three';
import { clamp, smoothstep } from '/shared/rng.js';
const v = new THREE.Vector3(), t = new THREE.Vector3();
// Named cameras. All offsets are in the ostrich's own space: x = left, y = up, z = forward.
export const CAMS = {
  chase: { p: [0, 2.75, -6.4], l: [0, 1.75, 5], fov: 58 }, side: { p: [6.2, 1.5, 0.4], l: [0, 1.35, 0.2], fov: 40 }, hero: { p: [2.2, 0.75, 6.0], l: [0, 1.5, 0], fov: 42 },
  head: { p: [0.9, 2.35, 1.95], l: [0, 2.2, 0.75], fov: 32 }, feet: { p: [2.0, 0.35, 1.1], l: [0, 0.35, 0], fov: 45 }, body: { p: [2.4, 1.7, 0.6], l: [0, 1.35, -0.1], fov: 36 },
  back: { p: [-3.4, 1.9, -4.2], l: [0, 1.3, 0], fov: 45 }, aerial: { p: [-30, 26, -46], l: [0, 0, 20], fov: 50 }, pack: { p: [3.4, 1.35, 9], l: [0, 1.3, -4], fov: 46 }, vista: { p: [-10, 5, -18], l: [6, 4, 40], fov: 60 },
};
export function createCameraRig(camera, heights) {
  const pos = new THREE.Vector3(), look = new THREE.Vector3(); let yaw = 0, init = false, trauma = 0, fov = 58;
  const local = (out, r, y, o) => out.set(r.x + Math.cos(y) * o[0] + Math.sin(y) * o[2], r.y + o[1], r.z - Math.sin(y) * o[0] + Math.cos(y) * o[2]);
  return {
    shake(a) { trauma = Math.min(1, trauma + a); }, snap() { init = false; },
    fixed(r, name) { const c = CAMS[name] || CAMS.chase; local(camera.position, r, r.yaw, c.p); camera.position.y = Math.max(camera.position.y, heights.heightAt(camera.position.x, camera.position.z) + 0.22); camera.lookAt(local(t, r, r.yaw, c.l)); camera.fov = c.fov; camera.updateProjectionMatrix(); },
    raw(r, a) { local(camera.position, r, r.yaw, a.slice(0, 3)); camera.lookAt(local(t, r, r.yaw, a.slice(3, 6))); camera.fov = a[6] || 45; camera.updateProjectionMatrix(); },
    orbit(r, time, dist = 5.2) { const a = 0.55 + Math.sin(time * 0.16) * 0.7; camera.position.set(r.x + Math.sin(r.yaw + a) * dist, r.y + 1.55, r.z + Math.cos(r.yaw + a) * dist); camera.lookAt(r.x, r.y + 1.35, r.z); camera.fov = 38; camera.updateProjectionMatrix(); },
    chase(r, dt, time) {
      const k = clamp(r.speed / 20, 0, 1), aim = r.yaw + 0.5 * Math.atan2(r.slip || 0, Math.max(4, r.speed)), dy = Math.atan2(Math.sin(aim - yaw), Math.cos(aim - yaw)); yaw = init ? yaw + dy * (1 - Math.exp(-dt * 5.5)) : aim;
      local(v, r, yaw, [0, 2.75 - k * 0.35, -5.6 - k * 1.1]); local(t, r, yaw, [r.lean * 0.4, 1.7, 5]);
      v.y = Math.max(v.y, heights.heightAt(v.x, v.z) + 0.6);
      if (!init) { pos.copy(v); look.copy(t); init = true; } else { pos.x = v.x; pos.z = v.z; pos.y += (v.y - pos.y) * (1 - Math.exp(-dt * 9)); look.x = t.x; look.z = t.z; look.y += (t.y - look.y) * (1 - Math.exp(-dt * 9)); }
      camera.position.copy(pos); trauma = Math.max(0, trauma - dt * 1.6); const s = trauma * trauma * 0.25 + k * k * 0.008;
      camera.position.x += Math.sin(time * 41) * s; camera.position.y += Math.sin(time * 53 + 1) * s + (r.grounded ? Math.sin(r.stride * 4 * Math.PI) * 0.015 * k : 0); camera.lookAt(look); camera.rotateZ(r.lean * 0.03 * k + Math.sin(time * 37) * trauma * trauma * 0.04);
      fov += (56 + k * 9 + (r.sprinting ? 6 : 0) - fov) * (1 - Math.exp(-dt * 4)); camera.fov = fov; camera.updateProjectionMatrix();
    },
  };
}

// Chase view: a rival between the lens and the player's bird, or right at the lens, turns see-through (dithered, temporal AA smooths it). Its shadow and dust stay.
// uShadowNoise comes with ctx.patchMaterial (render/haze.js) and moves the dots every frame. Without the lighting system the dots stand still.
const fadeHead = (moving) => 'uniform float uNearFade;\nvoid main() {\n\tif (uNearFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy' + (moving ? ' + floor(64.0 * fract(sin((uShadowNoise + 1.0) * vec2(12.9898, 78.233)) * 43758.5453))' : '') + ', vec2(0.06711056, 0.00583715)))) >= uNearFade) discard;';
export function addNearFade(actor) { // call once, before the first render of the actor
  const u = { value: 1 }, seen = new Set(); actor.nearFade = u;
  actor.object3D?.traverse((o) => { for (const m of [o.material].flat()) if (m && !seen.has(m)) { seen.add(m); const own = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = function (s, r) { own.call(this, s, r); s.uniforms.uNearFade = u; s.fragmentShader = s.fragmentShader.replace('void main() {', fadeHead(/uniform[^;]*\buShadowNoise\b/.test(s.fragmentShader))); }; m.customProgramCacheKey = function () { return key.call(this) + '|near2'; }; } });
}
export function updateNearFade(camera, frame, chasing, dt) {
  const p = frame.player, c = camera.position; if (!p) return; const px = p.x - c.x, pz = p.z - c.z, D = Math.hypot(px, pz) || 1;
  for (const r of frame.racers) {
    const u = frame.actors.get(r.id)?.nearFade; if (!u) continue; let want = 1;
    if (chasing && r !== p) {
      const x = r.x - c.x, z = r.z - c.z, along = (x * px + z * pz) / D, side = Math.abs(x * pz - z * px) / D, half = 0.5 + 0.5 * clamp(along / D, 0, 1); // half = how far to the side it still covers the player
      want = Math.min(smoothstep(1.9, 3.3, Math.hypot(x, z)), 1 - 0.78 * (1 - smoothstep(half, half + 0.7, side)) * (1 - smoothstep(D - 2.3, D - 1.3, along)));
    }
    u.value = dt > 0 ? u.value + (want - u.value) * (1 - Math.exp(-dt * 9)) : u.value;
  }
}
