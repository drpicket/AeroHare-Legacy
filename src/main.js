import * as THREE from "three";
import { CONFIG, CAMERA_MODES } from "./config.js";
import { ENGINE_CONFIG } from "./engine.js";
import { buildTerrain, buildWater, terrainHeight } from "./terrain.js";
import { buildEnvironment, buildRunway, buildAirport } from "./environment.js";
import { loadAircraft } from "./aircraft.js";
import { FlightModel } from "./physics.js";
import { initInput, getFlightInput, throttleDelta, isDown } from "./input.js";
import { Hud } from "./hud.js";
import { UI } from "./ui.js";
import { Cockpit } from "./cockpit.js";
import { CockpitControls } from "./cockpitControls.js";
import { ThrottleQuadrant } from "./throttleQuadrant.js";
import { RudderPedals } from "./rudderPedals.js";
import { PilotSeat } from "./pilotSeat.js";
import { SwitchPanel } from "./switchPanel.js";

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
  console.warn("[AeroHare] Aircraft is a NON-PRODUCTION placeholder: " + aircraft.reason);
}

// Cockpit camera anchor from the loaded model, or fallback.
const cockpitCamera = aircraft.cockpitAnchor || new THREE.Object3D();
if (!aircraft.cockpitAnchor) cockpitCamera.position.set(0, 0.55, -1.4);
aircraftGroup.add(cockpitCamera);

// Procedural cockpit instrument panel (CanvasTexture gauges wired to FlightModel).
const cockpit = new Cockpit(aircraftGroup);

// Physical cockpit controls (Phase 6): procedural C172P-style yoke + column,
// animated from the smoothed controlState (same values that drive surfaces).
const cockpitControls = new CockpitControls(aircraftGroup);

// Throttle quadrant (Phase 6, step 2): left-console throttle lever driven by
// the live model.throttle value; mixture knob is static detail (not physics).
const throttleQuadrant = new ThrottleQuadrant(aircraftGroup);

// Rudder pedals (Phase 6, step 3): floor toe pedals animated from the smoothed
// controlState.rudder (the same yaw input that drives the rudder surface).
const rudderPedals = new RudderPedals(aircraftGroup);

// Pilot seat + cushion (Phase 6, step 4): cushioned seat on the SeatMounts1
// rails at the left front seat position. Static geometry (no physics state),
// so it is not updated in the render loop.
const pilotSeat = new PilotSeat(aircraftGroup);

// Switch panel (Phase 6, step 5): C172P-style electrical switch cluster on the
// right sub-panel (mirror of the throttle console). Static decorative detail —
// FlightModel exposes no electrical state, so it is not updated in the loop.
const switchPanel = new SwitchPanel(aircraftGroup);

// Pilot eye framing for the cockpit camera. The seat-derived anchor places the
// eye at the pilot's seat, but the instrument panel face is centred on the
// aircraft and wide (0.9 m). To frame the whole dashboard, centre the eye
// horizontally on the panel face and pull it back far enough that the panel
// fits inside the camera frustum with margin. Documented framing constants:
const COCKPIT_EYE_AFT_OF_FACE = 0.6;        // metres aft of panel face (frustum fit)
const COCKPIT_EYE_HEIGHT_ABOVE_FACE = 0.02; // eye slightly above panel centre
cockpitCamera.position.set(
  cockpit.face.position.x,
  cockpit.face.position.y + COCKPIT_EYE_HEIGHT_ABOVE_FACE,
  cockpit.face.position.z + COCKPIT_EYE_AFT_OF_FACE
);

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

// ---------------------------------------------------------------------------
// Cockpit view pitch handling (presentation only; physics untouched).
//
// The cockpit camera tracks aircraft yaw and roll rigidly, but aircraft pitch
// is scaled (COCKPIT_PITCH_SCALE) and exponentially smoothed so hard pitch
// inputs do not produce excessive or unstable view motion. A small constant
// look-down offset points the view toward the instrument panel. Documented
// simplification: the cockpit view does not pitch rigidly with the airframe.
// ---------------------------------------------------------------------------
const COCKPIT_PITCH_SCALE = 0.8;      // fraction of aircraft pitch applied
const COCKPIT_LOOK_DOWN_RAD = 0.04;   // ~2.3 deg constant look-down toward panel
const COCKPIT_PITCH_RATE = 8;        // exponential smoothing rate (1/s)
let cockpitPitch = 0;

