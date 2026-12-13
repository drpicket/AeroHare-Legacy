// ---------------------------------------------------------------------------
// Level-flight baseline harness (read-only w.r.t. production source files).
//
// Establishes a repeatable baseline of the flight model's level-flight
// behaviour and documents the pitch-direction convention used by
// src/physics.js, so later climb-rate calibration has a fixed reference.
//
// It drives the live runtime through window.__simDebug (dev-only hook) and
// performs deterministic manual physics steps (dt = 1/120 s, zero control
// input). No production files are modified.
//
// Usage: node tools/level_flight_baseline.mjs
// Requires: puppeteer-core, Chrome, HTTP server on :8000.
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";

const DT = 1 / 120;            // fixed physics step (matches src/main.js PHYSICS_DT)
const CRUISE_SPEED_MS = 57.78; // 112 KTAS cruise reference (POH Section 5)
const CRUISE_THROTTLE = 0.66;  // POH cruise = 66% power
const ALTITUDE_M = 200;        // airborne altitude for the baseline scenarios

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

const browser = await puppeteer.launch({
  executablePath: CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.goto(URL, { waitUntil: "networkidle2" });

await waitFor(page, () => !!window.__simDebug && !!window.__simDebug.engine);
await page.evaluate(() => document.getElementById("btn-start").click());
await waitFor(page, () => !window.__simDebug.menuVisible(), 10000);

// Start the engine through the public API and let it reach RUNNING.
await page.evaluate(() => {
  const e = window.__simDebug.engine;
  e.setMaster(true);
  e.setIgnition(true);
  e.startEngine();
});
const running = await waitFor(page, () => window.__simDebug.engine.isRunning(), 30000);
if (!running) {
  console.error("Engine did not reach RUNNING; aborting baseline.");
  await browser.close();
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Pitch-direction convention (derived from src/physics.js):
//   pitchAttitudeRad() = asin(forward() · worldUp)
//   forward() is the nose direction; worldUp = (0,1,0).
//   => positive pitch attitude means the NOSE IS POINTED UP.
//   theta  = pitch attitude (nose-up angle from horizontal)
//   gamma  = flight-path angle (vertical component of velocity / speed)
//   alpha  = theta - gamma  (angle of attack; positive = nose above path)
//   Lift acts along aircraft-up projected perpendicular to velocity, so in
//   level flight lift pushes upward. Positive verticalSpeed = climbing.
// ---------------------------------------------------------------------------

console.log("=== Pitch-direction convention ===");
console.log("positive pitchAttitudeRad = nose UP (asin(nose·worldUp))");
console.log("alpha = theta - gamma; positive alpha = nose above flight path");
console.log("positive verticalSpeed (vel.y) = climbing\n");

// Helper: run a deterministic scenario and record vertical speed / pitch.
async function runScenario(label, steps, sampleEvery) {
  const result = await page.evaluate(
    (dt, nSteps, sampleEvery, cruiseSpeed, cruiseThrottle, altitude) => {
      const m = window.__simDebug.model;
      const e = window.__simDebug.engine;

      // Configure engine demand for this scenario.
      e.setMaster(true);
      e.setIgnition(true);
      if (!e.isRunning()) e.startEngine();
      m.throttle = cruiseThrottle;

      // Airborne level-flight setup: nose toward -Z (north), horizontal velocity.
      m.grounded = false;
      m.crashed = false;
      m.stalled = false;
      m.pos.set(0, altitude, 0);
      m.vel.set(0, 0, -cruiseSpeed);
      m.quat.identity();          // identity => nose level, pointing north (-Z)
      m.angularVel.set(0, 0, 0);

      const samples = [];
      for (let i = 1; i <= nSteps; i++) {
        m.step(dt, { pitch: 0, roll: 0, yaw: 0, brake: false }, 1.0);
        if (i % sampleEvery === 0) {
          samples.push({
            t: (i * dt).toFixed(2),
            verticalSpeed: m.verticalSpeed().toFixed(3),
            pitchAttitudeRad: m.pitchAttitudeRad().toFixed(4),
            airspeed: m.airspeed().toFixed(2),
            rpm: e.rpm.toFixed(1),
          });
        }
      }
      return samples;
    },
    DT, steps, sampleEvery, CRUISE_SPEED_MS, CRUISE_THROTTLE, ALTITUDE_M
  );

  console.log(`=== Scenario: ${label} ===`);
  console.log(`throttle=${CRUISE_THROTTLE}, cruise speed=${CRUISE_SPEED_MS} m/s, altitude=${ALTITUDE_M} m`);
  for (const s of result) {
    console.log(
      `t=${s.t}s  vs=${s.verticalSpeed} m/s  pitch=${s.pitchAttitudeRad} rad  ` +
      `IAS=${s.airspeed} m/s  RPM=${s.rpm}`
    );
  }
  return result;
}

// Scenario 1: level attitude at cruise speed (alpha = 0 initially).
const level = await runScenario("Level attitude, cruise speed", 240, 30);

// Scenario 2: nose-up ~5 deg to generate lift (alpha > 0). Rotation about the
// body/world +X axis by a positive angle raises the nose (positive pitch).
await page.evaluate(() => {
  const m = window.__simDebug.model;
  const angle = 0.0873; // ~5 deg nose up
  const half = angle / 2;
  const sinH = Math.sin(half), cosH = Math.cos(half);
  // THREE.Quaternion.set(x, y, z, w); rotation about +X => nose up.
  m.quat.set(sinH, 0, 0, cosH);
});
const pitched = await runScenario("Nose-up ~5 deg, cruise speed", 240, 30);

console.log("\n=== Baseline summary ===");
const lastLevel = level[level.length - 1];
const lastPitched = pitched[pitched.length - 1];
console.log(`Level attitude final verticalSpeed: ${lastLevel.verticalSpeed} m/s`);
console.log(`Nose-up final verticalSpeed:        ${lastPitched.verticalSpeed} m/s`);
console.log("This baseline is the reference for future climb-rate calibration.");

await browser.close();
process.exit(0);