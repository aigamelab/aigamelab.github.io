// scene-result.js — 结算界面
'use strict';

var core = require('./core.js');
var UI = require('./ui.js');
var CT = require('./config-text.js');
var Input = require('./input.js');
var Audio = require('./audio.js');
var CD = require('./config-data.js');

var data, restartBtn, menuBtn, shareBtn;

function inRect(t, r) { return t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h; }

module.exports = {
  enter: function (d) {
    data = d || { won: false, stats: {} };
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    var bw = 240 * s, bh = 56 * s;
    restartBtn = { x: w / 2 - bw - 12 * s, y: h * 0.78, w: bw, h: bh };
    menuBtn = { x: w / 2 + 12 * s, y: h * 0.78, w: bw, h: bh };
    shareBtn = { x: w / 2 - 120 * s, y: h * 0.78 + bh + 10 * s, w: 240 * s, h: 44 * s };
  },
  doShare: function () {
    var st = data.stats;
    var title;
    if (st.mode === 'extract') title = st.extracted ? '我在武器大师搜打撤成功撤离了！' : '我在武器大师搜打撤倒在了第 ' + (st.danger + 1) + ' 级危险度';
    else title = '我在武器大师' + (st.mode === 'endless' ? '无尽' : '') + '打到了第 ' + st.wave + ' 波！';
    var desc = '击杀 ' + st.kills + ' · 连杀 ' + (st.maxCombo || 0) + ' · 危险 ' + (st.danger != null ? st.danger : 0);
    desc += ' · 图鉴 ' + (core.codexCount('weapons') + core.codexCount('items') + core.codexCount('bosses') + core.codexCount('collectibles'));
    if (core.platform.share) core.platform.share({ title: title, desc: desc, success: function () { Audio.sfx.buy(); } });
  },
  update: function () {
    var taps = Input.drainTaps();
    for (var i = 0; i < taps.length; i++) {
      var t = taps[i];
      if (inRect(t, restartBtn)) {
        Audio.unlock();
        if (data.stats.mode === 'extract') {
          // 再来一局：直接用上一把的套装+地图重开（扣门票，不够则回整备）
          var k = null;
          for (var ki = 0; ki < CD.KITS.length; ki++) if (CD.KITS[ki].id === data.stats.kit) k = CD.KITS[ki];
          if (k && core.state.wallet >= k.cost) {
            core.state.wallet -= k.cost;
            core.save();
            core.setScene('extract', { kit: data.stats.kit, map: data.stats.map, skipTutorial: true });
          } else {
            core.setScene('kit');
          }
        } else {
          core.setScene('battle', { mode: data.stats.mode || 'normal' });
        }
        return;
      }
      if (inRect(t, menuBtn)) { core.setScene('menu'); return; }
      if (inRect(t, shareBtn)) { this.doShare(); return; }
    }
  },
  render: function (ctx) {
    var w = core.platform.width, h = core.platform.height;
    var s = Input.getScale();
    var bw = 240 * s, bh = 56 * s; // 每帧重算按钮，保证 resize 后命中区域跟随视口
    restartBtn = { x: w / 2 - bw - 12 * s, y: h * 0.78, w: bw, h: bh };
    menuBtn = { x: w / 2 + 12 * s, y: h * 0.78, w: bw, h: bh };
    shareBtn = { x: w / 2 - 120 * s, y: h * 0.78 + bh + 10 * s, w: 240 * s, h: 44 * s };
    var st = data.stats;
    var title;
    var lines;
    if (st.mode === 'extract') {
      title = data.won ? '撤离成功！' : '撤离失败';
      lines = [
        '本局击杀：' + st.kills,
        '搜刮金币：' + st.goldEarned,
        '达到危险度：' + (st.danger != null ? st.danger : 0)
      ];
      var lname = '';
      if (st.map) for (var fm = 0; fm < CD.MAPS.length; fm++) if (CD.MAPS[fm].id === st.map) lname += CD.MAPS[fm].icon + CD.MAPS[fm].name + ' ';
      if (st.kit) for (var f2 = 0; f2 < CD.KITS.length; f2++) if (CD.KITS[f2].id === st.kit) lname += CD.KITS[f2].icon + (CD.KITS[f2].tierName || '') + '·' + CD.KITS[f2].name;
      if (lname) lines.splice(0, 0, lname);
      if (data.won) {
        if (st.missionReward) lines.push('🎯 任务完成「' + st.missionText + '」+🪙' + st.missionReward);
        if (st.walletEarned) lines.push('💰 卖出 ' + st.soldItems + ' 件，金币 +' + st.walletEarned);
        lines.push('📖 图鉴：武器 ' + st.codexWeapons + ' · Boss ' + st.codexBosses);
      } else {
        if (st.lostGold) lines.push('💸 损失金币 -' + st.lostGold);
        if (st.lootLost) lines.push('📦 本局搜到的战利品丢失 ×' + st.lootLost);
        lines.push('带入武器已保留（装备不掉落）');
      }
    } else {
      title = data.won ? CT.resultWin : CT.resultLose;
      var waveLine = st.mode === 'endless' ? '无尽波次：' + st.wave : '存活波次：' + st.wave + ' / ' + CD.WAVE.total;
      lines = [
        waveLine,
        '本局击杀：' + st.kills,
        '最高连杀：' + st.maxCombo,
        '累计金币：' + st.goldEarned
      ];
      if (st.mode === 'daily') lines.push('每日挑战');
      if (st.danger != null) lines.push('危险等级：' + st.danger + ' / ' + CD.DANGER_MAX);
    }
    if (st.dailyCollectible) {
      var dc = CD.COLLECTIBLES[st.dailyCollectible];
      if (dc) lines.push('今日收藏 +' + dc.icon + dc.name);
    }
    if (st.metaEarned) lines.push('获得魂 +' + st.metaEarned);
    UI.drawText(ctx, title, w / 2, h * 0.15, { size: Math.round(42 * s), align: 'center', baseline: 'middle', bold: true, color: data.won ? UI.COLORS.good : UI.COLORS.danger });
    var y = h * 0.30;
    for (var i = 0; i < lines.length; i++) {
      UI.drawText(ctx, lines[i], w / 2, y, { size: Math.round(19 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
      y += 30 * s;
    }
    // 战利品清单（撤离成功逐条展示带回物品）
    if (st.mode === 'extract' && data.won && st.lootList && st.lootList.length) {
      UI.drawText(ctx, '—— 带回战利品 ——', w / 2, y, { size: Math.round(16 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.accent });
      y += 26 * s;
      var showN = Math.min(5, st.lootList.length);
      for (i = 0; i < showN; i++) {
        var lit = st.lootList[i];
        UI.drawText(ctx, lit.name + '　+🪙' + lit.value, w / 2, y, { size: Math.round(14 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
        y += 21 * s;
      }
      if (st.lootList.length > showN) {
        UI.drawText(ctx, '…还有 ' + (st.lootList.length - showN) + ' 件', w / 2, y, { size: Math.round(12 * s), align: 'center', baseline: 'middle', color: UI.COLORS.sub });
        y += 18 * s;
      }
    }
    if (st.newlyUnlocked && st.newlyUnlocked.length) {
      UI.drawText(ctx, '解锁新角色！', w / 2, y + 6 * s, { size: Math.round(20 * s), align: 'center', baseline: 'middle', bold: true, color: UI.COLORS.accent });
      y += 34 * s;
      for (i = 0; i < st.newlyUnlocked.length; i++) {
        var ch = null;
        for (var j = 0; j < CD.CHARACTERS.length; j++) if (CD.CHARACTERS[j].id === st.newlyUnlocked[i]) ch = CD.CHARACTERS[j];
        if (ch) UI.drawText(ctx, ch.icon + ' ' + ch.name, w / 2, y, { size: Math.round(18 * s), align: 'center', baseline: 'middle', color: UI.COLORS.text });
        y += 28 * s;
      }
    }
    UI.drawButton(ctx, restartBtn, CT.restart, { size: Math.round(20 * s), color: UI.COLORS.primary });
    UI.drawButton(ctx, menuBtn, CT.menu, { size: Math.round(20 * s), color: '#2b3340' });
    UI.drawButton(ctx, shareBtn, '分享战绩', { size: Math.round(16 * s), color: UI.COLORS.accent });
  }
};
