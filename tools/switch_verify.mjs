// ---------------------------------------------------------------------------
// Phase 6 verification: switch panel (src/switchPanel.js).
//
// Asserts:
//   1. switchPanel is exposed in __simDebug and parented under the aircraft
//      hierarchy (same parent as the instrument panel face).
//   2. Panel placement matches constants (x = +0.33 right sub-panel, mirror of
//      the throttle console at -0.33; y = -0.03; z = -0.24).
//   3. Six toggle groups exist (switch_toggle_0..5), each with a bat shaft and
//      cap sphere child.
//   4. Bat tilt alternates: even index rotation.x ~ +BAT_TILT (OFF, aft lean),
//      odd index ~ -BAT_TILT (ON, forward lean).
//   5. Cap spheres project inside the cockpit viewport (NDC [-1,1] margin):
//      the switch cluster is visible from the cockpit camera.
//   6. Raycast camera->cap hits a switch mesh first (not occluded).
//   7. Regression: instrument panel interior raycasts still hit
//      cockpit_panel_face (switch panel does not occlude the gauge atlas).
//   8. Screenshot captured for manual inspection.
//
// Usage: node tools/switch_verify.mjs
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

    // --- 1/2/3/4. Exposure, hierarchy, placement, toggles, tilt -----------
    const struct = await page.evaluate(() => {
      const d = window.__simDebug;
      const panel = d.switchPanel && d.switchPanel.panel;
      if (!panel) return { exposed: false };
      const face = d.cockpit.face;
      const toggles = [];
      for (let i = 0; i < 6; i++) {
        const t = d.scene.getObjectByName(`switch_toggle_${i}`);
        if (!t) { toggles.push(null); continue; }
        const bat = t.getObjectByName(`switch_bat_${i}`);
        const cap = t.getObjectByName(`switch_cap_${i}`);
        toggles.push({
          hasBat: !!bat,
          hasCap: !!cap,
          parentOk: bat && cap ? bat.parent === t && cap.parent === t : false,
          tilt: t.rotation.x,
        });
      }
      return {
        exposed: true,
        sameParent: face ? panel.parent === face.parent : false,
        pos: [panel.position.x, panel.position.y, panel.position.z],
        toggles,
      };
    });
    check("switchPanel exposed in __simDebug", () => {
      if (!struct.exposed) throw new Error("__simDebug.switchPanel missing");
    });
    check("panel parented under aircraft hierarchy (same parent as panel face)", () => {
      if (!struct.sameParent) throw new Error("panel parent !== cockpit.face parent");
    });
    check("panel placement matches constants (right sub-panel mirror)", () => {
      const [x, y, z] = struct.pos;
      if (Math.abs(x - 0.33) > 0.001) throw new Error(`x=${x} not ~ +0.33`);
      if (!(x > 0)) throw new Error(`panel x=${x} not on right side`);
      if (Math.abs(y - -0.03) > 0.001) throw new Error(`y=${y} not ~ -0.03`);
      if (Math.abs(z - -0.24) > 0.001) throw new Error(`z=${z} not ~ -0.24`);
    });
    check("six toggle groups exist with bat + cap children", () => {
      for (let i = 0; i < 6; i++) {
        const t = struct.toggles[i];
        if (!t) throw new Error(`switch_toggle_${i} missing`);
        if (!t.hasBat || !t.hasCap) throw new Error(`toggle ${i} missing bat/cap`);
        if (!t.parentOk) throw new Error(`toggle ${i} children mis-parented`);
      }
    });
    check("bat tilt alternates: even +0.25 (OFF aft), odd -0.25 (ON forward)", () => {
      for (let i = 0; i < 6; i++) {
        const expected = i % 2 === 0 ? 0.25 : -0.25;
        const tilt = struct.toggles[i].tilt;
        if (Math.abs(tilt - expected) > 0.001) {
          throw new Error(`toggle ${i} tilt=${tilt} not ~ ${expected}`);
        }
      }
    });

    // --- 5/6/7. Visibility, raycast, panel regression ---------------------
    const vis = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const camera = d.camera;
      const face = d.cockpit.face;

      // Project each cap sphere centre.
      const ndcs = [];
      for (let i = 0; i < 6; i++) {
        const cap = d.scene.getObjectByName(`switch_cap_${i}`);
        const world = cap.localToWorld(new THREE.Vector3(0, 0, 0));
        const v = world.clone().applyMatrix4(camera.matrixWorldInverse);
        const e = camera.projectionMatrix.elements;
        const cx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12];
        const cy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
        const cz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
        const w  = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
        ndcs.push([cx / w, cy / w]);
      }

      // Raycast camera -> each cap; first hit should be a switch mesh.
      const raycaster = new THREE.Raycaster();
      const meshes = [];
      d.scene.traverse((node) => { if (node.isMesh) meshes.push(node); });

      const hits = [];
      for (let i = 0; i < 6; i++) {
        const cap = d.scene.getObjectByName(`switch_cap_${i}`);
        const world = cap.localToWorld(new THREE.Vector3(0, 0, 0));
        const dir = world.clone().sub(camera.position).normalize();
        raycaster.set(camera.position, dir);
        const h = raycaster.intersectObjects(meshes, false);
        hits.push(h.length > 0 ? h[0].object.name : null);
      }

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
        const h = raycaster.intersectObjects(meshes, false);
        return h.length > 0 ? h[0].object.name : null;
      });

      return { ndcs, hits, panelHits };
    });

    check("cap spheres project inside cockpit viewport (NDC [-1,1] margin)", () => {
      for (const [x, y] of vis.ndcs) {
        if (x < -0.98 || x > 0.98 || y < -0.98 || y > 0.98) {
          throw new Error(`cap NDC out of viewport: (${x.toFixed(3)}, ${y.toFixed(3)})`);
        }
      }
    });
    check("raycast camera->cap hits a switch mesh first", () => {
      const switchMeshes = [];
      for (let i = 0; i < 6; i++) {
        switchMeshes.push(`switch_bat_${i}`, `switch_cap_${i}`);
      }
      for (let i = 0; i < 6; i++) {
        if (!switchMeshes.includes(vis.hits[i])) {
          throw new Error(`toggle ${i} first hit ${vis.hits[i]} is not a switch mesh`);
        }
      }
    });
    check("panel interior raycasts still hit cockpit_panel_face (no switch occlusion)", () => {
      for (const name of vis.panelHits) {
        if (name !== "cockpit_panel_face") {
          throw new Error(`panel raycast hit ${name} instead of cockpit_panel_face`);
        }
      }
    });

    // --- 8. Screenshot ----------------------------------------------------
    const shotPath = `${OUT_DIR}/phase6_switches.png`;
    await page.screenshot({ path: shotPath });
    console.log(`Screenshot saved: ${shotPath}`);
    check("screenshot captured", () => {});

    console.log(`\nResults: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });