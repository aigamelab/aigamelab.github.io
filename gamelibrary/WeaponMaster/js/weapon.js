// weapon.js — 武器开火逻辑、索敌、炮塔
'use strict';

var CD = require('./config-data.js');
var U = require('./utils.js');
var combat = require('./combat.js');
var projectile = require('./entity-projectile.js');

function makeWeapon(defId, tier) {
  return { id: U.uid(), defId: defId, tier: tier, cd: 0 };
}

function makeStatus(def, baseDmg, player) {
  var dur = 3;
  if (player.char.passive === 'elementalist') dur *= 1.5;
  if (def.id === 'staff') return { type: 'freeze', factor: 0.6, dur: 1.5 };
  if (def.kind === 'element') return { type: 'burn', dps: Math.max(2, baseDmg * 0.25), dur: dur };
  return { type: 'poison', dps: Math.max(2, baseDmg * 0.2), dur: dur };
}

function fire(world, player, w, aim) {
  var def = CD.WEAPON_DEFS[w.defId];
  if (!def) return;
  var range = def.range * (player.stats.rangeMult || 1);
  // 主动射击：搜打撤必须瞄准才开火；肉鸽模式（autoFire）无瞄准时自动索敌
  if (!aim || (aim.x === 0 && aim.y === 0)) {
    if (!player.autoFire) return;
    var t = combat.findNearestEnemy(world, player.x, player.y, range);
    if (!t) return;
    aim = { x: t.x - player.x, y: t.y - player.y };
  }
  var tier = w.tier;
  var baseDmg = def.damage * CD.TIER_MULT[tier - 1];
  var status = tier >= 4 ? makeStatus(def, baseDmg, player) : null;
  var knockback = tier >= 3 ? 30 : 0;
  var awaken = tier >= 5;
  // 局内增益（按武器属性亲和 aff 结算）
  var aff = def.aff || {};
  var pierce = def.pierce || 0;
  var chain = def.chain || 0;
  var aoe = def.aoe || 0;
  if (player.buffs) {
    baseDmg = Math.max(1, Math.round(baseDmg * (1 + (player.buffs.damage || 0) * (aff.damage || 0))));
    range = Math.max(1, Math.round(range * (1 + (player.buffs.range || 0) * (aff.range || 0))));
    pierce = def.pierce + Math.round((player.buffs.pierce || 0) * (aff.pierce || 0));
    chain = def.chain + Math.round((player.buffs.chain || 0) * (aff.chain || 0));
    aoe = Math.round(def.aoe * (1 + (player.buffs.aoe || 0) * (aff.aoe || 0)));
  }
  var angle = Math.atan2(aim.y, aim.x);
  player.facing = { x: aim.x, y: aim.y };

  if (def.type === 'melee') {
    var halfArc = (def.arc * Math.PI / 180) / 2;
    var hit = false;
    for (var i = 0; i < world.enemies.length; i++) {
      var e = world.enemies[i];
      if (e.dead) continue;
      var d = U.dist(player.x, player.y, e.x, e.y);
      if (d <= range + e.size) {
        var a = Math.atan2(e.y - player.y, e.x - player.x);
        if (Math.abs(angleDiff(a, angle)) <= halfArc) {
          combat.dealDamage(world, player, e, baseDmg, { kind: def.kind, wtype: 'melee', sx: player.x, sy: player.y, knockback: knockback, status: status, awaken: awaken });
          hit = true;
        }
      }
    }
    if (hit && world.addSlash) world.addSlash(player.x, player.y, angle, range, def.arc);
    return;
  }

  if (def.type === 'ranged') {
    muzzle(world, player, angle);
    if (def.pellets) {
      // 霰弹：扇形多发
      var n = def.pellets;
      for (var k = 0; k < n; k++) {
        var a = angle + def.spread * (k / (n - 1) - 0.5);
        world.addProjectile(projectile.createProjectile({
          x: player.x, y: player.y, vx: Math.cos(a), vy: Math.sin(a), kind: 'line',
          speed: def.speed, dist: range, damage: baseDmg, status: status, knockback: knockback,
          sx: player.x, sy: player.y, player: player, awaken: awaken, wtype: 'shot', color: '#ffd54f', size: 3
        }));
      }
    } else if (aoe > 0) {
      // 火球/火箭：朝瞄准方向投掷爆炸
      var tpx = player.x + Math.cos(angle) * range, tpy = player.y + Math.sin(angle) * range;
      world.addProjectile(projectile.createProjectile({
        x: player.x, y: player.y, kind: 'lob', targetPoint: { x: tpx, y: tpy },
        speed: def.speed, damage: baseDmg, aoe: aoe, status: status, knockback: knockback,
        sx: player.x, sy: player.y, player: player, awaken: awaken, wtype: 'boom', color: '#ff7043', icon: def.icon
      }));
    } else {
      // 手枪/长弓/狙击：朝瞄准方向直线子弹（可穿透）
      world.addProjectile(projectile.createProjectile({
        x: player.x, y: player.y, vx: Math.cos(angle), vy: Math.sin(angle), kind: 'line',
        speed: def.speed, dist: range, damage: baseDmg, status: status, knockback: knockback,
        pierce: pierce,
        sx: player.x, sy: player.y, player: player, awaken: awaken, wtype: 'shot',
        color: pierce ? '#a5d6a7' : '#ffd54f', size: 4
      }));
    }
  } else if (def.type === 'thrown') {
    var px = player.x + Math.cos(angle) * range, py = player.y + Math.sin(angle) * range;
    muzzle(world, player, angle);
    world.addProjectile(projectile.createProjectile({
      x: player.x, y: player.y, kind: 'lob', targetPoint: { x: px, y: py },
      speed: def.speed, damage: baseDmg, aoe: aoe, status: status, knockback: knockback,
      sx: player.x, sy: player.y, player: player, awaken: awaken, wtype: 'boom', color: '#a1887f', icon: def.icon
    }));
  } else if (def.type === 'magic') {
    muzzle(world, player, angle);
    world.addProjectile(projectile.createProjectile({
      x: player.x, y: player.y, kind: 'line', homing: true, target: combat.findNearestEnemy(world, player.x, player.y, range),
      speed: def.speed, dist: range, damage: baseDmg, chain: chain + (tier >= 3 ? 1 : 0),
      status: status, knockback: knockback, sx: player.x, sy: player.y, player: player,
      awaken: awaken, wtype: 'shot', color: '#80d8ff', size: 5, icon: def.icon
    }));
  } else if (def.type === 'turret') {
    spawnTurret(world, player, w);
  }
}

