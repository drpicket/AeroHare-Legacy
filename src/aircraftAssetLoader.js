import * as THREE from "three";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { HINGE_SPECS, attachHingePivot } from "./controlSurfaces.js";

// ---------------------------------------------------------------------------
// Aircraft coordinate system (shared by the visual model and FlightModel).
//
//   Forward (nose)  : local -Z   — matches FlightModel.forward() = (0,0,-1)
//   Right wing      : local +X
//   Up              : local +Y
//   Units           : meters (real-world scale)
//   Origin          : fuselage center / center of gravity
//
// Every aircraft GLB must be authored or corrected to this frame. The loader
// applies an orientation quaternion + scale so mismatched source models are
// aligned without touching physics.
// ---------------------------------------------------------------------------
export const AIRCRAFT_COORD = {
  forward: new THREE.Vector3(0, 0, -1),
  right: new THREE.Vector3(1, 0, 0),
  up: new THREE.Vector3(0, 1, 0),
  units: "meters",
  origin: "fuselage_center",
};

// ---------------------------------------------------------------------------
// Seated pilot-eye offset relative to seat-mount rails. Documented
// anthropometric approximation (not derived from model geometry):
//   0.73 m above the seat rails (floor-level seated eye height)
//   0.27 m forward toward the instrument panel
export const SEAT_EYE_HEIGHT_ABOVE_RAILS = 0.73;
export const SEAT_EYE_FORWARD_OFFSET = 0.27;

// Pure helper: derive the cockpit camera anchor (pilot eye position) from seat-
// mount centers expressed in the oriented root frame. Returns a fresh
// Object3D with identity rotation so main.js can orient it with the aircraft
// quaternion; the camera looks along local -Z toward the instrument panel.
// Returns null when no seats are supplied.
export function cockpitAnchorFromSeatCenters(seatCenters) {
  if (!seatCenters || seatCenters.length === 0) return null;
  // Front seat row: seats closest to the nose (smallest world z). Rear seats
  // are excluded by a 0.5 m depth gate.
  const frontZ = Math.min(...seatCenters.map((c) => c.z));
  const frontRow = seatCenters.filter((c) => c.z - frontZ < 0.5);
  // Left seat: smallest world x (right wing is +X per AIRCRAFT_COORD).
  const leftSeat = frontRow.reduce((a, b) => (b.x < a.x ? b : a));
  const anchor = new THREE.Object3D();
  anchor.name = "cockpit_anchor";
  anchor.position.set(
    leftSeat.x,
    leftSeat.y + SEAT_EYE_HEIGHT_ABOVE_RAILS,
    leftSeat.z - SEAT_EYE_FORWARD_OFFSET
  );
  return anchor;
}

// ---------------------------------------------------------------------------
// Registry of aircraft assets. Each entry describes one aircraft model.
//
// GLB paths point to externally sourced, properly licensed models. When no
// production asset exists, `glb` paths are null and the loader returns a
// clearly-marked placeholder result (NOT a production model).
//
// `parts` maps logical roles to candidate node names found in the GLB scene
// graph. Names are matched case-insensitively against node names.
// ---------------------------------------------------------------------------
export const AIRCRAFT_MODELS = {
  cessna172: {
    id: "cessna172",
    name: "Cessna 172 Skyhawk",
    // Licensing status — derived from the FlightGear c172 model repository.
    // GPL-2.0; attribution to FlightGear contributors is required on redistribution.
    license: "GPL-2.0 — FlightGear c172 model (2024.2.0 branch), attribution required",
    // Real published dimensions for validation (meters).
    dimensions: { span: 10.97, length: 8.28, height: 2.75 },
    // Production asset: official FlightGear c172 GLTF (single LOD variant).
    glb: { high: "assets/c172/c172-common.gltf", medium: null, low: null },
    // Orientation correction.
    // The loaded GLTF scene is authored as length=X, span=Y, height=Z with the
    // nose at -X (propeller/spinner/nose gear all at negative X). To align to
    // AIRCRAFT_COORD (nose=-Z, right wing=+X, up=+Y) we apply the cyclic axis
    // permutation e_x->e_z, e_y->e_x, e_z->e_y (a 120-degree rotation about
    // the (1,1,1) axis). Verified against the resulting bounding box below.
    orientation: new THREE.Quaternion(-0.5, -0.5, -0.5, 0.5),
    // Source geometry is already in metres, so no rescaling is needed.
    scale: 1.0,
    // Animated part roles matched by node name (case-insensitive).
    // Control surfaces are resolved individually so both elevators can be
    // animated and flaps can be wired; hinge pivots are attached after
    // resolution (see src/controlSurfaces.js).
    parts: {
      propeller: ["prop", "propeller", "spinner"],
      aileronL: ["leftaileron", "aileron_l", "aileron_left"],
      aileronR: ["rightaileron", "aileron_r", "aileron_right"],
      elevatorLeft: ["elevatorleft", "elevator_l", "elevator_left"],
      elevatorRight: ["elevatorright", "elevator_r", "elevator_right"],
      elevatorTrim: ["elevatortrim", "elevator_trim"],
      // 'rudder' is a geometry-less scene-root node; the actual rudder mesh is 'rudder_1'.
      rudder: ["rudder_1", "rudder"],
      flaps: ["flaps", "flap", "flaps_1"],
      gearL: ["LeftWheel", "gear_left", "gear_l"],
      gearR: ["RightWheel", "gear_right", "gear_r"],
      gearNose: ["NoseWheel", "gear_nose", "gear_n"],
      cockpit: ["cockpit", "cockpit_anchor"],
    },
  },
};

