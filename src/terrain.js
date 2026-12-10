import * as THREE from "three";
import { CONFIG } from "./config.js";

// ---------------------------------------------------------------------------
// Deterministic value-noise terrain heightfield. The same function is used for
// both the mesh and physics, so ground contact stays consistent.
// ---------------------------------------------------------------------------

function hash2(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5456;
  return n - Math.floor(n);
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  const u = smooth(xf), v = smooth(zf);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(x, z, octaves = 4) {
  let amp = 0.5, freq = 1, sum = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq);
    amp *= 0.5;
    freq *= 2;
  }
  return sum; // roughly 0..1
}

// Smoothstep helper used for the airport plateau blend.
function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Terrain height (m) at world x/z. Flat plateau around the airport. */
export function terrainHeight(x, z) {
  const base = fbm(x * 0.0012, z * 0.0012) * 46 - 12;
  const ridge = Math.abs(fbm(x * 0.0006 + 17.3, z * 0.0006 - 4.1, 3)) * 34;
  let h = base + ridge;

  // Blend toward the airport plateau near the runway.
  const dist = Math.sqrt(x * x + z * z);
  const blend = smoothstep(CONFIG.plateauRadiusInner, CONFIG.plateauRadiusOuter, dist);
  h = CONFIG.airportElev * (1 - blend) + h * blend;

  // Hard flatten inside the runway rectangle.
  if (Math.abs(x) <= CONFIG.runwayWidth / 2 + 6 && Math.abs(z) <= CONFIG.runwayLength / 2 + 20) {
    h = CONFIG.airportElev;
  }
  return h;
}

/** Build the terrain mesh with height-based vertex colors. */
export function buildTerrain() {
  const size = CONFIG.terrainSize;
  const seg = CONFIG.terrainSegments;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);

    // Color bands: underwater, shore sand, grass, rock, snow.
    if (h < CONFIG.waterLevel + 0.5) {
      c.setHex(0x2a6a8f); // shallow water floor
    } else if (h < 2.5) {
      c.setHex(0xd8c690); // beach sand
    } else if (h < 40) {
      const t = fbm(x * 0.01, z * 0.01);
      c.setRGB(0.22 + t * 0.10, 0.52 + t * 0.12, 0.24 + t * 0.06); // fields/grass
    } else if (h < 65) {
      c.setRGB(0.45, 0.42, 0.40); // rock
    } else {
      c.setRGB(0.92, 0.94, 0.97); // snow
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = "terrain";
  return mesh;
}

/** Large water plane at sea level. */
export function buildWater() {
  const geo = new THREE.PlaneGeometry(CONFIG.terrainSize * 2, CONFIG.terrainSize * 2, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1c5e8a,
    roughness: 0.35,
    metalness: 0.1,
    transparent: true,
    opacity: 0.92,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = CONFIG.waterLevel;
  mesh.name = "water";
  return mesh;
}