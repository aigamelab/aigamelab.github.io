import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { blobShadow } from './fx';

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
  /** 骨骼动画：模型异步加载完成前为 null */
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  /** 当前常规循环动作名 */
  currentLoop: string;
  /** 正在播放的一次性动作（攻击/受击/死亡），非空时动画层暂停常规状态切换 */
  oneShot: { action: THREE.AnimationAction; resumeName: string } | null;
  /** 脚下阴影（几何逐实例 clone，贴地用，见 conformShadowToTerrain） */
  shadow: THREE.Mesh;
}

/** 设置全部材质的自发光（受击泛白 / 精英怪金光） */
export function setGlow(e: Enemy, v: number | 'elite') {
  for (const m of e.mats) {
    if (v === 'elite') m.emissive.setHex(0x331a00);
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
  } else if (e.kind === 'boss' && changed && e.prevState === 2 && e.state === 0) {
    // 冲锋结束 → 放射毒液：用双手重击动作演出这记「收尾一击」
    playEnemyOneShot(e, '2H_Melee_Attack_Chop', 'Walking_A', 1.3);
  }

  if (!e.oneShot) {
    let loop: string;
    switch (e.kind) {
      case 'spitter':
        loop = e.state === 1 ? 'Idle' : 'Walking_A';
        break;
      case 'boss':
        loop = e.state === 2 ? 'Running_A' : e.state === 1 ? 'Idle' : 'Walking_A';
        break;
      case 'boar':
        loop = e.state === 1 || e.state === 3 ? 'Idle' : 'Running_A';
        break;
      case 'beetle':
        loop = 'Walking_A';
        break;
      default:
        loop = 'Running_A';
    }
    crossToEnemy(e, loop);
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
  loadTemplate(KIND_MODEL[e.kind])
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

      const weapons = KIND_WEAPON[e.kind];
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
  if (kind === 'boar') {
    // 冲锋预警：沿正前方（-z）铺一条红色地面条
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
