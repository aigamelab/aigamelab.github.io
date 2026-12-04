// particles.js — 布朗背景 + 战斗特效（粒子/拖尾/伤害飘字/震屏）
'use strict';

var platform = null;
var bg = [];
var fx = [];
var texts = [];
var rings = [];
var ghosts = [];
var slashes = [];
var beams = [];
var MAX_BG = 60;
var MAX_FX = 500;
var MAX_TEXT = 80;
var MAX_RINGS = 40;
var MAX_GHOSTS = 60;
var MAX_SLASHES = 30;
var MAX_BEAMS = 20;
var shakeMag = 0;
var shakeX = 0;
var shakeY = 0;
var mood = { ratio: 0, boss: false }; // 波次氛围：ratio 0~1 波次进度，boss 是否 Boss 波

function init(plat) {
  platform = plat;
  bg = [];
  var n = Math.floor(MAX_BG * Math.min(plat.width, plat.height) / 720);
  for (var i = 0; i < n; i++) bg.push(spawnBg(plat.width * Math.random(), plat.height * Math.random()));
}

function spawnBg(x, y) {
  return {
    x: x, y: y,
    vx: (Math.random() - 0.5) * 12,
    vy: (Math.random() - 0.5) * 12,
    r: 0.8 + Math.random() * 2,
    a: 0.05 + Math.random() * 0.1
  };
}

function addBurst(x, y, color, n, spd) {
  var i;
  for (i = 0; i < n; i++) {
    if (fx.length >= MAX_FX) return;
    var ang = Math.random() * Math.PI * 2;
    var sp = (spd || 140) * (0.4 + Math.random());
    fx.push({
      x: x, y: y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      life: 0.35 + Math.random() * 0.4,
      t: 0,
      r: 1.5 + Math.random() * 3,
      color: color
    });
  }
}

// 柔和拖尾点 / 枪口火光
function addDot(x, y, color, life, size) {
  if (fx.length >= MAX_FX) return;
  fx.push({ x: x, y: y, vx: 0, vy: 0, life: life || 0.2, t: 0, r: size || 2, color: color });
}

// 伤害飘字
function addText(x, y, text, color, size) {
  if (texts.length >= MAX_TEXT) return;
  texts.push({ x: x, y: y, text: text, color: color, size: size || 13, t: 0, life: 0.7 });
}

function addShake(m) { shakeMag = Math.min(14, shakeMag + m); }

// 扩散冲击环（爆炸/击杀）
function addRing(x, y, color, maxR, life) {
  if (rings.length >= MAX_RINGS) return;
  rings.push({ x: x, y: y, color: color, maxR: maxR || 40, life: life || 0.3, t: 0 });
}

// 残影/死亡残骸（收缩淡出圆）
function addGhost(x, y, color, size, life) {
  if (ghosts.length >= MAX_GHOSTS) return;
  ghosts.push({ x: x, y: y, color: color, size: size || 16, life: life || 0.25, t: 0 });
}

// 挥砍弧（近战挥砍轨迹，弧形淡出）
function addSlash(x, y, angle, arc, range, color) {
  if (slashes.length >= MAX_SLASHES) return;
  slashes.push({ x: x, y: y, angle: angle, arc: arc, range: range, color: color || 'rgba(255,255,255,0.7)', t: 0, life: 0.16 });
}

// 稀有掉落光柱（金色光柱从地面升起）
function addBeam(x, y, color, height) {
  if (beams.length >= MAX_BEAMS) return;
  beams.push({ x: x, y: y, color: color || '#ffd54f', height: height || 120, t: 0, life: 0.7 });
}

// 重力碎片（死亡飞溅）
function addDebris(x, y, color, n) {
  for (var i = 0; i < n; i++) {
    if (fx.length >= MAX_FX) return;
    var ang = Math.random() * Math.PI * 2;
    var sp = 60 + Math.random() * 180;
    fx.push({
      x: x, y: y,
      vx: Math.cos(ang) * sp,
      vy: -Math.abs(Math.sin(ang) * sp) - 40,
      grav: 420,
      life: 0.5 + Math.random() * 0.5,
      t: 0,
      r: 1.5 + Math.random() * 2.5,
      color: color
    });
  }
}

