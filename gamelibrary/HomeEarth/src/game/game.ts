import * as THREE from 'three';
import { Planet, PLANET_R, type TerrainEntryId } from '../planet/terrain';
import { Player, DASH_COOLDOWN } from '../player/player';
import { rotateAlong, tangentToward, orient, dist, randomTangent } from './sphere';
import { smoothstep } from '../noise';
import { InstPool, Particles, blobShadow, conformShadowToTerrain, crystalGeometry, heartGeometry } from './fx';
import { Drape } from './drape';
import { load, save } from '../storage';
import { Enemy, Kind, KINDS, buildEnemy, setGlow, attachEnemyModel, animateEnemy, killEnemyAnim } from './enemy';
import { sfx } from './sfx';
import {
  Totem, TotemKind, TOTEM_DEF, TOTEM_DURATION, TOTEM_RADIUS, MERIDIAN_REACH,
  OVERCLOCK_KINDS, OVERCLOCK_VIGNETTE, MYSTERY_COLOR, MYSTERY_CSS,
  buildTotem, makeBeacon, buildMysteryBeacon,
} from './totem';
import type { Weather } from '../weather';

const R = PLANET_R;
// 2026-12：星球半径翻倍（26→52），子弹飞行速度同步翻倍，保持「子弹实际能飞多远」
// 和锁定射程（下方 best 的 15/24/26→30/48/52）的比例不变。
const BULLET_SPEED = 92;
/** 超频神器种类池：P0 传说抽奖、P2 谜团信标都从这里随机抽一个 */
const OVERCLOCK_POOL: TotemKind[] = ['stasis', 'chainbolt', 'crimson'];
/** 四季：每季多少秒，4 季撑完一整年（春夏秋冬）才会解锁终局 Boss */
export const SEASON_LEN = 95;
export const SEASON_NAMES = ['春', '夏', '秋', '冬'] as const;
/**
 * 四季徽章的实战加成（2026-12 新增）。
 * 徽章此前只是记分板：撑过一季除了听个响没有任何收益，等于把「活下来」当成理所当然。
 * 现在每枚徽章对应一项手感：伤害 / 生命 / 射速 / 拾取，四季刚好各占一项，
 * 满 4 枚 = 伤害 +32%、生命 +60、射速 +24%、拾取 +60%。
 * 全部数值只写在这里：改平衡只动这个对象，别再散落到各处。
 */
export const BADGE_BONUS = { dmg: 0.08, hp: 15, rate: 0.06, pick: 0.15 };
/** 伤害/射速/拾取用「读取时倍率」而不是改 s.xxx：保证 4 枚是加算 +32%，不会变成 1.08⁴ = +36% */
const BADGE_DMG_MUL = (n: number) => 1 + BADGE_BONUS.dmg * n;
const BADGE_RATE_MUL = (n: number) => 1 + BADGE_BONUS.rate * n;
const BADGE_PICK_MUL = (n: number) => 1 + BADGE_BONUS.pick * n;
/** 怪物的季节性配色：复用夜晚变暗同一条 baseColor 调色管线，轻度叠一层季节色相 */
const SEASON_MOB_TINT = [
  new THREE.Color(0x8fe07a),
  new THREE.Color(0xffcf6a),
  new THREE.Color(0xe0803a),
  new THREE.Color(0x9fc6f0),
];
/** 换季 Toast 配色，和上面的怪物季节色同源，一眼能对上当前是哪一季 */
const SEASON_TOAST_CSS = ['#5cb85c', '#d9a23a', '#d9772e', '#4a7fc0'];
/**
 * 冲刺的「擦身闪避」：冲刺本身不再白送无敌，只有从威胁身边擦过去才兑换成 i-frame。
 * 距离是世界单位；安心冲（不贴怪）仍然位移快，但换不到无敌。
 */
const GRAZE_ENEMY = 2.4;
const GRAZE_SPIT = 1.7;
/** 擦到一下的无敌时长，最多叠到 3 下 */
const GRAZE_IFRAME = 0.3;
/** 擦身返还的冲刺冷却（秒）：贴脸冲是赚的，远距离冲是纯亏的 */
const GRAZE_REFUND = 0.9;

interface Bullet {
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  life: number;
  dmg: number;
  crit: boolean;
  pierce: number;
  hit: Set<Enemy>;
  dead: boolean;
  /** 0 普通弹丸 1 抛物线炸弹 */
  kind: number;
  life0: number;
}

interface Gem {
  age: number;
  col: number;
  dir: THREE.Vector3;
  h: number;
  heart: boolean;
  val: number;
  phase: number;
  fly: boolean;
}

export interface Stats {
  dmg: number;
  interval: number;
  bullets: number;
  pierce: number;
  splash: number;
  orbs: number;
  speed: number;
  maxHp: number;
  pick: number;
  crit: number;
  regen: number;
  homing: number;
  nova: number;
  vamp: number;
  range: number;
}

/** 本局天敌主题：决定刷什么敌人、缺什么就会卡住 */
export type ThemeId = 'burn' | 'shell' | 'rot';

/**
 * 每局抽一个主题，全场只有这一个天敌。
 * 好处是玩家只需要记住「这一局怕什么」，而不是背一张元素表。
 */
export const THEMES: Record<ThemeId, { name: string; css: string; kind: Kind; told: string; what: string }> = {
  burn: {
    name: '野火', css: '#e8452c', kind: 'moth',
    told: '本局天敌：野火飞蛾 · 处于燃烧时减伤，捡「水囊」浇灭它',
    what: '燃烧的敌人被浇灭后才会掉血',
  },
  shell: {
    name: '硬壳', css: '#b0703a', kind: 'beetle',
    told: '本局天敌：硬壳甲虫 · 正面打不动，捡「碎甲锤」或绕到背后',
    what: '装甲怪正面减伤 40%',
  },
  rot: {
    name: '腐毒', css: '#7ccf5a', kind: 'spitter',
    told: '本局天敌：腐毒喷吐者 · 满地毒池，捡「解毒面罩」才敢踩进去',
    what: '毒池每秒 7 点，没有面罩只能绕',
  },
};

/**
 * 主题强度（themeIntensity）跨过 0.5 / 1.0 两个阈值时各弹一次播报，
 * 让玩家感知到「这局的天敌在场上真的会变本加厉」，不是开局认完怂就一成不变。
 */
const THEME_ESCALATE: Record<ThemeId, { mid: string; full: string }> = {
  burn: { mid: '野火开始蔓延：飞蛾死后会留下一小片灼烧余烬', full: '野火全面蔓延：飞蛾更密集、吐火更勤' },
  shell: { mid: '硬壳开始成群：甲虫冲撞更快，僵直窗口也更短', full: '硬壳全面武装：甲虫能二连冲，一步慢就要再吃一下' },
  rot: { mid: '腐毒开始扩散：毒池会向外蔓延，别在原地纠结', full: '腐毒彻底失控：喷吐者三连发，毒池疯狂扩张' },
};

/**
 * 星球地形词条（支柱 E）：和天敌主题并列但维度独立——主题管「怕什么敌人」，
 * 词条管「这颗星球难走在哪」。首局固定无词条，从第 1 次「前往下一星球」起随机抽 1 个。
 * 具体生成参数改写在 planet/terrain.ts 的 TERRAIN_ENTRY_GEN，这里只管叙事 + 玩法数值联动。
 */
export const TERRAIN_ENTRIES: Record<TerrainEntryId, { name: string; css: string; told: string; what: string }> = {
  island: {
    name: '群岛', css: '#2f84d8',
    told: '本星球地形：群岛 · 陆地破碎成岛链，涉水是常态——水里捡东西范围 +30%，但照样会被拖慢',
    what: '涉水拾取范围 ×1.3',
  },
  highland: {
    name: '高地', css: '#b0703a',
    told: '本星球地形：高地 · 地势陡峭，高地射程 +45%——但喷吐者站上去也打得更远',
    what: '高地射程 +45%，喷吐者高地索敌/维持距离同步延长',
  },
  barren: {
    name: '荒芜', css: '#8fbf5a',
    told: '本星球地形：荒芜 · 植被稀疏、地表开阔，全程移速 +8%',
    what: '全局移速 ×1.08',
  },
  overgrown: {
    name: '密林', css: '#3c6b32',
    told: '本星球地形：密林 · 森林大幅扩张，通道变窄变绕，拾取范围 -15%',
    what: '拾取范围 ×0.85',
  },
};

/** 升级卡的类型：每条卡必须归入一类，stat 类不许超过池子 40%；weapon 是独立成长的副武器（见 §3.6） */
type Tag = 'counter' | 'decision' | 'stat' | 'weapon';

interface Upgrade {
  id: string;
  icon: string;
  name: string;
  desc: string;
  color: string;
  max: number;
  apply: (g: Game) => void;
  /** 宝箱契约的代价说明；有这一项才会出现在宝箱三选一里 */
  cost?: string;
  tag: Tag;
  /** counter 类必须声明它克制哪个主题 */
  counter?: ThemeId;
  /** 卡面预览：显示成「18 → 23」这样的一行，让数值成长看得见 */
  previews?: (g: Game) => string[];
  /** 副武器「进化」卡的前置条件：满足才会进入候选池，不满足则完全不出现 */
  requires?: (g: Game) => boolean;
  /** 传说契约：只会出现在传说宝箱里，且必定是三选一里的一张，数值比普通契约更夸张 */
  legendary?: boolean;
}

/**
 * 升级池。
 * 规矩：tag 为 stat 的卡占比不超过 40%（见 §3.5 C1），
 * counter 类每局前 3 次升级必出一张（见 §3.2）。
 */
const UPGRADES: Upgrade[] = [
  // ── counter：针对本局主题的解法 ──
  // 2026-12（文案简化）：desc 只保留「变强了什么」一句话，走 .pk-gain 绿色；代价一律挪进 cost 字段走红色，不再塞进长句
  {
    id: 'k_shell', icon: '碎', name: '碎甲锤', color: '#e8b82c', max: 3, tag: 'counter', counter: 'shell',
    desc: '正面伤害 +90%',
    previews: (g) => [`正面 ${mlt(g.frontMul)} → ${mlt(g.frontMul + 0.9)}`],
    apply: (g) => { g.frontMul += 0.9; },
  },
  {
    id: 'k_wet', icon: '水', name: '水囊', color: '#3f9fd8', max: 3, tag: 'counter', counter: 'burn',
    desc: '浇灭燃烧敌人 +0.8秒',
    cost: '移速 -8%',
    previews: (g) => [`浇灭 ${(g.wetPower * 0.8).toFixed(1)}s → ${((g.wetPower + 1) * 0.8).toFixed(1)}s`],
    apply: (g) => { g.wetPower += 1; g.s.speed *= 0.92; },
  },
  {
    id: 'k_mask', icon: '罩', name: '解毒面罩', color: '#7ccf5a', max: 3, tag: 'counter', counter: 'rot',
    desc: '可进毒池，毒伤减半',
    cost: '拾取 -20%',
    previews: (g) => [`毒伤 ${Math.round(100 * Math.pow(0.5, g.mask))}% → ${Math.round(50 * Math.pow(0.5, g.mask))}%`],
    apply: (g) => { g.mask += 1; g.s.pick *= 0.8; },
  },
  // ── counter 进化：三张解法卡练满后解锁的质变，呼应 w_xxx_evo 的副武器进化机制 ──
  {
    id: 'k_shell_evo', icon: '破', name: '破甲', color: '#e8b82c', max: 1, tag: 'counter', counter: 'shell',
    requires: (g) => g.lv('k_shell') >= 3,
    desc: '25% 几率正面命中造成真实伤害',
    apply: (g) => { g.shellEvo = true; },
  },
  {
    id: 'k_wet_evo', icon: '域', name: '湿身领域', color: '#3f9fd8', max: 1, tag: 'counter', counter: 'burn',
    requires: (g) => g.lv('k_wet') >= 3,
    desc: '周身 3 米内敌人持续保持浇灭',
    apply: (g) => { g.wetAuraEvo = true; },
  },
  {
    id: 'k_mask_evo', icon: '噬', name: '以毒攻毒', color: '#7ccf5a', max: 1, tag: 'counter', counter: 'rot',
    requires: (g) => g.lv('k_mask') >= 3,
    desc: '站在毒池里反向对敌人造成毒伤',
    apply: (g) => { g.maskEvo = true; },
  },
  // ── decision：改变一个明确的取舍 ──
  {
    id: 'd_scope', icon: '镜', name: '远望镜', color: '#2f84d8', max: 3, tag: 'decision',
    desc: '射程 +45%',
    cost: '看不见背后敌人',
    previews: (g) => [`射程 ${g.rangeMul.toFixed(2)} → ${(g.rangeMul * 1.45).toFixed(2)}`],
    apply: (g) => { g.s.range *= 1.45; },
  },
  {
    id: 'd_multi', icon: '多', name: '多重射击', color: '#d9558f', max: 3, tag: 'decision',
    desc: '弹数 +1',
    cost: '伤害 -12%',
    previews: (g) => [`弹数 ${g.s.bullets} → ${g.s.bullets + 1}`, `伤害 ${Math.round(g.dmg)} → ${Math.round(g.s.dmg * 0.88)}`],
    apply: (g) => { g.s.bullets += 1; g.s.dmg *= 0.88; },
  },
  {
    id: 'd_frenzy', icon: '狂', name: '暴走果核', color: '#e8452c', max: 3, tag: 'decision',
    desc: '攻速 +50%',
    cost: '射程 -18%',
    previews: (g) => [`间隔 ${g.s.interval.toFixed(2)}s → ${(g.s.interval / 1.5).toFixed(2)}s`],
    apply: (g) => { g.s.interval /= 1.5; g.s.range *= 0.82; },
  },
  {
    id: 'd_heavy', icon: '重', name: '重弹', color: '#b0703a', max: 3, tag: 'decision',
    desc: '伤害 +85%',
    cost: '攻速 -18%',
    previews: (g) => [`伤害 ${Math.round(g.dmg)} → ${Math.round(g.s.dmg * 1.85)}`],
    apply: (g) => { g.s.dmg *= 1.85; g.s.interval *= 1.22; },
  },
  {
    id: 'd_orbit', icon: '环', name: '环绕西瓜', color: '#5fb85a', max: 4, tag: 'decision',
    desc: '环绕西瓜 +1',
    cost: '移速 -6%',
    previews: (g) => [`环绕 ${g.s.orbs} → ${g.s.orbs + 1}`, `移速 ${mlt(g.s.speed)} → ${mlt(g.s.speed * 0.94)}`],
    apply: (g) => { g.s.orbs += 1; g.s.speed *= 0.94; },
  },
  {
    id: 'd_hp', icon: '命', name: '壮壮体魄', color: '#e0486a', max: 4, tag: 'decision',
    desc: '生命上限 +40（回复30%）',
    cost: '移速 -5%',
    previews: (g) => [`生命 ${Math.round(g.s.maxHp)} → ${Math.round(g.s.maxHp + 40)}`],
    apply: (g) => { g.s.maxHp += 40; g.hp = Math.min(g.s.maxHp, g.hp + g.s.maxHp * 0.3); g.s.speed *= 0.95; },
  },
  {
    id: 'd_vamp', icon: '吸', name: '嗜血果实', color: '#c0306a', max: 3, tag: 'decision',
    desc: '击杀 12% 几率回血',
    cost: '生命上限 -8%',
    previews: (g) => [`回血量 ${4 * g.s.vamp} → ${4 * (g.s.vamp + 1)}`],
    apply: (g) => { g.s.vamp += 1; g.s.maxHp *= 0.92; g.hp = Math.min(g.hp, g.s.maxHp); },
  },
  {
    id: 'd_pierce', icon: '穿', name: '穿透果核', color: '#8a5fc9', max: 3, tag: 'decision',
    desc: '穿透 +1',
    cost: '射程 -15%',
    apply: (g) => { g.s.pierce += 1; g.s.range *= 0.85; },
  },
  // ── stat：填补池子与新手期，占比控制在 40% 以下
  // 2026-12：纯数值成长卡最容易打成「看不懂也没感觉」，幅度统一上调，升级节奏变慢后每次更要「感觉明显变强」──
  {
    id: 's_dmg', icon: '伤', name: '爆汁强化', color: '#e8452c', max: 6, tag: 'stat',
    desc: '伤害 +45%',
    previews: (g) => [`伤害 ${Math.round(g.dmg)} → ${Math.round(g.s.dmg * 1.45)}`],
    apply: (g) => { g.s.dmg *= 1.45; },
  },
  {
    id: 's_rate', icon: '速', name: '疾风连射', color: '#f0a43a', max: 5, tag: 'stat',
    desc: '攻速 +28%',
    previews: (g) => [`间隔 ${g.s.interval.toFixed(2)}s → ${(g.s.interval * 0.78).toFixed(2)}s`],
    apply: (g) => { g.s.interval *= 0.78; },
  },
  {
    id: 's_regen', icon: '愈', name: '光合作用', color: '#7ccf5a', max: 4, tag: 'stat',
    desc: '每秒回血 +1.1',
    apply: (g) => { g.s.regen += 1.1; },
  },
  {
    id: 's_nova', icon: '震', name: '大地震击', color: '#b0703a', max: 3, tag: 'stat',
    desc: '每 6 秒震出一圈冲击波',
    apply: (g) => { g.s.nova += 1; },
  },
  {
    id: 's_splash', icon: '溅', name: '溅射果汁', color: '#ff7a59', max: 3, tag: 'stat',
    desc: '命中时溅射伤害周围敌人',
    apply: (g) => { g.s.splash += 1; },
  },
  // ── weapon：独立成长的副武器。前三件复用已有机制练满后触发质变进化，
  // 「追踪种子」则是把此前完全没有卡能点出来的 s.homing 字段变成一件真正能拿到的副武器 ──
  {
    id: 'w_seed', icon: '种', name: '追踪种子', color: '#4fc3b4', max: 3, tag: 'weapon',
    desc: '子弹获得追踪能力',
    previews: (g) => [`追踪强度 ${g.s.homing} → ${g.s.homing + 1}`],
    apply: (g) => { g.s.homing += 1; },
  },
  {
    id: 'w_orbit_evo', icon: '黑', name: '黑洞西瓜', color: '#2a7a4a', max: 1, tag: 'weapon',
    requires: (g) => g.lv('d_orbit') >= 4,
    desc: '环绕西瓜吸附敌人，伤害 1.2x → 1.6x',
    cost: '移速再 -10%',
    apply: (g) => { g.orbBlackhole = true; g.s.speed *= 0.9; },
  },
  {
    id: 'w_nova_evo', icon: '焦', name: '焦土震击', color: '#8a4a1a', max: 1, tag: 'weapon',
    requires: (g) => g.lv('s_nova') >= 3,
    desc: '冲击波附带4秒灼烧地面，冷却 6s → 5s',
    apply: (g) => { g.novaScorch = true; },
  },
  {
    id: 'w_splash_evo', icon: '投', name: '追加投弹', color: '#c0562a', max: 1, tag: 'weapon',
    requires: (g) => g.lv('s_splash') >= 3,
    desc: '每 3.5 秒自动追加投掷 1 颗果实',
    apply: (g) => { g.splashLob = true; },
  },
];

/**
 * 宝箱契约：收益很大，但每一条都带一个真实代价。
 * 宝箱不再是「白给一次强化」，而是让你当场做一个取舍。
 */
const CONTRACTS: Upgrade[] = [
  {
    id: 'c_pact', icon: '契', name: '血之契约', color: '#c0304a', max: 3, tag: 'decision',
    desc: '伤害 +45%', cost: '生命上限 -22%',
    apply: (g) => { g.s.dmg *= 1.45; g.s.maxHp *= 0.78; g.hp = Math.min(g.hp, g.s.maxHp); },
  },
  {
    id: 'c_glass', icon: '璃', name: '琉璃芯', color: '#4a7be0', max: 3, tag: 'decision',
    desc: '攻速 +43%', cost: '受伤 +12%（叠加）',
    apply: (g) => { g.s.interval *= 0.7; g.takenMul *= 1.12; },
  },
  {
    id: 'c_swift', icon: '疾', name: '疾行缠足', color: '#3f9fd8', max: 3, tag: 'decision',
    desc: '移速 +25%', cost: '射程 -15%',
    apply: (g) => { g.s.speed *= 1.25; g.s.range *= 0.85; },
  },
  {
    id: 'c_glutton', icon: '贪', name: '贪食之胃', color: '#7ccf5a', max: 3, tag: 'decision',
    desc: '拾取 +80%，经验 +15%', cost: '生命上限 -15%',
    apply: (g) => { g.s.pick *= 1.8; g.xpMul *= 1.15; g.s.maxHp *= 0.85; g.hp = Math.min(g.hp, g.s.maxHp); },
  },
  {
    id: 'c_berzerk', icon: '狂', name: '狂战之心', color: '#e8452c', max: 3, tag: 'decision',
    desc: '伤害 +35%，暴击 +10%', cost: '持续流血：每5秒 -2血',
    apply: (g) => { g.s.dmg *= 1.35; g.s.crit += 0.1; g.bleed += 1; },
  },
  {
    id: 'c_lonely', icon: '孤', name: '孤岛誓约', color: '#8a5fc9', max: 2, tag: 'decision',
    desc: '射程 +35%', cost: '拾取 -40%',
    apply: (g) => { g.s.range *= 1.35; g.s.pick *= 0.6; },
  },
  // ── 传说契约：只在传说宝箱里出现，数值比普通契约更夸张，但仍是「真代价换真收益」──
  {
    id: 'c_star', icon: '辉', name: '星辉核心', color: '#ff7a3c', max: 2, tag: 'decision', legendary: true,
    desc: '伤害 +70%，暴击 +12%', cost: '移速 -10%',
    apply: (g) => { g.s.dmg *= 1.7; g.s.crit += 0.12; g.s.speed *= 0.9; },
  },
  {
    id: 'c_eternal', icon: '焰', name: '永焰之心', color: '#ffd54a', max: 2, tag: 'decision', legendary: true,
    desc: '攻速 +55%，拾取 +50%', cost: '生命上限 -10%',
    apply: (g) => { g.s.interval *= 0.645; g.s.pick *= 1.5; g.s.maxHp *= 0.9; g.hp = Math.min(g.hp, g.s.maxHp); },
  },
];

interface Spit {
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  life: number;
  dmg: number;
  /** 落地后留下毒圈 */
  pool: boolean;
}

interface Chest {
  dir: THREE.Vector3;
  group: THREE.Group;
  lid: THREE.Object3D;
  t: number;
  life: number;
  arrow: HTMLElement;
  badge: THREE.Sprite;
  sparkT: number;
  /** 传说级宝箱：体型更大、保底一张传说契约 */
  rare?: boolean;
}

/** 2026-12（P2 谜团信标盲盒）：图标统一是「?」，走近立刻开出一个随机结果——
 *  大奖/超频神器/满血/一把宝石/伏击，五选一，全靠好奇心和一点赌性驱动，不是站着累计的那种。 */
interface Mystery {
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  group: THREE.Group;
  orb: THREE.Mesh;
  badge: THREE.Sprite;
  t: number;
  life: number;
  sparkT: number;
  arrow: HTMLElement;
}

/** 焦土震击（副武器进化）留下的灼烧圈 */
interface ScorchZone {
  dir: THREE.Vector3;
  /** 剩余存在时间 */
  t: number;
  rad: number;
  /** 距离下一次结算伤害还有多久 */
  tickCd: number;
}

interface MetaDef {
  id: string;
  icon: string;
  name: string;
  desc: string;
  max: number;
  base: number;
  color: string;
}

const META: MetaDef[] = [
  { id: 'hp', icon: '命', name: '强健体魄', desc: '初始生命 +10', max: 10, base: 30, color: '#e0486a' },
  { id: 'dmg', icon: '伤', name: '锋利果核', desc: '初始伤害 +8%', max: 10, base: 40, color: '#e8452c' },
  { id: 'speed', icon: '步', name: '轻快脚步', desc: '移动速度 +4%', max: 8, base: 35, color: '#3f9fd8' },
  { id: 'pick', icon: '磁', name: '大手抓取', desc: '拾取范围 +10%', max: 6, base: 30, color: '#4fc3b4' },
  { id: 'xp', icon: '悟', name: '聪明脑瓜', desc: '经验获取 +8%', max: 8, base: 45, color: '#8a5fc9' },
  { id: 'dash', icon: '冲', name: '疾风靴', desc: '冲刺冷却 -6%', max: 6, base: 40, color: '#f0a43a' },
];

type WeaponId = 'pistol' | 'shotgun' | 'bomb';

const WEAPONS: Record<WeaponId, { name: string; icon: string; desc: string; cost: number; color: string }> = {
  pistol: { name: '果实枪', icon: '枪', desc: '均衡单发，射速快，可穿透', cost: 0, color: '#e8452c' },
  shotgun: { name: '霰弹枪', icon: '散', desc: '一次喷出 5 颗弹丸，近距离爆发，射程较短', cost: 60, color: '#f0a43a' },
  bomb: { name: '西瓜炸弹', icon: '炸', desc: '抛物线投掷，落地爆炸，大范围伤害', cost: 100, color: '#5fb85a' },
};

const BOMB_SPEED = 60;
const ZONE_NEED = 15;

const metaCost = (m: MetaDef, lv: number) => Math.round(m.base * (1 + lv * 0.7));

interface MetaSave {
  dust: number;
  lv: Record<string, number>;
  /** 传说图鉴：跨局记录每种传说契约被选中过几次，驱动"集齐"收集欲 */
  legends?: Record<string, number>;
}

function loadMeta(): MetaSave {
  try {
    const s = JSON.parse(load('homeEarthMeta') ?? '');
    if (s && typeof s.dust === 'number' && s.lv) return { legends: {}, ...s };
  } catch { /* 无存档 */ }
  return { dust: 0, lv: {}, legends: {} };
}

type State = 'menu' | 'play' | 'dead' | 'won';

/** 顶部队列里的一项：等级升级 / 宝箱契约 需要玩家三选一，徽章只是自动播放的展示 */
interface PickItem {
  label: string;
  mode: 'level' | 'contract' | 'badge';
  /** mode === 'badge' 时，对应的季节下标 */
  season?: number;
  /** mode === 'contract' 且来自传说宝箱时：三选一里保底出现一张传说契约 */
  rareChest?: boolean;
}