// ---------------------------------------------------------------------------
// AircraftAssetLoader: loads GLB/GLTF aircraft models, applies scale/orientation,
// resolves animated parts, cockpit/exterior camera anchors, animation clips,
// and LOD variants. Keeps the visual model independent of flight physics.
// ---------------------------------------------------------------------------
export class AircraftAssetLoader {
  constructor() {
    this.loader = new GLTFLoader();
    this.cache = new Map();
  }

  // Load an aircraft model. Returns { ok, scene, parts, cockpitAnchor, animations }
  // or { ok:false, reason, placeholder:true } when no production asset exists.
  async load(modelId, quality = "high") {
    const model = AIRCRAFT_MODELS[modelId];
    if (!model) throw new Error(`Unknown aircraft model: ${modelId}`);

    const path = model.glb[quality];
    if (!path) {
      return {
        ok: false,
        placeholder: true,
        reason: `No production GLB for '${modelId}' at quality '${quality}'. ` +
                `License status: ${model.license}. A proper asset must be sourced ` +
                `or modeled before this aircraft is production-quality.`,
        model,
      };
    }

    const cacheKey = `${modelId}:${quality}`;
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey);

    const gltf = await this.loader.loadAsync(path);
    const scene = gltf.scene;

    // Hide black cockpit occlusion meshes from the source model (see
    // _hideOcclusionMeshes). The windshield glass is opaque, so hiding these
    // does not change exterior views; it restores the lit cockpit interior.
    this._hideOcclusionMeshes(scene);

    // Orientation correction + scale live on the INNER scene node. The outer
    // root group is what main.js drives with the physics transform
    // (position/quaternion), so copying model.quat onto the root never clobbers
    // the orientation correction. This keeps the visual model aligned to
    // AIRCRAFT_COORD regardless of the aircraft's attitude.
    scene.quaternion.copy(model.orientation);
    scene.scale.setScalar(model.scale);

    // Resolve animated parts by name convention (inside the oriented scene).
    const parts = this._findParts(scene, model.parts);

    // Wrap control-surface meshes in hinge pivots so animation deflects each
    // surface about its hinge line instead of translating the mesh origin.
    // Roles without geometry (missing nodes) are left as-is (null).
    for (const role of Object.keys(HINGE_SPECS)) {
      const node = parts[role];
      if (node && node.isObject3D && node.geometry) {
        parts[role] = attachHingePivot(node, role);
      }
    }

    // Cockpit camera anchor: geometry-derived pilot eye position from SeatMounts
    // (see _cockpitAnchor). Always a fresh anchor in the ROOT (target-frame)
    // local space; main.js orients it with the aircraft quaternion, so the view
    // looks forward toward the instrument panel and windshield.
    const cockpitAnchor = this._cockpitAnchor(model, scene);

    // Animation clips for rigged models (propeller spin, gear retract, etc.).
    const animations = gltf.animations || [];

