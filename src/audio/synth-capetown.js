// The sounds that only Cape Town has: surf, gulls, streets, hard ground. Same kit and rules as synth.js. The sounds that both tracks share come from there.
import { SR, TAU, rng, secs, clamp, smooth, biquad, run, mix, norm, fades, loopable, pink, noise, thump, modal, grains, animal, sounds } from './synth.js';
const KAROO_ONLY = /^(cicadas|cowbell|sheep|windpump|dove|korhaan|wind$|foot\.(road|verge))/;

function step(surface, seed) { // the same 120 kg as in the Karoo, on ground that gives nothing back, or on sand that gives way
  const r = rng(seed * 1213 + 57), a = secs(surface === 'sand' ? 0.36 : 0.28), f = 0.93 + r() * 0.14;
  if (surface === 'sand') {
    mix(a, thump(0.24, 150 * f, 66 * f, 30, 0.04), 0, 0.42); mix(a, run(noise(0.2, r, (t) => Math.min(1, t / 0.006) * Math.exp(-t / 0.036)), biquad('lp', 520 * f, 0.7), biquad('hp', 110, 0.7)), 0, 1.6); // the pad sinks in
    mix(a, run(noise(0.36, r, (t) => Math.min(1, t / 0.014) * Math.exp(-t / 0.055)), biquad('bp', 1250 * f, 0.55), biquad('lp', 3800, 0.7)), 0.004, 1.05); const kick = 0.12 + r() * 0.03; // then sand flies off the toes
    mix(a, run(noise(0.3, r, (t) => Math.exp(-(((t - 0.05) / 0.035) ** 2))), biquad('bp', 2700, 0.7)), kick - 0.05, 0.4); mix(a, grains(0.3, r, { n: 110, lo: 2600, hi: 8200, q: 1.6, d: 0.0011, spread: 1.5, env: (t) => Math.exp(-t / 0.07) }), kick - 0.02, 0.5); return fades(norm(a, 0.55), 0.001, 0.07);
  }
  const slab = surface === 'paving'; mix(a, thump(0.2, 215 * f, 92 * f, 48, 0.026), 0, 0.36); mix(a, run(noise(0.1, r, (t) => Math.exp(-t / 0.011) * Math.min(1, t / 0.0008)), biquad('bp', (slab ? 820 : 980) * f, 0.6), biquad('hp', 140, 0.7)), 0, 2.5); // bare skin on stone: a slap
  mix(a, run(noise(0.05, r, (t) => Math.exp(-t / 0.0045)), biquad('bp', 2300 * f, 0.8)), 0.0006, 0.85);
  const c = 0.006 + r() * 0.009, n = 0.94 + r() * 0.13; mix(a, modal(0.06, [[2480 * n, 0.0055, 0.5], [3720 * n, 0.004, 0.42], [5650 * n, 0.0025, 0.3]], r), c, slab ? 0.55 : 0.48); if (r() > 0.45) mix(a, modal(0.04, [[2900 * n, 0.004, 0.5], [4600 * n, 0.003, 0.3]], r), c + 0.05 + r() * 0.03, 0.2); // the claw
  if (slab) mix(a, modal(0.2, [[236 * f, 0.034, 0.6], [417 * f, 0.026, 0.45], [702 * f, 0.016, 0.3]], r), 0.001, 0.62); // the slab knocks on its bed
  mix(a, grains(0.26, r, { n: slab ? 16 : 34, lo: 2600, hi: 7600, q: 2.2, d: 0.0014, spread: 1.6, env: (t) => 0.7 * Math.exp(-t / 0.05) }), 0.004, 0.34); return fades(norm(a, 0.86), 0.0004, 0.05);
}
function surfBed(ch) { // the whole bay: a low roar and a seethe that never stop, swelling out of step left and right
  const sr = 22050, T = 14, r = rng(901 + ch * 57), pn = pink(r), a = secs(T + 1.5, sr), roar = biquad('lp', 480, 0.6, sr), body = biquad('bp', 760, 0.5, sr), seethe = biquad('hp', 2600, 0.6, sr), hp = biquad('hp', 60, 0.7, sr);
  for (let i = 0; i < a.length; i++) { const t = i / sr, x = pn(), s = 0.5 + 0.5 * Math.sin((TAU * t) / 7 + ch * 1.9), q = 0.5 + 0.5 * Math.sin((TAU * t) / 4.67 + 1 + ch * 2.6); a[i] = hp(roar(x) * (0.85 + 0.5 * s) + body(x) * (0.4 + 0.75 * s * q) + seethe(x) * (0.16 + 0.34 * q)); } return norm(loopable(a, 1.5, sr), 0.8);
}
function breaker(seed, ch) { // the wall stands up, falls (at 1.1 s) and runs in as foam
  const r = rng(seed * 641 + ch * 29 + 5), e = rng(seed * 641 + 5), T = 5.4, a = secs(T), low = biquad('lp', 340, 0.7), mid = biquad('bp', 900, 0.45), top = biquad('hp', 2300, 0.6); let tb = 0, tv = 0; const roll = [0, 1, 2].map(() => [1.1 + e() * 0.9, 0.25 + e() * 0.3, 0.3 + e() * 0.5]);
  for (let i = 0; i < a.length; i++) { const t = i / SR, w = r() * 2 - 1; if (i % 900 === 0) tv = r(); tb += (tv - tb) * 0.0022; const up = smooth(0, 1.1, t) ** 2 * (t < 1.1 ? 1 : 0), x = t - 1.1, fall = x > 0 ? Math.min(1, x / 0.035) * (0.55 * Math.exp(-x / 0.34) + 0.75 * Math.exp(-x / 1.15)) : 0; let bump = 0; for (const [c, wd, g] of roll) bump += g * Math.exp(-(((t - c - 0.3) / wd) ** 2)); // the lip comes down piece by piece along the beach
    const v = fall * (0.6 + 0.7 * tb) + bump * 0.35; a[i] = low(w) * (up * 0.9 + v * 2.6) + mid(w) * (up * 0.3 + v * 1.25) + top(w) * (up * 0.04 + v * 0.36 * smooth(0, 0.25, x) + 0.06 * smooth(1.1, 2, t) * Math.exp(-Math.max(0, x) / 1.5)); }
  mix(a, thump(0.8, 78, 38, 7, 0.2), 1.1, 0.5); return fades(norm(a, 0.88), 0.2, 1.1);
}
function runup(seed, ch) { // a thin sheet slides up the sand, stops, sinks away with a fizz
  const r = rng(seed * 353 + ch * 41 + 9), T = 4.6, a = secs(T), b = biquad('bp', 3100, 0.45), s = biquad('hp', 4200, 0.7), l = biquad('bp', 850, 0.6); for (let i = 0; i < a.length; i++) { const t = i / SR, w = r() * 2 - 1, up = smooth(0, 1.1, t) * (1 - smooth(1.2, 2.7, t)), back = smooth(1.7, 2.8, t) * (1 - smooth(2.9, 4.4, t)); a[i] = b(w) * (up * 0.8 + back * 0.3) + s(w) * (up * 0.42 + back * 0.36) + l(w) * up * 0.38; }
  mix(a, grains(T, r, { n: 620, lo: 2600, hi: 9500, q: 5, d: 0.0011, spread: 0.9, env: (t) => 0.9 * smooth(0.7, 1.7, t) * (1 - smooth(2.2, 4.4, t)) }), 0, 0.5); return fades(norm(a, 0.75), 0.25, 0.6);
}
const cry = (f0, d, seed, bend, rough = 0.1) => animal(d, f0, { rough, trem: 0.12, tremF: 34, seed, forms: [[1180, 2.6, 0.7], [2050, 3.4, 1], [3150, 4, 0.55], [4700, 4, 0.16]], glide: bend, env: (x) => smooth(0, 0.09, x) * (1 - smooth(0.62, 1, x)) });
function gull(i) { // kelp gull, lower and rounder than the northern ones. 0: the long call, 1: kow kow kow, 2: one lazy mew
  const r = rng(i * 77 + 13), mew = (x) => 0.78 + 0.42 * Math.sin(Math.PI * Math.min(1, x * 1.25)) ** 0.8 - 0.22 * x, kow = (x) => 1.16 - 0.36 * x ** 0.7; if (i === 2) return fades(norm(cry(735, 0.78, 5, mew, 0.07), 0.7), 0.01, 0.08);
  if (i === 1) { const a = secs(1.7); let t = 0; for (let k = 0; k < 4; k++) { mix(a, cry(690 * (1 - k * 0.025), 0.24 + r() * 0.03, 20 + k, kow, 0.16), t, 0.75 + 0.25 * r()); t += 0.34 + r() * 0.04; } return norm(a, 0.7); }
  const a = secs(4.2); mix(a, cry(610, 0.5, 31, mew), 0, 0.6); mix(a, cry(700, 0.66, 32, mew), 0.62, 0.85); let t = 1.45; for (let k = 0; k < 8; k++) { mix(a, cry(880 * (1 - k * 0.028), 0.23, 40 + k, kow, 0.14), t, 1 - k * 0.09); t += 0.27 + k * 0.012; } return norm(a, 0.7);
}
function flock(i) { // a dozen gulls leave the sand at once
  const r = rng(i * 919 + 3), a = secs(3); for (let b = 0; b < 12; b++) { let t = r() ** 1.4 * 0.75, g = 0.5 + r() * 0.5; const rate = 0.13 + r() * 0.035, f = 520 + r() * 420; for (let k = 0; k < 11 && t < 2.8; k++) { const d = 0.085; mix(a, run(noise(d, r, (x) => Math.sin(Math.PI * (x / d)) ** 1.6), biquad('bp', f * (1 + r() * 0.2), 0.8), biquad('lp', 3600, 0.7)), t, g); mix(a, thump(0.07, 150, 85, 30, 0.02), t + 0.03, g * 0.18); t += rate * (0.9 + r() * 0.2); g *= 0.8; } }
  for (let k = 0; k < 3; k++) mix(a, cry(820 + r() * 160, 0.16, 60 + k + i * 9, (x) => 1.1 - 0.25 * x, 0.2), 0.12 + r() * 1.3, 0.3); return fades(norm(a, 0.8), 0.004, 0.4);
}
function cityHum(ch) { // streets away: engines without edges, tyres, a cooling plant on a roof
  const sr = 22050, T = 13, r = rng(417 + ch * 91), pn = pink(r), a = secs(T + 1.5, sr), lo = biquad('lp', 210, 0.8, sr), md = biquad('bp', 470, 0.6, sr), hi = biquad('bp', 1500, 0.5, sr), hp = biquad('hp', 48, 0.7, sr), cars = Array.from({ length: 6 }, () => [r() * T, 0.8 + r() * 1.3, 0.4 + r() * 0.6]);
  for (let i = 0; i < a.length; i++) { const t = i / sr, x = pn(); let c = 0; for (const [at, w, g] of cars) c += g * Math.exp(-(((t - at) / w) ** 2)); a[i] = hp(lo(x) * (1 + 0.5 * c) + md(x) * (0.22 + 0.5 * c) + hi(x) * (0.05 + 0.2 * c)) + 0.012 * Math.sin(TAU * 99.6 * t) + 0.007 * Math.sin(TAU * 199.2 * t + ch) + 0.004 * Math.sin(TAU * 298.8 * t); } return norm(loopable(a, 1.5, sr), 0.75);
}
function hooter(i) { // minibus taxi, two blocks away, hopeful
  const a = secs(0.9), lp = biquad('lp', 2600, 0.7), res = biquad('bp', 1500, 1.4); for (const [at, d] of [[[0, 0.1], [0.19, 0.13]], [[0, 0.34]], [[0, 0.08], [0.15, 0.08], [0.31, 0.2]]][i]) { const n = secs(d + 0.03); for (let k = 0; k < n.length; k++) { const t = k / SR, e = smooth(0, 0.012, t) * (1 - smooth(d, d + 0.03, t)), v = Math.tanh(2.4 * Math.sin(TAU * 408 * t)) + Math.tanh(2.4 * Math.sin(TAU * 512 * t + 0.4)); n[k] = (lp(v) * 0.5 + res(v)) * e; } mix(a, n, at, 0.5); } return fades(norm(a, 0.6), 0.002, 0.05);
}
function car(i) { // diesel van or petrol bakkie from outside: each stroke knocks through the block, tyres sing on top. Speed and distance are added by the mixer
  const sr = 22050, r = rng(701 + i * 37), T = 5.5, a = secs(T, sr), hz = i ? 58 : 47, body = [[92, 2.2, 1], [215, 2.6, 0.7], [540, 2, 0.34]].map(([f, q, g]) => [biquad('bp', f * (i ? 1.18 : 1), q, sr), g]), tick = biquad('bp', i ? 1900 : 1500, 1.1, sr), pn = pink(r), tyre = biquad('bp', 980, 0.55, sr), hiss = biquad('hp', 2400, 0.6, sr); let p = 0, k = 0, g = 1;
  for (let j = 0; j < a.length; j++) { p += hz / sr; if (p > 1) { p -= 1; k++; g = 0.78 + r() * 0.3 + (k % 4 === 0 ? 0.22 : 0); } const x = Math.exp(-p * 9) * g - 0.11, n = pn(); a[j] = body.reduce((s, [f, w]) => s + f(x) * w, 0) * 1.1 + tick((r() * 2 - 1) * Math.exp(-p * 16) * g) * (i ? 0.1 : 0.24) + tyre(n) * 0.62 + hiss(n) * 0.2; } return norm(loopable(a, 0.5, sr), 0.75);
}
const talk = (r, k, d, up, bright = 1) => { const man = r() > 0.45, v = [[700, 1200], [430, 950], [560, 1700], [640, 1080]][(r() * 4) | 0], f = (man ? 125 : 215) * (0.85 + r() * 0.35) * (1 + up * 0.7); return animal(d, f, { rough: 0.22, seed: k, forms: [[v[0] * (1 + up * 0.2), 4, 1], [v[1] * (1 + up * 0.12), 5, 0.7 * bright], [2700, 4, 0.24 * bright]], glide: (x) => 1 + up * 0.55 * Math.sin(Math.PI * Math.min(1, x * 1.3)) - 0.1 * x, env: (x) => smooth(0, 0.14, x) * (1 - smooth(0.6, 1, x)) }); };
const claps = (a, r, n, from, to, g) => { for (let k = 0; k < n; k++) { const every = 0.19 + r() * 0.08, f = 950 + r() * 1100, me = g * (0.4 + r() * 0.6); for (let t = from + r() * 0.5, e = to - r() * 0.9; t < e; t += every * (0.92 + r() * 0.16)) mix(a, run(noise(0.045, r, (x) => Math.exp(-x / 0.0055) * Math.min(1, x / 0.0006)), biquad('bp', f * (0.95 + r() * 0.1), 1.1)), t, me * (0.8 + r() * 0.3)); } return a; };
function murmur(ch) { // people who wait: low talk without words, a laugh here and there
  const r = rng(5011 + ch * 83), T = 9, a = secs(T); for (let k = 0; k < 64; k++) mix(a, talk(r, k + ch * 200 + 700, 0.14 + r() * 0.26, r() * 0.12, 0.6), r() * T, 0.3 + r() * 0.5, SR, true);
  for (let k = 0; k < 2; k++) { const t = r() * T, f = 0.5 + r() * 0.3; for (let j = 0; j < 5; j++) mix(a, talk(r, k * 9 + j + 900, 0.1, f * (1 - j * 0.13), 0.7), t + j * 0.16, 0.42, SR, true); } return norm(run(a, biquad('lp', 2300, 0.6), biquad('hp', 170, 0.7)), 0.6);
}
function cheerUp(i) { // one group sees the birds: shouts that jump up, hands
  const r = rng(6007 + i * 101), a = secs(2.7); for (let k = 0; k < 13; k++) mix(a, talk(r, k + i * 40 + 1200, 0.45 + r() * 0.75, 0.55 + r() * 0.6), r() ** 1.3 * 1.1, 0.35 + r() * 0.6); claps(a, r, 5, 0.2, 2.6, 1.1); return fades(norm(run(a, biquad('hp', 220, 0.7), biquad('lp', 5200, 0.6)), 0.75), 0.02, 0.5);
}
function clap(i) { const r = rng(7019 + i * 61), a = claps(secs(2.6), r, 8, 0, 2.5, 1); return fades(norm(a, 0.7), 0.002, 0.3); }
function seaWind(ch) { // wet, steady south-easter: broad, with a flutter at the ear and no howl
  const sr = 22050, r = rng(2203 + ch * 71), pn = pink(r), a = secs(12.5, sr), b = biquad('lp', 780, 0.5, sr), h = biquad('hp', 110, 0.7, sr), air = biquad('bp', 2300, 0.5, sr); let g = 0, fl = 0, ft = 0; for (let i = 0; i < a.length; i++) { const t = i / sr, x = pn(); if (i % 1500 === 0) ft = r(); fl += (ft - fl) * 0.0016; g += (0.5 + 0.5 * Math.sin((TAU * t) / 5.5 + ch * 1.3) - g) * 0.0006; a[i] = h(b(x)) * (0.55 + 0.3 * g + 0.45 * fl) + air(x) * (0.1 + 0.2 * g); } return norm(loopable(a, 1.5, sr), 0.8);
}
function bell(i) { // ship's bell from the harbour. Counts the birds down and rings the last lap
  const f = 1046 * (1 + i * 0.004), r = rng(i * 5 + 2), a = modal(2.4, [[f * 0.5, 0.75, 0.32], [f, 0.62, 1], [f * 1.19, 0.4, 0.42], [f * 1.504, 0.34, 0.34], [f * 2.003, 0.26, 0.42], [f * 2.51, 0.16, 0.2], [f * 3.01, 0.11, 0.2], [f * 4.17, 0.06, 0.12]], r); mix(a, run(noise(0.02, r, (t) => Math.exp(-t / 0.0016)), biquad('bp', 4200, 0.9)), 0, 0.5); return fades(norm(a, 0.72), 0.0004, 0.5);
}
function street(ch) { // 21 m from wall to wall: a hard slap, back and forth, gone in half a second
  const r = rng(303 + ch * 17), a = secs(0.75), wall = biquad('lp', 3600, 0.6), dull = biquad('lp', 1500, 0.6); for (let i = 0; i < a.length; i++) { const t = i / SR, w = r() * 2 - 1; a[i] = wall(w) * Math.exp(-t / 0.055) * 0.1 * smooth(0, 0.012, t) + dull(w) * Math.exp(-t / 0.17) * 0.085 * smooth(0.02, 0.09, t); }
  for (let k = 0; k < 9; k++) { const t = 0.027 + k * 0.0315 + (k + ch) % 2 * 0.013 + r() * 0.004, g = 0.62 * 0.66 ** k * ((k + ch) % 2 ? 0.55 : 1); mix(a, run(noise(0.02, r, (x) => Math.exp(-x / 0.0028)), biquad('lp', 5200 - k * 420, 0.7)), t, g * 2.2); } let en = 0; for (const x of a) en += x * x; const q = 1 / Math.sqrt(en); return fades(a.map((x) => x * q), 0.0005, 0.1);
}

