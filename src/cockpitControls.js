// ---------------------------------------------------------------------------
// Physical cockpit controls (Phase 6, step 1: control yoke + column).
//
// Procedural Three.js geometry for a C172P-style control yoke and column,
// parented to the aircraft root frame so it moves with the aircraft. The
// yoke is animated from the smoothed control state (the same elevator/
// aileron values that drive the control surfaces), so it reflects real
// control position rather than being decorative-only.
//
// Coordinate frame (matches src/aircraftAssetLoader.js):
//   nose = local -Z, right wing = +X, up = +Y, metres.
//
// Animation sign conventions (verified against src/physics.js and the
// control-surface hinge conventions in src/main.js):
//   pitch +1 (nose up)  -> pull yoke back -> column top moves aft (+Z)
//                         -> pivot.rotation.x is POSITIVE.
//   roll  +1 (roll right) -> pilot turns yoke clockwise (viewed from the
//                         pilot, looking along -Z) -> assembly.rotation.z
//                         is NEGATIVE. This matches physics.js where a right
//                         roll produces a negative body-axis z rate.
//
// Documented simplification: the cockpit eye is horizontally centred on the
// instrument panel (Phase 5 framing fix), so the yoke column is also centred
// on x = FACE_X rather than offset to the left pilot seat. This keeps the
// cockpit view symmetric and avoids an off-centre yoke in frame.
// ---------------------------------------------------------------------------

import * as THREE from "three";

// Column pivot: near the floor / forward bulkhead, below the panel face and
// forward of the pilot eye. Floor (seat rails) sits ~0.6 m below the eye, so
// the pivot is placed slightly above the floor.
const YOKE_PIVOT_X = 0.005;   // centred on panel face / eye (see note above)
const YOKE_PIVOT_Y = -0.50;   // just above the cabin floor
const YOKE_PIVOT_Z = -0.10;   // aft of the panel face, forward of the eye

const SHAFT_LENGTH = 0.48;    // metres, column shaft length (C172P ~0.5 m)
const SHAFT_RADIUS = 0.02;

// Yoke travel. Real C172 yoke travel is modest (~10 deg); these are smaller
// than the control-surface deflection maxima (ELEVATOR_MAX = 0.3 rad) so the
// yoke reads as a believable cockpit input rather than a full surface angle.
const YOKE_PITCH_MAX = 0.15;  // rad (~8.6 deg) fore/aft column travel
const YOKE_ROLL_MAX  = 0.13;  // rad (~7.4 deg) yoke rotation

// Yoke assembly dimensions (local to the assembly group at the shaft top).
const HUB_RADIUS = 0.045;
const HUB_DEPTH  = 0.06;
const ARM_LENGTH = 0.14;      // each arm extends outward along +/-X
const ARM_THICK  = 0.035;
const GRIP_LENGTH = 0.12;     // grips angle aft (+Z) toward the pilot
const GRIP_RADIUS = 0.022;

export class CockpitControls {
  constructor(aircraftGroup) {
    this.group = aircraftGroup;

    // Materials: dark charcoal plastic for column/arms, rubber grips, metal hub.
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x2b2b30, roughness: 0.55, metalness: 0.15,
    });
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0x55565c, roughness: 0.4, metalness: 0.5,
    });
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x1c1c20, roughness: 0.8, metalness: 0.0,
    });

    // Column pivot group. Pitch rotates this about local X (fore/aft travel).
    this.pivot = new THREE.Object3D();
    this.pivot.name = "yoke_pivot";
    this.pivot.position.set(YOKE_PIVOT_X, YOKE_PIVOT_Y, YOKE_PIVOT_Z);
    aircraftGroup.add(this.pivot);

    // Column shaft extends up (+Y) from the pivot.
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 16),
      shaftMat
    );
    shaft.name = "column_shaft";
    shaft.position.set(0, SHAFT_LENGTH / 2, 0);
    this.pivot.add(shaft);

    // Small base boot at the pivot so the column reads as anchored.
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, 0.05, 16),
      shaftMat
    );
    base.name = "column_base";
    base.position.set(0, 0.025, 0);
    this.pivot.add(base);

    // Yoke assembly group at the shaft top. Roll spins this about local Z.
    this.assembly = new THREE.Group();
    this.assembly.name = "yoke_assembly";
    this.assembly.position.set(0, SHAFT_LENGTH, 0);
    this.pivot.add(this.assembly);

    // Hub faces the pilot (+Z axis). CylinderGeometry default axis is +Y, so
    // rotate about X by pi/2 to point along +Z.
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS, HUB_DEPTH, 24),
      hubMat
    );
    hub.name = "yoke_hub";
    hub.rotation.x = Math.PI / 2;
    this.assembly.add(hub);

    // Two arms extending outward along +/-X from the hub.
    const armGeo = new THREE.BoxGeometry(ARM_LENGTH, ARM_THICK, ARM_THICK);
    const armOffset = HUB_RADIUS + ARM_LENGTH / 2;
    const leftArm = new THREE.Mesh(armGeo, shaftMat);
    leftArm.name = "yoke_arm_left";
    leftArm.position.set(-armOffset, 0, 0);
    this.assembly.add(leftArm);
    const rightArm = new THREE.Mesh(armGeo, shaftMat);
    rightArm.name = "yoke_arm_right";
    rightArm.position.set(armOffset, 0, 0);
    this.assembly.add(rightArm);

    // Grips at the outer arm ends, angled aft (+Z) toward the pilot.
    const gripGeo = new THREE.CylinderGeometry(GRIP_RADIUS, GRIP_RADIUS, GRIP_LENGTH, 16);
    const gripOffset = armOffset + ARM_LENGTH / 2;
    const leftGrip = new THREE.Mesh(gripGeo, gripMat);
    leftGrip.name = "grip_left";
    leftGrip.rotation.x = Math.PI / 2;
    leftGrip.position.set(-gripOffset, 0, GRIP_LENGTH / 2);
    this.assembly.add(leftGrip);
    const rightGrip = new THREE.Mesh(gripGeo, gripMat);
    rightGrip.name = "grip_right";
    rightGrip.rotation.x = Math.PI / 2;
    rightGrip.position.set(gripOffset, 0, GRIP_LENGTH / 2);
    this.assembly.add(rightGrip);

    // Interior geometry: no shadow casting to avoid shadow-map artefacts.
    for (const m of [shaft, base, hub, leftArm, rightArm, leftGrip, rightGrip]) {
      m.castShadow = false;
      m.receiveShadow = false;
    }
  }

  // Drive the yoke from the smoothed control state. elevator/aileron are in
  // [-1, 1] and already lag the raw input (rate 8/s in main.js).
  update(controlState) {
    // Pitch: pull back (nose up) moves the column top aft (+Z) -> +rotation.x.
    this.pivot.rotation.x = controlState.elevator * YOKE_PITCH_MAX;
    // Roll: roll right turns the yoke clockwise viewed from the pilot -> -rotation.z.
    this.assembly.rotation.z = -controlState.aileron * YOKE_ROLL_MAX;
  }
}