// Race HUD. Writes to the DOM only when a value changes; per frame it only moves name tags with transforms.
import * as THREE from 'three';
import { breedById } from '../../shared/roster.js';
import { zoneScore, isDown } from '../../shared/combat.js';
import { h, svg, fmt, fmtTime, ord } from './dom.js';
import { plate, replate, dustEdge } from './plates.js';
const still = matchMedia('(prefers-reduced-motion: reduce)');
const light = (c) => { const v = parseInt(c.slice(1), 16); return (v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11 > 140; };
const KINDS = ['kick', 'slamL', 'slamR'];
export function inReach(me, r) { // the attack that would land on r now, from the same tables the race uses
  if (r.finished || r.invuln > 0 || isDown(r.anim)) return null; let best = null, bs = 0; for (const k of KINDS) { if (k === 'kick' ? me.cdKick > 0 : me.cdSlam > 0) continue; const q = zoneScore(me, r, k); if (q > bs) { bs = q; best = k; } } return best;
}
export function createHud(ctx, { onPause } = {}) {
  const { track, camera } = ctx, v = new THREE.Vector3(), cached = new Map(), texts = new Map();
  const set = (el, t) => { t = String(t); if (texts.get(el) !== t) { texts.set(el, t); el.firstChild && el.firstChild.nodeType === 3 && el.childNodes.length === 1 ? (el.firstChild.nodeValue = t) : (el.textContent = t); } };
  const prop = (el, k, val) => { const key = k; let m = cached.get(el); if (!(m instanceof Map)) cached.set(el, (m = new Map())); if (m.get(key) !== val) { m.set(key, val); el.style.setProperty(k, val); } };
  const cls = (el, c, on) => { const k = '.' + c; let m = cached.get(el); if (!(m instanceof Map)) cached.set(el, (m = new Map())); if (m.get(k) !== !!on) { m.set(k, !!on); el.classList.toggle(c, !!on); } };

  // top left: place, lap, time, gaps
  const pl = h('span.num', '1'), plOrd = h('span.ord', 'st'), plOf = h('span.of', 'of 8'), placeBox = plate(h('div.place', pl, h('div.sfx', plOrd, plOf)), { base: 'bone', chips: 6, chip: 3.4, radius: 7, inset: 6, line: 2.4, seed: 21 });
  const lap = h('b', '1/2'), time = h('b.time', '0:00.0'), gapRow = (label) => { const n = h('span.who', ''), g = h('span.gap', ''), sw = h('i.sw'); return { el: h('div.gaprow', { 'aria-label': label }, sw, n, g), n, g, sw }; }, ahead = gapRow('Ahead'), behind = gapRow('Behind');
  const tl = h('div.tl', placeBox, h('div.race', h('div.line', h('span', 'Lap'), lap), time), h('div.gaps', ahead.el, behind.el));
  // bottom left: speed and the two bars
  const spd = h('b', '0'), bar = (label, c) => { const f = h('i'), g = h('i.ghost'), el = h(`div.bar.${c}`, h('span', label), h('div.rule', g, f)); return { el, f, g, v: -1 }; }, stam = bar('Stamina', 'stamina'), bal = bar('Balance', 'balance');
  const bl = h('div.bl', h('div.speed', spd, h('span', 'km/h')), h('div.bars', stam.el, bal.el));
  // bottom right: attacks
  const disc = (k, label) => { const cd = h('i.cd'), el = h('div.att', plate(h('div.disc', cd, h('b', k)), { base: 'ink', radius: 99, inset: 4, line: 1.6, chips: 3, chip: 2.6, seed: k.charCodeAt(0) }), h('span', label)); return { el, cd, on: false, plate: el.firstChild }; };
  const att = { slamL: disc('Q', 'Slam'), kick: disc('F', 'Kick'), slamR: disc('E', 'Slam') }, br = h('div.br', att.slamL.el, att.kick.el, att.slamR.el);
  // top right: the course
  const mapC = h('canvas.map'), tr = h('div.tr', mapC); let mapBase = null, mapT = 0, mw = 0, mh = 0, mk = 1;
  const px = track.px, pz = track.pz, X0 = Math.min(...px), X1 = Math.max(...px), Z0 = Math.min(...pz), Z1 = Math.max(...pz), mx = (x) => (X1 - x) * mk + 9 * mapR, my = (z) => (Z1 - z) * mk + 9 * mapR; let mapR = 1;
  function buildMap() {
    const w = mapC.clientWidth, hgt = mapC.clientHeight; if (!w) return; const d = Math.min(2.5, devicePixelRatio || 1); mw = Math.round(w * d); mh = Math.round(hgt * d); mapR = (w * d) / 128; mk = Math.min((mw - 18 * mapR) / (X1 - X0), (mh - 18 * mapR) / (Z1 - Z0)); mapC.width = mw; mapC.height = mh;
    const c = (mapBase = document.createElement('canvas')); c.width = mw; c.height = mh; const g = c.getContext('2d'), path = () => { g.beginPath(); for (let i = 0; i <= track.N; i += 6) g[i ? 'lineTo' : 'moveTo'](mx(px[i % track.N]), my(pz[i % track.N])); g.closePath(); };
    g.lineJoin = 'round'; g.shadowColor = 'rgba(20,10,4,.7)'; g.shadowBlur = 7 * mapR; g.shadowOffsetY = 1.5 * mapR; path(); g.strokeStyle = 'rgba(30,19,12,.85)'; g.lineWidth = 6.4 * mapR; g.stroke(); g.shadowColor = 'transparent'; path(); g.strokeStyle = '#ece2cb'; g.lineWidth = 3.4 * mapR; g.stroke();
    const s = track.sample(0), a = s.yaw, t = 6.5 * mapR; g.strokeStyle = '#8f3020'; g.lineWidth = 3 * mapR; g.beginPath(); g.moveTo(mx(s.x) - Math.cos(a) * t, my(s.z) - Math.sin(a) * t); g.lineTo(mx(s.x) + Math.cos(a) * t, my(s.z) + Math.sin(a) * t); g.stroke();
  }
  // centre: board (3 2 1 Go), banner, wrong way, feed, keys
  const bNum = h('b', '3'), board = plate(h('div.board', bNum), { base: 'bone', holes: true, chips: 7, chip: 4.4, radius: 9, inset: 9, line: 3, seed: 33 }), banner = h('div.banner', h('strong'), h('span'));
  const wrong = plate(h('div.wrong', svg('0 0 44 44', '<path d="M31 40V17a10 10 0 0 0-20 0v9" fill="none" stroke="currentColor" stroke-width="6.5"/><path d="M1.500 24.500 11 38l9.500-13.500Z" fill="currentColor"/>'), h('div', h('b', 'Wrong way'), h('span', 'Turn the bird round'))), { base: 'oxide', chips: 5, radius: 7, seed: 5 });
  const feed = h('div.feed'), k = (t) => h('kbd', t), keys = h('div.keystrip', h('span', k('W'), 'Run'), h('span', k('A'), k('D'), 'Steer'), h('span', k('Shift'), 'Sprint'), h('span', k('Space'), 'Jump'), h('span', k('F'), 'Kick'), h('span', k('Q'), k('E'), 'Slam'));
  const dustL = h('div.dust.l'), dustR = h('div.dust.r'), tagsEl = h('div.tags');
  const el = h('div.hud', { hidden: true }, dustL, dustR, tagsEl, tl, tr, bl, br, h('div.mid', board, banner, wrong), feed, keys);
  setTimeout(() => { const u = dustEdge(3); dustL.style.backgroundImage = `url(${u})`; dustR.style.backgroundImage = `url(${dustEdge(8)})`; }, 300);
  addEventListener('resize', () => { mapBase = null; for (const t of tags.values()) t.w = 0; });

  const tags = new Map(), S = {}; let laps = 1;
  function tag(r) {
    let t = tags.get(r.id); if (t && t.name === r.name && t.breed === r.breed) return t; t?.el.remove(); const b = breedById(r.breed), n = h('span.cloth', { style: { '--c': b.cloth, '--ink': light(b.cloth) ? '#241a13' : '#f3ead6' } }, String(r.number)), hint = h('span.hint');
    t = { name: r.name, breed: r.breed, hint, el: h('div.tag', h('div.who', n, h('b', r.name)), hint), w: 0, h: 0, o: 0, shown: '', x: 0, y: 0 }; tagsEl.append(t.el); tags.set(r.id, t); return t;
  }
  const anim = (e, kf, o) => (still.matches ? null : e.animate(kf, o));
  let feedT = 0; const say = (t) => { set(feed, t); cls(feed, 'on', true); feedT = performance.now() + 1700; };
  function announce(big, small, ms = 2600) { set(banner.firstChild, big); set(banner.lastChild, small || ''); cls(banner, 'on', true); S.bannerT = performance.now() + ms; anim(banner, [{ opacity: 0, transform: 'scale(1.12)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' }); }
  function hit(side, power) { for (const [d, on] of [[dustL, side >= 0], [dustR, side <= 0]]) if (on) d.animate([{ opacity: Math.min(1, 0.55 + power * 0.5) }, { opacity: 0 }], { duration: 750 + power * 550, easing: 'cubic-bezier(.3,.4,.4,1)' }); }

  const api = {
    el, announce, hit,
    hide() { el.hidden = true; }, reset() { el.hidden = false; Object.assign(S, { place: 0, lap: -1, count: '', wrong: 0, bannerT: 0, slowT: 0, spdT: 0, fin: false, lastProg: null, goT: 0 }); feedT = 0; for (const c of [banner, wrong, board, feed]) cls(c, 'on', false); cls(keys, 'on', false); for (const t of tags.values()) t.el.remove(); tags.clear(); stam.v = bal.v = -1; mapBase = null; },
    update(dt, f, dim) {
      const now = performance.now(), me = f.player; cls(el, 'dim', dim); if (!me) return; laps = f.laps; const rs = f.racers;
      // place
      if (S.place !== me.place) { const up = S.place && me.place < S.place; S.place = me.place; set(pl, me.place); set(plOrd, ord(me.place)); if (S.n !== rs.length) set(plOf, 'of ' + (S.n = rs.length)); if (f.phase !== 'countdown') anim(placeBox, [{ transform: `rotateX(${up ? 80 : -80}deg)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' }); }
      const L = Math.min(laps, Math.max(1, (me.lap | 0) + 1)); if (S.lap !== L) { if (S.lap > 0 && L === laps && laps > 1 && !me.finished) announce('Final lap', me.place === 1 ? 'You lead. Hold them off.' : 'One lap to pass them.'); S.lap = L; set(lap, `${L}/${laps}`); }
      const speed = Math.hypot(me.vx || 0, me.vz || 0) || me.speed || 0;
      if (now - S.spdT > 90 || !dt) { S.spdT = now; set(spd, Math.round(speed * 3.6)); set(time, me.finished ? fmtTime(me.finishTime) : fmt(f.raceTime)); }
      for (const [b, val] of [[stam, me.stamina], [bal, me.health]]) { const q = Math.round((val ?? 1) * 200) / 200; if (q !== b.v) { b.v = q; b.f.style.transform = `scaleX(${q})`; b.g.style.transform = `scaleX(${q})`; cls(b.el, 'low', q < 0.28); } }
      // rivals: tags, reach, gaps, wrong way
      camera.updateMatrixWorld(); const W = innerWidth, H = innerHeight, list = []; let best = null, bd = 9, A = null, B = null; const run = f.phase === 'race' || f.phase === 'finish';
      for (const r of rs) {
        if (r === me) continue; const d = Math.hypot(r.x - me.x, r.z - me.z); if (run && !me.finished && d < bd && d < 4) { const q = inReach(me, r); if (q) { bd = d; best = [r, q]; } }
        const dp = r.progress - me.progress; if (dp > 0 ? !A || dp < A.progress - me.progress : !B || dp > B.progress - me.progress) dp > 0 ? (A = r) : (B = r);
        const a = f.actors?.get(r.id); if (a?.getHeadWorld) a.getHeadWorld(v); else v.set(r.x, r.y + 2.45, r.z); v.y += 0.42; const cd = v.distanceTo(camera.position); v.project(camera); if (v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02 && cd > 1.5) list.push([cd, r, ((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]);
      }
      list.sort((a, b) => a[0] - b[0]); const placed = []; for (const t of tags.values()) t.seen = false;
      for (const [cd, r, x, y] of list) {
        const t = tag(r); if (!t.w) { t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; } const s = Math.max(0.72, Math.min(1, 9 / cd + 0.45)), reach = best?.[0] === r; let o = cd < 34 ? 1 : Math.max(0, 1 - (cd - 34) / 34); const w = t.w * s * 0.5, ht = t.h * s, box = [x - w - 5, y - ht - 2, x + w + 5, y + 2];
        if (!reach && placed.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) t.o = o = 0; if (y < H * 0.06) o = 0; if (o > 0.05) placed.push(box); t.seen = true;
        t.o += (o - t.o) * Math.min(1, (dt || 0.016) * (o < t.o ? 30 : 9)); if (reach !== !!t.reach) { t.reach = reach; cls(t.el, 'reach', reach); t.w = 0; } if (reach) { const lab = best[1] === 'kick' ? 'F  Kick' : best[1] === 'slamL' ? 'Q  Slam left' : 'E  Slam right'; if (t.lab !== lab) { t.lab = lab; set(t.hint, lab); t.w = 0; } }
        const op = Math.round(t.o * 20) / 20; if (op !== t.op) { t.op = op; t.el.style.opacity = op; t.el.style.visibility = op ? 'visible' : 'hidden'; } if (op) t.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(2)}) translate(-50%,-100%)`;
      }
      for (const t of tags.values()) if (!t.seen && t.op !== 0) { t.op = t.o = 0; t.el.style.opacity = 0; t.el.style.visibility = 'hidden'; }
      for (const n of ['kick', 'slamL', 'slamR']) { const a = att[n], cd = Math.max(0, Math.min(1, (n === 'kick' ? me.cdKick : me.cdSlam) || 0)), q = Math.round(cd * 40) / 40; if (a.q !== q) { a.q = q; a.cd.style.transform = `scaleY(${q})`; cls(a.el, 'wait', q > 0); } const on = best?.[1] === n && !q; if (on !== a.on) { a.on = on; cls(a.el, 'on', on); replate(a.plate, { base: on ? 'oxide' : 'ink' }); } }
      if (now - S.slowT > 240) {
        const ds = S.slowT ? me.progress - S.lastProg : 0; S.slowT = now; S.lastProg = me.progress; const sp = Math.max(5, speed);
        for (const [row, r, sg] of [[ahead, A, '+'], [behind, B, '−']]) { cls(row.el, 'none', !r); if (r) { set(row.n, r.name); prop(row.sw, 'background', breedById(r.breed).cloth); const g = Math.abs(r.progress - me.progress) / sp; set(row.g, r.finished ? 'Home' : run ? g < 0.05 ? '0.0' : `${sg}${g < 99 ? g.toFixed(1) : '99'}` : ''); } }
        const y = track.sample(me.s).yaw, back = Math.cos(me.yaw - y) < -0.25 && speed > 1.5 && ds <= 0.05; S.wrong = back && run && !me.finished && dt ? S.wrong + 1 : 0; cls(wrong, 'on', S.wrong > 3);
      }
      if (now - mapT > 66 || !mapBase) { mapT = now; if (!mapBase) buildMap(); if (mapBase) { const g = mapC.getContext('2d'); g.clearRect(0, 0, mw, mh); g.drawImage(mapBase, 0, 0); for (const r of [...rs].sort((a, b) => (a === me) - (b === me))) { const m = r === me, R = (m ? 6.4 : 4) * mapR, X = mx(r.x), Y = my(r.z); g.fillStyle = 'rgba(30,19,12,.95)'; g.beginPath(); if (m) { const a = r.yaw, p = (q, l) => [X - Math.sin(a + q) * l, Y - Math.cos(a + q) * l]; const tri = (z) => { g.beginPath(); g.moveTo(...p(0, 9.5 * mapR * z)); g.lineTo(...p(2.45, 8 * mapR * z)); g.lineTo(...p(Math.PI, 4 * mapR * z)); g.lineTo(...p(-2.45, 8 * mapR * z)); g.closePath(); g.fill(); }; tri(1.35); g.fillStyle = '#c33f26'; tri(0.95); } else { g.arc(X, Y, R + 1.4 * mapR, 0, 7); g.fill(); g.fillStyle = breedById(r.breed).cloth; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill(); } } } }
      // start board
      const c = f.phase === 'countdown' ? (f.countdown > 0 && f.countdown <= 3.02 ? String(Math.ceil(Math.min(3, f.countdown))) : f.countdown > 3 ? 'Ready' : '') : S.goT && now < S.goT ? 'Go!' : '';
      { const b = f.phase === 'countdown' && !dim; cls(keys, 'on', b); cls(el, 'brief', b); }
      if (c !== S.count) { S.count = c; cls(board, 'on', !!c); if (c) { set(bNum, c); cls(board, 'word', c.length > 2); replate(board, { base: c === 'Go!' ? 'green' : 'bone' }); cls(board, 'go', c === 'Go!'); anim(bNum, [{ transform: 'scale(1.35)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.16,1,.3,1)' }); } }
      // events
      const name = (id) => rs.find((r) => r.id === id)?.name || 'A rival';
      for (const e of f.events) {
        if (e.type === 'go') S.goT = now + 1100;
        else if (e.type === 'hit') { const p = e.power ?? 0.6; if (e.victim === me.id) { const o = rs.find((r) => r.id === e.attacker), l = o ? (o.x - me.x) * Math.cos(me.yaw) - (o.z - me.z) * Math.sin(me.yaw) : 0; hit(Math.abs(l) < 0.4 ? 0 : l, p); say(e.kind === 'kick' ? `${name(e.attacker)} kicked you` : `${name(e.attacker)} slammed you`); anim(bal.el, [{ transform: 'translateX(-.35rem)' }, { transform: 'translateX(.3rem)' }, { transform: 'none' }], { duration: 220 }); } else if (e.attacker === me.id) say(e.kind === 'kick' ? `You kicked ${name(e.victim)}` : `You slammed ${name(e.victim)}`); }
        else if (e.type === 'fall') { if (e.id === me.id) { hit(0, 1); say('Your bird is down'); } else { const r = rs.find((q) => q.id === e.id); if (r && Math.hypot(r.x - me.x, r.z - me.z) < 14) say(`${r.name} is down`); } }
      }
      if (feedT && now > feedT) { feedT = 0; cls(feed, 'on', false); }
      if (me.finished && !S.fin) { S.fin = true; announce(`${me.place}${ord(me.place)}`, `${breedById(me.breed).name} crossed the line in ${fmtTime(me.finishTime)}`, 6000); }
      if (S.bannerT && now > S.bannerT) { S.bannerT = 0; cls(banner, 'on', false); }
    },
  };
  void onPause; return api;
}
