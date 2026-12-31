import './core/freshFiles.js'; // first
import * as THREE from 'three';
import { createTrack } from '../shared/track.js';
import { createHeights } from '../shared/heights.js';
import { trackDef } from '../shared/tracks.js';
import { ROSTER } from '../shared/roster.js';
import { DEFAULT_LAPS, SEED, TICK, footfalls } from '../shared/config.js';
import { NO_INPUT } from '../shared/sim.js';
import { LocalSession } from './game/LocalSession.js';
import { loadSystem } from './core/loadSystem.js';
import { createInput } from './core/input.js';
import { createCameraRig, addNearFade, updateNearFade } from './core/cameraRig.js';

const savedQuality = () => { try { return localStorage.getItem('quality'); } catch { return null; } }; // blocked storage throws
const Q = new URLSearchParams(location.search), shot = Q.get('shot'); // see docs/ARCHITECTURE.md
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
const quality = Q.get('q') || savedQuality() || 'high';
const pixelRatio = Number(Q.get('pr')) || Math.min(devicePixelRatio, { low: 1, medium: 1.25, high: 1.5, ultra: 2 }[quality] || 1.5);
renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.12, 6000);
const savedTrack = () => { try { return localStorage.getItem('track'); } catch { return null; } };
const track = createTrack(Q.get('track') || (shot ? null : savedTrack())), heights = createHeights(track);
const ctx = {
  renderer, scene, camera, quality, track, heights, THREE,
  uniforms: { uTime: { value: 0 }, uWind: { value: new THREE.Vector3(1.6, 0, 0.7) }, uSunDir: { value: new THREE.Vector3(-0.55, 0.42, 0.35).normalize() }, uSunColor: { value: new THREE.Color(1, 0.86, 0.68) }, uPlayerPos: { value: new THREE.Vector3() }, uFocus: { value: new THREE.Vector4() } },
  patchMaterial: (m) => m, // replaced by render/lighting.js (shadows + aerial haze)
  systems: {},
};
const LAND = track.id === 'karoo' ? 'world/' : `world/${track.id}/`; // each track brings its own terrain, scatter, props and fauna
const S = ctx.systems, status = document.getElementById('boot-status'), step = (t) => { if (status) status.textContent = t; };
const rig = createCameraRig(camera, heights), input = createInput();
let session = null, actors = new Map(), mode = 'menu', time = 0, last = 0, preview = null, prevStride = new Map(), paused = false, freeze = 0;
const frame = { dt: 0, time: 0, racers: [], playerId: null, player: null, events: [], footfalls: [], mode, phase: 'idle', raceTime: 0, countdown: 0, laps: DEFAULT_LAPS, camera, actors };

