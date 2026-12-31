// Must be the first import of main.js. Models, textures, sky and sound keep their names from build to build, so a browser could mix old files with new code.
// The build puts a number made from all those files (vite.config.js) behind every address: other files, other address.
import { DefaultLoadingManager } from 'three';
const V = __FILES__, own = /^\/(models|tex|hdri|audio)\//; // __FILES__ is '' on the dev server
export const fresh = (u) => { if (!V || typeof u !== 'string') return u; const p = u.startsWith(location.origin) ? u.slice(location.origin.length) : u; return own.test(p) && !/[?&]v=/.test(p) ? p + (p.includes('?') ? '&' : '?') + 'v=' + V : u; };
if (V) { const real = window.fetch.bind(window); window.fetch = (u, o) => real(fresh(u), o); DefaultLoadingManager.setURLModifier(fresh); }
