// What you hear in Cape Town and not in the Karoo: the sea on its own side, waves that break where the picture breaks them, gulls, the city and its walls, taxis, the people beside the road.
// createCape(kit) -> { update(now, dt, race, p), steps, surface(id) }. kit = the mixer parts from engine.js.
import { shore, zones } from '../../shared/capetown.js';
const PERIOD = 9.2, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), fract = (x) => x - Math.floor(x), ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// The wave clock of src/world/capetown/sea-glsl.js (seaJit, seaAmp). Change it there, change it here.
const hash = (x, y) => { let a = fract(x * 0.1031), b = fract(y * 0.1031), c = a; const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fract((a + b) * c); };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); const m = (a, b, t) => a + (b - a) * t; return m(m(hash(i, j), hash(i + 1, j), u), m(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
const along = (x, z) => x * 0.94 + z * 0.34, jit = (al) => 0.2 * (vn(al / 75, 3) - 0.5) + 0.05 * (vn(al / 14, 9) - 0.5), amp = (n, al) => (0.52 + 0.55 * hash(n, 4) + 0.22 * Math.sin(n * 1.05)) * (0.62 + 0.76 * vn(al / 48 + n * 7.7, n * 3.1));

export function createCape({ ac, G, to, get, play, level, place, pick, vary, rand, L, near, far, world, amb, toBuffer, track, landmarks }) {
  const Z = zones(track), slapIn = G(0), slap = ac.createConvolver(), slapOut = G(0.85), q = {}, foot = { sand: 'sand', paving: 'paving', grass: 'veld' }, last = new Map(), next = {}, flocks = (landmarks.flocks || []).map((k) => ({ k, up: k.up })), waves = [];
  near.connect(slapIn); far.connect(slapIn); slapIn.connect(slap).connect(slapOut).connect(world);
  let tick = 0, d = 40, sx = 0, sz = -1, walls = 0, town = 0; const T0 = () => landmarks.time?.() ?? ac.currentTime, arrive = landmarks.sea || ((x, z, c) => along(x, z) * 0.05 + (c === 3 ? 5.5 : 0)); // seconds, from the sea in the picture. Without it: a wave front that walks along the beach
  function where() {
    [sx, sz, d] = toSea(L.x, L.z);
    track.project(L.x, L.z, q); const off = Math.min(track.mod(Z.cityFrom - q.s), track.mod(q.s - Z.cityTo)), inside = q.s > Z.cityFrom && q.s < Z.cityTo; walls = inside && q.dist < 40 ? ease(0, 40, q.s - Z.cityFrom) * ease(0, 40, Z.cityTo - q.s) : 0; town = inside ? 1 : Math.exp(-off / 210);
  }
  const lead = new WeakMap(), crash = (name) => { // seconds from the start of the clip to the fall of the wave, so that a recorded clip breaks on time too
    const b = get(name); if (!b) return 1.1; if (lead.has(b)) return lead.get(b); const x = b.getChannelData(0), w = Math.round(b.sampleRate * 0.05), e = []; for (let o = 0; o + w <= x.length; o += w) { let s = 0; for (let i = o; i < o + w; i++) s += x[i] * x[i]; e.push(s); } const top = Math.max(...e), t = Math.max(0, e.findIndex((v) => v > top * 0.3)) * 0.05; lead.set(b, t); return t; };
  const again = (name, min, max, now) => { if (next[name] === undefined) next[name] = now + rand() * min; if (now < next[name]) return false; next[name] = now + min + rand() * (max - min); return true; };
  const toSea = (x, z) => { const gx = shore(x + 3, z) - shore(x - 3, z), gz = shore(x, z + 3) - shore(x, z - 3), l = Math.hypot(gx, gz) || 1; return [-gx / l, -gz / l, shore(x, z)]; };
  for (let m = -130; m < Z.sandTo + 140; m += 36) { const p = track.sample(m), [ux, uz, dd] = toSea(p.x, p.z); if (dd < 130) { const x = p.x + ux * dd, z = p.z + uz * dd; waves.push({ x: x + ux * 17, z: z + uz * 17, c: 0, n: null, at: -9 }, { x, z, c: 3, n: null, at: -9 }); } } // fixed places along the beach: where a wave falls, and the wet sand behind it
  function surf(now) { // a crest is there when (time - arrival) / PERIOD is a whole number
    const t = T0(); for (const w of waves) {
      const far = Math.hypot(w.x - L.x, w.z - L.z), fall = w.c === 0; if (far > (fall ? 88 : 48)) { w.n = null; continue; } const al = along(w.x, w.z), n = Math.floor((t + (fall ? 1.1 : 0.3) - arrive(w.x, w.z, w.c)) / PERIOD + jit(al)), go = w.n !== null && n > w.n && now - w.at > 3.5; w.n = n; if (!go) continue; w.at = now;
      if (fall) { const c = pick('breaker', 3); play(c, { at: Math.max(0, 1.1 - crash(c)), pos: { x: w.x, z: w.z, y: 0.5 }, ref: 20, roll: 1.3, gain: 0.72 * clamp(amp(n, al) * 1.15, 0.25, 1.3), rate: vary(0.1), bus: amb, prio: 0 }); }
      else play(pick('runup', 3), { pos: { x: w.x, z: w.z, y: 0 }, ref: 11, roll: 1.5, gain: 0.3, rate: vary(0.12), lp: 13000 * Math.exp(-far / 90) + 900, bus: amb, prio: 0 });
    }
  }
  // ---- traffic. landmarks.hoots = [{ x, y, z, t }], newest last. Entries within a second of each other are one hoot
  const fleet = landmarks.cars || [], keyOf = new Map(fleet.map((c, i) => [c.v, i])), horns = []; let hootT = T0(), quiet = 0, hooted = 0;
  function horn(pos, gain, rate, now, lp) { for (let i = horns.length; i--;) if (horns[i] < now) horns.splice(i, 1); if (horns.length > 1 || now < quiet) return; quiet = now + 3 + rand() * 2.5; horns.push(now + 1); hooted++; play(pick('hooter', 3), { pos, ref: 13, roll: 1.2, gain, rate, lp, prio: 1 }); }
  function hoots(now) {
    const t = T0(), l = landmarks.hoots; if (!l?.length) return; if (hootT > t + 2) hootT = t - 1; let e = null; for (const h of l) if (h.t > hootT) { if (!e && h.t - hootT > 1) e = h; hootT = h.t; } if (!e || t - e.t > 1) return;
    let who = 0, best = 36; for (const [v, i] of keyOf) { const k = (v.x - e.x) ** 2 + (v.z - e.z) ** 2; if (k < best) { best = k; who = i; } } horn(e, 0.85, 0.84 + 0.38 * fract((who + 1) * 0.618), now); // each car keeps its own pitch
  }
  const slots = [0, 1].map((i) => ({ name: `car.${i}`, c: null, x: 0, z: 0, v: 0, r: 0, d: 0, free: 0, seen: 0 }));
  function passing(now, dt) { // the two nearest cars that drive
    for (const s of slots) {
      const alive = s.c && !s.c.v.hide && Math.hypot(s.c.v.x - L.x, s.c.v.z - L.z) < 62; if (s.c && !alive) { s.c = null; s.free = now + 0.6; level(s.name, 0, 0.2); }
      if (!s.c && now > s.free) { let best = 52; for (const c of fleet) { if (!c.moves || c.v.hide || slots.some((o) => o.c === c)) continue; const q = Math.hypot(c.v.x - L.x, c.v.z - L.z); if (q < best) { best = q; s.c = c; } } if (s.c) { s.x = s.c.v.x; s.z = s.c.v.z; s.v = 7; s.r = 0; s.d = best; s.rate = 0.88 + 0.26 * fract((keyOf.get(s.c.v) + 1) * 0.377); } }
      if (!s.c) continue; const v = s.c.v, step = Math.hypot(v.x - s.x, v.z - s.z) / dt, a = place(v); s.x = v.x; s.z = v.z; if (step < 40) s.v += (step - s.v) * Math.min(1, dt * 4); const pace = clamp(s.v / 9, 0, 1.4), dop = (s.d - a.d) / dt; s.d = a.d; if (Math.abs(dop) < 45) s.r += (dop - s.r) * Math.min(1, dt * 5);
      const l = level(s.name, 0.5 * (0.3 + 0.7 * Math.min(1, pace)) * (7 / (7 + Math.max(0, a.d - 5) * 1.15)) * clamp((62 - a.d) / 14, 0, 1), 0.12); if (l) { to(l.p.pan, a.pan, 0.08); to(l.f.frequency, (900 + 5200 * Math.min(1, pace)) * Math.exp(-a.d / 45) + 260, 0.12); to(l.s.playbackRate, s.rate * (0.74 + 0.28 * pace) * (1 + clamp(s.r / 340, -0.1, 0.1)), 0.12); }
    }
  }
  // ---- people. landmarks.cheer = { x, y, z, level }, the loudest group near us. landmarks.groups = all of them, [{ x, y, z, list, d }]
  let wave = 0, dens = 0, mx = 0, joy = 0; const C = landmarks.cheer, groups = landmarks.groups || [];
  function people(now, dt, race, line) { // line = { near 0..1, pan, joy 0..1 }: the start and finish
    const want = ease(0.04, 0.6, C.level); wave += (want - wave) * (1 - Math.exp(-dt * (want > wave ? 5 : 1.1))); joy += (Math.max(wave, line.near * line.joy) - joy) * Math.min(1, dt * 4); const at = place(C), w = wave / (wave + line.near * 0.35 + 1e-3), pan = at.pan * 0.8 * w + line.pan * 0.6 * (1 - w);
    if (tick % 6 === 1) { let s = 0, p = 0; for (const g of groups) { const q = Math.hypot(g.x - L.x, g.z - L.z); if (q > 45) continue; const k = (g.list?.length || 4) * (1 - q / 45) ** 2; s += k; p += k * place(g).pan; } dens += (Math.min(1, s / 12) - dens) * 0.3; mx = s ? p / s : 0; }
    const c = level('crowd', Math.min(0.17, wave * 0.12 + line.near * (0.03 + 0.11 * line.joy)), 0.12); if (c) { to(c.p.pan, pan, 0.25); to(c.f.frequency, 1500 + 7500 * Math.max(wave, line.near * 0.8), 0.2); }
    const m = level('murmur', 0.13 * Math.max(dens, line.near * 0.6) * (1 - 0.75 * joy), 0.4); if (m) { to(m.p.pan, mx * 0.6, 0.4); to(m.f.frequency, 1400 + 3200 * dens, 0.4); }
    if (joy < 0.3) return; const pos = wave > line.near * line.joy ? { x: C.x + (rand() - 0.5) * 5, y: C.y, z: C.z + (rand() - 0.5) * 5 } : { x: track.sample(0).x, z: track.sample(0).z }, g = 0.4 + 0.6 * joy;
    if (again('cheerUp', 1.1, 2.6, now)) play(pick('cheer', 2), { pos, ref: 12, gain: 0.2 * g, rate: vary(0.08), prio: 0 }); if (again('clap', 1.4, 3, now)) play(pick('clap', 2), { pos, ref: 12, gain: 0.19 * g, rate: vary(0.09), prio: 0 }); if (joy > 0.5 && again('whistler', 3.5, 9, now)) play(pick('whistle', 2), { pos, ref: 11, gain: 0.065, rate: vary(0.1), prio: 0 });
  }
  return {
    people: C ? people : null, foot: (surface) => `foot.${foot[surface] || 'tar'}`, stepped: (s) => last.set(s.id, s.surface), under: (id) => last.get(id) || 'sand', get walls() { return walls; },
    update(now, race, p, dt) {
      if (tick++ % 6 === 0) where(); if (!slap.buffer) { const b = toBuffer('ir.street'); if (b) { slap.normalize = false; slap.buffer = b; } }
      const open = 1 - 0.55 * walls, side = clamp(sx * L.rx + sz * L.rz, -1, 1); level('seawind', (race ? 0.13 + p * 0.06 : 0.16) * open, 0.8);
      const s = level('surf', (0.5 * 24) / (24 + Math.max(0, d - 10) * 1.05) * (1 - 0.6 * walls), 0.5); if (s) { to(s.p.pan, side * 0.62, 0.15); to(s.f.frequency, 15000 * Math.exp(-Math.max(0, d - 15) / 75) + 380, 0.3); }
      level('city', 0.02 + 0.055 * town + 0.1 * walls, 1); if (slap.buffer && Math.abs((slapIn.v ?? 0) - walls) > 0.01) { slapIn.v = walls; to(slapIn.gain, 0.42 * walls, 0.2); }
      if (d < 130) surf(now); if (landmarks.hoots) hoots(now); if (fleet.length) passing(now, dt);
      if (again('gull', d < 160 ? 3.5 : 14, d < 160 ? 10 : 34, now)) { const beach = d < 160, a = (rand() - 0.5) * 110, o = beach ? d + rand() * 25 : 0; play(pick('gull', 3), { pos: beach ? { x: L.x + sx * o - sz * a, z: L.z + sz * o + sx * a, y: 6 + rand() * 12 } : { x: L.x + (rand() - 0.5) * 90, z: L.z + (rand() - 0.5) * 90, y: 34 }, ref: 20, gain: 0.24 + rand() * 0.14, rate: vary(0.09), bus: far, prio: 0 }); }
      for (const f of flocks) { if (f.k.up && !f.up) { const c = { x: f.k.x, z: f.k.z, y: 1.5 }; play(pick('flock', 2), { pos: c, ref: 15, gain: 0.75, rate: vary(0.08), prio: 1 }); play(pick('gull', 2), { pos: { ...c, y: 4 }, ref: 18, gain: 0.34, rate: 1.06 * vary(0.06), at: 0.5 + rand() * 0.6, prio: 0 }); } f.up = f.k.up; }
      if (walls > 0.4 && again('hooter', fleet.length ? 16 : 9, fleet.length ? 40 : 26, now)) { const o = (55 + rand() * 60) * (rand() > 0.5 ? 1 : -1), c = track.sample(q.s + o); horn({ x: c.x + (rand() - 0.5) * 60, z: c.z + (rand() - 0.5) * 60, y: 2 }, 0.55, vary(0.12), now, 1700); }
    },
    stats: () => ({ shore: +d.toFixed(0), side: +(sx * L.rx + sz * L.rz).toFixed(2), walls: +walls.toFixed(2), hooted, cars: slots.filter((s) => s.c).length, joy: +joy.toFixed(2), dens: +dens.toFixed(2) }),
  };
}
