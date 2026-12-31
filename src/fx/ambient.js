// Air that is never empty: glinting motes, wind-blown sand streaks, a distant dust devil, a tumbling dry bush.
import * as THREE from 'three';
import { hazeUniforms, HAZE_GLSL } from '../render/haze.js';
import { SEQ } from './billows.js';
const rnd = (a, b) => a + Math.random() * (b - a);
function motes(ctx) {
  const N = { low: 250, medium: 700, high: 1500, ultra: 2600 }[ctx.quality] || 1500, B = 14, p = new Float32Array(N * 3), s = new Float32Array(N * 2); for (let i = 0; i < N * 3; i++) p[i] = Math.random() * B; for (let i = 0; i < N * 2; i++) s[i] = Math.random();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 2));
  const off = { value: new THREE.Vector3() }, vh = { value: 900 };
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { ...hazeUniforms, uOff: off, uTime: ctx.uniforms.uTime, uVh: vh }, vertexShader: HAZE_GLSL + `
    attribute vec2 aS; uniform vec3 uOff; uniform float uTime, uVh; varying vec4 vC;
    void main() { float B = ${B.toFixed(1)}; vec3 w = vec3(sin(uTime * 0.7 + aS.x * 40.0), sin(uTime * 0.53 + aS.y * 40.0) * 0.6, cos(uTime * 0.61 + aS.x * 70.0)) * 0.22; vec3 q = position + uOff + w; vec3 r = mod(q - cameraPosition + B * 0.5, B) - B * 0.5, wp = cameraPosition + r;
      vec4 v = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * v; float d = -v.z, fade = smoothstep(0.35, 1.3, d) * (1.0 - smoothstep(B * 0.3, B * 0.5, length(r))); if (fade <= 0.0) { gl_Position = vec4(2.0); return; }
      float px = (0.0016 + 0.0032 * aS.x * aS.x) * uVh * projectionMatrix[1][1] / d, s = max(px, 1.25), area = min(1.0, px * px / (s * s)); gl_PointSize = s + 1.0;
      float c = dot(normalize(r), uSunDir), twinkle = 0.35 + 0.65 * pow(abs(sin(uTime * (1.0 + aS.y * 5.0) + aS.x * 60.0)), 3.0); vC = vec4(vec3(0.75, 0.6, 0.45) * uSunColor * karooShadow(wp) * (0.05 + karooPhase(c, 0.8) * 0.75) * twinkle, 1.0) * fade * area * 0.55; vC.a *= 0.25; }`,
    fragmentShader: `varying vec4 vC; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float a = 1.0 - smoothstep(0.35, 1.0, dot(p, p)); gl_FragColor = vC * a; }` });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 40; ctx.scene.add(pts); const size = new THREE.Vector2();
  return { update(dt) { off.value.addScaledVector(ctx.uniforms.uWind.value, dt * 0.55); for (const k of ['x', 'y', 'z']) off.value[k] %= B; vh.value = ctx.renderer.getDrawingBufferSize(size).y * 0.5; } };
}
function bushGeometry() { // a ball of dry twigs: curved, forked ribbons
  const pos = [], nor = [], idx = [], p = new THREE.Vector3(), d = new THREE.Vector3(), t = new THREE.Vector3(), a = new THREE.Vector3(), q = new THREE.Quaternion(); let s = 5; const r = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; };
  const twig = (p0, d0, len, w, depth) => { p.copy(p0); d.copy(d0); a.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize(); const st = 6, start = pos.length / 3, tips = []; for (let i = 0; i <= st; i++) { const k = i / st, ww = w * (1 - k * 0.75); t.crossVectors(d, a).normalize(); for (const c of [0, 1, 2]) { q.setFromAxisAngle(d, c * 2.094); const o = t.clone().applyQuaternion(q); pos.push(p.x + o.x * ww, p.y + o.y * ww, p.z + o.z * ww); nor.push(o.x, o.y, o.z); } if (i < st) for (let c = 0; c < 3; c++) { const A = start + i * 3 + c, B = start + i * 3 + (c + 1) % 3; idx.push(A, B, A + 3, B, B + 3, A + 3); } if (depth < 2 && (i === 2 || i === 4)) tips.push([p.clone(), d.clone()]); p.addScaledVector(d, len / st); d.applyAxisAngle(a, 0.24 + r() * 0.1).normalize(); const l = p.length(); if (l > 0.4) d.addScaledVector(p, -0.9).normalize(); }
    for (const [pp, dd] of tips) twig(pp, dd.applyAxisAngle(a.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.7 + r() * 0.7).clone(), len * 0.55, w * 0.55, depth + 1); };
  for (let i = 0; i < 44; i++) { const v = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(); twig(v.clone().multiplyScalar(0.03), v, 0.42 + r() * 0.16, 0.0045, 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
export function createAmbient(ctx, bill, soil) {
  const KAROO = ctx.track.id === 'karoo'; // no tumbleweed and dust devils in town
  const mo = motes(ctx), H = ctx.heights, bush = new THREE.Mesh(bushGeometry(), ctx.patchMaterial(new THREE.MeshStandardMaterial({ color: 0x8a6d49, roughness: 0.95, side: THREE.DoubleSide }))); bush.castShadow = bush.receiveShadow = true; bush.visible = false; ctx.scene.add(bush);
  const b = { v: new THREE.Vector3(), t: 0, next: 5 }, ax = new THREE.Vector3(), dq = new THREE.Quaternion(), tr = {}, dev = { on: false, x: 0, z: 0, g: 0, t: 0, next: 3, acc: 0, i: 0 }; let streak = 0;
  return {
    startBush(x, z) { const w = ctx.uniforms.uWind.value; b.t = 0; bush.visible = true; bush.scale.setScalar(rnd(0.85, 1.3)); bush.position.set(x, H.heightAt(x, z) + 0.6, z); b.v.set(w.x * 1.9, 1, w.z * 1.9); },
    startDevil(x, z) { dev.on = true; dev.x = x; dev.z = z; dev.g = H.heightAt(x, z); dev.t = 0; dev.k = Math.random() * 9; },
    update(dt, frame) {
      mo.update(dt); const cam = ctx.camera, w = ctx.uniforms.uWind.value, pl = frame.player;
      if (pl && dt > 0 && (streak -= dt) < 0) { streak = rnd(0.14, 0.5) * (ctx.quality === 'low' ? 3 : 1); ctx.track.sample((pl.s || 0) + rnd(-6, 60), tr); const la = rnd(-9, 9), x = tr.x + Math.cos(tr.yaw) * la, z = tr.z - Math.sin(tr.yaw) * la, g = H.heightAt(x, z), c = soil.road, p = bill.P();
        p.x = x; p.y = g + 0.12; p.z = z; p.vx = w.x * 1.8; p.vz = w.z * 1.8; p.g = g; p.s0 = rnd(0.35, 0.6); p.s1 = rnd(0.7, 1.3); p.life = rnd(2.2, 4.2); p.dens = rnd(0.10, 0.24); p.seq = SEQ.jet; p.f0 = 5; p.asp = rnd(1.6, 2.6); p.drag = 0.6; p.fadeIn = 0.7; p.wind = 2.4; p.r = c[0]; p.gc = c[1]; p.b = c[2]; bill.spawn(); }
      if (bush.visible) { b.t += dt; const g = H.heightAt(bush.position.x, bush.position.z) + 0.38 * bush.scale.x, gust = 1.5 + 0.8 * Math.sin(b.t * 1.3); b.v.y -= 7 * dt; b.v.x += (w.x * gust * 1.5 - b.v.x) * dt * 0.7; b.v.z += (w.z * gust * 1.5 - b.v.z) * dt * 0.7; bush.position.addScaledVector(b.v, dt);
        if (bush.position.y < g) { bush.position.y = g; const imp = -b.v.y; b.v.y = imp > 0.5 ? imp * 0.42 + rnd(0, 0.9) : 0; if (imp > 1.1) { const p = bill.P(), c = soil.veld; p.x = bush.position.x; p.z = bush.position.z; p.g = g - 0.38; p.y = p.g + 0.1; p.vx = b.v.x * 0.4; p.vz = b.v.z * 0.4; p.vy = 0.3; p.s0 = 0.15; p.s1 = 0.7; p.life = 1.5; p.dens = 0.4; p.seq = SEQ.roll; p.r = c[0]; p.gc = c[1]; p.b = c[2]; bill.spawn(); } }
        const sp = Math.hypot(b.v.x, b.v.z); if (sp > 0.01) bush.quaternion.premultiply(dq.setFromAxisAngle(ax.set(b.v.z / sp, 0, -b.v.x / sp), sp * dt / (0.38 * bush.scale.x)));
        if (b.t > 26 || bush.position.distanceToSquared(cam.position) > 150 ** 2) { bush.visible = false; b.next = rnd(14, 34); } }
      else if (pl && KAROO && frame.mode === 'race' && (b.next -= dt) < 0) { ctx.track.sample((pl.s || 0) + rnd(55, 95), tr); const l = Math.hypot(w.x, w.z) || 1; this.startBush(tr.x - w.x / l * 13, tr.z - w.z / l * 13); }
      if (dev.on) { dev.t += dt; dev.x += (w.x * 0.9 + Math.sin(dev.t * 0.4) * 1.2) * dt; dev.z += (w.z * 0.9 + Math.cos(dev.t * 0.33) * 1.2) * dt; const env = Math.min(1, dev.t / 5) * Math.min(1, Math.max(0, (40 - dev.t) / 7)); dev.acc += dt * 30 * env;
        while (dev.acc > 1) { dev.acc--; const h = Math.pow(Math.random(), 1.25), a = dev.t * 5 + h * 9 + rnd(0, 4), ra = 0.5 + h * 2.3 + (h < 0.1 ? 1.6 : 0), c = soil.veld, p = bill.P(), y = h * 24, lean = Math.sin(dev.t * 0.5 + h * 2) * 2.5 * h; p.x = dev.x + Math.cos(a) * ra + lean; p.z = dev.z + Math.sin(a) * ra; p.g = dev.g; p.y = dev.g + 0.6 + y; p.vx = -Math.sin(a) * 4.5 + w.x; p.vz = Math.cos(a) * 4.5 + w.z; p.vy = 2.4; p.rise = 2.6; p.drag = 1.5; p.s0 = 1.7 + h * 1.8 + (h < 0.1 ? 0.8 : 0); p.s1 = 3.2 + h * 4.2; p.life = rnd(2, 3.4); p.fadeIn = 0.5; p.dens = 0.95 * (1 - h * 0.62); p.seq = SEQ.drift; p.f0 = 2; p.r = c[0]; p.gc = c[1]; p.b = c[2]; p.wind = 1.2; bill.spawn(); }
        if (dev.t > 40) { dev.on = false; dev.next = rnd(18, 45); } }
      else if (pl && KAROO && frame.mode === 'race' && ctx.quality !== 'low' && (dev.next -= dt) < 0) { ctx.track.sample((pl.s || 0) + rnd(150, 260), tr); const sd = Math.random() < 0.5 ? 1 : -1, l = rnd(45, 110) * sd; this.startDevil(tr.x + Math.cos(tr.yaw) * l, tr.z - Math.sin(tr.yaw) * l); }
    },
    reset() { bush.visible = false; dev.on = false; b.next = rnd(5, 12); dev.next = rnd(2, 8); },
  };
}
