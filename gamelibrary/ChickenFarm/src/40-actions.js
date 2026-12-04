/* =========================================================
   玩家操作
   ========================================================= */
function canPay(cost, thing) {
  if (state.coins + 1e-9 >= cost) return true;
  showToast('还差 ' + fmt(cost - state.coins) + ' 金币' + (thing ? '才能' + thing : ''), 'warn', 2000);
  Sound.play('error');
  Platform.haptic('heavy');
  return false;
}

function buyHen() {
  const wasNewbie = state.newbieHenDiscount > 0;
  const cost = getHenCost();
  if (!canPay(cost, '买母鸡')) return;
  state.coins = roundMoney(state.coins - cost);
  state.hens += 1;
  state.henTiers[0] = (state.henTiers[0] || 0) + 1;
  if (wasNewbie) state.newbieHenDiscount = 0;
  spawnHenVisual(1, { pop: true });
  pushFloat(wasNewbie ? '🐔 +1 · 半价' : '🐔 +1', 0.5, 0.56, '#2F6B62', 18);
  if (wasNewbie) showToast('开张头一只新母鸡半价。' + (state.starterHenName || '咕咕') + '有了新伙伴。', 'gold', 2600);
  noteUpgrade();
  if ((state.tutorialStep || 0) === 2) advanceTutorial(3);
  Sound.play('buy');
  Platform.haptic('medium');
  saveGame(true);
}

function buyEgg() {
  if (!isFeatureUnlocked('processing0')) return false;
  if (state.incubatorRemaining > 0) {
    showToast('种蛋正在孵化，还需要 ' + Math.ceil(state.incubatorRemaining / 1000) + ' 秒', 'info', 1800);
    return;
  }
  if (!canPay(CONFIG.incubatorCost, '放入种蛋')) return;
  state.coins = roundMoney(state.coins - CONFIG.incubatorCost);
  state.incubatorRemaining = CONFIG.incubatorMs;
  showToast('🥚 种蛋放进了孵化窝，' + Math.round(CONFIG.incubatorMs / 1000) + ' 秒后孵出一只小鸡', 'info', 2400);
  noteUpgrade();
  Sound.play('buy');
  Platform.haptic('medium');
  saveGame(true);
}

function buyRooster() {
  if (!isUnlocked('rooster')) { showUnlockToast('rooster'); return; }
  const slots = getRoosterSlots();
  if (state.roosters >= slots) {
    showToast('当前等级的公鸡栏位已满，提升农场等级可解锁更多', 'warn', 2200);
    return;
  }
  const cost = getRoosterCost();
  if (!canPay(cost, '买公鸡')) return;
  state.coins = roundMoney(state.coins - cost);
  state.roosters += 1;
  spawnRoosterVisual({ pop: true });
  showToast('🐓 公鸡入住鸡舍！它会定时带来新的小鸡', 'success', 2400);
  noteUpgrade();
  Sound.play('crow');
  Platform.haptic('medium');
  saveGame(true);
}

function mergeHens() {
  if (!isUnlocked('merge')) { showUnlockToast('merge'); return; }
  const candidate = getMergeCandidate();
  if (!candidate) {
    showToast('需要两只同阶母鸡才能二合一', 'info', 1800);
    return;
  }
  if (!canPay(candidate.cost, '合成高阶母鸡')) return;
  state.coins = roundMoney(state.coins - candidate.cost);
  removeHenVisuals(candidate.fromIndex + 1, 2);
  state.henTiers[candidate.fromIndex] = Math.max(0, (state.henTiers[candidate.fromIndex] || 0) - 2);
  state.henTiers[candidate.toIndex] = (state.henTiers[candidate.toIndex] || 0) + 1;
  state.hens = state.henTiers.reduce((s, n) => s + n, 0);
  if (!Array.isArray(state.roster)) state.roster = [];
  state.roster.push({
    id: 'retire-' + nowMs(), name: '退休的' + candidate.fromBreed.name,
    tier: candidate.fromIndex + 1, bornDay: state.dayNumber,
    note: '二合一后退休，进了名册', honor: false
  });
  if (state.roster.length > 30) state.roster.splice(0, state.roster.length - 30);
  addDiary('两只' + candidate.fromBreed.name + '合成了' + candidate.toBreed.name, '🧬');
  const newHen = spawnHenVisual(candidate.toIndex + 1, { pop: true });
  if (newHen) {
    newHen.popAt = nowMs();
    addSparkles(newHen.x, 0.56, '#FFD56B', 16);
  }
  showToast('🧬 二合一成功：' + candidate.toBreed.name
    + '，蛋值 ×' + candidate.toBreed.multiplier + '，产量不变！', 'gold', 3200);
  noteUpgrade();
  Sound.play('hatch');
  Platform.haptic('medium');
  saveGame(true);
}

