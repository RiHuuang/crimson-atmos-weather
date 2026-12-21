import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Precomputed CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter: None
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

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function blendPixel(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const inv = 1 - a;
  const dr = buf[idx];
  const dg = buf[idx + 1];
  const db = buf[idx + 2];
  const da = buf[idx + 3] / 255;
  const outA = a + da * inv;
  if (outA <= 0) return;
  buf[idx] = Math.round((r * a + dr * da * inv) / outA);
  buf[idx + 1] = Math.round((g * a + dg * da * inv) / outA);
  buf[idx + 2] = Math.round((b * a + db * da * inv) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function renderIcon(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const pad = maskable ? 0 : size * 0.04;
  const half = size / 2 - pad;
  const corner = maskable ? 0 : size * 0.24;
  const contentScale = maskable ? 0.72 : 0.92;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      // Background rounded mask
      const dBg = maskable ? -1 : roundedRectSdf(px, py, cx, cy, half, half, corner);
      const bgAlpha = maskable ? 1 : clamp01(0.5 - dBg);
      if (bgAlpha <= 0) continue;

      // Rich radial Royal Maroon gradient (#800020 -> #3B0716 -> #110308)
      const distNorm = Math.hypot((px - size * 0.36) / (size * 0.85), (py - size * 0.24) / (size * 0.85));
      const t = clamp01(distNorm);
      let r = Math.round(138 * (1 - t) + 18 * t);
      let g = Math.round(10 * (1 - t) + 4 * t);
      let b = Math.round(42 * (1 - t) + 10 * t);

      // Subtle glowing ruby corner ambient flare
      const rubyGlow = Math.exp(-Math.pow(Math.hypot((px - size * 0.74) / size, (py - size * 0.25) / size) * 2.8, 2));
      r = Math.min(255, Math.round(r + rubyGlow * 92));
      g = Math.min(255, Math.round(g + rubyGlow * 22));
      b = Math.min(255, Math.round(b + rubyGlow * 38));

      blendPixel(buf, idx, r, g, b, bgAlpha);

      // Outer ruby / rose-gold hairline border for non-maskable icons
      if (!maskable && dBg > -size * 0.03 && dBg < 0.8) {
        const ringAlpha = (1 - Math.abs(dBg + size * 0.015) / (size * 0.018)) * 0.55;
        if (ringAlpha > 0) blendPixel(buf, idx, 243, 166, 142, ringAlpha);
      }

      // Normalize symbol space around center (-0.5..0.5)
      const sx = (px - cx) / (size * contentScale);
      const sy = (py - cy) / (size * contentScale);

      // Rose-gold sun glow corona
      const sunDx = sx - 0.14;
      const sunDy = sy + 0.14;
      const sunDist = Math.hypot(sunDx, sunDy);
      if (sunDist < 0.36) {
        const glow = Math.pow(clamp01(1 - sunDist / 0.36), 2.2) * 0.36;
        blendPixel(buf, idx, 243, 166, 142, glow);
      }
      // Solid rose-gold sun disk
      const sunAlpha = clamp01((0.155 - sunDist) * size * 0.8);
      if (sunAlpha > 0) {
        const st = clamp01(sunDist / 0.155);
        blendPixel(
          buf,
          idx,
          Math.round(255 * (1 - st) + 243 * st),
          Math.round(234 * (1 - st) + 148 * st),
          Math.round(218 * (1 - st) + 118 * st),
          sunAlpha
        );
      }

      // Soft frosted champagne cloud built from 3 circles + pill base
      const c1 = Math.hypot(sx + 0.15, sy - 0.02) - 0.135;
      const c2 = Math.hypot(sx - 0.01, sy + 0.05) - 0.165;
      const c3 = Math.hypot(sx - 0.18, sy - 0.03) - 0.12;
      const cBase = roundedRectSdf(sx, sy, 0.01, 0.075, 0.25, 0.095, 0.085);
      const cloudD = Math.min(c1, c2, c3, cBase);
      const cloudAlpha = clamp01((0.008 - cloudD) * size * 0.8);
      if (cloudAlpha > 0) {
        const shade = clamp01((sy + 0.15) / 0.32);
        blendPixel(
          buf,
          idx,
          Math.round(255 * (1 - shade) + 236 * shade),
          Math.round(247 * (1 - shade) + 206 * shade),
          Math.round(243 * (1 - shade) + 214 * shade),
          cloudAlpha
        );
      }

      // Three glowing ice-cyan raindrops underneath cloud
      for (const dropX of [-0.14, 0.0, 0.14]) {
        const dy = sy - 0.26;
        const dx = sx - (dropX - dy * 0.22);
        const dropD = roundedRectSdf(dx, dy, 0, 0, 0.022, 0.058, 0.022);
        const dropAlpha = clamp01((0.004 - dropD) * size * 0.8);
        if (dropAlpha > 0) {
          blendPixel(buf, idx, 124, 232, 255, dropAlpha);
        }
      }
    }
  }

  return encodePng(size, size, buf);
}

const iconsDir = path.resolve('public', 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(iconsDir, 'icon-maskable-512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(iconsDir, 'apple-touch-icon.png'), renderIcon(180, true));

console.log('Generated Crimson Atmos PNG icon suite in public/icons/');
