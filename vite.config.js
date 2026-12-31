import { defineConfig } from 'vite'; import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const filesId = () => { const h = createHash('sha1'); for (const f of fs.readdirSync('public', { recursive: true }).sort()) { const p = path.join('public', f); if (fs.statSync(p).isFile()) h.update(`${f}\n`).update(fs.readFileSync(p)); } return h.digest('hex').slice(0, 10); }; // changes when any file in public/ changes. It reads the contents, not the dates: a fresh git clone has new dates, and players would download everything again. See src/core/freshFiles.js
export default defineConfig(({ command }) => ({
  define: { __FILES__: JSON.stringify(command === 'build' ? filesId() : '') },
  server: { port: 5190, strictPort: true, host: true, hmr: false, watch: { ignored: ['**/shots/**', '**/assets-src/**', '**/blender/**'] },
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  optimizeDeps: { include: ['three', 'postprocessing', 'n8ao'] },
}));
