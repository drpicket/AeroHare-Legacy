import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { attachHingePivot } from "../src/controlSurfaces.js";
import { png } from "./png_writer.mjs";

// Runtime harness for the control-surface hinge fix (src/main.js).
// Builds the oriented scene from the GLTF node graph, attaches hinge pivots
// via src/controlSurfaces.js, then applies the SAME sign convention used by
// updateAircraftVisuals in src/main.js:
//   pitch +1 (nose up):  pivot.rotation.z = +elevator * ELEVATOR_MAX
//   roll +1 (right):     aileronL pivot.rotation.z = +rollRad, aileronR = -rollRad
//   yaw +1 (left):       pivot.rotation.y = -rudder * RUDDER_MAX
// Measures trailing-edge world displacement per state and renders rear-view
// screenshots with highlighted control surfaces.

const AILERON_MAX = 0.35;
const ELEVATOR_MAX = 0.3;
const RUDDER_MAX = 0.3;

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

function readIndices(meshIdx) {
  const acc = gltf.accessors[gltf.meshes[meshIdx].primitives[0].indices];
  const bv = gltf.bufferViews[acc.bufferView];
  const offset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  if (acc.componentType === 5125) {
    const out = new Uint32Array(acc.count);
    for (let i = 0; i < acc.count; i++) out[i] = bin.readUInt32LE(offset + i * 4);
    return out;
  }
  const out = new Uint16Array(acc.count);
  for (let i = 0; i < acc.count; i++) out[i] = bin.readUInt16LE(offset + i * 2);
  return out;
}

// Mirror the GLTF node hierarchy into THREE.Object3D nodes.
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
sceneRoot.name = "scene_root";
sceneRoot.quaternion.fromArray(ORIENTATION_QUAT);
for (const r of gltf.scenes[0].nodes) {
  build(r);
  sceneRoot.add(objAt[r]);
}

// Build meshes with real position geometry, then attach hinge pivots.
const meshes = []; // { mesh, role, pivot, trailLocal }
const SURFACES = [
  ["aileronL", "leftaileron", "inboard"],
  ["aileronR", "rightaileron", "inboard"],
  ["elevatorLeft", "elevatorleft", "leading"],
  ["elevatorRight", "elevatorright", "leading"],
  ["rudder", "rudder_1", "leading"],
];

for (const [role, meshName, edge] of SURFACES) {
  const ni = nodes.findIndex((n) => n.name === meshName);
  if (ni < 0) throw new Error(`Mesh node '${meshName}' not found`);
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

  const parent = objAt[parentOf[ni]];
  parent.add(mesh); // mesh carries the node transform; parent frame = node parent frame

  // Trailing-edge point in mesh-parent frame (aft chord edge, max.x),
  // computed BEFORE the pivot shift so it stays in the parent frame.
  const b = geo.boundingBox;
  mesh.updateMatrix();
  const min = new THREE.Vector3(b.min.x, b.min.y, b.min.z).applyMatrix4(mesh.matrix);
  const max = new THREE.Vector3(b.max.x, b.max.y, b.max.z).applyMatrix4(mesh.matrix);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const trailParent = new THREE.Vector3(max.x, center.y, center.z);

  const pivot = attachHingePivot(mesh, role);

  // Pivot-local coords of the trailing edge at zero pivot rotation:
  // pivot.matrix = T(point)·R, so pivot-local = parentFramePoint - point.
  const trailLocal = trailParent.clone().sub(pivot.position);

  meshes.push({ mesh, role, pivot, trailLocal, edge });
}

sceneRoot.updateMatrixWorld(true);

// Map each GLTF mesh index to its control-surface render mesh so the render
// loop can use the pivot-transformed THREE.Mesh (the GLTF mesh names are
// generic, e.g. "Plane.033", and never match the semantic node names).
const csByMeshIdx = new Map();
for (const s of meshes) {
  const ni = nodes.findIndex((n) => n.name === s.mesh.name);
  csByMeshIdx.set(nodes[ni].mesh, s);
}

// Validate hingeAxis on every pivot (mirrors applyHingeRotation in main.js).
const VALID = new Set(["x", "y", "z"]);
for (const { role, pivot } of meshes) {
  const axis = pivot.userData.hingeAxis;
  if (!VALID.has(axis)) throw new Error(`Pivot '${role}' has invalid hingeAxis '${axis}'`);
}

function applyState(state) {
  const pitchRad = (state.elevator || 0) * ELEVATOR_MAX;
  const rollRad = (state.roll || 0) * AILERON_MAX;
  const yawRad = -(state.rudder || 0) * RUDDER_MAX;
  for (const { role, pivot } of meshes) {
    const axis = pivot.userData.hingeAxis;
    pivot.rotation.set(0, 0, 0);
    if (role === "elevatorLeft" || role === "elevatorRight") pivot.rotation[axis] = pitchRad;
    else if (role === "aileronL") pivot.rotation[axis] = rollRad;
    else if (role === "aileronR") pivot.rotation[axis] = -rollRad;
    else if (role === "rudder") pivot.rotation[axis] = yawRad;
  }
  sceneRoot.updateMatrixWorld(true);
}

