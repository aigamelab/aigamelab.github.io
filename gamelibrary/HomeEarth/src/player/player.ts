import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Planet, PLANET_R } from '../planet/terrain';
import { blobShadow, conformShadowToTerrain } from '../game/fx';

// 模型统一走 ES import（而不是 public/ 静态路径）：配合 vite.config.ts 里的
// assetsInlineLimit，构建时会被编码成 base64 内嵌进 JS，dev/普通 build/
// single-file build（npm run build:single）三种模式都能正常加载，不用
// 再操心 singlefile.mjs 清理 dist-single 时把外部模型文件一起删掉的问题。
import mageUrl from '../assets/models/characters/Skeleton_Mage.glb?url';
import wandUrl from '../assets/models/weapons/wand_A.glb?url';
import staffAUrl from '../assets/models/weapons/staff_A.glb?url';
import staffBUrl from '../assets/models/weapons/staff_B.glb?url';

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

// 角色站立高度（脚到帽尖），对齐旧程序化牛仔角色的视觉比例，使 FollowCamera
// 的固定机位参数（NEAR_UP/NEAR_BACK 等）不用跟着调整。
const TARGET_HEIGHT = 3.4;
// 高于此速度视为"跑"，用 Running_A；介于 0.2~此值之间用 Walking_A
const RUN_SPEED_THRESHOLD = WALK * 1.05;
const CROSSFADE = 0.15;
// Walking_A / Running_A 原速（timeScale=1）播放时对应的位移速度基准：
// 默认无加速/减速 buff 时走路正好是 WALK，冲刺正好是 WALK*SPRINT，这两个
// 基准点经过人工对照确认脚步落点和位移不打滑；其余速度按比例缩放播放倍速。
const WALK_ANIM_REF_SPEED = WALK;
const RUN_ANIM_REF_SPEED = WALK * SPRINT;
// Mixamo 原始 Walking_A 本身节奏偏慢，哪怕按上面基准严丝合缝对齐位移也会显得
// 是老年人散步。单独给步频再乘一档「步子变快变密而不是变大」的倍率——方向是
// 让脚比地面移动得更快，只会显得走得更精神、更急促，不会出现脚跟不上地面的
// 滑步观感（滑步是反方向：脚比地面慢）。跑步本身的 clip 节奏已经够有力，只需
// 轻微提一点保持和走路衔接时不违和。
const WALK_GAIT_BOOST = 1.3;
const RUN_GAIT_BOOST = 1.1;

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

// 三种弹道武器（番茄单发 / 南瓜五连喷射 / 西瓜抛物线炸弹）对应法师手上
// 三件造型由简到繁的法杖/魔杖，纯外观映射，不影响伤害/弹道逻辑。
const WEAPON_MODEL: Record<WeaponVisual, string> = {
  pistol: wandUrl,
  shotgun: staffAUrl,
  bomb: staffBUrl,
};

const gltfLoader = new GLTFLoader();

