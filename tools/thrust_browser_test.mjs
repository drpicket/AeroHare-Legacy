// ---------------------------------------------------------------------------
// Power-based thrust model verification harness (browser).
//
// Launches Chrome, loads the AeroHare simulator, starts the engine via the
// keyboard startup sequence (KeyM master, KeyI ignition, KeyO starter), then
// drives throttle through meaningful operating points and records RPM, shaft
// power (W), propeller thrust (N), airspeed, altitude, and vertical speed.
//
// Usage: node tools/thrust_browser_test.mjs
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
const HP_TO_W = 745.7;
const RATED_POWER_HP = 160;
const PROP_EFFICIENCY = 0.70;
const THRUST_MAX = 3600; // CONFIG.thrustMax provisional tuning value
// physics.js: STATIC_THRUST_V = eta * ratedPowerW / thrustMax
const STATIC_THRUST_V = (PROP_EFFICIENCY * RATED_POWER_HP * HP_TO_W) / THRUST_MAX;

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); pass++; }
  catch (e) { console.log(`FAIL: ${name}\n  ${e.message}`); fail++; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// waitFor evaluates a predicate in the page; extra args are passed through so
// Node-side variables can be referenced inside the predicate.
async function waitFor(page, fn, timeoutMs = 60000, intervalMs = 100, args = []) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const ok = await page.evaluate(fn, ...args);
    if (ok) return true;
    await sleep(intervalMs);
  }
  return false;
}

// Snapshot engine + flight state from the debug hook. Always reads the live
// engine via model.engine (reset() replaces the EngineModel object, so any
// cached reference would be stale).
async function readState(page) {
  return page.evaluate(() => {
    const m = window.__simDebug.model;
    const e = m.engine; // live reference
    return {
      engineState: e.state,
      rpm: e.rpm,
      shaftPowerW: e.shaftPowerWatts(),
      throttle: m.throttle,
      airspeed: m.airspeed(),
      altitude: m.pos.y,
      verticalSpeed: m.verticalSpeed(),
      grounded: m.grounded,
      crashed: m.crashed,
      stalled: m.stalled,
      thrustN: m._engineThrust(),
    };
  });
}

async function screenshot(page, name) {
  const path = `${OUT_DIR}/${name}.png`;
  await page.screenshot({ path });
  return path;
}

async function press(page, key) { await page.keyboard.down(key); }
async function release(page, key) { await page.keyboard.up(key); }

// Hold ShiftLeft until throttle reaches target (throttleRate ramps it).
async function raiseThrottle(page, target) {
  await press(page, "ShiftLeft");
  const ok = await waitFor(page, (t) => window.__simDebug.model.throttle >= t, 30000, 100, [target]);
  await release(page, "ShiftLeft");
  return ok;
}

// Hold ControlLeft until throttle drops to target.
async function lowerThrottle(page, target) {
  await press(page, "ControlLeft");
  const ok = await waitFor(page, (t) => window.__simDebug.model.throttle <= t, 30000, 100, [target]);
  await release(page, "ControlLeft");
  return ok;
}

