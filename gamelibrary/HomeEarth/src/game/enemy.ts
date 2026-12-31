import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { blobShadow } from './fx';
import type { Totem } from './totem';

// 模型统一走 ES import（配合 vite.config.ts 的 assetsInlineLimit 内联成 base64），
// 和 player.ts 的武器/角色加载方式保持一致。
import minionUrl from '../assets/models/characters/Skeleton_Minion.glb?url';
import warriorUrl from '../assets/models/characters/Skeleton_Warrior.glb?url';
import rogueUrl from '../assets/models/characters/Skeleton_Rogue.glb?url';
import mageUrl from '../assets/models/characters/Skeleton_Mage.glb?url';

// 武器挂件：战士（beetle/boss）剑+盾，盗贼（moth/boar）弓/匕首，跟 player.ts
// 给法师挂法杖是同一套做法——挂到模型自带的 handslot.l / handslot.r 骨骼上。
import swordAUrl from '../assets/models/weapons/sword_A.glb?url';
import swordCUrl from '../assets/models/weapons/sword_C.glb?url';
import shieldAUrl from '../assets/models/weapons/shield_A.glb?url';
import shieldCUrl from '../assets/models/weapons/shield_C.glb?url';
import daggerBUrl from '../assets/models/weapons/dagger_B.glb?url';
import bowAUrl from '../assets/models/weapons/bow_A_withString.glb?url';

export type Kind = 'bug' | 'beetle' | 'moth' | 'spitter' | 'boss' | 'boar';

export const KINDS: Record<Kind, { hp: number; speed: number; radius: number; dmg: number; xp: number; scale: number; color: number; turn: number }> = {
  bug: { hp: 17, speed: 3.4, radius: 1.1, dmg: 6, xp: 1, scale: 0.95, color: 0x7a52d6, turn: 4.5 },
  beetle: { hp: 68, speed: 2.1, radius: 1.8, dmg: 12, xp: 4, scale: 1.55, color: 0xcf6a2c, turn: 1.6 },
  moth: { hp: 10, speed: 5.4, radius: 0.9, dmg: 6, xp: 2, scale: 0.85, color: 0x4fb8e8, turn: 6 },
  spitter: { hp: 24, speed: 3.0, radius: 1.1, dmg: 7, xp: 3, scale: 1.05, color: 0x3ddc6e, turn: 3.2 },
  boar: { hp: 58, speed: 2.8, radius: 1.5, dmg: 14, xp: 4, scale: 1.35, color: 0xb33a2e, turn: 2.4 },
  boss: { hp: 1600, speed: 2.3, radius: 3.4, dmg: 22, xp: 40, scale: 2.8, color: 0x5c1030, turn: 1.2 },
};

/**
 * 6 种怪 → 4 套骨骼角色（KayKit Skeletons）复用映射：
 * bug=杂兵用 Minion；moth/boar 共用 Rogue（轻快/冲撞都靠它的速度感）；
 * spitter 天然对应法师的施法动作；beetle/boss 共用 Warrior（厚重装甲感）。
 * 同一套模型在不同 kind/精英/Boss 之间只靠缩放和染色区分，互不冲突
 * （材质是每只怪独立克隆的，不会串色）。
 */
const KIND_MODEL: Record<Kind, string> = {
  bug: minionUrl,
  moth: rogueUrl,
  spitter: mageUrl,
  boar: rogueUrl,
  beetle: warriorUrl,
  boss: warriorUrl,
};

/**
 * 按角色定位挂手部武器：战士（beetle/boss）剑+盾，盗贼（moth 轻灵用弓、
 * boar 冲撞用匕首）。bug（杂兵）和 spitter（法师既有法杖造型太抢戏）不挂，
 * 维持空手，和 KIND_MODEL 共用同一套 handslot.l/handslot.r 挂点体系。
 */
const KIND_WEAPON: Partial<Record<Kind, { r?: string; l?: string }>> = {
  beetle: { r: swordAUrl, l: shieldAUrl },
  boss: { r: swordCUrl, l: shieldCUrl },
  moth: { r: bowAUrl },
  boar: { r: daggerBUrl },
};

/**
 * Boss 三种形态各自的模型/武器，按 e.form（0/1/2）索引，不新增模型资源：
 * 形态0·冲锋者 沿用战士+剑盾；形态1·召唤者复用法师造型（法杖本体自带，不再额外挂件）；
 * 形态2·践踏者复用盗贼+匕首。KIND_MODEL/KIND_WEAPON 里 boss 的那一项作为形态0的取值来源。
 */
