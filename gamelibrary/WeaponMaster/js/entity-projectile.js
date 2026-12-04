// entity-projectile.js — 弹道对象（子弹/追踪/投掷爆炸），支持穿透与拖尾
'use strict';

var U = require('./utils.js');
var combat = require('./combat.js');

function createProjectile(opts) {
  var p = {
    x: opts.x, y: opts.y,
    vx: opts.vx || 0, vy: opts.vy || 0,
    speed: opts.speed || 400,
    damage: opts.damage || 1,
    aoe: opts.aoe || 0,
    status: opts.status || null,
    chain: opts.chain || 0,
    pierce: opts.pierce || 0,
    hitIds: {},
    kind: opts.kind || 'line',          // line | lob
    homing: !!opts.homing,
    target: opts.target || null,
    targetPoint: opts.targetPoint || null,
    dist: opts.dist || 600,
    alive: true,
    color: opts.color || '#ffd54f',
    size: opts.size || 4,
    player: opts.player || null,
    wtype: opts.wtype || 'shot',
    sx: opts.sx != null ? opts.sx : opts.x,
    sy: opts.sy != null ? opts.sy : opts.y,
    knockback: opts.knockback || 0,
    awaken: !!opts.awaken,
    icon: opts.icon || null,
    trailAcc: 0,
    t: 0
  };

  p.update = function (dt, world) {
    if (!this.alive) return;
    this.t += dt;
    if (this.kind === 'lob') {
      if (this.targetPoint) {
        var v = U.norm(this.targetPoint.x - this.x, this.targetPoint.y - this.y);
        this.x += v.x * this.speed * dt;
        this.y += v.y * this.speed * dt;
        if (world.addDot) world.addDot(this.x, this.y, this.color, 0.18, this.size * 0.6);
        if (U.dist(this.x, this.y, this.targetPoint.x, this.targetPoint.y) < this.speed * dt + 4) {
          explode(this, world);
        }
      } else {
        this.alive = false;
      }
      return;
    }
    // line
    if (this.homing && this.target && !this.target.dead) {
      var v2 = U.norm(this.target.x - this.x, this.target.y - this.y);
      this.vx = v2.x; this.vy = v2.y;
    }
    this.x += this.vx * this.speed * dt;
    this.y += this.vy * this.speed * dt;
    this.dist -= this.speed * dt;
    // 拖尾（每 2 帧一点）
    this.trailAcc += dt;
    if (this.trailAcc > 0.03) {
      this.trailAcc = 0;
      if (world.addDot) world.addDot(this.x, this.y, this.color, 0.16, this.size * 0.55);
    }
    if (this.dist <= 0 || this.x < -30 || this.x > world.w + 30 || this.y < -30 || this.y > world.h + 30) {
      this.alive = false;
      return;
    }
    // 障碍物/墙壁碰撞（不可穿透，统一矩形）
    if (world.blockers) {
      for (var bi = 0; bi < world.blockers.length; bi++) {
        var bl = world.blockers[bi];
        if (this.x >= bl.x && this.x <= bl.x + bl.w && this.y >= bl.y && this.y <= bl.y + bl.h) { this.alive = false; return; }
      }
    }
    // 碰撞
    if (this.player) {
      for (var i = 0; i < world.enemies.length; i++) {
        var e = world.enemies[i];
        if (e.dead || this.hitIds[e.id]) continue;
        if (U.dist(this.x, this.y, e.x, e.y) < this.size + e.size) {
          this.hitIds[e.id] = true;
          combat.dealDamage(world, this.player, e, this.damage, {
            sx: this.sx, sy: this.sy,
            knockback: this.knockback, status: this.status, awaken: this.awaken, wtype: this.wtype
          });
          // 链式弹射
          if (this.chain > 0) {
            var next = combat.findNearestEnemy(world, e.x, e.y, 9999, e.id);
            if (next) {
              world.addProjectile(createProjectile({
                x: e.x, y: e.y, target: next, homing: true, kind: 'line',
                speed: this.speed, dist: 9999, damage: this.damage, chain: this.chain - 1,
                player: this.player, sx: e.x, sy: e.y, color: this.color, size: this.size
              }));
            }
          }
          if (this.aoe > 0) { explode(this, world); break; }
          if (this.pierce > 0) { this.pierce--; continue; }
          this.alive = false;
          break;
        }
      }
    } else {
      // 敌方/炮塔子弹 → 打玩家
      if (U.dist(this.x, this.y, world.player.x, world.player.y) < this.size + 16) {
        world.player.takeDamage(this.damage, null);
        this.alive = false;
      }
    }
  };

  p.render = function (ctx) {
    if (!this.alive) return;
    ctx.save();
    if (this.icon) {
      require('./ui.js').emoji(ctx, this.icon, this.x, this.y, this.size * 3.5);
    } else {
      // 霓虹发光子弹
      ctx.shadowColor = this.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size * 2, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.fill();
    }
    ctx.restore();
  };

  return p;
}

function explode(p, world) {
  p.alive = false;
  world.burst(p.x, p.y, p.color, 14, 200);
  if (world.addShake) world.addShake(p.aoe > 50 ? 5 : 3);
  for (var i = 0; i < world.enemies.length; i++) {
    var e = world.enemies[i];
    if (e.dead) continue;
    if (U.dist(p.x, p.y, e.x, e.y) <= p.aoe + e.size) {
      if (p.player) {
        combat.dealDamage(world, p.player, e, p.damage, {
          sx: p.sx, sy: p.sy, knockback: p.knockback, status: p.status, awaken: p.awaken, wtype: 'boom'
        });
      } else {
        e.takeHit(p.damage, { sx: p.sx, sy: p.sy, knockback: p.knockback, status: p.status }, world);
      }
    }
  }
}

module.exports = { createProjectile: createProjectile };
