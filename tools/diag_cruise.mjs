import { EngineModel, ENGINE_CONFIG, HP_TO_W } from "../src/engine.js";
import { CONFIG } from "../src/config.js";
import { airDensity } from "../src/atmosphere.js";

const dt = 1/120;
const RATED = ENGINE_CONFIG.ratedPowerHp * HP_TO_W;
const V_STATIC = CONFIG.propEfficiency * RATED / CONFIG.thrustMax;

function startEngine(e){ e.setMaster(true); e.setIgnition(true); e.startEngine(); }

function thrustAt(engine, throttle, V) {
  engine.throttle = throttle;
  for (let i=0;i<600;i++) engine.step(dt, throttle, V);
  const P = engine.shaftPowerWatts();
  if (P <= 0) return 0;
  return CONFIG.propEfficiency * P / Math.sqrt(V*V + V_STATIC*V_STATIC);
}

function equilibriumSpeed(throttle) {
  const engine = new EngineModel();
  startEngine(engine);
  const W = CONFIG.mass * CONFIG.gravity;
  const rho = airDensity(CONFIG.airportElev);
  const halfRhoS = 0.5*rho*CONFIG.wingArea;
  let prevV=null, prevNet=null;
  for (let V=10; V<=75; V+=0.5) {
    engine.throttle = throttle;
    for (let i=0;i<600;i++) engine.step(dt, throttle, V);
    const thrust = thrustAt(engine, throttle, V);
    const CL = W/(halfRhoS*V*V);
    const drag = halfRhoS*V*V*(CONFIG.cd0 + CONFIG.cdInduced*CL*CL);
    const net = thrust - drag;
    if (prevNet !== null && ((prevNet>0 && net<=0)||(prevNet<0 && net>=0))) {
      return prevV + (V-prevV)*(-prevNet/(net-prevNet));
    }
    prevV=V; prevNet=net;
  }
  return null;
}

console.log("RATED_POWER_W =", RATED.toFixed(1), "V_STATIC =", V_STATIC.toFixed(2));
const cruiseEq = equilibriumSpeed(0.66);
const fastEq = equilibriumSpeed(1.0);
console.log("cruiseEq(0.66) =", cruiseEq);
console.log("fastEq(1.0) =", fastEq);

// Engine shaft power behavior at throttle 0.66 across speeds
const e = new EngineModel(); startEngine(e);
for (const V of [10,20,30,40,50,60,70]) {
  e.throttle = 0.66;
  for (let i=0;i<600;i++) e.step(dt, 0.66, V);
  console.log(`V=${V}: rpm=${e.rpm.toFixed(0)}, shaftP=${e.shaftPowerWatts().toFixed(1)} W, thrust=${thrustAt(e,0.66,V).toFixed(1)} N`);
}
