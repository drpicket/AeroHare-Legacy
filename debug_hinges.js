// Runtime debug script for hinge axis verification
// Run this in browser console to inspect control surface hinge axes

import * as THREE from 'three';
import { AircraftAssetLoader } from './src/aircraftAssetLoader.js';
import { computeHinge } from './src/controlSurfaces.js';

const loader = new AircraftAssetLoader();

async function debugHinges() {
  const result = await loader.load('cessna172', 'high');
  
  if (!result.ok) {
    console.error('Failed to load aircraft:', result.reason);
    return;
  }
  
  const scene = result.scene;
  const parts = result.parts;
  
  console.log("=== Control Surface Hinge Analysis ===\n");
  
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
      console.log(`  Pivot axis: ${pivot.userData.hingeAxis}`);
      console.log(`  Pivot rotation: ${pivot.rotation.toArray()}`);
      console.log(`  Pivot world matrix:`);
      pivot.updateMatrixWorld(true);
      console.log(pivot.matrixWorld.elements);
    } else {
      console.log(`  No hinge pivot found`);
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

debugHinges();
