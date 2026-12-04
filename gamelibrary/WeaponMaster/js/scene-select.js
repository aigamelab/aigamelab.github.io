// scene-select.js — 角色选择 + 危险等级选择
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var CD = require('./config-data.js');
var Audio = require('./audio.js');

var selChar, danger, mode, cells, minusBtn, plusBtn, startBtn, backBtn, modeBtn;

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

function layout() {
  var w = core.platform.width, h = core.platform.height;
  var s = Input.getScale();
  var cols = 4, rows = 2;
  var cw = w * 0.21, ch = h * 0.22;
  var gapX = w * 0.02, gapY = h * 0.04;
  var totalW = cols * cw + (cols - 1) * gapX;
  var startX = w / 2 - totalW / 2;
  var startY = h * 0.13;
  cells = [];
  for (var i = 0; i < CD.CHARACTERS.length; i++) {
    var c = i % cols, r = Math.floor(i / cols);
    cells.push({ x: startX + c * (cw + gapX), y: startY + r * (ch + gapY), w: cw, h: ch, ch: CD.CHARACTERS[i] });
  }
  var diffY = startY + rows * (ch + gapY) + h * 0.03;
  var bw = 56 * s, bh = 48 * s;
  minusBtn = { x: w / 2 - 150 * s, y: diffY, w: bw, h: bh };
  plusBtn = { x: w / 2 + 150 * s - bw, y: diffY, w: bw, h: bh };
  startBtn = { x: w / 2 - 180 * s, y: diffY + bh + 26 * s, w: 200 * s, h: 56 * s };
  modeBtn = { x: w / 2 + 36 * s, y: diffY + bh + 26 * s, w: 150 * s, h: 56 * s };
  backBtn = { x: 20 * s, y: h - 56 * s, w: 120 * s, h: 44 * s };
}

module.exports = {
  enter: function () {
    selChar = core.state.characterId;
    danger = core.state.danger != null ? core.state.danger : 0;
    mode = 'normal';
    layout();
  },
  update: function () {
    var taps = Input.drainTaps();
    for (var i = 0; i < taps.length; i++) {
      var t = taps[i];
      var j;
      if (inRect(t, startBtn)) {
        Audio.unlock();
        Audio.sfx.buy();
        core.state.characterId = selChar;
        core.state.danger = danger;
        core.save();
        core.setScene('battle', { mode: mode });
        return;
      }
      if (inRect(t, backBtn)) { Audio.sfx.hit(); core.setScene('menu'); return; }
      if (inRect(t, minusBtn)) { danger = Math.max(0, danger - 1); Audio.sfx.hit(); }
      if (inRect(t, plusBtn)) { danger = Math.min(CD.DANGER_MAX, danger + 1); Audio.sfx.hit(); }
      if (inRect(t, modeBtn) && core.state.endlessUnlocked) { mode = mode === 'endless' ? 'normal' : 'endless'; Audio.sfx.hit(); }
      for (j = 0; j < cells.length; j++) {
        if (inRect(t, cells[j]) && core.isUnlocked(cells[j].ch.id)) {
          selChar = cells[j].ch.id;
          Audio.sfx.pickup();
        }
      }
    }
  },
  render: function (ctx) {
    layout(); // 每帧重算，保证窗口/全屏 resize 后命中区域跟着视口走
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    UI.drawText(ctx, CT.training + ' · ' + CT.charSelect, w / 2, h * 0.05, { size: Math.round(30 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      var unlocked = core.isUnlocked(c.ch.id);
      var selected = selChar === c.ch.id;
      UI.drawPanel(ctx, c, { border: selected ? UI.COLORS.primaryLight : (unlocked ? UI.COLORS.border : 'rgba(255,255,255,0.06)'), fill: selected ? '#2a3350' : (unlocked ? UI.COLORS.panel : 'rgba(20,24,30,0.5)') });
      if (unlocked) {
        UI.emoji(ctx, c.ch.icon, c.x + c.w / 2, c.y + c.h * 0.3, Math.round(28 * s));
        UI.drawText(ctx, c.ch.name, c.x + c.w / 2, c.y + c.h * 0.62, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text, bold: true });
      } else {
        UI.drawText(ctx, '🔒', c.x + c.w / 2, c.y + c.h * 0.4, { size: Math.round(24 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
        UI.drawText(ctx, CT.locked, c.x + c.w / 2, c.y + c.h * 0.7, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      }
    }
    // 危险等级步进器
    UI.drawText(ctx, CT.danger, w / 2, minusBtn.y - 6 * s, { size: Math.round(14 * s), align: 'center', baseline: 'bottom', color: UI.COLORS.sub });
    UI.drawButton(ctx, minusBtn, '−', { size: Math.round(24 * s), color: '#2b3340' });
    UI.drawButton(ctx, plusBtn, '+', { size: Math.round(24 * s), color: '#2b3340' });
    var dp = CD.dangerParams(danger);
    UI.drawText(ctx, String(danger), w / 2, minusBtn.y + minusBtn.h / 2, { size: Math.round(34 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.accent });
    var desc = '敌人 +' + Math.round((dp.enemyCount - 1) * 100) + '% · 属性 +' + Math.round((dp.enemyStats - 1) * 100) + '% · 金币 +' + Math.round((dp.gold - 1) * 100) + '%';
    UI.drawText(ctx, desc, w / 2, minusBtn.y + minusBtn.h + 14 * s, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    UI.drawButton(ctx, startBtn, CT.start, { size: Math.round(20 * s), color: UI.COLORS.primary });
    var modeLabel = mode === 'endless' ? '无尽' : '挑战局';
    var modeDisabled = !core.state.endlessUnlocked;
    UI.drawButton(ctx, modeBtn, modeDisabled ? '无尽 🔒' : modeLabel, { size: Math.round(16 * s), color: mode === 'endless' ? UI.COLORS.accent : '#2b3340', disabled: modeDisabled });
    UI.drawButton(ctx, backBtn, CT.back, { size: Math.round(16 * s), color: '#2b3340' });
  }
};
