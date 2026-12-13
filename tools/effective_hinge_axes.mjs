import fs from "fs";
import * as THREE from "three";

// Compute effective WORLD-space hinge axes for each control surface, accounting
// for (a) the loader orientation quaternion applied at the scene root and
// (b) the ancestor node rotations between scene root and mesh.parent.
// pivot.rotation[axis] is applied in mesh.parent's frame, so its effective world
// axis = orientation * (ancestor rotations to mesh.parent) * localAxis.

const g = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));
const nodes = g.nodes || [];

// Parent map from children lists.
const parentOf = new Array(nodes.length).fill(-1);
for (let i = 0; i < nodes.length; i++) {
  for (const c of (nodes[i].children || [])) parentOf[c] = i;
}

const sceneRoots = g.scenes[0].nodes;

// Loader orientation quaternion (source -> AIRCRAFT_COORD).
const orientation = new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5);

// Node local matrix (translation * rotation * scale).
function nodeMatrix(i) {
  const n = nodes[i];
  const t = n.translation || [0, 0, 0];
  const q = n.rotation ? new THREE.Quaternion(...n.rotation) : new THREE.Quaternion();
  const s = n.scale || [1, 1, 1];
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(...t), q, new THREE.Vector3(...s));
  return m;
}

// World matrix of a node = orientation (scene root) * ancestors' matrices.
function worldMatrix(i) {
  const chain = [];
  let cur = i;
  while (cur >= 0) { chain.push(cur); cur = parentOf[cur]; }
  // chain is [node, parent, ..., root]; apply root-to-node order.
  const m = new THREE.Matrix4();
  m.copy(orientationMatrix()); // scene root orientation
  for (let k = chain.length - 1; k >= 0; k--) {
    m.multiply(nodeMatrix(chain[k]));
  }
  return m;
}
function orientationMatrix() {
  const m = new THREE.Matrix4();
  m.makeRotationQuaternion(orientation); // not a real API; build manually
  return m;
}
function orientationMatrixReal() {
  const m = new THREE.Matrix4();
  // Build rotation matrix from quaternion manually.
  const q = orientation;
  const [x, y, z, w] = [q.x, q.y, q.z, q.w];
  m.set(
    1 - 2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w), 0,
    2*(x*y+z*w), 1 - 2*(x*x+z*z), 2*(y*z-x*w), 0,
    2*(x*z-y*w), 2*(y*z+x*w), 1 - 2*(y*y+x*x), 0,
    0,0,0,1
  );
  return m;
}

// Fix worldMatrix to use orientationMatrixReal.
function worldMatrix2(i) {
  const chain = [];
  let cur = i;
  while (cur >= 0) { chain.push(cur); cur = parentOf[cur]; }
  const m = orientationMatrixReal();
  for (let k = chain.length - 1; k >= 0; k--) {
    m.multiply(nodeMatrix(chain[k]));
  }
  return m;
}

// World bounding box of a mesh by transforming raw accessor corners.
function meshWorldBBox(meshIdx) {
  const mesh = g.meshes[meshIdx];
  const useNodes = [];
  for (let i = 0; i < nodes.length; i++) if (nodes[i].mesh === meshIdx) useNodes.push(i);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of mesh.primitives) {
    const a = g.accessors[p.attributes.POSITION];
    if (!a || !a.min) continue;
    const corners = [
      [a.min[0],a.min[1],a.min[2]], [a.max[0],a.min[1],a.min[2]],
      [a.min[0],a.max[1],a.min[2]], [a.max[0],a.max[1],a.min[2]],
      [a.min[0],a.min[1],a.max[2]], [a.max[0],a.min[1],a.max[2]],
      [a.min[0],a.max[1],a.max[2]], [a.max[0],a.max[1],a.max[2]],
    ];
    for (const ni of useNodes) {
      const wm = worldMatrix2(ni);
      for (const c of corners) {
        const v = new THREE.Vector3(...c).applyMatrix4(wm);
        mn[0] = Math.min(mn[0], v.x); mx[0] = Math.max(mx[0], v.x);
        mn[1] = Math.min(mn[1], v.y); mx[1] = Math.max(mx[1], v.y);
        mn[2] = Math.min(mn[2], v.z); mx[2] = Math.max(mx[2], v.z);
      }
    }
  }
  return { mn, mx, ext: [mx[0]-mn[0], mx[1]-mn[1], mx[2]-mn[2], ] };
}

// Effective world axis of pivot.rotation about a local axis, for a mesh.
// pivot.parent = mesh.parent; pivot local frame = mesh.parent frame.
// Effective world axis = orientation * (ancestor rotations to mesh.parent) * localAxis.
function effectiveWorldAxis(meshName, localAxis) {
  const ni = nodes.findIndex(n => n.name === meshName);
  if (ni < 0) return null;
  const parentIdx = parentOf[ni];
  // Ancestor chain to mesh.parent (inclusive of mesh.parent).
  const chain = [];
  let cur = parentIdx;
  while (cur >= 0) { chain.push(cur); cur = parentOf[cur]; }
  const m = orientationMatrixReal();
  for (let k = chain.length - 1; k >= 0; k--) {
    m.multiply(nodeMatrix(chain[k]));
  }
  const axisVec = new THREE.Vector3(...localAxis).applyMatrix4(m);
  // applyMatrix4 includes translation; use rotation only.
  const rot = new THREE.Matrix4().extractRotation(m);
  const v = new THREE.Vector3(...localAxis).applyMatrix4(rot);
  return v.toArray().map(x => +x.toFixed(4));
}

function meshIdxForNodeName(name) {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].name === name && nodes[i].mesh !== undefined) return nodes[i].mesh;
  }
  return -1;
}

const surfaces = {
  aileronL: "leftaileron",
  aileronR: "rightaileron",
  elevatorLeft: "elevatorleft",
  elevatorRight: "elevatorright",
  elevatorTrim: "elevatortrim",
  rudder: "rudder_1",
  flaps: "flaps",
};

const out = {};
for (const [role, name] of Object.entries(surfaces)) {
  const mi = meshIdxForNodeName(name);
  if (mi < 0) { out[role] = { name, missing: true }; continue; }
  const bbox = meshWorldBBox(mi);
  // Determine slab thickness axis (smallest extent) and hinge direction.
  const ext = bbox.ext;
  const thinAxis = ["x","y","z"][ext.indexOf(Math.min(...ext))];
  // Effective world axes for pivot local x/y/z.
  const eff = {
    x: effectiveWorldAxis(name, [1,0,0]),
    y: effectiveWorldAxis(name, [0,1,0]),
    z: effectiveWorldAxis(name, [0,0,1]),
  };
  out[role] = { name, bboxExt: ext.map(v=>+v.toFixed(3)), thinAxis, eff };
}
console.log(JSON.stringify(out, null, 2));