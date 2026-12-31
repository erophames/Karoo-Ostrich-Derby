import { SR } from './synth.js'; import { soundsFor } from './synth-capetown.js';
onmessage = (e) => { for (const [name, f, sr = SR] of soundsFor(e.data)) { const ch = f(); postMessage({ name, sr, ch }, ch.map((c) => c.buffer)); } postMessage({ done: true }); }; // the message is the id of the track
