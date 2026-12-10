import * as THREE from "three";
import { FlightModel } from "./src/physics.js";
import { terrainHeight } from "./src/terrain.js";
import { CONFIG as C } from "./src/config.js";

const dt = 1 / 120;
const up = new THREE.Vector3(0, 1, 0);

function report(model, label, input, seconds) {
  console.log(`=== ${label} ===`);
  for (let t = 0; t < seconds; t += dt) {
    model.step(dt, input, 1.0);
    if (Math.floor(t * 120) % 60 === 0) {
      const f = model.forward().clone();
      const theta = Math.asin(THREE.MathUtils.clamp(f.dot(up), -1, 1));
      const roll = model.angularVel.z;
      console.log(`t=${t.toFixed(1)} spd=${model.airspeed().toFixed(1)} y=${model.pos.y.toFixed(1)} grounded=${model.grounded} theta=${theta.toFixed(2)} rollRate=${roll.toFixed(2)} hdg=${model.headingDeg().toFixed(0)} stall=${model.stalled} crash=${model.crashed}`);
    }
  }
}

// Takeoff
const m1 = new FlightModel(terrainHeight);
m1.throttle = 1;
report(m1, "takeoff pitch=1", { pitch: 1, roll: 0, yaw: 0, brake: false }, 40);

// Landing glide after takeoff
const m2 = new FlightModel(terrainHeight);
m2.throttle = 1;
for (let t = 0; t < 30; t += dt) {
  m2.step(dt, { pitch: 1, roll: 0, yaw: 0, brake: false }, 1.0);
  if (!m2.grounded && m2.pos.y > C.airportElev + 40) break;
}
m2.throttle = 0;
console.log("=== landing glide pitch=0.15 ===");
for (let t = 0; t < 90; t += dt) {
  const before = m2.grounded;
  m2.step(dt, { pitch: 0.15, roll: 0, yaw: 0, brake: false }, 1.0);
  if (Math.floor(t * 120) % 120 === 0) {
    console.log(`t=${t.toFixed(1)} spd=${m2.airspeed().toFixed(1)} y=${m2.pos.y.toFixed(1)} grounded=${m2.grounded} vs=${m2.verticalSpeed().toFixed(1)} crash=${m2.crashed}`);
  }
  if (!before && m2.grounded) { console.log("TOUCHDOWN at t=", t.toFixed(1), "vs=", m2.verticalSpeed().toFixed(1)); break; }
}

// Turn
const m3 = new FlightModel(terrainHeight);
m3.pos.set(0, C.airportElev + 200, 0);
m3.vel.set(0, 0, -30);
m3.quat.identity();
m3.throttle = 1;
console.log("=== coordinated turn pitch=0.3 roll=1 ===");
for (let t = 0; t < 30; t += dt) {
  m3.step(dt, { pitch: 0.3, roll: 1, yaw: 0, brake: false }, 1.0);
  if (Math.floor(t * 120) % 60 === 0) {
    console.log(`t=${t.toFixed(1)} spd=${m3.airspeed().toFixed(1)} y=${m3.pos.y.toFixed(1)} grounded=${m3.grounded} hdg=${m3.headingDeg().toFixed(0)} rollRate=${m3.angularVel.z.toFixed(2)}`);
  }
}