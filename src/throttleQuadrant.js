// ---------------------------------------------------------------------------
// Physical cockpit controls (Phase 6, step 2: throttle quadrant + mixture).
//
// Procedural Three.js geometry for a C172P-style throttle console on the left
// sub-panel, parented to the aircraft root frame so it moves with the aircraft.
// The throttle lever translates fore/aft along Z from the live model.throttle
// value (0..1), so it reflects real engine power state rather than being
// decorative-only.
//
// Coordinate frame (matches src/cockpitControls.js / src/aircraftAssetLoader.js):
//   nose = local -Z, right wing = +X, up = +Y, metres.
//
// Animation sign convention:
//   throttle 1 (full power) -> lever pushed FORWARD -> lever.position.z is
//   NEGATIVE (toward the nose). throttle 0 (idle) -> lever aft (+Z).
//
// Documented simplification: the mixture control knob is static visual detail.
// The FlightModel has no mixture state (src/physics.js exposes only throttle),
// so mixture is NOT physics-coupled here; it is labelled detail only and must
// not be presented as a functional control. This is documented per project
// physics rules (no silent aerodynamic/engine constant changes).
// ---------------------------------------------------------------------------

import * as THREE from "three";

// Console placement: left sub-panel, below the instrument panel face centre
// (panel face centre is (0.005, 0.11, -0.325)). Placed aft of the panel face
// (toward the pilot) and low so it sits in the lower-left cockpit view without
// occluding the gauge atlas. The console body top stays below the lowest panel
// interior ray height, and the lever shaft is horizontally offset from the
// panel ray paths, so panel raycasts still hit cockpit_panel_face.
const CONSOLE_X = -0.33;   // left of centre, inside viewport margin
const CONSOLE_Y = -0.03;   // below panel centre (0.11); body top < panel rays
const CONSOLE_Z = -0.24;   // aft of panel face (-0.325), toward pilot

// Console box dimensions (metres).
const CONSOLE_W = 0.18;
const CONSOLE_H = 0.09;
const CONSOLE_D = 0.14;

// Throttle lever travel along Z, relative to the console centre.
// Idle is aft (+Z), full power is forward (-Z). Travel magnitude ~0.05 m.
const LEVER_IDLE_OFFSET = 0.05;   // +Z at throttle 0
const LEVER_FULL_OFFSET = -0.05;  // -Z at throttle 1

// Lever geometry (short shaft so the knob stays clear of panel ray heights).
const SHAFT_LENGTH = 0.06;
const SHAFT_RADIUS = 0.012;
const KNOB_RADIUS = 0.02;

// Mixture knob (static detail, not physics-driven).
const MIXTURE_RADIUS = 0.018;
const MIXTURE_DEPTH = 0.02;

export class ThrottleQuadrant {
  constructor(aircraftGroup) {
    this.group = aircraftGroup;

    // Materials: dark charcoal console plastic, metal lever shaft, black knob,
    // amber mixture knob for legibility.
    const consoleMat = new THREE.MeshStandardMaterial({
      color: 0x2b2b30, roughness: 0.55, metalness: 0.15,
    });
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x55565c, roughness: 0.4, metalness: 0.5,
    });
    const knobMat = new THREE.MeshStandardMaterial({
      color: 0x1c1c20, roughness: 0.8, metalness: 0.0,
    });
    const mixtureMat = new THREE.MeshStandardMaterial({
      color: 0xb08030, roughness: 0.5, metalness: 0.3,
    });

    // Console group anchored in the aircraft frame.
    this.console = new THREE.Group();
    this.console.name = "throttle_console";
    this.console.position.set(CONSOLE_X, CONSOLE_Y, CONSOLE_Z);
    aircraftGroup.add(this.console);

    // Console body.
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(CONSOLE_W, CONSOLE_H, CONSOLE_D),
      consoleMat
    );
    body.name = "throttle_console_body";
    this.console.add(body);

    // Throttle lever group. Translates along Z from model.throttle.
    this.lever = new THREE.Group();
    this.lever.name = "throttle_lever";
    this.lever.position.set(0, CONSOLE_H / 2, LEVER_IDLE_OFFSET);
    this.console.add(this.lever);

    // Lever shaft extends up (+Y) from the console top.
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 16),
      shaftMat
    );
    shaft.name = "throttle_lever_shaft";
    shaft.position.set(0, SHAFT_LENGTH / 2, 0);
    this.lever.add(shaft);

    // Knob at the shaft top.
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(KNOB_RADIUS, 16, 12),
      knobMat
    );
    knob.name = "throttle_lever_knob";
    knob.position.set(0, SHAFT_LENGTH + KNOB_RADIUS, 0);
    this.lever.add(knob);

    // Mixture control knob: static detail on the console's right side.
    // Not physics-driven (see header note). Cylinder axis default +Y; rotate
    // about X by pi/2 to face the pilot along +Z.
    const mixture = new THREE.Mesh(
      new THREE.CylinderGeometry(MIXTURE_RADIUS, MIXTURE_RADIUS, MIXTURE_DEPTH, 16),
      mixtureMat
    );
    mixture.name = "mixture_knob";
    mixture.rotation.x = Math.PI / 2;
    mixture.position.set(CONSOLE_W / 2 - MIXTURE_RADIUS, CONSOLE_H / 2, 0);
    this.console.add(mixture);

    // Interior geometry: no shadow casting to avoid shadow-map artefacts.
    for (const m of [body, shaft, knob, mixture]) {
      m.castShadow = false;
      m.receiveShadow = false;
    }
  }

  // Drive the lever from the live throttle value in [0, 1].
  update(throttle) {
    const t = THREE.MathUtils.clamp(throttle, 0, 1);
    // Idle aft (+Z), full power forward (-Z): interpolate the Z offset.
    this.lever.position.z =
      LEVER_IDLE_OFFSET + t * (LEVER_FULL_OFFSET - LEVER_IDLE_OFFSET);
  }
}