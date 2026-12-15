import * as THREE from "three";
import { CONFIG } from "./config.js";
import { EngineModel, ENGINE_CONFIG, HP_TO_W } from "./engine.js";
import { airDensity } from "./atmosphere.js";

// ---------------------------------------------------------------------------
// FlightModel: lightweight but believable flight dynamics.
//
// Linear forces: thrust (along nose), lift (along wing up, scaled by dynamic
// pressure 0.5*rho(h)*S*v^2 and angle of attack), drag (opposing velocity,
// parasitic + induced), gravity. Air density rho(h) comes from the ISA
// atmosphere model and is applied once in the dynamic-pressure term.
// Angular dynamics: smoothed rate targets from control inputs, plus a nose
// alignment ("weathering") torque that makes the aircraft naturally follow its
// flight path — this yields coordinated banking turns and pitch stability.
// Stall: lift collapses past the critical angle of attack, with buffet and
// extra drag. Ground contact: pitch clamping, nose-wheel steering, friction,
// brakes, touchdown/crash events.
// ---------------------------------------------------------------------------

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();

// Rated shaft power (W) and the static-transition velocity for the propeller
// thrust model. STATIC_THRUST_V is the effective velocity at which ideal thrust
// (eta*P/V) equals the static thrust cap; it makes thrust saturate smoothly
// toward the static limit as speed -> 0, avoiding division by zero. Derived from
// rated power and thrustMax; provisional tuning value.
const RATED_POWER_W = ENGINE_CONFIG.ratedPowerHp * HP_TO_W;
const STATIC_THRUST_V = CONFIG.propEfficiency * RATED_POWER_W / CONFIG.thrustMax;

export class FlightModel {
  constructor(heightFn) {
    this.heightFn = heightFn;
    this.reset();
  }

  reset() {
    const elev = CONFIG.airportElev;
    this.pos = new THREE.Vector3(0, elev + CONFIG.gearHeight, CONFIG.runwayLength / 2 - 30);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.quat = new THREE.Quaternion(); // identity: nose toward -Z (north)
    this.angularVel = new THREE.Vector3(); // body axes: x=pitch, y=yaw, z=roll
    this.throttle = 0;
    this.engine = new EngineModel(); // authoritative engine/fuel/electrical state
    this.grounded = true;
    this.crashed = false;
    this.stalled = false;
    this.time = 0;
    this.events = []; // pending toast messages: { type, text }
  }

  // Derived state helpers
  forward() { return _v1.set(0, 0, -1).applyQuaternion(this.quat); }
  up() { return _v2.set(0, 1, 0).applyQuaternion(this.quat); }

  airspeed() { return this.vel.length(); }

  // Heading indicator: direction the nose points on the horizontal plane.
  // Uses forward() (not velocity) so a stationary aircraft still reports its
  // heading, and avoids the atan2(0, -0) === PI pitfall from -vel.z when vel.z === 0.
  headingDeg() {
    const f = this.forward();
    const h = Math.atan2(f.x, -f.z);
    return ((THREE.MathUtils.radToDeg(h) + 360) % 360);
  }

  pitchAttitudeRad() {
    return Math.asin(THREE.MathUtils.clamp(this.forward().dot(_worldUp), -1, 1));
  }

  verticalSpeed() { return this.vel.y; }

