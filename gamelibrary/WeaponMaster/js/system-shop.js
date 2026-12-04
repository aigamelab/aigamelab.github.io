// system-shop.js — 商店卡片生成与价格
'use strict';

var CD = require('./config-data.js');
var U = require('./utils.js');

function rollRarity(wave, luck) {
  var w = CD.WAVE.rarityWeights(wave);
  var shift = Math.max(-40, Math.min(40, (luck || 0) * 2));
  var weights = {
    common: Math.max(0, w.common - shift),
    uncommon: w.uncommon,
    rare: w.rare,
    epic: Math.max(0, w.epic + shift * 0.4),
    legendary: Math.max(0, w.legendary + shift * 0.4)
  };
  return U.weightedPick(CD.TIER_ORDER, function (r) { return weights[r] || 0; });
}

function priceOf(rarity, wave) {
  return Math.round(CD.RARITY[rarity].price * (1 + wave * 0.05));
}

// 流派保底：偏向「可升级的已拥有武器」与「主流派」，减少"白死"挫败
function randomWeaponDefId(player, noUpgradeWaves) {
  var keys = Object.keys(CD.WEAPON_DEFS);
  var weights = {};
  keys.forEach(function (k) { weights[k] = 1; });
  if (player) {
    var kindCount = { physical: 0, element: 0 };
    player.weapons.forEach(function (w) {
      var d = CD.WEAPON_DEFS[w.defId];
      if (d) kindCount[d.kind] = (kindCount[d.kind] || 0) + 1;
    });
    var domKind = (kindCount.element > kindCount.physical) ? 'element' : 'physical';
    var pity = Math.min(4, noUpgradeWaves || 0);
    for (var i = 0; i < keys.length; i++) {
      var def = CD.WEAPON_DEFS[keys[i]];
      var ownsUpgradeable = player.weapons.some(function (w) { return w.defId === def.id && w.tier < 5; });
      if (ownsUpgradeable) weights[def.id] += 2 + pity * 2;
      if (def.kind === domKind) weights[def.id] += 0.6;
    }
  }
  return U.weightedPick(keys, function (k) { return weights[k]; });
}

function generateCard(wave, luck, player, noUpgradeWaves) {
  var rarity = rollRarity(wave, luck);
  var isWeapon = Math.random() < CD.SHOP.weaponWeight || rarity === 'legendary';
  if (isWeapon) {
    return {
      type: 'weapon',
      defId: randomWeaponDefId(player, noUpgradeWaves),
      tier: CD.RARITY[rarity].tier,
      rarity: rarity,
      price: priceOf(rarity, wave)
    };
  }
  var items = CD.ITEM_DEFS.filter(function (d) { return d.rarity === rarity; });
  if (items.length === 0) {
    return {
      type: 'weapon',
      defId: randomWeaponDefId(player, noUpgradeWaves),
      tier: CD.RARITY[rarity].tier,
      rarity: rarity,
      price: priceOf(rarity, wave)
    };
  }
  var it = U.choice(items);
  return { type: 'item', itemId: it.id, rarity: rarity, price: priceOf(rarity, wave) };
}

function generateCards(wave, luck, player, noUpgradeWaves) {
  var cards = [];
  for (var i = 0; i < CD.SHOP.cards; i++) cards.push(generateCard(wave, luck, player, noUpgradeWaves));
  return cards;
}

module.exports = {
  generateCards: generateCards,
  generateCard: generateCard,
  priceOf: priceOf,
  rollRarity: rollRarity
};
