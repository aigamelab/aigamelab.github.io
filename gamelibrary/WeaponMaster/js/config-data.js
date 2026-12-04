// config-data.js — 数值配置中心（所有游戏数值集中管理，禁止在逻辑中硬编码）
'use strict';

var RARITY = {
  common:    { tier: 1, color: '#bdbdbd', name: '普通', price: 3  },
  uncommon:  { tier: 2, color: '#8bc34a', name: '精良', price: 6  },
  rare:      { tier: 3, color: '#4fc3f7', name: '稀有', price: 12 },
  epic:      { tier: 4, color: '#ba68c8', name: '史诗', price: 22 },
  legendary: { tier: 5, color: '#ff9800', name: '传说', price: 40 }
};
var TIER_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
// 武器品质倍率（伤害基准 ×）
var TIER_MULT = [1, 1.6, 2.4, 3.6, 5.5];

// 参考尺寸（逻辑分辨率基准，实际按 min(W,H) 缩放）
var REF_MIN = 720;
var PLAYER_SIZE = 18;
var JOYSTICK_RADIUS = 80;
var JOYSTICK_DEADZONE = 15;
var ARMOR_K = 15; // 护甲非线性减伤常数：减伤率 = armor / (armor + K)

var PLAYER_BASE = {
  maxHp: 100,
  hpRegen: 1,
  speed: 220,
  armor: 0,
  dodge: 0,
  atkSpeed: 1,
  rangeMult: 1,
  lifesteal: 0,
  luck: 0,
  pickup: 40,
  critRate: 0,
  critDmg: 1.5,
  damageMult: 0,   // 伤害加成（比例，0.2 = +20%）
  thorns: 0,
  harvest: 0       // 收割：每波结束额外获得的金币
};

// 角色：mul 为倍率，add 为加法修正；passive 由 player 模块实现
var CHARACTERS = [
  { id: 'allrounder', name: '全能者', icon: '🦸', desc: '均衡的起点，无特殊机制',
    mul: {}, add: {}, passive: 'none', unlock: { type: 'default' } },
  { id: 'berserker', name: '狂战士', icon: '🥊', desc: '生命低于 50% 时，攻速随生命流失提升，最高 +60%',
    mul: { maxHp: 1.3, atkSpeed: 0.8 }, add: {}, passive: 'berserker', unlock: { type: 'wave', value: 8 } },
  { id: 'gunslinger', name: '快枪手', icon: '🤠', desc: '连续命中同一目标叠加伤害（每层 +4%，上限 10 层）',
    mul: { atkSpeed: 1.25, maxHp: 0.85, rangeMult: 0.9 }, add: {}, passive: 'gunslinger', unlock: { type: 'combo', value: 20 } },
  { id: 'sentinel', name: '哨兵', icon: '💂', desc: '静止不动满 3 秒，所受伤害 -30%',
    mul: { speed: 0.8 }, add: { armor: 5 }, passive: 'sentinel', unlock: { type: 'winDanger', value: 5 } },
  { id: 'thief', name: '盗贼', icon: '🥷', desc: '击杀金币 ×2，拾取范围 +50%',
    mul: { speed: 1.4, maxHp: 0.8 }, add: { pickup: 40 }, passive: 'thief', unlock: { type: 'gold', value: 500 } },
  { id: 'elementalist', name: '元素使', icon: '🧙', desc: '元素武器伤害 +25%，物理武器 -15%，状态持续 +50%',
    mul: {}, add: {}, passive: 'elementalist', unlock: { type: 'status', value: 100 } },
  { id: 'engineer', name: '工程师', icon: '👷', desc: '开局部署一座自动索敌炮塔',
    mul: { atkSpeed: 0.9 }, add: {}, passive: 'engineer', unlock: { type: 'winWeapons', value: 4 } },
  { id: 'devourer', name: '暴食者', icon: '👾', desc: '初始较弱，每过一波全属性 +2%（无上限）',
    mul: { maxHp: 0.75, speed: 0.75, atkSpeed: 0.75 }, add: {}, passive: 'devourer', unlock: { type: 'winChallenge' } }
];