  // Advance physics by one fixed step. input: {pitch, roll, yaw, brake}
  step(dt, input, sensitivity) {
    if (this.crashed) return;
    this.time += dt;

    const f = this.forward().clone();
    const up = this.up().clone();
    const speed = this.airspeed();
    const vDir = speed > 0.001 ? this.vel.clone().divideScalar(speed) : new THREE.Vector3();

    // --- Engine state advance (RPM, fuel, electrical) ---
    // Throttle lever position is the power demand proxy; airspeed feeds the
    // fixed-pitch propeller load so RPM responds non-linearly to both.
    this.engine.step(dt, this.throttle, speed);

    // --- Angle of attack (approximate small-alpha regime) ---
    const gamma = speed > 0.1
      ? Math.asin(THREE.MathUtils.clamp(this.vel.dot(_worldUp) / speed, -1, 1))
      : 0;
    const theta = Math.asin(THREE.MathUtils.clamp(f.dot(_worldUp), -1, 1));
    const alpha = theta - gamma;

    // --- Stall determination ---
    this.stalled = alpha > CONFIG.alphaStall;

    // --- Lift coefficient (piecewise past stall) ---
    let CL;
    if (alpha <= CONFIG.alphaStall) {
      CL = CONFIG.clSlope * alpha;
    } else {
      // Past stall, lift collapses sharply so a stalled aircraft really descends.
      const excess = alpha - CONFIG.alphaStall;
      CL = Math.max(CONFIG.clSlope * CONFIG.alphaStall - excess * 10.0, 0.05);
    }

    // Dynamic pressure term 0.5*rho(h)*S*v^2 [N]. Air density is computed once
    // from altitude and shared by lift and drag — rho appears exactly once, so
    // there is no double-counting.
    const rho = airDensity(this.pos.y);
    const qDyn = 0.5 * rho * CONFIG.wingArea * speed * speed;
    const lift = qDyn * CL;
    let drag = qDyn * (CONFIG.cd0 + CONFIG.cdInduced * CL * CL);
    if (input.brake && !this.grounded) drag *= CONFIG.stallDragMult; // airbrakes
    if (this.stalled) drag *= CONFIG.stallDragMult;

    // --- Lift direction: perpendicular to the velocity vector ---
    // Project aircraft-up onto the plane perpendicular to velocity so lift is
    // mostly vertical in level flight (no backward thrust-cancelling component).
    const liftDir = up.clone();
    if (speed > 0.001) {
      liftDir.addScaledVector(vDir, -liftDir.dot(vDir));
      if (liftDir.length() > 0.001) liftDir.normalize();
    }

    // --- Linear forces ---
    // Thrust is derived from the authoritative engine RPM, not raw throttle.
    // A running fixed-pitch prop converts engine torque to thrust; thrust scales
    // with RPM relative to rated RPM. Zero when the engine is not running.
    const thrust = this._engineThrust();
    const accel = new THREE.Vector3();
    accel.addScaledVector(f, thrust / CONFIG.mass);
    accel.addScaledVector(liftDir, lift / CONFIG.mass);
    if (speed > 0.001) accel.addScaledVector(vDir, -drag / CONFIG.mass);
    accel.y -= CONFIG.gravity;

    this.vel.addScaledVector(accel, dt);
    this.pos.addScaledVector(this.vel, dt);

    // --- Angular dynamics ---
    const speedFactor = Math.min(speed / 25, 1.6);
    const smooth = 1 - Math.exp(-CONFIG.response * dt);
    const airborne = this.pos.y > this.heightFn(this.pos.x, this.pos.z) + CONFIG.gearHeight || this.vel.y > 0;

    // Control effectiveness scales with airspeed (no authority at rest).
    // Pitch margin shrinks pitch authority as angle of attack approaches stall,
    // so held back-pressure cannot drive past the critical alpha.
    const pitchMargin = THREE.MathUtils.clamp(1 - alpha / CONFIG.alphaStall, 0.1, 1.0);
    // Climb-attitude cap: pitch authority fades as the nose approaches the max
    // sustained climb attitude, preventing steep climbs that bleed speed to a stall.
    const thetaMargin = THREE.MathUtils.clamp(
      (CONFIG.maxClimbTheta - theta) / 0.08, 0, 1);

    // Input rate targets
    const pitchTarget = input.pitch * CONFIG.pitchAuthority * pitchMargin * thetaMargin * speedFactor * sensitivity;
    const rollTarget = -input.roll * CONFIG.rollAuthority * speedFactor * sensitivity; // right roll = negative z rate
    const yawTarget = input.yaw * CONFIG.yawAuthority * speedFactor * sensitivity;

    this.angularVel.x += (pitchTarget - this.angularVel.x) * smooth;
    this.angularVel.z += (rollTarget - this.angularVel.z) * smooth;
    this.angularVel.y += (yawTarget - this.angularVel.y) * smooth;

    // Pitch input induces slight roll (coordinated turn coupling) — only in
    // flight, only above stall speed, only when the player is also banking,
    // and scaled by pitch margin so a straight pull-back stays wings-level.
    // Sign follows bank direction (rollTarget = -input.roll * rollAuthority),
    // so pulling back reinforces the current bank instead of fighting it.
    // Stall speed emerges from lift capability at the current air density:
    // V_stall = sqrt(2*m*g / (rho*S*CL_max)). The roll-coupling gate tracks it
    // so control effectiveness stays consistent with the aerodynamic model.
    const CL_max = CONFIG.clSlope * CONFIG.alphaStall;
    const stallSpeed = Math.sqrt(2 * CONFIG.mass * CONFIG.gravity / (rho * CONFIG.wingArea * CL_max));
    if (airborne && speed > stallSpeed && input.roll !== 0) {
      this.angularVel.z -= Math.sign(input.roll) * input.pitch * CONFIG.pitchAuthority * pitchMargin * CONFIG.rollCouple * speedFactor * dt;
    }

    // Nose alignment torque: rotates nose toward the velocity vector.
    // This gives pitch stability and makes banked turns coordinated.
    const alignAxis = new THREE.Vector3().crossVectors(f, vDir);
    alignAxis.applyQuaternion(_q1.copy(this.quat).invert());
    // Weathering torque scales with squared airspeed (control-effectiveness proxy),
    // capped so it stays bounded at high speed.
    const qFactor = Math.min(speed * speed / 900, 1.5);
    this.angularVel.x += alignAxis.x * CONFIG.alignK * qFactor * dt;
    this.angularVel.y += alignAxis.y * CONFIG.alignK * qFactor * dt;
    this.angularVel.z += alignAxis.z * CONFIG.alignK * qFactor * dt * 0.3;

    // Stall buffet: oscillating pitch + nose-down tendency
    if (this.stalled) {
      this.angularVel.x += Math.sin(this.time * 18) * CONFIG.stallBuffet * dt;
      this.angularVel.x -= 1.4 * dt;
    }

    // Clamp rates
    this.angularVel.clampScalar(-CONFIG.maxAngularRate, CONFIG.maxAngularRate);

    // Integrate orientation (local-space angular velocity)
    const dq = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this.angularVel.x * dt, this.angularVel.y * dt, this.angularVel.z * dt)
    );
    this.quat.multiply(dq);

    // --- Ground contact ---
    const groundY = this.heightFn(this.pos.x, this.pos.z) + CONFIG.gearHeight;
    const wasGrounded = this.grounded;
    const climbing = this.vel.y > 0;

    if (this.pos.y <= groundY && !climbing) {
      // Sitting on or sinking onto the ground
      this.grounded = true;
      if (!wasGrounded) {
        // Touchdown event
        const vs = this.vel.y;
        if (vs < CONFIG.crashVsThreshold) {
          this.crashed = true;
          this.events.push({ type: "crash", text: "You crashed! Press R to reset." });
          return;
        }
        this.events.push({
          type: "land",
          text: `Touchdown — vertical speed ${Math.abs(vs).toFixed(1)} m/s`,
        });
      }

      this.pos.y = groundY;
      if (this.vel.y < 0) this.vel.y = 0;

      // Clamp pitch attitude on the ground (no tail dragging, no over-rotation)
      const thetaG = this.pitchAttitudeRad();
      if (thetaG < 0) {
        this.quat.multiply(_q1.copy(new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(1, 0, 0), -thetaG)));
        this.angularVel.x = Math.max(this.angularVel.x, 0);
      } else if (thetaG > CONFIG.groundPitchMax) {
        this.quat.multiply(_q1.copy(new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(1, 0, 0), CONFIG.groundPitchMax - thetaG)));
        this.angularVel.x = Math.min(this.angularVel.x, 0);
      }

      // Nose-wheel steering (yaw input steers on ground)
      const steerTarget = input.yaw * CONFIG.steerRate * Math.min(speed / 6, 1);
      this.angularVel.y += (steerTarget - this.angularVel.y) * smooth;
      this.angularVel.z *= 0.2; // no roll on ground
      this.angularVel.x *= 0.5; // wheels damp pitch motion

      // Friction and brakes reduce speed along the current travel direction.
      const decel = (input.brake ? CONFIG.brakeDecel : CONFIG.rollFriction) * dt;
      const currentSpeed = this.vel.length();
      if (currentSpeed > 0.001) {
        const dir = this.vel.clone().divideScalar(currentSpeed);
        const newSpeed = Math.max(0, currentSpeed - decel);
        this.vel.copy(dir).multiplyScalar(newSpeed);
      }
    } else {
      // Airborne: above ground, or climbing
      if (wasGrounded) {
        this.events.push({ type: "takeoff", text: "You are airborne!" });
      }
      this.grounded = false;
    }
  }

  // Engine-derived thrust from shaft power (not RPM). Propeller efficiency eta
  // converts shaft power to thrust: T = eta * P_shaft / V at airspeed V. A smooth
  // static transition uses effective velocity sqrt(V^2 + STATIC_THRUST_V^2), so
  // thrust saturates toward the static cap as speed -> 0 with no division by zero.
  // Zero thrust when the engine is not running or shaft power is zero (idle).
  _engineThrust() {
    if (!this.engine.isRunning()) return 0;
    const P = this.engine.shaftPowerWatts();
    if (P <= 0) return 0;
    const eta = CONFIG.propEfficiency;
    const speed = this.airspeed();
    const vEff = Math.sqrt(speed * speed + STATIC_THRUST_V * STATIC_THRUST_V);
    return eta * P / vEff;
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}

const _worldUp = new THREE.Vector3(0, 1, 0);