    // Validate real-world scale against published dimensions and warn on mismatch.
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const scaleOk = this._validateScale(size, model);
    if (!scaleOk) {
      console.warn(
        `[AeroHare] Aircraft '${model.id}' scale mismatch: computed span ${size.x.toFixed(2)} m, ` +
        `length ${size.z.toFixed(2)} m vs published ${model.dimensions.span} m / ${model.dimensions.length} m.`
      );
    }

    // Root group carries the physics transform; inner scene keeps orientation.
    const root = new THREE.Group();
    root.name = "aircraft_root";
    root.add(scene);

    const result = {
      ok: true,
      scene,
      root,
      parts,
      cockpitAnchor,
      animations,
      model,
      size,
      scaleOk,
    };
    this.cache.set(cacheKey, result);
    return result;
  }

  // Resolve animated parts by node name, case-insensitively. getObjectByName
  // is case-sensitive, so we build a lowercase name -> node map instead.
  _findParts(scene, partNames) {
    const byName = new Map();
    scene.traverse((node) => {
      const key = node.name.toLowerCase();
      if (!byName.has(key)) byName.set(key, node);
    });

    const found = {};
    for (const [role, names] of Object.entries(partNames)) {
      let node = null;
      for (const n of names) {
        node = byName.get(n.toLowerCase());
        if (node) break;
      }
      found[role] = node;
    }
    return found;
  }

  // Hide black cockpit occlusion meshes from the source model.
  //
  // The FlightGear-derived c172 model contains pure-black meshes (material
  // "blockers_mat", baseColor 0,0,0) named "panel_blocker" and
  // "sun_and_view_blocker". They sit between the cockpit camera and the
  // instrument panel / interior geometry, rendering the cockpit view pitch
  // black. They are view-blocking meshes from the source model, not actual
  // cockpit geometry (the real panel faces are Panel_0/Panel_1 and panel_up).
  // Since the windshield glass is opaque, hiding them does not expose the
  // interior from exterior views.
  _hideOcclusionMeshes(scene) {
    let hidden = 0;
    scene.traverse((node) => {
      if (!node.isMesh) return;
      const mat = node.material;
      const byMaterial = mat && mat.name === "blockers_mat";
      const byName = /panel_blocker|sun_and_view_blocker/i.test(node.name);
      if (byMaterial || byName) {
        node.visible = false;
        hidden++;
      }
    });
    if (hidden > 0) {
      console.log(`[AeroHare] Hid ${hidden} cockpit occlusion mesh(es) (black blockers_mat)`);
    }
  }

  // Cockpit camera anchor derived from SeatMounts geometry: pilot eye position
  // above the left-seat mount rails, offset forward toward the instrument panel.
  // Falls back to the published-dimensions heuristic when no seat nodes exist.
  _cockpitAnchor(model, scene) {
    scene.updateMatrixWorld(true);
    const seatCenters = [];
    scene.traverse((node) => {
      if (!node.geometry || !/seatmounts/i.test(node.name)) return;
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      const center = new THREE.Vector3();
      node.geometry.boundingBox.getCenter(center);
      center.applyMatrix4(node.matrixWorld);
      seatCenters.push(center);
    });
    const anchor = cockpitAnchorFromSeatCenters(seatCenters);
    if (!anchor) {
      console.warn(
        `[AeroHare] Aircraft '${model.id}': no SeatMounts nodes found; ` +
        "using default cockpit anchor heuristic.");
      return this._defaultCockpitAnchor(model);
    }
    return anchor;
  }

  // Default cockpit anchor when the GLB has no cockpit node: slightly above and
  // forward of the fuselage center, toward the nose (-Z), derived from published length.
  _defaultCockpitAnchor(model) {
    const anchor = new THREE.Object3D();
    const length = model.dimensions?.length ?? 8.0;
    anchor.position.set(0, 0.55, -length * 0.2);
    return anchor;
  }

  // Validate real-world scale against published dimensions.
  _validateScale(size, model) {
    const dims = model.dimensions;
    return Math.abs(size.x - dims.span) < 0.5 && Math.abs(size.z - dims.length) < 0.5;
  }

  // Load all LOD variants for a model (high/medium/low).
  async loadAll(modelId) {
    const out = {};
    for (const quality of ["high", "medium", "low"]) {
      out[quality] = await this.load(modelId, quality);
    }
    return out;
  }
}