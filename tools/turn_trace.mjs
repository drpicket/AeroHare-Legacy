// Trace banked turn dynamics: bank angle, alpha, lift vs weight, per-second.
import * as THREE from "three";
import { FlightModel } from "../src/physics.js";
import { terrainHeight } from "../src/terrain.js";
import { CONFIG as C } from "../src/config.js";
import { airDensity } from "../src/atmosphere.js";

const dt = 1 / 120;
const worldUp = new THREE.Vector3(0, 1, 0);

function startEngine(model) {
  model.engine.setMaster(true);
  model.engine.setIgnition(true);
  model.engine.startEngine();
}

function traceTurn(speed0, roll, pitch) {
  const turnModel = new FlightModel(terrainHeight);
  turnModel.pos.set(0, C.airportElev + 200, 0);
  turnModel.vel.set(0, 0, -speed0);
  turnModel.quat.identity();
  startEngine(turnModel);
  turnModel.throttle = 1;
  const turnInput = { pitch, roll, yaw: 0, brake: false };
  console.log(`\n--- speed0=${speed0}, roll=${roll}, pitch=${pitch} ---`);
  let lastLog = 0;
  for (let t = 0; t < 30; t += dt) {
    turnModel.step(dt, turnInput, 1.0);
    if (t - lastLog >= 2) {
      lastLog = t;
      const speed = turnModel.airspeed();
      const theta = Math.asin(THREE.MathUtils.clamp(turnModel.forward().dot(worldUp), -1, 1));
      const gamma = speed > 0.1 ? Math.asin(THREE.MathUtils.clamp(turnModel.vel.dot(worldUp) / speed, -1, 1)) : 0;
      const alpha = theta - gamma;
      // bank angle: z-rotation of quat relative to identity
      const bankDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(turnModel.up().x, -1, 1)));
      const rho = airDensity(turnModel.pos.y);
      const qDyn = 0.5 * rho * C.wingArea * speed * speed;
      const CL = alpha <= C.alphaStall ? C.clSlope * alpha : Math.max(C.clSlope * C.alphaStall - (alpha - C.alphaStall) * 10, 0.05);
      const lift = qDyn * CL;
      const vertLift = lift * Math.cos(THREE.MathUtils.radToDeg(bankDeg) * Math.PI / 180);
      console.log(`t=${t.toFixed(1)} y=${turnModel.pos.y.toFixed(1)} v=${speed.toFixed(1)} vs=${turnModel.vel.y.toFixed(2)} bank=${bankDeg.toFixed(0)}deg theta=${THREE.MathUtils.radToDeg(theta).toFixed(1)} alpha=${THREE.MathUtils.radToDeg(alpha).toFixed(1)} lift=${lift.toFixed(0)}N vertLift=${vertLift.toFixed(0)}N W=${C.mass*C.gravity}N stalled=${turnModel.stalled} grounded=${turnModel.grounded}`);
    }
    if (turnModel.crashed) { console.log(`CRASHED at t=${t.toFixed(1)}s`); break; }
  }
  console.log(`End: headingChange=${Math.abs(turnModel.headingDeg()).toFixed(1)}deg y=${turnModel.pos.y.toFixed(1)} grounded=${turnModel.grounded} crashed=${turnModel.crashed}`);
}

traceTurn(30, 0.3, 0.5);
traceTurn(40, 0.3, 0.5);
traceTurn(40, 0.5, 0.5);
traceTurn(35, 0.4, 0.6);