// scene-battle.js — 战斗场景（准备/战斗/商店/暂停 状态机）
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
var waveSys = require('./system-wave.js');
var shopSys = require('./system-shop.js');
var Particles = require('./particles.js');

var B = null; // 当前战斗实例（单例场景）
var MODS = ['fast', 'tank', 'regen', 'big'];

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

function randomSpawn(w) {
  var m = 40;
  var side = Math.floor(Math.random() * 4);
  if (side === 0) return { x: U.rand(0, w), y: -m };
  if (side === 1) return { x: U.rand(0, w), y: core.platform.height + m };
  if (side === 2) return { x: -m, y: U.rand(0, core.platform.height) };
  return { x: w + m, y: U.rand(0, core.platform.height) };
}

module.exports = {
  enter: function (data) {
    B = this;
    var plat = core.platform;
    var s = Input.getScale();
    this.mode = (data && data.mode) || 'normal';
    this.danger = core.state.danger != null ? core.state.danger : 0;
    this.diff = CD.dangerParams(this.danger);
    // 每日挑战：固定角色 + 规则
    this.dailyMod = null;
    var charId = core.state.characterId;
    if (this.mode === 'daily') {
      var daily = core.getDaily();
      charId = daily.charId;
      this.dailyMod = daily.mod;
    }
    this.gold = 0;
    this.wave = 0;
    this.phase = 'battle';
    this.paused = false;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.waveTimer = 0;
    this.bossRef = null;
    this.banner = null;
    this.msg = null;
    this.cards = [];
    this.locks = [false, false, false, false];
    this.rerollCount = 0;
    this.cardRects = [];
    this.sellRects = [];
    this.deathTimer = 0;
    this.combo = 0;
    this.lastKillTime = 0;
    this.noUpgradeWaves = 0;
    this.event = null;
    this.bombs = [];
    this.bombTimer = 1.2;
    this.run = {
      wave: 0, won: false, kills: 0, maxCombo: 0, goldEarned: 0,
      statusProcs: 0, maxWeapons: 0, danger: this.danger, mode: this.mode,
      newlyUnlocked: []
    };

    var self = this;
    this.player = playerMod.createPlayer(charId);
    this.player.autoFire = true; // 肉鸽模式：自动索敌开火
    this.player.x = plat.width / 2;
    this.player.y = plat.height / 2;
    this.player.onMerge = function (defId, newTier) {
      self.noUpgradeWaves = 0;
      Audio.sfx.merge();
      core.addHitStop(60);
      self.world.burst(self.player.x, self.player.y, CD.RARITY[CD.TIER_ORDER[newTier - 1]].color, 28, 240);
      self.world.addShake(5);
      self.showMsg('升级！' + CD.WEAPON_DEFS[defId].name + ' → ' + CD.TIER_ORDER[newTier - 1]);
    };

    this.world = {
      w: plat.width, h: plat.height,
      player: this.player,
      enemies: [], projectiles: [], turrets: [], pickups: [], slashes: [], obstacles: [],
      diff: this.diff,
      addProjectile: function (p) { if (this.projectiles.length < 160) this.projectiles.push(p); },
      addGold: function (x, y, amount) {
        var a = amount;
        if (self.player.char.passive === 'thief') a *= 2;
        if (self.event && self.event.goldMult) a *= self.event.goldMult;
        if (self.dailyMod && self.dailyMod.gold) a *= self.dailyMod.gold;
        this.pickups.push({ x: x, y: y, amount: a, t: 0 });
      },
      burst: function (x, y, color, n, spd) { Particles.addBurst(x, y, color, n, spd); },
      addDot: function (x, y, color, life, size) { Particles.addDot(x, y, color, life, size); },
      addText: function (x, y, text, color, size) { Particles.addText(x, y, text, color, size); },
      addShake: function (m) { Particles.addShake(m); },
      addRing: function (x, y, color, maxR, life) { Particles.addRing(x, y, color, maxR, life); },
      addDebris: function (x, y, color, n) { Particles.addDebris(x, y, color, n); },
      addGhost: function (x, y, color, size, life) { Particles.addGhost(x, y, color, size, life); },
      vibrate: function () { if (core.platform.vibrate) core.platform.vibrate(30); },
      spawnEnemy: function (tier, x, y) { this.enemies.push(enemyMod.createEnemy(tier, x, y, this.diff)); },
      addSlash: function (x, y, angle, range, arc) { this.slashes.push({ x: x, y: y, angle: angle, range: range, arc: arc, t: 0 }); },
      onEnemyKilled: function (e) {
        self.run.kills++;
        var now = self.player.time;
        if (now - self.lastKillTime < 1) self.combo++;
        else self.combo = 1;
        self.lastKillTime = now;
        if (self.combo > self.run.maxCombo) self.run.maxCombo = self.combo;
        var wtype = e.lastWtype || 'shot';
        var cb = self.combo >= 2 ? self.combo : 1;
        if (wtype === 'melee') Audio.sfx.killMelee(cb);
        else if (wtype === 'boom') Audio.sfx.killBoom(cb);
        else Audio.sfx.killShot(cb);
        if (self.combo >= 3) {
          Particles.addText(e.x, e.y - e.size - 14, self.combo + ' 连杀！', '#ffd54f', 16);
          core.addHitStop(30);
          self.world.addShake(3);
        }
        if (e.boss) {
          core.addHitStop(120);
          self.world.addShake(10);
        }
      },
      onStatus: function (type) { self.run.statusProcs++; }
    };
    this.player._world = this.world;

    // 地图障碍（本局固定，避开玩家出生点）
    this.generateObstacles(plat);

    // 初始武器
    for (var i = 0; i < CD.STARTING_WEAPONS.length; i++) {
      this.player.addWeapon(CD.STARTING_WEAPONS[i], 1);
    }
    // 工程师开局炮塔
    if (this.player.char.passive === 'engineer') {
      weaponMod.spawnTurret(this.world, this.player, { defId: 'turret', tier: 1 });
    }

    // 按钮布局
    this.pauseBtn = { x: plat.width - 64 * s, y: 16 * s, w: 48 * s, h: 48 * s };
    this.dashBtn = { x: plat.width - 180 * s, y: plat.height - 128 * s, w: 150 * s, h: 56 * s };
    this.layoutShop();

    // 键盘暂停键（P / Esc，仅网页版）
    if (core.platform.onPauseKey) {
      core.platform.onPauseKey(function () { if (B) B.togglePause(); });
    }

    this.startWave();
  },

  exit: function () { B = null; },

  layoutShop: function () {
    var plat = core.platform;
    var s = Input.getScale();
    var cw = plat.width * 0.21, ch = plat.height * 0.42;
    var gap = plat.width * 0.025;
    var totalW = 4 * cw + 3 * gap;
    var x0 = plat.width / 2 - totalW / 2;
    var y0 = plat.height * 0.18;
    this.cardRects = [];
    for (var i = 0; i < 4; i++) this.cardRects.push({ x: x0 + i * (cw + gap), y: y0, w: cw, h: ch });
    this.rerollBtn = { x: plat.width / 2 - 90 * s, y: y0 + ch + 18 * s, w: 180 * s, h: 48 * s };
    this.nextBtn = { x: plat.width - 190 * s, y: plat.height - 76 * s, w: 170 * s, h: 56 * s };
  },

  showMsg: function (text) { this.msg = { text: text, t: 1.4 }; },
  showBanner: function (text) { this.banner = { text: text, t: 2 }; },

  startWave: function () {
    this.wave++;
    if (this.wave > CD.WAVE.total && this.mode !== 'endless') { this.finish(true); return; }
    this.run.wave = this.wave;
    // 随机事件（非 Boss 波 30% 触发）
    this.event = null;
    this.bombs = [];
    this.bombTimer = 1.2;
    if (this.wave % 4 !== 0 && Math.random() < CD.EVENT_CHANCE) {
      this.event = U.choice(CD.EVENTS);
    }
    var countMult = this.event && this.event.enemyCount ? this.event.enemyCount : 1;
    var gen = waveSys.generateWave(this.wave, this.diff, countMult);
    this.spawnQueue = gen.tiers.slice();
    this.spawnTimer = 0.3;
    this.bossRef = null;
    this.waveTimer = gen.isBoss ? 0 : CD.WAVE.duration(this.wave);
    this.phase = 'battle';
    this.paused = false;
    Input.setJoystickEnabled(true);
    if (gen.isBoss) {
      this.showBanner('⚠ BOSS 来袭！');
      Audio.sfx.boss();
      var bp = randomSpawn(this.world.w);
      var boss = enemyMod.createEnemy(gen.bossTier, bp.x, bp.y, this.diff);
      boss.maxHp = Math.round(boss.maxHp * 3);
      boss.hp = boss.maxHp;
      boss.dmg = Math.round(boss.dmg * 1.5);
      boss.size *= 1.7;
      boss.boss = true;
      boss.gold = boss.gold * 5;
      this.world.enemies.push(boss);
      this.bossRef = boss;
    } else {
      this.showBanner('第 ' + this.wave + ' 波' + (this.event ? ' · ' + this.event.icon + ' ' + this.event.name : ''));
      Audio.sfx.wave();
    }
  },

  spawnWaveEnemy: function (tier, x, y) {
    var e = enemyMod.createEnemy(tier, x, y, this.diff);
    // 随机事件对敌人的影响
    if (this.event) {
      if (this.event.enemyStats) { e.maxHp = Math.round(e.maxHp * this.event.enemyStats); e.hp = e.maxHp; e.dmg = Math.round(e.dmg * this.event.enemyStats); }
      if (this.event.enemySpeed) e.speed *= this.event.enemySpeed;
    }
    // 每日挑战规则
    if (this.dailyMod) {
      if (this.dailyMod.enemyStats) { e.maxHp = Math.round(e.maxHp * this.dailyMod.enemyStats); e.hp = e.maxHp; e.dmg = Math.round(e.dmg * this.dailyMod.enemyStats); }
      if (this.dailyMod.enemySpeed) e.speed *= this.dailyMod.enemySpeed;
    }
    // 无尽模式：波次越深敌人越强
    if (this.mode === 'endless' && this.wave > CD.WAVE.total) {
      var endMult = 1 + (this.wave - CD.WAVE.total) * 0.08;
      e.maxHp = Math.round(e.maxHp * endMult);
      e.hp = e.maxHp;
      e.dmg = Math.round(e.dmg * endMult);
    }
    var modChance = Math.min(0.4, this.wave * 0.03);
    if (this.wave >= 4 && Math.random() < modChance) {
      var mod = U.choice(MODS);
      e.mod = mod;
      if (mod === 'fast') { e.speed *= 1.45; e.size *= 0.85; }
      else if (mod === 'tank') { e.maxHp = Math.round(e.maxHp * 1.8); e.hp = e.maxHp; e.size *= 1.2; }
      else if (mod === 'regen') { e.regen = Math.max(1, Math.round(e.maxHp * 0.02)); }
      else if (mod === 'big') { e.size *= 1.5; e.maxHp = Math.round(e.maxHp * 1.3); e.hp = e.maxHp; e.dmg = Math.round(e.dmg * 1.3); }
    }
    // 行为模板（按 tier 概率分配）
    if (this.wave >= 4) {
      if (tier === 3 && Math.random() < 0.3) e.behavior = 'charger';
      else if (tier === 4 && Math.random() < 0.3) e.behavior = 'circler';
      else if (tier >= 5 && Math.random() < 0.25) e.behavior = 'exploder';
    }
    this.world.enemies.push(e);
  },

  generateObstacles: function (plat) {
    var s = Input.getScale();
    var r = CD.OBSTACLE_R * s;
    this.world.obstacles = [];
    var tries = 0;
    while (this.world.obstacles.length < CD.OBSTACLE_COUNT && tries < 100) {
      tries++;
      var ox = U.rand(plat.width * 0.18, plat.width * 0.82);
      var oy = U.rand(plat.height * 0.2, plat.height * 0.8);
      if (U.dist(ox, oy, plat.width / 2, plat.height / 2) < 140) continue;
      var ok = true;
      for (var i = 0; i < this.world.obstacles.length; i++) {
        if (U.dist(ox, oy, this.world.obstacles[i].x, this.world.obstacles[i].y) < r * 3) { ok = false; break; }
      }
      if (ok) this.world.obstacles.push({ x: ox, y: oy, r: r });
    }
  },

  togglePause: function () {
    if (this.phase !== 'battle') return;
    this.paused = !this.paused;
    Input.setJoystickEnabled(!this.paused);
    Audio.sfx.hit();
  },

  update: function (dt) {
    var taps = Input.drainTaps();
    if (taps.length) Audio.unlock();
    var s = Input.getScale();
    if (this.phase === 'shop') { this.updateShop(taps); return; }
    // 战斗阶段
    for (var i = 0; i < taps.length; i++) {
      if (inRect(taps[i], this.pauseBtn)) this.togglePause();
      else if (inRect(taps[i], this.dashBtn)) Input.requestDash();
    }
    if (this.paused) {
      // 暂停浮层按钮
      var resumeBtn = { x: core.platform.width / 2 - 110 * s, y: core.platform.height * 0.5, w: 220 * s, h: 52 * s };
      var quitBtn = { x: core.platform.width / 2 - 110 * s, y: core.platform.height * 0.5 + 66 * s, w: 220 * s, h: 52 * s };
      for (i = 0; i < taps.length; i++) {
        if (inRect(taps[i], resumeBtn)) this.togglePause();
        if (inRect(taps[i], quitBtn)) { core.setScene('menu'); return; }
      }
      return;
    }
    this.updateBattle(dt);
  },

  updateBattle: function (dt) {
    var w = this.world;
    var s = Input.getScale();
    // 生成敌人
    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = 0.4;
        var n = Math.min(2, this.spawnQueue.length);
        for (var i = 0; i < n; i++) {
          var tier = this.spawnQueue.shift();
          var sp = randomSpawn(w.w);
          this.spawnWaveEnemy(tier, sp.x, sp.y);
        }
      }
    }
    // 非 Boss 波计时
    if (!this.bossRef && this.waveTimer > 0) {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0 && this.spawnQueue.length > 0) {
        // 时间到，剩余敌人一次性生成
        while (this.spawnQueue.length) {
          var t2 = this.spawnQueue.shift();
          var p2 = randomSpawn(w.w);
          this.spawnWaveEnemy(t2, p2.x, p2.y);
        }
      }
    }
    // 玩家
    var move = Input.getMoveVector();
    if (Input.consumeDash()) {
      var dd = (move.x === 0 && move.y === 0) ? this.player.facing : move;
      if (this.player.tryDash(dd)) {
        this.world.addRing(this.player.x, this.player.y, '#ffffff', 34, 0.28);
        this.world.addShake(1.5);
        Audio.sfx.dash();
      }
    }
    this.player.update(dt, move, w);
    // 炮塔
    weaponMod.updateTurrets(w, dt);
    // 敌人
    for (var i2 = 0; i2 < w.enemies.length; i2++) w.enemies[i2].update(dt, w);
    w.enemies = w.enemies.filter(function (e) { return !e.dead; });
    // Boss 狂暴
    if (this.bossRef && !this.bossRef.dead && !this.bossRef.enraged && this.bossRef.hp < this.bossRef.maxHp * 0.5) {
      this.bossRef.enraged = true;
      this.bossRef.speed *= 1.3;
      this.bossRef.rangedCd = 0.6;
      this.world.addShake(8);
      this.world.burst(this.bossRef.x, this.bossRef.y, '#ef5350', 30, 260);
      this.showMsg('BOSS 狂暴！');
      Audio.sfx.boss();
    }
    // 弹道
    for (var j = 0; j < w.projectiles.length; j++) w.projectiles[j].update(dt, w);
    w.projectiles = w.projectiles.filter(function (p) { return p.alive; });
    // 拾取
    this.updatePickups(dt);
    // 随机事件：治愈 / 炸弹雨
    if (this.event && this.event.heal) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.event.heal * dt);
    }
    if (this.event && this.event.bombs) this.updateBombs(dt);
    // 挥砍特效
    for (j = 0; j < w.slashes.length; j++) w.slashes[j].t += dt;
    w.slashes = w.slashes.filter(function (sl) { return sl.t < 0.15; });
    // banner/msg
    if (this.banner) { this.banner.t -= dt; if (this.banner.t <= 0) this.banner = null; }
    if (this.msg) { this.msg.t -= dt; if (this.msg.t <= 0) this.msg = null; }
    // 死亡
    if (!this.player.alive) {
      this.deathTimer += dt;
      if (this.deathTimer > 1.2) { this.finish(false); }
      return;
    }
    // 波次结束判定
    if (this.spawnQueue.length === 0 && w.enemies.length === 0) {
      this.waveClear();
    }
  },

  updatePickups: function (dt) {
    var w = this.world;
    var pr = this.player.stats.pickup;
    for (var i = w.pickups.length - 1; i >= 0; i--) {
      var p = w.pickups[i];
      p.t += dt;
      var d = U.dist(p.x, p.y, this.player.x, this.player.y);
      if (d < pr) {
        var v = U.norm(this.player.x - p.x, this.player.y - p.y);
        p.x += v.x * 600 * dt;
        p.y += v.y * 600 * dt;
        if (d < 20) {
          this.gold += p.amount;
          this.run.goldEarned += p.amount;
          Audio.sfx.pickup();
          w.pickups.splice(i, 1);
        }
      }
    }
  },

  updateBombs: function (dt) {
    var w = this.world;
    var pl = this.player;
    // 周期生成炸弹
    this.bombTimer -= dt;
    if (this.bombTimer <= 0) {
      this.bombTimer = 1.4;
      this.bombs.push({ x: U.rand(w.w * 0.15, w.w * 0.85), y: U.rand(w.h * 0.15, w.h * 0.85), t: 0, warn: 0.8, boom: false });
    }
    // 更新炸弹
    for (var i = this.bombs.length - 1; i >= 0; i--) {
      var b = this.bombs[i];
      b.t += dt;
      if (!b.boom && b.t >= b.warn) {
        // 爆炸
        b.boom = true;
        b.t = 0;
        w.addRing(b.x, b.y, '#ff5722', 64, 0.35);
        w.addShake(4);
        w.burst(b.x, b.y, '#ff7043', 16, 240);
        Audio.sfx.killBoom(1);
        if (U.dist(b.x, b.y, pl.x, pl.y) < 64 + CD.PLAYER_SIZE) pl.takeDamage(12, null);
        for (var j = 0; j < w.enemies.length; j++) {
          var e = w.enemies[j];
          if (!e.dead && U.dist(b.x, b.y, e.x, e.y) < 64 + e.size) {
            e.takeHit(25, { wtype: 'boom' }, w);
          }
        }
      }
      if (b.boom && b.t >= 0.2) this.bombs.splice(i, 1);
    }
  },

  waveClear: function () {
    var bonus = CD.WAVE.bonus(this.wave) * this.diff.gold;
    var harvest = this.player.stats.harvest || 0;
    var total = Math.round(bonus) + harvest;
    this.gold += total;
    this.run.goldEarned += total;
    this.noUpgradeWaves++;
    this.player.onWaveEnd();
    if (this.player.weapons.length > this.run.maxWeapons) this.run.maxWeapons = this.player.weapons.length;
    if (this.wave >= CD.WAVE.total && this.mode !== 'endless') { this.finish(true); return; }
    this.openShop();
  },

  openShop: function () {
    this.phase = 'shop';
    Input.setJoystickEnabled(false);
    this.cards = shopSys.generateCards(this.wave, this.player.stats.luck, this.player, this.noUpgradeWaves);
    this.locks = [false, false, false, false];
    this.rerollCount = 0;
    this.showBanner('商店');
    Audio.sfx.buy();
  },

  updateShop: function (taps) {
    var s = Input.getScale();
    for (var i = 0; i < taps.length; i++) {
      var t = taps[i];
      if (inRect(t, this.nextBtn)) {
        Audio.sfx.wave();
        this.startWave();
        return;
      }
      if (inRect(t, this.rerollBtn)) {
        this.reroll();
        continue;
      }
      for (var j = 0; j < this.cardRects.length; j++) {
        var r = this.cardRects[j];
        if (!this.cards[j]) continue;
        // 锁定按钮（右上角）
        var lockBtn = { x: r.x + r.w - 34 * s, y: r.y + 6 * s, w: 28 * s, h: 28 * s };
        if (inRect(t, lockBtn)) { this.locks[j] = !this.locks[j]; Audio.sfx.hit(); continue; }
        if (inRect(t, r)) { this.buyCard(j); continue; }
      }
      for (j = 0; j < this.sellRects.length; j++) {
        if (inRect(t, this.sellRects[j])) { this.sellAt(j); continue; }
      }
    }
  },

  reroll: function () {
    var cost = CD.SHOP.rerollBase + Math.max(0, this.rerollCount - 1) * 2;
    if (this.gold < cost) { this.showMsg(CT.notEnoughGold); return; }
    this.gold -= cost;
    this.rerollCount++;
    var fresh = shopSys.generateCards(this.wave, this.player.stats.luck);
    for (var i = 0; i < this.cards.length; i++) {
      if (this.locks[i]) continue;
      this.cards[i] = fresh[i];
    }
    Audio.sfx.buy();
  },

  buyCard: function (i) {
    var card = this.cards[i];
    if (!card) return;
    if (this.gold < card.price) { this.showMsg(CT.notEnoughGold); return; }
    var ok = false;
    if (card.type === 'weapon') {
      ok = this.player.addWeapon(card.defId, card.tier);
      if (!ok) this.showMsg(CT.weaponFull);
    } else {
      ok = this.player.addItem(card.itemId);
      if (!ok) this.showMsg(CT.itemFull);
    }
    if (ok) {
      this.gold -= card.price;
      this.cards[i] = null;
      Audio.sfx.buy();
      if (this.player.weapons.length > this.run.maxWeapons) this.run.maxWeapons = this.player.weapons.length;
    }
  },

  buildSellList: function () {
    var list = [];
    var s = Input.getScale();
    var x = 20 * s, y = core.platform.height - 96 * s;
    var bw = 68 * s, gap = 8 * s;
    var self = this;
    this.player.weapons.forEach(function (w) {
      list.push({ kind: 'weapon', w: w, count: 1, x: x, y: y, wpx: bw, hpx: bw });
      x += bw + gap;
    });
    // 道具合并同类，显示数量
    var counts = {};
    this.player.items.forEach(function (id) { counts[id] = (counts[id] || 0) + 1; });
    Object.keys(counts).forEach(function (id) {
      list.push({ kind: 'item', id: id, count: counts[id], x: x, y: y, wpx: bw, hpx: bw });
      x += bw + gap;
    });
    return list;
  },

  sellAt: function (i) {
    var entry = this.sellList[i];
    if (!entry) return;
    if (entry.kind === 'weapon') {
      var idx = this.player.weapons.indexOf(entry.w);
      if (idx === -1) return;
      var rarity = CD.TIER_ORDER[entry.w.tier - 1];
      var refund = Math.round(shopSys.priceOf(rarity, this.wave) * 0.5);
      this.player.weapons.splice(idx, 1);
      this.gold += refund;
    } else {
      var idx2 = this.player.items.indexOf(entry.id);
      if (idx2 === -1) return;
      var itemDef = null;
      for (var k = 0; k < CD.ITEM_DEFS.length; k++) if (CD.ITEM_DEFS[k].id === entry.id) itemDef = CD.ITEM_DEFS[k];
      if (!itemDef) return;
      var refund2 = Math.round(shopSys.priceOf(itemDef.rarity, this.wave) * 0.5);
      this.player.items.splice(idx2, 1);
      this.player.refreshStats();
      this.gold += refund2;
    }
    Audio.sfx.pickup();
  },

  finish: function (won) {
    this.run.won = won;
    this.run.wave = (won && this.mode !== 'endless') ? CD.WAVE.total : this.wave;
    if (won) Audio.sfx.win(); else Audio.sfx.lose();
    // 通关解锁无尽模式
    if (won) core.state.endlessUnlocked = true;
    // 更新最佳记录
    if (this.mode === 'endless') {
      if (this.run.wave > core.state.best.endlessWave) core.state.best.endlessWave = this.run.wave;
    } else if (this.mode === 'daily') {
      if (this.run.wave > core.state.best.dailyWave) core.state.best.dailyWave = this.run.wave;
    } else {
      if (this.run.wave > core.state.best.wave) core.state.best.wave = this.run.wave;
    }
    if (this.run.kills > core.state.best.kills) core.state.best.kills = this.run.kills;
    this.run.newlyUnlocked = core.evaluateUnlocks(this.run);
    this.run.metaEarned = core.awardMeta(this.run);
    // 每日挑战：完成即得「今日收藏」
    if (this.mode === 'daily') {
      var colId = core.getDailyCollectible();
      core.recordCodex('collectibles', colId, 1);
      this.run.dailyCollectible = colId;
    }
    core.save();
    core.setScene('result', { won: won, stats: this.run });
  },

  render: function (ctx) {
    var w = core.platform;
    var s = Input.getScale();
    // 波次氛围（背景压暗 / Boss 红光）
    Particles.setMood(this.wave / CD.WAVE.total, this.phase === 'battle' && !!this.bossRef);
    // 实体
    this.renderWorld(ctx);
    // 世界特效（粒子/飘字/冲击环，在实体之上）
    Particles.renderFx(ctx);
    // 迷雾事件：视野受限
    if (this.event && this.event.fog && this.phase === 'battle') {
      var pl = this.player;
      var fg = ctx.createRadialGradient(pl.x, pl.y, 90 * s, pl.x, pl.y, 340 * s);
      fg.addColorStop(0, 'rgba(200,210,220,0)');
      fg.addColorStop(1, 'rgba(200,210,220,0.82)');
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, w.width, w.height);
    }
    // HUD
    this.renderHUD(ctx);
    // 商店 / 暂停（遮罩层）
    if (this.phase === 'shop') this.renderShop(ctx);
    if (this.paused) this.renderPause(ctx);
    // 横幅 / 消息（画在最上层，避免被商店遮罩盖住）
    if (this.banner) {
      UI.drawText(ctx, this.banner.text, w.width / 2, w.height * 0.3, { size: Math.round(40 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.accent });
    }
    if (this.msg) {
      UI.drawText(ctx, this.msg.text, w.width / 2, w.height * 0.6, { size: Math.round(22 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.danger });
    }
    // 摇杆
    var jv = Input.getJoystickVisual();
    if (jv) UI.drawJoystick(ctx, jv.cx, jv.cy, jv.dx, jv.dy, jv.radius);
  },

  renderWorld: function (ctx) {
    var w = this.world;
    var i;
    // 地图障碍（暗色立柱）
    for (i = 0; i < w.obstacles.length; i++) {
      var ob = w.obstacles[i];
      ctx.save();
      ctx.beginPath();
      ctx.arc(ob.x, ob.y, ob.r, 0, Math.PI * 2);
      ctx.fillStyle = '#202a36';
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,160,200,0.25)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    // 炸弹
    for (i = 0; i < this.bombs.length; i++) {
      var b = this.bombs[i];
      ctx.save();
      if (!b.boom) {
        // 预警圈
        ctx.globalAlpha = 0.3 + 0.4 * (b.t / b.warn);
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 18 + b.t * 20, 0, Math.PI * 2);
        ctx.stroke();
        UI.emoji(ctx, '💣', b.x, b.y, 16);
      } else {
        ctx.globalAlpha = 1 - b.t / 0.2;
        ctx.fillStyle = '#ff7043';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 40, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // 金币（脉冲 + 旋转）
    for (i = 0; i < w.pickups.length; i++) {
      var p = w.pickups[i];
      var sway = Math.sin(p.t * 6) * 0.35;
      var ry = 5 * (0.5 + 0.5 * Math.abs(Math.cos(p.t * 4)));
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 5, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd54f';
      ctx.fill();
      ctx.strokeStyle = '#b8860b';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 0.3 + sway * 0.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd54f';
      ctx.fill();
      ctx.restore();
    }
    // 炮塔（旋转炮管）
    for (i = 0; i < w.turrets.length; i++) {
      var t = w.turrets[i];
      var recoil = t.recoil > 0 ? t.recoil * 30 : 0;
      ctx.save();
      ctx.beginPath();
      ctx.arc(t.x, t.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = '#455a64';
      ctx.fill();
      ctx.strokeStyle = '#263238';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.angle);
      ctx.fillStyle = '#37474f';
      ctx.fillRect(-recoil, -3, 16, 6);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(t.x, t.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffb300';
      ctx.fill();
    }
    for (i = 0; i < w.enemies.length; i++) w.enemies[i].render(ctx);
    for (i = 0; i < w.projectiles.length; i++) w.projectiles[i].render(ctx);
    // 挥砍特效（扇形扫过动画）
    for (i = 0; i < w.slashes.length; i++) {
      var sl = w.slashes[i];
      var prog = Math.min(1, sl.t / 0.15);
      var half = sl.arc * Math.PI / 360 * prog;
      var fade = 1 - sl.t / 0.15;
      ctx.save();
      ctx.globalAlpha = fade * 0.55;
      var grad = ctx.createRadialGradient(sl.x, sl.y, 0, sl.x, sl.y, sl.range);
      grad.addColorStop(0, 'rgba(255,255,255,0.9)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sl.x, sl.y);
      ctx.arc(sl.x, sl.y, sl.range, sl.angle - half, sl.angle + half);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    this.player.render(ctx);
  },

  renderHUD: function (ctx) {
    var plat = core.platform;
    var s = Input.getScale();
    var p = this.player;
    // 左上：角色 + 波次 + 每日规则
    UI.drawText(ctx, p.char.icon + ' ' + p.char.name, 20 * s, 24 * s, { size: Math.round(18 * s), color: UI.COLORS.text });
    var waveLabel = this.mode === 'endless' ? '无尽 第 ' + this.wave + ' 波' : CT.wave(this.wave, CD.WAVE.total);
    UI.drawText(ctx, waveLabel, 20 * s, 50 * s, { size: Math.round(16 * s), color: UI.COLORS.sub });
    if (this.mode === 'daily' && this.dailyMod) {
      UI.drawText(ctx, '📅 ' + this.dailyMod.name + '：' + this.dailyMod.desc, 20 * s, 74 * s, { size: Math.round(12 * s), color: UI.COLORS.accent });
    }
    // 血量条
    var dispHp = p.displayHp == null ? p.hp : p.displayHp;
    UI.drawProgressBar(ctx, 20 * s, 60 * s, 160 * s, 12 * s, dispHp / p.maxHp, UI.COLORS.danger);
    UI.drawText(ctx, Math.ceil(dispHp) + '/' + p.maxHp, 186 * s, 66 * s, { size: Math.round(12 * s), color: UI.COLORS.text });
    // 属性面板
    var st = p.stats;
    var line1 = '⚔' + Math.round((1 + (st.damageMult || 0)) * 100) + '%  ⚡' + (st.atkSpeed || 1).toFixed(2) + '  🎯' + Math.round((st.critRate || 0) * 100) + '%';
    var armorPct = Math.round((st.armor || 0) / ((st.armor || 0) + CD.ARMOR_K) * 100);
    var line2 = '👟' + Math.round(st.speed) + '  🛡' + armorPct + '%  🩸' + Math.round((st.lifesteal || 0) * 100) + '%  🌾' + (st.harvest || 0);
    UI.drawPanel(ctx, { x: 14 * s, y: 80 * s, w: 250 * s, h: 52 * s }, { fill: 'rgba(15,20,28,0.6)', radius: 8 });
    UI.drawText(ctx, line1, 22 * s, 98 * s, { size: Math.round(12 * s), color: UI.COLORS.text });
    UI.drawText(ctx, line2, 22 * s, 120 * s, { size: Math.round(12 * s), color: UI.COLORS.text });
    // 顶中：波次计时 / Boss 血条
    if (this.bossRef && !this.bossRef.dead) {
      UI.drawText(ctx, 'BOSS', plat.width / 2, 20 * s, { size: Math.round(16 * s), align: 'center', color: UI.COLORS.accent, bold: true });
      UI.drawProgressBar(ctx, plat.width / 2 - 120 * s, 28 * s, 240 * s, 10 * s, this.bossRef.hp / this.bossRef.maxHp, UI.COLORS.accent);
    } else if (!this.bossRef) {
      var ratio = this.waveTimer / CD.WAVE.duration(this.wave);
      UI.drawProgressBar(ctx, plat.width / 2 - 120 * s, 28 * s, 240 * s, 10 * s, ratio, UI.COLORS.primaryLight);
    }
    // 右上：金币 + 暂停
    UI.drawText(ctx, '🪙 ' + this.gold, plat.width - 140 * s, 40 * s, { size: Math.round(20 * s), align: 'right', color: UI.COLORS.text });
    if (this.phase === 'battle') {
      UI.drawPanel(ctx, this.pauseBtn, { fill: '#2b3340', border: UI.COLORS.border });
      UI.drawText(ctx, '⏸', this.pauseBtn.x + this.pauseBtn.w / 2, this.pauseBtn.y + this.pauseBtn.h / 2, { size: Math.round(22 * s), align: 'center', baseline: 'middle' });
    }
    // 冲刺按钮 / 武器栏 / 道具栏（仅战斗阶段显示，商店用出售栏替代）
    if (this.phase === 'battle') {
      if (Input.isTouch()) {
        var dashReady = this.player.dashCd <= 0;
        UI.drawButton(ctx, this.dashBtn, '💨 冲刺', { size: Math.round(18 * s), color: dashReady ? UI.COLORS.primary : '#2b3340', disabled: !dashReady });
      } else {
        // 键盘提示（桌面网页）
        UI.drawText(ctx, '空格 / Shift 冲刺', plat.width - 105 * s, plat.height - 100 * s, { size: Math.round(12 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      }
      this.renderWeaponStrip(ctx, s);
      this.renderItemStrip(ctx, s);
    }
  },

  renderWeaponStrip: function (ctx, s) {
    var plat = core.platform;
    var x0 = plat.width - 18 * s;
    var i;
    var slotW = 56 * s, slotH = 66 * s;
    for (i = 0; i < CD.SHOP.maxWeapons; i++) {
      var wp = i < this.player.weapons.length ? this.player.weapons[i] : null;
      var bx = x0 - slotW, by = plat.height - 74 * s;
      if (wp) {
        var def = CD.WEAPON_DEFS[wp.defId];
        var color = CD.RARITY[CD.TIER_ORDER[wp.tier - 1]].color;
        var roman = CD.TIER_ROMAN[wp.tier - 1];
        var typeName = CD.WEAPON_TYPE_NAME[def.type] || '';
        UI.drawPanel(ctx, { x: bx, y: by, w: slotW, h: slotH }, { border: color, glow: color, fill: 'rgba(15,20,28,0.85)', radius: 8 });
        UI.emoji(ctx, def.icon, bx + slotW / 2, by + 18 * s, 18 * s);
        UI.drawText(ctx, roman, bx + slotW / 2, by + 38 * s, { size: Math.round(13 * s), align: 'center', baseline: 'middle', bold: true, color: color });
        UI.drawText(ctx, typeName, bx + slotW / 2, by + 53 * s, { size: Math.round(10 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      } else {
        UI.drawPanel(ctx, { x: bx, y: by, w: slotW, h: slotH }, { border: 'rgba(255,255,255,0.08)', fill: 'rgba(10,14,20,0.35)', radius: 8 });
        UI.drawText(ctx, '＋', bx + slotW / 2, by + slotH / 2, { size: Math.round(18 * s), align: 'center', baseline: 'middle', color: 'rgba(255,255,255,0.18)' });
      }
      x0 = bx - 6 * s;
    }
  },

  renderItemStrip: function (ctx, s) {
    var plat = core.platform;
    // 左下：已装备道具（品质色 + 数量叠加）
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
      var iw = 46 * s, ih = 46 * s;
      var iy = plat.height - 66 * s;
      UI.drawPanel(ctx, { x: ix, y: iy, w: iw, h: ih }, { border: icolor, glow: icolor, fill: 'rgba(15,20,28,0.75)', radius: 8 });
      UI.emoji(ctx, itDef.icon, ix + iw / 2, iy + ih / 2 - 3 * s, 17 * s);
      if (counts[itemId] > 1) {
        UI.drawText(ctx, 'x' + counts[itemId], ix + iw - 5 * s, iy + ih - 5 * s, { size: Math.round(11 * s), align: 'right', baseline: 'bottom', color: '#fff', bold: true });
      }
      ix += iw + 6 * s;
    }
  },

  renderShop: function (ctx) {
    var plat = core.platform;
    var s = Input.getScale();
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, plat.width, plat.height);
    ctx.restore();
    UI.drawText(ctx, CT.shop, plat.width / 2, plat.height * 0.08, { size: Math.round(34 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    var i;
    for (i = 0; i < this.cardRects.length; i++) {
      var r = this.cardRects[i];
      var card = this.cards[i];
      UI.drawPanel(ctx, r, { border: card ? UI.COLORS.border : 'rgba(255,255,255,0.05)' });
      if (!card) continue;
      var color = CD.RARITY[card.rarity].color;
      var qname = CD.RARITY[card.rarity].name;
      var icon, name, sub, upgrade = false;
      if (card.type === 'weapon') {
        var def = CD.WEAPON_DEFS[card.defId];
        icon = def.icon; name = def.name;
        upgrade = this.player.weapons.some(function (w) { return w.defId === card.defId && w.tier === card.tier; });
        var typeName = CD.WEAPON_TYPE_NAME[def.type] || '';
        sub = typeName + ' · ' + CD.TIER_ROMAN[card.tier - 1] + ' 级';
      } else {
        var it = null;
        for (var k = 0; k < CD.ITEM_DEFS.length; k++) if (CD.ITEM_DEFS[k].id === card.itemId) it = CD.ITEM_DEFS[k];
        icon = it ? it.icon : '?'; name = it ? it.name : '?'; sub = it && it.desc ? it.desc : '';
      }
      UI.drawPanel(ctx, { x: r.x + 6, y: r.y + 6, w: r.w - 12, h: r.h - 12 }, { border: color, glow: color, fill: '#1a212c', radius: 8 });
      UI.emoji(ctx, icon, r.x + r.w / 2, r.y + r.h * 0.2, Math.round(28 * s));
      UI.drawText(ctx, name, r.x + r.w / 2, r.y + r.h * 0.42, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text, bold: true });
      UI.drawText(ctx, qname, r.x + r.w / 2, r.y + r.h * 0.56, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: color, bold: true });
      UI.drawText(ctx, sub, r.x + r.w / 2, r.y + r.h * 0.71, { size: Math.round(11 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      if (upgrade) {
        var badgeW = 64 * s, badgeH = 24 * s;
        UI.drawPanel(ctx, { x: r.x + 10, y: r.y + 10, w: badgeW, h: badgeH }, { border: '#43a047', glow: '#43a047', fill: 'rgba(67,160,71,0.3)', radius: 6 });
        UI.drawText(ctx, '↑ 升级', r.x + 10 + badgeW / 2, r.y + 10 + badgeH / 2, { size: Math.round(12 * s), align: 'center', baseline: 'middle', color: '#81c784', bold: true });
      }
      UI.drawText(ctx, '🪙' + card.price, r.x + r.w / 2, r.y + r.h * 0.86, { size: Math.round(16 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
      // 锁定按钮
      var lockBtn = { x: r.x + r.w - 34 * s, y: r.y + 10 * s, w: 26 * s, h: 26 * s };
      UI.drawPanel(ctx, lockBtn, { border: this.locks[i] ? UI.COLORS.accent : UI.COLORS.border, fill: this.locks[i] ? 'rgba(255,152,0,0.3)' : 'rgba(0,0,0,0.4)', radius: 6 });
      UI.drawText(ctx, '🔒', lockBtn.x + lockBtn.w / 2, lockBtn.y + lockBtn.h / 2, { size: Math.round(14 * s), align: 'center', baseline: 'middle' });
    }
    // 刷新
    var rerollCost = CD.SHOP.rerollBase + Math.max(0, this.rerollCount - 1) * 2;
    UI.drawButton(ctx, this.rerollBtn, CT.reroll + ' 🪙' + rerollCost, { size: Math.round(16 * s), color: '#2b3340' });
    // 下一波
    UI.drawButton(ctx, this.nextBtn, CT.nextWave, { size: Math.round(18 * s), color: UI.COLORS.primary });
    // 出售栏
    this.sellList = this.buildSellList();
    this.sellRects = [];
    UI.drawText(ctx, CT.sell + '（点击出售，返还 50%）', 20 * s, core.platform.height - 108 * s, { size: Math.round(13 * s), color: UI.COLORS.sub });
    for (i = 0; i < this.sellList.length; i++) {
      var e = this.sellList[i];
      this.sellRects.push({ x: e.x, y: e.y, w: e.wpx, h: e.hpx });
      var eicon, ecolor, elabel;
      if (e.kind === 'weapon') {
        eicon = CD.WEAPON_DEFS[e.w.defId].icon;
        ecolor = CD.RARITY[CD.TIER_ORDER[e.w.tier - 1]].color;
        elabel = CD.WEAPON_DEFS[e.w.defId].name + ' ' + CD.TIER_ROMAN[e.w.tier - 1];
      } else {
        var it2 = null;
        for (var k2 = 0; k2 < CD.ITEM_DEFS.length; k2++) if (CD.ITEM_DEFS[k2].id === e.id) it2 = CD.ITEM_DEFS[k2];
        eicon = it2 ? it2.icon : '?';
        ecolor = it2 ? CD.RARITY[it2.rarity].color : UI.COLORS.border;
        elabel = it2 ? it2.name : '?';
        if (e.count > 1) elabel += ' x' + e.count;
      }
      UI.drawPanel(ctx, { x: e.x, y: e.y, w: e.wpx, h: e.hpx }, { border: ecolor, glow: ecolor, fill: 'rgba(15,20,28,0.85)', radius: 8 });
      UI.emoji(ctx, eicon, e.x + e.wpx / 2, e.y + e.hpx * 0.38, 17 * s);
      UI.drawText(ctx, elabel, e.x + e.wpx / 2, e.y + e.hpx * 0.78, { size: Math.round(10 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    }
  },

  renderPause: function (ctx) {
    var plat = core.platform;
    var s = Input.getScale();
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, plat.width, plat.height);
    ctx.restore();
    UI.drawText(ctx, CT.pause, plat.width / 2, plat.height * 0.4, { size: Math.round(34 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    UI.drawButton(ctx, { x: plat.width / 2 - 110 * s, y: plat.height * 0.5, w: 220 * s, h: 52 * s }, CT.resume, { size: Math.round(18 * s), color: UI.COLORS.primary });
    UI.drawButton(ctx, { x: plat.width / 2 - 110 * s, y: plat.height * 0.5 + 66 * s, w: 220 * s, h: 52 * s }, CT.menu, { size: Math.round(18 * s), color: '#2b3340' });
  }
};