const BOSS_FORM_MODEL: string[] = [warriorUrl, mageUrl, rogueUrl];
const BOSS_FORM_WEAPON: (({ r?: string; l?: string }) | undefined)[] = [{ r: swordCUrl, l: shieldCUrl }, undefined, { r: daggerBUrl }];

/** 怪物站立高度基准（比玩家的 3.4 矮一点，和玩家拉开一点体型差） */
const BASE_HEIGHT = 3.0;

export interface Enemy {
  kind: Kind;
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  dmg: number;
  xp: number;
  group: THREE.Group;
  inner: THREE.Group;
  /** 主体材质（精英怪变色 / 季节染色用，模型加载完成前是占位材质） */
  mat: THREE.MeshStandardMaterial;
  /** 所有会受击泛白的材质 */
  mats: THREE.MeshStandardMaterial[];
  flash: number;
  knock: number;
  phase: number;
  orbCd: number;
  /** 绕行/摆动方向 ±1：bug 挨打后甩到另一侧，moth 周期性翻转做折线闪避 */
  side: number;
  elite: boolean;
  squash: number;
  /** 技能计时 / 状态机：0 常态 1 前摇 2 冲锋 */
  cd: number;
  state: number;
  st: number;
  /** 上一帧的 state，用于在动画层检测状态切换的瞬间 */
  prevState: number;
  /** 地面高度（用于涉水减速） */
  gh: number;
  wet: boolean;
  /** 冲锋前的地面预警条 */
  tele?: THREE.Mesh;
  /** 本体原始色（夜晚变暗时用来还原） */
  baseColor: number;
  /** 当前所处位置的日照程度 0(暗面)..1(亮面) */
  lit: number;
  /** 转身速率（弧度/秒的近似系数）：越重的怪越慢，绕背才有效 */
  turn: number;
  /** 本帧是否刚挨了一下打（由 game.ts 的 damage() 置位），驱动 Hit_A 一次性动作 */
  hitPulse: boolean;
  /** Boss 专属形态：0=冲锋者 1=召唤者 2=践踏者，同时驱动模型/武器选择与 ai() 的状态机分支；
   *  非 boss 恒为 0。终局 Boss 会在残血过半时把它从 2 改写成 0，表现为阶段切换 */
  form: number;
  /** Boss 专属第二条冷却：目前只有召唤者（form 1）用，e.cd 管召唤节奏，这个管吐毒节奏 */
  cd2: number;
  /** 由召唤者 Boss 召出的杂兵标记，驱动 setGlow 的专属染色，提醒玩家这不是该优先打的目标 */
  summoned: boolean;
  /** 2026-12（P1 风险守卫）：超频神器刷新时附带生成的护卫才会写这个字段，指回它所
   *  守卫的图腾；game.ts 的 reap() 靠它给对应图腾的 guardsLeft 计数，清光后自动解锁。
   *  普通敌人恒为 undefined。 */
  guardOf?: Totem;
  /** 终局 Boss 专属：残血过半触发阶段切换后置位，保证狂暴只触发一次 */
  enraged: boolean;
  /** 骨骼动画：模型异步加载完成前为 null */
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  /** 当前常规循环动作名 */
  currentLoop: string;
  /** 正在播放的一次性动作（攻击/受击/死亡），非空时动画层暂停常规状态切换 */
  oneShot: { action: THREE.AnimationAction; resumeName: string } | null;
  /** 脚下阴影（几何逐实例 clone，贴地用，见 conformShadowToTerrain） */
  shadow: THREE.Mesh;
  /** 本帧沿切平面的实际线速度（由 game.ts 的 enemyStep() 按 mv/strafe 合速度 ×
   *  spd × 减速系数算出），驱动 animateEnemy() 里 Walking_A/Running_A 的播放倍速，
   *  避免冲锋/减速（slow、涉水、受击硬直）时位移和脚步节奏对不上看起来在滑步 */
  moveSpd: number;
}

/** 设置全部材质的自发光（受击泛白 / 精英怪金光 / 召唤物的专属紫光） */
export function setGlow(e: Enemy, v: number | 'elite' | 'summoned') {
  for (const m of e.mats) {
    if (v === 'elite') m.emissive.setHex(0x331a00);
    else if (v === 'summoned') m.emissive.setHex(0x3a0a4a);
    else m.emissive.setScalar(v);
  }
}

