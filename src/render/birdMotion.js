// Per-limb motion of the racers for the velocity pass. Every bird is a set of capsules, one per bone (feet, legs, body, wings, neck, head).
// A pixel near a bird takes the motion of its nearest capsule. Texture layout, one row per racer, 5 texels per capsule:
//   [A.xyz, 1 / reach] [B.xyz, blur share] [3 rows: previous position = rows * (q, 1)], all relative to the racer position of this frame.
import * as THREE from 'three';

// name, bone, joint A, joint B, reach (m), blur share (legs keep more of their own blur than the body)
const LEG = (s) => [['toe', 'toe3a', 'mtp', 't3tip', 0.075, 0.6], ['tarsus', 'tarsus', 'ankle', 'mtp', 0.10, 0.6], ['tibia', 'tibia', 'knee', 'ankle', 0.17, 0.45], ['femur', 'femur', 'hip', 'knee', 0.24, 0.25]].map(([, b, a, e, r, k]) => [b + s, a, e, r, k, s]);
const L = LEG('L'), R = LEG('R');
const SEGS = [L[0], R[0], L[1], R[1], L[2], R[2], L[3], R[3], ['body', [0, 1.22, -0.80], [0, 1.33, 0.36], 0.78, 0.2, ''], ['wing1L', 'shoulder', 'wtip', 0.48, 0.25, 'L'], ['wing1R', 'shoulder', 'wtip', 0.48, 0.25, 'R'],
  ['neck1', 0, 2, 0.17, 0.2, ''], ['neck3', 2, 4, 0.13, 0.2, ''], ['neck5', 4, 6, 0.12, 0.2, ''], ['neck7', 6, 8, 0.12, 0.2, ''], ['neck9', 8, 10, 0.12, 0.2, ''], ['head', [0, 2.3, 0.72], [0, 2.32, 0.92], 0.17, 0.2, '']];
export const BIRD_SEGS = SEGS.length, MAX = 8;

export const BIRD_VELOCITY_GLSL = /* glsl */`
uniform mat4 uInvVP, uPrevVP; uniform vec4 uRacA[${MAX}]; uniform int uRacN; uniform highp sampler2D tBones;
// xy = how far this point moved on screen since the last frame (uv), z = blur share of a bird (0 = not a bird)
float birdFade = 1.0; // after the call: 1 = solid, less = the see-through rival of the chase view (uRacA.w holds 1 - fade)
vec3 velocityAt(vec2 uv, float d) {
  vec4 w = uInvVP * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); vec3 p = w.xyz / w.w; float best = 1.0, share = 0.0; ivec2 at = ivec2(-1);
  if (d < 1.0) for (int i = 0; i < uRacN; i++) { vec3 q = p - uRacA[i].xyz; if (dot(q.xz, q.xz) > 5.0 || q.y < -0.4 || q.y > 3.4) continue;
    int s0 = q.y > 1.55 ? 8 : 0, s1 = q.y < 0.16 ? 4 : ${BIRD_SEGS};
    for (int s = s0; s < s1; s++) { vec4 a = texelFetch(tBones, ivec2(s * 5, i), 0), b = texelFetch(tBones, ivec2(s * 5 + 1, i), 0); vec3 ab = b.xyz - a.xyz, aq = q - a.xyz;
      float k = length(aq - ab * clamp(dot(aq, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0)) * a.w; if (k < best) { best = k; share = b.w; at = ivec2(s * 5 + 2, i); } } }
  if (at.x >= 0) { vec4 q = vec4(p - uRacA[at.y].xyz, 1.0); p = vec3(dot(texelFetch(tBones, at, 0), q), dot(texelFetch(tBones, at + ivec2(1, 0), 0), q), dot(texelFetch(tBones, at + ivec2(2, 0), 0), q)); }
  birdFade = at.y >= 0 ? 1.0 - uRacA[at.y].w : 1.0; vec4 h = uPrevVP * vec4(p, 1.0); return vec3(uv - (h.xy / h.w * 0.5 + 0.5), share);
}
`;

export function createBirdMotion(ctx, shared) {
  const W = BIRD_SEGS * 5, data = new Float32Array(W * MAX * 4), tex = new THREE.DataTexture(data, W, MAX, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true;
  shared.tBones = { value: tex }; const prev = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), M = new THREE.Matrix4(), P = new THREE.Matrix4(); let segs = null, tick = 0;
  function build() { // bind pose joints from the model file
    const meta = ctx.systems.ostrich?.model?.meta; if (!meta?.joints) return null;
    const joint = (j, s) => { if (typeof j === 'number') return new THREE.Vector3(...meta.neck[j]); const v = new THREE.Vector3(...(Array.isArray(j) ? j : meta.joints[j])); if (s === 'R') v.x = -v.x; return v; };
    return SEGS.map(([bone, j0, j1, reach, share, s]) => ({ o: meta.bones.indexOf(bone) * 16, a: joint(j0, s), b: joint(j1, s), inv: 1 / reach, share }));
  }
  return function update(frame) {
    segs ||= build(); let n = 0; tick++;
    for (const r of frame.racers) {
      if (n >= MAX) break; const rig = frame.actors?.get(r.id)?.rig, m = rig?.m; shared.uRacA.value[n].set(r.x, r.y, r.z, 1 - (frame.actors?.get(r.id)?.nearFade?.value ?? 1));
      let p = prev.get(r.id); const fresh = !p || p.tick !== tick - 1 || Math.hypot(p.x - r.x, p.z - r.z) > 6 || (m && !p.m); if (!p) prev.set(r.id, p = {}); if (m && !p.m) p.m = new Float32Array(m.length);
      const dx = fresh ? r.x : p.x, dy = fresh ? r.y : p.y, dz = fresh ? r.z : p.z, dyaw = fresh ? 0 : p.yaw - r.yaw;
      for (let i = 0; i < BIRD_SEGS; i++) {
        const o = (n * W + i * 5) * 4; let s;
        if (m && segs) { s = segs[i]; M.fromArray(m, s.o); a.copy(s.a).applyMatrix4(M); b.copy(s.b).applyMatrix4(M); if (fresh) P.identity(); else P.fromArray(p.m, s.o).multiply(M.invert()); data.set([a.x, a.y, a.z, s.inv, b.x, b.y, b.z, s.share], o); }
        else { P.makeRotationY(dyaw); data.set(i === 8 ? [0, 0.9, 0, 1 / 1.1, 0, 1.6, 0, 0.25] : [0, -99, 0, 1, 0, -99, 0, 0], o); } // no rig: one rigid body
        const e = P.elements; data.set([e[0], e[4], e[8], e[12] + dx, e[1], e[5], e[9], e[13] + dy, e[2], e[6], e[10], e[14] + dz], o + 8);
      }
      if (m) p.m.set(m); p.x = r.x; p.y = r.y; p.z = r.z; p.yaw = r.yaw; p.tick = tick; n++;
    }
    shared.uRacN.value = n; if (n) tex.needsUpdate = true;
  };
}
