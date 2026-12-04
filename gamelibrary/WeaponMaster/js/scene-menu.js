// scene-menu.js — 主菜单（突出主入口，信息分组）
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var Audio = require('./audio.js');
var CD = require('./config-data.js');

var extractBtn = null, trainBtn = null, dailyBtn = null, codexBtn = null, metaBtn = null;

function layout() {
  var w = core.platform.width, h = core.platform.height;
  var s = Input.getScale();
  var mainW = 320 * s, mainH = 66 * s;
  var subW = 150 * s, subH = 46 * s, subGap = 14 * s;
  var subTotal = 4 * subW + 3 * subGap;
  var subX0 = w / 2 - subTotal / 2;
  var subY = h * 0.56;
  return {
    extractBtn: { x: w / 2 - mainW / 2, y: h * 0.36, w: mainW, h: mainH },
    trainBtn: { x: subX0, y: subY, w: subW, h: subH },
    dailyBtn: { x: subX0 + (subW + subGap), y: subY, w: subW, h: subH },
    codexBtn: { x: subX0 + (subW + subGap) * 2, y: subY, w: subW, h: subH },
    metaBtn: { x: subX0 + (subW + subGap) * 3, y: subY, w: subW, h: subH }
  };
}

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

module.exports = {
  enter: function () {
    var l = layout();
    extractBtn = l.extractBtn;
    trainBtn = l.trainBtn;
    dailyBtn = l.dailyBtn;
    codexBtn = l.codexBtn;
    metaBtn = l.metaBtn;
  },
  update: function () {
    var taps = Input.drainTaps();
    for (var i = 0; i < taps.length; i++) {
      if (inRect(taps[i], extractBtn)) {
        Audio.unlock();
        core.setScene('kit');
      } else if (inRect(taps[i], trainBtn)) {
        Audio.unlock();
        core.setScene('select');
      } else if (inRect(taps[i], dailyBtn)) {
        Audio.unlock();
        core.setScene('extract', { kit: core.getDailyKit(), daily: true, skipTutorial: true });
      } else if (inRect(taps[i], codexBtn)) {
        Audio.unlock();
        core.setScene('codex');
      } else if (inRect(taps[i], metaBtn)) {
        Audio.unlock();
        core.setScene('meta');
      }
    }
  },
  render: function (ctx) {
    // 每帧重算布局，保证窗口/全屏 resize 后按钮命中区域跟着视口走
    var l = layout();
    extractBtn = l.extractBtn;
    trainBtn = l.trainBtn;
    dailyBtn = l.dailyBtn;
    codexBtn = l.codexBtn;
    metaBtn = l.metaBtn;
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    // 标题
    UI.drawText(ctx, CT.title, w / 2, h * 0.13, { size: Math.round(60 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.primaryLight, stroke: 'rgba(0,0,0,0.5)', strokeWidth: 4 });
    UI.drawText(ctx, CT.subtitle, w / 2, h * 0.13 + 42 * s, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    // 顶部信息条
    var sb = core.state.secureBox || { slots: 1 };
    UI.drawText(ctx, '第 ' + core.getSeason() + ' 赛季 · 🪙' + core.state.wallet + ' · 🜲' + core.state.meta + ' · 🔒' + sb.slots + '格保险箱', w / 2, h * 0.24, { size: Math.round(14 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });
    // 今日挑战 + 收藏
    var daily = core.getDaily();
    var dailyCol = CD.COLLECTIBLES[core.getDailyCollectible()];
    UI.drawText(ctx, '今日挑战 ' + daily.char.icon + daily.char.name + ' · ' + daily.mod.name + '　｜　今日收藏 ' + dailyCol.icon + dailyCol.name, w / 2, h * 0.30, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
    // 主入口
    UI.drawButton(ctx, extractBtn, '🎯 搜打撤', { size: Math.round(26 * s), color: UI.COLORS.accent });
    // 次入口
    UI.drawButton(ctx, trainBtn, CT.training, { size: Math.round(16 * s), color: UI.COLORS.panel });
    UI.drawButton(ctx, dailyBtn, '每日挑战', { size: Math.round(16 * s), color: UI.COLORS.panel });
    UI.drawButton(ctx, codexBtn, '图鉴', { size: Math.round(16 * s), color: UI.COLORS.panel });
    UI.drawButton(ctx, metaBtn, '天赋', { size: Math.round(16 * s), color: UI.COLORS.panel });
    // 最佳记录
    var best = core.state.best;
    UI.drawText(ctx, '最佳：第 ' + best.wave + ' 波 · 击杀 ' + best.kills, w / 2, h * 0.70, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    UI.drawText(ctx, Input.isTouch() ? CT.touchHint : CT.keyboardHint, w / 2, h - 24 * s, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
  }
};
