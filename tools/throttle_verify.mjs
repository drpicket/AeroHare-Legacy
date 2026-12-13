// ---------------------------------------------------------------------------
// Phase 6 verification: throttle quadrant + mixture (src/throttleQuadrant.js).
//
// Asserts:
//   1. throttleQuadrant is exposed in __simDebug and parented under the aircraft
//      hierarchy (same parent as the instrument panel face).
//   2. Neutral lever position rests at idle offset (+Z aft) when throttle = 0.
//   3. Direct update() mapping honours the documented sign conventions:
//        throttle 0 (idle)    -> lever.position.z ~ +0.05 (aft)
//        throttle 1 (full)    -> lever.position.z ~ -0.05 (forward, toward nose)
//   4. Live keyboard wiring: holding ShiftLeft ramps model.throttle up and drives
//      the lever forward (lever.position.z decreases).
//   5. Lever knob is visible from the cockpit camera (projects inside viewport).
//   6. Raycast camera->knob hits a throttle mesh first (not occluded).
//   7. Regression: instrument panel interior raycasts still hit cockpit_panel_face
//      (console/lever/mixture do not occlude the gauge atlas).
//   8. Screenshot captured for manual inspection.
//
// Usage: node tools/throttle_verify.mjs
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
      const tq = d.throttleQuadrant;
      if (!tq) return { exposed: false };
      const console = d.scene.getObjectByName("throttle_console");
      const face = d.cockpit.face;
      return {
        exposed: true,
        hasConsole: !!console,
        sameParent: console && face ? console.parent === face.parent : false,
        consoleParentName: console && console.parent ? console.parent.name || "(unnamed)" : null,
      };
    });
    check("throttleQuadrant exposed in __simDebug", () => {
      if (!hier.exposed) throw new Error("__simDebug.throttleQuadrant missing");
    });
    check("throttle_console parented under aircraft hierarchy (same parent as panel face)", () => {
      if (!hier.hasConsole) throw new Error("throttle_console not found in scene");
      if (!hier.sameParent) throw new Error("throttle_console parent !== cockpit.face parent");
    });

    // --- 2. Neutral lever position at rest (throttle = 0) -------------------
    const neutral = await page.evaluate(() => {
      const tq = window.__simDebug.throttleQuadrant;
      return { throttle: window.__simDebug.model.throttle, leverZ: tq.lever.position.z };
    });
    check("neutral lever rests at idle offset (+Z aft) when throttle = 0", () => {
      // Idle offset is +0.05; allow small tolerance for smoothing/settling.
      if (Math.abs(neutral.leverZ - 0.05) > 0.02) {
        throw new Error(`lever.position.z=${neutral.leverZ} not near idle +0.05`);
      }
    });

    // --- 3. Direct update() sign-convention mapping -------------------------
    const mapping = await page.evaluate(() => {
      const tq = window.__simDebug.throttleQuadrant;
      tq.update(0);
      const idleZ = tq.lever.position.z;
      tq.update(1);
      const fullZ = tq.lever.position.z;
      tq.update(window.__simDebug.model.throttle); // restore live value
      return { idleZ, fullZ };
    });
    check("throttle 0 -> lever.position.z ~ +0.05 (idle aft)", () => {
      if (!(Math.abs(mapping.idleZ - 0.05) < 0.001)) {
        throw new Error(`idle lever.position.z=${mapping.idleZ} not ~ +0.05`);
      }
    });
    check("throttle 1 -> lever.position.z ~ -0.05 (full power forward)", () => {
      if (!(Math.abs(mapping.fullZ + 0.05) < 0.001)) {
        throw new Error(`full lever.position.z=${mapping.fullZ} not ~ -0.05`);
      }
    });

    // --- 4. Live keyboard wiring -------------------------------------------
    // Hold ShiftLeft to ramp throttle up; lever should move forward (z decreases).
    const before = await page.evaluate(() => ({
      throttle: window.__simDebug.model.throttle,
      leverZ: window.__simDebug.throttleQuadrant.lever.position.z,
    }));
    await press(page, "ShiftLeft");
    await sleep(1200); // throttleRate 0.45/s -> ~0.54 ramp toward 1
    const after = await page.evaluate(() => ({
      throttle: window.__simDebug.model.throttle,
      leverZ: window.__simDebug.throttleQuadrant.lever.position.z,
    }));
    await release(page, "ShiftLeft");
    await sleep(400); // let it settle back toward idle

    check("ShiftLeft ramps model.throttle up", () => {
      if (!(after.throttle > before.throttle + 0.1)) {
        throw new Error(`throttle ${before.throttle} -> ${after.throttle} did not increase`);
      }
    });
    check("ShiftLeft drives lever forward (lever.position.z decreases)", () => {
      if (!(after.leverZ < before.leverZ - 0.02)) {
        throw new Error(`lever z ${before.leverZ} -> ${after.leverZ} did not move forward`);
      }
    });

    // --- 5/6/7. Visibility + occlusion + panel regression ------------------
    const vis = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const camera = d.camera;
      const tq = d.throttleQuadrant;
      const face = d.cockpit.face;

      // Knob world position (knob is a child of the lever group).
      const knobMesh = d.scene.getObjectByName("throttle_lever_knob");
      const knobWorldPos = new THREE.Vector3();
      knobMesh.getWorldPosition(knobWorldPos);

      // Project knob into NDC via the render camera (explicit matrix math).
      const v = knobWorldPos.clone().applyMatrix4(camera.matrixWorldInverse); // view space
      const e = camera.projectionMatrix.elements;
      const cx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12];
      const cy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
      const cz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
      const w  = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
      const ndc = new THREE.Vector3(cx / w, cy / w, cz / w);

      // Raycast camera -> knob; first hit should be a throttle mesh.
      const raycaster = new THREE.Raycaster();
      const meshes = [];
      d.scene.traverse((node) => { if (node.isMesh) meshes.push(node); });
      const dir = knobWorldPos.clone().sub(camera.position).normalize();
      raycaster.set(camera.position, dir);
      const knobHits = raycaster.intersectObjects(meshes, false);
      const knobHitName = knobHits.length > 0 ? knobHits[0].object.name : null;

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
        knobWorld: knobWorldPos.toArray(),
        ndc: [ndc.x, ndc.y],
        knobHitName,
        panelHits,
      };
    });

    check("lever knob projects inside cockpit viewport (NDC [-1,1] with margin)", () => {
      const [x, y] = vis.ndc;
      if (x < -0.98 || x > 0.98 || y < -0.98 || y > 0.98) {
        throw new Error(`knob NDC out of viewport: (${x.toFixed(3)}, ${y.toFixed(3)})`);
      }
    });
    check("raycast camera->knob hits a throttle mesh first", () => {
      const throttleMeshes = ["throttle_lever_knob", "throttle_lever_shaft", "throttle_console_body"];
      if (!throttleMeshes.includes(vis.knobHitName)) {
        throw new Error(`first hit ${vis.knobHitName} is not a throttle mesh`);
      }
    });
    check("panel interior raycasts still hit cockpit_panel_face (no console occlusion)", () => {
      for (const name of vis.panelHits) {
        if (name !== "cockpit_panel_face") {
          throw new Error(`panel raycast hit ${name} instead of cockpit_panel_face`);
        }
      }
    });

    // --- 8. Screenshot ------------------------------------------------------
    const shotPath = `${OUT_DIR}/phase6_throttle.png`;
    await page.screenshot({ path: shotPath });
    console.log(`Screenshot saved: ${shotPath}`);
    check("screenshot captured", () => {});

    console.log(`\nResults: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });