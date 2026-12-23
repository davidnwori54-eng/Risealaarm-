import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve('public');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : clamp(((px - x1) * dx + (py - y1) * dy) / lenSq);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function blend(dst, r, g, b, a) {
  const sa = clamp(a);
  const da = dst[3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  dst[0] = Math.round((r * sa + dst[0] * da * (1 - sa)) / oa);
  dst[1] = Math.round((g * sa + dst[1] * da * (1 - sa)) / oa);
  dst[2] = Math.round((b * sa + dst[2] * da * (1 - sa)) / oa);
  dst[3] = Math.round(oa * 255);
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.68 : 0.88;
  const aa = 1.6 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const nx = (px + 0.5) / size;
      const ny = (py + 0.5) / size;

      // Full-bleed obsidian background with subtle top-glow
      const distCenter = Math.hypot(nx - 0.5, ny - 0.56);
      const glow = Math.exp(-distCenter * distCenter * 9.0) * 0.16;
      const bgR = Math.round(6 + glow * 140);
      const bgG = Math.round(9 + glow * 195);
      const bgB = Math.round(15 + glow * 18);

      rgba[idx] = bgR;
      rgba[idx + 1] = bgG;
      rgba[idx + 2] = bgB;
      rgba[idx + 3] = 255;

      // Transform into icon coordinates centered at (0.5, 0.5)
      const x = (nx - 0.5) / scale + 0.5;
      const y = (ny - 0.5) / scale + 0.5;

      const pxCol = [bgR, bgG, bgB, 255];

      // Subtle rising sun ring (clipped above horizon)
      const sunCx = 0.5;
      const sunCy = 0.59;
      const sunR = 0.21;
      const ringDist = Math.abs(Math.hypot(x - sunCx, y - sunCy) - sunR);
      if (y <= 0.61) {
        const ringAlpha = 1 - smoothstep(0.032 - aa, 0.032 + aa, ringDist);
        blend(pxCol, 198, 255, 0, ringAlpha);
      }

      // Soft inner sun radial sheen above horizon
      const innerDist = Math.hypot(x - sunCx, y - sunCy);
      if (y <= 0.60 && innerDist < sunR - 0.028) {
        const sheen = clamp(1 - innerDist / sunR) * 0.28;
        blend(pxCol, 198, 255, 0, sheen);
      }

      // Crisp horizon line (white)
      const horizonDist = distToSegment(x, y, 0.19, 0.61, 0.81, 0.61);
      blend(pxCol, 244, 247, 251, 1 - smoothstep(0.026 - aa, 0.026 + aa, horizonDist));

      // Lower reflection bar (volt subtle)
      const reflDist = distToSegment(x, y, 0.30, 0.72, 0.70, 0.72);
      blend(pxCol, 198, 255, 0, (1 - smoothstep(0.020 - aa, 0.020 + aa, reflDist)) * 0.65);

      // Sun rays
      const rays = [
        [0.50, 0.21, 0.50, 0.30],
        [0.24, 0.33, 0.30, 0.39],
        [0.76, 0.33, 0.70, 0.39],
      ];
      for (const [x1, y1, x2, y2] of rays) {
        const d = distToSegment(x, y, x1, y1, x2, y2);
        blend(pxCol, 198, 255, 0, 1 - smoothstep(0.026 - aa, 0.026 + aa, d));
      }

      rgba[idx] = pxCol[0];
      rgba[idx + 1] = pxCol[1];
      rgba[idx + 2] = pxCol[2];
      rgba[idx + 3] = pxCol[3];
    }
  }
  return encodePNG(size, size, rgba);
}

fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderIcon(180, false));
console.log('Generated PWA PNG icons successfully.');
