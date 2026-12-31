// Menus and the state machine. HUD is in hud.js. createUI(ctx, actions) -> { setState(state, data), update(dt, frame), toast(text) }
import './ui.css';
import { ROSTER, breedById } from '../../shared/roster.js';
import { TRACKS, trackDef } from '../../shared/tracks.js';
import { createTrack } from '../../shared/track.js';
import { h, svg, spoor, fmtTime, ord } from './dom.js';
import { plate, replate } from './plates.js';
import { prefs, setPref, onPref } from './prefs.js';
import { lapMap } from './lapmap.js';
import { createHud } from './hud.js';
import { createTouch } from './touch.js';

const STATS = [['speed', 'Speed'], ['accel', 'Take-off'], ['stamina', 'Stamina'], ['strength', 'Kick'], ['agility', 'Turning']];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export async function createUI(ctx, actions) {
  const root = document.getElementById('ui'), Q = new URLSearchParams(location.search);
  root.replaceChildren(); await Promise.race([document.fonts.load('20px Padstal'), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  const sound = (n) => ctx.systems.audio?.ui?.(n);
  const hud = createHud(ctx, { onPause: () => pause(true) }), touch = createTouch();
  const shade = h('div.shade'), layer = h('main.layer'), toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' }), fps = h('div.fps', { id: 'fps' });
  root.append(hud.el, touch.el, shade, layer, toasts, fps);
  const applyFps = () => { fps.hidden = !prefs.fps; }; applyFps(); onPref((k) => k === 'fps' && applyFps());

  const PLACES = TRACKS.filter((t) => !t.wip || Q.has('wip')); // ?wip=1 shows tracks that are not finished
  let state = 'boot', screen = null, name = '', stack = [], lobby = null, busy = false, last = null, resultsAt = 0, raceMode = 'solo', frameRef = null, over = false;
  const breed = () => breedById(prefs.breed);

  // ---------- pieces
  const btn = (label, onclick, kind = 'plain', extra = {}) => { const b = h(`button.btn.${kind}`, { type: 'button', onclick: (e) => { sound('press'); onclick(e); }, ...extra }, h('span', label)); if (kind !== 'plain') plate(b, { base: kind === 'primary' ? 'oxide' : 'green', chips: 3, chip: 2.6, radius: 5, inset: 4.5, line: 1.6, seed: label.length * 5 + 3 }); return b; };
  const backBtn = (label = 'Back') => btn(label, () => back(), 'plain', { className: 'btn plain back' });
  function choice(label, options, value, onpick, note) { // radio group: arrow keys change it, looks like painted numerals
    const id = 'c' + Math.random().toString(36).slice(2, 8), g = h('div.choice', { role: 'radiogroup', 'aria-labelledby': id });
    const row = h('div.field', h('div.label', { id }, label), g, note ? h('div.note', note) : null);
    const pick = (v, focus) => { if (v !== g.value) sound('tick'); g.value = v; for (const b of g.children) { const on = b._v === v; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); } };
    for (const [v, t] of options) { const b = h('button.opt', { type: 'button', role: 'radio', onclick: () => { pick(v, true); onpick(v); } }, String(t)); b._v = v; g.append(b); }
    g._step = (d) => { const o = options.map((x) => x[0]), i = Math.max(0, Math.min(o.length - 1, o.indexOf(g.value) + d)); if (o[i] !== g.value) { pick(o[i], true); onpick(o[i]); } }; pick(value); row.group = g; row.set = pick; return row;
  }
  function slider(label, key) {
    const out = h('output', String(Math.round(prefs[key] * 100))), i = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(prefs[key] * 100), 'aria-label': label });
    i.style.setProperty('--v', i.value + '%'); i.addEventListener('input', () => { setPref(key, i.value / 100); out.textContent = i.value; i.style.setProperty('--v', i.value + '%'); if (key !== 'music') sound('tick'); });
    return h('div.field', h('div.label', label), h('div.slide', i, out));
  }
  const nameField = () => { const i = h('input.text', { type: 'text', maxLength: 16, value: prefs.name, placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'off', spellcheck: false }); i.addEventListener('input', () => setPref('name', i.value.replace(/\s+/g, ' ').trimStart())); return h('div.field', h('div.label', 'Name on the race card'), i); };
  const card = (title, ...kids) => plate(h('section.card', h('h1', title), ...kids), { base: 'paper', seed: title.length });
  const cloth = (n, color) => h('span.cloth', { style: { '--c': color, '--ink': light(color) ? '#241a13' : '#f3ead6' } }, String(n));
  const light = (c) => { const v = parseInt(c.slice(1), 16); return (v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11 > 140; };
  const key = (k, wide) => h(wide ? 'kbd.wide' : 'kbd', k);
  function birdDetail() {
    const nm = h('h2'), ti = h('p.breed'), bl = h('p.blurb'), bars = STATS.map(([k, t]) => { const f = h('i'); return [k, f, h('div.stat', h('dt', t), h('dd', h('span.rail', f)))]; });
    const el = h('section.bird', { 'aria-live': 'polite' }, nm, ti, bl, h('dl', bars.map((b) => b[2])));
    el.show = (b) => { nm.textContent = b.name; ti.textContent = b.title; bl.textContent = b.blurb; for (const [k, f, r] of bars) { f.style.transform = `scaleX(${b.stats[k]})`; r.lastChild.setAttribute('aria-label', `${Math.round(b.stats[k] * 100)} out of 100`); } }; el.show(breed()); return el;
  }

  // ---------- screens
  const S = {
    menu() {
      const item = (t, f) => h('li', h('button.item', { type: 'button', onclick: () => { sound('press'); f(); } }, spoor(), h('span', t)));
      return h('div.screen.menu', plate(h('header.sign', h('h1', h('span.a', 'Karoo'), h('span.b', 'Ostrich Derby'))), { base: 'bone', holes: true, chips: 11, chip: 5.5, radius: 9, inset: 9, line: 3, seed: 12 }),
        h('ul.items', item('Race the bots', () => { raceMode = 'solo'; go(PLACES.length > 1 ? 'where' : 'picker'); }), item('Race other people', () => { raceMode = 'net'; go(PLACES.length > 1 ? 'where' : 'picker'); }), item('How to play', () => go('how')), item('Settings', () => go('settings'))));
    },
    where() { // the land is built once per page, so another track loads the page again and comes back to the birds
      const pick = (t) => { if (t.id === actions.trackId) return go('picker'); setPref('laps', t.laps); toast(`On the way to ${t.name}.`); actions.goTrack(t.id, raceMode); };
      const row = (t) => { const here = t.id === actions.trackId, c = here ? ctx.track : createTrack(t.id); return h('button.runner.venue', { type: 'button', ...(here && { 'data-first': true }), onclick: () => { sound('press'); pick(t); } }, lapMap(c), h('b', t.name), h('span', t.title), h('span.far', `${(c.length / 1000).toFixed(1)} km a lap`)); };
      return h('div.screen.setup', card('Where do you race?', h('div.runners', PLACES.map(row)), h('p.hint', 'The arrow shows which way you run. A new place takes a moment to load.'), h('div.row', backBtn())));
    },
    picker() {
      const det = birdDetail(), next = btn(`Race ${breed().name}`, () => go(raceMode === 'net' ? 'multi' : 'solo'), 'primary');
      const list = h('div.runners', { role: 'radiogroup', 'aria-label': 'Birds' }), rows = ROSTER.map((b, i) => { const r = h('button.runner', { type: 'button', role: 'radio', onclick: (e) => { if (prefs.breed === b.id && (e.detail === 0 || e.detail === 2)) next.click(); else select(b.id, true); }, onfocus: () => select(b.id) }, cloth(i + 1, b.cloth), h('b', b.name), h('span', b.title)); list.append(r); return r; });
      const select = (id, focus) => { const b = breedById(id), i = ROSTER.indexOf(b); if (id !== prefs.breed || !el.done) { setPref('breed', id); actions.selectBreed(id); det.show(b); next.lastChild.textContent = `Race ${b.name}`; if (el.done) sound('bird'); el.done = true; } rows.forEach((r, k) => { r.setAttribute('aria-checked', k === i); r.tabIndex = k === i ? 0 : -1; }); if (focus) rows[i].focus({ preventScroll: true }); };
      const el = h('div.screen.picker', card('Pick your bird', list, h('p.hint', 'Arrow keys change the bird. Enter takes it.')), h('div.right', det, h('div.row', next, backBtn())));
      el.step = (d) => select(ROSTER[(ROSTER.findIndex((b) => b.id === prefs.breed) + d + ROSTER.length) % ROSTER.length].id, true); el.first = () => select(prefs.breed, true); return el;
    },
    solo() {
      const km = (n) => `${trackDef(actions.trackId).name}, ${n} ${n === 1 ? 'lap' : 'laps'}, ${((ctx.track.length * n) / 1000).toFixed(1)} km.`, laps = choice('Laps', [[1, 1], [2, 2], [3, 3]], prefs.laps, (v) => { setPref('laps', v); laps.lastChild.textContent = km(v); }, km(prefs.laps));
      return h('div.screen.setup', card('Set the race', nameField(), laps, choice('Rivals', [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, n]), prefs.bots, (v) => setPref('bots', v)), choice('How hard they race', [['easy', 'Easy'], ['normal', 'Fair'], ['hard', 'Hard']], prefs.difficulty, (v) => setPref('difficulty', v)), h('div.row', btn('Go to the start', startSolo, 'primary', { 'data-first': true }), backBtn())));
    },
    multi() {
      const code = h('input.text.code', { type: 'text', maxLength: 4, placeholder: 'ABCD', 'aria-label': 'Race code', autocomplete: 'off', spellcheck: false }); code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
      const join = () => (code.value.length < 4 ? (toast('Type the four letters of the race code first.'), code.focus()) : startNet({ mode: 'join', room: code.value })); code.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); join(); } });
      return h('div.screen.setup', card('Race other people', nameField(),
        h('div.field.way', h('div.label', 'Any open race'), h('p.note', 'You ride against whoever is there now.'), btn('Quick match', () => startNet({ mode: 'quick' }), 'primary', { 'data-first': true })),
        h('div.field.way', h('div.label', 'Your own race'), h('p.note', 'You get a code to give to friends.'), btn('Host a race', () => startNet({ mode: 'host' }), 'second')),
        h('div.field.way', h('div.label', 'A friend’s race'), h('div.row', code, btn('Join', join, 'second'))), h('div.row', backBtn())));
    },
    lobby() {
      const codeEl = h('strong.roomcode'), at = h('b.at'), list = h('ol.grid'), note = h('p.hint', { role: 'status' }), ses = () => actions.getSession() || {};
      const ready = btn('I am ready', () => { const me = lobby.players.find((p) => p.id === lobby.you); ses().setReady?.(!me?.ready); }, 'primary', { 'data-first': true }), start = btn('Start the race', () => ses().start?.(), 'second');
      const laps = choice('Laps', [[1, 1], [2, 2], [3, 3]], 2, (v) => ses().setLaps?.(v)), fill = choice('Fill empty places with bots', [[true, 'Yes'], [false, 'No']], true, (v) => ses().setBotsFill?.(v));
      const swap = (d) => { const b = ROSTER[(ROSTER.findIndex((r) => r.id === prefs.breed) + d + ROSTER.length) % ROSTER.length]; setPref('breed', b.id); ses().setBreed?.(b.id); sound('bird'); mine.textContent = b.name; mine.className = 'mine'; }, mine = h('span.mine', breed().name);
      const copy = btn('Copy code', async () => { try { await navigator.clipboard.writeText(lobby.room); toast(`${lobby.room} is on your clipboard.`); } catch { toast(`The code is ${lobby.room}.`); } });
      const el = h('div.screen.lobby', card('At the starting pen', h('div.coderow', plate(h('div.codeplate', codeEl), { base: 'green', chips: 5, radius: 6, seed: 4 }), h('div', at, h('p.note', 'Give this code to your friends. They choose “Join” and type it in.'), copy)), list, note),
        h('div.right', h('div.field', h('div.label', 'Your bird'), h('div.row.swap', h('button.arrow', { type: 'button', 'aria-label': 'Previous bird', onclick: () => swap(-1) }, svg('0 0 20 20', '<path d="M14 2 5 10l9 8" fill="none" stroke="currentColor" stroke-width="3.4"/>')), mine, h('button.arrow', { type: 'button', 'aria-label': 'Next bird', onclick: () => swap(1) }, svg('0 0 20 20', '<path d="m6 2 9 8-9 8" fill="none" stroke="currentColor" stroke-width="3.4"/>')))), laps, fill, h('div.row', ready, start), h('div.row', btn('Leave', () => leave(), 'plain', { className: 'btn plain back' }))));
      const rows = new Map();
      el.refresh = () => { const l = lobby; if (!l) return; codeEl.textContent = l.room || ''; at.textContent = trackDef(l.track || actions.trackId).name; const me = l.players.find((p) => p.id === l.you), host = !!l.isHost;
        if (me) mine.textContent = breedById(me.breed).name; const keep = new Set(); l.players.forEach((p, i) => { keep.add(p.id); let r = rows.get(p.id); if (!r) { r = h('li', cloth(i + 1, '#888888'), h('b'), h('span.bn'), h('span.st')); rows.set(p.id, r); } const b = breedById(p.breed); r.className = p.isBot ? 'bot' : p.id === l.you ? 'me' : ''; r.firstChild.textContent = i + 1; r.firstChild.style.setProperty('--c', b.cloth); r.firstChild.style.setProperty('--ink', light(b.cloth) ? '#241a13' : '#f3ead6'); r.children[1].textContent = p.name; r.children[2].textContent = b.name; r.children[3].textContent = p.isBot ? 'Bot' : p.connected === false ? 'Lost signal' : p.ready ? 'Ready' : 'Not ready'; r.children[3].dataset.on = !!p.ready && !p.isBot; if (list.children[i] !== r) list.insertBefore(r, list.children[i] || null); });
        for (const [id, r] of rows) if (!keep.has(id)) { r.remove(); rows.delete(id); }
        ready.lastChild.textContent = me?.ready ? 'Not ready yet' : 'I am ready'; start.hidden = laps.hidden = fill.hidden = !host; if (host) { laps.set(l.laps); fill.set(!!l.botsFill); }
        note.textContent = l.waiting ? 'A race is running. You watch this one and ride in the next.' : l.countdown != null ? `The race starts in ${Math.ceil(l.countdown)}.` : host ? `${l.laps} ${l.laps === 1 ? 'lap' : 'laps'}. The race starts when everyone is ready, or when you start it.` : `${l.laps} ${l.laps === 1 ? 'lap' : 'laps'}. The race starts when everyone is ready.`; };
      el.first = () => ready.focus({ preventScroll: true }); el.refresh(); return el;
    },
    how() {
      const row = (keys, t, d) => h('div.keyrow', h('div.keys', keys), h('div', h('b', t), h('span', d)));
      return h('div.screen.how', card('How to play', h('div.cols', h('div', h('h2', 'Running'), row([key('W')], 'Run', 'Hold it. The up arrow works too.'), row([key('A'), key('D')], 'Steer', 'Lean early. A bird turns wide.'), row([key('S')], 'Brake', 'Drop your weight before a tight bend.'), row([key('Shift', 1)], 'Sprint', 'Costs stamina. Ease off to get it back.'), row([key('Space', 1)], 'Jump', 'Over anything low, and over fallen birds.')),
        h('div', h('h2', 'Against the others'), row([key('F')], 'Kick', 'Hits the bird in front of you.'), row([key('Q')], 'Slam left', 'Throws your weight at the bird on your left.'), row([key('E')], 'Slam right', 'The same, to the right.'), h('p.tip', 'Every hit takes balance. A bird with no balance falls, and so do you. A tired bird falls sooner.'), h('p.tip', 'Esc pauses. On a gamepad: triggers run and brake, B sprints, A jumps, X kicks, bumpers slam.'))),
        h('div.row', btn('Got it', () => back(), 'primary', { 'data-first': true }))));
    },
    settings() {
      return h('div.screen.setup', card('Settings', choice('Picture quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], actions.quality, (v) => { qNote.textContent = v === actions.quality ? '' : 'The game loads again to change this.'; apply.hidden = v === actions.quality; apply._q = v; }), slider('Master volume', 'master'), slider('Feet, wind and birds', 'effects'), slider('Music volume', 'music'), choice('Music', [[true, 'On'], [false, 'Off']], prefs.musicOn, (v) => setPref('musicOn', v)), choice('Frames per second', [[true, 'Show'], [false, 'Hide']], prefs.fps, (v) => setPref('fps', v)), qNote, h('div.row', apply, btn('Done', () => back(), 'second')),
        h('p.credits', 'Cape Town map data ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors'), '. Heights: Terrain Tiles (SRTM). Textures and models: Poly Haven. People: Microsoft Rocketbox Avatar Library, © 2020 Microsoft, ', h('a', { href: '/models/capetown/crowd-LICENSE.txt', target: '_blank', rel: 'noopener' }, 'MIT License'))));
    },
    pause() {
      const net = isNet();
      return h('div.screen.pause', card(net ? 'Still racing' : 'Paused', net ? h('p.note', 'The others do not stop when this page is open.') : null, h('div.stackbtns', btn('Back to the race', () => pause(false), 'primary', { 'data-first': true }), net ? null : btn('Start again', () => { pause(false); rematch(); }), btn('How to play', () => go('how')), btn('Settings', () => go('settings')), btn(net ? 'Leave the race' : 'Stop the race', () => leave()))));
    },
    results() {
      const list = h('ol.results'), net = isNet(), title = h('h1'), sub = h('p.note');
      const again = btn(net ? 'Race again' : 'Race again', () => (net ? (actions.getSession()?.rematch?.(), !(actions.getSession()?.lobby?.isHost && over) && toast('Your vote is in. The next race starts when everyone has voted, or when the host says so.')) : rematch()), 'primary', { 'data-first': true });
      const pen = btn('Back to the pen', () => actions.getSession()?.backToLobby?.()); // only the host can do this, and it ends the race for everybody
      const el = h('div.screen.results-screen', plate(h('section.card', title, sub, h('div.reshead', h('span', 'Place'), h('span', 'Rider'), h('span', 'Bird'), h('span', 'Time')), list, h('div.row', again, net ? pen : btn('Change bird', () => { leave(); raceMode = 'solo'; go('picker'); }), btn('Main menu', () => leave()))), { base: 'paper', seed: 9 }));
      el.refresh = () => { const f = frameRef, rs = [...(f.racers || [])].sort((a, b) => a.place - b.place), me = rs.find((r) => r.id === f.playerId); if (!rs.length) return; pen.hidden = !(actions.getSession()?.lobby?.isHost && f.phase === 'finish'); over = f.phase === 'finish'; title.textContent = me ? `${me.place}${ord(me.place)} of ${rs.length}` : 'Result'; sub.textContent = me ? line(me, rs) : '';
        rs.forEach((r, i) => { let li = list.children[i]; if (!li) { li = h('li', h('span.pl'), h('span.cloth'), h('b'), h('span.bn'), h('span.tm')); list.append(li); } const b = breedById(r.breed); li.className = r.id === f.playerId ? 'me' : ''; const t = [r.place, r.number, r.name, b.name, r.finished ? fmtTime(r.finishTime) : over ? 'Not home' : 'Running']; t.forEach((v, k) => { if (li.children[k].textContent !== String(v)) li.children[k].textContent = v; }); li.children[1].style.setProperty('--c', b.cloth); li.children[1].style.setProperty('--ink', light(b.cloth) ? '#241a13' : '#f3ead6'); }); while (list.children.length > rs.length) list.lastChild.remove(); };
      el.refresh(); return el;
    },
  };
  const qNote = h('p.note', { role: 'status' }), apply = btn('Load with this quality', () => actions.setQuality(apply._q), 'primary', { hidden: true });
  const line = (me, rs) => { const b = breedById(me.breed).name; if (me.place === 1) return rs.length > 1 && rs[1].finished ? `${b} won by ${(rs[1].finishTime - me.finishTime).toFixed(1)} seconds.` : `${b} came home first.`; const f = rs[0]; return me.finished && f.finished ? `${b} came in ${(me.finishTime - f.finishTime).toFixed(1)} seconds behind ${f.name}.` : over ? `${b} did not get home in time.` : `${b} is still on the road.`; };

  // ---------- moving between screens
  function show(n) {
    if (name === n && screen) { screen.refresh?.(); return; } screen?.remove(); name = n; screen = n ? S[n]() : null; root.dataset.screen = n || 'none'; root.classList.toggle('open', !!screen);
    if (screen) { layer.append(screen); if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !Q.has('shot')) screen.animate([{ opacity: 0.0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' }); if (screen.first) screen.first(); else (screen.querySelector('[data-first]') || screen.querySelector('[aria-checked=true]') || screen.querySelector('button,input'))?.focus({ preventScroll: true }); }
    else if (document.activeElement !== document.body) document.activeElement?.blur?.();
    touch.setVisible(!screen && state === 'race');
  }
  function go(n) { if (name) stack.push(name); show(n); }
  function back() { if (name === 'lobby') return leave(); if (name === 'results' || name === 'menu') return; if (name === 'pause') return pause(false); sound('back'); show(stack.pop() || (state === 'race' ? null : 'menu')); }
  const isNet = () => !!actions.getSession()?.lobby || raceMode === 'net';
  function pause(on) { if (state !== 'race' || (on && name)) return; actions.setPaused(on); ctx.systems.audio?.setPaused?.(on && !isNet()); stack = []; show(on ? 'pause' : null); }
  function startSolo() { raceMode = 'solo'; last = { breed: prefs.breed, name: prefs.name.trim() || 'You', laps: prefs.laps, bots: prefs.bots, difficulty: prefs.difficulty }; actions.startLocal(last); }
  function rematch() { last ? actions.startLocal(last) : startSolo(); }
  async function startNet(o) {
    if (busy) return; busy = true; ctx.netError = null; root.classList.add('busy'); toast(o.mode === 'join' ? `Looking for race ${o.room}.` : 'Calling the race server.');
    try { const s = await actions.startNet({ ...o, name: prefs.name.trim() || 'Rider', breed: prefs.breed, laps: prefs.laps }); if (!s) { stack = ['menu', 'picker']; show('multi'); toast(ctx.netError || (o.mode === 'join' ? `Could not join race ${o.room}. Check the code and that the server is running.` : 'No answer from the race server. Check that it is running, then try again.')); } } catch (e) { toast(e.message); }
    busy = false; root.classList.remove('busy');
  }
  function resume(then) { const code = /^join:([A-Z0-9]{4})$/.exec(then)?.[1]; raceMode = then === 'solo' ? 'solo' : 'net'; stack = ['menu']; show('picker'); if (code) startNet({ mode: 'join', room: code }); } // after a change of track
  function leave() { actions.setPaused(false); ctx.systems.audio?.setPaused?.(false); actions.getSession()?.leave?.(); actions.toMenu(); }
  function toast(text) { const t = plate(h('div.toast', text), { base: 'ink', chips: 1, radius: 4, inset: 4, line: 1.2, seed: text.length }); toasts.replaceChildren(t); setTimeout(() => t.remove(), 4200); }

  // ---------- keyboard and gamepad. Runs before the game's own key handler while a page is open.
  const focusables = () => [...screen.querySelectorAll('button,input,a[href]')].filter((e) => !e.hidden && e.tabIndex >= 0 && e.offsetParent !== null);
  function move(dx, dy) {
    const a = document.activeElement, all = focusables(); if (!all.length) return; if (!screen.contains(a)) return (all.find((e) => 'first' in e.dataset) || all[0]).focus();
    const g = a.closest('.choice'); if (dx && g) return g._step(dx); if (dx && a.type === 'range') { a.value = +a.value + dx * 5; a.dispatchEvent(new Event('input')); return; }
    if (screen.step && a.closest('.runners')) { const i = ROSTER.findIndex((b) => b.id === prefs.breed); if (dx || (dy < 0 && i > 0) || (dy > 0 && i < ROSTER.length - 1)) return screen.step(dx || dy); }
    const rect = (e) => (e.closest('.choice') || e).getBoundingClientRect(), r = rect(a), cx = r.x + r.width / 2, cy = r.y + r.height / 2; let best = null, bs = 1e9;
    for (const e of all) { if (e === a) continue; const q = rect(e), x = q.x + q.width / 2 - cx, y = q.y + q.height / 2 - cy, along = dx ? x * dx : y * dy, gap = dx ? (x * dx > 0 ? Math.max(0, dx > 0 ? q.left - r.right : r.left - q.right) : 1e9) : Math.max(0, dy > 0 ? q.top - r.bottom : r.top - q.bottom), off = dx ? Math.abs(y) : Math.max(0, q.left - r.right, r.left - q.right) + Math.abs(q.left - r.left) * 0.1; if (along < 4) continue; const s = gap + off * (dx ? 3 : 1.2) + along * 0.02; if (s < bs) { bs = s; best = e; } }
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest' }); sound('move'); }
  }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!screen) { if ((e.code === 'Escape' || e.code === 'KeyP') && state === 'race') { e.preventDefault(); pause(true); } return; }
    const text = /^(text)$/.test(e.target?.type || ''), dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] }[e.code];
    if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) back(); return; }
    if (dir && !(text && (e.code.startsWith('Key') || dir[0]))) { e.preventDefault(); e.stopPropagation(); move(...dir); return; }
    if (!text && !['Tab'].includes(e.code)) e.stopPropagation(); // the race must not hear menu keys
  }, true);
  let pad = {}; function gamepad() {
    const g = [...(navigator.getGamepads?.() || [])].find((p) => p?.connected); if (!g) return; const b = (i) => !!g.buttons[i]?.pressed, now = performance.now();
    const n = { u: b(12) || g.axes[1] < -0.6, d: b(13) || g.axes[1] > 0.6, l: b(14) || g.axes[0] < -0.6, r: b(15) || g.axes[0] > 0.6, a: b(0), b: b(1), s: b(9) }, hit = (k) => n[k] && (!pad[k] || (k.length && 'udlr'.includes(k) && now - pad[k] > 380 && ((pad[k] = now - 260), true)));
    const act = {}; for (const k of 'udlrabs') act[k] = hit(k); for (const k of 'udlrabs') if (!n[k]) pad[k] = 0; else if (!pad[k]) pad[k] = now;
    if (!screen) { if (act.s) pause(true); return; } if (act.u) move(0, -1); if (act.d) move(0, 1); if (act.l) move(-1, 0); if (act.r) move(1, 0); if (act.a) { const e = document.activeElement; screen.contains(e) ? e.click() : move(0, 1); } if (act.b) back(); if (act.s && name === 'pause') pause(false);
  }

  const away = () => { if (state === 'race' && !name && !isNet() && !Q.has('shot') && !Q.has('autostart') && !Q.has('nopause')) pause(true); }; addEventListener('blur', away); document.addEventListener('visibilitychange', () => document.hidden && away()); // a tab can be hidden without a blur
  // Slide the picture sideways so that the bird stands in the free part of the page. The race has the full lens back.
  const ASIDE = { menu: 0.17, where: 0.19, solo: 0.19, multi: 0.19, settings: 0.19, results: 0.2 }; let aside = 0;
  function compose(dt, race) {
    const wide = Math.max(0, Math.min(1, innerWidth / innerHeight - 0.6)), want = race ? 0 : (ASIDE[name] || 0) * wide; aside = race || Q.has('shot') || !dt ? want : aside + (want - aside) * (1 - Math.exp(-dt * 4.5)); if (Math.abs(aside) < 0.0005) aside = 0;
    const c = ctx.camera, x = -Math.round(aside * innerWidth), v = c.view; if (!x) { if (v?.enabled) { c.clearViewOffset(); } return; } if (!v?.enabled || v.offsetX !== x || v.fullWidth !== innerWidth || v.fullHeight !== innerHeight) c.setViewOffset(innerWidth, innerHeight, x, 0, innerWidth, innerHeight);
  }
  let slow = 0;
  const api = {
    hud, get screen() { return name; }, go, show, toast,
    resume, setState(s, data) {
      if (S[s] && !['menu', 'lobby', 'results'].includes(s)) { stack = ['menu']; state = 'menu'; root.dataset.state = 'menu'; hud.hide(); return show(s); } // any page can be opened directly (screenshots)
      if (s === 'lobby') { lobby = data?.players ? data : lobby; raceMode = 'net'; if (state !== 'lobby') toasts.replaceChildren(); state = 'lobby'; hud.hide(); stack = []; root.dataset.state = s; show('lobby'); return; }
      if (s === 'race') { state = 'race'; root.dataset.state = s; stack = []; resultsAt = 0; show(null); hud.reset(data); touch.setVisible(true); return; }
      state = 'menu'; root.dataset.state = 'menu'; hud.hide(); stack = []; if (prefs.breed !== ROSTER[0].id) actions.selectBreed(prefs.breed); show(s === 'results' ? 'results' : 'menu');
    },
    update(dt, frame) {
      frameRef = frame; gamepad(); compose(dt, frame.mode === 'race' && name !== 'results');
      if (state !== 'race') return; if (name !== 'results') hud.update(dt, frame, !!name);
      const p = frame.player, now = performance.now();
      if (!name && !resultsAt && p && (p.finished || frame.phase === 'finish') && !actions.getSession()?.spectating) resultsAt = now + 4200;
      if (resultsAt && now > resultsAt && !name && !Q.has('noresults')) { hud.hide(); show('results'); }
      if (name === 'results' && now - slow > 300) { slow = now; screen.refresh(); }
    },
  };
  if (Q.has('shot')) { const { demo } = await import('./demo.js'); demo(api, { Q, ctx, actions, setLobby: (l) => { lobby = l; }, root, setState: (s) => { state = s; }, setFrame: (f) => { frameRef = f; } }); }
  return api;
}
