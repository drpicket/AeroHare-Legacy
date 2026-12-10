// HUD: updates DOM instrument readouts each frame.

const MS_TO_KT = 1.94384;

export class Hud {
  constructor() {
    this.airspeedEl = document.getElementById("hud-airspeed");
    this.altitudeEl = document.getElementById("hud-altitude");
    this.headingEl = document.getElementById("hud-heading");
    this.vspeedEl = document.getElementById("hud-vspeed");
    this.throttleEl = document.getElementById("hud-throttle");
    this.throttleBar = document.getElementById("throttle-bar");
    this.stallEl = document.getElementById("stall-warning");
    this.toastEl = document.getElementById("toast");
    this.cameraEl = document.getElementById("camera-label");
    this.hudEl = document.getElementById("hud");
    this.toastTimer = 0;
  }

  show() { this.hudEl.classList.remove("hidden"); }
  hide() { this.hudEl.classList.add("hidden"); }

  update(model, cameraMode) {
    const kt = Math.round(model.airspeed() * MS_TO_KT);
    this.airspeedEl.textContent = `${kt} kt`;

    const alt = Math.round(model.pos.y - 0); // meters above sea level
    this.altitudeEl.textContent = `${alt} m`;

    const heading = Math.round(model.headingDeg());
    this.headingEl.textContent = `${String(heading).padStart(3, "0")}°`;

    const vs = model.verticalSpeed();
    this.vspeedEl.textContent = `${vs.toFixed(1)} m/s`;

    const throttlePct = Math.round(model.throttle * 100);
    this.throttleEl.textContent = `${throttlePct}%`;
    this.throttleBar.style.width = `${throttlePct}%`;

    // Stall warning
    this.stallEl.style.display = model.stalled ? "block" : "none";

    this.cameraEl.textContent = `Camera: ${cameraMode} (press C to switch)`;
  }

  toast(text, duration = 3) {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = "1";
    this.toastTimer = duration;
  }

  tickToast(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.style.opacity = "0";
      }
    }
  }
}