// Bug-fix regression tests for the P3 fixes in aircraftAssetLoader.js.
// Covers: case-insensitive part resolution, cockpit fallback positioning,
// and scale validation. Run: node test_bugs.mjs
import * as THREE from "three";
import { AircraftAssetLoader } from "../../src/aircraftAssetLoader.js";

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} — ${name}`);
  if (!cond) failures++;
}

const loader = new AircraftAssetLoader();

// --- 1. Case-insensitive aircraft part resolution ---
const scene = new THREE.Group();
const prop = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
prop.name = "Propeller";
const ailL = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
ailL.name = "AILERON_LEFT";
const ailR = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
ailR.name = "aileron_right";
const gearN = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
gearN.name = "Gear_Nose";
scene.add(prop, ailL, ailR, gearN);

const found = loader._findParts(scene, {
  propeller: ["propeller", "prop"],
  aileronL: ["aileron_l", "aileron_left"],
  aileronR: ["aileron_r", "aileron_right"],
  gearNose: ["gear_nose", "gear_n"],
});
check("case-insensitive propeller match", found.propeller === prop);
check("case-insensitive aileronL match", found.aileronL === ailL);
check("case-insensitive aileronR match", found.aileronR === ailR);
check("case-insensitive gearNose match", found.gearNose === gearN);

// Missing role resolves to null/undefined (not a crash)
const missing = loader._findParts(scene, { elevator: ["elevator"] });
check("missing part resolves to null/undefined", missing.elevator == null);

// --- 2. Cockpit camera fallback positioning ---
const model = { id: "cessna172", dimensions: { span: 10.97, length: 8.28, height: 2.75 } };
const anchor = loader._defaultCockpitAnchor(model);
check("cockpit fallback is not at origin", anchor.position.length() > 0.01);
check("cockpit fallback is forward toward nose (-Z)", anchor.position.z < 0);
check("cockpit fallback is above fuselage center (+Y)", anchor.position.y > 0);
check("cockpit fallback derived from published length",
  Math.abs(anchor.position.z - (-model.dimensions.length * 0.2)) < 0.001);

// --- 3. Scale validation (scaleOk) ---
const goodScene = new THREE.Group();
goodScene.add(new THREE.Mesh(new THREE.BoxGeometry(10.97, 2.75, 8.28), new THREE.MeshBasicMaterial()));
const goodSize = new THREE.Box3().setFromObject(goodScene).getSize(new THREE.Vector3());
check("scaleOk true for correct dimensions", loader._validateScale(goodSize, model) === true);

const badScene = new THREE.Group();
badScene.add(new THREE.Mesh(new THREE.BoxGeometry(5, 1, 4), new THREE.MeshBasicMaterial()));
const badSize = new THREE.Box3().setFromObject(badScene).getSize(new THREE.Vector3());
check("scaleOk false for wrong dimensions", loader._validateScale(badSize, model) === false);

console.log(failures === 0 ? "\nAll bug-fix checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;