function measure(state) {
  applyState(state);
  const out = {};
  for (const { role, pivot, trailLocal } of meshes) {
    // pivot.matrixWorld maps pivot-local coords to world; trailLocal is the
    // pivot-local trailing-edge offset, so rotation about the hinge moves it.
    const trail = trailLocal.clone().applyMatrix4(pivot.matrixWorld);
    out[role] = trail.toArray().map((v) => +v.toFixed(4));
  }
  return out;
}

const neutral = measure({ elevator: 0, roll: 0, rudder: 0 });
const pitchUp = measure({ elevator: 1, roll: 0, rudder: 0 });
const rollRight = measure({ elevator: 0, roll: 1, rudder: 0 });
const yawLeft = measure({ elevator: 0, roll: 0, rudder: 1 });

const results = {};
let pass = true;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"} — ${name}`);
  if (!cond) pass = false;
}
function dy(role, st) { return st[role][1] - neutral[role][1]; }
function dx(role, st) { return st[role][0] - neutral[role][0]; }

check("neutral: elevatorLeft unchanged", Math.abs(dy("elevatorLeft", neutral)) < 1e-6);
check("pitch-up: elevatorLeft trailing edge moves UP (+Y)", dy("elevatorLeft", pitchUp) > 0);
check("pitch-up: elevatorRight trailing edge moves UP (+Y)", dy("elevatorRight", pitchUp) > 0);
check("roll-right: aileronL trailing edge moves UP (+Y)", dy("aileronL", rollRight) > 0);
check("roll-right: aileronR trailing edge moves DOWN (-Y)", dy("aileronR", rollRight) < 0);
check("yaw-left: rudder trailing edge moves toward LEFT wing (-X)", dx("rudder", yawLeft) < 0);
check("yaw-left: rudder displacement magnitude plausible (< 0.5 m)", Math.abs(dx("rudder", yawLeft)) < 0.5);

console.log("\nDisplacements:");
for (const role of ["elevatorLeft", "elevatorRight", "aileronL", "aileronR", "rudder"]) {
  console.log(
    `${role}: pitchUp dy=${dy(role, pitchUp).toFixed(4)}, rollRight dy=${dy(role, rollRight).toFixed(4)}, yawLeft dx=${dx(role, yawLeft).toFixed(4)}`
  );
}

// ---- Rear-view software render with highlighted control surfaces ----
const W = 480, H = 360;
const fovDeg = 55;
const focal = H / (2 * Math.tan((fovDeg / 2) * Math.PI / 180));

const HIGHLIGHT = {
  elevatorLeft: [1, 0.55, 0.1],
  elevatorRight: [1, 0.55, 0.1],
  aileronL: [0.1, 0.8, 1],
  aileronR: [0.1, 0.8, 1],
  rudder: [1, 0.1, 0.8],
};

function render(state) {
  applyState(state);
  const img = new Uint8Array(W * H * 3);
  const zbuf = new Float64Array(W * H).fill(Infinity);

  // Camera behind the aircraft, looking toward the center (rear view).
  const rudderMesh = meshes.find((m) => m.role === "rudder").mesh;
  const rudderWorld = rudderMesh.getWorldPosition(new THREE.Vector3());
  const bbox = new THREE.Box3();
  sceneRoot.updateMatrixWorld(true);
  sceneRoot.traverse((o) => {
    if (o.isMesh && o.geometry) bbox.expandByObject(o);
  });
  const center = bbox.getCenter(new THREE.Vector3());
  const dir = rudderWorld.clone().sub(center).normalize(); // tail direction
  const camPos = center.clone().add(dir.clone().multiplyScalar(12));

  const zAxis = camPos.clone().sub(center).normalize(); // camera-space +Z = backward
  const xAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), zAxis).normalize();
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis);

  const lightDir = [0, 0, -1];
  const ambient = 0.25;

  function raster(v0, v1, v2, color) {
    function proj(v) {
      if (v.z >= 0) return null;
      return {
        x: (v.x / -v.z) * focal + W / 2,
        y: (-v.y / -v.z) * focal + H / 2,
        z: v.z,
      };
    }
    const p0 = proj(v0), p1 = proj(v1), p2 = proj(v2);
    if (!p0 || !p1 || !p2) return;
    const e1 = [v1.x - v0.x, v1.y - v0.y, v1.z - v0.z];
    const e2 = [v2.x - v0.x, v2.y - v0.y, v2.z - v0.z];
    const normal = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const nlen = Math.sqrt(normal[0] ** 2 + normal[1] ** 2 + normal[2] ** 2) || 1;
    const dot = (normal[0] * lightDir[0] + normal[1] * lightDir[1] + normal[2] * lightDir[2]) / nlen;
    const nl = Math.abs(dot);
    const r = color[0] * (ambient + nl * 0.8);
    const g = color[1] * (ambient + nl * 0.85);
    const b = color[2] * (ambient + nl * 0.95);

    const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
    const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));
    const det = (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y);
    if (Math.abs(det) < 1e-9) return;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const u = ((x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (y - p0.y)) / det;
        const v = ((p1.x - p0.x) * (y - p0.y) - (x - p0.x) * (p1.y - p0.y)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = u * p0.z + v * p1.z + (1 - u - v) * p2.z;
        const idx = y * W + x;
        if (z < zbuf[idx]) {
          zbuf[idx] = z;
          img[idx * 3] = Math.round(r * 255);
          img[idx * 3 + 1] = Math.round(g * 255);
          img[idx * 3 + 2] = Math.round(b * 255);
        }
      }
    }
  }

  for (let meshIdx = 0; meshIdx < gltf.meshes.length; meshIdx++) {
    const mesh = gltf.meshes[meshIdx];
    if (!mesh.primitives || mesh.primitives.length === 0) continue;
    const ni = nodes.findIndex((n) => n.mesh === meshIdx);
    if (ni < 0) continue;
    const nodeObj = objAt[ni];
    // Build a render mesh mirroring the node transform (control surfaces use
    // the pivot-transformed world matrix already in the scene).
    const cs = csByMeshIdx.get(meshIdx);
    let worldMesh = null;
    let color = [0.55, 0.55, 0.6];
    if (cs) {
      worldMesh = cs.mesh;
      color = HIGHLIGHT[cs.role];
    }
    if (!worldMesh) {
      // Static mesh: compose sceneRoot world matrix with the node chain.
      const mat = new THREE.Matrix4();
      const stack = [];
      let cur = ni;
      while (cur >= 0) { stack.push(cur); cur = parentOf[cur]; }
      for (let i = stack.length - 1; i >= 0; i--) {
        const o = objAt[stack[i]];
        o.updateMatrix();
        mat.multiply(o.matrix);
      }
      mat.premultiply(sceneRoot.matrixWorld);
      worldMesh = { matrixWorld: mat, geometry: null };
    }
    const posAttr = worldMesh.geometry
      ? worldMesh.geometry.attributes.position
      : null;
    let positions;
    if (posAttr) {
      positions = posAttr.array;
    } else {
      positions = readPositions(meshIdx);
    }
    const idx = readIndices(meshIdx);
    const mat = worldMesh.matrixWorld;
    const pts = [];
    for (let i = 0; i < positions.length / 3; i++) {
      const v = new THREE.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      v.applyMatrix4(mat);
      const cam = v.clone().sub(camPos);
      pts.push(new THREE.Vector3(
        cam.dot(xAxis), cam.dot(yAxis), cam.dot(zAxis)
      ));
    }
    for (let i = 0; i < idx.length; i += 3) {
      raster(pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]], color);
    }
  }

  const raw = Buffer.alloc(W * H * 3 + W);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const s = y * W + x;
      raw[y * (W * 3 + 1) + 1 + x * 3] = img[s * 3];
      raw[y * (W * 3 + 1) + 1 + x * 3 + 1] = img[s * 3 + 1];
      raw[y * (W * 3 + 1) + 1 + x * 3 + 2] = img[s * 3 + 2];
    }
  }
  return png(W, H, raw);
}

const states = {
  neutral: { elevator: 0, roll: 0, rudder: 0 },
  pitch_up: { elevator: 1, roll: 0, rudder: 0 },
  roll_right: { elevator: 0, roll: 1, rudder: 0 },
  yaw_left: { elevator: 0, roll: 0, rudder: 1 },
};

const renders = {};
for (const [name, st] of Object.entries(states)) {
  const buf = render(st);
  const file = `tools/cs_rear_${name}.png`;
  fs.writeFileSync(path.resolve(file), buf);
  renders[name] = file;
  console.log(`Wrote ${file}`);
}

// Quantify motion directly from rendered buffers: each deflected state must
// produce a render that differs from the neutral render.
const neutralBuf = render(states.neutral);
for (const [name, st] of Object.entries(states)) {
  if (name === "neutral") continue;
  const buf = render(st);
  check(`${name} render differs from neutral render`, !buf.equals(neutralBuf));
}

console.log(`\nCONTROL_SURFACE_RUNTIME: ${pass ? "PASS" : "FAIL"}`);
console.log("Screenshots:", Object.values(renders).join(", "));
process.exit(pass ? 0 : 1);