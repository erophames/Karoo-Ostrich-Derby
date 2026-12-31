// Painted surfaces for the UI: chipped enamel plates and race-card paper, drawn once per size on a canvas behind the content.
const COLORS = { bone: ['#ebe3cf', '#d9ceb4', '#8a2c1d'], oxide: ['#8f3020', '#782417', '#ecdfc4'], green: ['#34523f', '#284233', '#e6dcc2'], ink: ['#2b211a', '#1f1712', '#cdb88e'], brass: ['#c2944a', '#a87a34', '#3a2413'], paper: ['#efe6d0', '#e4d8bc', '#2a1e15'] };
const rng = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
let grain = null;
function grainTile() {
  if (grain) return grain; const c = document.createElement('canvas'), n = (c.width = c.height = 192), g = c.getContext('2d'), im = g.createImageData(n, n), r = rng(91);
  for (let i = 0; i < n * n; i++) { const v = r(); im.data.set([v > 0.5 ? 255 : 30, v > 0.5 ? 248 : 18, v > 0.5 ? 228 : 8, Math.abs(v - 0.5) * 34], i * 4); } g.putImageData(im, 0, 0); return (grain = c);
}
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
function chip(g, r, x, y, s) { // rust halo, bare steel, bright broken enamel edge
  const n = 9, a = []; for (let i = 0; i < n; i++) { const t = (i / n) * 6.283, q = s * (0.55 + r() * 0.6); a.push([x + Math.cos(t) * q, y + Math.sin(t) * q * 0.8]); }
  const path = (k) => { g.beginPath(); a.forEach(([px, py], i) => g[i ? 'lineTo' : 'moveTo'](x + (px - x) * k, y + (py - y) * k)); g.closePath(); };
  const h = g.createRadialGradient(x, y, 0, x, y, s * 2.6); h.addColorStop(0, 'rgba(146,72,28,.55)'); h.addColorStop(1, 'rgba(146,72,28,0)'); g.fillStyle = h; g.fillRect(x - s * 3, y - s * 3, s * 6, s * 6);
  g.fillStyle = 'rgba(255,250,236,.7)'; path(1.16); g.fill(); g.fillStyle = '#5b2a16'; path(1); g.fill(); g.fillStyle = '#2c1912'; path(0.62); g.fill();
}
function draw(c, w, h, o) {
  const d = Math.min(2.5, devicePixelRatio || 1), k = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16, [base, low, key] = COLORS[o.base], r = rng((o.seed || 7) * 7919 + 13), paper = o.base === 'paper';
  c.width = Math.max(1, Math.round(w * d)); c.height = Math.max(1, Math.round(h * d)); const g = c.getContext('2d'); g.scale(d, d);
  const R = (paper ? 1.5 : o.radius ?? 7) * k; rr(g, 0, 0, w, h, R); g.clip();
  const l = g.createLinearGradient(0, 0, w * 0.25, h); l.addColorStop(0, base); l.addColorStop(1, low); g.fillStyle = l; g.fillRect(0, 0, w, h);
  g.fillStyle = g.createPattern(grainTile(), 'repeat'); g.globalAlpha = paper ? 0.9 : 0.45; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  if (paper) { // foxing, one fold, darker handled edges
    for (let i = 0; i < 9; i++) { const x = r() * w, y = r() * h, s = (8 + r() * 46) * k, f = g.createRadialGradient(x, y, 0, x, y, s); f.addColorStop(0, `rgba(150,104,48,${0.05 + r() * 0.07})`); f.addColorStop(1, 'rgba(150,104,48,0)'); g.fillStyle = f; g.fillRect(x - s, y - s, s * 2, s * 2); }
    if (h > 320 * k) { const y = h * 0.5, f = g.createLinearGradient(0, y - 5 * k, 0, y + 5 * k); f.addColorStop(0, 'rgba(80,50,20,0)'); f.addColorStop(0.48, 'rgba(80,50,20,.07)'); f.addColorStop(0.52, 'rgba(255,252,240,.28)'); f.addColorStop(1, 'rgba(255,252,240,0)'); g.fillStyle = f; g.fillRect(0, y - 5 * k, w, 10 * k); }
    g.save(); g.shadowColor = 'rgba(96,58,22,.55)'; g.shadowBlur = 26 * k * d; g.lineWidth = 6 * k; g.strokeStyle = 'rgba(110,72,34,.35)'; rr(g, -4 * k, -4 * k, w + 8 * k, h + 8 * k, 2); g.stroke(); g.restore(); return;
  }
  const inset = (o.inset ?? 6) * k; if (o.key !== false) { g.lineWidth = (o.line ?? 2.2) * k; g.strokeStyle = key; rr(g, inset, inset, w - inset * 2, h - inset * 2, Math.max(1, R - inset * 0.5)); g.stroke(); }
  // domed edge of pressed steel
  g.lineWidth = 2 * k; const e = g.createLinearGradient(0, 0, 0, h); e.addColorStop(0, 'rgba(255,252,240,.65)'); e.addColorStop(0.5, 'rgba(255,252,240,.05)'); e.addColorStop(1, 'rgba(20,8,2,.55)'); g.strokeStyle = e; rr(g, 0.6 * k, 0.6 * k, w - 1.2 * k, h - 1.2 * k, R); g.stroke();
  const sheen = g.createLinearGradient(0, 0, w, h * 0.7); sheen.addColorStop(0.18, 'rgba(255,255,255,0)'); sheen.addColorStop(0.3, 'rgba(255,255,255,.1)'); sheen.addColorStop(0.42, 'rgba(255,255,255,0)'); g.fillStyle = sheen; g.fillRect(0, 0, w, h);
  if (o.holes) for (const [x, y] of [[1, 1], [w - 1, 1], [1, h - 1], [w - 1, h - 1]].map(([a, b]) => [a < 2 ? 17 * k : w - 17 * k, b < 2 ? 17 * k : h - 17 * k])) { // screws with rust weep
    const f = g.createLinearGradient(0, y, 0, y + 46 * k); f.addColorStop(0, 'rgba(134,62,22,.5)'); f.addColorStop(1, 'rgba(134,62,22,0)'); g.fillStyle = f; g.beginPath(); g.moveTo(x - 3.5 * k, y); g.lineTo(x + 3.5 * k, y); g.lineTo(x + 1.2 * k, y + 46 * k); g.lineTo(x - 1.6 * k, y + 40 * k); g.fill();
    g.fillStyle = 'rgba(134,62,22,.75)'; g.beginPath(); g.arc(x, y, 5.6 * k, 0, 7); g.fill(); const m = g.createRadialGradient(x - 1.5 * k, y - 1.8 * k, 0, x, y, 4.6 * k); m.addColorStop(0, '#b7aa94'); m.addColorStop(1, '#4a3b30'); g.fillStyle = m; g.beginPath(); g.arc(x, y, 4.4 * k, 0, 7); g.fill();
    g.strokeStyle = 'rgba(20,10,5,.8)'; g.lineWidth = 1.1 * k; const t = r() * 3; g.beginPath(); g.moveTo(x - Math.cos(t) * 3.4 * k, y - Math.sin(t) * 3.4 * k); g.lineTo(x + Math.cos(t) * 3.4 * k, y + Math.sin(t) * 3.4 * k); g.stroke();
  }
  for (let i = 0; i < (o.chips ?? 5); i++) { const side = r() * 4 | 0, t = 0.04 + r() * 0.92, s = (o.chip ?? 3.6) * (0.5 + r() * r() * 1.9) * k; chip(g, r, side === 0 ? 0 : side === 1 ? w : t * w, side === 2 ? 0 : side === 3 ? h : side < 2 ? t * h : 0, s); }
}
const ro = new ResizeObserver((es) => { for (const e of es) { const p = e.target._plate, w = e.target.offsetWidth, h = e.target.offsetHeight; if (w && h && (p.w !== w || p.h !== h)) { p.w = w; p.h = h; draw(p.c, w, h, p.o); } } });
// Puts a painted surface behind the content of el (el needs position other than static).
export function plate(el, o) { const c = document.createElement('canvas'); c.className = 'plate'; c.setAttribute('aria-hidden', 'true'); el.prepend(c); el._plate = { c, o: { ...o }, w: 0, h: 0 }; ro.observe(el); return el; }
export function replate(el, o) { const p = el._plate; if (p.o.base === o.base) return; Object.assign(p.o, o); if (p.w) draw(p.c, p.w, p.h, p.o); }
// A frame of dust thrown at the lens, for hits. Alpha only at one side.
export function dustEdge(seed) {
  const c = document.createElement('canvas'), W = (c.width = 320), H = (c.height = 360), g = c.getContext('2d'), r = rng(seed);
  // summed in floats: 260 faint canvas gradients on top of each other also add up the browser's 8 x 8 dither into a visible grid
  const A = new Float32Array(W * H), T = new Float32Array(W * H);
  for (let i = 0; i < 260; i++) { const x = W * r() * r() * r(), y = r() * H, s = 14 + r() * 74, a = 0.1 * (1 - x / W), t = 176 + r() * 34, y1 = Math.min(H, y + s), x1 = Math.min(W, x + s);
    for (let v = Math.max(0, Math.ceil(y - s)); v < y1; v++) for (let u = Math.max(0, Math.ceil(x - s)); u < x1; u++) { const k = a * (1 - Math.hypot(u - x, v - y) / s); if (k > 0) { const q = v * W + u; A[q] = k + A[q] * (1 - k); T[q] = t * k + T[q] * (1 - k); } } }
  const im = g.createImageData(W, H), d = im.data; for (let q = 0; q < A.length; q++) if (A[q] > 0) { const t = T[q] / A[q]; d[q * 4] = t; d[q * 4 + 1] = t * 0.79; d[q * 4 + 2] = t * 0.57; d[q * 4 + 3] = A[q] * 255 + Math.random(); } g.putImageData(im, 0, 0);
  for (let i = 0; i < 130; i++) { const x = W * r() * r(), y = r() * H, s = 0.5 + r() * 2.4 * (1 - x / W), q = r(); g.fillStyle = `rgba(${70 + q * 60},${48 + q * 40},${28 + q * 26},${0.35 + r() * 0.5})`; g.beginPath(); g.ellipse(x, y, s * (1 + r()), s, r() * 3, 0, 7); g.fill(); }
  return c.toDataURL();
}
