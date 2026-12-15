// ---------------------------------------------------------------------------
// Functional regression test for the cockpit gauge atlas (src/cockpit.js).
//
// Runs headless in Node: stubs a DOM canvas so Cockpit + FlightModel execute
// without a browser. Drives the flight model through five states (stationary,
// accelerating, climb, turn, descent) and asserts every gauge's drawn text
// matches the quantized FlightModel-derived value. Also verifies the 15 Hz
// redraw throttle (rate cap + no stale redraws when values are unchanged).
//
// Usage: node tools/cockpit_gauge_test.mjs
// ---------------------------------------------------------------------------
import assert from "node:assert";
import { CONFIG } from "../../src/config.js";
import { FlightModel } from "../../src/physics.js";

const MS_TO_KT = 1.94384;
const RPM_IDLE = 1600;
const RPM_MAX = 2400;
const COCKPIT_UPDATE_HZ = 15;

// --- Canvas stub ------------------------------------------------------------
class MockCtx {
  constructor() { this.texts = []; }
  fillText(t) { this.texts.push(String(t)); }
  fillRect() {}
  beginPath() {} arc() {} fill() {} stroke() {}
  moveTo() {} lineTo() {} save() {} restore() {}
  translate() {} rotate() {} clip() {}
}

// Stub document before importing cockpit.js (its constructor needs canvas).
const stubCanvas = { width: 0, height: 0 };
stubCanvas.getContext = () => new MockCtx();
globalThis.document = { createElement: () => stubCanvas };

const { Cockpit } = await import("../../src/cockpit.js");

// --- Helpers ----------------------------------------------------------------
function makeModel() {
  return new FlightModel(() => CONFIG.airportElev);
}

function quantize(model) {
  // Mirror cockpit.update's quantization so expectations match drawn text.
  const ias = Math.round(model.airspeed() * MS_TO_KT);
  const alt = Math.round(model.pos.y);
  const hdt = Math.round(model.headingDeg());
  const pitchDeg = Math.round(THREE_radToDeg(model.pitchAttitudeRad()));
  const euler = new THREE_euler(model.quat);
  const rollDeg = Math.round(THREE_radToDeg(euler.z));
  const vsi = Math.round(model.verticalSpeed() * 10) / 10;
  const rpm = Math.round(RPM_IDLE + model.throttle * (RPM_MAX - RPM_IDLE));
  return { ias, alt, hdt, pitchDeg, rollDeg, vsi, rpm };
}

// Minimal THREE math mirrors (cockpit.js uses THREE.Euler + radToDeg).
import * as THREE from "three";
function THREE_radToDeg(r) { return THREE.MathUtils.radToDeg(r); }
function THREE_euler(quat) {
  const e = new THREE.Euler();
  e.setFromQuaternion(quat, "YXZ");
  return e;
}

function expectedStrings(q) {
  return {
    ias: `${q.ias} kt`,
    adi: `P:${q.pitchDeg} R:${q.rollDeg}`,
    hdt: `${q.hdt}°`,
    alt: `${q.alt} m`,
    vsi: `${q.vsi.toFixed(1)} m/s`,
    rpm: `${q.rpm} RPM`,
  };
}

function assertGaugeTexts(ctx, q, label) {
  const exp = expectedStrings(q);
  const texts = ctx.texts;
  assert.ok(texts.includes(exp.ias), `${label}: IAS text missing (${exp.ias})`);
  assert.ok(texts.includes(exp.adi), `${label}: ADI text missing (${exp.adi})`);
  assert.ok(texts.includes(exp.hdt), `${label}: HDG text missing (${exp.hdt})`);
  assert.ok(texts.includes(exp.alt), `${label}: ALT text missing (${exp.alt})`);
  assert.ok(texts.includes(exp.vsi), `${label}: VSI text missing (${exp.vsi})`);
  assert.ok(texts.includes(exp.rpm), `${label}: RPM text missing (${exp.rpm})`);
  // Labels present
  for (const lbl of ["IAS", "ADI", "HDG", "ALT", "VSI", "RPM"]) {
    assert.ok(texts.includes(lbl), `${label}: label ${lbl} missing`);
  }
}

// --- Test harness ------------------------------------------------------------
let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); pass++; }
  catch (e) { console.log(`FAIL: ${name}\n  ${e.message}`); fail++; }
}

const model = makeModel();
model.reset();
const cockpit = new Cockpit(new THREE.Group()); // no Panel_0 → fallback coords

// Count redraws by wrapping _drawAll.
let drawCount = 0;
const origDraw = cockpit._drawAll.bind(cockpit);
cockpit._drawAll = (...args) => { drawCount++; origDraw(...args); };

const DT = 1 / 60;
const NO_INPUT = { pitch: 0, roll: 0, yaw: 0, brake: false };

// State 1: stationary on the runway.
check("stationary gauges match FlightModel", () => {
  cockpit.ctx.texts = [];
  drawCount = 0;
  // Force a redraw (4 frames to accumulate past 1/15 s).
  for (let i = 0; i < 4; i++) cockpit.update(model, DT);
  assert.ok(drawCount >= 1, "no redraw occurred");
  const q = quantize(model);
  assertGaugeTexts(cockpit.ctx, q, "stationary");
  assert.strictEqual(q.ias, 0, "stationary IAS should be 0 kt");
  assert.strictEqual(q.rpm, RPM_IDLE, "stationary RPM should be idle");
});

