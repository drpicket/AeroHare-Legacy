// ---------------------------------------------------------------------------
// Physical cockpit controls (Phase 6, step 3: rudder pedals).
//
// Procedural Three.js geometry for a pair of C172P-style toe rudder pedals on
// the cabin floor, parented to the aircraft root frame so it moves with the
// aircraft. Each pedal is animated from the smoothed controlState.rudder value
// (the same yaw input that drives the rudder control surface), so the pedals
// reflect real control position rather than being decorative-only.
//
// Coordinate frame (matches src/cockpitControls.js / src/throttleQuadrant.js):
//   nose = local -Z, right wing = +X, up = +Y, metres.
//
// Animation sign convention (verified against src/main.js yaw handling):
//   yaw +1 (yaw LEFT, KeyQ) -> pilot presses the LEFT pedal.
//   yaw -1 (yaw RIGHT)      -> pilot presses the RIGHT pedal.
//   A pressed pedal tilts its plate about the base hinge so the top edge moves
//   aft (+Z, toward the pilot): pivot.rotation.x is POSITIVE for the pressed
//   pedal. The unpressed pedal stays neutral (rotation.x = 0).
//
// Documented simplification: pedals are toe-operated plates hinged at the floor;
// the visual travel (PEDAL_MAX) is smaller than the rudder surface deflection
// maximum (RUDDER_MAX = 0.3 rad) so the pedals read as a believable cockpit
// input rather than a full surface angle.
// ---------------------------------------------------------------------------

import * as THREE from "three";

// Floor reference: seat rails sit ~0.6 m below the cockpit eye (eye y = 0.13),
// so the cabin floor is at y ≈ -0.47. Pedal pivots sit on the floor.
const PEDAL_BASE_Y = -0.47;

// Pedal placement: on the floor, forward of the pilot eye (eye z = 0.275) and
// just aft of the instrument panel face (z = -0.325), so they sit under the
// panel in the lower cockpit view without occluding the gauge atlas. Horizontally
// offset left/right of the panel centre (FACE_X = 0.005).
const PEDAL_Z = -0.30;
const PEDAL_X_OFFSET = 0.15;   // left pedal at FACE_X - offset, right at +offset
const FACE_X = 0.005;

// Pedal plate dimensions (metres). Plate stands up (+Y) from the floor pivot.
const PEDAL_HEIGHT = 0.30;     // top reaches y ≈ -0.17, inside lower viewport
const PEDAL_WIDTH  = 0.12;
const PEDAL_DEPTH  = 0.04;

// Pedal travel. Pressed pedal tilts the plate aft (+Z) toward the pilot.
const PEDAL_MAX = 0.20;        // rad (~11.5 deg), smaller than RUDDER_MAX

export class RudderPedals {
  constructor(aircraftGroup) {
    this.group = aircraftGroup;

    // Materials: dark charcoal pedal plates, metal hinge pins.
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x2b2b30, roughness: 0.55, metalness: 0.15,
    });
    const hingeMat = new THREE.MeshStandardMaterial({
      color: 0x55565c, roughness: 0.4, metalness: 0.5,
    });

    // Build left and right pedal pivots. Each pivot rotates about local X
    // (fore/aft plate travel); the plate mesh extends up (+Y) from the pivot.
    this.leftPivot = this._buildPedal(aircraftGroup, plateMat, hingeMat, -1);
    this.rightPivot = this._buildPedal(aircraftGroup, plateMat, hingeMat, +1);
  }

  _buildPedal(aircraftGroup, plateMat, hingeMat, side) {
    const x = FACE_X + side * PEDAL_X_OFFSET;
    const pivot = new THREE.Object3D();
    pivot.name = side < 0 ? "rudder_pedal_left_pivot" : "rudder_pedal_right_pivot";
    pivot.position.set(x, PEDAL_BASE_Y, PEDAL_Z);
    aircraftGroup.add(pivot);

    // Pedal plate standing up from the pivot.
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(PEDAL_WIDTH, PEDAL_HEIGHT, PEDAL_DEPTH),
      plateMat
    );
    plate.name = side < 0 ? "rudder_pedal_left_plate" : "rudder_pedal_right_plate";
    plate.position.set(0, PEDAL_HEIGHT / 2, 0);
    pivot.add(plate);

    // Hinge pin at the base (horizontal along X) so the pedal reads as anchored.
    const hinge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, PEDAL_WIDTH, 16),
      hingeMat
    );
    hinge.name = side < 0 ? "rudder_pedal_left_hinge" : "rudder_pedal_right_hinge";
    hinge.rotation.z = Math.PI / 2; // cylinder axis default +Y -> align along X
    hinge.position.set(0, 0.012, 0);
    pivot.add(hinge);

    // Interior geometry: no shadow casting to avoid shadow-map artefacts.
    for (const m of [plate, hinge]) {
      m.castShadow = false;
      m.receiveShadow = false;
    }

    return pivot;
  }

  // Drive the pedals from the smoothed control state. rudder is in [-1, 1]:
  // yaw +1 (left) presses the left pedal, yaw -1 (right) presses the right.
  update(controlState) {
    const r = controlState.rudder;
    // Press amounts are non-negative halves of the smoothed yaw input.
    const leftPress = Math.max(0, r);
    const rightPress = Math.max(0, -r);
    // Pressed pedal tilts its plate aft (+Z) toward the pilot -> +rotation.x.
    this.leftPivot.rotation.x = leftPress * PEDAL_MAX;
    this.rightPivot.rotation.x = rightPress * PEDAL_MAX;
  }
}