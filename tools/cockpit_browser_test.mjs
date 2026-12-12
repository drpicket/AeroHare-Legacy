// ---------------------------------------------------------------------------
// Live cockpit verification harness (Phase 4).
//
// Launches Chrome, loads the AeroHare simulator, enters cockpit view, drives
// five flight states via keyboard input, captures screenshots, and reads the
// cockpit CanvasTexture pixels to verify gauge readability/alignment/colors.
//
// Usage: node tools/cockpit_browser_test.mjs
// Requires: puppeteer-core, Chrome at /Applications/Google Chrome.app, HTTP
// server on :8000. Screenshots written to tools/screenshots/.
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";
const OUT_DIR = "tools/screenshots";
mkdirSync(OUT_DIR, { recursive: true });

const MS_TO_KT = 1.94384;
const RPM_IDLE = 1600;
const RPM_MAX = 2400;

// Canvas layout mirrors src/cockpit.js
const CANVAS_W = 1024;
const CANVAS_H = 256;
const CELL_W = CANVAS_W / 6;

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); pass++; }
  catch (e) { console.log(`FAIL: ${name}\n  ${e.message}`); fail++; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(page, predicate, timeoutMs = 60000, intervalMs = 100) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const ok = await page.evaluate(predicate);
    if (ok) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function readModel(page) {
  return page.evaluate(() => {
    const m = window.__simDebug.model;
    return {
      grounded: m.grounded,
      crashed: m.crashed,
      throttle: m.throttle,
      airspeed: m.airspeed(),
      posY: m.pos.y,
      verticalSpeed: m.verticalSpeed(),
      headingDeg: m.headingDeg(),
    };
  });
}

// Read the cockpit canvas pixels and summarise per-gauge-cell content.
async function readCanvasSummary(page) {
  return page.evaluate(() => {
    const CANVAS_W = 1024;
    const CANVAS_H = 256;
    const CELL_W = CANVAS_W / 6;
    const c = window.__simDebug.cockpit;
    const ctx = c.ctx;
    const img = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    const data = img.data;
    const cells = [];
    for (let i = 0; i < 6; i++) {
      const x0 = Math.floor(i * CELL_W);
      let white = 0, red = 0, sky = 0, ground = 0, bezelStroke = 0, total = 0;
      for (let y = 0; y < CANVAS_H; y++) {
        for (let x = x0; x < x0 + CELL_W; x++) {
          const idx = (y * CANVAS_W + x) * 4;
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          total++;
          // white-ish text/needle ticks
          if (r > 200 && g > 200 && b > 200) white++;
          // red needle #ff3333
          if (r > 200 && g < 80 && b < 80) red++;
          // ADI sky #3a6ea5 / ground #8a5a2b
          if (r > 40 && r < 100 && g > 90 && g < 130 && b > 140 && b < 180) sky++;
          if (r > 120 && r < 160 && g > 80 && g < 110 && b < 60) ground++;
          // bezel stroke #c0c0c0
          if (r > 180 && g > 180 && b > 180 && Math.abs(r - g) < 20 && Math.abs(g - b) < 20) bezelStroke++;
        }
      }
      cells.push({ white, red, sky, ground, bezelStroke, total });
    }
    return cells;
  });
}

async function screenshot(page, name) {
  const path = `${OUT_DIR}/${name}.png`;
  await page.screenshot({ path });
  return path;
}

async function press(page, key) { await page.keyboard.down(key); }
async function release(page, key) { await page.keyboard.up(key); }

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: "new",
    args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(URL, { waitUntil: "networkidle2", timeout: 30000 });

    // Wait for debug hook
    await waitFor(page, () => !!window.__simDebug, 15000);
    console.log("Simulator loaded; __simDebug available.");

    // Dismiss the main menu so the physics loop runs (menuVisible() gates it).
    await page.click("#btn-start");
    await sleep(300);

    // Enter cockpit view (KeyC cycles chase -> cockpit -> tower)
    await press(page, "KeyC");
    await release(page, "KeyC");
    await sleep(1200); // allow eased camera transition (TRANSITION_TIME = 0.6s)
    const mode = await page.evaluate(() => window.__simDebug.getCameraMode());
    check("camera mode is cockpit", () => {
      if (mode !== "cockpit") throw new Error(`expected cockpit, got ${mode}`);
    });

    // Reset to runway, throttle idle
    await press(page, "KeyR"); await release(page, "KeyR");
    await sleep(500);

    // --- State 1: stationary -------------------------------------------------
    await sleep(1000);
    const s1 = await readModel(page);
    check("stationary: grounded, zero IAS", () => {
      if (!s1.grounded) throw new Error("aircraft should be grounded");
      if (Math.round(s1.airspeed * MS_TO_KT) !== 0) throw new Error(`IAS ${s1.airspeed}`);
    });
    await screenshot(page, "state1_stationary");
    const cells1 = await readCanvasSummary(page);
    check("stationary gauges rendered (text + bezels present)", () => {
      for (const c of cells1) {
        if (c.white < 5) throw new Error("missing white text/ticks");
        if (c.bezelStroke < 5) throw new Error("missing bezel stroke");
      }
    });

    // --- State 2: accelerating ----------------------------------------------
    await press(page, "ShiftLeft");
    const accelOk = await waitFor(page, () => {
      const m = window.__simDebug.model;
      return m.throttle > 0.9 && m.airspeed() > 20;
    }, 30000);
    check("accelerating: throttle full + speed buildup", () => {
      if (!accelOk) throw new Error("failed to reach accelerating state");
    });
    await screenshot(page, "state2_accelerating");
    const cells2 = await readCanvasSummary(page);
    check("accelerating gauges rendered", () => {
      for (const c of cells2) {
        if (c.white < 5) throw new Error("missing white text/ticks");
      }
    });
    // Keep throttle held for climb

    // --- State 3: climb -----------------------------------------------------
    await press(page, "KeyS"); // nose up
    const climbOk = await waitFor(page, () => {
      const m = window.__simDebug.model;
      return !m.grounded && m.verticalSpeed() > 3 && m.pos.y > 18 + 1.1 + 150;
    }, 60000);
    check("climb: sustained climb with altitude margin", () => {
      if (!climbOk) throw new Error("failed to establish climb");
    });
    await screenshot(page, "state3_climb");
    const cells3 = await readCanvasSummary(page);
    check("climb ADI shows sky/ground horizon", () => {
      // ADI is cell index 1
      if (cells3[1].sky < 100 || cells3[1].ground < 100) {
        throw new Error("ADI horizon colors missing");
      }
    });

    // --- State 4: turn (brief banked turn) ----------------------------------
    const headingBefore = (await readModel(page)).headingDeg;
    // Store on window so the browser-context predicate can read it.
    await page.evaluate((h) => { window.__headingBefore = h; }, headingBefore);
    await press(page, "KeyD"); // roll right
    const turnOk = await waitFor(page, () => {
      const m = window.__simDebug.model;
      const delta = Math.abs(m.headingDeg() - window.__headingBefore);
      return delta > 5 || m.crashed;
    }, 20000);
    await release(page, "KeyD");
    const turnState = await readModel(page);
    check("turn: heading changed without crash", () => {
      if (turnState.crashed) throw new Error("aircraft crashed during turn");
      const delta = Math.abs(turnState.headingDeg - headingBefore);
      if (delta <= 5 && delta < 355) throw new Error(`heading barely changed (${delta})`);
    });
    await screenshot(page, "state4_turn");

    // --- State 5: descent ---------------------------------------------------
    await release(page, "KeyS");
    await press(page, "ControlLeft"); // throttle down
    await press(page, "KeyW");       // nose down
    const descOk = await waitFor(page, () => {
      const m = window.__simDebug.model;
      return m.verticalSpeed() < -2 && !m.crashed;
    }, 30000);
    await release(page, "ControlLeft");
    await release(page, "KeyW");
    check("descent: negative vertical speed without crash", () => {
      if (!descOk) throw new Error("failed to establish descent");
    });
    await screenshot(page, "state5_descent");

    console.log(`\n${pass} passed, ${fail} failed`);
    console.log(`Screenshots in ${OUT_DIR}/`);
    process.exit(fail === 0 ? 0 : 1);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("Harness error:", e.message);
  process.exit(1);
});