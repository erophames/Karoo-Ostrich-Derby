// Player preferences, shared by the UI and the audio engine. Saved in localStorage.
const KEY = 'karoo-derby', saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const def = { name: '', breed: 'swartberg', laps: 2, bots: 7, difficulty: 'normal', master: 0.8, effects: 0.9, music: 0.55, musicOn: true, fps: false };
export const prefs = { ...def, ...saved };
const subs = new Set();
export function setPref(k, v) { if (prefs[k] === v) return; prefs[k] = v; try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private window */ } for (const f of subs) f(k, v); }
export const onPref = (f) => (subs.add(f), () => subs.delete(f));
