// Palms and park trees for Cape Town, built in code (no scan was available): date palm, tall fan palm, umbrella pine, round coastal tree.
// Every maker returns [LOD0, LOD1] with position, normal, uv and color (r = crown shade, g = leaf, b = sway), standing on y = 0. One painted texture for all.
import * as THREE from 'three';
import { mulberry32, smoothstep, lerp } from '../../../shared/rng.js';
// --- texture, 1024 x 1024. u 0..0.25 palm trunk, 0.25..0.5 tree bark, 0.5..1: v 0..0.5 needle spray, 0.5..0.94 leaf spray, 0.95..0.97 dry leaflet, 0.98..1 green leaflet
export function plantTexture() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), r = mulberry32(77), rgb = (a, f = 1) => `rgb(${a.map((v) => Math.max(0, Math.min(255, v * f)) | 0)})`;
  g.fillStyle = rgb([104, 88, 70]); g.fillRect(0, 0, 256, S); // rings with old leaf scars
  for (let y = 0; y < S; y += 30) for (let k = 0; k < 7; k++) { const x = ((k + ((y / 30) & 1) * 0.5) / 7) * 256, h = 0.72 + r() * 0.5; for (const o of [-256, 0, 256]) { g.fillStyle = rgb([128, 110, 88], h); g.beginPath(); g.moveTo(x + o - 19, y + 13); g.lineTo(x + o, y - 1); g.lineTo(x + o + 19, y + 13); g.lineTo(x + o, y + 25); g.fill(); g.strokeStyle = 'rgba(38,29,22,0.75)'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(x + o - 20, y + 13); g.lineTo(x + o, y + 27); g.lineTo(x + o + 20, y + 13); g.stroke(); } }
  for (let i = 0; i < 2600; i++) { g.fillStyle = rgb(r() < 0.5 ? [60, 48, 38] : [160, 144, 120], 1).replace('rgb', 'rgba').replace(')', ',0.35)'); g.fillRect(r() * 256, r() * S, 1 + r() * 2, 3 + r() * 14); }
  g.fillStyle = rgb([82, 70, 58]); g.fillRect(256, 0, 256, S); for (let i = 0; i < 1500; i++) { const x = 256 + r() * 250, y = r() * S; g.fillStyle = r() < 0.5 ? 'rgba(34,27,22,0.55)' : 'rgba(142,122,100,0.5)'; g.fillRect(x, y, 2 + r() * 5, 14 + r() * 54); }
  const spray = (x0, y0, w, h, n, draw) => { g.save(); g.beginPath(); g.rect(x0 + 3, y0 + 3, w - 6, h - 6); g.clip(); for (let i = 0; i < n; i++) draw(x0 + w / 2, y0 + h / 2, Math.min(w, h) / 2, i / n); g.restore(); };
  g.lineCap = 'round';
  spray(512, 0, 512, 512, 21, (cx, cy, R, t) => { const a = r() * 6.283, d = Math.sqrt(r()) * R * 0.62, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; for (let k = 0; k < 46; k++) { const b = r() * 6.283, l = R * (0.16 + r() * 0.16), q = 0.55 + 0.5 * t + r() * 0.25; g.strokeStyle = rgb([70, 88, 42], q); g.lineWidth = 3.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); g.stroke(); } });
  spray(512, 512, 512, 450, 88, (cx, cy, R, t) => { const a = r() * 6.283, d = Math.sqrt(r()) * R * 0.86, x = cx + Math.cos(a) * d * 1.08, y = cy + Math.sin(a) * d, b = r() * 6.283, l = R * (0.10 + r() * 0.07); g.save(); g.translate(x, y); g.rotate(b); g.fillStyle = rgb(r() < 0.12 ? [128, 122, 62] : [72, 88, 44], 0.5 + 0.62 * t + r() * 0.2); g.beginPath(); g.ellipse(0, 0, l, l * 0.42, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(180,190,120,0.35)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore(); });
  const strip = (y, h, a, b) => { for (let x = 512; x < S; x += 2) { const t = (x - 512) / 512, f = 0.86 + r() * 0.28; g.fillStyle = rgb(a.map((v, i) => lerp(v, b[i], t)), f); g.fillRect(x, y, 2, h); } }; strip(966, 28, [132, 104, 66], [168, 140, 96]); strip(996, 28, [62, 80, 34], [112, 126, 58]);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; return t;
}
const GREEN = 1010 / 1024, DRY = 980 / 1024, V3 = THREE.Vector3;
class Build {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  v(p, n, u, v, ao, leaf, sway) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u, v); this.c.push(ao * 255, leaf * 255, sway * 255, 255); return this.p.length / 3 - 1; }
  tube(pts, rad, seg, u0, u1, vPer, ao = () => 1, sway = () => 0) { // pts: V3 list, rad: function of 0..1
    const N = pts.length, b = this.p.length / 3, d = new V3(), a = new V3(), e = new V3(); let len = 0; for (let k = 0; k < N; k++) { d.subVectors(pts[Math.min(N - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize(); a.set(1, 0, 0.01).addScaledVector(d, -d.x).normalize(); e.crossVectors(d, a); if (k) len += pts[k].distanceTo(pts[k - 1]); const t = k / (N - 1), R = rad(t);
      for (let s = 0; s <= seg; s++) { const w = (s / seg) * 6.2832, n = a.clone().multiplyScalar(Math.cos(w)).addScaledVector(e, Math.sin(w)); this.v(pts[k].clone().addScaledVector(n, R), n, lerp(u0, u1, Math.abs(((s / seg) * 2) % 2 - 1) * 0.96 + 0.02), (len / vPer) % 1 === 0 && k ? 0.999 : Math.min(0.999, (len / vPer)), ao(t), 0, sway(t)); } }
    for (let k = 0; k + 1 < N; k++) for (let s = 0; s < seg; s++) { const q = b + k * (seg + 1) + s; this.i.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1); }
  }
  blade(o, d, side, w, len, vv, ao, droop, two) { // one narrow leaflet, 1 or 3 triangles
    const m = o.clone().addScaledVector(d, len * 0.5), t = o.clone().addScaledVector(d, len); m.y -= droop * len * 0.12; t.y -= droop * len * 0.5; const n = new V3().crossVectors(side, d).normalize(); if (n.y < 0) n.negate();
    const a = this.v(o.clone().addScaledVector(side, -w * 0.5), n, 0.51, vv, ao * 0.75, 1, 0.6), b = this.v(o.clone().addScaledVector(side, w * 0.5), n, 0.55, vv, ao * 0.75, 1, 0.6), e = this.v(t, n, 0.98, vv, ao, 1, 1); if (!two) { this.i.push(a, b, e); return; }
    const f = this.v(m.clone().addScaledVector(side, -w * 0.5), n, 0.72, vv, ao, 1, 0.8), h = this.v(m.clone().addScaledVector(side, w * 0.5), n, 0.76, vv, ao, 1, 0.8); this.i.push(a, b, f, b, h, f, f, h, e);
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.u), 2)); g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.c, (v) => Math.max(0, Math.min(255, v))), 4, true)); g.setIndex(this.i); return g; }
}
function trunk(B, H, r0, r1, lean, seg, rings, foot) { const pts = []; for (let k = 0; k <= rings; k++) { const t = k / rings; pts.push(new V3(lean * t * t * H, t * H - 0.12 * (1 - t), 0.25 * lean * Math.sin(t * 3) * H * 0.3)); } B.tube(pts, (t) => lerp(r0, r1, t) + foot * Math.exp(-t * H * 2.2), seg, 0, 0.25, 4.2, (t) => 0.55 + 0.45 * smoothstep(0, 0.04, t) - 0.45 * smoothstep(0.88, 1, t), () => 0); return pts[rings]; }
// Canary date palm: thick trunk, a full ball of feather leaves, some dry ones hanging under it
export function datePalm(seed, H) {
  return [0, 1].map((lod) => { const B = new Build(), r = mulberry32(seed), top = trunk(B, H, 0.27, 0.23, 0.03, lod ? 6 : 12, lod ? 4 : 14, 0.12), c = top.clone(); B.tube([-0.55, -0.25, 0.1, 0.42].map((y) => c.clone().add(new V3(0, y, 0))), (t) => 0.24 + 0.17 * Math.sin(t * 3.0), lod ? 6 : 10, 0, 0.25, 1.4, () => 0.5);
    const F = 58, pairs = lod ? 13 : 36; for (let f = 0; f < F; f++) { const q = f / F, dry = f >= F - 9, az = f * 2.39996 + r() * 0.3, el = dry ? -0.95 - r() * 0.4 : lerp(1.42, -0.42, Math.pow(q / 0.85, 0.85)) + (r() - 0.5) * 0.14, L = (dry ? 1.9 : 2.9) * (0.85 + r() * 0.25) * lerp(0.75, 1, smoothstep(0, 0.25, q)), S = lod ? 5 : 9, pts = [], dir = new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), p = c.clone().addScaledVector(new V3(Math.cos(az), 0, Math.sin(az)), 0.2); p.y += 0.25 - q * 0.45;
      for (let s = 0; s <= S; s++) { pts.push(p.clone()); p.addScaledVector(dir, L / S); dir.y -= (dry ? 0.35 : 1.15) / S * (0.6 + s / S); dir.normalize(); }
      const side = new V3(-Math.sin(az), 0, Math.cos(az)), ao = dry ? 0.45 : lerp(0.72, 1, 1 - q * 0.8), at = (t) => { const k = Math.min(S - 1, Math.floor(t * S)), w = t * S - k; return [pts[k].clone().lerp(pts[k + 1], w), pts[k + 1].clone().sub(pts[k]).normalize()]; };
      if (!lod || f % 2 === 0) for (let s = 0; s < S; s++) B.blade(pts[s], pts[s + 1].clone().sub(pts[s]).normalize(), side, 0.035 * (1 - s / S * 0.7) * (lod ? 1.8 : 1), (L / S) * 1.15, DRY, ao * 0.9, 0, false);
      for (let k = 0; k < pairs; k++) { const t = 0.13 + 0.86 * (k + r() * 0.5) / pairs, [o, d] = at(t), up = new V3().crossVectors(d, side).normalize(); if (up.y < 0 && !dry) up.negate(); const len = 0.52 * Math.pow(Math.sin(Math.min(1, t * 0.92 + 0.12) * 2.75), 0.7) * (dry ? 0.8 : 1);
        for (const e of [-1, 1]) { const v = d.clone().multiplyScalar(0.62).addScaledVector(side, e * 0.78).addScaledVector(up, 0.30 + (r() - 0.5) * 0.25).normalize(), wd = d.clone().addScaledVector(v, -d.dot(v)).normalize(); B.blade(o, v, wd, lod ? 0.095 : 0.036, len * (0.9 + r() * 0.2), dry ? DRY : GREEN, ao * (0.82 + 0.18 * t), 0.35, false); } } }
    return B.geo(); });
}
// Washingtonia: tall and thin, round head of fan leaves over a dry skirt
export function fanPalm(seed, H) {
  return [0, 1].map((lod) => { const B = new Build(), r = mulberry32(seed), c = trunk(B, H, 0.20, 0.13, 0.05, lod ? 5 : 10, lod ? 5 : 16, 0.16), F = 44, ribs = lod ? 9 : 20;
    for (let f = 0; f < F; f++) { const q = f / F, dry = q > 0.68, az = f * 2.39996 + r() * 0.4, el = dry ? -1.0 - r() * 0.38 : lerp(1.35, -0.55, Math.pow(q / 0.68, 0.9)) + (r() - 0.5) * 0.2, d = new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), side = new V3(-Math.sin(az), 0, Math.cos(az)), up = new V3().crossVectors(d, side).normalize(); if (up.y < 0) up.negate();
      const o = c.clone(); o.y -= dry ? 0.1 + r() * 0.95 : 0; const st = dry ? 0.35 : 0.62 + r() * 0.3, hub = o.clone().addScaledVector(d, st), ao = dry ? 0.5 : lerp(1, 0.7, q); hub.y -= 0.08; B.blade(o, d, side, 0.05, st * 1.1, dry ? DRY : GREEN, ao * 0.7, 0.1, false);
      const R = (dry ? 0.62 : 0.78) * (0.9 + r() * 0.2); for (let k = 0; k < ribs; k++) { const a = ((k + 0.5) / ribs - 0.5) * (dry ? 2.2 : 3.6), v = d.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).addScaledVector(up, 0.12 + 0.1 * Math.abs(Math.sin(a))).normalize(), wd = d.clone().multiplyScalar(-Math.sin(a)).addScaledVector(side, Math.cos(a)); B.blade(hub, v, wd, (lod ? 0.26 : 0.125) * R, R * (1 - 0.18 * Math.abs(a) / 1.8) * (0.9 + r() * 0.2), dry ? DRY : GREEN, ao, dry ? 0.2 : 0.7, !lod); } }
    return B.geo(); });
}
// Tree of leaf sprays on a real branch frame. o: { H, crownY, rx, ry, blobs, cards, size, needle, trunkR, leanX }
export function sprayTree(seed, o) {
  return [0, 1].map((lod) => { const B = new Build(), r = mulberry32(seed), C = new V3(o.lean * o.H, o.crownY, 0), fork = new V3(o.lean * o.H * 0.45, o.fork, 0.1), blobs = [];
    for (let k = 0; k < o.blobs; k++) { const a = k * 2.39996 + r() * 0.5, z = 1 - 2 * (k + 0.5) / o.blobs, h = Math.sqrt(1 - z * z * 0.8), R = 0.52 + r() * 0.40; blobs.push({ p: new V3(C.x + Math.cos(a) * h * o.rx * R, C.y + Math.max(o.flat ? -0.35 : -0.75, z) * o.ry * R, C.z + Math.sin(a) * h * o.rx * R), r: o.blob * (0.55 + r() * 0.75) }); }
    B.tube([new V3(0, -0.15, 0), new V3(0.03, o.fork * 0.35, 0.04), new V3(fork.x * 0.6, o.fork * 0.7, 0), fork], (t) => lerp(o.trunkR, o.trunkR * 0.72, t) + o.trunkR * 0.7 * Math.exp(-t * 9), lod ? 6 : 10, 0.25, 0.5, 5, (t) => 0.5 + 0.4 * Math.sin(t * 2.6));
    for (const [k, b] of blobs.entries()) { if (lod && k % 2) continue; const m = fork.clone().lerp(b.p, 0.5); m.y += (b.p.y - fork.y) * 0.10; m.x += (r() - 0.5) * 0.5; m.z += (r() - 0.5) * 0.5; B.tube([fork.clone().add(new V3(0, -0.1, 0)), m, b.p], (t) => o.trunkR * lerp(0.42, 0.1, t), lod ? 3 : 6, 0.25, 0.5, 5, (t) => 0.55 - 0.2 * t); }
    const N = lod ? Math.round(o.cards * 0.42) : o.cards, sz = o.size * (lod ? 1.5 : 1), low = C.y - o.ry, v0 = o.needle ? 0.006 : 0.506, v1 = o.needle ? 0.494 : 0.934;
    for (const b of blobs) for (let k = 0; k < N; k++) { const a = r() * 6.283, z = r() * 2 - 1, h = Math.sqrt(1 - z * z), R = b.r * (0.45 + 0.5 * Math.sqrt(r()) + 0.42 * Math.pow(r(), 5)), n = new V3(Math.cos(a) * h, z * 0.75 + 0.12, Math.sin(a) * h), p = b.p.clone().addScaledVector(n, R); if (o.flat && p.y < C.y - o.ry * 0.5) p.y = C.y - o.ry * (0.35 + r() * 0.2);
      const fn = n.clone().normalize().add(new V3(r() - 0.5, r() - 0.2, r() - 0.5).multiplyScalar(0.9)).normalize(), s = new V3(r() - 0.5, r() - 0.5, r() - 0.5).cross(fn).normalize().multiplyScalar(sz * (0.7 + r() * 0.6) * 0.5), t = new V3().crossVectors(fn, s), dn = p.clone().sub(C), out = Math.min(1, Math.hypot(dn.x / o.rx, dn.y / o.ry, dn.z / o.rx)), ao = lerp(0.35, 1, smoothstep(0.35, 0.95, out)) * lerp(0.55, 1, smoothstep(low, C.y + o.ry * 0.4, p.y)), nn = dn.normalize().multiplyScalar(0.55).add(n).normalize();
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => B.v(p.clone().addScaledVector(s, x).addScaledVector(t, y).addScaledVector(fn, -0.12 * sz * Math.abs(x + y) * 0.5), nn, x < 0 ? 0.506 : 0.994, y < 0 ? v0 : v1, ao, 1, 0.55)); B.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
    return B.geo(); });
}
