// entity-player.js — 玩家实体：属性计算、武器/道具管理、受击结算
'use strict';

var CD = require('./config-data.js');
var U = require('./utils.js');
var weapon = require('./weapon.js');
var core = require('./core.js');
var Input = require('./input.js');

function createPlayer(charId) {
  var charDef = null;
  for (var i = 0; i < CD.CHARACTERS.length; i++) {
    if (CD.CHARACTERS[i].id === charId) charDef = CD.CHARACTERS[i];
  }
  if (!charDef) charDef = CD.CHARACTERS[0];

  var p = {
    id: U.uid(),
    char: charDef,
    x: 0, y: 0,
    facing: { x: 1, y: 0 },
    hp: 100,
    stats: {},
    autoFire: false,     // 肉鸽模式自动索敌；搜打撤为 false（主动瞄准射击）
    weapons: [],         // 生效武器栏位（最多 3，同时自动开火）
    reserve: [],         // 备选武器栏位（不生效，可换到生效栏位）
    items: [],           // 被动词条 defId 列表
    devourerStacks: 0,
    hurtTimer: 0,
    stillTimer: 0,
    invincible: 0,
    flash: 0,
    alive: true,
    // 冲刺
    dashing: 0,         // 剩余冲刺时间
    dashCd: 0,          // 冲刺冷却
    dashDir: { x: 0, y: 0 },
    dashDur: 0.16,
    dashSpeed: 900,
    dashCooldown: 1.5,
    ghostAcc: 0,
    // 快枪手连击
    combo: { targetId: -1, count: 0, lastHit: 0 },
    time: 0
  };

  p.refreshStats = function () {
    var oldMax = p.maxHp || p.hp;
    var s = {};
    var k;
    for (k in CD.PLAYER_BASE) s[k] = CD.PLAYER_BASE[k];
    // 角色倍率
    var mul = charDef.mul || {};
    for (k in mul) s[k] *= mul[k];
    // 角色加法
    var add = charDef.add || {};
    for (k in add) s[k] += add[k];
    // 道具加法
    var tally = {};
    for (i = 0; i < p.items.length; i++) {
      var id = p.items[i];
      tally[id] = (tally[id] || 0) + 1;
    }
    for (i = 0; i < p.items.length; i++) {
      var def = getItemDef(p.items[i]);
      if (def && def.stat) {
        for (k in def.stat) s[k] += def.stat[k];
      }
    }
    // 套装加成
    var setCount = {};
    for (i = 0; i < p.items.length; i++) {
      var d = getItemDef(p.items[i]);
      if (d && d.set) setCount[d.set] = (setCount[d.set] || 0) + 1;
    }
    for (k in CD.SETS) {
      if (setCount[k] >= CD.SETS[k].count) {
        for (var kk in CD.SETS[k].stat) s[kk] += CD.SETS[k].stat[kk];
      }
    }
    // 局外成长（天赋）加成
    for (i = 0; i < CD.META_UPGRADES.length; i++) {
      var mu = CD.META_UPGRADES[i];
      var lv = core.getMetaLv(mu.id);
      if (lv > 0) {
        for (var mk in mu.stat) s[mk] += mu.stat[mk] * lv;
      }
    }
    // 暴食者：每波全属性 +2%
    if (charDef.passive === 'devourer' && p.devourerStacks > 0) {
      var b = 1 + p.devourerStacks * 0.02;
      s.maxHp *= b; s.speed *= b; s.atkSpeed *= b; s.armor += p.devourerStacks; s.damageMult += p.devourerStacks * 0.02;
    }
    // 狂战士：低血量攻速
    if (charDef.passive === 'berserker') {
      var ratio = p.hp / s.maxHp;
      if (ratio < 0.5) s.atkSpeed += (0.5 - ratio) / 0.5 * 0.6;
    }
    p.stats = s;
    p.maxHp = s.maxHp;
    // 血上限提升时同步回血，避免血量比例被稀释
    if (p.maxHp > oldMax && oldMax > 0) p.hp += (p.maxHp - oldMax);
    if (p.hp > p.maxHp) p.hp = p.maxHp;
  };

  p.refreshStats();
  p.hp = p.maxHp;

  p.getWeaponSlots = function () { return CD.SHOP.maxWeapons; }; // 固定 6 格
  p.getReserveSlots = function () { return 3; }; // 默认 3 备选（搜打撤场景可覆盖）
  p.getMaxItems = function () { return CD.SHOP.maxItems; };
  p.getMaxTier = function () { return CD.TIER_ORDER.length; };

  // 配对升级：同名同品质 = 2 合 1 升 1 级（生效/备选栏位都参与合并）
  // 返回状态：'merge' 合并 / 'equip' 进生效栏位 / 'reserve' 进备选栏位 / 'full' 栏位已满
  p.addWeapon = function (defId, tier) {
    var maxTier = p.getMaxTier();
    var mergeIn = function (arr) {
      if (tier >= maxTier) return false;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].defId === defId && arr[i].tier === tier) {
          arr.splice(i, 1);
          arr.push(weapon.makeWeapon(defId, tier + 1));
          p.onMerge && p.onMerge(defId, tier + 1);
          return true;
        }
      }
      return false;
    };
    if (mergeIn(p.weapons)) return 'merge';
    if (mergeIn(p.reserve)) return 'merge';
    if (p.weapons.length < p.getWeaponSlots()) { p.weapons.push(weapon.makeWeapon(defId, tier)); return 'equip'; }
    if (p.reserve.length < p.getReserveSlots()) { p.reserve.push(weapon.makeWeapon(defId, tier)); return 'reserve'; }
    return 'full';
  };

  // 把备选栏位的武器换到生效栏位（2 者交换）
  p.swapReserve = function (reserveIdx, activeIdx) {
    var rw = p.reserve[reserveIdx];
    var aw = p.weapons[activeIdx];
    if (!rw) return;
    if (aw) p.reserve[reserveIdx] = aw;
    else p.reserve.splice(reserveIdx, 1);
    p.weapons[activeIdx] = rw;
    rw.cd = 0;
  };

  p.uniqueItemCount = function () {
    var set = {};
    for (var i = 0; i < p.items.length; i++) set[p.items[i]] = 1;
    return Object.keys(set).length;
  };

  p.addItem = function (defId) {
    var def = getItemDef(defId);
    if (!def) return false;
    var alreadyHave = p.items.indexOf(defId) !== -1;
    // 新道具需空槽；重复道具自动叠加，不占新槽
    if (!alreadyHave && p.uniqueItemCount() >= p.getMaxItems()) return false;
    p.items.push(defId);
    p.refreshStats();
    return true;
  };

  p.recordHit = function (targetId) {
    if (p.char.passive !== 'gunslinger') return 1;
    if (p.combo.targetId === targetId && p.time - p.combo.lastHit < 2) {
      p.combo.count++;
    } else {
      p.combo.count = 1;
    }
    p.combo.targetId = targetId;
    p.combo.lastHit = p.time;
    return 1 + Math.min(p.combo.count, 10) * 0.04;
  };

  p.getDamageMultFor = function (kind) {
    var m = 1 + (p.stats.damageMult || 0);
    if (p.char.passive === 'elementalist') {
      m *= (kind === 'element' ? 1.25 : 0.85);
    }
    return m;
  };

  p.takeDamage = function (dmg, attacker) {
    if (!p.alive) return 0;
    if (p.invincible > 0) return 0;
    // 闪避
    if (Math.random() < (p.stats.dodge || 0)) return -1;
    // 装备减伤（搜打撤护甲，静态减伤率）
    if (p.gearReduction) dmg = Math.round(dmg * (1 - p.gearReduction));
    // 护甲非线性减伤：减伤率 = armor / (armor + K)，后期对高伤害也有效
    var armor = p.stats.armor || 0;
    var d = Math.max(1, Math.round(dmg * CD.ARMOR_K / (CD.ARMOR_K + armor)));
    // 哨兵减伤
    if (p.char.passive === 'sentinel' && p.stillTimer >= 3) d = Math.round(d * 0.7);
    d = Math.max(1, d);
    p.hp -= d;
    p.hurtTimer = 3;
    p.invincible = 0.25;
    p.flash = 0.15;
    if (p._world && p._world.addShake) p._world.addShake(3);
    if (p._world && p._world.vibrate) p._world.vibrate();
    // 受击反馈：红屏 + 伤害数字
    if (p._world) {
      p._world.hurtFlash = 0.6;
      if (p._world.addText) p._world.addText(p.x, p.y - 20, '-' + d, '#ff5252', 14);
    }
    // 反伤
    if (attacker && attacker.takeHit && (p.stats.thorns || 0) > 0) {
      attacker.takeHit(p.stats.thorns, { noDrop: true }, p._world);
    }
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
    }
    return d;
  };

  p.onWaveEnd = function () {
    if (p.char.passive === 'devourer') {
      p.devourerStacks++;
      var oldHp = p.hp;
      p.refreshStats();
      p.hp = Math.min(p.maxHp, oldHp + p.maxHp * 0.02);
    }
  };

  p.tryDash = function (dir) {
    if (!p.alive || p.dashCd > 0) return false;
    var d = U.norm((dir && dir.x) || 0, (dir && dir.y) || 0);
    if (d.x === 0 && d.y === 0) d = { x: p.facing.x, y: p.facing.y };
    p.dashDir = d;
    p.dashing = p.dashDur;
    p.dashCd = p.dashCooldown;
    p.invincible = Math.max(p.invincible, p.dashDur + 0.1);
    p.facing = { x: d.x, y: d.y };
    return true;
  };

  p.update = function (dt, move, world) {
    p.time += dt;
    p._world = world;
    var s = p.stats;
    var sp = s.speed;
    var mx = move.x, my = move.y;
    var len = Math.sqrt(mx * mx + my * my);
    if (len > 1) { mx /= len; my /= len; }
    if (p.dashCd > 0) p.dashCd -= dt;
    if (p.dashing > 0) {
      // 冲刺：高速位移 + 残影
      p.dashing -= dt;
      p.x += p.dashDir.x * p.dashSpeed * dt;
      p.y += p.dashDir.y * p.dashSpeed * dt;
      p.moving = true;
      p.ghostAcc += dt;
      if (p.ghostAcc > 0.02) {
        p.ghostAcc = 0;
        if (world.addGhost) world.addGhost(p.x, p.y, '#9ecbff', CD.PLAYER_SIZE * 0.9, 0.25);
      }
    } else {
      p.x += mx * sp * dt;
      p.y += my * sp * dt;
      p.moving = len > 0.01;
      if (p.moving) p.facing = { x: mx, y: my };
    }
    // 血条平滑过渡
    if (p.displayHp == null) p.displayHp = p.hp;
    p.displayHp += (p.hp - p.displayHp) * Math.min(1, dt * 10);
    // 边界
    var pad = CD.PLAYER_SIZE;
    p.x = U.clamp(p.x, pad, world.w - pad);
    p.y = U.clamp(p.y, pad, world.h - pad);
    // 障碍碰撞（墙壁 + 长方体掩体，统一矩形碰撞）
    if (world.blockers && world.blockers.length) {
      var pos = U.resolveRects(p.x, p.y, CD.PLAYER_SIZE, world.blockers);
      p.x = pos.x; p.y = pos.y;
    }
    // 静止计时
    p.stillTimer = len < 0.01 ? p.stillTimer + dt : 0;
    // 回血（脱离战斗）
    if (p.hurtTimer > 0) p.hurtTimer -= dt;
    else if (p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + s.hpRegen * dt);
    // 无敌 / 闪烁计时
    if (p.invincible > 0) p.invincible -= dt;
    if (p.flash > 0) p.flash -= dt;
    // 武器开火（多把生效武器同时自动开火）
    var aim = null; // 自动开火：无瞄准方向，weapon.fire 内部自动索敌
    for (var wi = 0; wi < p.weapons.length; wi++) {
      var w = p.weapons[wi];
      w.cd -= dt * s.atkSpeed;
      while (w.cd <= 0 && p.alive) {
        w.cd += weapon.intervalFor(p, w);
        weapon.fire(world, p, w, aim);
      }
    }
  };

  p.render = function (ctx) {
    if (p.invincible > 0 && Math.floor(p.time * 20) % 2 === 0) return;
    var s = CD.PLAYER_SIZE;
    var ui = require('./ui.js');
    var bob = p.moving ? Math.sin(p.time * 12) * 2 : Math.sin(p.time * 3) * 0.8;
    ctx.save();
    // 影子（脚下）
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + s * 1.15, s * 1.05, s * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.globalAlpha = 1;
    // 拾取范围圈（极淡）
    ctx.globalAlpha = 0.04;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.stats.pickup, 0, Math.PI * 2);
    ctx.fillStyle = '#4fc3f7';
    ctx.fill();
    ctx.globalAlpha = 1;
    // 射击范围圈（当前生效远程武器的射程，渐变表示）
    var aw = p.weapons[p.activeWeapon == null ? 0 : p.activeWeapon];
    if (aw) {
      var awd = CD.WEAPON_DEFS[aw.defId];
      if (awd && awd.type !== 'melee' && awd.type !== 'turret') {
        var rng = awd.range * (p.stats.rangeMult || 1);
        var rg = ctx.createRadialGradient(p.x, p.y + bob, rng * 0.5, p.x, p.y + bob, rng);
        rg.addColorStop(0, 'rgba(79,195,247,0)');
        rg.addColorStop(1, 'rgba(79,195,247,0.08)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(p.x, p.y + bob, rng, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 角色本体 = 角色 emoji（发光，受击白闪）
    ctx.save();
    if (p.flash > 0) {
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 18;
    } else {
      ctx.shadowColor = '#4fc3f7';
      ctx.shadowBlur = 8;
    }
    ui.emoji(ctx, p.char.icon, p.x, p.y + bob, s * 2.6);
    ctx.restore();
    // 冲刺冷却环形进度条（围绕角色，剩余冷却从满环收缩到空）
    if (p.dashCd > 0) {
      var ringR = CD.PLAYER_SIZE + 9;
      var cy = p.y + bob;
      ctx.save();
      ctx.globalAlpha = 0.15;
      ctx.beginPath();
      ctx.arc(p.x, cy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      var remain = p.dashCd / p.dashCooldown;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(p.x, cy, ringR, -Math.PI / 2, -Math.PI / 2 + remain * Math.PI * 2);
      ctx.strokeStyle = '#4fc3f7';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();
    }
  };

  return p;
}

function getItemDef(id) {
  for (var i = 0; i < CD.ITEM_DEFS.length; i++) {
    if (CD.ITEM_DEFS[i].id === id) return CD.ITEM_DEFS[i];
  }
  return null;
}

module.exports = { createPlayer: createPlayer };
