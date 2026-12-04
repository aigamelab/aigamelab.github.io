// combat.js — 伤害结算与索敌辅助（避免 weapon/projectile 循环依赖）
'use strict';

var U = require('./utils.js');

// 由玩家发起的对敌伤害：应用伤害加成/连击/暴击/吸血
function dealDamage(world, player, enemy, baseDamage, opts) {
  opts = opts || {};
  var mult = player.getDamageMultFor(opts.kind || 'physical');
  var dmg = baseDamage * mult * player.recordHit(enemy.id);
  var isCrit = false, isAwaken = false;
  if (Math.random() < (player.stats.critRate || 0)) { dmg *= (player.stats.critDmg || 1.5); isCrit = true; }
  if (opts.awaken && Math.random() < 0.2) { dmg *= 2; isAwaken = true; }
  dmg = Math.max(1, Math.round(dmg));
  var tx = enemy.x, ty = enemy.y - enemy.size;
  var died = enemy.takeHit(dmg, {
    sx: opts.sx != null ? opts.sx : player.x,
    sy: opts.sy != null ? opts.sy : player.y,
    knockback: opts.knockback,
    status: opts.status,
    wtype: opts.wtype
  }, world);
  // 伤害飘字 + 震屏
  var big = isCrit || isAwaken;
  if (world.addText) world.addText(tx, ty, String(dmg), big ? '#ff9800' : '#ffffff', big ? 17 : 12);
  if (world.addShake) world.addShake(isCrit ? 1.6 : 0.4);
  if (player.stats.lifesteal > 0) {
    player.hp = Math.min(player.maxHp, player.hp + dmg * player.stats.lifesteal);
  }
  if (opts.status && world.onStatus) world.onStatus(opts.status.type);
  return died;
}

function findNearestEnemy(world, x, y, maxRange, excludeId) {
  var best = null, bd = Infinity;
  for (var i = 0; i < world.enemies.length; i++) {
    var e = world.enemies[i];
    if (e.dead) continue;
    if (excludeId != null && e.id === excludeId) continue;
    var d = U.dist(x, y, e.x, e.y);
    if (d <= maxRange && d < bd) { bd = d; best = e; }
  }
  return best;
}

// 敌人最密集区域（落点）
function densestPoint(world, x, y, maxRange, radius) {
  var R = radius || 90;
  var best = null, bestCount = 0;
  for (var i = 0; i < world.enemies.length; i++) {
    var e = world.enemies[i];
    if (e.dead) continue;
    if (U.dist(x, y, e.x, e.y) > maxRange) continue;
    var c = 0;
    for (var j = 0; j < world.enemies.length; j++) {
      var e2 = world.enemies[j];
      if (e2.dead) continue;
      if (U.dist(e.x, e.y, e2.x, e2.y) <= R) c++;
    }
    if (c > bestCount) { bestCount = c; best = e; }
  }
  return best;
}

module.exports = {
  dealDamage: dealDamage,
  findNearestEnemy: findNearestEnemy,
  densestPoint: densestPoint
};
