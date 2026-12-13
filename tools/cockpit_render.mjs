import fs from "node:fs";
import path from "node:path";
import { png } from "./png_writer.mjs";

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));
const bin = fs.readFileSync(path.resolve("assets/c172/c172-common.bin"));

const anchor = [-0.239, 0.125, -0.203];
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
// Camera looks along -Z (forward), up = +Y, right = +X.
// Camera-space: v_cam = world - anchor. Front vertices have v_cam.z < 0.

const img = new Uint8Array(W * H * 3); // background dark
// z-buffer
const zbuf = new Float64Array(W * H).fill(Infinity);
// mesh id buffer to know which mesh covers each pixel
const meshBuf = new Int32Array(W * H).fill(-1);

// Simple lighting: ambient + directional from camera forward (-Z)
const lightDir = [0, 0, -1]; // camera forward
const ambient = 0.25;
const lightColor = [0.8, 0.85, 0.95]; // slightly blue-ish directional

function matColor(mat) {
  const c = mat?.color?.baseColorFactor;
  if (!c) return [0.5, 0.5, 0.5, 1];
  return c;
}

function shade(color, normal, matAlpha) {
  // Lambert
  let nl = 0;
  const dot = normal[0]*lightDir[0] + normal[1]*lightDir[1] + normal[2]*lightDir[2];
  nl = Math.max(0, -dot); // facing camera (-Z forward => normal.z negative faces camera)
  // Actually camera looks -Z; a surface facing camera has normal pointing toward camera = +Z? 
  // Surface normal pointing toward camera means normal dot (camera forward) > 0? camera forward = -Z.
  // A front-facing surface normal points toward camera, i.e., toward +Z relative to camera. dot with -Z <0.
  // Use abs to be safe (two-sided).
  nl = Math.abs(dot);
  const r = color[0] * (ambient + nl * lightColor[0]);
  const g = color[1] * (ambient + nl * lightColor[1]);
  const b = color[2] * (ambient + nl * lightColor[2]);
  return [r, g, b, matAlpha];
}

function rasterizeTriangle(v0, v1, v2, color, matId, alpha) {
  // v0,v1,v2 are camera-space positions [x,y,z]
  // Project to screen
  function proj(v) {
    if (v[2] >= 0) return null; // behind camera
    const sx = (v[0] / -v[2]) * focal + W / 2;
    const sy = (-v[1] / -v[2]) * focal + H / 2;
    return { x: sx, y: sy, z: v[2] };
  }
  const p0 = proj(v0), p1 = proj(v1), p2 = proj(v2);
  if (!p0 || !p1 || !p2) return;
  // Compute normal for shading
  const e1 = [v1[0]-v0[0], v1[1]-v0[1], v1[2]-v0[2]];
  const e2 = [v2[0]-v0[0], v2[1]-v0[1], v2[2]-v0[2]];
  const normal = [
    e1[1]*e2[2] - e1[2]*e2[1],
    e1[2]*e2[0] - e1[0]*e2[2],
    e1[0]*e2[1] - e1[1]*e2[0]
  ];
  const nlen = Math.sqrt(normal[0]*normal[0]+normal[1]*normal[1]+normal[2]*normal[2]) || 1;
  const unitNormal = [normal[0]/nlen, normal[1]/nlen, normal[2]/nlen];
  const [r, g, b] = shade(color, unitNormal, 1);

  // Bounding box
  const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
  const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      // Barycentric
      const ax = p0.x, ay = p0.y;
      const bx = p1.x, by = p1.y;
      const cx = p2.x, cy = p2.y;
      const det = (bx-ax)*(cy-ay) - (cx-ax)*(by-ay);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((x-ax)*(cy-ay) - (cx-ax)*(y-ay)) / det;
      const v = ((bx-ax)*(y-ay) - (x-ax)*(by-ay)) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const z = u * p0.z + v * p1.z + (1 - u - v) * p2.z;
      const idx = y * W + x;
      if (z < zbuf[idx]) {
        zbuf[idx] = z;
        meshBuf[idx] = matId;
        // Blend if alpha < 1
        if (alpha < 1) {
          img[idx*3]   = Math.round(img[idx*3] * (1-alpha) + r * 255 * alpha);
          img[idx*3+1] = Math.round(img[idx*3+1] * (1-alpha) + g * 255 * alpha);
          img[idx*3+2] = Math.round(img[idx*3+2] * (1-alpha) + b * 255 * alpha);
        } else {
          img[idx*3]   = Math.round(r * 255);
          img[idx*3+1] = Math.round(g * 255);
          img[idx*3+2] = Math.round(b * 255);
        }
      }
    }
  }
}

