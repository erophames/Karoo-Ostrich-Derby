// The moves: model-space pose of 36 bones at 20 frames per second, one set for women and one for men (all people of one sex share one skeleton).
// Three waiting poses do not exist in the library. They are made here from the first idle clip by placing the hands: leaning on the barrier, filming with a phone, hand on the hip.
import { THREE, avatar, motion } from './fbx.mjs';
const V = (x, y, z) => new THREE.Vector3(x, y, z), side = (s) => ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger01', 'Finger1', 'Finger11', 'Finger2', 'Finger21', 'Thigh', 'Calf', 'Foot', 'Toe0'].map((b) => `Bip01_${s}_${b}`);
export const BONES = ['Bip01_Pelvis', 'Bip01_Spine', 'Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head', ...side('L'), ...side('R')], FPS = 20;
// [name, file, from, to, a, b]: a..b = seconds in the cut where something happens (a cheer that follows a cheer starts at a and leaves at b)
const S = { f: [['idle1', 'idle_neutral_01', 0, 12, 0, 12], ['idle2', 'idle_neutral_02', 0, 11.1, 0, 11.1], ['clap1', 'claphands_01', 0, 9, 0.9, 9], ['clap2', 'claphands_02', 0, 11, 0.6, 11], ['cheer1', 'cheer_01', 0, 9, 1.2, 7.4], ['cheer2', 'cheer_02', 0, 9.5, 0.9, 7.0], ['cheer3', 'cheer_03', 0, 3.1, 0.5, 2.5], ['cheer4', 'cheer_04', 0, 5.4, 1.4, 4.7], ['cheer5', 'cheer_05', 0, 5.6, 0.8, 4.8], ['wave1', 'wave_01', 0, 3.6, 0.9, 2.6], ['wave2', 'wave_02', 0, 7.6, 1.2, 6.9]],
  m: [['idle1', 'idle_neutral_01', 0, 11.6, 0, 11.6], ['idle2', 'idle_neutral_02', 0, 12, 0, 12], ['clap1', 'claphands_01', 0, 5.6, 0.6, 4.7], ['clap2', 'claphands_02', 0, 11, 0.7, 11], ['cheer1', 'cheer_01', 1.5, 11, 0.6, 9.2], ['cheer2', 'cheer_01', 11, 21, 0.4, 9.4], ['cheer3', 'cheer_03', 0, 3.9, 0.6, 2.9], ['cheer4', 'cheer_04', 0, 5.2, 0.7, 3.9], ['cheer5', 'cheer_05', 0, 6.2, 0.6, 5.3], ['wave1', 'wave_01', 0, 2.7, 0.6, 1.9], ['wave2', 'wave_02', 0, 6.1, 1.0, 4.9]] };
