// h('button.cta', { onclick }, 'text', child...)
export function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.'), e = document.createElement(tag || 'div'); if (cls.length) e.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b); else if (k in e && k !== 'list' && k !== 'role') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter((k) => k != null && k !== false)); return e;
}
export function svg(viewBox, inner, cls = '') { const t = document.createElement('template'); t.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" class="${cls}" aria-hidden="true">${inner}</svg>`; return t.content.firstChild; }
// The two-toed track of an ostrich, pointing right. It is the cursor of every list.
export const spoor = () => svg('0 0 64 40', '<path d="M3 15C3 8 9 4 16 5c7 1 11 3 18 2 7-2 14-2 19 1 4 2 5 6 2 9-4 4-12 4-19 3-7 0-11 3-19 3C9 23 3 21 3 15Z" fill="currentColor"/><path d="m59 10 5 2-5 4c1-2 1-4 0-6Z" fill="currentColor"/><path d="M19 27c3-2 7 0 11 2 5 2 9 4 9 7 0 3-5 4-10 3-6-1-14-8-10-12Z" fill="currentColor"/>', 'spoor');
export const fmt = (t) => { if (!(t >= 0)) return '0:00.0'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 9.95 ? '0' : ''}${s.toFixed(1)}`; };
export const fmtTime = (t) => { const c = Math.round(t * 100), m = Math.floor(c / 6000), s = (c - m * 6000) / 100; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
export const ord = (n) => (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
