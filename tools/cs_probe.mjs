import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { attachHingePivot } from "../src/controlSurfaces.js";

// Probe: for each control-surface pivot, print the pivot-local trailing-edge
// offset and the world displacement produced by a unit rotation about each
// pivot-local axis. Also identify world axes (up, left wing, forward) so the
// runtime harness checks can be written against the true scene frame.

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));
const bin = fs.readFileSync(path.resolve("assets/c172/c172-common.bin"));
const ORIENTATION_QUAT = [-0.5, -0.5, -0.5, 0.5];

const nodes = gltf.nodes || [];
const parentOf = new Array(nodes.length).fill(-1);
for (let i = 0; i < nodes.length; i++)
  for (const c of (nodes[i].children || [])) parentOf[c] = i;

function readPositions(meshIdx) {
  const mesh = gltf.meshes[meshIdx];
  const prim = mesh.primitives[0];
  const acc = gltf.accessors[prim.attributes.POSITION];
  const bv = gltf.bufferViews[acc.bufferView];
  const offset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Float32Array(acc.count * 3);
  for (let i = 0; i < acc.count; i++)
    for (let j = 0; j < 3; j++)
      out[i * 3 + j] = bin.readFloatLE(offset + i * 12 + j * 4);
  return out;
}

const objAt = new Array(nodes.length);
function build(i) {
  const n = nodes[i];
  const o = new THREE.Object3D();
  o.name = n.name || `node_${i}`;
  if (n.translation) o.position.fromArray(n.translation);
  if (n.rotation) o.quaternion.fromArray(n.rotation);
  if (n.scale) o.scale.fromArray(n.scale);
  objAt[i] = o;
  for (const c of (n.children || [])) {
    build(c);
    o.add(objAt[c]);
  }
  return o;
}

const sceneRoot = new THREE.Object3D();
sceneRoot.quaternion.fromArray(ORIENTATION_QUAT);
for (const r of gltf.scenes[0].nodes) {
  build(r);
  sceneRoot.add(objAt[r]);
}

const SURFACES = [
  ["aileronL", "leftaileron"],
  ["aileronR", "rightaileron"],
  ["elevatorLeft", "elevatorleft"],
  ["elevatorRight", "elevatorright"],
  ["rudder", "rudder_1"],
];

const meshes = [];
for (const [role, meshName] of SURFACES) {
  const ni = nodes.findIndex((n) => n.name === meshName);
  const meshIdx = nodes[ni].mesh;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(readPositions(meshIdx), 3));
  geo.computeBoundingBox();
  const mesh = new THREE.Mesh(geo);
  mesh.name = meshName;
  const n = nodes[ni];
  if (n.translation) mesh.position.fromArray(n.translation);
  if (n.rotation) mesh.quaternion.fromArray(n.rotation);
  if (n.scale) mesh.scale.fromArray(n.scale);
  objAt[parentOf[ni]].add(mesh);

  const b = geo.boundingBox;
  mesh.updateMatrix();
  const min = new THREE.Vector3(b.min.x, b.min.y, b.min.z).applyMatrix4(mesh.matrix);
  const max = new THREE.Vector3(b.max.x, b.max.y, b.max.z).applyMatrix4(mesh.matrix);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const trailParent = new THREE.Vector3(max.x, center.y, center.z);

  const pivot = attachHingePivot(mesh, role);
  const trailLocal = trailParent.clone().sub(pivot.position);

  meshes.push({ role, mesh, pivot, trailLocal });
}

sceneRoot.updateMatrixWorld(true);

// World-axis identification: world bounding-box centers of the ailerons and
// elevators tell us which world axis is span (left/right wing) and which is up.
function worldCenter(mesh) {
  const b = mesh.geometry.boundingBox;
  const c = new THREE.Vector3(
    (b.min.x + b.max.x) / 2,
    (b.min.y + b.max.y) / 2,
    (b.min.z + b.max.z) / 2
  );
  c.applyMatrix4(mesh.matrixWorld);
  return c;
}
const aL = worldCenter(meshes.find((m) => m.role === "aileronL").mesh);
const aR = worldCenter(meshes.find((m) => m.role === "aileronR").mesh);
const eL = worldCenter(meshes.find((m) => m.role === "elevatorLeft").mesh);
const eR = worldCenter(meshes.find((m) => m.role === "elevatorRight").mesh);
const ru = worldCenter(meshes.find((m) => m.role === "rudder").mesh);
console.log(`aileronL center: ${aL.toArray().map((v) => v.toFixed(3)).join(", ")}`);
console.log(`aileronR center: ${aR.toArray().map((v) => v.toFixed(3)).join(", ")}`);
console.log(`elevatorLeft center: ${eL.toArray().map((v) => v.toFixed(3)).join(", ")}`);
console.log(`elevatorRight center: ${eR.toArray().map((v) => v.toFixed(3)).join(", ")}`);
console.log(`rudder center: ${ru.toArray().map((v) => v.toFixed(3)).join(", ")}`);

// Unit-rotation response per axis, measured as world displacement from neutral.
for (const { role, pivot, trailLocal } of meshes) {
  pivot.rotation.set(0, 0, 0);
  sceneRoot.updateMatrixWorld(true);
  const neutral = trailLocal.clone().applyMatrix4(pivot.matrixWorld);
  const rows = [];
  for (const axis of ["x", "y", "z"]) {
    pivot.rotation.set(0, 0, 0);
    pivot.rotation[axis] = 1.0;
    sceneRoot.updateMatrixWorld(true);
    const trail = trailLocal.clone().applyMatrix4(pivot.matrixWorld);
    const d = trail.clone().sub(neutral);
    rows.push(`rot1 ${axis}: d=[${d.x.toFixed(4)}, ${d.y.toFixed(4)}, ${d.z.toFixed(4)}]`);
  }
  console.log(`${role} (hingeAxis=${pivot.userData.hingeAxis}, trailLocal=[${trailLocal.toArray().map((v) => v.toFixed(3)).join(", ")}] neutral=[${neutral.toArray().map((v) => v.toFixed(3)).join(", ")}])`);
  for (const r of rows) console.log(`   ${r}`);
}