// node tools/track-print.mjs [track id] : a fingerprint of the road and the land, to prove that a change did not move them.
import { createHash } from 'node:crypto'; import { createTrack } from '../shared/track.js'; import { createHeights } from '../shared/heights.js';
const t = createTrack(process.argv[2]), H = createHeights(t), h = createHash('sha1'), o = {}; for (let s = 0; s < t.length; s += 3.7) { t.sample(s, o); h.update([o.x, o.z, o.yaw, o.width, o.curvature].join()); }
for (let i = 0; i < 9000; i++) { const x = ((i * 7919) % 2600) - 1300, z = ((i * 6101) % 2600) - 1300; h.update(H.heightAt(x, z) + H.surfaceAt(x, z)); } console.log(process.argv[2] || 'karoo', t.length.toFixed(3), h.digest('hex'));
