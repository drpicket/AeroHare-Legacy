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

function histogram(path, label) {
  const { width, height, pixels, bpp } = decodePNG(path);
  const counts = new Map();
  for (let i = 0; i < width * height; i++) {
    const o = i * bpp;
    const r = pixels[o], g = pixels[o+1], b = pixels[o+2];
    const key = `${Math.round(r/32)*32},${Math.round(g/32)*32},${Math.round(b/32)*32}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log(`=== ${label} (${width}x${height}) ===`);
  for (const [k, n] of sorted) console.log(`${k}: ${n}`);
}

histogram('output/canvas_crop.png', 'canvas crop');
histogram('output/preview_screen.png', 'full screenshot');