// Everything that flies up off the ground. createDust(ctx) -> { update(dt, frame), reset(), renderPass(args) }
// renderPass({renderer, input, output, depthTexture, width, height}) is called by render/pipeline.js after the scene and before temporal AA.
import { createBillows, SEQ } from './billows.js';
import { createGrit, GRIT } from './grit.js';
import { createFeathers } from './feathers.js';
import { createAmbient } from './ambient.js';
// linear dust albedo per surface: road = fine red dust, verge = paler gravel, veld = sandy
export const SOIL = { road: [0.66, 0.485, 0.36], verge: [0.66, 0.51, 0.395], veld: [0.70, 0.56, 0.43],
  sand: [0.78, 0.71, 0.60], wet: [0.80, 0.84, 0.86], tar: [0.52, 0.49, 0.45], paving: [0.60, 0.57, 0.52], grass: [0.62, 0.54, 0.42] };
const AMOUNT = { tar: 0.10, paving: 0.16, grass: 0.34, sand: 0.85, wet: 0.5 }; // how much a strike lifts, 1 = the Karoo road
// How the cloud behaves. Beach sand is coarse: it is thrown, not raised. It falls back within a second, nothing hangs behind the pack. Karoo surfaces have no entry and stay as they are.
const PLAIN = { life: 1, size: 1, dens: 1, fall: 0, roll: 1, veil: 1, grit: 1, up: 1 };
const TRAIT = { sand: { life: 0.30, size: 0.54, dens: 0.72, fall: -2.2, roll: 0.22, veil: 0, grit: 4.2, up: 1.5 }, wet: { life: 0.22, size: 0.40, dens: 0.55, fall: -3.5, roll: 0, veil: 0, grit: 2.6, up: 1.15 },
  tar: { life: 0.55, size: 0.60, dens: 0.8, fall: 0, roll: 0.5, veil: 0.25, grit: 0.7, up: 0.6 }, paving: { life: 0.6, size: 0.65, dens: 0.85, fall: 0, roll: 0.6, veil: 0.3, grit: 0.8, up: 0.7 }, grass: { life: 0.6, size: 0.75, dens: 0.8, fall: -0.4, roll: 0.6, veil: 0.2, grit: 1.4, up: 1 } };
const STONE = { road: [0.30, 0.17, 0.10], verge: [0.34, 0.26, 0.20], veld: [0.33, 0.22, 0.14], sand: [0.62, 0.55, 0.45], wet: [0.74, 0.79, 0.82], tar: [0.16, 0.155, 0.15], paving: [0.34, 0.32, 0.29], grass: [0.24, 0.19, 0.12] }, GRASS = [0.52, 0.40, 0.20];
const rnd = (a, b) => a + Math.random() * (b - a), rs = (a) => (Math.random() * 2 - 1) * a, clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

