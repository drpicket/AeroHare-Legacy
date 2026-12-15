// Sweep glide pitch and turn bank inputs to find realistic procedures under the corrected aero model.
import * as THREE from "three";
import { FlightModel } from "../src/physics.js";
import { terrainHeight } from "../src/terrain.js";
import { CONFIG as C } from "../src/config.js";

const dt = 1 / 120;
function startEngine(model) {
  model.engine.setMaster(true);
  model.engine.setIgnition(true);
  model.engine.startEngine();
}

// --- Landing glide sweep ---
console.log("=== Landing glide sweep ===");
for (const pitch of [0.3, 0.4, 0.5, 0.6, 0.7]) {
  const landModel = new FlightModel(terrainHeight);
  startEngine(landModel);
  landModel.throttle = 1;
  const pull = { pitch: 1, roll: 0, yaw: 0, brake: false };
  for (let t = 0; t < 30; t += dt) {
    landModel.step(dt, pull, 1.0);
    if (!landModel.grounded && landModel.pos.y > C.airportElev + 40) break;
  }
  landModel.throttle = 0;
  const glide = { pitch, roll: 0, yaw: 0, brake: false };
  let landed = false, landingVs = 0, minVs = 0;
  for (let t = 0; t < 90; t += dt) {
    const before = landModel.grounded;
    landModel.step(dt, glide, 1.0);
    if (landModel.vel.y < minVs) minVs = landModel.vel.y;
    if (!before && landModel.grounded) {
      landed = true;
      landingVs = landModel.verticalSpeed();
      break;
    }
  }
  console.log(`pitch=${pitch}: landed=${landed}, vs=${landingVs.toFixed(2)} m/s, minVs=${minVs.toFixed(2)}, crashed=${landModel.crashed}, speed=${landModel.airspeed().toFixed(1)}`);
}

// --- Banked turn sweep ---
console.log("\n=== Banked turn sweep ===");
for (const roll of [0.3, 0.5, 0.7, 1.0]) {
  for (const pitch of [0.3, 0.5]) {
    const turnModel = new FlightModel(terrainHeight);
    turnModel.pos.set(0, C.airportElev + 200, 0);
    turnModel.vel.set(0, 0, -30);
    turnModel.quat.identity();
    startEngine(turnModel);
    turnModel.throttle = 1;
    const turnInput = { pitch, roll, yaw: 0, brake: false };
    const headingStart = turnModel.headingDeg();
    let minY = turnModel.pos.y;
    for (let t = 0; t < 30; t += dt) {
      turnModel.step(dt, turnInput, 1.0);
      if (turnModel.pos.y < minY) minY = turnModel.pos.y;
    }
    const headingChange = Math.abs(turnModel.headingDeg() - headingStart);
    console.log(`roll=${roll}, pitch=${pitch}: headingChange=${headingChange.toFixed(1)}deg, y=${turnModel.pos.y.toFixed(1)}, minY=${minY.toFixed(1)}, grounded=${turnModel.grounded}, crashed=${turnModel.crashed}, speed=${turnModel.airspeed().toFixed(1)}`);
  }
}