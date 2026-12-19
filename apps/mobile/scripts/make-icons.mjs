// Builds the app icon, adaptive icon layers and splash image from the DESKTOP icon
// (apps/desktop/assets/hostbridge_app_icon.png) so both apps share one look.
// No dependencies: PNGs are read and written by hand with node:zlib. Run: node scripts/make-icons.mjs
import { deflateSync, inflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'assets');
const source = join(here, '..', '..', 'desktop', 'assets', 'hostbridge_app_icon.png');
mkdirSync(out, { recursive: true });

// ---- PNG read (8-bit RGBA, not interlaced) ----
function readPng(file) {
  const buf = readFileSync(file);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) throw new Error('need 8-bit RGBA PNG');
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  return { width, height, px };
}

// ---- PNG write ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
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
function writePng(file, size, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++)
    px.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  writeFileSync(
    join(out, file),
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(rows, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

// ---- crop the square around the tile (it is centred at about x=764 of 1536), then box-resize ----
const src = readPng(source);
const side = src.height; // 1024: the tile is about 67% of it, inside Android's adaptive safe zone
const left = Math.round(764 - side / 2);
function squareAt(size) {
  const px = Buffer.alloc(size * size * 4);
  const k = side / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let sy = Math.floor(y * k); sy < Math.min(side, Math.ceil((y + 1) * k)); sy++) {
        for (let sx = Math.floor(x * k); sx < Math.min(side, Math.ceil((x + 1) * k)); sx++) {
          const i = (sy * src.width + left + sx) * 4;
          r += src.px[i];
          g += src.px[i + 1];
          b += src.px[i + 2];
          n++;
        }
      }
      const o = (y * size + x) * 4;
      px[o] = r / n;
      px[o + 1] = g / n;
      px[o + 2] = b / n;
      px[o + 3] = 255;
    }
  }
  return px;
}

const full = squareAt(1024);
writePng('icon.png', 1024, full);
writePng('adaptive-foreground.png', 1024, full); // dark edges match the adaptive background #0b0b0d
writePng('splash-icon.png', 512, squareAt(512));

// Monochrome layer (Android 13+ themed icons): the gold glyph as white, everything else clear.
const mono = Buffer.alloc(full.length);
for (let i = 0; i < full.length; i += 4) {
  const lum = 0.3 * full[i] + 0.59 * full[i + 1] + 0.11 * full[i + 2];
  const alpha = Math.max(0, Math.min(255, ((lum - 110) / 70) * 255));
  mono[i] = mono[i + 1] = mono[i + 2] = 255;
  mono[i + 3] = alpha;
}
writePng('adaptive-monochrome.png', 1024, mono);
console.log('icons written to', out);