// ─────────────────────────── 骨骼模型加载 + 克隆 ───────────────────────────
interface Template {
  /** 原始加载出来的场景根节点，始终不挂进任何活跃场景，仅作为克隆源 */
  scene: THREE.Object3D;
  anims: THREE.AnimationClip[];
  /** 把模型缩放到 BASE_HEIGHT 高度所需的缩放系数 */
  scale: number;
}

const gltfLoader = new GLTFLoader();
const templates = new Map<string, Promise<Template>>();

function loadTemplate(url: string): Promise<Template> {
  let p = templates.get(url);
  if (p) return p;
  p = new Promise<Template>((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = size.y > 0 ? BASE_HEIGHT / size.y : 1;
        resolve({ scene: root, anims: gltf.animations, scale });
      },
      undefined,
      (err) => reject(err),
    );
  });
  templates.set(url, p);
  return p;
}

// 武器是刚体网格（无骨骼绑定），不需要走 SkeletonUtils.clone，直接缓存
// gltf.scene 作为克隆源，每只怪挂载时 clone(true) 一份普通 Object3D 即可。
const weaponTemplates = new Map<string, Promise<THREE.Object3D>>();

function loadWeaponTemplate(url: string): Promise<THREE.Object3D> {
  let p = weaponTemplates.get(url);
  if (p) return p;
  p = new Promise<THREE.Object3D>((resolve, reject) => {
    gltfLoader.load(url, (gltf) => resolve(gltf.scene), undefined, (err) => reject(err));
  });
  weaponTemplates.set(url, p);
  return p;
}

/** 把武器模型挂到指定手部骨骼上；加载完成时敌人已死亡/移除则跳过 */
function attachWeapon(e: Enemy, handBone: THREE.Object3D | undefined, url: string) {
  if (!handBone) return;
  loadWeaponTemplate(url)
    .then((tpl) => {
      if (e.hp <= 0 || !e.group.parent) return;
      const obj = tpl.clone(true);
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if ((mesh as any).isMesh) mesh.castShadow = true;
      });
      handBone.add(obj);
    })
    .catch((err) => console.error('[Enemy] 武器模型加载失败', e.kind, url, err));
}

/** 淡入目标循环动作，淡出当前循环动作；状态相同则跳过（同 player.ts 的 crossTo） */
function crossToEnemy(e: Enemy, name: string, duration = 0.15) {
  if (e.currentLoop === name) return;
  const next = e.actions.get(name);
  const prev = e.actions.get(e.currentLoop);
  if (!next) return;
  next.reset();
  next.setEffectiveTimeScale(1);
  next.setEffectiveWeight(1);
  next.play();
  if (prev) prev.crossFadeTo(next, duration, false);
  e.currentLoop = name;
}

/** 播放一次性动作，播完后淡回 resumeName 对应的循环（同 player.ts 的 playOneShot） */
function playEnemyOneShot(e: Enemy, name: string, resumeName: string, timeScale = 1) {
  const action = e.actions.get(name);
  const prev = e.actions.get(e.currentLoop);
  if (!action || !e.mixer) return;
  action.reset();
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.timeScale = timeScale;
  action.setEffectiveTimeScale(timeScale);
  action.setEffectiveWeight(1);
  action.play();
  if (prev) prev.crossFadeTo(action, 0.08, false);
  e.oneShot = { action, resumeName };
}

/**
 * 每帧驱动敌人的骨骼动画状态机，由 game.ts 的 syncEnemy() 调用。
 * 只读 kind/state/hitPulse 等既有字段，不改动 game.ts 里的战斗状态机本身——
 * 特殊状态机（蓄力吐毒/冲锋预警/冲锋）仍然完全由 game.ts 的 ai() 驱动，
 * 这里只负责把那套状态「翻译」成该播哪个动作。
 */
