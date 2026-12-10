import fs from "fs";
const g = JSON.parse(fs.readFileSync("assets/c172/c172-common.gltf", "utf8"));
const nodes = g.nodes || [];
const meshes = g.meshes || [];
const anims = g.animations || [];
const scenes = g.scenes || [];

console.log("=== Scenes ===", JSON.stringify(scenes));
console.log("=== Animation clips ===", anims.length, anims.map(a => a.name));
console.log("=== Node count ===", nodes.length);
console.log("=== Mesh count ===", meshes.length);

console.log("\n=== Nodes with names (name | mesh | children | translation | rotation) ===");
nodes.forEach((n, i) => {
  const name = n.name || `(node ${i})`;
  const mesh = n.mesh !== undefined ? `mesh#${n.mesh}` : "no-mesh";
  const kids = (n.children || []).length;
  const t = n.translation ? JSON.stringify(n.translation) : "no-trans";
  const r = n.rotation ? JSON.stringify(n.rotation) : "no-rot";
  console.log(`[${i}] ${name} | ${mesh} | children=${kids} | T=${t} | R=${r}`);
});

console.log("\n=== Mesh names ===");
meshes.forEach((m, i) => console.log(`mesh[${i}] name=${m.name || "(none)"} primitives=${m.primitives.length}`));

console.log("\n=== Search control surface / cockpit keywords ===");
const kw = ["aileron", "elevator", "rudder", "prop", "cockpit", "panel", "instrument", "glass", "windshield", "spoiler", "flap"];
nodes.forEach((n, i) => {
  const name = (n.name || "").toLowerCase();
  if (kw.some(k => name.includes(k))) {
    console.log(`MATCH node[${i}] "${n.name}" mesh=${n.mesh} children=${(n.children||[]).length}`);
  }
});