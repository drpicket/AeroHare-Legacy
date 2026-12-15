// Analytical level-flight equilibrium check (no browser, no render loop).
// Computes steady-state speed for a trimmed level flight at a given throttle:
//   lift = weight  ->  CL = W / (0.5*rho*S*V^2)
//   thrust(V) from EngineModel RPM equilibrium at that speed
//   drag = 0.5*rho*S*V^2 * (cd0 + cdInduced*CL^2)
// Finds V where thrust == drag.
import { CONFIG } from "../src/config.js";
import { EngineModel, ENGINE_CONFIG, HP_TO_W } from "../src/engine.js";
import { airDensity } from "../src/atmosphere.js";

const W = CONFIG.mass * CONFIG.gravity;
const rho = airDensity(CONFIG.airportElev);
const halfRhoS = 0.5 * rho * CONFIG.wingArea;

// Static-transition velocity for the power-based propeller thrust model.
const V_STATIC = CONFIG.propEfficiency * ENGINE_CONFIG.ratedPowerHp * HP_TO_W / CONFIG.thrustMax;

function propThrust(engine, V) {
  const P = engine.shaftPowerWatts();
  if (P <= 0) return 0;
  return CONFIG.propEfficiency * P / Math.sqrt(V * V + V_STATIC * V_STATIC);
}

function startup(engine) {
  // Startup sequence: master -> ignition -> starter, then let RPM reach idle.
  if (engine.setMaster) engine.setMaster(true);
  engine.setIgnition(true);
  engine.startEngine();
  for (let i = 0; i < 600; i++) engine.step(1 / 120, 0, 0);
}

function equilibriumSpeed(throttle) {
  const engine = new EngineModel();
  startup(engine);
  // settle RPM at each candidate speed
  const rows = [];
  for (let V = 10; V <= 75; V += 0.5) {
    engine.throttle = throttle;
    for (let i = 0; i < 600; i++) engine.step(1 / 120, throttle, V);
    const rpm = engine.rpm;
    const thrust = propThrust(engine, V);
    const CL = W / (halfRhoS * V * V);
    const drag = halfRhoS * V * V * (CONFIG.cd0 + CONFIG.cdInduced * CL * CL);
    rows.push({ V, rpm, thrust, drag, net: thrust - drag });
  }
  // Dynamic-pressure drag is U-shaped in V, so thrust crosses drag twice:
  // an unstable low-speed crossing and a stable cruise crossing. Report the
  // stable one (net positive below, net negative above).
  const crossings = [];
  for (let i = 1; i < rows.length; i++) {
    if ((rows[i - 1].net > 0 && rows[i].net <= 0) || (rows[i - 1].net < 0 && rows[i].net >= 0)) {
      const a = rows[i - 1], b = rows[i];
      crossings.push({
        Veq: a.V + (b.V - a.V) * (-a.net / (b.net - a.net)),
        rpm: a.rpm, thrust: a.thrust, drag: a.drag,
        stable: a.net > 0 && b.net <= 0,
      });
    }
  }
  const stable = crossings.find((c) => c.stable);
  if (stable) return stable;
  return crossings.length > 0 ? crossings[0] : null;
}

for (const t of [0.66, 1.0]) {
  const eq = equilibriumSpeed(t);
  if (eq) {
    console.log(`throttle ${t.toFixed(2)}: equilibrium V = ${eq.Veq.toFixed(2)} m/s ` +
      `(RPM ${eq.rpm.toFixed(0)}, thrust ${eq.thrust.toFixed(0)} N, drag ${eq.drag.toFixed(0)} N)`);
  } else {
    console.log(`throttle ${t.toFixed(2)}: no equilibrium (drag exceeds thrust everywhere)`);
  }
}

// Snapshot at POH cruise anchor for reference
const V = 57.78;
const engine = new EngineModel();
startup(engine);
for (let i = 0; i < 600; i++) engine.step(1 / 120, 0.66, V);
const thrust = propThrust(engine, V);
const CL = W / (halfRhoS * V * V);
const drag = halfRhoS * V * V * (CONFIG.cd0 + CONFIG.cdInduced * CL * CL);
console.log(`at cruise V=57.78, throttle 0.66: RPM ${engine.rpm.toFixed(0)}, ` +
  `thrust ${thrust.toFixed(0)} N, drag ${drag.toFixed(0)} N, net ${thrust - drag.toFixed(0)} N`);
console.log(`trim CL at cruise = ${CL.toFixed(4)} (alpha = ${(CL / CONFIG.clSlope * 180 / Math.PI).toFixed(2)} deg)`);