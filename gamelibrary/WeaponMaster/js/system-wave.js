// system-wave.js — 波次敌人生成
'use strict';

var CD = require('./config-data.js');

// 返回 { isBoss, tiers:[...], bossTier }；countMult 用于随机事件叠加敌人数量
function generateWave(wave, diff, countMult) {
  // 每 4 波一个 Boss（挑战局 4/8/12，无尽模式 16/20... 继续）
  var isBoss = wave % 4 === 0;
  var count = Math.round(CD.WAVE.baseCount(wave) * diff.enemyCount * (countMult || 1));
  var maxTier = CD.WAVE.maxTier(wave);
  var highRatio = CD.WAVE.highTierRatio(wave);
  var tiers = [];
  var i;
  if (isBoss) {
    // 护卫小怪约一半
    var minionCount = Math.round(count * 0.5);
    for (i = 0; i < minionCount; i++) {
      tiers.push(rollTier(maxTier, highRatio));
    }
    return { isBoss: true, tiers: tiers, bossTier: maxTier };
  }
  for (i = 0; i < count; i++) {
    tiers.push(rollTier(maxTier, highRatio));
  }
  return { isBoss: false, tiers: tiers, bossTier: 0 };
}

function rollTier(maxTier, highRatio) {
  if (Math.random() < highRatio) return maxTier;
  var m = Math.max(1, maxTier - 1);
  return 1 + Math.floor(Math.pow(Math.random(), 1.5) * m);
}

module.exports = { generateWave: generateWave };
