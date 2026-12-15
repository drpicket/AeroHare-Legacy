// Headless physics sanity test: takeoff, stall, landing, crash, coordinated turn, brakes.
import * as THREE from "three";
import { FlightModel } from "../../src/physics.js";
import { terrainHeight } from "../../src/terrain.js";
import { CONFIG as C } from "../../src/config.js";

const dt = 1 / 120;
let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} — ${name}`);
  if (!cond) failures++;
}

// Helper: run the C172 startup sequence (master battery -> ignition -> starter)
// so the engine reaches RUNNING and produces thrust. The game starts the engine
// via discrete keys (M/I/O); headless tests must do the same explicitly.
function startEngine(model) {
  model.engine.setMaster(true);
  model.engine.setIgnition(true);
  model.engine.startEngine();
}

// --- Grounded start ---
const model = new FlightModel(terrainHeight);
check("starts grounded on runway", model.grounded === true);
check("starts at airport elevation", Math.abs(model.pos.y - C.airportElev - C.gearHeight) < 0.01);

// --- Takeoff: full throttle + pull back ---
startEngine(model);
model.throttle = 1;
const input = { pitch: 1, roll: 0, yaw: 0, brake: false };
let airborneTime = -1;
for (let t = 0; t < 60; t += dt) {
  model.step(dt, input, 1.0);
  if (!model.grounded && airborneTime < 0) airborneTime = t;
  if (airborneTime >= 0 && model.pos.y > C.airportElev + 60) break;
}
check("takes off within 60 s", airborneTime > 0 && airborneTime < 60);
check("climbs above 60 m", model.pos.y > C.airportElev + 60);
check("airspeed builds", model.airspeed() > 20);
check("heading near north", model.headingDeg() < 15);

// --- Stall: high angle of attack at moderate speed ---
const stallModel = new FlightModel(terrainHeight);
stallModel.pos.set(0, C.airportElev + 50, 0);
stallModel.vel.set(0, 0, -20);
stallModel.quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5); // nose up ~28 deg
stallModel.throttle = 0.3;
stallModel.step(dt, { pitch: 0, roll: 0, yaw: 0, brake: false }, 1.0);
check("stalls at high angle of attack", stallModel.stalled);

// --- Landing: takeoff then gentle descent ---
const landModel = new FlightModel(terrainHeight);
startEngine(landModel);
landModel.throttle = 1;
const pull = { pitch: 1, roll: 0, yaw: 0, brake: false };
for (let t = 0; t < 30; t += dt) {
  landModel.step(dt, pull, 1.0);
  if (!landModel.grounded && landModel.pos.y > C.airportElev + 40) break;
}
// Glide down: cut throttle and hold moderate nose-up to retain lift.
// Under the corrected dynamic-pressure aero model, pitch 0.15 lets the
// weathering torque drop the nose to ~-7 deg so alpha collapses and the
// aircraft sinks faster than the crash threshold; pitch 0.6 keeps alpha
// high enough for lift near weight (verified: touchdown |vs| < 6 m/s).
landModel.throttle = 0;
const glide = { pitch: 0.6, roll: 0, yaw: 0, brake: false };
let landed = false;
let landingVs = 0;
for (let t = 0; t < 90; t += dt) {
  const before = landModel.grounded;
  landModel.step(dt, glide, 1.0);
  if (!before && landModel.grounded) {
    landed = true;
    landingVs = landModel.verticalSpeed();
    break;
  }
}
check("lands (touches down)", landed);
check("soft touchdown (|vs| < 6 m/s)", Math.abs(landingVs) < 6);
check("no crash on landing", !landModel.crashed);

// --- Crash detection: hard touchdown ---
const crashModel = new FlightModel(terrainHeight);
crashModel.pos.set(0, C.airportElev + 10, 0);
crashModel.vel.set(0, -15, -25);
crashModel.throttle = 0;
for (let t = 0; t < 10; t += dt) {
  crashModel.step(dt, { pitch: 0, roll: 0, yaw: 0, brake: false }, 1.0);
  if (crashModel.crashed) break;
}
check("hard touchdown crashes", crashModel.crashed);

// --- Coordinated turn: brief roll pulse establishes bank, then pitch compensates ---
// Holding roll continuously rolls past 90 deg under the corrected aero model,
// collapsing vertical lift (cos(bank)) and diving the aircraft. A real
// coordinated turn banks briefly, then neutralizes roll and holds pitch to
// offset the cos(bank) lift loss. Inputs validated by tools/turn_maneuver_test.mjs.
const turnModel = new FlightModel(terrainHeight);
turnModel.pos.set(0, C.airportElev + 200, 0);
turnModel.vel.set(0, 0, -30);
turnModel.quat.identity();
startEngine(turnModel);
turnModel.throttle = 1;
const headingStart = turnModel.headingDeg();
const rollDur = 0.5;
let minY = turnModel.pos.y;
let peakBank = 0;
for (let t = 0; t < 30; t += dt) {
  const input = t < rollDur
    ? { pitch: 0, roll: 0.3, yaw: 0, brake: false }   // establish bank
    : { pitch: 0.6, roll: 0, yaw: 0, brake: false };  // compensate lift loss
  turnModel.step(dt, input, 1.0);
  minY = Math.min(minY, turnModel.pos.y);
  const bankDeg = Math.abs(THREE.MathUtils.radToDeg(Math.asin(
    THREE.MathUtils.clamp(turnModel.up().x, -1, 1))));
  peakBank = Math.max(peakBank, bankDeg);
}
const headingChange = Math.abs(turnModel.headingDeg() - headingStart);
check("banked turn changes heading", headingChange > 15);
check("stays airborne in turn", !turnModel.grounded && turnModel.pos.y > C.airportElev);
console.log(
  `Turn metrics: headingChange=${headingChange.toFixed(1)}deg, peakBank=${peakBank.toFixed(0)}deg, ` +
  `altitudeLoss=${(C.airportElev + 200 - minY).toFixed(1)}m, speed=${turnModel.airspeed().toFixed(1)} m/s`);


// --- Ground brakes stop the aircraft ---
const brakeModel = new FlightModel(terrainHeight);
brakeModel.vel.set(0, 0, -20);
for (let t = 0; t < 10; t += dt) {
  brakeModel.step(dt, { pitch: 0, roll: 0, yaw: 0, brake: true }, 1.0);
}
check("brakes stop the aircraft", brakeModel.airspeed() < 5 && brakeModel.grounded);

console.log(failures === 0 ? "\nAll physics checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;