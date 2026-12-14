// ---------------------------------------------------------------------------
// Engine, fuel, and electrical state model for the Cessna 172 (Lycoming
// O-320-D2J).
//
// Stage 1 of the engine-system integration. This module is a standalone,
// physics-independent state machine. It is NOT yet wired into src/physics.js,
// src/cockpit.js, or src/main.js — those integrations are later stages and are
// deliberately out of scope here. Nothing in this file imports the flight model.
//
// VERIFIED reference values (sources noted inline):
//   - Rated power 160 BHP @ 2700 RPM   (POH Section 5; Wikipedia O-320 family)
//   - Fuel: 43 gal total / 40 gal usable (standard tanks) (POH Section 5)
//   - Warm-up RPM ~1000-1200           (Lycoming manual p.21) — NOT the idle spec
//
// PROVISIONAL / CONFIGURABLE values (NOT verified — documented as such):
//   - idleRPM: the Lycoming manual does not specify a definitive idle speed;
//     the warm-up range (~1000-1200 RPM) is NOT the idle specification. The
//     default below is PROVISIONAL and configurable pending verification
//     against an authoritative POH / TCDS reference.
//   - Fuel flow rates and electrical currents are simplified gameplay
//     approximations, not certified specifications. They are configurable.
//
// DESIGN NOTES:
//   - RPM is NOT directly proportional to throttle. A fixed-pitch propeller
//     torque balance is used: engine torque grows with throttle, and the
//     equilibrium RPM is found from the torque balance. Airspeed reduces the
//     prop load (POH-calibrated), so RPM rises with speed. This makes RPM
//     respond non-linearly to throttle.
//   - Fuel consumption responds to engine power demand (BSFC x BHP).
//   - Electrical model tracks battery charge, bus voltage, avionics load,
//     starter draw during cranking, and alternator charging when running.
// ---------------------------------------------------------------------------

// Mechanical horsepower -> watts. Used to express rated shaft power in SI units
// for the propeller thrust model (T = eta * P_shaft / V).
export const HP_TO_W = 745.7;

export const ENGINE_CONFIG = {
  // --- Verified reference values ---
  ratedPowerHp: 160,           // POH Section 5 / Wikipedia (O-320 family)
  ratedRPM: 2700,             // POH Limitations / Wikipedia
  fuelTotalCapacityGal: 43,   // POH Section 5 (standard tanks, total)
  fuelUsableCapacityGal: 40,  // POH Section 5 (usable, standard tanks)

  // --- Provisional / configurable (NOT verified) ---
  // PROVISIONAL idle RPM. The Lycoming manual does not specify a definitive
  // idle speed; the warm-up range (~1000-1200 RPM, manual p.21) is NOT idle.
  // Configurable pending verification against an authoritative reference.
  idleRPM: 1800,

  // --- Simplified engine dynamics (gameplay approximation) ---
  engineResponseTime: 1.5,    // s — RPM approaches equilibrium (engine inertia)
  crankDuration: 1.5,         // s — starter cranking time to reach idle RPM
  // --- Calibrated fixed-pitch propeller load model (POH Section 5 anchors) ---
  // Prop load: propLoad = staticPropLoadFactor * propDragCoeff * phi(V),
  // where phi(V) = 1 - airspeedLoadBeta * (V / cruiseRefSpeedMs).
  // Calibration anchors:
  //   static full throttle, V=0        -> 2360 RPM (POH static range 2300-2420)
  //   cruise: throttle 0.66, V=57.78   -> ~2500 RPM (POH cruise)
  propDragCoeff: 1.0,             // base torque-balance coefficient (arbitrary units)
  staticPropLoadFactor: 1.308891, // prop load multiplier at V=0 (static calibration)
  airspeedLoadBeta: 0.2772,      // airspeed load coefficient for phi(V) = 1 - beta*v_factor
  cruiseRefSpeedMs: 57.78,       // cruise speed used to normalize v_factor

  // --- Fuel model (BSFC-based, calibrated to POH Section 5 cruise anchor) ---
  // Brake specific fuel consumption (BSFC): fuel flow per unit power.
  // Calibrated from POH cruise anchor: 66% power (105.6 BHP) -> 7.4 GPH
  //   => BSFC = 7.4 / 105.6 = 0.0701 GPH/BHP.
  bsfcGalPerBhp: 0.0701,
  // Idle fuel-flow baseline (gal/hr): floor so idle consumption is nonzero.
  idleFuelFlowGalPerHour: 5,

  // --- Simplified electrical model (approximate currents, configurable) ---
  nominalVoltage: 12,       // V — Cessna 172 12V electrical system
  batteryCapacityAh: 60,    // Ah — approximate/simplified capacity
  avionicsLoadA: 6,         // A drawn when master is on (avionics + bus loads)
  starterCurrentA: 20,      // A drawn during starter cranking
  alternatorChargeA: 25,    // A supplied by alternator when charging
  alternatorMinRPM: 1500,   // RPM threshold for alternator output
  starterMinCharge: 0.3,    // battery charge fraction required to engage starter
};

