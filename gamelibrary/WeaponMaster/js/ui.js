// ui.js — 通用绘制组件（深色质感主题：渐变 / 阴影 / 高光 / 层次）
'use strict';

var COLORS = {
  bg: '#0d1117',
  bg2: '#141a23',
  panel: '#1c2530',
  panelHi: '#232e3b',
  border: '#313c49',
  text: '#e6edf3',
  sub: '#8b949e',
  primary: '#4052b6',
  primaryLight: '#5c6bc0',
  accent: '#ff9800',
  danger: '#e53935',
  good: '#43a047'
};

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r || 0, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawText(ctx, text, x, y, opt) {
  opt = opt || {};
  ctx.font = (opt.bold ? 'bold ' : '') + (opt.size || 16) + 'px sans-serif';
  ctx.fillStyle = opt.color || COLORS.text;
  ctx.textAlign = opt.align || 'left';
  ctx.textBaseline = opt.baseline || 'alphabetic';
  if (opt.stroke) {
    ctx.strokeStyle = opt.stroke;
    ctx.lineWidth = opt.strokeWidth || 3;
    ctx.strokeText(text, x, y);
  }
  ctx.fillText(text, x, y);
}

function emoji(ctx, text, x, y, size, align) {
  ctx.font = (size || 24) + 'px sans-serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

// 按钮：底部阴影 + 主体渐变 + 顶部高光 + 边框 + 文字阴影
function drawButton(ctx, rect, label, opt) {
  opt = opt || {};
  var color = opt.color || COLORS.primary;
  var r = opt.radius != null ? opt.radius : 10;
  ctx.save();
  // 底部投影
  roundRect(ctx, rect.x, rect.y + 2.5, rect.w, rect.h, r);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fill();
  // 主体
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
  ctx.fillStyle = opt.disabled ? '#333a43' : color;
  ctx.fill();
  if (!opt.disabled) {
    // 明暗渐变（上亮下暗，立体感）
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
    ctx.clip();
    var g = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = g;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }
  ctx.restore();
  // 边框
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
  ctx.strokeStyle = opt.disabled ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.24)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 文字（带投影，更清晰）
  drawText(ctx, label, rect.x + rect.w / 2, rect.y + rect.h / 2, {
    size: opt.size || 18,
    color: opt.disabled ? COLORS.sub : (opt.textColor || '#fff'),
    align: 'center',
    baseline: 'middle',
    bold: true,
    stroke: 'rgba(0,0,0,0.4)',
    strokeWidth: 3
  });
}

// 面板：渐变背景 + 顶部高光 + 边框 + 可选辉光
function drawPanel(ctx, rect, opt) {
  opt = opt || {};
  var r = opt.radius != null ? opt.radius : 12;
  var fill = opt.fill || COLORS.panel;
  ctx.save();
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
  // 稀有度辉光（外圈）
  if (opt.glow) {
    ctx.save();
    ctx.strokeStyle = opt.glow;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }
  // 底部投影
  roundRect(ctx, rect.x, rect.y + 2, rect.w, rect.h, r);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fill();
  // 主体
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  // 顶部高光 + 底部压暗（层次）
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
  ctx.clip();
  var hi = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  hi.addColorStop(0, 'rgba(255,255,255,0.07)');
  hi.addColorStop(0.55, 'rgba(255,255,255,0)');
  hi.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = hi;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
  // 边框
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, r);
  ctx.strokeStyle = opt.border || COLORS.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

// 进度条：渐变填充 + 顶部高光
function drawProgressBar(ctx, x, y, w, h, ratio, color) {
  ratio = ratio < 0 ? 0 : (ratio > 1 ? 1 : ratio);
  var c = color || COLORS.danger;
  ctx.save();
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fill();
  if (ratio > 0) {
    roundRect(ctx, x, y, Math.max(h, w * ratio), h, h / 2);
    ctx.fillStyle = c;
    ctx.fill();
    // 填充高光
    roundRect(ctx, x, y, Math.max(h, w * ratio), h, h / 2);
    ctx.clip();
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, Math.max(h, w * ratio), h);
  }
  ctx.restore();
}

function drawJoystick(ctx, cx, cy, dx, dy, radius) {
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.arc(cx + dx, cy + dy, radius * 0.45, 0, Math.PI * 2);
  ctx.fillStyle = '#cfd8dc';
  ctx.fill();
  ctx.restore();
}

module.exports = {
  COLORS: COLORS,
  roundRect: roundRect,
  drawText: drawText,
  emoji: emoji,
  drawButton: drawButton,
  drawPanel: drawPanel,
  drawProgressBar: drawProgressBar,
  drawJoystick: drawJoystick
};