interface OneShot {
  action: THREE.AnimationAction;
  /** 播放完毕后要淡回的常规循环状态名 */
  resumeName: string;
}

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

  /** 骨骼模型挂载容器：承载异步加载进来的 Skeleton_Mage 场景根节点 */
  private body = new THREE.Group();
  private shadow: THREE.Mesh;

  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  /** 当前常规循环状态名（Idle/Walking_A/Running_A/Jump_Idle/Dodge_Forward） */
  private currentLoop = 'Idle';
  /** 正在播放的一次性动作（施法/落地），非空时暂停常规状态机切换 */
  private oneShot: OneShot | null = null;

  private handSlot: THREE.Object3D | null = null;
  private weaponNodes: Partial<Record<WeaponVisual, THREE.Object3D>> = {};
  private currentWeapon: WeaponVisual = 'pistol';

  private wasGrounded = true;

  /** 开火时调用：播放施法动作（快进播放，适配高射速连发） */
  kick() {
    this.playOneShot('Spellcast_Shoot', 2.4);
  }

  /** 切换武器外观：只换手持模型，不影响伤害/弹道逻辑 */
  setWeapon(id: WeaponVisual) {
    this.currentWeapon = id;
    for (const key of Object.keys(this.weaponNodes) as WeaponVisual[]) {
      const node = this.weaponNodes[key];
      if (node) node.visible = key === id;
    }
  }

  /** 枪口世界坐标（用于发射子弹，三把武器共用同一个手部挂点） */
  muzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    if (!this.handSlot) return out.copy(this.group.position);
    this.handSlot.updateWorldMatrix(true, false);
    return out.set(0, 0.1, -0.35).applyMatrix4(this.handSlot.matrixWorld);
  }

  constructor(private planet: Planet) {
    this.group.add(this.body);
    this.shadow = blobShadow(1.7);
    this.group.add(this.shadow);
    this.loadModel();
  }

  private loadModel() {
    gltfLoader.load(
      mageUrl,
      (gltf) => {
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = size.y > 0 ? TARGET_HEIGHT / size.y : 1;
        root.scale.setScalar(scale);
        // KayKit 骨骼模型自身朝向是本地 +Z（膝盖/肘部 IK 目标点骨骼数据可验证），
        // 而 syncTransform()/sphere.ts 的 orient() 统一约定「正面是 -Z」（和图腾/
        // 宝箱等纯程序化模型共用这套约定），两者正反 180°，这里转回来修正朝向。
        root.rotation.y = Math.PI;
        const box2 = new THREE.Box3().setFromObject(root);
        root.position.y -= box2.min.y;

        root.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if ((mesh as any).isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        this.body.add(root);

        // GLTFLoader 会把节点名里的 . : / [] 等保留字符清洗掉（点号是动画轨道
        // 路径分隔符），模型里的 "handslot.r" 加载进来后实际叫 "handslotr"。
        this.handSlot = root.getObjectByName('handslotr') ?? null;

        const mixer = new THREE.AnimationMixer(root);
        this.mixer = mixer;
        for (const clip of gltf.animations) {
          const action = mixer.clipAction(clip);
          action.enabled = true;
          this.actions.set(clip.name, action);
        }
        // 所有动作一次性 play()，之后只通过 effectiveWeight / crossFadeTo 控制
        // 混合比例——这是 three.js 官方 crossfade 示例推荐的写法，比临时
        // play()/stop() 更不容易出现"动作卡在中间一帧"的问题。
        for (const [name, action] of this.actions) {
          action.setEffectiveWeight(name === 'Idle' ? 1 : 0);
          action.play();
        }
        this.currentLoop = 'Idle';

        mixer.addEventListener('finished', (e) => {
          const current = this.oneShot;
          if (!current || (e as any).action !== current.action) return;
          this.oneShot = null;
          const resume = this.actions.get(current.resumeName);
          if (!resume) return;
          resume.reset();
          resume.setEffectiveTimeScale(1);
          resume.setEffectiveWeight(1);
          resume.play();
          current.action.crossFadeTo(resume, 0.1, false);
        });

        this.loadWeapons();
      },
      undefined,
      (err) => console.error('[Player] 模型加载失败', err),
    );
  }

  private loadWeapons() {
    (Object.keys(WEAPON_MODEL) as WeaponVisual[]).forEach((id) => {
      gltfLoader.load(
        WEAPON_MODEL[id],
        (gltf) => {
          const obj = gltf.scene;
          obj.visible = id === this.currentWeapon;
          obj.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if ((mesh as any).isMesh) {
              mesh.castShadow = true;
            }
          });
          if (this.handSlot) this.handSlot.add(obj);
          else this.body.add(obj); // 极端情况下手部挂点没找到，退化成挂在身体根节点，至少不丢模型
          this.weaponNodes[id] = obj;
        },
        undefined,
        (err) => console.error(`[Player] 武器模型加载失败: ${id}`, err),
      );
    });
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
    // 阴影贴地要用当前帧刚更新好的 group 世界矩阵，所以放在 syncTransform() 之后
    conformShadowToTerrain(this.shadow, (d) => this.planet.heightAt(d));
  }

  /** 淡入目标循环状态，淡出当前循环状态；状态相同则跳过 */
  private crossTo(name: string, duration = CROSSFADE) {
    if (this.currentLoop === name) return;
    const next = this.actions.get(name);
    const prev = this.actions.get(this.currentLoop);
    if (!next) return;
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();
    if (prev) prev.crossFadeTo(next, duration, false);
    this.currentLoop = name;
  }

  /**
   * 按当前帧的实际位移速度动态缩放循环动作的播放倍速，让脚步节奏跟位移同步。
   * crossTo() 只在「切换状态那一帧」把倍速重置成 1，之后哪怕原地停留在同一个
   * 循环状态（Walking_A/Running_A），this.speed 也会因为 speedMul（升级）/
   * terrainMul（沼泽等减速地形）/ sprint 持续变化——不逐帧同步就会出现角色
   * 位移变慢/变快但脚步还按固定节奏播放，看起来像在滑步。refSpeed 是该循环
   * 动作「原速播放（timeScale=1）时视觉上不打滑」对应的位移速度基准。
   */
  private syncLoopTimeScale(refSpeed: number, gait = 1) {
    const action = this.actions.get(this.currentLoop);
    if (!action || refSpeed <= 0) return;
    // 下限原先是 0.5：虚拟摇杆没推到底（mag<1）、贴墙滑动按偏转角打折（最低到
    // cos(90°)=0）、涉水/减速地形叠加升级面板时，真实比值经常会落到 0.5 以下——
    // 一旦被下限顶住，脚步会比实际位移明显更快，这正是「移动变慢了但还在滑步」
    // 的根源。下调到 0.15，只在速度已经逼近 Idle 切换阈值（0.2）时才会贴地板，
    // 那个区间肉眼基本看不出来，但覆盖了绝大多数会被用户感知到的减速场景。
    // gait（WALK_GAIT_BOOST/RUN_GAIT_BOOST）在「脚比地面移动快」方向上叠加，
    // 只会让步子更密更急促，不改变这里本来就调好的防滑步基准。
    const scale = THREE.MathUtils.clamp((this.speed / refSpeed) * gait, 0.15, 2.2);
    action.setEffectiveTimeScale(scale);
  }

  /** 播放一次性动作（施法/落地），播完后自动淡回 resumeName 对应的常规循环 */
  private playOneShot(name: string, timeScale = 1) {
    const action = this.actions.get(name);
    const prev = this.actions.get(this.currentLoop);
    if (!action || !this.mixer) return;
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = timeScale;
    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(1);
    action.play();
    if (prev) prev.crossFadeTo(action, 0.08, false);
    this.oneShot = { action, resumeName: this.currentLoop };
  }

  private animate(dt: number) {
    if (!this.mixer) return;
    this.mixer.update(dt);

    if (!this.oneShot) {
      const justLanded = !this.wasGrounded && this.grounded;
      if (justLanded) {
        this.playOneShot('Jump_Land', 1.2);
      } else if (this.dashing) {
        this.crossTo('Dodge_Forward', 0.08);
      } else if (!this.grounded) {
        this.crossTo('Jump_Idle', 0.12);
      } else if (this.speed > RUN_SPEED_THRESHOLD) {
        this.crossTo('Running_A');
        this.syncLoopTimeScale(RUN_ANIM_REF_SPEED, RUN_GAIT_BOOST);
      } else if (this.speed > 0.2) {
        this.crossTo('Walking_A');
        this.syncLoopTimeScale(WALK_ANIM_REF_SPEED, WALK_GAIT_BOOST);
      } else {
        this.crossTo('Idle', 0.2);
      }
    }
    this.wasGrounded = this.grounded;

    // 阴影留在地面上，起跳时变小（与旧实现一致，和骨骼动画解耦）
    const air = Math.max(0, this.height - this.planet.heightAt(this.dir));
    this.shadow.position.y = 0.12 - air;
    this.shadow.scale.setScalar(1.7 / (1 + air * 0.15));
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
