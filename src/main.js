import * as THREE from "three";
import { CONFIG, CAMERA_MODES } from "./config.js";
import { buildTerrain, buildWater, terrainHeight } from "./terrain.js";
import { buildEnvironment, buildRunway, buildAirport } from "./environment.js";
import { loadAircraft } from "./aircraft.js";
import { FlightModel } from "./physics.js";
import { initInput, getFlightInput, throttleDelta, isDown } from "./input.js";
import { Hud } from "./hud.js";
import { UI } from "./ui.js";

// ---------------------------------------------------------------------------
// Bootstrap: renderer, scene, cameras, fixed-step loop.
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfd9ef, CONFIG.fogNear, CONFIG.fogFar);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);

// Environment
const env = buildEnvironment();
scene.add(env.group);
scene.add(buildTerrain());
scene.add(buildWater());
scene.add(buildRunway());
scene.add(buildAirport());

// Aircraft — load from asset registry; falls back to a clearly-marked
// placeholder when no production GLB is available.
const aircraft = await loadAircraft("cessna172", "high");
const aircraftGroup = aircraft.group;
const parts = aircraft.parts;
scene.add(aircraftGroup);

if (aircraft.placeholder) {
  console.warn("[SkyHaul] Aircraft is a NON-PRODUCTION placeholder: " + aircraft.reason);
}

// Cockpit camera anchor from the loaded model, or fallback.
const cockpitCamera = aircraft.cockpitAnchor || new THREE.Object3D();
if (!aircraft.cockpitAnchor) cockpitCamera.position.set(0, 0.55, -1.4);
aircraftGroup.add(cockpitCamera);

// Physics model
const model = new FlightModel(terrainHeight);

// UI / HUD
const hud = new Hud();
const ui = new UI(
  () => { hud.show(); hud.toast("Hold Shift for throttle, S to pull back for takeoff.", 5); },
  togglePause,
  resetFlight
);
initInput();

// Camera state
let cameraModeIndex = 0;
const chaseOffset = new THREE.Vector3(0, 7, 20);
const chasePos = new THREE.Vector3();
let chaseReady = false;

// Smoothed camera transform + eased mode transitions (presentation only;
// physics is untouched). Switching modes eases position/orientation instead
// of snapping.
const camPos = new THREE.Vector3();
const camQuat = new THREE.Quaternion();
let camReady = false;
const TRANSITION_TIME = 0.6; // seconds to ease between camera modes
let transActive = false;
let transProgress = 0;
const transFromPos = new THREE.Vector3();
const transFromQuat = new THREE.Quaternion();

// Smoothstep easing for camera transitions
function smoothstep(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

// Reusable orientation helper: quaternion that looks from `pos` toward `target`.
// Must use a Camera (not a plain Object3D): Object3D.lookAt points local +Z at
// the target, but a camera's forward axis is -Z, so copying an Object3D
// quaternion would make the camera face AWAY from the target. Camera.lookAt
// points the camera's forward (-Z) axis at the target.
const _lookObj = new THREE.Camera();
function lookAtQuat(pos, target) {
  _lookObj.position.copy(pos);
  _lookObj.lookAt(target);
  return _lookObj.quaternion;
}

// Pause state
let paused = false;

function togglePause() {
  if (ui.menuVisible()) return;
  paused = !paused;
  if (paused) ui.showPause();
  else ui.hidePause();
}

function resetFlight() {
  model.reset();
  chaseReady = false; // re-initialize chase camera tracking on the next frame
  camReady = false;   // snap camera to the aircraft next frame (no transition)
  transActive = false;
  hud.toast("Aircraft reset — positioned on the runway.", 3);
  if (paused) { paused = false; ui.hidePause(); }
}

function cycleCamera() {
  cameraModeIndex = (cameraModeIndex + 1) % CAMERA_MODES.length;
  // Begin an eased transition from the current camera transform
  if (camReady) {
    transFromPos.copy(camPos);
    transFromQuat.copy(camQuat);
    transProgress = 0;
    transActive = true;
  }
}

// Window resize
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Handle special keys (camera, reset, pause, flaps) — discrete presses
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyC") cycleCamera();
  if (e.code === "KeyR") resetFlight();
  if (e.code === "Escape" || e.code === "KeyP") togglePause();
  if (e.code === "KeyF") {
    flapIndex = (flapIndex + 1) % FLAP_SETTINGS.length;
    hud.toast(`Flaps: ${Math.round(FLAP_SETTINGS[flapIndex] * FLAP_MAX_DEG)}\u00b0`, 2);
  }
});

