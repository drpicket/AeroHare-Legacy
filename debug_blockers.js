// Runtime debug script for cockpit blocker analysis
// Run this in browser console to inspect blocker mesh state

import * as THREE from 'three';
import { AircraftAssetLoader } from './src/aircraftAssetLoader.js';

const loader = new AircraftAssetLoader();

async function debugBlockers() {
  const result = await loader.load('cessna172', 'high');
  
  if (!result.ok) {
    console.error('Failed to load aircraft:', result.reason);
    return;
  }
  
  const scene = result.scene;
  
  // Find blocker nodes
  const blockerNodes = [];
  scene.traverse((node) => {
    if (node.name === 'panel_blocker' || node.name === 'sun_and_view_blocker') {
      blockerNodes.push(node);
    }
  });
  
  console.log(`Found ${blockerNodes.length} blocker nodes`);
  
  for (const node of blockerNodes) {
    console.log(`\n=== ${node.name} ===`);
    console.log(`  Type: ${node.constructor.name}`);
    console.log(`  Is Mesh: ${node.isMesh || false}`);
    console.log(`  Visible: ${node.visible}`);
    console.log(`  Parent visible: ${node.parent?.visible || 'no parent'}`);
    
    // Material info
    if (node.material) {
      console.log(`  Material name: ${node.material.name}`);
      console.log(`  Material type: ${node.material.constructor.name}`);
    } else {
      console.log(`  No material`);
    }
    
    // Transform info
    console.log(`  Local position: ${node.position.toArray()}`);
    console.log(`  Local rotation: ${node.rotation.toArray()}`);
    console.log(`  World matrix:`);
    node.updateMatrixWorld(true);
    console.log(node.matrixWorld.elements);
    
    // Check parent chain visibility
    let current = node;
    let chainDepth = 0;
    while (current.parent && chainDepth < 10) {
      console.log(`  Parent[${chainDepth}]: ${current.parent.name} - visible: ${current.parent.visible}`);
      current = current.parent;
      chainDepth++;
    }
  }
}

debugBlockers();
