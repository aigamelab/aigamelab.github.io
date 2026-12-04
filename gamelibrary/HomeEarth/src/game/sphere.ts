import * as THREE from 'three';
import { PLANET_R } from '../planet/terrain';

const _a = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** from 点处指向 to 的切平面单位向量；两点重合时返回 false */
export function tangentToward(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3): boolean {
  out.copy(to).addScaledVector(from, -to.dot(from));
  if (out.lengthSq() < 1e-10) return false;
  out.normalize();
  return true;
}

/** 沿大圆把 dir 朝 tan 方向前进 angle 弧度，tan 同步旋转 */
export function rotateAlong(dir: THREE.Vector3, tan: THREE.Vector3, angle: number) {
  _a.crossVectors(dir, tan).normalize();
  _q.setFromAxisAngle(_a, angle);
  dir.applyQuaternion(_q).normalize();
  tan.applyQuaternion(_q);
}

/** 两个球面单位向量之间的近似世界距离 */
export function dist(a: THREE.Vector3, b: THREE.Vector3): number {
  return a.distanceTo(b) * PLANET_R;
}

/** 让物体站在 dir 处、正面（-z）朝 face */
export function orient(obj: THREE.Object3D, dir: THREE.Vector3, face: THREE.Vector3) {
  _r.crossVectors(face, dir).normalize();
  _m.makeBasis(_r, dir, _n.copy(face).negate());
  obj.quaternion.setFromRotationMatrix(_m);
}

export function randomTangent(dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
  out.addScaledVector(dir, -out.dot(dir));
  if (out.lengthSq() < 1e-6) out.set(1, 0, 0).addScaledVector(dir, -dir.x);
  return out.normalize();
}
