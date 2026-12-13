// Read-only diagnostic: cockpit obstruction + control-surface hinge analysis.
// Parses assets/c172/c172-common.gltf directly (no WebGL), applies the loader's
// orientation quaternion, and reports mesh geometry near the cockpit anchor and
// hinge-axis behavior for each control surface role.
import fs from "fs";
import * as THREE from "three";

const orientation = new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5);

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

// Source-frame world matrices
const world = new Array(nodes.length);
const parentOf = new Array(nodes.length).fill(-1);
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
  world[i] = (parent !== null && parent >= 0) ? mul(world[parent], M) : M;
  parentOf[i] = parent;
  for (const c of n.children || []) walk(c, i);
}
for (const r of sceneRoots) walk(r, null);

function orientVec(v) {
  return new THREE.Vector3(...v).applyQuaternion(orientation).toArray();
}

// Oriented bounding box for a mesh index (all primitives)
function orientedBox(mi) {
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
      const w = orientVec(apply(world[ni], c));
      for (let k=0;k<3;k++){ mn[k]=Math.min(mn[k],w[k]); mx[k]=Math.max(mx[k],w[k]); }
    }
  }
  return { min: mn, max: mx, center: mn.map((v,i)=>(v+mx[i])/2), ext: mx.map((v,i)=>v-mn[i]) };
}

function meshIdxForNodeName(name) {
  for (let i=0;i<nodes.length;i++)
    if (nodes[i].name === name && nodes[i].mesh !== undefined) return nodes[i].mesh;
  return -1;
}

// --- Cockpit anchor (same logic as loader) ---
const seatNodes = [];
for (let i=0;i<nodes.length;i++)
  if (/seatmounts/i.test(nodes[i].name || "") && nodes[i].mesh !== undefined) seatNodes.push(i);
const seatCenters = seatNodes.map(i => orientedBox(nodes[i].mesh).center);
const frontZ = Math.min(...seatCenters.map(c => c[2]));
const frontRow = seatCenters.filter(c => c[2] - frontZ < 0.5);
const leftSeat = frontRow.reduce((a,b) => b[0] < a[0] ? b : a);
const anchor = [leftSeat[0], leftSeat[1] + 0.73, leftSeat[2] - 0.27];
console.log("Cockpit anchor (oriented):", anchor.map(v=>v.toFixed(3)).join(", "));

