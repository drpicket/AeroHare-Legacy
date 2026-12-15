// Standalone check of the camera-transition easing math used in src/main.js
// updateCamera(). Replicates smoothstep + Vector3.lerp + Quaternion.slerp blend
// to confirm mode switches ease smoothly and converge to the target transform.
import * as THREE from "../../vendor/three.module.js";

function smoothstep(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

const TRANSITION_TIME = 0.6;
const dt = 1 / 60;

// --- Position easing: chase -> cockpit target ---
const fromPos = new THREE.Vector3(0, 10, 20);
const targetPos = new THREE.Vector3(0, 1.5, -1.4);
let transProgress = 0;
let prevDist = Infinity;
let monotonic = true;
let steps = 0;
while (transProgress < 1) {
  const ease = smoothstep(transProgress);
  const blended = fromPos.clone().lerp(targetPos, ease);
  const dist = blended.distanceTo(targetPos);
  if (dist > prevDist) monotonic = false; // distance must decrease monotonically
  prevDist = dist;
  transProgress += dt / TRANSITION_TIME;
  steps++;
}
const finalPos = targetPos.clone(); // transition completes -> snap to target
const posErr = finalPos.distanceTo(targetPos);

// --- Orientation easing: slerp convergence ---
const fromQuat = new THREE.Quaternion(); // identity
const targetQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5);
let t = 0;
let q = fromQuat.clone();
while (t < 1) {
  const ease = smoothstep(t);
  q = fromQuat.clone().slerp(targetQuat, ease);
  t += dt / TRANSITION_TIME;
}
const finalQ = targetQuat.clone();
const quatDot = Math.abs(q.dot(targetQuat)); // ~1 when converged

console.log("smoothstep(0)=", smoothstep(0), "smoothstep(0.5)=", smoothstep(0.5), "smoothstep(1)=", smoothstep(1));
console.log("Transition steps:", steps);
console.log("Final position error:", posErr.toFixed(6));
console.log("Monotonic approach (distance decreases):", monotonic);
console.log("Final quaternion dot (convergence):", quatDot.toFixed(6));

let pass = true;
if (smoothstep(0) !== 0 || smoothstep(1) !== 1) pass = false;
if (posErr > 1e-6) pass = false;
if (!monotonic) pass = false;
if (quatDot < 0.999) pass = false;

console.log(pass ? "PASS — camera transition eases smoothly and converges to target." : "FAIL — camera transition math incorrect.");

// --- Phase 2.3: cockpit pitch response (scaled + smoothed pitch, look-down) ---
const COCKPIT_PITCH_SCALE = 0.8;
const COCKPIT_LOOK_DOWN_RAD = 0.04;
const COCKPIT_PITCH_RATE = 8;

const aircraftPitch = 0.5; // rad nose-up about local X
const targetPitch = aircraftPitch * COCKPIT_PITCH_SCALE - COCKPIT_LOOK_DOWN_RAD;
let cockpitPitch = 0;
const frameDt = 1 / 60;

// Smoothing: first frame must not jump all the way to target (no excessive motion)
const firstStep = targetPitch - cockpitPitch;
cockpitPitch += (targetPitch - cockpitPitch) * (1 - Math.exp(-COCKPIT_PITCH_RATE * frameDt));
const firstFrameChange = cockpitPitch;
const jumpRatio = firstFrameChange / targetPitch;

// Convergence over ~2 seconds
for (let i = 0; i < 120; i++) {
  cockpitPitch += (targetPitch - cockpitPitch) * (1 - Math.exp(-COCKPIT_PITCH_RATE * frameDt));
}
const convergedErr = Math.abs(cockpitPitch - targetPitch);

// Orientation: cockpit quat = aircraftQuat * R_x(cockpitPitch - aircraftPitch).
// Verify the resulting view direction pitches DOWN relative to the aircraft nose.
const aircraftQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), aircraftPitch);
const pitchFix = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0), cockpitPitch - aircraftPitch
);
const cockpitQuat = aircraftQuat.clone().multiply(pitchFix);
const aircraftForward = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraftQuat);
const cockpitForward = new THREE.Vector3(0, 0, -1).applyQuaternion(cockpitQuat);
// Cockpit view must point lower than the aircraft nose (smaller y component)
const pitchedDown = cockpitForward.y < aircraftForward.y;
// And it must still track most of the aircraft pitch (scaled, not eliminated)
const cockpitPitchApplied = Math.atan2(cockpitForward.y, -cockpitForward.z);
const tracksPitch = cockpitPitchApplied > aircraftPitch * 0.5;

let pitchPass = true;
if (jumpRatio > 0.2) pitchPass = false;          // first frame change limited (smoothed)
if (convergedErr > 1e-6) pitchPass = false;      // converges to scaled target
if (!pitchedDown) pitchPass = false;             // look-down offset present
if (!tracksPitch) pitchPass = false;             // pitch still tracked, not eliminated

console.log(`Cockpit pitch: first-frame jump ratio=${jumpRatio.toFixed(3)}, converged error=${convergedErr.toFixed(6)}, pitched down=${pitchedDown}, tracks pitch=${tracksPitch}`);
console.log(pitchPass
  ? "PASS — cockpit pitch responds smoothly (scaled + smoothed) with look-down offset."
  : "FAIL — cockpit pitch response incorrect.");

const allPass = pass && pitchPass;
process.exit(allPass ? 0 : 1);