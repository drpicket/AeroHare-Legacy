// ---------------------------------------------------------------------------
// Stage 1 verification: engine state model (src/engine.js).
//
// Validates the engine/fuel/electrical model INDEPENDENTLY (no browser, no
// physics integration). Asserts:
//   1. Initial state: OFF, rpm 0, full usable fuel (40 gal), charged battery.
//   2. Startup sequence dependencies (master -> ignition -> starter).
//   3. Cranking transitions CRANKING -> RUNNING at idle RPM.
//   4. RPM is NOT directly proportional to throttle (fixed-pitch torque balance);
//      airspeed unloads the prop so RPM rises with speed (POH-calibrated).
//   5. Fuel consumption responds to engine power demand (BSFC x BHP).
//   6. Fuel starvation shuts the engine down.
//   7. Electrical: battery drains under load, alternator charges when running.
//   8. Shutdown spools RPM down and stops fuel flow.
//
// Usage: node tools/engine_test.mjs
// ---------------------------------------------------------------------------
import { EngineModel, ENGINE_CONFIG } from "../../src/engine.js";

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); pass++; }
  catch (e) { console.log(`FAIL: ${name}\n  ${e.message}`); fail++; }
}

const DT = 1 / 60;

function runSteps(engine, seconds, throttle = 0, airspeed = 0) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) engine.step(DT, throttle, airspeed);
}

// Helper: bring engine to RUNNING state via the startup sequence.
function startRunning(engine) {
  engine.setMaster(true);
  engine.setIgnition(true);
  const started = engine.startEngine();
  if (!started) throw new Error("startEngine failed");
  runSteps(engine, ENGINE_CONFIG.crankDuration + 0.5); // crank to idle
  return engine.state === "RUNNING";
}

// --- 1. Initial state ------------------------------------------------------
const eng = new EngineModel();
check("initial state is OFF with rpm 0", () => {
  if (eng.state !== "OFF") throw new Error(`state=${eng.state}, expected OFF`);
  if (eng.rpm !== 0) throw new Error(`rpm=${eng.rpm}, expected 0`);
});
check("initial usable fuel is 40 gal (verified usable capacity)", () => {
  if (Math.abs(eng.fuelUsableGal - ENGINE_CONFIG.fuelUsableCapacityGal) > 1e-9) {
    throw new Error(`fuel=${eng.fuelUsableGal}, expected ${ENGINE_CONFIG.fuelUsableCapacityGal}`);
  }
});
check("initial battery fully charged", () => {
  if (Math.abs(eng.batteryCharge - 1.0) > 1e-9) throw new Error(`battery=${eng.batteryCharge}`);
});

// --- 2. Startup sequence dependencies --------------------------------------
const dep = new EngineModel();
check("startEngine without master fails", () => {
  if (dep.startEngine() !== false) throw new Error("startEngine should fail without master");
});
check("setIgnition without master fails", () => {
  if (dep.setIgnition(true) !== false) throw new Error("ignition should require master");
});
check("startEngine with insufficient battery fails", () => {
  const e = new EngineModel();
  e.setMaster(true);
  e.setIgnition(true);
  e.batteryCharge = ENGINE_CONFIG.starterMinCharge - 0.05;
  if (e.startEngine() !== false) throw new Error("start should fail with low battery");
});
check("full startup sequence reaches CRANKING then RUNNING", () => {
  const e = new EngineModel();
  e.setMaster(true);
  e.setIgnition(true);
  if (!e.startEngine()) throw new Error("startEngine failed");
  if (e.state !== "CRANKING") throw new Error(`state=${e.state}, expected CRANKING`);
  if (!e.starterEngaged) throw new Error("starter not engaged during cranking");
  runSteps(e, ENGINE_CONFIG.crankDuration + 0.5);
  if (e.state !== "RUNNING") throw new Error(`state=${e.state}, expected RUNNING`);
  if (e.starterEngaged) throw new Error("starter still engaged after startup");
});

// --- 3. Cranking reaches idle RPM ------------------------------------------
const crank = new EngineModel();
crank.setMaster(true);
crank.setIgnition(true);
crank.startEngine();
runSteps(crank, ENGINE_CONFIG.crankDuration + 0.5);
check("cranking converges to idle RPM", () => {
  if (Math.abs(crank.rpm - ENGINE_CONFIG.idleRPM) > 1) {
    throw new Error(`rpm=${crank.rpm}, expected ~${ENGINE_CONFIG.idleRPM}`);
  }
});

