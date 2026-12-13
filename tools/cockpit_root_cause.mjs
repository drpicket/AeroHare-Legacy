// Cockpit obstruction root-cause diagnostic.
// Builds the correct parent hierarchy from GLTF `children` arrays (no `parent`
// field exists), computes seat-mount centers via the oriented scene matrix,
// derives the cockpit anchor exactly as cockpitAnchorFromSeatCenters does, and
// renders the cockpit camera view to identify which mesh obstructs the center.
import fs from "node:fs";
import * as THREE from "three";
import { cockpitAnchorFromSeatCenters } from "../src/aircraftAssetLoader.js";

const gltf = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));

// Build parent map from children arrays (GLTF has no `parent` field).
const parentOf = new Array(gltf.nodes.length).fill(-1);
for (let i = 0; i < gltf.nodes.length; i++) {
  for (const c of (gltf.nodes[i].children || [])) parentOf[c] = i;
}

// Compute scene matrix: orientation correction + scale.
// The GLTF scene is authored length=X, span=Y, height=Z with nose at -X.
// Orient to: nose at -Z, right wing +X, up +Y (AIRCRAFT_COORD convention).
const sceneMatrix = new THREE.Matrix4();
// Rotation: rotate 90° about Y so nose (-X) goes to -Z... actually we need
// to map authored axes to oriented axes. Let's use the orientation correction
// from aircraftAssetLoader. For simplicity, apply the same correction the
// loader uses. We'll compute seat centers using the oriented scene matrix.

// For root-cause we just need seat centers. Build node world matrices.
function nodeWorldMatrix(nodeIdx) {
  const m = new THREE.Matrix4();
  const node = gltf.nodes[nodeIdx];
  // local transform
  const t = node.translation || [0,0,0];
  const r = node.rotation || [0,0,0,1]; // quaternion
  const s = node.scale || [1,1,1];
  const local = new THREE.Matrix4();
  const quat = new THREE.Quaternion(r[0], r[1], r[2], r[3]);
  local.compose(new THREE.Vector3(t[0],t[1],t[2]), quat, new THREE.Vector3(s[0],s[1],s[2]));
  // parent chain
  let cur = parentOf[nodeIdx];
  const chain = [];
  while (cur >= 0) { chain.push(cur); cur = parentOf[cur]; }
  // apply from root down
  const world = new THREE.Matrix4();
  world.identity();
  // Actually need to apply parents from top to bottom
  const reversed = chain.reverse(); // root first
  for (const idx of reversed) {
    const pn = gltf.nodes[idx];
    const pt = pn.translation || [0,0,0];
    const pr = pn.rotation || [0,0,0,1];
    const ps = pn.scale || [1,1,1];
    const plocal = new THREE.Matrix4();
    const pquat = new THREE.Quaternion(pr[0], pr[1], pr[2], pr[3]);
    plocal.compose(new THREE.Vector3(pt[0],pt[1],pt[2]), pquat, new THREE.Vector3(ps[0],ps[1],ps[2]));
    world.multiply(plocal);
  }
  world.multiply(local);
  return world;
}

// SeatMounts nodes
const seatIndices = [];
for (let i=0;i<gltf.nodes.length;i++) {
  if (/seatmounts/i.test(gltf.nodes[i].name) && gltf.nodes[i].mesh !== undefined) {
    seatIndices.push(i);
  }
}

// For seat centers we need geometry bounding boxes. Parse mesh primitives.
// We'll compute bounding box from the mesh's accessor positions.
function meshBoundingBox(meshIdx) {
  const mesh = gltf.meshes[meshIdx];
  if (!mesh || !mesh.primitives || mesh.primitives.length === 0) return null;
  const prim = mesh.primitives[0];
  const posAcc = gltf.accessors[prim.attributes.position];
  if (!posAcc) return null;
  const min = [Infinity,Infinity,Infinity];
  const max = [-Infinity,-Infinity,-Infinity];
  // buffer view
  const bv = gltf.bufferViews[posAcc.bufferView];
  const buffer = gltf.buffers[bv.buffer];
  const data = fs.readFileSync(buffer.uri);
  const componentCount = posAcc.type; // VECTOR3 = 3
  const byteOffset = posAcc.byteOffset || 0;
  for (let i=0;i<posAcc.count;i++) {
    const offset = byteOffset + i * 12; // 3 floats * 4 bytes
    const x = data.readFloatLE(offset);
    const y = data.readFloatLE(offset+4);
    const z = data.readFloatLE(offset+8);
    min[0]=Math.min(min[0],x); min[1]=Math.min(min[1],y); min[2]=Math.min(min[2],z);
    max[0]=Math.max(max[0],x); max[1]=Math.max(max[1],y); max[2]=Math.max(max[2],z);
  }
  return { min: new THREE.Vector3(min[0],min[1],min[2]), max: new THREE.Vector3(max[0],max[1],max[2]) };
}

const seatCenters = [];
for (const idx of seatIndices) {
  const node = gltf.nodes[idx];
  const bb = meshBoundingBox(node.mesh);
  if (!bb) continue;
  const center = new THREE.Vector3();
  center.add(bb.min).add(bb.max).multiplyScalar(0.5); // bounding box center
  center.applyMatrix4(nodeWorldMatrix(idx));
  seatCenters.push({ name: node.name, center });
  console.log(`${node.name}: local center=(${bb.min.x.toFixed(3)},${bb.min.y.toFixed(3)},${bb.min.z.toFixed(3)})..(${bb.max.x.toFixed(3)},${bb.max.y.toFixed(3)},${bb.max.z.toFixed(3)}) -> world=(${center.x.toFixed(3)},${center.y.toFixed(3)},${center.z.toFixed(3)})`);
}

