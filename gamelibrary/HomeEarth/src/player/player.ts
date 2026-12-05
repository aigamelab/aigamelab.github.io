import * as THREE from 'three';
import { Planet, PLANET_R } from '../planet/terrain';
import { blobShadow, toonGrad } from '../game/fx';

export interface MoveInput {
  x: number; // 右为正
  y: number; // 前为正
  jump: boolean;
  dash: boolean;
  sprint: boolean;
}

const WALK = 6.5;
const SPRINT = 1.6;
const DASH_SPEED = 38;
const DASH_TIME = 0.2;
export const DASH_COOLDOWN = 2.4;
const GRAVITY = 24;
const JUMP_V = 9.5;
const MIN_WALK_H = -0.8; // 低于这个高度（深水）不能走

const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _np = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _tmp = new THREE.Vector3();
const _tg = new THREE.Vector3();
const _cr = new THREE.Vector3();

export class Player {
  readonly group = new THREE.Group();
  /** 星球表面单位方向 */
  readonly dir = new THREE.Vector3(0, 1, 0);
  /** 相机朝向（切平面单位向量），移动输入相对于它 */
  readonly heading = new THREE.Vector3(0, 0, -1);
  /** 角色面朝方向（切平面单位向量） */
  readonly face = new THREE.Vector3(0, 0, -1);
  /** 绝对高度（相对海平面） */
  height = 0;
  vr = 0;
  grounded = true;
  speed = 0;
  speedMul = 1;
  dashCdMul = 1;
  /** 地形速度系数（涉水减速） */
  terrainMul = 1;
  dashCd = 0;
  private dashT = 0;
  private dashDir = new THREE.Vector3(0, 0, -1);
  /** 冲刺开始时触发 */
  onDash: (() => void) | null = null;

  get dashing(): boolean {
    return this.dashT > 0;
  }
  /** 自动瞄准时的目标朝向（切平面单位向量），为空则面朝移动方向 */
  aim: THREE.Vector3 | null = null;

  private legL: THREE.Group;
  private legR: THREE.Group;
  private armL: THREE.Group;
  private armR: THREE.Group;
  private upper: THREE.Group; // 躯干+头，做呼吸/后坐
  private head: THREE.Group;
  private gun: THREE.Group;
  private sprout: THREE.Group;
  private pony: THREE.Group;
  private tail: THREE.Group;
  private body: THREE.Group;
  private shadow: THREE.Mesh;
  private walkPhase = 0;
  private idleT = 0;
  private recoil = 0;
  private squash = 0;
  private wasGrounded = true;

  /** 开火时调用：枪口后坐 + 身体后仰 */
  kick() {
    this.recoil = 1;
  }