const NAMES = ['Oom Piet', 'Tannie Sarie', 'Koos Vleis', 'Bakkies', 'Lientjie', 'Dirkie', 'Ouma Hettie', 'Fanus'];
function clearActors() { for (const a of actors.values()) a.dispose(); actors.clear(); prevStride.clear(); }
function syncActors(list) {
  if (!S.ostrich) return;
  for (const r of list) if (!actors.has(r.id) || actors.get(r.id).breed !== r.breed || actors.get(r.id).number !== r.number) { actors.get(r.id)?.dispose(); const a = S.ostrich.create(r.breed, { number: r.number, seed: r.number * 7 }); a.breed = r.breed; a.number = r.number; addNearFade(a); actors.set(r.id, a); }
  for (const [id, a] of actors) if (!list.some((r) => r.id === id)) { a.dispose(); actors.delete(id); prevStride.delete(id); }
}
function startLocal({ breed = ROSTER[0].id, name = 'You', laps = trackDef(track.id).laps, bots = 7, seed = SEED, difficulty = 'normal' } = {}) {
  session?.dispose(); clearActors(); S.dust?.reset?.();
  const racers = [{ id: 'me', name, breed, isBot: false }];
  for (let i = 0; i < bots; i++) racers.push({ id: 'bot' + i, name: NAMES[i % NAMES.length], breed: ROSTER[(ROSTER.findIndex((r) => r.id === breed) + 1 + i) % ROSTER.length].id, isBot: true });
  if (Q.has('autoplay')) racers[0].isBot = true;
  racers.splice(5, 0, racers.shift()); // player starts mid grid
  session = new LocalSession({ track, heights, racers, playerId: 'me', laps, seed, difficulty }); begin();
}
function begin() { mode = 'race'; preview = null; rig.snap(); input.enabled = true; S.ui?.setState('race', frame); }
async function startNet(opts) { // {room, name, breed}
  session?.dispose(); session = null; clearActors(); S.dust?.reset?.();
  session = await loadSystem('net/NetSession.js', 'connect', { ...opts, track, heights, onOtherTrack: (o) => goTrack(o.track, 'join:' + o.room), onStart: begin, onLobby: (l) => { mode = 'menu'; S.ui?.setState('lobby', l); }, onClose: (why) => { ctx.netError = why; toMenu(); S.ui?.toast?.(why || 'Connection lost'); } }); if (!session) toMenu(); return session;
}
// The land is built once per page, so another track means a fresh page. then: 'solo' | 'net' | 'join:CODE' = where the menu goes on.
function goTrack(id, then = '') { const u = new URL(location.href); for (const k of ['track', 'then', 'autostart']) u.searchParams.delete(k); try { localStorage.setItem('track', id); } catch { /* the address carries it */ } u.searchParams.set('track', id); if (then) u.searchParams.set('then', then); location.replace(u); }
function toMenu() { session?.dispose(); session = null; clearActors(); mode = 'menu'; showPreview(preview?.breed || ROSTER[0].id); S.ui?.setState('menu', frame); }
function showPreview(breed) { const p = track.sample(6), x = p.x, z = p.z; preview = { id: 'preview', name: '', breed, number: ROSTER.findIndex((r) => r.id === breed) + 1, x, z, y: heights.heightAt(x, z), yaw: p.yaw, speed: 0, vx: 0, vy: 0, vz: 0, grounded: true, steer: 0, lean: 0, stamina: 1, health: 1, stride: 0, anim: 'run', animT: 0, s: 6, lateral: 0, lap: 0, place: 1, progress: 0 }; }
const actions = { startLocal, startNet, toMenu, goTrack, trackId: track.id, selectBreed: showPreview, setPaused: (p) => { paused = p && session instanceof LocalSession; }, isPaused: () => paused, getSession: () => session,
  setQuality: (q) => { const u = new URL(location.href); u.searchParams.delete('q'); try { localStorage.setItem('quality', q); } catch { u.searchParams.set('q', q); } if (u.href === location.href) location.reload(); else location.replace(u); }, quality };

