// Runtime verification script for both issues
// Run this in browser console to gather actual runtime data

import { AircraftAssetLoader } from './src/aircraftAssetLoader.js';
import { computeHinge } from './src/controlSurfaces.js';
import * as THREE from 'three';

const loader = new AircraftAssetLoader();

async function runtimeVerification() {
  console.log("=== Runtime Verification ===\n");
  
  const result = await loader.load('cessna172', 'high');
  
  if (!result.ok) {
    console.error('Failed to load aircraft:', result.reason);
    return;
  }
  
  const scene = result.scene;
  const parts = result.parts;
  
  // Issue 1: Cockpit blockers
  console.log("ISSUE 1: COCKPIT BLOCKERS");
  console.log("-" * 40);
  
  let blockerCount = 0;
  scene.traverse((node) => {
    if (!node.isMesh) return;
    
    const mat = node.material;
    const byMaterial = mat && mat.name === "blockers_mat";
    const byName = /panel_blocker|sun_and_view_blocker/i.test(node.name);
    
    if (byMaterial || byName) {
      console.log(`Blocker found: ${node.name}`);
      console.log(`  Is Mesh: ${node.isMesh}`);
      console.log(`  Material name: ${mat?.name || 'none'}`);
      console.log(`  Material type: ${mat?.constructor?.name || 'unknown'}`);
      console.log(`  Visible: ${node.visible}`);
      console.log(`  Parent visible: ${node.parent?.visible || 'no parent'}`);
      console.log(`  Local position: ${node.position.toArray()}`);
      console.log(`  Local rotation: ${node.rotation.toArray()}`);
      
      // Check world matrix
      node.updateMatrixWorld(true);
      console.log(`  World matrix elements:`);
      console.log(node.matrixWorld.elements);
      
      // Check parent chain visibility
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
  console.log(`Expected: 2 (panel_blocker and sun_and_view_blocker)`);
  console.log();
  
  // Issue 2: Control surface hinge axes
  console.log("ISSUE 2: CONTROL SURFACE HINGE AXES");
  console.log("-" * 40);
  
  const surfaces = ['aileronL', 'aileronR', 'elevatorLeft', 'elevatorRight', 'elevatorTrim', 'rudder', 'flaps'];
  
  for (const role of surfaces) {
    const mesh = parts[role];
    
    if (!mesh || !mesh.isObject3D || !mesh.geometry) {
      console.log(`${role}: No mesh found or missing geometry`);
      continue;
    }
    
    console.log(`${role} (${mesh.name}):`);
    
    // Find the hinge pivot if it exists
    const pivot = mesh.parent;
    if (pivot && pivot.userData.isHingePivot) {
      console.log(`  Pivot axis (userData.hingeAxis): ${pivot.userData.hingeAxis}`);
      console.log(`  Pivot rotation: ${pivot.rotation.toArray()}`);
      console.log(`  Pivot world matrix:`);
      pivot.updateMatrixWorld(true);
      console.log(pivot.matrixWorld.elements);
    } else {
      console.log(`  No hinge pivot found (parent may not be pivot)`);
    }
    
    // Compute hinge info
    try {
      const hingeInfo = computeHinge(mesh, role);
      console.log(`  Computed hinge axis: ${hingeInfo.axis}`);
      console.log(`  Hinge point: ${hingeInfo.point.toArray()}`);
    } catch (err) {
      console.log(`  Error computing hinge: ${err.message}`);
    }
    
    // Check parent hierarchy
    let current = mesh;
    let chainDepth = 0;
    while (current.parent && chainDepth < 10) {
      const parentName = current.parent.name;
      const parentRotation = current.parent.quaternion;
      console.log(`  Parent[${chainDepth}]: ${parentName} - rotation: ${parentRotation.toArray()}`);
      current = current.parent;
      chainDepth++;
    }
    
    console.log();
  }
}

runtimeVerification();