// ---------------------------------------------------------------------------
// Reusable per-frame temporaries — camera and visual updates must not allocate
// vectors/quaternions each frame (GC pressure). All are module-level.
const _forward = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _chaseOffset = new THREE.Vector3();
const _chaseLook = new THREE.Vector3();
const _pitchFixQuat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _axisX = new THREE.Vector3(1, 0, 0); // aircraft right-wing axis = pitch axis
const _sunOffset = new THREE.Vector3(50, 45, -60);
let _sunLight = null;   // cached directional (shadow) light after first lookup
let _skyNode = null; // cached after first lookup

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
  cockpitPitch = 0;   // reset cockpit pitch smoothing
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

// --- Engine startup controls (discrete keys) ---
// Startup sequence mirrors the C172: master battery -> ignition -> starter.
// These drive the authoritative EngineModel owned by FlightModel (src/engine.js).
function toggleMasterBattery() {
  const eng = model.engine;
  const next = !eng.masterOn;
  eng.setMaster(next);
  hud.toast(next ? "Master battery ON." : "Master battery OFF.", 2);
}

function toggleIgnition() {
  const eng = model.engine;
  if (!eng.masterOn) {
    hud.toast("Ignition requires master battery ON.", 2);
    return;
  }
  const next = !eng.ignitionOn;
  const ok = eng.setIgnition(next);
  hud.toast(ok ? (next ? "Ignition armed." : "Ignition OFF.") : "Ignition failed.", 2);
}

function engageStarter() {
  const eng = model.engine;
  if (eng.isRunning()) {
    hud.toast("Engine already running.", 2);
    return;
  }
  const ok = eng.startEngine();
  if (ok) {
    hud.toast("Starter engaged — cranking...", 2);
  } else {
    hud.toast("Cannot start: check master, ignition, fuel, battery.", 3);
  }
}

// Handle special keys (camera, reset, pause, flaps, engine startup) — discrete presses
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyC") cycleCamera();
  if (e.code === "KeyR") resetFlight();
  if (e.code === "Escape" || e.code === "KeyP") togglePause();
  if (e.code === "KeyM") toggleMasterBattery();
  if (e.code === "KeyI") toggleIgnition();
  if (e.code === "KeyO") engageStarter();
  if (e.code === "KeyF") {
    flapIndex = (flapIndex + 1) % FLAP_SETTINGS.length;
    hud.toast(`Flaps: ${Math.round(FLAP_SETTINGS[flapIndex] * FLAP_MAX_DEG)}\u00b0`, 2);
  }
});

// Fixed-step physics accumulator
const PHYSICS_DT = 1 / 120;
let accumulator = 0;
let lastTime = performance.now();
let frameCount = 0; // dev-only: confirms the animation loop is firing

// Smoothed control state for animating surfaces
const controlState = { aileron: 0, elevator: 0, rudder: 0 };
let gearExtend = 1;

// Flap setting cycle (KeyF): 0° / 15° / 30°. Visual only — aerodynamic coupling
// of flaps is a later-phase concern; physics constants are untouched here.
const FLAP_SETTINGS = [0, 0.5, 1];
const FLAP_MAX_DEG = 30;

// Presentation-only scale factor for propeller animation. True propeller angular
// velocity at rated RPM (~2700 rpm ≈ 283 rad/s) is too fast to render without
// strobing at typical frame rates, so the spin rate is scaled down. The
// authoritative engine RPM still drives the rate proportionally; this scale is
// purely visual and does not affect physics or engine state.
const PROP_VISUAL_SCALE = 0.15;
const FLAP_MAX = (FLAP_MAX_DEG * Math.PI) / 180;
let flapIndex = 0;
let flapDeploy = 0; // eased deployed fraction toward FLAP_SETTINGS[flapIndex]

// Surface deflection limits (radians)
const AILERON_MAX = 0.35;
const ELEVATOR_MAX = 0.3;
const RUDDER_MAX = 0.3;