// 武器：type 决定索敌/弹道；kind 决定物理/元素；aff 为属性亲和（增益按此权重结算）
var WEAPON_DEFS = {
  knife:    { id: 'knife', name: '小刀', icon: '🔪', type: 'melee', kind: 'physical', damage: 8,  interval: 0.5, range: 70,  arc: 120, speed: 0,  aoe: 0,  chain: 0, aff: { damage: 1.5, atkSpeed: 0.8, range: 0,   pierce: 0,   chain: 0,   aoe: 1.2 }, desc: '挥砍身前弧形范围的敌人' },
  pistol:   { id: 'pistol', name: '手枪', icon: '🔫', type: 'ranged', kind: 'physical', damage: 6,  interval: 0.6, range: 320, arc: 0, speed: 520, aoe: 0, chain: 0, aff: { damage: 1.0, atkSpeed: 1.2, range: 1.0, pierce: 0,   chain: 0,   aoe: 0   }, desc: '向最近的敌人发射子弹' },
  fireball: { id: 'fireball', name: '火球', icon: '🔥', type: 'ranged', kind: 'element', damage: 10, interval: 1.0, range: 300, arc: 0, speed: 380, aoe: 40, chain: 0, aff: { damage: 1.0, atkSpeed: 0.5, range: 1.2, pierce: 0,   chain: 0,   aoe: 1.5 }, desc: '爆炸并灼烧范围内的敌人' },
  axe:      { id: 'axe', name: '斧头', icon: '🪓', type: 'thrown', kind: 'physical', damage: 14, interval: 1.3, range: 260, arc: 0, speed: 460, aoe: 60, chain: 0, aff: { damage: 1.0, atkSpeed: 0.5, range: 1.2, pierce: 0,   chain: 0,   aoe: 1.5 }, desc: '砸向敌人最密集的区域' },
  staff:    { id: 'staff', name: '法杖', icon: '🔮', type: 'magic', kind: 'element', damage: 9,  interval: 0.9, range: 340, arc: 0, speed: 520, aoe: 0, chain: 3, aff: { damage: 1.0, atkSpeed: 1.0, range: 1.5, pierce: 0,   chain: 2.0, aoe: 0.5 }, desc: '链式弹射命中多个敌人' },
  turret:   { id: 'turret', name: '炮塔', icon: '🗼', type: 'turret', kind: 'physical', damage: 5,  interval: 0.7, range: 300, arc: 0, speed: 480, aoe: 0, chain: 0, aff: { damage: 0.8, atkSpeed: 1.0, range: 1.0, pierce: 0,   chain: 0,   aoe: 1.2 }, desc: '部署一座自动索敌的炮塔' },
  shotgun:  { id: 'shotgun', name: '霰弹枪', icon: '💥', type: 'ranged', kind: 'physical', damage: 5, interval: 1.0, range: 220, arc: 0, speed: 520, aoe: 0, chain: 0, pellets: 5, spread: 0.6, aff: { damage: 1.0, atkSpeed: 0.6, range: 0.6, pierce: 1.0, chain: 0,   aoe: 1.0 }, desc: '扇形喷出多发子弹' },
  bow:      { id: 'bow', name: '长弓', icon: '🏹', type: 'ranged', kind: 'physical', damage: 11, interval: 0.8, range: 380, arc: 0, speed: 620, aoe: 0, chain: 0, pierce: 2, aff: { damage: 1.2, atkSpeed: 0.8, range: 1.5, pierce: 2.0, chain: 0,   aoe: 0   }, desc: '穿透多名敌人' },
  sniper:   { id: 'sniper', name: '狙击枪', icon: '🎯', type: 'ranged', kind: 'physical', damage: 30, interval: 2.0, range: 500, arc: 0, speed: 800, aoe: 0, chain: 0, pierce: 3, aff: { damage: 2.0, atkSpeed: 0.1, range: 2.0, pierce: 2.0, chain: 0,   aoe: 0   }, desc: '超远射程、高伤低射速' },
  smg:      { id: 'smg', name: '冲锋枪', icon: '🔫', type: 'ranged', kind: 'physical', damage: 3,  interval: 0.15, range: 180, arc: 0, speed: 560, aoe: 0, chain: 0, aff: { damage: 0.7, atkSpeed: 2.0, range: 0.1, pierce: 0.3, chain: 0,   aoe: 0   }, desc: '超高射速、短射程' },
  rocket:   { id: 'rocket', name: '火箭筒', icon: '🚀', type: 'ranged', kind: 'element', damage: 20, interval: 1.6, range: 320, arc: 0, speed: 320, aoe: 80, chain: 0, aff: { damage: 1.5, atkSpeed: 0.5, range: 1.2, pierce: 0,   chain: 0,   aoe: 2.0 }, desc: '大范围爆炸伤害' },
  rifle:    { id: 'rifle', name: '步枪', icon: '🔫', type: 'ranged', kind: 'physical', damage: 8, interval: 0.4, range: 300, arc: 0, speed: 640, aoe: 0, chain: 0, pierce: 1, aff: { damage: 1.0, atkSpeed: 1.0, range: 1.2, pierce: 1.0, chain: 0,   aoe: 0   }, desc: '均衡的自动步枪' }
};
var STARTING_WEAPONS = ['knife', 'pistol'];
var WEAPON_TYPE_NAME = { melee: '近战', ranged: '远程', thrown: '投掷', magic: '法术', turret: '炮塔' };
var TIER_ROMAN = ['I', 'II', 'III', 'IV', 'V'];
// 增益属性亲和维度（与武器 aff 对齐）
var BUFF_STATS = ['damage', 'atkSpeed', 'range', 'pierce', 'chain', 'aoe'];

