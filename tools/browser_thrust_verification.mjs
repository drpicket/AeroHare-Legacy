// ---------------------------------------------------------------------------
// Browser visual verification of the power-based engine-to-thrust model.
//
// Launches Chrome, loads AeroHare on :8000, starts the engine, advances
// throttle to full, and captures screenshots at takeoff-roll and climb
// moments, printing RPM / shaft power / thrust / speed at each point.
//
// Usage: node tools/browser_thrust_verification.mjs
// Requires: puppeteer-core, Chrome, HTTP server on :8000.
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";
const OUT_DIR = "tools/screenshots";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(page, predicate, timeoutMs = 60000, intervalMs = 100) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await page.evaluate(predicate)) return true;
    await sleep(intervalMs);
  }
  return false;
}

const browser = await puppeteer.launch({
  executablePath: CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
await page.goto(URL, { waitUntil: "networkidle2" });

await waitFor(page, () => !!window.__simDebug && !!window.__simDebug.engine);

// Dismiss menu so the physics loop runs.
await page.evaluate(() => document.getElementById("btn-start").click());
await waitFor(page, () => !window.__simDebug.menuVisible(), 10000);

const snapshot = () => page.evaluate(() => {
  const e = window.__simDebug.engine;
  const m = window.__simDebug.model;
  return {
    state: e.state,
    rpm: e.rpm.toFixed(0),
    powerW: e.shaftPowerWatts().toFixed(0),
    thrustN: m._engineThrust().toFixed(0),
    speedMs: m.airspeed().toFixed(1),
    altM: m.pos.y.toFixed(1),
    grounded: m.grounded,
  };
});

// --- Idle: engine running, throttle 0 -> zero thrust ---
await page.evaluate(() => {
  const e = window.__simDebug.engine;
  e.setMaster(true);
  e.setIgnition(true);
  e.startEngine();
});
await waitFor(page, () => window.__simDebug.engine.isRunning(), 30000);
await page.evaluate(() => { window.__simDebug.model.throttle = 0; });
await sleep(2000);
console.log("idle:", await snapshot());
await page.screenshot({ path: `${OUT_DIR}/thrust_idle.png` });

// --- Full throttle: takeoff roll ---
await page.evaluate(() => { window.__simDebug.model.throttle = 1; });
const rolling = waitFor(page, () => window.__simDebug.model.airspeed() > 5, 60000);
await rolling;
console.log("takeoff roll:", await snapshot());
await page.screenshot({ path: `${OUT_DIR}/thrust_takeoff_roll.png` });

// --- Airborne climb (hold ArrowUp for nose-up pitch input) ---
const airborne = waitFor(page, () => !window.__simDebug.model.grounded, 120000);
await airborne;
console.log("airborne:", await snapshot());
await page.keyboard.down("ArrowUp");
const climbed = waitFor(page, () => window.__simDebug.model.pos.y > 30, 60000);
await climbed;
await page.keyboard.up("ArrowUp");
console.log("climb:", await snapshot());
await page.screenshot({ path: `${OUT_DIR}/thrust_climb.png` });

await browser.close();
console.log("Screenshots saved to", OUT_DIR);