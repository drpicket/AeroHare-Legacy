// Operating-point validation for the engine-to-thrust model and physical
// consistency checks. Covers the nine required operating points:
//   1. Engine off        2. Idle            3. Static full throttle
//   4. Takeoff accel     5. Initial climb   6. Sustained climb
//   7. Level cruise      8. Higher-speed cruise   9. Idle descent
// Plus consistency: nonnegative power, no over-rated power, eta <= 1,
// no division by zero, smooth static/forward transition, fuel consistent
// with power.
import * as THREE from "three";
import { FlightModel } from "../../src/physics.js";
import { EngineModel, ENGINE_CONFIG, HP_TO_W } from "../../src/engine.js";
import { CONFIG } from "../../src/config.js";
import { terrainHeight } from "../../src/terrain.js";
import { airDensity } from "../../src/atmosphere.js";

const dt = 1 / 120;
let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} — ${name}`);
  if (!cond) failures++;
}

const RATED_POWER_W = ENGINE_CONFIG.ratedPowerHp * HP_TO_W;
const V_STATIC = CONFIG.propEfficiency * RATED_POWER_W / CONFIG.thrustMax;

function startEngine(engine) {
  engine.setMaster(true);
  engine.setIgnition(true);
  engine.startEngine();
}

// Thrust from shaft power using the documented model T = eta * P / sqrt(V^2 + V_static^2).
function thrustAt(engine, throttle, V) {
  engine.throttle = throttle;
  for (let i = 0; i < 600; i++) engine.step(dt, throttle, V);
  const P = engine.shaftPowerWatts();
  if (P <= 0) return 0;
  return CONFIG.propEfficiency * P / Math.sqrt(V * V + V_STATIC * V_STATIC);
}

// Analytical level-flight equilibrium speed for a given throttle.
// Uses the physical dynamic-pressure form: L = 0.5*rho*S*v^2*CL, D = 0.5*rho*S*v^2*(cd0 + cdInduced*CL^2).
// Dynamic-pressure drag is U-shaped in V (induced drag dominates at low speed,
// parasitic at high speed), so thrust crosses drag twice: an unstable low-speed
// crossing and a stable cruise crossing. Return the stable one, where net force
// is positive below the crossing and negative above it.
function equilibriumSpeed(throttle) {
  const engine = new EngineModel();
  startEngine(engine);
  const W = CONFIG.mass * CONFIG.gravity;
  const rho = airDensity(CONFIG.airportElev);
  const halfRhoS = 0.5 * rho * CONFIG.wingArea;
  const crossings = [];
  let prevV = null, prevNet = null;
  for (let V = 10; V <= 75; V += 0.5) {
    engine.throttle = throttle;
    for (let i = 0; i < 600; i++) engine.step(dt, throttle, V);
    const thrust = thrustAt(engine, throttle, V);
    const CL = W / (halfRhoS * V * V);
    const drag = halfRhoS * V * V * (CONFIG.cd0 + CONFIG.cdInduced * CL * CL);
    const net = thrust - drag;
    if (prevNet !== null && ((prevNet > 0 && net <= 0) || (prevNet < 0 && net >= 0))) {
      crossings.push({
        v: prevV + (V - prevV) * (-prevNet / (net - prevNet)),
        stable: prevNet > 0 && net <= 0,
      });
    }
    prevV = V; prevNet = net;
  }
  const stable = crossings.find((c) => c.stable);
  return stable ? stable.v : (crossings.length > 0 ? crossings[0].v : null);
}

// --- 1. Engine off: zero shaft power, zero thrust ---
const offEngine = new EngineModel();
check("engine off: state is OFF", offEngine.state === "OFF");
check("engine off: shaft power is 0 W", offEngine.shaftPowerWatts() === 0);
const offFlight = new FlightModel(terrainHeight);
check("engine off: thrust is 0 N", offFlight._engineThrust() === 0);

// --- 2. Idle: idle RPM, negligible shaft power/thrust, fuel still consumed ---
const idleEngine = new EngineModel();
startEngine(idleEngine);
idleEngine.throttle = 0;
for (let i = 0; i < 600; i++) idleEngine.step(dt, 0, 0);
check("idle: RPM settles near idleRPM", Math.abs(idleEngine.rpm - ENGINE_CONFIG.idleRPM) < 50);
check("idle: shaft power is 0 W (throttle-as-power approximation)", idleEngine.shaftPowerWatts() === 0);
const idleThrust = thrustAt(idleEngine, 0, 30);
// Old RPM-proportional model would give ~2400 N at idle; new model gives ~0.
check("idle: thrust substantially lower than old RPM model (< 50 N)", idleThrust < 50);
check("idle: fuel still consumed (engine running baseline)", idleEngine.fuelRemainingGal() < ENGINE_CONFIG.fuelUsableCapacityGal);

// --- 3. Static full throttle: thrust saturates to static cap ---
const staticEngine = new EngineModel();
startEngine(staticEngine);
staticEngine.throttle = 1;
for (let i = 0; i < 600; i++) staticEngine.step(dt, 1, 0);
check("static full throttle: shaft power = rated power", Math.abs(staticEngine.shaftPowerWatts() - RATED_POWER_W) < 1);
const staticThrust = thrustAt(staticEngine, 1, 0);
check("static full throttle: thrust saturates to thrustMax cap", Math.abs(staticThrust - CONFIG.thrustMax) < 1);

// --- 4. Takeoff acceleration ---
const takeoffModel = new FlightModel(terrainHeight);
startEngine(takeoffModel.engine);
takeoffModel.throttle = 1;
const input = { pitch: 1, roll: 0, yaw: 0, brake: false };
let speedAfter10s = 0;
for (let t = 0; t < 10; t += dt) takeoffModel.step(dt, input, 1.0);
speedAfter10s = takeoffModel.airspeed();
check("takeoff: accelerates from rest", speedAfter10s > 5);

// --- 5. Initial climb ---
const climbModel = new FlightModel(terrainHeight);
startEngine(climbModel.engine);
climbModel.throttle = 1;
let airborneTime = -1;
for (let t = 0; t < 60; t += dt) {
  climbModel.step(dt, input, 1.0);
  if (!climbModel.grounded && airborneTime < 0) airborneTime = t;
  if (airborneTime >= 0 && climbModel.pos.y > CONFIG.airportElev + 60) break;
}
check("initial climb: becomes airborne", airborneTime > 0);
check("initial climb: climbs above 60 m", climbModel.pos.y > CONFIG.airportElev + 60);

// --- 6. Sustained climb: positive vertical speed maintained ---
const sustainModel = new FlightModel(terrainHeight);
startEngine(sustainModel.engine);
sustainModel.throttle = 1;
// Climb with a modest nose-up, then hold attitude to sustain climb.
let sustainedVs = 0;
for (let t = 0; t < 40; t += dt) {
  sustainModel.step(dt, { pitch: 0.3, roll: 0, yaw: 0, brake: false }, 1.0);
}
sustainedVs = sustainModel.verticalSpeed();
check("sustained climb: maintains positive vertical speed", sustainedVs > 0);

// --- 7. Level cruise: equilibrium speed with thrust ~= drag ---
const cruiseEq = equilibriumSpeed(0.66);
check("level cruise: equilibrium exists", cruiseEq !== null);
if (cruiseEq !== null) {
  check("level cruise: equilibrium speed plausible (40-65 m/s)", cruiseEq > 40 && cruiseEq < 65);
  const engine = new EngineModel();
  startEngine(engine);
  const thrust = thrustAt(engine, 0.66, cruiseEq);
  const W = CONFIG.mass * CONFIG.gravity;
  const rho = airDensity(CONFIG.airportElev);
  const halfRhoS = 0.5 * rho * CONFIG.wingArea;
  const CL = W / (halfRhoS * cruiseEq * cruiseEq);
  const drag = halfRhoS * cruiseEq * cruiseEq * (CONFIG.cd0 + CONFIG.cdInduced * CL * CL);
  check("level cruise: thrust ~= drag at equilibrium", Math.abs(thrust - drag) < 5);
}

// --- 8. Higher-speed cruise: full-throttle equilibrium faster than cruise ---
const fastEq = equilibriumSpeed(1.0);
check("higher-speed cruise: equilibrium exists", fastEq !== null);
if (fastEq !== null && cruiseEq !== null) {
  check("higher-speed cruise: faster than cruise throttle", fastEq > cruiseEq);
}

// --- 9. Idle descent: cut throttle, aircraft descends ---
const descentModel = new FlightModel(terrainHeight);
startEngine(descentModel.engine);
descentModel.throttle = 1;
for (let t = 0; t < 30; t += dt) descentModel.step(dt, input, 1.0);
descentModel.throttle = 0;
let descended = false;
let startY = descentModel.pos.y;
for (let t = 0; t < 60; t += dt) {
  descentModel.step(dt, { pitch: 0, roll: 0, yaw: 0, brake: false }, 1.0);
  if (descentModel.pos.y < startY - 20) { descended = true; break; }
}
check("idle descent: altitude decreases after throttle cut", descended);

// --- Physical consistency checks ---
// Nonnegative shaft power across throttle range.
let minPower = Infinity;
for (let t = 0; t <= 1; t += 0.1) {
  const e = new EngineModel();
  startEngine(e);
  e.throttle = t;
  for (let i = 0; i < 300; i++) e.step(dt, t, 30);
  minPower = Math.min(minPower, e.shaftPowerWatts());
}
check("consistency: shaft power never negative", minPower >= 0);

// No over-rated power.
let maxPower = 0;
for (let t = 0; t <= 1; t += 0.1) {
  const e = new EngineModel();
  startEngine(e);
  e.throttle = t;
  for (let i = 0; i < 300; i++) e.step(dt, t, 30);
  maxPower = Math.max(maxPower, e.shaftPowerWatts());
}
check("consistency: shaft power never exceeds rated power", maxPower <= RATED_POWER_W + 0.001);

// Propeller efficiency <= 1.
check("consistency: propeller efficiency eta <= 1", CONFIG.propEfficiency <= 1);

// No division by zero at static condition (thrust finite).
const staticThrustFinite = thrustAt(staticEngine, 1, 0);
check("consistency: thrust finite at V=0 (no div-by-zero)", Number.isFinite(staticThrustFinite));

// Smooth static/forward transition: thrust decreases monotonically with speed.
let monotonic = true;
let prevThrust = thrustAt(staticEngine, 1, 0);
for (let V = 5; V <= 60; V += 5) {
  const t = thrustAt(staticEngine, 1, V);
  if (t > prevThrust) monotonic = false;
  prevThrust = t;
}
check("consistency: thrust decreases monotonically with speed", monotonic);

// Fuel consistent with power: fuel flow increases with throttle.
const lowEngine = new EngineModel();
startEngine(lowEngine);
lowEngine.throttle = 0.3;
const fuelBefore = lowEngine.fuelRemainingGal();
for (let i = 0; i < 600; i++) lowEngine.step(dt, 0.3, 40);
const fuelAfterLow = lowEngine.fuelRemainingGal();

const highEngine = new EngineModel();
startEngine(highEngine);
highEngine.throttle = 1.0;
const fuelBeforeHigh = highEngine.fuelRemainingGal();
for (let i = 0; i < 600; i++) highEngine.step(dt, 1.0, 40);
const fuelAfterHigh = highEngine.fuelRemainingGal();
check("consistency: higher throttle burns more fuel (fuel consistent with power)",
  (fuelBefore - fuelAfterLow) < (fuelBeforeHigh - fuelAfterHigh));

console.log(`\nResults: ${failures === 0 ? "all thrust-model checks passed" : failures + " failed"}`);
if (failures > 0) process.exitCode = 1;