// 被动词条：stat 为加法修正；special 为特殊逻辑
var ITEM_DEFS = [
  { id: 'heart',  name: '生命之心', icon: '❤️', rarity: 'common',   stat: { maxHp: 20 },      set: null,   desc: '最大生命 +20' },
  { id: 'armor',  name: '荆棘护甲', icon: '🛡️', rarity: 'common',   stat: { armor: 3 },       set: null,   desc: '护甲 +3' },
  { id: 'boots',  name: '疾风靴',   icon: '👟', rarity: 'common',   stat: { speed: 30 },      set: 'wind', desc: '移速 +30' },
  { id: 'potion', name: '力量药水', icon: '💪', rarity: 'uncommon', stat: { damageMult: 0.2 },set: 'blood',desc: '伤害 +20%' },
  { id: 'haste',  name: '攻速之魂', icon: '⚡', rarity: 'uncommon', stat: { atkSpeed: 0.15 }, set: 'wind', desc: '攻速 +15%' },
  { id: 'magnet', name: '拾取磁铁', icon: '🧲', rarity: 'common',   stat: { pickup: 40 },     set: null,   desc: '拾取范围 +40' },
  { id: 'clover', name: '幸运四叶草', icon: '🍀', rarity: 'rare',   stat: { luck: 5 },        set: null,   desc: '幸运 +5' },
  { id: 'dodge',  name: '闪避之影', icon: '💨', rarity: 'rare',     stat: { dodge: 0.08 },    set: 'wind', desc: '闪避 +8%' },
  { id: 'vamp',   name: '吸血獠牙', icon: '🧛', rarity: 'rare',     stat: { lifesteal: 0.05 },set: 'blood',desc: '吸血 +5%' },
  { id: 'regen',  name: '回复之泉', icon: '💧', rarity: 'uncommon', stat: { hpRegen: 2 },     set: null,   desc: '每秒回复 +2' },
  { id: 'crit',   name: '暴击之眼', icon: '🎯', rarity: 'rare',     stat: { critRate: 0.1 },  set: 'blood',desc: '暴击率 +10%' },
  { id: 'thorns', name: '反伤尖刺', icon: '🌵', rarity: 'uncommon', stat: { thorns: 5 },      set: null,   desc: '受击反弹 5 点伤害' },
  { id: 'harvest', name: '收割镰刀', icon: '🌾', rarity: 'uncommon', stat: { harvest: 2 },     set: null,   desc: '每波结束额外 +2 金币' },
  { id: 'power', name: '力量之源', icon: '💎', rarity: 'epic',     stat: { damageMult: 0.5 },  set: null,   desc: '伤害 +50%' },
  { id: 'dragon', name: '龙鳞护甲', icon: '🐉', rarity: 'epic',     stat: { armor: 8 },        set: null,   desc: '护甲 +8' },
  { id: 'hourglass', name: '时间沙漏', icon: '⏳', rarity: 'epic',   stat: { atkSpeed: 0.3 },   set: null,   desc: '攻速 +30%' }
];

// 套装：集齐 3 件触发
var SETS = {
  blood: { name: '嗜血', desc: '3件：吸血 +8%', stat: { lifesteal: 0.08 } },
  wind:  { name: '疾风', desc: '3件：移速 +15%', stat: { speed: 15 } }
};