// Apply a hinge rotation to a control-surface pivot. The pivot stores its
// hinge axis in userData.hingeAxis (pivot-local; see src/controlSurfaces.js).
// The axis is validated before use: missing or non x/y/z axes are reported
// once and the surface is left untouched rather than guessed.
const VALID_HINGE_AXES = new Set(["x", "y", "z"]);
const _hingeAxisWarned = new Set();
function applyHingeRotation(pivot, rad) {
  if (!pivot) return;
  const axis = pivot.userData && pivot.userData.hingeAxis;
  if (!VALID_HINGE_AXES.has(axis)) {
    const role = (pivot.userData && pivot.userData.role) || pivot.name;
    if (!_hingeAxisWarned.has(role)) {
      console.warn(`Control surface '${role}' has invalid hingeAxis '${axis}'; rotation skipped`);
      _hingeAxisWarned.add(role);
    }
    return;
  }
  pivot.rotation[axis] = rad;
}

function updateAircraftVisuals(dt) {
  aircraftGroup.position.copy(model.pos);
  aircraftGroup.quaternion.copy(model.quat);

  // Propeller spin + blur disc opacity driven by the authoritative engine RPM
  // (src/engine.js), not raw throttle. A documented visual scale keeps the spin
  // renderable without strobing; RPM still drives the rate proportionally.
  const spinAxis = parts.propSpinAxis || "z";
  const rpm = model.engine ? model.engine.rpm : 0;
  if (parts.propGroup) {
    const radPerSec = (rpm / 60) * Math.PI * 2 * PROP_VISUAL_SCALE;
    parts.propGroup.rotation[spinAxis] += radPerSec * dt;
  }
  if (parts.blurDisc) {
    const frac = THREE.MathUtils.clamp(rpm / ENGINE_CONFIG.ratedRPM, 0, 1);
    parts.blurDisc.material.opacity = frac * 0.35;
  }

  // Animate control surfaces about hinge pivots (src/controlSurfaces.js).
  // Each pivot rotates about its userData.hingeAxis (pivot-local): pitch
  // surfaces hinge along the span -> z; the rudder hinges along the vertical
  // axis -> y. Measured world-frame deflection (tools/cs_runtime.mjs):
  // +pivot.rotation.z deflects an elevator/aileron trailing edge UP (+Y);
  // +pivot.rotation.y deflects the rudder trailing edge toward the RIGHT wing
  // (+X). Input conventions (src/input.js): pitch +1 = nose up, roll +1 =
  // roll right, yaw +1 = yaw left.
  const input = getFlightInput();
  const smooth = 1 - Math.exp(-8 * dt);
  controlState.aileron += (input.roll - controlState.aileron) * smooth;
  controlState.elevator += (input.pitch - controlState.elevator) * smooth;
  controlState.rudder += (input.yaw - controlState.rudder) * smooth;

  // Nose up: both elevator trailing edges move up. +rotation.z deflects them
  // up, so pitch-up applies a positive hinge rotation.
  const pitchRad = controlState.elevator * ELEVATOR_MAX;
  applyHingeRotation(parts.elevatorLeft, pitchRad);
  applyHingeRotation(parts.elevatorRight, pitchRad);
  // Elevator trim stays static (real trim tabs are fixed)

  // Roll right: left aileron trailing edge up, right aileron trailing edge down
  const rollRad = controlState.aileron * AILERON_MAX;
  applyHingeRotation(parts.aileronL, rollRad);
  applyHingeRotation(parts.aileronR, -rollRad);

  // Yaw left: rudder trailing edge toward the left wing (-X). +rotation.y
  // deflects it right (+X), so yaw-left applies a negative hinge rotation.
  const yawRad = -controlState.rudder * RUDDER_MAX;
  applyHingeRotation(parts.rudder, yawRad);

  // Physical yoke mirrors the same smoothed elevator/aileron values as the
  // control surfaces (rudder pedals arrive in a later Phase 6 step).
  cockpitControls.update(controlState);

  // Throttle lever tracks the live engine power state.
  throttleQuadrant.update(model.throttle);

  // Rudder pedals mirror the smoothed yaw input (left pedal for yaw left).
  rudderPedals.update(controlState);

  // Flaps ease toward the selected setting and deploy downward
  flapDeploy += (FLAP_SETTINGS[flapIndex] - flapDeploy) * (1 - Math.exp(-4 * dt));
  if (parts.flaps) parts.flaps.rotation.y = flapDeploy * FLAP_MAX;

  // Landing gear retract animation (skipped when no gear pivots are present)
  const target = model.grounded ? 1 : 0;
  gearExtend += (target - gearExtend) * (1 - Math.exp(-2 * dt));
  for (const pivot of parts.gearPivots) {
    pivot.rotation.x = (1 - gearExtend) * 1.4; // fold wheels up when retracted
  }

  // Shadow camera follows the aircraft (no per-frame allocations)
  if (!_sunLight) {
    _sunLight = env.group.children.find((c) => c.isDirectionalLight) || null;
  }
  if (_sunLight) {
    _sunLight.position.copy(model.pos).add(_sunOffset);
    _sunLight.target.position.copy(model.pos);
    _sunLight.target.updateMatrixWorld();
  }

  // Sky follows the camera so the dome is always centered (lookup cached)
  if (_skyNode === null) _skyNode = scene.getObjectByName("sky");
  if (_skyNode) _skyNode.position.copy(camera.position);
}