export class EngineModel {
  constructor(config = ENGINE_CONFIG) {
    this.cfg = config;
    this.reset();
  }

  reset() {
    this.state = "OFF";            // OFF | CRANKING | RUNNING
    this.rpm = 0;
    this.masterOn = false;
    this.ignitionOn = false;
    this.starterEngaged = false;
    this.fuelUsableGal = this.cfg.fuelUsableCapacityGal;
    this.batteryCharge = 1.0;      // fully charged battery at start
    this.busVoltage = this.cfg.nominalVoltage;
    this.crankElapsed = 0;
    this.shaftPowerW = 0; // shaft power output (W); throttle-as-power approximation

    // Derived torque constants for the fixed-pitch propeller balance.
    const prop = this.cfg.propDragCoeff;
    this.idleTorque = prop * this.cfg.idleRPM * this.cfg.idleRPM;
    this.ratedTorque = prop * this.cfg.ratedRPM * this.cfg.ratedRPM;
    this.torqueRange = this.ratedTorque - this.idleTorque;
  }

  // --- Switch commands (startup sequence) ---

  // Master battery switch. Removes/adds bus power and avionics load. Does not
  // stop a running engine (engine runs on its own ignition once started).
  setMaster(on) {
    this.masterOn = !!on;
  }

  // Ignition arming. Requires the master to be on (per startup sequence:
  // master battery -> ignition -> starter).
  setIgnition(on) {
    if (on && !this.masterOn) return false;
    this.ignitionOn = !!on;
    return true;
  }

  // Engage the starter. Enforces sensible state dependencies:
  //   - master must be on
  //   - ignition must be armed
  //   - fuel must be available
  //   - battery charge must exceed starterMinCharge
  //   - engine must currently be OFF
  startEngine() {
    if (!this.masterOn) return false;
    if (!this.ignitionOn) return false;
    if (this.fuelUsableGal <= 0) return false;
    if (this.batteryCharge < this.cfg.starterMinCharge) return false;
    if (this.state !== "OFF") return false;

    this.state = "CRANKING";
    this.starterEngaged = true;
    this.crankElapsed = 0;
    this.rpm = 0;
    return true;
  }

  // Shutdown: disengage starter, drop ignition, engine spools down in step().
  shutdownEngine() {
    this.state = "OFF";
    this.starterEngaged = false;
    this.ignitionOn = false;
  }

  // --- Per-step update ---
  // throttleDemand: 0..1 power demand proxy (throttle lever position).
  // airspeedMs: current airspeed in m/s for fixed-pitch prop loading.
  step(dt, throttleDemand = 0, airspeedMs = 0) {
    this._updateElectrical(dt);

    switch (this.state) {
      case "CRANKING":
        this._stepCranking(dt);
        break;
      case "RUNNING":
        this._stepRunning(dt, throttleDemand, airspeedMs);
        break;
      case "OFF":
        this._stepOff(dt);
        break;
    }
  }

  _updateElectrical(dt) {
    let drainA = 0;
    if (this.masterOn) drainA += this.cfg.avionicsLoadA;
    if (this.state === "CRANKING" && this.starterEngaged) {
      drainA += this.cfg.starterCurrentA;
    }

    let chargeA = 0;
    if (this.state === "RUNNING" && this.rpm >= this.cfg.alternatorMinRPM) {
      chargeA = this.cfg.alternatorChargeA;
    }

    const netA = chargeA - drainA;
    this.batteryCharge += (netA * dt) / this.cfg.batteryCapacityAh;
    this.batteryCharge = Math.max(0, Math.min(1, this.batteryCharge));
    this.busVoltage = this.batteryCharge * this.cfg.nominalVoltage;
  }

