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

const cols = 12, rows = 8;
const tileW = Math.floor(img.width / cols);
const tileH = Math.floor(img.height / rows);
console.log(`Grid ${cols}x${rows}, tile ${tileW}x${tileH}`);
console.log('Tile background-density (rows=top->bottom, cols=left->right):');
for (let r = 0; r < rows; r++) {
  let line = '';
  for (let c = 0; c < cols; c++) {
    let bg = 0, total = 0;
    for (let y = r * tileH; y < (r + 1) * tileH; y++) {
      for (let x = c * tileW; x < (c + 1) * tileW; x++) {
        const off = y * img.width * img.bpp + x * img.bpp;
        total++;
        if (isBg(img.data[off], img.data[off+1], img.data[off+2])) bg++;
      }
    }
    const density = (bg / total);
    line += (density > 0.9 ? '█' : density > 0.6 ? '▓' : density > 0.3 ? '▒' : density > 0.1 ? '░' : '·');
  }
  console.log(`row ${r}: ${line}`);
}

// Find the tile region with highest background density that forms the Chrome canvas.
// Report the bounding box of tiles with >90% background density.
let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
let best = [];
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    let bg = 0, total = 0;
    for (let y = r * tileH; y < (r + 1) * tileH; y++) {
      for (let x = c * tileW; x < (c + 1) * tileW; x++) {
        const off = y * img.width * img.bpp + x * img.bpp;
        total++;
        if (isBg(img.data[off], img.data[off+1], img.data[off+2])) bg++;
      }
    }
    if (bg / total > 0.9) {
      best.push({ r, c, x0: c * tileW, y0: r * tileH });
    }
  }
}
console.log(`High-density tiles (>90% bg): ${best.length}`);