  /** 枪口世界坐标（用于发射子弹） */
  muzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.gun.updateWorldMatrix(true, false);
    return out.set(0, 0.05, -1.55).applyMatrix4(this.gun.matrixWorld);
  }

  constructor(private planet: Planet) {
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.shadow = blobShadow(1.7);
    this.group.add(this.shadow);

    // 卡通分阶着色（和怪物同一套），整体更有体积感
    const toon = (c: number) => new THREE.MeshToonMaterial({ color: c, gradientMap: toonGrad });
    const skin = toon(0xffd2a0);
    const jacket = toon(0xffb12e);
    const jacketDk = toon(0xe08a14);
    const overall = toon(0x3f6fd8);
    const overallDk = toon(0x2d52a8);
    const scarf = toon(0xe8452c);
    const hair = toon(0x7a4a2a);
    const hairHi = toon(0x9a6a3e);
    const cream = toon(0xfff1d0);
    const leaf = toon(0x6cd35a);
    const leafDk = toon(0x3fa83a);
    const boot = toon(0x6b3f22);
    const sole = toon(0xfff1d0);
    const pack = toon(0x6f8f3a);
    const packDk = toon(0x4f6a28);
    const roll = toon(0xd9b27a);
    const wood = toon(0xa9763f);
    const metal = toon(0x6a6f86);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const dark = new THREE.MeshBasicMaterial({ color: 0x1b1b2a });
    const blush = new THREE.MeshBasicMaterial({ color: 0xff8f8f });
    const tomato = toon(0xe8452c);
    const ink = new THREE.MeshBasicMaterial({ color: 0x1b1b2a, side: THREE.BackSide });

    // 卡通描边：反向外扩的黑壳，统一手绘感
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, outline = 0.07) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      if (outline > 0) {
        const o = new THREE.Mesh(geo, ink);
        o.scale.setScalar(1 + outline);
        mesh.add(o);
      }
      parent.add(mesh);
      return mesh;
    };
    const sph = (r: number, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);

    // 比例：大头小身子，但身体比上一版更厚实，从身后俯视时也能看清衣服、背包、围巾
    const HIP = 1.1;

    const makeLeg = (x: number) => {
      const g = new THREE.Group();
      g.position.set(x, HIP, 0);
      add(g, new THREE.CylinderGeometry(0.33, 0.37, 0.8, 8), overall, 0, -0.4, 0, 0.12);
      // 裤脚翻边 + 靴子 + 白色鞋底
      add(g, new THREE.CylinderGeometry(0.4, 0.4, 0.14, 8), overallDk, 0, -0.78, 0, 0.1);
      const b = add(g, sph(0.46, 10, 8), boot, 0, -0.9, -0.12, 0.1);
      b.scale.set(1, 0.62, 1.35);
      add(g, new THREE.BoxGeometry(0.62, 0.1, 0.95), sole, 0, -1.08, -0.16, 0.08);
      this.body.add(g);
      return g;
    };
    this.legL = makeLeg(-0.45);
    this.legR = makeLeg(0.45);

    this.upper = new THREE.Group();
    this.upper.position.y = HIP;
    this.body.add(this.upper);

    // 躯干：黄色夹克 + 蓝色背带裤（背带在背后交叉，黄色纽扣）
    add(this.upper, new THREE.CylinderGeometry(0.82, 0.98, 1.4, 10), jacket, 0, 0.7, 0, 0.07);
    add(this.upper, new THREE.CylinderGeometry(1.01, 1.01, 0.34, 10), overall, 0, 0.14, 0, 0.07);
    add(this.upper, new THREE.CylinderGeometry(0.99, 0.99, 0.08, 10), jacketDk, 0, 0.34, 0, 0);
    for (const sx of [-1, 1]) {
      const st = add(this.upper, new THREE.BoxGeometry(0.22, 1.25, 0.1), overallDk, sx * 0.4, 0.78, 0.68, 0.05);
      st.rotation.z = -sx * 0.16;
      add(this.upper, sph(0.1, 6, 5), toon(0xffd54a), sx * 0.46, 0.3, 0.74, 0);
    }

    // 背包：橄榄绿 + 顶部卷铺盖 + 侧边挂的小提灯（夜里点亮）
    add(this.upper, new THREE.BoxGeometry(1.15, 1.15, 0.65), pack, 0, 0.82, 1.0, 0.07);
    add(this.upper, new THREE.BoxGeometry(1.0, 0.3, 0.1), packDk, 0, 0.9, 1.35, 0.05);
    const bedroll = add(this.upper, new THREE.CylinderGeometry(0.34, 0.34, 1.3, 10), roll, 0, 1.5, 1.0, 0.08);
    bedroll.rotation.z = Math.PI / 2;
    add(this.upper, new THREE.CylinderGeometry(0.36, 0.36, 0.12, 10), scarf, -0.35, 1.5, 1.0, 0.05).rotation.z = Math.PI / 2;
    const lantern = new THREE.Group();
    lantern.position.set(0.72, 0.5, 1.18);
    add(lantern, new THREE.CylinderGeometry(0.2, 0.2, 0.42, 8), glow, 0, 0, 0, 0.12);
    add(lantern, new THREE.CylinderGeometry(0.26, 0.2, 0.1, 8), dark, 0, 0.26, 0, 0);
    add(lantern, new THREE.CylinderGeometry(0.2, 0.26, 0.1, 8), dark, 0, -0.26, 0, 0);
    this.upper.add(lantern);

    // 围巾：环一圈 + 一条随身体甩动的尾巴
    const ring = add(this.upper, new THREE.TorusGeometry(0.88, 0.24, 8, 14), scarf, 0, 1.42, 0, 0.07);
    ring.rotation.x = Math.PI / 2;
    this.tail = new THREE.Group();
    this.tail.position.set(0.62, 1.34, 0.45);
    add(this.tail, new THREE.BoxGeometry(0.38, 0.12, 0.9), scarf, 0, 0, 0.45, 0.08);
    add(this.tail, new THREE.BoxGeometry(0.4, 0.12, 0.55), toon(0xc53a24), 0, -0.04, 1.08, 0.08);
    this.upper.add(this.tail);

    // 头
    this.head = new THREE.Group();
    this.head.position.y = 2.75;
    this.upper.add(this.head);
    add(this.head, sph(1.45, 16, 12), skin, 0, 0, 0, 0.05);
    // 头发：略偏后的大球，只在后脑和两侧露出；后面拖一条会摆动的马尾
    add(this.head, sph(1.47, 14, 10), hair, 0, -0.06, 0.28, 0.04).scale.set(1, 0.96, 0.96);
    this.pony = new THREE.Group();
    this.pony.position.set(0, -0.15, 1.5);
    add(this.pony, sph(0.3, 8, 6), hair, 0, 0, 0.1, 0.06);
    add(this.pony, sph(0.44, 8, 6), hair, 0, -0.3, 0.5, 0.06).scale.set(0.9, 1.15, 1);
    add(this.pony, sph(0.34, 8, 6), hair, 0, -0.85, 0.82, 0.06).scale.set(0.8, 1.3, 0.9);
    add(this.pony, sph(0.2, 8, 6), hairHi, 0, -1.4, 1.0, 0.06).scale.set(0.8, 1.2, 0.8);
    add(this.pony, new THREE.TorusGeometry(0.28, 0.1, 5, 10), scarf, 0, 0.0, 0.0, 0).rotation.y = Math.PI / 2;
    this.head.add(this.pony);
    // 刘海：从帽沿下露出几缕
    for (const [x, y, s] of [[-0.62, 0.3, 0.3], [0, 0.34, 0.34], [0.62, 0.3, 0.3]] as const) {
      add(this.head, sph(s, 8, 6), hair, x, y, -1.26, 0.05).scale.set(1.15, 0.7, 0.7);
    }

    // 圆顶帽：帽顶收小贴合头部，加一圈全方位的帽檐——
    // 游戏实际摄像机常年在「身后偏上」看角色，之前只在正面留了一小片帽檐，
    // 从背后/俯视看就是一个没有边缘的光球，现在帽檐整圈都有，哪个角度看都是「一顶帽子」
    add(this.head, new THREE.CylinderGeometry(1.92, 1.86, 0.12, 20), cream, 0, 0.92, 0.08, 0.05);
    const band = add(this.head, new THREE.TorusGeometry(1.05, 0.11, 6, 22), scarf, 0, 1.0, 0.08, 0.05);
    band.rotation.x = Math.PI / 2;
    add(this.head, new THREE.SphereGeometry(1.05, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), cream, 0, 1.0, 0.08, 0.04);
    // 帽顶的小芽（种田主题的标志）：会随动作摇摆
    this.sprout = new THREE.Group();
    this.sprout.position.set(0, 1.95, 0.08);
    add(this.sprout, new THREE.CylinderGeometry(0.07, 0.1, 0.5, 6), leafDk, 0, 0.2, 0, 0.1);
    const l1 = add(this.sprout, sph(0.46, 8, 6), leaf, -0.42, 0.55, 0, 0.1);
    l1.scale.set(1, 0.42, 0.62);
    l1.rotation.z = 0.55;
    const l2 = add(this.sprout, sph(0.46, 8, 6), leaf, 0.42, 0.55, 0, 0.1);
    l2.scale.set(1, 0.42, 0.62);
    l2.rotation.z = -0.55;
    this.head.add(this.sprout);

    // 脸（朝 -z）：大眼睛 + 高光 + 腮红 + 小嘴
    for (const sx of [-1, 1]) {
      const eye = add(this.head, sph(0.34, 10, 8), dark, sx * 0.6, -0.14, -1.31, 0);
      eye.scale.set(0.8, 1.15, 0.5);
      add(this.head, sph(0.13, 6, 5), white, sx * 0.6 - 0.08, 0.02, -1.5, 0);
      const cheek = add(this.head, sph(0.26, 8, 6), blush, sx * 0.98, -0.52, -1.08, 0);
      cheek.scale.set(1, 0.6, 0.4);
    }
    const mouth = add(this.head, new THREE.TorusGeometry(0.17, 0.04, 5, 10, Math.PI), dark, 0, -0.62, -1.37, 0);
    mouth.rotation.z = Math.PI;

    // 手臂：夹克袖子 + 袖口 + 白手套；右手持枪，左手托枪身
    const makeArm = (x: number) => {
      const g = new THREE.Group();
      g.position.set(x, 1.15, 0);
      add(g, sph(0.34, 8, 6), jacket, 0, 0, 0, 0.1);
      add(g, new THREE.CylinderGeometry(0.25, 0.3, 0.85, 8), jacket, 0, -0.4, 0, 0.1);
      add(g, new THREE.CylinderGeometry(0.31, 0.31, 0.14, 8), jacketDk, 0, -0.78, 0, 0.08);
      add(g, sph(0.32, 8, 6), cream, 0, -0.92, 0, 0.12);
      this.upper.add(g);
      return g;
    };
    this.armL = makeArm(-1.0);
    this.armR = makeArm(1.0);

    // 「果实枪」：木质枪身 + 金属枪口 + 弹仓里的番茄（弹药 = 作物）
    this.gun = new THREE.Group();
    this.gun.position.set(0.5, 0.85, -0.85);
    add(this.gun, new THREE.BoxGeometry(0.44, 0.52, 1.3), wood, 0, 0, -0.1, 0.1);
    add(this.gun, new THREE.CylinderGeometry(0.2, 0.26, 0.9, 8), metal, 0, 0.05, -1.0, 0.1).rotation.x = Math.PI / 2;
    add(this.gun, sph(0.3, 8, 6), tomato, 0, 0.44, -0.15, 0.1);
    add(this.gun, new THREE.ConeGeometry(0.12, 0.2, 5), leafDk, 0, 0.74, -0.15, 0.1);
    this.upper.add(this.gun);
  }

  spawn() {
    // 斐波那契球面采样，找一块平缓的陆地出生
    const n = 400;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      _tmp.set(Math.cos(a) * r, y, Math.sin(a) * r);
      const h = this.planet.heightAt(_tmp);
      if (h > 0.9 && h < 2.0 && Math.abs(y) < 0.7) {
        this.dir.copy(_tmp);
        break;
      }
    }
    const ref = Math.abs(this.dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    this.heading.crossVectors(this.dir, ref).cross(this.dir).normalize();
    this.face.copy(this.heading);
    this.height = this.planet.heightAt(this.dir);
    this.syncTransform();
  }

  /** 绕自身法线旋转相机朝向 */
  yaw(angle: number) {
    _q.setFromAxisAngle(this.dir, angle);
    this.heading.applyQuaternion(_q);
  }

  /** 按角度平滑转向（不会在目标正后方时经过零向量而乱转） */
  private turnToward(target: THREE.Vector3, dt: number) {
    if (dt <= 0) return;
    _tg.copy(target).addScaledVector(this.dir, -target.dot(this.dir));
    if (_tg.lengthSq() < 1e-8) return;
    _tg.normalize();
    const s = _cr.crossVectors(this.face, _tg).dot(this.dir);
    const c = this.face.dot(_tg);
    const ang = Math.atan2(s, c);
    const step = ang * (1 - Math.exp(-16 * dt));
    _q.setFromAxisAngle(this.dir, step);
    this.face.applyQuaternion(_q).normalize();
  }

  update(dt: number, input: MoveInput) {
    _right.crossVectors(this.heading, this.dir).normalize();
    _move.set(0, 0, 0).addScaledVector(_right, input.x).addScaledVector(this.heading, input.y);
    const mag = Math.min(1, _move.length());

    this.dashCd = Math.max(0, this.dashCd - dt);
    if (input.dash && dt > 0 && this.dashCd <= 0 && this.dashT <= 0) {
      // 方向：有输入走输入方向，没输入就朝面向方向冲
      if (mag > 0.05) this.dashDir.copy(_move).normalize();
      else this.dashDir.copy(this.face);
      this.dashDir.addScaledVector(this.dir, -this.dashDir.dot(this.dir)).normalize();
      this.dashT = DASH_TIME;
      this.dashCd = DASH_COOLDOWN * this.dashCdMul;
      this.onDash?.();
    }

    if (this.dashT > 0) {
      const step = Math.min(dt, this.dashT);
      this.dashT -= dt;
      _axis.crossVectors(this.dir, this.dashDir).normalize();
      _q.setFromAxisAngle(_axis, (DASH_SPEED * step) / (PLANET_R + this.height));
      _np.copy(this.dir).applyQuaternion(_q).normalize();
      const nh = this.planet.heightAt(_np);
      if (nh > MIN_WALK_H || this.height - nh > 1.2) {
        this.dir.copy(_np);
        this.heading.applyQuaternion(_q);
        this.dashDir.applyQuaternion(_q);
        this.speed = DASH_SPEED;
      } else {
        this.dashT = 0; // 撞到深水就停
        this.speed = 0;
      }
      this.heading.addScaledVector(this.dir, -this.heading.dot(this.dir)).normalize();
      this.dashDir.addScaledVector(this.dir, -this.dashDir.dot(this.dir)).normalize();
      this.face.copy(this.dashDir);
    } else if (mag > 0.05) {
      _move.normalize();
      const sp = WALK * this.speedMul * this.terrainMul * (input.sprint ? SPRINT : 1) * mag;
      const ang = (sp * dt) / (PLANET_R + this.height);

      _axis.crossVectors(this.dir, _move).normalize();
      _q.setFromAxisAngle(_axis, ang);
      _np.copy(this.dir).applyQuaternion(_q).normalize();

      const nh = this.planet.heightAt(_np);
      // 深水不可进入（跳在空中时放行）
      if (nh > MIN_WALK_H || this.height - nh > 1.2) {
        this.dir.copy(_np);
        this.heading.applyQuaternion(_q);
        this.face.applyQuaternion(_q);
        this.speed = sp;
      } else {
        this.speed = 0;
      }

      // 面朝方向平滑转向移动方向
      this.face.addScaledVector(this.dir, -this.face.dot(this.dir)).normalize();
      this.heading.addScaledVector(this.dir, -this.heading.dot(this.dir)).normalize();
      _move.applyQuaternion(_q);
      this.turnToward(this.aim ?? _move, dt);
    } else {
      this.speed = 0;
      if (this.aim) {
        this.face.addScaledVector(this.dir, -this.face.dot(this.dir)).normalize();
        this.turnToward(this.aim, dt);
      }
    }

    // 竖直方向
    const ground = this.planet.heightAt(this.dir);
    if (this.grounded && input.jump) {
      this.vr = JUMP_V;
      this.grounded = false;
    }
    if (!this.grounded) {
      this.vr -= GRAVITY * dt;
      this.height += this.vr * dt;
      if (this.height <= ground && this.vr <= 0) {
        this.height = ground;
        this.vr = 0;
        this.grounded = true;
      }
    } else {
      // 平滑贴地，避免平面着色的台阶感
      const k = 1 - Math.exp(-11 * dt);
      this.height += (ground - this.height) * k;
      if (this.height < ground - 0.5) this.height = ground;
    }

    this.animate(dt);
    this.syncTransform();
  }

  private animate(dt: number) {
    const moving = this.speed > 0.2;
    this.idleT += dt;
    if (moving) this.walkPhase += dt * (8 + this.speed * 0.9);
    const k = 1 - Math.exp(-18 * dt);
    const lerp = (a: number, b: number) => a + (b - a) * k;

    const swing = moving ? Math.sin(this.walkPhase) * 0.75 : 0;
    this.legL.rotation.x = lerp(this.legL.rotation.x, swing);
    this.legR.rotation.x = lerp(this.legR.rotation.x, -swing);

    // 落地挤压 / 起跳拉伸
    if (this.grounded && !this.wasGrounded) this.squash = 1;
    this.wasGrounded = this.grounded;
    this.squash = Math.max(0, this.squash - dt * 5);
    const stretch = this.grounded ? 0 : Math.min(0.14, Math.abs(this.vr) * 0.012);
    const sy = 1 + stretch - this.squash * 0.18;
    const sxz = 1 - stretch * 0.5 + this.squash * 0.1;
    this.body.scale.set(sxz, sy, sxz);

    // 阴影留在地面上，起跳时变小
    const air = Math.max(0, this.height - this.planet.heightAt(this.dir));
    this.shadow.position.y = 0.12 - air;
    this.shadow.scale.setScalar(1.7 / (1 + air * 0.15));
    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * 0.22 : Math.sin(this.idleT * 2.2) * 0.04;
    this.body.position.y = bob;
    // 跑步时身体前倾，头比身子晚半拍摆动
    this.upper.rotation.x = lerp(this.upper.rotation.x, moving ? -0.12 : 0) + this.recoil * 0.1;
    this.upper.rotation.z = moving ? Math.sin(this.walkPhase) * 0.05 : 0;
    this.head.rotation.z = moving ? Math.sin(this.walkPhase - 0.8) * 0.06 : Math.sin(this.idleT * 1.4) * 0.03;
    this.sprout.rotation.z = Math.sin(this.idleT * 3 + 1) * 0.12 + (moving ? Math.sin(this.walkPhase) * 0.15 : 0);
    // 马尾和围巾尾巴：待机轻摆，跑起来向后飘并随步伐甩动
    const fly = moving ? Math.min(0.7, this.speed * 0.05) : 0;
    this.pony.rotation.x = -fly * 0.6 + Math.sin(this.idleT * 2.6) * 0.07;
    this.pony.rotation.z = Math.sin(this.idleT * 2.2 + 0.7) * 0.1 + (moving ? Math.sin(this.walkPhase * 1.0 - 0.6) * 0.28 : 0);
    this.tail.rotation.x = -fly * 0.9 + Math.sin(this.idleT * 3.1) * 0.06;
    this.tail.rotation.y = Math.sin(this.idleT * 2.4) * 0.12 + (moving ? Math.sin(this.walkPhase - 1.2) * 0.35 : 0);

    // 持枪姿态：双臂前举（+rotation.x 才是朝 -z 的前方），枪口随后坐上抬
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this.gun.position.z = -0.85 + this.recoil * 0.4;
    this.gun.rotation.x = this.recoil * 0.22;
    this.armR.rotation.x = 1.3 - this.recoil * 0.3;
    this.armR.rotation.z = -0.42;
    this.armL.rotation.x = 1.15 - this.recoil * 0.25;
    this.armL.rotation.z = 0.7;
  }

  syncTransform() {
    this.group.position.copy(this.dir).multiplyScalar(PLANET_R + this.height);
    _right.crossVectors(this.face, this.dir).normalize();
    _m.makeBasis(_right, this.dir, _tmp.copy(this.face).negate());
    this.group.quaternion.setFromRotationMatrix(_m);
  }

  get worldPos(): THREE.Vector3 {
    return this.group.position;
  }
}
