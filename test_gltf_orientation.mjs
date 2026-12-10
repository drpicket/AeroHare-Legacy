import fs from "fs";
import * as THREE from "three";

// Compute mesh bounding-box centers in the source frame (geometry positions live
// in accessors, not node translations), then apply the loader's orientation
// correction and verify nose points forward (-Z) and wheels point down (-Y).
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

// Per-mesh world bounding box center (transform accessor corners by node world matrix)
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
  return { center: mn.map((v,i)=>(v+mx[i])/2), ext: mx.map((v,i)=>v-mn[i]), mn, mx };
}

// Find mesh indices for key parts by node name
function meshIdxForNodeName(name) {
  for (let i=0;i<nodes.length;i++) {
    if (nodes[i].name === name && nodes[i].mesh !== undefined) return nodes[i].mesh;
  }
  return -1;
}

const orientation = new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5);
function orient(v) { return new THREE.Vector3(...v).applyQuaternion(orientation).toArray(); }

const parts = {
  prop: meshIdxForNodeName("Propeller"),
  NoseWheel: meshIdxForNodeName("NoseWheel"),
  LeftWheel: meshIdxForNodeName("LeftWheel"),
  RightWheel: meshIdxForNodeName("RightWheel"),
  fuselage: meshIdxForNodeName("fuselage"),
};

console.log("=== Source-frame mesh centers ===");
const src = {};
for (const [name, mi] of Object.entries(parts)) {
  if (mi < 0) { console.log(`${name}: no mesh`); continue; }
  const c = meshCenter(mi);
  src[name] = c.center;
  console.log(`${name} center:`, c.center.map(v=>v.toFixed(2)).join(", "), "ext:", c.ext.map(v=>v.toFixed(2)).join(", "));
}

console.log("\n=== After orientation correction ===");
const noseDirVec = new THREE.Vector3(...src.prop).sub(new THREE.Vector3(...src.fuselage)).normalize();
const noseDirOrient = noseDirVec.clone().applyQuaternion(orientation);
console.log("nose direction (prop-fuselage, oriented):", noseDirOrient.toArray().map(v=>v.toFixed(2)).join(", "));

const wheelYs = [src.NoseWheel, src.LeftWheel, src.RightWheel].map(v => orient(v)[1]);
const avgWheelY = wheelYs.reduce((a,b)=>a+b,0)/3;
console.log("oriented wheel centers Y:", wheelYs.map(v=>v.toFixed(2)).join(", "));
console.log("avg wheel Y (want negative = down):", avgWheelY.toFixed(2));

const noseForward = noseDirOrient.z < -0.5;
const wheelsDown = avgWheelY < -0.1;
console.log("\nnose forward (-Z):", noseForward ? "PASS" : "FAIL");
console.log("wheels down (-Y):", wheelsDown ? "PASS" : "FAIL");
console.log(noseForward && wheelsDown ? "GLTF_ORIENTATION: PASS" : "GLTF_ORIENTATION: FAIL");