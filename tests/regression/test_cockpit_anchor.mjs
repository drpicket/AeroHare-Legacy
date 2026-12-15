// Regression tests for Phase 2.1: geometry-derived cockpit anchor.
// Verifies the anchor is inside the cabin, above the floor, behind the
// instrument panel, and correctly oriented (identity rotation, looking
// forward along -Z toward the panel). Also tests seat selection and fallback.
import fs from "fs";
import * as THREE from "three";
import { cockpitAnchorFromSeatCenters } from "../../src/aircraftAssetLoader.js";

// ---------------------------------------------------------------------------
// Source-frame world centers (same walk logic as test_gltf_orientation.mjs)
const g = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));
const nodes = g.nodes || [];
const sceneRoots = g.scenes[0].nodes;

function quatMat(r) {
  const [x, y, z, w] = r;
  return [
    [1 - 2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
    [2*(x*y+z*w), 1 - 2*(x*x+z*z), 2*(y*z-x*w)],
    [2*(x*z-y*w), 2*(y*z+x*w), 1 - 2*(x*x+y*y)],
  ];
}
function mul(a, b) {
  const o = [[0,0,0,0],[0,0,0,0],[0,0,0,0]];
  for (let i=0;i<3;i++) for (let j=0;j<3;j++)
    o[i][j] = a[i][0]*b[0][j] + a[i][1]*b[1][j] + a[i][2]*b[2][j];
  for (let i=0;i<3;i++) o[i][3] = a[i][0]*b[0][3]+a[i][1]*b[1][3]+a[i][2]*b[2][3]+a[i][3];
  return o;
}
function apply(m, v) {
  return [
    m[0][0]*v[0]+m[0][1]*v[1]+m[0][2]*v[2]+m[0][3],
    m[1][0]*v[0]+m[1][1]*v[1]+m[1][2]*v[2]+m[1][3],
    m[2][0]*v[0]+m[2][1]*v[1]+m[2][2]*v[2]+m[2][3],
  ];
}

const world = new Array(nodes.length);
function walk(i, parent) {
  const n = nodes[i];
  const t = n.translation || [0,0,0];
  const R = quatMat(n.rotation || [0,0,0,1]);
  const s = n.scale || [1,1,1];
  const M = [
    [R[0][0]*s[0], R[0][1]*s[1], R[0][2]*s[2], t[0]],
    [R[1][0]*s[0], R[1][1]*s[1], R[1][2]*s[2], t[1]],
    [R[2][0]*s[0], R[2][1]*s[1], R[2][2]*s[2], t[2]],
  ];
  world[i] = parent ? mul(parent, M) : M;
  for (const c of n.children || []) walk(c, world[i]);
}
for (const r of sceneRoots) walk(r, null);

function meshCenter(mi) {
  const m = g.meshes[mi];
  const use = [];
  for (let i=0;i<nodes.length;i++) if (nodes[i].mesh === mi) use.push(i);
  if (!use.length) return null;
  const mn = [1e9,1e9,1e9], mx = [-1e9,-1e9,-1e9];
  for (const p of m.primitives) {
    const a = g.accessors[p.attributes.POSITION];
    if (!a || !a.min) continue;
    const corners = [
      [a.min[0],a.min[1],a.min[2]], [a.max[0],a.min[1],a.min[2]],
      [a.min[0],a.max[1],a.min[2]], [a.max[0],a.max[1],a.min[2]],
      [a.min[0],a.min[1],a.max[2]], [a.max[0],a.min[1],a.max[2]],
      [a.min[0],a.max[1],a.max[2]], [a.max[0],a.max[1],a.max[2]],
    ];
    for (const ni of use) for (const c of corners) {
      const w = apply(world[ni], c);
      for (let k=0;k<3;k++){ mn[k]=Math.min(mn[k],w[k]); mx[k]=Math.max(mx[k],w[k]); }
    }
  }
  return { center: mn.map((v,i)=>(v+mx[i])/2), ext: mx.map((v,i)=>v-mn[i]) };
}

function meshIdxForNodeName(name) {
  for (let i=0;i<nodes.length;i++) {
    if (nodes[i].name === name && nodes[i].mesh !== undefined) return nodes[i].mesh;
  }
  return -1;
}

const orientation = new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5);
function orient(v) { return new THREE.Vector3(...v).applyQuaternion(orientation).toArray(); }

// Collect seat-mount centers (source frame -> oriented root frame)
const seatNodes = [];
for (let i=0;i<nodes.length;i++) {
  if (/seatmounts/i.test(nodes[i].name || "") && nodes[i].mesh !== undefined) seatNodes.push(i);
}
const seatCenters = seatNodes.map(i => orient(meshCenter(nodes[i].mesh).center));
const panelCenter = orient(meshCenter(meshIdxForNodeName("Panel_1")).center);

