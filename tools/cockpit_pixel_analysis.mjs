// ---------------------------------------------------------------------------
// Pixel analysis of cockpit screenshots (Phase 4).
//
// Loads each screenshot PNG into a headless Chrome canvas and measures:
//   - dark bezel pixels (gauge frames present)
//   - bright text pixels (readable labels/values, contrast vs bezel)
//   - ADI sky/ground colors (climb state horizon)
//   - horizontal alignment of the panel centroid
// Usage: node tools/cockpit_pixel_analysis.mjs
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";
import { readdirSync } from "node:fs";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DIR = "tools/screenshots";

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { console.log(`PASS: ${name} (${detail})`); pass++; }
  else { console.log(`FAIL: ${name} (${detail})`); fail++; }
}

async function analyze(page, file) {
  return page.evaluate(async (url) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const W = img.width, H = img.height;
    const data = ctx.getImageData(0, 0, W, H).data;

    let dark = 0, bright = 0, blue = 0, brown = 0;
    let sumX = 0, brightCount = 0;
    // Central panel region: middle third horizontally, middle half vertically.
    const x0 = Math.floor(W / 3), x1 = Math.floor(2 * W / 3);
    const y0 = Math.floor(H / 4), y1 = Math.floor(3 * H / 4);

    // First pass: locate dark bezel bounding box.
    let minX = W, maxX = -1, minY = H, maxY = -1;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4;
        if (data[i] < 60 && data[i + 1] < 60 && data[i + 2] < 60) {
          dark++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    // Second pass: count bright text pixels inside the bezel bounding box
    // (excludes sky background), plus colour counts over the full region.
    let brightInside = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 180 && g > 180 && b > 180) { bright++; sumX += x; brightCount++; }
        if (x >= minX && x <= maxX && y >= minY && y <= maxY && r > 180 && g > 180 && b > 180) brightInside++;
        if (b > r + 40 && b > g + 20 && b > 120) blue++;
        if (r > g && g > b && r > 90 && r < 200) brown++;
      }
    }
    const centroidX = brightCount ? sumX / brightCount : -1;
    return { W, H, dark, bright, brightInside, blue, brown, centroidX };
  }, file);
}

const browser = await puppeteer.launch({ executablePath: CHROME_PATH, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.goto(`http://localhost:8000/${DIR}/`);

const files = readdirSync(DIR).filter((f) => f.endsWith(".png")).sort();
for (const f of files) {
  const url = `http://localhost:8000/${DIR}/${f}`;
  const s = await analyze(page, url);
  const isClimb = f.includes("climb");

  // Bezel frames present: dark pixels dominate the panel region.
  check(`bezel pixels present (${f})`, s.dark > 200, `${s.dark} dark px`);
  // Readable text: bright pixels inside the bezel bounding box.
  check(`bright text pixels (${f})`, s.brightInside > 100, `${s.brightInside} bright px in bezel`);
  // Contrast ratio proxy: bright/dark ratio inside bezel indicates legibility.
  const ratio = s.dark > 0 ? s.brightInside / s.dark : 0;
  check(`text contrast ratio (${f})`, ratio > 0.05 && ratio < 3, `ratio=${ratio.toFixed(3)}`);
  // Panel alignment: bright centroid near horizontal center.
  const cx = s.centroidX;
  const centered = cx > 0 && Math.abs(cx - s.W / 2) < s.W * 0.15;
  check(`panel horizontally centered (${f})`, centered, `centroid=${cx.toFixed(0)} of ${s.W}`);

  if (isClimb) {
    // ADI horizon: sky blue above, ground brown below expected in climb frame.
    check(`ADI sky-blue pixels (${f})`, s.blue > 50, `${s.blue} blue px`);
    check(`ADI ground-brown pixels (${f})`, s.brown > 20, `${s.brown} brown px`);
  }
}

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);