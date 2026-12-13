import fs from "node:fs";
import path from "node:path";

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));

// Build parent map from children arrays (GLTF hierarchy is via children).
const parentOf = new Map();
for (let ni = 0; ni < gltf.nodes.length; ni++) {
  const n = gltf.nodes[ni];
  if (n.children) {
    for (const c of n.children) parentOf.set(c, ni);
  }
}

function chain(ni) {
  const out = [];
  let cur = ni;
  while (cur >= 0) {
    const n = gltf.nodes[cur];
    const rot = n.rotation ? ` rot=${JSON.stringify(n.rotation)}` : "";
    const mesh = n.mesh !== undefined ? ` mesh="${gltf.meshes[n.mesh]?.name}"` : "";
    out.push(`"${n.name}"${mesh}${rot}`);
    cur = parentOf.get(cur) ?? -1;
  }
  out.reverse();
  return out.join(" -> ");
}

console.log("=== Parent chains (via children arrays) ===");
const targets = [17, 19, 20, 35, 36, 37, 51, 66, 73];
for (const ni of targets) {
  const n = gltf.nodes[ni];
  console.log(`node[${ni}] "${n.name}": ${chain(ni)}`);
}

console.log("\n=== wing children detail ===");
const wing = gltf.nodes[32];
for (const c of wing.children) {
  const n = gltf.nodes[c];
  console.log(`  child[${c}] "${n.name}" mesh=${n.mesh ?? "none"}`);
}

console.log("\n=== vstab children detail ===");
const vstab = gltf.nodes[40];
for (const c of vstab.children) {
  const n = gltf.nodes[c];
  console.log(`  child[${c}] "${n.name}" mesh=${n.mesh ?? "none"}`);
}

console.log("\n=== rudder children detail ===");
const rudder = gltf.nodes[58];
for (const c of rudder.children) {
  const n = gltf.nodes[c];
  console.log(`  child[${c}] "${n.name}" mesh=${n.mesh ?? "none"}`);
}

console.log("\n=== Are blocker nodes reachable from scene? ===");
const sceneNodes = new Set(gltf.scenes[0].nodes);
for (const ni of [66, 73]) {
  const n = gltf.nodes[ni];
  const inScene = sceneNodes.has(ni);
  const parent = parentOf.get(ni);
  console.log(`node[${ni}] "${n.name}" inSceneNodes=${inScene} parent=${parent ?? "ORPHAN (no parent, not scene root)"}`);
}

console.log("\n=== Which scene-root nodes have children containing control surfaces? ===");
for (const ni of sceneNodes) {
  const n = gltf.nodes[ni];
  if (n.children && n.children.some((c) => [17,19,20,35,36,37,51].includes(c))) {
    console.log(`scene-root "${n.name}" (node ${ni}) children include control surfaces: ${JSON.stringify(n.children)}`);
  }
}