import * as THREE from "three";
import { ENGINE_CONFIG } from "./engine.js";

// ---------------------------------------------------------------------------
// Cockpit instrument panel: procedural panel face mesh carrying a dynamic
// CanvasTexture gauge atlas, wired to the FlightModel state.
//
// Construction approach (see docs/cockpit_assessment.md):
//   - Exterior FlightGear model is untouched; internals are procedural and
//     parented to aircraftGroup (target frame: forward = -Z, right = +X, up = +Y).
//   - Gauges are drawn into a single CanvasTexture atlas and only redrawn when
//     values change, throttled to COCKPIT_UPDATE_HZ to avoid per-frame canvas cost.
//   - No external assets; physics stays independent of presentation.
// ---------------------------------------------------------------------------

const MS_TO_KT = 1.94384;          // matches hud.js
const COCKPIT_UPDATE_HZ = 15;      // gauge redraw rate (not every frame)

// Engine RPM is read from the authoritative EngineModel (src/engine.js), which
// derives RPM from a fixed-pitch propeller torque balance — NOT from raw throttle.
// The gauge dial maximum is the engine's rated RPM (POH Limitations: 2700 RPM).
// There are no placeholder idle/max constants here; the gauge reflects engine.rpm.

// Panel face geometry (target-frame coords derived from Panel_0 bbox in the
// assessment: x -0.49..0.50, y 0.00..0.22, z -0.62..-0.33).
const FACE_W = 0.90;    // metres
const FACE_H = 0.225;   // metres (aspect matches 1024x256 canvas => 4:1)
const FACE_X = 0.005;   // panel horizontal centre
const FACE_Y = 0.11;    // panel vertical centre
const FACE_Z = -0.325;  // just aft of Panel_0 rear edge (z=-0.33), toward pilot (+Z), avoids occlusion/z-fighting
const FACE_TILT_RAD = 0.20; // top leans toward pilot (~11 deg)

// Canvas layout: 6 gauge cells across a 1024x256 atlas.
const CANVAS_W = 1024;
const CANVAS_H = 256;
const CELL_W = CANVAS_W / 6; // ~170 px per gauge

// Reusable temporaries — update() must not allocate per frame.
const _euler = new THREE.Euler();

export class Cockpit {
  constructor(aircraftGroup) {
    this.group = aircraftGroup;
    this._anchorPanel();

    // Canvas gauge atlas
    this.canvas = document.createElement("canvas");
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext("2d");
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    // Panel face mesh (faces +Z toward the pilot)
    const geo = new THREE.PlaneGeometry(FACE_W, FACE_H);
    const mat = new THREE.MeshBasicMaterial({ map: this.texture });
    this.face = new THREE.Mesh(geo, mat);
    this.face.position.set(FACE_X, FACE_Y, FACE_Z);
    this.face.rotation.x = FACE_TILT_RAD;
    this.face.name = "cockpit_panel_face";
    aircraftGroup.add(this.face);

    // Throttle gauge redraw accumulator
    this._accum = 0;
    this._lastIas = -1;
    this._lastAlt = -1;
    this._lastHdt = -1;
    this._lastPitch = -1;
    this._lastRoll = -1;
    this._lastVsi = -1;
    this._lastRpm = -1;

    // Draw initial state
    this._drawAll(0, 0, 0, 0, 0, 0, 0); // engine off at start: RPM 0
    this.texture.needsUpdate = true;
  }

  // Locate Panel_0 to anchor the face; fall back to assessment coords if absent.
  _anchorPanel() {
    let panel = null;
    this.group.traverse((node) => {
      if (node.isMesh && /panel_0/i.test(node.name)) panel = node;
    });
    // Face coords are fixed from the assessment; Panel_0 presence is only used
    // for a debug log. (Keeps placement deterministic across model variants.)
    if (panel) {
      console.log("[AeroHare] Cockpit anchored to Panel_0");
    } else {
      console.warn("[AeroHare] Cockpit: Panel_0 not found; using assessment coords");
    }
  }

