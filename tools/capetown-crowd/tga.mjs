// Uncompressed and RLE .tga -> { w, h, c, data } with row 0 at the top, rgb(a).
import fs from 'node:fs';
export function tga(file) {
  const b = fs.readFileSync(file), type = b[2], w = b.readUInt16LE(12), h = b.readUInt16LE(14), c = b[16] / 8, top = b[17] & 32, out = new Uint8Array(w * h * c); let p = 18 + b[0], raw = b;
  if (type === 10) { raw = Buffer.alloc(w * h * c); let o = 0; while (o < raw.length) { const k = b[p++], n = (k & 127) + 1; if (k & 128) { for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) raw[o++] = b[p + j]; p += c; } else { b.copy(raw, o, p, p + n * c); o += n * c; p += n * c; } } p = 0; } else if (type !== 2) throw new Error('tga type ' + type);
  for (let y = 0; y < h; y++) { const s = p + (top ? y : h - 1 - y) * w * c, d = y * w * c; for (let x = 0; x < w * c; x += c) { out[d + x] = raw[s + x + 2]; out[d + x + 1] = raw[s + x + 1]; out[d + x + 2] = raw[s + x]; if (c === 4) out[d + x + 3] = raw[s + x + 3]; } }
  return { w, h, c, data: out };
}