const $ = (id: string) => document.getElementById(id)!;

/** 倍率 → 「×1.25」；卡面用它把成长写成看得见的数 */
const mlt = (v: number) => '×' + (v >= 10 ? Math.round(v) : v.toFixed(2).replace(/0$/, ''));
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _t = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _sp = new THREE.Vector3();
const _col = new THREE.Vector3();
const _spitT = new THREE.Vector3();
const _side = new THREE.Vector3();
const _rr = new THREE.Vector3();
const _rt = new THREE.Vector3();
const _ockA = new THREE.Vector3();
const _ockT = new THREE.Vector3();
const _ockP = new THREE.Vector3();

export class Game {
  state: State = 'menu';
  time = 0;
  kills = 0;
  level = 1;
  xp = 0;
  hp = 120;
  /** 屏幕震动强度，main 每帧读取给相机 */
  shake = 0;
  /** 镜头冲击（视野瞬间收缩再弹回），main 每帧读取给相机 */
  kick = 0;
  private streak = 0;
  private streakT = 0;
  private elKillBanner = $('kill');
  private elKFlash = $('kflash');
  s: Stats = {
    dmg: 18, interval: 0.4, bullets: 1, pierce: 1, splash: 0, orbs: 0, speed: 1, maxHp: 130,
    pick: 1.3, crit: 0.1, regen: 0.8, homing: 0, nova: 0, vamp: 0, range: 1,
  };

  private buffs: Record<TotemKind, number> = {
    heal: 0, power: 0, range: 0, thunder: 0, frost: 0, zone: 0,
    stasis: 0, chainbolt: 0, crimson: 0,
  };
  /** 雷罚天降连锁的内部节流，避免同一帧多次命中触发连锁雪崩 */
  private chainCd = 0;
  private totems: Totem[] = [];
  /** 当前已立誓的图腾（全场只有一个） */
  private sworn: Totem | null = null;
  private totemCd = 12;
  /** 传说级图腾/宝箱的保底节奏：倒计时归零且场上没有传说目标时，必出一个，逼出「现在必须冲」的渴望感 */
  private legendaryCd = 50;
  /** 倒计时进入最后 10 秒内是否已经提前预告过「传说即将降临」，避免每帧重复 toast */
  private legendWarned = false;
  /** 当前立誓的是否为传说图腾：开着时各项增益效果大幅加强 */
  private legendaryActive = false;
  private thunderCd = 0;
  private auraT = 0;
  private lastBuffHtml = '';
  private elBuffs = $('buffs');
  private elToast = $('toast');

  /** 怒气 0..100，满了可以放大招 */
  fury = 0;
  private ultT = 0;
  private ultStrikeT = 0;
  private ultMult = 1;
  private ultCount = 0;
  /** 镜头「天降重锤」砸回近景那一帧是否已经补过冲击——每次开大重置一次，只补一次 */
  private ultLanded = false;
  private meteors: { dir: THREE.Vector3; t: number; dur: number; hit: THREE.Vector3; lean: THREE.Vector3 }[] = [];
  private mpool: InstPool;
  private elUlt = $('ultBtn');
  private elFlash = $('flash');
  private elCNum = $('cNum');
  private elCTier = $('cTier');
  private elCBar = $('cBar');
  private lastTier = -1;

  /**
   * 大招镜头「天降重锤」：起手停留（0~0.15s）→ 升到全局深空视角（0.15~0.5s）→
   * 停留看陨石开始砸（0.5~0.75s）→ 极速砸回地面近景（0.75~0.95s）→ 交还正常跟随。
   * main.ts 每帧把这个值喂给 FollowCamera.ultPunch，纯读取，不改 ultT 本身。
   */
  get ultPunch(): number {
    if (this.ultT <= 0) return 0;
    const el = 4.5 - this.ultT;
    if (el < 0.15) return 0;
    if (el < 0.5) return smoothstep(0, 1, (el - 0.15) / 0.35);
    if (el < 0.75) return 1;
    if (el < 0.95) return 1 - smoothstep(0, 1, (el - 0.75) / 0.2);
    return 0;
  }

  /** 带图腾加成的当前伤害 */
  get dmg(): number {
    // 连击越高伤害越高：每 5 连击 +4%，最多 +40%（2026-12：原 3%/30% 太肉，手感不够）
    const cb = 1 + Math.min(0.4, Math.floor(this.combo / 5) * 0.04);
    const powerMul = this.buffs.power > 0 ? (this.legendaryActive ? 2.3 : 1.5) : 1;
    return this.s.dmg * powerMul * cb * BADGE_DMG_MUL(this.badgeCount);
  }

  /** 已点亮的四季徽章数 0..4：加成统一由它推导，避免各处重复 filter */
  get badgeCount(): number {
    let n = 0;
    for (const b of this.badges) if (b) n++;
    return n;
  }

  /** 徽章带来的射击间隔缩短倍率：0 枚 = 1，4 枚 = 1.24 */
  get badgeRateMul(): number {
    return BADGE_RATE_MUL(this.badgeCount);
  }

  /** 带图腾加成的射程倍率（基础自动瞄准射程 24） */
  get rangeMul(): number {
    const highMul = this.terrainEntry === 'highland' ? 1.45 : 1.25;
    const rangeBuff = this.buffs.range > 0 ? (this.legendaryActive ? 2.2 : 1.5) : 1;
    return this.s.range * rangeBuff * (this.high ? highMul : 1);
  }

  private slowOf(e: Enemy): number {
    // 纪元凝滞（超频神器）：全场敌人几乎停滞，不分远近，和寒霜图腾的「范围内」区分开
    if (this.buffs.stasis > 0) return 0.2;
    if (this.buffs.frost > 0 && dist(e.dir, this.p.dir) < 18) return this.legendaryActive ? 0.18 : 0.4;
    return 1;
  }

  private enemies: Enemy[] = [];
  private bullets: Bullet[] = [];
  private gems: Gem[] = [];
  private fx = new Particles();
  private bpool: InstPool;
  private gpool: InstPool;
  private opool: InstPool;
  private fireCd = 0.2;
  private spawnAcc = 0;
  private invuln = 0;
  /** 顶部展示队列：升级 / 契约 / 徽章依次排队展示，队首正在展示 */
  private queue: PickItem[] = [];
  private picking = false;
  private pickReady = false;
  private shuffleT = 0;
  private nextT = 0;
  private orbAngle = 0;
  private aimT = new THREE.Vector3();
  private counts: Record<string, number> = {};
  /** 某张升级卡当前叠了几层；供「进化卡」的 requires 判断前置武器是否已练满 */
  lv(id: string): number { return this.counts[id] ?? 0; }
  private choices: Upgrade[] = [];
  /** 契约带来的承伤倍率（宝箱代价），由 CONTRACTS 直接改 */
  takenMul = 1;
  /** 本局天敌主题：决定怪群构成，也让 counter 卡有明确指向 */
  theme: ThemeId = 'burn';
  /** 本颗星球的地形词条：由 main.ts 在构造时传入，null = 首局保底的默认大陆 */
  terrainEntry: TerrainEntryId | null = null;
  /** 地形词条播报延迟到天敌 toast 之后，避免两条提示同屏抢位置 */
  private entryTold = false;
  private entryToastCd = 1.4;
  /** P3 跨回合悬念：上一局死亡结算存下来的「差一点」钩子文案，新的一局开局几秒后弹出来再勾一次 */
  private suspenseHook: string | null = null;
  private suspenseTold = false;
  private suspenseCd = 4.5;
  /** k_shell：对装甲正面的伤害倍率（1 = 原样，0.6 的减伤照吃） */
  frontMul = 1;
  /** k_wet：每层浇灭 0.8 秒 */
  wetPower = 0;
  /** k_mask：每层毒伤再减半 */
  mask = 0;
  /** 燃烧主题：敌人正被浇灭的剩余秒数（有值就按「已灭火」结算伤害） */
  private wetT2 = new WeakMap<Enemy, number>();
  /** 已抽到过的主题提示，避免重复播报 */
  private themeTold = false;
  /** 主题强度 0..1，随时间爬升（节奏对齐换季），驱动同一主题「越打越凶」的阶段性变化 */
  themeIntensity = 0;
  private themeMidTold = false;
  private themeFullTold = false;
  /** k_shell_evo：正面命中硬壳有概率打出不打折的真实伤害 */
  shellEvo = false;
  /** k_wet_evo：角色周身持续给飞蛾续上「已浇灭」状态 */
  wetAuraEvo = false;
  /** k_mask_evo：站在毒池里反过来腐蚀池内敌人 */
  maskEvo = false;
  /** 本局已经做过几次升级选择（用于「前 3 次必出解法卡」） */
  private upPicks = 0;
  /** 狂战之心层数：每层每 5 秒流失 2 点生命 */
  bleed = 0;
  private bleedT = 0;
  private hitStop = 0;
  private combo = 0;
  private comboT = 0;
  private maxCombo = 0;
  /** 本局单次命中打出过的最高伤害数字，结算页「战绩亮点」用来晒战绩 */
  private maxHit = 0;
  private novaCd = 6;
  /** w_orbit_evo：环绕西瓜进化为黑洞西瓜（吸附+更高伤害倍率） */
  orbBlackhole = false;
  /** w_nova_evo：大地震击进化，冲击波额外留下灼烧圈 */
  novaScorch = false;
  private scorch: ScorchZone[] = [];
  /** w_splash_evo：溅射果汁进化，解锁独立周期投弹 */
  splashLob = false;
  private lobCd = 3.5;
  /** 追踪种子（w_seed）独立发射节奏，不占用主武器 fireCd */
  private seedCd = 1.6;
  private nextElite = 55;
  private lastNextHtml = '';
  private dmgNums = 0;
  private dashReady = true;
  /** 本次冲刺已经擦过的威胁：一次冲刺对同一个敌人只兑换一次 i-frame */
  private grazed = new Set<Enemy | Spit>();
  private grazeFlashT = 0;
  /**
   * 冲刺超载：位移后的伤害加成窗口。安全冲刺给基础倍率，贴身擦过的威胁越多倍率越高
   * （复用 grazed 的计数），damage() 统一乘 overloadMult；wasDashing 用来在 step() 里
   * 识别「冲刺刚刚结束」这一帧，不用改 Player 内部状态。
   */
  private overloadT = 0;
  private overloadMult = 1;
  private wasDashing = false;
  private spits: Spit[] = [];
  private spool: InstPool;
  private nextBoss = 180;
  private bossN = 0;
  /** 上一只普通 Boss 用过的形态（1=召唤者/2=践踏者），用来保证连续两只 Boss 不重复 */
  private lastBossForm = 0;
  /** 已完整撑过的季节数 0..4；集满 4（一整年）才会解锁终局 Boss */
  private seasonIdx = 0;
  /** 四季徽章：按春夏秋冬顺序点亮，单局内收集，死亡/重开就清零 */
  badges: boolean[] = [false, false, false, false];
  /** 当前所在季节 0..3，供天气/光照/HUD 读取 */
  get season(): number {
    return Math.min(3, this.seasonIdx);
  }
  /** 终局：守夜之夜是否已开始 / 那只必须打倒的 Boss */
  private finale = false;
  private finaleBoss: Enemy | null = null;
  private bossKills = 0;
  /** 本局出现过的最长连杀数（streak 会随冷却归零，这里记它清零前的峰值） */
  private maxStreak = 0;
  private boss: Enemy | null = null;
  private dying: { e: Enemy; t: number; bs: number; v: number }[] = [];
  private chests: Chest[] = [];
  private chestCd = 26;
  private mysteries: Mystery[] = [];
  // 独立计时，不占传说/图腾/宝箱的槽位：开局 50s 后第一次出现，之后 70~105s 一个周期，
  // 比传说目标更稀有一档，保持「偶遇」的稀缺感
  private mysteryCd = 50;
  xpMul = 1;
  private meta = loadMeta();
  private weapon: WeaponId = 'pistol';
  private eventCd = 55;
  private swarmLeft = 0;
  private swarmAcc = 0;
  private pools: { dir: THREE.Vector3; life: number; r: number; mesh: THREE.Mesh }[] = [];
  /** 野火主题强度过半后，moth 死亡留下的小片灼烧地面，复用 pools 同一套 Drape 贴地写法 */
  private burnZones: { dir: THREE.Vector3; life: number; r: number; mesh: THREE.Mesh }[] = [];
  private glowPool: InstPool;
  private heartPool: InstPool;
  private xpHitT = 0;
  private high = false;
  private wetT = 0;
  private poisonT = 0;
  /** 灼烧余烬的命中反馈节流，写法同 poisonT */
  private burnT = 0;
  /** 以毒攻毒（maskEvo）对池内敌人的持续伤害节流，按敌人分别计时 */
  private maskT = new WeakMap<Enemy, number>();
  /** 当前地形提示，显示在左上角 */
  terrainTag = '';
  /** 地形词条对拾取范围的实时倍率（群岛涉水时 ×1.3 / 密林常驻 ×0.85），每帧在 step() 里刷新 */
  private terrainPickMul = 1;
  /** 太阳方向（由 main 每帧注入），用于暗面出怪与背光面变暗 */
  sun: THREE.Vector3 = new THREE.Vector3(1, 0, 0);
  private elBoss = $('bossBar');
  private elBossFill = $('bossFill');
  private elDash = $('dashBtn');
  private elDashFill = $('dashFill');

  private elHp = $('hpFill');
  private elHpText = $('hpText');
  private elXp = $('xpFill');
  private elXpText = $('xpText');
  private elLv = $('lvText');
  private elTheme = $('themeTag');
  private elEntry = $('entryTag');
  private elScore = $('score');
  private elSeasonWheel = [$('sw0'), $('sw1'), $('sw2'), $('sw3')];
  private elNextTag = $('nextTag');
  private elOverlay = $('overlay');
  private elPicker = $('picker');
  private elPanel = $('panel');
  private elHurt = $('hurt');
  private elLegendGlow = $('legendGlow');
  /** 超频神器生效中的全屏氛围色罩 */
  private elOcVignette = $('ocVignette');
  private elCombo = $('combo');
  private elFloat = $('floats');
  private elRadar = $('radar') as HTMLCanvasElement;
  private elStatBtn = $('statBtn');
  private elStatPanel = $('statPanel');
  /** 属性面板是否展开：不暂停游戏，只是把数值摊开看 */
  private statOpen = false;
  /** 上次重绘属性的时间：面板内容每帧重算太浪费，节流到 0.25s */
  private statT = 0;
  /** 上一版面板 HTML，内容没变就不写回 DOM，避免每 0.25s 触发一次样式重算 */
  private statHtml = '';

