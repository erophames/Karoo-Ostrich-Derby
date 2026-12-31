import { defineConfig } from 'vite'; import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const filesId = () => { const h = createHash('sha1'); for (const f of fs.readdirSync('public', { recursive: true }).sort()) { const s = fs.statSync(path.join('public', f)); if (s.isFile()) h.update(`${f} ${s.size} ${Math.floor(s.mtimeMs)}\n`); } return h.digest('hex').slice(0, 10); }; // changes when any file in public/ changes, see src/core/freshFiles.js
export default defineConfig(({ command }) => ({
  define: { __FILES__: JSON.stringify(command === 'build' ? filesId() : '') },
  server: { port: 5190, strictPort: true, host: true, hmr: false, watch: { ignored: ['**/shots/**', '**/assets-src/**', '**/blender/**'] },
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  optimizeDeps: { include: ['three', 'postprocessing', 'n8ao'] },
}));