export function animateEnemy(e: Enemy, dt: number) {
  if (!e.mixer) return;
  e.mixer.update(dt);
  if (e.hp <= 0) {
    e.prevState = e.state;
    return;
  }

  if (e.hitPulse) {
    e.hitPulse = false;
    if (e.state === 0 && !e.oneShot) playEnemyOneShot(e, 'Hit_A', e.currentLoop, 1.3);
  }

  const changed = e.state !== e.prevState;
  if (e.kind === 'spitter' && e.state === 1 && changed) {
    // 蓄力吐毒：用施法动作演出蓄力
    playEnemyOneShot(e, 'Spellcast_Shoot', 'Idle', 1.0);
  } else if (e.kind === 'boar' && e.state === 2 && changed) {
    // 冲锋起步：用前扑动作演出突进的一瞬，随后淡入奔跑循环
    playEnemyOneShot(e, 'Dodge_Forward', 'Running_A', 1.0);
  } else if (e.kind === 'boss' && e.form === 0 && changed && e.prevState === 2 && e.state === 0) {
    // 形态0·冲锋者：冲锋结束 → 放射毒液，用双手重击动作演出这记「收尾一击」
    playEnemyOneShot(e, '2H_Melee_Attack_Chop', 'Walking_A', 1.3);
  } else if (e.kind === 'boss' && e.form === 1 && e.state === 1 && changed) {
    // 形态1·召唤者：三连吐毒前摇，复用法师施法动作
    playEnemyOneShot(e, 'Spellcast_Shoot', 'Idle', 1.0);
  } else if (e.kind === 'boss' && e.form === 2 && e.state === 3 && changed) {
    // 形态2·践踏者：砸地后的僵直，复用受击动作演出「这一下砸太狠自己也晃了一下」
    playEnemyOneShot(e, 'Hit_A', 'Idle', 0.8);
  } else if (e.kind === 'beetle' && e.state === 2 && changed) {
    // 顶盾蓄力结束 → 冲撞起步：复用前扑动作演出这记直线冲撞的突进瞬间
    playEnemyOneShot(e, 'Dodge_Forward', 'Running_A', 1.0);
  } else if (e.kind === 'beetle' && e.state === 3 && changed) {
    // 撞空僵直：复用受击动作演出「这记冲撞被自己闪了腰」
    playEnemyOneShot(e, 'Hit_A', 'Idle', 0.8);
  }

  if (!e.oneShot) {
    let loop: string;
    switch (e.kind) {
      case 'spitter':
        loop = e.state === 1 ? 'Idle' : 'Walking_A';
        break;
      case 'boss':
        if (e.form === 1) loop = e.state === 1 ? 'Idle' : 'Walking_A';
        else if (e.form === 2) loop = e.state === 1 || e.state === 3 ? 'Idle' : 'Walking_A';
        else loop = e.state === 2 ? 'Running_A' : e.state === 1 ? 'Idle' : 'Walking_A';
        break;
      case 'boar':
        loop = e.state === 1 || e.state === 3 ? 'Idle' : 'Running_A';
        break;
      case 'beetle':
        // 蓄力/僵直都站桩不前，冲撞瞬间切到奔跑循环，其余时间维持顶盾行走
        loop = e.state === 2 ? 'Running_A' : e.state === 1 || e.state === 3 ? 'Idle' : 'Walking_A';
        break;
      default:
        loop = 'Running_A';
    }
    crossToEnemy(e, loop);
    // 位移类循环动作要按本帧实际线速度动态缩放播放倍速：crossToEnemy() 只在
    // 「切换循环那一帧」把倍速重置成 1，之后哪怕一直停在同一个循环里，
    // e.moveSpd 也会因为冲锋提速（mv 远大于 1）、slow/涉水/受击硬直减速持续变化——
    // 不逐帧同步就会出现冲锋时脚下看起来在滑、被减速时脚步却还按正常节奏迈，
    // 这正是 player.ts 的 syncLoopTimeScale 在敌人这边一直缺失的同款问题。
    if ((loop === 'Walking_A' || loop === 'Running_A') && e.speed > 0) {
      const action = e.actions.get(e.currentLoop);
      // 下限同 player.ts 的 syncLoopTimeScale：减速/涉水/受击硬直叠加后比值经常
      // 落到 0.5 以下，顶住下限会让脚步明显比实际位移快，看起来在滑步
      if (action) action.setEffectiveTimeScale(THREE.MathUtils.clamp(e.moveSpd / e.speed, 0.15, 2.2));
    }
  }
  e.prevState = e.state;
}

/** 击杀结算时调用：停掉其它动作，播一次死亡动作并定格（敌人马上会被飞出+缩小+移除） */
export function killEnemyAnim(e: Enemy) {
  if (!e.mixer) return;
  const action = e.actions.get('Death_A');
  if (!action) return;
  for (const a of e.actions.values()) a.stop();
  action.reset();
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.setEffectiveWeight(1);
  action.play();
  e.oneShot = { action, resumeName: 'Death_A' };
}

/**
 * 异步把骨骼模型挂到敌人身上：spawn() 先同步建好 group/占位材质，
 * 这个函数随后把真正的模型/材质/动画补上去。模型没加载完的这一小段时间
 * 敌人只显示脚下的影子，和 player.ts 里角色模型的异步加载是同一套取舍。
 */