// Hold KeyS (nose up) until airborne; releases pitch and reports outcome.
async function liftOff(page) {
  await press(page, "KeyS");
  const ok = await waitFor(
    page,
    () => !window.__simDebug.model.grounded && window.__simDebug.model.airspeed() > 25,
    15000,
    100
  );
  await release(page, "KeyS");
  return ok;
}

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

    await waitFor(page, () => !!window.__simDebug, 15000);
    console.log("Simulator loaded; __simDebug available.");

    // Dismiss menu so physics loop runs.
    await page.click("#btn-start");
    await sleep(300);

    // Reset to runway, engine off, throttle idle.
    await press(page, "KeyR"); await release(page, "KeyR");
    await sleep(500);

    // --- Operating point 1: engine OFF -------------------------------------
    const off = await readState(page);
    check("engine off: state OFF, zero shaft power and thrust", () => {
      if (off.engineState !== "OFF") throw new Error(`state ${off.engineState}`);
      if (off.shaftPowerW !== 0) throw new Error(`shaft power ${off.shaftPowerW}`);
      if (off.thrustN !== 0) throw new Error(`thrust ${off.thrustN}`);
    });

    // --- Startup sequence: master battery, ignition, starter ---------------
    await press(page, "KeyM"); await release(page, "KeyM"); // master
    await sleep(200);
    await press(page, "KeyI"); await release(page, "KeyI"); // ignition
    await sleep(200);
    await press(page, "KeyO"); await release(page, "KeyO"); // starter
    const started = await waitFor(
      page,
      () => {
        const e = window.__simDebug.model.engine; // live reference
        return e.state === "RUNNING" && e.rpm > 500;
      },
      30000
    );
    check("engine start: RUNNING with RPM above crank threshold", () => {
      if (!started) throw new Error("engine did not reach RUNNING state");
    });

    // --- Operating point 2: idle -------------------------------------------
    await sleep(2000); // let RPM settle to idle
    const idle = await readState(page);
    check("idle: shaft power near zero, thrust near zero", () => {
      if (idle.shaftPowerW > 50) throw new Error(`idle shaft power ${idle.shaftPowerW} W`);
      if (idle.thrustN > 10) throw new Error(`idle thrust ${idle.thrustN} N`);
    });
    await screenshot(page, "thrust_idle");

    // --- Operating point 3: full throttle ground roll ----------------------
    await raiseThrottle(page, 1.0);
    const rollOk = await waitFor(
      page,
      () => window.__simDebug.model.airspeed() > 25 && window.__simDebug.model.grounded,
      60000
    );
    check("full throttle: ground roll accelerates past 25 m/s", () => {
      if (!rollOk) throw new Error("failed to reach takeoff speed on ground roll");
    });
    const full = await readState(page);
    const ratedW = RATED_POWER_HP * HP_TO_W;
    check("full throttle: shaft power approaches rated power", () => {
      if (full.shaftPowerW < 0.9 * ratedW) {
        throw new Error(`shaft power ${full.shaftPowerW} W vs rated ${ratedW} W`);
      }
    });
    check("full throttle: RPM within rated range", () => {
      if (full.rpm < 2000 || full.rpm > 2900) throw new Error(`RPM ${full.rpm}`);
    });
    // Thrust formula sanity: T = eta * P / sqrt(V^2 + V_static^2), capped.
    check("full throttle: thrust matches power model and stays under static cap", () => {
      const vEff = Math.sqrt(full.airspeed ** 2 + STATIC_THRUST_V ** 2);
      const expectedT = PROP_EFFICIENCY * full.shaftPowerW / vEff;
      if (Math.abs(full.thrustN - expectedT) > 1) {
        throw new Error(`thrust ${full.thrustN} N vs expected ${expectedT} N`);
      }
      if (full.thrustN > THRUST_MAX + 1) throw new Error(`thrust exceeds static cap: ${full.thrustN}`);
    });
    await screenshot(page, "thrust_full_throttle_roll");

    // --- Operating point 4: lift-off ---------------------------------------
    const airborne = await liftOff(page);
    check("lift-off: aircraft becomes airborne", () => {
      if (!airborne) throw new Error("aircraft did not become airborne");
    });
    const fly = await readState(page);
    check("lift-off: vertical speed positive, no stall", () => {
      if (fly.verticalSpeed <= 0) throw new Error(`vertical speed ${fly.verticalSpeed}`);
      if (fly.stalled) throw new Error("aircraft stalled during climb-out");
    });
    await screenshot(page, "thrust_lift_off");

    // --- Operating point 5: cruise throttle --------------------------------
    const cruiseOk = await lowerThrottle(page, 0.70);
    check("cruise throttle: throttle reduced below full", () => {
      if (!cruiseOk) throw new Error("failed to reach cruise throttle");
    });
    // Let speed settle toward equilibrium.
    await sleep(5000);
    const cruise = await readState(page);
    const ratedW2 = RATED_POWER_HP * HP_TO_W;
    check("cruise: shaft power scales linearly with throttle", () => {
      const expected = cruise.throttle * ratedW2;
      if (Math.abs(cruise.shaftPowerW - expected) > 100) {
        throw new Error(`shaft ${cruise.shaftPowerW} W vs expected ${expected} W`);
      }
    });
    check("cruise: thrust positive and bounded by static cap", () => {
      if (cruise.thrustN <= 0) throw new Error(`non-positive thrust ${cruise.thrustN}`);
      if (cruise.thrustN > THRUST_MAX + 1) throw new Error(`thrust exceeds cap: ${cruise.thrustN}`);
    });
    await screenshot(page, "thrust_cruise");

    // --- Operating point 6: throttle cut (engine still running) ------------
    // Shaft power is throttle-as-power: P = throttle * ratedPower. Cutting the
    // throttle reduces shaft power proportionally, not to zero (idle is zero).
    await lowerThrottle(page, 0.1);
    const cut = await readState(page);
    check("throttle cut: shaft power scales linearly with reduced throttle", () => {
      const expected = cut.throttle * ratedW;
      if (Math.abs(cut.shaftPowerW - expected) > 100) {
        throw new Error(`shaft ${cut.shaftPowerW} W vs expected ${expected} W`);
      }
    });
    check("throttle cut: thrust reduced versus cruise but still positive", () => {
      if (cut.thrustN <= 0) throw new Error(`non-positive thrust ${cut.thrustN}`);
      if (cut.thrustN >= cruise.thrustN) {
        throw new Error(`thrust did not reduce: ${cut.thrustN} N vs cruise ${cruise.thrustN} N`);
      }
    });
    await screenshot(page, "thrust_throttle_cut");

    console.log("\nState summary:");
    console.log(`  idle:   RPM=${idle.rpm.toFixed(0)}  shaft=${idle.shaftPowerW.toFixed(1)} W  thrust=${idle.thrustN.toFixed(1)} N`);
    console.log(`  full:   RPM=${full.rpm.toFixed(0)}  shaft=${full.shaftPowerW.toFixed(1)} W  IAS=${(full.airspeed * MS_TO_KT).toFixed(1)} kt  thrust=${full.thrustN.toFixed(1)} N`);
    console.log(`  cruise: RPM=${cruise.rpm.toFixed(0)}  shaft=${cruise.shaftPowerW.toFixed(1)} W  IAS=${(cruise.airspeed * MS_TO_KT).toFixed(1)} kt  alt=${cruise.altitude.toFixed(0)} m  thrust=${cruise.thrustN.toFixed(1)} N`);
    console.log(`  cut:    RPM=${cut.rpm.toFixed(0)}  shaft=${cut.shaftPowerW.toFixed(1)} W  thrust=${cut.thrustN.toFixed(1)} N`);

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