// Coupling regression tests: pitch->roll coupling must reinforce the bank
// symmetrically, and straight-ahead pitch must not induce roll.
// Isolates the coupling term by comparing a pull step vs a no-pull step at
// the same bank (smoothing/alignment terms cancel in the difference).
import { FlightModel } from "../../src/physics.js";

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} — ${name}`);
  if (!cond) failures++;
}

const heightFn = () => 0; // flat terrain

// Fresh airborne state: 40 m/s north, horizontal, wings-level, well above ground.
function freshAirborne() {
  const m = new FlightModel(heightFn);
  m.reset();
  m.pos.set(0, 100, 0);
  m.vel.set(0, 0, -40);
  m.quat.identity();
  m.angularVel.set(0, 0, 0);
  m.throttle = 0;
  m.grounded = false;
  return m;
}

const dt = 1 / 120;
const EPS = 1e-9;

// Right bank + pull-back: coupling should reinforce (negative z delta).
const rightPull = freshAirborne();
rightPull.step(dt, { pitch: 1, roll: 1, yaw: 0, brake: false }, 1);
const rightNoPull = freshAirborne();
rightNoPull.step(dt, { pitch: 0, roll: 1, yaw: 0, brake: false }, 1);
const rightCoupling = rightPull.angularVel.z - rightNoPull.angularVel.z;
check("right bank + pull: coupling reinforces (negative z delta)", rightCoupling < 0);

// Left bank + pull-back: coupling should reinforce (positive z delta).
const leftPull = freshAirborne();
leftPull.step(dt, { pitch: 1, roll: -1, yaw: 0, brake: false }, 1);
const leftNoPull = freshAirborne();
leftNoPull.step(dt, { pitch: 0, roll: -1, yaw: 0, brake: false }, 1);
const leftCoupling = leftPull.angularVel.z - leftNoPull.angularVel.z;
check("left bank + pull: coupling reinforces (positive z delta)", leftCoupling > 0);

// Symmetry: equal magnitudes, opposite signs.
check("coupling symmetric magnitudes", Math.abs(Math.abs(leftCoupling) - Math.abs(rightCoupling)) < EPS);
check("coupling opposite signs", Math.abs(leftCoupling + rightCoupling) < EPS);

// Straight-ahead pitch input: coupling gated off, no roll induced.
const straightPull = freshAirborne();
straightPull.step(dt, { pitch: 1, roll: 0, yaw: 0, brake: false }, 1);
const straightNoPull = freshAirborne();
straightNoPull.step(dt, { pitch: 0, roll: 0, yaw: 0, brake: false }, 1);
const straightCoupling = straightPull.angularVel.z - straightNoPull.angularVel.z;
check("straight-ahead pitch: no coupling roll induced", straightCoupling === 0);

console.log(failures === 0 ? "\nAll coupling checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;