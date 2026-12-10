const fs = require('fs');
const zlib = require('zlib');

function decodePNG(path) {
  const buf = fs.readFileSync(path);
  let offset = 8;
  let width, height, bitDepth, colorType;
  const idat = [];
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.slice(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const data = buf.slice(dataStart, dataStart + len);
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') break;
    offset = dataStart + len + 4;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 3;
  const bpp = channels; // assume 8-bit
  const rowBytes = width * bpp;
  const out = Buffer.alloc(height * rowBytes);
  let prev = Buffer.alloc(rowBytes);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)];
    const rowStart = y * (rowBytes + 1);
    const row = raw.slice(rowStart + 1, rowStart + 1 + rowBytes);
    const cur = Buffer.alloc(rowBytes);
    for (let x = 0; x < rowBytes; x++) {
      const right = row[x];
      const left = x >= bpp ? cur[x - bpp] : 0;
      const up = prev[x];
      const upLeft = x >= bpp ? prev[x - bpp] : 0;
      let val;
      switch (filter) {
        case 0: val = right; break;
        case 1: val = right + left; break;
        case 2: val = right + up; break;
        case 3: val = right + Math.floor((left + up) / 2); break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
          let pred;
          if (pa <= pb && pa <= pc) pred = left;
          else if (pb <= pc) pred = up;
          else pred = upLeft;
          val = right + pred;
          break;
        }
        default: val = right;
      }
      cur[x] = val & 0xff;
    }
    cur.copy(out, y * rowBytes);
    prev = Buffer.from(cur);
  }
  return { width, height, channels, data: out, bpp };
}

const img = decodePNG('output/preview_screen.png');
console.log(`Image: ${img.width}x${img.height}, channels=${img.channels}`);

// Preview background color #1a2430 = (26,36,48)
const BG = { r: 26, g: 36, b: 48 };
const tol = 28;

function isBg(r, g, b) {
  return Math.abs(r - BG.r) <= tol && Math.abs(g - BG.g) <= tol && Math.abs(b - BG.b) <= tol;
}

// Find bounding box of background-colored region (the Chrome canvas)
let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
let bgCount = 0;
for (let y = 0; y < img.height; y++) {
  for (let x = 0; x < img.width; x++) {
    const off = y * img.width * img.bpp + x * img.bpp;
    const r = img.data[off], g = img.data[off + 1], b = img.data[off + 2];
    if (isBg(r, g, b)) {
      bgCount++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}
console.log(`Background pixels: ${bgCount}`);
console.log(`Background bbox: x=${minX}..${maxX}, y=${minY}..${maxY} (w=${maxX-minX+1}, h=${maxY-minY+1})`);

// Within the background bbox, find aircraft pixels (non-background, non-white-label)
const regionMinX = minX, regionMaxX = maxX, regionMinY = minY, regionMaxY = maxY;
let acMinX = Infinity, acMinY = Infinity, acMaxX = -1, acMaxY = -1;
let acCount = 0;
const colorHistogram = new Map(); // quantized color -> count
for (let y = regionMinY; y <= regionMaxY; y++) {
  for (let x = regionMinX; x <= regionMaxX; x++) {
    const off = y * img.width * img.bpp + x * img.bpp;
    const r = img.data[off], g = img.data[off + 1], b = img.data[off + 2];
    if (isBg(r, g, b)) continue;
    // skip pure white label text (r,g,b all high and similar)
    if (r > 200 && g > 200 && b > 200 && Math.abs(r-g) < 20 && Math.abs(g-b) < 20) continue;
    acCount++;
    if (x < acMinX) acMinX = x;
    if (x > acMaxX) acMaxX = x;
    if (y < acMinY) acMinY = y;
    if (y > acMaxY) acMaxY = y;
    // quantize to 32 levels for histogram
    const qr = Math.floor(r / 32), qg = Math.floor(g / 32), qb = Math.floor(b / 32);
    const key = `${qr*32},${qg*32},${qb*32}`;
    colorHistogram.set(key, (colorHistogram.get(key) || 0) + 1);
  }
}
console.log(`Aircraft (non-bg, non-label) pixels: ${acCount}`);
console.log(`Aircraft bbox: x=${acMinX}..${acMaxX}, y=${acMinY}..${acMaxY} (w=${acMaxX-acMinX+1}, h=${acMaxY-acMinY+1})`);

// Top colors
const sorted = [...colorHistogram.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
console.log('Top colors (quantized):');
for (const [color, count] of sorted) {
  console.log(`  ${color}: ${count}`);
}

// Aspect ratio of aircraft bbox
if (acCount > 0) {
  const w = acMaxX - acMinX + 1;
  const h = acMaxY - acMinY + 1;
  console.log(`Aircraft aspect ratio (w/h): ${(w/h).toFixed(2)}`);
}