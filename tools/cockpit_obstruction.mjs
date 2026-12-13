import fs from "node:fs";
import path from "node:path";

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));
const binPath = path.resolve("assets/c172/c172-common.bin");
const bin = fs.readFileSync(binPath);

// Oriented cockpit anchor (-0.239, 0.125, -0.203); camera looks forward = -Z.
const anchor = [-0.239, 0.125, -0.203];
const dir = [0, 0, -1];

// Scene orientation quaternion applied at the scene root by the loader.
const ORIENTATION_QUAT = [-0.5, -0.5, -0.5, 0.5];

// ---- decode accessors ----
function readAccessor(index) {
  const acc = gltf.accessors[index];
  const bv = gltf.bufferViews[acc.bufferView];
  const offset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const count = acc.count;
  const n = acc.type === "VEC3" ? 3 : acc.type === "VEC2" ? 2 : 1;
  const out = new Float32Array(count * n);
  for (let i = 0; i < count; i++)
    for (let j = 0; j < n; j++)
      out[i * n + j] = bin.readFloatLE(offset + i * 12 + j * 4);
  return out;
}
function readIndices(index) {
  const acc = gltf.accessors[index];
  const bv = gltf.bufferViews[acc.bufferView];
  const offset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const count = acc.count;
  if (acc.componentType === 5125) {
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) out[i] = bin.readUInt32LE(offset + i * 4);
    return out;
  }
  const out = new Uint16Array(count);
  for (let i = 0; i < count; i++) out[i] = bin.readUInt16LE(offset + i * 2);
  return out;
}

// ---- 4x4 matrix helpers (row-major, column vectors) ----
function identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
function mul(a, b) {
  const out = new Array(16);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[r*4+k] * b[k*4+c];
      out[r*4+c] = s;
    }
  return out;
}
function quatMat(q) {
  const [x, y, z, w] = q;
  const m = identity();
  m[0] = 1 - 2*(y*y+z*z); m[1] = 2*(x*y-z*w); m[2] = 2*(x*z+y*w);
  m[4] = 2*(x*y+z*w); m[5] = 1 - 2*(x*x+z*z); m[6] = 2*(y*z-x*w);
  m[8] = 2*(x*z-y*w); m[9] = 2*(y*z+x*w); m[10] = 1 - 2*(x*x+y*y);
  return m;
}
function nodeMat4(node) {
  const m = quatMat(node.rotation || [0, 0, 0, 1]);
  const t = node.translation || [0, 0, 0];
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2];
  if (node.scale) {
    const s = node.scale;
    for (let r = 0; r < 4; r++) {
      m[r*4+0] *= s[0]; m[r*4+1] *= s[1]; m[r*4+2] *= s[2];
    }
  }
  return m;
}
function worldMatrix(nodeIdx) {
  let world = quatMat(ORIENTATION_QUAT);
  const stack = [];
  let cur = nodeIdx;
  while (cur >= 0) { stack.push(cur); cur = gltf.nodes[cur].parent ?? -1; }
  for (let i = stack.length - 1; i >= 0; i--)
    world = mul(world, nodeMat4(gltf.nodes[stack[i]]));
  return world;
}
function transformPoint(m, p) {
  return [
    m[0]*p[0] + m[1]*p[1] + m[2]*p[2] + m[12],
    m[3]*p[0] + m[4]*p[1] + m[5]*p[2] + m[13],
    m[6]*p[0] + m[7]*p[1] + m[8]*p[2] + m[14]
  ];
}

