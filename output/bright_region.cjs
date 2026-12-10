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
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), chunk('IHDR', (()=>{const i=Buffer.alloc(13);i.writeUInt32BE(width,0);i.writeUInt32BE(height,4);i[8]=8;i[9]=2;return i;})()), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const { width, height, pixels, bpp } = decodePNG('output/preview_screen.png');

// Row profile: count bright pixels per row and per column band to locate content.
const rowBright = new Array(height).fill(0);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const o = y * width * bpp + x * bpp;
    const r = pixels[o], g = pixels[o+1], b = pixels[o+2];
    if (r > 150 && g > 150 && b > 150) rowBright[y]++;
  }
}
// Report rows with significant bright pixels
console.log('Rows with >100 bright pixels (sampled every 10 rows):');
for (let y = 0; y < height; y += 10) {
  if (rowBright[y] > 100) console.log(`y=${y}: ${rowBright[y]} bright px`);
}

// Bounding box of bright pixels
let minX = width, maxX = 0, minY = height, maxY = 0;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const o = y * width * bpp + x * bpp;
    const r = pixels[o], g = pixels[o+1], b = pixels[o+2];
    if (r > 150 && g > 150 && b > 150) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
}
console.log(`Bright pixel bbox: x=${minX}..${maxX}, y=${minY}..${maxY}`);

// Crop bbox region (pad a bit)
const pad = 50;
const cx0 = Math.max(0, minX - pad), cy0 = Math.max(0, minY - pad);
const cx1 = Math.min(width - 1, maxX + pad), cy1 = Math.min(height - 1, maxY + pad);
const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;
const crop = Buffer.alloc(cw * ch * 3);
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const sy = cy0 + y, sx = cx0 + x;
    const o = sy * width * bpp + sx * bpp;
    const m = y * cw * 3 + x * 3;
    crop[m] = pixels[o]; crop[m+1] = pixels[o+1]; crop[m+2] = pixels[o+2];
  }
}
fs.writeFileSync('output/bright_crop.png', encodePNG(cw, ch, crop));
console.log(`Wrote output/bright_crop.png (${cw}x${ch})`);