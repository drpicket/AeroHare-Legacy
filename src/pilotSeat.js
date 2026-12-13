// ---------------------------------------------------------------------------
// Pilot seat + cushion (Phase 6, step 4).
//
// Procedural Three.js geometry for a cushioned C172P-style pilot seat at the
// left front seat position, parented to the aircraft root frame so it moves
// with the aircraft. The seat is static visual detail: FlightModel exposes no
// seat/trim state (src/physics.js exposes only throttle and control inputs),
// so there is no update() animation — placement and headroom are verified
// against the cockpit eye instead.
//
// Coordinate frame (matches src/cockpitControls.js / src/throttleQuadrant.js):
//   nose = local -Z, right wing = +X, up = +Y, metres.
//
// Placement derivation (tools/seat_bbox_probe.mjs world-space probe at spawn,
// aircraft origin ≈ (0, 19.10, 150.0)):
//   SeatMounts1 (left seat) world bbox: x [-0.374, -0.104], y [18.407, 18.582],
//   z [149.850, 150.284] -> aircraft-local rail top y = -0.518, centre
//   x = -0.239, centre z = 0.067. The cushion sits on those rails; the pilot
//   eye (cockpit camera) is at local (0.005, 0.13, 0.275), so the cushion top
//   (-0.418) and headrest top (~0.078) stay below the eye: the seat never
//   occludes the forward cockpit view. The backrest leans aft (+Z), placing
//   its top behind the eye (z ≈ 0.36 > 0.275).
//
// Documented simplification: cushion/backrest/headrest are box primitives in
// fabric materials; seat-slider rails are NOT duplicated because the loaded
// GLB already provides SeatMounts geometry.
// ---------------------------------------------------------------------------

import * as THREE from "three";

// Seat placement derived from SeatMounts1 (left front seat) probe data.
const SEAT_CENTER_X = -0.239;  // SeatMounts1 centre x
const RAIL_TOP_Y    = -0.518;  // SeatMounts1 bbox max y (rail top)
const SEAT_CENTER_Z = 0.067;   // SeatMounts1 centre z

// Cushion dimensions (metres). Sits on the seat rails.
const CUSHION_W = 0.30;
const CUSHION_H = 0.10;
const CUSHION_D = 0.45;

// Backrest: rises from the cushion's aft edge, tilted slightly aft so the top
// leans toward +Z (behind the pilot eye at z = 0.275). Positive rotation.x
// about the base pivot tilts the top aft.
const BACKREST_TILT = 0.12;    // rad (~6.9 deg) aft lean
const BACKREST_W = 0.30;
const BACKREST_H = 0.50;
const BACKREST_D = 0.08;

// Headrest on top of the backrest (kept below the eye: top ≈ 0.078 < 0.13).
const HEADREST_W = 0.26;
const HEADREST_H = 0.10;
const HEADREST_D = 0.07;

export class PilotSeat {
  constructor(aircraftGroup) {
    this.group = aircraftGroup;

    // Materials: dark grey fabric cushion/backrest, slightly darker headrest.
    const cushionMat = new THREE.MeshStandardMaterial({
      color: 0x3a3a42, roughness: 0.9, metalness: 0.0,
    });
    const backrestMat = new THREE.MeshStandardMaterial({
      color: 0x32323a, roughness: 0.9, metalness: 0.0,
    });
    const headrestMat = new THREE.MeshStandardMaterial({
      color: 0x2a2a32, roughness: 0.9, metalness: 0.0,
    });

    // Seat group anchored in the aircraft frame at the SeatMounts1 rails.
    this.seat = new THREE.Group();
    this.seat.name = "pilot_seat_group";
    this.seat.position.set(SEAT_CENTER_X, RAIL_TOP_Y, SEAT_CENTER_Z);
    aircraftGroup.add(this.seat);

    // Cushion sits on the rails: centre half a cushion height above rail top.
    const cushion = new THREE.Mesh(
      new THREE.BoxGeometry(CUSHION_W, CUSHION_H, CUSHION_D),
      cushionMat
    );
    cushion.name = "pilot_seat_cushion";
    cushion.position.set(0, CUSHION_H / 2, 0);
    this.seat.add(cushion);
    this.cushion = cushion;

    // Backrest pivot at the cushion's aft edge; tilts about local X.
    this.backrestPivot = new THREE.Object3D();
    this.backrestPivot.name = "pilot_seat_backrest_pivot";
    this.backrestPivot.position.set(0, 0, CUSHION_D / 2);
    this.backrestPivot.rotation.x = BACKREST_TILT; // lean aft (+Z)
    this.seat.add(this.backrestPivot);

    const backrest = new THREE.Mesh(
      new THREE.BoxGeometry(BACKREST_W, BACKREST_H, BACKREST_D),
      backrestMat
    );
    backrest.name = "pilot_seat_backrest";
    backrest.position.set(0, BACKREST_H / 2, 0);
    this.backrestPivot.add(backrest);
    this.backrest = backrest;

    // Headrest at the top of the backrest.
    const headrest = new THREE.Mesh(
      new THREE.BoxGeometry(HEADREST_W, HEADREST_H, HEADREST_D),
      headrestMat
    );
    headrest.name = "pilot_seat_headrest";
    headrest.position.set(0, BACKREST_H + HEADREST_H / 2, 0);
    this.backrestPivot.add(headrest);
    this.headrest = headrest;

    // Interior geometry: no shadow casting to avoid shadow-map artefacts.
    for (const m of [cushion, backrest, headrest]) {
      m.castShadow = false;
      m.receiveShadow = false;
    }
  }
}