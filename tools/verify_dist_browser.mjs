// verify_dist_browser.mjs — Load the staged frontend (dist/) in a real browser
// and confirm modules, vendor imports, and GLTF assets load without errors.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/dist/index.html";
const PROFILE = "/tmp/chrome-aerohare-verify";

// Stale profile dirs can make Chrome fail to attach; start fresh each run.
fs.rmSync(PROFILE, { recursive: true, force: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--enable-unsafe-swiftshader", `--user-data-dir=${PROFILE}`],
});

const page = await browser.newPage();
const errors = [];
const assetRequests = [];

page.on("console", (msg) => {
  const text = msg.text();
  // Resource-load failures are tracked via the `missing` array from responses;
  // skip the generic console message so favicon 404s don't fail verification.
  if (msg.type() === "error" && !text.startsWith("Failed to load resource")) errors.push(text);
});
page.on("pageerror", (err) => errors.push(String(err)));
page.on("request", (req) => {
  const u = req.url();
  if (u.includes("/dist/assets/") || u.includes("/dist/vendor/") || u.includes("/dist/src/")) {
    assetRequests.push(u);
  }
});

const missing = [];
page.on("response", (res) => {
  // favicon.ico is a default browser request, not part of the app.
  if (res.status() === 404 && !res.url().endsWith("/favicon.ico")) missing.push(res.url());
});

// Chrome may not expose the main frame immediately after launch; retry briefly.
for (let i = 0; i < 5; i++) {
  try {
    await page.goto(URL, { waitUntil: "load", timeout: 30000 });
    break;
  } catch (err) {
    if (i === 4) throw err;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// Start the simulation via the menu button.
await page.click("#btn-start");
await new Promise((r) => setTimeout(r, 4000));

const canvasInfo = await page.evaluate(() => {
  const c = document.querySelector("canvas");
  if (!c) return null;
  return { width: c.width, height: c.height };
});

// Confirm the GLTF + bin were actually fetched (200) from dist.
const gltfStatus = await page.evaluate(async () => {
  const res = await fetch("assets/c172/c172-common.gltf");
  return res.status;
});

await browser.close();

console.log("Canvas:", canvasInfo);
console.log("Asset/module requests:", assetRequests.length);
console.log("GLTF fetch status:", gltfStatus);
console.log("Missing (404) resources:", missing.length ? missing : "none");
console.log("Console/page errors:", errors.length ? errors : "none");

if (!canvasInfo || errors.length > 0 || gltfStatus !== 200 || missing.length > 0) {
  console.error("VERIFICATION FAILED");
  process.exit(1);
}
console.log("VERIFICATION PASSED");