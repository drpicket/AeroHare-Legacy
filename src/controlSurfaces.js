import * as THREE from "three";

// ---------------------------------------------------------------------------
// Control surface hinge pivots.
//
// The Cessna 172 GLB exposes ailerons, elevators, rudder and flaps as separate
// meshes whose node origins are NOT on the hinge lines. Rotating such a mesh
// about its own origin translates the surface instead of deflecting it. This
// module computes the hinge line for each surface role from its bounding box
// (in the mesh's parent frame) and wraps the mesh in a pivot Object3D placed
// exactly on the hinge. At zero pivot rotation the mesh's world transform is
// preserved, so nothing moves until the pivot is animated.
//
// Rotation axes are expressed in the SOURCE frame of the loaded scene
// (length along X with nose at -X, span along Y, height along Z), because
// pivots are children of nodes inside the oriented scene:
//   ailerons / elevators / flaps hinge along the span  -> rotate about Y
//   rudder hinges along the vertical axis              -> rotate about Z
//
// Visual-only: no aerodynamic constants are touched here. Physics coupling of
// flap deployment is a later-phase concern (see ProjectDecisions).
// ---------------------------------------------------------------------------

export const HINGE_SPECS = {
  aileronL:     { axis: "y", edge: "inboard" },
  aileronR:     { axis: "y", edge: "inboard" },
  elevatorLeft: { axis: "y", edge: "leading" },
  elevatorRight: { axis: "y", edge: "leading" },
  elevatorTrim: { axis: "y", edge: "leading" },
  rudder:       { axis: "z", edge: "leading" },
  flaps:        { axis: "y", edge: "leading" },
};

// Compute the hinge axis and a point on the hinge line for a mesh, in the
// mesh's parent frame. The bounding box is derived from the geometry and the
// mesh's local matrix (node translation/rotation/scale).
export function computeHinge(mesh, role) {
  const spec = HINGE_SPECS[role];
  if (!spec) throw new Error(`Unknown hinge role: ${role}`);
  if (!mesh.geometry) throw new Error(`Hinge role '${role}' has no geometry`);

  mesh.updateMatrix();
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const b = mesh.geometry.boundingBox;

  // Map geometry-space bbox extremes into the parent frame. Node transforms in
  // this asset are axis-aligned, so min/max corners map to an axis-aligned box.
  const min = new THREE.Vector3(b.min.x, b.min.y, b.min.z).applyMatrix4(mesh.matrix);
  const max = new THREE.Vector3(b.max.x, b.max.y, b.max.z).applyMatrix4(mesh.matrix);
  const center = min.clone().add(max).multiplyScalar(0.5);

  if (spec.edge === "leading") {
    // Hinge at the fore (nose-side) edge; nose is -X in the source frame.
    return { axis: spec.axis, point: new THREE.Vector3(min.x, center.y, center.z) };
  }
  if (spec.edge === "inboard") {
    // Ailerons hinge at the edge closest to the fuselage (span axis Y):
    // right aileron (center.y > 0) hinges at min.y, left at max.y.
    const hingeY = center.y > 0 ? min.y : max.y;
    return { axis: spec.axis, point: new THREE.Vector3(center.x, hingeY, center.z) };
  }
  throw new Error(`Unknown hinge edge: ${spec.edge}`);
}

// Wrap a control-surface mesh in a hinge pivot. Returns the pivot Object3D;
// the mesh is reparented into it with its local position shifted by -point so
// the world transform is unchanged at zero pivot rotation. Animating
// pivot.rotation[axis] then deflects the surface about its hinge line.
export function attachHingePivot(mesh, role) {
  const { axis, point } = computeHinge(mesh, role);
  const parent = mesh.parent;
  if (!parent) throw new Error(`Mesh '${mesh.name}' has no parent; cannot attach hinge pivot`);

  const pivot = new THREE.Object3D();
  pivot.name = `${mesh.name}_hinge`;
  pivot.userData.isHingePivot = true;
  pivot.userData.role = role;
  pivot.userData.hingeAxis = axis;
  pivot.position.copy(point);

  parent.add(pivot);
  pivot.add(mesh);
  // matrix = T(pos)·R·S, so shifting the local position by -point preserves
  // the world transform when the pivot has zero rotation.
  mesh.position.sub(point);

  return pivot;
}