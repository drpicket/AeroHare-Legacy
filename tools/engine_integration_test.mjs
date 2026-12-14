// ---------------------------------------------------------------------------
// Stage 2 engine integration verification harness.
//
// Launches Chrome, loads the AeroHare simulator, and verifies that the
// authoritative EngineModel (src/engine.js) is wired into physics thrust,
// propeller animation, and engine state — not raw throttle.
//
// Usage: node tools/engine_integration_test.mjs
// Requires: puppeteer-core, Chrome, HTTP server on :8000.
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";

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

const browser = await puppeteer.launch({
  executablePath: CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.goto(URL, { waitUntil: "networkidle2" });

// Wait for debug hook + engine to be available.
await waitFor(page, () => !!window.__simDebug && !!window.__simDebug.engine);

// Dismiss the main menu so the physics loop runs (menu gates `running`).
await page.evaluate(() => document.getElementById("btn-start").click());
await waitFor(page, () => !window.__simDebug.menuVisible(), 10000);

// --- Check 1: initial engine OFF, rpm 0, zero thrust ---
const init = await page.evaluate(() => {
  const e = window.__simDebug.engine;
  const m = window.__simDebug.model;
  return { state: e.state, rpm: e.rpm, thrust: m._engineThrust(), running: e.isRunning() };
});
check("initial engine is OFF with rpm 0 and zero thrust", () => {
  if (init.state !== "OFF") throw new Error(`state=${init.state}`);
  if (init.rpm !== 0) throw new Error(`rpm=${init.rpm}`);
  if (init.thrust !== 0) throw new Error(`thrust=${init.thrust}`);
  if (init.running) throw new Error("engine should not be running");
});

// --- Check 2: startup sequence reaches RUNNING ---
await page.evaluate(() => {
  const e = window.__simDebug.engine;
  e.setMaster(true);
  e.setIgnition(true);
  e.startEngine();
});
const reachedRunning = await waitFor(page, () => window.__simDebug.engine.isRunning(), 30000);
check("engine reaches RUNNING after master/ignition/starter sequence", () => {
  if (!reachedRunning) throw new Error("engine did not reach RUNNING");
});

// --- Check 3: RPM converges to idle (~1800) at throttle 0 ---
await page.evaluate(() => { window.__simDebug.model.throttle = 0; });
const idleOk = await waitFor(page, () => Math.abs(window.__simDebug.engine.rpm - 1800) < 50, 30000);
const idleRpm = await page.evaluate(() => window.__simDebug.engine.rpm);
check("RPM converges to idle (~1800) at throttle 0", () => {
  if (!idleOk) throw new Error(`rpm=${idleRpm}`);
});

// --- Check 4: thrust is zero at idle throttle (shaft power = 0 under the
//     throttle-as-power approximation), and nonzero once throttle is advanced. ---
const idleThrust = await page.evaluate(() => window.__simDebug.model._engineThrust());
check("thrust is zero at idle throttle (zero shaft power)", () => {
  if (idleThrust !== 0) throw new Error(`thrust=${idleThrust}, expected 0 at throttle 0`);
});
await page.evaluate(() => { window.__simDebug.model.throttle = 0.5; });
// Shaft power is recomputed on the next physics step; wait for it to advance.
await waitFor(page, () => window.__simDebug.engine.shaftPowerWatts() > 0, 10000);
const halfThrust = await page.evaluate(() => window.__simDebug.model._engineThrust());
check("thrust is nonzero once throttle is advanced", () => {
  if (halfThrust <= 0) throw new Error(`thrust=${halfThrust}`);
});

// --- Check 5: throttle 1 -> RPM converges to the fixed-pitch torque-balance
//     equilibrium at the current airspeed (NOT raw throttle, and NOT blindly
//     ratedRPM — airspeed loads the prop per the fixed-pitch model). ---
await page.evaluate(() => { window.__simDebug.model.throttle = 1; });
const ratedOk = await waitFor(page, () => {
  const e = window.__simDebug.engine;
  const m = window.__simDebug.model;
  const speed = m.airspeed();
  const tauEngine = e.idleTorque + 1 * e.torqueRange;
  const phi = Math.max(0.05, 1 - e.cfg.airspeedLoadBeta * (speed / e.cfg.cruiseRefSpeedMs));
  const propLoad = e.cfg.staticPropLoadFactor * e.cfg.propDragCoeff * phi;
  const rpmEq = Math.min(e.cfg.ratedRPM, Math.max(e.cfg.idleRPM, Math.sqrt(tauEngine / propLoad)));
  return Math.abs(e.rpm - rpmEq) < 30;
});
const ratedRpm = await page.evaluate(() => window.__simDebug.engine.rpm);
check("RPM converges to fixed-pitch torque-balance equilibrium at throttle 1", () => {
  if (!ratedOk) throw new Error(`rpm=${ratedRpm}`);
});

// --- Check 6: thrust follows the power-based propeller model T = eta*P/vEff,
//     with the smooth static transition (not an RPM fraction). ---
const thrustCheck = await page.evaluate(() => {
  const m = window.__simDebug.model;
  const e = window.__simDebug.engine;
  const P = e.shaftPowerWatts();
  const V = m.airspeed();
  const eta = 0.70; // CONFIG.propEfficiency
  const vStatic = eta * 160 * 745.7 / 3600; // CONFIG-derived static transition
  const vEff = Math.sqrt(V * V + vStatic * vStatic);
  const expected = P > 0 ? eta * P / vEff : 0;
  return { actual: m._engineThrust(), expected, P, V };
});
check("thrust matches power-based propeller model T = eta*P/vEff", () => {
  if (Math.abs(thrustCheck.actual - thrustCheck.expected) > 1) {
    throw new Error(`actual=${thrustCheck.actual} expected=${thrustCheck.expected.toFixed(1)}`);
  }
});

// --- Check 7: propeller spin rate is proportional to engine RPM ---
const spin = await page.evaluate(async () => {
  const parts = window.__simDebug.parts;
  const axis = parts.propSpinAxis || "z";
  const rpm = window.__simDebug.engine.rpm;
  const r0 = parts.propGroup.rotation[axis];
  const t0 = performance.now();
  await new Promise((r) => setTimeout(r, 500));
  const r1 = parts.propGroup.rotation[axis];
  const elapsed = (performance.now() - t0) / 1000;
  return { delta: r1 - r0, rpm, elapsed };
});
check("propeller spin rate scales with engine RPM", () => {
  // expected angular velocity = rpm/60 * 2π * PROP_VISUAL_SCALE (0.15)
  const expectedVel = (spin.rpm / 60) * Math.PI * 2 * 0.15;
  const expectedDelta = expectedVel * spin.elapsed;
  // Generous tolerance for frame-timing jitter.
  if (Math.abs(spin.delta - expectedDelta) > expectedDelta * 0.4 + 0.5) {
    throw new Error(`delta=${spin.delta.toFixed(3)} expected≈${expectedDelta.toFixed(3)}`);
  }
});

console.log(`\nResults: ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);