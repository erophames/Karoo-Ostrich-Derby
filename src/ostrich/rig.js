// Procedural ostrich animation. Solves every bone each frame, relative to the racer position, in world axes.
// Feet: planted in world space from touch-down to toe-off, phase from racer.stride, so they never skate and match the dust and sound.
import * as THREE from 'three';
import { strideLength } from '../../shared/config.js';
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, v3 = (a) => new V3(a[0], a[1], a[2]), PI = Math.PI;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, fract = (x) => x - Math.floor(x);
const pulse = (t, a, b, c, d) => ss(a, b, t) * (1 - ss(c, d, t)); // rises a..b, falls c..d
function keys(t, K, j) { // smooth curve through [t, v0, v1, ...] (Catmull-Rom)
  let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], h = b[0] - a[0], u = clamp((t - a[0]) / h), p = K[i - 1] || a, n = K[i + 2] || b;
  const m0 = (b[j] - p[j]) / Math.max(1e-4, b[0] - p[0]) * h, m1 = (n[j] - a[j]) / Math.max(1e-4, n[0] - a[0]) * h, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a[j] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b[j] + (u3 - u2) * m1;
}
const _x = new V3(), _y = new V3(), _z = new V3(), _m = new THREE.Matrix4();
function frameQuat(out, dir, right) { // orthonormal frame from a bone direction and a sideways hint
  _y.copy(dir).normalize(); _x.copy(right).addScaledVector(_y, -right.dot(_y)); if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0); _x.normalize(); _z.crossVectors(_x, _y); return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);

export function createRigShared(meta) {
  const J = {}; for (const k in meta.joints) J[k] = v3(meta.joints[k]); const neck = meta.neck.map(v3), id = Object.fromEntries(meta.bones.map((n, i) => [n, i])), inv = (d) => frameQuat(new Q4(), d, X).invert();
  const sub = (a, b) => new V3().subVectors(a, b), side = (S) => { const m = (p) => new V3(p.x * S, p.y, p.z), o = {}; for (const k in J) o[k] = m(J[k]); return o; };
  const L = side(1), R = side(-1), legs = [L, R].map((j) => ({ j, femur: inv(sub(j.knee, j.hip)), tibia: inv(sub(j.ankle, j.knee)), tarsus: inv(sub(j.mtp, j.ankle)), lf: sub(j.knee, j.hip).length(), lt: sub(j.ankle, j.knee).length(), lm: sub(j.mtp, j.ankle).length(), t3b: new V3(j.mtp.x - 0.014 * Math.sign(j.hip.x), 0.03, j.mtp.z + 0.1) }));
  const neckInv = [], neckLen = []; for (let i = 0; i < 10; i++) { const d = sub(neck[i + 1], neck[i]); neckLen.push(d.length()); neckInv.push(inv(d)); }
  return { J, neck, id, legs, neckInv, neckLen, count: meta.bones.length, eye: v3(meta.eye.c), eyeAxis: v3(meta.eye.axis) };
}

export class Rig {
  constructor(shared, seed, heights, wild = false, headK = 1) {
    this.S = shared; this.h = heights; this.m = new Float32Array(shared.count * 16); let a = (seed * 2654435761) >>> 0; this.rnd = () => { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return a / 4294967296; }; const R = (x, y) => x + (y - x) * this.rnd();
    this.v = { neckUp: R(-0.05, 0.06), neckFwd: R(-0.04, 0.05), crouch: R(0, 0.03), lift: R(0.9, 1.12), wing: R(0, 0.1), pace: R(-0.012, 0.012), track: R(0.9, 1.15), headP: R(-0.05, 0.08), beak: R(0.2, 1), phase: R(0, 20), left: this.rnd() < 0.5, sCurve: R(0.004, 0.034), sLat: R(-0.022, 0.022) }; this.wild = wild; this.headK = headK; this.graze = 0; this.exc = 0; this.pre = 0;
    if (wild) Object.assign(this.v, { neckUp: R(-0.17, 0.08), neckFwd: R(-0.07, 0.09), crouch: R(0, 0.045), headP: R(-0.06, 0.14), sCurve: R(0.0, 0.05) });
    this.legs = [0, 1].map((i) => ({ i, S: i ? -1 : 1, st: true, lock: new V3(), yaw: 0, lift: new V3(), n: new V3(0, 1, 0), foot: new V3(), idle: new V3(), idleYaw: 0, step: 1, from: new V3(), fromYaw: 0, mtp: new V3(), pad: new V3(), gy: 0, knee: new V3(), ankle: new V3() }));
    this.init = false; this.t = R(0, 50); this.y = 0; this.lag = new V3(); this.lagV = new V3(); this.pv = new V3(); this.pb = new V3(); this.head = new V3(); this.headV = new V3(); this.air = 0; this.lean = 0; this.acc = 0; this.pspeed = 0; this.w = { kick: 0, slam: 0, fall: 0, stumble: 0, vic: 0 }; this.wing = [0, 0]; this.wingV = [0, 0]; this.tail = [0, 0]; this.tailV = [0, 0]; this.blink = 0; this.nextBlink = R(3.5, 7); this.look = { y: 0, p: 0, ty: 0, tp: 0, next: 0 }; this.peck = 0; this.peckNext = R(6, 18); this.peckT = -1; this.yawRate = 0; this.pyaw = 0; this.kickLeg = 0; this.lastAnim = 'run'; this.fallSide = 1; this.flap = 0;
    this.neckP = Array.from({ length: 11 }, () => new V3()); this.headPos = new V3(); this.bodyPos = new V3(0, 1.3, 0); this.qb = new Q4(); this.qh = new Q4(); this.exert = 0; this.lodAnim = 0;
  }
  set(name, pos, q, rest, s = 1) { // skin matrix = T(pos) R(q) S(s) T(-rest)
    const m = this.m, o = this.S.id[name] * 16, x = q.x, y = q.y, z = q.z, w = q.w, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    const a = (1 - (yy + zz)) * s, b = (xy + wz) * s, c = (xz - wy) * s, d = (xy - wz) * s, e = (1 - (xx + zz)) * s, f = (yz + wx) * s, g = (xz + wy) * s, h = (yz - wx) * s, i = (1 - (xx + yy)) * s;
    m[o] = a; m[o + 1] = b; m[o + 2] = c; m[o + 3] = 0; m[o + 4] = d; m[o + 5] = e; m[o + 6] = f; m[o + 7] = 0; m[o + 8] = g; m[o + 9] = h; m[o + 10] = i; m[o + 11] = 0;
    m[o + 12] = pos.x - (a * rest.x + d * rest.y + g * rest.z); m[o + 13] = pos.y - (b * rest.x + e * rest.y + h * rest.z); m[o + 14] = pos.z - (c * rest.x + f * rest.y + i * rest.z); m[o + 15] = 1;
  }
  update(dt, r) {
    const S = this.S, W = this.w, va = this.v, dw = this.wild ? Math.min(dt, 0.5) : Math.min(dt, 0.05), hk = this.headK; dt = Math.min(dt, 0.05); this.t += dw; const t = this.t, v = Math.max(0, r.speed), O = _O.set(r.x, r.y, r.z), h = this.h;
    if (!this.init) { this.y = r.y; this.pyaw = r.yaw; this.pspeed = v; this.pv.set(r.vx || 0, r.vy || 0, r.vz || 0); }
    const k = (rate) => (this.init ? 1 - Math.exp(-dw * rate) : 1), sy = Math.sin(r.yaw), cy = Math.cos(r.yaw), fwd = _f.set(sy, 0, cy), left = _l.set(cy, 0, -sy);
    // ------------------------------------------------ smoothed drivers
    if (r.anim !== this.lastAnim) { if (r.anim === 'kick') { const p = fract(r.stride); this.kickLeg = v > 1.5 ? (p > 0.5 ? 1 : 0) : (this.rnd() < 0.5 ? 0 : 1); if (v > 1.5) this.kickLeg = p < 0.3 || p > 0.8 ? 1 : 0; } if (r.anim === 'fall') this.fallSide = r.lean >= 0 ? 1 : -1; this.lastAnim = r.anim; }
    const at = r.animT, is = (n) => r.anim === n, up = (n, on, a, b) => { W[n] += (on - W[n]) * k(on > W[n] ? a : b); };
    up('kick', is('kick') && at < 0.6 ? 1 : 0, 40, 14); up('slam', (is('slamL') || is('slamR')) && at < 0.55 ? 1 : 0, 40, 14); up('stumble', is('stumble') ? 1 : 0, 18, 7); up('vic', is('victory') ? 1 : 0, 4, 4);
    const graze = r.graze ?? (is('peck') ? (at % 6 < 4.6 ? 1 : 0) : undefined); this.graze += ((graze || 0) - this.graze) * k(2.4); this.exc += ((r.excite ?? (is('display') ? 1 : 0)) - this.exc) * k(4); this.pre += ((r.preen ?? (is('preen') ? 1 : 0)) - this.pre) * k(2.6); const exc = this.exc, pre = this.pre * (1 - ss(1, 3, v));
    const down = is('fall') ? ss(0.02, 0.62, at) : is('getup') ? 1 - ss(0.12, 0.74, at) : 0; W.fall += (down - W.fall) * k(down > W.fall ? 30 : 16);
    const accel = this.init && dt > 0 ? clamp((v - this.pspeed) / dw, -30, 30) : 0; this.pspeed = v; this.acc += (accel - this.acc) * k(5);
    const yr = this.init && dt > 0 ? clamp(Math.atan2(Math.sin(r.yaw - this.pyaw), Math.cos(r.yaw - this.pyaw)) / dw, -4, 4) : 0; this.pyaw = r.yaw; this.yawRate += (yr - this.yawRate) * k(7);
    this.lean += ((r.lean || 0) - this.lean) * k(8); this.air += ((r.grounded ? 0 : 1) - this.air) * k(r.grounded ? 16 : 12); this.exert += ((v > 9 ? 1 : 0.15) - this.exert) * k(0.4);
    this.y = r.grounded && this.init ? this.y + (r.y - this.y) * k(14) : r.y; if (Math.abs(this.y - r.y) > 0.4) this.y = r.y; const gy = this.y - r.y; // ground level under the bird, smoothed
    const run = ss(2.4, 6.5, v), move = ss(0.12, 0.75, v), fast = ss(6, 18, v), ph = fract(r.stride), len = strideLength(v), stance = Math.min(0.62, lerp(1.02, 1.2, fast) / len), F = W.fall, up1 = 1 - F;
    // ------------------------------------------------ body
    const mid = stance / 2, c2 = Math.cos(4 * PI * (ph - mid)), s2 = Math.sin(4 * PI * (ph - mid)), c1 = Math.cos(2 * PI * (ph - mid)), breath = Math.sin(t * lerp(1.7, 6, this.exert)), idle = 1 - move, sway = Math.sin(t * 0.43 + va.phase) * Math.sin(t * 0.19 + 2) * idle;
    const bob = move * (lerp(0.014, -0.034, run) * c2), hip = 1.25 - lerp(0.045, 0.055, move) - run * 0.035 - va.crouch - 0.05 * ss(4, 14, -this.acc) * move + bob + idle * breath * 0.003;
    const slamS = is('slamR') ? -1 : 1, sl = W.slam * pulse(at, 0.0, 0.16, 0.2, 0.5), slB = W.slam * pulse(at, -0.02, 0.05, 0.06, 0.16), kk = W.kick, kUp = kk * pulse(at, 0, 0.13, 0.17, 0.26), kHit = kk * pulse(at, 0.14, 0.24, 0.32, 0.55), st = W.stumble * Math.exp(-at * 2.2), sw = Math.sin(at * 13);
    let pitch = -0.02 + 0.05 * run + 0.045 * fast + move * 0.026 * Math.sin(4 * PI * (ph - mid) + 0.6) + clamp(this.acc * 0.010, -0.16, 0.10) - 0.24 * kUp - 0.30 * kHit + 0.34 * st * (0.6 + 0.4 * sw) - 0.10 * this.air * clamp((r.vy || 0) * 0.3, -1, 1) - 0.12 * W.vic + 0.40 * ss(0.1, 1, this.peck); // + is nose down
    let roll = move * lerp(0.035, 0.045, run) * c1 + sway * 0.03 + 0.13 * st * Math.sin(at * 9 + 1) + slamS * (-0.30 * sl + 0.12 * slB) + W.vic * 0.07 * Math.sin(t * 3.4), yawB = move * lerp(0.05, 0.075, run) * Math.sin(2 * PI * (ph - mid) + 0.5) - slamS * 0.22 * sl; // roll + tips the left side down
    const leanA = -this.lean * 0.26 * ss(1, 12, v); let side = move * lerp(0.022, 0.012, run) * c1 + sway * 0.03 + slamS * 0.30 * sl - Math.sin(leanA) * -1.0 * 0, hipY = hip - 0.13 * ss(0.1, 1, this.peck);
    side += -Math.sin(leanA) * 1.05; hipY *= Math.cos(leanA) ; let zoff = 0.02 * run - 0.05 * kUp + 0.14 * kHit;
    const fs = this.fallSide, ft = is('fall') ? at : 1.2; if (F > 0.001) { const tumble = is('fall') ? Math.sin(clamp(at / 0.8) * PI) : 0; pitch += 0.75 * tumble * F + 0.10 * F; roll += fs * 1.32 * F; hipY = lerp(hipY, 0.345 + (is('fall') ? 0.10 * Math.abs(Math.sin(at * 8)) * Math.exp(-at * 3) : 0), F); side += fs * 0.25 * F; zoff += 0.2 * tumble; yawB += fs * 0.5 * F; }
    _e.set(pitch, r.yaw + yawB, -(roll) + 0, 'YXZ'); const qb = this.qb.setFromEuler(_e); if (leanA) qb.premultiply(_q.setFromAxisAngle(fwd, -leanA)); // whole bird leans into the turn
    const hipC = _hip.set(0, gy + hipY, 0).addScaledVector(left, side).addScaledVector(fwd, zoff - 0.02), restHip = _rh.set(0, 1.25, -0.05), Bp = (out, p) => out.subVectors(p, restHip).applyQuaternion(qb).add(hipC); // rest point -> world, moved with the body
    this.set('body', hipC, qb, restHip); Bp(this.bodyPos, _a.set(0, 1.3, 0)); const right = _r.set(1, 0, 0).applyQuaternion(qb);

    // ------------------------------------------------ springs: plumes, tail, wings lag behind the body
    if (this.init && dt > 0) { _a.copy(hipC).add(O); _b.subVectors(_a, this.pb).divideScalar(dw); if (_b.length() > 40) _b.copy(this.pv); _c.subVectors(_b, this.pv).divideScalar(dw); if (_c.length() > 90) _c.setLength(90); this.pv.copy(_b); this.pb.copy(_a);
      this.lagV.addScaledVector(_c, -dt).addScaledVector(this.lag, -170 * dt).multiplyScalar(Math.exp(-9 * dt)); this.lag.addScaledVector(this.lagV, dt); if (this.lag.length() > 0.42) this.lag.setLength(0.42);
      const ay = clamp(_c.y, -60, 60), sp = (p, vv, i, f, kq, d) => { vv[i] = (vv[i] + (f - kq * p[i]) * dt) * Math.exp(-d * dt); p[i] = clamp(p[i] + vv[i] * dt, -0.7, 0.7); }; sp(this.tail, this.tailV, 0, ay * 0.55, 160, 6); sp(this.tail, this.tailV, 1, -this.yawRate * 14 - roll * 20, 120, 6); sp(this.wing, this.wingV, 0, -ay * 0.32, 210, 9);
    } else { this.pb.copy(hipC).add(O); }

    // ------------------------------------------------ legs
    for (const g of this.legs) this.leg(g, S.legs[g.i], { dt, dw, r, v, O, fwd, left, hipC, qb, Bp, right, gy, run, fast, move, ph, len, stance, kUp, kHit, st, F, at, is, up1, sl, slamS });

    // ------------------------------------------------ neck and head
    this.gaze(dw, r, v, idle, k, graze !== undefined); const L = this.look, pk = this.peck; const target = _t;
    const hy = lerp(2.295 + va.neckUp, 2.12 + va.neckUp * 0.8, run) - 0.07 * fast - 0.10 * W.vic * 0 + 0.09 * W.vic - 0.10 * kHit + 0.05 * kUp - 0.14 * sl, hz = lerp(0.7125 + va.neckFwd, 0.83 + va.neckFwd, run) + 0.07 * fast + clamp(this.acc * 0.012, -0.12, 0.07) - 0.16 * kUp - 0.05 * kHit - 0.12 * sl + 0.03 * lerp(1, 0.25, run) * move * Math.sin(4 * PI * (ph - mid) + 1.2) + 0.12 * W.vic * Math.sin(t * 3.4 + 1);
    target.set(0, gy + hy + bob * 0.22 + 0.004 * breath, 0).addScaledVector(fwd, hz + 0.02).addScaledVector(left, side * 0.55 - Math.sin(leanA) * 0.55 + 0.12 * L.y * idle + 0.05 * this.yawRate * run + 0.12 * W.vic * Math.sin(t * 1.7) - slamS * 0.14 * sl);
    if (st > 0.01) target.addScaledVector(fwd, 0.22 * st).addScaledVector(Y, -0.45 * st * (0.7 + 0.3 * sw)).addScaledVector(left, 0.12 * st * Math.sin(at * 11));
    if (pk > 0) { _a.set(0, gy + 0.17 + 0.05 * Math.sin(t * 9) * ss(0.85, 1, pk), 0).addScaledVector(fwd, 0.93).addScaledVector(left, 0.1 * L.y); const arc = Math.sin(pk * PI) * 0.35; target.lerp(_a, ss(0, 1, pk)).addScaledVector(fwd, arc); }
    if (exc > 0.001) target.addScaledVector(Y, 0.06 * exc).addScaledVector(left, exc * 0.09 * Math.sin(t * 2.3 + va.phase)).addScaledVector(fwd, -0.07 * exc);
    if (this.wild && idle > 0) target.addScaledVector(fwd, -0.11 * (1 - Math.cos(L.y)) * idle);
    if (pre > 0.001) { const sp = va.left ? 1 : -1, nib = Math.sin(t * 13) * 0.012 * Math.max(0, Math.sin(t * 1.7)); Bp(_a, _b.set(sp * (0.25 + 0.02 * Math.sin(t * 0.9)), 1.60 + nib, 0.10 + 0.10 * Math.sin(t * 0.33 + va.phase))); target.lerp(_a, ss(0, 1, pre)).addScaledVector(left, sp * 0.22 * Math.sin(pre * PI)); }
    if (F > 0.001) { const flop = is('fall') ? Math.sin(at * 7) * 0.35 * Math.exp(-at * 1.6) : 0; Bp(_a, _b.set(0.0, 1.72, 1.18)); _a.y = Math.max(gy + 0.16, _a.y * 0.35 + 0.18 + flop); target.lerp(_a, F); }
    if (this.init && dt > 0) { // the head floats: a soft spring in world space, tight enough to stay on the neck
      _a.copy(target).add(O); _b.copy(_a).sub(this.head); if (_b.length() > 0.8 || dw > 0.05) this.head.copy(_a); else { const kq = 330, dq = 27; _c.set(r.vx || 0, 0, r.vz || 0); this.headV.addScaledVector(_b, kq * dt); this.headV.sub(_c).multiplyScalar(Math.exp(-dq * dt)).add(_c); this.head.addScaledVector(this.headV, dt); _b.copy(_a).sub(this.head); const lim = 0.13; if (_b.length() > lim) { this.head.copy(_a).addScaledVector(_b.normalize(), -lim); } }
    } else { this.head.copy(target).add(O); this.headV.set(r.vx || 0, 0, r.vz || 0); }
    target.copy(this.head).sub(O); this.sAmp = va.sCurve * lerp(1, 0.2, run) - 0.015 * run - clamp(this.acc * 0.004, -0.03, 0.03); this.sLat = va.sLat + 0.055 * L.y * idle + 0.034 * move * c1 - 0.05 * this.lean * run - 0.03 * this.yawRate + slamS * 0.08 * sl; this.neck(target, qb, Bp, fwd);
    const pz = ss(0.1, 1, pre), ps = va.left ? 1 : -1; const hyaw = r.yaw + lerp(L.y * lerp(1, 0.55, run) * (1 - 0.8 * ss(0, 1, pk) * (this.wild ? 1 : 0)), ps * 2.55, pz) + 0.16 * this.lean * run + slamS * 0.5 * sl + yawB * 0.15, hp = 0.13 + va.headP + L.p * idle - 0.05 * fast + 0.35 * st - 0.12 * W.vic + pk * 1.05 + 0.85 * pz + 0.25 * kHit + 0.012 * breath, hr = -leanA * -0.35 + 0.10 * L.y * idle + 0.04 * Math.sin(t * 0.7 + va.phase) * idle + F * fs * -0.9;
    _e.set(hp, hyaw, hr, 'YXZ'); const qh = this.qh.setFromEuler(_e), N = this.neckP; const hj = S.neck[10]; this.set('head', N[10], qh, hj, hk); const Hp = (o, p) => o.subVectors(p, hj).multiplyScalar(hk).applyQuaternion(qh).add(N[10]); Hp(this.headPos, _a.set(0, 2.35, 0.8));
    const gape = clamp(0.004 + ss(0.2, 1, this.exert) * va.beak * (0.085 + 0.03 * breath) + 0.30 * (kUp + kHit + sl) + 0.28 * st + 0.3 * W.vic * (0.5 + 0.5 * Math.sin(t * 5)) + 0.2 * F + 0.10 * exc * (0.5 + 0.5 * Math.sin(t * 2.7)) + 0.05 * pz * Math.max(0, Math.sin(t * 13)), 0, 0.42); _a.set(0, 2.316, 0.745); Hp(_b, _a); this.set('jaw', _b, _q.copy(qh).multiply(_q2.setFromAxisAngle(X, gape)), _a, hk);
    // eyelids
    this.nextBlink -= dt; if (this.nextBlink < 0) { this.blink = 1; this.nextBlink = 1.5 + this.rnd() * 5; } this.blink = Math.max(0, this.blink - dt / 0.17); const shut = clamp(0.13 + Math.sin(this.blink * PI) * 1.25 + 0.05 * run + 0.35 * (kHit + sl + st) + 0.25 * F, 0, 1);
    for (const s of [1, -1]) { const c = _a.set(S.eye.x * s, S.eye.y, S.eye.z), ax = _b.set(S.eyeAxis.x * s, S.eyeAxis.y, S.eyeAxis.z), hinge = _c.crossVectors(ax, Y).normalize(); Hp(_d, c); const n = s > 0 ? 'L' : 'R'; this.set('lidU' + n, _d, _q.copy(qh).multiply(_q2.setFromAxisAngle(hinge, -shut * 1.02)), c, hk); this.set('lidL' + n, _d, _q.copy(qh).multiply(_q2.setFromAxisAngle(hinge, shut * 0.30)), c, hk); }

    // ------------------------------------------------ wings
    const brake = ss(3, 12, -this.acc) * ss(2, 6, v); for (const s of [1, -1]) {
      const n = s > 0 ? 'L' : 'R', turn = ss(0.25, 1, Math.abs(this.lean)) * run * (Math.sign(this.lean) === s ? 0.32 : 0.62), hit = slamS === s ? sl * 0.85 + slB * 0.5 : sl * 0.35;
      let open = clamp(0.05 + va.wing * run + 0.12 * fast + turn + 0.75 * brake + 0.95 * Math.max(kUp, kHit) + hit + 0.9 * st + 0.8 * this.air + 0.95 * W.vic + 0.78 * exc + 0.3 * pre * (Math.sign(s) === (va.left ? 1 : -1) ? 1 : 0) + (is('fall') ? 0.8 * Math.abs(Math.sin(at * 6)) : 0) * F, 0, 1.1); const key = s > 0 ? '_wl' : '_wr'; this[key] = (this[key] ?? open) + (open - (this[key] ?? open)) * k(11); open = this[key];
      const flap = open * (0.10 * Math.sin(t * 17 + s) * (W.vic * 0.3 + st + F) + 0.32 * W.vic * Math.sin(t * 3.4 + s * 1.3) + 0.16 * exc * Math.sin(t * 2.6 + s * 1.1) + 0.05 * exc * Math.sin(t * 21 + s)) + this.wing[0] * (0.30 + 0.5 * open) + 0.012 * breath, j = s > 0 ? S.legs[0].j : S.legs[1].j;
      // swing out sideways, lift, and twist so that the plumes fan out behind the arm
      const q0 = _qa.setFromAxisAngle(Y, -s * -1 * open * -0.95).premultiply(_q.setFromAxisAngle(Z, s * (0.62 * open + 0.02 + flap + 0.6 * exc))).multiply(_q2.setFromAxisAngle(X, -0.35 * open)); q0.premultiply(qb); Bp(_d, j.shoulder); this.set('wing0' + n, _d, q0, j.shoulder);
      const el = _g.subVectors(j.elbow, j.shoulder).applyQuaternion(q0).add(_d), q1 = _qb2.setFromAxisAngle(Y, s * open * 0.42).multiply(_q.setFromAxisAngle(Z, s * (0.18 * open + flap * 0.8))); q1.premultiply(q0); this.set('wing1' + n, el, q1, j.elbow);
      const wr = _a.subVectors(j.wrist, j.elbow).applyQuaternion(q1).add(el), q2 = _qc.setFromAxisAngle(Y, s * open * 0.35).multiply(_q.setFromAxisAngle(Z, s * (0.12 * open + flap))); q2.premultiply(q1); this.set('wing2' + n, wr, q2, j.wrist);
    }
    // ------------------------------------------------ tail
    const tp = -0.10 * run - 0.12 * fast + this.tail[0] * 0.8 - 0.5 * W.vic - 0.25 * (kUp + kHit) + 0.03 * Math.sin(t * 1.3) * idle, ty = this.tail[1] * 0.6 + 0.10 * Math.sin(t * 2.1 + 1) * idle * Math.max(0, Math.sin(t * 0.31)); const q0 = _qa.setFromEuler(_e.set(tp, ty, 0, 'YXZ')).premultiply(qb); Bp(_d, S.J.tail1); this.set('tail1', _d, q0, S.J.tail1); const t2 = _a.subVectors(S.J.tail2, S.J.tail1).applyQuaternion(q0).add(_d), q1 = _qb2.setFromEuler(_e.set(tp * 0.7, ty * 0.8, 0, 'YXZ')).premultiply(q0); this.set('tail2', t2, q1, S.J.tail2);
    this.flutter = 0.01 + 0.055 * ss(2, 18, v) + 0.03 * this.air; this.wind = v; this.init = true;
  }

  reset() { this.init = false; this.peckT = -1; this.lag.set(0, 0, 0); this.lagV.set(0, 0, 0); for (const g of this.legs) { g.has = false; g.idleInit = false; g.step = 1; g.tq = undefined; } }

  gaze(dt, r, v, idle, k, driven) { // looks around when standing, at the track when running, and pecks now and then
    const L = this.look; L.next -= dt; if (L.next < 0) { L.next = v > 3 ? 1.5 + this.rnd() * 3 : 0.7 + this.rnd() * 2.6; const a = this.rnd() * 2 - 1; L.ty = v > 3 ? a * a * a * 0.5 : a * 0.95; L.tp = (this.rnd() - 0.45) * 0.35; } if (r.lookAt) { const dx = r.lookAt.x - r.x, dz = r.lookAt.z - r.z, D = Math.hypot(dx, dz), a = Math.atan2(dx, dz) - r.yaw, rel = Math.atan2(Math.sin(a), Math.cos(a)), lim = v > 3 ? 1.1 : 2.3; let y = clamp(rel, -lim, lim); if (Math.abs(rel) > 2.7 && Math.abs(L.y) > 0.5) y = Math.sign(L.y) * lim; L.ty = y + 0.05 * Math.sin(this.t * 0.7 + this.v.phase); L.tp = clamp(-Math.atan2(r.lookAt.y - r.y - 2.2, Math.max(1, D)), -0.5, 0.6) - 0.1; } L.y += (L.ty - L.y) * k(r.lookAt ? 4.5 : 9); L.p += (L.tp - L.p) * k(7);
    if (this.peckT < 0) { if (idle > 0.98 && r.anim === 'run' && this.canPeck !== false) { this.peckNext -= dt; if (this.peckNext < 0) { this.peckT = 0; this.peckNext = 9 + this.rnd() * 16; } } } else { this.peckT += dt; if (idle < 0.9 || this.canPeck === false) this.peckT = Math.max(this.peckT, 2.4); }
    const p = this.peckT < 0 ? 0 : pulse(this.peckT, 0, 0.95, 2.3, 3.2); if (this.peckT > 3.2) this.peckT = -1; this.peck = driven ? this.graze * (1 - ss(1.2, 2.5, v)) : p * idle;
  }

