import fs from "node:fs";
import path from "node:path";

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));

// ---- 1. All nodes: name, mesh ref, parent, rotation ----
console.log("=== Nodes with mesh references (blocker-related and control surfaces) ===");
const wanted = new Set(["panel_blocker", "sun_and_view_blocker", "wing", "vstab", "rudder", "rudder_1", "leftaileron", "rightaileron", "elevatorleft", "elevatorright", "elevatortrim", "flaps"]);
for (let ni = 0; ni < gltf.nodes.length; ni++) {
  const node = gltf.nodes[ni];
  const nm = (node.name || "").toLowerCase();
  if (node.mesh === undefined) continue;
  const mesh = gltf.meshes[node.mesh];
  const matIdx = mesh.primitives?.[0]?.material;
  const matName = matIdx !== undefined ? gltf.materials[matIdx]?.name : "(none)";
  const interesting = wanted.has(nm) || /blocker/i.test(node.name || "") || matName === "blockers_mat";
  if (!interesting) continue;
  console.log(`node[${ni}] name="${node.name}" mesh="${mesh.name}" mat="${matName}" parent=${node.parent ?? -1} rotation=${JSON.stringify(node.rotation || null)} translation=${JSON.stringify(node.translation || null)}`);
}

// ---- 2. Materials named blockers_mat and their users ----
console.log("\n=== Materials named 'blockers_mat' ===");
for (let mi = 0; mi < gltf.materials.length; mi++) {
  const m = gltf.materials[mi];
  if (m.name === "blockers_mat") {
    console.log(`material[${mi}] name="${m.name}" alphaMode=${m.alphaMode} baseColorFactor=${JSON.stringify(m.color?.baseColorFactor)}`);
  }
}

// ---- 3. Meshes named *blocker* and which nodes reference them ----
console.log("\n=== Meshes with 'blocker' in mesh name ===");
for (let mi = 0; mi < gltf.meshes.length; mi++) {
  const mesh = gltf.meshes[mi];
  if (/blocker/i.test(mesh.name || "")) {
    const matIdx = mesh.primitives?.[0]?.material;
    console.log(`mesh[${mi}] name="${mesh.name}" mat="${gltf.materials[matIdx]?.name}" primitives=${mesh.primitives.length}`);
    // find nodes referencing this mesh
    const refs = gltf.nodes.filter((n, ni) => n.mesh === mi).map((n, ni) => `node "${n.name}"`);
    console.log(`  referenced by nodes: ${refs.join(", ")}`);
  }
}

// ---- 4. Scene root children hierarchy (top levels) ----
console.log("\n=== Scene graph top levels ===");
const sceneNode = gltf.scenes[0].node ?? 0;
function walk(ni, depth) {
  const node = gltf.nodes[ni];
  const pad = "  ".repeat(depth);
  const meshInfo = node.mesh !== undefined ? ` mesh="${gltf.meshes[node.mesh]?.name}" mat="${gltf.materials[gltf.meshes[node.mesh].primitives?.[0]?.material ?? -1]?.name}"` : "";
  console.log(`${pad}node "${node.name}"${meshInfo} rot=${JSON.stringify(node.rotation || null)}`);
  if (depth < 3 && node.children) {
    for (const c of node.children) walk(c, depth + 1);
  }
}
walk(sceneNode, 0);