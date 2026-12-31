// Loads a system module without letting one broken module stop the game.
const P = new URLSearchParams(location.search), skip = (P.get('skip') || '').split(',');
const mods = import.meta.glob(['../{world,render,ostrich,fx,ui,audio,net}/*.js', '../world/*/*.js']);
export async function loadSystem(path, exportName, ...args) {
  if (skip.includes(path.split('/').pop().replace('.js', ''))) return null;
  const f = mods[`../${path}`];
  if (!f) { console.warn(`[system] ${path} is missing`); return null; }
  try { const t = performance.now(), s = await (await f())[exportName](...args); console.log(`[system] ${path} ready in ${(performance.now() - t) | 0} ms`); return s; }
  catch (e) { console.error(`[system] ${path} FAILED`, e); return null; }
}
