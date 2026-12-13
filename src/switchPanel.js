// ---------------------------------------------------------------------------
// Physical cockpit switches (Phase 6, step 5).
//
// Procedural Three.js geometry for a C172P-style electrical switch cluster on
// the right sub-panel (mirror of the throttle console placement), parented to
// the aircraft root frame so it moves with the aircraft.
//
// Coordinate frame (matches src/throttleQuadrant.js / src/cockpitControls.js):
//   nose = local -Z, right wing = +X, up = +Y, metres.
//
// Documented simplification: FlightModel exposes no electrical state
// (src/physics.js exposes only throttle and control inputs), so the switches
// are labelled visual detail, NOT physics-coupled. Toggle bat positions are
// static: even-index bats lean aft (+Z rotation.x positive = OFF), odd-index
// bats lean forward (-Z = ON). This is decorative detail and must not be
// presented as a functional control (per project physics rules).
//
// Placement derivation: throttle console occupies the left sub-panel at
// x = -0.33; this cluster mirrors it on the right at x = +0.33, same y/z so
// it sits in the lower-right cockpit view. The panel body top stays below the
// lowest panel interior ray height and the bats are horizontally offset from
// the panel ray paths, so panel raycasts still hit cockpit_panel_face.
// ---------------------------------------------------------------------------

import * as THREE from "three";

// Panel placement: right sub-panel, mirror of the throttle console.
const PANEL_X = 0.33;    // right of centre (throttle console is at -0.33)
const PANEL_Y = -0.03;   // below panel centre (0.11); body top < panel rays
const PANEL_Z = -0.24;   // aft of panel face (-0.325), toward pilot

// Panel body dimensions (metres).
const PANEL_W = 0.18;
const PANEL_H = 0.09;
const PANEL_D = 0.14;

// Toggle switch grid: 2 rows (fore/aft) x 3 columns (left/right).
const COL_SPACING = 0.05;   // column spacing along X
const ROW_SPACING = 0.05;   // row spacing along Z
const SWITCH_COUNT = 6;

// Bat handle geometry: thin cylinder shaft + small cap sphere.
const BAT_LENGTH = 0.03;
const BAT_RADIUS = 0.004;
const CAP_RADIUS = 0.006;

// Bat tilt magnitude (rad). Even index leans aft (+rotation.x = OFF),
// odd index leans forward (-rotation.x = ON).
const BAT_TILT = 0.25;

export class SwitchPanel {
  constructor(aircraftGroup) {
    this.group = aircraftGroup;

    // Materials: charcoal panel plastic, black bat handles, silver caps.
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0x2b2b30, roughness: 0.55, metalness: 0.15,
    });
    const batMat = new THREE.MeshStandardMaterial({
      color: 0x1c1c20, roughness: 0.8, metalness: 0.0,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x888a90, roughness: 0.4, metalness: 0.5,
    });

    // Panel group anchored in the aircraft frame.
    this.panel = new THREE.Group();
    this.panel.name = "switch_panel";
    this.panel.position.set(PANEL_X, PANEL_Y, PANEL_Z);
    aircraftGroup.add(this.panel);

    // Panel body.
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(PANEL_W, PANEL_H, PANEL_D),
      panelMat
    );
    body.name = "switch_panel_body";
    this.panel.add(body);

    // Toggle switches on the panel top surface.
    this.toggles = [];
    const meshes = [body];
    const topY = PANEL_H / 2; // panel top relative to panel centre
    for (let i = 0; i < SWITCH_COUNT; i++) {
      const col = i % 3;              // 0..2 left->right
      const row = Math.floor(i / 3);  // 0..1 fore->aft
      const x = (col - 1) * COL_SPACING;
      const z = (row - 0.5) * ROW_SPACING;

      const toggle = new THREE.Group();
      toggle.name = `switch_toggle_${i}`;
      toggle.position.set(x, topY, z);
      this.panel.add(toggle);

      // Bat tilt: even index aft (+OFF), odd index forward (-ON).
      const sign = i % 2 === 0 ? 1 : -1;
      toggle.rotation.x = sign * BAT_TILT;

      // Bat shaft extends up (+Y) from the toggle base; tilt about X.
      const bat = new THREE.Mesh(
        new THREE.CylinderGeometry(BAT_RADIUS, BAT_RADIUS, BAT_LENGTH, 12),
        batMat
      );
      bat.name = `switch_bat_${i}`;
      bat.position.set(0, BAT_LENGTH / 2, 0);
      toggle.add(bat);

      // Cap sphere at the shaft top.
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(CAP_RADIUS, 12, 8),
        capMat
      );
      cap.name = `switch_cap_${i}`;
      cap.position.set(0, BAT_LENGTH + CAP_RADIUS, 0);
      toggle.add(cap);

      meshes.push(bat, cap);
      this.toggles.push(toggle);
    }

    // Interior geometry: no shadow casting to avoid shadow-map artefacts.
    for (const m of meshes) {
      m.castShadow = false;
      m.receiveShadow = false;
    }
  }
}