export function attachEnemyModel(e: Enemy) {
  const modelUrl = e.kind === 'boss' ? BOSS_FORM_MODEL[e.form] : KIND_MODEL[e.kind];
  loadTemplate(modelUrl)
    .then((tpl) => {
      // 模型还没加载完敌人就已经死亡/被移出场景：不用再挂了
      if (e.hp <= 0 || !e.group.parent) return;

      const root = SkeletonUtils.clone(tpl.scene) as THREE.Object3D;
      root.scale.setScalar(tpl.scale);
      // 同 player.ts：KayKit 骨骼模型本地正面是 +Z，和 orient() 约定的 -Z 相反，
      // 转回来修正朝向，否则敌人也会一直背对着移动方向走。
      root.rotation.y = Math.PI;
      const box = new THREE.Box3().setFromObject(root);
      root.position.y -= box.min.y;

      // 同一个源材质会被多个 mesh 引用（共享贴图atlas），按源材质去重克隆，
      // 保证「染色」只需要改一份材质就能同步到全身，不会半身变色半身不变
      const matCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!(mesh as any).isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const src = mesh.material as THREE.MeshStandardMaterial;
        let cloned = matCache.get(src);
        if (!cloned) {
          cloned = src.clone();
          matCache.set(src, cloned);
        }
        mesh.material = cloned;
      });
      const mats = [...matCache.values()];
      const mainMat = mats.find((m) => m.name !== 'Glow') ?? mats[0];

      e.mats.forEach((m) => m.dispose()); // 丢弃占位材质
      e.mats = mats;
      e.mat = mainMat;
      e.mat.color.setHex(e.baseColor);
      e.inner.add(root);

      const weapons = e.kind === 'boss' ? BOSS_FORM_WEAPON[e.form] : KIND_WEAPON[e.kind];
      if (weapons) {
        // GLTFLoader 会清洗节点名里的 . : / []（点号是动画轨道路径分隔符），
        // 模型里的 "handslot.r/.l" 加载进来后实际叫 "handslotr/l"，同 player.ts。
        const handR = root.getObjectByName('handslotr');
        const handL = root.getObjectByName('handslotl');
        if (weapons.r) attachWeapon(e, handR, weapons.r);
        if (weapons.l) attachWeapon(e, handL, weapons.l);
      }

      const mixer = new THREE.AnimationMixer(root);
      e.mixer = mixer;
      for (const clip of tpl.anims) {
        const action = mixer.clipAction(clip);
        action.enabled = true;
        action.setEffectiveWeight(clip.name === 'Idle' ? 1 : 0);
        action.play();
        e.actions.set(clip.name, action);
      }
      e.currentLoop = 'Idle';

      mixer.addEventListener('finished', (ev) => {
        const cur = e.oneShot;
        if (!cur || (ev as any).action !== cur.action) return;
        e.oneShot = null;
        const resume = e.actions.get(cur.resumeName);
        if (!resume) return;
        resume.reset();
        resume.setEffectiveTimeScale(1);
        resume.setEffectiveWeight(1);
        resume.play();
        cur.action.crossFadeTo(resume, 0.1, false);
        e.currentLoop = cur.resumeName;
      });
    })
    .catch((err) => console.error('[Enemy] 模型加载失败', e.kind, err));
}

export function buildEnemy(kind: Kind): Pick<Enemy, 'group' | 'inner' | 'mat' | 'mats' | 'tele' | 'mixer' | 'actions' | 'currentLoop' | 'oneShot' | 'prevState' | 'shadow'> {
  const def = KINDS[kind];
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  group.scale.setScalar(def.scale);
  const shadow = blobShadow((def.radius * 1.1) / def.scale);
  group.add(shadow);

  // 占位材质：模型异步加载完成前，spawn() 里的精英染色 / 每帧的季节染色都先作用在它身上
  const placeholder = new THREE.MeshStandardMaterial({ color: def.color });

  let tele: THREE.Mesh | undefined;
  if (kind === 'boar' || kind === 'boss') {
    // 冲锋/践踏预警：boar 用正前方的长条，boss 形态2（践踏者）改用原地圆盘（见 updateStompTele），
    // 形态0/1 的 boss 不会把它设为可见，geometry 在 ai() 真正用到时才按需重建
    tele = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0xff3a3a, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      })
    );
    tele.visible = false;
    tele.frustumCulled = false;
    tele.renderOrder = 2;
    group.add(tele);
  }
  return { group, inner, mat: placeholder, mats: [placeholder], tele, mixer: null, actions: new Map(), currentLoop: 'Idle', oneShot: null, prevState: 0, shadow };
}