// State 2: accelerating along the runway (full throttle, grounded).
check("accelerating gauges match FlightModel", () => {
  model.throttle = 1;
  for (let i = 0; i < 25 * 60; i++) model.step(DT, NO_INPUT, 1);
  assert.ok(model.airspeed() > 20, "expected speed buildup on runway");
  cockpit.ctx.texts = [];
  drawCount = 0;
  for (let i = 0; i < 4; i++) cockpit.update(model, DT);
  const q = quantize(model);
  assertGaugeTexts(cockpit.ctx, q, "accelerating");
  assert.ok(q.ias > 0, "IAS should be positive while accelerating");
  assert.strictEqual(q.rpm, RPM_MAX, "full throttle → max RPM");
});

// State 3: climb (held nose-up input until a sustained climb is established).
check("climb gauges match FlightModel", () => {
  const input = { pitch: 1, roll: 0, yaw: 0, brake: false };
  let climbing = false;
  for (let i = 0; i < 60 * 60 && !climbing; i++) {
    model.step(DT, input, 1);
    if (!model.grounded && model.verticalSpeed() > 3 && model.pos.y > CONFIG.airportElev + CONFIG.gearHeight + 150) climbing = true;
    if (model.crashed) break;
  }
  assert.ok(climbing, "aircraft should sustain a climb");
  assert.ok(!model.crashed, "aircraft should not crash during climb");
  cockpit.ctx.texts = [];
  drawCount = 0;
  for (let i = 0; i < 4; i++) cockpit.update(model, DT);
  const q = quantize(model);
  assertGaugeTexts(cockpit.ctx, q, "climb");
  assert.ok(q.pitchDeg > 0, "pitch attitude should be positive in climb");
  assert.ok(q.vsi > 0, "vertical speed should be positive in climb");
  assert.ok(q.alt > CONFIG.airportElev + CONFIG.gearHeight, "altitude should rise");
});

// State 4: turn (banked turn in flight changes heading).
check("turn gauges match FlightModel", () => {
  const before = model.headingDeg();
  const input = { pitch: 1, roll: 1, yaw: 0, brake: false };
  for (let i = 0; i < 5 * 60; i++) {
    model.step(DT, input, 1);
    if (model.crashed) break;
  }
  assert.ok(!model.crashed, "aircraft should not crash during turn");
  const after = model.headingDeg();
  assert.ok(Math.abs(after - before) > 5, "heading should change during turn");
  cockpit.ctx.texts = [];
  drawCount = 0;
  for (let i = 0; i < 4; i++) cockpit.update(model, DT);
  const q = quantize(model);
  assertGaugeTexts(cockpit.ctx, q, "turn");
  assert.ok(q.rollDeg !== 0, "roll should be nonzero in a banked turn");
});

// State 5: descent (gentle nose-down, throttle off; bounded to avoid crash).
check("descent gauges match FlightModel", () => {
  const altBefore = model.pos.y;
  model.throttle = 0;
  const input = { pitch: -0.5, roll: 0, yaw: 0, brake: false };
  let descending = false;
  for (let i = 0; i < 60 * 60 && !descending; i++) {
    model.step(DT, input, 1);
    if (model.crashed) break;
    if (model.verticalSpeed() < -2 && model.pos.y < altBefore - 5) descending = true;
  }
  assert.ok(descending, "aircraft should descend");
  assert.ok(!model.crashed, "aircraft should not crash during descent");
  cockpit.ctx.texts = [];
  drawCount = 0;
  for (let i = 0; i < 4; i++) cockpit.update(model, DT);
  const q = quantize(model);
  assertGaugeTexts(cockpit.ctx, q, "descent");
  assert.ok(q.vsi < 0, "vertical speed should be negative in descent");
  assert.ok(q.alt < altBefore - 4, "altitude should decrease in descent");
});

// Throttle: no stale redraws when values are unchanged.
check("no redraw when values unchanged (stale check)", () => {
  const m = makeModel();
  m.reset();
  const c = new Cockpit(new THREE.Group());
  let draws = 0;
  const orig = c._drawAll.bind(c);
  c._drawAll = (...a) => { draws++; orig(...a); };
  // First update triggers a redraw (alt differs from constructor default).
  for (let i = 0; i < 4; i++) c.update(m, DT);
  const afterFirst = draws;
  assert.ok(afterFirst >= 1, "first update should redraw");
  // 1 second of unchanged stationary state → no further redraws.
  draws = 0;
  for (let i = 0; i < 60; i++) c.update(m, DT);
  assert.strictEqual(draws, 0, "unchanged values must not redraw");
});

// Throttle: redraw rate capped at COCKPIT_UPDATE_HZ with changing values.
check("redraw rate capped at 15 Hz", () => {
  const m = makeModel();
  m.reset();
  const c = new Cockpit(new THREE.Group());
  let draws = 0;
  const orig = c._drawAll.bind(c);
  c._drawAll = (...a) => { draws++; orig(...a); };
  // Continuously changing IAS so every throttle window redraws.
  for (let i = 0; i < 2 * 60; i++) {
    m.vel.z -= i * 0.01; // changing speed → quantized IAS changes
    c.update(m, DT);
  }
  const maxDraws = Math.ceil(2 * COCKPIT_UPDATE_HZ) + 1;
  assert.ok(draws <= maxDraws, `redraws ${draws} exceed 15 Hz cap (${maxDraws})`);
  assert.ok(draws >= 20, `expected ~30 redraws over 2 s, got ${draws}`);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);