  // Called each frame from the render loop. Redraws gauges at COCKPIT_UPDATE_HZ
  // and only when a value actually changes (allocation-free).
  update(model, dt) {
    this._accum += dt;
    if (this._accum < 1 / COCKPIT_UPDATE_HZ) return;
    this._accum = 0;

    const ias = model.airspeed() * MS_TO_KT;
    const alt = model.pos.y;
    const hdt = model.headingDeg();
    _euler.setFromQuaternion(model.quat, "YXZ");
    const pitchDeg = THREE.MathUtils.radToDeg(model.pitchAttitudeRad());
    const rollDeg = THREE.MathUtils.radToDeg(_euler.z);
    const vsi = model.verticalSpeed();
    const rpm = model.engine ? model.engine.rpm : 0;

    // Skip redraw if nothing meaningful changed (quantised to avoid flicker)
    const qIas = Math.round(ias);
    const qAlt = Math.round(alt);
    const qHdt = Math.round(hdt);
    const qPitch = Math.round(pitchDeg);
    const qRoll = Math.round(rollDeg);
    const qVsi = Math.round(vsi * 10) / 10;
    const qRpm = Math.round(rpm);

    if (
      qIas === this._lastIas && qAlt === this._lastAlt && qHdt === this._lastHdt &&
      qPitch === this._lastPitch && qRoll === this._lastRoll &&
      qVsi === this._lastVsi && qRpm === this._lastRpm
    ) {
      return;
    }

    this._lastIas = qIas;
    this._lastAlt = qAlt;
    this._lastHdt = qHdt;
    this._lastPitch = qPitch;
    this._lastRoll = qRoll;
    this._lastVsi = qVsi;
    this._lastRpm = qRpm;

    this._drawAll(qIas, qAlt, qHdt, qPitch, qRoll, qVsi, qRpm);
    this.texture.needsUpdate = true;
  }

  _drawAll(ias, alt, hdt, pitch, roll, vsi, rpm) {
    const ctx = this.ctx;
    // Panel background (dark instrument-panel grey)
    ctx.fillStyle = "#1a1a1f";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    for (let i = 0; i < 6; i++) {
      const cx = i * CELL_W + CELL_W / 2;
      const cy = CANVAS_H / 2;
      this._drawBezel(ctx, cx, cy);
    }

    // Gauge order: IAS, ADI(attitude), HDT, ALT, VSI, RPM
    this._drawIas(ctx, 0 * CELL_W + CELL_W / 2, CANVAS_H / 2, ias);
    this._drawAdi(ctx, 1 * CELL_W + CELL_W / 2, CANVAS_H / 2, pitch, roll);
    this._drawHdt(ctx, 2 * CELL_W + CELL_W / 2, CANVAS_H / 2, hdt);
    this._drawNumeric(ctx, 3 * CELL_W + CELL_W / 2, CANVAS_H / 2, alt, "ALT", "m", 0);
    this._drawNumeric(ctx, 4 * CELL_W + CELL_W / 2, CANVAS_H / 2, vsi, "VSI", "m/s", 1);
    this._drawRpm(ctx, 5 * CELL_W + CELL_W / 2, CANVAS_H / 2, rpm);
  }

  _drawBezel(ctx, cx, cy) {
    const r = CELL_W * 0.42;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#0d0d10";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#c0c0c0";
    ctx.stroke();
  }

