import * as THREE from "three";
import { CONFIG } from "./config.js";

// ---------------------------------------------------------------------------
// Sky dome shader: gradient + sun glow, cheap and convincing.
// ---------------------------------------------------------------------------
function buildSky() {
  const geo = new THREE.SphereGeometry(4000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1a4c8a) },
      horizonColor: { value: new THREE.Color(0xbfd9ef) },
      sunColor: { value: new THREE.Color(0xfff3c0) },
      sunDir: { value: new THREE.Vector3(0.5, 0.45, -0.6).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = max(vDir.y, 0.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
        float sunDot = max(dot(vDir, sunDir), 0.0);
        col += sunColor * (pow(sunDot, 300.0) * 1.2 + pow(sunDot, 8.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "sky";
  return mesh;
}

// Soft cloud texture generated on a canvas (no external assets).
function makeCloudTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.6, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function buildClouds() {
  const tex = makeCloudTexture();
  const group = new THREE.Group();
  const rand = (seed) => {
    const n = Math.sin(seed * 12.9898 + 78.233) * 43758.5456;
    return n - Math.floor(n);
  };
  for (let i = 0; i < 36; i++) {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    const angle = rand(i * 1.7) * Math.PI * 2;
    const radius = 600 + rand(i * 2.3) * 2200;
    sprite.position.set(
      Math.cos(angle) * radius,
      220 + rand(i * 3.1) * 220,
      Math.sin(angle) * radius
    );
    const scale = 90 + rand(i * 4.5) * 160;
    sprite.scale.set(scale, scale * 0.5, 1);
    group.add(sprite);
  }
  group.name = "clouds";
  return group;
}

// Runway surface with painted markings (canvas texture).
export function buildRunway() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#3a3d42";
  ctx.fillRect(0, 0, 256, 64);
  // Center dashes
  ctx.fillStyle = "#e8e8e8";
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(i * 32 + 8, 30, 16, 4);
  }
  // Overrun stripes at both ends
  ctx.fillStyle = "#c8c8c8";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(4, 8 + i * 12, 20, 8);
    ctx.fillRect(232, 8 + i * 12, 20, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);

  const geo = new THREE.PlaneGeometry(CONFIG.runwayWidth, CONFIG.runwayLength);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, CONFIG.airportElev + 0.05, 0);
  mesh.receiveShadow = true;
  mesh.name = "runway";
  return mesh;
}

// Small airport: hangar, control tower, terminal, apron.
export function buildAirport() {
  const group = new THREE.Group();
  const elev = CONFIG.airportElev;

  // Apron pad beside the runway
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(40, 0.3, 30),
    new THREE.MeshStandardMaterial({ color: 0x555a60, roughness: 0.95 })
  );
  apron.position.set(30, elev + 0.15, -20);
  apron.receiveShadow = true;
  group.add(apron);

  // Hangar
  const hangar = new THREE.Mesh(
    new THREE.BoxGeometry(24, 10, 16),
    new THREE.MeshStandardMaterial({ color: 0x7a4a3a, roughness: 0.8 })
  );
  hangar.position.set(30, elev + 5, -20);
  hangar.castShadow = true;
  hangar.receiveShadow = true;
  group.add(hangar);

  // Control tower: cylinder shaft + box cab + roof
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(3, 3, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xdcd8c8, roughness: 0.7 })
  );
  shaft.position.set(38, elev + 7, 10);
  shaft.castShadow = true;
  group.add(shaft);

  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(7, 5, 7),
    new THREE.MeshStandardMaterial({ color: 0x2a6a8f, roughness: 0.4, metalness: 0.2 })
  );
  cab.position.set(38, elev + 16.5, 10);
  cab.castShadow = true;
  group.add(cab);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(5, 3, 12),
    new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.9 })
  );
  roof.position.set(38, elev + 20.5, 10);
  group.add(roof);

  // Terminal building
  const terminal = new THREE.Mesh(
    new THREE.BoxGeometry(30, 8, 12),
    new THREE.MeshStandardMaterial({ color: 0xb8b4a8, roughness: 0.8 })
  );
  terminal.position.set(-30, elev + 4, -10);
  terminal.castShadow = true;
  terminal.receiveShadow = true;
  group.add(terminal);

  // A few runway edge lights (cheap emissive spheres)
  const lightGeo = new THREE.SphereGeometry(0.3, 8, 6);
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffd060 });
  for (let z = -CONFIG.runwayLength / 2; z <= CONFIG.runwayLength / 2; z += 40) {
    const l = new THREE.Mesh(lightGeo, lightMat);
    l.position.set(CONFIG.runwayWidth / 2 + 1, elev + 0.6, z);
    group.add(l);
    const r = new THREE.Mesh(lightGeo, lightMat);
    r.position.set(-CONFIG.runwayWidth / 2 - 1, elev + 0.6, z);
    group.add(r);
  }

  group.name = "airport";
  return group;
}

/**
 * Build the full environment and lighting. Returns { group, sunLight } so the
 * main loop can move the shadow camera with the aircraft.
 */
export function buildEnvironment() {
  const group = new THREE.Group();

  const sky = buildSky();
  group.add(sky);
  group.add(buildClouds());

  // Sun disc mesh (visual) placed along the light direction
  const sunDir = new THREE.Vector3(0.5, 0.45, -0.6).normalize();
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(60, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe9a0 })
  );
  sunMesh.position.copy(sunDir.clone().multiplyScalar(3000));
  group.add(sunMesh);

  // Directional sun light with a tight shadow box that follows the aircraft
  const sunLight = new THREE.DirectionalLight(0xfff0d0, 2.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(CONFIG.shadowMapSize, CONFIG.shadowMapSize);
  const sc = sunLight.shadow.camera;
  sc.near = 1;
  sc.far = 200;
  sc.left = -CONFIG.shadowRadius;
  sc.right = CONFIG.shadowRadius;
  sc.top = CONFIG.shadowRadius;
  sc.bottom = -CONFIG.shadowRadius;
  group.add(sunLight);
  group.add(sunLight.target);

  // Hemisphere fill light for sky/ground bounce
  const hemi = new THREE.HemisphereLight(0xaad4ff, 0x3a5030, 0.55);
  group.add(hemi);

  return { group, sky, sunLight, sunMesh };
}