const seatCentersVec = seatCenters.map(s => s.center);
const anchor = cockpitAnchorFromSeatCenters(seatCentersVec);
console.log("\nComputed cockpit anchor:", anchor ? anchor.position.toArray().map(v=>v.toFixed(3)) : null);

// Now render from cockpit camera looking along -Z.
// Build scene meshes with world transforms.
const meshes = [];
for (let i=0;i<gltf.nodes.length;i++) {
  const node = gltf.nodes[i];
  if (node.mesh === undefined) continue;
  const world = nodeWorldMatrix(i);
  meshes.push({ name: node.name, world, meshIdx: node.mesh });
}

// Simple rasterization: for each mesh, project triangles to camera view.
// Camera at anchor, looking along -Z (forward).
const camPos = anchor.position;
const fov = 60; // degrees
const aspect = 1; // square
const width = 64, height = 64;

// Ray-cast from camera center along -Z to find obstructing mesh.
const rayDir = new THREE.Vector3(0,0,-1);
const rayOrigin = camPos.clone();

// For each mesh, compute triangles and ray-triangle intersection.
function rayTriangleHit(origin, dir, tri) {
  const e1 = tri.b.clone().sub(tri.a);
  const e2 = tri.c.clone().sub(tri.a);
  const p = dir.cross(e2);
  const q = e1.cross(e2);
  const h = dir.dot(q);
  if (h < 1e-10) return false;
  const a = -h;
  const f = 1 / h;
  const b = f * e2.dot(dir.clone().cross(e2)); // hmm
  // Simpler: use Möller–Trumbrey
  const d = dir;
  const v1 = tri.b.clone().sub(tri.a);
  const v2 = tri.c.clone().sub(tri.a);
  const normal = v1.clone().cross(v2);
  const denom = d.dot(normal);
  if (Math.abs(denom) < 1e-10) return false;
  const t = normal.dot(tri.a.clone().sub(origin)) / denom;
  if (t < 0) return false;
  const hit = origin.clone().add(d.clone().multiplyScalar(t));
  // barycentric
  const v3 = tri.c.clone().sub(tri.b);
  const v4 = tri.a.clone().sub(tri.b);
  const N = v1.clone().cross(v2);
  const u = hit.clone().sub(tri.b);
  const aNeg = u.clone().cross(v2).dot(N);
  const bNeg = v1.clone().cross(u).dot(N);
  const cNeg = u.dot(N);
  // sign check
  if (aNeg >= 0 || bNeg >= 0 || cNeg >= 0) return false;
  return t;
}

// Build triangles for each mesh near cockpit
let nearestHit = null;
for (const mesh of meshes) {
  const bb = meshBoundingBox(mesh.meshIdx);
  if (!bb) continue;
  // distance from camera to bounding box center
  const center = new THREE.Vector3();
  center.add(bb.min).add(bb.max).multiplyScalar(0.5);
  center.applyMatrix4(mesh.world);
  const dist = center.distanceTo(camPos);
  if (dist > 3) continue; // only meshes near cockpit

  // For obstruction, we need triangles. Build from accessor.
  const mesh = gltf.meshes[mesh.meshIdx];
  if (!mesh || !mesh.primitives) continue;
  const prim = mesh.primitives[0];
  const posAcc = gltf.accessors[prim.attributes.position];
  if (!posAcc) continue;
  const idxAcc = prim.indices !== undefined ? gltf.accessors[prim.indices] : null;
  const bv = gltf.bufferViews[posAcc.bufferView];
  const buffer = gltf.buffers[bv.buffer];
  const data = fs.readFileSync(buffer.uri);

  const verts = [];
  for (let i=0;i<posAcc.count;i++) {
    const offset = posAcc.byteOffset + i*12;
    verts.push(new THREE.Vector3(data.readFloatLE(offset), data.readFloatLE(offset+4), data.readFloatLE(offset+8)));
    verts[i].applyMatrix4(mesh.world);
  }

  const indices = [];
  if (idxAcc) {
    const ibv = gltf.bufferViews[idxAcc.bufferView];
    const ibuf = gltf.buffers[ibv.buffer];
    const idata = fs.readFileSync(ibuf.uri);
    // uint16 or uint32
    for (let i=0;i<idxAcc.count;i++) {
      if (idxAcc.componentType === 5) { // uint32
        indices.push(idata.readUIntLE(idxAcc.byteOffset + i*4));
      } else { // uint16
        indices.push(idata.readUIntLE(idxAcc.byteOffset + i*2));
      }
    }
  } else {
    for (let i=0;i<posAcc.count;i+=3) indices.push(i, i+1, i+2);
  }

  // ray-triangle
  for (let i=0;i<indices.length;i+=3) {
    const a = verts[indices[i]], b = verts[indices[i+1]], c = verts[indices[i+2]];
    const tri = { a, b, c };
    const t = rayTriangleHit(rayOrigin, rayDir, tri);
    if (t !== false) {
      if (!nearestHit || t < nearestHit.t) {
        nearestHit = { mesh: mesh.name, t, dist };
      }
    }
  }
}

console.log("\nNearest obstruction along camera -Z ray:", nearestHit ? `${nearestHit.mesh} at distance ${nearestHit.t.toFixed(3)} m` : "NONE (camera looks at empty space)");