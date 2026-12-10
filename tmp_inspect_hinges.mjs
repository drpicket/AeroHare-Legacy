import * as THREE from "./vendor/three.module.js";
import { GLTFLoader } from "./vendor/jsm/loaders/GLTFLoader.js";
import { computeHinge } from "./src/controlSurfaces.js";

const loader = new GLTFLoader();
const gltf = await loader.loadAsync("http://localhost:8001/assets/c172/c172-common.gltf");
const scene = gltf.scene;

const byName = new Map();
scene.traverse((n) => { if (!byName.has(n.name.toLowerCase())) byName.set(n.name.toLowerCase(), n); });

const roles = {
  aileronL: "leftaileron", aileronR: "rightaileron",
  elevatorLeft: "elevatorleft", elevatorRight: "elevatorright",
  elevatorTrim: "elevatortrim", rudder: "rudder", flaps: "flaps",
};

for (const [role, name] of Object.entries(roles)) {
  const node = byName.get(name);
  if (!node) { console.log(`${role}: NOT FOUND (${name})`); continue; }
  if (!node.geometry) { console.log(`${role}: no geometry (node type ${node.type}, name '${node.name}')`); continue; }
  node.updateMatrix();
  if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
  const b = node.geometry.boundingBox;
  const { axis, point } = computeHinge(node, role);
  console.log(`${role}: name='${node.name}' parent='${node.parent?.name}' type=${node.type}`);
  console.log(`  node.position=${node.position.toArray().map(v=>v.toFixed(3)).join(",")}`);
  console.log(`  node.scale=${node.scale.toArray().map(v=>v.toFixed(3)).join(",")}`);
  console.log(`  bbox min=${b.min.toArray().map(v=>v.toFixed(3)).join(",")} max=${b.max.toArray().map(v=>v.toFixed(3)).join(",")}`);
  console.log(`  hinge axis=${axis} point=${point.toArray().map(v=>v.toFixed(3)).join(",")}`);
}

// Also list all node names containing 'rudder' or 'elev' or 'flap' or 'aileron'
console.log("\nAll matching node names:");
scene.traverse((n) => {
  const k = n.name.toLowerCase();
  if (k.includes("rudder") || k.includes("elev") || k.includes("flap") || k.includes("aileron")) {
    console.log(`  '${n.name}' type=${n.type} geometry=${!!n.geometry} parent='${n.parent?.name}'`);
  }
});