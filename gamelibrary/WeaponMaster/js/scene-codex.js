// scene-codex.js — 图鉴（撤离带回的收集记录）
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var CD = require('./config-data.js');
var Audio = require('./audio.js');

var backBtn = null;

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

function drawIconGrid(ctx, x0, y0, cols, iconW, gap, list) {
  for (var i = 0; i < list.length; i++) {
    var c = i % cols, r = Math.floor(i / cols);
    var x = x0 + c * (iconW + gap);
    var y = y0 + r * (iconW + gap);
    if (list[i].collected) {
      UI.drawPanel(ctx, { x: x, y: y, w: iconW, h: iconW }, { border: list[i].color, fill: 'rgba(15,20,28,0.7)', radius: 8 });
      UI.emoji(ctx, list[i].icon, x + iconW / 2, y + iconW / 2, iconW * 0.5);
    } else {
      UI.drawPanel(ctx, { x: x, y: y, w: iconW, h: iconW }, { border: 'rgba(255,255,255,0.06)', fill: 'rgba(10,14,20,0.35)', radius: 8 });
      UI.drawText(ctx, '?', x + iconW / 2, y + iconW / 2, { size: Math.round(16), align: 'center', baseline: 'middle', color: 'rgba(255,255,255,0.25)' });
    }
  }
}

module.exports = {
  enter: function () {
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    backBtn = { x: 20 * s, y: h - 56 * s, w: 120 * s, h: 44 * s };
  },
  update: function () {
    var taps = Input.drainTaps();
    for (var i = 0; i < taps.length; i++) {
      if (inRect(taps[i], backBtn)) { Audio.sfx.hit(); core.setScene('menu'); return; }
    }
  },
  render: function (ctx) {
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    backBtn = { x: 20 * s, y: h - 56 * s, w: 120 * s, h: 44 * s }; // 每帧重算，保证 resize 后命中区域跟随视口
    var cd = core.state.codex;
    UI.drawText(ctx, '图鉴', w / 2, h * 0.05, { size: Math.round(30 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.text });

    // 武器图鉴
    var wk = Object.keys(CD.WEAPON_DEFS);
    var wCollected = core.codexCount('weapons');
    UI.drawText(ctx, '武器 ' + wCollected + ' / ' + wk.length, w / 2, h * 0.13, { size: Math.round(16 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });
    var wlist = wk.map(function (id) {
      var def = CD.WEAPON_DEFS[id];
      var t = cd.weapons[id];
      return { icon: def.icon, color: t ? CD.RARITY[CD.TIER_ORDER[Math.min(4, t - 1)]].color : null, collected: !!t };
    });
    var iw = 56 * s, gap = 10 * s, cols = 9;
    drawIconGrid(ctx, (w - cols * iw - (cols - 1) * gap) / 2, h * 0.17, cols, iw, gap, wlist);

    // 词条图鉴
    var iCollected = core.codexCount('items');
    UI.drawText(ctx, '词条 ' + iCollected + ' / ' + CD.ITEM_DEFS.length, w / 2, h * 0.36, { size: Math.round(16 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });
    var ilist = CD.ITEM_DEFS.map(function (def) {
      var t = cd.items[def.id];
      return { icon: def.icon, color: t ? CD.RARITY[def.rarity].color : null, collected: !!t };
    });
    var cols2 = 8;
    drawIconGrid(ctx, (w - cols2 * iw - (cols2 - 1) * gap) / 2, h * 0.40, cols2, iw, gap, ilist);

    // Boss 图鉴
    UI.drawText(ctx, 'Boss 图鉴', w / 2, h * 0.6, { size: Math.round(16 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });
    var bossNames = Object.keys(cd.bosses || {});
    if (bossNames.length === 0) {
      UI.drawText(ctx, '尚未击杀任何 Boss', w / 2, h * 0.66, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    } else {
      for (var i = 0; i < bossNames.length; i++) {
        UI.drawText(ctx, '👹 ' + bossNames[i], w / 2, h * 0.66 + i * 28 * s, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
      }
    }

    // 收藏品（实物展示 + 进度 + 集齐奖励）
    var colAll = Object.keys(CD.COLLECTIBLES);
    var colGot = Object.keys(cd.collectibles || {});
    UI.drawText(ctx, '收藏品 ' + colGot.length + ' / ' + colAll.length + '（击杀 Boss 掉落）', w / 2, h * 0.68, { size: Math.round(15 * s), align: 'center', baseline: 'middle', color: UI.COLORS.accent });
    var cw = 92 * s, cgap = 12 * s, cx0 = w / 2 - (5 * cw + 4 * cgap) / 2, cy = h * 0.72, ch = 92 * s;
    for (var ci = 0; ci < colAll.length; ci++) {
      var cid = colAll[ci];
      var cdef = CD.COLLECTIBLES[cid];
      var got = !!cd.collectibles[cid];
      var cx = cx0 + ci * (cw + cgap);
      UI.drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, { border: got ? '#ffd54f' : 'rgba(255,255,255,0.08)', glow: got ? '#ffd54f' : null, fill: got ? 'rgba(40,36,20,0.85)' : 'rgba(10,14,20,0.4)', radius: 10 });
      UI.emoji(ctx, got ? cdef.icon : '❓', cx + cw / 2, cy + ch * 0.42, 26 * s);
      UI.drawText(ctx, got ? cdef.name : '未收集', cx + cw / 2, cy + ch * 0.82, { size: Math.round(11 * s), align: 'center', baseline: 'middle', color: got ? UI.COLORS.text : UI.COLORS.sub });
    }
    if (colGot.length >= colAll.length) {
      UI.drawText(ctx, '🎁 集齐全部收藏品！奖励 +500 金币', w / 2, h * 0.92, { size: Math.round(14 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.good });
    } else {
      UI.drawText(ctx, '集齐全部收藏品可获 +500 金币', w / 2, h * 0.92, { size: Math.round(13 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
    }

    UI.drawButton(ctx, backBtn, CT.back, { size: Math.round(16 * s), color: '#2b3340' });
  }
};
