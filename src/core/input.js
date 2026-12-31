const KEY = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump', KeyF: 'kick', KeyJ: 'kick', KeyQ: 'slamL', KeyE: 'slamR' };
export function createInput(target = window) {
  const down = new Set(), tapped = new Set(); let steer = 0, held = {}; const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '');
  // Cmd + key belongs to the browser, and macOS never sends the keyup of that key
  target.addEventListener('keydown', (e) => { const k = KEY[e.code]; if (!k || typing(e) || e.metaKey) return; if (['up', 'down', 'jump'].includes(k)) e.preventDefault(); if (!e.repeat) tapped.add(k); down.add(k); });
  target.addEventListener('keyup', (e) => { const k = KEY[e.code]; if (k) down.delete(k); if (e.key === 'Meta') down.clear(); });
  target.addEventListener('blur', () => down.clear());
  return {
    enabled: true,
    read(dt) {
      if (!this.enabled) { tapped.clear(); steer = 0; return { steer: 0, throttle: 0, brake: 0, sprint: false, jump: false, kick: false, slamL: false, slamR: false }; }
      const gp = [...(navigator.getGamepads?.() || [])].find((g) => g?.connected), b = (i) => !!gp?.buttons[i]?.pressed, ax = gp ? gp.axes[0] : 0, press = (i) => { const now = b(i), was = held[i]; held[i] = now; return now && !was; };
      let want = (down.has('left') ? 1 : 0) - (down.has('right') ? 1 : 0); if (Math.abs(ax) > 0.12) want = -Math.sign(ax) * ((Math.abs(ax) - 0.12) / 0.88) ** 1.4; // steer > 0 = LEFT
      steer += (want - steer) * Math.min(1, dt * (want === 0 || want * steer < 0 ? 14 : 10));
      const o = { steer, throttle: Math.max(down.has('up') ? 1 : 0, gp?.buttons[7]?.value || 0), brake: Math.max(down.has('down') ? 1 : 0, gp?.buttons[6]?.value || 0), sprint: down.has('sprint') || b(1),
        jump: tapped.has('jump') || press(0), kick: tapped.has('kick') || press(2), slamL: tapped.has('slamL') || press(4), slamR: tapped.has('slamR') || press(5) };
      tapped.clear(); return o;
    },
  };
}