  _stepCranking(dt) {
    // No shaft power during cranking (starter only; engine not yet combusting).
    this.shaftPowerW = 0;

    // Battery depleted mid-crank -> starter cannot sustain cranking.
    if (this.batteryCharge <= 0) {
      this.state = "OFF";
      this.starterEngaged = false;
      this.rpm = 0;
      return;
    }

    // Starter ramps RPM linearly toward idle over crankDuration.
    const rampRate = this.cfg.idleRPM / this.cfg.crankDuration;
    this.rpm += rampRate * dt;
    this.crankElapsed += dt;

    if (this.rpm >= this.cfg.idleRPM) {
      this.rpm = this.cfg.idleRPM;
      this.state = "RUNNING";
      this.starterEngaged = false;
    }
    // No fuel flow during cranking (starter only). Simplified.
  }

  _stepRunning(dt, throttleDemand, airspeedMs) {
    // Fuel starvation -> engine stops.
    if (this.fuelUsableGal <= 0) {
      this.shutdownEngine();
      return;
    }

    // Fixed-pitch propeller torque balance -> equilibrium RPM.
    const tauEngine = this.idleTorque + throttleDemand * this.torqueRange;
    // Fixed-pitch prop load decreases with airspeed (POH: RPM rises with speed).
    const vFactor = airspeedMs / this.cfg.cruiseRefSpeedMs;
    const phi = Math.max(0.05, 1 - this.cfg.airspeedLoadBeta * vFactor);
    const propLoad = this.cfg.staticPropLoadFactor * this.cfg.propDragCoeff * phi;
    let rpmEq = Math.sqrt(tauEngine / propLoad);

    // Clamp to [idleRPM, ratedRPM] while running.
    rpmEq = Math.min(this.cfg.ratedRPM, Math.max(this.cfg.idleRPM, rpmEq));

    // Engine inertia: approach equilibrium exponentially.
    const factor = 1 - Math.exp(-dt / this.cfg.engineResponseTime);
    this.rpm += (rpmEq - this.rpm) * factor;

    // Shaft power output: the throttle lever is the power demand proxy. Rated
    // 160 BHP at full throttle; shaft power scales linearly with throttle
    // (documented approximation). Nonnegative and capped at rated power. The
    // RPM torque balance above is kept conceptually separate from this output.
    const demand = Math.min(1, Math.max(0, throttleDemand));
    this.shaftPowerW = demand * this.cfg.ratedPowerHp * HP_TO_W;

    // Fuel consumption tied to shaft power (BSFC x BHP). Consistent with the
    // shaft-power model above: fuel flow = bsfc * (shaftPowerW / HP_TO_W).
    const flow = this._fuelFlowGalPerHour(throttleDemand);
    this.fuelUsableGal -= flow * dt / 3600;
    if (this.fuelUsableGal < 0) this.fuelUsableGal = 0;
  }

  _stepOff(dt) {
    // Engine off: no shaft power output.
    this.shaftPowerW = 0;

    // Spool down toward zero.
    const factor = 1 - Math.exp(-dt / this.cfg.engineResponseTime);
    this.rpm += (0 - this.rpm) * factor;
    if (this.rpm < 0.5) this.rpm = 0;
  }

  /** Fuel flow (gal/hr) from brake specific fuel consumption x power demand. */
  _fuelFlowGalPerHour(throttleDemand = 0) {
    if (this.state !== "RUNNING") return 0;
    const powerBhp = throttleDemand * this.cfg.ratedPowerHp;
    const flow = this.cfg.bsfcGalPerBhp * powerBhp;
    // Idle baseline floor: engine consumes fuel even at low power demand.
    return Math.max(flow, this.cfg.idleFuelFlowGalPerHour);
  }

  // --- Readouts ---
  isRunning() {
    return this.state === "RUNNING";
  }

  // Shaft power output in watts. Nonnegative, capped at rated power, and zero
  // when the engine is not running. Throttle-as-power approximation: shaft power
  // scales linearly with throttle demand (see _stepRunning).
  shaftPowerWatts() {
    return this.state === "RUNNING" ? this.shaftPowerW : 0;
  }

  fuelRemainingGal() {
    return this.fuelUsableGal;
  }

  snapshot() {
    return {
      state: this.state,
      rpm: this.rpm,
      masterOn: this.masterOn,
      ignitionOn: this.ignitionOn,
      starterEngaged: this.starterEngaged,
      fuelUsableGal: this.fuelUsableGal,
      batteryCharge: this.batteryCharge,
      busVoltage: this.busVoltage,
    };
  }
}