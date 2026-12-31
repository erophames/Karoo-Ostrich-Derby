// Wild ostriches in the veld that come to watch the race. Only for the eye: no collision, no footprints, never in frame.racers.
// The few nearest ones in view are full animated birds from a small pool. The rest are instanced still poses.
import * as THREE from 'three'; import { mulberry32, smoothstep, clamp } from '../../shared/rng.js'; import { SEED } from '../../shared/config.js'; import { TYPES, CELL, gladeSites, fenceOff } from './species.js'; import { KOPPIES } from '../../shared/heights.js';
const COUNT = { low: 20, medium: 44, high: 54, ultra: 55 }, POOL = { low: [1, 1, 0], medium: [2, 2, 1], high: [4, 3, 1], ultra: [5, 6, 2] }, BREEDS = [['swartberg', 'rooinek', 'swartberg', 'bloubul', 'swartberg'], ['vaalhen', 'stoffel', 'vaalhen', 'vaalhen', 'stoffel', 'vaalhen'], ['vaalhen', 'stoffel']];
const POSES = ['stand', 'alert', 'graze', 'preen', 'excited', 'run0', 'run1', 'run2', 'run3'], TAU = Math.PI * 2, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), COCK = 0, YOUNG = 2;
export function createSpectators(ctx) {
  const { track } = ctx, H = ctx.heights.heightAt, group = new THREE.Group(); group.name = 'spectators'; ctx.scene.add(group);
  const shot = new URLSearchParams(location.search).has('shot'), base = shot ? SEED : SEED ^ (Date.now() & 0xffffff), total = COUNT[ctx.quality] || COUNT.high, farShadow = ctx.quality !== 'low';
  let S = null, race = 0, birds = [], herds = [], slots = [], far = [], tick = 0, wasRace = false, lastT = 0, rnd = mulberry32(base); const q = {}, sm = {}, nrm = { x: 0, y: 1, z: 0 }, half = (s) => track.sample(s, sm).width / 2, P = (s, lat) => { const p = track.sample(s, sm); return [p.x + Math.cos(p.yaw) * lat, p.z - Math.sin(p.yaw) * lat]; };
  // --- where a bird may be. Everything solid that the scatter placed is known per cell
  const big = new Map(); let cellAt = null, yards = null;
  const solids = (cx, cz) => { const key = cx * 4096 + cz; let l = big.get(key); if (l) return l; l = []; big.set(key, l); cellAt ||= new Map((ctx.systems.scatter?.cells || []).map((c) => [Math.floor(c.x / CELL) * 4096 + Math.floor(c.z / CELL), c])); const c = cellAt.get(key); if (c) for (const r of c.runs) { const T = TYPES[r.t]; for (let i = r.s; i < r.e; i++) { const R = T.r * c.A[i * 4 + 3]; if (R > 0.33) l.push(c.A[i * 4], c.A[i * 4 + 2], R); } } return l; };
  const around = (x, z, m, f) => { for (let a = Math.floor((x - m) / CELL); a <= Math.floor((x + m) / CELL); a++) for (let b = Math.floor((z - m) / CELL); b <= Math.floor((z + m) / CELL); b++) { const l = solids(a, b); for (let i = 0; i < l.length; i += 3) { const dx = l[i] - x, dz = l[i + 1] - z; if (Math.abs(dx) < m + l[i + 2] && Math.abs(dz) < m + l[i + 2] && f(dx, dz, l[i + 2])) return true; } } return false; };
  const limit = (o) => { const s = o.s > track.length / 2 ? o.s - track.length : o.s, w = o.width / 2; return o.lateral < 0 ? w + 0.9 + fenceOff(o.s, -1) : s > -156 && s < 336 ? w + 0.9 + fenceOff(s, 1) : w + 6; }; // just behind the fence where there is one
  const offRoad = (x, z) => { track.project(x, z, q, 70); return q.dist === Infinity || Math.abs(q.lateral) > limit(q); };
  function free(x, z) {
    if (!offRoad(x, z)) return false; yards ||= [[-118, 40, 24], [...P(118, -(half(118) + 24)), 11], [...P(1180, -(half(1180) + 38)), 11]].map((y) => y.flat()); for (const [a, b, r] of yards) if ((x - a) ** 2 + (z - b) ** 2 < r * r) return false;
    const t = Math.round((z + 640) / 52) * 52 - 640, px = -34 + 26 * Math.sin(t / 420) - Math.max(0, t - 60) * 0.10; if (Math.hypot(x - px, z - t) < 1.6) return false; ctx.heights.normalAt(x, z, nrm); const n = nrm.y ?? 1; if (n < 0.972) return false;
    return !around(x, z, 1.2, (dx, dz, R) => dx * dx + dz * dz < (R * 0.85 + 0.5) ** 2);
  }
  // --- who stands where
  function gather(x, z, n, o = {}) { // a loose group around x, z. Returns how many found a place
    const spread = o.spread ?? 2.2 + Math.sqrt(n) * 2.6, h = { x, z, list: [], alert: 0, near: 1e9, seen: null, t: 0 }, face = rnd() * TAU, line = o.along !== undefined, dir = line ? track.sample((o.along + track.length) % track.length, sm).yaw : 0, wide = line ? 0.6 : 1, long = line ? 1.5 : 1;
    for (let i = 0; i < n; i++) for (let k = 0; k < 40; k++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * spread * (1 + k * 0.03), lx = Math.sin(a) * r * wide, lz = Math.cos(a) * r * long, bx = x + Math.cos(dir) * lx + Math.sin(dir) * lz, bz = z - Math.sin(dir) * lx + Math.cos(dir) * lz; if (h.list.some((b) => (b.x - bx) ** 2 + (b.z - bz) ** 2 < 2.1 ** 2) || !free(bx, bz)) continue;
      const kind = n > 3 && i > 1 && rnd() < 0.2 ? YOUNG : i === 0 || rnd() < 0.5 ? COCK : 1, u = rnd();
      const b = { kind, h, x: bx, z: bz, y: H(bx, bz), yaw: face + (rnd() - 0.5) * 3.4, speed: 0, vx: 0, vy: 0, vz: 0, stride: rnd(), lean: 0, grounded: true, anim: 'run', animT: rnd() * 9, steer: 0, stamina: 1, health: 1, lookAt: null, graze: 0, excite: 0, preen: 0,
        size: (kind === YOUNG ? 0.64 : kind === COCK ? 1.0 : 0.94) * (0.97 + rnd() * 0.06), tint: 0.84 + rnd() * 0.2, mood: u < 0.30 ? 'calm' : u < 0.86 ? 'eager' : 'shy', state: 'idle', t: rnd() * 7, idle: '', ty: 0, tv: 0, left: 0, hop: -1, react: 0.1 + rnd() * 1.1, wait: 0, target: null, retarget: 0, slot: null, phase: rnd() * 9 | 0, L: { x: 0, y: 0, z: 0 }, late: 0, lane: 1.2 + rnd() * 3.5 };
      b.ty = b.yaw; choose(b); b.graze = b.gz; b.preen = b.pz; h.list.push(b); birds.push(b); break; }
    if (h.list.length) herds.push(h); return h.list.length;
  }
  // Most groups stand in the clearings by the fence, where they see and are seen. The course has more of these than there are birds:
  // a group that the camera has left well behind goes to the next empty clearing far ahead, never in sight.
  const G = gladeSites(track); let picks = [], camS = 0, clock = 0;
  const ahead = (s, from) => { let d = (s - from) % track.length; if (d < -track.length / 2) d += track.length; if (d > track.length / 2) d -= track.length; return d; };
  const leave = (h) => { for (const b of h.list) if (b.slot) { b.slot.bird = null; b.slot.actor.setVisible(false); b.slot = null; } herds = herds.filter((o) => o !== h); birds = birds.filter((b) => b.h !== h); };
  function fill(now) { // now: the whole view is new, places in sight are fine too
    const e = ctx.camera.position, far2 = (x, z, r) => (x - e.x) ** 2 + (z - e.z) ** 2 > r * r;
    for (const h of [...herds]) if (h.g && (now || (Math.abs(ahead(h.g.s, camS) - 270) > 360 && h.list.every((b) => !b.seen && far2(b.x, b.z, 85))))) leave(h);
    const next = picks.filter((p) => !herds.some((h) => h.g === p.g)).map((p) => [ahead(p.g.s, camS), p]).filter(([d, p]) => d > (now ? -60 : 0) && d < 640 && (now || far2(p.g.a[0], p.g.a[1], 230))).sort((a, b) => a[0] - b[0]);
    for (const [, p] of next) { const n = Math.min(p.n, total - birds.length); if (n < Math.min(3, p.n)) break; if (gather(...p.g.a, n, { spread: 2 + Math.sqrt(n) * 1.3, along: p.g.s })) herds[herds.length - 1].g = p.g; if (!now) break; }
  }
  function plant() {
    for (const s of slots) { s.bird = null; s.actor.setVisible(false); } birds = []; herds = []; rnd = mulberry32((base + race * 7919) >>> 0); const at = (s, lat, n, o) => { const [x, z] = P((s + track.length) % track.length, lat); return gather(x, z, n, o); }, few = total < 24;
    const first = few ? [2, 2, 3, 0] : [3, 3, 5, 4]; picks = first.map((n, i) => ({ g: G[i], n })).filter((p) => p.n); for (let i = 4 + (rnd() * 2 | 0); i < G.length; i += (rnd() < (G[i].s > 960 && G[i].s < 1120 ? 0.8 : 0.35) ? 1 : 2)) picks.push({ g: G[i], n: few ? 1 + (rnd() * 2.4 | 0) : [3, 4, 4, 5, 5, 6, 7][rnd() * 7 | 0] });
    // single birds or pairs on a rise, against the sky
    for (let k = 0; k < (few ? 1 : 2); k++) { let best = 0, bx = 0, bz = 0; for (let i = 0; i < 260; i++) { const K = KOPPIES[(rnd() * KOPPIES.length) | 0]; if (K[3] > 34 || K[2] > 200) continue; const a = rnd() * TAU, r = rnd() * K[2] * 1.05, x = K[0] + Math.sin(a) * r, z = K[1] + Math.cos(a) * r; track.project(x, z, q, 170); if (q.dist > 100 || herds.some((h) => Math.hypot(h.x - x, h.z - z) < 25)) continue; const rise = H(x, z) - H(...P(q.s, 0)), score = rise * (1.2 - q.dist / 110); if (score > best && free(x, z)) { best = score; bx = x; bz = z; } } if (best > 1.2 && birds.length < total) gather(bx, bz, rnd() < 0.6 ? 1 : 2, { spread: 3 }); }
    for (let k = 0; k < (few ? 0 : 1); k++) { const s = 300 + rnd() * track.length * 0.8, side = rnd() < 0.6 ? -1 : 1; at(s % track.length, side * (70 + rnd() * 70), Math.max(1, Math.min(4, total - birds.length)), { spread: 16 }); } // far away
    camS = 0; fill(true);
  }
  // --- what they do. Every bird has its own clock, nothing is shared but the sight of the pack
  function choose(b) { const u = rnd(); b.gz = b.pz = 0; b.tv = 0; if (u < 0.32) { b.idle = 'graze'; b.gz = 1; b.t = 2.5 + rnd() * 6; } else if (u < 0.66) { b.idle = 'look'; b.t = 2 + rnd() * 6; const a = b.yaw + (rnd() - 0.5) * 3, d = 25; b.L.x = b.x + Math.sin(a) * d; b.L.z = b.z + Math.cos(a) * d; b.L.y = b.y + 1 + rnd() * 3; } else if (u < 0.78) { b.idle = 'preen'; b.pz = 1; b.t = 3 + rnd() * 5; } else if (u < 0.90) { b.idle = 'walk'; b.tv = 0.7 + rnd() * 0.5; b.t = 2 + rnd() * 5; b.ty = Math.hypot(b.x - b.h.x, b.z - b.h.z) > 11 ? Math.atan2(b.h.x - b.x, b.h.z - b.z) + (rnd() - 0.5) : b.yaw + (rnd() - 0.5) * 2.4; } else { b.idle = 'stand'; b.t = 2 + rnd() * 5; } }
  function think(b, dt, runners) {
    const h = b.h; b.t -= dt; b.animT += dt; let look = false, gz = 0, pz = 0, ex = 0;
    if (b.state === 'idle') { if (h.near < 100) { b.wait += dt; if (b.wait > b.react) { b.state = 'watch'; b.tv = 0; b.retarget = 0; b.nerve = 32 + rnd() * 34; b.done = false; } } else b.wait = 0; if (b.state === 'idle') { if (b.t < 0) choose(b); gz = b.gz; pz = b.pz; look = b.idle === 'look'; } }
    if (b.state !== 'idle' && runners.length) { // eyes on one runner, now and then on another
      b.retarget -= dt; if (b.retarget < 0 || !b.target || !runners.includes(b.target)) { b.retarget = 1.4 + rnd() * 3; let best = 1e9; for (const r of runners) { const d = Math.hypot(r.x - b.x, r.z - b.z) * (0.7 + rnd() * 0.6); if (d < best) { best = d; b.target = r; } } } const r = b.target, k = 1 - Math.exp(-dt * 7); b.L.x += (r.x - b.L.x) * k; b.L.y += (r.y + 1.5 - b.L.y) * k; b.L.z += (r.z - b.L.z) * k; look = true;
      const to = Math.atan2(r.x - b.x, r.z - b.z), d = Math.hypot(r.x - b.x, r.z - b.z);
      if (b.state === 'watch') { b.tv = 0; if (Math.abs(wrap(to - b.yaw)) > 1.25) b.ty = to + (b.react - 1) * 0.4; if (!b.done && d < b.nerve + limitD(b)) { b.done = true; if (b.mood === 'eager') { b.state = 'cheer'; b.t = 1.4 + rnd() * 2.2; b.after = rnd() < 0.62; b.go = 26 + rnd() * 26; b.held = 0.35 + rnd() * 0.9; b.hopAt = rnd() * 0.5; b.flare = rnd() < 0.6 ? 0.8 : 0.3; } else if (b.mood === 'shy') { b.state = 'flee'; b.left = 14 + rnd() * 26; b.ty = to + Math.PI + (rnd() - 0.5) * 1.1; b.tv = 4.5 + rnd() * 4; } } if (h.near > 105) { b.late += dt; if (b.late > 1 + b.react * 4) { b.state = 'idle'; b.wait = 0; b.late = 0; choose(b); } } else b.late = 0; }
      else if (b.state === 'cheer') { ex = 1; b.hopAt -= dt; if (b.hopAt < 0 && b.hop < 0) { b.hop = 0; b.hopAt = 0.55 + rnd() * 1.2; b.hopH = 0.14 + rnd() * 0.22; } if (b.t < 0 || (b.after && (b.held -= dt) < 0 && d < b.go + limitD(b))) { b.state = b.after ? 'chase' : 'watch'; b.left = 60 + rnd() * 60; b.top = 12.5 + rnd() * 3.5; } }
      else if (b.state === 'chase') { track.project(b.x, b.z, q, 90); if (q.dist === Infinity) b.left = 0; else { const side = Math.sign(q.lateral), e = Math.abs(q.lateral) - limit(q); b.ty = q.yaw + side * clamp((b.lane - e) * 0.09, -0.35, 0.5); } b.tv = b.top * smoothstep(0, 12, b.left); ex = b.left > 18 ? b.flare : 0; if (b.left < 1.2) { b.state = 'watch'; b.tv = 0; } }
      else if (b.state === 'flee') { b.tv = Math.max(0, Math.min(b.tv, 1.5 + b.left * 0.8)); look = b.left < 8; if (b.left < 1) { b.state = 'watch'; b.tv = 0; } }
    } else if (b.state !== 'idle') { b.state = 'idle'; choose(b); }
    // hop
    if (b.hop >= 0) { b.hop += dt; const T = 2 * Math.sqrt(2 * b.hopH / 9.81); if (b.hop >= T) { b.hop = -1; b.vy = 0; } else b.vy = 9.81 * (T / 2 - b.hop); }
    // walk or run, round the bushes, never past the fence
    b.speed += clamp(b.tv - b.speed, -7 * dt, 7.5 * dt); if (b.speed < 0.02 && b.tv === 0) b.speed = 0; let ty = b.ty;
    if (b.speed > 0.05) { const sx = Math.sin(b.yaw), sz = Math.cos(b.yaw), ahead = 2 + b.speed * 0.55; let push = 0; around(b.x, b.z, ahead, (dx, dz, R) => { const f = dx * sx + dz * sz, l = dx * sz - dz * sx, w = R * 0.8 + 0.55; if (f > 0 && f < ahead + R && Math.abs(l) < w) push += (l > 0 ? -1 : 1) * (w - Math.abs(l)) / w * (1.6 - f / (ahead + R)); return false; }); ty += clamp(push * 1.5, -1.5, 1.5); }
    const turn = wrap(ty - b.yaw), rate = b.speed > 0.3 ? 1.6 + b.speed * 0.16 : 1.1; if (b.speed > 0.05 || Math.abs(turn) > 0.25 || b.turning) { const a = clamp(turn * 3, -rate, rate); b.yaw += a * dt; b.turning = Math.abs(turn) > 0.06; b.lean += (clamp(a * b.speed * 0.03, -0.6, 0.6) - b.lean) * Math.min(1, dt * 5); }
    if (b.speed > 0) { const nx = b.x + Math.sin(b.yaw) * b.speed * dt, nz = b.z + Math.cos(b.yaw) * b.speed * dt; if (offRoad(nx, nz)) { b.x = nx; b.z = nz; b.left -= b.speed * dt; } else { b.speed = 0; if (b.state === 'idle') choose(b); else if (b.state !== 'watch') { b.state = 'watch'; b.tv = 0; } b.ty = b.yaw + 1.2 * Math.sign(q.lateral || 1); } b.stride += b.speed / (1.5 + 0.34 * b.speed) * dt; b.ground = H(b.x, b.z); }
    b.ground ??= b.y; const air = b.hop >= 0 ? Math.max(0, Math.sqrt(2 * b.hopH * 9.81) * b.hop - 4.905 * b.hop * b.hop) : 0; b.y = b.ground + air; b.grounded = air < 0.015; b.vx = Math.sin(b.yaw) * b.speed; b.vz = Math.cos(b.yaw) * b.speed;
    const e = (v, to, r) => v + (to - v) * (1 - Math.exp(-dt * r)); b.graze = e(b.graze, gz, 2.2); b.preen = e(b.preen, pz, 2); b.excite = e(b.excite, ex, 5); b.lookAt = look ? b.L : null;
  }
  const limitD = (b) => { if (b.roadD === undefined) { track.project(b.x, b.z, q, 260); b.roadD = Math.min(90, q.dist === Infinity ? 90 : q.dist); } return b.roadD; };
  // --- drawing
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), view = new THREE.Matrix4(), sp = new THREE.Sphere(new THREE.Vector3(), 1.9), M = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), SC = new THREE.Vector3(), col = new THREE.Color();
  function setup() {
    S = ctx.systems.ostrich; (POOL[ctx.quality] || POOL.high).forEach((n, kind) => { for (let i = 0; i < n; i++) { const actor = S.create(BREEDS[kind][i], { number: 0, seed: 400 + kind * 37 + i * 11, wild: true, scale: kind === YOUNG ? 0.64 : kind === COCK ? 1 : 0.94 }); actor.setVisible(false); slots.push({ actor, kind, bird: null, acc: 0 }); } });
    const mat = S.farMaterial(), dep = S.farDepthMaterial?.(); for (const sex of ['cock', 'hen']) for (const pose of POSES) { const m = new THREE.InstancedMesh(S.farGeometry(pose, sex), mat, total); m.name = `spectators ${sex} ${pose}`; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, col.set(1, 1, 1)); m.count = 0; m.visible = false; m.matrixAutoUpdate = false; m.boundingSphere = new THREE.Sphere(); m.receiveShadow = true; m.castShadow = farShadow; if (dep) m.customDepthMaterial = dep; m.nS = m.n = 0; m.onBeforeShadow = () => { m.count = m.nS; }; m.onAfterShadow = () => { m.count = m.n; }; group.add(m); far.push(m); }
  }
  function draw(dt, f) {
    const cam = ctx.camera, e = cam.position, zoom = Math.tan(cam.fov * Math.PI / 360) / 0.466; cam.updateMatrixWorld(); view.copy(cam.matrixWorld).invert(); fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, view));
    for (const b of birds) { sp.center.set(b.x, b.y + 1.2, b.z); b.real = sp.center.distanceTo(e); b.d = b.real * zoom; b.seen = b.real < 700 && fr.intersectsSphere(sp); b.score = (b.seen ? 0 : 500) + b.d * (b.speed > 1 || b.excite > 0.3 ? 0.7 : 1) * (b.slot ? 0.82 : 1); }
    // the best birds get the real actors; far ones never need one
    for (let kind = 0; kind < 3; kind++) { const pool = slots.filter((s) => s.kind === kind), want = birds.filter((b) => b.kind === kind && b.seen && b.d < 95).sort((a, b) => a.score - b.score).slice(0, pool.length); for (const s of pool) if (s.bird && !want.includes(s.bird) && (s.bird.seen || want.some((b) => !b.slot))) { s.bird.slot = null; s.bird = null; s.actor.setVisible(false); }
      for (const b of want) if (!b.slot) { const s = pool.find((p) => !p.bird); if (!s) break; s.bird = b; b.slot = s; s.actor.reset(); s.fresh = true; s.acc = 0; } }
    for (const s of slots) { const b = s.bird; if (!b) continue; s.actor.setVisible(b.seen); if (!b.seen) { s.acc = Math.min(0.5, s.acc + dt); continue; } s.acc += dt; const every = b.d < 32 ? 1 : b.d < 60 ? 2 : 4; if (s.fresh || (tick + b.phase) % every === 0) { s.actor.setShadow?.(b.real < 75); s.actor.update(Math.min(0.5, s.acc), b, f); s.acc = 0; s.fresh = false; } }
    for (const m of far) m.n = m.nS = 0; const rest = birds.filter((b) => b.seen && !b.slot).sort((a, b) => a.real - b.real);
    for (const b of rest) { const pose = b.speed > 1.6 ? 5 + (((b.stride % 1) * 4) | 0) : b.excite > 0.45 ? 4 : b.graze > 0.5 ? 2 : b.preen > 0.5 ? 3 : b.state !== 'idle' ? 1 : 0, m = far[(b.kind === COCK ? 0 : POSES.length) + pose], i = m.n++; m.setMatrixAt(i, M.compose(V.set(b.x, b.y, b.z), Q4.setFromAxisAngle(UP, b.yaw), SC.setScalar(b.size))); m.setColorAt(i, col.setScalar(b.tint)); if (b.real < 120) m.nS = m.n; const s = m.boundingSphere; if (i === 0) { s.center.copy(V); s.center.y += 1.2; s.radius = 2.2; } else s.expandByPoint(V.setY(V.y + 1.2)); }
    for (const m of far) { m.count = m.n; m.visible = m.n > 0; if (m.n) { m.boundingSphere.radius += 2; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
  }
  return { group, get birds() { return birds; }, get herds() { return herds; }, get slots() { return slots; }, far,
    update(dt, f) {
      if (!S) { if (!ctx.systems.ostrich?.farGeometry || !ctx.systems.scatter?.cells) return; setup(); plant(); }
      const on = f?.mode === 'race'; if (on && (!wasRace || f.raceTime < lastT - 1)) { race++; plant(); } wasRace = on; lastT = f?.raceTime ?? 0; tick++;
      if ((clock += dt) > 0.3) { clock = 0; const e = ctx.camera.position; track.project(e.x, e.z, q, 120); if (q.dist !== Infinity) { const jump = Math.abs(ahead(q.s, camS)) > 120; camS = q.s; fill(jump); } }
      const runners = (f?.racers || []).filter((r) => r.speed > 3); for (const h of herds) { h.near = 1e9; for (const r of runners) h.near = Math.min(h.near, Math.hypot(r.x - h.x, r.z - h.z)); }
      if (dt > 0) for (const b of birds) { if (b.h.near > 140 && b.state === 'idle' && !b.seen) { b.sleep = (b.sleep || 0) + dt; if (b.sleep < 0.5) continue; think(b, b.sleep, runners); b.sleep = 0; } else think(b, dt, runners); } // out of sight and out of reach: half a second at a time
      draw(dt, f);
    },
    dispose() { for (const s of slots) s.actor.dispose(); ctx.scene.remove(group); } };
}
