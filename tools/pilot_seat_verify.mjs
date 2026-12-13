// ---------------------------------------------------------------------------
// Phase 6 verification: pilot seat (src/pilotSeat.js).
//
// Asserts:
//   1. pilotSeat is exposed in __simDebug and parented under the aircraft
//      hierarchy (same parent as the instrument panel face).
//   2. Seat placement matches the SeatMounts1-derived constants
//      (x = -0.239, rail top y = -0.518, z = 0.067) in aircraft-local space.
//   3. Cushion / backrest / headrest meshes exist with correct names and
//      parenting (cushion under seat group, backrest+headrest under pivot).
//   4. Backrest pivot tilt rotation.x ~ BACKREST_TILT (0.12 rad aft lean).
//   5. Headroom: cushion top and headrest top stay below the cockpit eye in
//      aircraft-local coords (eye y = 0.13), so the seat never occludes the
//      forward cockpit view.
//   6. Backrest top sits behind the eye (local z > eye z = 0.275).
//   7. Cushion top projects BELOW the cockpit viewport bottom edge (NDC y < -1):
//      the seat does not intrude into the forward view.
//   8. Raycast camera->cushion top hits pilot_seat_cushion first.
//   9. Regression: instrument panel interior raycasts still hit
//      cockpit_panel_face (seat does not occlude the gauge atlas).
//   10. Screenshot captured for manual inspection.
//
// Usage: node tools/pilot_seat_verify.mjs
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

    // --- 1/2/3/4. Exposure, hierarchy, placement, geometry, tilt ----------
    const struct = await page.evaluate(() => {
      const d = window.__simDebug;
      const seat = d.pilotSeat && d.pilotSeat.seat;
      if (!seat) return { exposed: false };
      const face = d.cockpit.face;
      const cushion = d.scene.getObjectByName("pilot_seat_cushion");
      const backrest = d.scene.getObjectByName("pilot_seat_backrest");
      const headrest = d.scene.getObjectByName("pilot_seat_headrest");
      const pivot = d.scene.getObjectByName("pilot_seat_backrest_pivot");
      return {
        exposed: true,
        sameParent: face ? seat.parent === face.parent : false,
        pos: [seat.position.x, seat.position.y, seat.position.z],
        hasCushion: !!cushion && cushion.parent === seat,
        hasBackrest: !!backrest && backrest.parent === pivot,
        hasHeadrest: !!headrest && headrest.parent === pivot,
        tilt: pivot ? pivot.rotation.x : null,
      };
    });
    check("pilotSeat exposed in __simDebug", () => {
      if (!struct.exposed) throw new Error("__simDebug.pilotSeat missing");
    });
    check("seat parented under aircraft hierarchy (same parent as panel face)", () => {
      if (!struct.sameParent) throw new Error("seat parent !== cockpit.face parent");
    });
    check("seat placement matches SeatMounts1-derived constants", () => {
      const [x, y, z] = struct.pos;
      if (Math.abs(x - -0.239) > 0.001) throw new Error(`x=${x} not ~ -0.239`);
      if (Math.abs(y - -0.518) > 0.001) throw new Error(`y=${y} not ~ -0.518`);
      if (Math.abs(z - 0.067) > 0.001) throw new Error(`z=${z} not ~ 0.067`);
    });
    check("cushion/backrest/headrest meshes exist with correct parenting", () => {
      if (!struct.hasCushion) throw new Error("pilot_seat_cushion missing or mis-parented");
      if (!struct.hasBackrest) throw new Error("pilot_seat_backrest missing or mis-parented");
      if (!struct.hasHeadrest) throw new Error("pilot_seat_headrest missing or mis-parented");
    });
    check("backrest pivot tilt ~ 0.12 rad aft lean", () => {
      if (Math.abs(struct.tilt - 0.12) > 0.001) {
        throw new Error(`tilt=${struct.tilt} not ~ 0.12`);
      }
    });

    // --- 5/6. Headroom + backrest behind eye (aircraft-local coords) -------
    const headroom = await page.evaluate(() => {
      const d = window.__simDebug;
      return import("./vendor/three.module.js").then((THREE) => {
        const aircraft = d.cockpit.face.parent;
        const cushion = d.scene.getObjectByName("pilot_seat_cushion");
        const headrest = d.scene.getObjectByName("pilot_seat_headrest");

        // Cushion top: centre + H/2 in cushion-local coords.
        const cushionTopWorld = cushion.localToWorld(new THREE.Vector3(0, 0.05, 0));
        const cushionTopLocal = aircraft.worldToLocal(cushionTopWorld.clone());

        // Headrest top corner: pivot-local (0, BACKREST_H + HEADREST_H, 0).
        const headrestTopWorld = headrest.localToWorld(new THREE.Vector3(0, 0.05, 0));
        const headrestTopLocal = aircraft.worldToLocal(headrestTopWorld.clone());

        // Eye anchor in aircraft-local coords (src/main.js cockpit setup).
        const EYE_Y = 0.13;
        const EYE_Z = 0.275;

        return {
          cushionTopY: cushionTopLocal.y,
          headrestTopY: headrestTopLocal.y,
          headrestTopZ: headrestTopLocal.z,
          eyeY: EYE_Y,
          eyeZ: EYE_Z,
        };
      });
    });
    const hr = await headroom;
    check("cushion top below cockpit eye height (local y < 0.13)", () => {
      if (!(hr.cushionTopY < hr.eyeY)) {
        throw new Error(`cushion top y=${hr.cushionTopY} not below eye ${hr.eyeY}`);
      }
    });
    check("headrest top below cockpit eye height (local y < 0.13)", () => {
      if (!(hr.headrestTopY < hr.eyeY)) {
        throw new Error(`headrest top y=${hr.headrestTopY} not below eye ${hr.eyeY}`);
      }
    });
    check("backrest/headrest top behind cockpit eye (local z > 0.275)", () => {
      if (!(hr.headrestTopZ > hr.eyeZ)) {
        throw new Error(`headrest top z=${hr.headrestTopZ} not behind eye ${hr.eyeZ}`);
      }
    });

    // --- 7/8/9. Viewport projection, raycast, panel regression ------------
    const vis = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const camera = d.camera;
      const face = d.cockpit.face;

      const cushion = d.scene.getObjectByName("pilot_seat_cushion");
      const cushionTop = cushion.localToWorld(new THREE.Vector3(0, 0.05, 0));

      function project(worldPos) {
        const v = worldPos.clone().applyMatrix4(camera.matrixWorldInverse);
        const e = camera.projectionMatrix.elements;
        const cx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12];
        const cy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
        const cz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
        const w  = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
        return [cx / w, cy / w];
      }

      const cushionNdc = project(cushionTop);

      // Raycast camera -> cushion top; first hit should be the cushion.
      const raycaster = new THREE.Raycaster();
      const meshes = [];
      d.scene.traverse((node) => { if (node.isMesh) meshes.push(node); });

      const dir = cushionTop.clone().sub(camera.position).normalize();
      raycaster.set(camera.position, dir);
      const hits = raycaster.intersectObjects(meshes, false);
      const cushionHit = hits.length > 0 ? hits[0].object.name : null;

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

      return { cushionNdc, cushionHit, panelHits };
    });

    check("cushion top projects below cockpit viewport bottom edge (seat out of forward view)", () => {
      const [, y] = vis.cushionNdc;
      if (!(y < -1)) {
        throw new Error(`cushion NDC y=${y.toFixed(3)} not below viewport bottom (-1)`);
      }
    });
    check("raycast camera->cushion top hits pilot_seat_cushion first", () => {
      if (vis.cushionHit !== "pilot_seat_cushion") {
        throw new Error(`first hit ${vis.cushionHit} is not pilot_seat_cushion`);
      }
    });
    check("panel interior raycasts still hit cockpit_panel_face (no seat occlusion)", () => {
      for (const name of vis.panelHits) {
        if (name !== "cockpit_panel_face") {
          throw new Error(`panel raycast hit ${name} instead of cockpit_panel_face`);
        }
      }
    });

    // --- 10. Screenshot ----------------------------------------------------
    const shotPath = `${OUT_DIR}/phase6_seat.png`;
    await page.screenshot({ path: shotPath });
    console.log(`Screenshot saved: ${shotPath}`);
    check("screenshot captured", () => {});

    console.log(`\nResults: ${pass} passed, ${fail} failed`);
    if (fail > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });