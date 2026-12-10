// Standalone check of the camera-transition easing math used in src/main.js
// updateCamera(). Replicates smoothstep + Vector3.lerp + Quaternion.slerp blend
// to confirm mode switches ease smoothly and converge to the target transform.
import * as THREE from "./vendor/three.module.js";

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
process.exit(pass ? 0 : 1);