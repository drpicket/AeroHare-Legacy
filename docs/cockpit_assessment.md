# Cessna 172P Cockpit — Assessment & Layout Proposal

Date: 2026-07-30 · Phase 2 deliverable (assessment only; no implementation yet)

## 1. Aircraft geometry assessment (measured from the GLTF)

Coordinate frame used by the cockpit camera and HUD is the aircraft **target frame**:
`forward = −Z`, `right wing = +X`, `up = +Y`, metres, origin at fuselage centre / CG.

Measured bounding boxes (converted into the target frame):

| Element | Node(s) | Target-frame bbox (m) | Notes |
|---|---|---|---|
| Fuselage | `fuselage` | x −1.77…4.96, y −2.35…2.35, z −0.87…0.52 | Full airframe |
| Cabin / canopy glass | `glas`, `leftwindow`, `rightwindow` | x −0.52…0.52, y −0.13…0.54, z −0.62…2.01 | Semi-transparent (`glass-alpha.png`, 1×1 mask, alpha factor 0.1) |
| Instrument panel (glareshield) | `Panel_0` | x −0.49…0.50, y 0.00…0.22, z −0.62…−0.33 | Dark untextured (`glareshield`, baseColor ≈ 0.012), 323 verts / 455 tris, has UVs |
| Secondary panel strip | `Panel_1` | x −0.60, y −0.50…0.50, z −0.02…0.16 | Gray untextured (`metals_plastic`) |
| Seat rails (front L/R, rear) | `SeatMounts.0/.1/.2` | front rails y −0.69…−0.52 at z ≈ 0.065; rear rails z ≈ 0.845 | Gray geometry, no cushions |
| Nose / prop region | scene bbox | z down to −2.14 | Windshield ahead of panel |

Derived cockpit facts:
- Cabin width ≈ **1.04 m**; floor ≈ **y −0.6 m**.
- Eye anchor (computed from seat centres via loader logic): **(−0.235, 0.125, −0.205)** — inside cabin, ~0.13 m aft of the panel rear edge, panel top ~0.1 m above eye level. Windshield ahead at z ≈ −0.62…−1.5; seats behind at z ≈ 0.065 (front) and 0.845 (rear).
- Existing cockpit shell is **untextured dark/gray geometry** plus glass canopy. `panel.png` (2048²) exists but is applied only to `gloveboxdoor`, not the instrument panel face. No yoke, throttle quadrant, seat cushions, switch panel, or gauge faces exist yet.
- Interior lighting evidence: `cockpit_stats.json` meanLum 40.9 vs bgMeanLum 62.5, cockpitTriangles 34428 — interior is lit and visible from the cockpit camera.

## 2. Cockpit layout proposal

Keep the exterior FlightGear model untouched. Build internals procedurally in Three.js, parented to the aircraft root (target frame), anchored to existing shell meshes:

- **Instrument panel face**: flat/curved plane above `Panel_0`, full cabin width, ~0.3 m tall, tilted ~15° toward pilot. Carries a 6-round cluster.
- **Six-round instrument cluster** (left→right): Airspeed (kt), Artificial Horizon / attitude (pitch+roll), Heading (deg), Altitude (m), Vertical Speed (m/s), Engine Power/RPM (throttle-derived, documented approximation).
- **Glareshield**: reuse `Panel_0`; optionally add a lit strip above it.
- **Throttle quadrant**: right of panel, prop lever + throttle, animated from `input.throttleDelta()` / `model.throttle`.
- **Control yoke**: column + wheel at eye anchor, animated from `input.pitch`/`input.roll` (elevators/ailerons already wired in Phase 1).
- **Seat cushions**: simple geometry on `SeatMounts.0/.1`.
- **Rudder pedals**: floor-level, animated from `input.yaw`.
- **Switch/circuit-breaker panel**: small strip below the cluster (visual detail only initially).

## 3. Recommended construction approach

**Hybrid procedural** (recommended) rather than a licensed cockpit GLB:

- Procedural Three.js geometry keeps physics-independent visuals, avoids licensing/scale-mismatch risk from external assets, and matches project rules (no unlicensed assets; preserve exterior model).
- Instruments via **dynamic CanvasTexture** gauge faces (one atlas or per-instrument canvas), updated only when values change (~10–20 Hz), allocation-free. This is the standard lightweight pattern for HUD-style gauges and avoids WebGL texture churn.
- Reuse existing materials where sensible (`scuffed-plastic-white-albedo.png` for panel bezel; `glass-alpha` already handled).

Why not a separate cockpit GLB: licensing uncertainty, scale/orientation mismatch with the existing model, harder to keep physics-independent, and heavier draw calls. Procedural is maintainable and testable via screenshots.

## 4. Required geometry / textures / instruments list

Geometry: panel face mesh, 6 instrument bezels + faces, throttle quadrant + prop lever, yoke (column+wheel), seat cushions, rudder pedals, switch strip.
Textures: dynamic CanvasTexture gauge atlas; static bezel texture (reuse existing PNG). No new external assets required.
Functional instruments wired to `FlightModel`: airspeed (`airspeed()`→kt via MS_TO_KT=1.94384), altitude (`pos.y`), heading (`headingDeg()`), attitude (pitch/roll from `quat` Euler YXZ), vertical speed (`verticalSpeed()`), engine power/RPM (throttle-derived approximation — **flagged**, needs POH verification). Fuel quantity requires a new fuel state + capacity confirmed from POH (**do not hard-code until verified**).

## 5. Prioritized implementation plan

1. Cockpit shell audit + eye-anchor verification via cockpit-mode screenshot (partially done; confirm placement visually).
2. **Instrument panel face + CanvasTexture gauge atlas wired to FlightModel** (IAS/ALT/HDT/ADI/VSI/power) — highest impact, delivers a usable cockpit immediately without touching physics or exterior model.
3. Yoke + throttle quadrant geometry animated from input/throttle state.
4. Seat cushions + rudder pedals + switch panel detail.
5. Fuel state model + fuel indicator (after POH capacity confirmed).
6. Lighting/material polish, occlusion checks, harness screenshots.

## 6. Highest-impact first task

Build the instrument panel face with functional CanvasTexture gauges wired to existing FlightModel state (airspeed, altitude, heading, attitude, vertical speed, throttle/power), verified via a cockpit-mode screenshot. This delivers a usable cockpit immediately and is fully testable without altering physics or the exterior model.