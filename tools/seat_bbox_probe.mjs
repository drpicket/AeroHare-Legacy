// Quick probe: SeatMounts bounding boxes + panel face world position, to check
// whether a pulled-back cockpit eye position would clip into seat geometry.
import puppeteer from "puppeteer-core";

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

    const info = await page.evaluate(async () => {
      const THREE = await import("./vendor/three.module.js");
      const d = window.__simDebug;
      const group = d.cockpit.group;
      const face = d.cockpit.face;

      // SeatMounts bounding boxes (world).
      const seats = [];
      d.scene.traverse((node) => {
        if (!node.isMesh || !/seatmounts/i.test(node.name)) return;
        if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
        const box = new THREE.Box3();
        node.updateMatrixWorld();
        box.setFromObject(node);
        seats.push({
          name: node.name,
          min: box.min.toArray(),
          max: box.max.toArray(),
        });
      });

      // Panel face world position + size.
      const facePos = new THREE.Vector3();
      face.getWorldPosition(facePos);
      const faceBox = new THREE.Box3().setFromObject(face);

      // Current cockpit anchor (seat-derived) world position.
      const anchor = group.getObjectByName("cockpit_anchor");
      const anchorPos = anchor ? anchor.getWorldPosition(new THREE.Vector3()) : null;

      return { seats, facePos: facePos.toArray(), faceBoxMin: faceBox.min.toArray(), faceBoxMax: faceBox.max.toArray(), anchorPos: anchorPos ? anchorPos.toArray() : null };
    });

    console.log("Panel face world pos:", info.facePos);
    console.log("Panel face bbox:", info.faceBoxMin, info.faceBoxMax);
    console.log("Current cockpit anchor world pos:", info.anchorPos);
    console.log("SeatMounts:");
    for (const s of info.seats) {
      console.log(`  ${s.name}: min ${s.min} max ${s.max}`);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });