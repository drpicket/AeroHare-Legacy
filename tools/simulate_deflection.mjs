import fs from "fs";
import * as THREE from "three";

// Build the oriented scene from the GLTF node graph, attach hinge pivots, and
// measure trailing-edge deflection direction in WORLD frame for each candidate
// pivot axis. Determines the correct HINGE_SPECS axis per surface.

const g = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));
const nodes = g.nodes || [];
const parentOf = new Array(nodes.length).fill(-1);
for (let i = 0; i < nodes.length; i++)
  for (const c of (nodes[i].children || [])) parentOf[c] = i;

const orientation = new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5);

// Mirror GLTF node hierarchy into THREE.Object3D.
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
sceneRoot.quaternion.copy(orientation);
for (const r of g.scenes[0].nodes) {
  build(r);
  sceneRoot.add(objAt[r]);
}
sceneRoot.updateMatrixWorld(true);

// Geometry bbox from raw accessor positions (geometry coords).
function rawBBox(meshIdx) {
  const mesh = g.meshes[meshIdx];
  const mn = [Infinity,Infinity,Infinity], mx = [-Infinity,-Infinity,-Infinity];
  for (const p of mesh.primitives) {
    const a = g.accessors[p.attributes.POSITION];
    if (!a || !a.min) continue;
    for (let k=0;k<3;k++){ mn[k]=Math.min(mn[k],a.min[k]); mx[k]=Math.max(mx[k],a.max[k]); }
  }
  return new THREE.Box3(new THREE.Vector3(...mn), new THREE.Vector3(...mx));
}

function meshIdxForNodeName(name) {
  for (let i=0;i<nodes.length;i++) if (nodes[i].name===name && nodes[i].mesh!==undefined) return nodes[i].mesh;
  return -1;
}

// Hinge specs under test: candidate axes to try.
const candidates = ["x","y","z"];

// For each surface, find mesh node, create a Mesh with geometry bbox, attach a
// hinge pivot manually (replicate attachHingePivot), then rotate pivot about
// each candidate axis and measure trailing-edge world displacement.
function surfaceInfo(role, meshName, edge) {
  const ni = nodes.findIndex(n => n.name === meshName);
  if (ni < 0) return { role, meshName, missing: true };
  const mi = nodes[ni].mesh;
  const bbox = rawBBox(mi);
  const mesh = new THREE.Mesh();
  mesh.name = meshName;
  // geometry with boundingBox set to raw bbox
  const geo = new THREE.BufferGeometry();
  geo.boundingBox = bbox.clone();
  mesh.geometry = geo;
  // node local transform
  const n = nodes[ni];
  if (n.translation) mesh.position.fromArray(n.translation);
  if (n.rotation) mesh.quaternion.fromArray(n.rotation);
  if (n.scale) mesh.scale.fromArray(n.scale);

  const parent = objAt[parentOf[ni]];
  // Compute hinge point in mesh.parent frame from bbox corners via mesh.matrix.
  mesh.updateMatrix();
  const min = bbox.min.clone().applyMatrix4(mesh.matrix);
  const max = bbox.max.clone().applyMatrix4(mesh.matrix);
  const center = min.clone().add(max).multiplyScalar(0.5);

  // Hinge point: leading edge -> min.x (fore, nose -X in source); inboard -> span edge.
  let point;
  if (edge === "leading") {
    point = new THREE.Vector3(min.x, center.y, center.z);
  } else { // inboard (aileron): closest to fuselage
    const hingeY = center.y > 0 ? min.y : max.y;
    point = new THREE.Vector3(center.x, hingeY, center.z);
  }

  // Trailing edge point in mesh.parent frame: opposite of hinge along chord.
  // chord direction: for elevator/aileron/flap hinge along span, trailing edge is
  // at max.x (aft) in source frame. For rudder hinge vertical, trailing at max.x.
  let trail;
  if (edge === "leading") {
    trail = new THREE.Vector3(max.x, center.y, center.z);
  } else {
    trail = new THREE.Vector3(center.x, center.y, max.z !== undefined ? center.z : center.z);
  }

  // Build pivot.
  const pivot = new THREE.Object3D();
  pivot.name = `${meshName}_hinge`;
  pivot.userData.isHingePivot = true;
  pivot.userData.role = role;
  pivot.position.copy(point);
  parent.add(pivot);
  pivot.add(mesh);
  mesh.position.sub(point);

  pivot.updateMatrixWorld(true);
  sceneRoot.updateMatrixWorld(true);

  const hingeWorld = pivot.getWorldPosition(new THREE.Vector3());
  const trailWorld = mesh.localToWorld(trail.clone().sub(point)); // trail relative to pivot origin

  // Rotate pivot about each candidate axis; measure world displacement of trail.
  const results = {};
  for (const axis of candidates) {
    pivot.rotation.set(0,0,0);
    pivot[`rotation`][axis] = 0.3; // radians
    pivot.updateMatrixWorld(true);
    sceneRoot.updateMatrixWorld(true);
    const trailRot = mesh.localToWorld(trail.clone().sub(point));
    const disp = trailRot.clone().sub(trailWorld);
    results[axis] = disp.toArray().map(v => +v.toFixed(4));
    pivot.rotation.set(0,0,0);
  }
  pivot.updateMatrixWorld(true);
  sceneRoot.updateMatrixWorld(true);

  return { role, meshName, hingeWorld: hingeWorld.toArray().map(v=>+v.toFixed(3)),
           trailWorld: trailWorld.toArray().map(v=>+v.toFixed(3)),
           displacementByAxis: results };
}

const surfaces = [
  ["aileronL","leftaileron","inboard"],
  ["aileronR","rightaileron","inboard"],
  ["elevatorLeft","elevatorleft","leading"],
  ["elevatorRight","elevatorright","leading"],
  ["elevatorTrim","elevatortrim","leading"],
  ["rudder","rudder_1","leading"],
  ["flaps","flaps","leading"],
];

const out = {};
for (const [role, name, edge] of surfaces) {
  out[role] = surfaceInfo(role, name, edge);
}
console.log(JSON.stringify(out, null, 2));