// --- 4. RPM NOT directly proportional to throttle --------------------------
// Fixed-pitch torque balance: equilibrium RPM = sqrt(torque/propLoad).
// Engine torque grows with throttle; the fixed-pitch prop LOAD DECREASES with
// airspeed (POH-calibrated), so RPM rises with speed. Response is non-linear
// (sqrt), not a linear interpolation of throttle.
const idle = ENGINE_CONFIG.idleRPM;
const rated = ENGINE_CONFIG.ratedRPM;
const prop = ENGINE_CONFIG.propDragCoeff;
const staticFactor = ENGINE_CONFIG.staticPropLoadFactor;
const beta = ENGINE_CONFIG.airspeedLoadBeta;
const cruiseRef = ENGINE_CONFIG.cruiseRefSpeedMs;

const idleTorque = prop * idle * idle;
const ratedTorque = prop * rated * rated;
const torqueRange = ratedTorque - idleTorque;

// Expected equilibrium RPM under the corrected fixed-pitch model.
function expectedRpm(throttle, airspeed) {
  const tauEngine = idleTorque + throttle * torqueRange;
  const phi = Math.max(0.05, 1 - beta * (airspeed / cruiseRef));
  const propLoad = staticFactor * prop * phi;
  return Math.min(rated, Math.max(idle, Math.sqrt(tauEngine / propLoad)));
}

const rpmTest = new EngineModel();
startRunning(rpmTest);

runSteps(rpmTest, 8, 0, 0); // idle throttle
check("throttle 0 settles at idle RPM", () => {
  if (Math.abs(rpmTest.rpm - idle) > 5) {
    throw new Error(`rpm=${rpmTest.rpm}, expected ~${idle}`);
  }
});

// Static full throttle saturates at the POH-calibrated static RPM (~2360),
// NOT ratedRPM (2700). The static prop-load factor keeps full-throttle RPM
// within the POH static range (2300-2420). Regression for correction #1.
runSteps(rpmTest, 12, 1, 0); // full throttle, static (V=0)
const staticFullRpm = expectedRpm(1, 0);
check("throttle 1 settles at POH static full-throttle RPM (~2360), not ratedRPM", () => {
  if (Math.abs(rpmTest.rpm - staticFullRpm) > 5) {
    throw new Error(`rpm=${rpmTest.rpm}, expected ~${staticFullRpm.toFixed(1)}`);
  }
  if (staticFullRpm < 2300 || staticFullRpm > 2420) {
    throw new Error(`static full-throttle RPM ${staticFullRpm.toFixed(1)} outside POH range 2300-2420`);
  }
});

// Non-linearity check: at throttle=0.5 the equilibrium is sqrt-based, not linear.
const expectedEq = expectedRpm(0.5, 0);
const linearMidpoint = idle + 0.5 * (rated - idle);

const rpmHalf = new EngineModel();
startRunning(rpmHalf);
runSteps(rpmHalf, 12, 0.5, 0);
check("throttle 0.5 converges to sqrt torque-balance equilibrium (not linear midpoint)", () => {
  if (Math.abs(rpmHalf.rpm - expectedEq) > 5) {
    throw new Error(`rpm=${rpmHalf.rpm}, expected ~${expectedEq.toFixed(1)}`);
  }
  if (Math.abs(expectedEq - linearMidpoint) < 1) {
    throw new Error("equilibrium should differ from linear midpoint (non-linear response)");
  }
});

// Airspeed UNLOADS the fixed-pitch prop -> RPM RISES with speed (POH: cruise
// ~2500 RPM vs static ~2360). Regression for correction #2 (coupling sign).
const rpmAir = new EngineModel();
startRunning(rpmAir);
runSteps(rpmAir, 12, 1, 40); // full throttle, 40 m/s airspeed
const airRpm = expectedRpm(1, 40);
check("high airspeed raises equilibrium RPM (fixed-pitch prop unloading)", () => {
  if (Math.abs(rpmAir.rpm - airRpm) > 5) {
    throw new Error(`rpm=${rpmAir.rpm}, expected ~${airRpm.toFixed(1)}`);
  }
  if (rpmAir.rpm <= staticFullRpm) {
    throw new Error("RPM should exceed static full-throttle RPM under prop unloading");
  }
});

// POH cruise anchor: throttle 0.66, V=57.78 m/s -> ~2500 RPM. Regression for
// correction #2 (two-anchor calibration hits both POH points).
const rpmCruise = new EngineModel();
startRunning(rpmCruise);
runSteps(rpmCruise, 12, 0.66, 57.78);
check("cruise anchor (throttle 0.66, 57.78 m/s) reaches ~2500 RPM", () => {
  if (Math.abs(rpmCruise.rpm - 2500) > 30) {
    throw new Error(`rpm=${rpmCruise.rpm}, expected ~2500 (POH cruise)`);
  }
});

