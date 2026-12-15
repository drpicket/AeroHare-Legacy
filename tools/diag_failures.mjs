// Diagnostic: trace landing glide and banked turn under the new aero model.
import * as THREE from "three";
import { FlightModel } from "../src/physics.js";
import { terrainHeight } from "../src/terrain.js";
import { CONFIG as C } from "../src/config.js";
import { airDensity } from "../src/atmosphere.js";

const dt = 1 / 120;
function startEngine(model) {
  model.engine.setMaster(true);
  model.engine.setIgnition(true);
  model.engine.startEngine();
}

// --- Landing trace ---
const landModel = new FlightModel(terrainHeight);
startEngine(landModel);
landModel.throttle = 1;
const pull = { pitch: 1, roll: 0, yaw: 0, brake: false };
for (let t = 0; t < 30; t += dt) {
  landModel.step(dt, pull, 1.0);
  if (!landModel.grounded && landModel.pos.y > C.airportElev + 40) break;
}
console.log(`Takeoff done: y=${landModel.pos.y.toFixed(1)} m, speed=${landModel.airspeed().toFixed(1)} m/s`);
landModel.throttle = 0;
const glide = { pitch: 0.15, roll: 0, yaw: 0, brake: false };
let lastLog = 0;
for (let t = 0; t < 90; t += dt) {
  const before = landModel.grounded;
  landModel.step(dt, glide, 1.0);
  if (!before && landModel.grounded) {
    console.log(`Touchdown at t=${t.toFixed(1)}s: vs=${landModel.verticalSpeed().toFixed(2)} m/s, speed=${landModel.airspeed().toFixed(1)}, crashed=${landModel.crashed}`);
    break;
  }
  if (t - lastLog >= 5) {
    lastLog = t;
    const rho = airDensity(landModel.pos.y);
    const speed = landModel.airspeed();
    const theta = Math.asin(THREE.MathUtils.clamp(landModel.forward().dot(new THREE.Vector3(0,1,0)), -1, 1));
    const gamma = speed > 0.1 ? Math.asin(THREE.MathUtils.clamp(landModel.vel.dot(new THREE.Vector3(0,1,0)) / speed, -1, 1)) : 0;
    const alpha = theta - gamma;
    const qDyn = 0.5 * rho * C.wingArea * speed * speed;
    const CL = Math.min(C.clSlope * alpha, C.clSlope * C.alphaStall);
    console.log(`t=${t.toFixed(1)}s y=${landModel.pos.y.toFixed(1)} speed=${speed.toFixed(1)} vs=${landModel.vel.y.toFixed(2)} theta=${THREE.MathUtils.radToDeg(theta).toFixed(1)}deg alpha=${THREE.MathUtils.radToDeg(alpha).toFixed(1)}deg lift=${(qDyn*CL).toFixed(0)}N weight=${C.mass*C.gravity}N`);
  }
}

// --- Turn trace ---
const turnModel = new FlightModel(terrainHeight);
turnModel.pos.set(0, C.airportElev + 200, 0);
turnModel.vel.set(0, 0, -30);
turnModel.quat.identity();
startEngine(turnModel);
turnModel.throttle = 1;
const turnInput = { pitch: 0.3, roll: 1, yaw: 0, brake: false };
const rho = airDensity(turnModel.pos.y);
const stallSpeed = Math.sqrt(2 * C.mass * C.gravity / (rho * C.wingArea * C.clSlope * C.alphaStall));
console.log(`\nTurn start: stallSpeed=${stallSpeed.toFixed(1)} m/s`);
let turnLastLog = 0;
for (let t = 0; t < 30; t += dt) {
  turnModel.step(dt, turnInput, 1.0);
  if (t - turnLastLog >= 5) {
    turnLastLog = t;
    const speed = turnModel.airspeed();
    const theta = Math.asin(THREE.MathUtils.clamp(turnModel.forward().dot(new THREE.Vector3(0,1,0)), -1, 1));
    const gamma = speed > 0.1 ? Math.asin(THREE.MathUtils.clamp(turnModel.vel.dot(new THREE.Vector3(0,1,0)) / speed, -1, 1)) : 0;
    const alpha = theta - gamma;
    console.log(`t=${t.toFixed(1)}s y=${turnModel.pos.y.toFixed(1)} speed=${speed.toFixed(1)} vs=${turnModel.vel.y.toFixed(2)} theta=${THREE.MathUtils.radToDeg(theta).toFixed(1)}deg alpha=${THREE.MathUtils.radToDeg(alpha).toFixed(1)}deg stalled=${turnModel.stalled} grounded=${turnModel.grounded}`);
  }
}
console.log(`Turn end: headingChange=${Math.abs(turnModel.headingDeg() - 0).toFixed(1)}deg, y=${turnModel.pos.y.toFixed(1)}, grounded=${turnModel.grounded}, crashed=${turnModel.crashed}`);