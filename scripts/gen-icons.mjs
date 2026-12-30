// 生成 PWA 图标（不依赖任何第三方库，用 zlib 手写 PNG）
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- 图形 ----
const GREEN_TOP = [101, 166, 126];
const GREEN_BOTTOM = [74, 132, 100];
const CREAM = [251, 247, 236];
const YELLOW = [245, 196, 81];

function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r || (x >= x0 + r && x <= x1 - r) || (y >= y0 + r && y <= y1 - r);
}

function inTriangle(x, y, ax, ay, bx, by, cx, cy) {
  const d1 = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const d2 = (cx - bx) * (y - by) - (cy - by) * (x - bx);
  const d3 = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

// s 为内容缩放（maskable 时缩小，保证安全区）
function sample(u, v, s) {
  // 把内容坐标缩放到中心
  const x = (u - 0.5) / s + 0.5;
  const y = (v - 0.5) / s + 0.5;
  // 播放三角
  if (inTriangle(x, y, 0.435, 0.355, 0.435, 0.585, 0.645, 0.47)) return YELLOW;
  // 对话气泡（圆角矩形 + 小尾巴）
  if (inRoundRect(x, y, 0.215, 0.25, 0.785, 0.66, 0.095)) return CREAM;
  if (inTriangle(x, y, 0.375, 0.63, 0.5, 0.63, 0.375, 0.785)) return CREAM;
  return null;
}

function render(size, s) {
  const buf = Buffer.alloc(size * size * 4);
  const step = 3;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < step; sy++) {
        for (let sx = 0; sx < step; sx++) {
          const u = (px + (sx + 0.5) / step) / size;
          const v = (py + (sy + 0.5) / step) / size;
          const hit = sample(u, v, s);
          if (hit) {
            r += hit[0];
            g += hit[1];
            b += hit[2];
          } else {
            // 背景做一点从上到下的柔和渐变
            r += GREEN_TOP[0] + (GREEN_BOTTOM[0] - GREEN_TOP[0]) * v;
            g += GREEN_TOP[1] + (GREEN_BOTTOM[1] - GREEN_TOP[1]) * v;
            b += GREEN_TOP[2] + (GREEN_BOTTOM[2] - GREEN_TOP[2]) * v;
          }
        }
      }
      const n = step * step;
      const i = (py * size + px) * 4;
      buf[i] = Math.round(r / n);
      buf[i + 1] = Math.round(g / n);
      buf[i + 2] = Math.round(b / n);
      buf[i + 3] = 255;
    }
  }
  return encodePNG(size, size, buf);
}

mkdirSync(resolve(root, 'public/icons'), { recursive: true });
writeFileSync(resolve(root, 'public/icons/icon-192.png'), render(192, 1));
writeFileSync(resolve(root, 'public/icons/icon-512.png'), render(512, 1));
writeFileSync(resolve(root, 'public/icons/icon-512-maskable.png'), render(512, 0.8));
writeFileSync(resolve(root, 'public/icons/apple-touch-icon.png'), render(180, 0.92));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#65A67E"/><stop offset="1" stop-color="#4A8464"/>
  </linearGradient></defs>
  <rect width="64" height="64" rx="14" fill="url(#g)"/>
  <path d="M14 16h36a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H27l-9 8v-8h-4a6 6 0 0 1-6-6V22a6 6 0 0 1 6-6z" fill="#FBF7EC"/>
  <path d="M27 25.5 43 32l-16 6.5z" fill="#F5C451"/>
</svg>
`;
writeFileSync(resolve(root, 'public/favicon.svg'), svg);
console.log('icons generated');
