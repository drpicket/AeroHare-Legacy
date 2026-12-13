import fs from "node:fs";
import path from "node:path";
import { png } from "./png_writer.mjs";

// Verifies the procedural cockpit panel face (src/cockpit.js) is visible from
// the cockpit camera and not occluded by Panel_0 / glass. Reuses the camera
// model of cockpit_render.mjs but adds the panel-face plane as an extra mesh
// and uses CORRECT depth ordering (closest surface wins).

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));
const bin = fs.readFileSync(path.resolve("assets/c172/c172-common.bin"));

const anchor = [-0.239, 0.125, -0.203];
const ORIENTATION_QUAT = [-0.5, -0.5, -0.5, 0.5];

// Panel face geometry constants (must match src/cockpit.js)
const FACE_W = 0.90;
const FACE_H = 0.225;
const FACE_X = 0.005;
const FACE_Y = 0.11;
const FACE_Z = -0.325;
const FACE_TILT_RAD = 0.20;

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

// ---- matrix helpers ----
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

// ---- render setup ----
const W = 400, H = 300;
const fovDeg = 60;
const focal = H / (2 * Math.tan((fovDeg / 2) * Math.PI / 180));

const img = new Uint8Array(W * H * 3);
const depthBuf = new Float64Array(W * H).fill(Infinity); // distance from camera; closest wins
const meshBuf = new Int32Array(W * H).fill(-1);

const PANEL_FACE_ID = -2; // sentinel id for procedural panel face

function shade(color, normal) {
  const dot = normal[0]*0 + normal[1]*0 + normal[2]*(-1); // light from camera forward (-Z)
  const nl = Math.abs(dot);
  const r = color[0] * (0.25 + nl * 0.8);
  const g = color[1] * (0.25 + nl * 0.85);
  const b = color[2] * (0.25 + nl * 0.95);
  return [r, g, b];
}

function rasterizeTriangle(v0, v1, v2, color, meshId) {
  function proj(v) {
    if (v[2] >= 0) return null; // behind camera
    const sx = (v[0] / -v[2]) * focal + W / 2;
    const sy = (-v[1] / -v[2]) * focal + H / 2;
    return { x: sx, y: sy, depth: -v[2] }; // depth = distance ahead of camera (positive)
  }
  const p0 = proj(v0), p1 = proj(v1), p2 = proj(v2);
  if (!p0 || !p1 || !p2) return;
  const e1 = [v1[0]-v0[0], v1[1]-v0[1], v1[2]-v0[2]];
  const e2 = [v2[0]-v0[0], v2[1]-v0[1], v2[2]-v0[2]];
  const normal = [
    e1[1]*e2[2] - e1[2]*e2[1],
    e1[2]*e2[0] - e1[0]*e2[2],
    e1[0]*e2[1] - e1[1]*e2[0]
  ];
  const nlen = Math.sqrt(normal[0]**2+normal[1]**2+normal[2]**2) || 1;
  const [r, g, b] = shade(color, [normal[0]/nlen, normal[1]/nlen, normal[2]/nlen]);

  const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
  const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const ax = p0.x, ay = p0.y, bx = p1.x, by = p1.y, cx = p2.x, cy = p2.y;
      const det = (bx-ax)*(cy-ay) - (cx-ax)*(by-ay);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((x-ax)*(cy-ay) - (cx-ax)*(y-ay)) / det;
      const v = ((bx-ax)*(y-ay) - (x-ax)*(by-ay)) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const depth = u * p0.depth + v * p1.depth + (1 - u - v) * p2.depth;
      const idx = y * W + x;
      if (depth < depthBuf[idx]) { // closest surface wins
        depthBuf[idx] = depth;
        meshBuf[idx] = meshId;
        img[idx*3]   = Math.round(r * 255);
        img[idx*3+1] = Math.round(g * 255);
        img[idx*3+2] = Math.round(b * 255);
      }
    }
  }
}

// ---- Build panel face plane corners (target frame, aircraftGroup identity) ----
function buildPanelFaceCorners() {
  const hw = FACE_W / 2, hh = FACE_H / 2;
  // PlaneGeometry local corners in XY plane facing +Z
  const local = [
    [-hw, -hh, 0],
    [ hw, -hh, 0],
    [ hw,  hh, 0],
    [-hw,  hh, 0]
  ];
  // Apply rotation.x = FACE_TILT_RAD (top leans toward pilot +Z)
  const cos = Math.cos(FACE_TILT_RAD), sin = Math.sin(FACE_TILT_RAD);
  const corners = local.map(([x, y, z]) => {
    // rotate about X: y' = y*cos - z*sin ; z' = y*sin + z*cos
    const ry = y * cos - z * sin;
    const rz = y * sin + z * cos;
    return [x + FACE_X, ry + FACE_Y, rz + FACE_Z];
  });
  return corners;
}

