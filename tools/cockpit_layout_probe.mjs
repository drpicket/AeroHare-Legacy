// ---------------------------------------------------------------------------
// Cockpit layout probe (Phase 5 diagnostics).
// Loads the live simulator in Chrome and measures:
//   - cockpit camera anchor world position (the pilot eye point)
//   - panel face mesh position/size/rotation
//   - camera FOV / aspect and the visible cone at the panel distance
//   - seat mesh bounding boxes (occlusion risk when moving the eye back)
//   - raycast occlusion from candidate eye positions toward the panel center
// Usage: node tools/cockpit_layout_probe.mjs
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";

const browser = await puppeteer.launch({
  executablePath: CHROME_PATH,
  headless: "new",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(URL, { waitUntil: "networkidle2", timeout: 30000 });
  await page.evaluate(() => new Promise((res) => {
    const t = setInterval(() => { if (window.__simDebug) { clearInterval(t); res(); } }, 100);
  }));
  await page.click("#btn-start");
  await new Promise((r) => setTimeout(r, 500));

  const info = await page.evaluate(() => {
    const THREE = window.__simDebug.scene.constructor; // not reliable; use scene traversal
    const scene = window.__simDebug.scene;
    const camera = window.__simDebug.camera;
    const cockpit = window.__simDebug.cockpit;

    const anchor = scene.getObjectByName("cockpit_anchor");
    const anchorPos = anchor ? anchor.getWorldPosition(new anchor.position.constructor()) : null;

    // Panel face
    const face = cockpit.face;
    const facePos = face.getWorldPosition(new face.position.constructor());
    const geo = face.geometry.parameters;

    // Seat meshes near cockpit (bbox extents in aircraft-local frame)
    const seats = [];
    scene.traverse((node) => {
      if (node.isMesh && /seat/i.test(node.name)) {
        const bb = node.geometry.boundingBox;
        if (!bb) node.geometry.computeBoundingBox();
        const b = node.geometry.boundingBox;
        seats.push({
          name: node.name,
          min: [b.min.x, b.min.y, b.min.z],
          max: [b.max.x, b.max.y, b.max.z],
          worldPos: node.getWorldPosition(new node.position.constructor()).toArray(),
        });
      }
    });

    // Panel_0 mesh bbox (the model's own panel)
    let panel0 = null;
    scene.traverse((node) => {
      if (node.isMesh && /panel_0/i.test(node.name)) {
        if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
        const b = node.geometry.boundingBox;
        panel0 = {
          name: node.name,
          min: [b.min.x, b.min.y, b.min.z],
          max: [b.max.x, b.max.y, b.max.z],
          worldPos: node.getWorldPosition(new node.position.constructor()).toArray(),
        };
      }
    });

    return {
      anchorPos: anchorPos ? anchorPos.toArray() : null,
      facePos: facePos.toArray(),
      faceW: geo.width,
      faceH: geo.height,
      faceTiltX: face.rotation.x,
      fov: camera.fov,
      aspect: camera.aspect,
      seats,
      panel0,
    };
  });

  console.log("=== Live cockpit geometry ===");
  console.log("cockpit_anchor world pos:", info.anchorPos);
  console.log("panel face pos:", info.facePos, `size ${info.faceW} x ${info.faceH}, tilt ${info.faceTiltX}`);
  console.log("camera fov:", info.fov, "aspect:", info.aspect);

  // Visible cone at panel distance
  const eye = info.anchorPos;
  const dz = Math.abs(info.facePos[2] - eye[2]);
  const visW = 2 * dz * Math.tan((info.fov / 2) * Math.PI / 180) * info.aspect;
  const visH = 2 * dz * Math.tan((info.fov / 2) * Math.PI / 180);
  console.log(`eye->panel distance: ${dz.toFixed(3)} m`);
  console.log(`visible width at panel: ${visW.toFixed(3)} m (panel is ${info.faceW} m)`);
  console.log(`visible height at panel: ${visH.toFixed(3)} m (panel is ${info.faceH} m)`);
  console.log(`eye x offset from panel center: ${(eye[0] - info.facePos[0]).toFixed(3)} m`);

  console.log("\n=== Seat meshes ===");
  for (const s of info.seats) {
    const mn = s.min.map((v) => v.toFixed(2)).join(", ");
    const mx = s.max.map((v) => v.toFixed(2)).join(", ");
    const wp = s.worldPos.map((v) => v.toFixed(2)).join(", ");
    console.log(`${s.name}: local bbox [${mn}]..[${mx}] world [${wp}]`);
  }

  console.log("\n=== Panel_0 ===");
  if (info.panel0) {
    const mn = info.panel0.min.map((v) => v.toFixed(2)).join(", ");
    const mx = info.panel0.max.map((v) => v.toFixed(2)).join(", ");
    const wp = info.panel0.worldPos.map((v) => v.toFixed(2)).join(", ");
    console.log(`${info.panel0.name}: local bbox [${mn}]..[${mx}] world [${wp}]`);
  }

  // Occlusion raycast from candidate eye positions toward panel center.
  const occlusion = await page.evaluate((eyeCandidates, panelPos) => {
    const scene = window.__simDebug.scene;
    const results = [];
    for (const cand of eyeCandidates) {
      // Build raycaster manually using THREE from the scene's constructor chain:
      // use the face mesh's material texture? Simpler: use Raycaster via scene constructor trick.
      const Raycaster = window.__simDebug.cockpit.face.constructor; // Mesh constructor, not Raycaster
      // Fallback: manual ray-triangle against meshes near cockpit is heavy; instead
      // use three's Raycaster if exposed on window (vendor module may not expose it).
      results.push({ cand, note: "raycast skipped" });
    }
    return results;
  }, [[0.005, 0.125, -0.205], [0.005, 0.14, -0.05], [0.005, 0.15, 0.1]], info.facePos);

  console.log("\nOcclusion probe:", JSON.stringify(occlusion));
} finally {
  await browser.close();
}