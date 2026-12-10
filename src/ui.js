// UI: main menu, pause menu, sensitivity sliders, camera label.

export class UI {
  constructor(onStart, onPauseToggle, onReset) {
    this.menuOverlay = document.getElementById("menu-overlay");
    this.pauseOverlay = document.getElementById("pause-overlay");
    this.sensSlider = document.getElementById("sens-slider");
    this.sensValue = document.getElementById("sens-value");
    this.sensSliderPause = document.getElementById("sens-slider-pause");
    this.sensValuePause = document.getElementById("sens-value-pause");
    this.sensitivity = 1.0;

    document.getElementById("btn-start").addEventListener("click", () => {
      this.menuOverlay.classList.add("hidden");
      onStart();
    });

    document.getElementById("btn-reset-menu").addEventListener("click", () => onReset());

    document.getElementById("btn-resume").addEventListener("click", () => onPauseToggle());
    document.getElementById("btn-restart").addEventListener("click", () => {
      this.pauseOverlay.classList.add("hidden");
      onReset();
    });
    document.getElementById("btn-menu").addEventListener("click", () => {
      this.pauseOverlay.classList.add("hidden");
      this.menuOverlay.classList.remove("hidden");
    });

    this.sensSlider.addEventListener("input", () => this.setSensitivity(parseFloat(this.sensSlider.value)));
    this.sensSliderPause.addEventListener("input", () => this.setSensitivity(parseFloat(this.sensSliderPause.value)));
  }

  setSensitivity(value) {
    this.sensitivity = value;
    this.sensValue.textContent = value.toFixed(1);
    this.sensValuePause.textContent = value.toFixed(1);
    this.sensSlider.value = value;
    this.sensSliderPause.value = value;
  }

  showMenu() { this.menuOverlay.classList.remove("hidden"); }
  hideMenu() { this.menuOverlay.classList.add("hidden"); }
  showPause() { this.pauseOverlay.classList.remove("hidden"); }
  hidePause() { this.pauseOverlay.classList.add("hidden"); }
  menuVisible() { return !this.menuOverlay.classList.contains("hidden"); }
  pauseVisible() { return !this.pauseOverlay.classList.contains("hidden"); }
}