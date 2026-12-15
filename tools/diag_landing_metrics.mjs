import { FlightModel } from "../src/physics.js";
import { terrainHeight } from "../src/terrain.js";
import { CONFIG as C } from "../src/config.js";

const dt = 1 / 120;
function startEngine(model) {
  model.engine.setMaster(true);
  model.engine.setIgnition(true);
  model.engine.startEngine();
}

// Landing glide with pitch 0.6 (the edited test input)
const landModel = new FlightModel(terrainHeight);
startEngine(landModel);
landModel.throttle = 1;
const pull = { pitch: 1, roll: 0, yaw: 0, brake: false };
for (let t = 0; t < 30; t += dt) {
  landModel.step(dt, pull, 1.0);
  if (!landModel.grounded && landModel.pos.y > C.airportElev + 40) break;
}
landModel.throttle = 0;
const glide = { pitch: 0.6, roll: 0, yaw: 0, brake: false };
let landed = false, landingVs = 0, minVs = 0, tTouch = -1, minYBeforeTouch = Infinity;
for (let t = 0; t < 90; t += dt) {
  const before = landModel.grounded;
  landModel.step(dt, glide, 1.0);
  if (!before && !landModel.grounded) minVs = Math.min(minVs, landModel.verticalSpeed());
  if (!before && landModel.grounded) {
    landed = true; landingVs = landModel.verticalSpeed(); tTouch = t;
    minYBeforeTouch = landModel.pos.y;
    break;
  }
}
console.log(`Landing glide (pitch=0.6): landed=${landed}, touchdownVs=${landingVs.toFixed(2)} m/s, minVsDuringGlide=${minVs.toFixed(2)} m/s, touchTime=${tTouch.toFixed(1)} s, touchAlt=${minYBeforeTouch.toFixed(1)} m, crashed=${landModel.crashed}`);
