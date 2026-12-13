import puppeteer from "puppeteer-core";
const URL = "http://localhost:8000/index.html";
const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.on("console", (m) => console.log(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: "networkidle2" });

// Confirm the animation loop fires (frame counter increments)
const f1 = await page.evaluate(() => window.__simDebug.getFrameCount());
await new Promise(r => setTimeout(r, 1500));
const f2 = await page.evaluate(() => window.__simDebug.getFrameCount());
console.log("frameCount t0:", f1, "t1.5s:", f2, "loop firing:", f2 > f1);

// Check running gate state
const gate = await page.evaluate(() => ({
  menuVisible: window.__simDebug.menuVisible(),
  paused: window.__simDebug.isPaused(),
}));
console.log("gate state:", JSON.stringify(gate));

// Confirm the physics loop advances (airspeed changes over time)
const a1 = await page.evaluate(() => window.__simDebug.model.airspeed());
await new Promise(r => setTimeout(r, 1500));
const a2 = await page.evaluate(() => window.__simDebug.model.airspeed());
console.log("airspeed t0:", a1, "t1.5s:", a2, "loop advancing:", a1 !== a2);

// Start engine via debug hook (master -> ignition -> starter)
const startResult = await page.evaluate(() => {
  const e = window.__simDebug.engine;
  const m = e.setMaster(true);
  const i = e.setIgnition(true);
  const s = e.startEngine();
  return { master: m, ignition: i, starter: s };
});
console.log("startEngine result:", JSON.stringify(startResult));

// Poll engine state/rpm over time
for (let i = 0; i < 8; i++) {
  await new Promise(r => setTimeout(r, 1000));
  const snap = await page.evaluate(() => window.__simDebug.engine.snapshot());
  console.log(`t=${i + 1}s`, JSON.stringify(snap));
}

await browser.close();