// --- 5. Fuel consumption responds to engine power demand (BSFC x BHP) ------
check("fuel flow at idle (throttle 0) equals idle baseline", () => {
  const e = new EngineModel();
  startRunning(e);
  const flow = e._fuelFlowGalPerHour(0);
  if (Math.abs(flow - ENGINE_CONFIG.idleFuelFlowGalPerHour) > 1e-9) {
    throw new Error(`flow=${flow}, expected ${ENGINE_CONFIG.idleFuelFlowGalPerHour}`);
  }
});
check("fuel flow at cruise power matches POH anchor (66% -> ~7.4 GPH)", () => {
  const e = new EngineModel();
  startRunning(e);
  const cruiseThrottle = 0.66;
  const expectedFlow = ENGINE_CONFIG.bsfcGalPerBhp * cruiseThrottle * ENGINE_CONFIG.ratedPowerHp;
  const flow = e._fuelFlowGalPerHour(cruiseThrottle);
  if (Math.abs(flow - expectedFlow) > 1e-6) {
    throw new Error(`flow=${flow}, expected ${expectedFlow.toFixed(3)}`);
  }
  if (Math.abs(flow - 7.4) > 0.1) {
    throw new Error(`flow=${flow} not within POH cruise anchor ~7.4 GPH`);
  }
});
check("fuel decreases while running", () => {
  const e = new EngineModel();
  startRunning(e);
  const before = e.fuelUsableGal;
  runSteps(e, 5, 1, 0);
  if (!(e.fuelUsableGal < before)) throw new Error(`fuel ${before} -> ${e.fuelUsableGal} did not decrease`);
});

// --- 6. Fuel starvation shuts engine down ----------------------------------
check("fuel starvation stops the engine (OFF)", () => {
  const e = new EngineModel();
  startRunning(e);
  e.fuelUsableGal = 0.02; // small reserve; idle flow ~5 gal/hr -> ~14 s to empty
  runSteps(e, 30, 0, 0);
  if (e.state !== "OFF") throw new Error(`state=${e.state}, expected OFF after fuel starvation`);
  if (e.fuelUsableGal !== 0) throw new Error(`fuel=${e.fuelUsableGal}, expected 0`);
});

// --- 7. Electrical model --------------------------------------------------
check("battery drains under avionics load (master on, engine off)", () => {
  const e = new EngineModel();
  e.setMaster(true);
  const before = e.batteryCharge;
  runSteps(e, 2, 0, 0); // OFF state, avionics drain only
  if (!(e.batteryCharge < before)) throw new Error(`battery ${before} -> ${e.batteryCharge} did not drain`);
});
check("starter drains battery during cranking", () => {
  const e = new EngineModel();
  e.setMaster(true);
  e.setIgnition(true);
  e.batteryCharge = 0.9;
  e.startEngine();
  const before = e.batteryCharge;
  runSteps(e, ENGINE_CONFIG.crankDuration + 0.5);
  if (!(e.batteryCharge < before)) throw new Error(`battery ${before} -> ${e.batteryCharge} did not drain during cranking`);
});
check("alternator charges battery when running above threshold", () => {
  const e = new EngineModel();
  e.setMaster(true);
  e.setIgnition(true);
  e.batteryCharge = 0.9; // high enough that cranking drain does not deplete it
  e.startEngine();
  runSteps(e, ENGINE_CONFIG.crankDuration); // crank to idle (RUNNING at idleRPM >= alternatorMinRPM)
  const before = e.batteryCharge;
  runSteps(e, 2, 0, 0); // master on: alternator charge > avionics drain -> net charge
  if (!(e.batteryCharge > before)) throw new Error(`battery ${before} -> ${e.batteryCharge} did not charge`);
});
check("bus voltage reflects battery charge", () => {
  const e = new EngineModel();
  e.setMaster(true);
  e.batteryCharge = 0.5;
  runSteps(e, 1, 0, 0);
  // busVoltage = batteryCharge * nominalVoltage (approximate)
  if (Math.abs(e.busVoltage - e.batteryCharge * ENGINE_CONFIG.nominalVoltage) > 0.01) {
    throw new Error(`busVoltage=${e.busVoltage} inconsistent with charge`);
  }
});

// --- 8. Shutdown spools down and stops fuel flow ---------------------------
check("shutdown transitions to OFF and spools RPM down", () => {
  const e = new EngineModel();
  startRunning(e);
  runSteps(e, 10, 1, 0); // reach high RPM
  e.shutdownEngine();
  if (e.state !== "OFF") throw new Error(`state=${e.state}, expected OFF`);
  if (e.starterEngaged) throw new Error("starter still engaged after shutdown");
  runSteps(e, 20, 0, 0); // exponential spool-down (tau = 1.5 s) needs ~20 s to reach <1 RPM
  if (e.rpm > 1) throw new Error(`rpm=${e.rpm} did not spool down`);
});
check("fuel flow is zero when engine is OFF", () => {
  const e = new EngineModel();
  const flow = e._fuelFlowGalPerHour(1);
  if (flow !== 0) throw new Error(`flow=${flow}, expected 0 when OFF`);
});

console.log(`\nResults: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;