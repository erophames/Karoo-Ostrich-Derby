// The mixer. Works on a live AudioContext and on an OfflineAudioContext (tools/audiocheck.mjs renders whole races with it).
//   near / far buses -> duck -> master -> limiter -> soft clip. One convolver gives the open land (Cape Town adds one for its streets, capetown.js). At most 40 voices, loops included.
import { BAR, BPM } from './synth.js';
import { breedById } from '../../shared/roster.js';
import { createCape } from './capetown.js';
const MAX = 40, MUSIC = new Set(['drone', 'perc.a', 'perc.b', 'bass.a', 'bass.b']);
const FOOT = { verge: 'foot.verge', veld: 'foot.veld' }, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), db = (x) => 10 ** (x / 20);

export function createEngine(ac, { bank, prefs, track, rand = Math.random, landmarks = {} }) {
  const G = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; }, to = (p, v, tc = 0.08, t = ac.currentTime) => p.setTargetAtTime(v, t, tc);
  const master = G(prefs.master), lim = ac.createDynamicsCompressor(), trim = G(db(-4.2)), clip = ac.createWaveShaper();
  Object.assign(lim.threshold, { value: -9 }); lim.ratio.value = 14; lim.knee.value = 5; lim.attack.value = 0.002; lim.release.value = 0.14;
  { const n = 2049, c = new Float32Array(n), k = 0.72; for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a < k ? a : k + (0.94 - k) * Math.tanh((a - k) / (0.94 - k))); } clip.curve = c; } // straight line to -3 dB, never above -0.5 dB
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 34; hp.Q.value = 0.6; master.connect(hp).connect(lim).connect(trim).connect(clip).connect(ac.destination);
  const effects = G(prefs.effects), music = G(0), duckFx = G(1), duckMu = G(1), world = G(1), near = G(1), far = G(0.62), amb = G(1), voiceBus = G(1), wet = G(0.5), ir = ac.createConvolver(), sendN = G(0.16), sendF = G(0.75), sendM = G(0.2), air = ac.createBiquadFilter();
  air.type = 'lowshelf'; air.frequency.value = 120; air.gain.value = -4; // hills do not give back the bass
  near.connect(world); near.connect(sendN).connect(ir); far.connect(world); far.connect(sendF).connect(ir); ir.connect(air).connect(wet).connect(world); amb.connect(duckFx).connect(world); world.connect(effects).connect(master); music.connect(duckMu).connect(master); music.connect(sendM).connect(ir); voiceBus.connect(master);
  const buf = new Map(), get = (n) => { let b = buf.get(n); if (b) return b; const d = bank.get(n); if (!d) return null; b = new AudioBuffer({ numberOfChannels: d.ch.length, length: d.ch[0].length, sampleRate: d.sr }); d.ch.forEach((c, i) => b.copyToChannel(c, i)); buf.set(n, b); return b; };

  // an echo must have the sample rate of the context, or the convolver throws
  const toBuffer = (name) => { const d = bank.get(name); if (!d) return null; const q = d.sr / ac.sampleRate, n = Math.floor(d.ch[0].length / q) - 1, b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: ac.sampleRate }); d.ch.forEach((c, k) => { const o = b.getChannelData(k), g = Math.sqrt(q); for (let i = 0; i < n; i++) { const x = i * q, j = x | 0; o[i] = (c[j] + (c[j + 1] - c[j]) * (x - j)) * g; } }); return b; };

  // ---- listener
  const L = { x: 0, y: 0, z: 0, rx: 1, rz: 0 }; let voices = 0, loops = 0, dropped = 0, most = 0;
  function place(p) { const dx = p.x - L.x, dy = (p.y ?? L.y) - L.y, dz = p.z - L.z, d = Math.hypot(dx, dy, dz) || 0.01; return { d, pan: clamp((dx * L.rx + dz * L.rz) / Math.max(d, 1.6), -1, 1) * 0.85 }; }
  // o: gain, rate, at (seconds from now), dur (cut the tail after so many seconds), pos {x,y,z}, ref (metres at full level), bus, prio 0..2, pan
  function play(name, o = {}) {
    const b = get(name); if (!b) return null; let g = o.gain ?? 1, pan = o.pan ?? 0, d = 0, bus = o.bus || near;
    if (o.pos) { const p = place(o.pos), ref = o.ref ?? 5; d = p.d; pan = p.pan; g *= ref / (ref + Math.max(0, d - ref * 0.8) * (o.roll ?? 1.1)); if (!o.bus && d > 26) bus = far; }
    if (g < 0.004) return null; const room = MAX - loops - voices; if (room <= 0 || (room < 8 && (o.prio ?? 1) < 1) || (room < 3 && (o.prio ?? 1) < 2)) { dropped++; return null; }
    const s = ac.createBufferSource(); s.buffer = b; s.playbackRate.value = o.rate ?? 1; let n = s; const cut = o.lp ?? (d > 7 ? 17000 * Math.exp(-d / 42) + 350 : 0); if (cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = Math.min(18000, cut); n = n.connect(f); }
    const v = G(g); n = n.connect(v); if (Math.abs(pan) > 0.02) { const p = ac.createStereoPanner(); p.pan.value = pan; n = n.connect(p); } n.connect(bus);
    voices++; most = Math.max(most, voices + loops); s.onended = () => { voices--; n.disconnect(); }; const t0 = ac.currentTime + (o.at || 0); s.start(t0); if (o.dur) { v.gain.setTargetAtTime(0, t0 + o.dur - 0.07, 0.018); s.stop(t0 + o.dur); } return { s, v };
  }
  const pick = (n, k) => `${n}.${Math.floor(rand() * k)}`, vary = (a) => 1 + (rand() * 2 - 1) * a;

  // ---- loops
  const loop = {};
  function ensure(name) { if (loop[name]) return loop[name]; const b = get(name); if (!b) return null; const s = ac.createBufferSource(), g = G(0), p = ac.createStereoPanner(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 18000; s.buffer = b; s.loop = true; s.connect(f).connect(g).connect(p).connect(MUSIC.has(name) ? music : amb); if (name === 'crowd' || name === 'windpump' || name === 'murmur') { const sd = G(0.5); p.connect(sd).connect(ir); } s.start(ac.currentTime + 0.02); loops++; return (loop[name] = { s, g, p, f, v: 0 }); }
  const level = (name, v, tc = 0.25) => { const l = ensure(name); if (l && Math.abs(l.v - v) > 0.002) { l.v = v; to(l.g.gain, v, tc); } return l; };
  let beat0 = 0; function downbeat(t) { beat0 = t; for (const n of ['perc.a', 'perc.b', 'bass.a', 'bass.b']) { const l = loop[n]; if (l) { try { l.s.stop(t); } catch { /* not started */ } l.s.disconnect(); l.g.gain.cancelScheduledValues(0); const s = ac.createBufferSource(); s.buffer = get(n); s.loop = true; s.connect(l.f); s.start(t); l.s = s; l.g.gain.setValueAtTime(l.v, ac.currentTime); } } }

  const cape = track.id === 'capetown' ? createCape({ ac, G, to, get, play, level, place, pick, vary, rand, L, near, far, world, amb, toBuffer, track, landmarks }) : null, BELL = cape ? 'bell' : 'cowbell';
  const duck = (a, hold = 0.05) => { const t = ac.currentTime; for (const [g, k] of [[duckFx, 1], [duckMu, 0.8]]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(1 - a * k, t, 0.012); g.gain.setTargetAtTime(1, t + 0.06 + hold, 0.22); } };
  const st = { mode: '', phase: '', count: 9, breathAt: 0, inh: true, next: {}, phraseAt: 0, lastLap: false, paused: false, menuCall: 0, over: false };
  const cock = (r) => breedById(r?.breed).sex === 'cock', head = (r) => ({ x: r.x + Math.sin(r.yaw) * 0.7, y: r.y + 2.1, z: r.z + Math.cos(r.yaw) * 0.7 });
  const call = (r, at = 0, g = 1) => (cock(r) ? play(pick('boom', 2), { pos: head(r), gain: 0.85 * g, ref: 7, rate: vary(0.05), at, prio: 2 }) : play(pick('hiss', 3), { pos: head(r), gain: 0.4 * g, ref: 4, rate: 0.9 * vary(0.06), at }));
  const afar = (name, k, g, min, max, now) => { const n = st.next; if (n[name] === undefined) n[name] = now + rand() * min; if (now < n[name]) return; n[name] = now + min + rand() * (max - min); const a = rand() * 6.283, d = 60 + rand() * 90; play(pick(name, k), { pos: { x: L.x + Math.sin(a) * d, z: L.z + Math.cos(a) * d }, ref: 42, gain: g * (0.7 + rand() * 0.5), rate: vary(0.05), bus: far, prio: 0 }); };

  function events(f, me, now) {
    for (const e of f.events) {
      const by = (id) => f.racers.find((r) => r.id === id), mine = (id) => me && id === me.id, at = e.x !== undefined ? e : by(e.id) || me;
      if (e.type === 'go') { const p = track.sample(3); play('shot', { pos: { x: p.x + Math.cos(p.yaw) * 9, z: p.z - Math.sin(p.yaw) * 9 }, ref: 16, gain: 0.95, prio: 2 }); st.cheer = 1; downbeat(ac.currentTime + 0.02); st.phraseAt = now + BAR * 4; }
      else if (e.type === 'swing') { const r = by(e.id); play(pick('whoosh', 3), { pos: at, gain: mine(e.id) ? 0.55 : 0.4, rate: vary(0.1) }); if (r && (mine(e.id) ? rand() < 0.35 : rand() < 0.6)) play(pick('hiss', 3), { pos: head(r), gain: 0.42, rate: vary(0.12), ref: 4 }); play(pick('rustle', 3), { pos: at, gain: 0.35 }); }
      else if (e.type === 'hit') { const p = e.power ?? 0.6, m = mine(e.attacker) || mine(e.victim); play(pick(e.kind === 'kick' ? 'kick' : 'slam', 3), { pos: e, gain: 0.55 + 0.5 * p, rate: vary(0.07) * (1.05 - p * 0.1), ref: 6, prio: 2 }); play(pick('rustle', 3), { pos: e, gain: 0.55 * p, at: 0.03 }); if (mine(e.victim)) play(pick('exhale', 3), { gain: 0.5, rate: 0.8, at: 0.04 }); if (m) duck(0.35 + p * 0.3); }
      else if (e.type === 'bump') play(pick('slam', 3), { pos: at, gain: 0.16 + 0.3 * (e.power ?? 0.4), rate: 1.25 * vary(0.08), ref: 4 });
      else if (e.type === 'stumble' && cape) { const n = cape.foot(cape.under(e.id)); for (const [t, g] of [[0, 0.75], [0.13, 0.5], [0.3, 0.62]]) play(pick(n, 8), { pos: at, gain: g, at: t, rate: vary(0.1) }); play(pick('rustle', 3), { pos: at, gain: 0.4, at: 0.05 }); }
      else if (e.type === 'stumble') play(pick('stumble', 3), { pos: at, gain: 0.6, rate: vary(0.06) });
      else if (e.type === 'fall') { play(pick('fall', 2), { pos: at, gain: mine(e.id) ? 0.95 : 0.8, rate: vary(0.05), ref: 6, prio: 2 }); if (mine(e.id)) duck(0.55, 0.35); }
      else if (e.type === 'jump') { play(pick('whoosh', 3), { pos: at, gain: 0.3, rate: 0.8 }); play(pick('rustle', 3), { pos: at, gain: 0.4, rate: 0.9 }); }
      else if (e.type === 'land') { const r = by(e.id), s = cape ? cape.foot(cape.under(e.id)) : 'foot.road'; play(pick('slam', 3), { pos: at, gain: 0.22 + 0.3 * (e.power ?? 0.4), rate: 0.85, ref: 4 }); play(pick(s, 8), { pos: at, gain: 0.7, rate: 0.85 }); if (r) play(pick('rustle', 3), { pos: at, gain: 0.3 }); }
      else if (e.type === 'lap' && mine(e.id) && e.lap < f.laps) { const last = e.lap === f.laps - 1; for (let i = 0; i < (last ? (cape ? 6 : 9) : 2); i++) play(pick(BELL, 2), { at: i * (last ? (cape ? 0.26 : 0.17) : cape ? 0.36 : 0.3) + rand() * 0.02, gain: 0.34 * (1 - i * 0.04), rate: vary(0.02), pan: 0.35, prio: 2 }); st.cheer = last ? 0.8 : 0.4; }
      else if (e.type === 'finish') { st.cheer = Math.max(st.cheer || 0, mine(e.id) ? 1 : 0.55); if (mine(e.id)) { if (prefs.musicOn) play(e.place <= 3 ? 'reed.win' : 'reed.0', { bus: music, gain: 1.1, at: 0.35, prio: 2 }); st.over = true; st.phraseAt = now + 9; } }
      else if (e.type === 'raceover') st.cheer = 1;
    }
    if (st.cheer > 0.5 && now > (st.whistleAt || 0)) { st.whistleAt = now + 1.2 + rand() * 3; const q = track.sample(0), sd = rand() > 0.5 ? 11 : -11; play(pick('whistle', 2), { pos: { x: q.x + Math.cos(q.yaw) * sd, z: q.z - Math.sin(q.yaw) * sd }, ref: 10, gain: cape ? 0.07 : 0.16, rate: vary(0.08), prio: 0 }); }
  }
  function steps(f, me) {
    for (const s of f.footfalls) { const own = me && s.id === me.id, k = clamp(s.speed / 17, 0.12, 1.1), surf = cape ? cape.foot(s.surface) : FOOT[s.surface] || 'foot.road'; cape?.stepped(s); play(pick(surf, 8), { pos: s, ref: own ? 9 : 5, gain: (own ? 0.98 : 0.95) * (0.32 + 0.68 * k), rate: vary(0.09) * (1.06 - 0.1 * k), prio: own ? 1 : 0, dur: cape ? (own ? 0.36 : s.surface === 'sand' ? 0.28 : 0.22) : 0 });
      if (own ? rand() < 0.35 * k : rand() < 0.12) play(pick('rustle', 3), { pos: { x: s.x, y: s.y + 1.3, z: s.z }, gain: 0.13 + 0.1 * k, rate: vary(0.15), prio: 0 }); }
  }
  function breathing(me, now, race) {
    if (!me || now < st.breathAt) return; const tired = clamp(1 - (me.stamina ?? 1), 0, 1), work = race ? clamp(tired * 0.9 + (me.sprinting ? 0.22 : 0) + clamp(me.speed / 18, 0, 1) * 0.18, 0, 1) : 0.06, rate = 0.55 + 2.1 * work ** 0.8; st.breathAt = now + (0.5 / rate) * vary(0.08);
    play(pick(st.inh ? 'inhale' : 'exhale', 3), { pos: race ? null : head(me), pan: 0, gain: (race ? 0.03 : 0.09) + 0.36 * work ** 1.6, rate: 0.82 + 0.34 * work + rand() * 0.06, lp: 5200, prio: 1 }); st.inh = !st.inh;
  }
  function score(f, me, now, race) {
    const on = prefs.musicOn ? prefs.music : 0; if (st.mu !== on) { st.mu = on; to(music.gain, on * 0.9, 0.3); } if (!on) { for (const n of MUSIC) if (loop[n]) level(n, 0, 0.3); return; }
    const running = race && f.phase === 'race' && !st.over, last = running && me && me.lap >= f.laps - 1 && f.laps > 1, tight = last ? clamp((me.progress / track.length - (f.laps - 1)) * 1.4, 0, 1) : 0; st.last = last;
    level('drone', st.paused ? 0.3 : race ? (f.phase === 'countdown' ? 0.26 : running ? 0.15 : 0.24) : 0.26, 0.9); level('perc.a', running && !last ? 0.3 : 0, running ? 0.8 : 0.4); level('bass.a', running && !last ? 0.32 : 0, running ? 1 : 0.4); level('perc.b', last ? 0.34 + tight * 0.12 : 0, 0.5); level('bass.b', last ? 0.34 + tight * 0.08 : 0, 0.5);
    if (st.paused || (race && f.phase === 'countdown')) { st.phraseAt = Math.max(st.phraseAt, now + 1.5); return; }
    if (now > st.phraseAt) { let at = 0; if (running) { const p = (ac.currentTime - beat0) / BAR; at = (Math.ceil(p) - p) * BAR; } const reedTurn = !running && rand() < 0.3; play(running ? (last || rand() < 0.65 ? pick('lick', 2) : pick('slide', 4)) : reedTurn ? 'reed.0' : pick('slide', 4), { bus: music, gain: running ? 0.4 : reedTurn ? 0.26 : 0.55, at, prio: 1 }); st.phraseAt = now + at + (running ? BAR * (last ? 2 + Math.floor(rand() * 2) * 2 : 4 + Math.floor(rand() * 3) * 2) : 11 + rand() * 9); }
  }
  const api = {
    update(dt, f, cam) {
      const now = ac.currentTime, me = f.player, race = f.mode === 'race', e = cam?.matrixWorld?.elements; if (e) { L.x = e[12]; L.y = e[13]; L.z = e[14]; const l = Math.hypot(e[0], e[2]) || 1; L.rx = e[0] / l; L.rz = e[2] / l; } else if (me) { L.x = me.x; L.y = me.y + 2; L.z = me.z; }
      if (!ir.buffer) { const b = toBuffer('ir'); if (b) { ir.normalize = false; ir.buffer = b; } }
      if (st.mode !== f.mode) { st.mode = f.mode; st.over = false; st.count = 9; st.cheer = 0; st.phraseAt = now + (race ? 4 : 2.5); st.menuCall = now + 5; }
      if (race && f.phase === 'countdown' && st.phase !== 'countdown') { st.over = false; st.count = 9; st.breathAt = now; } st.phase = f.phase;
      const p = clamp(me ? me.speed / 19 : 0, 0, 1.1);
      if (dt > 0 || st.paused) score(f, me, now, race); if (st.paused || !dt) return;
      if (race && f.phase === 'countdown') { const c = Math.ceil(f.countdown); if (c < st.count && c >= 1 && c <= 3) { st.count = c; play(`${BELL}.0`, { gain: cape ? 0.3 : 0.4, rate: c === 1 ? 1.12 : 1, pan: 0.25, prio: 2 }); if (c === 3) { const o = f.racers.filter((r) => r !== me && cock(r)); if (o.length) call(o[Math.floor(rand() * o.length)], 0.5, 0.48); } } }
      events(f, me, now); steps(f, me); breathing(me, now, race);
      if (!cape) level('wind', race ? 0.17 + p * 0.06 : 0.24, 0.8); level('rush', race && me ? 0.17 * p ** 2.2 * (1 - 0.35 * (me.draft || 0)) : 0, 0.18); const rl = loop.rush; if (rl) to(rl.f.frequency, 900 + 9000 * p * p, 0.2);
      if (cape) cape.update(now, race, p, dt); else level('cicadas', race ? 0.05 : 0.085, 1.5);
      const line = track.sample(0), c = place({ x: line.x, y: L.y, z: line.z }), near0 = clamp(1.15 - c.d / 130, 0, 1); st.cheer = Math.max(0, (st.cheer || 0) - dt * 0.16); const cr = cape?.people ? cape.people(now, dt, race, { near: near0, pan: c.pan, joy: clamp(st.cheer, 0, 1) }) : level('crowd', near0 * (0.09 + (race ? 0.3 : 0) * (st.cheer || 0) + (race && me && me.speed > 6 ? 0.1 : 0)), 0.35); if (cr) { to(cr.p.pan, c.pan * 0.6, 0.15); to(cr.f.frequency, 900 + 6000 * near0, 0.3); }
      let wp = null, wd = 1e9; for (const w of landmarks.windpumps || []) { const d = Math.hypot(w.x - L.x, w.z - L.z); if (d < wd) { wd = d; wp = w; } } if (wp) { const q = place(wp), l = level('windpump', 0.5 * (9 / (9 + Math.max(0, q.d - 6))) * (q.d < 170 ? 1 : 0), 0.3); if (l) { to(l.p.pan, q.pan, 0.12); to(l.f.frequency, 14000 * Math.exp(-q.d / 60) + 500, 0.3); } }
      if (!cape) { afar('sheep', 3, 0.3, race ? 9 : 7, race ? 26 : 19, now); afar('korhaan', 2, 0.26, race ? 16 : 12, race ? 45 : 34, now); if (!race) afar('dove', 2, 0.2, 5, 15, now); }
      if (!race && me && now > st.menuCall) { st.menuCall = now + 22 + rand() * 20; call(me, 0, 0.6); }
      while (voices + loops > MAX) break;
    },
    ui(n, me) { if (n === 'bird') { if (me) call(me, 0.12, 0.55); st.menuCall = ac.currentTime + 20; return; } play(n === 'press' || n === 'back' ? 'ui.press' : 'ui.tick', { bus: voiceBus, gain: n === 'press' ? 0.34 : n === 'back' ? 0.24 : 0.2, rate: n === 'back' ? 0.82 : n === 'move' ? 0.8 : 1, prio: 2 }); },
    setPaused(p) { st.paused = p; to(world.gain, p ? 0.12 : 1, 0.12); },
    pref(k, v) { if (k === 'master') to(master.gain, v, 0.05); if (k === 'effects') to(effects.gain, v, 0.05); },
    changed(n) { buf.delete(n); const l = loop[n]; if (l) { l.s.stop(ac.currentTime + 0.4); l.g.gain.setTargetAtTime(0, ac.currentTime, 0.1); loops--; delete loop[n]; } }, // a file arrived after we began
    stats: () => ({ voices, loops, most, dropped, bpm: BPM, ...cape?.stats() }),
  };
  return api;
}
