// entity-enemy.js — 敌人实体：Tier 属性、AI、状态效果、受击/死亡
'use strict';

var CD = require('./config-data.js');
var U = require('./utils.js');
var projectile = require('./entity-projectile.js');

function createEnemy(tier, x, y, diff) {
  var p = CD.ENEMY.buildTier(tier);
  var statsMult = diff.enemyStats;
  var e = {
    id: U.uid(),
    tier: tier,
    x: x, y: y,
    maxHp: Math.round(p.hp * statsMult),
    hp: Math.round(p.hp * statsMult),
    dmg: Math.round(p.dmg * statsMult),
    speed: p.speed,
    size: p.size,
    gold: p.gold,
    ranged: tier >= 4,
    split: tier >= 6,
    elite: tier >= 8,
    rangedCd: 1.5,
    statuses: {},
    flash: 0,
    dead: false,
    t: 0,
    phase: Math.random() * Math.PI * 2,
    regen: 0,
    mod: null,
    squash: 0,
    lastWtype: 'shot',
    aimX: 0, aimY: 0,
    behavior: 'chase',   // chase | charger | circler | exploder
    bstate: null,        // charger: windup/charge/cooldown
    bt: 0,
    chDir: { x: 0, y: 0 },
    fuseT: 0,
    homeX: x, homeY: y,  // 出生点（区域中心）
    state: 'idle',       // 区域仇恨状态机：idle(巡逻) | aggro(追击) | return(返回)
    aggroRange: 260 + tier * 10,               // 仇恨半径
    deaggroRange: (260 + tier * 10) * 1.8,     // 脱战半径
    maxChaseRange: (260 + tier * 10) * 2.6,    // 最大追击距离（离出生点）
    loseSightT: 0,       // 丢失视线计时
    aimT: 0,             // 远程瞄准计时（预警线）
    bossSpecial: null,   // Boss 机制：stun/hook/ring/rift/quake
    specialT: 2,         // 特殊攻击计时
    atkT: 0,             // 近战攻击计时（前摇/后摇）
    atkState: null,      // 近战攻击状态：windup(前摇) | cd(后摇)
    atkWindup: 0.42,     // 攻击前摇时长（可预判躲闪）
    atkCd: 0.7           // 攻击后摇时长（输出窗口）
  };

  e.takeHit = function (dmg, opts, world) {
    opts = opts || {};
    // 铁皮猪晕眩时弱点暴露，受击伤害 ×1.5
    if (this.stunned) dmg = Math.round(dmg * 1.5);
    this.hp -= dmg;
    this.flash = 0.1;
    this.squash = 0.14;
    if (opts.wtype) this.lastWtype = opts.wtype;
    // 击退
    if (opts.knockback && opts.sx != null) {
      var v = U.norm(this.x - opts.sx, this.y - opts.sy);
      this.x += v.x * opts.knockback;
      this.y += v.y * opts.knockback;
      this.x = U.clamp(this.x, this.size, world.w - this.size);
      this.y = U.clamp(this.y, this.size, world.h - this.size);
    }
    // 状态
    if (opts.status) applyStatus(this, opts.status);
    if (this.hp <= 0 && !this.dead) {
      this.dead = true;
      onDeath(this, world, opts.noDrop);
      return true;
    }
    return false;
  };

  e.update = function (dt, world) {
    if (this.dead) return;
    this.t += dt;
    if (this.squash > 0) this.squash -= dt;
    // 精英词缀：回血
    if (this.regen > 0) this.hp = Math.min(this.maxHp, this.hp + this.regen * dt);
    var pl = world.player;
    this.aimX = pl.x; this.aimY = pl.y;
    // 状态 dot 与减速
    var slowFactor = 1;
    var dot = 0;
    for (var k in this.statuses) {
      var st = this.statuses[k];
      if (st.until <= this.t) { delete this.statuses[k]; continue; }
      if (st.type === 'burn' || st.type === 'poison') dot += st.dps * dt;
      if (st.type === 'freeze') slowFactor = Math.min(slowFactor, st.factor);
    }
    if (dot > 0) {
      this.hp -= dot;
      if (this.hp <= 0 && !this.dead) { this.dead = true; onDeath(this, world); return; }
    }
    // 区域仇恨状态机：idle(巡逻) → aggro(追击) → return(返回出生点)
    var pdist = U.dist(this.x, this.y, pl.x, pl.y);
    var hdist = U.dist(this.x, this.y, this.homeX, this.homeY);
    var los = U.hasLOS(this.x, this.y, pl.x, pl.y, world.blockers);
    var areaVis = world.isAreaRevealed ? world.isAreaRevealed(this.x, this.y) : true;
    if (this.boss) {
      // Boss 房探索后 Boss 才 aggro（未探索时 Boss 不攻击）
      this.state = areaVis ? 'aggro' : 'idle';
    } else if (this.state === 'idle') {
      // 玩家进入仇恨半径且有视线 + 所在区域已探索 → 追击（迷雾里看不见的怪不主动攻击）
      if (pdist < this.aggroRange && los && areaVis) this.state = 'aggro';
    } else if (this.state === 'aggro') {
      // 进入未探索区域 → 立即脱战返回（迷雾里不追人）
      if (!areaVis) {
        this.state = 'return';
        this.loseSightT = 0;
      } else {
        // 丢失视线持续一段时间 → 脱战返回
        if (!los) {
          this.loseSightT += dt;
          if (this.loseSightT > 1.2) { this.state = 'return'; this.loseSightT = 0; }
        } else {
          this.loseSightT = 0;
        }
        // 玩家超出脱战半径 或 追出最大追击距离 → 返回
        if (pdist > this.deaggroRange) this.state = 'return';
        if (hdist > this.maxChaseRange) this.state = 'return';
      }
    } else if (this.state === 'return') {
      // 回到出生点附近 → 恢复巡逻
      if (hdist < 20) this.state = 'idle';
    }
    var dmgMult = world.dangerBoost || 1; // 危险度越高等敌人越强
    var sp = this.speed * slowFactor * dmgMult;
    if (this.state === 'idle') {
      this.updatePatrol(dt, world, sp);
    } else if (this.state === 'return') {
      this.updateReturn(dt, world, sp);
    } else {
      if (this.behavior === 'charger') this.updateCharger(dt, world, sp);
      else if (this.behavior === 'circler') this.updateCircler(dt, world, sp);
      else if (this.behavior === 'exploder') this.updateExploder(dt, world, sp);
      else this.updateChase(dt, world, sp);
      // 近战攻击：带前摇（可预判躲闪）+ 后摇（输出窗口），自爆型除外
      if (this.behavior !== 'exploder') this.updateMelee(dt, world, dmgMult);
    }
    // 远程攻击：瞄准（预警线指向玩家）→ 射击
    if (this.ranged && pl.alive && this.state === 'aggro') {
      if (pdist < 380 && los) {
        this.aimT += dt;
        this.aimX = pl.x; this.aimY = pl.y; // 预警线实时指向玩家
        if (this.aimT >= 0.6) {
          this.aimT = 0;
          var dir = U.norm(pl.x - this.x, pl.y - this.y);
          world.addProjectile(projectile.createProjectile({
            x: this.x, y: this.y,
            vx: dir.x, vy: dir.y, kind: 'enemy',
            damage: Math.round(this.dmg * dmgMult), speed: 300,
            color: '#ef5350', size: 5
          }));
        }
      } else {
        this.aimT = 0;
      }
    }
    // Boss 特殊机制（hook 抛钩 / ring 环形弹幕 / quake 震荡波）
    if (this.boss && this.bossSpecial && pl.alive && this.state === 'aggro') {
      this.specialT -= dt;
      if (this.specialT <= 0) {
        this.specialT = 3.5 + Math.random() * 2;
        if (this.bossSpecial === 'hook') {
          // 抛钩：把玩家拉近并造成伤害
          var pull = U.norm(this.x - pl.x, this.y - pl.y);
          pl.x += pull.x * 160;
          pl.y += pull.y * 160;
          if (world.addRing) world.addRing(pl.x, pl.y, '#ff9800', 30, 0.3);
          if (world.addText) world.addText(this.x, this.y - this.size - 12, '抛钩！', '#ff9800', 13);
          pl.takeDamage(Math.round(this.dmg * 0.4), this);
        } else if (this.bossSpecial === 'ring') {
          // 环形弹幕
          for (var k = 0; k < 10; k++) {
            var a = (k / 10) * Math.PI * 2 + Math.random() * 0.3;
            world.addProjectile(projectile.createProjectile({
              x: this.x, y: this.y, vx: Math.cos(a), vy: Math.sin(a), kind: 'line',
              speed: 200, dist: 420, damage: Math.round(this.dmg * 0.6), color: '#80d8ff', size: 5
            }));
          }
          if (world.addRing) world.addRing(this.x, this.y, '#80d8ff', 50, 0.5);
          if (world.addShake) world.addShake(3);
        } else if (this.bossSpecial === 'quake') {
          // 震荡波（范围 AOE）
          if (world.addRing) world.addRing(this.x, this.y, '#ff9800', 180, 0.6);
          if (world.addShake) world.addShake(9);
          if (U.dist(this.x, this.y, pl.x, pl.y) < 220) pl.takeDamage(Math.round(this.dmg * 0.8), this);
        }
      }
    }
    if (this.flash > 0) this.flash -= dt;
  };

  e.clampToArena = function (world) {
    this.x = U.clamp(this.x, this.size, world.w - this.size);
    this.y = U.clamp(this.y, this.size, world.h - this.size);
    if (world.blockers && world.blockers.length) {
      var pos = U.resolveRects(this.x, this.y, this.size, world.blockers);
      this.x = pos.x; this.y = pos.y;
    }
  };

  e.updateChase = function (dt, world, sp) {
    var pl = world.player;
    // 攻击前摇减速蓄力、后摇硬直停止（给玩家躲闪与反打窗口）
    var moveSp = sp;
    if (this.atkState === 'windup') moveSp = sp * 0.15;
    else if (this.atkState === 'cd') moveSp = 0;
    var v = U.norm(pl.x - this.x, pl.y - this.y);
    this.x += v.x * moveSp * dt;
    this.y += v.y * moveSp * dt;
    this.clampToArena(world);
  };

  // 近战攻击状态机：接近→前摇(变红蓄力)→挥砍→后摇(硬直)
  e.updateMelee = function (dt, world, dmgMult) {
    var pl = world.player;
    var atkRange = this.size + CD.PLAYER_SIZE + 8;
    var d = U.dist(this.x, this.y, pl.x, pl.y);
    if (this.atkT > 0) {
      this.atkT -= dt;
      if (this.atkState === 'windup') {
        if (this.atkT <= 0) {
          // 前摇结束：玩家仍在范围则命中
          if (d < atkRange + 8) pl.takeDamage(Math.round(this.dmg * dmgMult), this);
          this.atkT = this.atkCd;
          this.atkState = 'cd';
        }
      } else if (this.atkState === 'cd') {
        if (this.atkT <= 0) this.atkState = null;
      }
    } else if (d < atkRange && pl.alive) {
      // 进入攻击前摇
      this.atkT = this.atkWindup;
      this.atkState = 'windup';
    }
  };

  // 巡逻：在出生点附近游走（无仇恨时）
  e.updatePatrol = function (dt, world, sp) {
    this.bt += dt;
    if (this.bt > 2.5 || U.dist(this.x, this.y, this.homeX, this.homeY) > 110) {
      this.bt = 0;
      var a = Math.random() * Math.PI * 2;
      this.chDir = { x: Math.cos(a), y: Math.sin(a) };
    }
    this.x += this.chDir.x * sp * 0.4 * dt;
    this.y += this.chDir.y * sp * 0.4 * dt;
    // 缓慢拉回出生点
    var toHome = U.norm(this.homeX - this.x, this.homeY - this.y);
    this.x += toHome.x * 22 * dt;
    this.y += toHome.y * 22 * dt;
    this.clampToArena(world);
  };

  // 返回：脱战后回到出生点
  e.updateReturn = function (dt, world, sp) {
    var v = U.norm(this.homeX - this.x, this.homeY - this.y);
    this.x += v.x * sp * 1.2 * dt;
    this.y += v.y * sp * 1.2 * dt;
    this.clampToArena(world);
  };

  // 冲锋型：蓄力 → 直线冲刺 → 僵直
  e.updateCharger = function (dt, world, sp) {
    var pl = world.player;
    if (!this.bstate) { this.bstate = 'windup'; this.bt = 0.6; }
    this.bt -= dt;
    if (this.bstate === 'windup') {
      if (this.bt <= 0) {
        this.bstate = 'charge';
        this.bt = 0.4;
        this.chDir = U.norm(pl.x - this.x, pl.y - this.y);
      }
    } else if (this.bstate === 'charge') {
      var ox = this.x, oy = this.y;
      this.x += this.chDir.x * this.speed * 3.2 * dt;
      this.y += this.chDir.y * this.speed * 3.2 * dt;
      this.clampToArena(world);
      if (world.addDot) world.addDot(this.x, this.y, '#ffd54f', 0.16, 3);
      // 铁皮猪：撞墙晕眩（暴露弱点，受击伤害翻倍）
      var moved = U.dist(ox, oy, this.x, this.y);
      var expected = this.speed * 3.2 * dt;
      if (this.bossSpecial === 'stun' && moved < expected * 0.3) {
        this.bstate = 'stunned';
        this.bt = 1.8;
        this.stunned = true;
        if (world.addShake) world.addShake(5);
        if (world.addRing) world.addRing(this.x, this.y, '#fff59d', 42, 0.4);
        if (world.addText) world.addText(this.x, this.y - this.size - 12, '撞墙晕眩！弱点暴露', '#fff59d', 14);
      } else if (this.bt <= 0) {
        this.bstate = 'cooldown'; this.bt = 1.1;
      }
    } else if (this.bstate === 'stunned') {
      // 晕眩中（不动）
      if (this.bt <= 0) { this.stunned = false; this.bstate = 'windup'; this.bt = 0.6; }
    } else {
      var v = U.norm(pl.x - this.x, pl.y - this.y);
      this.x += v.x * sp * 0.3 * dt;
      this.y += v.y * sp * 0.3 * dt;
      if (this.bt <= 0) { this.bstate = 'windup'; this.bt = 0.6; }
    }
    this.clampToArena(world);
  };

  // 环绕型：保持距离绕圈（配合远程射击）
  e.updateCircler = function (dt, world, sp) {
    var pl = world.player;
    var dx = this.x - pl.x, dy = this.y - pl.y;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    var radial = (d - 130) / 130;
    var tangent = { x: -dy / d, y: dx / d };
    var inward = { x: -dx / d, y: -dy / d };
    var dir = U.norm(tangent.x + inward.x * radial * 1.6, tangent.y + inward.y * radial * 1.6);
    this.x += dir.x * sp * dt;
    this.y += dir.y * sp * dt;
    this.clampToArena(world);
  };

  // 自爆型：近身读秒后爆炸
  e.updateExploder = function (dt, world, sp) {
    var pl = world.player;
    var v = U.norm(pl.x - this.x, pl.y - this.y);
    this.x += v.x * sp * dt;
    this.y += v.y * sp * dt;
    this.clampToArena(world);
    if (U.dist(this.x, this.y, pl.x, pl.y) < 48) {
      this.fuseT += dt;
      if (this.fuseT >= 0.7) {
        if (U.dist(this.x, this.y, pl.x, pl.y) < 74 + CD.PLAYER_SIZE) {
          pl.takeDamage(Math.round(this.dmg * 1.5), this);
        }
        if (world.addRing) world.addRing(this.x, this.y, '#ff5722', 74, 0.4);
        if (world.addShake) world.addShake(6);
        this.dead = true;
        onDeath(this, world);
        return;
      }
    } else {
      this.fuseT = 0;
    }
  };

  e.render = function (ctx) {
    var color = CD.ENEMY.colors[Math.min(CD.ENEMY.colors.length - 1, this.tier - 1)];
    // 攻击前摇：红色闪烁预警（玩家可预判躲闪）
    if (this.atkState === 'windup' && Math.floor(this.t * 20) % 2 === 0) color = '#ff5252';
    // 出生缩放 + 呼吸摆动
    var spawnScale = Math.min(1, this.t / 0.25);
    var wob = 1 + 0.05 * Math.sin(this.t * 8 + this.phase);
    var r = this.size * spawnScale * wob;
    var ui = require('./ui.js');
    ctx.save();
    if (this.boss) {
      var pulse = 1 + 0.06 * Math.sin(this.t * 6);
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(this.x, this.y, (this.size + 12) * pulse, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (this.elite || this.mod) {
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r + 8, 0, Math.PI * 2);
      ctx.fillStyle = this.mod ? '#ffd54f' : color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // 受击后仰：横向拉伸 + 纵向压扁；按行为分形状（冲锋菱形/自爆带刺/追击椭圆）
    var sq = this.squash > 0 ? this.squash / 0.14 : 0;
    ctx.beginPath();
    if (this.behavior === 'charger' && !this.boss) {
      // 菱形（冲锋型）
      var rr = r * (1 + sq * 0.7);
      ctx.moveTo(this.x, this.y - rr * 1.35);
      ctx.lineTo(this.x + rr * 1.15, this.y);
      ctx.lineTo(this.x, this.y + rr * 1.35);
      ctx.lineTo(this.x - rr * 1.15, this.y);
      ctx.closePath();
    } else if (this.behavior === 'exploder' && !this.boss) {
      // 带刺圆（自爆型，尖刺随呼吸脉动）
      var spikes = 8;
      for (var sp = 0; sp < spikes; sp++) {
        var sa = (sp / spikes) * Math.PI * 2;
        var inner = r * 0.7, outer = r * (1.15 + Math.sin(this.t * 20) * 0.08);
        var ix = this.x + Math.cos(sa) * inner, iy = this.y + Math.sin(sa) * inner;
        var ox = this.x + Math.cos(sa) * outer, oy = this.y + Math.sin(sa) * outer;
        var na = sa + Math.PI / spikes;
        var nx = this.x + Math.cos(na) * inner, ny = this.y + Math.sin(na) * inner;
        if (sp === 0) ctx.moveTo(ix, iy);
        ctx.lineTo(ox, oy);
        ctx.lineTo(nx, ny);
      }
      ctx.closePath();
    } else {
      // 椭圆/圆（追击/环绕/远程）
      ctx.ellipse(this.x, this.y, r * (1 + sq * 0.7), r * (1 - sq * 0.5), 0, 0, Math.PI * 2);
    }
    // 霓虹发光（暗色 + 发光描边，精英/Boss 更强）
    ctx.save();
    if (this.flash <= 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = this.boss ? 20 : (this.elite || this.mod) ? 14 : 8;
    }
    ctx.fillStyle = this.flash > 0 ? '#ffffff' : color;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = this.boss ? 3 : 2;
    ctx.strokeStyle = this.flash > 0 ? '#ffffff' : color;
    ctx.stroke();
    ctx.restore();
    // 内部核心光点（霓虹生命体的能量核心）
    ctx.save();
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fill();
    ctx.restore();
    // 危险弹幕预警线（远程敌人瞄准期间，越接近射击越亮）
    if (this.ranged && this.aimT > 0) {
      var warnA = Math.min(1, this.aimT / 0.6);
      ctx.globalAlpha = 0.15 + warnA * 0.6;
      ctx.strokeStyle = '#ef5350';
      ctx.lineWidth = 2 + warnA;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(this.aimX, this.aimY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (this.boss) {
      ui.emoji(ctx, this.bossIcon || '👹', this.x, this.y, r * 1.6);
    }
    // 远程标记（有攻击红线的敌人）
    if (this.ranged && !this.boss) {
      ui.emoji(ctx, '🎯', this.x + r + 8, this.y, 10);
    }
    // 精英词缀标记
    if (this.mod) {
      var icon = this.mod === 'fast' ? '💨' : this.mod === 'tank' ? '🛡' : this.mod === 'regen' ? '💚' : '⬆';
      ui.emoji(ctx, icon, this.x, this.y - r - 10, 11);
    }
    // 行为标记
    if (this.behavior === 'charger' && this.bstate === 'windup') {
      ui.emoji(ctx, '⚡', this.x, this.y - r - 12, 12);
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(this.aimX, this.aimY);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (this.behavior === 'circler') {
      ui.emoji(ctx, '🌀', this.x, this.y - r - 12, 11);
    } else if (this.behavior === 'exploder') {
      ui.emoji(ctx, '💥', this.x, this.y - r - 12, 11);
      if (this.fuseT > 0) {
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r + 6 + Math.sin(this.t * 40) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    // 状态提示
    if (this.statuses.freeze) {
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r * 0.7, 0, Math.PI * 2);
      ctx.strokeStyle = '#80d8ff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // 血条（受伤后）
    if (this.hp < this.maxHp) {
      ui.drawProgressBar(ctx, this.x - r, this.y - r - 8, r * 2, 4, this.hp / this.maxHp, '#e53935');
    }
  };

  return e;
}

function applyStatus(e, status) {
  if (!e.statuses[status.type]) {
    e.statuses[status.type] = { type: status.type, dps: status.dps, factor: status.factor || 0.6, until: e.t + status.dur };
  } else {
    // 刷新持续时间，dps 取高者
    var st = e.statuses[status.type];
    st.until = Math.max(st.until, e.t + status.dur);
    if (status.dps > (st.dps || 0)) st.dps = status.dps;
  }
}

function onDeath(e, world, noDrop) {
  var color = CD.ENEMY.colors[Math.min(CD.ENEMY.colors.length - 1, e.tier - 1)];
  // 分层死亡演出：白闪 + 冲击环 + 重力碎片 + 残骸
  world.burst(e.x, e.y, '#ffffff', 6, 220);
  world.burst(e.x, e.y, color, 8);
  if (world.addRing) world.addRing(e.x, e.y, color, e.size * 2.2, 0.28);
  if (world.addDebris) world.addDebris(e.x, e.y, color, e.boss ? 14 : 6);
  if (world.addGhost) world.addGhost(e.x, e.y, color, e.size * 0.8, 0.3);
  if (!noDrop) {
    world.addGold(e.x, e.y, e.gold);
  }
  world.onEnemyKilled && world.onEnemyKilled(e);
  // 分裂
  if (e.split) {
    world.spawnEnemy(e.tier - 2, e.x - e.size, e.y);
    world.spawnEnemy(e.tier - 2, e.x + e.size, e.y);
  }
}

module.exports = { createEnemy: createEnemy };
