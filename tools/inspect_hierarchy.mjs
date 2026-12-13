import fs from "node:fs";
import path from "node:path";

const gltfPath = path.resolve("assets/c172/c172-common.gltf");
const gltf = JSON.parse(fs.readFileSync(gltfPath, "utf8"));

console.log("=== scenes ===");
console.log(JSON.stringify(gltf.scenes, null, 2));

console.log("\n=== Nodes named wing/vstab/rudder (any node, with or without mesh) ===");
for (let ni = 0; ni < gltf.nodes.length; ni++) {
  const n = gltf.nodes[ni];
  const nm = (n.name || "").toLowerCase();
  if (nm === "wing" || nm === "vstab" || nm === "rudder" || nm.includes("vstab") || nm.includes("rudder")) {
    console.log(`node[${ni}] name="${n.name}" mesh=${n.mesh ?? "none"} parent=${n.parent ?? "none"} rotation=${JSON.stringify(n.rotation)} translation=${JSON.stringify(n.translation)} children=${JSON.stringify(n.children || [])}`);
  }
}

console.log("\n=== Control-surface nodes: parent chain + rotation ===");
const csNames = ["leftaileron", "rightaileron", "elevatorleft", "elevatorright", "elevatortrim", "rudder_1", "flaps"];
for (const nm of csNames) {
  const ni = gltf.nodes.findIndex((n) => n.name === nm);
  if (ni < 0) { console.log(`node "${nm}" NOT FOUND`); continue; }
  // walk parent chain
  let cur = ni;
  const chain = [];
  while (cur >= 0) {
    const n = gltf.nodes[cur];
    chain.push(`${n.name}${n.rotation ? ` rot=${JSON.stringify(n.rotation)}` : ""}${n.mesh !== undefined ? ` mesh=${gltf.meshes[n.mesh]?.name}` : ""}`);
    cur = n.parent ?? -1;
  }
  chain.reverse();
  console.log(`"${nm}" chain: ${chain.join(" -> ")}`);
}

console.log("\n=== Which nodes are listed in scene.nodes ===");
for (let si = 0; si < gltf.scenes.length; si++) {
  console.log(`scene[${si}] nodes=${JSON.stringify(gltf.scenes[si].nodes)}`);
}

console.log("\n=== All nodes with a rotation quaternion ===");
for (let ni = 0; ni < gltf.nodes.length; ni++) {
  const n = gltf.nodes[ni];
  if (n.rotation) {
    console.log(`node[${ni}] "${n.name}" rot=${JSON.stringify(n.rotation)} mesh=${n.mesh ?? "none"} parent=${n.parent ?? "none"}`);
  }
}