// 敌人 Tier（归一化插值，非逐级手填）
var ENEMY = {
  maxTier: 8,
  // 品质色阶（白→蓝→紫→橙→红，与装备品质一致，一眼看出敌人强度）
  colors: ['#eceff1', '#b0bec5', '#64b5f6', '#1976d2', '#ba68c8', '#7b1fa2', '#ff9800', '#ef5350'],
  buildTier: function (tier) {
    var t = (tier - 1) / (ENEMY.maxTier - 1);
    return {
      tier: tier,
      hp: Math.round(12 * (1 + 2.2 * t)),
      dmg: Math.round(4 * (1 + 1.8 * t)),
      speed: Math.min(150, 90 * (1 + 0.3 * t)),
      size: 16 * (1 + 0.4 * t),
      gold: Math.round(2 * (1 + 1.0 * t))
    };
  }
};

var WAVE = {
  total: 12,
  boss: [4, 8, 12],
  baseCount: function (wave) { return 6 + Math.floor(wave * 2.4); },
  maxTier: function (wave) { return Math.min(8, 1 + Math.floor(wave / 2)); },
  highTierRatio: function (wave) { return Math.min(0.45, wave * 0.035); },
  duration: function (wave) { return Math.min(45, 18 + wave * 2); },
  bonus: function (wave) { return 15 + wave * 3; },
  rarityWeights: function (wave) {
    if (wave <= 3) return { common: 70, uncommon: 25, rare: 5, epic: 0, legendary: 0 };
    if (wave <= 6) return { common: 50, uncommon: 30, rare: 15, epic: 5, legendary: 0 };
    if (wave <= 9) return { common: 30, uncommon: 30, rare: 25, epic: 13, legendary: 2 };
    return { common: 15, uncommon: 25, rare: 30, epic: 22, legendary: 8 };
  }
};

var DANGER_MAX = 5;
// 危险等级 0-5（对标土豆兄弟）：主动加难换更高收益
function dangerParams(d) {
  d = Math.max(0, Math.min(DANGER_MAX, d || 0));
  return { enemyCount: 1 + d * 0.08, enemyStats: 1 + d * 0.10, gold: 1 + d * 0.08 };
}

// 波次随机事件（非 Boss 波 30% 触发，利多为主 6:4）
var EVENTS = [
  { id: 'gold', name: '黄金波', icon: '💰', desc: '金币掉落 ×3，敌人 +20%', goldMult: 3, enemyCount: 1.2 },
  { id: 'heal', name: '治愈波', icon: '💚', desc: '本波持续回血', heal: 3 },
  { id: 'fog', name: '迷雾波', icon: '🌫️', desc: '视野受限，敌人属性 -20%', enemyStats: 0.8, fog: true },
  { id: 'frenzy', name: '狂怒波', icon: '🔥', desc: '敌人移速 +40%，金币 +50%', enemySpeed: 1.4, goldMult: 1.5 },
  { id: 'bomb', name: '炸弹雨', icon: '💣', desc: '周期掉落炸弹，注意躲避', bombs: true }
];
var EVENT_CHANCE = 0.3;
var OBSTACLE_COUNT = 4;
var OBSTACLE_R = 30;

// 每日挑战规则池（按日期确定性抽取）
var DAILY_MODS = [
  { id: 'strong', name: '强敌', desc: '敌人属性 +25%', enemyStats: 1.25 },
  { id: 'swift', name: '疾行', desc: '敌人移速 +35%', enemySpeed: 1.35 },
  { id: 'poor', name: '贫困', desc: '金币 -30%', gold: 0.7 },
  { id: 'frenzy', name: '狂乱', desc: '敌人 +20% 但金币 +40%', enemyStats: 1.2, enemySpeed: 1.2, gold: 1.4 }
];

