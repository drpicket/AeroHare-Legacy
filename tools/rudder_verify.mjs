// ---------------------------------------------------------------------------
// Phase 6 verification: rudder pedals (src/rudderPedals.js).
//
// Asserts:
//   1. rudderPedals is exposed in __simDebug and parented under the aircraft
//      hierarchy (same parent as the instrument panel face).
//   2. Neutral pedals rest at rotation.x ~ 0 when rudder = 0 (no yaw input).
//   3. Direct update() mapping honours the documented sign conventions:
//        rudder +1 (yaw LEFT)  -> left pedal pressed (rotation.x ~ +PEDAL_MAX),
//                                 right pedal neutral (~0)
//        rudder -1 (yaw RIGHT) -> right pedal pressed (rotation.x ~ +PEDAL_MAX),
//                                 left pedal neutral (~0)
//   4. Live keyboard wiring: holding KeyQ (yaw left) ramps the smoothed yaw and
//      drives the left pedal rotation.x up while the right stays neutral.
//   5. Pedal plate top edge is visible from the cockpit camera (projects inside
//      viewport). Plate centre sits below the lower viewport edge, so the test
//      projects the plate TOP corner (the visible part of a tall toe pedal).
//   6. Raycast camera->pedal plate top hits a pedal mesh first (not occluded).
//   7. Regression: instrument panel interior raycasts still hit cockpit_panel_face
//      (pedals do not occlude the gauge atlas).
//   8. Screenshot captured for manual inspection.
//
// Usage: node tools/rudder_verify.mjs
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
      const rp = d.rudderPedals;
      if (!rp) return { exposed: false };
      const leftPivot = d.scene.getObjectByName("rudder_pedal_left_pivot");
      const rightPivot = d.scene.getObjectByName("rudder_pedal_right_pivot");
      const face = d.cockpit.face;
      return {
        exposed: true,
        hasLeft: !!leftPivot,
        hasRight: !!rightPivot,
        sameParent: leftPivot && rightPivot && face
          ? leftPivot.parent === face.parent && rightPivot.parent === face.parent
          : false,
      };
    });
    check("rudderPedals exposed in __simDebug", () => {
      if (!hier.exposed) throw new Error("__simDebug.rudderPedals missing");
    });
    check("pedal pivots parented under aircraft hierarchy (same parent as panel face)", () => {
      if (!hier.hasLeft || !hier.hasRight) throw new Error("pedal pivots not found in scene");
      if (!hier.sameParent) throw new Error("pedal pivot parent !== cockpit.face parent");
    });

    // --- 2. Neutral pedal position at rest (rudder = 0) ---------------------
    const neutral = await page.evaluate(() => {
      const rp = window.__simDebug.rudderPedals;
      return { leftRot: rp.leftPivot.rotation.x, rightRot: rp.rightPivot.rotation.x };
    });
    check("neutral pedals rest at rotation.x ~ 0 when rudder = 0", () => {
      if (Math.abs(neutral.leftRot) > 0.02 || Math.abs(neutral.rightRot) > 0.02) {
        throw new Error(`left=${neutral.leftRot} right=${neutral.rightRot} not near 0`);
      }
    });

    // --- 3. Direct update() sign-convention mapping -------------------------
    const mapping = await page.evaluate(() => {
      const rp = window.__simDebug.rudderPedals;
      rp.update({ rudder: 1 });   // yaw left -> left pedal pressed
      const left1 = rp.leftPivot.rotation.x;
      const right1 = rp.rightPivot.rotation.x;
      rp.update({ rudder: -1 });  // yaw right -> right pedal pressed
      const leftNeg = rp.leftPivot.rotation.x;
      const rightNeg = rp.rightPivot.rotation.x;
      return { left1, right1, leftNeg, rightNeg };
    });
    check("rudder +1 (yaw left) -> left pedal rotation.x ~ +PEDAL_MAX, right ~ 0", () => {
      if (!(Math.abs(mapping.left1 - 0.20) < 0.001)) {
        throw new Error(`left rotation.x=${mapping.left1} not ~ +0.20`);
      }
      if (Math.abs(mapping.right1) > 0.001) {
        throw new Error(`right rotation.x=${mapping.right1} not ~ 0`);
      }
    });
    check("rudder -1 (yaw right) -> right pedal rotation.x ~ +PEDAL_MAX, left ~ 0", () => {
      if (!(Math.abs(mapping.rightNeg - 0.20) < 0.001)) {
        throw new Error(`right rotation.x=${mapping.rightNeg} not ~ +0.20`);
      }
      if (Math.abs(mapping.leftNeg) > 0.001) {
        throw new Error(`left rotation.x=${mapping.leftNeg} not ~ 0`);
      }
    });

    // --- 4. Live keyboard wiring -------------------------------------------
    // Hold KeyQ (yaw left); smoothed rudder ramps toward +1, left pedal rises.
    const before = await page.evaluate(() => {
      const rp = window.__simDebug.rudderPedals;
      return { leftRot: rp.leftPivot.rotation.x, rightRot: rp.rightPivot.rotation.x };
    });
    await press(page, "KeyQ");
    await sleep(1200); // smoothing rate 8/s -> rudder approaches +1
    const after = await page.evaluate(() => {
      const rp = window.__simDebug.rudderPedals;
      return { leftRot: rp.leftPivot.rotation.x, rightRot: rp.rightPivot.rotation.x };
    });
    await release(page, "KeyQ");
    await sleep(400); // let it settle back toward neutral

    check("KeyQ (yaw left) drives left pedal rotation.x up", () => {
      if (!(after.leftRot > before.leftRot + 0.1)) {
        throw new Error(`left rotation ${before.leftRot} -> ${after.leftRot} did not increase`);
      }
    });
    check("KeyQ leaves right pedal neutral", () => {
      if (Math.abs(after.rightRot) > 0.02) {
        throw new Error(`right rotation.x=${after.rightRot} not ~ 0 during yaw left`);
      }
    });

    // --- 5/6/7. Visibility + occlusion + panel regression ------------------
    const vis = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const camera = d.camera;
      const face = d.cockpit.face;

      // Project the pedal plate TOP corner (visible part of a tall toe pedal).
      const leftPlate = d.scene.getObjectByName("rudder_pedal_left_plate");
      const rightPlate = d.scene.getObjectByName("rudder_pedal_right_plate");
      const PEDAL_HEIGHT = 0.30;

      // Top corner in plate-local coords: plate is centred at (0, H/2, 0), so the
      // top edge is +H/2 above the plate centre.
      const leftTop = leftPlate.localToWorld(new THREE.Vector3(0, PEDAL_HEIGHT / 2, 0));
      const rightTop = rightPlate.localToWorld(new THREE.Vector3(0, PEDAL_HEIGHT / 2, 0));

      function project(worldPos) {
        const v = worldPos.clone().applyMatrix4(camera.matrixWorldInverse);
        const e = camera.projectionMatrix.elements;
        const cx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12];
        const cy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
        const cz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
        const w  = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
        return [cx / w, cy / w];
      }

      const leftNdc = project(leftTop);
      const rightNdc = project(rightTop);

      // Raycast camera -> each plate top; first hit should be a pedal mesh.
      const raycaster = new THREE.Raycaster();
      const meshes = [];
      d.scene.traverse((node) => { if (node.isMesh) meshes.push(node); });

      function firstHit(worldPos) {
        const dir = worldPos.clone().sub(camera.position).normalize();
        raycaster.set(camera.position, dir);
        const hits = raycaster.intersectObjects(meshes, false);
        return hits.length > 0 ? hits[0].object.name : null;
      }

      const leftHit = firstHit(leftTop);
      const rightHit = firstHit(rightTop);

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
        leftNdc, rightNdc,
        leftHit, rightHit,
        panelHits,
      };
    });

    check("pedal plate tops project inside cockpit viewport (NDC [-1,1] with margin)", () => {
      for (const [x, y] of [vis.leftNdc, vis.rightNdc]) {
        if (x < -0.98 || x > 0.98 || y < -0.98 || y > 0.98) {
          throw new Error(`pedal NDC out of viewport: (${x.toFixed(3)}, ${y.toFixed(3)})`);
        }
      }
    });
    check("raycast camera->pedal plate top hits a pedal mesh first", () => {
      const pedalMeshes = ["rudder_pedal_left_plate", "rudder_pedal_right_plate",
                         "rudder_pedal_left_hinge", "rudder_pedal_right_hinge"];
      if (!pedalMeshes.includes(vis.leftHit)) {
        throw new Error(`left first hit ${vis.leftHit} is not a pedal mesh`);
      }
      if (!pedalMeshes.includes(vis.rightHit)) {
        throw new Error(`right first hit ${vis.rightHit} is not a pedal mesh`);
      }
    });
    check("panel interior raycasts still hit cockpit_panel_face (no pedal occlusion)", () => {
      for (const name of vis.panelHits) {
        if (name !== "cockpit_panel_face") {
          throw new Error(`panel raycast hit ${name} instead of cockpit_panel_face`);
        }
      }
    });

    // --- 8. Screenshot ------------------------------------------------------
    const shotPath = `${OUT_DIR}/phase6_rudder.png`;
    await page.screenshot({ path: shotPath });
    console.log(`Screenshot saved: ${shotPath}`);
    check("screenshot captured", () => {});

    console.log(`\nResults: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });