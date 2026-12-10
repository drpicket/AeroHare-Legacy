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
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset = dataStart + len + 4;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 3;
  const bpp = channels;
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
const BG = { r: 26, g: 36, b: 48 };
const tol = 28;
function isBg(r, g, b) {
  return Math.abs(r - BG.r) <= tol && Math.abs(g - BG.g) <= tol && Math.abs(b - BG.b) <= tol;
}

// Use the tile-analysis canvas region directly: rows 2-6, cols 2-11.
// Tile grid 12x8, tile 320x270. Canvas rows 2-6 -> y=540..1889; cols 2-11 -> x=640..3839.
const bandTop = 540, bandBottom = 1889;
const colMin = 640, colMax = 3839;
console.log(`Canvas region (from tile analysis): y=${bandTop}..${bandBottom}, x=${colMin}..${colMax}`);

// Crop canvas region and analyze aircraft
const x0 = colMin, x1 = colMax, y0 = bandTop, y1 = bandBottom;
const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
let acMinX = Infinity, acMinY = Infinity, acMaxX = -1, acMaxY = -1;
let acCount = 0;
const hist = new Map();
for (let y = y0; y <= y1; y++) {
  for (let x = x0; x <= x1; x++) {
    const off = y * img.width * img.bpp + x * img.bpp;
    const r = img.data[off], g = img.data[off+1], b = img.data[off+2];
    if (isBg(r, g, b)) continue;
    // skip white label text (all channels high & similar)
    if (r > 200 && g > 200 && b > 200 && Math.abs(r-g) < 25 && Math.abs(g-b) < 25) continue;
    acCount++;
    if (x < acMinX) acMinX = x;
    if (x > acMaxX) acMaxX = x;
    if (y < acMinY) acMinY = y;
    if (y > acMaxY) acMaxY = y;
    const qr = Math.floor(r/32), qg = Math.floor(g/32), qb = Math.floor(b/32);
    const key = `${qr*32},${qg*32},${qb*32}`;
    hist.set(key, (hist.get(key)||0)+1);
  }
}
console.log(`Canvas pixels: ${cw*ch}`);
console.log(`Aircraft pixels (non-bg, non-label): ${acCount}`);
console.log(`Aircraft bbox: x=${acMinX}..${acMaxX}, y=${acMinY}..${acMaxY} (w=${acMaxX-acMinX+1}, h=${acMaxY-acMinY+1})`);
if (acCount > 0) {
  const w = acMaxX - acMinX + 1, h = acMaxY - acMinY + 1;
  console.log(`Aircraft aspect ratio (w/h): ${(w/h).toFixed(2)}`);
  console.log(`Aircraft fill ratio: ${(acCount/(w*h)).toFixed(2)}`);
}
const sorted = [...hist.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12);
console.log('Top aircraft colors (quantized 32):');
for (const [c, n] of sorted) console.log(`  ${c}: ${n}`);

// Save cropped canvas as PNG for sharing
// Encode cropped region as PNG (RGB)
function encodePNG(width, height, data) {
  // data is RGB buffer width*height*3
  const raw = Buffer.alloc(height * (width*3 + 1));
  for (let y = 0; y < height; y++) {
    raw[y*(width*3+1)] = 0; // filter none
    for (let x = 0; x < width; x++) {
      raw[y*(width*3+1) + 1 + x*3] = data[y*width*3 + x*3];
      raw[y*(width*3+1) + 1 + x*3 + 1] = data[y*width*3 + x*3 + 1];
      raw[y*(width*3+1) + 1 + x*3 + 2] = data[y*width*3 + x*3 + 2];
    }
  }
  const zlibData = zlib.deflateSync(raw);
  const chunks = [];
  // signature
  chunks.push(Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]));
  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunks.push(makeChunk('IHDR', ihdr));
  chunks.push(makeChunk('IDAT', zlibData));
  chunks.push(makeChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}
function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = crc32(Buffer.concat([typeBuf, data]));
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      if (c & 1) c = (c >>> 1) ^ 0xEDB78049;
      else c = c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}
// extract cropped RGB
const cropped = Buffer.alloc(cw * ch * 3);
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const off = (y0+y) * img.width * img.bpp + (x0+x) * img.bpp;
    cropped[y*3 + x*3] = img.data[off];
    cropped[y*3 + x*3 + 1] = img.data[off+1];
    cropped[y*3 + x*3 + 2] = img.data[off+2];
  }
}
const png = encodePNG(cw, ch, cropped);
fs.writeFileSync('output/canvas_crop.png', png);
console.log(`Saved cropped canvas to output/canvas_crop.png (${cw}x${ch})`);