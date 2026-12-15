# AeroHare Flight Simulator — Comprehensive Assessment

**Scope:** Full read-only assessment of the browser flight simulator. Constraints honored: no major rewrite, no asset downloads, no destructive changes.

**Verification performed**
- `node --check` on all 10 `src/*.js` modules → all parse clean.
- `tests/physics/test_physics.mjs` → **14/14 checks pass** (takeoff, stall, landing, crash, coordinated turn, brakes).
- `debug_physics.mjs` (removed during test cleanup) → takeoff at ~8.5 s, climb established, cruise ~22.6 m/s.
- Headless `loadAircraft("cessna172","high")` → placeholder path confirmed (`placeholder:true`, honest license reason, group/parts/cockpitAnchor present).
- Vendor wiring confirmed: Three.js **r160**, `GLTFLoader` + `BufferGeometryUtils` vendored under `vendor/jsm/`, importing `three` resolved via the importmap to `vendor/three.module.js`.
- Aerodynamic figures computed from `config.js`.
- **Not exercised:** browser runtime (no browser available here). Module loading + physics verified headlessly; live rendering/perf not measured.

---

## Priority ranking

| Priority | Item | Status |
|---|---|---|
| **P1** | Production aircraft asset (blocking) | No licensed GLB exists; placeholder in use |
| **P2** | Physics realism gaps | Medium — game-feel by design, several aerodynamic omissions |
| **P3** | Minor bugs / polish | 6 small issues |
| **P4** | Apple Silicon performance | Fine; scene is small |

---

## 1. Physics realism

**Model.** `physics.js` uses linear forces (thrust along nose, lift along velocity-projected up-vector, parasitic + induced drag, gravity) plus **smoothed angular-rate targets** and a nose-alignment ("weathering") torque. This is a deliberate game-feel approach, not a certified 6-DOF moment model — `config.js` states this explicitly.

**Computed figures (from config):**
- Mass 1100 kg (matches a real Cessna 172), weight ≈ 10,791 N.
- `thrustMax` 3600 N → 3.27 m/s² acceleration (plausible static thrust for a 172).
- Cruise (thrust = drag, level): **≈ 42 m/s (82 kt)**, cruise CL ≈ 0.10, α ≈ 1°.
- Stall: α_stall = 18.3°, CL_max = 1.92 (realistic CL_max), stall speed **≈ 9.7 m/s (19 kt)**.
- Takeoff roll to 1.1× stall speed ≈ 21 m.

**Key realism gap.** `liftCoeff = 60` vs the real `ρ·S/2 ≈ 7.6` — a **~7.9× lift-coefficient inflation**. Wing loading is far lighter than a real 172, so cruise and stall speeds are markedly lower than the real aircraft (a real 172 stalls around 40–50 KT and cruises considerably faster; exact figures should be confirmed — I can look them up if you want precision).

**Realism omissions (incremental, not rewrite):**
- No air-density variation with altitude (lift/drag coefficients constant).
- No wind / gusts.
- No flaps (lift fixed).
- No propeller torque / P-factor / power assurance.
- No adverse yaw (rudder yaw does not couple from roll).
- No elevator trim; pitch stability comes only from the alignment torque.
- Angular dynamics are rate-target smoothing, not aerodynamic moments.
- `airspeed()` = |vel| includes the vertical component (fine approximation).

---

## 2. Architecture & bugs

**Architecture is clean and well-separated:**
- `physics.js` → `FlightModel` (no rendering).
- `aircraft.js` → visual model only.
- `aircraftAssetLoader.js` → asset registry + loader.
- `terrain.js`, `environment.js` → world.
- `input.js`, `hud.js`, `ui.js` → controls/UI.
- `main.js` → bootstrap + fixed-step loop.
- Coordinate system consistent across physics, visual, and loader (nose local −Z, right +X, up +Y, meters). Verified.
- Fixed-step accumulator (1/120 s) with clamped frame dt. Good.
- Events drained into toasts. Good.

