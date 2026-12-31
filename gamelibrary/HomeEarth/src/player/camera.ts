import * as THREE from 'three';
import { Planet, PLANET_R } from '../planet/terrain';
import { Player } from './player';
import { smoothstep } from '../noise';

const NEAR_UP = 15.5;
const NEAR_BACK = 14.5;
const FAR_FOV = 38;

const _near = new THREE.Vector3();
const _far = new THREE.Vector3();
const _look = new THREE.Vector3();
const _up = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class FollowCamera {
  /** 0 = 贴地近景, 1 = 太空全景（连续值，滚轮可调） */
  zoom = 0;
  zoomTarget = 0;
  /** 屏幕震动强度 0..1，由 Game 写入 */
  shake = 0;
  /** 镜头冲击（FOV 瞬间收缩） */
  kick = 0;
  /**
   * 大招镜头「天降重锤」：0..1，由 Game.ultPunch 写入，叠进 zoomOut。
   * 不碰 zoom/zoomTarget 本身——大招结束后镜头精确弹回玩家手动缩放的那一档；
   * 背景色/雾效/天空/水波纹都读 zoomOut，这一下会连带自动切到远景状态，
   * 把拉远才看得到的深空视角当成开大的奖励亮出来。
   */
  ultPunch = 0;
  private pos = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
  private upv = new THREE.Vector3(0, 1, 0);
  private inited = false;

  constructor(public camera: THREE.PerspectiveCamera, private planet: Planet) {}

  get zoomOut(): number {
    return Math.max(smoothstep(0, 1, this.zoom), this.ultPunch);
  }

  update(dt: number, player: Player) {
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-4.5 * dt));
    const ze = this.zoomOut;
    const p = player.dir;

    // 近景：玩家身后偏上；竖屏时视野窄，整体拉远抬高，才能看到来袭的敌人
    const aspect = this.camera.aspect;
    const m = aspect < 1 ? 1 + (1 - aspect) * 0.55 : 1;
    _near.copy(player.worldPos).addScaledVector(p, NEAR_UP * m).addScaledVector(player.heading, -NEAR_BACK * m);
    const len = _near.length();
    _dir.copy(_near).normalize();
    const minLen = PLANET_R + this.planet.heightAt(_dir) + 2.2;
    if (len < minLen) _near.multiplyScalar(minLen / len);

    // 远景：距离按画面比例算，保证整颗星球完整落在画面里（横竖屏都一样）
    const farHalf = (FAR_FOV * Math.PI) / 360;
    const halfMin = Math.min(farHalf, Math.atan(Math.tan(farHalf) * aspect));
    const farDist = (PLANET_R * 1.18) / Math.sin(halfMin);
    _far.copy(p).multiplyScalar(farDist).addScaledVector(player.heading, -PLANET_R * 0.3);

    const targetPos = _near.lerp(_far, ze);
    _look.copy(player.worldPos).addScaledVector(p, 1.5).addScaledVector(player.heading, 5).multiplyScalar(1 - ze);
    _up.copy(p).lerp(player.heading, ze).normalize();

    if (!this.inited) {
      this.pos.copy(targetPos);
      this.lookAt.copy(_look);
      this.upv.copy(_up);
      this.inited = true;
    } else {
      const k = 1 - Math.exp(-9 * dt);
      this.pos.lerp(targetPos, k);
      this.lookAt.lerp(_look, 1 - Math.exp(-12 * dt));
      this.upv.lerp(_up, 1 - Math.exp(-9 * dt)).normalize();
    }

    this.camera.position.copy(this.pos);
    if (this.shake > 0.001) {
      const a = this.shake * 1.7;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a;
      this.camera.position.z += (Math.random() - 0.5) * a;
    }
    this.camera.up.copy(this.upv);
    this.camera.lookAt(this.lookAt);

    const nearFov = aspect < 1 ? 58 : 50;
    const fov = nearFov + (FAR_FOV - nearFov) * ze - this.kick * 3.2 * (1 - ze);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
