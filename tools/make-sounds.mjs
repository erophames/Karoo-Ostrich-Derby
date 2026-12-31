// Optional. Makes the clips of docs/sounds.json with the ElevenLabs sound effects API and a key, then runs tools/import-sounds.mjs. Clips made elsewhere need only the import.
//   node tools/make-sounds.mjs --dry-run            what would be made, seconds and credits. Needs no key, sends nothing
//   node tools/make-sounds.mjs [--only foot,boom]   makes the missing clips in assets-src/audio/, then imports them
//   --redo   with --only: make those takes again
// The key: ELEVENLABS_API_KEY in .env (git ignores it). It is read here, in Node, and goes only into the request header. Only the prompt text below is sent.
// API: https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert   40 credits a second when the length is set (docs, December 2026).
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), rawDir = path.join(root, 'assets-src/audio'), CREDITS = 40;
const TAKES = JSON.parse(fs.readFileSync(path.join(root, 'docs/sounds.json'), 'utf8')).map((o) => ({ id: o.file.replace(/\.\w+$/, ''), secs: o.seconds, loop: o.loop, text: o.prompt }));
const a = process.argv.slice(2), has = (f) => a.includes(f), val = (f) => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] : null; }, only = val('--only')?.split(',').filter(Boolean);
const list = TAKES.filter((t) => !only || only.some((o) => t.id.startsWith(o))), raw = (t) => path.join(rawDir, t.id + '.mp3'), missing = list.filter((t) => has('--redo') && only ? true : !['.mp3', '.wav'].some((x) => fs.existsSync(path.join(rawDir, t.id + x))));
if (has('--redo') && !only) { console.log('--redo needs --only, so that nobody pays for everything twice.'); process.exit(1); }
if (!list.length) { console.log('Nothing matches --only. Names:', TAKES.map((t) => t.id).join(', ')); process.exit(1); }
const secs = (l) => l.reduce((s, t) => s + t.secs, 0);
if (has('--dry-run')) { for (const t of list) console.log(`${missing.includes(t) ? 'make' : 'have'}  ${t.id.padEnd(13)} ${String(t.secs).padStart(2)} s ${String(t.secs * CREDITS).padStart(4)} cr ${t.loop ? 'loop' : '    '}  ${t.text}`); console.log(`\n${missing.length} of ${list.length} takes to make, ${secs(missing)} s, about ${secs(missing) * CREDITS} credits. Nothing was sent.`); process.exit(0); }

function readKey() { let s = ''; try { s = fs.readFileSync(path.join(root, '.env'), 'utf8'); } catch { return ''; } const m = s.match(/^\s*(?:export\s+)?ELEVENLABS_API_KEY\s*=\s*(.*)$/m); return m ? m[1].trim().replace(/^(['"])(.*)\1$/, '$2').trim() : ''; }
let stopped = false;
if (missing.length) {
  const key = readKey(); if (!key) { console.log('No ELEVENLABS_API_KEY in .env. The game keeps its own computed sounds. Try --dry-run to see the list.'); process.exit(2); }
  const clean = (s) => String(s).split(key).join('***').slice(0, 300); fs.mkdirSync(rawDir, { recursive: true }); console.log(`${missing.length} takes, ${secs(missing)} s, about ${secs(missing) * CREDITS} credits.`);
  for (const t of missing) {
    let ok = false; for (let n = 0; n < 3 && !ok; n++) {
      let r; try { r = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t.text, duration_seconds: t.secs, loop: !!t.loop, prompt_influence: 0.45, model_id: 'eleven_text_to_sound_v3' }), signal: AbortSignal.timeout(120000) }); } catch (e) { console.log(`${t.id}: no answer (${clean(e.name)})`); await new Promise((f) => setTimeout(f, 3000)); continue; }
      if (r.ok && /audio|octet/.test(r.headers.get('content-type') || '')) { const b = Buffer.from(await r.arrayBuffer()); if (b.length < 2000) { console.log(`${t.id}: empty answer`); break; } fs.writeFileSync(raw(t) + '.part', b); fs.renameSync(raw(t) + '.part', raw(t)); console.log(`${t.id}: ${(b.length / 1024) | 0} kB`); ok = true; break; }
      const body = clean(await r.text().catch(() => '')); if ([401, 402, 403].includes(r.status) || /quota|credit|payment|limit_exceeded/i.test(body)) { console.log(`Stopped at ${t.id}: ${r.status} ${body}\nThe key was refused or the credits are used up. What is already made is kept. Run the same command again later.`); stopped = true; break; }
      console.log(`${t.id}: ${r.status} ${body}`); if (r.status !== 429 && r.status < 500) break; await new Promise((f) => setTimeout(f, 4000 * (n + 1)));
    } if (stopped) break;
  }
}
if (!stopped) execFileSync('node', [path.join(root, 'tools/import-sounds.mjs')], { stdio: 'inherit' });
process.exit(stopped ? 3 : 0);