function update(dt) {
  var i, p;
  for (i = 0; i < bg.length; i++) {
    p = bg[i];
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.x < -10) p.x = platform.width + 10;
    if (p.x > platform.width + 10) p.x = -10;
    if (p.y < -10) p.y = platform.height + 10;
    if (p.y > platform.height + 10) p.y = -10;
  }
  for (i = fx.length - 1; i >= 0; i--) {
    p = fx[i];
    p.t += dt;
    if (p.t >= p.life) { fx.splice(i, 1); continue; }
    if (p.grav) p.vy += p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (!p.grav) { p.vx *= 0.92; p.vy *= 0.92; }
  }
  for (i = texts.length - 1; i >= 0; i--) {
    p = texts[i];
    p.t += dt;
    p.y -= 46 * dt;
    if (p.t >= p.life) { texts.splice(i, 1); continue; }
  }
  for (i = rings.length - 1; i >= 0; i--) {
    p = rings[i];
    p.t += dt;
    if (p.t >= p.life) { rings.splice(i, 1); continue; }
  }
  for (i = ghosts.length - 1; i >= 0; i--) {
    p = ghosts[i];
    p.t += dt;
    if (p.t >= p.life) { ghosts.splice(i, 1); continue; }
  }
  for (i = slashes.length - 1; i >= 0; i--) {
    p = slashes[i];
    p.t += dt;
    if (p.t >= p.life) { slashes.splice(i, 1); continue; }
  }
  for (i = beams.length - 1; i >= 0; i--) {
    p = beams[i];
    p.t += dt;
    if (p.t >= p.life) { beams.splice(i, 1); continue; }
  }
  shakeMag *= Math.max(0, 1 - dt * 9);
  shakeX = (Math.random() - 0.5) * 2 * shakeMag;
  shakeY = (Math.random() - 0.5) * 2 * shakeMag;
}

function getShake() { return { x: shakeX, y: shakeY }; }

function setMood(ratio, boss) { mood.ratio = ratio; mood.boss = !!boss; }

function renderBackground(ctx) {
  var w = platform.width, h = platform.height, m = 24;
  var i, p;
  var ratio = mood.ratio || 0;
  // 背景（冷色，随波次微微压暗）
  var g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0d1117');
  g.addColorStop(1, '#101a26');
  ctx.fillStyle = g;
  ctx.fillRect(-m, -m, w + 2 * m, h + 2 * m);
  // 网格
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  ctx.lineWidth = 1;
  var step = 48;
  for (var gx = 0; gx <= w; gx += step) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
  for (var gy = 0; gy <= h; gy += step) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }
  // 暗角（随波次加深）
  var edgeA = 0.45 + ratio * 0.25;
  var vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,' + edgeA + ')');
  ctx.fillStyle = vg;
  ctx.fillRect(-m, -m, w + 2 * m, h + 2 * m);
  // Boss 波：红色氛围
  if (mood.boss) {
    var pulse = 0.25 + 0.12 * Math.sin(Date.now() * 0.006);
    var redGlow = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
    redGlow.addColorStop(0, 'rgba(120,0,0,0)');
    redGlow.addColorStop(1, 'rgba(120,0,0,' + pulse + ')');
    ctx.fillStyle = redGlow;
    ctx.fillRect(-m, -m, w + 2 * m, h + 2 * m);
  }
  // 布朗背景点
  ctx.fillStyle = '#8b949e';
  for (i = 0; i < bg.length; i++) {
    p = bg[i];
    ctx.globalAlpha = p.a;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function renderFx(ctx) {
  var i, p;
  // 特效粒子
  for (i = 0; i < fx.length; i++) {
    p = fx[i];
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 冲击环
  for (i = 0; i < rings.length; i++) {
    p = rings[i];
    var rp = p.t / p.life;
    ctx.globalAlpha = 1 - rp;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 3 * (1 - rp) + 0.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4 + p.maxR * rp, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 残影
  for (i = 0; i < ghosts.length; i++) {
    p = ghosts[i];
    var gp = p.t / p.life;
    ctx.globalAlpha = 0.4 * (1 - gp);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1 - gp * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  // 挥砍弧（近战轨迹）
  for (i = 0; i < slashes.length; i++) {
    p = slashes[i];
    var sp2 = p.t / p.life;
    var halfArc = (p.arc * Math.PI / 180) / 2;
    ctx.globalAlpha = (1 - sp2) * 0.85;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 5 * (1 - sp2) + 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.range * (0.7 + sp2 * 0.35), p.angle - halfArc, p.angle + halfArc);
    ctx.stroke();
  }
  // 稀有掉落光柱（从地面升起）
  for (i = 0; i < beams.length; i++) {
    p = beams[i];
    var bp = p.t / p.life;
    var bw = 16 * (1 - bp) + 3;
    var grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y - p.height);
    grad.addColorStop(0, p.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = (1 - bp) * 0.8;
    ctx.fillStyle = grad;
    ctx.fillRect(p.x - bw / 2, p.y - p.height, bw, p.height);
  }
  // 伤害飘字
  for (i = 0; i < texts.length; i++) {
    p = texts[i];
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.font = 'bold ' + p.size + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}

function render(ctx) {
  renderBackground(ctx);
  renderFx(ctx);
}

module.exports = {
  init: init,
  update: update,
  render: render,
  renderBackground: renderBackground,
  renderFx: renderFx,
  addBurst: addBurst,
  addDot: addDot,
  addText: addText,
  addShake: addShake,
  getShake: getShake,
  setMood: setMood,
  addRing: addRing,
  addGhost: addGhost,
  addDebris: addDebris,
  addSlash: addSlash,
  addBeam: addBeam
};
