// Sound for the whole game. createAudio(ctx) -> { update(dt, frame), ui(name), setPaused(bool), stats() }
// Files in public/audio/ (tools/make-sounds.mjs) win when they are there. Every other sound is computed in a worker while the menu shows. The browser lets us make noise after the first click or key.
import { createEngine } from './engine.js';
import { SR } from './synth.js'; import { soundsFor } from './synth-capetown.js';
import { prefs, onPref } from '../ui/prefs.js';

function landmarks(ctx) {
  if (ctx.track.id === 'capetown') { const sea = ctx.systems.sea?.field?.at, gulls = ctx.systems.fauna?.gulls || []; const T = ctx.systems.traffic, W = ctx.systems.crowd, cars = T ? [...(T.movers || []).map((m) => ({ v: m.v, moves: true })), ...(T.far || []).map((m) => ({ v: m.v, moves: true })), ...(T.taxis || []).map((v) => ({ v }))] : []; return { sea, hoots: T?.hoots, cars, cheer: W?.cheer, groups: W?.groups, time: () => ctx.uniforms.uTime.value, flocks: [...new Set(gulls.map((b) => b.fk).filter(Boolean))] }; } // so that waves and gulls sound where they are seen
  // the wheels of the windpumps, found by name in the scene (src/world/props.js calls them 'windpump head ...')
  const at = []; ctx.scene.traverse((o) => { if (!/windpump head/i.test(o.name)) return; const p = o.getWorldPosition(new ctx.THREE.Vector3()); if (!at.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3)) at.push({ x: p.x, y: p.y, z: p.z }); });
  return { windpumps: at };
}
// Decoded file -> bank entry. Loops lose the codec's silent edges and get a cross-fade, so that they close without a click.
export function fromFile(name, b, { gain = 1, loop = false } = {}) {
  const sr = b.sampleRate, n = b.numberOfChannels, ch = Array.from({ length: n }, (_, c) => b.getChannelData(c).map((v) => v * gain)); if (!loop) return { name, sr, ch, file: true };
  const cut = Math.round(sr * 0.06), x = Math.min(Math.round(sr * 0.6), b.length >> 2), len = b.length - 2 * cut - x; return { name, sr, file: true, ch: ch.map((c) => { const o = c.slice(cut, cut + len); for (let i = 0; i < x; i++) { const t = i / x; o[i] = o[i] * Math.sqrt(t) + c[cut + len + i] * Math.sqrt(1 - t); } return o; }) };
}
export async function createAudio(ctx) {
  const bank = new Map(), t0 = performance.now(); let marks = null, ac = null, engine = null, ms = 0, hidden = false;
  const store = (m) => { if (m.done) { ms = performance.now() - t0; api.ready = true; worker?.terminate(); } else if (!bank.get(m.name)?.file) { bank.set(m.name, m); engine?.changed(m.name); } }, id = ctx.track.id;
  let worker = null; try { worker = new Worker(new URL('./synth.worker.js', import.meta.url), { type: 'module' }); worker.onmessage = (e) => store(e.data); worker.postMessage(id); worker.onerror = (e) => { console.warn('[audio] worker failed, using the main thread', e.message); worker = null; slowly(); }; } catch { slowly(); }
  async function slowly() { for (const [name, f, sr = SR] of soundsFor(id)) { if (!bank.has(name)) store({ name, sr, ch: f() }); await new Promise((r) => setTimeout(r, 4)); } store({ done: true }); }
  async function files() { // any fault here just leaves the computed sound in place
    let list = {}; try { const r = await fetch('/audio/manifest.json'); if (r.ok) list = (await r.json()).sounds || {}; } catch { return; } const wanted = new Set([...soundsFor(id)].map((s) => s[0])), seen = new Map(), dec = new OfflineAudioContext(1, 1, 44100);
    const one = (f) => { if (!seen.has(f)) seen.set(f, fetch('/audio/' + encodeURIComponent(f)).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.arrayBuffer(); }).then((b) => dec.decodeAudioData(b))); return seen.get(f); };
    await Promise.all(Object.entries(list).filter(([n]) => wanted.has(n)).map(async ([name, o]) => { try { const m = fromFile(name, await one(o.file), o); bank.set(name, m); engine?.changed(name); } catch (e) { console.warn('[audio] file not used,', name, e.message); } }));
  }
  if (!new URLSearchParams(location.search).has('synth')) files();
  // Sound may fail, the race may not: every way in goes through safe(). After 20 faults the sound stays off.
  let faults = 0; const said = new Set();
  const safe = (what, f) => { if (faults > 20) return; try { return f(); } catch (e) { faults++; if (!said.has(e.message)) { said.add(e.message); console.warn(`[audio] ${what} failed, the game goes on:`, e.message); } } };
  const rate = Number(new URLSearchParams(location.search).get('arate')) || undefined; // tests: force a context rate
  const unlock = () => safe('start', open);
  function open() {
    if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ac = new A({ latencyHint: 'interactive', ...(rate && { sampleRate: rate }) }); engine = createEngine(ac, { bank, prefs, track: ctx.track, landmarks: (marks = landmarks(ctx)) }); if (api.paused) engine.setPaused(true); }
    if (ac.state !== 'running' && !hidden) ac.resume().catch(() => {});
  }
  for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; if (ac) hidden ? ac.suspend().catch(() => {}) : ac.resume().catch(() => {}); });
  onPref((k, v) => safe('volume', () => engine?.pref(k, v))); let frameRef = null;
  const api = {
    ready: false, paused: false,
    update(dt, frame) { frameRef = frame; if (engine && ac.state === 'running') safe('update', () => engine.update(dt, frame, ctx.camera)); },
    ui(name) { unlock(); if (engine && ac.state !== 'closed') safe('ui', () => engine.ui(name, frameRef?.player)); },
    setPaused(p) { api.paused = p; safe('pause', () => engine?.setPaused(p)); },
    stats: () => ({ state: ac?.state || 'waiting for a click', rate: ac?.sampleRate, time: ac?.currentTime, faults, said: [...said], sounds: bank.size, files: [...bank.values()].filter((b) => b.file).length, windpumps: marks?.windpumps?.length, flocks: marks?.flocks?.length, seaClock: !!marks?.sea, buildMs: Math.round(ms), ...(engine?.stats() || {}) }),
  };
  return api;
}