  _drawIas(ctx, cx, cy, kt) {
    const r = CELL_W * 0.42;
    const maxKt = 200;
    // Dial ticks
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(ang) * r * 0.8;
      const y1 = cy + Math.sin(ang) * r * 0.8;
      const x2 = cx + Math.cos(ang) * r * 0.95;
      const y2 = cy + Math.sin(ang) * r * 0.95;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    // Needle (map kt to angle; 0 at top, clockwise)
    const frac = Math.min(kt / maxKt, 1);
    const ang = -Math.PI / 2 + frac * Math.PI * 2;
    ctx.strokeStyle = "#ff3333";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * r * 0.85, cy + Math.sin(ang) * r * 0.85);
    ctx.stroke();
    // Readout
    ctx.fillStyle = "#ffffff";
    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(kt)} kt`, cx, cy + r * 0.6);
    ctx.fillText("IAS", cx, cy - r * 0.6);
  }

  _drawAdi(ctx, cx, cy, pitchDeg, rollDeg) {
    const r = CELL_W * 0.42;
    // Horizon: sky (top) / ground (bottom), tilted by roll, shifted by pitch
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const rollRad = THREE.MathUtils.degToRad(rollDeg);
    ctx.translate(cx, cy);
    ctx.rotate(rollRad);
    // Sky
    ctx.fillStyle = "#3a6ea5";
    ctx.fillRect(-r, -r, r * 2, r);
    // Ground
    ctx.fillStyle = "#8a5a2b";
    ctx.fillRect(-r, 0, r * 2, r);
    // Horizon line shifted by pitch
    const pitchShift = (pitchDeg / 30) * r; // scale pitch to pixels
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r, pitchShift);
    ctx.lineTo(r, pitchShift);
    ctx.stroke();
    ctx.restore();
    // Readout
    ctx.fillStyle = "#ffffff";
    ctx.font = "14px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`P:${Math.round(pitchDeg)} R:${Math.round(rollDeg)}`, cx, cy + r * 0.75);
    ctx.fillText("ADI", cx, cy - r * 0.75);
  }

  _drawHdt(ctx, cx, cy, deg) {
    const r = CELL_W * 0.42;
    // Compass card ticks (N/E/S/W)
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    for (let a = 0; a < 4; a++) {
      const ang = (a / 4) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(ang) * r * 0.8;
      const y1 = cy + Math.sin(ang) * r * 0.8;
      const x2 = cx + Math.cos(ang) * r * 0.95;
      const y2 = cy + Math.sin(ang) * r * 0.95;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    // Needle points to heading (0 deg = up/north)
    const ang = -Math.PI / 2 + THREE.MathUtils.degToRad(deg);
    ctx.strokeStyle = "#ff3333";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * r * 0.85, cy + Math.sin(ang) * r * 0.85);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(deg)}°`, cx, cy + r * 0.6);
    ctx.fillText("HDG", cx, cy - r * 0.6);
  }

  _drawNumeric(ctx, cx, cy, value, label, unit, decimals) {
    const r = CELL_W * 0.42;
    ctx.fillStyle = "#ffffff";
    ctx.font = "20px sans-serif";
    ctx.textAlign = "center";
    const v = decimals === 0 ? Math.round(value) : value.toFixed(1);
    ctx.fillText(`${v} ${unit}`, cx, cy + 4);
    ctx.font = "14px sans-serif";
    ctx.fillText(label, cx, cy - r * 0.55);
  }

  _drawRpm(ctx, cx, cy, rpm) {
    const r = CELL_W * 0.42;
    const maxRpm = ENGINE_CONFIG.ratedRPM;
    // Dial ticks
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(ang) * r * 0.8;
      const y1 = cy + Math.sin(ang) * r * 0.8;
      const x2 = cx + Math.cos(ang) * r * 0.95;
      const y2 = cy + Math.sin(ang) * r * 0.95;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    const frac = Math.min(rpm / maxRpm, 1);
    const ang = -Math.PI / 2 + frac * Math.PI * 2;
    ctx.strokeStyle = "#ff3333";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * r * 0.85, cy + Math.sin(ang) * r * 0.85);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(rpm)} RPM`, cx, cy + r * 0.6);
    ctx.fillText("RPM", cx, cy - r * 0.6);
  }
}