  neck(target, qb, Bp) { // base to head along the rest S-curve. The bulge grows until the curve has the length of the neck, so it folds smoothly and never kinks.
    const S = this.S, P = this.neckP, N = 10, D = this.neckD || (this.neckD = Array.from({ length: 11 }, () => new V3())), C = this.neckC || (this.neckC = Array.from({ length: 25 }, () => new V3())), base = Bp(_a, S.neck[0]), t = this.t, A = this.sAmp ?? 0, La = this.sLat ?? 0;
    const restV = _b.subVectors(S.neck[N], S.neck[0]), want = _c.subVectors(target, base), dist = want.length(), total = this.neckTotal || (this.neckTotal = S.neckLen.reduce((x, y) => x + y, 0)), f = _f2.set(0, 0, 1).applyQuaternion(qb), l = _l2.set(1, 0, 0).applyQuaternion(qb);
    if (dist > total * 0.985) { want.setLength(total * 0.985); target.copy(base).add(want); } _g.copy(restV).applyQuaternion(qb).normalize(); _q.setFromUnitVectors(_g, _d.copy(want).normalize());
    for (let i = 0; i <= N; i++) { const u = i / N, w = Math.sin(u * PI); D[i].subVectors(S.neck[i], S.neck[0]).addScaledVector(restV, -u).applyQuaternion(qb).applyQuaternion(_q).addScaledVector(f, A * Math.sin(u * 2 * PI) + 0.01 * Math.sin(t * 0.8 + u * 3) * w).addScaledVector(l, La * w + 0.35 * La * Math.sin(u * 2 * PI)); }
    const eval_ = (k) => { let L = 0; for (let j = 0; j <= 24; j++) { const x = j / 24 * N, i = Math.min(N - 1, Math.floor(x)), h = x - i, p0 = D[Math.max(0, i - 1)], p1 = D[i], p2 = D[i + 1], p3 = D[Math.min(N, i + 2)], h2 = h * h, h3 = h2 * h, a0 = -0.5 * h3 + h2 - 0.5 * h, a1 = 1.5 * h3 - 2.5 * h2 + 1, a2 = -1.5 * h3 + 2 * h2 + 0.5 * h, a3 = 0.5 * h3 - 0.5 * h2; C[j].set(p0.x * a0 + p1.x * a1 + p2.x * a2 + p3.x * a3, p0.y * a0 + p1.y * a1 + p2.y * a2 + p3.y * a3, p0.z * a0 + p1.z * a1 + p2.z * a2 + p3.z * a3).multiplyScalar(k).addScaledVector(want, j / 24).add(base); if (j) L += C[j].distanceTo(C[j - 1]); } return L; };
    let lo = 0, hi = 5; for (let i = 0; i < 11; i++) { const m = (lo + hi) / 2; if (eval_(m) > total) hi = m; else lo = m; } const L = eval_((lo + hi) / 2);
    let j = 0, acc = 0, seg = C[1].distanceTo(C[0]), goal = 0; P[0].copy(base); for (let i = 1; i < N; i++) { goal += S.neckLen[i - 1] * L / total; while (acc + seg < goal && j < 23) { acc += seg; j++; seg = C[j + 1].distanceTo(C[j]); } P[i].lerpVectors(C[j], C[j + 1], clamp((goal - acc) / Math.max(1e-5, seg))); } P[N].copy(target);
    const twist = this.wild ? lerp(this.look.y, (this.v.left ? 1 : -1) * 2.55, ss(0.1, 1, this.pre)) : 0, hr = _e2.set(1, 0, 0).applyQuaternion(this.qh), br = _e3.set(1, 0, 0).applyQuaternion(qb); for (let i = 0; i < N; i++) { const u = ss(0.15, 1, i / N); if (twist) _g.copy(br).applyAxisAngle(Y, twist * u * 0.9); else _g.copy(br).lerp(hr, u * 0.9); const q = frameQuat(_qa, _d.subVectors(P[i + 1], P[i]), _g).multiply(S.neckInv[i]); this.set('neck' + i, P[i], q, S.neck[i]); }
  }