function updateCamera(dt) {
  const mode = CAMERA_MODES[cameraModeIndex];
  // model.forward() returns a shared vector; copy into the reusable temporary
  // instead of cloning (no per-frame allocation).
  _forward.copy(model.forward());

  // Target transform for the current camera mode (reused temporaries)
  if (mode === "cockpit") {
    cockpitCamera.getWorldPosition(_targetPos);
    // Aircraft pitch is the rotation about the aircraft's local X axis. With
    // Euler order "YXZ": y = yaw, x = pitch, z = roll.
    _euler.setFromQuaternion(aircraftGroup.quaternion, "YXZ");
    const aircraftPitch = _euler.x;
    const targetPitch = aircraftPitch * COCKPIT_PITCH_SCALE - COCKPIT_LOOK_DOWN_RAD;
    cockpitPitch += (targetPitch - cockpitPitch) * (1 - Math.exp(-COCKPIT_PITCH_RATE * dt));
    // Replace aircraft pitch with the smoothed cockpit pitch about local X:
    // undo aircraft pitch, apply cockpit pitch (object-local rotation).
    _pitchFixQuat.setFromAxisAngle(_axisX, cockpitPitch - aircraftPitch);
    _targetQuat.copy(aircraftGroup.quaternion).multiply(_pitchFixQuat);
  } else if (mode === "chase") {
    _chaseOffset.copy(chaseOffset).applyQuaternion(model.quat);
    _chaseLook.copy(model.pos).add(_chaseOffset);
    if (!chaseReady) {
      chasePos.copy(_chaseLook);
      chaseReady = true;
    } else {
      chasePos.lerp(_chaseLook, 1 - Math.exp(-5 * dt));
    }
    _targetPos.copy(chasePos);
    _targetQuat.copy(lookAtQuat(_targetPos, _chaseLook.addScaledVector(_forward, 12)));
  } else {
    // Tower view: static position near the airport looking at the aircraft
    _targetPos.set(45, CONFIG.airportElev + 20, 15);
    _targetQuat.copy(lookAtQuat(_targetPos, model.pos));
  }

  // Ease the camera toward the target so mode switches are smooth, not abrupt
  if (!camReady) {
    camPos.copy(_targetPos);
    camQuat.copy(_targetQuat);
    camReady = true;
  } else if (transActive) {
    const ease = smoothstep(transProgress);
    camPos.copy(transFromPos).lerp(_targetPos, ease);
    camQuat.copy(transFromQuat).slerp(_targetQuat, ease);
    transProgress += dt / TRANSITION_TIME;
    if (transProgress >= 1) {
      transActive = false;
      camPos.copy(_targetPos);
      camQuat.copy(_targetQuat);
    }
  } else {
    camPos.copy(_targetPos);
    camQuat.copy(_targetQuat);
  }

  camera.position.copy(camPos);
  camera.quaternion.copy(camQuat);

  hud.update(model, mode);
}

function loop() {
  frameCount++;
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
    cockpit.update(model, frameDt);
  }

  hud.tickToast(frameDt);
  renderer.render(scene, camera);
}

renderer.setAnimationLoop(loop);

// Dev-only debug hook for verification harnesses (tools/). Not gameplay logic;
// exposes live model/cockpit references so harnesses can assert gauge state.
window.__simDebug = {
  model,
  engine: model.engine,
  parts,
  cockpit,
  cockpitControls,
  throttleQuadrant,
  rudderPedals,
  pilotSeat,
  switchPanel,
  renderer,
  scene,
  camera,
  getCameraMode: () => CAMERA_MODES[cameraModeIndex],
  getFrameCount: () => frameCount,
  menuVisible: () => ui.menuVisible(),
  isPaused: () => paused,
};