// Fixed-step physics accumulator
const PHYSICS_DT = 1 / 120;
let accumulator = 0;
let lastTime = performance.now();

// Smoothed control state for animating surfaces
const controlState = { aileron: 0, elevator: 0, rudder: 0 };
let gearExtend = 1;

// Flap setting cycle (KeyF): 0° / 15° / 30°. Visual only — aerodynamic coupling
// of flaps is a later-phase concern; physics constants are untouched here.
const FLAP_SETTINGS = [0, 0.5, 1];
const FLAP_MAX_DEG = 30;
const FLAP_MAX = (FLAP_MAX_DEG * Math.PI) / 180;
let flapIndex = 0;
let flapDeploy = 0; // eased deployed fraction toward FLAP_SETTINGS[flapIndex]

// Surface deflection limits (radians)
const AILERON_MAX = 0.35;
const ELEVATOR_MAX = 0.3;
const RUDDER_MAX = 0.3;

function updateAircraftVisuals(dt) {
  aircraftGroup.position.copy(model.pos);
  aircraftGroup.quaternion.copy(model.quat);

  // Propeller spin + blur disc opacity scale with throttle. Guarded so a loaded
  // GLB (which lacks a blur disc) doesn't throw and kill the render loop.
  const spinAxis = parts.propSpinAxis || "z";
  if (parts.propGroup) {
    parts.propGroup.rotation[spinAxis] += model.throttle * 40 * dt + 2 * dt;
  }
  if (parts.blurDisc) {
    parts.blurDisc.material.opacity = Math.min(model.throttle, 1) * 0.35;
  }

  // Animate control surfaces about hinge pivots (src/controlSurfaces.js).
  // Signs are in the source frame of the loaded scene: positive rotation.y
  // moves the trailing edge toward -Z (down); positive rotation.z moves the
  // rudder trailing edge toward +Y (source right wing).
  const input = getFlightInput();
  const smooth = 1 - Math.exp(-8 * dt);
  controlState.aileron += (input.roll - controlState.aileron) * smooth;
  controlState.elevator += (input.pitch - controlState.elevator) * smooth;
  controlState.rudder += (input.yaw - controlState.rudder) * smooth;

  // Roll right: right aileron trailing edge down, left aileron trailing edge up
  if (parts.aileronL) parts.aileronL.rotation.y = -controlState.aileron * AILERON_MAX;
  if (parts.aileronR) parts.aileronR.rotation.y = controlState.aileron * AILERON_MAX;
  // Nose up: elevator trailing edges up (negative rotation.y in source frame)
  if (parts.elevatorLeft) parts.elevatorLeft.rotation.y = -controlState.elevator * ELEVATOR_MAX;
  if (parts.elevatorRight) parts.elevatorRight.rotation.y = -controlState.elevator * ELEVATOR_MAX;
  // Elevator trim stays static (real trim tabs are fixed)
  // Yaw left: rudder trailing edge toward source -Y (negative rotation.z)
  if (parts.rudder) parts.rudder.rotation.z = -controlState.rudder * RUDDER_MAX;

  // Flaps ease toward the selected setting and deploy downward
  flapDeploy += (FLAP_SETTINGS[flapIndex] - flapDeploy) * (1 - Math.exp(-4 * dt));
  if (parts.flaps) parts.flaps.rotation.y = flapDeploy * FLAP_MAX;

  // Landing gear retract animation (skipped when no gear pivots are present)
  const target = model.grounded ? 1 : 0;
  gearExtend += (target - gearExtend) * (1 - Math.exp(-2 * dt));
  for (const pivot of parts.gearPivots) {
    pivot.rotation.x = (1 - gearExtend) * 1.4; // fold wheels up when retracted
  }

  // Shadow camera follows the aircraft
  const sunDir = env.group.children.find(
    (c) => c.isDirectionalLight
  );
  if (sunDir) {
    sunDir.position.copy(model.pos).add(new THREE.Vector3(50, 45, -60));
    sunDir.target.position.copy(model.pos);
    sunDir.target.updateMatrixWorld();
  }

  // Sky follows the camera so the dome is always centered
  const sky = scene.getObjectByName("sky");
  if (sky) sky.position.copy(camera.position);
}

