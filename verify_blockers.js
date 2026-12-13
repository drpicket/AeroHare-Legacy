// Runtime verification script to check blocker mesh state
// Add this to browser console or test harness

import { AircraftAssetLoader } from './src/aircraftAssetLoader.js';

const loader = new AircraftAssetLoader();

async function verifyBlockers() {
  const result = await loader.load('cessna172', 'high');
  
  if (!result.ok) {
    console.error('Failed to load aircraft:', result.reason);
    return;
  }
  
  const scene = result.scene;
  
  console.log("=== Blocker Mesh Verification ===\n");
  
  // Find all meshes with blockers_mat material or blocker names
  let blockerCount = 0;
  scene.traverse((node) => {
    if (!node.isMesh) return;
    
    const mat = node.material;
    const byMaterial = mat && mat.name === "blockers_mat";
    const byName = /panel_blocker|sun_and_view_blocker/i.test(node.name);
    
    if (byMaterial || byName) {
      console.log(`Found blocker: ${node.name}`);
      console.log(`  Is Mesh: ${node.isMesh}`);
      console.log(`  Material name: ${mat?.name || 'none'}`);
      console.log(`  Visible: ${node.visible}`);
      console.log(`  Parent visible: ${node.parent?.visible || 'no parent'}`);
      console.log(`  Local position: ${node.position.toArray()}`);
      console.log(`  Local rotation: ${node.rotation.toArray()}`);
      
      // Check world matrix
      node.updateMatrixWorld(true);
      console.log(`  World matrix:`);
      console.log(node.matrixWorld.elements);
      
      // Check parent chain
      let current = node;
      let depth = 0;
      while (current.parent && depth < 10) {
        console.log(`  Parent[${depth}]: ${current.parent.name} - visible: ${current.parent.visible}`);
        current = current.parent;
        depth++;
      }
      
      blockerCount++;
      console.log();
    }
  });
  
  console.log(`Total blocker meshes found: ${blockerCount}`);
}

verifyBlockers();