  leg(g, R, c) {
    const { dt, r, v, O, fwd, left, qb, Bp, right, gy, run, fast, move, len, stance, kUp, kHit, st, F, at, is } = c, S = this.S, sd = g.S, h = this.h, va = this.v, p = fract(r.stride + (g.i ? 0.5 : 0)), J = R.j;
    const local = (o, x, y, z) => o.set(0, y, 0).addScaledVector(left, x).addScaledVector(fwd, z); // yaw space -> world axes
    const PADZ = 0.1, trackX = lerp(0.135, 0.062, ss(1, 9, v)) * va.track, land = lerp(0.40, 0.47, fast), hSw = lerp(0.12, 0.52, run) * va.lift, ground = (P) => h.heightAt(P.x + O.x, P.z + O.z) - O.y;
    // --- racing gait. foot = the pad under the toe joint, on the ground
    const D = stance, inSt = p < D && r.grounded; let toe = 0, curl = 0; const foot = _foot, mt = _mt;
    // The ground moves under the bird along its real velocity. In a drift that is not the way it is facing, so plant and swing along the velocity.
    const vh = Math.hypot(r.vx || 0, r.vz || 0), vk = ss(1, 3, vh) * ss(0.5, 0.8, vh / Math.max(0.1, v)), vf = vh > 0.1 ? lerp(1, Math.max(0.3, ((r.vx || 0) * fwd.x + (r.vz || 0) * fwd.z) / vh), vk) : 1, vs = vh > 0.1 ? clamp(((r.vx || 0) * left.x + (r.vz || 0) * left.z) / vh, -0.8, 0.8) * vk : 0;
    const expect = (q) => land - q * len; // pad position along the direction of travel while planted
    const ground0 = (o, x, z) => { local(o, x, 0, z); o.y = ground(o); return o; };
    if (inSt) {
      { const e = expect(p); ground0(foot, sd * trackX + vs * e, vf * e); } if (!g.st || !g.has || !this.init || F > 0.05) { // after a fall the foot is planted again under the body
        g.st = true; g.has = true; g.lock.copy(foot).add(O); g.yaw = r.yaw + sd * 0.09; this.normal(g, foot, O); }
      else { _a.copy(g.lock).sub(O).sub(foot); _a.y = 0; const d = _a.length(); g.why = ''; if (d > 0.95) { g.why = 'snap ' + d.toFixed(2); // only after a teleport or a net correction
         g.lock.copy(foot).add(O); this.normal(g, foot, O); } }
      foot.copy(g.lock).sub(O); toe = ss(0.52, 1.0, p / D); toe = toe * lerp(0.7, 1.02, run); mt.copy(foot); g.lift.copy(foot).sub(local(_a, 0, 0, 0)); g.liftX = foot.dot(left); g.liftZ = foot.dot(fwd); g.liftToe = toe; g.liftY = foot.y - gy;
    } else {
      g.st = false; const lx = sd * trackX + vs * land, lz = vf * land; if (!g.has) { g.liftX = sd * trackX + vs * (land - D * len); g.liftZ = vf * (land - D * len); g.liftToe = 0.8; g.liftY = 0; g.has = true; } const q = clamp((p - D) / (1 - D)), z0 = clamp(g.liftZ, -1.1, 0.2), span = lz - z0;
      const K = _K; K[0][1] = 0; K[1][1] = 0.0 - 0.035 * run; K[2][1] = lerp(0.42, 0.40, run); K[3][1] = lerp(0.86, 0.83, run); K[4][1] = lerp(1.03, 1.06, run); K[5][1] = 1; K[0][2] = 0; K[1][2] = lerp(0.62, 0.62, run); K[2][2] = 1; K[3][2] = lerp(0.42, 0.78, run); K[4][2] = lerp(0.14, 0.27, run); K[5][2] = 0;
      const z = z0 + span * keys(q, K, 1), y = hSw * Math.max(0, keys(q, K, 2)), x = lerp(clamp(g.liftX, -0.9, 0.9), lx, ss(0, 0.9, q)) + sd * 0.035 * Math.sin(q * PI) * run; local(mt, x, 0, z); const gl = ground(mt); mt.y = lerp(g.liftY + gy, gl, ss(0.0, 0.6, q)) + y; if (mt.y < gl) mt.y = gl; toe = keys(q, _T, 1) * lerp(0.55, 1, run); toe = lerp(g.liftToe, toe, ss(0, 0.14, q)); curl = Math.sin(clamp(q * 1.15) * PI) * lerp(0.35, 0.8, run); g.yaw += Math.atan2(Math.sin(r.yaw + sd * 0.09 - g.yaw), Math.cos(r.yaw + sd * 0.09 - g.yaw)) * ss(0, 0.8, q); g.n.lerp(Y, 0.15).normalize();
    }
    let yaw = g.yaw, nw = 1;
    // --- standing: both feet planted, small steps when the body has moved or the bird shifts its weight
    if (move < 0.999) {
      const other = this.legs[1 - g.i], hx = sd * 0.148, hz = 0.05 + (sd > 0 === va.left ? 0.10 : -0.06); ground0(_a, hx, hz); _b.copy(_a).add(O);
      if (!g.idleInit || g.idle.distanceTo(_b) > 1.2) { g.idle.copy(_b); g.idleYaw = r.yaw + sd * 0.12; g.idleInit = true; g.step = 1; }
      if (move > 0.6) { g.idle.copy(foot).add(O); g.idle.y = g.idle.y; g.idleYaw = g.yaw; g.step = 1; }
      if (g.step >= 1) { _c.copy(g.idle).sub(_b); _c.y = 0; if (_c.length() > 0.13 && other.step >= 1 && move < 0.5) { g.step = 0; g.from.copy(g.idle); g.fromYaw = g.idleYaw; } } else { g.step = Math.min(1, g.step + (this.wild ? Math.min(c.dw, 0.2) : dt) / 0.42); const e = ss(0, 1, g.step); g.idle.lerpVectors(g.from, _b, e); g.idleYaw = g.fromYaw + Math.atan2(Math.sin(r.yaw + sd * 0.12 - g.fromYaw), Math.cos(r.yaw + sd * 0.12 - g.fromYaw)) * e; }
      const arc = Math.sin(g.step * PI) * 0.13; _c.copy(g.idle).sub(O); _c.y = ground(_c) + arc; mt.lerpVectors(_c, mt, move); yaw = lerp(g.idleYaw, yaw + Math.round((g.idleYaw - yaw) / (2 * PI)) * 2 * PI, move); toe = lerp(arc * 4, toe, move); curl *= move; if (move < 0.5) g.n.lerp(Y, 0.02);
    }
    // --- overrides
    if (this.air > 0.01) { const lead = g.i === (this.v.left ? 0 : 1) ? 1 : 0, a = this.air; Bp(_a, _b.set(sd * 0.11, 0.42 + 0.14 * lead, lead ? 0.36 : -0.42)); mt.lerp(_a, a * (r.grounded ? 0.5 : 1)); if (!r.grounded) { toe = lerp(toe, lead ? 0.35 : 1.35, a); curl = lerp(curl, 0.6, a); nw = 1 - a; } }
    if (g.i === this.kickLeg && (kUp > 0.001 || kHit > 0.001)) { Bp(_a, _b.set(sd * 0.09, 0.98, 0.50)); mt.lerp(_a, kUp * (1 - kHit)); Bp(_a, _b.set(sd * 0.05, lerp(1.02, 0.52, ss(0.2, 0.36, at)), 1.12)); mt.lerp(_a, kHit); const w = Math.max(kUp, kHit); toe = lerp(toe, lerp(0.55, -0.55, ss(0.13, 0.2, at)), w); curl = lerp(curl, 0.1, w); nw = 1 - w; }
    if (st > 0.02) { mt.y += 0.10 * st * Math.max(0, Math.sin(at * 14 + g.i * PI)); toe += 0.4 * st * Math.max(0, Math.sin(at * 14 + g.i * PI)); }
    if (F > 0.001) { const fl = is('fall') ? Math.exp(-Math.max(0, at - 0.25) * 1.5) : 0.12, a = at * 11 + g.i * 2.4; Bp(_a, _b.set(sd * (0.13 + 0.05 * fl), 0.62 + 0.20 * Math.sin(a) * fl + 0.10 * g.i, 0.42 + 0.42 * Math.cos(a) * fl - 0.2 * g.i)); _a.y = Math.max(_a.y, gy + 0.05); mt.lerp(_a, F); toe = lerp(toe, 0.9, F); curl = lerp(curl, 0.4, F); nw *= 1 - F; }
    const n = _n.copy(Y).lerp(g.n, nw).normalize(); g.pad.copy(mt);
    // --- foot frame: yaw, ground tilt, then heel lift about the toe
    const qg = _qg.setFromUnitVectors(Y, n).multiply(_q.setFromAxisAngle(Y, yaw)), qt = _qt.copy(qg).multiply(_q.setFromAxisAngle(X, toe)); const front = _a.set(0, 0.026, PADZ + 0.012).applyQuaternion(qg).add(mt), mtp = g.mtp;
    // mt is the pad under the middle of the toes: joint sits behind and above it
    const back = _b.set(0, 0.046, -(PADZ + 0.012)).applyQuaternion(qt); mtp.copy(front).add(back).addScaledVector(_c.set(0, 0, -PADZ * 0.0).applyQuaternion(qg), 1);
    // --- hip, femur, then two-bone knee-ankle-toe joint. The ankle always points backwards.
    const hipP = Bp(_h, J.hip), fz = _c.subVectors(mtp, hipP).dot(fwd), fyy = clamp((mtp.y - gy) / 0.6), ang = 0.60 - 0.42 * clamp(fz + 0.02, -0.9, 0.75) - 0.20 * fyy * run, fdir = _d.set(sd * lerp(0.17, 0.115, move), -Math.sin(ang), Math.cos(ang)).normalize().applyQuaternion(qb), knee = g.knee.copy(hipP).addScaledVector(fdir, R.lf);
    const maxR = (R.lt + R.lm) * 0.992; for (let i = 0; i < 4; i++) { const d = _e2.subVectors(mtp, knee), l = d.length(); if (l <= maxR) break; knee.addScaledVector(d, (l - maxR) / l * 1.0); _e3.subVectors(knee, hipP).setLength(R.lf); knee.copy(hipP).add(_e3); }
    const d = _e2.subVectors(mtp, knee); let l = d.length(); if (l > maxR) { g.why = (g.why || '') + ' reach ' + ((l - maxR) * 1000).toFixed(0); mtp.copy(knee).addScaledVector(d, maxR / l); d.subVectors(mtp, knee); l = maxR; } l = Math.max(l, 0.2); d.normalize(); const a = (R.lt * R.lt - R.lm * R.lm + l * l) / (2 * l), hh = Math.sqrt(Math.max(0, R.lt * R.lt - a * a)), bk = _e3.set(0, 0.15, -1).applyQuaternion(qb); bk.addScaledVector(d, -bk.dot(d)).normalize(); const ankle = g.ankle.copy(knee).addScaledVector(d, a).addScaledVector(bk, hh);
    const s = sd > 0 ? 'L' : 'R', side = _g.copy(right); this.set('femur' + s, hipP, frameQuat(_qa, _e4.subVectors(knee, hipP), side).multiply(R.femur), J.hip); this.set('tibia' + s, knee, frameQuat(_qa, _e4.subVectors(ankle, knee), side).multiply(R.tibia), J.knee);
    _e5.set(1, 0, 0).applyQuaternion(qg); side.lerp(_e5, 0.5); this.set('tarsus' + s, ankle, frameQuat(_qa, _e4.subVectors(mtp, ankle), side).multiply(R.tarsus), J.ankle);
    // toes: the first phalanx follows the heel lift, the end of the toe stays on the ground until toe-off, then curls
    this.set('toe3a' + s, mtp, qt, J.mtp); const tb = _e4.subVectors(R.t3b, J.mtp).applyQuaternion(qt).add(mtp), plant = inSt || move < 0.5 ? 1 : 0; g.plant = plant; const q3 = _qa.copy(qg).multiply(_q.setFromAxisAngle(X, plant * nw > 0.5 ? toe * 0.12 : toe + curl * 0.55)); if (g.tq === undefined) g.tq = q3.clone(); g.tq.slerp(q3, plant ? 0.7 : 0.4); this.set('toe3b' + s, tb, g.tq, R.t3b);
    this.set('toe4' + s, mtp, _qb2.copy(qt).multiply(_q.setFromAxisAngle(X, plant * nw > 0.5 ? -toe * 0.35 : curl * 0.5)), J.mtp); void st;
  }
  normal(g, foot, O) { const n = this.h.normalAt(foot.x + O.x, foot.z + O.z, _nn); g.n.set(n.x, n.y, n.z).lerp(Y, 0.25).normalize(); }
}
const _K = [[0, 0, 0], [0.16, 0, 0], [0.46, 0, 0], [0.74, 0, 0], [0.92, 0, 0], [1, 0, 0]], _T = [[0, 1.0], [0.16, 1.55], [0.42, 1.25], [0.7, 0.45], [0.9, -0.14], [1, 0.0]], _nn = {};
const _f2 = new V3(), _l2 = new V3(), _O = new V3(), _f = new V3(), _l = new V3(), _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _g = new V3(), _h = new V3(), _t = new V3(), _r = new V3(), _n = new V3(), _hip = new V3(), _rh = new V3(), _foot = new V3(), _mt = new V3(), _e2 = new V3(), _e3 = new V3(), _e4 = new V3(), _e5 = new V3(), _e = new THREE.Euler(), _q = new Q4(), _q2 = new Q4(), _qa = new Q4(), _qb2 = new Q4(), _qc = new Q4(), _qg = new Q4(), _qt = new Q4();
