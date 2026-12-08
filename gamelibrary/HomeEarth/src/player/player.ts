import * as THREE from 'three';
import { Planet, PLANET_R } from '../planet/terrain';
import { blobShadow } from '../game/fx';
import { PALETTE } from '../palette';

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
// 贴墙滑动用的次要 scratch 对象：合成方向撞墙时单独试左右/前后分量，
// 不复用 _q/_axis/_np，避免打断「不管撞没撞都要转身」那段逻辑依赖的
// 原始合成旋转量 _q。
const _slide = new THREE.Vector3();
const _axis2 = new THREE.Vector3();
const _np2 = new THREE.Vector3();
const _q2 = new THREE.Quaternion();

export type WeaponVisual = 'pistol' | 'shotgun' | 'bomb';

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
  private gunShotgun: THREE.Group;
  private gunBomb: THREE.Group;
  /** 背部小圆珠：颜色跟随当前武器，让俯视背面也能看出装备 */
  private pouchMat: THREE.MeshLambertMaterial;
  private sprout: THREE.Group;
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

  /** 切换武器外观：只换手持道具模型，不影响伤害/弹道逻辑 */
  setWeapon(id: WeaponVisual) {
    this.gun.visible = id === 'pistol';
    this.gunShotgun.visible = id === 'shotgun';
    this.gunBomb.visible = id === 'bomb';
    this.pouchMat.color.setHex(id === 'pistol' ? 0xe8452c : id === 'shotgun' ? 0xf0a43a : 0x5fb85a);
  }

  /** 枪口世界坐标（用于发射子弹，三把武器共用同一个挂点） */
  muzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.gun.updateWorldMatrix(true, false);
    return out.set(0, 0.05, -1.55).applyMatrix4(this.gun.matrixWorld);
  }

  constructor(private planet: Planet) {
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.shadow = blobShadow(1.7);
    this.group.add(this.shadow);

    // 「种子精灵」主题：和敌人（虫/甲虫/野猪）一样走低多边形平涂路线，
    // 不再是人形猎人——圆润种壳身体 + 嫩芽头饰，配色直接取自星球地形色板，
    // 看起来像是"长在这颗星球上"而不是外来人类。材质和几何体的处理手法
    // 与地形/草木完全同源（MeshLambertMaterial + flatShading，分段数砍到
    // 能看出棱角），不再用卡通分阶渐变和黑色描边——那是另一套"贴纸手办"语言，
    // 和没有描边的棱面地貌放在一起会有"图层不对"的割裂感。
    const toon = (c: number) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const pod = toon(PALETTE.sand);        // 种壳主色
    const podDk = toon(0xc9a463);          // 深色种壳（头部，形成双色分层）
    const root = toon(0x8a6a3c);           // 根尖，土棕
    const leaf = toon(PALETTE.grass);
    const leafDk = toon(PALETTE.grassDark);
    const tomato = toon(0xe8452c);
    const pumpkin = toon(0xf0a43a);
    const pumpkinDk = toon(0xc27a1e);
    const melon = toon(0x5fb85a);
    const melonDk = toon(0x3f8f3a);
    const wood = toon(PALETTE.wood);
    const metal = toon(0x6a6f86);
    // 牛仔配饰配色：沙漠西部风——皮革深棕/牛仔蓝披肩/黄铜配件。
    // 红色不放在配饰上，只留给武器弹药这一种语义，避免头部附近出现红色
    // 被误读成"嘴"。
    const denim = toon(0x3f5e86);
    const leatherDk = toon(0x4a3220);
    const brass = toon(0xd8a43a);

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, _outline = 0.07) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const sph = (r: number, w = 7, h = 5) => new THREE.SphereGeometry(r, w, h);

    // 比例改成人形牛仔：抬高髋线、拉长双腿，躯干从近球体改成宽肩收腰的
    // 梯形圆柱，头部半径明显小于肩宽，种子主题只保留配色和帽顶一颗嫩芽，
    // 不再用根尖/种壳的轮廓撑起身体——解决"大头土豆"问题的核心是这几处
    // 比例关系，而不是增删装饰细节。
    const HIP = 1.5;

    const makeLeg = (x: number) => {
      const g = new THREE.Group();
      g.position.set(x, HIP, 0);
      // 大腿：上窄下更窄一点的锥柱，比旧版拉长近一倍
      add(g, new THREE.CylinderGeometry(0.22, 0.2, 0.6, 8), root, 0, -0.3, 0, 0.1);
      // 小腿+牛仔靴筒：从膝线往下渐渐张开成靴口
      add(g, new THREE.CylinderGeometry(0.2, 0.25, 0.5, 8), leatherDk, 0, -0.85, 0, 0.1);
      const cuff = add(g, new THREE.TorusGeometry(0.22, 0.045, 6, 10), leatherDk, 0, -0.62, 0, 0.08);
      cuff.rotation.x = Math.PI / 2;
      const foot = add(g, sph(0.26, 10, 8), leatherDk, 0, -1.1, -0.04, 0.1);
      foot.scale.set(1, 0.55, 1.25);
      // 马刺：靴跟后侧一个小三角，牛仔标志性细节
      const spur = add(g, new THREE.ConeGeometry(0.09, 0.14, 5), brass, 0, -1.08, 0.2, 0.08);
      spur.rotation.x = Math.PI / 2;
      this.body.add(g);
      return g;
    };
    this.legL = makeLeg(-0.26);
    this.legR = makeLeg(0.26);

    this.upper = new THREE.Group();
    this.upper.position.y = HIP;
    this.body.add(this.upper);

    // 躯干：宽肩收腰的梯形圆柱（上大下小），比旧版的近球体多了肩线和腰线，
    // 不再是一颗蛋形种壳——配色仍沿用种壳沙色，只是形状读成"穿着衬衫的
    // 躯干"而不是"一颗种子"
    add(this.upper, new THREE.CylinderGeometry(0.52, 0.32, 1.05, 8), pod, 0, 0.525, 0, 0.07);
    // 胸线接缝：深色一圈，呼应旧版双色分层
    const band = add(this.upper, new THREE.TorusGeometry(0.47, 0.06, 6, 16), podDk, 0, 0.8, 0, 0.05);
    band.rotation.x = Math.PI / 2;
    // 皮带 + 黄铜扣：卡在腰线（躯干底部，和腿的接缝处）
    const belt = add(this.upper, new THREE.TorusGeometry(0.33, 0.07, 6, 16), leatherDk, 0, 0.08, 0, 0.06);
    belt.rotation.x = Math.PI / 2;
    add(this.upper, new THREE.BoxGeometry(0.18, 0.16, 0.06), brass, 0, 0.08, -0.33, 0.05);
    // 脖子：窄圆柱过渡躯干和头部，是人形比例里不能少的一节，旧版没有脖子
    // 直接头接身体，所以头看起来像焊在球体上
    add(this.upper, new THREE.CylinderGeometry(0.2, 0.24, 0.28, 8), podDk, 0, 1.17, 0, 0.05);
    // 牛仔肩斗篷：盖肩部的披肩（锥面），底边半径大于躯干肩部半径才能露出边缘
    add(this.upper, new THREE.ConeGeometry(0.72, 0.55, 10, 1, true), denim, 0, 1.1, 0, 0.1);
    // 背部一颗随武器变色的小圆珠：既是"装备信号"，也只占一个面块，不堆砌细节
    this.pouchMat = toon(0xe8452c);
    add(this.upper, sph(0.19, 7, 5), this.pouchMat, 0, 0.68, 0.46, 0.08);
    // 颈间围巾：扁球做围脖主体，一个倒三角做垂下的巾角，卡在脖子和肩线之间。
    // 改成深棕皮革色而不是暗红——红色在头部高度上出现得太容易和"嘴"混淆，
    // 红色现在只留给武器弹药这一种语义。
    const kerchiefMain = add(this.upper, sph(0.28, 8, 5), leatherDk, 0, 1.1, -0.5, 0.08);
    kerchiefMain.scale.set(1, 0.46, 0.62);
    const kerchiefTail = add(this.upper, new THREE.ConeGeometry(0.16, 0.3, 4), leatherDk, 0, 0.95, -0.6, 0.08);
    kerchiefTail.rotation.x = Math.PI;

    // 头：半径明显小于肩宽，和深色种壳球区分出"头"而不是"复刻躯干的第二颗球"
    this.head = new THREE.Group();
    this.head.position.y = 1.4;
    this.upper.add(this.head);
    add(this.head, sph(0.5, 9, 7), podDk, 0, 0, 0, 0.05);

    // 牛仔帽：贴着头顶的扁帽檐 + 矮圆顶帽冠 + 帽圈，尺寸随头部等比缩小。
    // 帽圈必须收在帽冠同高度处的半径以内（帽冠是压扁球，腰部最宽也就 0.33），
    // 否则会从帽檐交接处露出一条细弧；再加一条鲜艳的番茄红，从正面看就像
    // 一张咧开的红嘴。所以这里收小半径并换成深棕皮革色——帽圈只当作一道
    // 阴影细节，不抢脸部的视觉权重。
    const hat = new THREE.Group();
    add(hat, new THREE.CylinderGeometry(0.62, 0.62, 0.05, 12), wood, 0, 0.36, 0, 0.08);
    const crown = add(hat, sph(0.33, 9, 6), wood, 0, 0.43, 0, 0.08);
    crown.scale.set(1, 0.58, 1);
    const hatband = add(hat, new THREE.TorusGeometry(0.25, 0.04, 6, 14), leatherDk, 0, 0.34, 0, 0.05);
    hatband.rotation.x = Math.PI / 2;
    this.head.add(hat);

    // 种田主题只保留帽顶一颗小嫩芽当装饰，不再是撑起整个头顶的大造型
    this.sprout = new THREE.Group();
    this.sprout.position.set(0, 0.56, 0.05);
    add(this.sprout, new THREE.CylinderGeometry(0.035, 0.05, 0.2, 6), leafDk, 0, 0.1, 0, 0.1);
    const l1 = add(this.sprout, sph(0.17, 8, 6), leaf, -0.15, 0.24, 0, 0.1);
    l1.scale.set(1, 0.42, 0.62);
    l1.rotation.z = 0.55;
    const l2 = add(this.sprout, sph(0.17, 8, 6), leaf, 0.15, 0.24, 0, 0.1);
    l2.scale.set(1, 0.42, 0.62);
    l2.rotation.z = -0.55;
    this.head.add(this.sprout);

    // 去掉五官：宽帽檐压低投下的阴影本来就会盖住大半张脸，卡通大眼腮红和
    // 牛仔主题冲突太明显，干脆不做眼睛嘴巴，让帽子下面是一张干净的脸
    // （和"神秘剪影牛仔"的处理方式一致，比硬凑五官更耐看）

    // 手臂：肩点比躯干肩宽略靠外，留出手臂摆动的空间，避免贴着身体显得挤成一团；
    // 手掌从嫩绿改成深棕皮手套色，去掉"植物手"的突兀感
    const makeArm = (x: number) => {
      const g = new THREE.Group();
      g.position.set(x, 1.0, 0);
      add(g, sph(0.22, 8, 6), pod, 0, 0, 0, 0.1);
      add(g, new THREE.CylinderGeometry(0.17, 0.2, 0.72, 8), pod, 0, -0.36, 0, 0.1);
      add(g, sph(0.2, 8, 6), leatherDk, 0, -0.74, 0, 0.12);
      this.upper.add(g);
      return g;
    };
    this.armL = makeArm(-0.72);
    this.armR = makeArm(0.72);

    const GUN_POS: [number, number, number] = [0.5, 0.85, -0.85];

    // 「果实枪」：木质枪身 + 金属枪口 + 弹仓里的番茄（弹药 = 作物）
    this.gun = new THREE.Group();
    this.gun.position.set(...GUN_POS);
    add(this.gun, new THREE.BoxGeometry(0.44, 0.52, 1.3), wood, 0, 0, -0.1, 0.1);
    add(this.gun, new THREE.CylinderGeometry(0.2, 0.26, 0.9, 8), metal, 0, 0.05, -1.0, 0.1).rotation.x = Math.PI / 2;
    add(this.gun, sph(0.3, 8, 6), tomato, 0, 0.44, -0.15, 0.1);
    add(this.gun, new THREE.ConeGeometry(0.12, 0.2, 5), leafDk, 0, 0.74, -0.15, 0.1);
    this.upper.add(this.gun);

    // 「南瓜霰弹枪」：粗短木托 + 并排双管 + 南瓜弹仓
    this.gunShotgun = new THREE.Group();
    this.gunShotgun.position.set(...GUN_POS);
    add(this.gunShotgun, new THREE.BoxGeometry(0.52, 0.56, 0.85), wood, 0, 0, 0, 0.1);
    for (const sx of [-1, 1]) {
      const barrel = add(this.gunShotgun, new THREE.CylinderGeometry(0.14, 0.17, 0.95, 8), metal, sx * 0.17, 0.06, -0.85, 0.08);
      barrel.rotation.x = Math.PI / 2;
    }
    add(this.gunShotgun, sph(0.34, 10, 8), pumpkin, 0, 0.42, -0.1, 0.1);
    add(this.gunShotgun, new THREE.ConeGeometry(0.11, 0.2, 5), pumpkinDk, 0, 0.72, -0.1, 0.1);
    this.gunShotgun.visible = false;
    this.upper.add(this.gunShotgun);

    // 「西瓜炸弹」：弹弓 + 卡在皮兜上的西瓜，不再是枪的形态，呼应抛物线投掷
    this.gunBomb = new THREE.Group();
    this.gunBomb.position.set(...GUN_POS);
    add(this.gunBomb, new THREE.CylinderGeometry(0.1, 0.12, 0.7, 7), wood, 0, -0.32, 0, 0.1);
    const forkL = add(this.gunBomb, new THREE.CylinderGeometry(0.07, 0.09, 0.5, 6), wood, -0.18, 0.2, 0, 0.1);
    forkL.rotation.z = 0.5;
    const forkR = add(this.gunBomb, new THREE.CylinderGeometry(0.07, 0.09, 0.5, 6), wood, 0.18, 0.2, 0, 0.1);
    forkR.rotation.z = -0.5;
    add(this.gunBomb, sph(0.32, 10, 8), melon, 0, 0.1, -0.2, 0.1);
    add(this.gunBomb, new THREE.ConeGeometry(0.1, 0.16, 5), melonDk, 0, 0.38, -0.2, 0.1);
    this.gunBomb.visible = false;
    this.upper.add(this.gunBomb);
  }

  spawn() {
    // 斐波那契球面采样，找一块平缓、不在密林密石堆里的陆地出生
    const n = 400;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      _tmp.set(Math.cos(a) * r, y, Math.sin(a) * r);
      const h = this.planet.heightAt(_tmp);
      if (h > 0.9 && h < 2.0 && Math.abs(y) < 0.7 && !this.planet.blockedAt(_tmp)) {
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
      const flyOver = this.height - nh > 1.2;
      if ((nh > MIN_WALK_H && !this.planet.blockedAt(_np)) || flyOver) {
        this.dir.copy(_np);
        this.heading.applyQuaternion(_q);
        this.dashDir.applyQuaternion(_q);
        this.speed = DASH_SPEED;
      } else {
        this.dashT = 0; // 撞到深水/密林密石堆就停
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
      // 深水/密林密石堆的核心地带不可进入（跳在空中时放行）
      const flyOver = this.height - nh > 1.2;
      if ((nh > MIN_WALK_H && !this.planet.blockedAt(_np)) || flyOver) {
        this.dir.copy(_np);
        this.heading.applyQuaternion(_q);
        this.face.applyQuaternion(_q);
        this.speed = sp;
      } else {
        // 合成方向被挡住（一头撞进密林/石堆核心或深水）时贴边滑一下：把
        // 移动方向绕着星球法线左右偏转几个角度去试探，找到离原意图最近
        // 且没被挡住的方向，按偏转角度把速度打个折再走，这样贴着障碍
        // 边缘会自然地滑开——不然哪怕只是笔直走向一片看起来很普通的
        // 树丛/石堆（没有视觉上的硬边界），也会整帧卡死不能动，玩家会
        // 以为是卡 bug 而不是撞墙。按偏转角从小到大交替试左右两侧。
        this.speed = 0;
        for (const deg of [25, -25, 50, -50, 75, -75, 90, -90]) {
          const rad = (deg * Math.PI) / 180;
          _q2.setFromAxisAngle(this.dir, rad);
          _slide.copy(_move).applyQuaternion(_q2).normalize();
          const sp2 = sp * Math.cos(rad);
          const ang2 = (sp2 * dt) / (PLANET_R + this.height);
          _axis2.crossVectors(this.dir, _slide).normalize();
          _q2.setFromAxisAngle(_axis2, ang2);
          _np2.copy(this.dir).applyQuaternion(_q2).normalize();
          const nh2 = this.planet.heightAt(_np2);
          const flyOver2 = this.height - nh2 > 1.2;
          if ((nh2 > MIN_WALK_H && !this.planet.blockedAt(_np2)) || flyOver2) {
            this.dir.copy(_np2);
            this.heading.applyQuaternion(_q2);
            this.face.applyQuaternion(_q2);
            this.speed = sp2;
            break;
          }
        }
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

    // 持握姿态：双臂前举（+rotation.x 才是朝 -z 的前方），后坐随开火上抬
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this.gun.position.z = -0.85 + this.recoil * 0.4;
    this.gun.rotation.x = this.recoil * 0.22;
    this.gunShotgun.position.z = this.gun.position.z;
    this.gunShotgun.rotation.x = this.gun.rotation.x;
    this.gunBomb.position.z = this.gun.position.z;
    this.gunBomb.rotation.x = this.gun.rotation.x;
    this.armR.rotation.x = 1.3 - this.recoil * 0.3;
    this.armR.rotation.z = -0.3;
    this.armL.rotation.x = 1.15 - this.recoil * 0.25;
    this.armL.rotation.z = 0.5;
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
