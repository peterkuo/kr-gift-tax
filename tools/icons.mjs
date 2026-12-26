// Custom geometric Won / 10-year ledger emblem on deep forest green (#345747) with warm paper (#f5f3ec) strokes.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const stroke = n * 0.042;
  const thin = n * 0.032;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      const px = u * n;
      const py = v * n;

      // Clean rounded-corner ledger border
      const margin = 0.16 * n;
      const rx = Math.max(Math.abs(px - n / 2) - (n / 2 - margin - n * 0.06), 0);
      const ry = Math.max(Math.abs(py - n / 2) - (n / 2 - margin - n * 0.06), 0);
      const boxDist = Math.abs(Math.hypot(rx, ry) - n * 0.06);
      const onBorder = boxDist < thin * 0.55;

      // Crisp geometric '₩' (Won symbol) inside ledger
      const d1 = distToSegment(px, py, 0.28 * n, 0.34 * n, 0.38 * n, 0.68 * n);
      const d2 = distToSegment(px, py, 0.38 * n, 0.68 * n, 0.50 * n, 0.42 * n);
      const d3 = distToSegment(px, py, 0.50 * n, 0.42 * n, 0.62 * n, 0.68 * n);
      const d4 = distToSegment(px, py, 0.62 * n, 0.68 * n, 0.72 * n, 0.34 * n);
      const bar1 = distToSegment(px, py, 0.25 * n, 0.48 * n, 0.75 * n, 0.48 * n);
      const bar2 = distToSegment(px, py, 0.25 * n, 0.57 * n, 0.75 * n, 0.57 * n);

      const onW = Math.min(d1, d2, d3, d4) < stroke * 0.58 || Math.min(bar1, bar2) < thin * 0.52;
      const ink = onBorder || onW;
      data.writeUIntBE(ink ? 0xf5f3ec : 0x345747, y * (n * 3 + 1) + 1 + x * 3, 3);
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
