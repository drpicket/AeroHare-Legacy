// ---------------------------------------------------------------------------
// Phase 5 verification: cockpit instrument panel layout / framing.
//
// Verifies the rendered cockpit view after the eye-anchor fix:
//   1. camera mode is cockpit
//   2. eye-to-panel distance supports frustum fit (>= 0.5 m)
//   3. eye is horizontally centred on the panel face (offset <= 0.02 m)
//   4. all panel corners project inside the viewport with margin, and the
//      panel spans >= 70% of viewport width (dashboard framing)
//   5. raycasts from the camera to panel interior points hit cockpit_panel_face
//      first (no occlusion by fuselage/seats/blockers)
//   6. CanvasTexture gauges are still drawn (white text + bezel strokes per cell)
//   7. screenshot captured for manual inspection
//
// Usage: node tools/cockpit_layout_verify.mjs
// Requires: puppeteer-core, Chrome, HTTP server on :8000.
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";
const OUT_DIR = "tools/screenshots";
mkdirSync(OUT_DIR, { recursive: true });

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); pass++; }
  catch (e) { console.log(`FAIL: ${name}\n  ${e.message}`); fail++; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(page, predicate, timeoutMs = 15000, intervalMs = 100) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await page.evaluate(predicate)) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function press(page, key) { await page.keyboard.down(key); }
