// Connected-component analysis of the cropped canvas to locate the aircraft silhouette.
const fs = require('fs');

function decodePNG(path) {
  const buf = fs.readFileSync(path);
  let off = 8;
  let width, height, bitDepth, colorType;
  const chunks = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.slice(off + 8, off + 8 + len);
    chunks.push({ type, data });
    off += 12 + len;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(0 + 16); // careful: IHDR starts at offset 8
    }
  }
  // Parse IHDR properly
  const ihdr = chunks.find(c => c.type === 'IHDR');
  width = ihdr.data.readUInt32BE(0);
  height = ihdr.data.readUInt32BE(4);
  bitDepth = ihdr.data[8];
  colorType = ihdr.data[9];

  // Concatenate IDAT
  const idat = Buffer.concat(chunks.filter(c => c.type === 'IDAT').map(c => c.data));
  const zlib = require('zlib');
  const raw = zlib.inflateSync(idat);

  const bpp = colorType === 2 ? 3 : 4; // RGB or RGBA
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const line = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const byte = raw[pos++];
      let val = byte;
      if (filter === 1) val += line[x - bpp] || 0;
      else if (filter === 2) val += prev[x];
      else if (filter === 3) val += (prev[x] + (line[x - bpp] || 0)) >> 1;
      else if (filter === 4) {
        const a = prev[x], b = line[x - bpp] || 0, c = prev[x - bpp] || 0;
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        val += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      line[x] = val & 0xff;
    }
    out.set(line, y * stride);
    prev = line;
  }
  return { width, height, pixels: out, bpp };
}

const { width, height, pixels, bpp } = decodePNG('output/canvas_crop.png');

// Classify pixels: sky background vs aircraft.
// Aircraft: whitish/grey body, blue accents. Sky: gradients, greens (terrain), dark UI.
function classify(r, g, b) {
  // whitish body (Cessna white paint) - high brightness, low saturation
  if (r > 180 && g > 180 && b > 180 && Math.max(r,g,b) - Math.min(r,g,b) < 40) return 1;
  // light grey shading
  if (r > 120 && g > 120 && b > 120 && Math.max(r,g,b) - Math.min(r,g,b) < 25) return 1;
  // blue accent stripes on a whitish background
  if (b > 140 && r < 120 && g < 160 && b - r > 40) return 1;
  return 0;
}

const label = new Int32Array(width * height).fill(-1);
let ncomp = 0;
const comps = [];
const stack = [];
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (label[i] !== -1) continue;
    const o = i * bpp;
    if (!classify(pixels[o], pixels[o+1], pixels[o+2])) continue;
    // BFS flood fill
    const id = ++ncomp;
    let count = 0, minX = x, maxX = x, minY = y, maxY = y;
    stack.push(i);
    label[i] = id;
    while (stack.length) {
      const cur = stack.pop();
      count++;
      const cy = Math.floor(cur / width), cx = cur % width;
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (label[ni] !== -1) continue;
        const o = ni * bpp;
        if (classify(pixels[o], pixels[o+1], pixels[o+2])) {
          label[ni] = id;
          stack.push(ni);
        }
      }
    }
    comps.push({ id, count, minX, maxX, minY, maxY });
  }
}

comps.sort((a, b) => b.count - a.count);
console.log('Components found:', comps.length);
console.log('Top 5 largest components:');
for (const c of comps.slice(0, 5)) {
  const w = c.maxX - c.minX + 1, h = c.maxY - c.minY + 1;
  console.log(`comp ${c.id}: pixels=${c.count}, bbox x=${c.minX}..${c.maxX} y=${c.minY}..${c.maxY} (${w}x${h}), aspect=${(w/h).toFixed(2)}`);
}

// Write a mask image highlighting the largest component
const mask = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i++) {
  const o = i * bpp, m = i * 3;
  if (label[i] === comps[0].id) { mask[m] = 255; mask[m+1] = 0; mask[m+2] = 0; }
  else { mask[m] = pixels[o]; mask[m+1] = pixels[o+1]; mask[m+2] = pixels[o+2]; }
}
// Encode as PNG (simple, no compression filter)
function encodePNG(width, height, rgb) {
  const zlib = require('zlib');
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw);
  const chunks = [];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  function chunk(type, data) {
    const b = Buffer.alloc(8 + data.length + 4);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4);
    data.copy(b, 8);
    const crcTable = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 | (c >> 1)) : c >> 1;
      crcTable[n] = c;
    }
    let crc = 0xffffffff;
    for (const byte of Buffer.concat([Buffer.from(type), data])) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >> 8);
    b.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
    return b;
  }
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
fs.writeFileSync('output/mask_highlight.png', encodePNG(width, height, mask));
console.log('Wrote output/mask_highlight.png (largest component highlighted red)');