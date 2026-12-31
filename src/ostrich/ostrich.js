// The ostrich: shared model, per-bird materials and pose. createOstrichFactory(ctx) -> { create(breedId, {number, seed}) -> actor }
import * as THREE from 'three';
import { breedById } from '../../shared/roster.js';
import { loadModel } from './model.js';
import { createMaterials } from './materials.js';
import { createRigShared, Rig } from './rig.js';
import { strideLength } from '../../shared/config.js';
import { createFar } from './far.js';

class PoseSkeleton extends THREE.Skeleton { // the rig writes skin matrices directly, there are no bone objects
  constructor(count) { super(Array.from({ length: count }, () => new THREE.Bone())); this.dirty = true; }
  update() { if (this.boneTexture && this.dirty) { this.boneTexture.needsUpdate = true; this.dirty = false; } }
}
const LOD = { low: [5, 16], medium: [7, 22], high: [8, 30], ultra: [14, 45] }, tmp = new THREE.Vector3();

export async function createOstrichFactory(ctx) {
  const model = await loadModel(ctx.renderer), mats = createMaterials(model.tex), rigShared = createRigShared(model.meta), ranges = LOD[ctx.quality] || LOD.high, patch = (m) => ctx.patchMaterial(m), I = new THREE.Matrix4(); let n = 0;
  function create(breedId, { number = 1, seed = 1, wild = false, scale, shadow: casts = true } = {}) {
    const breed = breedById(breedId), sc = wild ? scale ?? 0.9 + 0.16 * Math.abs(Math.sin(seed * 7.77) * 43.7 % 1) : 1, young = sc < 0.75, H = ctx.heights;
    const M = mats.bird(breed, number, seed, wild ? { young } : null), rig = new Rig(rigShared, seed + 13, sc === 1 ? H : { heightAt: (x, z) => H.heightAt(x * sc, z * sc) / sc, normalAt: (x, z, o) => H.normalAt(x * sc, z * sc, o) }, wild, young ? 1.17 : 1), skel = new PoseSkeleton(rigShared.count), root = new THREE.Group(), meshes = []; skel.computeBoneTexture(); skel.boneMatrices.set(rig.m.subarray(0)); rig.m = skel.boneMatrices;
    root.name = 'ostrich-' + breedId; let lod = 0, hairs = false; n++; // hairs: bristles and down, only within 6 m
    for (const m of [M.skin, M.feather, M.fringe, M.eye, M.cloth]) patch(m);
    const part = (geo, mat, { shadow = true, order = 0, fringe = false } = {}) => {
      const m = new THREE.SkinnedMesh(geo, mat); m.bindMode = THREE.DetachedBindMode; m.bind(skel, I); m.boundingSphere = geo.boundingSphere; m.castShadow = shadow; m.receiveShadow = true; m.renderOrder = order; m.matrixAutoUpdate = false; const L = geo.userData.lods, n = wild ? 1 : 3; // wild birds have plumes where the racers carry the cloth
      m.onBeforeRender = wild ? (_r, _s, cam) => { lod = pick(cam); const r = L[lod]; const x = fringe || !hairs ? 0 : r[4] || 0; geo.setDrawRange(fringe ? r[2] : r[0] - x, fringe ? r[1] - r[2] + r[0] : r[n] + x); } : () => { const r = L[lod]; const x = hairs ? r[4] || 0 : 0; fringe ? geo.setDrawRange(r[2], r[3] - r[2] + r[0]) : geo.setDrawRange(r[0] - x, r[n] + x); }; m.onBeforeShadow = (_r, _o, _c, sc) => { const wide = sc.right > 18, r = L[wide ? 2 : Math.max(1, lod)]; geo.setDrawRange(r[0], r[n]); }; m.userData.fringe = fringe; meshes.push(m); root.add(m); return m;
    };
    part(model.geo.skin, M.skin); const f = part(model.geo.feather, M.feather); f.customDepthMaterial = M.depth; const fr = part(model.geo.feather, M.fringe, { shadow: false, order: 5, fringe: true }); const eye = part(model.geo.eye, M.eye, { shadow: false }), cl = wild ? null : part(model.geo.cloth, M.cloth); void cl;
    if (wild) root.scale.setScalar(sc); const setShadow = (on) => { for (const m of meshes) if (m !== fr && m !== eye) m.castShadow = on; }; if (!casts) setShadow(false);
    const near = wild ? 0.7 / sc : 1, pick = (cam) => { const d = tmp.copy(cam.position).distanceTo(root.position) * (cam.fov || 50) / 50 * near; return d < ranges[0] ? 0 : d < ranges[1] ? 1 : 2; }, W = wild ? { stride: seed * 0.37 % 1, anim: 'run', animT: 0, grounded: true } : null;
    ctx.scene.add(root); const last = { x: 0, y: 0, z: 0 }, look = new THREE.Vector3(), abs = (o, p) => o.set(p.x * sc + last.x, p.y * sc + last.y, p.z * sc + last.z);
    return {
      breed: breedId, object3D: root, rig, materials: M, scale: sc, setShadow, setVisible(on) { root.visible = on; }, reset() { rig.reset(); },
      update(dt, r, frame) {
        const world = r; if (wild) { // the rig works at full size: scale the world to it, and drive the stride from the real speed so that small birds step faster
          const v = r.speed || 0, a = r.anim || 'run', d = Math.min(dt, 0.5); W.x = r.x / sc; W.y = r.y / sc; W.z = r.z / sc; W.yaw = r.yaw; W.speed = v / sc; W.vx = (r.vx ?? Math.sin(r.yaw) * v) / sc; W.vz = (r.vz ?? Math.cos(r.yaw) * v) / sc; W.vy = 0; W.lean = r.lean || 0; W.stride += W.speed / strideLength(W.speed) * d; if (a !== W.anim) { W.anim = a; W.animT = 0; } else W.animT += d;
          W.graze = r.graze; W.excite = r.excite; W.preen = r.preen; W.lookAt = r.lookAt ? look.copy(r.lookAt).divideScalar(sc) : null; r = W; }
        rig.canPeck = frame?.mode !== 'race' || frame?.phase === 'finish'; rig.update(dt, r); skel.dirty = true; last.x = world.x; last.y = world.y; last.z = world.z; root.position.copy(last); root.updateMatrix(); for (const m of meshes) { m.matrixWorld.copy(root.matrix); m.matrixWorldNeedsUpdate = false; }
        const cam = frame?.camera || ctx.camera, d = tmp.copy(cam.position).distanceTo(root.position) * (cam.fov || 50) / 50 * near; lod = d < ranges[0] ? 0 : d < ranges[1] ? 1 : 2; if (d < ranges[0] * 1.08 && lod === 1 && this._l === 0) lod = 0; this._l = lod; if (this.forceLod !== undefined) lod = this.forceLod; fr.visible = d < ranges[0] * 0.55 && lod === 0; eye.visible = lod < 2; hairs = lod === 0 && d < 6;
        const u = M.u, w = ctx.uniforms.uWind?.value; u.uMotion.value.x = rig.t; u.uMotion.value.w = lod; u.uMotion.value.y = rig.flutter; u.uExert.value = rig.exert; const L = u.uLag.value.copy(rig.lag).multiplyScalar(0.9); // headwind presses the plumes back
        L.x -= (r.vx || 0) * 0.011; L.z -= (r.vz || 0) * 0.011; L.y += 0.004 * r.speed; if (w) { const g = 0.5 + 0.5 * Math.sin(rig.t * 1.1 + seed) * Math.sin(rig.t * 0.37); L.x += w.x * 0.03 * g; L.z += w.z * 0.03 * g; }
      },
      getFootWorld(foot, out) { return abs(out, rig.legs[foot].pad); }, getHeadWorld(out) { return abs(out, rig.headPos); }, getBodyWorld(out) { return abs(out, rig.bodyPos); },
      dispose() { ctx.scene.remove(root); skel.dispose(); M.dispose(); },
    };
  }
  return { create, get count() { return n; }, model, ...createFar(model, rigShared, mats, patch) };
}
