// Read-only diagnostic: compute oriented SeatMounts centers and the cockpit
// anchor using the exact same math as tools/cockpit_obstruction.mjs and the
// cockpitAnchorFromSeatCenters helper in src/aircraftAssetLoader.js.
import fs from "node:fs";
import path from "node:path";

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));
const bin = fs.readFileSync(path.resolve("assets/c172/c172-common.bin"));

const ORIENTATION_QUAT = [-0.5, -0.5, -0.5, 0.5];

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

const seatCenters = [];
for (const ni of gltf.nodes.keys()) {
  const node = gltf.nodes[ni];
  if (node.mesh === undefined || !/seatmounts/i.test(node.name)) continue;
  const world = worldMatrix(ni);
  const mesh = gltf.meshes[node.mesh];
  const pos = readAccessor(mesh.primitives[0].attributes.POSITION);
  let min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (let i = 0; i < pos.length/3; i++) {
    const p = transformPoint(world, [pos[i*3],pos[i*3+1],pos[i*3+2]]);
    for (let j=0;j<3;j++){ min[j]=Math.min(min[j],p[j]); max[j]=Math.max(max[j],p[j]); }
  }
  const center = [(min[0]+max[0])/2, (min[1]+max[1])/2, (min[2]+max[2])/2];
  seatCenters.push({ name: node.name, center });
  console.log(`${node.name}: center=[${center.map(v=>v.toFixed(3)).join(', ')}] bbox=[${min.map(v=>v.toFixed(2)).join(', ')} .. ${max.map(v=>v.toFixed(2)).join(', ')}]`);
}

// Replicate cockpitAnchorFromSeatCenters exactly:
// front row = seats with z - minZ < 0.5; left seat = smallest x;
// anchor = (x, y + 0.73, z - 0.27)
const frontZ = Math.min(...seatCenters.map(c => c.center[2]));
const frontRow = seatCenters.filter(c => c.center[2] - frontZ < 0.5);
const leftSeat = frontRow.reduce((a, b) => (b.center[0] < a.center[0] ? b : a));
const anchor = [leftSeat.center[0], leftSeat.center[1] + 0.73, leftSeat.center[2] - 0.27];
console.log("\nFront-row seats (z - frontZ < 0.5):", frontRow.map(s => `${s.name} (dz=${(s.center[2]-frontZ).toFixed(3)})`));
console.log("Selected seat:", leftSeat.name, "center:", leftSeat.center.map(v=>v.toFixed(3)));
console.log("cockpitAnchorFromSeatCenters:", anchor.map(v=>v.toFixed(3)));
console.log("Hardcoded render anchor (cockpit_obstruction.mjs / cockpit_render.mjs):", [-0.239, 0.125, -0.203]);