// 局外成长（天赋树）：用「魂」购买永久加成
var META_UPGRADES = [
  { id: 'hp', name: '生命', icon: '❤️', desc: '最大生命 +10 / 级', maxLv: 5, baseCost: 10, costGrowth: 2, stat: { maxHp: 10 } },
  { id: 'dmg', name: '伤害', icon: '⚔️', desc: '伤害 +5% / 级', maxLv: 5, baseCost: 10, costGrowth: 2, stat: { damageMult: 0.05 } },
  { id: 'atk', name: '攻速', icon: '⚡', desc: '攻速 +4% / 级', maxLv: 5, baseCost: 10, costGrowth: 2, stat: { atkSpeed: 0.04 } },
  { id: 'harvest', name: '收割', icon: '🌾', desc: '收割 +1 / 级', maxLv: 5, baseCost: 8, costGrowth: 2, stat: { harvest: 1 } },
  { id: 'speed', name: '移速', icon: '👟', desc: '移速 +10 / 级', maxLv: 5, baseCost: 8, costGrowth: 2, stat: { speed: 10 } }
];
function metaCost(def, lv) { return Math.round(def.baseCost * Math.pow(def.costGrowth, lv)); }

// 装备套装（三套：轻装/标准/重装，每套 3 变体武器侧重不同；tier 对应地图/难度门槛，含保险箱格数）
var KITS = [
  // tier 1 轻装（免费，保险箱 1 格）
  { id: 'light_bal', tier: 1, tierName: '轻装', name: '均衡', icon: '⚔️', color: '#b0bec5', cost: 0, weapons: [['knife', 1], ['pistol', 1]], armorTier: 1, backpackTier: 1, rigTier: 1, secureSlots: 1 },
  { id: 'light_spd', tier: 1, tierName: '轻装', name: '速射', icon: '🔫', color: '#b0bec5', cost: 0, weapons: [['smg', 1], ['pistol', 1]], armorTier: 1, backpackTier: 1, rigTier: 1, secureSlots: 1 },
  { id: 'light_mag', tier: 1, tierName: '轻装', name: '法术', icon: '🔮', color: '#b0bec5', cost: 0, weapons: [['fireball', 1], ['staff', 1]], armorTier: 1, backpackTier: 1, rigTier: 1, secureSlots: 1 },
  // tier 2 标准（保险箱 2 格）
  { id: 'std_smg', tier: 2, tierName: '标准', name: '速射', icon: '🔫', color: '#64b5f6', cost: 100, weapons: [['smg', 3], ['pistol', 3]], armorTier: 3, backpackTier: 3, rigTier: 3, secureSlots: 2 },
  { id: 'std_sht', tier: 2, tierName: '标准', name: '喷子', icon: '💥', color: '#64b5f6', cost: 100, weapons: [['shotgun', 3], ['axe', 3]], armorTier: 3, backpackTier: 3, rigTier: 3, secureSlots: 2 },
  { id: 'std_mag', tier: 2, tierName: '标准', name: '法术', icon: '🔮', color: '#64b5f6', cost: 100, weapons: [['staff', 3], ['fireball', 3]], armorTier: 3, backpackTier: 3, rigTier: 3, secureSlots: 2 },
  // tier 3 重装（保险箱 3 格）
  { id: 'heavy_snp', tier: 3, tierName: '重装', name: '狙击', icon: '🎯', color: '#ba68c8', cost: 300, weapons: [['sniper', 4], ['shotgun', 4]], armorTier: 4, backpackTier: 4, rigTier: 4, secureSlots: 3 },
  { id: 'heavy_bow', tier: 3, tierName: '重装', name: '远射', icon: '🏹', color: '#ba68c8', cost: 300, weapons: [['bow', 4], ['rocket', 4]], armorTier: 4, backpackTier: 4, rigTier: 4, secureSlots: 3 },
  { id: 'heavy_tur', tier: 3, tierName: '重装', name: '阵地', icon: '🗼', color: '#ba68c8', cost: 300, weapons: [['turret', 4], ['smg', 4]], armorTier: 4, backpackTier: 4, rigTier: 4, secureSlots: 3 }
];

// 套装刷新费用（按 tier，index = tier-1）
var REFRESH_COSTS = [10, 20, 40];

// 保险箱升级费用（升到 2 格 / 3 格）
var SECURE_BOX_COSTS = [100, 300];

// 地图（地图 = 场次/难度，含布局/风险/敌人强度/掉落/Boss，minTier/maxTier 限制套装等级）
var MAPS = [
  { id: 'factory', name: '废弃工厂', icon: '🏭', color: '#607d8b', cols: 5, rows: 4, keyRooms: 2, bossPool: ['ironpig', 'butcher'], desc: '紧凑厂房，房间密集' },
  { id: 'forest', name: '边境森林', icon: '🌲', color: '#43a047', cols: 6, rows: 5, keyRooms: 3, bossPool: ['butcher', 'witch'], desc: '开阔地形，遭遇战多' },
  { id: 'city', name: '沦陷都市', icon: '🌆', color: '#7e57c2', cols: 4, rows: 5, keyRooms: 3, bossPool: ['abyss', 'colossus'], desc: '高楼林立，路线复杂' }
];