const footPos = new THREE.Vector3();
function simulate(dt, inp) {
  time += dt; ctx.uniforms.uTime.value = time;
  if (session) session.update(dt, inp);
  const racers = session ? session.racers : preview ? [preview] : [];
  if (!session && preview) preview.animT += dt;
  syncActors(racers);
  Object.assign(frame, { dt, time, racers, mode, playerId: session?.playerId ?? 'preview', phase: session?.phase ?? 'idle', raceTime: session?.raceTime ?? 0, countdown: session?.countdown ?? 0, laps: session?.laps ?? DEFAULT_LAPS });
  frame.player = racers.find((r) => r.id === frame.playerId) || racers[0] || null; frame.events = session ? session.drainEvents() : []; frame.footfalls = [];
  if (frame.player) ctx.uniforms.uPlayerPos.value.set(frame.player.x, frame.player.y, frame.player.z);
  for (const r of racers) {
    const a = actors.get(r.id); a?.update(dt, r, frame);
    const p = prevStride.get(r.id); prevStride.set(r.id, r.stride);
    if (p !== undefined && r.grounded && r.speed > 0.4 && Math.abs(r.stride - p) < 2) for (const foot of footfalls(p, r.stride)) {
      if (a?.getFootWorld) a.getFootWorld(foot, footPos); else { const o = foot ? -0.17 : 0.17; footPos.set(r.x + Math.cos(r.yaw) * o, r.y, r.z - Math.sin(r.yaw) * o); }
      frame.footfalls.push({ id: r.id, foot, x: footPos.x, y: heights.heightAt(footPos.x, footPos.z), z: footPos.z, speed: r.speed, yaw: r.yaw, vx: r.vx, vz: r.vz, surface: heights.surfaceAt(footPos.x, footPos.z) });
    }
  }
  for (const e of frame.events) if (e.id === frame.playerId) { if (e.type === 'respawn') rig.snap(); else if (e.type === 'land') rig.shake((e.power || 0) * 0.25); }
  for (const e of frame.events) if (e.type === 'hit' && (e.victim === frame.playerId || e.attacker === frame.playerId)) { rig.shake(e.victim === frame.playerId ? 0.75 : 0.4); freeze = 0.045; }
}
function placeCamera(dt) {
  const r = frame.player; if (!r) return;
  const cam = Q.get('cam');
  if (shot && cam?.includes(',')) rig.raw(r, cam.split(',').map(Number)); else if (shot && cam) rig.fixed(r, cam);
  else if (mode === 'race') rig.chase(r, dt, time); else rig.orbit(r, time);
  const chasing = mode === 'race' && (!shot || !cam || cam === 'chase');
  updateNearFade(camera, frame, chasing, dt); const down = r.anim === 'fall' || r.anim === 'getup'; ctx.uniforms.uFocus.value.set(r.x, r.y + (down ? 0.6 : 1.3), r.z, !chasing ? 0 : down ? 0.93 : 0.7); // rivals and dust never hide the player's own bird
}
const ORDER = ['terrain', 'sea', 'scatter', 'props', 'dust', 'decals', 'fauna', 'traffic', 'crowd', 'audio', 'ui', 'lighting', 'pipeline'];
const updateSystems = (dt) => { for (const n of ORDER) S[n]?.update?.(dt, frame); };
const render = (dt) => { renderer.info.reset(); if (S.pipeline) S.pipeline.render(dt, frame); else renderer.render(scene, camera); };
function tick(now) {
  requestAnimationFrame(tick); let dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; if (paused) dt = 0;
  if (freeze > 0) { freeze -= dt; dt *= 0.12; } // tiny hit-stop
  simulate(dt, input.read(dt)); placeCamera(dt); updateSystems(dt); render(dt); perf(now);
}
let pf = 0, pt = 0; function perf(now) { pf++; if (now - pt > 1000) { ctx.fps = (pf * 1000) / (now - pt); pf = 0; pt = now; const el = document.getElementById('fps'); if (el) { const i = renderer.info.render; el.textContent = `${ctx.fps.toFixed(0)} fps  ${i.calls} calls  ${(i.triangles / 1e6).toFixed(2)} M tris`; } } }
addEventListener('resize', () => { if (!innerWidth || !innerHeight) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); S.pipeline?.setSize?.(innerWidth, innerHeight); });