export async function createDust(ctx) {
  const bill = await createBillows(ctx), grit = createGrit(ctx), feathers = createFeathers(ctx), amb = createAmbient(ctx, bill, SOIL), H = ctx.heights, n = {}, Q = { low: 0.4, medium: 0.7, high: 1, ultra: 1.25 }[ctx.quality] || 1;
  const mem = new Map(), G = { y: 0, gx: 0, gz: 0 }; const ground = (x, z) => { G.y = H.heightAt(x, z); H.normalAt(x, z, n); G.gx = -n.x / n.y; G.gz = -n.z / n.y; return G; };
  const stats = { cpu: 0 }, TOWN = ctx.track.id !== 'karoo';
  let T = PLAIN; const on = (surface) => { K = AMOUNT[surface] ?? 1; T = TRAIT[surface] || PLAIN; }, wetOr = (s, x, z) => (TOWN && s === 'sand' && H.heightAt(x, z) < 0.95 ? 'wet' : s), under = (x, z) => wetOr(H.surfaceAt(x, z), x, z);
  let K = 1; const chance = (x) => { x *= K; return (x | 0) + (Math.random() < x % 1 ? 1 : 0); };
  function puff(x, y, z, vx, vy, vz, seq, s0, s1, life, dens, c, drag, rise) {
    const p = bill.P(), k = rnd(0.92, 1.08); p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.seq = seq; p.s0 = s0; p.s1 = s1 * T.size; p.life = life * T.life; p.dens = dens * (0.35 + 0.65 * K) * T.dens; p.drag = drag; p.rise = rise + T.fall; p.g = G.y; p.gx = G.gx; p.gz = G.gz; p.r = c[0] * k; p.gc = c[1] * k; p.b = c[2] * k * rnd(0.95, 1.05); p.rot = seq === SEQ.jet ? 0 : rs(seq === SEQ.roll ? 0.85 : 0.6); p.rotV = rs(0.09); return p;
  }
  function debris(x, z, dx, dz, pow, surface, count, up = 1) { // dx,dz = unit direction of the throw
    on(surface); const st = STONE[surface], so = SOIL[surface]; for (let i = chance(count * Q * T.grit); i > 0; i--) { const r = Math.random(), veld = surface === 'veld' || surface === 'grass'; let kind, size, c = st;
      if (veld && r < 0.22) { kind = GRIT.grass; size = rnd(0.008, 0.02); c = GRASS; } else if (r < (surface === 'verge' ? 0.5 : 0.8)) { kind = GRIT.sand; size = rnd(0.005, 0.014); c = so; } else if (r < 0.94) { kind = GRIT.stone; size = rnd(0.01, surface === 'verge' ? 0.036 : 0.024); } else { kind = GRIT.clod; size = rnd(0.018, 0.045); }
      const sp = rnd(0.8, 6.2) * pow * (kind === GRIT.sand ? 1.15 : 1), a = rs(0.65), ca = Math.cos(a), sa = Math.sin(a), k = rnd(0.7, 1.15) * (kind === GRIT.sand ? 0.75 : 1);
      grit.add(x + rs(0.07), G.y + 0.02, z + rs(0.07), (dx * ca - dz * sa) * sp, rnd(0.5, 3.9) * (0.4 + 0.6 * pow) * up * T.up, (dx * sa + dz * ca) * sp, size, G.y, G.gx, G.gz, rnd(2.5, 5), c[0] * k, c[1] * k, c[2] * k, kind); } }
  // One foot strikes: a fast low sheet behind, a billow that rises and rolls, a veil that hangs for seconds.
  function strike(x, z, vx, vz, speed, pow, surface, skid) {
    on(surface);
    ground(x, z); const c = SOIL[surface], l = Math.hypot(vx, vz) || 1, fx = vx / l, fz = vz / l, lx = fz, lz = -fx, g = G.y, big = surface === 'veld' ? 0.85 : surface === 'verge' ? 0.8 : 1, w = ctx.uniforms.uWind.value; let p;
    for (let i = chance((1.5 + pow * 1.3) * Q); i > 0; i--) { const back = rnd(1.2, 4.4) * pow, sd = rs(1.5) * pow; // sheet
      p = puff(x - fx * 0.12 + lx * rs(0.08), g + rnd(0.03, 0.1), z - fz * 0.12 + lz * rs(0.08), -fx * back + lx * sd + vx * 0.04, rnd(0.35, 1.5) * pow, -fz * back + lz * sd + vz * 0.04, SEQ.jet, rnd(0.18, 0.28), rnd(0.8, 1.5) * (0.55 + 0.45 * pow), rnd(0.55, 1.15), rnd(1.6, 2.8) * pow * big, c, 3.6, 0); p.asp = rnd(1.1, 1.5); p.fadeIn = 0.03; p.grow = 3.4; p.f1 = 15; bill.spawn(); }
    for (let i = chance((0.9 + pow * 0.9) * Q); i > 0; i--) { // burst
      p = puff(x + rs(0.12), g + rnd(0.06, 0.16), z + rs(0.12), vx * rnd(0.03, 0.14) + rs(0.7) * pow, rnd(0.6, 1.8) * pow, vz * rnd(0.03, 0.14) + rs(0.7) * pow, Math.random() < 0.5 ? SEQ.burst : SEQ.roll, rnd(0.22, 0.34), rnd(1.0, 1.9) * (0.5 + 0.5 * pow), rnd(1.5, 3.0), rnd(1.3, 2.2) * pow * big, c, 2.6, 0.16); p.asp = rnd(0.95, 1.25); p.fadeIn = 0.06; p.grow = 3; bill.spawn(); }
    if (pow > 0.22) for (let i = chance((1.0 + pow * 1.3 + skid * 0.5) * Q * T.roll); i > 0; i--) { // rolling billows in the wake of the body, laid along the whole step
      const u = Math.random() * speed * 0.21, sw = 1 - 0.3 * Math.random(); p = puff(x + rs(0.4) - fx * u, g + rnd(0.15, 0.4), z + rs(0.4) - fz * u, vx * rnd(0.06, 0.26) * sw + rs(0.6), rnd(0.4, 1.3) * pow, vz * rnd(0.05, 0.2) + rs(0.5), Math.random() < 0.6 ? SEQ.roll : SEQ.drift, rnd(0.4, 0.65), rnd(1.7, 3.1) * (0.55 + 0.45 * pow), rnd(3, 5.4), rnd(0.75, 1.35) * pow * big, c, 1.6, 0.22); p.asp = rnd(1.05, 1.5); p.fadeIn = 0.22; p.grow = 2.4; bill.spawn(); }
    if (pow > 0.4) for (let i = chance((0.7 + pow * 0.7) * Q * T.veil); i > 0; i--) { // the veil that hangs behind the pack
      const u = Math.random() * speed * 0.25; p = puff(x + rs(0.6) - fx * u, g + rnd(0.35, 0.9), z + rs(0.6) - fz * u, vx * 0.05 + rs(0.3), 0.35, vz * 0.05 + rs(0.3), SEQ.drift, rnd(1.0, 1.6), rnd(3.4, 6.4), rnd(6, 10), rnd(0.34, 0.62) * pow * big, c, 0.9, rnd(0.2, 0.62)); p.asp = rnd(1.1, 1.7); p.fadeIn = 1.1; p.grow = 1.7; p.f0 = rnd(0, 4); bill.spawn(); }
    debris(x, z, -fx, -fz, 0.35 + pow * 0.75, surface, (surface === 'verge' ? 34 : 24) * pow * (0.6 + skid)); }
  function ring(x, z, pow, surface, vx = 0, vz = 0) { on(surface); ground(x, z); const c = SOIL[surface], N = Math.max(4, Math.round(9 * Q * K)), o = Math.random() * 6; for (let i = 0; i < N; i++) { const a = o + i / N * 6.283 + rs(0.25), ca = Math.cos(a), sa = Math.sin(a), s = rnd(1.6, 3.6) * pow, p = puff(x + ca * 0.2, G.y + 0.08, z + sa * 0.2, ca * s + vx * 0.25, rnd(0.2, 0.8) * pow, sa * s + vz * 0.25, i & 1 ? SEQ.jet : SEQ.roll, 0.2, rnd(0.7, 1.4) * (0.5 + 0.5 * pow), rnd(0.9, 2.2), rnd(0.9, 1.5) * pow, c, 3, 0.1); p.fadeIn = 0.05; bill.spawn(); } debris(x, z, 1, 0, pow, surface, 5); debris(x, z, -1, 0, pow, surface, 5); }
  function slide(r, dt, k) { const sp = Math.hypot(r.vx, r.vz); if (sp < 0.8) return; on(under(r.x, r.z)); for (let i = chance(dt * 34 * k * Q); i > 0; i--) { const x = r.x + rs(0.5), z = r.z + rs(0.5); ground(x, z); const c = SOIL[under(x, z)], big = Math.random() < 0.4, p = puff(x, G.y + 0.15, z, r.vx * rnd(0.2, 0.75) + rs(1.4), rnd(0.4, 2.1) * Math.min(1, sp / 8), r.vz * rnd(0.2, 0.75) + rs(1.4), big ? SEQ.roll : SEQ.burst, rnd(0.25, 0.4), big ? rnd(1.8, 3) : rnd(0.9, 1.5), big ? rnd(3, 6) : rnd(1.2, 2.4), rnd(0.8, 1.5), c, 2, 0.2); p.fadeIn = 0.08; bill.spawn(); if (Math.random() < 0.7) debris(x, z, r.vx / sp, r.vz / sp, 0.9, under(x, z), 2.5); } }

  const byId = (frame, id) => { for (let i = 0; i < frame.racers.length; i++) if (frame.racers[i].id === id) return frame.racers[i]; return null; };
  function event(e, frame) {
    if (e.type === 'hit') { const v = byId(frame, e.victim), pw = 0.35 + 0.65 * (e.power ?? 0.6), x = e.x ?? v?.x, y = e.y ?? (v ? v.y + 1.3 : 1), z = e.z ?? v?.z; if (x === undefined) return; const vx = v?.vx || 0, vz = v?.vz || 0;
      feathers.burst(x, y, z, vx, vz, v?.breed, Math.round((14 + 30 * pw) * Math.max(0.5, Q)), pw); K = 1; T = PLAIN; ground(x, z); // dust knocked out of the plumage: greyer and finer than the road
      for (let i = Math.round((5 + 6 * pw) * Q); i > 0; i--) { const a = Math.random() * 6.283, s = rnd(0.5, 2.6) * pw, p = puff(x + rs(0.15), y + rs(0.15), z + rs(0.15), vx * 0.7 + Math.cos(a) * s, rs(1.2) + 0.4, vz * 0.7 + Math.sin(a) * s, i & 1 ? SEQ.burst : SEQ.roll, rnd(0.16, 0.26), rnd(0.55, 1.1), rnd(0.7, 1.7), rnd(0.6, 1.1) * pw, [0.60, 0.47, 0.34], 2.8, -0.1); p.fadeIn = 0.04; bill.spawn(); }
      if (v) ring(v.x, v.z, 0.5 * pw + 0.25, under(v.x, v.z), vx, vz);
    } else if (e.type === 'land') { const r = byId(frame, e.id), x = e.x ?? r?.x, z = e.z ?? r?.z; if (x === undefined) return; const s = under(x, z), pw = 0.6 + 0.6 * (e.power ?? 0.6), vx = r?.vx || 0, vz = r?.vz || 0, l = Math.hypot(vx, vz) || 1; for (const o of [-0.2, 0.2]) strike(x + vz / l * o, z - vx / l * o, vx, vz, l, Math.min(1.7, pw * 1.35), s, 0.8); ring(x, z, pw * 1.15, s, vx * 0.6, vz * 0.6);
    } else if (e.type === 'fall') { const r = byId(frame, e.id); if (r) { ring(r.x, r.z, 1.1, under(r.x, r.z), r.vx, r.vz); feathers.burst(r.x, r.y + 0.6, r.z, r.vx, r.vz, r.breed, Math.round(8 * Q), 0.3); }
    } else if (e.type === 'stumble') { const r = byId(frame, e.id); if (r) { const l = r.speed || 1; for (let i = 0; i < 3; i++) strike(r.x + r.vx / l * i * 0.3 + rs(0.2), r.z + r.vz / l * i * 0.3 + rs(0.2), r.vx, r.vz, l, 0.85, under(r.x, r.z), 1); }
    } else if (e.type === 'jump') { const r = byId(frame, e.id); if (r) strike(r.x, r.z, r.vx, r.vz, r.speed, 1.1, under(r.x, r.z), 0.5);
    } else if (e.type === 'go') { for (const r of frame.racers) { const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw), s = under(r.x, r.z); mem.set(r.id, { v: r.speed, a: 0, go: 1.6 }); for (const o of [-0.2, 0.2]) strike(r.x + fz * o, r.z - fx * o, fx * 3, fz * 3, 3, 1.25, s, 1);
        on(s); ground(r.x, r.z); const c = SOIL[s]; for (let i = Math.round(5 * Q); i > 0; i--) { const back = rnd(1, 4.5), p = puff(r.x - fx * rnd(0.2, 1) + fz * rs(0.7), G.y + 0.2, r.z - fz * rnd(0.2, 1) - fx * rs(0.7), -fx * back + rs(0.9), rnd(0.8, 2.6), -fz * back + rs(0.9), i & 1 ? SEQ.roll : SEQ.burst, rnd(0.35, 0.5), rnd(1.9, 3.4), rnd(3.5, 7), rnd(0.8, 1.4), c, 1.9, 0.25); p.fadeIn = 0.12; bill.spawn(); } } }
  }
  const empty = [];
  return {
    billows: bill, ambient: amb, feathers, grit, stats, shadowUniforms: bill.smUniforms, renderPass: bill.renderPass,
    update(dt, frame) {
      const t0 = performance.now();
      if (dt > 0) {
        for (const r of frame.racers) { let m = mem.get(r.id); if (!m) mem.set(r.id, (m = { v: r.speed, a: 0, go: 0 })); m.a += ((r.speed - m.v) / dt - m.a) * Math.min(1, dt * 8); m.v = r.speed; m.go = Math.max(0, m.go - dt); if (r.anim === 'fall' && r.grounded !== false) slide(r, dt, 1); else if (m.a < -7 && r.speed > 4 && r.grounded) slide(r, dt, clamp01(-m.a / 22)); }
        for (const f of frame.footfalls) { const r = byId(frame, f.id), m = mem.get(f.id), k = clamp01(f.speed / 19), turn = Math.abs(r?.steer || 0) * clamp01(f.speed / 12), acc = clamp01(Math.abs(m?.a || 0) / 9) + (m?.go > 0 ? 0.5 : 0), pow = 0.10 + 0.86 * Math.pow(k, 1.35) + 0.4 * acc + 0.22 * turn; strike(f.x, f.z, f.vx, f.vz, f.speed, Math.min(1.5, pow * rnd(0.8, 1.2)), wetOr(f.surface, f.x, f.z), turn + acc * 0.7);
          if (turn > 0.45) { on(wetOr(f.surface, f.x, f.z)); ground(f.x, f.z); const s = Math.sign(r.steer), l = Math.hypot(f.vx, f.vz) || 1, lx = f.vz / l, lz = -f.vx / l, p = puff(f.x, G.y + 0.1, f.z, -lx * s * rnd(1.5, 4) * turn + f.vx * 0.1, rnd(0.4, 1.2), -lz * s * rnd(1.5, 4) * turn + f.vz * 0.1, SEQ.jet, 0.24, rnd(1, 1.6), rnd(0.9, 1.7), 1.6 * turn, SOIL[f.surface], 3, 0.1); bill.spawn(); debris(f.x, f.z, -lx * s, -lz * s, 1, f.surface, 5 * turn); } }
        for (const e of frame.events) event(e, frame);
        amb.update(dt, frame); feathers.update(dt, ctx.uniforms.uWind.value);
      }
      bill.update(dt, dt > 0 ? frame.racers : empty, ctx.camera); grit.flush(); stats.cpu += (performance.now() - t0 - stats.cpu) * 0.05; stats.count = bill.count;
    },
    reset() { bill.reset(); grit.reset(); feathers.reset(); amb.reset(); mem.clear(); ctx.systems.decals?.reset?.(); },
  };
}
