import fs from "fs";
import * as THREE from "three";
import { HINGE_SPECS, computeHinge, attachHingePivot } from "../../src/controlSurfaces.js";
import { AIRCRAFT_MODELS } from "../../src/aircraftAssetLoader.js";

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} — ${name}`);
  if (!cond) failures++;
}

// --- 1. GLB node names for every control surface role exist ---
const g = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));
const nodeNames = new Set((g.nodes || []).map((n) => (n.name || "").toLowerCase()));

const model = AIRCRAFT_MODELS.cessna172;
for (const role of Object.keys(HINGE_SPECS)) {
  const candidates = model.parts[role] || [];
  const matched = candidates.some((n) => nodeNames.has(n.toLowerCase()));
  check(`role '${role}' resolves to a GLB node (${candidates.join("/")})`, matched);
}

// --- 2. Hinge computation on synthetic meshes (source-frame geometry) ---
function makeMesh(name, geo, pos) {
  const parent = new THREE.Group();
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.name = name;
  mesh.position.set(...pos);
  parent.add(mesh);
  return { parent, mesh };
}

// Hinge axes are pivot-LOCAL axes. Measured pivot-local -> world mapping
// (tools/effective_hinge_axes.mjs): local X -> world +Z (fore/aft, roll),
// local Y -> world +Y (vertical, yaw), local Z -> world -X (span, pitch).
// Pitch surfaces (aileron/elevator/trim/flaps) hinge along the span, so the
// pivot must rotate about local Z; the rudder hinges along the vertical axis,
// so it rotates about local Y.

// Left aileron: hinge at inboard edge (max.y, closest to fuselage)
{
  const { mesh } = makeMesh("leftaileron", new THREE.BoxGeometry(0.6, 2.8, 0.2), [1.12, -4.04, 0.31]);
  const { axis, point } = computeHinge(mesh, "aileronL");
  check("aileronL axis is span (pivot local z)", axis === "z");
  check("aileronL hinge at inboard edge y≈-2.64", Math.abs(point.y - (-2.64)) < 1e-6);
}

// Right aileron: hinge at inboard edge (min.y)
{
  const { mesh } = makeMesh("rightaileron", new THREE.BoxGeometry(0.6, 2.8, 0.2), [1.12, 4.04, 0.31]);
  const { axis, point } = computeHinge(mesh, "aileronR");
  check("aileronR axis is span (pivot local z)", axis === "z");
  check("aileronR hinge at inboard edge y≈2.64", Math.abs(point.y - 2.64) < 1e-6);
}

// Elevator: hinge at leading (fore) edge, min.x
{
  const { mesh } = makeMesh("elevatorleft", new THREE.BoxGeometry(0.78, 1.72, 0.08), [5.10, -0.91, -0.42]);
  const { axis, point } = computeHinge(mesh, "elevatorLeft");
  check("elevator axis is span (pivot local z)", axis === "z");
  check("elevator hinge at leading edge x≈4.71", Math.abs(point.x - 4.71) < 1e-6);
}

// Rudder: hinge at leading edge, vertical axis (pivot local y)
{
  const { mesh } = makeMesh("rudder_1", new THREE.BoxGeometry(1.15, 0.12, 1.67), [5.51, -0.0, 0.19]);
  const { axis, point } = computeHinge(mesh, "rudder");
  check("rudder axis is vertical (pivot local y)", axis === "y");
  check("rudder hinge at leading edge x≈4.935", Math.abs(point.x - 4.935) < 1e-6);
}

// Flaps: hinge at leading edge, span axis
{
  const { mesh } = makeMesh("flaps", new THREE.BoxGeometry(0.72, 5.23, 0.19), [1.12, 0.0, 0.31]);
  const { axis, point } = computeHinge(mesh, "flaps");
  check("flaps axis is span (pivot local z)", axis === "z");
  check("flaps hinge at leading edge x≈0.76", Math.abs(point.x - 0.76) < 1e-6);
}

// --- 3. Pivot preserves world transform and deflects about the hinge ---
{
  const parent = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.1), new THREE.MeshBasicMaterial());
  mesh.name = "elevatorTest";
  mesh.position.set(0, 1, 0);
  parent.add(mesh);
  parent.updateMatrixWorld(true);

  // Trailing-edge point (geometry coords +x = aft) in world before attach
  const trailBefore = new THREE.Vector3(0.5, 0, 0);
  mesh.localToWorld(trailBefore);
  const meshWorldBefore = mesh.getWorldPosition(new THREE.Vector3());

  const pivot = attachHingePivot(mesh, "elevatorLeft");
  parent.updateMatrixWorld(true);

  check("pivot is flagged as hinge pivot", pivot.userData.isHingePivot === true);
  check("mesh reparented into pivot", mesh.parent === pivot);

  const meshWorldAfter = mesh.getWorldPosition(new THREE.Vector3());
  const trailAfter = new THREE.Vector3(0.5, 0, 0);
  mesh.localToWorld(trailAfter);
  check("world transform preserved at zero rotation",
    meshWorldBefore.distanceTo(meshWorldAfter) < 1e-9 &&
    trailBefore.distanceTo(trailAfter) < 1e-9);

  const hingeWorld = pivot.getWorldPosition(new THREE.Vector3());
  // Elevator hinge runs along pivot local Z; rotate about the hinge axis.
  const hingeAxis = pivot.userData.hingeAxis;
  pivot.rotation[hingeAxis] = 0.5;
  parent.updateMatrixWorld(true);

  const hingeWorldRot = pivot.getWorldPosition(new THREE.Vector3());
  const trailRot = new THREE.Vector3(0.5, 0, 0);
  mesh.localToWorld(trailRot);

  check("hinge point fixed under rotation", hingeWorld.distanceTo(hingeWorldRot) < 1e-9);
  // Positive rotation about hinge Z lifts the aft (+x) trailing edge upward
  check("trailing edge deflects upward (y increased)", trailRot.y > trailBefore.y + 0.01);
  check("trailing edge displacement matches hinge radius",
    Math.abs(trailRot.distanceTo(hingeWorldRot) - trailBefore.distanceTo(hingeWorld)) < 1e-6);
}

console.log(failures === 0 ? "\nCONTROL_SURFACE_CHECKS: PASS" : `\n${failures} check(s) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;