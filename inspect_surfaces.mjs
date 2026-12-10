import fs from "fs";
import * as THREE from "three";

// Compute source-frame bounding boxes for control surfaces, propeller, and cockpit
// panel meshes to determine hinge location/axis and whether animation pivots are correct.
const g = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));
const nodes = g.nodes || [];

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
for (const r of g.scenes[0].nodes) walk(r, null);

function meshBounds(name) {
  let mi = -1;
  for (let i=0;i<nodes.length;i++) if (nodes[i].name === name && nodes[i].mesh !== undefined) { mi = nodes[i].mesh; break; }
  if (mi < 0) return null;
  const m = g.meshes[mi];
  const use = [];
  for (let i=0;i<nodes.length;i++) if (nodes[i].mesh === mi) use.push(i);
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

const targets = ["leftaileron","rightaileron","elevatorleft","elevatorright","elevatortrim","rudder_1","flaps","Propeller","Spinner","Panel_0","Panel_1","glas"];
console.log("=== Source-frame bounds (center | extent) ===");
for (const t of targets) {
  const b = meshBounds(t);
  if (!b) { console.log(`${t}: not found`); continue; }
  console.log(`${t}: center=[${b.center.map(v=>v.toFixed(2)).join(", ")}] ext=[${b.ext.map(v=>v.toFixed(2)).join(", ")}]`);
}

// Orientation correction applied by loader
const orientation = new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5);
console.log("\n=== After orientation (sim frame: nose=-Z, right=+X, up=+Y) ===");
for (const t of targets) {
  const b = meshBounds(t);
  if (!b) continue;
  const c = new THREE.Vector3(...b.center).applyQuaternion(orientation);
  console.log(`${t}: center=[${c.toArray().map(v=>v.toFixed(2)).join(", ")}]`);
}