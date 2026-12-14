// Regenerates the PNG icons in icons/ with no dependencies: `node scripts/make-icons.mjs`.
// The icon is a stack of two flashcards with a check mark on an indigo background.

import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = new URL('../icons/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance helpers (coordinates in 0..1).
function roundRect(px, py, cx, cy, w, h, r, angle) {
  const c = Math.cos(-angle), s = Math.sin(-angle);
  const x = (px - cx) * c - (py - cy) * s, y = (px - cx) * s + (py - cy) * c;
  const qx = Math.abs(x) - w / 2 + r, qy = Math.abs(y) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function segment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

const TOP = [84, 99, 228], BOTTOM = [44, 58, 178], WHITE = [255, 255, 255], INK = [61, 79, 209];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function colorAt(u, v, scale) {
  // Map into content space (maskable icons shrink the artwork into the safe zone).
  const x = 0.5 + (u - 0.5) / scale, y = 0.5 + (v - 0.5) / scale;
  let col = mix(TOP, BOTTOM, v);
  if (roundRect(x, y, 0.55, 0.43, 0.52, 0.38, 0.06, 0.16) < 0) col = mix(col, WHITE, 0.35);
  if (roundRect(x, y, 0.49, 0.54, 0.58, 0.42, 0.07, -0.05) < 0) {
    col = WHITE;
    const d = Math.min(segment(x, y, 0.37, 0.545, 0.46, 0.635), segment(x, y, 0.46, 0.635, 0.63, 0.455));
    if (d < 0.034) col = INK;
  }
  return col;
}

function render(size, scale = 1) {
  const SS = 4;
  const buf = Buffer.alloc(size * size * 3);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = colorAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, scale);
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
      }
      const o = (py * size + px) * 3;
      for (let i = 0; i < 3; i++) buf[o + i] = Math.round(acc[i] / (SS * SS));
    }
  }
  return png(size, buf);
}

writeFileSync(new URL('icon-192.png', OUT), render(192));
writeFileSync(new URL('icon-512.png', OUT), render(512));
writeFileSync(new URL('apple-touch-icon.png', OUT), render(180));
writeFileSync(new URL('icon-maskable-512.png', OUT), render(512, 0.8));
console.log('Icons written to icons/');
