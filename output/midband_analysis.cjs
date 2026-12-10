const fs = require('fs');
const zlib = require('zlib');

function decodePNG(path) {
  const buf = fs.readFileSync(path);
  let off = 8;
  const chunks = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    chunks.push({ type, data: buf.slice(off + 8, off + 8 + len) });
    off += 12 + len;
  }
  const ihdr = chunks.find(c => c.type === 'IHDR');
  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const colorType = ihdr.data[9];
  const bpp = colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(chunks.filter(c => c.type === 'IDAT').map(c => c.data)));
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

function encodePNG(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw);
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
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const { width, height, pixels, bpp } = decodePNG('output/preview_screen.png');

// Crop mid-band y=950..1400 (excludes chrome bands)
const y0 = 950, y1 = 1400;
const cw = width, ch = y1 - y0;
const band = Buffer.alloc(cw * ch * 3);
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const o = (y0 + y) * width * bpp + x * bpp;
    const m = y * cw * 3 + x * 3;
    band[m] = pixels[o]; band[m+1] = pixels[o+1]; band[m+2] = pixels[o+2];
  }
}
fs.writeFileSync('output/midband.png', encodePNG(cw, ch, band));

// Connected components of bright pixels within the band
function isBright(r, g, b) { return r > 150 && g > 150 && b > 150; }
const label = new Int32Array(cw * ch).fill(-1);
const comps = [];
const stack = [];
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    if (label[i] !== -1) continue;
    const o = i * 3;
    if (!isBright(band[o], band[o+1], band[o+2])) continue;
    const id = comps.length + 1;
    let count = 0, minX = x, maxX = x, minY = y, maxY = y;
    stack.push(i); label[i] = id;
    while (stack.length) {
      const cur = stack.pop();
      count++;
      const cy = Math.floor(cur / cw), cx = cur % cw;
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const ni = ny * cw + nx;
        if (label[ni] !== -1) continue;
        const o = ni * 3;
        if (isBright(band[o], band[o+1], band[o+2])) { label[ni] = id; stack.push(ni); }
      }
    }
    comps.push({ id, count, minX, maxX, minY, maxY });
  }
}
comps.sort((a, b) => b.count - a.count);
console.log('Components in mid-band:', comps.length);
for (const c of comps.slice(0, 8)) {
  const w = c.maxX - c.minX + 1, h = c.maxY - c.minY + 1;
  console.log(`comp ${c.id}: px=${c.count}, bbox x=${c.minX}..${c.maxX} y=${c.minY}..${c.maxY} (${w}x${h}) aspect=${(w/h).toFixed(2)}`);
}

// Highlight largest component
if (comps.length) {
  const mask = Buffer.alloc(cw * ch * 3);
  for (let i = 0; i < cw * ch; i++) {
    const m = i * 3;
    if (label[i] === comps[0].id) { mask[m] = 255; mask[m+1] = 0; mask[m+2] = 0; }
    else { mask[m] = band[m]; mask[m+1] = band[m+1]; mask[m+2] = band[m+2]; }
  }
  fs.writeFileSync('output/midband_highlight.png', encodePNG(cw, ch, mask));
  console.log('Wrote output/midband_highlight.png');
}