  constructor(
    private scene: THREE.Scene,
    private planet: Planet,
    private p: Player,
    private camera: THREE.PerspectiveCamera,
    private weather: Weather,
    private planetLv: number = 0,
    entry: TerrainEntryId | null = null
  ) {
    this.terrainEntry = entry;
    this.bpool = new InstPool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 600);
    this.gpool = new InstPool(crystalGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }), 320);
    this.heartPool = new InstPool(heartGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }), 40);
    // 柔光：中心亮、边缘渐隐（视线方向越正对越亮），不会出现硬边的「气泡」
    this.glowPool = new InstPool(
      new THREE.IcosahedronGeometry(1, 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        // 不手动声明 instanceColor：只要这个 InstancedMesh 真的被 setColorAt 过，
        // three.js 会在编译期自动把 `attribute vec3 instanceColor;` 注入到 shader 前缀
        // 里（和 instanceMatrix 一样，不受这里的 #ifdef 影响）。glowPool 第一次被
        // push() 带色时（任何一次发光特效），three.js 会用新 define 重新编译这个材质
        // 的 program——这里如果还留着同名手动声明，就会跟自动注入的那份「重复定义」，
        // 在那次重编译时报 WebGLProgram 编译错误（最容易在切到全局星球视角那帧撞上）。
        vertexShader:
          'varying vec3 vN; varying vec3 vC; varying vec3 vV;\n' +
          'void main(){\n' +
          'vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);\n' +
          'vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);\n' +
          '#ifdef USE_INSTANCING_COLOR\n' +
          'vC = instanceColor;\n' +
          '#else\n' +
          'vC = vec3(1.0);\n' +
          '#endif\n' +
          'vV = normalize(-mv.xyz);\n' +
          'gl_Position = projectionMatrix * mv; }',
        fragmentShader:
          'varying vec3 vN; varying vec3 vC; varying vec3 vV;' +
          'void main(){ float f = pow(max(dot(normalize(vN), normalize(vV)), 0.0), 2.4); gl_FragColor = vec4(vC * 1.1, f * 0.55); }',
      }),
      900
    );
    this.opool = new InstPool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 10);
    scene.add(this.bpool.mesh, this.gpool.mesh, this.heartPool.mesh, this.glowPool.mesh, this.opool.mesh, this.fx.pool.mesh);
    this.mpool = new InstPool(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      700
    );
    scene.add(this.mpool.mesh);
    this.elUlt.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tryUlt(); });
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyX' && !e.repeat) this.tryUlt(); });
    // 属性面板：C 键或左下角按钮，只在对局中有效（菜单/结算时展示的是上一局数值，没意义）
    this.elStatBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.state === 'play') this.setStats(!this.statOpen);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyC' && !e.repeat && this.state === 'play') this.setStats(!this.statOpen);
    });
    this.spool = new InstPool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 140);
    scene.add(this.spool.mesh);
    const sw = load('homeEarthWeapon') as WeaponId | null;
    if (sw && WEAPONS[sw] && (sw === 'pistol' || (this.meta.lv['w_' + sw] ?? 0) > 0)) this.weapon = sw;
    p.setWeapon(this.weapon);

    this.applyMeta();
    if (sessionStorage.getItem('homeEarthAuto')) {
      sessionStorage.removeItem('homeEarthAuto');
      this.state = 'play';
      // P3 跨回合悬念：上一局结算时存的「差一点」钩子，带进这一局开场用
      const suspenseRaw = sessionStorage.getItem('homeEarthSuspense');
      if (suspenseRaw) {
        sessionStorage.removeItem('homeEarthSuspense');
        try { this.suspenseHook = (JSON.parse(suspenseRaw) as { text: string }).text; } catch { this.suspenseHook = null; }
      }
    } else {
      this.renderMenu();
    }

    window.addEventListener('keydown', (e) => {
      if (this.state !== 'play' || !this.pickReady) return;
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (i >= 0 && i < this.choices.length) this.choose(i);
    });

    // 冲刺：起步喷尘 + 音效。注意这里**不给**无敌——
    // 无敌要在冲刺途中从敌人/弹幕身边擦过去才兑换（见 grazeStep）
    p.onDash = () => {
      this.grazed.clear();
      this.shake = Math.max(this.shake, 0.25);
      this.world(p.dir, 0.5, _sp);
      this.fx.burst(_sp, 0xe8dcc0, 10, 6, 0.4, 0.45);
      this.fx.ring(_sp, 0xffffff, 12, 9, 0.22, 0.3);
      sfx.dash();
    };
  }

  /**
   * 擦身闪避：冲刺途中贴近威胁时兑换 i-frame、返还一点冷却、给一点怒气。
   * 这既是「利息不是白给」，也是把冲刺从位移键改回决策键——
   * 贴脸冲是赚的，提前量冲是纯亏的。
   */
  private grazeStep(dt: number) {
    if (this.grazeFlashT > 0) this.grazeFlashT -= dt;
    if (!this.p.dashing) return;
    const p = this.p;
    let got = false;
    for (const e of this.enemies) {
      if (e.hp <= 0 || this.grazed.has(e)) continue;
      if (dist(e.dir, p.dir) > GRAZE_ENEMY + e.radius * 0.5) continue;
      this.grazed.add(e);
      got = true;
    }
    for (const s of this.spits) {
      if (this.grazed.has(s)) continue;
      if (dist(s.dir, p.dir) > GRAZE_SPIT) continue;
      this.grazed.add(s);
      got = true;
    }
    if (!got) return;
    const n = this.grazed.size;
    this.invuln = Math.max(this.invuln, GRAZE_IFRAME * Math.min(3, n));
    this.p.dashCd = Math.max(0, this.p.dashCd - GRAZE_REFUND);
    this.addFury(6);
    this.world(p.dir, 1.1, _sp);
    this.fx.burst(_sp, 0x9fe8ff, 14, 9, 0.35, 0.5);
    this.fx.ring(_sp, 0xbff2ff, 16, 12, 0.2, 0.3);
    if (this.grazeFlashT <= 0) {
      this.grazeFlashT = 0.35;
      this.hitStop = Math.max(this.hitStop, 0.03);
      this.shake = Math.max(this.shake, 0.22);
      this.floatNum(_sp, 0, false, '擦身');
      sfx.ready();
    }
  }

  /**
   * 冲刺超载：冲刺刚结束那一帧结算（见 step() 里的 wasDashing 检测）。
   * 没擦到任何威胁也给基础倍率，贴身擦过的威胁越多（复用 grazed 计数）倍率和
   * 窗口越大，封顶 ×2.4——安全冲是小赚，贴脸冲是大赚，和「擦身闪避」换无敌同一套
   * 贴脸博弈逻辑，人人用得上，高手能靠连续贴脸怪群滚到顶格倍率。
   */
  private onDashEnd() {
    const n = this.grazed.size;
    const mult = n <= 0 ? 1.4 : n === 1 ? 2 : n === 2 ? 2.2 : 2.4;
    const dur = n <= 0 ? 1.0 : 1.4;
    // 取较高者而不是直接覆盖：窗口期内再连续冲一次，不会被一次「安全冲」拉低倍率
    this.overloadMult = Math.max(this.overloadMult, mult);
    this.overloadT = Math.max(this.overloadT, dur);
    const p = this.p;
    this.world(p.dir, 0.8, _sp);
    this.fx.ring(_sp, 0xffd54a, 18, 13, 0.3, 0.45);
    this.fx.burst(_sp, 0xffd54a, n > 0 ? 16 : 8, 10, 0.4, 0.5);
    this.floatNum(_sp, 0, false, `超载 ×${mult.toFixed(1)}`, 'overload');
    sfx.ready();
  }

  /** 超载窗口倒计时；时间到之后倍率在 ~0.2s 内平滑衰减回 1，不要瞬间掉手感会很突兀 */
  private overloadStep(dt: number) {
    if (this.overloadT > 0) {
      this.overloadT -= dt;
      return;
    }
    if (this.overloadMult <= 1.001) {
      this.overloadMult = 1;
      return;
    }
    this.overloadMult = 1 + (this.overloadMult - 1) * Math.exp(-dt / 0.06);
    if (this.overloadMult < 1.01) this.overloadMult = 1;
  }

  get paused(): boolean {
    return this.state !== 'play';
  }

  // ───────────────────────── 局外成长（星尘商店） ─────────────────────────
  private applyMeta() {
    const l = this.meta.lv;
    const s = this.s;
    s.maxHp += (l.hp ?? 0) * 10;
    this.hp = s.maxHp;
    s.dmg *= 1 + (l.dmg ?? 0) * 0.08;
    s.speed *= 1 + (l.speed ?? 0) * 0.04;
    s.pick *= 1 + (l.pick ?? 0) * 0.1;
    this.xpMul = 1 + (l.xp ?? 0) * 0.08;
    this.p.dashCdMul = 1 - (l.dash ?? 0) * 0.06;
  }

  private renderMenu() {
    // 面板里是上一局的数值，回到菜单/结算就该收起来，别让它挂在结算界面上误导人
    this.setStats(false);
    const lv = this.meta.lv;
    const dead = this.state === 'dead' || this.state === 'won';
    const entrySuffix = this.terrainEntry ? ` · ${TERRAIN_ENTRIES[this.terrainEntry].name}` : '';
    const planetTag = this.planetLv > 0 ? ` · 第 ${this.planetLv + 1} 颗星球${entrySuffix}` : '';
    this.elPanel.classList.remove('victory', 'defeat');
    let head = '';
    let highlights = '';
    let extras = '';
    if (this.state === 'won') {
      this.elPanel.classList.add('victory');
      head =
        `<div class="result-badge win">☀ 守夜成功</div><h2>辉煌的胜利</h2>` +
        `<div class="sub">天亮了，家园守住了 · 用时 ${fmt(this.time)} · 击杀 ${this.kills} · 等级 ${this.level}${planetTag}` +
        (this.bossKills ? ` · 击败 Boss ×${this.bossKills}` : '') +
        `</div><div class="sub">本局获得星尘 <b class="dustGain">+${this.lastDust}</b>（守夜加成）</div>`;
    } else if (dead) {
      this.elPanel.classList.add('defeat');
      head =
        `<div class="result-badge lose">💀 倒下了</div><h2>家园陷落</h2>` +
        `<div class="sub">存活 ${fmt(this.time)} · 击杀 ${this.kills} · 等级 ${this.level} · 四季徽章 ${this.badgeCount}/4${planetTag}` +
        (this.bossKills ? ` · 击败 Boss ×${this.bossKills}` : '') +
        `</div><div class="sub">本局获得星尘 <b class="dustGain">+${this.lastDust}</b></div>`;
    } else {
      head = `<h2>小小家园</h2><div class="sub">一颗小星球，一把果实枪。撑过春夏秋冬集满四季徽章，解锁终局 Boss，打败它守住家园。${planetTag ? '（当前' + planetTag.slice(2) + '）' : ''}</div>`;
    }
    // 战绩亮点 + 「差一点」钩子：只有死亡/守夜结算才有当局数据可晒
    if (dead && this.runCompare) {
      const cmp = this.runCompare;
      const hi = (icon: string, val: string, label: string, isBest: boolean) =>
        `<div class="highlight${isBest ? ' new' : ''}"><i>${icon}</i><b>${val}</b><span>${label}</span>${isBest ? '<em>破纪录</em>' : ''}</div>`;
      highlights =
        `<div class="highlight-row">` +
        hi('⏱', fmt(cmp.time), '存活时间', cmp.isBestTime) +
        hi('⚔', String(cmp.kills), '击杀数', cmp.isBestKills) +
        hi('💥', String(Math.round(cmp.maxHit)), '最大一击', cmp.isBestHit) +
        hi('🔥', String(cmp.maxStreak), '最长连杀', cmp.isBestStreak) +
        `</div>`;
      extras = this.buildResultExtras(cmp);
    }
    const cards = META.map((m) => {
      const c = lv[m.id] ?? 0;
      const maxed = c >= m.max;
      const cost = metaCost(m, c);
      const poor = !maxed && this.meta.dust < cost;
      return `<button class="card meta${maxed ? ' maxed' : poor ? ' poor' : ''}" data-id="${m.id}">` +
        `<i style="background:${m.color}">${m.icon}</i><b>${m.name}</b><span>${m.desc}</span>` +
        `<em>Lv ${c}/${m.max}</em><u>${maxed ? '已满级' : '✦ ' + cost}</u></button>`;
    }).join('');
    const wcards = (Object.keys(WEAPONS) as WeaponId[])
      .map((id) => {
        const w = WEAPONS[id];
        const owned = id === 'pistol' || (lv['w_' + id] ?? 0) > 0;
        const sel = this.weapon === id;
        const poor = !owned && this.meta.dust < w.cost;
        return `<button class="card wpn${sel ? ' sel' : ''}${poor ? ' poor' : ''}" data-w="${id}"><i style="background:${w.color}">${w.icon}</i><b>${w.name}</b><span>${w.desc}</span><u>${sel ? '已装备' : owned ? '点击装备' : '✦ ' + w.cost + ' 解锁'}</u></button>`;
      })
      .join('');
    // 传说图鉴：局外常驻展示，跨局记录拿到过哪些传说契约，没见过的显示问号，拉动「再来一局集齐」的欲望
    const legendDefs = CONTRACTS.filter((u) => u.legendary);
    const legendSeen = this.meta.legends ?? {};
    const legendGot = legendDefs.filter((u) => (legendSeen[u.id] ?? 0) > 0).length;
    const legendCards = legendDefs
      .map((u) => {
        const n = legendSeen[u.id] ?? 0;
        const got = n > 0;
        return `<div class="card legend-dex${got ? ' got' : ' locked'}">` +
          `<i style="background:${got ? u.color : '#3a3a4a'}">${got ? u.icon : '?'}</i>` +
          `<b>${got ? u.name : '???'}</b><span>${got ? u.desc : '击败传说图腾 / 宝箱才会出现'}</span>` +
          `<em>${got ? '已收录 ×' + n : '未收录'}</em></div>`;
      })
      .join('');
    this.elPanel.innerHTML =
      head +
      highlights +
      extras +
      `<div class="dust">✦ 星尘 ${this.meta.dust}</div>` +
      `<div class="sub" style="margin:4px 0 8px">传说图鉴 ${legendGot}/${legendDefs.length}</div><div class="cards">${legendCards}</div>` +
      `<div class="sub" style="margin:12px 0 8px">选择武器</div><div class="cards">${wcards}</div>` +
      `<div class="sub" style="margin:12px 0 8px">永久强化</div><div class="cards">${cards}</div>` +
      `<button class="card again" id="go"><b>${dead ? '再来一局' : '开始冒险'}</b></button>` +
      (this.state === 'won' ? `<button class="card again" id="nextPlanet"><b>前往下一星球 →</b></button>` : '');
    this.elPanel.querySelectorAll<HTMLButtonElement>('.card.meta').forEach((b) =>
      b.addEventListener('click', () => this.buyMeta(b.dataset.id!))
    );
    this.elPanel.querySelectorAll<HTMLButtonElement>('.card.wpn').forEach((b) =>
      b.addEventListener('click', () => this.pickWeapon(b.dataset.w as WeaponId))
    );
    $('go').addEventListener('click', () => {
      if (dead) {
        sessionStorage.setItem('homeEarthAuto', '1');
        location.reload();
      } else {
        this.state = 'play';
        this.elOverlay.classList.remove('show');
      }
    });
    if (this.state === 'won') {
      $('nextPlanet').addEventListener('click', () => {
        // 新种子 + 新色相 + 难度等级 +1：守夜成功后换一颗星球重开，带一点轻量视觉/难度差异化
        const seed = Math.floor(Math.random() * 1e9);
        const tintDeg = Math.floor(Math.random() * 360);
        const lv = this.planetLv + 1;
        // 地形词条从第 1 次「前往下一星球」起才开始随机抽，首局保留默认大陆教学局
        const entryIds: TerrainEntryId[] = ['island', 'highland', 'barren', 'overgrown'];
        const entry = entryIds[Math.floor(Math.random() * entryIds.length)];
        sessionStorage.setItem('homeEarthNextSeed', String(seed));
        sessionStorage.setItem('homeEarthNextTint', String(tintDeg));
        sessionStorage.setItem('homeEarthPlanetLv', String(lv));
        sessionStorage.setItem('homeEarthNextEntry', entry);
        sessionStorage.setItem('homeEarthAuto', '1');
        // 过场：白光汇聚炸开盖住整屏，掩护身后 reload 重建场景，再刷新
        this.elOverlay.classList.remove('show');
        const warp = $('warp');
        warp.classList.remove('on');
        void warp.offsetWidth;
        warp.classList.add('on');
        sfx.levelup();
        setTimeout(() => location.reload(), 850);
      });
    }
    this.elOverlay.classList.add('show');
  }

  /** 结算页「破纪录」炫耀 + 「差一点」钩子文案：优先报喜刷新的纪录类别，
   *  再从没破的类别里挑差距最小（百分比）的一项，具体数值对比驱动「再来一局」 */
  private buildResultExtras(cmp: NonNullable<typeof this.runCompare>): string {
    const broken: string[] = [];
    if (cmp.isBestTime) broken.push('存活时间');
    if (cmp.isBestKills) broken.push('击杀数');
    if (cmp.isBestHit) broken.push('最大一击');
    if (cmp.isBestStreak) broken.push('最长连杀');

    const gaps = this.nearMissGaps(cmp);
    let html = '';
    if (broken.length) html += `<div class="hook record">✦ 刷新纪录：${broken.join(' / ')}！</div>`;
    if (gaps.length) html += `<div class="hook">${gaps[0].label}，再来一局说不定就追上了</div>`;
    else if (!broken.length) html += `<div class="hook">✦ 这是你的第一份战绩，再来一局，立下属于你的第一个纪录！</div>`;
    return html;
  }

  /** 把本局数据和历史最佳按「差多少」排序，最小差距排最前——结算页「差一点」钩子
   *  和 P3 跨回合悬念 toast 共用同一份计算，别让两处的措辞各算各的对不上。 */
  private nearMissGaps(cmp: NonNullable<typeof this.runCompare>): { label: string; rel: number }[] {
    const gaps: { label: string; rel: number }[] = [];
    if (!cmp.isBestTime && cmp.bestTime > 0) {
      const g = cmp.bestTime - cmp.time;
      if (g > 0) gaps.push({ label: `只差 ${fmt(g)} 就追平最佳存活纪录`, rel: g / cmp.bestTime });
    }
    if (!cmp.isBestKills && cmp.bestKills > 0) {
      const g = cmp.bestKills - cmp.kills;
      if (g > 0) gaps.push({ label: `只差 ${g} 个击杀就追平纪录`, rel: g / cmp.bestKills });
    }
    if (!cmp.isBestHit && cmp.bestHit > 0) {
      const g = cmp.bestHit - cmp.maxHit;
      if (g > 0) gaps.push({ label: `只差 ${Math.round(g)} 点伤害就追平最高一击纪录`, rel: g / cmp.bestHit });
    }
    if (!cmp.isBestStreak && cmp.bestStreak > 0) {
      const g = cmp.bestStreak - cmp.maxStreak;
      if (g > 0) gaps.push({ label: `只差 ${g} 连杀就追平纪录`, rel: g / cmp.bestStreak });
    }
    gaps.sort((a, b) => a.rel - b.rel);
    return gaps;
  }

  private buyMeta(id: string) {
    const m = META.find((x) => x.id === id)!;
    const c = this.meta.lv[id] ?? 0;
    const cost = metaCost(m, c);
    if (c >= m.max || this.meta.dust < cost) return;
    this.meta.dust -= cost;
    this.meta.lv[id] = c + 1;
    save('homeEarthMeta', JSON.stringify(this.meta));
    sfx.heal();
    if (this.state === 'menu') {
      // 开局前买的加成立即生效（重置到基础值再套用，避免叠加错误）
      this.s.maxHp = 130; this.s.dmg = 18; this.s.speed = 1; this.s.pick = 1.3;
      this.applyMeta();
    }
    this.renderMenu();
  }

  private pickWeapon(id: WeaponId) {
    const w = WEAPONS[id];
    const owned = id === 'pistol' || (this.meta.lv['w_' + id] ?? 0) > 0;
    if (!owned) {
      if (this.meta.dust < w.cost) return;
      this.meta.dust -= w.cost;
      this.meta.lv['w_' + id] = 1;
      save('homeEarthMeta', JSON.stringify(this.meta));
    }
    this.weapon = id;
    save('homeEarthWeapon', id);
    this.p.setWeapon(id);
    sfx.heal();
    this.renderMenu();
  }

  private lastDust = 0;
  /** 本局结算 vs 历史最佳的对比结果，供结算页渲染「破纪录」高光 / 「差一点」钩子文案 */
  private runCompare: {
    time: number; bestTime: number; isBestTime: boolean;
    kills: number; bestKills: number; isBestKills: boolean;
    maxHit: number; bestHit: number; isBestHit: boolean;
    maxStreak: number; bestStreak: number; isBestStreak: boolean;
  } | null = null;

  private get need(): number {
    // 曲线：4 / 10 / 24 / 55 …（每级 ×2.2 + 1，再整体放慢），到 6 级之后改为平缓线性，
    // 免得后期一级要几百点经验、选卡彻底断流；前期升得快，中期开始有取舍。
    // 2026-12：实测原曲线升级节奏偏快（L1→L7 约 140s），整体 ×1.3 拉慢。
    // 2026-12（二次调整）：卡片增益数值改大后，再整体 ×1.3（即累计 ×1.69），L1→L7 拉到约 180s，
    // 让每次升级选择更稀有、更有「等了好久终于变强一次」的分量。
    let n = 3;
    for (let i = 1; i < this.level && i < 7; i++) n = n * 2.2 + 1;
    if (this.level > 7) n += (this.level - 7) * 9;
    return Math.round(n * 1.69);
  }

  update(dt: number) {
    this.shake *= Math.exp(-9 * dt);
    this.kick *= Math.exp(-11 * dt);
    this.streakT -= dt;
    if (this.streakT <= 0) this.streak = 0;
    if (this.state === 'play' && !this.themeTold) this.announceTheme();
    else if (this.state === 'play' && this.terrainEntry && !this.entryTold) {
      // 地形词条播报错开天敌 toast 一段时间，避免同屏抢占同一个提示条
      this.entryToastCd -= dt;
      if (this.entryToastCd <= 0) this.announceTerrainEntry();
    }
    // P3 跨回合悬念：单独计时，错开开局天敌/地形词条 toast 之后再弹，别抢同一条提示位
    if (this.state === 'play' && this.suspenseHook && !this.suspenseTold) {
      this.suspenseCd -= dt;
      if (this.suspenseCd <= 0) this.announceSuspense();
    }
    if (this.state === 'play') {
      // 顿帧：命中/击杀瞬间把时间压到极慢，打击感的核心
      let sdt = dt;
      if (this.hitStop > 0) {
        this.hitStop -= dt;
        sdt = dt * 0.02;
      }
      this.step(sdt);
    }
    this.fx.update(this.state === 'play' ? dt : 0);
    this.hud();
  }

  /** 玩家这一帧是否应该以正常速度动（顿帧时角色也慢下来） */
  get timeScale(): number {
    return this.hitStop > 0 ? 0.02 : 1;
  }

  // ───────────────────────── 主逻辑 ─────────────────────────
  private step(dt: number) {
    const p = this.p;
    this.time += dt;
    this.themeIntensityStep();
    this.hp = Math.min(this.s.maxHp, this.hp + this.s.regen * dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;
    // 先算图腾，本帧的移速与提示立即生效，不滞后一帧
    this.totemStep(dt);
    // 荒芜词条：地表开阔好走，全局移速 +8%；血色无双（超频神器）额外 +30%
    p.speedMul = this.s.speed * (this.terrainEntry === 'barren' ? 1.08 : 1) * (this.buffs.crimson > 0 ? 1.3 : 1);
    // 地形影响：河流/浅水减速，高地射程 +25%（高地词条下 +45%）
    const gh = this.planet.heightAt(p.dir);
    const wet = this.planet.lastFall > 0.3 || gh < 0.15;
    p.terrainMul = wet ? 0.62 : 1;
    this.high = gh > 4.2;
    const rangeBonusPct = this.terrainEntry === 'highland' ? 45 : 25;
    this.terrainTag = wet ? '涉水：移动减速' : this.high ? `高地：射程 +${rangeBonusPct}%` : '';
    // 群岛词条：涉水时拾取范围 +30%；密林词条：常驻拾取范围 -15%
    this.terrainPickMul = this.terrainEntry === 'island' && wet ? 1.3 : this.terrainEntry === 'overgrown' ? 0.85 : 1;
    if (wet && p.speed > 1) {
      this.wetT -= dt;
      if (this.wetT <= 0) {
        this.wetT = 0.11;
        this.fx.burst(this.world(p.dir, 0.3, _sp), 0xbfe6ff, 3, 4, 0.22, 0.35);
      }
    }
    this.poolStep(dt);
    this.burnZoneStep(dt);

    if (p.dashing) {
      // 冲刺拖尾：沿途留下尘雾和白光
      this.world(p.dir, 0.6, _sp);
      this.fx.burst(_sp, 0xf2ead2, 2, 3, 0.45, 0.4);
      this.fx.burst(_sp, 0xffffff, 1, 2, 0.3, 0.2);
    }
    this.grazeStep(dt);
    // 冲刺刚结束的这一帧：按本次冲刺擦过的威胁数结算超载倍率（见 onDashEnd）
    if (this.wasDashing && !p.dashing) this.onDashEnd();
    this.wasDashing = p.dashing;
    this.overloadStep(dt);
    const ready = p.dashCd <= 0;
    if (ready && !this.dashReady) sfx.ready();
    this.dashReady = ready;
    this.buffStep(dt);
    this.chestStep(dt);
    this.mysteryStep(dt);
    this.legendaryStep(dt);
    this.spawnStep(dt);
    this.enemyStep(dt);
    this.spitStep(dt);
    this.dyingStep(dt);
    this.fireStep(dt);
    this.seedStep(dt);
    this.lobStep(dt);
    this.bulletStep(dt);
    this.orbStep(dt);
    this.novaStep(dt);
    this.scorchStep(dt);
    this.ultStep(dt);
    this.reap();
    this.gemStep(dt);
    this.contactStep();
  }

  private world(dir: THREE.Vector3, lift: number, out = _w): THREE.Vector3 {
    return out.copy(dir).multiplyScalar(R + Math.max(this.planet.heightAt(dir), -0.1) + lift);
  }

  /**
   * 球面曲率遮挡：两点之间沿大圆采样，任何一处地形高过弹道高度就算被挡。
   * 用来让「躲到山的另一侧」真的能躲开弹幕——这是平面地图给不了的。
   */
  private blocked(from: THREE.Vector3, to: THREE.Vector3, lift: number, steps = 9): boolean {
    _ockA.copy(to);
    const ang = Math.acos(Math.min(1, Math.max(-1, from.dot(to))));
    if (ang < 1e-3) return false;
    _ockT.crossVectors(from, to).normalize();
    if (_ockT.lengthSq() < 1e-8) return false;
    for (let i = 1; i < steps; i++) {
      _ockP.copy(from).applyAxisAngle(_ockT, (ang * i) / steps);
      if (this.planet.heightAt(_ockP) > lift) return true;
    }
    return false;
  }

  // ── 图腾：场景里的增益点位，雨雪天会刷出天气限定图腾
  private totemStep(dt: number) {
    const p = this.p;
    const bad = this.weather.kind !== 'clear' && this.weather.intensity > 0.3;
    this.totemCd -= dt * (bad ? 1.8 : 1);
    // 场上最多一个未立誓的普通图腾：立誓是「选一个」，不是「多拿几个」
    if (this.totemCd <= 0 && this.totems.filter((x) => x.kind !== 'zone' && !x.claimed).length === 0) {
      // 2026-12：14s → 12s，让「总有一个目标在等」的空窗期更短，节奏更连贯
      this.totemCd = 12;
      this.spawnTotem(bad);
    }
    for (const k of Object.keys(this.buffs) as TotemKind[]) this.buffs[k] = 0;
    for (let i = this.totems.length - 1; i >= 0; i--) {
      const t = this.totems[i];
      t.t += dt;
      const pop = Math.min(1, t.t * 2.5);
      // 传说图腾整体放大 1.35 倍：老远就能看出「这个不一样」
      const rareScale = t.rare ? 1.35 : 1;
      t.group.scale.setScalar((1 + (1 - pop) * -0.9 + Math.sin(pop * Math.PI) * 0.12) * rareScale);
      t.crystal.rotation.y += dt * (t.inside ? 4.5 : 2.2);
      t.crystal.position.y = 5.3 + Math.sin(t.t * 2.6) * 0.28;
      t.badge.position.y = 32.5 + Math.sin(t.t * 3) * 0.8;
      // 持续向上冒光点（未被占领时更密，像在招手；站进去后收敛；传说级更密更亮）
      t.sparkT -= dt;
      if (t.sparkT <= 0) {
        t.sparkT = (t.active ? 0.28 : 0.1) * (t.rare ? 0.5 : 1);
        this.world(t.dir, 1 + Math.random() * 3, _sp);
        _sp.x += (Math.random() - 0.5) * 2;
        this.fx.burst(_sp, t.rare ? 0xffe14a : TOTEM_DEF[t.kind].color, t.rare ? 2 : 1, 3, 0.3, 0.9);
      }

      t.inside = dist(t.dir, p.dir) < TOTEM_RADIUS;
      if (t.kind === 'zone') {
        // 守点：站在圈里进度走，离开则缓慢回退；走完得宝箱，超时失败
        t.life -= dt;
        if (t.inside) t.remain -= dt;
        else t.remain = Math.min(ZONE_NEED, t.remain + dt * 0.5);
        t.prog.uniforms.uProg.value = Math.max(0, t.remain / ZONE_NEED);
        t.prog.uniforms.uAlpha.value = t.inside ? 0.9 : 0.5;
        (t.disc.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.3 : 0.14;
        (t.ring.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.95 : 0.5 + Math.sin(t.t * 4) * 0.2;
        if (t.inside) this.buffs.zone = Math.max(this.buffs.zone, t.remain);
        if (t.remain <= 0) {
          this.world(t.dir, 2.5, _sp);
          this.fx.burst(_sp, 0xffc83a, 40, 13, 0.4, 0.9);
          this.fx.ring(_sp, 0xffe9a0, 28, 16, 0.3, 0.6);
          this.spawnChest(t.dir);
          this.toast('守点成功！ 宝箱掉落', '#d8a91a');
          sfx.levelup();
          this.removeTotem(i);
        } else if (t.life <= 0) {
          this.toast('守点失败…', '#7a7f9a');
          this.removeTotem(i);
        }
        continue;
      }
      if (!t.active) {
        // 等待被占领：存留 40 秒，进度环满格呼吸，最后 7 秒闪烁
        // P1 风险守卫：护卫没清光前上锁——既不能立誓，也暂停存留倒计时，
        // 别让玩家在打护卫的这段时间里白白看着图腾消失
        const locked = (t.guardsLeft ?? 0) > 0;
        if (!locked) t.life -= dt;
        t.prog.uniforms.uProg.value = 1;
        t.prog.uniforms.uAlpha.value = 0.3 + Math.sin(t.t * 4) * 0.12;
        t.group.visible = t.life > 7 || Math.floor(t.t * 6) % 2 === 0;
        if (t.inside) {
          if (locked) {
            t.guardWarnT = (t.guardWarnT ?? 0) - dt;
            if (t.guardWarnT <= 0) {
              t.guardWarnT = 2.2;
              this.toast(`⚠ 先清掉 ${t.guardsLeft} 个护卫才能领取！`, '#e0452a');
            }
          } else {
            this.activateTotem(t);
          }
        } else if (t.life <= 0) { this.removeTotem(i); continue; }
      } else {
        // 已立誓：图腾本身不限时（增益只在圈内生效），但誓约 45 秒后自然消退
        t.remain -= dt;
        t.prog.uniforms.uProg.value = Math.max(0, t.remain / TOTEM_DURATION);
        t.prog.uniforms.uAlpha.value = t.inside ? 0.85 : 0.5;
        (t.disc.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.3 : 0.1;
        // 站在里面时光柱收窄变淡，不挡视线；离开后仍可远远看到
        const bm = t.beam.material as THREE.MeshBasicMaterial;
        bm.opacity = t.inside ? 0.1 : 0.22;
        (t.beam.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = t.inside ? 0.25 : 0.55;
        t.badge.visible = !t.inside;
        t.group.visible = t.remain > 6 || Math.floor(t.t * 6) % 2 === 0;
        if (t.inside) this.buffs[t.kind] = Math.max(this.buffs[t.kind], t.remain);
        // 誓约范围：从图腾算起半个球面。超出即誓约失效
        if (dist(t.dir, p.dir) > MERIDIAN_REACH) {
          this.breakSworn(t, '誓约被抛在身后…');
          this.removeTotem(i);
          continue;
        }
        if (t.remain <= 0) {
          this.world(t.dir, 2, _sp);
          this.fx.burst(_sp, TOTEM_DEF[t.kind].color, 24, 9, 0.35, 0.7);
          this.fx.ring(_sp, TOTEM_DEF[t.kind].color, 20, 12, 0.25, 0.5);
          this.breakSworn(t, '誓约到点了，图腾消散');
          this.removeTotem(i);
          continue;
        }
      }
      (t.ring.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.95 : 0.5 + Math.sin(t.t * 4) * 0.2;
    }
    this.legendaryActive = !!(this.sworn && this.sworn.rare);
  }

  /** at：P2 谜团信标开出超频神器时直接在信标原地生成+激活，跳过「找新位置」的流程；
   *  skipGuards：同一场景下不再叠加 P1 的护卫战，盲盒自己的奖惩已经算过一遍了。
   *  返回生成的 Totem（找不到落点时返回 undefined），供调用方立即 activateTotem()。 */
  private spawnTotem(bad: boolean, force?: TotemKind, rare = false, at?: THREE.Vector3, skipGuards = false): Totem | undefined {
    const p = this.p;
    const r = Math.random();
    let kind: TotemKind;
    if (force) kind = force;
    else if (bad && r < 0.6) kind = this.weather.kind === 'rain' ? 'thunder' : 'frost';
    else if (this.hp < this.s.maxHp * 0.5 && r < 0.5) kind = 'heal';
    else kind = (['heal', 'power', 'range'] as TotemKind[])[Math.floor(Math.random() * 3)];

    const dir = new THREE.Vector3();
    const tan = new THREE.Vector3();
    let ok = false;
    if (at) {
      dir.copy(at);
      randomTangent(dir, tan);
      ok = true;
    } else {
      // 2026-12：普通 13~23 → 20~34，传说 38~62——拉开跑过去的距离，
      // 让箭头「越近越急」的心跳动画和边缘光晕真的有一段「靠近」的过程可演，
      // 而不是一出生就已经近在咫尺，走两步就能白捡
      const reach = force === 'zone' ? 10 + Math.random() * 6 : rare ? 38 + Math.random() * 24 : 20 + Math.random() * 14;
      for (let i = 0; i < 10 && !ok; i++) {
        randomTangent(p.dir, tan);
        dir.copy(p.dir);
        rotateAlong(dir, tan, reach / R);
        ok = this.planet.heightAt(dir) > 0.3;
      }
    }
    if (!ok) return;

    const def = TOTEM_DEF[kind];
    const baseH = this.planet.heightAt(dir) - 0.05;
    const b = buildTotem(kind, new Drape(this.planet, dir, tan, baseH));
    b.group.position.copy(dir).multiplyScalar(R + baseH);
    orient(b.group, dir, tan);
    this.scene.add(b.group);

    const arrow = document.createElement('div');
    arrow.className = 'tarrow' + (rare ? ' rare' : '');
    arrow.style.background = rare ? '#ffd54a' : def.css;
    arrow.innerHTML = `<i>${rare ? '★' : def.icon}</i><b></b>`;
    this.elFloat.appendChild(arrow);
    const zone = force === 'zone';
    // 传说图腾存留更短（24s 而非 40s）：逼你立刻决定要不要冲，而不是慢慢晃过去
    const totem: Totem = {
      kind, dir, tan, ...b, life: zone ? 60 : rare ? 24 : 40, t: 0, active: zone, remain: zone ? ZONE_NEED : 0,
      inside: false, arrow, sparkT: 0, claimed: false, rare,
    };
    this.totems.push(totem);
    // 刷出时：全屏提示 + 音效 + 地面扩散冲击环，不会错过；传说级再加一层更华丽的音效和镜头冲击
    if (!zone) {
      sfx.spawn();
      if (rare && OVERCLOCK_KINDS.has(kind)) {
        // 超频神器：比传说图腾更高一档，措辞和配色都单独区分，别和日常的「传说」混在一起
        sfx.ultReady();
        this.shake = Math.max(this.shake, 0.5);
        // P1 风险守卫：刷新时立刻围一圈精英护卫，逼你先扛住一波小规模战斗才能领取
        if (!skipGuards) this.spawnTotemGuards(totem, dir, tan);
        const guardMsg = totem.guardsLeft ? ` · 先清掉 ${totem.guardsLeft} 个护卫才能领取` : '';
        this.toast(`⚡ 超频神器降临：${def.name}！${def.desc}${guardMsg} ⚡`, def.css);
      } else if (rare) {
        sfx.ultReady();
        this.shake = Math.max(this.shake, 0.45);
        this.toast(`★ 传说·${def.name}降临！效果大幅增强，仅存留 24 秒 ★`, '#ffd54a');
      } else {
        this.toast(this.sworn ? `${def.name}出现了！ 立誓会顶掉旧誓约 · 站进圈内` : `${def.name}出现了！ 站进圈内立誓 · 看${def.icon}字光柱`, def.css);
      }
    }
    this.world(dir, 1, _sp);
    this.fx.ring(_sp, rare ? 0xffd54a : def.color, rare ? 40 : 26, rare ? 20 : 14, 0.3, rare ? 0.9 : 0.6);
    if (zone) this.toast(`守点出现！ 站进圈内坚持 ${ZONE_NEED} 秒（敌人会变多）`, '#c8901a');
    return totem;
  }

  private removeTotem(i: number) {
    const t = this.totems[i];
    if (this.sworn === t) this.sworn = null;
    this.scene.remove(t.group);
    t.arrow.remove();
    t.prog.dispose();
    this.totems.splice(i, 1);
  }

  /** 解除旧誓约：把图腾变回「待占领」的雕像 */
  private breakSworn(t: Totem, msg: string) {
    if (this.sworn !== t) return;
    this.sworn = null;
    t.claimed = false;
    t.active = false;
    this.toast(msg, '#7a7f9a');
  }

  /** 立誓：全场只能有一个誓约。占领后图腾不限时生效。新誓约会顶掉旧的。 */
  private activateTotem(t: Totem) {
    const def = TOTEM_DEF[t.kind];
    const overclock = OVERCLOCK_KINDS.has(t.kind);
    if (this.sworn && this.sworn !== t) this.breakSworn(this.sworn, '旧誓约已断');
    t.active = true;
    t.claimed = true;
    // 超频神器：时长就是 TOTEM_DEF 里标注的那个短窗口（质变级效果不该和普通图腾一样长）；
    // 传说图腾立誓后持续更久（45s → 63s），效果也更猛，是全场最值得冲的目标
    t.remain = overclock ? def.dur : t.rare ? TOTEM_DURATION * 1.4 : TOTEM_DURATION;
    this.sworn = t;
    t.group.visible = true;
    t.arrow.remove();

    this.world(t.dir, 2.5, _sp);
    this.fx.burst(_sp, def.color, t.rare ? 44 : 28, t.rare ? 16 : 12, 0.4, 0.8);
    this.fx.ring(_sp, def.color, t.rare ? 36 : 26, t.rare ? 20 : 15, 0.3, 0.6);
    this.shake = Math.max(this.shake, t.rare ? 0.45 : 0.3);
    sfx.totem();
    if (t.rare) sfx.levelup();
    if (overclock) {
      // 入场顿帧：短暂近乎定格再弹回正常速度，把「质变降临」的瞬间单独标出来
      this.hitStop = Math.max(this.hitStop, 0.4);
      this.toast(`⚡ 超频：${def.name}已激活！${def.desc} ⚡`, def.css);
    } else {
      this.toast(t.rare ? `★ 立誓传说·${def.name}！效果翻倍 · ${def.desc} ★` : `已立誓：${def.name} · ${def.desc}`, t.rare ? '#ffd54a' : def.css);
    }
  }

  /** 开局抽一次天敌主题：这一局该怕什么、该先捡哪张卡，都在这里说清楚 */
  private announceTheme() {
    this.themeTold = true;
    const ids: ThemeId[] = ['burn', 'shell', 'rot'];
    this.theme = ids[Math.floor(Math.random() * ids.length)];
    const d = THEMES[this.theme];
    this.toast(d.told, d.css);
  }

  /** 地形词条播报：entry 在构造时已经定好（和 Planet 生成用的是同一个），这里只负责揭晓 */
  private announceTerrainEntry() {
    this.entryTold = true;
    if (!this.terrainEntry) return;
    this.toast(TERRAIN_ENTRIES[this.terrainEntry].told, TERRAIN_ENTRIES[this.terrainEntry].css);
  }

  /** P3 跨回合悬念：开局几秒后把上一局「差一点」的钩子重新摆出来，把结算页的惋惜感接力到这一局 */
  private announceSuspense() {
    this.suspenseTold = true;
    if (!this.suspenseHook) return;
    this.toast(`⏳ 上局${this.suspenseHook}——这局，冲过去！`, '#ffd54a');
  }

  /**
   * 主题强度随时间线性爬升，节奏对齐两个换季（SEASON_LEN*2 到顶），
   * 跨过 0.5 / 1.0 阈值各播报一次，让同一个主题在残局明显比开局更凶。
   */
  private themeIntensityStep() {
    const prev = this.themeIntensity;
    this.themeIntensity = Math.min(1, this.time / (SEASON_LEN * 2));
    if (prev < 0.5 && this.themeIntensity >= 0.5 && !this.themeMidTold) {
      this.themeMidTold = true;
      this.toast(THEME_ESCALATE[this.theme].mid, THEMES[this.theme].css);
    }
    if (prev < 1 && this.themeIntensity >= 1 && !this.themeFullTold) {
      this.themeFullTold = true;
      this.toast(THEME_ESCALATE[this.theme].full, THEMES[this.theme].css);
    }
  }

  private toast(msg: string, color: string) {
    const el = this.elToast;
    el.textContent = msg;
    el.style.background = color;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }

  private buffStep(dt: number) {
    const b = this.buffs;
    const p = this.p;
    this.chainCd -= dt;

    if (b.heal > 0) this.hp = Math.min(this.s.maxHp, this.hp + (this.legendaryActive ? 15 : 7) * dt);

    // 狂战之心：每 5 秒扣一层 2 点生命。低于 15% 血时停手，不至于被契约直接磨死
    if (this.bleed > 0) {
      this.bleedT -= dt;
      if (this.bleedT <= 0) {
        this.bleedT = 5;
        if (this.hp > this.s.maxHp * 0.15) {
          this.hp -= 2 * this.bleed;
          this.fx.burst(this.world(p.dir, 2.2, _sp), 0xc0304a, 4, 5, 0.24, 0.4);
        }
      }
    }

    if (b.thunder > 0) {
      this.thunderCd -= dt;
      if (this.thunderCd <= 0) {
        this.thunderCd = this.legendaryActive ? 0.35 : 0.65;
        this.strike();
      }
    }

    // 增益光环：脚下冒出对应颜色的光点
    this.auraT -= dt;
    if (this.auraT <= 0) {
      this.auraT = 0.16;
      for (const k of Object.keys(b) as TotemKind[]) {
        if (b[k] <= 0) continue;
        this.world(p.dir, 0.3, _sp);
        this.fx.burst(_sp, TOTEM_DEF[k].color, 1, 3.5, 0.3, 0.7);
      }
      if (b.frost > 0) this.fx.ring(this.world(p.dir, 0.3, _sp), 0xbfefff, 10, 18 * 0.9, 0.18, 0.5);
    }
  }

  /** 雷霆图腾：随机劈一只范围内的敌人 */
  private strike() {
    let pick: Enemy | null = null;
    let n = 0;
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, this.p.dir) > 30) continue;
      n++;
      if (Math.random() < 1 / n) pick = e;
    }
    if (!pick) return;
    this.damage(pick, this.dmg * 2, true);
    const h = Math.max(this.planet.heightAt(pick.dir), -0.1);
    for (let k = 0; k < 9; k++) {
      _col.copy(pick.dir).multiplyScalar(R + h + k * 2.4);
      this.fx.burst(_col, k % 2 ? 0xffffff : 0xfff0a0, 2, 2, 0.5, 0.22);
    }
    this.world(pick.dir, 0.3, _sp);
    this.fx.ring(_sp, 0xffe14a, 14, 12, 0.3, 0.35);
    this.shake = Math.max(this.shake, 0.35);
    sfx.thunder();
  }

  /**
   * 雷达：以玩家为中心、镜头朝向为「上」。
   * 图腾/宝箱/Boss 用醒目图标，超出范围的贴边显示；普通敌人是小红点。
   */
  private radar() {
    const cv = this.elRadar;
    const g = cv.getContext('2d')!;
    const S = cv.width, C = S / 2, RR = C - 6, RANGE = 42;
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(C, C, RR + 3, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 2;
    for (const f of [0.33, 0.66, 1]) {
      g.beginPath();
      g.arc(C, C, RR * f, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(C, 6); g.lineTo(C, S - 6); g.moveTo(6, C); g.lineTo(S - 6, C);
    g.stroke();

    const p = this.p;
    const right = _rr.crossVectors(p.heading, p.dir).normalize();
    const place = (d: THREE.Vector3, edge: boolean) => {
      if (!tangentToward(p.dir, d, _rt)) return null;
      const dd = dist(p.dir, d);
      const x = _rt.dot(right), y = _rt.dot(p.heading);
      let rr = (Math.min(dd, RANGE) / RANGE) * RR;
      if (edge && dd > RANGE) rr = RR;
      return { x: C + x * rr, y: C - y * rr, far: dd > RANGE, dd };
    };

    // 敌人：小红点
    g.fillStyle = 'rgba(255,90,90,0.85)';
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const q = place(e.dir, false);
      if (!q || q.far) continue;
      const big = e.kind === 'boss' || e.elite;
      g.beginPath();
      g.arc(q.x, q.y, big ? 7 : 3.4, 0, Math.PI * 2);
      g.fillStyle = e.kind === 'boss' ? '#ff3a8a' : big ? '#ffb84a' : 'rgba(255,90,90,0.85)';
      g.fill();
    }

    const pulse = 1 + Math.sin(this.time * 6) * 0.18;
    const mark = (q: { x: number; y: number; far: boolean }, css: string, label: string) => {
      const r = 15 * (q.far ? 1 : pulse);
      g.beginPath();
      g.arc(q.x, q.y, r, 0, Math.PI * 2);
      g.fillStyle = css;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = '800 17px "PingFang SC","Microsoft YaHei",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, q.x, q.y + 1);
    };
    for (const t of this.totems) {
      const q = place(t.dir, true);
      if (q) mark(q, TOTEM_DEF[t.kind].css, TOTEM_DEF[t.kind].icon);
    }
    for (const c of this.chests) {
      const q = place(c.dir, true);
      if (q) mark(q, '#d8a91a', '宝');
    }
    g.restore();

    // 玩家：中心的小三角（朝上 = 镜头朝向）
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(C, C - 11);
    g.lineTo(C - 8, C + 8);
    g.lineTo(C + 8, C + 8);
    g.closePath();
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#0b1020';
    g.stroke();
  }

  private totemArrows() {
    const w = window.innerWidth, h = window.innerHeight;
    const targets: { pos: THREE.Vector3; dir: THREE.Vector3; arrow: HTMLElement }[] = [
      ...this.totems.filter((t) => !t.active || t.kind === 'zone').map((t) => ({ pos: t.group.position, dir: t.dir, arrow: t.arrow })),
      ...this.chests.map((c) => ({ pos: c.group.position, dir: c.dir, arrow: c.arrow })),
      ...this.mysteries.map((m) => ({ pos: m.group.position, dir: m.dir, arrow: m.arrow })),
    ];
    for (const t of targets) {
      _w2.copy(t.pos).project(this.camera);
      let x = _w2.x, y = _w2.y;
      const behind = _w2.z > 1;
      const off = behind || Math.abs(x) > 0.9 || Math.abs(y) > 0.86;
      t.arrow.style.display = off ? 'flex' : 'none';
      if (!off) continue;
      if (behind) { x = -x; y = -y; if (Math.hypot(x, y) < 0.02) y = -1; }
      const m = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.84, 1e-3);
      x /= m; y /= m;
      t.arrow.style.left = (x * 0.5 + 0.5) * w + 'px';
      t.arrow.style.top = (-y * 0.5 + 0.5) * h + 'px';
      // 越近越「大」越紧迫：图标和边框随距离放大，把「快到手了」变成看得见的尺寸变化
      const d = dist(t.dir, this.p.dir);
      const near = Math.max(0, Math.min(1, 1 - d / 70));
      const icon = t.arrow.firstElementChild as HTMLElement | null;
      if (icon) icon.style.fontSize = (22 + near * 16) + 'px';
      t.arrow.style.borderWidth = (3 + near * 4) + 'px';
      t.arrow.lastElementChild!.textContent = Math.round(d) + 'm';
      // 「心跳」加速：箭头脉冲动画随距离拉近而变快，像心跳越跳越急，把「快到手了」变成能感知的节奏
      const rare = t.arrow.classList.contains('rare') || t.arrow.classList.contains('mystery');
      const base = rare ? 0.55 : 1.1;
      const min = rare ? 0.28 : 0.5;
      t.arrow.style.animationDuration = (base - near * (base - min)).toFixed(2) + 's';
    }
  }

  /**
   * 屏幕边缘金色光晕：只要场上有传说图腾/宝箱，就给一层随距离增强的氛围光，
   * 让玩家即使没看箭头，也能从画面边缘的"诱惑感"里意识到「附近有大奖」。
   */
  private legendGlowStep() {
    let minD = Infinity;
    for (const t of this.totems) if (t.rare) minD = Math.min(minD, dist(t.dir, this.p.dir));
    for (const c of this.chests) if (c.rare) minD = Math.min(minD, dist(c.dir, this.p.dir));
    if (minD === Infinity) {
      this.elLegendGlow.style.opacity = '0';
      return;
    }
    const near = Math.max(0, Math.min(1, 1 - minD / 60));
    this.elLegendGlow.style.opacity = (0.1 + near * 0.65).toFixed(2);
    this.elLegendGlow.style.animationDuration = (1.6 - near * 1.0).toFixed(2) + 's';
  }

  /**
   * 超频神器生效中的全屏氛围色：和「传说目标在附近」的金色光晕是两种语义——
   * 这个不是在诱惑你去拿，而是在宣告「质变已经发生」，所以用更浓烈、更贴色的 vignette。
   * 临近结束的最后 2.5 秒加快闪烁节奏，像一个「快没了」的倒计时信号。
   */
  private ocVignetteStep() {
    const kind = (['stasis', 'chainbolt', 'crimson'] as TotemKind[]).find((k) => this.buffs[k] > 0);
    if (!kind) {
      this.elOcVignette.classList.remove('on', 'ending');
      return;
    }
    this.elOcVignette.style.setProperty('--oc', OVERCLOCK_VIGNETTE[kind] ?? 'rgba(255,255,255,.5)');
    this.elOcVignette.classList.add('on');
    this.elOcVignette.classList.toggle('ending', this.buffs[kind] <= 2.5);
  }

  // ── 刷怪（比上一版温和：前 40 秒是热身，之后缓慢爬坡）
  private spawnStep(dt: number) {
    const t = this.time;
    const zoneOn = this.totems.some((x) => x.kind === 'zone');
    const warm = Math.min(1, t / 40);
    // 下一星球的轻量难度差异化：每级 +12% 刷怪节奏、+2 同屏上限
    const diffMul = 1 + this.planetLv * 0.12;
    const rate = (0.5 + t / 95) * (0.5 + 0.5 * warm) * (zoneOn ? 1.7 : 1) * diffMul;
    const cap = Math.min(38, 12 + t / 7) + (zoneOn ? 12 : 0) + this.planetLv * 2;
    this.eventCd -= dt;
    if (this.eventCd <= 0 && !this.boss) {
      this.eventCd = 70;
      this.runEvent();
    }
    if (this.swarmLeft > 0) {
      this.swarmAcc += dt * 6;
      while (this.swarmAcc >= 1 && this.swarmLeft > 0) {
        this.swarmAcc -= 1;
        this.swarmLeft--;
        const r = Math.random();
        const kind: Kind = r < 0.5 ? 'bug' : r < 0.8 ? 'moth' : r < 0.92 && this.time > 40 ? 'spitter' : this.time > 90 ? 'boar' : 'bug';
        this.spawn(false, false, kind, Math.random() * 6.283, 0.5 + Math.random() * 0.12);
      }
    }
    this.spawnAcc += Math.min(5, rate) * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length < cap) this.spawn(false);
    }
    if (t >= this.nextElite) {
      this.nextElite += 50;
      this.spawn(true);
      sfx.boss();
    }
    // 普通 Boss 在终局之后不再刷新：否则新 Boss 会把 this.boss 顶掉，终局 Boss 的引用就丢了
    if (!this.finale && t >= this.nextBoss) {
      this.nextBoss += 180;
      const b = this.spawn(false, true);
      this.bossN++;
      sfx.boss();
      // 三种形态各自提示要害：冲锋者防冲撞，召唤者防杂兵淹没，践踏者防贴脸砸地
      const hint = b?.form === 1 ? 'Boss 来袭！ 它在远处召唤杂兵，别被淹没'
        : b?.form === 2 ? 'Boss 来袭！ 贴身蓄力后会原地砸地，躲开红圈'
        : 'Boss 来袭！ 小心它的冲锋';
      this.toast(hint, '#a02a6a');
    }
    // 四季徽章：完整撑过一季（还活着）就点亮对应徽章；集满 4 个才解锁终局 Boss
    const crossed = Math.min(4, Math.floor(t / SEASON_LEN));
    if (crossed > this.seasonIdx) {
      for (let s = this.seasonIdx; s < crossed; s++) {
        this.badges[s] = true;
        // 生命是唯一不能"读取时乘"的一项：maxHp 被升级卡反复读写（升卡时还会按它裁血），
        // 加个 getter 会让那些 `hp = Math.min(hp, s.maxHp)` 把血错误地裁掉。
        // 好在每枚徽章只会 false→true 一次，所以这里一次性加血与"永久 +15"数学等价，也不会重复计入。
        this.s.maxHp += BADGE_BONUS.hp;
        this.hp = Math.min(this.s.maxHp, this.hp + BADGE_BONUS.hp);
        // 不再只是一条 toast：把徽章塞进顶部展示队列，复用升级卡样式自动播放一遍
        this.queue.push({ label: `${SEASON_NAMES[s]}季徽章`, mode: 'badge', season: s });
      }
      this.seasonIdx = crossed;
      // 换季是个容易被战斗淹没的时刻：专门给一次全屏闪光 + 震屏 + 独立音效，
      // 不再和升级音混在一起，才会被注意到
      sfx.season();
      this.shake = Math.max(this.shake, 0.4);
      this.kick = Math.max(this.kick, 0.8);
      this.elFlash.classList.remove('on');
      void this.elFlash.offsetWidth;
      this.elFlash.classList.add('on');
      this.showNext();
    }
    // 终局：守夜之夜。集满四季徽章才会刷出最后一只 Boss，打倒它就赢下这一局
    if (!this.finale && this.badges.every(Boolean)) {
      this.finale = true;
      // 上一只 Boss 清场：同时在场会同时冲锋，也分不清该打谁。
      // 直接移除而不是让它 hp=0 走击杀结算，否则会白送一次 Boss 宝箱和结算星尘
      if (this.boss) {
        const i = this.enemies.indexOf(this.boss);
        if (i >= 0) this.enemies.splice(i, 1);
        this.scene.remove(this.boss.group);
        this.boss.mats.forEach((m) => m.dispose());
        this.boss.shadow.geometry.dispose();
      }
      this.boss = null;
      this.finaleBoss = this.spawn(false, true);
      if (!this.finaleBoss) {
        // 极端情况（找不到落点）不能让胜利条件从此无法触发：下一帧再试
        this.finale = false;
        return;
      }
      this.bossN++;
      sfx.boss();
      this.elFlash.classList.remove('on');
      void this.elFlash.offsetWidth;
      this.elFlash.classList.add('on');
      this.toast('守夜之夜：最后一只 Boss 来了，打倒它就赢下这一局', '#a02a6a');
    }
  }

  /** 定时事件：怪潮 / 包围 / 守点，把节奏拉出高低起伏 */
  private runEvent() {
    const pick = Math.random();
    sfx.boss();
    this.shake = Math.max(this.shake, 0.5);
    if (pick < 0.34 || this.totems.some((x) => x.kind === 'zone')) {
      this.swarmLeft = 28;
      this.toast('怪潮来袭！ 四面八方都是怪', '#c0306a');
    } else if (pick < 0.67) {
      const gap = Math.floor(Math.random() * 10);
      for (let k = 0; k < 10; k++) {
        if (k !== gap) this.spawn(false, false, 'bug', (k / 10) * 6.283, 0.5);
      }
      this.toast('包围！ 找缺口突围（贴脸冲刺能擦出无敌）', '#c0306a');
    } else {
      this.spawnTotem(false, 'zone');
    }
  }

  private spawn(elite: boolean, boss = false, force?: Kind, ang?: number, rad?: number, anchorDir?: THREE.Vector3, anchorHeading?: THREE.Vector3): Enemy | null {
    const t = this.time;
    const r = Math.random();
    let kind: Kind = 'bug';
    if (force) kind = force;
    else if (boss) kind = 'boss';
    else if (elite) kind = Math.random() < 0.5 ? 'beetle' : 'bug';
    // 主题强度越高，当季天敌的直接刷新概率再加码，叠加在下面的「基础小怪→天敌」置换之上
    else if (t > 60 && r < Math.min(0.22, 0.05 + t / 900) + (this.theme === 'shell' ? this.themeIntensity * 0.1 : 0)) kind = 'beetle';
    else if (t > 25 && r < 0.35 + (this.theme === 'burn' ? this.themeIntensity * 0.15 : 0)) kind = 'moth';
    if (!boss && !elite && !force && t > 90 && Math.random() < 0.09) kind = 'boar';
    // 本局主题：基础小怪换成该主题的兵种，天敌要占满视野才谈得上「克制」
    if (!boss && !force && (kind === 'bug' || kind === THEMES[this.theme].kind)) kind = THEMES[this.theme].kind;
    if (!boss && !elite && !force && kind === 'bug' && t > 40 && Math.random() < 0.12) kind = 'spitter';

    // Boss 形态：终局 Boss 固定从践踏者（2）起手，残血过半才会被 ai() 的狂暴检测改写成冲锋者（0）；
    // 普通 Boss#1（bossN===0）固定冲锋者，之后每一只从召唤者/践踏者里挑一个不同于上一只的形态
    let form = 0;
    if (boss) {
      if (this.finale) form = 2;
      else if (this.bossN > 0) {
        const pick = [1, 2].filter((f) => f !== this.lastBossForm);
        form = pick[Math.floor(Math.random() * pick.length)] ?? (Math.random() < 0.5 ? 1 : 2);
      }
      this.lastBossForm = form;
    }

    const def = KINDS[kind];
    const b = buildEnemy(kind);
    const hpMul = (boss ? (1 + this.bossN * 0.7) * (this.finale ? 1.4 : 1) : (1 + t / 240) * (elite ? 5 : 1)) * (1 + this.planetLv * 0.1);
    const hp = def.hp * hpMul;
    const e: Enemy = {
      kind, dir: new THREE.Vector3(), tan: new THREE.Vector3(), hp, maxHp: hp,
      speed: def.speed * (0.9 + Math.random() * 0.2) * (1 + Math.min(0.35, t / 500)) * (elite ? 0.85 : 1),
      radius: def.radius * (elite ? 1.5 : 1), dmg: def.dmg * (1 + t / 520) * (elite ? 1.4 : 1) * (1 + this.planetLv * 0.08), xp: def.xp * (elite ? 8 : 1),
      ...b, flash: 0, knock: 0, phase: Math.random() * 6, orbCd: 0, side: Math.random() < 0.5 ? 1 : -1, elite, squash: 0,
      cd: boss ? 3 : 1.5 + Math.random() * 2, state: 0, st: 0, gh: 1, wet: false,
      baseColor: def.color, lit: 1, turn: def.turn, hitPulse: false,
      form, cd2: boss ? 4 : 0, summoned: false, enraged: false, moveSpd: 0,
    };
    if (elite) {
      b.group.scale.multiplyScalar(1.5);
      e.mat.color.lerp(new THREE.Color(0xffd54a), 0.45);
      e.baseColor = e.mat.color.getHex();
      setGlow(e, 'elite');
    }
    // 常规刷怪与精英只从暗面爬上来；Boss 与脚本事件（怪潮/包围）不受限制
    const darkOnly = !boss && !elite && ang === undefined && !anchorDir;
    if (!this.place(e, ang, rad, darkOnly, anchorDir, anchorHeading)) {
      e.mats.forEach((m) => m.dispose());
      e.shadow.geometry.dispose();
      return null;
    }
    // 出生朝向：正对玩家，玩家第一眼就能判断该绕哪一侧
    tangentToward(e.dir, this.p.dir, e.tan);
    this.syncEnemy(e, 0);
    this.scene.add(e.group);
    this.enemies.push(e);
    attachEnemyModel(e);
    if (boss) this.boss = e;
    return e;
  }

  /**
   * 把敌人放到玩家（或 anchorDir/anchorHeading 指定的锚点，如召唤者 Boss 身边）前方地平线附近的陆地上。
   * darkOnly：只允许出现在背光面（暗面），让「背光面出怪」成为真实威胁；
   * 找不到合适暗面再退化为任意方向，避免敌人生成被卡死。
   */
  private place(e: Enemy, ang?: number, rad?: number, darkOnly = false, anchorDir?: THREE.Vector3, anchorHeading?: THREE.Vector3): boolean {
    const baseDir = anchorDir ?? this.p.dir;
    const baseHeading = anchorHeading ?? this.p.heading;
    const tries = darkOnly ? 16 : 6;
    for (let pass = 0; pass < (darkOnly ? 2 : 1); pass++) {
      for (let i = 0; i < tries; i++) {
        if (ang === undefined) randomTangent(baseDir, e.tan);
        else e.tan.copy(baseHeading).applyQuaternion(_q.setFromAxisAngle(baseDir, ang));
        e.dir.copy(baseDir);
        rotateAlong(e.dir, e.tan, rad ?? 0.62 + Math.random() * 0.18);
        if (this.planet.heightAt(e.dir) <= -0.3) continue;
        // 这个暗面限制只该管 darkOnly 的常规刷怪；Boss/精英/脚本事件/锚点召唤走的是非 darkOnly 单 pass，
        // 不加 darkOnly 判断会把它们也锁进暗面——玩家白天站着时终局 Boss 永远落不了地。
        if (pass === 0 && darkOnly && e.dir.dot(this.sun) > 0.35) continue;
        return true;
      }
      // 指定的角度/半径找不到合法的暗面落点时，退化为自由方向再试
      ang = undefined;
      rad = undefined;
    }
    return false;
  }

  /** 特殊敌人的行为，返回 { mv: 前进速度系数（负数=后退）, strafe: 侧向速度系数 }；
   *  strafe 的方向由 e.dir × e.tan 决定，在 enemyStep() 里作为独立的一次旋转叠加到 mv 之上 */
  private ai(e: Enemy, dt: number): { mv: number; strafe: number } {
    const p = this.p;
    const lock = e.state === 2 || (e.kind === 'boar' && e.state >= 1 && !(e.state === 1 && e.st > 0.35));
    // 面朝：只转向玩家，绝不瞬移。跑到球背面的敌人得自己沿大圆爬回来
    if (!lock && tangentToward(e.dir, p.dir, _t)) {
      e.tan.lerp(_t, Math.min(1, dt * e.turn));
      e.tan.addScaledVector(e.dir, -e.tan.dot(e.dir));
      if (e.tan.lengthSq() < 1e-6) randomTangent(e.dir, e.tan);
      e.tan.normalize();
    }
    e.cd -= dt;
    const d = dist(e.dir, p.dir);

    if (e.kind === 'spitter') {
      // 高地词条：喷吐者自己站上高地（和玩家同一套地形红利）时，索敌/维持输出的距离同步放宽
      const highlandBoost = this.terrainEntry === 'highland' && this.planet.heightAt(e.dir) > 4.2;
      const engageD = highlandBoost ? 30 : 22;
      const farD = highlandBoost ? 20 : 14;
      if (e.state === 1) {
        e.st -= dt;
        e.flash = Math.max(e.flash, 0.35);
        e.squash = 0.5;
        if (e.st <= 0) {
          const perHit = 8 * (1 + this.time / 520);
          if (this.theme === 'rot' && this.themeIntensity >= 0.5) {
            // 腐毒主题强度过半：单发吐毒变三连发，扇面散开，单发伤害打折换总威胁面变大
            for (let k = -1; k <= 1; k++) {
              this.spit(e, _spitT.copy(e.tan).applyQuaternion(_q.setFromAxisAngle(e.dir, k * 0.28)), perHit * 0.75, true);
            }
          } else {
            this.spit(e, e.tan, perHit, true);
          }
          e.state = 0;
          e.cd = 2.2 + Math.random();
        }
        return { mv: 0, strafe: 0 };
      }
      if (e.cd <= 0 && d < engageD) { e.state = 1; e.st = 0.45; return { mv: 0, strafe: 0 }; }
      return { mv: d > farD ? 1 : d < 9 ? -0.9 : 0.15, strafe: 0 }; // 保持在 9~farD 米处远程输出
    }

    if (e.kind === 'boss') {
      // 终局 Boss 专属：残血过半触发一次性阶段切换——形态2（践踏者）直接改写成
      // 形态0（冲锋者），且冲锋结束后会额外召唤 1 只杂兵，组合成最终阶段的夹击；
      // 无缝切换，不加无敌真空期
      if (this.finaleBoss === e && !e.enraged && e.hp <= e.maxHp * 0.5) {
        e.enraged = true;
        e.form = 0;
        e.state = 0;
        e.cd = 1.4;
        if (e.tele) e.tele.visible = false;
        this.world(e.dir, 1.6 * e.group.scale.y, _sp);
        this.fx.burst(_sp, 0x0a0a12, 32, 15, 0.55, 0.75);
        this.fx.burst(_sp, 0xff2a4a, 22, 12, 0.4, 0.6);
        this.shake = Math.max(this.shake, 1);
        this.hitStop = Math.max(this.hitStop, 0.3);
        this.kick = Math.max(this.kick, 1.6);
        sfx.boss();
        this.toast('Boss 残血狂暴！ 冲锋 + 召唤双重夹击', '#a02a6a');
      }

      if (e.form === 1) {
        // 形态1·召唤者：和玩家保持 6~10 米远程距离，e.cd 管召唤节奏（环形落地 2 只 bug），
        // e.cd2 管三连扇形吐毒节奏，两条冷却各走各的
        e.cd2 -= dt;
        if (e.cd <= 0) { e.cd = 4.5; this.summonRing(e, 2); }
        if (e.state === 1) {
          e.st -= dt;
          e.flash = Math.max(e.flash, 0.35);
          if (e.st <= 0) {
            for (let k = -1; k <= 1; k++) {
              this.spit(e, _spitT.copy(e.tan).applyQuaternion(_q.setFromAxisAngle(e.dir, k * 0.3)), 10, true);
            }
            e.state = 0;
            e.cd2 = 6;
          }
          return { mv: 0, strafe: 0 };
        }
        if (e.cd2 <= 0 && d < 22) { e.state = 1; e.st = 0.4; return { mv: 0, strafe: 0 }; }
        return { mv: d > 10 ? 1 : d < 6 ? -0.6 : 0.15, strafe: 0 };
      }

      if (e.form === 2) {
        // 形态2·践踏者：贴身蓄力 → 原地砸地 AOE → 僵直，纯范围判定，没有位移冲锋
        if (e.state === 1) {
          e.st -= dt;
          if (e.tele) {
            this.updateStompTele(e, 5);
            e.tele.visible = true;
            (e.tele.material as THREE.MeshBasicMaterial).opacity = 0.26 + 0.2 * Math.sin(this.time * 22);
          }
          e.flash = Math.max(e.flash, 0.35);
          if (e.st <= 0) {
            if (e.tele) e.tele.visible = false;
            e.state = 3;
            e.st = 0.6;
            this.shake = Math.max(this.shake, 0.6);
            this.world(e.dir, 1.2, _sp);
            this.fx.ring(_sp, 0xff5a3a, 28, 13, 0.3, 0.5);
            if (this.invuln <= 0 && dist(e.dir, p.dir) < 5 && !(!p.grounded && p.height - this.planet.heightAt(p.dir) > 1.3)) {
              this.hurt(20);
            }
          }
          return { mv: 0, strafe: 0 };
        }
        if (e.state === 3) {
          e.st -= dt;
          e.squash = Math.max(e.squash, 0.3);
          if (e.st <= 0) { e.state = 0; e.cd = 2.6; }
          return { mv: 0, strafe: 0 };
        }
        if (e.cd <= 0 && d < 6) { e.state = 1; e.st = 1.0; return { mv: 0, strafe: 0 }; }
        return { mv: 1, strafe: 0 };
      }

      // 形态0·冲锋者：蓄力 → 冲锋 → 8 向放射毒液 → 硬直，是教学基准形态，普通 Boss#1 固定用它
      if (e.state === 1) {
        e.st -= dt;
        e.flash = Math.max(e.flash, 0.4 + 0.3 * Math.sin(this.time * 30));
        if (e.st <= 0) { e.state = 2; e.st = 0.7; }
        return { mv: 0, strafe: 0 };
      }
      if (e.state === 2) {
        e.st -= dt;
        if (e.st <= 0) {
          e.state = 0;
          e.cd = 3.2;
          // 冲锋结束：放射一圈毒液
          for (let k = 0; k < 8; k++) {
            this.spit(e, _spitT.copy(e.tan).applyQuaternion(_q.setFromAxisAngle(e.dir, (k * Math.PI) / 4)), 14);
          }
          this.shake = Math.max(this.shake, 0.5);
          // 终局 Boss 狂暴之后：冲锋结束顺带召唤 1 只杂兵，逼玩家在冲锋间隙也不能摸鱼
          if (e.enraged) this.summonRing(e, 1);
        }
        return { mv: 4.4, strafe: 0 };
      }
      if (e.cd <= 0) { e.state = 1; e.st = 0.8; return { mv: 0, strafe: 0 }; }
      return { mv: 1, strafe: 0 };
    }
    if (e.kind === 'boar') {
      // 野猪：锁定 → 地面红条预警 → 直线冲锋 → 撞空后眩晕（受到的伤害 ×1.5）
      if (e.state === 1) {
        e.st -= dt;
        if (e.tele) {
          this.updateTele(e);
          e.tele.visible = true;
          (e.tele.material as THREE.MeshBasicMaterial).opacity = 0.28 + 0.22 * Math.sin(this.time * 26);
        }
        e.flash = Math.max(e.flash, 0.3);
        if (e.st <= 0) { e.state = 2; e.st = 1.0; }
        return { mv: 0, strafe: 0 };
      }
      if (e.state === 2) {
        e.st -= dt;
        if (e.tele) e.tele.visible = false;
        if (e.st <= 0) {
          e.state = 3;
          e.st = 1.3;
          this.fx.burst(this.world(e.dir, 1.2, _sp), 0xe8dcc0, 12, 6, 0.4, 0.5);
        }
        return { mv: 5.2, strafe: 0 };
      }
      if (e.state === 3) {
        e.st -= dt;
        e.squash = Math.max(e.squash, 0.3);
        if (e.st <= 0) { e.state = 0; e.cd = 2.8 + Math.random() * 1.5; }
        return { mv: 0, strafe: 0 };
      }
      if (e.cd <= 0 && d < 20 && d > 6) { e.state = 1; e.st = 0.95; return { mv: 0, strafe: 0 }; }
      return { mv: 1, strafe: 0 };
    }
    if (e.kind === 'beetle') {
      // 装甲虫：顶盾蓄力 → 直线冲撞 → 撞空僵直（僵直期正面减伤失效，见 bulletStep 的 beetle 分支）
      // 硬壳主题强度过半：冲撞更快、僵直更短，且撞空后有概率不等常规 cd 直接衔接第二次冲撞（二连冲）
      const shellHot = this.theme === 'shell' && this.themeIntensity >= 0.5;
      if (e.state === 1) {
        e.st -= dt;
        e.flash = Math.max(e.flash, 0.3);
        if (e.st <= 0) { e.state = 2; e.st = 0.75; }
        return { mv: 0, strafe: 0 };
      }
      if (e.state === 2) {
        e.st -= dt;
        if (e.st <= 0) {
          e.state = 3;
          e.st = shellHot ? 0.7 : 1.1;
          this.shake = Math.max(this.shake, 0.2);
        }
        return { mv: 3.6 + (this.theme === 'shell' ? this.themeIntensity * 1.4 : 0), strafe: 0 };
      }
      if (e.state === 3) {
        e.st -= dt;
        e.squash = Math.max(e.squash, 0.3);
        if (e.st <= 0) {
          if (shellHot && Math.random() < 0.5) { e.state = 1; e.st = 0.6; }
          else { e.state = 0; e.cd = 2.6 + Math.random() * 1.2; }
        }
        return { mv: 0, strafe: 0 };
      }
      if (e.cd <= 0 && d < 11 && d > 3) { e.state = 1; e.st = 0.6; return { mv: 0, strafe: 0 }; }
      return { mv: 1, strafe: 0 };
    }
    if (e.kind === 'moth') {
      // 折线逼近：e.side 周期性翻转制造 Z 字飘移；贴近玩家时偶发一记侧向急闪
      if (e.st > 0) {
        e.st -= dt;
        return { mv: 1, strafe: e.side * 2.4 };
      }
      if (e.cd <= 0) { e.side = -e.side; e.cd = 0.45 + Math.random() * 0.4; }
      if (d < 9 && Math.random() < dt * 0.7) e.st = 0.22;
      return { mv: 1, strafe: e.side * 0.6 };
    }
    if (e.kind === 'bug') {
      // 包抄：贴近后不再脸贴脸硬怼，往侧翼绕；挨打会把绕行方向甩到另一侧（见 damage()）
      const strafe = d < 5 ? e.side * 0.85 : d < 9 ? e.side * 0.4 : 0;
      return { mv: 1, strafe };
    }
    return { mv: 1, strafe: 0 };
  }

  private addPool(dir: THREE.Vector3) {
    if (this.pools.length >= 30) this.removePool(0);
    // 毒圈逐顶点贴合地形，不会被坡地顶进去或悬空
    const tan = randomTangent(dir, new THREE.Vector3());
    const baseH = this.planet.heightAt(dir);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xb44cff, transparent: true, opacity: 0.6, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const mesh = new THREE.Mesh(new Drape(this.planet, dir, tan, baseH).disc(2.6, 0.2, 28, 5), mat);
    mesh.position.copy(dir).multiplyScalar(R + baseH);
    orient(mesh, dir, tan);
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.pools.push({ dir: dir.clone(), life: 3.6, r: 2.6, mesh });
    this.fx.burst(this.world(dir, 0.5, _sp), 0xc77dff, 6, 4, 0.3, 0.4);
  }

  private removePool(i: number) {
    const q = this.pools[i];
    this.scene.remove(q.mesh);
    q.mesh.geometry.dispose();
    (q.mesh.material as THREE.Material).dispose();
    this.pools.splice(i, 1);
  }

  /** 野猪冲锋预警：每帧按当前朝向把红条贴到地形上 */
  private updateTele(e: Enemy) {
    if (!e.tele) return;
    e.tele.geometry.dispose();
    e.tele.geometry = new Drape(this.planet, e.dir, e.tan, Math.max(e.gh, -0.15), e.group.scale.x).strip(3.2, 18, 3.1, 0.22);
  }

  /** 践踏者 Boss（形态2）砸地预警：圆心就是 Boss 自己脚下，和冲锋条的长条不同，这里铺一整块贴地圆盘 */
  private updateStompTele(e: Enemy, rad: number) {
    if (!e.tele) return;
    e.tele.geometry.dispose();
    e.tele.geometry = new Drape(this.planet, e.dir, e.tan, Math.max(e.gh, -0.15), e.group.scale.x).disc(rad, 0.22, 32, 6);
  }

  /** 召唤者 Boss（形态1）/ 终局 Boss 狂暴后的组合技：以 boss 为圆心环形落地 n 只 bug，
   *  专属紫色染色（见 setGlow 的 'summoned' 分支）提醒玩家这不是该优先打的目标 */
  private summonRing(boss: Enemy, n: number) {
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + Math.random() * 0.5;
      const rad = (3 + Math.random() * 2) / R;
      const ne = this.spawn(false, false, 'bug', ang, rad, boss.dir, boss.tan);
      if (!ne) continue;
      ne.summoned = true;
      setGlow(ne, 'summoned');
      this.fx.burst(this.world(ne.dir, 1, _sp), 0x7a52d6, 10, 6, 0.3, 0.45);
    }
  }

  /** P1 风险守卫：超频神器刷新时围一圈精英护卫，写法照搬 summonRing 的环形落点，
   *  但用 elite（金色描边）而不是 summoned（紫色）染色，且归属记录在 Enemy.guardOf 上，
   *  供 reap() 清光后给图腾解锁——把「白捡神器」变成「先扛住一波小规模战斗」。 */
  private spawnTotemGuards(t: Totem, dir: THREE.Vector3, tan: THREE.Vector3) {
    const n = 3 + Math.floor(Math.random() * 2); // 3~4 只，规模故意压小，别喧宾夺主变成一场团战
    let spawned = 0;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + Math.random() * 0.4;
      const rad = (6 + Math.random() * 3) / R;
      const e = this.spawn(true, false, undefined, ang, rad, dir, tan);
      if (!e) continue;
      e.guardOf = t;
      spawned++;
    }
    if (spawned > 0) {
      t.guardsLeft = spawned;
      t.guardWarnT = 0;
    }
  }

  /** 毒圈：持续掉血，提醒玩家别站在原地 */
  private poolStep(dt: number) {
    const p = this.p;
    let inPool = false;
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const q = this.pools[i];
      q.life -= dt;
      if (q.life <= 0) {
        this.removePool(i);
        continue;
      }
      const k = Math.min(1, q.life / 0.8, (3.6 - q.life) / 0.25);
      q.mesh.scale.set(0.8 + 0.2 * k, 1, 0.8 + 0.2 * k);
      (q.mesh.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.42 * k;
      const playerIn = dist(q.dir, p.dir) < q.r;
      if (playerIn) inPool = true;
      // 以毒攻毒（k_mask_evo）：玩家站在池里时，反过来对池内敌人上持续毒伤
      if (playerIn && this.maskEvo) {
        for (const e of this.enemies) {
          if (e.hp <= 0 || dist(e.dir, q.dir) >= q.r) continue;
          const mt = (this.maskT.get(e) ?? 0) - dt;
          if (mt <= 0) {
            this.damage(e, 5, false);
            this.maskT.set(e, 0.4);
          } else {
            this.maskT.set(e, mt);
          }
        }
      }
    }
    if (inPool && this.invuln <= 0) {
      // 解毒面罩：每层毒伤减半（毒池基础 14/秒，没面罩踩进去就是重伤）
      const pois = 14 * Math.pow(0.5, this.mask);
      this.hp -= pois * dt;
      this.poisonT -= dt;
      if (this.poisonT <= 0) {
        this.poisonT = 0.25;
        this.fx.burst(this.world(p.dir, 2, _sp), 0xc77dff, 3, 3, 0.25, 0.4);
      }
      if (this.hp <= 0 && this.state === 'play') this.die();
    }
  }

  /** 野火余烬：主题强度过半后，moth 死亡留下的小片灼烧地面，写法照搬 addPool */
  private addBurnZone(dir: THREE.Vector3) {
    if (this.burnZones.length >= 20) this.removeBurnZone(0);
    const tan = randomTangent(dir, new THREE.Vector3());
    const baseH = this.planet.heightAt(dir);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe8452c, transparent: true, opacity: 0.55, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const mesh = new THREE.Mesh(new Drape(this.planet, dir, tan, baseH).disc(2, 0.2, 24, 4), mat);
    mesh.position.copy(dir).multiplyScalar(R + baseH);
    orient(mesh, dir, tan);
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.burnZones.push({ dir: dir.clone(), life: 2.6, r: 2, mesh });
    this.fx.burst(this.world(dir, 0.5, _sp), 0xff8a3d, 6, 5, 0.3, 0.45);
  }

  private removeBurnZone(i: number) {
    const q = this.burnZones[i];
    this.scene.remove(q.mesh);
    q.mesh.geometry.dispose();
    (q.mesh.material as THREE.Material).dispose();
    this.burnZones.splice(i, 1);
  }

  /** 灼烧余烬：贴脸收尾飞蛾的玩家，站进去会持续掉一点血——伤害只有毒池的一半，是惩罚不是主威胁 */
  private burnZoneStep(dt: number) {
    const p = this.p;
    let inBurn = false;
    for (let i = this.burnZones.length - 1; i >= 0; i--) {
      const q = this.burnZones[i];
      q.life -= dt;
      if (q.life <= 0) {
        this.removeBurnZone(i);
        continue;
      }
      const k = Math.min(1, q.life / 0.6, (2.6 - q.life) / 0.2);
      q.mesh.scale.set(0.8 + 0.2 * k, 1, 0.8 + 0.2 * k);
      (q.mesh.material as THREE.MeshBasicMaterial).opacity = 0.15 + 0.4 * k;
      if (dist(q.dir, p.dir) < q.r) inBurn = true;
    }
    if (inBurn && this.invuln <= 0) {
      this.hp -= 7 * dt;
      this.burnT -= dt;
      if (this.burnT <= 0) {
        this.burnT = 0.25;
        this.fx.burst(this.world(p.dir, 2, _sp), 0xff8a3d, 3, 3, 0.25, 0.4);
      }
      if (this.hp <= 0 && this.state === 'play') this.die();
    }
  }

  private spit(e: Enemy, tan: THREE.Vector3, dmg: number, pool = false) {
    if (this.spits.length > 120) return;
    const s: Spit = { dir: e.dir.clone(), tan: tan.clone(), life: 2.8, dmg, pool };
    rotateAlong(s.dir, s.tan, (e.radius + 0.6) / R);
    this.spits.push(s);
    sfx.shoot();
  }

  private spitStep(dt: number) {
    const p = this.p;
    this.spool.begin();
    for (let i = this.spits.length - 1; i >= 0; i--) {
      const s = this.spits[i];
      rotateAlong(s.dir, s.tan, (15 * dt) / R);
      s.life -= dt;
      let gone = s.life <= 0;
      if (!gone && this.invuln <= 0 && dist(s.dir, p.dir) < 1.5 && !(!p.grounded && p.height - this.planet.heightAt(p.dir) > 1.3)) {
        this.fx.burst(this.world(s.dir, 1.6, _sp), 0xc77dff, 8, 6, 0.3, 0.4);
        this.hurt(s.dmg);
        gone = true;
      }
      if (gone) {
        if (s.pool) this.addPool(s.dir);
        this.spits[i] = this.spits[this.spits.length - 1];
        this.spits.pop();
        continue;
      }
      // 撞山即消失：站在山脊背后，敌人的弹幕会打在坡上
      if (this.blocked(s.dir, p.dir, 1.6, 7)) {
        this.fx.burst(this.world(s.dir, 1.4), 0xc77dff, 4, 4, 0.24, 0.3);
        this.spits[i] = this.spits[this.spits.length - 1];
        this.spits.pop();
        continue;
      }
      this.spool.push(this.world(s.dir, 1.6), 0.62 + Math.sin(this.time * 18 + i) * 0.08, 0xc77dff);
    }
    this.spool.end();
  }

  // ── 敌人移动
  private enemyStep(dt: number) {
    const list = this.enemies;
    for (const e of list) {
      const { mv, strafe } = this.ai(e, dt);
      const spd = e.flash > 0.5 && e.state === 0 ? e.speed * 0.5 : e.speed;
      const slow = this.slowOf(e) * (e.wet && e.state !== 2 ? 0.6 : 1);
      // 记录本帧实际线速度，供 animateEnemy() 按位移快慢同步脚步动画倍速（见 enemy.ts moveSpd 注释）
      e.moveSpd = Math.hypot(mv, strafe) * spd * slow;
      rotateAlong(e.dir, e.tan, (mv * spd * slow * dt) / R);
      if (strafe !== 0) {
        // 侧向分量沿独立轴旋转，不碰 e.tan 本身——下面的 syncEnemy() 会把 tan 重新投影回新 dir 的切平面
        _side.crossVectors(e.dir, e.tan).normalize();
        rotateAlong(e.dir, _side, (strafe * spd * slow * dt) / R);
      }
      if (e.knock > 0.05) {
        rotateAlong(e.dir, e.tan, (-e.knock * dt) / R);
        e.knock *= Math.exp(-8 * dt);
      }
      e.orbCd -= dt;
      const wt = this.wetT2.get(e);
      if (wt !== undefined) {
        if (wt - dt <= 0) this.wetT2.delete(e);
        else this.wetT2.set(e, wt - dt);
      }
      // k_wet_evo·湿身领域：角色周身 3 米内的飞蛾持续续上「已浇灭」，不用再追着喂水弹
      if (this.wetAuraEvo && e.kind === 'moth' && dist(e.dir, this.p.dir) < 3) {
        this.wetT2.set(e, Math.max(this.wetT2.get(e) ?? 0, 0.4));
      }
    }
    // 互相挤开，避免叠成一坨
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const minD = (a.radius + b.radius) * 0.7;
        const d = dist(a.dir, b.dir);
        if (d >= minD || d < 1e-4) continue;
        _t.subVectors(a.dir, b.dir).normalize();
        const push = (minD - d) / 2 / R;
        a.dir.addScaledVector(_t, push);
        b.dir.addScaledVector(_t, -push);
      }
    }
    for (const e of list) this.syncEnemy(e, dt);
  }

  private syncEnemy(e: Enemy, dt: number) {
    e.dir.normalize();
    e.tan.addScaledVector(e.dir, -e.tan.dot(e.dir)).normalize();
    const gh = this.planet.heightAt(e.dir);
    e.gh = gh;
    e.wet = this.planet.lastFall > 0.3 || gh < 0.15;
    e.group.position.copy(e.dir).multiplyScalar(R + Math.max(gh, -0.15));
    orient(e.group, e.dir, e.tan);
    conformShadowToTerrain(e.shadow, (d) => this.planet.heightAt(d));
    // 背光面变暗：暗面爬来的怪在明暗交界线上会从黑影里显出轮廓
    const ndl = e.dir.dot(this.sun);
    e.lit += (Math.min(1, Math.max(0, ndl * 1.6 + 0.45)) - e.lit) * Math.min(1, dt * 3);
    // 季节性配色：在明暗调好的基础上叠一层当季色相（春绿/夏黄/秋橙/冬蓝）；
    // 之前只叠 0.15 太淡，几乎看不出换季，提到 0.32 才能一眼分辨出当前季节
    e.mat.color.setHex(e.baseColor).multiplyScalar(0.42 + 0.58 * e.lit).lerp(SEASON_MOB_TINT[this.season], 0.32);

    e.phase += dt * (e.kind === 'moth' ? 14 : 9);
    e.squash = Math.max(0, e.squash - dt * 7);
    // 受击挤压：瞬间压扁再弹回——叠在骨骼动画外层的轻量 juice，和骨骼本身无关
    const sq = e.squash * 0.35;
    e.inner.scale.set(1 + sq, 1 + Math.sin(e.phase) * 0.07 - sq, 1 + sq);
    // 飞蛾没有专属飞行骨骼动画，靠整体悬浮位移制造「飘在空中」的观感
    e.inner.position.y = e.kind === 'moth' ? 0.8 + Math.sin(e.phase * 0.5) * 0.3 : 0;
    animateEnemy(e, dt);
    e.flash = Math.max(0, e.flash - dt * 6);
    setGlow(e, e.flash * 0.9);
    if (e.flash <= 0) {
      if (e.elite) setGlow(e, 'elite');
      else if (e.summoned) setGlow(e, 'summoned');
    }
  }

  // ── 自动瞄准 + 开火
  private fireStep(dt: number) {
    const p = this.p;
    this.fireCd -= dt;
    let target: Enemy | null = null;
    let best = (this.weapon === 'shotgun' ? 30 : this.weapon === 'bomb' ? 52 : 48) * this.rangeMul;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = dist(e.dir, p.dir);
      if (d >= best) continue;
      // 被山脊挡住的目标不锁定：绕过去才能打到（球面曲率 = 免费掩体）
      // 阈值比子弹飞行高度（+1.9）略低，避免「能锁定却打不中」
      if (this.blocked(p.dir, e.dir, Math.max(p.height, 0) + 1.6, 8)) continue;
      best = d; target = e;
    }
    if (!target || !tangentToward(p.dir, target.dir, this.aimT)) {
      p.aim = null;
      return;
    }
    p.aim = this.aimT;
    if (this.fireCd > 0) return;
    // 角色还没转向目标时先不开火，避免子弹和枪口方向对不上
    if (p.face.dot(this.aimT) < 0.75) return;
    const wp = this.weapon;
    this.fireCd = this.s.interval * (wp === 'shotgun' ? 1.7 : wp === 'bomb' ? 2.1 : 1) *
      (this.ultT > 0 ? 0.5 : 1) / this.badgeRateMul;

    // 三种武器：单发穿透 / 五连喷射 / 抛物线炸弹
    const n = wp === 'shotgun' ? 5 + (this.s.bullets - 1) * 2 : this.s.bullets;
    for (let i = 0; i < n && this.bullets.length < 220; i++) {
      const mid = (i - (n - 1) / 2);
      const b: Bullet = {
        dir: p.dir.clone(), tan: this.aimT.clone(), life: 0.52 * this.rangeMul, dmg: this.dmg,
        crit: Math.random() < this.s.crit, pierce: this.s.pierce, hit: new Set(), dead: false, kind: 0, life0: 0.5,
      };
      let off = mid * 0.15;
      if (wp === 'shotgun') {
        b.life = 0.3 * this.rangeMul;
        b.dmg = this.dmg * 0.55;
        b.pierce = 0;
        off = mid * 0.075 + (Math.random() - 0.5) * 0.03;
      } else if (wp === 'bomb') {
        b.kind = 1;
        b.life = b.life0 = Math.max(0.1, Math.min(1.3, (best - 1.4 + mid * 1.8) / BOMB_SPEED));
        b.dmg = this.dmg * 2.4;
        off = mid * 0.12;
      }
      if (off) b.tan.applyQuaternion(_q.setFromAxisAngle(b.dir, off));
      rotateAlong(b.dir, b.tan, 1.4 / R);
      this.bullets.push(b);
    }
    // 枪口火光 + 后坐
    p.kick();
    this.shake = Math.max(this.shake, 0.04);
    p.muzzleWorld(_sp);
    this.fx.burst(_sp, 0xffd27a, 4, 7, 0.26, 0.14);
    sfx.shoot();
  }

  private bulletStep(dt: number) {
    this.bpool.begin();
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];

      if (this.s.homing > 0 && b.kind === 0) {
        let near: Enemy | null = null;
        let nd = 13;
        for (const e of this.enemies) {
          if (e.hp <= 0 || b.hit.has(e)) continue;
          const d = dist(b.dir, e.dir);
          if (d < nd) { nd = d; near = e; }
        }
        if (near && tangentToward(b.dir, near.dir, _t) && b.tan.dot(_t) > 0.15) {
          b.tan.lerp(_t, Math.min(1, dt * (3 + this.s.homing * 3)));
          b.tan.addScaledVector(b.dir, -b.tan.dot(b.dir)).normalize();
        }
      }

      rotateAlong(b.dir, b.tan, ((b.kind === 1 ? BOMB_SPEED : BULLET_SPEED) * dt) / R);
      b.life -= dt;
      // 子弹撞山即停：曲率与山脊都是掩体，弹道不能穿地形（子弹飞行高度约 1.9）
      const hitGround = b.life > 0 && this.planet.heightAt(b.dir) > Math.max(this.planet.heightAt(this.p.dir), 0) + 1.2;
      if (hitGround && b.kind === 1 && b.life > 0.12) {
        this.blast(b);
        b.dead = true;
      }
      if (hitGround && b.kind === 0) b.dead = true;
      if (b.kind === 1) {
        if (b.life <= 0) { this.blast(b); b.dead = true; }
      } else if (b.life > 0) {
        for (const e of this.enemies) {
          if (e.hp <= 0 || b.hit.has(e) || dist(b.dir, e.dir) > e.radius + 1.25) continue;
          // 装甲甲虫专属机制：正面硬壳扛伤，得绕到背后才打满——不是「背刺」加成，
          // 是它刻意调低的转向速度（见 KINDS.beetle.turn）撑起来的弱点判定，其余怪的索敌是直接朝向玩家的，
          // 背刺方向判定在它们身上基本测不准，所以不对通用子弹命中做朝向加减伤
          let mult = 1;
          // 僵直期（撞空后的 state 3）盾牌撤了，正面减伤这层保护跟着失效
          if (b.kind === 0 && e.kind === 'beetle' && e.state !== 3) {
            const facing = _t.copy(b.tan).addScaledVector(e.dir, -b.tan.dot(e.dir));
            const fromBack = facing.lengthSq() > 1e-6 && facing.normalize().dot(e.tan) < -0.2;
            if (!fromBack) mult = 0.6;
          }
          this.damage(e, b.dmg, b.crit, mult);
          b.hit.add(e);
          this.explode(b);
          if (b.pierce-- <= 0) { b.dead = true; break; }
        }
      }
      if (b.dead || b.life <= 0) {
        this.bullets[i] = this.bullets[this.bullets.length - 1];
        this.bullets.pop();
        continue;
      }
      if (b.kind === 1) {
        const prog = 1 - b.life / b.life0;
        this.bpool.push(this.world(b.dir, 1.9 + Math.sin(prog * Math.PI) * 4.2, _sp), 0.95, 0x5fc95a);
        this.bpool.push(_sp, 0.5, 0xe8452c);
        continue;
      }
      const sz = b.crit ? 0.62 : 0.46;
      const col = b.crit ? 0xffd54a : 0xff5a3c;
      this.bpool.push(this.world(b.dir, 1.9), sz, col);
      // 拖尾：沿来路倒退两个渐小的点
      for (let k = 1; k <= 2; k++) {
        _t.copy(b.dir);
        _w2.copy(b.tan);
        rotateAlong(_t, _w2, (-k * 0.9) / R);
        this.bpool.push(this.world(_t, 1.9, _sp), sz * (1 - k * 0.28), b.crit ? 0xffe9a0 : 0xff9a7a);
      }
    }
    this.bpool.end();
  }

  /** 炸弹落地：范围爆炸 */
  private blast(b: Bullet) {
    const rad = 4.4 + this.s.splash * 0.9;
    this.world(b.dir, 0.8, _sp);
    this.fx.burst(_sp, 0xff9a4a, 24, 12, 0.45, 0.6);
    this.fx.burst(_sp, 0x5fc95a, 12, 8, 0.35, 0.5);
    this.fx.ring(_sp, 0xffb870, 24, rad * 2.6, 0.28, 0.4);
    this.shake = Math.max(this.shake, 0.3);
    sfx.nova();
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(b.dir, e.dir) > rad + e.radius) continue;
      this.damage(e, b.dmg, b.crit);
      e.knock = Math.max(e.knock, e.kind === 'boss' ? 1 : 9);
    }
  }

  private explode(b: Bullet) {
    // 基础自带小范围溅射（打成团的怪很爽）；「溅射果汁」升级让范围和伤害继续变大
    const sp = this.s.splash;
    const rad = (sp > 0 ? 2.4 : 1.8) + sp * 0.8;
    this.world(b.dir, 1.5, _sp);
    this.fx.burst(_sp, 0xff9a4a, sp > 0 ? 12 : 5, 10, 0.3, 0.4);
    if (sp > 0) this.fx.ring(_sp, 0xffb870, 14, rad * 3.2, 0.24, 0.3);
    for (const e of this.enemies) {
      if (e.hp <= 0 || b.hit.has(e)) continue;
      if (dist(b.dir, e.dir) < rad + e.radius) this.damage(e, b.dmg * (sp > 0 ? 0.5 : 0.4), false);
    }
  }

  /**
   * mult：调用方已算好的朝向倍率，目前只有装甲甲虫会传非 1 的值（0.6 = 正面硬壳）。
   * 只有直射子弹传它——雷电、陨石、环绕瓜这类范围伤害不该受朝向影响。
   */
  private damage(e: Enemy, base: number, crit: boolean, mult = 1, chaining = false) {
    let dmg = base * mult * (crit ? 1.6 : 1);
    if (e.kind === 'boar' && e.state === 3) dmg *= 1.5;
    // 主题 1：燃烧的飞蛾在燃烧状态下减伤，水囊打中它就把火浇灭
    if (e.kind === 'moth' && this.wetT2.get(e) === undefined) dmg *= 0.55;
    // 主题 2：装甲怪正面减伤，碎甲锤专门抵掉这一层
    if (e.kind === 'beetle' && mult <= 0.8) {
      // 破甲（k_shell_evo）：25% 几率无视正面减伤，直接打出不打折的真实伤害
      if (this.shellEvo && Math.random() < 0.25) dmg = base * (crit ? 1.6 : 1);
      else dmg = base * mult * (crit ? 1.6 : 1) * this.frontMul;
    }
    if (this.wetPower > 0 && e.kind === 'moth') this.wetT2.set(e, this.wetPower * 0.8);
    // 冲刺超载：覆盖所有伤害来源（主副武器/环绕瓜/陨石……），统一在这里收口
    dmg *= this.overloadMult;
    e.hp -= dmg;
    e.flash = 1;
    e.squash = 1;
    e.hitPulse = true;
    // 包抄甩向：小虫挨打就把绕行方向甩到另一侧，逼玩家不断重新判断它会从哪边摸过来
    if (e.kind === 'bug') e.side = -e.side;
    e.knock = e.kind === 'boss' ? 0.4 : e.elite ? 2 : e.kind === 'beetle' ? 3.5 : 8;
    this.combo++;
    this.comboT = 2.2;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.maxHit = Math.max(this.maxHit, dmg);
    this.addFury(0.12, dist(e.dir, this.p.dir));
    this.world(e.dir, 1.4 * (e.group.scale.y), _sp);
    this.fx.burst(_sp, crit ? 0xffd54a : 0xffffff, crit ? 12 : 6, crit ? 11 : 8, crit ? 0.3 : 0.28, 0.4);
    this.fx.burst(_sp, 0xffffff, 1, 0, crit ? 2.2 : 1.3, 0.09);
    this.floatNum(_sp, dmg, crit);
    sfx.hit(this.combo, crit);
    // 每一下命中都有一点冻结和镜头抖动；暴击更重
    this.shake = Math.max(this.shake, crit ? 0.3 : 0.07);
    this.hitStop = Math.max(this.hitStop, crit ? 0.06 : 0.016);
    this.kick = Math.max(this.kick, crit ? 0.55 : 0.14);
    // 雷罚天降（超频神器）：命中即起链，chaining 标记避免链上的伤害再次起链（防雪崩）
    if (!chaining && this.buffs.chainbolt > 0 && this.chainCd <= 0) {
      this.chainCd = 0.12;
      this.chainBolt(e);
    }
  }

  /** 雷罚天降：以刚命中的目标为起点，向最近的其它敌人连续劈过去，最多连锁 5 跳 */
  private chainBolt(from: Enemy) {
    let cur = from;
    const hit = new Set<Enemy>([from]);
    const dmg = this.dmg * 0.6;
    let n = 0;
    for (let i = 0; i < 5; i++) {
      let next: Enemy | null = null;
      let best = 16;
      for (const e of this.enemies) {
        if (e.hp <= 0 || hit.has(e)) continue;
        const d = dist(e.dir, cur.dir);
        if (d < best) { best = d; next = e; }
      }
      if (!next) break;
      hit.add(next);
      this.damage(next, dmg, false, 1, true);
      const h = Math.max(this.planet.heightAt(next.dir), -0.1);
      _col.copy(next.dir).multiplyScalar(R + h + 1.6);
      this.fx.burst(_col, 0xfff35a, 5, 6, 0.3, 0.25);
      this.world(next.dir, 0.3, _sp);
      this.fx.ring(_sp, 0xfff35a, 8, 9, 0.2, 0.25);
      cur = next;
      n++;
    }
    if (n > 0) {
      this.shake = Math.max(this.shake, 0.15);
      sfx.thunder();
    }
  }

  /** 屏幕上的飘字伤害；label 传值时改成一枚标签（如「擦身」），不显示数字；
   *  cls 用于覆写配色（经验/回血等拾取反馈），不传时保持原有的伤害着色 */
  private floatNum(pos: THREE.Vector3, v: number, crit: boolean, label?: string, cls?: string) {
    if (this.dmgNums > 26) return;
    _w2.copy(pos).project(this.camera);
    if (_w2.z > 1 || Math.abs(_w2.x) > 1.1 || Math.abs(_w2.y) > 1.1) return;
    const el = document.createElement('div');
    el.className = 'dmg' + (cls ? ' ' + cls : label ? ' graze' : crit ? ' crit' : '');
    el.textContent = label ?? `${Math.max(1, Math.round(v))}`;
    el.style.left = ((_w2.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 24) + 'px';
    el.style.top = ((-_w2.y * 0.5 + 0.5) * window.innerHeight - 10) + 'px';
    this.elFloat.appendChild(el);
    this.dmgNums++;
    setTimeout(() => { el.remove(); this.dmgNums--; }, 650);
  }

  // ── 环绕西瓜
  private orbStep(dt: number) {
    this.opool.begin();
    const n = this.s.orbs;
    if (n > 0) {
      const p = this.p;
      this.orbAngle += dt * 2.8;
      const e2 = new THREE.Vector3().crossVectors(p.dir, p.heading);
      for (let i = 0; i < n; i++) {
        const a = this.orbAngle + (i * Math.PI * 2) / n;
        const od = p.dir.clone()
          .addScaledVector(p.heading, (Math.cos(a) * 3.3) / R)
          .addScaledVector(e2, (Math.sin(a) * 3.3) / R)
          .normalize();
        this.opool.push(_w.copy(od).multiplyScalar(R + p.height + 1.7), 0.7, this.orbBlackhole ? 0x2a7a4a : 0x5fc95a);
        for (const e of this.enemies) {
          if (e.hp > 0 && e.orbCd <= 0 && dist(od, e.dir) < 1.3 + e.radius) {
            this.damage(e, this.dmg * (this.orbBlackhole ? 1.6 : 1.2), false);
            e.orbCd = 0.4;
            // 黑洞西瓜：命中顺带把敌人往西瓜方向拉一点
            if (this.orbBlackhole && tangentToward(e.dir, od, _t)) rotateAlong(e.dir, _t, 0.55 / R);
          }
        }
      }
    }
    this.opool.end();
  }

  /** 追踪种子（w_seed）：独立于主武器 fireCd 的周期发射，命中逻辑复用 bulletStep 的普通子弹 */
  private seedStep(dt: number) {
    if (this.s.homing <= 0) return;
    this.seedCd -= dt;
    if (this.seedCd > 0) return;
    this.seedCd = Math.max(0.9, 2.2 - (this.s.homing - 1) * 0.35);
    const p = this.p;
    let target: Enemy | null = null;
    let nd = 999;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = dist(e.dir, p.dir);
      if (d < nd) { nd = d; target = e; }
    }
    const tan = new THREE.Vector3();
    if (!target || !tangentToward(p.dir, target.dir, tan)) randomTangent(p.dir, tan);
    const b: Bullet = {
      dir: p.dir.clone(), tan, life: 0.9, dmg: this.dmg * 0.9,
      crit: Math.random() < this.s.crit, pierce: 0, hit: new Set(), dead: false, kind: 0, life0: 0.5,
    };
    rotateAlong(b.dir, b.tan, 1.2 / R);
    this.bullets.push(b);
  }

  /** 追加投弹（w_splash_evo）：不依赖主武器命中，独立周期抛出一颗果实；复用炸弹（kind 1）的飞行与爆炸逻辑 */
  private lobStep(dt: number) {
    if (!this.splashLob) return;
    this.lobCd -= dt;
    if (this.lobCd > 0) return;
    this.lobCd = 3.5;
    const p = this.p;
    let target: Enemy | null = null;
    let nd = 999;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = dist(e.dir, p.dir);
      if (d < 26 && d < nd) { nd = d; target = e; }
    }
    const tan = new THREE.Vector3();
    let dd = 8;
    if (target && tangentToward(p.dir, target.dir, tan)) dd = nd;
    else randomTangent(p.dir, tan);
    const b: Bullet = {
      dir: p.dir.clone(), tan, life: 0, life0: 0, dmg: this.dmg * 1.3,
      crit: false, pierce: 0, hit: new Set(), dead: false, kind: 1,
    };
    b.life = b.life0 = Math.max(0.2, Math.min(1.2, dd / BOMB_SPEED));
    rotateAlong(b.dir, b.tan, 1.4 / R);
    this.bullets.push(b);
  }

  /** 焦土震击（w_nova_evo）：冲击波原地留下的灼烧圈，持续 4 秒，每 0.5 秒结算一次 */
  private scorchStep(dt: number) {
    for (let i = this.scorch.length - 1; i >= 0; i--) {
      const z = this.scorch[i];
      z.t -= dt;
      z.tickCd -= dt;
      if (z.t <= 0) {
        this.scorch[i] = this.scorch[this.scorch.length - 1];
        this.scorch.pop();
        continue;
      }
      if (Math.random() < dt * 4) {
        this.world(z.dir, 0.3, _sp);
        this.fx.burst(_sp, 0xff6a2a, 1, 3, 0.3, 0.3);
      }
      if (z.tickCd > 0) continue;
      z.tickCd = 0.5;
      for (const e of this.enemies) {
        if (e.hp <= 0 || dist(z.dir, e.dir) > z.rad + e.radius) continue;
        this.damage(e, this.dmg * 0.35, false);
      }
    }
  }

  // ───────────────────────── 大招：星陨风暴 ─────────────────────────
  /**
   * 怒气的距离系数：16 米约为基准（×1），贴脸最多 ×2，远处最低 ×0.5。
   * 16 米大致就是屏幕上的「前排」——站在这一侧才算真的在打。
   */
  private furyNear(near?: number): number {
    if (near === undefined) return 1;
    return Math.min(2, Math.max(0.5, 2.3 - near / 12));
  }

  /**
   * 怒气充能：连击越高充得越快（≥10 ×1.5，≥25 ×2，≥50 ×2.5）。
   * near：这次收益发生在多近（世界距离）。越近充得越多——
   * 远远站着自动索敌不该和大招流同速，贴脸输出才配攒星陨。
   */
  private addFury(v: number, near?: number) {
    if (this.ultT > 0 || this.fury >= 100) return;
    const m = this.combo >= 50 ? 2.5 : this.combo >= 25 ? 2 : this.combo >= 10 ? 1.5 : 1;
    const before = this.fury;
    this.fury = Math.min(100, this.fury + v * m * 0.7 * this.furyNear(near));
    if (before < 100 && this.fury >= 100) {
      sfx.ultReady();
      this.toast('大招就绪！ 按 X 释放星陨风暴', '#c8861a');
    }
  }

  private tryUlt() {
    if (this.state !== 'play' || this.fury < 100 || this.ultT > 0) return;
    const p = this.p;
    this.fury = 0;
    this.ultT = 4.5;
    this.ultStrikeT = 0.2;
    this.ultCount++;
    this.ultLanded = false;
    // 连击越高，陨石越痛：最多 ×2.5
    this.ultMult = 1 + Math.min(1.5, this.combo / 40);
    this.invuln = Math.max(this.invuln, 4.5);
    this.hitStop = Math.max(this.hitStop, 0.22);
    this.shake = 1;
    sfx.ult();
    this.elFlash.classList.remove('on');
    void this.elFlash.offsetWidth;
    this.elFlash.classList.add('on');
    this.toast(`星陨风暴！ 陨石伤害 ×${this.ultMult.toFixed(1)}`, '#d8761a');
    // 开场冲击波：把周围敌人整个掀飞
    this.world(p.dir, 0.4, _sp);
    this.fx.ring(_sp, 0xfff0a0, 40, 34, 0.5, 0.8);
    this.fx.ring(_sp, 0xffa030, 30, 22, 0.4, 0.7);
    this.fx.ring(_sp, 0xffffff, 24, 14, 0.3, 0.5);
    this.fx.burst(this.world(p.dir, 2.2, _w2), 0xffd54a, 60, 16, 0.5, 1);
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > 16 + e.radius) continue;
      this.damage(e, this.dmg * 3 * this.ultMult, true);
      e.knock = e.kind === 'boss' ? 2 : 34;
    }
  }

  private ultStep(dt: number) {
    const p = this.p;
    // 陨石飞行与落地
    this.mpool.begin();
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      if (k >= 1) {
        this.meteorHit(m.hit);
        this.meteors[i] = this.meteors[this.meteors.length - 1];
        this.meteors.pop();
        continue;
      }
      // 从高空斜着砸下来：火球头 + 沿来路向上拖出的渐小渐暗的火焰尾迹
      const gh = Math.max(this.planet.heightAt(m.hit), -0.1);
      const at = (kk: number, out: THREE.Vector3) => {
        const hh = (1 - kk) * (1 - kk) * 46;
        return out.copy(m.hit).multiplyScalar(R + gh + 0.6 + hh).addScaledVector(m.lean, (1 - kk) * 18);
      };
      at(k, _w);
      this.mpool.push(_w, 1.0, 0xffa030);
      this.mpool.push(_w, 0.62, 0xfff6c8);
      const tail = [0xff8a24, 0xff7020, 0xf0581c, 0xd8441a, 0xb83818, 0x8a2c16];
      for (let j = 0; j < tail.length; j++) {
        const kk = k - (j + 1) * 0.045;
        if (kk < 0) break;
        this.mpool.push(at(kk, _sp), 0.92 - j * 0.12, tail[j]);
      }
      if (Math.random() < 0.8) this.fx.burst(_w, Math.random() < 0.5 ? 0xff7a1a : 0xffd070, 1, 2, 0.4, 0.35);
    }
    this.mpool.end();

    if (this.ultT <= 0) return;
    this.ultT -= dt;
    this.invuln = Math.max(this.invuln, 0.1);
    // 主角身上的金色光环
    if (Math.random() < 0.6) this.fx.burst(this.world(p.dir, 0.4, _sp), Math.random() < 0.5 ? 0xffd54a : 0xff9a3a, 1, 5, 0.3, 0.6);

    // 镜头「天降重锤」在 ultPunch 曲线的 el=0.95s（即 ultT 降到 4.5-0.95=3.55）砸回近景——
    // 之前这里只是镜头自己弹回去，没有配套的震屏/冲击/音效，砸地这一下完全没有分量，
    // 2026-12：补一次仅触发一回的实打实冲击，让「推上天→砸回地」真正有「落地」的感觉。
    if (!this.ultLanded && this.ultT <= 4.5 - 0.95) {
      this.ultLanded = true;
      this.shake = Math.max(this.shake, 1.1);
      this.kick = Math.max(this.kick, 2);
      this.hitStop = Math.max(this.hitStop, 0.12);
      sfx.thunder();
      this.world(p.dir, 0.3, _sp);
      this.fx.ring(_sp, 0xffe9a0, 30, 22, 0.32, 0.6);
      this.fx.ring(_sp, 0xff9a30, 22, 15, 0.24, 0.45);
      this.fx.burst(_sp, 0xffd54a, 32, 14, 0.55, 0.75);
      this.fx.burst(_sp, 0xffffff, 10, 6, 0.3, 0.4);
    }

    this.ultStrikeT -= dt;
    while (this.ultStrikeT <= 0 && this.ultT > 0.3) {
      this.ultStrikeT += 0.085;
      this.callMeteor();
    }
    if (this.ultT <= 0) {
      this.toast('大招结束', '#7a7f9a');
      this.shake = Math.max(this.shake, 0.4);
      this.kick = Math.max(this.kick, 0.8);
      this.world(p.dir, 0.4, _sp);
      this.fx.ring(_sp, 0xffd54a, 26, 16, 0.3, 0.55);
      this.fx.burst(_sp, 0xffd54a, 16, 9, 0.4, 0.5);
    }
  }

  /** 随机挑一个敌人（没有就挑玩家附近的随机点）砸一颗陨石 */
  private callMeteor() {
    if (this.meteors.length > 70) return;
    const p = this.p;
    let target: Enemy | null = null;
    let n = 0;
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > 32) continue;
      n++;
      if (Math.random() < 1 / n) target = e;
    }
    const hit = new THREE.Vector3();
    if (target) {
      hit.copy(target.dir);
      rotateAlong(hit, randomTangent(hit, _t), (Math.random() * 1.6) / R);
    } else {
      randomTangent(p.dir, _t);
      hit.copy(p.dir);
      rotateAlong(hit, _t, (4 + Math.random() * 10) / R);
    }
    const lean = randomTangent(hit, new THREE.Vector3());
    this.meteors.push({ dir: hit.clone(), t: 0, dur: 0.42, hit, lean });
  }

  private meteorHit(d: THREE.Vector3) {
    const rad = 3.6;
    this.world(d, 0.5, _sp);
    this.fx.burst(_sp, 0xff9a2a, 16, 12, 0.5, 0.6);
    this.fx.burst(_sp, 0xffe9a0, 8, 7, 0.35, 0.4);
    this.fx.ring(_sp, 0xffb040, 16, rad * 3, 0.26, 0.4);
    this.shake = Math.max(this.shake, 0.25);
    if (this.meteorSfx++ % 3 === 0) sfx.nova();
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(d, e.dir) > rad + e.radius) continue;
      this.damage(e, this.dmg * 2.2 * this.ultMult, Math.random() < 0.4);
      e.knock = Math.max(e.knock, e.kind === 'boss' ? 1 : 12);
    }
  }
  private meteorSfx = 0;

  private comboHud() {
    const c = this.combo;
    const el = this.elCombo;
    if (c < 5) {
      el.classList.remove('on');
      return;
    }
    el.classList.add('on');
    // 称号随连击升级：连击 → 狂热 → 疯狂 → 无双
    const tier = c >= 50 ? 3 : c >= 25 ? 2 : c >= 10 ? 1 : 0;
    if (tier !== this.lastTier) {
      this.lastTier = tier;
      el.dataset.tier = String(tier);
      this.elCTier.textContent = ['连击', '狂热', '疯狂', '无双'][tier];
      if (tier > 0) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    }
    this.elCNum.textContent = String(c);
    this.elCBar.style.width = Math.max(0, Math.min(1, this.comboT / 2.2)) * 100 + '%';
  }

  private ultHud() {
    const el = this.elUlt;
    const ready = this.fury >= 100 && this.ultT <= 0;
    el.style.setProperty('--p', String(this.ultT > 0 ? (this.ultT / 4.5) * 100 : this.fury));
    el.classList.toggle('ready', ready);
    el.classList.toggle('active', this.ultT > 0);
  }

  // ── 大地震击（升级项）
  private novaStep(dt: number) {
    if (this.s.nova <= 0) return;
    this.novaCd -= dt;
    if (this.novaCd > 0) return;
    this.novaCd = this.novaScorch ? 5 : 6;
    const rad = 7 + this.s.nova * 1.6;
    this.shockwave(rad, this.dmg * (1.5 + this.s.nova * 0.5), 20);
    if (this.novaScorch) this.scorch.push({ dir: this.p.dir.clone(), t: 4, rad, tickCd: 0 });
  }

  private shockwave(rad: number, dmg: number, knock: number) {
    const p = this.p;
    this.world(p.dir, 0.4, _sp);
    this.fx.ring(_sp, 0xffe08a, 28, rad * 2.2, 0.4, 0.45);
    this.fx.ring(_sp, 0xffffff, 20, rad * 1.5, 0.3, 0.35);
    this.fx.burst(_sp, 0xcaa066, 16, 9, 0.4, 0.6);
    this.shake = Math.max(this.shake, 0.7);
    sfx.nova();
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > rad + e.radius) continue;
      this.damage(e, dmg, false);
      e.knock = e.kind === 'boss' ? knock * 0.1 : e.elite ? knock * 0.4 : knock;
    }
  }

  // ── 击杀结算
  private reap() {
    // 大招清场时一帧内会死一大片敌人：连杀横幅/白闪每杀一个都触发一次强制重排
    // (offsetWidth) 纯属浪费——同一帧里的中间状态根本来不及上屏，玩家只会看到
    // 循环结束后的最终结果。这里只记账，等循环跑完再统一渲染一次。
    let anyKill = false;
    let anyBig = false;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hp > 0) continue;
      const big = e.elite || e.kind === 'boss';
      const isBoss = e.kind === 'boss';
      anyKill = true;
      anyBig = anyBig || big;
      this.kills++;
      // P1 风险守卫：护卫死一个记一个，清光后给对应图腾解锁
      if (e.guardOf && e.guardOf.guardsLeft) {
        e.guardOf.guardsLeft--;
        if (e.guardOf.guardsLeft <= 0) {
          e.guardOf.guardsLeft = 0;
          this.toast('护卫已清，可以领取超频神器了！', '#ffd54a');
          this.world(e.guardOf.dir, 2, _sp);
          this.fx.ring(_sp, 0xffd54a, 26, 14, 0.3, 0.6);
          sfx.levelup();
        }
      }
      this.addFury(isBoss ? 45 : e.elite ? 12 : e.kind === 'beetle' || e.kind === 'boar' ? 3.2 : 2, dist(e.dir, this.p.dir));
      this.world(e.dir, 1.2, _sp);
      // 野火主题强度过半后，飞蛾死亡会在原地留一小片灼烧余烬（见 burnZoneStep）
      if (e.kind === 'moth' && this.theme === 'burn' && this.themeIntensity >= 0.5) this.addBurnZone(e.dir);
      const col = KINDS[e.kind].color;
      // 击杀：彩色碎块四散 + 白色闪光团 + 冲击环，比命中重得多
      this.fx.burst(_sp, col, isBoss ? 90 : e.elite ? 50 : 24, big ? 16 : 12, big ? 0.7 : 0.55, 0.85);
      this.fx.burst(_sp, 0xffffff, 10, 9, 0.32, 0.4);
      this.fx.burst(_sp, 0xffffff, 1, 0, big ? 5 : 3, 0.16);
      this.fx.burst(_sp, 0xffe08a, 1, 0, big ? 3.4 : 2, 0.24);
      this.fx.ring(_sp, col, isBoss ? 40 : e.elite ? 28 : 16, isBoss ? 24 : e.elite ? 18 : 12, 0.28, 0.4);
      this.shake = Math.max(this.shake, isBoss ? 1.2 : e.elite ? 0.9 : 0.24);
      this.hitStop = Math.max(this.hitStop, isBoss ? 0.34 : e.elite ? 0.17 : 0.055);
      this.kick = Math.max(this.kick, isBoss ? 2 : e.elite ? 1.4 : 0.7);
      sfx.kill(this.combo, big, isBoss);
      this.streak++;
      this.streakT = 1.15;
      this.maxStreak = Math.max(this.maxStreak, this.streak);
      const n = isBoss ? 12 : e.elite ? 5 : 1;
      for (let k = 0; k < n; k++) this.dropGem(e.dir, big ? e.xp / n : e.xp, false);
      if (big || Math.random() < 0.06) this.dropGem(e.dir, 0, true);
      if (isBoss) {
        this.bossKills++;
        const wasFinale = this.finaleBoss === e;
        // 只清掉「自己这一只」的引用：终局开打前被清场换掉的旧 Boss 可能还在重排队列里
        if (this.boss === e) this.boss = null;
        if (wasFinale) this.finaleBoss = null;
        this.spits.length = 0;
        this.spawnChest(e.dir);
        if (wasFinale) {
          this.win();
        } else {
          this.toast('Boss 被击败了！ 宝箱掉落', '#d8a91a');
        }
        sfx.levelup();
      }
      if (this.s.vamp > 0 && Math.random() < 0.12) {
        this.hp = Math.min(this.s.maxHp, this.hp + 4 * this.s.vamp);
        this.fx.burst(this.world(this.p.dir, 2.6, _w2), 0xff5d73, 4, 5, 0.22, 0.4);
      }
      // 不立刻消失：缩小旋转、全身泛白，约 0.35 秒后溶解
      setGlow(e, 1);
      killEnemyAnim(e);
      this.dying.push({ e, t: 0, bs: e.group.scale.x, v: isBoss ? 5 : e.elite ? 11 : 20 });
      this.enemies[i] = this.enemies[this.enemies.length - 1];
      this.enemies.pop();
    }
    // 整帧只渲染一次最终结果，而不是每杀一个敌人就强制重排一次
    if (anyKill) this.killFeedback(anyBig);
  }

  /** 连杀横幅 + 精英/Boss 击杀时的全屏白闪：每帧最多调用一次，按这一帧里的
   * 最终连杀数 / 是否出现过大型击杀来渲染，避免同一帧内逐个击杀反复强制重排 */
  private killFeedback(big: boolean) {
    const n = this.streak;
    if (big) {
      this.elKFlash.classList.remove('on');
      void this.elKFlash.offsetWidth;
      this.elKFlash.classList.add('on');
    }
    if (n >= 2) {
      const names = ['', '', '双杀', '三杀', '四杀', '五杀', '六杀'];
      const el = this.elKillBanner;
      el.textContent = n < names.length ? names[n] : `${n} 连杀`;
      el.dataset.t = String(Math.min(4, n - 2));
      el.classList.remove('on');
      void el.offsetWidth;
      el.classList.add('on');
      sfx.streak(n);
    }
  }

  private dyingStep(dt: number) {
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      d.t += dt;
      const DUR = 0.55;
      // 被打飞：沿远离玩家的方向滑出、抛起、向后翻滚；最后 40% 才缩小消失
      const slide = d.v * Math.exp(-3.4 * d.t);
      d.e.mixer?.update(dt);
      rotateAlong(d.e.dir, d.e.tan, (-slide * dt) / R);
      d.e.dir.normalize();
      const gh = Math.max(this.planet.heightAt(d.e.dir), -0.15);
      d.e.group.position.copy(d.e.dir).multiplyScalar(R + gh);
      orient(d.e.group, d.e.dir, d.e.tan);
      d.e.inner.position.y = Math.max(0, 6.5 * d.t - 17 * d.t * d.t) * (d.bs > 2 ? 0.4 : 1);
      d.e.inner.rotation.x -= dt * (d.bs > 2 ? 4 : 15);
      d.e.inner.rotation.z += dt * 5;
      const k = Math.max(0, Math.min(1, (DUR - d.t) / (DUR * 0.4)));
      d.e.group.scale.setScalar(d.bs * k);
      setGlow(d.e, 0.35 + k * 0.65);
      if (d.t >= DUR) {
        this.scene.remove(d.e.group);
        d.e.mats.forEach((m) => m.dispose());
        d.e.tele?.geometry.dispose();
        d.e.shadow.geometry.dispose();
        this.dying[i] = this.dying[this.dying.length - 1];
        this.dying.pop();
      }
    }
  }

  // ── 补给宝箱：鼓励离开安全区探索
  private chestStep(dt: number) {
    const p = this.p;
    this.chestCd -= dt;
    if (this.chestCd <= 0 && this.chests.length < 1) {
      // 2026-12：40s → 34s，补给节奏更紧凑一点，减少「无事可追」的空档
      this.chestCd = 34;
      this.spawnChest();
    }
    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i];
      c.t += dt;
      c.life -= dt;
      const pop = Math.min(1, c.t * 3);
      c.group.scale.setScalar(0.2 + 0.8 * pop + Math.sin(pop * Math.PI) * 0.15);
      c.lid.rotation.x = -Math.abs(Math.sin(c.t * 2)) * 0.12;
      c.badge.position.y = 28.5 + Math.sin(c.t * 3) * 0.8;
      // 不停地向上冒金色光点，像在招手；传说宝箱冒得更密更亮
      c.sparkT -= dt;
      if (c.sparkT <= 0) {
        c.sparkT = c.rare ? 0.06 : 0.12;
        this.world(c.dir, 1.5 + Math.random() * 1.5, _sp);
        this.fx.burst(_sp, Math.random() < 0.5 ? 0xffd54a : 0xfff2b0, c.rare ? 2 : 1, 3.5, 0.3, 0.9);
      }
      c.group.visible = c.life > 8 || Math.floor(c.t * 6) % 2 === 0;
      if (dist(c.dir, p.dir) < 3) {
        this.openChest(c);
        this.removeChest(i);
      } else if (c.life <= 0) {
        this.removeChest(i);
      }
    }
  }

  /**
   * 传说级目标的保底节奏：场上没有传说图腾/宝箱时才倒计时，归零必出一个（随机二选一），
   * 用固定节奏制造「下一个传说快来了」的期待，而不是纯随机可能永远不出。
   */
  private legendaryStep(dt: number) {
    if (this.totems.some((t) => t.rare) || this.chests.some((c) => c.rare)) return;
    this.legendaryCd -= dt;
    // 倒计时进入最后 10 秒：提前预告一次「快来了」，把等待变成明确的期待而不是纯计时器
    if (this.legendaryCd <= 10 && this.legendaryCd > 0 && !this.legendWarned) {
      this.legendWarned = true;
      this.toast('传说气息正在凝聚…', '#ffb300');
      sfx.tick();
    }
    if (this.legendaryCd > 0) return;
    // 2026-12：75~110s → 60~85s，一局游戏能遇到的传说目标从 3~4 次提到 4~5 次，上头感更连续
    this.legendaryCd = 60 + Math.random() * 25;
    this.legendWarned = false;
    const bad = this.weather.kind !== 'clear' && this.weather.intensity > 0.3;
    if (Math.random() < 0.5) {
      // 传说图腾里再抽一层：有概率直接是超频神器（质变级），比普通传说更高一档、更稀缺
      const kind = Math.random() < 0.45 ? OVERCLOCK_POOL[Math.floor(Math.random() * OVERCLOCK_POOL.length)] : undefined;
      this.spawnTotem(bad, kind, true);
    } else this.spawnChest(undefined, true);
  }

  private spawnChest(at?: THREE.Vector3, rare = false) {
    const dir = new THREE.Vector3();
    const tan = new THREE.Vector3();
    let ok = false;
    if (at) {
      dir.copy(at);
      randomTangent(dir, tan);
      rotateAlong(dir, tan, 3.5 / R);
      ok = this.planet.heightAt(dir) > -0.1;
      if (!ok) dir.copy(at);
      ok = true;
    } else {
      // 同上：普通 17~27 → 24~38，传说 42~64，逼玩家真的跑一段路才能摸到宝箱
      const reach = rare ? 42 + Math.random() * 22 : 24 + Math.random() * 14;
      for (let i = 0; i < 12 && !ok; i++) {
        randomTangent(this.p.dir, tan);
        dir.copy(this.p.dir);
        rotateAlong(dir, tan, reach / R);
        ok = this.planet.heightAt(dir) > 0.3;
      }
    }
    if (!ok) return;

    const group = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0xb5793a, flatShading: true });
    const gold = new THREE.MeshLambertMaterial({ color: 0xffd54a, flatShading: true, emissive: 0x553a00 });
    const ink = new THREE.MeshBasicMaterial({ color: 0x1b1b2a, side: THREE.BackSide });
    const mk = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.y = y;
      const o = new THREE.Mesh(geo, ink);
      o.scale.setScalar(1.06);
      mesh.add(o);
      parent.add(mesh);
      return mesh;
    };
    mk(new THREE.BoxGeometry(2.4, 1.3, 1.6), wood, 0.65, group);
    mk(new THREE.BoxGeometry(2.5, 0.2, 1.7), gold, 0.35, group);
    const lid = new THREE.Group();
    lid.position.set(0, 1.3, 0.8);
    const top = mk(new THREE.CylinderGeometry(0.8, 0.8, 2.4, 8, 1, false, 0, Math.PI), wood, 0, lid);
    top.rotation.z = Math.PI / 2;
    top.position.z = -0.8;
    group.add(lid);
    mk(new THREE.BoxGeometry(0.4, 0.5, 0.2), gold, 1.1, group).position.z = -0.85;
    // 宝箱本体放大 1.5 倍（传说级再放大到 2.2 倍），远看也是醒目的一团；加上金色信标
    const inner = new THREE.Group();
    while (group.children.length) inner.add(group.children[0]);
    inner.scale.setScalar(rare ? 2.2 : 1.5);
    group.add(inner);
    const bc = makeBeacon(rare ? 0xffb300 : 0xffd54a, rare ? '#ff9d1a' : '#d8a91a', rare ? '★' : '宝', rare ? 34 : 26);
    group.add(bc.group);
    const chestShadow = blobShadow(2.6);
    group.add(chestShadow);

    group.position.copy(dir).multiplyScalar(R + this.planet.heightAt(dir) - 0.05);
    orient(group, dir, tan);
    conformShadowToTerrain(chestShadow, (d) => this.planet.heightAt(d));
    this.scene.add(group);
    this.world(dir, 2, _sp);
    this.fx.ring(_sp, rare ? 0xffb300 : 0xffd54a, rare ? 40 : 22, rare ? 18 : 12, 0.3, rare ? 0.9 : 0.5);
    if (!at) {
      sfx.spawn();
      if (rare) {
        sfx.ultReady();
        this.shake = Math.max(this.shake, 0.45);
        this.toast('★ 传说宝箱降临！三选一保底一张传说契约 ★', '#ffb300');
      } else {
        this.toast('补给宝箱出现了！ 看金色光柱', '#b8861a');
      }
    }

    const arrow = document.createElement('div');
    arrow.className = 'tarrow' + (rare ? ' rare' : '');
    arrow.style.background = rare ? '#ffb300' : '#d8a91a';
    arrow.innerHTML = `<i>${rare ? '★' : '宝'}</i><b></b>`;
    this.elFloat.appendChild(arrow);
    this.chests.push({ dir, group, lid, t: 0, life: rare ? 55 : 45, arrow, badge: bc.badge, sparkT: 0, rare });
  }

  private removeChest(i: number) {
    const c = this.chests[i];
    this.scene.remove(c.group);
    c.arrow.remove();
    this.chests.splice(i, 1);
  }

  private openChest(c: Chest) {
    this.world(c.dir, 2, _sp);
    this.fx.burst(_sp, 0xffd54a, c.rare ? 54 : 36, c.rare ? 16 : 13, 0.4, 0.9);
    this.fx.ring(_sp, 0xffe9a0, c.rare ? 36 : 24, c.rare ? 18 : 14, 0.3, 0.6);
    this.shake = Math.max(this.shake, c.rare ? 0.55 : 0.4);
    sfx.totem();
    if (c.rare) sfx.levelup();
    this.toast(c.rare ? '★ 传说宝箱：三份契约，保底一张传说 ★' : '宝箱：三份契约，选一份承担', c.rare ? '#ffb300' : '#d8a91a');
    this.queue.push({ label: c.rare ? '传说宝箱契约' : '宝箱契约', mode: 'contract', rareChest: c.rare });
    this.showNext();
  }

  // ── P2 谜团信标盲盒：好奇心驱动的随机点——不知道踩上去是福是祸，全凭一股赌性
  private mysteryStep(dt: number) {
    const p = this.p;
    this.mysteryCd -= dt;
    if (this.mysteryCd <= 0 && this.mysteries.length < 1) {
      this.mysteryCd = 70 + Math.random() * 35;
      this.spawnMystery();
    }
    for (let i = this.mysteries.length - 1; i >= 0; i--) {
      const m = this.mysteries[i];
      m.t += dt;
      m.life -= dt;
      const pop = Math.min(1, m.t * 2.5);
      m.group.scale.setScalar(1 + (1 - pop) * -0.9 + Math.sin(pop * Math.PI) * 0.12);
      // 晶体不停自转，颜色在几个紫色调之间漂移，强调「捉摸不定」
      m.orb.rotation.y += dt * 1.6;
      m.orb.rotation.x += dt * 0.9;
      m.orb.position.y = 2.6 + Math.sin(m.t * 2.2) * 0.3;
      (m.orb.material as THREE.MeshBasicMaterial).color.setHSL(0.72 + Math.sin(m.t * 0.8) * 0.05, 0.65, 0.55 + Math.sin(m.t * 1.3) * 0.08);
      m.badge.position.y = 26.5 + Math.sin(m.t * 3) * 0.8;
      m.sparkT -= dt;
      if (m.sparkT <= 0) {
        m.sparkT = 0.14;
        this.world(m.dir, 1 + Math.random() * 2.5, _sp);
        this.fx.burst(_sp, Math.random() < 0.5 ? 0x9a5cff : 0xc9a0ff, 1, 3, 0.3, 0.8);
      }
      m.group.visible = m.life > 8 || Math.floor(m.t * 6) % 2 === 0;
      if (dist(m.dir, p.dir) < 3) {
        this.openMystery(m);
        this.removeMystery(i);
      } else if (m.life <= 0) {
        this.removeMystery(i);
      }
    }
  }

  private spawnMystery() {
    const dir = new THREE.Vector3();
    const tan = new THREE.Vector3();
    let ok = false;
    // 比传说宝箱还远一点（30~50）：逼玩家明确绕路去赌一把，而不是顺路白捡
    const reach = 30 + Math.random() * 20;
    for (let i = 0; i < 12 && !ok; i++) {
      randomTangent(this.p.dir, tan);
      dir.copy(this.p.dir);
      rotateAlong(dir, tan, reach / R);
      ok = this.planet.heightAt(dir) > 0.3;
    }
    if (!ok) return;

    const b = buildMysteryBeacon();
    b.group.position.copy(dir).multiplyScalar(R + this.planet.heightAt(dir) - 0.05);
    orient(b.group, dir, tan);
    this.scene.add(b.group);

    const arrow = document.createElement('div');
    arrow.className = 'tarrow mystery';
    arrow.style.background = MYSTERY_CSS;
    arrow.innerHTML = '<i>?</i><b></b>';
    this.elFloat.appendChild(arrow);

    this.mysteries.push({ dir, tan, group: b.group, orb: b.orb, badge: b.badge, t: 0, life: 50, sparkT: 0, arrow });

    sfx.spawn();
    this.shake = Math.max(this.shake, 0.4);
    this.toast('❓ 诡异信标出现了…… 是福是祸，走近才知道', MYSTERY_CSS);
    this.world(dir, 1, _sp);
    this.fx.ring(_sp, MYSTERY_COLOR, 32, 16, 0.3, 0.7);
  }

  private removeMystery(i: number) {
    const m = this.mysteries[i];
    this.scene.remove(m.group);
    m.arrow.remove();
    this.mysteries.splice(i, 1);
  }

  /** 开出盲盒：五档结果按权重抽一个，好坏都来得又快又直接，不给犹豫的时间 */
  private openMystery(m: Mystery) {
    this.world(m.dir, 2, _sp);
    this.fx.burst(_sp, MYSTERY_COLOR, 40, 14, 0.35, 0.8);
    this.fx.ring(_sp, 0xd9bfff, 30, 16, 0.3, 0.6);
    this.shake = Math.max(this.shake, 0.5);
    sfx.totem();

    const r = Math.random();
    if (r < 0.18) {
      // 大奖（18%）：传说宝箱直接空投在脚下
      this.toast('🎁 大奖！诡异信标直接炸出一只传说宝箱', '#ffb300');
      this.spawnChest(m.dir, true);
    } else if (r < 0.36) {
      // 大奖（18%）：不用再找图腾也不用清护卫，超频神器直接塞给你并立即生效
      this.toast('⚡ 大奖！诡异信标直接把一份超频神器塞进你手里', MYSTERY_CSS);
      const kind = OVERCLOCK_POOL[Math.floor(Math.random() * OVERCLOCK_POOL.length)];
      const t = this.spawnTotem(false, kind, true, m.dir, true);
      if (t) {
        t.inside = true;
        this.activateTotem(t);
      }
    } else if (r < 0.51) {
      // 中档惊喜（15%）：满血 + 一把宝石
      this.hp = this.s.maxHp;
      for (let k = 0; k < 6; k++) this.dropGem(m.dir, 6, false);
      this.toast('✨ 回春！满血，还顺手掉了一把宝石', '#3fae4a');
    } else if (r < 0.71) {
      // 普通奖（20%）：没有风险，也没有惊喜，一把宝石而已
      for (let k = 0; k < 8; k++) this.dropGem(m.dir, 4, false);
      this.toast('诡异信标：开出一把宝石，不好不坏', MYSTERY_CSS);
    } else {
      // 伏击（29%）：瞬间围一圈精英，没有预警也没有锁——但好歹先把亏吃出来的宝石捡了
      const n = 4 + Math.floor(Math.random() * 3);
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * Math.PI * 2 + Math.random() * 0.4;
        const rad = (5 + Math.random() * 3) / R;
        this.spawn(true, false, undefined, ang, rad, m.dir, m.tan);
      }
      for (let k = 0; k < 4; k++) this.dropGem(m.dir, 5, false);
      this.toast(`⚠ 伏击！${n} 只精英破土而出——先把宝石捡了再跑或打`, '#e0452a');
    }
  }

  private dropGem(dir: THREE.Vector3, val: number, heart: boolean) {
    if (this.gems.length >= 300) {
      if (!heart) this.addXp(val);
      return;
    }
    const d = dir.clone();
    rotateAlong(d, randomTangent(d, _t), (0.3 + Math.random() * 1.2) / R);
    // 按价值分档：小青绿 / 中蓝 / 大紫 / 巨金；爱心固定粉红
    const col = heart ? 0xff5d73 : val < 2 ? 0x4fe3c1 : val < 4 ? 0x4aa8ff : val < 8 ? 0xb06bff : 0xffcf4a;
    this.gems.push({ dir: d, h: Math.max(this.planet.heightAt(d), -0.1), heart, val, phase: Math.random() * 6, fly: false, age: 0, col });
  }

  private gemStep(dt: number) {
    const p = this.p;
    const pick = 5 * this.s.pick * BADGE_PICK_MUL(this.badgeCount) * this.terrainPickMul;
    this.gpool.begin();
    this.heartPool.begin();
    this.glowPool.begin();
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      const d = dist(g.dir, p.dir);
      if (!g.fly && d < pick) g.fly = true;
      if (g.fly) {
        if (d < 1.6) {
          // 拾取点就是玩家头顶：用世界坐标算一次飘字锚点，让数字和光效出现在同一处
          this.world(p.dir, 2.6, _sp);
          if (g.heart) {
            const before = this.hp;
            this.hp = Math.min(this.s.maxHp, this.hp + 18);
            const heal = Math.round(this.hp - before);
            if (heal >= 1) this.floatNum(_sp, 0, false, `+${heal}`, 'heal');
            this.fx.burst(this.world(p.dir, 2.5, _w2), 0xff5d73, 12, 6, 0.3, 0.6);
            sfx.heal();
          } else {
            sfx.gem(this.kills);
            this.floatNum(_sp, 0, false, `+${g.val}`, 'gem');
            this.addXp(g.val);
            this.xpHitT = this.time;
            this.fx.burst(this.world(p.dir, 2.4, _w2), g.col, 5, 5, 0.18, 0.35);
            this.fx.burst(_w2, 0xffffff, 2, 3, 0.14, 0.25);
          }
          this.gems[i] = this.gems[this.gems.length - 1];
          this.gems.pop();
          continue;
        }
        tangentToward(g.dir, p.dir, _t);
        rotateAlong(g.dir, _t, ((28 + this.s.pick * 5) * dt) / R);
        g.h = Math.max(this.planet.heightAt(g.dir), -0.1);
      }
      g.age += dt;
      // 掉落时先弹起再落下，之后在空中轻轻悬浮、自转
      const pop = Math.min(1, g.age / 0.45);
      const lift = 1.05 + Math.sin(this.time * 3 + g.phase) * 0.18 + Math.sin(pop * Math.PI) * 1.7;
      const grow = Math.min(1, g.age * 5);
      const size = (g.heart ? 0.8 : 0.5 + Math.min(0.42, g.val * 0.06)) * (0.4 + 0.6 * grow);
      _w.copy(g.dir).multiplyScalar(R + g.h + lift);
      if (g.heart) this.heartPool.push(_w, size, g.col, this.time * 1.8 + g.phase);
      else this.gpool.push(_w, size, g.col, this.time * 2.2 + g.phase);
      // 外发光光晕（加色混合，夜里更显眼）+ 随机闪烁
      const tw = 2.0 + Math.sin(this.time * 5 + g.phase * 3) * 0.35;
      this.glowPool.push(_w, size * tw, g.col);
      if (g.fly) {
        // 飞向玩家时拖出一串渐小的光点
        tangentToward(g.dir, p.dir, _t);
        for (let k = 1; k <= 3; k++) {
          _w2.copy(g.dir);
          _col.copy(_t);
          rotateAlong(_w2, _col, (-k * 0.7) / R);
          this.glowPool.push(this.world(_w2, lift, _sp), size * (1.5 - k * 0.38), g.col);
        }
      }
    }
    this.gpool.end();
    this.heartPool.end();
    this.glowPool.end();
  }

  private contactStep() {
    if (this.invuln > 0) return;
    const p = this.p;
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > 0.8 + e.radius * 0.8) continue;
      if (!p.grounded && p.height - this.planet.heightAt(p.dir) > 1.3) return; // 跳起躲避
      this.hurt(e.dmg);
      // 被撞后把贴脸的敌人弹开一点，不会连环吃伤害
      e.knock = 16;
      return;
    }
  }

  private hurt(d: number) {
    d *= this.takenMul;
    // 血色无双（超频神器）：伤害全部反转成治疗，贴脸打反而是在回血，逼玩家主动冲进怪堆
    if (this.buffs.crimson > 0) {
      this.hp = Math.min(this.s.maxHp, this.hp + d);
      this.invuln = 0.3;
      this.fx.burst(this.world(this.p.dir, 2.5, _w2), 0xff2a4a, 10, 7, 0.3, 0.5);
      this.floatNum(_w2, d, false, undefined, 'heal');
      sfx.heal();
      return;
    }
    this.hp -= d;
    this.invuln = 0.9;
    this.shake = Math.max(this.shake, 0.9);
    this.hitStop = Math.max(this.hitStop, 0.07);
    this.fx.burst(this.world(this.p.dir, 2.5, _w2), 0xff4d4d, 12, 7, 0.3, 0.5);
    sfx.hurt();
    this.elHurt.classList.remove('on');
    void this.elHurt.offsetWidth;
    this.elHurt.classList.add('on');
    if (this.hp <= 0) this.die();
  }

  // ───────────────────────── 成长 ─────────────────────────
  private addXp(v: number) {
    this.xp += v * this.xpMul;
    let up = false;
    while (this.xp >= this.need) {
      this.xp -= this.need;
      this.level++;
      this.queue.push({ label: `升级 Lv ${this.level}`, mode: 'level' });
      up = true;
    }
    if (up && this.state === 'play') {
      this.world(this.p.dir, 2.5, _sp);
      this.fx.burst(_sp, 0xffe08a, 28, 11, 0.4, 0.9);
      this.fx.ring(_sp, 0xffe08a, 24, 14, 0.3, 0.6);
      sfx.levelup();
      // 游戏不再暂停：升级时放一圈震击把贴脸的怪推开，再给半秒喘息
      // 2026-12：倍率从 1.5 提到 2，让「变强了」在升级这一瞬间就能肉眼看到，不用等下一张卡生效
      this.invuln = Math.max(this.invuln, 0.5);
      this.shockwave(8, this.dmg * 2, 22);
      this.showNext();
    }
  }

  // ── 顶部展示队列：升级 / 契约需要三选一，选完自动翻出下一组；徽章只是自动播放的展示，不打断、不用选
  private showNext() {
    if (this.picking || this.state !== 'play') return;
    while (this.queue.length) {
      const item = this.queue[0];
      if (item.mode === 'badge') {
        this.picking = true;
        this.pickReady = false;
        this.renderBadgeCard(item);
        return;
      }
      const contract = item.mode === 'contract';
      const pool = (contract ? CONTRACTS : UPGRADES).filter((u) =>
        (this.counts[u.id] ?? 0) < u.max && (!u.requires || u.requires(this)) && (!u.legendary || item.rareChest));
      if (!pool.length) {
        // 该池子满了：契约折算回血，升级直接跳过
        this.queue.shift();
        if (contract) this.hp = Math.min(this.s.maxHp, this.hp + this.s.maxHp * 0.2);
        continue;
      }
      this.choices = contract ? this.rollContract(pool, !!item.rareChest) : this.rollLevel(pool);
      this.picking = true;
      this.pickReady = false;
      this.renderPicker();
      return;
    }
    this.elPicker.classList.remove('show');
  }

  /** 按权重抽一张并移出池子（同组内不重复） */
  private draw(pool: Upgrade[], w: (u: Upgrade) => number, out: Upgrade[]) {
    let total = 0;
    for (const u of pool) total += w(u);
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= w(pool[i]);
      if (r <= 0 || i === pool.length - 1) {
        out.push(pool[i]);
        pool.splice(i, 1);
        return;
      }
    }
  }

  /**
   * 升级三选一：主题解法 ×1.6、纯数值 ×0.55、取舍 ×1。
   * 前 2 次升级一定给一张解法卡，让玩家在开局就知道「这局要怎么打」；
   * 2026-12：解法卡权重从 3 降到 1.6、强塞从前 3 级降到前 2 级，
   * 免得开局好几级的可选项全是解法/防御卡，摸不到真正改手感的伤害/射速卡。
   */
  private rollLevel(pool: Upgrade[]): Upgrade[] {
    const out: Upgrade[] = [];
    const w = (u: Upgrade) => (u.tag === 'counter' ? (u.counter === this.theme ? 1.6 : 0.15) : u.tag === 'stat' ? 0.55 : 1);
    const picks = Math.min(3, pool.length);
    if (this.upPicks < 2) {
      const counters = pool.filter((u) => u.tag === 'counter' && u.counter === this.theme);
      if (counters.length) {
        const c = counters[Math.floor(Math.random() * counters.length)];
        out.push(c);
        pool.splice(pool.indexOf(c), 1);
      }
    }
    while (out.length < picks && pool.length) this.draw(pool, w, out);
    return out;
  }

  /** 宝箱契约：三条随机，不分权重——每条都带代价，只是取舍不同；传说宝箱保底一张传说契约 */
  private rollContract(pool: Upgrade[], rare: boolean): Upgrade[] {
    const out: Upgrade[] = [];
    if (rare) {
      const legends = pool.filter((u) => u.legendary);
      if (legends.length) {
        const pick = legends[Math.floor(Math.random() * legends.length)];
        out.push(pick);
        pool.splice(pool.indexOf(pick), 1);
      }
    }
    while (out.length < Math.min(3, pool.length)) this.draw(pool, () => 1, out);
    return out;
  }

  private faceHtml(u: Upgrade, real: boolean): string {
    const c = this.counts[u.id] ?? 0;
    const tag = !real ? '· · ·' : c === 0 ? '新获得' : `Lv ${c} → ${c + 1}`;
    const cost = real && u.cost ? `<strong class="pk-cost">代价：${u.cost}</strong>` : '';
    // 卡类徽章：让玩家一眼知道这张是「解法 / 取舍 / 成长 / 副武器 / 传说」
    const kind = !real ? '' : u.legendary
      ? '<span class="pk-tag legendary">★ 传说</span>'
      : u.tag === 'counter'
        ? `<span class="pk-tag counter">解法 · 克${THEMES[u.counter ?? this.theme].name}</span>`
        : u.tag === 'stat'
          ? '<span class="pk-tag stat">成长</span>'
          : u.tag === 'weapon'
            ? `<span class="pk-tag weapon">副武器${u.requires ? '·进化' : ''}</span>`
            : '<span class="pk-tag decision">取舍</span>';
    // 数值预览：把「变强了多少」写成具体的数，而不是形容词
    const prev = real && u.previews
      ? u.previews(this).map((p) => `<span class="pk-prev">${p}</span>`).join('')
      : '';
    return `<i style="background:${u.color}">${u.icon}</i>${kind}<b>${u.name}</b><small class="pk-gain">${real ? u.desc : '　'}</small>${prev}${cost}<em>${tag}</em>`;
  }

  /** 三张卡先快速翻动（像老虎机滚动），再依次定格成真正的三个选项 */
  private renderPicker() {
    window.clearInterval(this.shuffleT);
    const extra = this.queue.length - 1;
    const contract = this.queue[0].mode === 'contract';
    this.elPicker.innerHTML =
      `<div class="pk-head"><b>${this.queue[0].label}</b>${extra > 0 ? `<em>还有 ${extra} 次待选</em>` : ''}<span>${contract ? '每份契约都有代价，只能选一份' : '点击卡片或按 1 / 2 / 3 · 游戏不暂停'}</span></div><div class="pk-cards">` +
      this.choices.map((_, i) => `<button class="pk shuf fa${contract ? ' pact' : ''}" data-i="${i}"><span class="pk-key">${i + 1}</span><div class="pk-face"></div></button>`).join('') +
      '</div>';
    const btns = Array.from(this.elPicker.querySelectorAll<HTMLButtonElement>('.pk'));
    btns.forEach((b) => b.addEventListener('click', () => this.choose(Number(b.dataset.i))));
    this.elPicker.classList.add('show');

    const t0 = performance.now();
    // 传说契约不按普通节奏定格：它排到最后、单独多转半秒，制造「大奖压轴揭晓」的悬念
    const legendIdx = contract ? this.choices.findIndex((c) => c.legendary) : -1;
    const lockAt = [480, 680, 880];
    if (legendIdx >= 0) {
      let seq = 480;
      for (let i = 0; i < 3; i++) {
        if (i === legendIdx) continue;
        lockAt[i] = seq;
        seq += 220;
      }
      lockAt[legendIdx] = 1500;
    }
    const lastLock = Math.max(...lockAt);
    const locked = [false, false, false];
    let flip = false;
    const tick = () => {
      const now = performance.now() - t0;
      flip = !flip;
      let all = true;
      btns.forEach((b, i) => {
        const face = b.querySelector('.pk-face') as HTMLElement;
        if (locked[i]) return;
        if (now >= lockAt[i]) {
          locked[i] = true;
          face.innerHTML = this.faceHtml(this.choices[i], true);
          b.className = 'pk lock' + (contract ? ' pact' : this.choices[i].tag === 'counter' ? ' counter' : '') + (this.choices[i].legendary ? ' legend' : '');
          if (i === legendIdx) {
            // 压轴揭晓：专属音效 + 全屏金光闪 + 震屏，和前两张普通契约的定格区分开
            sfx.ultReady();
            this.shake = Math.max(this.shake, 0.5);
            this.elFlash.classList.remove('on');
            void this.elFlash.offsetWidth;
            this.elFlash.classList.add('on');
          } else {
            sfx.lock();
          }
        } else {
          all = false;
          const roll = contract ? CONTRACTS : UPGRADES;
          face.innerHTML = this.faceHtml(roll[Math.floor(Math.random() * roll.length)], false);
          b.className = 'pk shuf ' + (flip ? 'fa' : 'fb') + (contract ? ' pact' : '');
        }
      });
      if (now < lastLock - 200) sfx.tick();
      if (all) {
        window.clearInterval(this.shuffleT);
        this.pickReady = true;
      }
    };
    tick();
    this.shuffleT = window.setInterval(tick, 70);
  }

  /** 徽章展示：复用升级卡的卡片外观，但只有一张、不用选，定格一会儿后自动飞走继续下一项 */
  private renderBadgeCard(item: PickItem) {
    window.clearInterval(this.shuffleT);
    window.clearTimeout(this.nextT);
    const s = item.season ?? 0;
    const col = SEASON_TOAST_CSS[s];
    const extra = this.queue.length - 1;
    const bc = BADGE_BONUS;
    const bonus = `伤害 +${Math.round(bc.dmg * 100)}% · 生命 +${bc.hp} · 射速 +${Math.round(bc.rate * 100)}% · 拾取 +${Math.round(bc.pick * 100)}%`;
    this.elPicker.innerHTML =
      `<div class="pk-head"><b>${item.label}</b>${extra > 0 ? `<em>还有 ${extra} 项</em>` : ''}<span>完整撑过一季，自动点亮 · 无需选择</span></div><div class="pk-cards">` +
      `<div class="pk badge lock" style="--bc:${col}"><i style="background:${col}">${SEASON_NAMES[s]}</i><b>${item.label}</b><small>撑过了这一季，继续守住家园<br>${bonus}</small><em>已点亮</em></div>` +
      '</div>';
    this.elPicker.classList.add('show');
    sfx.lock();
    this.nextT = window.setTimeout(() => {
      const card = this.elPicker.querySelector('.badge');
      card?.classList.add('chosen');
      this.nextT = window.setTimeout(() => {
        this.queue.shift();
        this.picking = false;
        this.showNext();
      }, 320);
    }, 1200);
  }

  private choose(i: number) {
    if (!this.pickReady || this.state !== 'play') return;
    const u = this.choices[i];
    if (!u) return;
    this.pickReady = false;
    const had = this.counts[u.id] ?? 0;
    const contract = this.queue[0].mode === 'contract';
    u.apply(this);
    this.counts[u.id] = had + 1;
    if (!contract) this.upPicks++;
    this.queue.shift();
    if (contract) {
      // 传说契约跨局计入图鉴：首次拿到比平时多一句「首次收录」，把「这局赚到」延伸成「账号也赚到」
      let legendFirst = false;
      if (u.legendary) {
        const seen = this.meta.legends ?? (this.meta.legends = {});
        legendFirst = !seen[u.id];
        seen[u.id] = (seen[u.id] ?? 0) + 1;
        save('homeEarthMeta', JSON.stringify(this.meta));
      }
      const msg = u.legendary
        ? (legendFirst ? `★ 图鉴解锁：${u.name}（首次收录）★` : `★ 传说契约生效：${u.name}｜代价 ${u.cost} ★`)
        : `契约生效：${u.name}｜${u.cost ? '代价 ' + u.cost : ''}`;
      this.toast(msg, u.legendary ? '#ffb300' : u.color);
    } else if (u.tag === 'counter' && had === 0) {
      // 第一次拿到解法卡，直接说清楚它改了哪条规则，而不是让玩家自己去猜
      const say: Record<string, string> = {
        k_shell: '装甲正面不再减伤，敢正面打了',
        k_wet: '命中即浇灭：燃烧减伤被抹掉',
        k_mask: '毒池伤害减半，可以踩进去走了',
      };
      this.toast(`解法上线：${say[u.id] ?? u.name}`, u.color);
    }
    this.world(this.p.dir, 2.4, _sp);
    this.fx.burst(_sp, 0xffffff, 14, 8, 0.3, 0.5);
    sfx.heal();
    // 选中的卡放大飞走，其余淡出；稍后翻出下一组（或收起）
    this.elPicker.querySelectorAll<HTMLButtonElement>('.pk').forEach((b, k) => {
      b.className = 'pk ' + (k === i ? 'chosen' : 'gone');
    });
    window.clearTimeout(this.nextT);
    this.nextT = window.setTimeout(() => {
      this.picking = false;
      this.showNext();
    }, 320);
  }

  private die() {
    this.state = 'dead';
    this.finishRun(false);
  }

  /** 守夜成功：打赢终局 Boss，这一局由「能活多久」变成「有没有守住」 */
  private win() {
    // 同归于尽时判死：已经倒下了就不算守住
    if (this.state !== 'play' || this.hp <= 0) {
      if (this.state === 'play' && this.hp <= 0) this.die();
      return;
    }
    this.state = 'won';
    this.finishRun(true);
  }

  private finishRun(won: boolean) {
    window.clearInterval(this.shuffleT);
    window.clearTimeout(this.nextT);
    this.pickReady = false;
    this.elPicker.classList.remove('show');
    this.p.aim = null;
    if (won) {
      sfx.levelup();
      this.elFlash.classList.remove('on');
      void this.elFlash.offsetWidth;
      this.elFlash.classList.add('on');
    } else {
      sfx.die();
    }
    const bestTimePrev = Number(load('homeEarthBest') ?? 0);
    const isBestTime = this.time > bestTimePrev;
    if (isBestTime) save('homeEarthBest', String(Math.floor(this.time)));
    // 战绩记录：击杀 / 最大一击 / 最长连杀各自存历史最高值，结算页靠这个对比出
    // 「破纪录」的炫耀感，或者「只差一点」的钩子感，驱动玩家再来一局
    const recRaw = load('homeEarthRecords');
    const rec: { kills: number; maxHit: number; maxStreak: number } = recRaw
      ? JSON.parse(recRaw)
      : { kills: 0, maxHit: 0, maxStreak: 0 };
    const isBestKills = this.kills > rec.kills;
    const isBestHit = this.maxHit > rec.maxHit;
    const isBestStreak = this.maxStreak > rec.maxStreak;
    this.runCompare = {
      time: this.time, bestTime: bestTimePrev, isBestTime,
      kills: this.kills, bestKills: rec.kills, isBestKills,
      maxHit: this.maxHit, bestHit: rec.maxHit, isBestHit,
      maxStreak: this.maxStreak, bestStreak: rec.maxStreak, isBestStreak,
    };
    // 破纪录专属音效：和 win/die 音叠在一起响，给结算瞬间加一层「这把真破了」的分量
    if (isBestTime || isBestKills || isBestHit || isBestStreak) sfx.record();
    save('homeEarthRecords', JSON.stringify({
      kills: Math.max(rec.kills, this.kills),
      maxHit: Math.max(rec.maxHit, this.maxHit),
      maxStreak: Math.max(rec.maxStreak, this.maxStreak),
    }));
    // P3 跨回合悬念：把本局离纪录最近的那个差距存起来，留给下一局开场的 toast 用，
    // 「再来一局」/「下一星球」都会触发页面 reload，这份 session 数据正好接得上
    const nextGaps = this.nearMissGaps(this.runCompare);
    if (nextGaps.length) sessionStorage.setItem('homeEarthSuspense', JSON.stringify({ text: nextGaps[0].label }));
    else sessionStorage.removeItem('homeEarthSuspense');
    // 星尘结算：存活越久、击杀越多、击败 Boss 越多，获得越多；守夜成功额外 +60%
    let dust = Math.floor(this.kills / 4 + this.time / 12 + this.bossKills * 25);
    if (won) dust = Math.floor(dust * 1.6) + 40;
    this.lastDust = dust;
    this.meta.dust += this.lastDust;
    save('homeEarthMeta', JSON.stringify(this.meta));
    this.elBoss.classList.remove('on');
    this.renderMenu();
  }

  /** 展开 / 收起属性面板。不暂停游戏：它只是把数值摊开，不该变成"看面板就无敌" */
  private setStats(open: boolean) {
    if (this.statOpen === open) return;
    this.statOpen = open;
    this.elStatBtn.classList.toggle('on', open);
    this.elStatPanel.classList.toggle('show', open);
    if (open) {
      this.statT = this.time;
      this.statHtml = '';
      this.renderStats();
    }
  }

  /**
   * 属性面板：显示真正生效的数值，而不是升级卡上写着的那串字。
   * 伤害走 get dmg()（含图腾 / 连击 / 徽章），射击间隔按当前武器系数换算成真实的「每 X 秒」，
   * 这样面板上的数和打出去的子弹一定对得上。
   */
  private renderStats() {
    const s = this.s;
    const wpk = this.weapon === 'shotgun' ? 1.7 : this.weapon === 'bomb' ? 2.1 : 1;
    const interval = (s.interval * wpk) / this.badgeRateMul;
    const pickR = 5 * s.pick * BADGE_PICK_MUL(this.badgeCount) * this.terrainPickMul;
    const row = (k: string, v: string) => `<div class="row"><b>${k}</b><s>${v}</s></div>`;
    let html = '<h4>本局属性</h4>';
    html += row('伤害', String(Math.round(this.dmg)));
    html += row('射击间隔', interval.toFixed(2) + 's');
    html += row('弹数', String(s.bullets));
    html += row('穿透', String(s.pierce));
    html += row('暴击', Math.round(s.crit * 100) + '%');
    html += row('生命', `${Math.ceil(Math.max(0, this.hp))} / ${Math.round(s.maxHp)}`);
    html += row('移速', mlt(s.speed));
    html += row('拾取半径', pickR.toFixed(1));
    if (s.regen > 0) html += row('每秒回复', s.regen.toFixed(1));
    if (s.orbs > 0) html += row('环绕西瓜', String(s.orbs));
    html += row('射程', mlt(this.rangeMul));
    const bc = BADGE_BONUS;
    html +=
      '<hr><div class="bonus">四季徽章 ' + this.badgeCount + '/4 · 每枚 伤害 +' + Math.round(bc.dmg * 100) +
      '% / 生命 +' + bc.hp + ' / 射速 +' + Math.round(bc.rate * 100) +
      '% / 拾取 +' + Math.round(bc.pick * 100) + '%</div>';
    // 已获卡牌：counts 一直记着每张卡的层数，但此前从不上屏，玩家只能凭记忆回想自己走过哪条路线
    const owned = [...UPGRADES, ...CONTRACTS].filter((u) => (this.counts[u.id] ?? 0) > 0);
    html += '<hr><h4>已获卡牌</h4>';
    if (!owned.length) html += '<div class="empty">尚未选择升级</div>';
    for (const u of owned) {
      const n = this.counts[u.id] ?? 0;
      html += `<div class="card-row"><i style="background:${u.color}">${u.icon}</i>${u.name}<em>${n}/${u.max}</em></div>`;
    }
    if (html !== this.statHtml) {
      this.elStatPanel.innerHTML = html;
      this.statHtml = html;
    }
  }

  private hud() {
    const bs = this.boss && this.boss.hp > 0 ? this.boss : null;
    this.elHp.style.width = Math.max(0, (this.hp / this.s.maxHp) * 100) + '%';
    this.elHpText.textContent = `${Math.ceil(Math.max(0, this.hp))} / ${Math.round(this.s.maxHp)}`;
    this.elXp.style.width = (this.xp / this.need) * 100 + '%';
    this.elXp.classList.toggle('hit', this.time - this.xpHitT < 0.12);
    this.elXpText.textContent = `${this.xp} / ${this.need}`;
    this.elLv.textContent = 'Lv ' + this.level;
    // 天敌常驻在等级下面：玩家随时能确认这一局该防谁、解法卡是哪张
    if (this.themeTold) {
      const td = THEMES[this.theme];
      const key = td.name;
      if (this.elTheme.textContent !== `天敌 ${key}`) {
        this.elTheme.textContent = `天敌 ${key}`;
        this.elTheme.style.background = td.css;
        this.elTheme.style.display = 'block';
      }
    }
    // 地形词条常驻在天敌下面：和 toast 同步出现，玩家全程都能确认这颗星球难走在哪
    if (this.entryTold && this.terrainEntry) {
      const ed = TERRAIN_ENTRIES[this.terrainEntry];
      if (this.elEntry.textContent !== `地形 ${ed.name}`) {
        this.elEntry.textContent = `地形 ${ed.name}`;
        this.elEntry.style.background = ed.css;
        this.elEntry.style.display = 'block';
      }
    }
    // 终局倒计时：让玩家知道这一局有终点，而不是无限刷怪
    const planetSuffix = this.planetLv > 0 ? ` · 第${this.planetLv + 1}星球` : '';
    this.elScore.textContent = this.finale
      ? `${fmt(this.time)}  ·  守夜之夜  ·  击败最后一只 Boss${planetSuffix}`
      : `${fmt(this.time)}  ·  击杀 ${this.kills}  ·  ${SEASON_NAMES[this.season]}季 · 徽章 ${this.badgeCount}/4${planetSuffix}`;
    // 四季徽章进度环：当前这一季不再只是「点亮/未点亮」两态，而是实时画出一个 0→100% 的进度环，
    // 「还差多久点亮下一个徽章」直接摆在屏幕上一眼可读；最后 8 秒额外加一个脉冲提示临近
    const curActive = this.badgeCount < 4;
    for (let i = 0; i < 4; i++) {
      const el = this.elSeasonWheel[i];
      el.classList.toggle('got', this.badges[i]);
      const isCur = curActive && i === this.season;
      el.classList.toggle('cur', isCur);
      if (isCur) {
        const segStart = i * SEASON_LEN;
        const p = Math.max(0, Math.min(1, (this.time - segStart) / SEASON_LEN));
        el.style.setProperty('--p', p.toFixed(3));
        const remain = (i + 1) * SEASON_LEN - this.time;
        el.classList.toggle('near', remain > 0 && remain <= 8);
      } else {
        el.classList.remove('near');
      }
    }
    this.nextTagHud(!!bs);
    this.totemArrows();
    this.legendGlowStep();
    this.ocVignetteStep();
    this.radar();
    let html = '';
    for (const k of Object.keys(this.buffs) as TotemKind[]) {
      const v = this.buffs[k];
      if (v <= 0) continue;
      const d = TOTEM_DEF[k];
      html += `<div class="buff" style="--c:${d.css}"><i>${d.icon}</i><b>${d.name}</b><em>${Math.ceil(v)}s</em><u style="width:${Math.round((v / d.dur) * 50) * 2}%"></u></div>`;
    }
    if (html !== this.lastBuffHtml) {
      this.elBuffs.innerHTML = html;
      this.lastBuffHtml = html;
    }
    const cd = this.p.dashCd / (DASH_COOLDOWN * this.p.dashCdMul);
    this.elDashFill.style.height = cd * 100 + '%';
    this.elDash.classList.toggle('ready', cd <= 0);
    this.elDash.classList.toggle('overload', this.overloadMult > 1.01);
    this.elBoss.classList.toggle('on', !!bs);
    if (bs) this.elBossFill.style.width = Math.max(0, (bs.hp / bs.maxHp) * 100) + '%';
    this.comboHud();
    this.ultHud();
    // 属性面板：0.25s 重算一次足够，逐帧重算纯属浪费
    if (this.statOpen && this.time - this.statT > 0.25) {
      this.statT = this.time;
      this.renderStats();
    }
  }

  /** 下一事件倒计时：精英 / Boss / 徽章三个计时器此前算出来却从不上屏，
   *  玩家因此没有"再撑 X 秒就有事发生"的短效目标。临近 5 秒加粗提示。
   *  textContent 每帧重写会白白触发样式重算，故只在文案变化时写回。 */
  private nextTagHud(hasBoss: boolean) {
    if (this.finale) {
      if (this.lastNextHtml !== '') {
        this.elNextTag.textContent = '';
        this.lastNextHtml = '';
        this.elNextTag.style.display = 'none';
      }
      return;
    }
    // Boss 血条就压在倒计时这一行上，Boss 在场期间让位，免得两行字叠成一团
    this.elNextTag.style.display = hasBoss ? 'none' : 'block';
    const fs = (v: number) => Math.max(0, Math.ceil(v));
    const near = (v: number) => (v <= 5 ? ' style="opacity:1;filter:brightness(1.35)"' : '');
    const be = this.nextElite - this.time;
    const bb = this.nextBoss - this.time;
    const bg = (this.seasonIdx + 1) * SEASON_LEN - this.time;
    // 传说图腾/宝箱的保底倒计时：还没出现时提前预告「快来了」，建立期待感
    const legendOn = this.totems.some((t) => t.rare) || this.chests.some((c) => c.rare);
    const legendTxt = legendOn ? '已降临！快去' : `传说 ${fs(this.legendaryCd)}s`;
    const html = `<b${near(bg)}>徽章 ${fs(bg)}s</b> · <i${near(be)}>精英 ${fs(be)}s</i> · <u${near(bb)}>BOSS ${fs(bb)}s</u> · <em${legendOn || this.legendaryCd <= 5 ? ' style="opacity:1;filter:brightness(1.35)"' : ''}>${legendTxt}</em>`;
    if (html !== this.lastNextHtml) {
      this.elNextTag.innerHTML = html;
      this.lastNextHtml = html;
    }
  }
}

function fmt(t: number): string {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
