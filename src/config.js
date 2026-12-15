// Tunable simulation constants. All values are chosen for a convincing,
// lightweight flight feel rather than a certified aerodynamic model.

export const CONFIG = {
  // Aircraft
  mass: 1100,            // kg
  gravity: 9.81,         // m/s^2
  thrustMax: 3600,       // N — static thrust cap at rated power (provisional tuning value)
  propEfficiency: 0.70,  // propeller efficiency eta for T = eta * P_shaft / V (provisional)
  gearHeight: 1.1,       // wheel radius + strut, m above ground contact

  // Aerodynamics — physical dynamic-pressure form: L = 0.5*rho(h)*S*v^2*CL.
  // Air density rho(h) comes from src/atmosphere.js (ISA troposphere model) and
  // is applied once in the dynamic-pressure term, so lift and drag share it
  // without double-counting. Coefficients below are dimensionless.
  wingArea: 16.4,        // m^2 — Cessna 172 wing area
  clSlope: 6.0,          // CL = clSlope * alpha (below stall)
  alphaStall: 0.32,      // rad (~18 deg) — angle of attack stall threshold
  // Parasitic drag coefficient (dimensionless), real C172 ~0.03-0.04.
  cd0: 0.034,
  // Induced drag coefficient = 1/(pi*AR*e), AR~6.2, e~0.8 -> ~0.0643.
  cdInduced: 0.0643,
  stallDragMult: 2.5,    // drag multiplier while stalled

  // Angular dynamics
  pitchAuthority: 0.55,   // rad/s target pitch rate at full input
  rollAuthority: 1.5,     // rad/s target roll rate
  yawAuthority: 0.35,     // rad/s target yaw rate
  response: 3.0,         // angular smoothing response (1/s)
  alignK: 2.6,           // nose-alignment ("weathering") torque strength
  rollCouple: 1.9,       // pitch input -> roll coupling (coordinated turns)
  stallBuffet: 2.2,      // rad/s^2 oscillation while stalled
  maxAngularRate: 2.5,   // rad/s clamp
  maxClimbTheta: 0.28,   // rad — max sustained climb pitch attitude (avoids stall overshoot)

  // Ground handling
  steerRate: 0.6,        // rad/s nose-wheel steering rate
  brakeDecel: 5.0,       // m/s^2 brake deceleration on ground
  rollFriction: 0.6,     // m/s^2 rolling friction
  groundPitchMax: 0.26,  // rad — max nose-up attitude while on runway
  crashVsThreshold: -9,   // m/s vertical speed that counts as a crash

  // Throttle
  throttleRate: 0.45,    // throttle units per second while Shift/Ctrl held

  // World
  terrainSize: 6000,
  terrainSegments: 128,
  waterLevel: 0,
  airportElev: 18,
  runwayLength: 360,
  runwayWidth: 18,
  plateauRadiusInner: 150,
  plateauRadiusOuter: 420,

  // Rendering
  shadowMapSize: 1024,
  shadowRadius: 45,      // shadow box half-size around aircraft
  fogNear: 900,
  fogFar: 3200,
};

export const CAMERA_MODES = ["chase", "cockpit", "tower"];