// 难度（门票 + 敌人强度 + 掉落加成）
var DIFFICULTY = [
  { id: 'normal', name: '普通', icon: '🟢', color: '#43a047', cost: 50, enemyStats: 1.0, dropBonus: 0 },
  { id: 'hard', name: '困难', icon: '🔵', color: '#1e88e5', cost: 150, enemyStats: 1.5, dropBonus: 1 },
  { id: 'hell', name: '地狱', icon: '🔴', color: '#e53935', cost: 300, enemyStats: 2.0, dropBonus: 2 }
];

// 装备品质（护甲减伤非线性、背包容量、弹挂挂载位、价值）
var GEAR_TIERS = [
  { id: 'common', name: '普通', color: '#b0bec5', value: 10, armorReduction: 0.10, backpackCapacity: 6, rigSlots: 2 },
  { id: 'uncommon', name: '精良', color: '#8bc34a', value: 30, armorReduction: 0.18, backpackCapacity: 9, rigSlots: 3 },
  { id: 'rare', name: '稀有', color: '#64b5f6', value: 80, armorReduction: 0.28, backpackCapacity: 12, rigSlots: 4 },
  { id: 'epic', name: '史诗', color: '#ba68c8', value: 200, armorReduction: 0.40, backpackCapacity: 16, rigSlots: 5 },
  { id: 'legendary', name: '传说', color: '#ff9800', value: 500, armorReduction: 0.50, backpackCapacity: 20, rigSlots: 6 }
];

// 物品占背包容量（不同物品占不同格数）
var ITEM_SIZES = {
  weapon: 2, armor: 3, backpack: 3, rig: 3,
  buff: 1, valuable: 1, medical: 1, key: 1
};

// 贵重品（战利品，撤离换钱包，占背包格）
var VALUABLES = [
  { id: 'watch_copper', name: '铜怀表', icon: '⌚', value: 20 },
  { id: 'watch_silver', name: '银怀表', icon: '⌚', value: 50 },
  { id: 'watch_gold', name: '金表', icon: '⌚', value: 100 },
  { id: 'ring', name: '钻石戒指', icon: '💍', value: 200 },
  { id: 'statue', name: '翡翠雕像', icon: '🗿', value: 500 }
];

// 医疗品（消耗品：主动使用回血，可 loot / 商城买）
var MEDICALS = [
  { id: 'bandage', name: '绷带', icon: '🩹', heal: 25, value: 15 },
  { id: 'medkit', name: '医疗包', icon: '💊', heal: 60, value: 40 },
  { id: 'surgkit', name: '手术包', icon: '🏥', heal: 150, value: 100 }
];

// 钥匙品质（分品质开不同钥匙房，可 loot / 商城买）
var KEY_TIERS = [
  { id: 'common', name: '普通钥匙', icon: '🔑', color: '#b0bec5', value: 20 },
  { id: 'uncommon', name: '精良钥匙', icon: '🔑', color: '#8bc34a', value: 50 },
  { id: 'rare', name: '稀有钥匙', icon: '🗝️', color: '#64b5f6', value: 100 },
  { id: 'epic', name: '史诗钥匙', icon: '🗝️', color: '#ba68c8', value: 200 },
  { id: 'legendary', name: '传说钥匙', icon: '⚜️', color: '#ff9800', value: 500 }
];

// 增益（局内临时强度，按武器亲和权重结算，局结束清零）
var BUFFS = {
  damage: { name: '伤害', icon: '⚔️', stat: 'damage', value: 0.2 },
  atkSpeed: { name: '攻速', icon: '⚡', stat: 'atkSpeed', value: 0.25 },
  range: { name: '射程', icon: '🎯', stat: 'range', value: 0.3 },
  pierce: { name: '穿透', icon: '➡️', stat: 'pierce', value: 1 },
  chain: { name: '弹射', icon: '🔗', stat: 'chain', value: 1 },
  aoe: { name: '范围', icon: '💥', stat: 'aoe', value: 0.3 }
};