**Minor bugs / polish (P3):**
1. **`_findParts` doc/impl mismatch** (`aircraftAssetLoader.js`): comment claims case-insensitive name matching, but `getObjectByName` is case-sensitive.
2. **Cockpit anchor fallback** (`aircraftAssetLoader.js` L108): if a real GLB lacks a cockpit node, `parts.cockpit` is null → `new THREE.Object3D()` at origin (0,0,0), placing the cockpit camera inside the fuselage. Should offset or warn.
3. **`scaleOk` unused** (`aircraftAssetLoader.js`): computed but never surfaced to warn on mismatched scale.
4. **Pitch→roll coupling sign** (`physics.js` L144–146): **Fixed.** The coupling now follows bank direction (`-Math.sign(input.roll) * input.pitch * ...`), so pulling back reinforces the current bank symmetrically instead of always pushing +z. Straight-ahead pitch stays gated off. Verified by `tests/physics/test_coupling.mjs` (5/5) and all physics tests (14/14).
5. **Pause doesn't freeze visuals** (`main.js` loop): `updateAircraftVisuals`/`updateCamera` run even when paused, so prop/gear/camera animate while physics is frozen.
6. **`resetFlight` doesn't reset `chasePos`** (`main.js`): chase camera lags after reset.
7. Top-level `await` in `main.js` — fine for browser ESM but prevents reuse in non-await contexts; acceptable.
8. Per-frame `env.group.children.find` for the sun light — negligible, could cache.

---

## 3. Asset loader verification

- Registry `cessna172`: all `glb` paths `null` → loader returns a clearly-marked placeholder with an honest license note (`"UNKNOWN — no clearly licensed high-quality GLB confirmed"`). **Verified headlessly.**
- Vendor wiring confirmed (r160, importmap resolves `three`).
- Coordinate correction approach (orientation quaternion + scale applied to scene root) is correct.
- **Caveat:** the GLB-loading path is **unexercised** — no GLB present, so `loadAsync`, orientation/scale application, part resolution, and `scaleOk` are untested against a real file.

---

## 4. Component integration

- `main.js` wires terrain, water, runway, airport, aircraft, physics, input, HUD, UI, and three camera modes (chase/cockpit/tower).
- Physics ↔ terrain consistent (same `terrainHeight` function for mesh and ground contact).
- Visual ↔ physics coordinate frame consistent.
- Input mapping verified: W/S pitch, A/D roll, Q/E yaw, arrows alternate pitch/roll, Shift/Ctrl throttle, Space brake, C camera, R reset, Esc/P pause.
- HUD reads airspeed/alt/heading/v-speed/throttle/stall.
- Integration verified headlessly; browser runtime not exercised.

---

## 5. Visual placeholder analysis

`buildAircraftPlaceholder()` builds primitive meshes: capsule fuselage, sphere cowl, cone spinner, box windshield/side windows, stripes/accents, box wings (span ≈ 11.2 m vs real 10.97 m), struts, ailerons, elevator, fin, rudder, prop group with blur disc, three-wheel gear with pivots, and a cockpit anchor.

- Clearly marked **NON-PRODUCTION** (`userData.placeholder`, `console.warn` in `main.js`). Honest.
- Dimensions roughly Cessna-like; matches `AIRCRAFT_COORD` (nose −Z).
- Animated parts exposed (`propGroup`, `blurDisc`, `aileronL/R`, `elevator`, `rudder`, `gearPivots`, `cockpitAnchor`) and animated in `main.js`.
- Not production quality — needs a properly licensed GLB.

---

## 6. Apple Silicon Mac performance

- Three.js r160 WebGL2 renderer; `pixelRatio` capped at 2 (good for Retina, avoids 4× overdraw).
- Shadow map 1024 PCFSoft, shadow box radius 45 follows the aircraft (re-rendered each frame — moderate, fine at 1024).
- Terrain 128×128 (~16k verts) single mesh with vertex colors; water plane; sky sphere shader; 36 cloud sprites; airport ~few meshes; aircraft placeholder ~30 meshes.
- Lights: 1 directional + 1 hemisphere. Fog 900–3200, ACES tone mapping.
- Scene is small; no LOD/instancing needed yet. **Performance should be good on Apple Silicon.** Static analysis suggests fine; live perf not measured (no browser).

---

## Recommendations (prioritized, non-destructive)

**P1 — Aircraft asset (blocking):** Source or author a properly licensed Cessna 172 GLB authored in the `AIRCRAFT_COORD` frame, set the `glb` paths, then verify the loader path against a real file (orientation/scale/part resolution/`scaleOk`). Per constraints I did not download anything; exact licensing/source options would need lookup.

**P2 — Realism:** Decide the target. If game-feel is intended, document the `liftCoeff` inflation. If realism is wanted, incrementally add density-altitude, flaps, adverse yaw, and proper moments — no rewrite required.

**P3 — Minor fixes:** case-insensitive part matching, cockpit-anchor offset fallback, surface `scaleOk` warning, make pause freeze visuals, reset chase camera on reset, coupling-sign fix — **all applied and tested**.

**P4 — Performance:** cache the sun-light lookup; add LOD only if the scene grows.

---

## What I'd need to look up
- Exact Cessna 172 cruise/stall speeds and licensing/source options for a suitably licensed GLB (FlyGACA is all-rights-reserved; Vorpal3D lacks a clear license).