// ---- Rasterize GLTF meshes near cockpit ----
const rendered = [];
for (let meshIdx = 0; meshIdx < gltf.meshes.length; meshIdx++) {
  const mesh = gltf.meshes[meshIdx];
  if (!mesh.primitives || mesh.primitives.length === 0) continue;
  const ni = gltf.nodes.findIndex(n => n.mesh === meshIdx);
  if (ni < 0) continue;
  const world = worldMatrix(ni);
  const pos = readAccessor(mesh.primitives[0].attributes.POSITION);
  const idx = readIndices(mesh.primitives[0].indices);
  const mat = gltf.materials[mesh.primitives[0].material];
  const color = mat?.color?.baseColorFactor || [0.5, 0.5, 0.5, 1];

  const camPts = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const p = transformPoint(world, [pos[i*3], pos[i*3+1], pos[i*3+2]]);
    camPts.push([p[0] - anchor[0], p[1] - anchor[1], p[2] - anchor[2]]);
  }
  let minZ = Infinity;
  for (const p of camPts) if (p[2] < minZ) minZ = p[2];
  if (minZ >= 0) continue; // entirely behind camera

  for (let i = 0; i < idx.length; i += 3) {
    const a = camPts[idx[i]], b = camPts[idx[i+1]], c = camPts[idx[i+2]];
    rasterizeTriangle(a, b, c, color, meshIdx);
  }
  rendered.push({ meshIdx, name: mesh.name });
}

// ---- Rasterize procedural panel face (two triangles) ----
const corners = buildPanelFaceCorners();
// camera-space: subtract anchor (aircraftGroup identity => world == target frame)
const camCorners = corners.map(([x, y, z]) => [x - anchor[0], y - anchor[1], z - anchor[2]]);
// Triangle 1: corners 0,1,2 ; Triangle 2: corners 0,2,3
rasterizeTriangle(camCorners[0], camCorners[1], camCorners[2], [0.9, 0.9, 0.85], PANEL_FACE_ID);
rasterizeTriangle(camCorners[0], camCorners[2], camCorners[3], [0.9, 0.9, 0.85], PANEL_FACE_ID);

// ---- Report ----
const cx = Math.floor(W/2), cy = Math.floor(H/2);
const idx = cy * W + cx;
const centerMesh = meshBuf[idx];
const centerDepth = depthBuf[idx];

console.log("GLTF meshes rasterized:", rendered.length);
console.log(`Panel face corners (target frame): ${JSON.stringify(corners)}`);
console.log(`Panel face camera-space corners:   ${JSON.stringify(camCorners)}`);
console.log(`Center pixel mesh id: ${centerMesh} (PANEL_FACE_ID=${PANEL_FACE_ID})`);
console.log(`Center pixel depth: ${centerDepth.toFixed(4)} m`);

const faceVisible = centerMesh === PANEL_FACE_ID;
console.log(`\nPanel face visible at screen center: ${faceVisible ? "YES" : "NO"}`);

// Depth sanity: panel face should be closer than Panel_0 rear surface.
// Panel_0 rear edge world z = -0.33 => camera-space depth = -(-0.33 - (-0.203)) = 0.127
const panelFaceDepth = -(FACE_Z - anchor[2]); // = -(-0.325 +0.203)=0.122
const panel0RearDepth = -(-0.33 - anchor[2]); // 0.127
console.log(`Panel face depth: ${panelFaceDepth.toFixed(4)} m`);
console.log(`Panel_0 rear-edge depth: ${panel0RearDepth.toFixed(4)} m`);
const faceCloser = panelFaceDepth < panel0RearDepth;
console.log(`Panel face closer than Panel_0 rear edge: ${faceCloser ? "YES" : "NO"}`);

const pass = faceVisible && faceCloser;
console.log(`\nVERDICT: ${pass ? "PASS" : "FAIL"}`);

// Write PNG
const raw = Buffer.alloc(W * H * 3 + W);
for (let y = 0; y < H; y++) {
  raw[y*(W*3+1)] = 0;
  for (let x = 0; x < W; x++) {
    const s = y*W+x;
    raw[y*(W*3+1)+1 + x*3]   = img[s*3];
    raw[y*(W*3+1)+1 + x*3+1] = img[s*3+1];
    raw[y*(W*3+1)+1 + x*3+2] = img[s*3+2];
  }
}
fs.writeFileSync(path.resolve("tools/cockpit_panel_visibility.png"), png(W, H, raw));
console.log("Wrote tools/cockpit_panel_visibility.png");