// Boss 库（固定名字/外形/行为，进图随机抽）
var BOSSES = {
  // bossSpecial 机制：stun=撞墙晕眩(弱点) hook=抛钩拉人 ring=环形弹幕 rift=地面裂缝 quake=震荡波
  ironpig: { name: '铁皮猪', icon: '🐗', behavior: 'charger', bossSpecial: 'stun', ranged: false, hpMult: 14, dmgMult: 2.2, sizeMult: 2.0, dropTier: 3, collectible: 'pig_fang' },
  butcher: { name: '屠夫', icon: '🔪', behavior: 'charger', bossSpecial: 'hook', ranged: false, hpMult: 18, dmgMult: 2.5, sizeMult: 2.1, dropTier: 3, collectible: 'butcher_hook' },
  witch: { name: '冰霜女巫', icon: '🧙', behavior: 'chase', bossSpecial: 'ring', ranged: true, hpMult: 16, dmgMult: 2.3, sizeMult: 1.9, dropTier: 4, collectible: 'witch_hat' },
  abyss: { name: '深渊领主', icon: '👹', behavior: 'charger', bossSpecial: 'quake', ranged: true, hpMult: 26, dmgMult: 2.8, sizeMult: 2.4, dropTier: 4, collectible: 'abyss_eye' },
  colossus: { name: '终焉巨像', icon: '🗿', behavior: 'charger', bossSpecial: 'quake', ranged: false, hpMult: 22, dmgMult: 2.6, sizeMult: 2.2, dropTier: 4, collectible: 'colossus_core' }
};

// 收藏品（Boss 概率掉落，纯收藏，进图鉴）
var COLLECTIBLES = {
  pig_fang: { name: '铁皮獠牙', icon: '🦷', quality: 0 },       // 白
  butcher_hook: { name: '屠夫钩', icon: '🪝', quality: 1 },     // 蓝
  witch_hat: { name: '女巫帽', icon: '🎩', quality: 2 },        // 紫
  abyss_eye: { name: '深渊之眼', icon: '👁️', quality: 3 },      // 橙
  colossus_core: { name: '巨像核心', icon: '🔮', quality: 4 }   // 红（传说）
};

var SHOP = {
  cards: 4,
  rerollBase: 2,
  weaponWeight: 0.6,
  maxWeapons: 6,   // 固定 6 格武器槽
  maxItems: 8
};

module.exports = {
  RARITY: RARITY,
  TIER_ORDER: TIER_ORDER,
  TIER_MULT: TIER_MULT,
  REF_MIN: REF_MIN,
  PLAYER_SIZE: PLAYER_SIZE,
  JOYSTICK_RADIUS: JOYSTICK_RADIUS,
  JOYSTICK_DEADZONE: JOYSTICK_DEADZONE,
  ARMOR_K: ARMOR_K,
  PLAYER_BASE: PLAYER_BASE,
  CHARACTERS: CHARACTERS,
  WEAPON_DEFS: WEAPON_DEFS,
  STARTING_WEAPONS: STARTING_WEAPONS,
  WEAPON_TYPE_NAME: WEAPON_TYPE_NAME,
  TIER_ROMAN: TIER_ROMAN,
  ITEM_DEFS: ITEM_DEFS,
  SETS: SETS,
  ENEMY: ENEMY,
  WAVE: WAVE,
  DANGER_MAX: DANGER_MAX,
  dangerParams: dangerParams,
  EVENTS: EVENTS,
  EVENT_CHANCE: EVENT_CHANCE,
  OBSTACLE_COUNT: OBSTACLE_COUNT,
  OBSTACLE_R: OBSTACLE_R,
  DAILY_MODS: DAILY_MODS,
  META_UPGRADES: META_UPGRADES,
  metaCost: metaCost,
  KITS: KITS,
  REFRESH_COSTS: REFRESH_COSTS,
  SECURE_BOX_COSTS: SECURE_BOX_COSTS,
  MAPS: MAPS,
  DIFFICULTY: DIFFICULTY,
  GEAR_TIERS: GEAR_TIERS,
  ITEM_SIZES: ITEM_SIZES,
  VALUABLES: VALUABLES,
  MEDICALS: MEDICALS,
  KEY_TIERS: KEY_TIERS,
  BUFFS: BUFFS,
  BUFF_STATS: BUFF_STATS,
  BOSSES: BOSSES,
  COLLECTIBLES: COLLECTIBLES,
  SHOP: SHOP
};
