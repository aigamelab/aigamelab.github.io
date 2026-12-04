import * as THREE from 'three';
import { Planet, PLANET_R } from '../planet/terrain';

/**
 * 地面贴花：把平面图形（圆盘、圆环、长条）逐顶点按地形高度「铺」到起伏的球面上，
 * 这样不会被地形顶进去，也不会悬空。
 *
 * 局部坐标系与角色/图腾一致：y 轴 = 星球法线，x = right，z = -face（背向前方）。
 */
export class Drape {
  readonly right = new THREE.Vector3();
  readonly back = new THREE.Vector3();
  private origin = new THREE.Vector3();
  private p = new THREE.Vector3();

  /**
   * @param dir   贴花中心的星球法线方向
   * @param face  局部前方（切平面单位向量，-z 方向）
   * @param originH 物体原点相对海平面的高度（即 group.position 的半径 - R）
   * @param unit  局部单位缩放：父级有缩放时传入，使几何落回世界尺寸
   */
  constructor(private planet: Planet, private dir: THREE.Vector3, face: THREE.Vector3, private originH: number, private unit = 1) {
    this.right.crossVectors(face, dir).normalize();
    this.back.copy(face).negate();
    this.origin.copy(dir).multiplyScalar(PLANET_R + originH);
  }

  /** 局部平面偏移 (x, z) → 贴地后的局部坐标 */
  at(x: number, z: number, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    const u = this.unit;
    this.p.copy(this.dir).multiplyScalar(PLANET_R + this.originH).addScaledVector(this.right, x * u).addScaledVector(this.back, z * u).normalize();
    const h = this.planet.heightAt(this.p);
    this.p.multiplyScalar(PLANET_R + Math.max(h, -0.1) + lift).sub(this.origin);
    return out.set(this.p.dot(this.right) / u, this.p.dot(this.dir) / u, this.p.dot(this.back) / u);
  }

  /** 贴地圆环（rIn=0 即实心圆盘）。径向分多段，让坡度变化也能贴住 */
  ring(rIn: number, rOut: number, lift: number, seg = 48, radial = 5): THREE.BufferGeometry {
    const cols = rIn <= 0 ? radial + 1 : radial + 1;
    const pos: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    for (let j = 0; j < cols; j++) {
      const r = rIn + ((rOut - rIn) * j) / (cols - 1);
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        this.at(Math.cos(a) * r, Math.sin(a) * r, lift, v);
        pos.push(v.x, v.y, v.z);
      }
    }
    for (let j = 0; j < cols - 1; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * seg + i, b = j * seg + ((i + 1) % seg);
        const c = (j + 1) * seg + i, d = (j + 1) * seg + ((i + 1) % seg);
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }

  disc(r: number, lift: number, seg = 40, radial = 6): THREE.BufferGeometry {
    return this.ring(r / (radial * 2), r, lift, seg, radial);
  }

  /** 沿前方（-z）铺一条长带：z0..z1 为前方距离，w 为宽度 */
  strip(z0: number, z1: number, w: number, lift: number, steps = 26): THREE.BufferGeometry {
    const pos: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      const z = -(z0 + ((z1 - z0) * i) / steps);
      for (const sx of [-1, 0, 1]) {
        this.at((sx * w) / 2, z, lift, v);
        pos.push(v.x, v.y, v.z);
      }
    }
    for (let i = 0; i < steps; i++) {
      const a = i * 3;
      for (let k = 0; k < 2; k++) {
        const p0 = a + k, p1 = a + k + 1, p2 = a + k + 3, p3 = a + k + 4;
        idx.push(p0, p2, p1, p1, p2, p3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }
}
