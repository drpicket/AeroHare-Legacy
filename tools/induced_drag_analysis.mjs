// Induced-drag reconciliation analysis for the lumped-coefficient scheme.
//
// The sim folds density + wing area into liftCoeff (L = liftCoeff * V^2 * CL),
// so liftCoeff plays the role of 0.5*rho*S. Drag is D = (cd0 + cdInduced*CL^2)*V^2.
//
// Real induced drag force:  D_i = 0.5*rho*S * V^2 * C_Di,  with C_Di = CL^2/(pi*AR*e).
// Since liftCoeff = 0.5*rho*S, the 0.5*rho*S factor is exactly liftCoeff, so:
//   D_i = liftCoeff * V^2 * CL^2 / (pi*AR*e)
// Matching the sim's induced term cdInduced*CL^2*V^2 gives:
//   cdInduced = liftCoeff / (pi*AR*e)   (no rho factor: liftCoeff already folds it)
//
// This script computes that value for real Cessna 172 aerodynamics and compares
// it to the current gameplay tuning value (cdInduced = 3.0), then checks the
// cruise equilibrium impact.

import { CONFIG } from "../src/config.js";
import { EngineModel, ENGINE_CONFIG, HP_TO_W } from "../src/engine.js";

const rho = 1.225;            // kg/m^3, sea-level standard atmosphere
const W = CONFIG.mass * CONFIG.gravity;

// Real Cessna 172 aerodynamic parameters (approximate, documented as such).
const wingArea = 15.5;        // m^2
const wingspan = 9.84;        // m (~32.4 ft)
const aspectRatio = (wingspan * wingspan) / wingArea;   // ~6.25
const spanEfficiency = 0.8;   // Lindach-style wing/fuselage efficiency factor
const cd0Real = 0.04;         // real parasitic drag coefficient (approximate)

// Real 0.5*rho*S for the C172 (the "true" liftCoeff if not inflated).
const realHalfRhoS = 0.5 * rho * wingArea;   // ~9.47 N per (m/s)^2

console.log("=== Real Cessna 172 aerodynamic parameters ===");
console.log(`wing area S        = ${wingArea} m^2`);
console.log(`wingspan b         = ${wingspan} m`);
console.log(`aspect ratio AR    = ${aspectRatio.toFixed(2)}`);
console.log(`span efficiency e  = ${spanEfficiency}`);
console.log(`real 0.5*rho*S     = ${realHalfRhoS.toFixed(2)} (vs sim liftCoeff=${CONFIG.liftCoeff})`);

// Aerodynamically-consistent cdInduced given the sim's inflated liftCoeff.
const cdInducedConsistent = CONFIG.liftCoeff / (Math.PI * aspectRatio * spanEfficiency);
console.log(`\ncdInduced consistent with sim liftCoeff=${CONFIG.liftCoeff}: ${cdInducedConsistent.toFixed(2)}`);
console.log(`current gameplay cdInduced: ${CONFIG.cdInduced}`);

// Elliptic (e=1) reference and real-liftCoeff reference.
const cdInducedElliptic = CONFIG.liftCoeff / (Math.PI * aspectRatio);
console.log(`cdInduced with elliptic e=1: ${cdInducedElliptic.toFixed(2)}`);
const cdInducedRealLift = realHalfRhoS / (Math.PI * aspectRatio * spanEfficiency);
console.log(`cdInduced if liftCoeff were real 0.5*rho*S (${realHalfRhoS.toFixed(2)}): ${cdInducedRealLift.toFixed(2)}`);

// Cruise equilibrium check: find V where thrust == drag for a couple throttles.
const V_STATIC = CONFIG.propEfficiency * ENGINE_CONFIG.ratedPowerHp * HP_TO_W / CONFIG.thrustMax;

function propThrust(engine, V) {
  const P = engine.shaftPowerWatts();
  if (P <= 0) return 0;
  return CONFIG.propEfficiency * P / Math.sqrt(V * V + V_STATIC * V_STATIC);
}

function startup(engine) {
  engine.setMaster(true);
  engine.setIgnition(true);
  engine.startEngine();
  for (let i = 0; i < 600; i++) engine.step(1 / 120, 0, 0);
}

function equilibrium(throttle, cdInduced) {
  const engine = new EngineModel();
  startup(engine);
  const rows = [];
  for (let V = 10; V <= 75; V += 0.5) {
    engine.throttle = throttle;
    for (let i = 0; i < 600; i++) engine.step(1 / 120, throttle, V);
    const thrust = propThrust(engine, V);
    const CL = W / (CONFIG.liftCoeff * V * V);
    const drag = (CONFIG.cd0 + cdInduced * CL * CL) * V * V;
    rows.push({ V, thrust, drag, net: thrust - drag });
  }
  for (let i = 1; i < rows.length; i++) {
    if ((rows[i - 1].net > 0 && rows[i].net <= 0) || (rows[i - 1].net < 0 && rows[i].net >= 0)) {
      const a = rows[i - 1], b = rows[i];
      return a.V + (b.V - a.V) * (-a.net / (b.net - a.net));
    }
  }
  return null;
}

console.log("\n=== Cruise equilibrium sensitivity ===");
for (const t of [0.66, 1.0]) {
  const eqCurrent = equilibrium(t, CONFIG.cdInduced);
  const eqConsistent = equilibrium(t, cdInducedConsistent);
  console.log(`throttle ${t.toFixed(2)}: current cdInduced=${CONFIG.cdInduced} -> V=${eqCurrent?.toFixed(2)} m/s; ` +
    `consistent cdInduced=${cdInducedConsistent.toFixed(2)} -> V=${eqConsistent?.toFixed(2)} m/s`);
}

// Stall CL and induced drag at stall for reference.
const CLStall = CONFIG.clSlope * CONFIG.alphaStall;
console.log(`\nCL at stall = ${CLStall.toFixed(2)} (alpha=${CONFIG.alphaStall} rad)`);
console.log(`Real induced drag coefficient C_Di at stall CL: ${(CLStall*CLStall/(Math.PI*aspectRatio*spanEfficiency)).toFixed(4)}`);