// Render meshes near the cockpit (bounding box center within 2 units of anchor)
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
  const matAlpha = mat?.doubleSided ? 1 : (mat?.color?.baseColorFactor?.[3] ?? 1);
  // Actually alphaMode BLEND => use baseColorFactor[3]
  let alpha = 1;
  if (mat?.alphaMode === "BLEND") alpha = mat?.color?.baseColorFactor?.[3] ?? 1;
  const color = matColor(mat);

  // transform vertices to camera space
  const camPts = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const p = transformPoint(world, [pos[i*3], pos[i*3+1], pos[i*3+2]]);
    camPts.push([p[0] - anchor[0], p[1] - anchor[1], p[2] - anchor[2]]);
  }
  // bounding box check
  let minZ = Infinity;
  for (const p of camPts) if (p[2] < minZ) minZ = p[2];
  // Skip meshes entirely behind camera
  if (minZ >= 0) continue;
  // Check distance: bounding box center within 3 units
  let cx=0,cy=0,cz=0;
  for (const p of camPts) { cx+=p[0]; cy+=p[1]; cz+=p[2]; }
  cx/=camPts.length; cy/=camPts.length; cz/=camPts.length;
  const dist = Math.sqrt(cx*cx+cy*cy+cz*cz);
  if (dist > 3) continue;

  for (let i = 0; i < idx.length; i += 3) {
    const a = camPts[idx[i]], b = camPts[idx[i+1]], c = camPts[idx[i+2]];
    rasterizeTriangle(a, b, c, color, meshIdx, alpha);
  }
  rendered.push({ meshIdx, name: mesh.name, matName: mat?.name, alpha, dist });
}

console.log("Rendered meshes near cockpit:", rendered.length);
for (const r of rendered) {
  console.log(`mesh=${r.name} mat=${r.matName} alpha=${r.alpha} dist=${r.dist.toFixed(2)}`);
}

// Report center pixel
const cx = Math.floor(W/2), cy = Math.floor(H/2);
const idx = cy * W + cx;
console.log(`\nCenter pixel RGB: ${img[idx*3]}, ${img[idx*3+1]}, ${img[idx*3+2]}`);
console.log(`Center pixel mesh index: ${meshBuf[idx]}`);
if (meshBuf[idx] >= 0) {
  const mesh = gltf.meshes[meshBuf[idx]];
  const ni = gltf.nodes.findIndex(n => n.mesh === meshBuf[idx]);
  console.log(`Center mesh: ${mesh.name} node=${gltf.nodes[ni]?.name} mat=${gltf.materials[mesh.primitives[0].material]?.name}`);
}

// Write PNG
const raw = Buffer.alloc(W * H * 3 + W); // + filter bytes per row
for (let y = 0; y < H; y++) {
  raw[y*(W*3+1)] = 0; // filter type 0
  for (let x = 0; x < W; x++) {
    const s = y*W+x;
    raw[y*(W*3+1)+1 + x*3] = img[s*3];
    raw[y*(W*3+1)+1 + x*3+1] = img[s*3+1];
    raw[y*(W*3+1)+1 + x*3+2] = img[s*3+2];
  }
}
const pngBuf = png(W, H, raw);
fs.writeFileSync(path.resolve("tools/cockpit_render.png"), pngBuf);
console.log("Wrote tools/cockpit_render.png");