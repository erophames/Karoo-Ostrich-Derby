// Serves the built game from dist/. No dependencies.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { promisify } from 'node:util';
const gzip = promisify(zlib.gzip), brotli = promisify(zlib.brotliCompress);
const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8', wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', hdr: 'image/vnd.radiance', exr: 'image/x-exr', ktx2: 'image/ktx2',
  webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', avif: 'image/avif', gif: 'image/gif', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav', webm: 'video/webm', mp4: 'video/mp4', webmanifest: 'application/manifest+json',
};
const TEXT = new Set(['html', 'js', 'mjs', 'css', 'json', 'map', 'svg', 'txt', 'wasm', 'gltf', 'webmanifest']);
const NOT_BUILT = '<!doctype html><meta charset="utf-8"><title>Karoo Ostrich Derby</title><body style="font:18px system-ui;margin:3em"><h1>The game is not built yet</h1><p>Run <code>npm run build</code>, then reload this page.</p>';

export function createStatic(root) {
  root = path.resolve(root);
  const cache = new Map(); let cached = 0; // compressed text, keyed by file + mtime + encoding
  async function compressed(file, st, enc) {
    const k = `${enc}:${file}:${st.mtimeMs}:${st.size}`; let p = cache.get(k);
    if (!p) {
      p = fs.promises.readFile(file).then((b) => (enc === 'br' ? brotli(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }) : gzip(b, { level: 6 })));
      cache.set(k, p); if (++cached > 400) { cache.delete(cache.keys().next().value); cached--; }
      p.catch(() => cache.delete(k));
    }
    return p;
  }
  const fail = (res, code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }); res.end(text); };
  return async function serve(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); return fail(res, 405, 'Method not allowed'); }
    let p; try { p = decodeURIComponent(req.url.split(/[?#]/, 1)[0]); } catch { return fail(res, 400, 'Bad request'); }
    if (p.includes('\0') || p.includes('\\') || p.split('/').some((s) => s.startsWith('.'))) return fail(res, 404, 'Not found');
    if (p.endsWith('/')) p += 'index.html';
    let file = path.resolve(root, '.' + path.posix.normalize('/' + p)), st;
    try {
      const real = await fs.promises.realpath(file), base = await fs.promises.realpath(root); // also stops links that lead outside
      if (real !== base && !real.startsWith(base + path.sep)) return fail(res, 404, 'Not found');
      file = real; st = await fs.promises.stat(file); if (!st.isFile()) return fail(res, 404, 'Not found');
    } catch {
      if (p === '/index.html') { res.writeHead(503, { 'Content-Type': MIME.html, 'Cache-Control': 'no-store' }); return res.end(req.method === 'HEAD' ? undefined : NOT_BUILT); }
      return fail(res, 404, 'Not found');
    }
    const ext = path.extname(file).slice(1).toLowerCase(), etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ETag: etag, 'Last-Modified': st.mtime.toUTCString(),
      // vite puts a hash in the names under /assets/, so those never change. All else: the browser keeps it, but asks each time if it is still the same (304). Never max-age here: old models with new code break the game
      'Cache-Control': ext === 'html' ? 'no-cache' : /^\/assets\/.+-[\w-]{8,}\.\w+$/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache' };
    const text = TEXT.has(ext); if (text) h.Vary = 'Accept-Encoding';
    if ((req.headers['if-none-match'] || '').split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) { res.writeHead(304, h); return res.end(); }
    if (text && st.size > 512 && st.size < 32e6 && !req.headers.range) {
      const ok = (req.headers['accept-encoding'] || '').toLowerCase(), enc = /\bbr\b/.test(ok) ? 'br' : /\bgzip\b/.test(ok) ? 'gzip' : null;
      if (enc) { const b = await compressed(file, st, enc); h['Content-Encoding'] = enc; h['Content-Length'] = b.length; res.writeHead(200, h); return res.end(req.method === 'HEAD' ? undefined : b); }
    }
    let start = 0, end = st.size - 1, code = 200; h['Accept-Ranges'] = 'bytes';
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); // audio elements in Safari need ranges
    if (m && (m[1] || m[2]) && st.size) {
      if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); } else start = Math.max(0, st.size - +m[2]);
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      code = 206; h['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    }
    h['Content-Length'] = st.size ? end - start + 1 : 0; res.writeHead(code, h);
    if (req.method === 'HEAD' || !st.size) return res.end();
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res).on('error', () => {});
  };
}
