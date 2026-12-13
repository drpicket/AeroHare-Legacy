// ---------------------------------------------------------------------------
// Phase 6 verification: physical control yoke + column (src/cockpitControls.js).
//
// Asserts:
//   1. cockpitControls is exposed in __simDebug and parented under the aircraft
//      hierarchy (same parent as the instrument panel face).
//   2. Neutral yoke rotations are ~0 at rest.
//   3. Direct update() mapping honours the documented sign conventions:
//        elevator +1 (nose up)  -> pivot.rotation.x > 0 (column pulled aft)
//        aileron  +1 (roll right) -> assembly.rotation.z < 0 (yoke clockwise)
//   4. Live keyboard wiring: holding KeyS (pitch up) drives pivot.rotation.x > 0;
//      holding KeyD (roll right) drives assembly.rotation.z < 0.
//   5. Yoke hub is visible from the cockpit camera (projects inside viewport).
//   6. Raycast camera->hub hits a yoke mesh first (not occluded).
//   7. Regression: instrument panel interior raycasts still hit cockpit_panel_face.
//   8. Screenshot captured for manual inspection.
//
// Usage: node tools/cockpit_yoke_verify.mjs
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

    // Enter cockpit view (KeyC cycles chase -> cockpit -> tower).
    await press(page, "KeyC");
    await release(page, "KeyC");
    await sleep(1200); // eased camera transition (TRANSITION_TIME = 0.6s)

    const mode = await page.evaluate(() => window.__simDebug.getCameraMode());
    check("camera mode is cockpit", () => {
      if (mode !== "cockpit") throw new Error(`expected cockpit, got ${mode}`);
    });

    // --- 1. Exposure + hierarchy -------------------------------------------
    const hier = await page.evaluate(() => {
      const d = window.__simDebug;
      const cc = d.cockpitControls;
      if (!cc) return { exposed: false };
      const pivot = d.scene.getObjectByName("yoke_pivot");
      const face = d.cockpit.face;
      return {
        exposed: true,
        hasPivot: !!pivot,
        sameParent: pivot && face ? pivot.parent === face.parent : false,
        pivotParentName: pivot && pivot.parent ? pivot.parent.name || "(unnamed)" : null,
      };
    });
    check("cockpitControls exposed in __simDebug", () => {
      if (!hier.exposed) throw new Error("__simDebug.cockpitControls missing");
    });
    check("yoke_pivot parented under aircraft hierarchy (same parent as panel face)", () => {
      if (!hier.hasPivot) throw new Error("yoke_pivot not found in scene");
      if (!hier.sameParent) throw new Error("yoke_pivot parent !== cockpit.face parent");
    });

    // --- 2. Neutral rotations ----------------------------------------------
    const neutral = await page.evaluate(() => {
      const cc = window.__simDebug.cockpitControls;
      return { px: cc.pivot.rotation.x, rz: cc.assembly.rotation.z };
    });
    check("neutral yoke rotations ~0 at rest", () => {
      if (Math.abs(neutral.px) > 0.01) throw new Error(`pivot.rotation.x=${neutral.px}`);
      if (Math.abs(neutral.rz) > 0.01) throw new Error(`assembly.rotation.z=${neutral.rz}`);
    });

    // --- 3. Direct update() sign-convention mapping -------------------------
    const mapping = await page.evaluate(() => {
      const cc = window.__simDebug.cockpitControls;
      cc.update({ elevator: 1, aileron: 0, rudder: 0 });
      const pitchRot = cc.pivot.rotation.x;
      cc.update({ elevator: 0, aileron: 1, rudder: 0 });
      const rollRot = cc.assembly.rotation.z;
      cc.update({ elevator: 0, aileron: 0, rudder: 0 }); // reset to neutral
      return { pitchRot, rollRot };
    });
    check("elevator +1 -> pivot.rotation.x > 0 (nose up pulls yoke aft)", () => {
      if (!(mapping.pitchRot > 0)) throw new Error(`pivot.rotation.x=${mapping.pitchRot} not > 0`);
    });
    check("aileron +1 -> assembly.rotation.z < 0 (roll right turns yoke clockwise)", () => {
      if (!(mapping.rollRot < 0)) throw new Error(`assembly.rotation.z=${mapping.rollRot} not < 0`);
    });

    // --- 4. Live keyboard wiring -------------------------------------------
    // Pitch up: hold KeyS, wait for smoothing (rate 8/s), read pivot rotation.
    await press(page, "KeyS");
    await sleep(1200);
    const pitchLive = await page.evaluate(() => window.__simDebug.cockpitControls.pivot.rotation.x);
    await release(page, "KeyS");
    await sleep(400); // let it settle back toward neutral
    check("KeyS (pitch up) drives pivot.rotation.x > 0", () => {
      if (!(pitchLive > 0.05)) throw new Error(`pivot.rotation.x=${pitchLive} not > 0.05`);
    });

    // Roll right: hold KeyD, read assembly rotation.
    await press(page, "KeyD");
    await sleep(1200);
    const rollLive = await page.evaluate(() => window.__simDebug.cockpitControls.assembly.rotation.z);
    await release(page, "KeyD");
    await sleep(400);
    check("KeyD (roll right) drives assembly.rotation.z < 0", () => {
      if (!(rollLive < -0.05)) throw new Error(`assembly.rotation.z=${rollLive} not < -0.05`);
    });

    // --- 5/6/7. Visibility + occlusion + panel regression ------------------
    const vis = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const camera = d.camera;
      const cc = d.cockpitControls;
      const face = d.cockpit.face;

      // Hub world position (assembly origin).
      const hubWorld = cc.assembly.getWorldPosition(new THREE.Vector3());

      // Project hub into NDC via the render camera (explicit matrix math, since
      // this vendor build's applyMatrix4 divides by w internally).
      const v = hubWorld.clone().applyMatrix4(camera.matrixWorldInverse); // view space
      const e = camera.projectionMatrix.elements;
      const cx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12];
      const cy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
      const cz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
      const w  = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
      const ndc = new THREE.Vector3(cx / w, cy / w, cz / w);

      // Raycast camera -> hub; first hit should be a yoke mesh.
      const raycaster = new THREE.Raycaster();
      const meshes = [];
      d.scene.traverse((node) => { if (node.isMesh) meshes.push(node); });
      const dir = hubWorld.clone().sub(camera.position).normalize();
      raycaster.set(camera.position, dir);
      const hubHits = raycaster.intersectObjects(meshes, false);
      const hubHitName = hubHits.length > 0 ? hubHits[0].object.name : null;

      // Regression: panel interior raycasts still hit cockpit_panel_face.
      const hw = face.geometry.parameters.width / 2;
      const hh = face.geometry.parameters.height / 2;
      const interiorOffsets = [
        [-0.8 * hw, -0.8 * hh],
        [0.8 * hw, -0.8 * hh],
        [-0.8 * hw, 0.8 * hh],
        [0.8 * hw, 0.8 * hh],
      ];
      const panelHits = interiorOffsets.map(([ox, oy]) => {
        const target = face.localToWorld(new THREE.Vector3(ox, oy, 0));
        const pdir = target.clone().sub(camera.position).normalize();
        raycaster.set(camera.position, pdir);
        const hits = raycaster.intersectObjects(meshes, false);
        return hits.length > 0 ? hits[0].object.name : null;
      });

      return {
        hubWorld: hubWorld.toArray(),
        ndc: [ndc.x, ndc.y],
        hubHitName,
        panelHits,
      };
    });

    check("yoke hub projects inside cockpit viewport (NDC [-1,1] with margin)", () => {
      const [x, y] = vis.ndc;
      if (x < -0.98 || x > 0.98 || y < -0.98 || y > 0.98) {
        throw new Error(`hub NDC out of viewport: (${x.toFixed(3)}, ${y.toFixed(3)})`);
      }
    });
    check("raycast camera->hub hits a yoke mesh first", () => {
      const yokeMeshes = ["column_shaft", "column_base", "yoke_hub", "yoke_arm_left", "yoke_arm_right", "grip_left", "grip_right"];
      if (!yokeMeshes.includes(vis.hubHitName)) {
        throw new Error(`first hit ${vis.hubHitName} is not a yoke mesh`);
      }
    });
    check("panel interior raycasts still hit cockpit_panel_face (no yoke occlusion)", () => {
      for (const name of vis.panelHits) {
        if (name !== "cockpit_panel_face") {
          throw new Error(`panel raycast hit ${name} instead of cockpit_panel_face`);
        }
      }
    });

    // --- 8. Screenshot ------------------------------------------------------
    const shotPath = `${OUT_DIR}/phase6_yoke.png`;
    await page.screenshot({ path: shotPath });
    console.log(`Screenshot saved: ${shotPath}`);
    check("screenshot captured", () => {});

    console.log(`\nResults: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });