import fs from "fs";

const gltf = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));

// Map mesh -> geometry accessor bounds
function meshBounds(meshIndex) {
  const mesh = gltf.meshes[meshIndex];
  const out = {};
  for (const prim of mesh.primitives) {
    const acc = gltf.accessors[prim.attributes?.POSITION ?? -1];
    if (acc && acc.min && acc.max) {
      out.pos = { min: acc.min, max: acc.max };
    }
  }
  return out;
}

const wanted = ["leftaileron", "rightaileron", "elevatorleft", "elevatorright", "elevatortrim", "rudder", "rudder_1", "flaps"];

console.log("Nodes matching control-surface names:");
for (const [i, node] of gltf.nodes.entries()) {
  const name = (node.name || "").toLowerCase();
  if (wanted.some(w => name === w) || name.includes("rudder") || name.includes("elev") || name.includes("flap") || name.includes("aileron")) {
    console.log(`  node ${i}: name='${node.name}' mesh=${node.mesh} translation=${node.translation ? node.translation.map(v=>v.toFixed(3)).join(",") : "none"}`);
    if (node.mesh !== undefined) {
      const b = meshBounds(node.mesh);
      if (b.pos) console.log(`    bounds min=${b.pos.min.map(v=>v.toFixed(3)).join(",")} max=${b.pos.max.map(v=>v.toFixed(3)).join(",")}`);
    }
  }
}

// Also print scene root children to understand hierarchy
console.log("\nScene roots:");
for (const s of gltf.scenes) {
  console.log("  scene nodes:", s.nodes.map(i => gltf.nodes[i].name));
}