export function rest(sex) { const g = avatar(sex === 'f' ? 'Female_Adult_01' : 'Male_Adult_01'); g.updateMatrixWorld(true); const R = {}; g.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.bones.forEach((b, i) => { R[b.name] = o.skeleton.boneInverses[i].clone().invert(); }); }); return R; }
const pos = (m) => V().setFromMatrixPosition(m), frame = (x, z) => { x = x.clone().normalize(); const y = V().crossVectors(z, x).normalize(); return new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y)); }, rot = (m) => new THREE.Matrix4().extractRotation(m), withPos = (r, p) => r.clone().setPosition(p);
// put a hand somewhere: P = pose, R = rest pose. hand target t (cm), finger direction f, palm direction n, elbow hint e
function reach(P, R, s, t, f, n, e, curl = 0) {
  const k = (b) => `Bip01_${s}_${b}`, u = pos(P[k('UpperArm')]), l1 = pos(R[k('UpperArm')]).distanceTo(pos(R[k('Forearm')])), l2 = pos(R[k('Forearm')]).distanceTo(pos(R[k('Hand')])), d = t.clone().sub(u); let L = d.length(); if (L > (l1 + l2) * 0.995) { d.multiplyScalar((l1 + l2) * 0.995 / L); L = d.length(); t = u.clone().add(d); }
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), x = d.clone().normalize(), up = e.clone().addScaledVector(x, -e.dot(x)).normalize(), el = u.clone().addScaledVector(x, a).addScaledVector(up, h);
  const hinge = (A, B, C) => V().crossVectors(B.clone().sub(A), C.clone().sub(B)).normalize(), rA = pos(R[k('UpperArm')]), rB = pos(R[k('Forearm')]), rC = pos(R[k('Hand')]), hr = hinge(rA, rB, rC), hn = hinge(u, el, t), turn = (b, d0, d1) => frame(d1, hn).multiply(frame(d0, hr).invert()).multiply(rot(R[b]));
  const old = P[k('Hand')].clone(), up1 = turn(k('UpperArm'), rB.clone().sub(rA), el.clone().sub(u)), fo = turn(k('Forearm'), rC.clone().sub(rB), t.clone().sub(el));
  const rf = pos(R[k('Finger2')]).sub(rC).normalize(), tip = pos(R[k('Finger22')]).sub(pos(R[k('Finger2')])).normalize(), rp = tip.addScaledVector(rf, -tip.dot(rf)).normalize(), ha = frame(f, n).multiply(frame(rf, rp).invert()).multiply(rot(R[k('Hand')]));
  // half of the hand's roll goes into the forearm
  const free = fo.clone().multiply(rot(R[k('Forearm')]).invert()).multiply(rot(R[k('Hand')])), q = new THREE.Quaternion().setFromRotationMatrix(ha.clone().multiply(free.clone().invert())), ax = t.clone().sub(el).normalize(), tw = 2 * Math.atan2(V(q.x, q.y, q.z).dot(ax), q.w), roll = Math.atan2(Math.sin(tw), Math.cos(tw)) * 0.55;
  P[k('UpperArm')] = withPos(up1, u); P[k('Forearm')] = withPos(new THREE.Matrix4().makeRotationAxis(ax, roll).multiply(fo), el); P[k('Hand')] = withPos(ha, t);
  const move = P[k('Hand')].clone().multiply(R[k('Hand')].clone().invert()), bend = V().crossVectors(f, n).normalize();
  for (const b of ['Finger0', 'Finger1', 'Finger2']) { const c = b === 'Finger0' ? curl * 0.35 : curl, A = move.clone().multiply(R[k(b)]), p = pos(A), G = new THREE.Matrix4().makeRotationAxis(bend, c), about = (g, o) => new THREE.Matrix4().makeTranslation(o.x, o.y, o.z).multiply(g).multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z)); const first = about(G, p); P[k(b)] = first.clone().multiply(A); const B = first.clone().multiply(move).multiply(R[k(b + '1')]); P[k(b + '1')] = about(G, pos(B)).multiply(B); }
  return old;
}
// bend the body above the hips forward by a (rad), nod = head back up
function bow(P, a, nod) { const p = pos(P.Bip01_Spine), T = (m, o, g) => new THREE.Matrix4().makeTranslation(o.x, o.y, o.z).multiply(g).multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z)).multiply(m), G = new THREE.Matrix4().makeRotationX(a); for (const b of BONES) if (/Spine|Neck|Head|Clavicle|Arm|Forearm|Hand|Finger/.test(b)) P[b] = T(P[b], p, G); const n = pos(P.Bip01_Neck), N = new THREE.Matrix4().makeRotationX(nod); for (const b of ['Bip01_Neck', 'Bip01_Head']) P[b] = T(P[b], n, N); }
export const PHONE = V(0, 152, 37), RAIL = 110.5; // cm, where the poses hold things
const POSE = {
  lean(P, R, s, w) { bow(P, 0.16, -0.12); for (const [k, x] of [['L', 1], ['R', -1]]) reach(P, R, k, V(x * (s === 'f' ? 21 : 25), RAIL + 3.2, 37), V(-x * 0.55, -0.12, 0.83).normalize(), V(-x * 0.05, -1, -0.15).normalize(), V(x * 0.9, -0.8, -0.35), 0.42); },
  film(P, R, s, w) { const y = s === 'f' ? 0 : 6; for (const [k, x] of [['L', 1], ['R', -1]]) reach(P, R, k, V(x * 9.5 + w.x, PHONE.y + y - 7 + w.y, PHONE.z - 4 + w.z), V(-x * 0.25, 0.93, 0.25).normalize(), V(-x * 0.9, -0.1, 0.42).normalize(), V(x * 0.55, -1, -0.1), 0.5); },
  flag(P, R, s, w) { const y = s === 'f' ? 0 : 6, a = w.t * 9.4, k = Math.sin(a); reach(P, R, 'R', V(-25 + k * 7, 158 + y + Math.cos(a * 2) * 2 + w.y, 27), V(k * 0.28 - 0.1, 0.12, 1).normalize(), V(1, k * 0.45, 0).normalize(), V(-1, -0.75, -0.1), 1.35); },
  hip(P, R, s, w) { const y = s === 'f' ? 101 : 100; reach(P, R, 'R', V(s === 'f' ? -18.5 : -20.5, y, 4), V(0.45, -0.45, 0.78).normalize(), V(0.88, -0.1, -0.45).normalize(), V(-1, 0.05, -0.55), 0.25); },
};
export function moves(sex) {
  const R = rest(sex), clips = [], rows = []; const M = {};
  const cut = (name, a, b, fix) => { const g = motion(`${sex}_${name}`), B = {}; g.traverse((o) => { if (o.isBone) B[o.name] ||= o; }); const mix = new THREE.AnimationMixer(g); mix.clipAction(g.animations[0]).play(); const n = Math.round((b - a) * FPS) + 1, out = []; for (let i = 0; i < n; i++) { mix.setTime(Math.min(a + i / FPS, g.animations[0].duration - 1e-3)); g.updateMatrixWorld(true); const P = {}; for (const k of BONES) P[k] = B[k].matrixWorld.clone(); fix?.(P, i / FPS); out.push(P); } return out; };
  const add = (name, F, a, b) => { clips.push({ name, row: rows.length, n: F.length, a: Math.round(a * FPS), b: Math.min(F.length - 1, Math.round(b * FPS)) }); rows.push(...F); };
  for (const [name, file, a, b, c, d] of S[sex]) add(name, cut(file, a, b), c, d);
  const drift = (t) => V(Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3) * 0.25, Math.sin(t * 1.2 + 1) * 0.7, Math.sin(t * 0.7 + 2) * 0.6); // arms are never still
  for (const [name, file, len] of [['lean', 'idle_neutral_02', 9], ['film', 'idle_neutral_01', 8], ['hip', 'idle_neutral_02', 9], ['flag', 'idle_neutral_01', 6.68]]) add(name, cut(file, 1, 1 + len, (P, t) => POSE[name](P, R, sex, Object.assign(drift(t), { t }))), 0, len);
  return { R, clips, rows };
}