function muzzle(world, player, angle) {
  if (!world.addDot) return;
  var mx = player.x + Math.cos(angle) * (CD.PLAYER_SIZE + 8);
  var my = player.y + Math.sin(angle) * (CD.PLAYER_SIZE + 8);
  // 枪口火光（双层闪光）
  world.addDot(mx, my, '#fff59d', 0.1, 7);
  world.addDot(mx, my, '#ffd54f', 0.06, 4);
  // 弹壳（朝侧面飞溅）
  if (world.addDebris) {
    var side = angle + (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2 + Math.random() * 0.5);
    world.addDebris(mx + Math.cos(side) * 4, my + Math.sin(side) * 4, '#ffca28', 2);
  }
}

function spawnTurret(world, player, w) {
  if (world.turrets.length >= 2) return;
  var def = CD.WEAPON_DEFS[w.defId];
  var baseDmg = def.damage * CD.TIER_MULT[w.tier - 1];
  var dmg = baseDmg, range = def.range, interval = def.interval;
  // 炮塔也吃增益（按亲和结算，部署时快照）
  if (player.buffs) {
    var aff = def.aff || {};
    dmg = Math.max(1, Math.round(dmg * (1 + (player.buffs.damage || 0) * (aff.damage || 0))));
    range = Math.max(1, Math.round(range * (1 + (player.buffs.range || 0) * (aff.range || 0))));
    interval = interval / (1 + (player.buffs.atkSpeed || 0) * (aff.atkSpeed || 0));
  }
  world.turrets.push({
    x: player.x + (Math.random() - 0.5) * 40,
    y: player.y + (Math.random() - 0.5) * 40,
    cd: 0, damage: dmg, range: range, interval: interval, t: 0, angle: 0, recoil: 0
  });
}

function updateTurrets(world, dt) {
  for (var i = 0; i < world.turrets.length; i++) {
    var t = world.turrets[i];
    t.cd -= dt;
    if (t.recoil > 0) t.recoil -= dt * 4;
    var target = combat.findNearestEnemy(world, t.x, t.y, t.range);
    if (target) {
      t.angle = Math.atan2(target.y - t.y, target.x - t.x);
      if (t.cd <= 0) {
        t.cd += t.interval;
        t.recoil = 0.1;
        var v = U.norm(target.x - t.x, target.y - t.y);
        world.addProjectile(projectile.createProjectile({
          x: t.x + v.x * 12, y: t.y + v.y * 12, vx: v.x, vy: v.y, kind: 'line',
          speed: 480, dist: t.range, damage: t.damage, color: '#ffd54f', size: 4
        }));
        if (world.addDot) world.addDot(t.x + v.x * 14, t.y + v.y * 14, '#fff59d', 0.08, 4);
      }
    } else {
      t.cd = 0.2;
    }
  }
}

function angleDiff(a, b) {
  var d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// 攻击间隔（含局内攻速增益，按武器亲和结算）
function intervalFor(player, w) {
  var def = CD.WEAPON_DEFS[w.defId];
  var interval = def.interval;
  if (player.buffs && player.buffs.atkSpeed) {
    var aff = def.aff || {};
    interval = interval / (1 + player.buffs.atkSpeed * (aff.atkSpeed || 0));
  }
  return interval;
}

module.exports = {
  fire: fire,
  makeWeapon: makeWeapon,
  makeStatus: makeStatus,
  spawnTurret: spawnTurret,
  updateTurrets: updateTurrets,
  intervalFor: intervalFor
};
