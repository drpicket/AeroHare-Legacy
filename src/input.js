// Keyboard input handling. Tracks pressed keys and exposes flight inputs.

const keys = new Set();

export function initInput() {
  window.addEventListener("keydown", (e) => {
    keys.add(e.code);
    // Prevent page scroll on arrows/space
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
}

export function isDown(code) {
  return keys.has(code);
}

/** Build the flight input object from current keys. */
export function getFlightInput() {
  let pitch = 0;   // +1 = nose up (S / ArrowUp)
  let roll = 0;    // +1 = roll right (D / ArrowRight)
  let yaw = 0;     // +1 = yaw left (Q / ArrowLeft)

  if (isDown("KeyS") || isDown("ArrowUp")) pitch += 1;
  if (isDown("KeyW") || isDown("ArrowDown")) pitch -= 1;
  if (isDown("KeyD") || isDown("ArrowRight")) roll += 1;
  if (isDown("KeyA") || isDown("ArrowLeft")) roll -= 1;
  if (isDown("KeyQ")) yaw += 1;
  if (isDown("KeyE")) yaw -= 1;

  return { pitch, roll, yaw, brake: isDown("Space") };
}

/** Throttle delta from Shift/Ctrl held keys. */
export function throttleDelta() {
  let delta = 0;
  if (isDown("ShiftLeft") || isDown("ShiftRight")) delta += 1;
  if (isDown("ControlLeft") || isDown("ControlRight")) delta -= 1;
  return delta;
}