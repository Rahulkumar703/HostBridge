// Generates the app icon, adaptive icon layers and splash image into ../assets.
// No dependencies: PNGs are written by hand with node:zlib. Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
mkdirSync(out, { recursive: true });

const BG = [0x0b, 0x0b, 0x0d];
const GOLD_TOP = [0xf6, 0xde, 0xa8];
const GOLD_BOTTOM = [0xcd, 0xa0, 0x50];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0;
    rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// The bridge glyph in unit coordinates (0..1): an arch over a deck with two piers.
function inGlyph(x, y) {
  const cx = 0.5;
  const cy = 0.56;
  const d = Math.hypot(x - cx, y - cy);
  if (y <= cy && d <= 0.3 && d >= 0.2) return true; // arch ring
  if (y > cy && y <= 0.7 && ((x >= 0.2 && x <= 0.3) || (x >= 0.7 && x <= 0.8))) return true; // piers
  // deck: rounded bar
  const bx = Math.min(Math.max(x, 0.16 + 0.03), 0.84 - 0.03);
  const by = Math.min(Math.max(y, 0.7 + 0.03), 0.76 - 0.03);
  return Math.hypot(x - bx, y - by) <= 0.03;
}

/** mode: 'icon' (opaque bg), 'layer' (transparent bg), 'mono' (white glyph, transparent bg). */
function render(size, scale, mode) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 3;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let hit = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (px + (sx + 0.5) / SS) / size;
          const v = (py + (sy + 0.5) / SS) / size;
          // Centre the glyph (its box is x 0.16..0.84, y 0.26..0.76) and scale it.
          const gx = (u - 0.5) / scale + 0.5;
          const gy = (v - 0.5) / scale + 0.5 + 0.0;
          if (inGlyph(gx, gy + 0.01)) hit++;
        }
      }
      const cov = hit / (SS * SS);
      const t = Math.min(Math.max((py / size - 0.25) / 0.55, 0), 1);
      const gold = GOLD_TOP.map((c, i) => c + (GOLD_BOTTOM[i] - c) * t);
      const fg = mode === 'mono' ? [255, 255, 255] : gold;
      const o = (py * size + px) * 4;
      if (mode === 'icon') {
        for (let i = 0; i < 3; i++) buf[o + i] = Math.round(BG[i] + (fg[i] - BG[i]) * cov);
        buf[o + 3] = 255;
      } else {
        for (let i = 0; i < 3; i++) buf[o + i] = Math.round(fg[i]);
        buf[o + 3] = Math.round(cov * 255);
      }
    }
  }
  return png(size, buf);
}

const files = {
  'icon.png': render(1024, 1.15, 'icon'),
  // Adaptive layers keep the glyph inside the central 66% safe zone.
  'adaptive-foreground.png': render(1024, 0.8, 'layer'),
  'adaptive-monochrome.png': render(1024, 0.8, 'mono'),
  'splash-icon.png': render(512, 1.0, 'layer'),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(out, name), data);
console.log('wrote', Object.keys(files).join(', '));