// --- Ray-grid from cockpit camera along oriented forward (-Z) ---
// Camera looks along -Z with identity rotation (plus small pitch offset ignored here).
function rayBoxHit(origin, dir, box) {
  // Standard slab method against an oriented AABB.
  let tmin = -Infinity, tmax = Infinity;
  for (let k = 0; k < 3; k++) {
    const d = dir[k], o = origin[k];
    const lo = box.min[k], hi = box.max[k];
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
    } else {
      let t1 = (lo - o) / d, t2 = (hi - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0) return null;
  return tmin < 0 ? 0 : tmin; // camera inside box counts as hit at 0
}

// Gather all meshes with oriented boxes
const meshInfos = [];
for (let i=0;i<nodes.length;i++) {
  if (nodes[i].mesh === undefined) continue;
  const box = orientedBox(nodes[i].mesh);
  if (!box) continue;
  const mat = g.materials?.[g.meshes[nodes[i].mesh].materials?.[0] ?? -1];
  const matName = mat?.name || "?";
  const base = mat?.pbr_base_factor ? mat.pbr_base_factor : null;
  meshInfos.push({ node: i, name: nodes[i].name, box, matName, base, hidden: nodes[i].name.match(/panel_blocker|sun_and_view_blocker/i) });
}

// Ray grid: 7x5 rays across a ~60deg FOV
const fov = 60 * Math.PI/180;
const aspect = 800/480;
const hits = [];
for (let iy=0; iy<5; iy++) {
  for (let ix=0; ix<7; ix++) {
    const ax = (ix/6 - 0.5) * fov * aspect;
    const ay = (iy/4 - 0.5) * fov;
    // direction in oriented frame: forward -Z, right +X, up +Y
    const dir = new THREE.Vector3(Math.tan(ax), Math.tan(ay), -1).normalize();
    let nearest = null;
    for (const mi of meshInfos) {
      const t = rayBoxHit(anchor, dir.toArray(), mi.box);
      if (t !== null && (nearest === null || t < nearest.t)) nearest = { name: mi.name, mat: mi.matName, hidden: mi.hidden, t };
    }
    hits.push({ ix, iy, nearest });
  }
}
console.log("\nRay-grid hits from cockpit camera (oriented forward):");
const byName = new Map();
for (const h of hits) {
  if (h.nearest) {
    const key = h.nearest.name + " (" + h.nearest.mat + (h.nearest.hidden ? " [hidden]" : "") + ")";
    byName.set(key, (byName.get(key)||0)+1);
  }
}
for (const [k,v] of [...byName.entries()].sort((a,b)=>b[1]-a[1])) console.log(`  ${k}: ${v} rays`);

// Meshes whose oriented bbox contains the anchor or is within 1m ahead
console.log("\nMeshes enclosing/near anchor:");
for (const mi of meshInfos) {
  const inside = anchor[0]>=mi.box.min[0]&&anchor[0]<=mi.box.max[0]&&anchor[1]>=mi.box.min[1]&&anchor[1]<=mi.box.max[1]&&anchor[2]>=mi.box.min[2]&&anchor[2]<=mi.box.max[2];
  const dist = Math.sqrt(anchor.reduce((s,v,i)=>s+(v-mi.box.center[i])**2,0));
  if (inside || dist < 1.0) {
    console.log(`  ${mi.name} (${mi.matName}) ext=${mi.box.ext.map(v=>v.toFixed(2)).join(",")} center=${mi.box.center.map(v=>v.toFixed(2)).join(",")} dist=${dist.toFixed(2)} inside=${inside}${mi.hidden?" [hidden]":""}`);
  }
}

// --- Control surface analysis ---
const ROLE_NAMES = {
  aileronL: ["leftaileron","aileron_l","aileron_left"],
  aileronR: ["rightaileron","aileron_r","aileron_right"],
  elevatorLeft: ["elevatorleft","elevator_l","elevator_left"],
  elevatorRight: ["elevatorright","elevator_r","elevator_right"],
  rudder: ["rudder_1","rudder"],
  flaps: ["flaps","flap","flaps_1"],
};
const byLower = new Map();
for (const n of nodes) byLower.set((n.name||"").toLowerCase(), nodes.indexOf(n));

console.log("\nControl surface nodes:");
for (const [role, names] of Object.entries(ROLE_NAMES)) {
  let idx = -1;
  for (const nm of names) { const i = byLower.get(nm.toLowerCase()); if (i !== undefined) { idx = i; break; } }
  if (idx < 0) { console.log(`  ${role}: NOT FOUND`); continue; }
  const node = nodes[idx];
  // parent chain
  let chain = [];
  let p = parentOf[idx];
  while (p !== null && p >= 0) { chain.push(nodes[p].name); p = parentOf[p]; }
  const box = node.mesh !== undefined ? orientedBox(node.mesh) : null;
  console.log(`  ${role}: node="${node.name}" parentChain=${chain.join(" <- ")} hasMesh=${node.mesh !== undefined}`);
  if (box) console.log(`    oriented bbox ext=${box.ext.map(v=>v.toFixed(2)).join(",")} center=${box.center.map(v=>v.toFixed(2)).join(",")}`);
  // local transform of node
  console.log(`    local translation=${JSON.stringify(node.translation||[0,0,0])} rotation=${JSON.stringify(node.rotation||[0,0,0,1])} scale=${JSON.stringify(node.scale||[1,1,1])}`);
}