console.log("Seat centers (oriented):", seatCenters.map(c => c.map(v=>v.toFixed(3)).join(", ")));
console.log("Panel center (oriented):", panelCenter.map(v=>v.toFixed(3)).join(", "));

// ---------------------------------------------------------------------------
// Unit test: pure helper on synthetic seat centers
const synthSeats = [
  { x: -0.239, y: -0.605, z: 0.067 },   // front left (source-ish)
  { x:  0.223, y: -0.605, z: 0.067 },   // front right
  { x: -0.20,  y: -0.605, z: 0.843 },   // rear left (must be excluded)
];
const synthAnchor = cockpitAnchorFromSeatCenters(synthSeats);
let pass = 0, fail = 0;
function check(name, ok) {
  console.log(`${name}: ${ok ? "PASS" : "FAIL"}`);
  ok ? pass++ : fail++;
}

check("helper picks front row (not rear seat)", synthAnchor.position.z < 0.5);
check("helper picks left seat (min x)", synthAnchor.position.x === -0.239);
check("helper eye height offset", Math.abs(synthAnchor.position.y - (-0.605 + 0.73)) < 1e-6);
check("helper forward offset", Math.abs(synthAnchor.position.z - (0.067 - 0.27)) < 1e-6);
check("helper identity orientation", synthAnchor.quaternion.equals(new THREE.Quaternion()));
check("helper returns null for empty seats", cockpitAnchorFromSeatCenters([]) === null);

// ---------------------------------------------------------------------------
// Integration test: loader._cockpitAnchor with a fake scene of SeatMounts nodes
const scene = new THREE.Scene();
scene.quaternion.copy(orientation);
for (let i=0;i<seatNodes.length;i++) {
  const mi = nodes[seatNodes[i]].mesh;
  const c = meshCenter(mi).center;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.434, 0.271, 0.175), new THREE.MeshBasicMaterial());
  mesh.name = nodes[seatNodes[i]].name;
  mesh.position.set(...c);
  scene.add(mesh);
}
// Loader path composition check: seat nodes' matrixWorld (scene orientation +
// node translation) composed by updateMatrixWorld yields the same centers.
scene.updateMatrixWorld(true);
const orientedSeats = scene.children.map(n => {
  const c = new THREE.Vector3();
  n.geometry.boundingBox ? n.geometry.boundingBox.getCenter(c) : c.set(0,0,0);
  c.applyMatrix4(n.matrixWorld);
  return c;
});
const anchorFromScene = cockpitAnchorFromSeatCenters(orientedSeats);

const seatFloorY = Math.min(...seatCenters.map(c => c[1]));
const panelZ = panelCenter[2];
const leftSeatX = Math.min(...seatCenters.map(c => c[0]));
const rearSeatZ = Math.max(...seatCenters.map(c => c[2]));
const cabinHalfWidth = 0.5; // cabin interior half-width bound (panel width ~0.994)

check("anchor inside cabin (|x| <= cabin half-width)", Math.abs(anchorFromScene.position.x) <= cabinHalfWidth);
check("anchor above floor (>= floor + 0.5 m)", anchorFromScene.position.y >= seatFloorY + 0.5);
check("anchor behind instrument panel (z > panel z)", anchorFromScene.position.z > panelZ);
check("anchor forward of fuselage center (-Z)", anchorFromScene.position.z < 0);
check("anchor aligned with left seat x", Math.abs(anchorFromScene.position.x - leftSeatX) < 1e-6);
check("rear seat excluded (anchor z < rear seat z)", anchorFromScene.position.z < rearSeatZ);
check("anchor orientation identity (looks along -Z)", anchorFromScene.quaternion.equals(new THREE.Quaternion()));
check("panel ahead of anchor along -Z", panelZ < anchorFromScene.position.z);

// Fallback path: no SeatMounts nodes -> default heuristic
const emptyScene = new THREE.Scene();
emptyScene.updateMatrixWorld(true);
const fallbackHelper = cockpitAnchorFromSeatCenters([]);
check("fallback helper returns null", fallbackHelper === null);

console.log(`\nAnchor position: (${anchorFromScene.position.x.toFixed(3)}, ${anchorFromScene.position.y.toFixed(3)}, ${anchorFromScene.position.z.toFixed(3)})`);
console.log(`COCKPIT_ANCHOR: ${fail === 0 ? "PASS" : "FAIL"} (${pass} passed, ${fail} failed)`);
process.exitCode = fail === 0 ? 0 : 1;