async function release(page, key) { await page.keyboard.up(key); }

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: "new",
    args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(URL, { waitUntil: "networkidle2", timeout: 30000 });

    await waitFor(page, () => !!window.__simDebug);
    await page.click("#btn-start");
    await sleep(300);

    // Enter cockpit view (KeyC cycles chase -> cockpit -> tower)
    await press(page, "KeyC");
    await release(page, "KeyC");
    await sleep(1200); // eased camera transition (TRANSITION_TIME = 0.6s)

    const mode = await page.evaluate(() => window.__simDebug.getCameraMode());
    check("camera mode is cockpit", () => {
      if (mode !== "cockpit") throw new Error(`expected cockpit, got ${mode}`);
    });

    // --- Geometry / framing checks ------------------------------------------
    const geo = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const camera = d.camera;
      const cockpit = d.cockpit;
      const face = cockpit.face;

      // Eye (cockpit anchor) world position and panel face world position.
      const anchor = d.scene.getObjectByName("cockpit_anchor");
      const eyeWorld = anchor ? anchor.getWorldPosition(new THREE.Vector3()) : null;
      const faceWorld = face.getWorldPosition(new THREE.Vector3());

      // Panel corners in world space (PlaneGeometry 0.9 x 0.225, tilted).
      const hw = face.geometry.parameters.width / 2;
      const hh = face.geometry.parameters.height / 2;
      const corners = [
        new THREE.Vector3(-hw, -hh, 0),
        new THREE.Vector3(hw, -hh, 0),
        new THREE.Vector3(-hw, hh, 0),
        new THREE.Vector3(hw, hh, 0),
      ].map((v) => face.localToWorld(v.clone()));

      // Project corners into NDC via the render camera.
      // NOTE: this vendor build's Vector3.applyMatrix4 divides by w internally,
      // so we compute the projection explicitly from matrix elements instead.
      const ndc = corners.map((c) => {
        const v = c.clone().applyMatrix4(camera.matrixWorldInverse); // view space (rigid, w=1)
        const e = camera.projectionMatrix.elements;
        const cx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12];
        const cy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
        const cz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
        const w  = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
        return new THREE.Vector3(cx / w, cy / w, cz / w);
      });

      // Raycast from camera to panel interior points (strictly inside the face).
      const raycaster = new THREE.Raycaster();
      const meshes = [];
      d.scene.traverse((node) => { if (node.isMesh) meshes.push(node); });
      const interiorOffsets = [
        [-0.8 * hw, -0.8 * hh],
        [0.8 * hw, -0.8 * hh],
        [-0.8 * hw, 0.8 * hh],
        [0.8 * hw, 0.8 * hh],
      ];
      const hits = interiorOffsets.map(([ox, oy]) => {
        const target = face.localToWorld(new THREE.Vector3(ox, oy, 0));
        const dir = target.clone().sub(camera.position).normalize();
        raycaster.set(camera.position, dir);
        const intersects = raycaster.intersectObjects(meshes, false);
        return intersects.length > 0 ? intersects[0].object.name : null;
      });

      return {
        eyeWorld: eyeWorld ? eyeWorld.toArray() : null,
        faceWorld: faceWorld.toArray(),
        corners: corners.map((c) => c.toArray()),
        ndc: ndc.map((v) => [v.x, v.y]),
        hits,
      };
    });

    // 2. Eye-panel distance (frustum fit).
    const dx = geo.eyeWorld[0] - geo.faceWorld[0];
    const dy = geo.eyeWorld[1] - geo.faceWorld[1];
    const dz = geo.eyeWorld[2] - geo.faceWorld[2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    check("eye-panel distance supports frustum fit (>= 0.5 m)", () => {
      if (dist < 0.5) throw new Error(`distance ${dist.toFixed(3)} m < 0.5 m`);
    });

    // 3. Eye horizontally centred on panel face.
    const xOff = geo.eyeWorld[0] - geo.faceWorld[0];
    check("eye horizontally centred on panel face (offset <= 0.02 m)", () => {
      if (Math.abs(xOff) > 0.02) throw new Error(`x offset ${xOff.toFixed(3)} m`);
    });

    // 4. Panel corners inside viewport with margin; width span >= 70%.
    const xs = geo.ndc.map((v) => v[0]);
    const ys = geo.ndc.map((v) => v[1]);
    const widthSpan = Math.max(...xs) - Math.min(...xs);
    const heightSpan = Math.max(...ys) - Math.min(...ys);
    check("all panel corners inside viewport (NDC [-1,1] with margin)", () => {
      for (const [x, y] of geo.ndc) {
        if (x < -0.98 || x > 0.98 || y < -0.98 || y > 0.98) {
          throw new Error(`corner NDC out of viewport: (${x.toFixed(3)}, ${y.toFixed(3)})`);
        }
      }
    });
    check("panel spans >= 70% of viewport width", () => {
      if (widthSpan < 0.7) throw new Error(`width span ${widthSpan.toFixed(3)} < 0.7`);
    });
    check("panel spans >= 20% of viewport height", () => {
      if (heightSpan < 0.2) throw new Error(`height span ${heightSpan.toFixed(3)} < 0.2`);
    });

    // 5. Raycasts hit cockpit_panel_face first (no occlusion).
    check("panel interior raycasts hit cockpit_panel_face first", () => {
      for (const name of geo.hits) {
        if (name !== "cockpit_panel_face") {
          throw new Error(`raycast hit ${name} instead of cockpit_panel_face`);
        }
      }
    });

    // 6. CanvasTexture gauges still drawn.
    const cells = await page.evaluate(() => {
      const CANVAS_W = 1024, CANVAS_H = 256, CELL_W = CANVAS_W / 6;
      const c = window.__simDebug.cockpit;
      const img = c.ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
      const data = img.data;
      const out = [];
      for (let i = 0; i < 6; i++) {
        const x0 = Math.floor(i * CELL_W);
        let white = 0, bezelStroke = 0;
        for (let y = 0; y < CANVAS_H; y++) {
          for (let x = x0; x < x0 + CELL_W; x++) {
            const idx = (y * CANVAS_W + x) * 4;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            if (r > 200 && g > 200 && b > 200) white++;
            if (r > 180 && g > 180 && b > 180 && Math.abs(r - g) < 20 && Math.abs(g - b) < 20) bezelStroke++;
          }
        }
        out.push({ white, bezelStroke });
      }
      return out;
    });
    check("gauges rendered (white text + bezel strokes per cell)", () => {
      for (const c of cells) {
        if (c.white < 5) throw new Error("missing white text/ticks");
        if (c.bezelStroke < 5) throw new Error("missing bezel stroke");
      }
    });

    // 7. Screenshot for manual inspection.
    const shotPath = `${OUT_DIR}/phase5_layout.png`;
    await page.screenshot({ path: shotPath });
    console.log(`Screenshot saved: ${shotPath}`);
    check("screenshot captured", () => {});

    console.log(`\nResults: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });