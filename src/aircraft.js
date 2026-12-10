import * as THREE from "three";
import { AircraftAssetLoader } from "./aircraftAssetLoader.js";

// ---------------------------------------------------------------------------
// Aircraft visual module. Visual model is kept SEPARATE from flight physics
// (physics.js) and control systems (input.js). This module only builds/loads
// the visual representation and exposes animated part references.
//
// IMPORTANT: buildAircraftPlaceholder() below is a NON-PRODUCTION placeholder.
// It is NOT a production-quality aircraft model. A proper, properly licensed
// GLB/GLTF model must be sourced or modeled before this is production quality.
// See aircraftAssetLoader.js for the asset-loading system and the coordinate
// system (nose along local -Z, right wing +X, up +Y, meters).
// ---------------------------------------------------------------------------

const loader = new AircraftAssetLoader();

// Load an aircraft model from the asset registry. Returns the loaded scene
// plus resolved animated parts, or a placeholder result when no production
// asset exists.
export async function loadAircraft(modelId = "cessna172", quality = "high") {
  const result = await loader.load(modelId, quality);
  if (!result.ok) {
    // No production asset available — return placeholder marker.
    return { ...buildAircraftPlaceholder(), placeholder: true, reason: result.reason };
  }
  // Normalize the loader's resolved role nodes into the animation schema that
  // main.js consumes (propGroup, blurDisc, gearPivots). Roles absent in the GLB
  // (blur disc, gear-retract pivots) are left null/empty so the visual updater
  // skips them instead of throwing and killing the render loop. The raw loader
  // roles are spread in so the runtime harness (which reads propeller/gearNose)
  // keeps working.
  const parts = {
    ...result.parts,
    propGroup: result.parts.propeller || null,
    blurDisc: null, // GLB has no blur-disc mesh; opacity animation is skipped
    gearPivots: [], // static wheels — no retract pivot animation available
    // Engine crankshaft axis for propeller spin. After the orientation
    // permutation the crankshaft (source +X) maps to world +Z (forward), so the
    // propeller node spins about its local X axis. Placeholder spins about Z.
    propSpinAxis: "x",
  };

  return {
    group: result.root,
    parts,
    cockpitAnchor: result.cockpitAnchor,
    animations: result.animations,
    placeholder: false,
  };
}

// ---------------------------------------------------------------------------
// NON-PRODUCTION PLACEHOLDER — primitive shapes only.
// This is NOT a production-quality aircraft model. It exists so the simulator
// runs while a proper GLB asset is unavailable. Do not present this as
// finished work. Replace with a properly licensed GLB via loadAircraft().
// ---------------------------------------------------------------------------
export function buildAircraftPlaceholder() {
  const group = new THREE.Group();
  group.name = "aircraft_placeholder";
  group.userData.placeholder = true;

  const bodyMat  = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.45, metalness: 0.2 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x2a6db5, roughness: 0.45, metalness: 0.25 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xd95a1f, roughness: 0.45, metalness: 0.25 });
  const darkMat  = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x88c4e8, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.55 });

  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.6, 6.2, 10, 20), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.set(0, 0, 0.4);
  fuselage.castShadow = true;
  group.add(fuselage);

  const cowl = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), bodyMat);
  cowl.scale.set(1, 0.9, 1.2);
  cowl.position.set(0, 0.05, -3.4);
  cowl.castShadow = true;
  group.add(cowl);

  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 12), darkMat);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.set(0, 0, -3.95);
  group.add(spinner);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.1), glassMat);
  windshield.position.set(0, 0.35, -2.4);
  windshield.rotation.x = 0.2;
  group.add(windshield);

  const sideWinGeo = new THREE.BoxGeometry(0.05, 0.55, 0.9);
  const winL = new THREE.Mesh(sideWinGeo, glassMat);
  winL.position.set(-0.58, 0.25, -1.2);
  group.add(winL);
  const winR = new THREE.Mesh(sideWinGeo, glassMat);
  winR.position.set(0.58, 0.25, -1.2);
  group.add(winR);

  const stripeGeo = new THREE.BoxGeometry(0.06, 0.12, 5.4);
  const stripeL = new THREE.Mesh(stripeGeo, stripeMat);
  stripeL.position.set(-0.6, 0.1, 0.2);
  group.add(stripeL);
  const stripeR = new THREE.Mesh(stripeGeo, stripeMat);
  stripeR.position.set(0.6, 0.1, 0.2);
  group.add(stripeR);

  const accentGeo = new THREE.BoxGeometry(0.06, 0.06, 5.4);
  const accentL = new THREE.Mesh(accentGeo, accentMat);
  accentL.position.set(-0.6, 0.24, 0.2);
  group.add(accentL);
  const accentR = new THREE.Mesh(accentGeo, accentMat);
  accentR.position.set(0.6, 0.24, 0.2);
  group.add(accentR);

  const wingGeo = new THREE.BoxGeometry(5.6, 0.12, 1.7);
  const wingL = new THREE.Mesh(wingGeo, bodyMat);
  wingL.position.set(-2.8, 0.62, -0.4);
  wingL.rotation.z = 0.06;
  wingL.castShadow = true;
  group.add(wingL);
  const wingR = new THREE.Mesh(wingGeo, bodyMat);
  wingR.position.set(2.8, 0.62, -0.4);
  wingR.rotation.z = -0.06;
  wingR.castShadow = true;
  group.add(wingR);

  const strutGeo = new THREE.BoxGeometry(0.08, 0.55, 0.08);
  const strutL = new THREE.Mesh(strutGeo, stripeMat);
  strutL.position.set(-1.5, 0.35, -0.4);
  strutL.rotation.z = 0.25;
  group.add(strutL);
  const strutR = new THREE.Mesh(strutGeo, stripeMat);
  strutR.position.set(1.5, 0.35, -0.4);
  strutR.rotation.z = -0.25;
  group.add(strutR);

  const aileronGeo = new THREE.BoxGeometry(1.8, 0.1, 0.5);
  const aileronL = new THREE.Mesh(aileronGeo, stripeMat);
  aileronL.position.set(-3.5, 0.62, 0.45);
  aileronL.castShadow = true;
  group.add(aileronL);
  const aileronR = new THREE.Mesh(aileronGeo, stripeMat);
  aileronR.position.set(3.5, 0.62, 0.45);
  aileronR.castShadow = true;
  group.add(aileronR);

  const elevator = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 1.2), bodyMat);
  elevator.position.set(0, 0.3, 3.4);
  elevator.castShadow = true;
  group.add(elevator);

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 1.5), stripeMat);
  fin.position.set(0, 0.9, 3.4);
  fin.castShadow = true;
  group.add(fin);

  const finAccent = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.3, 1.5), accentMat);
  finAccent.position.set(0, 1.55, 3.4);
  group.add(finAccent);

  const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.55), stripeMat);
  rudder.position.set(0, 0.9, 4.25);
  rudder.castShadow = true;
  group.add(rudder);

  const propGroup = new THREE.Group();
  propGroup.position.set(0, 0, -3.95);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 12), darkMat);
  hub.rotation.x = Math.PI / 2;
  propGroup.add(hub);

  const bladeGeo = new THREE.BoxGeometry(0.12, 1.5, 0.06);
  const blade = new THREE.Mesh(bladeGeo, darkMat);
  blade.position.y = 0.75;
  propGroup.add(blade);
  const blade2 = new THREE.Mesh(bladeGeo, darkMat);
  blade2.position.y = -0.75;
  propGroup.add(blade2);

  const blur = new THREE.Mesh(
    new THREE.CircleGeometry(1.5, 24),
    new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0, side: THREE.DoubleSide })
  );
  blur.position.z = -0.02;
  propGroup.add(blur);

  group.add(propGroup);

  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 12);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
  const gearStrutMat = new THREE.MeshStandardMaterial({ color: 0x999999, roughness: 0.5, metalness:0.6 });

  function makeGear(x, z) {
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.4, z);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 8), gearStrutMat);
    strut.position.y = -0.35;
    pivot.add(strut);
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.y = -0.7;
    wheel.castShadow = true;
    pivot.add(wheel);
    return pivot;
  }

  const gearL = makeGear(-1.5, -0.2);
  const gearR = makeGear(1.5, -0.2);
  const gearNose = makeGear(0, -2.6);
  group.add(gearL, gearR, gearNose);

  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(0, 0.55, -1.6);
  group.add(cockpitAnchor);

  const parts = {
    propGroup,
    blurDisc: blur,
    aileronL,
    aileronR,
    elevator,
    rudder,
    gearPivots: [gearL, gearR, gearNose],
    cockpitAnchor,
  };

  return { group, parts, cockpitAnchor };
}

// Legacy synchronous build (kept for compatibility; returns placeholder).
export function buildAircraft() {
  return buildAircraftPlaceholder();
}