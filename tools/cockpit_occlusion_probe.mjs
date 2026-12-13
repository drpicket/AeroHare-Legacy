// ---------------------------------------------------------------------------
// Cockpit occlusion probe (Phase 5).
//
// Tests candidate pilot-eye positions against the live scene:
//   1. Raycasts from each candidate eye toward the panel face corners and
//      centre; reports whether cockpit_panel_face is the first hit.
//   2. Lists meshes whose bounding boxes come within 0.2 m of the eye
//      (potential occluders / clipping at the eye point).
//
// Usage: node tools/cockpit_occlusion_probe.mjs
// Requires: puppeteer-core, Chrome, HTTP server on :8000.
// ---------------------------------------------------------------------------
import puppeteer from "puppeteer-core";
import * as THREE from "../vendor/three.module.js";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = "http://localhost:8000/";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(page, predicate, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await page.evaluate(predicate)) return true;
    await sleep(100);
  }
  return false;
}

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
    await page.keyboard.press("KeyC");
    await sleep(1200);

    // Panel face constants mirror src/cockpit.js.
    const FACE_X = 0.005, FACE_Y = 0.11, FACE_Z = -0.325;
    const HW = 0.45, HH = 0.1125; // FACE_W/2, FACE_H/2

    // Candidate eyes in aircraft-local coords: panel-centred, varying distance.
    const facts = await page.evaluate(async (FACE_X, FACE_Y, FACE_Z, HW, HH) => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const group = d.cockpit.group; // aircraftGroup (target frame)
      const face = d.cockpit.face;

      // Panel face corners in world space via face.matrixWorld.
      const corners = [
        new THREE.Vector3(-HW, -HH, 0),
        new THREE.Vector3(HW, -HH, 0),
        new THREE.Vector3(-HW, HH, 0),
        new THREE.Vector3(HW, HH, 0),
        new THREE.Vector3(0, 0, 0),
      ].map((v) => v.applyMatrix4(face.matrixWorld));

      // Seat-derived anchor eye height (if present).
      const anchor = group.getObjectByName("cockpit_anchor");
      const anchorY = anchor ? anchor.position.y : null;

      // Mesh bounding boxes (world) for occluder proximity check.
      const meshes = [];
      d.scene.traverse((obj) => {
        if (!obj.isMesh) return;
        const box = new THREE.Box3().setFromObject(obj);
        meshes.push({ name: obj.name, min: box.min.toArray(), max: box.max.toArray() });
      });

      return {
        faceWorld: face.getWorldPosition(new THREE.Vector3()).toArray(),
        corners: corners.map((v) => v.toArray()),
        anchorY,
        meshes,
        groupPos: group.position.toArray(),
        groupQuat: group.quaternion.toArray(),
      };
    }, FACE_X, FACE_Y, FACE_Z, HW, HH);

    const eyeY = facts.anchorY !== null ? facts.anchorY : 0.125;
    console.log(`Seat-derived eye height (anchor y): ${eyeY.toFixed(3)} m`);
    console.log(`Panel face world pos: ${facts.faceWorld.map((v) => v.toFixed(3)).join(", ")}`);

    const candidates = [0.45, 0.6, 0.75].map((d) => ({
      dist: d,
      local: [FACE_X, eyeY, FACE_Z + d],
    }));

    // Raycast in-page against the live scene.
    const rayResults = await page.evaluate(async (candidates, corners) => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const group = d.cockpit.group;
      // Filter to actual meshes (scene.children may contain non-Object3D entries).
      const meshes = [];
      d.scene.traverse((obj) => { if (obj.isMesh) meshes.push(obj); });
      const out = [];
      for (const local of candidates) {
        const eyeWorld = new THREE.Vector3(...local)
          .applyQuaternion(group.quaternion)
          .add(group.position);
        const hits = [];
        for (const corner of corners) {
          const dir = new THREE.Vector3(...corner).sub(eyeWorld).normalize();
          const rc = new THREE.Raycaster(eyeWorld, dir, 0.001, 5);
          const res = rc.intersectObjects(meshes, false);
          hits.push(res.length === 0 ? "no-hit" : `${res[0].object.name}@${res[0].distance.toFixed(3)}`);
        }
        out.push({ eyeLocal: local, hits });
      }
      return out;
    }, candidates.map((c) => c.local), facts.corners);

    console.log("\n--- Raycast results (eye -> panel corners/centre) ---");
    const labels = ["corner0", "corner1", "corner2", "corner3", "centre"];
    for (const r of rayResults) {
      console.log(`Eye local [${r.eyeLocal.map((v) => v.toFixed(3)).join(", ")}]`);
      r.hits.forEach((h, i) => {
        const ok = h.startsWith("cockpit_panel_face");
        console.log(`  ${labels[i]}: ${h} ${ok ? "OK (panel first hit)" : "OCCLUDED/MISS"}`);
      });
    }

    // Occluder proximity: meshes whose bbox comes within 0.2 m of each eye.
    console.log("\n--- Meshes near candidate eyes (bbox distance < 0.2 m) ---");
    const groupQuat = new THREE.Quaternion(...facts.groupQuat);
    const groupPos = new THREE.Vector3(...facts.groupPos);
    for (const c of candidates) {
      const eyeWorld = new THREE.Vector3(...c.local).applyQuaternion(groupQuat).add(groupPos);
      const near = [];
      for (const m of facts.meshes) {
        const dx = Math.max(m.min[0] - eyeWorld.x, 0, eyeWorld.x - m.max[0]);
        const dy = Math.max(m.min[1] - eyeWorld.y, 0, eyeWorld.y - m.max[1]);
        const dz = Math.max(m.min[2] - eyeWorld.z, 0, eyeWorld.z - m.max[2]);
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 0.2) near.push(`${m.name} (dist ${dist.toFixed(3)})`);
      }
      console.log(`Eye dist ${c.dist}: ${near.length === 0 ? "clear" : near.join(", ")}`);
    }

    await browser.close();
  } catch (e) {
    console.error("Probe error:", e.message);
    console.error(e.stack);
    await browser.close().catch(() => {});
    process.exit(1);
  }
})().catch((e) => {
  console.error("Probe error:", e.message);
  process.exit(1);
});