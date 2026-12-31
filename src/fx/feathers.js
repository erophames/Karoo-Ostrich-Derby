// Torn ostrich plumes: lax, curly, symmetrical feathers that tumble, flutter and settle.
import * as THREE from 'three';
import { breedById } from '../../shared/roster.js';
function plumeTexture() { // drawn barb by barb. White, tinted per instance. Four different feathers side by side.
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); let s = 11; const r = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; };
  g.lineCap = 'round';
  for (let f = 0; f < 4; f++) { const cx = f * 256 + 128, down = f === 3, N = down ? 520 : 1050, bx = (t) => cx + Math.sin(t * 2.4 + f) * 9;
    for (let i = 0; i < N; i++) { const t = Math.pow(r(), down ? 1.3 : 0.9), side = r() < 0.5 ? -1 : 1, y0 = H - 26 - t * (H - (down ? 190 : 90)), env = down ? 0.8 : Math.min(1, 0.42 + t * 1.1) * (t > 0.82 ? 1 - (t - 0.82) * 1.9 : 1), L = (down ? 84 : 112) * env * (0.42 + r() * 0.62), up = (down ? 0.9 : 0.55) + r() * 0.5, droop = 0.2 + r() * 0.9;
      const x0 = bx(t), x1 = x0 + side * L * 0.55, y1 = y0 - L * up * 0.8, x2 = x0 + side * L, y2 = y0 - L * up * (1 - droop * 0.75), v = 175 + r() * 80 | 0;
      g.strokeStyle = `rgba(${v},${v},${v},${0.22 + r() * 0.3})`; g.lineWidth = 0.7 + r() * 1.0; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1, y1, x2, y2); g.stroke();
      for (let k = 0; k < 7; k++) { const q = 0.25 + r() * 0.75, X = (1 - q) * (1 - q) * x0 + 2 * q * (1 - q) * x1 + q * q * x2, Y = (1 - q) * (1 - q) * y0 + 2 * q * (1 - q) * y1 + q * q * y2, a = r() * 6.28, l = 3 + r() * 8; g.lineWidth = 0.6; g.strokeStyle = `rgba(${v},${v},${v},0.28)`; g.beginPath(); g.moveTo(X, Y); g.lineTo(X + Math.cos(a) * l, Y + Math.sin(a) * l); g.stroke(); } }
    g.strokeStyle = 'rgba(232,222,200,1)'; g.lineWidth = down ? 2 : 3.2; g.beginPath(); g.moveTo(bx(0), H - 6); for (let t = 0; t <= (down ? 0.35 : 0.86); t += 0.04) g.lineTo(bx(t), H - 6 - t * (H - 70)); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function createFeathers(ctx) {
  const MAX = { low: 40, medium: 90, high: 180, ultra: 260 }[ctx.quality] || 180, SEG = 9, pos = [], uv = [], nor = [], idx = [];
  for (let i = 0; i <= SEG; i++) { const t = i / SEG, a = t * 1.15, y = Math.sin(a) / 1.15, z = (1 - Math.cos(a)) / 1.15 * 1.1; for (const s of [-1, 0, 1]) { pos.push(s * 0.25, y - 0.45, z + s * s * 0.05); nor.push(s * -0.3, -Math.sin(a), Math.cos(a)); uv.push((s * 0.5 + 0.5) * 0.25, t); } }
  for (let i = 0; i < SEG; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k; idx.push(a, a + 1, a + 4, a, a + 4, a + 3); }
  const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); cell.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aCell', cell);
  // Two passes over the same instances. In the air: soft barbs only, blended. A solid core would write depth, and the pipeline would then move it like ground at that
  // depth: temporal AA cannot follow, and the edge breaks into hard steps. Only a feather that lies still gets the core (it also throws every shadow).
  const base = { map: plumeTexture(), side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }, mat = new THREE.MeshStandardMaterial({ ...base, alphaTest: 0.5 }), soft = new THREE.MeshStandardMaterial({ ...base, transparent: true, depthWrite: false, alphaTest: 0.02 });
  for (const mt of [mat, soft]) { mt.onBeforeCompile = (s) => { s.uniforms.uFxSun = ctx.uniforms.uSunColor; s.uniforms.uFxDir = ctx.uniforms.uSunDir;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aCell; varying vec2 vFx; // cell | lies on the ground, visibility').replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv.x += aCell.x * 0.25;\n#endif\nvFx = aCell.yz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uFxSun, uFxDir; varying vec2 vFx;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 L = normalize((viewMatrix * vec4(uFxDir, 0.0)).xyz); float tr = max(-dot(normal, L), 0.0), fw = pow(max(dot(normalize(-vViewPosition), L), 0.0), 4.0); totalEmissiveRadiance += (diffuseColor.rgb + 0.015) * uFxSun * 0.3183 * (tr * 0.75 + fw * 1.1) * mix(1.25, 0.75, diffuseColor.a); } // light through the barbs`)
      .replace('#include <alphatest_fragment>', mt === soft ? 'diffuseColor.a = smoothstep(0.03, 0.85, diffuseColor.a) * 0.96 * vFx.y * smoothstep(1.0, 2.5, length(vViewPosition));\n#include <alphatest_fragment>' : 'if (vFx.x < 0.5) discard;\n#include <alphatest_fragment>'); };
    mt.customProgramCacheKey = () => (mt === soft ? 'fx-feather-soft2' : 'fx-feather2'); ctx.patchMaterial(mt); }
  const mesh = new THREE.InstancedMesh(geo, mat, MAX); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.setColorAt(0, new THREE.Color(1, 1, 1)); ctx.scene.add(mesh);
  const fringe = new THREE.InstancedMesh(geo, soft, MAX); fringe.instanceMatrix = mesh.instanceMatrix; fringe.instanceColor = mesh.instanceColor; fringe.frustumCulled = false; fringe.receiveShadow = true; fringe.count = 0; fringe.visible = false; ctx.scene.add(fringe);
  const F = []; for (let i = 0; i < MAX; i++) F.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 0.3, t: 0, life: 9, ph: 0, cell: 0, vis: 1, land: false, col: new THREE.Color(), g: 0 }); let head = 0, live = 0;
  const M = new THREE.Matrix4(), S = new THREE.Vector3(), dq = new THREE.Quaternion(), ax = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1), n = {}, fl = new THREE.Quaternion(), col = new THREE.Color(), dust = new THREE.Color(0.55, 0.40, 0.27), rnd = (a, b) => a + Math.random() * (b - a);
  return {
    mesh,
    burst(x, y, z, vx, vz, breed, count, power) { const b = breedById(breed).colors;
      for (let i = 0; i < count; i++) { const f = F[head]; head = (head + 1) % MAX; f.on = true; f.land = false; f.t = 0; f.life = rnd(10, 16); f.ph = Math.random() * 6.28; const plume = Math.random() < 0.42; f.cell = plume ? (Math.random() * 3) | 0 : 3; f.s = plume ? rnd(0.17, 0.42) : rnd(0.07, 0.15); f.vis = 1;
        const a = Math.random() * 6.283, e = rnd(0.2, 1.3), sp = rnd(1.2, 5.2) * (0.6 + power); f.p.set(x + rnd(-0.25, 0.25), y + rnd(-0.2, 0.25), z + rnd(-0.25, 0.25)); f.v.set(vx * 0.72 + Math.cos(a) * sp * Math.cos(e), Math.sin(e) * sp, vz * 0.72 + Math.sin(a) * sp * Math.cos(e)); f.w.set(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)); f.q.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
        f.col.set(Math.random() < (plume ? 0.5 : 0.22) ? b.plume : b.body).multiplyScalar(rnd(0.8, 1.15)).lerp(dust, rnd(0.03, 0.16)); f.g = ctx.heights.heightAt(f.p.x, f.p.z); } },
    update(dt, wind) { let k = 0, big = 0; live = 0; const e = ctx.camera.position;
      for (let i = 0; i < MAX; i++) { const f = F[i]; if (!f.on) continue; f.t += dt; if (f.t > f.life) { f.on = false; continue; }
        if (!f.land) { const kd = 1 - Math.exp(-dt * (f.t < 0.12 ? 0.8 : f.s > 0.18 ? 2.6 : 3.4)), sway = Math.sin(f.t * 4.2 + f.ph), sw2 = Math.cos(f.t * 3.3 + f.ph * 1.7), term = f.s > 0.18 ? -0.95 : -0.62;
          f.v.x += (wind.x * 0.8 + sway * 0.8 - f.v.x) * kd; f.v.z += (wind.z * 0.8 + sw2 * 0.8 - f.v.z) * kd; f.v.y += (term - 0.35 * Math.abs(sway) + 0.25 - f.v.y) * kd; f.p.addScaledVector(f.v, dt); f.w.multiplyScalar(Math.exp(-dt * 1.3)); f.w.x += sway * dt * 14; f.w.z += sw2 * dt * 9; const l = f.w.length(); if (l > 1e-4) f.q.premultiply(dq.setFromAxisAngle(ax.copy(f.w).divideScalar(l), l * dt));
          if (((i + (f.t * 60 | 0)) & 7) === 0) f.g = ctx.heights.heightAt(f.p.x, f.p.z); if (f.p.y < f.g + 0.05) { f.land = true; f.lt = 0; f.p.y = f.g + 0.02; ctx.heights.normalAt(f.p.x, f.p.z, n); ax.set(n.x, n.y, n.z); f.tq = (f.tq || new THREE.Quaternion()).setFromUnitVectors(up, ax).multiply(fl.setFromAxisAngle(up, f.ph)); } }
        else { f.lt += dt; f.q.slerp(f.tq, 1 - Math.exp(-dt * 7)); if (f.lt < 1.6) { const j = Math.exp(-f.lt * 2.5); f.p.x += wind.x * 0.25 * j * dt; f.p.z += wind.z * 0.25 * j * dt; } }
        const fade = Math.min(1, (f.life - f.t) / 1.2), s = f.s * fade; M.compose(f.p, f.q, S.set(s * 0.9, s, s * (f.land ? 0.25 : 1))); mesh.setMatrixAt(k, M); mesh.setColorAt(k, col.copy(f.col)); const d = Math.hypot(f.p.x - e.x, f.p.y - e.y, f.p.z - e.z), near = f.s > d * 0.075 && !f.land; if (near) big++; f.vis += ((near && big > 4 ? 0 : 1) - f.vis) * Math.min(1, dt * 8); cell.setXYZ(k, f.cell, f.land ? 1 : 0, f.vis); k++; } // at most four large ones in view
      mesh.count = fringe.count = k; live = k; mesh.visible = fringe.visible = k > 0; if (k) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; cell.needsUpdate = true; } },
    reset() { for (const f of F) f.on = false; mesh.count = fringe.count = 0; }, get live() { return live; },
  };
}
