import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
const sourceIcon = resolve(outDir, 'icon_1024.png');
const targetSizes = [16, 32, 48, 128];

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = width * 4;
  const raw = Buffer.alloc((rowStride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (rowStride + 1)] = 0;
    rgba.copy(raw, y * (rowStride + 1) + 1, y * rowStride, (y + 1) * rowStride);
  }

  const idat = deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function setPixel(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const idx = (y * size + x) * 4;
  const sa = a / 255;
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const corner = size * 0.24;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Rounded square background in slate-950 -> indigo subtle gradient
      const dx = Math.max(Math.abs(x - cx) - (size / 2 - corner), 0);
      const dy = Math.max(Math.abs(y - cy) - (size / 2 - corner), 0);
      const distCorner = Math.hypot(dx, dy);
      if (distCorner <= corner + 0.5) {
        const edgeAlpha = distCorner <= corner - 0.5 ? 255 : Math.max(0, Math.min(255, Math.round((corner + 0.5 - distCorner) * 255)));
        const t = (x + y) / (2 * size);
        const r = Math.round(15 + t * 24);
        const g = Math.round(23 + t * 28);
        const b = Math.round(42 + t * 72);
        setPixel(buf, size, x, y, r, g, b, edgeAlpha);
      }

      // Indigo halo circle
      const pinCx = cx;
      const pinCy = size * 0.42;
      const haloR = size * 0.26;
      const dPin = Math.hypot(x - pinCx, y - pinCy);
      if (dPin <= haloR + 0.5 && dPin >= haloR - Math.max(1.2, size * 0.06)) {
        const alpha = Math.max(0, Math.min(220, Math.round((1 - Math.abs(dPin - (haloR - size * 0.025)) / Math.max(1.5, size * 0.06)) * 220)));
        setPixel(buf, size, x, y, 99, 102, 241, alpha);
      }

      // Amber map-pin head
      const headR = size * 0.16;
      if (dPin <= headR + 0.5) {
        const alpha = dPin <= headR - 0.5 ? 255 : Math.max(0, Math.min(255, Math.round((headR + 0.5 - dPin) * 255)));
        setPixel(buf, size, x, y, 245, 158, 11, alpha);
      }

      // Pin tail triangle pointing down
      const tailTop = size * 0.50;
      const tailBot = size * 0.78;
      if (y >= tailTop && y <= tailBot) {
        const frac = (y - tailTop) / (tailBot - tailTop);
        const halfW = size * 0.125 * (1 - frac);
        const dTail = Math.abs(x - pinCx);
        if (dTail <= halfW + 0.5) {
          const alpha = dTail <= halfW - 0.5 ? 255 : Math.max(0, Math.min(255, Math.round((halfW + 0.5 - dTail) * 255)));
          setPixel(buf, size, x, y, 245, 158, 11, alpha);
        }
      }

      // Inner dark-slate dot inside pin head
      const dotR = size * 0.068;
      if (dPin <= dotR + 0.5) {
        const alpha = dPin <= dotR - 0.5 ? 255 : Math.max(0, Math.min(255, Math.round((dotR + 0.5 - dPin) * 255)));
        setPixel(buf, size, x, y, 15, 23, 42, alpha);
      }
    }
  }
  return encodePng(size, size, buf);
}

mkdirSync(outDir, { recursive: true });
if (existsSync(sourceIcon)) {
  for (const size of targetSizes) {
    execFileSync('sips', ['-z', String(size), String(size), sourceIcon, '--out', resolve(outDir, `icon${size}.png`)], {
      stdio: 'ignore',
    });
  }
  console.log('Generated icons from icon_1024.png: icon16.png, icon32.png, icon48.png, icon128.png');
} else {
  for (const size of targetSizes) {
    writeFileSync(resolve(outDir, `icon${size}.png`), renderIcon(size));
  }
  console.log('Generated fallback icons: icon16.png, icon32.png, icon48.png, icon128.png');
}
