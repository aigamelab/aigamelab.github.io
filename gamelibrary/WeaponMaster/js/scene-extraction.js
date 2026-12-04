// scene-extraction.js — 搜打撤模式（普通场 MVP：大地图 + 相机 + 搜刮 + 撤离 + 危险度 + Boss）
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var Audio = require('./audio.js');
var CD = require('./config-data.js');
var U = require('./utils.js');
var playerMod = require('./entity-player.js');
var enemyMod = require('./entity-enemy.js');
var weaponMod = require('./weapon.js');
var Particles = require('./particles.js');

var E = null;

function randFar(plx, ply, w, h, minD) {
  var x, y, tries = 0;
  do {
    x = U.rand(60, w - 60);
    y = U.rand(60, h - 60);
    tries++;
  } while (tries < 50 && U.dist(x, y, plx, ply) < minD);
  return { x: x, y: y };
}

// 物品价值（保险箱/带出换钱）
function itemValue(it) {
  if (it.type === 'valuable') {
    for (var i = 0; i < CD.VALUABLES.length; i++) if (CD.VALUABLES[i].id === it.defId) return CD.VALUABLES[i].value;
    return 0;
  }
  if (it.type === 'medical') {
    for (var mi = 0; mi < CD.MEDICALS.length; mi++) if (CD.MEDICALS[mi].id === it.defId) return CD.MEDICALS[mi].value;
    return 0;
  }
  if (it.type === 'key') return CD.KEY_TIERS[it.keyTier].value;
  if (it.type === 'gear') return CD.GEAR_TIERS[Math.min(4, (it.tier || 1) - 1)].value;
  if (it.type === 'weapon') return CD.GEAR_TIERS[Math.min(4, (it.tier || 1) - 1)].value;
  if (it.type === 'buff') return CD.GEAR_TIERS[Math.min(4, (it.tier || 1) - 1)].value;
  return 0;
}

// hex 颜色转 rgba（品质色做半透明背景）
function hexToRgba(hex, a) {
  var h = (hex || '#888').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  var r = parseInt(h.substring(0, 2), 16);
  var g = parseInt(h.substring(2, 4), 16);
  var b = parseInt(h.substring(4, 6), 16);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}

// 物品统一信息（名字/价值/等级/品质色/图标），用于所有 UI 物品展示
function itemInfo(it) {
  var info = { name: '', value: 0, tier: 0, color: '#b0bec5', icon: '❓' };
  if (it.type === 'valuable') {
    var v = null;
    for (var i = 0; i < CD.VALUABLES.length; i++) if (CD.VALUABLES[i].id === it.defId) v = CD.VALUABLES[i];
    info.name = v ? v.name : '贵重品'; info.value = v ? v.value : 0; info.color = '#ffd54f'; info.icon = v ? v.icon : '💎';
  } else if (it.type === 'medical') {
    var m = null;
    for (var mi = 0; mi < CD.MEDICALS.length; mi++) if (CD.MEDICALS[mi].id === it.defId) m = CD.MEDICALS[mi];
    info.name = m ? m.name : '医疗品'; info.value = m ? m.value : 0; info.color = '#81c784'; info.icon = m ? m.icon : '💊';
  } else if (it.type === 'key') {
    var k = CD.KEY_TIERS[it.keyTier];
    info.name = k.name; info.value = k.value; info.color = k.color; info.icon = k.icon; info.tier = it.keyTier + 1;
  } else if (it.type === 'weapon') {
    var w = CD.WEAPON_DEFS[it.defId];
    info.name = w.name; info.value = core.tierValue(it.tier); info.color = CD.GEAR_TIERS[Math.min(4, it.tier - 1)].color; info.icon = w.icon; info.tier = it.tier;
  } else if (it.type === 'buff') {
    var b = CD.BUFFS[it.stat];
    info.name = b.name; info.value = core.tierValue(it.tier || 2); info.color = '#80d8ff'; info.icon = b.icon; info.tier = it.tier || 2;
  } else if (it.type === 'gear') {
    var g = CD.GEAR_TIERS[Math.min(4, (it.tier || 1) - 1)];
    info.name = (it.kind === 'armor' ? '护甲' : it.kind === 'backpack' ? '背包' : '弹挂'); info.value = g.value; info.color = g.color; info.icon = (it.kind === 'armor' ? '🛡️' : it.kind === 'backpack' ? '🎒' : '🦺'); info.tier = it.tier;
  }
  return info;
}

// 物品分类（背包弹窗归类）
function itemCategory(it) {
  if (it.type === 'weapon') return 'weapon';
  if (it.type === 'gear') return 'gear';
  if (it.type === 'medical') return 'medical';
  if (it.type === 'key') return 'key';
  return 'item'; // valuable/buff
}

// 背包分类标签
var BP_TABS = [
  { id: 'all', name: '全部' },
  { id: 'weapon', name: '武器' },
  { id: 'gear', name: '装备' },
  { id: 'medical', name: '药品' },
  { id: 'key', name: '钥匙' },
  { id: 'item', name: '道具' }
];

// 肉鸽增益池（击杀升级三选一）
var UPGRADES = [
  { id: 'damage', name: '伤害 +20%', icon: '⚔️', apply: function (p) { p.buffs.damage = (p.buffs.damage || 0) + 0.2; } },
  { id: 'atkSpeed', name: '攻速 +15%', icon: '⚡', apply: function (p) { p.buffs.atkSpeed = (p.buffs.atkSpeed || 0) + 0.15; } },
  { id: 'range', name: '射程 +15%', icon: '🎯', apply: function (p) { p.buffs.range = (p.buffs.range || 0) + 0.15; } },
  { id: 'move', name: '移速 +10%', icon: '💨', apply: function (p) { p.stats.speed = Math.round(p.stats.speed * 1.1); } },
  { id: 'maxHp', name: '生命 +20', icon: '❤️', apply: function (p) { p.maxHp += 20; p.hp = Math.min(p.maxHp, p.hp + 20); } },
  { id: 'pierce', name: '穿透 +1', icon: '🔱', apply: function (p) { p.buffs.pierce = (p.buffs.pierce || 0) + 1; } },
  { id: 'chain', name: '连锁 +1', icon: '🔗', apply: function (p) { p.buffs.chain = (p.buffs.chain || 0) + 1; } },
  { id: 'aoe', name: '范围 +20%', icon: '💥', apply: function (p) { p.buffs.aoe = (p.buffs.aoe || 0) + 0.2; } }
];

