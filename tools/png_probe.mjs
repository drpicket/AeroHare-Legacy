import fs from "fs";
import zlib from "zlib";

function decodePNG(path) {
  const buf = fs.readFileSync(path);
  if (!buf.readUInt32BE(0) === 0x89504e47) {}
  // PNG signature check
  const sig = buf.slice(0, 8);
  if (sig.toString("latin1") !== "\x89PNG\r\n\x1a\n") throw new Error("not PNG");
  let off = 8;
  let width, height, bitDepth, colorType;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString("latin1");
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data.readUInt8(8);
      colorType = data.readUInt8(9);
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") break;
    off += 8 + len + 4; // len + type(4) + data + crc(4)
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 3;
  const stride = width * channels;
  // unfilter
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * stride]; // wait, filter byte is per-row before data
    // Actually raw layout: for each row, 1 filter byte + stride bytes
    const rowStart = y * (stride + 1);
    const filterType = raw[rowStart];
    const rowData = raw.slice(rowStart + 1, rowStart + 1 + stride);
    const prevRow = y > 0 ? out.slice((y - 1) * stride, y * stride) : null;
    const curRow = out.slice(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const byte = rowData[x];
      const left = x >= channels ? curRow[x - channels] : 0;
      const up = prevRow ? prevRow[x] : 0;
      let val;
      switch (filterType) {
        case 0: val = byte; break;
        case 1: val = byte + left; break;
        case 2: val = byte + up; break;
        case 3: val = byte + Math.floor((left + up) / 2); break;
        case 4: {
          const p = left + up - (prevRow ? prevRow[x] : 0);
          const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - (prevRow ? prevRow[x] : 0));
          const pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : (prevRow ? prevRow[x] : 0);
          val = byte + pred; break;
        }
        default: val = byte;
      }
      curRow[x] = val & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

const path = process.argv[2] || "assets/c172/panel.png";
const img = decodePNG(path);
console.log("size:", img.width, "x", img.height, "channels:", img.channels);

// sample colors across the image
const { width, height, channels, data } = img;
const samples = [];
const stepX = Math.max(1, Math.floor(width / 20));
const stepY = Math.max(1, Math.floor(height / 20));
const counts = new Map();
for (let y = 0; y < height; y += stepY) {
  for (let x = 0; x < width; x += stepX) {
    const idx = y * width * channels + x * channels;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    const a = channels === 4 ? data[idx + 3] : 255;
    const key = `${r},${g},${b},${a}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
}
const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
console.log("top colors (R,G,B,A) -> count:");
for (const [k, n] of sorted) console.log(k, n);