export function* capeSounds() {
  for (const s of sounds()) if (!KAROO_ONLY.test(s[0])) yield s; const J = (n, f, sr) => [n, f, sr], two = (f) => () => [f(0), f(1)];
  for (const s of ['tar', 'paving', 'sand']) for (let i = 0; i < 8; i++) yield J(`foot.${s}.${i}`, () => [step(s, i + 1 + s.length * 10)]);
  yield J('seawind', two(seaWind), 22050); yield J('surf', two(surfBed), 22050); yield J('city', two(cityHum), 22050); yield J('ir.street', two(street)); yield J('murmur', two(murmur)); yield J('hooter.2', () => [hooter(2)]);
  for (let i = 0; i < 3; i++) { yield J(`breaker.${i}`, () => [breaker(i + 1, 0), breaker(i + 1, 1)]); yield J(`runup.${i}`, () => [runup(i + 1, 0), runup(i + 1, 1)]); yield J(`gull.${i}`, () => [gull(i)]); }
  for (let i = 0; i < 2; i++) { yield J(`flock.${i}`, () => [flock(i + 1)]); yield J(`hooter.${i}`, () => [hooter(i)]); yield J(`bell.${i}`, () => [bell(i)]); yield J(`car.${i}`, () => [car(i)], 22050); yield J(`cheer.${i}`, () => [cheerUp(i)]); yield J(`clap.${i}`, () => [clap(i)]); }
}
export const soundsFor = (id) => (id === 'capetown' ? capeSounds() : sounds());
