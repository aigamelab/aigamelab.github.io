// scene-meta.js — 局外成长（天赋树）
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var CD = require('./config-data.js');
var Audio = require('./audio.js');

var rows = [], backBtn = null;

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

function layout() {
  var w = core.platform.width, h = core.platform.height;
  var s = Input.getScale();
  rows = [];
  var y = h * 0.16;
  var rh = h * 0.13;
  for (var i = 0; i < CD.META_UPGRADES.length; i++) {
    var def = CD.META_UPGRADES[i];
    var lv = core.getMetaLv(def.id);
    var cost = CD.metaCost(def, lv);
    var btnW = 140 * s, btnH = 46 * s;
    rows.push({
      def: def, lv: lv, cost: cost, y: y, rh: rh,
      btn: { x: w - 150 * s, y: y + rh / 2 - btnH / 2, w: btnW, h: btnH }
    });
    y += rh;
  }
  backBtn = { x: 20 * s, y: h - 56 * s, w: 120 * s, h: 44 * s };
}

module.exports = {
  enter: function () { layout(); },
  update: function () {
    var taps = Input.drainTaps();
    for (var i = 0; i < taps.length; i++) {
      var t = taps[i];
      if (inRect(t, backBtn)) { Audio.sfx.hit(); core.setScene('menu'); return; }
      for (var j = 0; j < rows.length; j++) {
        if (inRect(t, rows[j].btn)) {
          if (core.buyMeta(rows[j].def.id)) { Audio.sfx.buy(); layout(); }
          else Audio.sfx.hit();
        }
      }
    }
  },
  render: function (ctx) {
    layout(); // 每帧重算，保证窗口/全屏 resize 后命中区域跟着视口走
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    UI.drawText(ctx, '天赋', w / 2, h * 0.06, { size: Math.round(30 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });
    UI.drawText(ctx, '魂：' + core.state.meta, w / 2, h * 0.115, { size: Math.round(18 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var def = r.def;
      var maxed = r.lv >= def.maxLv;
      UI.drawPanel(ctx, { x: 24 * s, y: r.y, w: w - 48 * s, h: r.rh - 6 * s }, { fill: 'rgba(15,20,28,0.6)', radius: 10 });
      UI.emoji(ctx, def.icon, 62 * s, r.y + r.rh / 2, 26 * s);
      UI.drawText(ctx, def.name + '  ' + def.desc, 92 * s, r.y + r.rh / 2 - 9 * s, { size: Math.round(15 * s), color: UI.COLORS.text });
      UI.drawText(ctx, 'Lv ' + r.lv + ' / ' + def.maxLv, 92 * s, r.y + r.rh / 2 + 14 * s, { size: Math.round(12 * s), color: UI.COLORS.sub });
      var label = maxed ? '已满级' : r.cost + ' 魂';
      UI.drawButton(ctx, r.btn, label, { size: Math.round(15 * s), color: maxed ? '#3a4149' : UI.COLORS.primary, disabled: maxed || core.state.meta < r.cost });
    }
    UI.drawButton(ctx, backBtn, CT.back, { size: Math.round(16 * s), color: '#2b3340' });
  }
};