function updateCamera(dt) {
  const mode = CAMERA_MODES[cameraModeIndex];
  const f = model.forward().clone();

  // Target transform for the current camera mode
  const targetPos = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();

  if (mode === "cockpit") {
    cockpitCamera.getWorldPosition(targetPos);
    targetQuat.copy(aircraftGroup.quaternion);
  } else if (mode === "chase") {
    const offset = chaseOffset.clone().applyQuaternion(model.quat);
    const chaseTarget = model.pos.clone().add(offset);
    if (!chaseReady) {
      chasePos.copy(chaseTarget);
      chaseReady = true;
    } else {
      chasePos.lerp(chaseTarget, 1 - Math.exp(-5 * dt));
    }
    targetPos.copy(chasePos);
    targetQuat.copy(lookAtQuat(targetPos, model.pos.clone().addScaledVector(f, 12)));
  } else {
    // Tower view: static position near the airport looking at the aircraft
    targetPos.set(45, CONFIG.airportElev + 20, 15);
    targetQuat.copy(lookAtQuat(targetPos, model.pos));
  }

  // Ease the camera toward the target so mode switches are smooth, not abrupt
  if (!camReady) {
    camPos.copy(targetPos);
    camQuat.copy(targetQuat);
    camReady = true;
  } else if (transActive) {
    const ease = smoothstep(transProgress);
    camPos.copy(transFromPos).lerp(targetPos, ease);
    camQuat.copy(transFromQuat).slerp(targetQuat, ease);
    transProgress += dt / TRANSITION_TIME;
    if (transProgress >= 1) {
      transActive = false;
      camPos.copy(targetPos);
      camQuat.copy(targetQuat);
    }
  } else {
    camPos.copy(targetPos);
    camQuat.copy(targetQuat);
  }

  camera.position.copy(camPos);
  camera.quaternion.copy(camQuat);

  hud.update(model, mode);
}

function loop() {
  const now = performance.now();
  let frameDt = Math.min((now - lastTime) / 1000, 0.1); // clamp huge frames
  lastTime = now;

  const menuOpen = ui.menuVisible();
  const running = !paused && !menuOpen;

  if (running) {
    // Throttle ramp
    model.throttle = THREE.MathUtils.clamp(
      model.throttle + throttleDelta() * CONFIG.throttleRate * frameDt,
      0, 1
    );

    // Fixed-step physics
    accumulator += frameDt;
    const input = getFlightInput();
    while (accumulator >= PHYSICS_DT) {
      model.step(PHYSICS_DT, input, ui.sensitivity);
      accumulator -= PHYSICS_DT;
    }

    // Drain events into toasts
    for (const evt of model.drainEvents()) {
      hud.toast(evt.text, 4);
    }

    // Visual updates only while running — pause/menu freezes all animations.
    updateAircraftVisuals(frameDt);
    updateCamera(frameDt);
  }

  hud.tickToast(frameDt);
  renderer.render(scene, camera);
}

renderer.setAnimationLoop(loop);