// Direction-agnostic ray-triangle intersection: plane intersection + barycentric.
function rayTri(o, d, a, b, c) {
  const e1 = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
  const e2 = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
  const n = [
    e1[1]*e2[2] - e1[2]*e2[1],
    e1[2]*e2[0] - e1[0]*e2[2],
    e1[0]*e2[1] - e1[1]*e2[0]
  ];
  const denom = n[0]*d[0] + n[1]*d[1] + n[2]*d[2];
  if (Math.abs(denom) < 1e-12) return null; // parallel
  const t = -(n[0]*(o[0]-a[0]) + n[1]*(o[1]-a[1]) + n[2]*(o[2]-a[2])) / denom;
  if (t < 0) return null; // behind ray origin
  const hit = [o[0]+t*d[0], o[1]+t*d[1], o[2]+t*d[2]];
  // Barycentric containment on the triangle plane (hit lies on plane).
  const w = [hit[0]-a[0], hit[1]-a[1], hit[2]-a[2]];
  const e1e1 = e1[0]*e1[0] + e1[1]*e1[1] + e1[2]*e1[2];
  const e2e2 = e2[0]*e2[0] + e2[1]*e2[1] + e2[2]*e2[2];
  const e1e2 = e1[0]*e2[0] + e1[1]*e2[1] + e1[2]*e2[2];
  const wE1 = w[0]*e1[0] + w[1]*e1[1] + w[2]*e1[2];
  const wE2 = w[0]*e2[0] + w[1]*e2[1] + w[2]*e2[2];
  const det = e1e1*e2e2 - e1e2*e1e2;
  if (Math.abs(det) < 1e-12) return null; // degenerate triangle
  const u = (wE1*e2e2 - wE2*e1e2) / det;
  const v = (wE2*e1e1 - wE1*e1e2) / det;
  if (u < 0 || v < 0 || u + v > 1) return null;
  return t;
}

// ---- report oriented bounding boxes of cockpit-relevant meshes ----
const relevant = new Set(["glas","leftwindow","rightwindow","panel_blocker","sun_and_view_blocker","Panel_0","Panel_1","panel_up","SeatMounts.0","SeatMounts.1","SeatMounts.2"]);
console.log("Oriented bounding boxes (cockpit-relevant meshes):");
for (const ni of gltf.nodes.keys()) {
  const node = gltf.nodes[ni];
  if (node.mesh === undefined || !relevant.has(node.name)) continue;
  const world = worldMatrix(ni);
  const mesh = gltf.meshes[node.mesh];
  const pos = readAccessor(mesh.primitives[0].attributes.POSITION);
  let min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (let i = 0; i < pos.length/3; i++) {
    const p = transformPoint(world, [pos[i*3],pos[i*3+1],pos[i*3+2]]);
    for (let j=0;j<3;j++){ min[j]=Math.min(min[j],p[j]); max[j]=Math.max(max[j],p[j]); }
  }
  const matName = gltf.materials[mesh.primitives[0].material]?.name;
  console.log(`node ${node.name} mesh=${mesh.name} mat=${matName} bbox=[${min.map(v=>v.toFixed(2)).join(', ')} .. ${max.map(v=>v.toFixed(2)).join(', ')}] ext=[${max.map((v,i)=>(v-min[i]).toFixed(2)).join(', ')}]`);
}

// ---- ray-cast forward from anchor against all meshes, report nearest hits ----
console.log("\nForward ray hits from cockpit anchor (sorted by distance):");
const hits = [];
for (let meshIdx = 0; meshIdx < gltf.meshes.length; meshIdx++) {
  const mesh = gltf.meshes[meshIdx];
  const ni = gltf.nodes.findIndex(n => n.mesh === meshIdx);
  if (ni < 0) continue;
  const world = worldMatrix(ni);
  const pos = readAccessor(mesh.primitives[0].attributes.POSITION);
  const idx = readIndices(mesh.primitives[0].indices);
  const matIndex = mesh.primitives[0].material;
  const mat = gltf.materials[matIndex];
  const pts = [];
  for (let i = 0; i < pos.length/3; i++)
    pts.push(transformPoint(world, [pos[i*3],pos[i*3+1],pos[i*3+2]]));
  let nearest = null;
  for (let i = 0; i < idx.length; i += 3) {
    const t = rayTri(anchor, dir, pts[idx[i]], pts[idx[i+1]], pts[idx[i+2]]);
    if (t !== null && (nearest === null || t < nearest.t))
      nearest = { t, meshName: mesh.name, nodeName: gltf.nodes[ni].name, matName: mat?.name };
  }
  if (nearest) hits.push(nearest);
}
hits.sort((a,b) => a.t - b.t);
for (const h of hits.slice(0, 20)) {
  console.log(`t=${h.t.toFixed(3)} mesh=${h.meshName} node=${h.nodeName} mat=${h.matName}`);
}
if (hits.length === 0) console.log("No forward-ray hits found.");