async function boot() {
  step('Waiting for the sun'); S.lighting = await loadSystem('render/lighting.js', 'createLighting', ctx); // first: sets environment, sun, ctx.patchMaterial
  if (!S.lighting) { scene.background = new THREE.Color(0x9db7d1); scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x9a7350, 1.4)); const d = new THREE.DirectionalLight(0xffe0b5, 3.2); d.position.copy(ctx.uniforms.uSunDir.value).multiplyScalar(100); scene.add(d); }
  step('Raking the road'); S.terrain = await loadSystem(LAND + 'terrain.js', 'createTerrain', ctx);
  if (track.id === 'capetown') { step('Letting the tide in'); S.sea = await loadSystem(LAND + 'sea.js', 'createSea', ctx); }
  step('Planting bushes'); [S.scatter, S.props, S.fauna] = await Promise.all([loadSystem(LAND + 'scatter.js', 'createScatter', ctx), loadSystem(LAND + 'props.js', 'createProps', ctx), loadSystem(LAND + 'fauna.js', 'createFauna', ctx)]);
  if (track.id === 'capetown') { step('Calling the taxis'); S.traffic = await loadSystem(LAND + 'traffic.js', 'createTraffic', ctx); S.crowd = await loadSystem(LAND + 'crowd.js', 'createCrowd', ctx); } // in this order: the crowd stands around the taxis
  step('Waking the ostriches'); S.ostrich = await loadSystem('ostrich/ostrich.js', 'createOstrichFactory', ctx);
  step('Kicking up dust'); S.dust = await loadSystem('fx/dust.js', 'createDust', ctx); S.decals = await loadSystem('fx/decals.js', 'createDecals', ctx);
  S.pipeline = await loadSystem('render/pipeline.js', 'createPipeline', ctx);
  if (!shot || Q.has('ui')) S.ui = await loadSystem('ui/ui.js', 'createUI', ctx, actions);
  if (!shot) S.audio = await loadSystem('audio/audio.js', 'createAudio', ctx);
  if (shot) return runShot();
  showPreview(ROSTER[0].id); document.getElementById('boot')?.remove(); S.ui?.setState('menu', frame);
  const then = Q.get('then'); if (then) { const u = new URL(location.href); u.searchParams.delete('then'); history.replaceState(null, '', u); S.ui?.resume?.(then); }
  if (Q.has('autostart') || !S.ui) startLocal({ breed: Q.get('breed') || undefined });
  requestAnimationFrame(tick); window.__ready = true;
}
// Deterministic screenshots: ?shot=race&t=12&cam=side&breed=rooinek   or   ?shot=stand&cam=hero
async function runShot() {
  document.getElementById('boot')?.remove(); const t = Number(Q.get('t') ?? 8), dt = 1 / 60;
  if (shot === 'race') { Q.set('autoplay', '1'); startLocal({ breed: Q.get('breed') || undefined, bots: Number(Q.get('bots') ?? 7) }); if (S.ui) S.ui.setState('race', frame);
    const warm = Math.max(0, Math.round((t - 5) * 60)), all = Math.round(t * 60);
    for (let i = 0; i < warm; i++) { session.sim.step(TICK); session.sim.drainEvents(); } // skip ahead without visuals
    const force = Q.get('do'); // e.g. do=kick@11.5 forces an input on the player
    for (let i = warm; i < all; i++) { if (force) { const [k, at] = force.split('@'); if (Math.abs(i / 60 - Number(at)) < 0.02) { session.sim.forceInput?.('me', { [k]: true }); } } simulate(dt, NO_INPUT); placeCamera(dt); updateSystems(dt); }
  } else { showPreview(Q.get('breed') || ROSTER[0].id); if (Q.has('s')) { const p = track.sample(Number(Q.get('s'))); Object.assign(preview, { x: p.x, z: p.z, yaw: p.yaw, y: heights.heightAt(p.x, p.z) }); } S.ui?.setState(Q.get('ui') || 'menu', frame); for (let i = 0; i < t * 60 && i < 240; i++) { simulate(dt, NO_INPUT); placeCamera(dt); updateSystems(dt); } }
  const settle = Number(Q.get('settle') ?? 8); let ms = 0;
  for (let i = 0; i < settle; i++) { simulate(Q.has('freeze') ? 0 : dt, NO_INPUT); placeCamera(dt); updateSystems(dt); render(dt); await new Promise((r) => requestAnimationFrame(r)); }
  if (Q.has('bench')) { const gl = renderer.getContext(), px = new Uint8Array(4), n = 60, a = performance.now(); for (let i = 0; i < n; i++) { simulate(dt, NO_INPUT); placeCamera(dt); updateSystems(dt); render(dt); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } ms = (performance.now() - a) / n; }
  window.__stats = { ms, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, textures: renderer.info.memory.textures, programs: renderer.info.programs.length }; window.__ready = true;
}
window.__game = { ctx, frame, actions, get session() { return session; } };
boot().catch((e) => { console.error(e); window.__error = String(e?.stack || e); step('Something broke. Look at the console.'); });
