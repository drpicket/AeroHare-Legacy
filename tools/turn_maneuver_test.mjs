// Phase-based coordinated turn maneuver sweep.
// Real procedure: brief roll pulse to establish bank, then neutralize roll
// and hold pitch to compensate for cos(bank) lift loss.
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

function runTurn(speed0, rollInput, rollDur, pitch) {
  const m = new FlightModel(terrainHeight);
  m.pos.set(0, C.airportElev + 200, 0);
  m.vel.set(0, 0, -speed0);
  m.quat.identity();
  startEngine(m);
  m.throttle = 1;

  const headingStart = m.headingDeg();
  let minY = m.pos.y;
  let crashed = false;
  let bankPeak = 0;

  for (let t = 0; t < 30; t += dt) {
    const inRollPhase = t < rollDur;
    const input = {
      pitch: inRollPhase ? 0 : pitch,
      roll: inRollPhase ? rollInput : 0,
      yaw: 0,
      brake: false,
    };
    m.step(dt, input, 1.0);
    minY = Math.min(minY, m.pos.y);
    const bankDeg = Math.abs(THREE.MathUtils.radToDeg(Math.asin(
      THREE.MathUtils.clamp(m.up().x, -1, 1)
    )));
    bankPeak = Math.max(bankPeak, bankDeg);
    if (m.crashed) { crashed = true; break; }
  }

  const headingChange = Math.abs(m.headingDeg() - headingStart);
  return {
    headingChange, minY, bankPeak, crashed,
    grounded: m.grounded, speed: m.airspeed(),
    altLoss: (C.airportElev + 200) - minY,
  };
}

const results = [];
for (const rollInput of [0.3, 0.5]) {
  for (const rollDur of [0.5, 1.0, 1.5]) {
    for (const pitch of [0.3, 0.4, 0.5, 0.6]) {
      const r = runTurn(35, rollInput, rollDur, pitch);
      results.push({ rollInput, rollDur, pitch, ...r });
    }
  }
}

// Sort: prefer no crash, small altitude loss, meaningful heading change
results.sort((a, b) => {
  if (a.crashed !== b.crashed) return a.crashed ? 1 : -1;
  return b.headingChange - a.headingChange;
});

console.log("roll  dur  pitch | headingΔ  altLoss  bankPeak  crashed  speed");
for (const r of results) {
  console.log(
    `${r.rollInput}  ${r.rollDur.toFixed(1)}  ${r.pitch} | ` +
    `${r.headingChange.toFixed(1)}deg  ${r.altLoss.toFixed(0)}m  ` +
    `${r.bankPeak.toFixed(0)}deg  ${r.crashed}  ${r.speed.toFixed(1)} m/s`
  );
}

// Best candidate that keeps altitude loss modest and heading change large
const good = results.find(r => !r.crashed && r.altLoss < 60 && r.headingChange > 15);
if (good) {
  console.log(`\nBest maneuver: roll=${good.rollInput} for ${good.rollDur}s, then pitch=${good.pitch}`);
  console.log(`headingΔ=${good.headingChange.toFixed(1)}deg altLoss=${good.altLoss.toFixed(0)}m bankPeak=${good.bankPeak.toFixed(0)}deg`);
} else {
  console.log("\nNo clean maneuver found in sweep.");
}