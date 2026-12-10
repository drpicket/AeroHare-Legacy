import * as THREE from "three";

function lookAtQuatObj(pos, target) {
  const o = new THREE.Object3D();
  o.position.copy(pos);
  o.lookAt(target);
  return o.quaternion;
}

const pos = new THREE.Vector3(0, 7, 20);
const target = new THREE.Vector3(0, 0, -12);

const qObj = lookAtQuatObj(pos, target);
const fwdObj = new THREE.Vector3(0, 0, -1).applyQuaternion(qObj);
console.log("Object3D lookAt -> camera forward (-Z):", fwdObj.x.toFixed(3), fwdObj.y.toFixed(3), fwdObj.z.toFixed(3));

const cam = new THREE.Camera();
cam.position.copy(pos);
cam.lookAt(target);
const fwdCam = new THREE.Vector3(0, 0,-1).applyQuaternion(cam.quaternion);
console.log("Camera lookAt     -> camera forward (-Z):", fwdCam.x.toFixed(3), fwdCam.y.toFixed(3), fwdCam.z.toFixed(3));

const dir = target.clone().sub(pos).normalize();
console.log("Desired direction (pos->target):", dir.x.toFixed(3), dir.y.toFixed(3), dir.z.toFixed(3));