module.exports = {
  enter: function (data) {
    E = this;
    var plat = core.platform;
    var s = Input.getScale();
    this.mode = 'extract';
    // 装备套装
    this.kit = CD.KITS[0];
    if (data && data.kit) {
      for (var ki = 0; ki < CD.KITS.length; ki++) if (CD.KITS[ki].id === data.kit) this.kit = CD.KITS[ki];
    }
    // 地图（布局/Boss/主题）+ 难度（敌人强度/掉落/门票）
    this.mapDef = CD.MAPS[0];
    if (data && data.map) {
      for (var mi = 0; mi < CD.MAPS.length; mi++) if (CD.MAPS[mi].id === data.map) this.mapDef = CD.MAPS[mi];
    }
    this.difficulty = CD.DIFFICULTY[0];
    if (data && data.difficulty) {
      for (var di = 0; di < CD.DIFFICULTY.length; di++) if (CD.DIFFICULTY[di].id === data.difficulty) this.difficulty = CD.DIFFICULTY[di];
    }
    // 每日挑战（固定套装 + 固定 Boss + 今日收藏）
    this.daily = !!(data && data.daily);
    this.mapW = Math.round(plat.width * 3);
    this.mapH = Math.round(plat.height * 2.8);
    this.cam = { x: 0, y: 0 };
    this.elapsed = 0;
    this.danger = 0;
    this.lastDangerFloor = 0; // 已触发增援的危险度整数
    this.spawnTimer = 1.2;
    // 首次进入：新手引导（"再来一局"重开时跳过）
    this.tutorial = !core.state.extractTutorial && !(data && data.skipTutorial);
    this.phase = this.tutorial ? 'tutorial' : 'play';
    Input.setJoystickEnabled(true); // 双摇杆（左移动 + 右瞄准射击）
    this.gold = 0;
    this.keys = 0;
    this.inventory = [];  // 背包（搜到的装备/贵重品，容量受背包限制）
    this.groundLoot = []; // 地面掉落物（靠近自动拾取）
    // 带入的钥匙/医疗品（商城购买）
    if (data && data.keys) {
      for (var bk = 0; bk < data.keys.length; bk++) this.addToInventory({ type: 'key', keyTier: data.keys[bk], count: 1 });
    }
    if (data && data.meds) {
      for (var bm = 0; bm < data.meds.length; bm++) this.addToInventory({ type: 'medical', defId: data.meds[bm], count: 1 });
    }
    this.lootTarget = null;
    this.lootProgress = 0;
    this.extractProgress = 0;
    this.boss = null;
    this.bossDoorBlocked = false;  // Boss 房是否已封锁
    this.deathAnim = null;         // 死亡动画计时（重开必须清零，否则残留导致立即死亡）
    this.evacuateTimer = null;     // 高危撤离倒计时（重开清零）
    this.airdropDone = false;      // 物资空投事件（重开重置）
    this.run = { mode: 'extract', kit: this.kit.id, map: this.mapDef.id, kills: 0, goldEarned: 0, danger: 0, extracted: false, newlyUnlocked: [] };
    // 随机任务（完成额外奖励）
    var missionTypes = [
      { type: 'killBoss', text: '击杀 Boss', reward: 150 },
      { type: 'collect', text: '搜刮 3 个箱子', reward: 100 },
      { type: 'survive', text: '存活到危险度 4 后撤离', reward: 120 }
    ];
    this.mission = U.choice(missionTypes);
    this.mission.progress = 0;
    this.mission.done = false;
    this.containersOpened = 0;

    var self = this;

    this.player = playerMod.createPlayer(core.state.characterId);
    this.player.getWeaponSlots = function () { return 3; }; // 3 个生效武器栏位（同时自动开火）
    this.player.getReserveSlots = function () { return 1 + core.getReserveSlots(); }; // 备选栏位（局外升级 1~3）
    this.player.autoFire = true; // 自动开火（肉鸽爽感），保留走位操作
    this.player.buffs = { damage: 0, atkSpeed: 0, range: 0, pierce: 0, chain: 0, aoe: 0 }; // 局内增益
    this.player.x = plat.width * 0.5;
    this.player.y = this.mapH - plat.height * 0.5;

    this.world = {
      w: this.mapW, h: this.mapH,
      player: this.player,
      dangerBoost: 1,
      hurtFlash: 0,
      enemies: [], projectiles: [], turrets: [], obstacles: [], walls: [], pickups: [],
      diff: { enemyCount: 1, enemyStats: 1, gold: 1 },
      addProjectile: function (p) { if (this.projectiles.length < 160) this.projectiles.push(p); },
      addGold: function (x, y, amount) {
        self.gold += Math.round(amount);
        self.run.goldEarned += Math.round(amount);
        Particles.addText(x, y, '+' + Math.round(amount), '#ffd54f', 12);
      },
      burst: function (x, y, color, n, spd) { Particles.addBurst(x, y, color, n, spd); },
      addDot: function (x, y, color, life, size) { Particles.addDot(x, y, color, life, size); },
      addText: function (x, y, text, color, size) { Particles.addText(x, y, text, color, size); },
      addShake: function (m) { Particles.addShake(m); },
      addRing: function (x, y, color, maxR, life) { Particles.addRing(x, y, color, maxR, life); },
      addDebris: function (x, y, color, n) { Particles.addDebris(x, y, color, n); },
      addGhost: function (x, y, color, size, life) { Particles.addGhost(x, y, color, size, life); },
      vibrate: function () { if (core.platform.vibrate) core.platform.vibrate(30); },
      // 判断位置是否在已探索区域（敌人只在玩家探索过的区域 aggro，迷雾里不攻击）
      isAreaRevealed: function (x, y) {
        for (var ri = 0; ri < self.rooms.length; ri++) {
          var rm = self.rooms[ri];
          if (x >= rm.x && x <= rm.x + rm.w && y >= rm.y && y <= rm.y + rm.h) return rm.revealed;
        }
        return true; // 不在房间内（走廊/门洞）默认可见
      },
      spawnEnemy: function (tier, x, y) { this.enemies.push(enemyMod.createEnemy(tier, x, y, this.diff)); },
      addSlash: function (x, y, angle, range, arc) { Particles.addSlash(x, y, angle, arc, range, 'rgba(255,255,255,0.85)'); },
      onEnemyKilled: function (e) {
        self.run.kills++;
        // 击杀积累经验，满则触发三选一升级（Boss 不加经验）
        if (!e.boss) {
          self.xp++;
          if (self.xp >= self.xpToNext) {
            self.xp = 0;
            self.level++;
            self.xpToNext = Math.round(self.xpToNext * 1.3);
            self.rollLevelUp();
          }
        }
        if (e.boss) {
          core.addHitStop(120);
          self.world.addShake(10);
          self.world.addRing(e.x, e.y, '#ff5722', 90, 0.5);
          var bdef = e.bossDef || { dropTier: 3 };
          var defId = U.choice(Object.keys(CD.WEAPON_DEFS));
          self.player.addWeapon(defId, bdef.dropTier || 3);
          Particles.addText(e.x, e.y, 'BOSS 掉落：' + CD.WEAPON_DEFS[defId].name, '#ff9800', 16);
          // 高品装备进背包
          self.lootGear(e.x, e.y - 20, self.difficulty.dropBonus + 1);
          self.gold += 100;
          self.run.goldEarned += 100;
          core.recordCodex('bosses', e.name || 'Boss', 1);
          // 收藏品掉落（按品质定爆率：白70% → 红22%）
          if (e.collectibleId) {
            var cl = CD.COLLECTIBLES[e.collectibleId];
            var clRate = 0.7 - (cl.quality || 0) * 0.12;
            if (Math.random() < clRate) {
              core.recordCodex('collectibles', e.collectibleId, 1);
              if (cl.quality >= 3) {
                // 橙/红品质：检视动画（品质光晕 + 名字展示）
                self.triggerInspect(cl.icon, cl.name, CD.GEAR_TIERS[cl.quality].color);
              } else {
                Particles.addText(e.x, e.y - 30, '收藏品 +' + cl.name, '#ff80ab', 15);
              }
            }
          }
          // 高品钥匙掉落（稀有~传说）
          self.lootKey(e.x, e.y - 50, 2 + Math.floor(Math.random() * 3));
          self.boss = null;
          if (self.mission && self.mission.type === 'killBoss') self.mission.done = true;
        }
        var wtype = e.lastWtype || 'shot';
        if (wtype === 'melee') Audio.sfx.killMelee(1);
        else if (wtype === 'boom') Audio.sfx.killBoom(1);
        else Audio.sfx.killShot(1);
      },
      onStatus: function () {}
    };
    this.player._world = this.world;
    this.player.onMerge = function (defId, newTier) {
      Audio.sfx.merge();
      core.addHitStop(50);
      self.world.burst(self.player.x, self.player.y, CD.RARITY[CD.TIER_ORDER[newTier - 1]].color, 24, 240);
      self.world.addShake(4);
    };

    // 冲刺按钮（触屏）
    this.dashBtn = { x: plat.width - 180 * s, y: plat.height - 128 * s, w: 150 * s, h: 56 * s };
    this.tutorialBtn = { x: plat.width / 2 - 110 * s, y: plat.height * 0.78, w: 220 * s, h: 52 * s };
    this.pauseBtn = { x: plat.width - 50 * s, y: 16 * s, w: 38 * s, h: 38 * s };
    this.paused = false;
    this.pauseResumeBtn = { x: plat.width / 2 - 110 * s, y: plat.height * 0.40, w: 220 * s, h: 50 * s };
    this.pauseRestartBtn = { x: plat.width / 2 - 110 * s, y: plat.height * 0.50, w: 220 * s, h: 50 * s };
    this.pauseQuitBtn = { x: plat.width / 2 - 110 * s, y: plat.height * 0.60, w: 220 * s, h: 50 * s };
    // 换装弹窗（点击装备槽 → 下拉候选列表）
    this.gearSwapOpen = false;
    this.gearSwapKind = null;
    // 武器栏位满 → 丢弃选择
    this.discardOpen = false;
    this.pendingWeapon = null;
    // 稀有 loot 检视动画
    this.inspect = null;
    // 肉鸽升级（击杀积累经验 → 三选一增益）
    this.level = 1;
    this.xp = 0;
    this.xpToNext = 4;
    this.levelUpPending = false;
    this.levelUpChoices = [];

    // 开局固定武器（手枪 + 小刀，吃武器精通加成；不带入、不选武器）
    var i;
    var startWeapons = ['pistol', 'knife'];
    for (i = 0; i < startWeapons.length; i++) {
      var wl = core.getWeaponLevel(startWeapons[i]);
      this.player.addWeapon(startWeapons[i], 1 + wl);
    }
    // 局外养成：背包容量（背包等级）
    this.backpackCapacity = 6 + core.getBackpackLevel();
    this.backpackTier = 1;
    this.armorTier = 1;
    this.player.gearReduction = 0; // 无护甲入场（捡到护甲装备后生效）
    this.rigTier = 1;
    this.maxBuffs = 0;

    // 房间式地图生成（房间 + 墙壁 + 门洞 + 守卫敌人 + 容器，敌人一次性刷完）
    this.generateMap();
    this.spawnBoss();
  },

  exit: function () { E = null; },

  // 房间式地图：非均匀网格（房间大小不一）+ 墙壁 + 门洞 + 掩体
  generateMap: function () {
    var cols = this.mapDef.cols, rows = this.mapDef.rows;
    var margin = 36, wallT = 32; // margin=边界墙厚，房间紧贴外墙，整圈墙连续无缝
    var cellW = (this.mapW - margin * 2 - wallT * (cols - 1)) / cols;
    var cellH = (this.mapH - margin * 2 - wallT * (rows - 1)) / rows;
    this.rooms = [];
    this.world.walls = [];
    this.world.obstacles = [];
    this.containers = [];
    this.keyRooms = [];
    // 非均匀网格：中间分割点随机扰动，房间大小不一（避免横平竖直）
    var xs = [margin];
    for (var c = 1; c < cols; c++) xs.push(margin + c * (cellW + wallT) + U.rand(-cellW * 0.16, cellW * 0.16));
    xs.push(this.mapW - margin);
    var ys = [margin];
    for (var r = 1; r < rows; r++) ys.push(margin + r * (cellH + wallT) + U.rand(-cellH * 0.16, cellH * 0.16));
    ys.push(this.mapH - margin);
    // 房间（doors 记录该房间的所有门洞，用于 Boss 房封锁；revealed 迷雾探索）
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        this.rooms.push({ x: xs[c], y: ys[r], w: xs[c + 1] - xs[c] - wallT, h: ys[r + 1] - ys[r] - wallT, c: c, r: r, type: 'loot', doors: [], revealed: false });
      }
    }
    // 墙壁（房间之间，留门洞；竖墙/横墙延长补满十字交叉与边界衔接，无缺口）+ 门洞记录
    var bw2 = 36;
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        var room = this.rooms[r * cols + c];
        if (c < cols - 1) { // 右墙（竖）：上下延长覆盖与横墙带的交叉方块
          var dy = room.y + U.rand(room.h * 0.25, room.h * 0.75), dh = 64;
          var topY = Math.max(bw2, room.y - wallT);
          var topH = dy - topY;
          var botEnd = room.y + room.h + wallT;
          var botH = botEnd - (dy + dh);
          if (topH > 4) this.world.walls.push({ x: room.x + room.w, y: topY, w: wallT, h: topH });
          if (botH > 4) this.world.walls.push({ x: room.x + room.w, y: dy + dh, w: wallT, h: botH });
          var doorR = { x: room.x + room.w, y: dy, w: wallT, h: dh };
          room.doors.push(doorR);
          this.rooms[r * cols + c + 1].doors.push(doorR);
        }
        if (r < rows - 1) { // 下墙（横）：左右延长覆盖与竖墙带的交叉方块、贴边界墙
          var dx = room.x + U.rand(room.w * 0.25, room.w * 0.75), dw = 64;
          var leftX = Math.max(bw2, room.x - wallT);
          var leftW = dx - leftX;
          var rightEnd = room.x + room.w + wallT;
          var rightW = rightEnd - (dx + dw);
          if (leftW > 4) this.world.walls.push({ x: leftX, y: room.y + room.h, w: leftW, h: wallT });
          if (rightW > 4) this.world.walls.push({ x: dx + dw, y: room.y + room.h, w: rightW, h: wallT });
          var doorD = { x: dx, y: room.y + room.h, w: dw, h: wallT };
          room.doors.push(doorD);
          this.rooms[(r + 1) * cols + c].doors.push(doorD);
        }
        // 掩体（砖墙样式，尺寸与墙同阶：中央大掩体 + 两段沿墙掩体）
        // 出生房（左下）与 Boss 房（中心）不放掩体，避免玩家/Boss 出生卡掩体
        var isSpawnRoom = (r === rows - 1 && c === 0);
        var isBossRoom = (r === Math.floor(rows / 2) && c === Math.floor(cols / 2));
        if (!isSpawnRoom && !isBossRoom) {
          var rmx = room.x + room.w / 2, rmy = room.y + room.h / 2;
          var bigW = Math.min(150, room.w * 0.35), bigH = Math.min(70, room.h * 0.32);
          var newObs = [
            { x: rmx - bigW / 2, y: rmy - bigH / 2, w: bigW, h: bigH, cluster: 'block' },
            { x: room.x + 6, y: room.y + room.h * 0.22, w: Math.min(110, room.w * 0.3), h: 32, cluster: 'block' },
            { x: room.x + room.w - Math.min(110, room.w * 0.3) - 6, y: room.y + room.h * 0.68, w: Math.min(110, room.w * 0.3), h: 32, cluster: 'block' }
          ];
          // 掩体避开门洞（门口留 30px 缓冲，不堵门；实在避不开则放弃该掩体）
          for (var oi = 0; oi < newObs.length; oi++) {
            var o = newObs[oi];
            var ok = false;
            for (var tr = 0; tr < 10; tr++) {
              var hit = false;
              for (var di2 = 0; di2 < room.doors.length; di2++) {
                var dd2 = room.doors[di2];
                if (o.x < dd2.x + dd2.w + 30 && o.x + o.w > dd2.x - 30 && o.y < dd2.y + dd2.h + 30 && o.y + o.h > dd2.y - 30) { hit = true; break; }
              }
              if (!hit) { ok = true; break; }
              o.y = U.clamp(room.y + U.rand(room.h * 0.08, room.h * 0.92) - o.h / 2, room.y + 4, room.y + room.h - o.h - 4);
            }
            if (ok) this.world.obstacles.push(o);
          }
        }
      }
    }
    // 外围边界围墙（最外圈完整实心墙，连续无缺口）
    var bw = 36;
    this.world.walls.push({ x: 0, y: 0, w: this.mapW, h: bw });
    this.world.walls.push({ x: 0, y: this.mapH - bw, w: this.mapW, h: bw });
    this.world.walls.push({ x: 0, y: 0, w: bw, h: this.mapH });
    this.world.walls.push({ x: this.mapW - bw, y: 0, w: bw, h: this.mapH });
    // 合并所有阻挡物（视线检测 + 碰撞用）
    this.world.blockers = this.world.walls.concat(this.world.obstacles);
    // 房间类型分配
    var spawnRoom = this.rooms[(rows - 1) * cols + 0]; // 左下出生
    var bossRoom = this.rooms[Math.floor(rows / 2) * cols + Math.floor(cols / 2)]; // 中心 Boss
    spawnRoom.type = 'spawn';
    bossRoom.type = 'boss';
    // 钥匙房：远离出生，分品质（越靠近 Boss 房品质越高）
    var keyCount = this.mapDef.keyRooms;
    var candidates = this.rooms.filter(function (rm) { return rm.type === 'loot' && U.dist(rm.x, rm.y, spawnRoom.x, spawnRoom.y) > this.mapW * 0.3; }.bind(this));
    for (var kc = 0; kc < keyCount && candidates.length; kc++) {
      var kr = candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
      kr.type = 'key';
      var kdist = U.dist(kr.x + kr.w / 2, kr.y + kr.h / 2, bossRoom.x + bossRoom.w / 2, bossRoom.y + bossRoom.h / 2);
      kr.keyTier = kdist < this.mapW * 0.18 ? 4 : kdist < this.mapW * 0.32 ? 3 : kdist < this.mapW * 0.46 ? 2 : kdist < this.mapW * 0.6 ? 1 : 0;
    }
    // 特殊房间类型（武器房/医疗房/精英房/隐藏房），增加探索差异
    var specialPool = this.rooms.filter(function (rm) { return rm.type === 'loot' && rm !== spawnRoom && rm !== bossRoom; });
    var specialTypes = ['weapon', 'weapon', 'medical', 'medical', 'elite', 'elite', 'hidden'];
    for (var si = 0; si < specialTypes.length && specialPool.length; si++) {
      var sr = specialPool.splice(Math.floor(Math.random() * specialPool.length), 1)[0];
      sr.type = specialTypes[si];
    }
    // 出生点 / 撤离点（2 个：近处出生房 + 远处房间）/ Boss / 物资 / 钥匙房
    this.player.x = spawnRoom.x + spawnRoom.w / 2;
    this.player.y = spawnRoom.y + spawnRoom.h / 2;
    spawnRoom.revealed = true; // 出生房初始可见
    var farRoom = null, farDist = 0;
    for (var fi = 0; fi < this.rooms.length; fi++) {
      var fr = this.rooms[fi];
      if (fr.type !== 'loot') continue;
      var fd = U.dist(fr.x + fr.w / 2, fr.y + fr.h / 2, spawnRoom.x + spawnRoom.w / 2, spawnRoom.y + spawnRoom.h / 2);
      if (fd > farDist) { farDist = fd; farRoom = fr; }
    }
    this.extractPoints = [
      { x: spawnRoom.x + spawnRoom.w * 0.8, y: spawnRoom.y + spawnRoom.h * 0.8, r: 60 * Input.getScale(), label: '撤离点A' },
      { x: farRoom ? farRoom.x + farRoom.w / 2 : this.mapW - 100, y: farRoom ? farRoom.y + farRoom.h / 2 : this.mapH - 100, r: 60 * Input.getScale(), label: '撤离点B' }
    ];
    this.bossRoom = bossRoom;
    var self = this;
    var bCx = bossRoom.x + bossRoom.w / 2, bCy = bossRoom.y + bossRoom.h / 2;
    // 容器品质按全局配额分配（红6%/橙12%/紫24%/蓝30%/白28%），越靠近 Boss 房品质越高
    var lootRooms = this.rooms.filter(function (rm) { return rm.type === 'loot'; });
    lootRooms.sort(function (a, b) {
      var da = U.dist(a.x + a.w / 2, a.y + a.h / 2, bCx, bCy);
      var db = U.dist(b.x + b.w / 2, b.y + b.h / 2, bCx, bCy);
      return da - db;
    });
    var n = lootRooms.length;
    var qQuota = [0, 0, 0, 0, 0];
    qQuota[4] = Math.max(1, Math.ceil(n * 0.06)); // 红 6%
    qQuota[3] = Math.ceil(n * 0.12);              // 橙 12%
    qQuota[2] = Math.ceil(n * 0.24);              // 紫 24%
    qQuota[1] = Math.ceil(n * 0.30);              // 蓝 30%
    var ai = 0;
    for (var qq = 4; qq >= 0; qq--) {
      for (var qc = 0; qc < qQuota[qq] && ai < n; qc++) { lootRooms[ai].quality = qq; ai++; }
    }
    for (; ai < n; ai++) lootRooms[ai].quality = 0; // 剩余白

    this.rooms.forEach(function (rm) {
      var cx = rm.x + rm.w / 2, cy = rm.y + rm.h / 2;
      var isSpecial = rm.type === 'weapon' || rm.type === 'medical' || rm.type === 'elite' || rm.type === 'hidden';
      if (rm.type === 'loot' || isSpecial) {
        var q = rm.quality || 0;
        if (rm.type === 'hidden') q = 4;              // 隐藏房最高品
        else if (rm.type === 'elite') q = Math.max(q, 3); // 精英房高品
        for (var ci = 0; ci < 2; ci++) {
          self.containers.push({ x: cx + U.rand(-rm.w * 0.3, rm.w * 0.3), y: cy + U.rand(-rm.h * 0.3, rm.h * 0.3), r: 26, opened: false, progress: 0, room: rm, quality: q, roomType: rm.type });
        }
        // 房间守卫：tier 只跟难度绑定；精英房守卫全是精英，隐藏房无守卫
        var nGuard = 2 + (self.difficulty.enemyStats >= 1.5 ? 1 : 0);
        var guardTier = Math.min(6, 1 + Math.floor(self.difficulty.enemyStats));
        if (rm.type === 'elite') { nGuard = 2; guardTier = Math.min(6, guardTier + 1); }
        if (rm.type === 'hidden') nGuard = 0;
        for (var gi = 0; gi < nGuard; gi++) {
          var gp = self.roomFreePos(rm);
          var ge = enemyMod.createEnemy(guardTier, gp.x, gp.y, { enemyStats: self.difficulty.enemyStats });
          if (rm.type === 'elite') self.applyElite(ge);
          else if (q >= 3 && Math.random() < 0.4) self.applyElite(ge); // 高级物资点有精英守卫
          self.world.enemies.push(ge);
        }
      } else if (rm.type === 'key') {
        self.keyRooms.push({ x: cx, y: cy, r: 34, opened: false, progress: 0, room: rm, keyTier: rm.keyTier || 0 });
        // 钥匙房：2 个精英守卫
        for (var ki = 0; ki < 2; ki++) {
          var kp = self.roomFreePos(rm);
          var ke = enemyMod.createEnemy(4, kp.x, kp.y, { enemyStats: self.difficulty.enemyStats });
          self.applyElite(ke);
          self.world.enemies.push(ke);
        }
      }
    });
  },

  // 是否有对应品质（或更高）的钥匙
  hasKey: function (keyTier) {
    for (var i = 0; i < this.inventory.length; i++) {
      var it = this.inventory[i];
      if (it.type === 'key' && it.keyTier >= keyTier) return true;
    }
    return false;
  },

  // 消耗一把对应品质钥匙
  consumeKey: function (keyTier) {
    for (var i = 0; i < this.inventory.length; i++) {
      var it = this.inventory[i];
      if (it.type === 'key' && it.keyTier >= keyTier) {
        it.count = (it.count || 1) - 1;
        if (it.count <= 0) this.inventory.splice(i, 1);
        return true;
      }
    }
    return false;
  },

  openKeyRoom: function (r) {
    r.opened = true;
    this.consumeKey(r.keyTier || 0);
    var defId = U.choice(Object.keys(CD.WEAPON_DEFS));
    var tier = Math.min(5, 3 + (this.difficulty.dropBonus || 0) + (r.keyTier || 0));
    this.player.addWeapon(defId, tier);
    Particles.addText(r.x, r.y, '钥匙房：' + CD.WEAPON_DEFS[defId].name + ' ' + CD.TIER_ROMAN[tier - 1], '#ff9800', 16);
    this.lootGear(r.x, r.y - 22, this.difficulty.dropBonus + 1 + (r.keyTier || 0));
    this.lootBuff(r.x, r.y - 40);
    this.gold += 50 + (r.keyTier || 0) * 30; this.run.goldEarned += 50 + (r.keyTier || 0) * 30;
    Particles.addBurst(r.x, r.y, '#ff9800', 20, 220);
    Particles.addRing(r.x, r.y, '#ff9800', 60, 0.4);
    Audio.sfx.pickup();
  },

  spawnBoss: function () {
    var br = this.bossRoom;
    var cx = br.x + br.w / 2, cy = br.y + br.h / 2;
    var bossId = this.daily ? core.getDailyBoss() : U.choice(this.mapDef.bossPool);
    var bdef = CD.BOSSES[bossId];
    var boss = enemyMod.createEnemy(4, cx, cy, { enemyStats: this.difficulty.enemyStats });
    boss.maxHp = Math.round(boss.maxHp * bdef.hpMult);
    boss.hp = boss.maxHp;
    boss.dmg = Math.round(boss.dmg * bdef.dmgMult);
    boss.size *= bdef.sizeMult;
    boss.boss = true;
    boss.behavior = bdef.behavior;
    boss.ranged = bdef.ranged;
    boss.gold = boss.gold * 6;
    boss.name = bdef.name;
    boss.bossIcon = bdef.icon;
    boss.bossDef = bdef;
    boss.bossSpecial = bdef.bossSpecial || null;
    boss.collectibleId = bdef.collectible;
    this.world.enemies.push(boss);
    this.boss = boss;
    // Boss 精英小弟（生成时一次性刷够，不再局内召唤）
    var minionCount = 3 + (this.difficulty.enemyStats > 1.5 ? 1 : 0);
    for (var m = 0; m < minionCount; m++) {
      var min = enemyMod.createEnemy(4, cx + U.rand(-160, 160), cy + U.rand(-160, 160), { enemyStats: this.difficulty.enemyStats });
      this.applyElite(min);
      this.world.enemies.push(min);
    }
  },

  // 精英词缀（疾速/重甲/再生/巨型）
  applyElite: function (e) {
    e.elite = true;
    var mod = U.choice(['fast', 'tank', 'regen', 'big']);
    e.mod = mod;
    if (mod === 'fast') { e.speed *= 1.4; e.size *= 0.85; }
    else if (mod === 'tank') { e.maxHp = Math.round(e.maxHp * 1.8); e.hp = e.maxHp; e.size *= 1.2; }
    else if (mod === 'regen') { e.regen = Math.max(1, Math.round(e.maxHp * 0.02)); }
    else if (mod === 'big') { e.size *= 1.5; e.maxHp = Math.round(e.maxHp * 1.3); e.hp = e.maxHp; e.dmg = Math.round(e.dmg * 1.3); }
    return e;
  },

  spawnEnemyFar: function () {
    var p = randFar(this.player.x, this.player.y, this.mapW, this.mapH, 420);
    var tier = Math.min(6, 1 + Math.floor(this.danger));
    var e = enemyMod.createEnemy(tier, p.x, p.y, { enemyStats: this.difficulty.enemyStats + this.danger * 0.08 });
    // 精英概率随危险度上升（怪物多样）
    if (Math.random() < 0.08 + this.danger * 0.02) this.applyElite(e);
    this.world.enemies.push(e);
  },

  gearName: function (kind, tier) {
    var names = { armor: '护甲', backpack: '背包', rig: '弹挂' };
    return (names[kind] || kind) + ' ' + CD.TIER_ROMAN[Math.min(4, (tier || 1) - 1)];
  },

  // 物品占容量（不同物品不同格数）
  itemSize: function (item) {
    if (item.type === 'gear') return CD.ITEM_SIZES[item.kind] || 3;
    return CD.ITEM_SIZES[item.type] || 1;
  },

  usedCapacity: function () {
    var n = 0;
    for (var i = 0; i < this.inventory.length; i++) n += this.itemSize(this.inventory[i]);
    return n;
  },

  activeBuffCount: function () {
    var n = 0;
    for (var k in this.player.buffs) if (this.player.buffs[k] > 0) n++;
    return n;
  },

  addToInventory: function (item) {
    // 同类堆叠（医疗品/贵重品/钥匙自动合并）
    if (item.type === 'medical' || item.type === 'valuable' || item.type === 'key') {
      for (var i = 0; i < this.inventory.length; i++) {
        var it = this.inventory[i];
        if (it.type === item.type && it.defId === item.defId && it.keyTier === item.keyTier) {
          it.count = (it.count || 1) + 1;
          return true;
        }
      }
    }
    if (this.usedCapacity() + this.itemSize(item) > this.backpackCapacity) {
      Particles.addText(this.player.x, this.player.y - 30, '背包已满', '#ff5252', 13);
      return false;
    }
    item.count = 1;
    this.inventory.push(item);
    return true;
  },

  // 使用医疗品回血（消耗 1 个）
  useMedical: function (idx) {
    var it = this.inventory[idx];
    var m = this.findMedical(it.defId);
    if (this.player.hp >= this.player.maxHp) {
      Particles.addText(this.player.x, this.player.y - 30, '血量已满', '#8b949e', 13);
      return;
    }
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + m.heal);
    if (this.player.displayHp != null) this.player.displayHp = this.player.hp;
    it.count = (it.count || 1) - 1;
    if (it.count <= 0) this.inventory.splice(idx, 1);
    Particles.addText(this.player.x, this.player.y - 30, '+' + m.heal + ' HP', '#81c784', 16);
    Audio.sfx.buy();
  },

  lootWeapon: function (x, y, bonus, defId, tier) {
    defId = defId || U.choice(Object.keys(CD.WEAPON_DEFS));
    tier = tier || Math.min(5, 1 + Math.floor(this.danger) + (bonus || 0));
    var wname = CD.WEAPON_DEFS[defId].name + ' ' + CD.TIER_ROMAN[tier - 1];
    var res = this.player.addWeapon(defId, tier);
    if (res === 'merge') {
      Particles.addText(x, y, '合成升级！' + wname + ' → ' + CD.TIER_ROMAN[tier], '#4fc3f7', 15);
    } else if (res === 'equip') {
      Particles.addText(x, y, '装备：' + wname, '#4fc3f7', 15);
    } else if (res === 'reserve') {
      Particles.addText(x, y, '备选：' + wname, '#80d8ff', 14);
    } else {
      // 生效+备选栏位都满 → 弹丢弃选择（玩家决定丢哪把）
      this.pendingWeapon = { defId: defId, tier: tier };
      this.discardOpen = true;
    }
  },

  lootBuff: function (x, y, bkey) {
    bkey = bkey || U.choice(CD.BUFF_STATS);
    var b = CD.BUFFS[bkey];
    var p = this.player;
    // 弹挂限制：新增益类型需空槽，已有类型可叠加；满则进背包带出换钱
    var active = 0;
    for (var k in p.buffs) if (p.buffs[k] > 0) active++;
    if (p.buffs[bkey] <= 0 && active >= this.maxBuffs) {
      if (this.addToInventory({ type: 'buff', stat: bkey, tier: 2 })) {
        Particles.addText(x, y, '增益：' + b.name + '（入背包）', '#80d8ff', 14);
      } else {
        Particles.addText(x, y, '背包已满', '#ff5252', 13);
      }
      return;
    }
    p.buffs[bkey] = Math.min(b.value * 5, p.buffs[bkey] + b.value); // 同类型最多叠 5 层
    Particles.addText(x, y, '增益：' + b.name, '#80d8ff', 14);
  },

  // 槽位空 → 装备；已有且更高品质 → 换装；否则入背包
  equipGear: function (kind, tier) {
    var curTier = kind === 'armor' ? this.armorTier : kind === 'backpack' ? this.backpackTier : this.rigTier;
    if (tier <= curTier) return false;
    if (kind === 'armor') { this.armorTier = tier; this.player.gearReduction = CD.GEAR_TIERS[tier - 1].armorReduction; }
    else if (kind === 'backpack') { this.backpackTier = tier; this.backpackCapacity = CD.GEAR_TIERS[tier - 1].backpackCapacity; }
    else if (kind === 'rig') { this.rigTier = tier; this.maxBuffs = CD.GEAR_TIERS[tier - 1].rigSlots; }
    return true;
  },

  // 点击背包装备 → 换上（旧装备回背包）；点击背包武器 → 直接装备/切换（槽未满加入，槽满替换当前生效武器）
  equipInventoryItem: function (idx) {
    var it = this.inventory[idx];
    if (!it) return;
    if (it.type !== 'gear') return;
    var kind = it.kind, tier = it.tier;
    var oldTier = kind === 'armor' ? this.armorTier : kind === 'backpack' ? this.backpackTier : this.rigTier;
    // 装备新装备
    if (kind === 'armor') { this.armorTier = tier; this.player.gearReduction = CD.GEAR_TIERS[tier - 1].armorReduction; }
    else if (kind === 'backpack') { this.backpackTier = tier; this.backpackCapacity = CD.GEAR_TIERS[tier - 1].backpackCapacity; }
    else if (kind === 'rig') { this.rigTier = tier; this.maxBuffs = CD.GEAR_TIERS[tier - 1].rigSlots; }
    // 旧装备回背包原位置
    this.inventory[idx] = { type: 'gear', kind: kind, tier: oldTier };
    Audio.sfx.buy();
  },

  // 背包弹窗操作（药品使用 / 武器装备换装 / 装备换上 / 其他丢弃）
  bpOperate: function (idx) {
    var item = this.inventory[idx];
    if (!item) return;
    if (item.type === 'medical') this.useMedical(idx);
    else if (item.type === 'weapon' || item.type === 'gear') this.equipInventoryItem(idx);
    else { this.inventory.splice(idx, 1); Audio.sfx.hit(); }
  },

  // 换装：把背包里 itemIdx 的同类型装备换上（旧装备回背包该位置）
  swapGear: function (kind, itemIdx) {
    var it = this.inventory[itemIdx];
    if (!it || it.type !== 'gear' || it.kind !== kind) return;
    var curTier = kind === 'armor' ? this.armorTier : kind === 'backpack' ? this.backpackTier : this.rigTier;
    var tier = it.tier;
    if (kind === 'armor') { this.armorTier = tier; this.player.gearReduction = CD.GEAR_TIERS[tier - 1].armorReduction; }
    else if (kind === 'backpack') { this.backpackTier = tier; this.backpackCapacity = CD.GEAR_TIERS[tier - 1].backpackCapacity; }
    else if (kind === 'rig') { this.rigTier = tier; this.maxBuffs = CD.GEAR_TIERS[tier - 1].rigSlots; }
    // 旧装备回背包原位置（1换1）
    this.inventory[itemIdx] = { type: 'gear', kind: kind, tier: curTier };
    this.gearSwapOpen = false;
    Audio.sfx.buy();
  },

  // 栏位满丢弃选择：丢弃 idx 对应武器，新武器补进该栏位（idx 指向新武器则放弃拾取）
  discardChoice: function (idx) {
    var nw = this.pendingWeapon;
    if (!nw) { this.discardOpen = false; return; }
    var list = this.player.weapons.concat(this.player.reserve);
    if (idx < this.player.weapons.length) {
      this.player.weapons[idx] = weaponMod.makeWeapon(nw.defId, nw.tier);
    } else if (idx < list.length) {
      var ri = idx - this.player.weapons.length;
      this.player.reserve[ri] = weaponMod.makeWeapon(nw.defId, nw.tier);
    }
    // idx >= list.length → 丢弃新武器（不捡）
    this.discardOpen = false;
    this.pendingWeapon = null;
    Audio.sfx.hit();
  },

  lootGear: function (x, y, bonus, kind, tier) {
    kind = kind || U.choice(['armor', 'backpack', 'rig']);
    tier = tier || Math.min(5, 1 + Math.floor(this.danger) + (bonus || 0));
    if (this.equipGear(kind, tier)) {
      Particles.addText(x, y, '装备：' + this.gearName(kind, tier) + '（已装备）', '#ba68c8', 14);
    } else if (this.addToInventory({ type: 'gear', kind: kind, tier: tier })) {
      Particles.addText(x, y, '装备：' + this.gearName(kind, tier) + ' 值' + core.tierValue(tier), '#ba68c8', 14);
    }
  },

  lootValuable: function (x, y, defId) {
    var v = defId ? this.findValuable(defId) : U.choice(CD.VALUABLES);
    if (this.addToInventory({ type: 'valuable', defId: v.id })) {
      Particles.addText(x, y, '贵重品：' + v.name + ' 值' + v.value, '#ffd54f', 14);
    }
  },

  // 掉落到地面（开箱/击杀生成实体，靠近自动拾取）
  // 掉落位置避开墙体/掩体（掉落物不骑在障碍上）
  dropPos: function (x, y) {
    var dx = x + U.rand(-24, 24), dy = y + U.rand(-24, 24);
    var bl = this.world.blockers;
    if (bl) {
      for (var n = 0; n < 4; n++) {
        var hit = false;
        for (var bi = 0; bi < bl.length; bi++) {
          var b = bl[bi];
          if (dx >= b.x && dx <= b.x + b.w && dy >= b.y && dy <= b.y + b.h) { hit = true; break; }
        }
        if (!hit) break;
        dx = x + U.rand(-44, 44); dy = y + U.rand(-44, 44);
      }
    }
    return { x: dx, y: dy };
  },

  dropLoot: function (x, y) {
    var bonus = this.difficulty.dropBonus;
    var roll = Math.random();
    var pos = this.dropPos(x, y);
    var dx = pos.x, dy = pos.y;
    var rare = false;
    if (roll < 0.25) {
      var wtier = Math.min(5, 1 + Math.floor(this.danger) + bonus);
      this.groundLoot.push({ x: dx, y: dy, kind: 'weapon', defId: U.choice(Object.keys(CD.WEAPON_DEFS)), tier: wtier, t: 0 });
      rare = wtier >= 4;
    } else if (roll < 0.4) {
      this.groundLoot.push({ x: dx, y: dy, kind: 'buff', bkey: U.choice(CD.BUFF_STATS), t: 0 });
    } else if (roll < 0.55) {
      var gtier = Math.min(5, 1 + Math.floor(this.danger) + bonus);
      this.groundLoot.push({ x: dx, y: dy, kind: 'gear', gearKind: U.choice(['armor', 'backpack', 'rig']), tier: gtier, t: 0 });
      rare = gtier >= 4;
    } else if (roll < 0.7) {
      this.groundLoot.push({ x: dx, y: dy, kind: 'medical', defId: U.choice(CD.MEDICALS).id, t: 0 });
    } else if (roll < 0.8) {
      var kt = this.rollKeyTier(bonus);
      this.groundLoot.push({ x: dx, y: dy, kind: 'key', keyTier: kt, t: 0 });
      rare = kt >= 3;
    } else {
      var v = U.choice(CD.VALUABLES);
      this.groundLoot.push({ x: dx, y: dy, kind: 'valuable', defId: v.id, t: 0 });
      rare = v.value >= 100;
    }
    // 稀有掉落演出：金色光柱 + 慢动作 + 音效
    if (rare) {
      Particles.addBeam(dx, dy, '#ffd54f', 130);
      core.addHitStop(60);
      this.world.addShake(3);
      Audio.sfx.buy();
    }
  },

  // 指定类型掉落（特殊房间：武器房/医疗房/隐藏房）
  dropSpecific: function (x, y, kind) {
    var bonus = this.difficulty.dropBonus;
    var pos = this.dropPos(x, y);
    var dx = pos.x, dy = pos.y;
    var rare = false;
    if (kind === 'weapon') {
      var t = Math.min(5, 2 + Math.floor(this.danger) + bonus);
      this.groundLoot.push({ x: dx, y: dy, kind: 'weapon', defId: U.choice(Object.keys(CD.WEAPON_DEFS)), tier: t, t: 0 });
      rare = t >= 4;
    } else if (kind === 'medical') {
      this.groundLoot.push({ x: dx, y: dy, kind: 'medical', defId: U.choice(CD.MEDICALS).id, t: 0 });
    } else if (kind === 'key') {
      var kt = this.rollKeyTier(bonus + 1);
      this.groundLoot.push({ x: dx, y: dy, kind: 'key', keyTier: kt, t: 0 });
      rare = kt >= 3;
    } else if (kind === 'valuable') {
      var v = U.choice(CD.VALUABLES);
      this.groundLoot.push({ x: dx, y: dy, kind: 'valuable', defId: v.id, t: 0 });
      rare = v.value >= 100;
    }
    if (rare) {
      Particles.addBeam(dx, dy, '#ffd54f', 130);
      core.addHitStop(60);
      this.world.addShake(3);
      Audio.sfx.buy();
    }
  },

  // 钥匙品质加权（低品概率高，高场加成）
  rollKeyTier: function (bonus) {
    var r = Math.random();
    var idx = r < 0.5 ? 0 : r < 0.75 ? 1 : r < 0.9 ? 2 : r < 0.97 ? 3 : 4;
    return Math.min(4, idx + Math.floor((bonus || 0) / 2));
  },

  // 靠近自动拾取地面掉落物
  updateGroundLoot: function (dt) {
    for (var i = this.groundLoot.length - 1; i >= 0; i--) {
      var g = this.groundLoot[i];
      g.t += dt;
      if (U.dist(g.x, g.y, this.player.x, this.player.y) < 42 * Input.getScale()) {
        this.pickupGround(g);
        this.groundLoot.splice(i, 1);
      }
    }
  },

  pickupGround: function (g) {
    if (g.kind === 'weapon') this.lootWeapon(g.x, g.y, 0, g.defId, g.tier);
    else if (g.kind === 'buff') this.lootBuff(g.x, g.y, g.bkey);
    else if (g.kind === 'gear') this.lootGear(g.x, g.y, 0, g.gearKind, g.tier);
    else if (g.kind === 'valuable') this.lootValuable(g.x, g.y, g.defId);
    else if (g.kind === 'medical') this.lootMedical(g.x, g.y, g.defId);
    else if (g.kind === 'key') this.lootKey(g.x, g.y, g.keyTier);
    Audio.sfx.pickup();
  },

  // 医疗品：进背包（可主动使用回血）
  lootMedical: function (x, y, defId) {
    var m = this.findMedical(defId);
    if (this.addToInventory({ type: 'medical', defId: m.id })) {
      Particles.addText(x, y, '医疗品：' + m.icon + m.name, '#81c784', 14);
    }
  },

  // 钥匙：进背包（分品质，开对应品质钥匙房）
  lootKey: function (x, y, keyTier) {
    var k = CD.KEY_TIERS[keyTier];
    if (this.addToInventory({ type: 'key', keyTier: keyTier })) {
      Particles.addText(x, y, '钥匙：' + k.icon + k.name, '#ffd54f', 14);
    }
  },

  openContainer: function (c) {
    c.opened = true;
    // 掉落物掉到地面（靠近自动拾取），特殊房间类型掉落对应物品
    var rolls = c.quality >= 3 ? 2 : 1;
    for (var ri = 0; ri < rolls; ri++) this.dropLoot(c.x, c.y);
    if (c.roomType === 'weapon') this.dropSpecific(c.x, c.y, 'weapon');
    else if (c.roomType === 'medical') { this.dropSpecific(c.x, c.y, 'medical'); this.dropSpecific(c.x, c.y, 'medical'); }
    else if (c.roomType === 'hidden') { this.dropSpecific(c.x, c.y, 'valuable'); this.dropSpecific(c.x, c.y, 'key'); }
    Particles.addBurst(c.x, c.y, c.quality >= 3 ? '#ff9800' : '#ffd54f', 12, 180);
    Particles.addRing(c.x, c.y, c.quality >= 3 ? '#ff9800' : '#ffd54f', 40, 0.3);
    Audio.sfx.open();
    // 搜刮任务进度
    this.containersOpened++;
    if (this.mission && this.mission.type === 'collect') {
      this.mission.progress = Math.min(3, this.containersOpened);
      if (this.mission.progress >= 3) this.mission.done = true;
    }
  },

  // 判断房间矩形内是否还有存活敌人
  roomHasEnemies: function (rm) {
    if (!rm) return false;
    for (var i = 0; i < this.world.enemies.length; i++) {
      var e = this.world.enemies[i];
      if (e.dead) continue;
      if (e.x >= rm.x && e.x <= rm.x + rm.w && e.y >= rm.y && e.y <= rm.y + rm.h) return true;
    }
    return false;
  },

  updateLoot: function (dt) {
    var pl = this.player;
    var nearest = null, nd = 60 * Input.getScale();
    for (var i = 0; i < this.containers.length; i++) {
      var c = this.containers[i];
      if (c.opened) continue;
      var d = U.dist(c.x, c.y, pl.x, pl.y);
      if (d < nd) { nd = d; nearest = c; }
    }
    // 钥匙房优先（有钥匙且靠近时）
    for (i = 0; i < this.keyRooms.length; i++) {
      var kr = this.keyRooms[i];
      if (kr.opened) continue;
      var kd = U.dist(kr.x, kr.y, pl.x, pl.y);
      if (kd < nd) { nd = kd; nearest = kr; nearest.isKeyRoom = true; }
    }
    if (nearest) {
      if (nearest.isKeyRoom) {
        if (!this.hasKey(nearest.keyTier || 0)) {
          // 无对应品质钥匙：读条不涨，重置
          nearest.progress = 0;
          this.keyWarnT = (this.keyWarnT || 0) + dt;
          if (this.keyWarnT > 1.5) {
            this.keyWarnT = 0;
            Particles.addText(pl.x, pl.y - 30, '需要 ' + CD.KEY_TIERS[nearest.keyTier || 0].name, '#ff9800', 13);
          }
        } else {
          nearest.progress += dt;
          if (nearest.progress >= 0.8) this.openKeyRoom(nearest);
        }
      } else {
        nearest.progress += dt;
        if (nearest.progress >= 0.8) this.openContainer(nearest);
      }
    } else {
      this.lootProgress = 0;
    }
  },

  // 静止自动使用医疗品（站着不动 2 秒自动回血）
  updateAutoMed: function () {
    var p = this.player;
    if (p.stillTimer < 2) return;
    if (p.hp >= p.maxHp) return;
    for (var i = 0; i < this.inventory.length; i++) {
      if (this.inventory[i].type === 'medical') {
        var m = this.findMedical(this.inventory[i].defId);
        p.hp = Math.min(p.maxHp, p.hp + m.heal);
        if (p.displayHp != null) p.displayHp = p.hp;
        this.inventory[i].count = (this.inventory[i].count || 1) - 1;
        if (this.inventory[i].count <= 0) this.inventory.splice(i, 1);
        Particles.addText(p.x, p.y - 24, '+' + m.heal + ' HP', '#81c784', 14);
        p.stillTimer = 0;
        return;
      }
    }
  },

  // 生成三选一增益候选
  rollLevelUp: function () {
    var pool = UPGRADES.slice();
    var choices = [];
    for (var i = 0; i < 3 && pool.length; i++) {
      var idx = Math.floor(Math.random() * pool.length);
      choices.push(pool.splice(idx, 1)[0]);
    }
    this.levelUpChoices = choices;
    this.levelUpPending = true;
  },

  // 应用选中的增益
  applyLevelUp: function (choiceIdx) {
    var up = this.levelUpChoices[choiceIdx];
    if (!up) return;
    up.apply(this.player);
    this.levelUpPending = false;
    this.levelUpChoices = [];
    Audio.sfx.buy();
  },

  // 触发稀有 loot 检视动画（橙/红品质）
  triggerInspect: function (icon, name, color) {
    this.inspect = { icon: icon, name: name, color: color || '#ff9800', t: 0, dur: 2.0 };
    core.addHitStop(80);
    this.world.addShake(4);
    Audio.sfx.buy();
  },

  // 危险度增援：每涨一级，玩家附近刷一波主动追踪的敌人（出生点避开墙 + 已探索区域）
  spawnReinforcements: function (level) {
    var count = 2 + level; // 危险度越高，增援越多
    var spawned = 0;
    for (var i = 0; i < count; i++) {
      var ex = 0, ey = 0, ok = false;
      for (var tr = 0; tr < 12; tr++) {
        var ang = Math.random() * Math.PI * 2;
        var dist = 320 + Math.random() * 220;
        ex = U.clamp(this.player.x + Math.cos(ang) * dist, 40, this.mapW - 40);
        ey = U.clamp(this.player.y + Math.sin(ang) * dist, 40, this.mapH - 40);
        // 避开墙体（不卡墙）+ 只在已探索区域（玩家看得见增援）
        if (!this.inWall(ex, ey) && this.world.isAreaRevealed(ex, ey)) { ok = true; break; }
      }
      if (!ok) continue;
      var tier = Math.min(6, 1 + Math.floor(level / 2));
      var e = enemyMod.createEnemy(tier, ex, ey, { enemyStats: this.difficulty.enemyStats + level * 0.1 });
      e.state = 'aggro';          // 主动追踪玩家
      e.aggroRange = 700;         // 远距离仇恨
      e.maxChaseRange = 3000;     // 追到死，不脱战
      if (level >= 3 && Math.random() < 0.35) this.applyElite(e); // 高危险度带精英
      this.world.enemies.push(e);
      spawned++;
    }
    if (spawned > 0) {
      Particles.addText(this.player.x, this.player.y - 50, '⚠ 增援来袭！危险度 ' + level, '#ff5252', 19);
      this.world.addShake(7);
      Audio.sfx.danger();
    }
  },

  // 点是否落在墙体/掩体内
  inBlocker: function (x, y) {
    var bl = this.world.blockers;
    if (!bl) return false;
    for (var i = 0; i < bl.length; i++) {
      var b = bl[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return true;
    }
    return false;
  },

  // 点是否落在墙体内（敌人出生点避墙用，不含掩体）
  inWall: function (x, y) {
    var wls = this.world.walls;
    if (!wls) return false;
    for (var i = 0; i < wls.length; i++) {
      var b = wls[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return true;
    }
    return false;
  },

  // 房间内随机空位（避开掩体/墙，用于守卫出生）
  roomFreePos: function (rm) {
    for (var t = 0; t < 12; t++) {
      var x = rm.x + U.rand(rm.w * 0.08, rm.w * 0.92);
      var y = rm.y + U.rand(rm.h * 0.08, rm.h * 0.92);
      if (!this.inBlocker(x, y)) return { x: x, y: y };
    }
    return { x: rm.x + rm.w / 2, y: rm.y + rm.h / 2 }; // 兜底
  },

  updateExtract: function (dt) {
    var pl = this.player;
    for (var i = 0; i < this.extractPoints.length; i++) {
      var e = this.extractPoints[i];
      var d = U.dist(e.x, e.y, pl.x, pl.y);
      if (d < e.r) {
        this.extractProgress += dt;
        if (this.extractProgress >= 3) {
          this.finish(true);
          return;
        }
        return;
      }
    }
    this.extractProgress = Math.max(0, this.extractProgress - dt);
  },

  update: function (dt) {
    var taps = Input.drainTaps();
    if (taps.length) Audio.unlock();
    // 新手引导：点击"开始搜刮"关闭
    if (this.phase === 'tutorial') {
      for (var tti = 0; tti < taps.length; tti++) {
        var tt = taps[tti];
        if (tt.x >= this.tutorialBtn.x && tt.x <= this.tutorialBtn.x + this.tutorialBtn.w && tt.y >= this.tutorialBtn.y && tt.y <= this.tutorialBtn.y + this.tutorialBtn.h) {
          this.phase = 'play';
          this.tutorial = false;
          core.state.extractTutorial = true;
          core.save();
          Audio.sfx.buy();
        }
      }
      return;
    }
    if (this.phase !== 'play') return;
    // 武器栏位满 → 丢弃选择
    if (this.discardOpen) {
      for (var dsi = 0; dsi < taps.length; dsi++) {
        var dst = taps[dsi];
        for (var dc = 0; dc < this.discardRects.length; dc++) {
          var dr = this.discardRects[dc];
          if (dst.x >= dr.x && dst.x <= dr.x + dr.w && dst.y >= dr.y && dst.y <= dr.y + dr.h) {
            this.discardChoice(dc);
            return;
          }
        }
      }
      return;
    }
    // 换装弹窗（点击装备槽 → 下拉候选列表）
    if (this.gearSwapOpen) {
      for (var gsi = 0; gsi < taps.length; gsi++) {
        var gst = taps[gsi];
        // 关闭
        if (gst.x >= this.gsCloseBtn.x && gst.x <= this.gsCloseBtn.x + this.gsCloseBtn.w && gst.y >= this.gsCloseBtn.y && gst.y <= this.gsCloseBtn.y + this.gsCloseBtn.h) { this.gearSwapOpen = false; Audio.sfx.hit(); return; }
        if (gst.y < this.gsPanelY) { this.gearSwapOpen = false; return; }
        // 候选选择
        for (var gci = 0; gci < this.gsItemRects.length; gci++) {
          var gsr = this.gsItemRects[gci];
          if (gst.x >= gsr.x && gst.x <= gsr.x + gsr.w && gst.y >= gsr.y && gst.y <= gsr.y + gsr.h) {
            this.swapGear(this.gearSwapKind, gsr.itemIdx);
            return;
          }
        }
      }
      return;
    }
    // 升级三选一（暂停游戏，选中后继续）
    if (this.levelUpPending) {
      for (var lui = 0; lui < taps.length; lui++) {
        var lut = taps[lui];
        for (var lc = 0; lc < this.levelUpRects.length; lc++) {
          var lr = this.levelUpRects[lc];
          if (lut.x >= lr.x && lut.x <= lr.x + lr.w && lut.y >= lr.y && lut.y <= lr.y + lr.h) {
            this.applyLevelUp(lc);
            return;
          }
        }
      }
      return;
    }
    // 暂停菜单
    if (this.paused) {
      for (var pti = 0; pti < taps.length; pti++) {
        var pt = taps[pti];
        if (pt.x >= this.pauseResumeBtn.x && pt.x <= this.pauseResumeBtn.x + this.pauseResumeBtn.w && pt.y >= this.pauseResumeBtn.y && pt.y <= this.pauseResumeBtn.y + this.pauseResumeBtn.h) { this.paused = false; Audio.sfx.hit(); }
        else if (pt.x >= this.pauseRestartBtn.x && pt.x <= this.pauseRestartBtn.x + this.pauseRestartBtn.w && pt.y >= this.pauseRestartBtn.y && pt.y <= this.pauseRestartBtn.y + this.pauseRestartBtn.h) { core.setScene('kit'); }
        else if (pt.x >= this.pauseQuitBtn.x && pt.x <= this.pauseQuitBtn.x + this.pauseQuitBtn.w && pt.y >= this.pauseQuitBtn.y && pt.y <= this.pauseQuitBtn.y + this.pauseQuitBtn.h) { core.setScene('menu'); }
      }
      return;
    }
    // 暂停键
    for (var pki = 0; pki < taps.length; pki++) {
      var pk = taps[pki];
      if (pk.x >= this.pauseBtn.x && pk.x <= this.pauseBtn.x + this.pauseBtn.w && pk.y >= this.pauseBtn.y && pk.y <= this.pauseBtn.y + this.pauseBtn.h) {
        this.paused = true;
        Audio.sfx.hit();
        return;
      }
    }
    for (var ti = 0; ti < taps.length; ti++) {
      var t = taps[ti];
      // 背包栏位 → 直接操作（装备/使用/丢弃）
      if (this.inventoryRects) {
        for (var ir = 0; ir < this.inventoryRects.length; ir++) {
          var rr = this.inventoryRects[ir];
          if (t.x >= rr.x && t.x <= rr.x + rr.w && t.y >= rr.y && t.y <= rr.y + rr.h) {
            this.bpOperate(rr.idx);
            return;
          }
        }
      }
      // 装备槽 → 打开换装弹窗
      if (this.gearRects) {
        for (var ggi = 0; ggi < this.gearRects.length; ggi++) {
          var grr = this.gearRects[ggi];
          if (t.x >= grr.x && t.x <= grr.x + grr.w && t.y >= grr.y && t.y <= grr.y + grr.h) {
            this.gearSwapKind = grr.kind;
            this.gearSwapOpen = true;
            Audio.sfx.hit();
            return;
          }
        }
      }
      if (t.x >= this.dashBtn.x && t.x <= this.dashBtn.x + this.dashBtn.w && t.y >= this.dashBtn.y && t.y <= this.dashBtn.y + this.dashBtn.h) {
        Input.requestDash();
      }
      // 点击备选栏位 → 换到生效栏位（找空生效槽，否则替换第一把）
      if (this.reserveRects) {
        for (var rr2 = 0; rr2 < this.reserveRects.length; rr2++) {
          var rrr = this.reserveRects[rr2];
          if (t.x >= rrr.x && t.x <= rrr.x + rrr.w && t.y >= rrr.y && t.y <= rrr.y + rrr.h) {
            var rw = this.player.reserve[rrr.idx];
            if (rw) {
              var target = -1;
              for (var ai2 = 0; ai2 < 3; ai2++) if (!this.player.weapons[ai2]) { target = ai2; break; }
              if (target < 0) target = 0;
              this.player.swapReserve(rrr.idx, target);
              Audio.sfx.hit();
            }
            return;
          }
        }
      }

    }
    var w = this.world;
    var s = Input.getScale();
    var i;
    this.elapsed += dt;
    // 检视动画计时
    if (this.inspect) {
      this.inspect.t += dt;
      if (this.inspect.t >= this.inspect.dur) this.inspect = null;
    }
    this.danger = this.elapsed / 25; // 每 25 秒危险度 +1（更紧凑，压迫感更强）
    this.run.danger = Math.floor(this.danger);
    // 危险度每涨一级：触发增援（主动追踪玩家）
    var dangerFloor = Math.floor(this.danger);
    if (dangerFloor > this.lastDangerFloor && this.phase === 'play') {
      this.lastDangerFloor = dangerFloor;
      this.spawnReinforcements(dangerFloor);
    }
    // 危险度威胁：全场敌人随危险度逐渐狂暴（速度/伤害提升）
    w.dangerBoost = 1 + this.danger * 0.15;
    // 受击红屏逐渐消退
    if (w.hurtFlash > 0) w.hurtFlash = Math.max(0, w.hurtFlash - dt * 2);
    // 随机事件：危险度到 3 时触发一次物资空投
    if (this.danger >= 3 && !this.airdropDone && this.phase === 'play') {
      this.airdropDone = true;
      var ax = this.player.x + U.rand(-160, 160);
      var ay = this.player.y + U.rand(-160, 160);
      for (var ai = 0; ai < 3; ai++) this.dropLoot(ax, ay);
      Particles.addText(ax, ay - 24, '🎁 物资空投！', '#ffd54f', 17);
      w.addRing(ax, ay, '#ffd54f', 80, 0.5);
      Audio.sfx.wave();
    }
    // 高危警报：危险度 ≥6 启动撤离倒计时，未撤离则死亡
    if (this.danger >= 6 && this.phase === 'play') {
      if (this.evacuateTimer == null) {
        this.evacuateTimer = 30;
        Particles.addText(this.player.x, this.player.y - 50, '⚠ 高危警报！30 秒内撤离！', '#ff5252', 20);
        w.addShake(10);
        Audio.sfx.danger();
      } else {
        this.evacuateTimer -= dt;
        if (this.evacuateTimer <= 0) { this.finish(false); return; }
      }
    }

    // 冲刺
    var move = Input.getMoveVector();
    if (Input.consumeDash()) {
      var dd = (move.x === 0 && move.y === 0) ? this.player.facing : move;
      if (this.player.tryDash(dd)) {
        w.addRing(this.player.x, this.player.y, '#ffffff', 34, 0.28);
        w.addShake(1.5);
        Audio.sfx.dash();
      }
    }
    this.player.update(dt, move, w);
    // 静止自动使用医疗品
    this.updateAutoMed();

    // 迷雾：标记玩家所在房间为已探索
    for (var ri2 = 0; ri2 < this.rooms.length; ri2++) {
      var rm2 = this.rooms[ri2];
      if (!rm2.revealed && this.player.x >= rm2.x && this.player.x <= rm2.x + rm2.w && this.player.y >= rm2.y && this.player.y <= rm2.y + rm2.h) {
        rm2.revealed = true;
      }
    }

    // 敌人（地图生成时一次性刷完，局内不再新增；Boss 召唤除外）
    for (i = 0; i < w.enemies.length; i++) w.enemies[i].update(dt, w);
    w.enemies = w.enemies.filter(function (e) { return !e.dead; });
    // Boss 房开关门：进入 Boss 房则封锁，击杀 Boss 后开门
    if (this.bossRoom) {
      var inBossRoom = this.player.x >= this.bossRoom.x && this.player.x <= this.bossRoom.x + this.bossRoom.w && this.player.y >= this.bossRoom.y && this.player.y <= this.bossRoom.y + this.bossRoom.h;
      var bossAlive = this.boss && !this.boss.dead;
      if (inBossRoom && bossAlive && !this.bossDoorBlocked) {
        // 封锁：把 Boss 房门洞堵上
        this.bossDoorBlocked = true;
        for (var bi = 0; bi < this.bossRoom.doors.length; bi++) this.world.blockers.push(this.bossRoom.doors[bi]);
        Particles.addText(this.bossRoom.x + this.bossRoom.w / 2, this.bossRoom.y - 10, '⚠ Boss 房已封锁！', '#ff5252', 17);
        w.addShake(6);
      } else if (this.bossDoorBlocked && !bossAlive) {
        // 开门：Boss 已死，移除门洞封锁
        this.bossDoorBlocked = false;
        this.world.blockers = this.world.walls.concat(this.world.obstacles);
        Particles.addText(this.bossRoom.x + this.bossRoom.w / 2, this.bossRoom.y - 10, 'Boss 房门已开启', '#4fc3f7', 16);
      }
    }

    // Boss 狂暴（半血触发，小弟已在生成时刷够，不再局内召唤）
    if (this.boss && !this.boss.dead) {
      if (!this.boss.enraged && this.boss.hp < this.boss.maxHp * 0.5) {
        this.boss.enraged = true;
        this.boss.speed *= 1.35;
        this.boss.dmg = Math.round(this.boss.dmg * 1.2);
        w.addShake(9);
        w.burst(this.boss.x, this.boss.y, '#ef5350', 34, 280);
        Particles.addText(this.boss.x, this.boss.y - 40, 'BOSS 狂暴！', '#ff5252', 18);
      }
    }

    // 弹道
    for (i = 0; i < w.projectiles.length; i++) w.projectiles[i].update(dt, w);
    w.projectiles = w.projectiles.filter(function (p) { return p.alive; });

    // 搜刮 + 撤离 + 地面掉落拾取
    this.updateLoot(dt);
    this.updateGroundLoot(dt);
    this.updateExtract(dt);

    // 死亡：先播放死亡表现（红屏+震动+慢动作），再结算
    if (!this.player.alive && this.deathAnim == null) {
      this.deathAnim = 1.6;
      w.addShake(14);
      this.world.addRing(this.player.x, this.player.y, '#ff1744', 90, 0.6);
      Particles.addText(this.player.x, this.player.y - 44, '你倒下了…', '#ff5252', 24);
    }
    if (this.deathAnim != null) {
      this.deathAnim -= dt;
      if (this.deathAnim <= 0) { this.finish(false); return; }
    }
  },

  updateCamera: function () {
    var plat = core.platform;
    this.cam.x = U.clamp(this.player.x - plat.width / 2, 0, this.mapW - plat.width);
    this.cam.y = U.clamp(this.player.y - plat.height / 2, 0, this.mapH - plat.height);
  },

  findValuable: function (defId) {
    for (var i = 0; i < CD.VALUABLES.length; i++) if (CD.VALUABLES[i].id === defId) return CD.VALUABLES[i];
    return { value: 0 };
  },

  findMedical: function (defId) {
    for (var i = 0; i < CD.MEDICALS.length; i++) if (CD.MEDICALS[i].id === defId) return CD.MEDICALS[i];
    return CD.MEDICALS[0];
  },

  finish: function (extracted) {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.run.extracted = extracted;
    if (extracted) Audio.sfx.win(); else Audio.sfx.lose();
    var st = this.run;
    st.walletEarned = 0;
    st.lostGold = 0;
    st.soldItems = 0;
    if (extracted) {
      // 撤离换钱 = 局内金币 + 背包里搜到的战利品（带入的套装不换钱）
      var total = this.gold;
      st.lootList = [];
      for (var i = 0; i < this.inventory.length; i++) {
        var it = this.inventory[i];
        var name, val;
        if (it.type === 'valuable') { var vv = this.findValuable(it.defId); name = vv.icon + vv.name; val = vv.value; }
        else if (it.type === 'medical') { var mm = this.findMedical(it.defId); name = mm.icon + mm.name; val = mm.value; }
        else if (it.type === 'key') { var kk = CD.KEY_TIERS[it.keyTier]; name = kk.icon + kk.name; val = kk.value; }
        else if (it.type === 'weapon') { var wd = CD.WEAPON_DEFS[it.defId]; name = wd.icon + wd.name + ' ' + CD.TIER_ROMAN[it.tier - 1]; val = core.tierValue(it.tier); core.recordCodex('weapons', it.defId, it.tier); }
        else if (it.type === 'buff') { name = CD.BUFFS[it.stat].icon + CD.BUFFS[it.stat].name; val = core.tierValue(it.tier); }
        else { name = this.gearName(it.kind, it.tier); val = core.tierValue(it.tier); }
        var cnt = it.count || 1;
        val *= cnt;
        total += val;
        st.lootList.push({ name: name + (cnt > 1 ? ' ×' + cnt : ''), value: val });
        st.soldItems++;
      }
      // 任务奖励（survive 任务撤离时判断）
      if (this.mission) {
        if (this.mission.type === 'survive' && this.danger >= 4) this.mission.done = true;
        if (this.mission.done) {
          total += this.mission.reward;
          st.missionReward = this.mission.reward;
          st.missionText = this.mission.text;
        }
      }
      st.walletEarned = core.addWallet(total);
      st.codexWeapons = core.codexCount('weapons');
      st.codexBosses = core.codexCount('bosses');
      st.metaEarned = core.awardMeta({ wave: Math.floor(this.danger) + 1, kills: this.run.kills });
      // 每日挑战：撤离成功即得今日收藏
      if (this.daily) {
        var dc = core.getDailyCollectible();
        core.recordCodex('collectibles', dc, 1);
        st.dailyCollectible = dc;
      }
    } else {
      // 死亡：装备（带入武器）不掉落，本局 loot 掉落，门票已消耗
      st.lostGold = this.gold;
      st.lootLost = this.inventory.length;
      st.metaEarned = core.awardMeta({ wave: 0, kills: this.run.kills });
    }
    core.save();
    core.setScene('result', { won: extracted, stats: st });
  },

  render: function (ctx) {
    var plat = core.platform;
    var s = Input.getScale();
    this.updateCamera();
    // 世界（相机变换）
    ctx.save();
    ctx.translate(-this.cam.x, -this.cam.y);
    this.renderWorld(ctx, s);
    Particles.renderFx(ctx);
    ctx.restore();
    // 受击红屏（屏幕边缘红色渐晕，只覆盖游戏画面，不盖 HUD 文字）
    if (this.world.hurtFlash > 0) {
      var ha = this.world.hurtFlash * 0.4;
      var hvg = ctx.createRadialGradient(plat.width / 2, plat.height / 2, Math.min(plat.width, plat.height) * 0.3, plat.width / 2, plat.height / 2, Math.max(plat.width, plat.height) * 0.72);
      hvg.addColorStop(0, 'rgba(255,0,0,0)');
      hvg.addColorStop(1, 'rgba(255,0,0,' + ha + ')');
      ctx.fillStyle = hvg;
      ctx.fillRect(0, 0, plat.width, plat.height);
    }
    // HUD（屏幕坐标）
    this.renderHUD(ctx, s);
    // 新手引导覆盖层
    if (this.tutorial) this.renderTutorial(ctx, s);
    if (this.paused) this.renderPause(ctx, s);
    if (this.gearSwapOpen) this.renderGearSwap(ctx, s);
    if (this.discardOpen) this.renderDiscard(ctx, s);
    if (this.levelUpPending) this.renderLevelUp(ctx, s);
    if (this.inspect) this.renderInspect(ctx, s);
  },

  renderPause: function (ctx, s) {
    var plat = core.platform;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, plat.width, plat.height);
    UI.drawText(ctx, '暂停', plat.width / 2, plat.height * 0.28, { size: Math.round(30 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    UI.drawButton(ctx, this.pauseResumeBtn, '继续', { size: Math.round(18 * s), color: UI.COLORS.primary });
    UI.drawButton(ctx, this.pauseRestartBtn, '重新整备', { size: Math.round(17 * s), color: '#2b3340' });
    UI.drawButton(ctx, this.pauseQuitBtn, '退出到主菜单', { size: Math.round(17 * s), color: '#2b3340' });
  },

  // 背包上拉列表（分类 tab + 按等级排序）
  renderBackpack: function (ctx, s) {
    var plat = core.platform;
    var w = plat.width, h = plat.height;
    // 遮罩
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, w, h);
    // 上拉面板（底部约 70%）
    var panelY = h * 0.26;
    var panelH = h - panelY;
    this.bpPanelY = panelY;
    UI.drawPanel(ctx, { x: 0, y: panelY, w: w, h: panelH }, { fill: 'rgba(12,16,24,0.98)', radius: 16 });
    // 标题 + 关闭
    UI.drawText(ctx, '🎒 背包 ' + this.usedCapacity() + '/' + this.backpackCapacity, w / 2, panelY + 28 * s, { size: Math.round(20 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    this.bpCloseBtn = { x: w - 56 * s, y: panelY + 8 * s, w: 44 * s, h: 40 * s };
    UI.drawButton(ctx, this.bpCloseBtn, '✕', { size: Math.round(17 * s), color: '#2b3340', radius: 8 });
    // 分类 tab
    this.bpTabs = [];
    var tabW = (w - 24 * s - 5 * 6 * s) / 6;
    var tabY = panelY + 54 * s;
    for (var ti = 0; ti < BP_TABS.length; ti++) {
      var tab = BP_TABS[ti];
      var tx = 12 * s + ti * (tabW + 6 * s);
      var tr = { x: tx, y: tabY, w: tabW, h: 34 * s, id: tab.id };
      this.bpTabs.push(tr);
      var sel = this.bpCategory === tab.id;
      UI.drawButton(ctx, tr, tab.name, { size: Math.round(13 * s), color: sel ? UI.COLORS.primary : '#2b3340' });
    }
    // 物品列表（按等级从高到低）
    this.bpItemRects = [];
    var list = [];
    for (var i = 0; i < this.inventory.length; i++) {
      var it = this.inventory[i];
      if (this.bpCategory === 'all' || itemCategory(it) === this.bpCategory) list.push({ it: it, idx: i });
    }
    list.sort(function (a, b) { return itemInfo(b.it).tier - itemInfo(a.it).tier; });
    var listY = tabY + 44 * s;
    var itemH = 54 * s;
    var maxRows = Math.floor((panelH - (listY - panelY) - 14 * s) / itemH);
    if (list.length === 0) {
      UI.drawText(ctx, '（空）', w / 2, listY + 44 * s, { size: Math.round(14 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    } else {
      for (var ii = 0; ii < list.length && ii < maxRows; ii++) {
        var lit = list[ii].it;
        var info = itemInfo(lit);
        var iy = listY + ii * itemH;
        var rect = { x: 12 * s, y: iy, w: w - 24 * s, h: itemH - 6 * s, idx: list[ii].idx };
        this.bpItemRects.push(rect);
        UI.drawPanel(ctx, rect, { border: 'rgba(255,255,255,0.06)', fill: 'rgba(16,22,32,0.9)', radius: 8 });
        // 左侧品质色竖条
        ctx.fillStyle = info.color;
        ctx.fillRect(rect.x + 3 * s, rect.y + 6 * s, 4 * s, rect.h - 12 * s);
        // 图标（品质色圆底）
        ctx.beginPath();
        ctx.arc(38 * s, iy + (itemH - 6 * s) / 2, 17 * s, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(info.color, 0.18);
        ctx.fill();
        UI.emoji(ctx, info.icon, 38 * s, iy + (itemH - 6 * s) / 2, 20 * s);
        // 名字 + 等级
        var nameTxt = info.name + (info.tier > 0 ? ' ' + CD.TIER_ROMAN[Math.min(4, info.tier - 1)] : '');
        UI.drawText(ctx, nameTxt, 62 * s, iy + 17 * s, { size: Math.round(14 * s), baseline: 'middle', color: UI.COLORS.text });
        // 价值 + 数量 + 操作提示
        var subTxt = '🪙' + info.value + (lit.count > 1 ? '  ×' + lit.count : '');
        var opTxt = lit.type === 'medical' ? '点击使用' : (lit.type === 'weapon' || lit.type === 'gear') ? '点击装备' : '点击丢弃';
        UI.drawText(ctx, subTxt + '　' + opTxt, 62 * s, iy + 37 * s, { size: Math.round(11 * s), baseline: 'middle', color: UI.COLORS.sub });
      }
    }
  },

  // 换装弹窗（点击装备槽 → 候选列表，按等级排序）
  renderGearSwap: function (ctx, s) {
    var plat = core.platform;
    var w = plat.width, h = plat.height;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, w, h);
    var kind = this.gearSwapKind;
    var kindName = kind === 'armor' ? '护甲' : kind === 'backpack' ? '背包' : '弹挂';
    var gico = kind === 'armor' ? '🛡️' : kind === 'backpack' ? '🎒' : '🦺';
    var curTier = kind === 'armor' ? this.armorTier : kind === 'backpack' ? this.backpackTier : this.rigTier;
    // 候选：当前装备 + 背包同类型
    var candidates = [{ tier: curTier, current: true, idx: -1 }];
    for (var i = 0; i < this.inventory.length; i++) {
      var it = this.inventory[i];
      if (it.type === 'gear' && it.kind === kind) candidates.push({ tier: it.tier, current: false, idx: i });
    }
    candidates.sort(function (a, b) { return b.tier - a.tier; });
    // 面板
    var panelW = w * 0.72;
    var panelH = 76 * s + candidates.length * 52 * s + 16 * s;
    var px = (w - panelW) / 2, py = (h - panelH) / 2;
    this.gsPanelY = py;
    UI.drawPanel(ctx, { x: px, y: py, w: panelW, h: panelH }, { fill: 'rgba(12,16,24,0.98)', radius: 14 });
    UI.drawText(ctx, '换装 · ' + kindName, px + panelW / 2, py + 26 * s, { size: Math.round(18 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    this.gsCloseBtn = { x: px + panelW - 52 * s, y: py + 8 * s, w: 42 * s, h: 36 * s };
    UI.drawButton(ctx, this.gsCloseBtn, '✕', { size: Math.round(16 * s), color: '#2b3340', radius: 8 });
    // 候选列表
    this.gsItemRects = [];
    var iy = py + 56 * s;
    for (var ci = 0; ci < candidates.length; ci++) {
      var cd = candidates[ci];
      var gt = CD.GEAR_TIERS[Math.min(4, cd.tier - 1)];
      var rect = { x: px + 14 * s, y: iy, w: panelW - 28 * s, h: 46 * s, itemIdx: cd.idx };
      this.gsItemRects.push(rect);
      UI.drawPanel(ctx, rect, { border: gt.color, fill: cd.current ? hexToRgba(gt.color, 0.28) : hexToRgba(gt.color, 0.10), radius: 8 });
      UI.emoji(ctx, gico, rect.x + 24 * s, iy + 23 * s, 20 * s);
      var gtxt = gt.name + ' ' + CD.TIER_ROMAN[Math.min(4, cd.tier - 1)] + (cd.current ? '（已装备）' : '');
      UI.drawText(ctx, gtxt, rect.x + 48 * s, iy + 16 * s, { size: Math.round(14 * s), baseline: 'middle', color: cd.current ? '#ffd54f' : UI.COLORS.text });
      var valTxt = kind === 'armor' ? '减伤 ' + Math.round(gt.armorReduction * 100) + '%' : kind === 'backpack' ? '容量 ' + gt.backpackCapacity + ' 格' : '增益槽 ' + gt.rigSlots + ' 个';
      UI.drawText(ctx, valTxt, rect.x + 48 * s, iy + 34 * s, { size: Math.round(11 * s), baseline: 'middle', color: UI.COLORS.sub });
      iy += 52 * s;
    }
    if (candidates.length <= 1) {
      UI.drawText(ctx, '（背包里没有其他' + kindName + '）', px + panelW / 2, iy + 8 * s, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    }
  },

  // 升级三选一弹窗
  renderLevelUp: function (ctx, s) {
    var plat = core.platform;
    var w = plat.width, h = plat.height;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, 0, w, h);
    UI.drawText(ctx, '⬆ 升级！选择增益', w / 2, h * 0.26, { size: Math.round(26 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.accent });
    this.levelUpRects = [];
    var cardW = w * 0.26, cardH = h * 0.32, gap = w * 0.03;
    var cx0 = (w - 3 * cardW - 2 * gap) / 2;
    var cy = h * 0.36;
    for (var i = 0; i < this.levelUpChoices.length; i++) {
      var up = this.levelUpChoices[i];
      var cx = cx0 + i * (cardW + gap);
      var cr = { x: cx, y: cy, w: cardW, h: cardH };
      this.levelUpRects.push(cr);
      UI.drawPanel(ctx, cr, { border: UI.COLORS.accent, glow: UI.COLORS.accent, fill: 'rgba(20,28,38,0.96)', radius: 12 });
      UI.emoji(ctx, up.icon, cx + cardW / 2, cy + cardH * 0.32, Math.round(42 * s));
      UI.drawText(ctx, up.name, cx + cardW / 2, cy + cardH * 0.72, { size: Math.round(19 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    }
  },

  // 栏位满丢弃选择（列出生效+备选+新武器，玩家点一个丢弃）
  renderDiscard: function (ctx, s) {
    var plat = core.platform;
    var w = plat.width, h = plat.height;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, w, h);
    UI.drawText(ctx, '武器栏位已满，选择丢弃一把', w / 2, h * 0.14, { size: Math.round(24 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    var list = this.player.weapons.concat(this.player.reserve);
    var nw = this.pendingWeapon;
    if (nw) list.push({ defId: nw.defId, tier: nw.tier, isNew: true });
    this.discardRects = [];
    var cardW = w * 0.18, cardH = h * 0.24, gap = w * 0.02;
    var cols = Math.min(4, list.length);
    var cx0 = (w - cols * cardW - (cols - 1) * gap) / 2;
    var cy0 = h * 0.26;
    for (var i = 0; i < list.length; i++) {
      var witem = list[i];
      var def = CD.WEAPON_DEFS[witem.defId];
      var color = CD.GEAR_TIERS[Math.min(4, (witem.tier || 1) - 1)].color;
      var c = i % 4, r = Math.floor(i / 4);
      var cx = cx0 + c * (cardW + gap);
      var cy = cy0 + r * (cardH + 16 * s);
      var rect = { x: cx, y: cy, w: cardW, h: cardH };
      this.discardRects.push(rect);
      UI.drawPanel(ctx, rect, { border: witem.isNew ? '#4fc3f7' : color, glow: witem.isNew ? '#4fc3f7' : null, fill: 'rgba(20,28,38,0.95)', radius: 10 });
      UI.emoji(ctx, def.icon, cx + cardW / 2, cy + cardH * 0.3, Math.round(30 * s));
      UI.drawText(ctx, def.name + ' ' + CD.TIER_ROMAN[Math.min(4, (witem.tier || 1) - 1)], cx + cardW / 2, cy + cardH * 0.6, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
      var tag = witem.isNew ? '新捡（点此放弃）' : (i < this.player.weapons.length ? '生效中（点此丢弃）' : '备选（点此丢弃）');
      UI.drawText(ctx, tag, cx + cardW / 2, cy + cardH * 0.84, { size: Math.round(11 * s), align: 'center', baseline: 'middle', color: witem.isNew ? '#4fc3f7' : UI.COLORS.sub });
    }
  },

  // 稀有 loot 检视动画（居中大图标 + 品质光晕 + 名字）
  renderInspect: function (ctx, s) {
    var plat = core.platform;
    var insp = this.inspect;
    if (!insp) return;
    var p = insp.t / insp.dur;
    var cx = plat.width / 2, cy = plat.height * 0.42;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(0, 0, plat.width, plat.height);
    // 图标放大 + 品质光晕
    var scale = Math.min(1, p * 7);
    var size = Math.round(96 * s * scale);
    ctx.save();
    ctx.shadowColor = insp.color;
    ctx.shadowBlur = 28;
    UI.emoji(ctx, insp.icon, cx, cy, size);
    ctx.restore();
    // 名字（渐显）
    var nameA = Math.min(1, Math.max(0, (p - 0.15) * 4));
    if (nameA > 0) {
      ctx.globalAlpha = nameA;
      UI.drawText(ctx, insp.name, cx, cy + 62 * s, { size: Math.round(26 * s), align: 'center', baseline: 'middle', bold: true, color: insp.color });
      ctx.globalAlpha = 1;
    }
    // 底部品质提示
    var tipA = Math.min(1, Math.max(0, (p - 0.35) * 4));
    if (tipA > 0) {
      ctx.globalAlpha = tipA;
      UI.drawText(ctx, insp.color === '#ef5350' ? '传说级收藏品！' : '史诗级收藏品！', cx, cy + 92 * s, { size: Math.round(16 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      ctx.globalAlpha = 1;
    }
  },

  renderTutorial: function (ctx, s) {
    var plat = core.platform;
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillRect(0, 0, plat.width, plat.height);
    UI.drawText(ctx, '搜打撤 · 新手提示', plat.width / 2, plat.height * 0.18, { size: Math.round(26 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.accent });
    var tips = [
      '⚔️ 先清理房间里的守卫，才能开启宝箱',
      '📦 搜到的装备/贵重品进背包，撤离后自动换钱',
      '⚠️ 进入 Boss 房会封锁，杀掉 Boss 才能出来',
      '🔥 危险度越高敌人越强，危险度满必须撤离',
      '🔒 保险箱死亡时保留最值钱的物品'
    ];
    var y = plat.height * 0.32;
    for (var i = 0; i < tips.length; i++) {
      UI.drawText(ctx, tips[i], plat.width / 2, y, { size: Math.round(16 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
      y += 34 * s;
    }
    UI.drawButton(ctx, this.tutorialBtn, '开始搜刮', { size: Math.round(18 * s), color: UI.COLORS.primary });
  },

  renderWorld: function (ctx, s) {
    var w = this.world;
    var i;
    // 地图主题（工厂/森林/城市不同视觉基调 + 霓虹主色）
    var themes = {
      factory: { ground: '#0b1016', room: '#111822', wall: '#263140', grid: 'rgba(79,195,247,0.06)', accent: 'rgba(96,125,139,0.05)', neon: '#4fc3f7' },
      forest: { ground: '#0b120e', room: '#111a14', wall: '#243727', grid: 'rgba(102,187,106,0.06)', accent: 'rgba(67,160,71,0.05)', neon: '#66bb6a' },
      city: { ground: '#0e0c14', room: '#151021', wall: '#2f2640', grid: 'rgba(171,71,188,0.06)', accent: 'rgba(126,87,194,0.06)', neon: '#ab47bc' }
    };
    var theme = themes[this.mapDef.id] || themes.factory;
    // 地图地面
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, 0, this.mapW, this.mapH);
    // 地面氛围色（地图主题淡染）
    ctx.fillStyle = theme.accent;
    ctx.fillRect(0, 0, this.mapW, this.mapH);
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    var step = 96;
    for (var gx = 0; gx <= this.mapW; gx += step) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, this.mapH); ctx.stroke(); }
    for (var gy = 0; gy <= this.mapH; gy += step) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(this.mapW, gy); ctx.stroke(); }
    // 地面噪点（确定性伪随机纹理，subtle）
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (var ni = 0; ni < 160; ni++) {
      var nx = (ni * 137.508) % this.mapW;
      var ny = (ni * 269.519) % this.mapH;
      ctx.fillRect(nx, ny, 2, 2);
    }
    // 房间（不同房间类型不同底色）
    for (i = 0; i < this.rooms.length; i++) {
      var rm = this.rooms[i];
      var roomColor = theme.room;
      if (rm.type === 'boss') roomColor = '#251319';
      else if (rm.type === 'key') roomColor = '#1a1822';
      else if (rm.type === 'spawn') roomColor = '#101a15';
      else if (rm.type === 'weapon') roomColor = '#141b2a';
      else if (rm.type === 'medical') roomColor = '#121d16';
      else if (rm.type === 'elite') roomColor = '#1d1424';
      else if (rm.type === 'hidden') roomColor = '#241e12';
      ctx.fillStyle = roomColor;
      ctx.fillRect(rm.x, rm.y, rm.w, rm.h);
    }
    // Boss 房标签
    if (this.bossRoom) {
      ctx.font = Math.round(13 * s) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,120,120,0.7)';
      ctx.fillText('⚠ BOSS', this.bossRoom.x + this.bossRoom.w / 2, this.bossRoom.y + 16);
    }
    // 墙壁（砖块 icon 紧密平铺，不缩放，无描边）
    for (i = 0; i < w.walls.length; i++) {
      var wall = w.walls[i];
      ctx.fillStyle = theme.wall;
      ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
      // 砖块紧密平铺（砖块尺寸=墙厚，最后一块裁剪到边界内，无毛刺）
      var tile = Math.min(wall.w, wall.h);
      if (wall.w >= wall.h) { // 横墙：水平铺砖
        for (var tx = wall.x; tx < wall.x + wall.w; tx += tile) {
          var tw = Math.min(tile, wall.x + wall.w - tx);
          UI.emoji(ctx, '🧱', tx + tw / 2, wall.y + wall.h / 2, tw);
        }
      } else { // 竖墙：垂直铺砖
        for (var ty = wall.y; ty < wall.y + wall.h; ty += tile) {
          var th = Math.min(tile, wall.y + wall.h - ty);
          UI.emoji(ctx, '🧱', wall.x + wall.w / 2, ty + th / 2, th);
        }
      }
    }
    // 门洞地面（仅已探索房间的门洞画，未探索门洞保持黑暗，不在迷雾里形成灰带）
    ctx.fillStyle = theme.room;
    for (i = 0; i < this.rooms.length; i++) {
      var rmD = this.rooms[i];
      if (!rmD.revealed) continue;
      for (var dj = 0; dj < rmD.doors.length; dj++) {
        var ddD = rmD.doors[dj];
        ctx.fillRect(ddD.x, ddD.y, ddD.w, ddD.h);
      }
    }
    // 房间内掩体（砖块平铺，与围墙完全同款：同砖块尺寸）
    for (i = 0; i < w.obstacles.length; i++) {
      var ob = w.obstacles[i];
      ctx.fillStyle = theme.wall;
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      var tile2 = 32;
      for (var ty = ob.y; ty < ob.y + ob.h; ty += tile2) {
        var th2 = Math.min(tile2, ob.y + ob.h - ty);
        for (var tx = ob.x; tx < ob.x + ob.w; tx += tile2) {
          var tw2 = Math.min(tile2, ob.x + ob.w - tx);
          UI.emoji(ctx, '🧱', tx + tw2 / 2, ty + th2 / 2, Math.min(tw2, th2));
        }
      }
    }
    // 撤离点（icon 标记 + 光晕 + 虚线环）
    for (i = 0; i < this.extractPoints.length; i++) {
      var e = this.extractPoints[i];
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fillStyle = '#43a047';
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#43a047';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      UI.emoji(ctx, '🚪', e.x, e.y, e.r * 0.9);
      UI.drawText(ctx, e.label || '撤离点', e.x, e.y - e.r - 10, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: '#81c784' });
    }
    // 容器（品质颜色：白蓝紫橙红）
    var qColors = ['#b0bec5', '#64b5f6', '#ba68c8', '#ff9800', '#ef5350'];
    var qIcons = ['📦', '📦', '🎁', '💎', '🧰'];
    for (i = 0; i < this.containers.length; i++) {
      var c = this.containers[i];
      var qc = qColors[c.quality || 0];
      if (c.opened) {
        ctx.globalAlpha = 0.3;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fillStyle = '#333';
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        // 品质光晕（橙/红高级物资点发光更明显）
        ctx.save();
        if (c.quality >= 3) { ctx.shadowColor = qc; ctx.shadowBlur = 12; }
        ctx.globalAlpha = c.quality >= 3 ? 0.4 : 0.25;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r + 6, 0, Math.PI * 2);
        ctx.fillStyle = qc;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fillStyle = '#2a3a2f';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = qc;
        ctx.lineWidth = c.quality >= 3 ? 3 : 2;
        ctx.stroke();
        ctx.restore();
        UI.emoji(ctx, qIcons[c.quality || 0], c.x, c.y, c.r * 1.3);
        // 搜刮进度环
        if (c.progress > 0 && c.progress < 0.8) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, c.r + 6, -Math.PI / 2, -Math.PI / 2 + (c.progress / 0.8) * Math.PI * 2);
          ctx.strokeStyle = qc;
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      }
    }
    // 钥匙房（需钥匙开启）
    for (i = 0; i < this.keyRooms.length; i++) {
      var kr = this.keyRooms[i];
      if (kr.opened) {
        ctx.globalAlpha = 0.3;
        ctx.beginPath();
        ctx.arc(kr.x, kr.y, kr.r, 0, Math.PI * 2);
        ctx.fillStyle = '#333';
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        var ktc = CD.KEY_TIERS[kr.keyTier || 0].color;
        ctx.save();
        ctx.shadowColor = ktc;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(kr.x, kr.y, kr.r, 0, Math.PI * 2);
        ctx.fillStyle = '#3a2f2a';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = ktc;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
        UI.emoji(ctx, this.hasKey(kr.keyTier || 0) ? '🔓' : CD.KEY_TIERS[kr.keyTier || 0].icon, kr.x, kr.y, kr.r * 1.4);
        if (kr.progress > 0 && kr.progress < 0.8) {
          ctx.beginPath();
          ctx.arc(kr.x, kr.y, kr.r + 6, -Math.PI / 2, -Math.PI / 2 + (kr.progress / 0.8) * Math.PI * 2);
          ctx.strokeStyle = '#ff9800';
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      }
    }
    // 地面掉落物（靠近自动拾取）
    for (i = 0; i < this.groundLoot.length; i++) {
      var g = this.groundLoot[i];
      var bob = Math.sin(g.t * 5) * 3;
      var gcol, gico;
      if (g.kind === 'weapon') { gcol = CD.GEAR_TIERS[Math.min(4, g.tier - 1)].color; gico = CD.WEAPON_DEFS[g.defId].icon; }
      else if (g.kind === 'buff') { gcol = '#80d8ff'; gico = CD.BUFFS[g.bkey].icon; }
      else if (g.kind === 'gear') { gcol = CD.GEAR_TIERS[Math.min(4, g.tier - 1)].color; gico = (g.gearKind === 'armor' ? '🛡️' : g.gearKind === 'backpack' ? '🎒' : '🦺'); }
      else { gcol = '#ffd54f'; gico = this.findValuable(g.defId).icon || '💎'; }
      // 霓虹发光掉落物（放大，更醒目）
      ctx.save();
      ctx.shadowColor = gcol;
      ctx.shadowBlur = 12;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(g.x, g.y + bob, 18, 0, Math.PI * 2);
      ctx.fillStyle = gcol;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(g.x, g.y + bob, 14, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10,14,20,0.92)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = gcol;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
      UI.emoji(ctx, gico, g.x, g.y + bob - 1, 18);
    }
    // 敌人 / 弹道 / 玩家
    for (i = 0; i < w.enemies.length; i++) w.enemies[i].render(ctx);
    for (i = 0; i < w.projectiles.length; i++) w.projectiles[i].render(ctx);
    for (i = 0; i < w.turrets.length; i++) UI.emoji(ctx, '🗼', w.turrets[i].x, w.turrets[i].y, 22);
    // 战争迷雾：径向视野（玩家周围柔和渐暗）+ 未探索房间/门洞盖暗（不擦除内容）
    ctx.save();
    var pl = this.player;
    // 1. 径向视野圈（柔和渐暗）
    var fg = ctx.createRadialGradient(pl.x, pl.y, 120 * s, pl.x, pl.y, 520 * s);
    fg.addColorStop(0, 'rgba(4,7,11,0)');
    fg.addColorStop(1, 'rgba(4,7,11,0.55)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, this.mapW, this.mapH);
    // 2. 已探索门洞 key 集合（门洞被两侧房间共享，任一侧探索即视为可见）
    var revealedDoors = {};
    for (i = 0; i < this.rooms.length; i++) {
      if (!this.rooms[i].revealed) continue;
      for (var dj2 = 0; dj2 < this.rooms[i].doors.length; dj2++) {
        var dd2 = this.rooms[i].doors[dj2];
        revealedDoors[dd2.x + ',' + dd2.y] = true;
      }
    }
    // 3. 未探索房间完全盖暗（盖住里面的敌人/地面/墙）
    ctx.fillStyle = 'rgba(4,7,11,0.97)';
    for (i = 0; i < this.rooms.length; i++) {
      var fg2 = this.rooms[i];
      if (!fg2.revealed) ctx.fillRect(fg2.x, fg2.y, fg2.w, fg2.h);
    }
    // 4. 未探索门洞也盖暗（门洞在两个房间之间，不属于房间矩形）
    for (i = 0; i < this.rooms.length; i++) {
      for (var dj3 = 0; dj3 < this.rooms[i].doors.length; dj3++) {
        var dd3 = this.rooms[i].doors[dj3];
        if (!revealedDoors[dd3.x + ',' + dd3.y]) ctx.fillRect(dd3.x, dd3.y, dd3.w, dd3.h);
      }
    }
    // 5. 未探索房间轮廓线（导航感，不至于纯黑）
    ctx.strokeStyle = 'rgba(140,180,220,0.18)';
    ctx.lineWidth = 2;
    for (i = 0; i < this.rooms.length; i++) {
      var fg3 = this.rooms[i];
      if (!fg3.revealed) ctx.strokeRect(fg3.x, fg3.y, fg3.w, fg3.h);
    }
    ctx.restore();
    this.player.render(ctx);
  },

  renderHUD: function (ctx, s) {
    var plat = core.platform;
    var p = this.player;
    // 左上信息板（紧凑排版：地图/等级/任务/血条，互不重叠）
    UI.drawPanel(ctx, { x: 12 * s, y: 12 * s, w: 300 * s, h: 104 * s }, { fill: 'rgba(8,12,18,0.75)', radius: 10 });
    UI.drawText(ctx, this.mapDef.icon + this.mapDef.name + ' · ' + this.difficulty.icon + this.difficulty.name, 22 * s, 26 * s, { size: Math.round(14 * s), baseline: 'middle', color: UI.COLORS.accent });
    UI.drawText(ctx, '⬆' + this.level + ' ' + p.char.icon + p.char.name, 22 * s, 46 * s, { size: Math.round(13 * s), baseline: 'middle', color: UI.COLORS.text });
    UI.drawText(ctx, '危险度 ' + Math.floor(this.danger), 22 * s + 150 * s, 46 * s, { size: Math.round(13 * s), baseline: 'middle', color: this.danger > 2 ? UI.COLORS.danger : UI.COLORS.sub });
    if (this.mission) {
      var mtxt = '任务：' + this.mission.text;
      if (this.mission.type === 'collect') mtxt += '（' + this.mission.progress + '/3）';
      UI.drawText(ctx, (this.mission.done ? '✅ ' : '📋 ') + mtxt, 22 * s, 65 * s, { size: Math.round(12 * s), baseline: 'middle', color: this.mission.done ? UI.COLORS.good : UI.COLORS.accent });
    }
    var dispHp = p.displayHp == null ? p.hp : p.displayHp;
    UI.drawProgressBar(ctx, 22 * s, 82 * s, 190 * s, 12 * s, dispHp / p.maxHp, UI.COLORS.danger);
    UI.drawText(ctx, Math.ceil(dispHp) + '/' + p.maxHp, 222 * s, 88 * s, { size: Math.round(12 * s), baseline: 'middle', color: UI.COLORS.text });
    // 高危撤离倒计时（屏幕顶部中央，大字醒目，不与右上小地图冲突）
    if (this.evacuateTimer != null) {
      UI.drawText(ctx, '⚠ 高危！撤离 ' + Math.ceil(this.evacuateTimer) + 's', plat.width / 2, 120 * s, { size: Math.round(26 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.danger, stroke: 'rgba(0,0,0,0.7)', strokeWidth: 4 });
    }
    // 装备槽（护甲/背包/弹挂，信息板下方，点击换装）
    this.gearRects = [];
    var gearKinds = ['armor', 'backpack', 'rig'];
    var gearTier = [this.armorTier, this.backpackTier, this.rigTier];
    var gearIcons = ['🛡️', '🎒', '🦺'];
    var gearVals = [Math.round(this.player.gearReduction * 100) + '%', this.usedCapacity() + '/' + this.backpackCapacity, this.activeBuffCount() + '/' + this.maxBuffs];
    var gx2 = 12 * s;
    for (var gi = 0; gi < 3; gi++) {
      var gc2 = CD.GEAR_TIERS[Math.min(4, gearTier[gi] - 1)].color;
      var gr = { x: gx2, y: 122 * s, w: 64 * s, h: 26 * s, kind: gearKinds[gi] };
      this.gearRects.push(gr);
      UI.drawPanel(ctx, { x: gr.x, y: gr.y, w: gr.w, h: gr.h }, { border: gc2, fill: hexToRgba(gc2, 0.15), radius: 6 });
      UI.emoji(ctx, gearIcons[gi], gx2 + 15 * s, 135 * s, 12 * s);
      UI.drawText(ctx, gearVals[gi], gx2 + 32 * s, 135 * s, { size: Math.round(11 * s), baseline: 'middle', color: '#e8edf2' });
      gx2 += 68 * s;
    }
    // 背包（底部直接平铺栏位，点击装备/使用/丢弃）
    this.inventoryRects = [];
    var order = { weapon: 0, gear: 1, medical: 2, key: 3, item: 4 };
    var sortedInv = this.inventory.slice();
    sortedInv.sort(function (a, b) {
      var ca = order[itemCategory(a)] != null ? order[itemCategory(a)] : 4;
      var cb = order[itemCategory(b)] != null ? order[itemCategory(b)] : 4;
      if (ca !== cb) return ca - cb;
      return itemInfo(b).tier - itemInfo(a).tier;
    });
    var cellW = 52 * s, cellH = 52 * s, cellGap = 5 * s;
    var cx0 = 20 * s, cy0 = plat.height - 62 * s;
    for (var ii = 0; ii < sortedInv.length; ii++) {
      var it = sortedInv[ii];
      var info = itemInfo(it);
      var cx = cx0 + ii * (cellW + cellGap);
      var rect = { x: cx, y: cy0, w: cellW, h: cellH, idx: this.inventory.indexOf(it) };
      this.inventoryRects.push(rect);
      UI.drawPanel(ctx, rect, { border: info.color, glow: info.color, fill: hexToRgba(info.color, 0.18), radius: 8 });
      UI.emoji(ctx, info.icon, cx + cellW / 2, cy0 + 16 * s, 14 * s);
      UI.drawText(ctx, info.name, cx + cellW / 2, cy0 + 34 * s, { size: Math.round(8 * s), align: 'center', baseline: 'middle', color: '#e8edf2' });
      if (info.tier > 0) UI.drawText(ctx, CD.TIER_ROMAN[Math.min(4, info.tier - 1)], cx + 7 * s, cy0 + 8 * s, { size: Math.round(9 * s), baseline: 'middle', bold: true, color: info.color });
      if (it.count > 1) UI.drawText(ctx, '×' + it.count, cx + cellW - 6 * s, cy0 + 8 * s, { size: Math.round(9 * s), align: 'right', baseline: 'middle', color: '#e8edf2' });
    }
    UI.drawText(ctx, '背包 ' + this.usedCapacity() + '/' + this.backpackCapacity, 20 * s, plat.height - 6 * s, { size: Math.round(11 * s), baseline: 'middle', color: UI.COLORS.sub });
    // 暂停键（右上角最角上）
    UI.drawButton(ctx, this.pauseBtn, '⏸', { size: Math.round(15 * s), color: '#2b3340', radius: 8 });
    // 右上：金币 + 击杀 + 钥匙（左对齐排，避开暂停按钮和小地图）
    var rx = plat.width - 70 * s;
    UI.drawText(ctx, '🪙 ' + this.gold + '  ⚔ ' + this.run.kills, rx, 22 * s, { size: Math.round(16 * s), align: 'right', baseline: 'middle', color: UI.COLORS.text });
    var keyCount = 0;
    for (var ki = 0; ki < this.inventory.length; ki++) if (this.inventory[ki].type === 'key') keyCount += (this.inventory[ki].count || 1);
    if (keyCount > 0) UI.drawText(ctx, '🔑 ' + keyCount, rx, 48 * s, { size: Math.round(14 * s), align: 'right', baseline: 'middle', color: UI.COLORS.accent });
    // 撤离方向提示（指向最近的撤离点，箭头+距离）
    var ex = this.extractPoints[0], bestD = Infinity;
    for (var ei = 0; ei < this.extractPoints.length; ei++) {
      var ed = U.dist(this.extractPoints[ei].x, this.extractPoints[ei].y, p.x, p.y);
      if (ed < bestD) { bestD = ed; ex = this.extractPoints[ei]; }
    }
    var ang = Math.atan2(ex.y - p.y, ex.x - p.x);
    var dist = Math.round(bestD / 10) * 10;
    var ax = plat.width - 95 * s, ay = 224 * s;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(14 * s, 0);
    ctx.lineTo(-8 * s, -9 * s);
    ctx.lineTo(-8 * s, 9 * s);
    ctx.closePath();
    ctx.fillStyle = '#4fc3f7';
    ctx.fill();
    ctx.restore();
    UI.drawText(ctx, '撤离点 ' + dist + 'm', ax, ay + 20 * s, { size: Math.round(12 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    // 撤离读条
    if (this.extractProgress > 0) {
      UI.drawText(ctx, '撤离中 ' + Math.round(this.extractProgress / 3 * 100) + '%', plat.width / 2, plat.height * 0.4, { size: Math.round(24 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.good });
      UI.drawProgressBar(ctx, plat.width / 2 - 120 * s, plat.height * 0.45, 240 * s, 12 * s, this.extractProgress / 3, UI.COLORS.good);
    }
    // 武器栏 + 道具栏
    if (Input.isTouch()) {
      var dashReady = p.dashCd <= 0;
      UI.drawButton(ctx, this.dashBtn, '💨 冲刺', { size: Math.round(18 * s), color: dashReady ? UI.COLORS.primary : '#2b3340', disabled: !dashReady });
    }
    this.renderWeaponStrip(ctx, s);
    this.renderItemStrip(ctx, s);
    this.renderMinimap(ctx, s);
    // 移动摇杆（仅触屏；桌面用 WASD）
    var jv = Input.getJoystickVisual();
    if (jv) UI.drawJoystick(ctx, jv.cx, jv.cy, jv.dx, jv.dy, jv.radius);
  },

  // 医疗快捷栏（右侧，一键回血）
  renderMedQuick: function (ctx, s) {
    var plat = core.platform;
    this.medQuickRects = [];
    var medItems = [];
    for (var i = 0; i < this.inventory.length; i++) {
      if (this.inventory[i].type === 'medical') medItems.push({ item: this.inventory[i], idx: i });
    }
    if (medItems.length === 0) return;
    var mqX = plat.width - 54 * s, mqY = plat.height - 190 * s;
    UI.drawText(ctx, '医疗', mqX + 22 * s, mqY - 10 * s, { size: Math.round(11 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    for (var mi = 0; mi < Math.min(2, medItems.length); mi++) {
      var mit = medItems[mi].item;
      var md = this.findMedical(mit.defId);
      var by = mqY + mi * 52 * s;
      var mqr = { x: mqX, y: by, w: 44 * s, h: 44 * s, idx: medItems[mi].idx };
      this.medQuickRects.push(mqr);
      UI.drawPanel(ctx, mqr, { border: '#81c784', fill: 'rgba(15,20,28,0.75)', radius: 8 });
      UI.emoji(ctx, md.icon, mqX + 22 * s, by + 16 * s, 14 * s);
      UI.drawText(ctx, '×' + (mit.count || 1), mqX + 22 * s, by + 36 * s, { size: Math.round(10 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
    }
  },

  // 缩略小地图：房间 / Boss房 / 钥匙房 / 撤离点 / 自己位置
  renderMinimap: function (ctx, s) {
    var plat = core.platform;
    var mw = 170 * s, mh = 120 * s;
    var mx = plat.width - mw - 12 * s, my = 88 * s;
    var scale = Math.min(mw / this.mapW, mh / this.mapH);
    UI.drawPanel(ctx, { x: mx - 4 * s, y: my - 4 * s, w: mw + 8 * s, h: mh + 8 * s }, { fill: 'rgba(10,14,20,0.75)', radius: 8 });
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx, my, mw, mh);
    ctx.clip();
    ctx.translate(mx, my);
    ctx.scale(scale, scale);
    // 房间（已探索显示类型色，未探索灰色）
    ctx.lineWidth = 1.5 / scale;
    for (var i = 0; i < this.rooms.length; i++) {
      var rm = this.rooms[i];
      if (!rm.revealed) {
        ctx.strokeStyle = 'rgba(140,180,220,0.14)';
        ctx.strokeRect(rm.x, rm.y, rm.w, rm.h);
        continue;
      }
      var rc = 'rgba(140,180,220,0.22)'; // 普通房
      if (rm.type === 'boss') rc = 'rgba(255,80,80,0.55)';
      else if (rm.type === 'key') rc = 'rgba(255,152,0,0.45)';
      else if (rm.type === 'weapon') rc = 'rgba(79,195,247,0.45)';
      else if (rm.type === 'medical') rc = 'rgba(102,187,106,0.45)';
      else if (rm.type === 'elite') rc = 'rgba(186,104,200,0.45)';
      else if (rm.type === 'hidden') rc = 'rgba(255,200,80,0.45)';
      else if (rm.type === 'spawn') rc = 'rgba(67,160,71,0.35)';
      ctx.fillStyle = rc;
      ctx.fillRect(rm.x, rm.y, rm.w, rm.h);
      ctx.strokeStyle = 'rgba(140,180,220,0.2)';
      ctx.strokeRect(rm.x, rm.y, rm.w, rm.h);
    }
    // Boss 房（红）
    if (this.bossRoom) {
      var b = this.bossRoom;
      ctx.fillStyle = '#ef5350';
      ctx.fillRect(b.x + b.w / 2 - 4 / scale, b.y + b.h / 2 - 4 / scale, 8 / scale, 8 / scale);
    }
    // 钥匙房（橙）
    for (i = 0; i < this.keyRooms.length; i++) {
      var kr = this.keyRooms[i];
      if (kr.opened) continue;
      ctx.fillStyle = '#ff9800';
      ctx.fillRect(kr.x - 3 / scale, kr.y - 3 / scale, 6 / scale, 6 / scale);
    }
    // 撤离点（绿）
    for (i = 0; i < this.extractPoints.length; i++) {
      var e = this.extractPoints[i];
      ctx.fillStyle = '#43a047';
      ctx.beginPath();
      ctx.arc(e.x, e.y, 5 / scale, 0, Math.PI * 2);
      ctx.fill();
    }
    // 自己（白，带方向）
    var p = this.player;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4 / scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  },

  renderWeaponStrip: function (ctx, s) {
    this.weaponRects = [];   // 生效栏位
    this.reserveRects = [];  // 备选栏位（点击换到生效）
    var slotW = 56 * s, slotH = 64 * s, by = 154 * s;
    var x0 = 20 * s;
    // 生效栏位（3 个，同时自动开火）
    for (var i = 0; i < 3; i++) {
      var wp = i < this.player.weapons.length ? this.player.weapons[i] : null;
      var bx = x0;
      if (wp) {
        var def = CD.WEAPON_DEFS[wp.defId];
        var color = CD.RARITY[CD.TIER_ORDER[wp.tier - 1]].color;
        this.weaponRects.push({ x: bx, y: by, w: slotW, h: slotH, idx: i });
        UI.drawPanel(ctx, { x: bx, y: by, w: slotW, h: slotH }, { border: color, glow: color, fill: hexToRgba(color, 0.28), radius: 8 });
        UI.emoji(ctx, def.icon, bx + slotW / 2, by + 12 * s, 13 * s);
        UI.drawText(ctx, def.name, bx + slotW / 2, by + 28 * s, { size: Math.round(8 * s), align: 'center', baseline: 'middle', color: '#e8edf2' });
        UI.drawText(ctx, '生效', bx + slotW / 2, by + 43 * s, { size: Math.round(8 * s), align: 'center', baseline: 'middle', color: '#4fc3f7' });
        UI.drawText(ctx, CD.TIER_ROMAN[wp.tier - 1], bx + 7 * s, by + 8 * s, { size: Math.round(9 * s), baseline: 'middle', bold: true, color: color });
      } else {
        UI.drawPanel(ctx, { x: bx, y: by, w: slotW, h: slotH }, { border: 'rgba(255,255,255,0.08)', fill: 'rgba(10,14,20,0.35)', radius: 8 });
        UI.drawText(ctx, '空', bx + slotW / 2, by + slotH / 2, { size: Math.round(9 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      }
      x0 = bx + slotW + 6 * s;
    }
    // 备选栏位（N 个，不生效，点击换到生效栏位）
    var ry = by + slotH + 8 * s;
    var rx0 = 20 * s;
    var rslots = this.player.getReserveSlots();
    for (i = 0; i < rslots; i++) {
      var rw = i < this.player.reserve.length ? this.player.reserve[i] : null;
      var bx2 = rx0;
      if (rw) {
        var rdef = CD.WEAPON_DEFS[rw.defId];
        var rcolor = CD.RARITY[CD.TIER_ORDER[rw.tier - 1]].color;
        this.reserveRects.push({ x: bx2, y: ry, w: slotW, h: slotH, idx: i });
        UI.drawPanel(ctx, { x: bx2, y: ry, w: slotW, h: slotH }, { border: 'rgba(255,255,255,0.22)', fill: 'rgba(12,16,24,0.8)', radius: 8 });
        UI.emoji(ctx, rdef.icon, bx2 + slotW / 2, ry + 12 * s, 13 * s);
        UI.drawText(ctx, rdef.name, bx2 + slotW / 2, ry + 28 * s, { size: Math.round(8 * s), align: 'center', baseline: 'middle', color: '#8b949e' });
        UI.drawText(ctx, '备选·点换', bx2 + slotW / 2, ry + 43 * s, { size: Math.round(7 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
        UI.drawText(ctx, CD.TIER_ROMAN[rw.tier - 1], bx2 + 7 * s, ry + 8 * s, { size: Math.round(9 * s), baseline: 'middle', bold: true, color: rcolor });
      } else {
        UI.drawPanel(ctx, { x: bx2, y: ry, w: slotW, h: slotH }, { border: 'rgba(255,255,255,0.06)', fill: 'rgba(8,12,18,0.3)', radius: 8 });
      }
      rx0 = bx2 + slotW + 6 * s;
    }
  },

  renderItemStrip: function (ctx, s) {
    var plat = core.platform;
    var counts = {};
    var i;
    for (i = 0; i < this.player.items.length; i++) counts[this.player.items[i]] = (counts[this.player.items[i]] || 0) + 1;
    var itemIds = Object.keys(counts);
    var ix = 20 * s;
    for (i = 0; i < itemIds.length; i++) {
      var itemId = itemIds[i];
      var itDef = null;
      for (var k = 0; k < CD.ITEM_DEFS.length; k++) if (CD.ITEM_DEFS[k].id === itemId) itDef = CD.ITEM_DEFS[k];
      if (!itDef) continue;
      var icolor = CD.RARITY[itDef.rarity].color;
      var iw = 46 * s, ih = 46 * s, iy = plat.height - 66 * s;
      UI.drawPanel(ctx, { x: ix, y: iy, w: iw, h: ih }, { border: icolor, glow: icolor, fill: 'rgba(15,20,28,0.75)', radius: 8 });
      UI.emoji(ctx, itDef.icon, ix + iw / 2, iy + ih / 2 - 3 * s, 17 * s);
      if (counts[itemId] > 1) UI.drawText(ctx, 'x' + counts[itemId], ix + iw - 5 * s, iy + ih - 5 * s, { size: Math.round(11 * s), align: 'right', baseline: 'bottom', color: '#fff', bold: true });
      ix += iw + 6 * s;
    }
  }
};