function refillFeed() {
  const cap = getFeedCap();
  const need = cap - state.feed;
  if (need <= 0) { showToast('🌾 食物罐已经装满了', 'info', 1500); return false; }
  const amount = Math.min(CONFIG.feedRefillAmount, need);
  const cost = Math.ceil(amount * (CONFIG.feedRefillCost / CONFIG.feedRefillAmount));
  if (!canPay(cost, '补充食物')) return false;
  state.coins -= cost;
  state.feed += amount;
  state.feedRefills = (state.feedRefills || 0) + 1;
  pushFloat('+' + amount + ' 🌾', 0.18, 0.6, '#8A6A28', 15);
  Sound.play('feed');
  Platform.haptic('light');
  saveGame(true);
  return true;
}
function refillWater() {
  const cap = getWaterCap();
  const need = cap - state.water;
  if (need <= 0) { showToast('💧 清水罐已经装满了', 'info', 1500); return false; }
  const amount = Math.min(CONFIG.waterRefillAmount, need);
  const cost = Math.ceil(amount * (CONFIG.waterRefillCost / CONFIG.waterRefillAmount));
  if (!canPay(cost, '补充清水')) return false;
  state.coins -= cost;
  state.water += amount;
  state.waterRefills = (state.waterRefills || 0) + 1;
  pushFloat('+' + amount + ' 💧', 0.82, 0.6, '#2C7A97', 15);
  Sound.play('water');
  Platform.haptic('light');
  saveGame(true);
  return true;
}
function upgradeFeed() {
  const cost = getTroughUpgradeCost(state.feedLevel);
  if (!canPay(cost, '升级食物罐')) return;
  state.coins -= cost;
  state.feedLevel += 1;
  showToast('🌾 食物罐升到 Lv.' + state.feedLevel + '，容量提升，鸡群吃得更从容！', 'success', 2400);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeWater() {
  const cost = getTroughUpgradeCost(state.waterLevel);
  if (!canPay(cost, '升级清水罐')) return;
  state.coins -= cost;
  state.waterLevel += 1;
  showToast('💧 清水罐升到 Lv.' + state.waterLevel + '，容量提升，鸡群喝水更方便！', 'success', 2400);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeFeedPipe() {
  if (!isFeatureUnlocked('feedPipe')) return false;
  const cost = getPipeUpgradeCost('feed');
  if (!canPay(cost, state.feedPipeLevel === 0 ? '建造食物管道' : '升级食物管道')) return;
  const building = state.feedPipeLevel === 0;
  state.coins = roundMoney(state.coins - cost);
  state.feedPipeLevel += 1;
  state.feedPipeRate = Math.min(state.feedPipeRate, getFeedPipeMax());
  showToast(building
    ? '🚿 自动食物管道建成，可在下方设定投喂速率'
    : '🚿 食物管道升到 Lv.' + state.feedPipeLevel + '，速率上限 ' + getFeedPipeMax().toFixed(1) + '/秒', 'success', 2600);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeWaterPipe() {
  if (!isFeatureUnlocked('waterPipe')) return false;
  const cost = getPipeUpgradeCost('water');
  if (!canPay(cost, state.waterPipeLevel === 0 ? '建造清水管道' : '升级清水管道')) return;
  const building = state.waterPipeLevel === 0;
  state.coins = roundMoney(state.coins - cost);
  state.waterPipeLevel += 1;
  state.waterPipeRate = Math.min(state.waterPipeRate, getWaterPipeMax());
  showToast(building
    ? '🚿 自动清水管道建成，可在下方设定补水速率'
    : '🚿 清水管道升到 Lv.' + state.waterPipeLevel + '，速率上限 ' + getWaterPipeMax().toFixed(1) + '/秒', 'success', 2600);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function adjustPipeRate(kind, delta) {
  const current = kind === 'feed' ? state.feedPipeRate : state.waterPipeRate;
  const max = kind === 'feed' ? getFeedPipeMax() : getWaterPipeMax();
  if (max <= 0) return;
  const next = round1(clamp(current + delta * CONFIG.pipeRateStep, 0, max));
  if (kind === 'feed') {
    state.feedPipeRate = next;
    if (next <= 0) state.feedPipeAccum = 0;
  } else {
    state.waterPipeRate = next;
    if (next <= 0) state.waterPipeAccum = 0;
  }
  Sound.play('click');
  saveGame(true);
}

function buildBothPipes() {
  const needFeed = (state.feedPipeLevel || 0) <= 0;
  const needWater = (state.waterPipeLevel || 0) <= 0;
  const cost = (needFeed ? (CONFIG.feedPipeUpgradeBase || 40) : 0)
    + (needWater ? (CONFIG.waterPipeUpgradeBase || 40) : 0);
  if (cost <= 0) {
    state.feedPipeRate = Math.max(state.feedPipeRate || 0, CONFIG.pipeDefaultRate || 0.4);
    state.waterPipeRate = Math.max(state.waterPipeRate || 0, CONFIG.pipeDefaultRate || 0.4);
    return true;
  }
  if (!canPay(cost, '建造自动管道')) return false;
  state.coins = roundMoney(state.coins - cost);
  state.feedPipeLevel = Math.max(1, state.feedPipeLevel || 0);
  state.waterPipeLevel = Math.max(1, state.waterPipeLevel || 0);
  state.feedPipeRate = Math.max(state.feedPipeRate || 0, CONFIG.pipeDefaultRate || 0.4);
  state.waterPipeRate = Math.max(state.waterPipeRate || 0, CONFIG.pipeDefaultRate || 0.4);
  showToast('🚿 自动补料补水管道建成，默认速率 0.4/秒', 'success', 2600);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
  return true;
}

function buildStageFeature(stage) {
  if (!stage || stage.action !== 'build') return false;
  if (isStageBuilt(stage)) return true;
  if (stage.build === 'pipes') buildBothPipes();
  else if (stage.build === 'topBelt') upgradeTopBelt();
  else if (stage.build === 'bottomBelt') upgradeBottomBelt();
  else if (/^processing[0-3]$/.test(stage.build)) upgradeProcessing(Number(stage.build.slice(10)));
  else if (stage.build === 'rooster') buyRooster();
  else if (stage.build === 'guard') upgradeGuard();
  else if (stage.build === 'light' || stage.build === 'music') upgradeAmbience(stage.build);
  else return false;
  return isStageBuilt(stage);
}

function runStageAction() {
  if (!unlockCard) return;
  const stage = getStageConfig(unlockCard.stageId);
  if (!stage) { dismissUnlockCard(); return; }
  if (stage.action === 'build') {
    if (buildStageFeature(stage)) completeStage(stage);
    return;
  }
  if (stage.action === 'openOrders') {
    if (!isFeatureUnlocked('orders')) unlockStageFeatures(stage);
    completeStage(stage, true);
    openDrawerPage('orders', null, {});
    return;
  }
  if (stage.action === 'openHome') {
    if (!isFeatureUnlocked('life')) unlockStageFeatures(stage);
    state.lifeEntered = true;
    completeStage(stage, true);
    startViewTransition(1);
    return;
  }
  if (stage.action === 'openDaily') {
    if (!isFeatureUnlocked('daily')) unlockStageFeatures(stage);
    completeStage(stage, true);
    openDrawerPage('daily', null, {});
    return;
  }
  if (stage.action === 'openCoop') {
    openDrawerPage('coop', null, {});
    return;
  }
  dismissUnlockCard();
}

function upgradeEggPrice() {
  const wasFree = state.newbieFreeUpgrade > 0;
  const cost = getEggPriceUpgradeCost();
  if (!canPay(cost, '升级收购价')) return;
  state.coins -= cost;
  state.eggPriceLevel += 1;
  if (wasFree) state.newbieFreeUpgrade = 0;
  showToast(wasFree
    ? '🧾 开张优惠：首次升价免费！收购价升到 ' + fmtPrice(getEggPrice()) + ' 金币/枚。'
    : '🥚 收购价升到 ' + fmtPrice(getEggPrice()) + ' 金币/枚！', 'success', wasFree ? 3000 : 2200);
  noteUpgrade();
  if ((state.tutorialStep || 0) === 3) advanceTutorial(4);
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeGolden() {
  if (!isGoldenUnlocked()) {
    showToast('金蛋还没解锁，继续经营农场吧', 'info', 2200);
    return;
  }
  if (getGoldenChance() >= CONFIG.goldenChanceCap - 1e-9) {
    showToast('金蛋概率已经达到上限', 'info', 1600);
    return;
  }
  const cost = getGoldenUpgradeCost();
  if (!canPay(cost, '提升金蛋概率')) return;
  state.coins = roundMoney(state.coins - cost);
  state.goldenLevel += 1;
  showToast('✨ 金蛋概率提升到 ' + Math.round(getGoldenChance() * 100) + '%！', 'success', 2200);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeTopBelt() {
  if (!isFeatureUnlocked('topBelt')) return false;
  const cost = getTopBeltCost();
  if (!canPay(cost, state.topBeltLevel === 0 ? '建造上层传送带' : '升级上层传送带')) return;
  const building = state.topBeltLevel === 0;
  state.coins = roundMoney(state.coins - cost);
  state.topBeltLevel += 1;
  showToast(building ? '⚙️ 上层传送带建造完成，鸡蛋会自动向左送往落蛋口' : '⚙️ 上层传送带升到 Lv.' + state.topBeltLevel, 'success', 2400);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeBottomBelt() {
  if (!isFeatureUnlocked('bottomBelt')) return false;
  const cost = getBottomBeltCost();
  if (!canPay(cost, state.bottomBeltLevel === 0 ? '建造下层传送带' : '升级下层传送带')) return;
  const building = state.bottomBeltLevel === 0;
  state.coins = roundMoney(state.coins - cost);
  state.bottomBeltLevel += 1;
  showToast(building ? '⚙️ 下层传送带建造完成，鸡蛋会自动向右送进卖蛋机' : '⚙️ 下层传送带升到 Lv.' + state.bottomBeltLevel, 'success', 2400);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}
function upgradeProcessing(index) {
  if (!isFeatureUnlocked('processing' + index)) return false;
  const slot = CONFIG.processingSlots[index];
  if (!slot) return;
  const level = getProcessingLevel(index);
  const cost = getProcessingUpgradeCost(index);
  if (!canPay(cost, (level > 0 ? '升级' : '安装') + slot.name)) return;
  state.coins = roundMoney(state.coins - cost);
  state.processingLevels[index] = level + 1;
  if (level === 0) {
    const bit = 1 << index;
    eggs.forEach(e => { if (e.zone === 'warehouse' && e.x >= slot.x) e.processing |= bit; });
  }
  machineFlash[index] = 0.5;
  addSparkles(slot.x, 0.72, '#FFE5A0', 8);
  showToast((level > 0 ? '🧪 ' + slot.name + '升到 Lv.' + (level + 1) : '🧪 安装了' + slot.name + '加工站')
    + '，每枚蛋售价 +' + ((level + 1) * slot.bonusPerLevel) + '%！', 'success', 2400);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}

function toggleAmbience(kind) {
  const level = getAmbienceLevel(kind);
  if (level <= 0) { upgradeAmbience(kind); return; }
  const key = kind === 'music' ? 'musicOn' : 'lightOn';
  state[key] = !state[key];
  const isOn = state[key];
  if (kind === 'music') {
    if (isOn && state.soundOn) Music.start(level);
    else Music.stop();
  }
  const upkeep = level * (kind === 'music' ? CONFIG.musicUpkeepPerLevel : CONFIG.lightUpkeepPerLevel);
  if (kind === 'music') {
    showToast(isOn ? '🎵 音乐开启，产蛋速度 +' + Math.round(getAmbienceBonus('music') * 100) + '%，每分钟 -' + (upkeep * 60).toFixed(1) + '💰'
      : '🎵 音乐关闭，停止扣费。', isOn ? 'success' : 'info', 2200);
  } else if (isOn) {
    showToast(isNightTime() ? '💡 夜间照明开启，母鸡继续产蛋，夜晚恢复常速'
      : '💡 灯光已打开；白天不影响产蛋，仍会扣费，夜里会自动生效。', 'info', 2600);
  } else {
    showToast(isNightTime() ? '💡 灯光关闭，母鸡会睡觉；夜晚自动快进 ×' + CONFIG.nightSleepTimeScale
      : '💡 灯光关闭，停止扣费。', 'info', 2200);
  }
  Sound.play(isOn ? 'toggle' : 'click');
  Platform.haptic('light');
  saveGame(true);
}
function upgradeAmbience(kind) {
  if (!isFeatureUnlocked(kind === 'music' ? 'music' : 'light')) return false;
  const level = getAmbienceLevel(kind);
  if (level >= CONFIG.ambienceMaxLevel) {
    showToast(kind === 'music' ? '🎵 留声机已经满级' : '💡 暖光灯已经满级', 'info', 1600);
    return;
  }
  const cost = getAmbienceUpgradeCost(kind);
  if (!canPay(cost, level === 0 ? '建造' + (kind === 'music' ? '留声机' : '暖光灯') : '升级' + (kind === 'music' ? '音乐' : '灯光'))) return;
  state.coins = roundMoney(state.coins - cost);
  if (kind === 'music') {
    state.musicLevel += 1;
    if (level === 0) state.musicOn = true;
  } else {
    state.lightLevel += 1;
    if (level === 0) state.lightOn = true;
  }
  const newLevel = getAmbienceLevel(kind);
  if (kind === 'music' && state.musicOn && state.soundOn) {
    if (level === 0) Music.start(newLevel);
    else Music.setLevel(newLevel);
  }
  const upkeep = newLevel * (kind === 'music' ? CONFIG.musicUpkeepPerLevel : CONFIG.lightUpkeepPerLevel);
  showToast(kind === 'music'
    ? '🎵 留声机 Lv.' + newLevel + '：开启时产蛋速度 +' + newLevel * 4 + '%，每分钟 -' + (upkeep * 60).toFixed(1) + '💰'
    : '💡 暖光灯 Lv.' + newLevel + '：夜间产蛋效率 ' + Math.round(getAmbienceBonus('light') * 100) + '%，每分钟 -' + (upkeep * 60).toFixed(1) + '💰',
    'success', 2800);
  noteUpgrade();
  Sound.play('upgrade');
  Platform.haptic('medium');
  saveGame(true);
}

function buyLifeItem(categoryIndex) {
  if (!isFeatureUnlocked('life')) return false;
  const item = getLifeNextItem(categoryIndex);
  if (!item) return;
  if (!canPay(item.cost, '购买' + item.name)) return;
  state.coins = roundMoney(state.coins - item.cost);
  state.lifeLevels[categoryIndex] = getLifeLevel(categoryIndex) + 1;
  showToast('🛍️ 购入' + item.name + '，生活品质 +' + item.points + '！' + (item.flavor || ''), 'gold', 3000);
  noteUpgrade();
  Sound.play('buy');
  Platform.haptic('medium');
  saveGame(true);
}

function upgradeGuard() {
  if (!isFeatureUnlocked('guard')) return false;
  const level = state.guardLevel;
  if (level >= CONFIG.guardMaxLevel) {
    showToast('🐶 狗狗已经是农场最佳守卫了', 'info', 1600);
    return;
  }
  const cost = getGuardUpgradeCost();
  const thing = level === 0 ? '建造狗窝' : '升级狗窝';
  if (!canPay(cost, thing)) return;
  state.coins = roundMoney(state.coins - cost);
  state.guardLevel += 1;
  showToast(level === 0
    ? '🐶 狗窝建成！狗狗开始巡逻，能赶走狐狸和老鼠。'
    : '🐶 狗窝升到 Lv.' + state.guardLevel + '，拦截概率 ' + Math.round(getGuardBlockChance() * 100) + '%', 'success', 2600);
  noteUpgrade();
  Sound.play('bark');
  Platform.haptic('medium');
  saveGame(true);
}

function toggleSound() {
  state.soundOn = !state.soundOn;
  Sound.setEnabled(state.soundOn);
  if (state.soundOn) {
    if (state.musicOn && state.musicLevel > 0) Music.start(state.musicLevel);
  } else {
    Music.stop();
  }
  showToast(state.soundOn ? '🔊 音效已开启' : '🔇 音效已关闭', 'info', 1600);
  if (state.soundOn) Sound.play('click');
  saveGame(true);
}

function doPrestige() {
  const next = getNextFarmStage();
  if (!next) { showToast('已经是最高农场阶段了', 'info', 1800); return; }
  if (state.coins < next.requirement) {
    showToast('升级到' + next.name + '需要持有 ' + fmt(next.requirement) + ' 金币', 'warn', 2400);
    return;
  }
  const keepCoins = roundMoney(state.coins);
  const keepSound = state.soundOn;
  const keepTutorial = Math.min(4, state.tutorialStep || 4);
  const keepMilestones = (state.milestones || []).slice();
  const keepName = state.starterHenName;
  const keepGoldenBonus = Number(state.goldenBonus) || 0;
  const keepFeatureUnlocks = ((state.featureUnlocks && state.featureUnlocks.length) ? state.featureUnlocks : (state.unlockSeen || [])).slice();
  const keepStageDone = (state.stageDone || []).slice();
  const keepStageAnnounced = (state.stageAnnounced || []).slice();
  const keepProgressVersion = state.progressVersion || 3;
  const keepPlayMs = state.playMs || 0;
  const keepCounters = {
    manualCollected: state.manualCollected || 0,
    manualSold: state.manualSold || 0,
    autoCollected: state.autoCollected || 0,
    autoSold: state.autoSold || 0,
    feedRefills: state.feedRefills || 0,
    waterRefills: state.waterRefills || 0,
    incidentsSeen: state.incidentsSeen || 0
  };
  const keepPendingGoldenEggs = state.pendingGoldenEggs || 0;
  const keepBootCount = state.bootCount || 0;
  const keepFoxSeen = !!state.foxSeen;
  const keepLifeEntered = !!state.lifeEntered;
  const keepLampRevealed = !!state.lampRevealed;
  const keepStats = {
    collected: state.statsEggsCollected || 0,
    sold: state.statsEggsSold || 0,
    golden: state.statsGoldenSold || 0,
    processed: state.statsProcessedSold || 0,
    upgrades: state.statsUpgrades || 0
  };
  const keepDaily = {
    key: state.dailyKey, collected: state.dailyCollected, sold: state.dailySold,
    upgrades: state.dailyUpgrades, claimed: (state.dailyClaimed || []).slice(),
    chestClaimed: !!state.dailyChestClaimed
  };
  const keepOrderSeq = state.orderSeq || 0;
  const keepOrdersDone = state.ordersDone || 0;
  const oldStage = getFarmStage();
  const oldStageName = getFarmStageConfig().name;
  const oldDay = state.dayNumber;
  const oldTotalEggs = state.totalEggs;
  const keepLifeLevels = (state.lifeLevels || []).slice();
  const keepReputation = Number(state.reputation) || 0;
  const keepUnlockSeen = (state.unlockSeen || []).slice();
  const keepForecastWeatherKey = state.forecastWeatherKey;
  const keepForecastMarketFactor = state.forecastMarketFactor;
  const keepLogin = {
    day: state.loginDay || 0, lastKey: state.loginLastKey || '',
    claimed: !!state.loginClaimed, shields: state.loginShields,
    total: state.loginTotal || 0
  };
  const keepDecor = {
    fence: (state.decor && state.decor.fence) || 0,
    path: (state.decor && state.decor.path) || 0,
    roof: (state.decor && state.decor.roof) || 0,
    lamp: (state.decor && state.decor.lamp) || 0
  };
  const keepHonorHens = (state.honorHens || []).slice();
  const keepRoster = (state.roster || []).slice();
  const keepPostcards = (state.postcards || []).slice();
  keepHonorHens.push({ name: keepName || '咕咕', tier: 1, stage: oldStage, day: oldDay });
  if (keepHonorHens.length > 10) keepHonorHens.splice(0, keepHonorHens.length - 10);
  keepRoster.push({
    id: 'honor-' + nowMs(), name: keepName || '咕咕', tier: 1, bornDay: oldDay,
    note: '从' + oldStageName + '搬来的荣誉母鸡', honor: true
  });
  if (keepRoster.length > 30) keepRoster.splice(0, keepRoster.length - 30);
  keepPostcards.push({ stage: oldStage, day: oldDay, totalEggs: oldTotalEggs, honorName: keepName || '咕咕' });
  if (keepPostcards.length > 20) keepPostcards.splice(0, keepPostcards.length - 20);
  addDiary('农场升级为' + next.name + '，老农场变成了一张明信片', '🎉');
  const keepDiary = (state.diary || []).slice();
  const nextStage = getFarmStage() + 1;
  const tiers = getStageStartTiers(nextStage);
  isResetting = true;
  state = freshState();
  state.coins = keepCoins;
  state.farmStage = nextStage;
  state.henTiers = tiers;
  state.hens = tiers.reduce((s, n) => s + n, 0);
  state.soundOn = keepSound;
  state.tutorialStep = keepTutorial;
  state.milestones = keepMilestones;
  state.starterHenName = keepName;
  state.nameConfirmed = true;
  state.goldenBonus = keepGoldenBonus;
  state.statsEggsCollected = keepStats.collected;
  state.statsEggsSold = keepStats.sold;
  state.statsGoldenSold = keepStats.golden;
  state.statsProcessedSold = keepStats.processed;
  state.statsUpgrades = keepStats.upgrades;
  state.dailyKey = keepDaily.key;
  state.dailyCollected = keepDaily.collected;
  state.dailySold = keepDaily.sold;
  state.dailyUpgrades = keepDaily.upgrades;
  state.dailyClaimed = keepDaily.claimed;
  state.dailyChestClaimed = keepDaily.chestClaimed;
  // 订单板换到新农场重新开张，避免金蛋/加工订单在重置后卡住
  state.orders = [];
  state.orderSeq = keepOrderSeq;
  state.nextOrderAt = 0;
  state.ordersDone = keepOrdersDone;
  state.lifeLevels = keepLifeLevels;
  state.reputation = keepReputation;
  state.featureUnlocks = keepFeatureUnlocks;
  state.stageDone = keepStageDone;
  state.stageAnnounced = keepStageAnnounced;
  state.unlockSeen = keepFeatureUnlocks.slice();
  state.progressVersion = keepProgressVersion;
  state.playMs = keepPlayMs;
  state.manualCollected = keepCounters.manualCollected;
  state.manualSold = keepCounters.manualSold;
  state.autoCollected = keepCounters.autoCollected;
  state.autoSold = keepCounters.autoSold;
  state.feedRefills = keepCounters.feedRefills;
  state.waterRefills = keepCounters.waterRefills;
  state.incidentsSeen = keepCounters.incidentsSeen;
  state.pendingGoldenEggs = keepPendingGoldenEggs;
  state.bootCount = keepBootCount;
  state.foxSeen = keepFoxSeen;
  state.lifeEntered = keepLifeEntered;
  state.lampRevealed = keepLampRevealed;
  state.forecastWeatherKey = keepForecastWeatherKey;
  state.forecastMarketFactor = keepForecastMarketFactor;
  state.loginDay = keepLogin.day;
  state.loginLastKey = keepLogin.lastKey;
  state.loginClaimed = keepLogin.claimed;
  state.loginShields = keepLogin.shields;
  state.loginTotal = keepLogin.total;
  state.decor = keepDecor;
  state.honorHens = keepHonorHens;
  state.roster = keepRoster;
  state.postcards = keepPostcards;
  state.diary = keepDiary;
  state.newbieSalesLeft = 0;
  state.newbieHenDiscount = 0;
  state.newbieFreeUpgrade = 0;
  state.storyGoldenDone = true;
  state.openingGiftPending = false;
  state.openingGiftDone = true;
  eggs = [];
  boxes = [];
  toasts = [];
  offlineCrate = null;
  saleReceipt = null;
  storyGoldenMomentLeft = 0;
  sceneEvent = null;
  unlockCard = null;
  stageSnoozeUntil = 0;
  rebuildChickens();
  isResetting = false;
  resetUIAfterReset();
  saveGame(true);
  showToast('🎉 已升级到' + next.name + '！' + next.reward + '；金币、收藏、口碑与荣誉母鸡全部保留。', 'gold', 5200);
  Sound.play('upgrade');
  Platform.haptic('heavy');
}

function doReset() {
  isResetting = true;
  Platform.storageRemove(CONFIG.saveKey);
  state = freshState();
  eggs = [];
  boxes = [];
  toasts = [];
  floatTexts = [];
  sparkles = [];
  upkeepAccum = 0;
  offlineCrate = null;
  saleReceipt = null;
  storyGoldenMomentLeft = 0;
  sceneEvent = null;
  unlockCard = null;
  stageSnoozeUntil = 0;
  rebuildChickens();
  isResetting = false;
  resetUIAfterReset();
  saveGame(true);
  showToast('🧹 农场已重置，一切从头开始。', 'info', 2800);
  Platform.haptic('heavy');
  if (!state.nameConfirmed) openNameDrawer();
}

/* ---------- 第一天：命名 / 开张礼 / 每日清单 ---------- */
function pickStarterName(index) {
  if (!state || state.nameConfirmed) return;
  const name = CONFIG.starterNames[clamp(Number(index) || 0, 0, CONFIG.starterNames.length - 1)] || '咕咕';
  state.starterHenName = name;
  state.nameConfirmed = true;
  if (!Array.isArray(state.roster)) state.roster = [];
  if (!state.roster.some(h => h.name === name)) {
    state.roster.push({
      id: 'starter-' + nowMs(), name, tier: 1, bornDay: state.dayNumber,
      note: '农场的第一只母鸡', honor: false
    });
  }
  addDiary('第 ' + state.dayNumber + ' 天，' + name + '来到了农场', '🐔');
  if (uiDrawer && uiDrawer.page === 'name') closeDrawer();
  showToast('🐔 她叫“' + name + '”，会一直记得你。', 'gold', 2800);
  Sound.play('hatch');
  Platform.haptic('medium');
  saveGame(true);
}
function skipStarterName() {
  if (!state) return;
  state.starterHenName = '咕咕';
  state.nameConfirmed = true;
  if (!Array.isArray(state.roster)) state.roster = [];
  if (!state.roster.some(h => h.name === '咕咕')) {
    state.roster.push({
      id: 'starter-' + nowMs(), name: '咕咕', tier: 1, bornDay: state.dayNumber,
      note: '农场的第一只母鸡', honor: false
    });
  }
  addDiary('第 ' + state.dayNumber + ' 天，咕咕来到了农场', '🐔');
  if (uiDrawer && uiDrawer.page === 'name') closeDrawer();
  saveGame(true);
}
function chooseOpeningGift(kind) {
  if (!state || state.openingGiftDone) return;
  if (kind === 'hens') {
    for (let i = 0; i < 3; i++) {
      state.hens += 1;
      state.henTiers[0] = (state.henTiers[0] || 0) + 1;
      spawnHenVisual(1, { pop: true });
    }
    showToast('🎁 开张礼：3 只母鸡加入鸡舍！', 'gold', 3000);
  } else if (kind === 'coins') {
    state.coins = roundMoney(state.coins + 300);
    showToast('🎁 开张礼：300 金币到账！', 'gold', 3000);
  } else {
    state.goldenBonus = Math.min(CONFIG.goldenChanceCap, (Number(state.goldenBonus) || 0) + 0.02);
    showToast('🎁 开张礼：金蛋概率永久 +2%！', 'gold', 3000);
  }
  state.openingGiftDone = true;
  state.openingGiftPending = false;
  addDiary('开张礼：' + (kind === 'hens' ? '3 只母鸡加入鸡舍' : kind === 'coins' ? '300 金币到账' : '金蛋概率永久 +2%'), '🎁');
  if (uiDrawer && uiDrawer.page === 'gift') closeDrawer();
  Sound.play('upgrade');
  Platform.haptic('heavy');
  saveGame(true);
}
function claimDailyTask(index) {
  ensureDaily();
  const task = DAILY_TASKS[index];
  if (!task) return;
  if (state.dailyClaimed[index]) { showToast('今天已经领过啦', 'info', 1600); return; }
  if (task.get(state) < task.target) return;
  state.dailyClaimed[index] = true;
  state.coins = roundMoney(state.coins + task.reward);
  showToast('📋 今日清单：' + task.title + ' +' + fmt(task.reward) + ' 金币', 'gold', 2600);
  Sound.play('coin');
  Platform.haptic('light');
  saveGame(true);
}
function claimLoginReward() {
  ensureDaily();
  if (!state) return;
  if (state.loginClaimed) { showToast('今天已经签到啦，明天再来。', 'info', 1800); return; }
  const idx = clamp(Number(state.loginDay) || 0, 0, CONFIG.loginCycleDays - 1);
  const reward = CONFIG.loginRewards[idx] || CONFIG.loginRewards[0];
  const parts = [];
  if (reward.coins) {
    state.coins = roundMoney(state.coins + reward.coins);
    parts.push(fmt(reward.coins) + ' 金币');
  }
  if (reward.golden) {
    grantGoldenOrDefer(reward.golden);
    parts.push('金蛋 ×' + reward.golden + (isGoldenUnlocked() ? '' : '（解锁后到账）'));
  }
  state.loginClaimed = true;
  state.loginTotal = (state.loginTotal || 0) + 1;
  addDiary('第 ' + (idx + 1) + ' 天签到：' + parts.join(' + '), '📅');
  showToast('📅 第 ' + (idx + 1) + ' 天签到：' + parts.join(' + ') + '！', 'gold', 3000);
  Sound.play('gold');
  Platform.haptic('medium');
  saveGame(true);
}
function claimDailyChest() {
  ensureDaily();
  if (state.dailyChestClaimed) return;
  if (!(state.dailyClaimed || []).every(Boolean)) return;
  state.dailyChestClaimed = true;
  state.coins = roundMoney(state.coins + 60);
  grantGoldenOrDefer(1);
  addDiary('今日清单全部完成，开出了宝箱', '🎁');
  showToast('🎁 今日宝箱：60 金币 + 一枚金蛋' + (isGoldenUnlocked() ? '！' : '（解锁后到账）'), 'gold', 3200);
  addSparkles(0.5, 0.55, '#FFD56B', 18);
  Sound.play('gold');
  Platform.haptic('heavy');
  saveGame(true);
}
function applyDecor(kind, index) {
  const list = CONFIG.decor && CONFIG.decor[kind];
  const item = list && list[index];
  if (!item) return;
  if (!isDecorUnlocked(kind, index)) {
    showToast('🔒 ' + (getDecorRequirementText(kind, index) || '还未解锁'), 'info', 2400);
    Sound.play('error');
    return;
  }
  if (!state.decor) state.decor = { fence: 0, path: 0, roof: 0, lamp: 0 };
  state.decor[kind] = index;
  showToast('✨ 已换上「' + item.name + '」', 'success', 2200);
  Sound.play('toggle');
  Platform.haptic('light');
  saveGame(true);
}
function openDailyDrawer() { openDrawerPage('daily', null, {}); }
function openOrdersDrawer() { openDrawerPage('orders', null, {}); }
function openGiftDrawer() { openDrawerPage('gift', null, {}); }
function openNameDrawer() { openDrawerPage('name', null, {}); }

function tapEgg(egg) {
  if (!egg || egg.removed || egg.busy || egg.anim) return;
  if (egg.zone === 'floor') startHoleFlight(egg);
  else startSellFlight(egg);
  Sound.play('pop');
  Platform.haptic('light');
}
