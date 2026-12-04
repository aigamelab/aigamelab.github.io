// scene-kit.js — 出发准备：选地图 + 难度（不带入武器，开局固定）
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var CD = require('./config-data.js');
var Audio = require('./audio.js');

var mapRects = [], diffRects = [];
var startBtn = null, backBtn = null;
var selMap = 0, selDiff = 0;

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

module.exports = {
  enter: function () {
    selMap = 0; selDiff = 0;
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    startBtn = { x: w / 2 - 100 * s, y: h - 84 * s, w: 200 * s, h: 52 * s };
    backBtn = { x: 20 * s, y: h - 78 * s, w: 110 * s, h: 44 * s };
  },
  update: function () {
    var taps = Input.drainTaps();
    for (var i = 0; i < taps.length; i++) {
      var t = taps[i];
      if (inRect(t, backBtn)) { Audio.sfx.hit(); core.setScene('menu'); return; }
      for (var m = 0; m < mapRects.length; m++) if (inRect(t, mapRects[m])) { selMap = m; Audio.sfx.hit(); return; }
      for (var d = 0; d < diffRects.length; d++) if (inRect(t, diffRects[d])) { selDiff = d; Audio.sfx.hit(); return; }
      if (inRect(t, startBtn)) {
        var diff = CD.DIFFICULTY[selDiff];
        if (core.state.wallet < diff.cost) {
          Audio.sfx.hit();
          core.toast('金币不足，还差 ' + (diff.cost - core.state.wallet) + ' · 可先去「每日挑战」免费赚金币');
          return;
        }
        core.state.wallet -= diff.cost;
        core.save();
        Audio.unlock();
        Audio.sfx.buy();
        core.setScene('extract', { map: CD.MAPS[selMap].id, difficulty: diff.id, skipTutorial: true });
        return;
      }
    }
  },

  render: function (ctx) {
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    // 每帧重算按钮位置，保证窗口/全屏 resize 后命中区域跟着视口走
    startBtn = { x: w / 2 - 100 * s, y: h - 84 * s, w: 200 * s, h: 52 * s };
    backBtn = { x: 20 * s, y: h - 78 * s, w: 110 * s, h: 44 * s };
    UI.drawText(ctx, '选择地图与难度', w / 2, h * 0.06, { size: Math.round(26 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    UI.drawText(ctx, '🪙 钱包 ' + core.state.wallet + ' · 开局固定 🗡️小刀+🔫手枪（局内捡武器成长）', w / 2, h * 0.13, { size: Math.round(14 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });

    // 地图卡片
    mapRects = [];
    var mw = w * 0.30, mgap = w * 0.025, mx0 = w / 2 - (3 * mw + 2 * mgap) / 2, my = h * 0.22, mh = h * 0.44;
    for (var i = 0; i < CD.MAPS.length; i++) {
      var m = CD.MAPS[i];
      var mr = { x: mx0 + i * (mw + mgap), y: my, w: mw, h: mh };
      mapRects.push(mr);
      var msel = i === selMap;
      UI.drawPanel(ctx, mr, { border: m.color, glow: msel ? m.color : null, fill: msel ? 'rgba(30,40,50,0.92)' : 'rgba(15,20,28,0.6)', radius: 12 });
      UI.emoji(ctx, m.icon, mr.x + mr.w / 2, mr.y + mr.h * 0.14, Math.round(40 * s));
      UI.drawText(ctx, m.name, mr.x + mr.w / 2, mr.y + mr.h * 0.34, { size: Math.round(20 * s), align: 'center', baseline: 'middle', bold: true, color: msel ? UI.COLORS.text : UI.COLORS.sub });
      UI.drawText(ctx, m.desc, mr.x + mr.w / 2, mr.y + mr.h * 0.5, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
      var bossTxt = m.bossPool.map(function (id) { return CD.BOSSES[id].icon; }).join('');
      UI.drawText(ctx, 'Boss ' + bossTxt, mr.x + mr.w / 2, mr.y + mr.h * 0.68, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
      UI.drawText(ctx, m.cols + '×' + m.rows + ' 房间 · 🔑' + m.keyRooms + ' 钥匙房', mr.x + mr.w / 2, mr.y + mr.h * 0.84, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    }

    // 难度按钮
    diffRects = [];
    var dw = 160 * s, dgap = 14 * s, dx0 = w / 2 - (3 * dw + 2 * dgap) / 2, dy = h * 0.72;
    for (i = 0; i < CD.DIFFICULTY.length; i++) {
      var d = CD.DIFFICULTY[i];
      var dr = { x: dx0 + i * (dw + dgap), y: dy, w: dw, h: 46 * s };
      diffRects.push(dr);
      var dsel = i === selDiff;
      UI.drawButton(ctx, dr, d.icon + d.name + ' 🪙' + d.cost, { size: Math.round(14 * s), color: dsel ? d.color : '#2b3340' });
    }

    UI.drawButton(ctx, startBtn, '出发 🪙' + CD.DIFFICULTY[selDiff].cost, { size: Math.round(18 * s), color: UI.COLORS.primary });
    UI.drawButton(ctx, backBtn, CT.back, { size: Math.round(15 * s), color: '#2b3340' });
  }
};
