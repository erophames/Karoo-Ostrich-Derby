// Touch controls for phones and tablets. They send the same key events a keyboard does, so src/core/input.js needs no change.
import { h } from './dom.js';
import { plate } from './plates.js';
export function createTouch() {
  const on = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch'), el = h('div.touch', { hidden: true }); if (!on) return { el, setVisible() {} };
  const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true })), held = new Set();
  const press = (code, d) => { if (d === held.has(code)) return; d ? held.add(code) : held.delete(code); send(d ? 'keydown' : 'keyup', code); };
  const pad = h('div.steer', h('i')), knob = pad.firstChild; plate(pad, { base: 'ink', radius: 99, chips: 3 });
  const drag = (e) => { const r = pad.getBoundingClientRect(), x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)); knob.style.transform = `translateX(${x * 40}%)`; press('KeyA', x < -0.22); press('KeyD', x > 0.22); };
  const end = () => { knob.style.transform = ''; press('KeyA', false); press('KeyD', false); };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); drag(e); }); pad.addEventListener('pointermove', (e) => pad.hasPointerCapture(e.pointerId) && drag(e)); pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  const b = (label, code, c) => { const x = plate(h(`button.tb.${c}`, { type: 'button', tabIndex: -1 }, h('span', label)), { base: c === 'kick' ? 'oxide' : 'ink', radius: 99, chips: 2, inset: 4, line: 1.5, seed: label.length }); x.addEventListener('pointerdown', (e) => { e.preventDefault(); x.setPointerCapture(e.pointerId); press(code, true); }); for (const t of ['pointerup', 'pointercancel']) x.addEventListener(t, () => press(code, false)); return x; };
  const pause = h('button.tb.pause', { type: 'button', tabIndex: -1, 'aria-label': 'Pause', onclick: () => send('keydown', 'Escape') }, h('span', 'II'));
  el.append(pad, h('div.tbs', b('Slam', 'KeyQ', 'q'), b('Kick', 'KeyF', 'kick'), b('Slam', 'KeyE', 'e'), b('Jump', 'Space', 'jump'), b('Sprint', 'ShiftLeft', 'sprint'), b('Brake', 'KeyS', 'brake')), pause);
  document.documentElement.classList.add('is-touch');
  return { el, setVisible(v) { el.hidden = !v; if (v) press('KeyW', true); else for (const c of [...held]) press(c, false); } }; // the bird runs by itself, you steer
}
