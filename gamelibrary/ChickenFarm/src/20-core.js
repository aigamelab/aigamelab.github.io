/* =========================================================
   核心状态、数值公式与存档
   ========================================================= */
const FLOOR_X_MIN = 0.22;
const FLOOR_X_MAX = 0.82;
const DROP_HOLE_X = 0.060;
const MACHINE_TRIGGER_X = 0.88;
const BOX_START_X = 0.53;

let state = null;
let eggs = [];
let boxes = [];
let chickens = [];
let eggSeq = 1;
let boxSeq = 1;
let isResetting = false;
let storageOK = true;
let toasts = [];
let lastSaveAt = 0;
let booted = false;
let offlineSimActive = false; // 离线收益模拟中：跳过存档、事件与提示

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function num(v, fallback, min, max) {
  const n = Number(v);
  if (!isFinite(n)) return fallback;
  return clamp(n, min == null ? -Infinity : min, max == null ? Infinity : max);
}
function roundMoney(v) { return Math.round((Number(v) || 0) * 100) / 100; }
function round1(v) { return Math.round((Number(v) || 0) * 10) / 10; }

/* 落蛋动画：先飞向落蛋口（42%），再自由落体掉进接蛋窝（58%） */
function getDropFallPos(play, floorY, lowerY, fromX, k) {
  const flyK = clamp(k / 0.42, 0, 1);
  const flyEase = 1 - Math.pow(1 - flyK, 2);
  const fallK = clamp((k - 0.42) / 0.58, 0, 1);
  const x = play.x + (fromX + (DROP_HOLE_X - fromX) * flyEase) * play.w;
  const y = k < 0.42
    ? floorY - Math.sin(flyK * Math.PI) * 16
    : floorY + (lowerY - floorY) * fallK * fallK;
  return { x, y };
}

function fmt(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (Math.abs(n) >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return Math.round(n).toLocaleString('en-US');
}
function fmtPrice(value) {
  const n = Math.round((Number(value) || 0) * 10) / 10;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
function pct(value) { return Math.round((Number(value) || 0) * 100) + '%'; }

function showToast(text, type, duration) {
  const msg = String(text == null ? '' : text);
  if (!msg) return;
  toasts.push({ text: msg, type: type || 'info', until: nowMs() + (duration || 2400), born: nowMs() });
  if (toasts.length > 4) toasts.shift();
}
function nowMs() { return Date.now(); }

/* ---------- 经济与进度公式 ---------- */
function getFeedCap() { return CONFIG.baseTroughCap + CONFIG.troughCapPerLevel * (state.feedLevel - 1); }
function getWaterCap() { return CONFIG.baseTroughCap + CONFIG.troughCapPerLevel * (state.waterLevel - 1); }

function getFarmLevel(totalEggs) {
  const eggsTotal = totalEggs == null ? state.totalEggs : totalEggs;
  const goals = CONFIG.farmLevelGoals;
  let level = 1;
  for (let i = 1; i < goals.length; i++) if (eggsTotal >= goals[i]) level = i + 1;
  return Math.min(level, goals.length);
}
function getFarmLevelGoal(level) {
  return CONFIG.farmLevelGoals[clamp(level, 1, CONFIG.farmLevelGoals.length) - 1];
}
function getNextFarmLevelGoal(level) {
  const lv = level == null ? getFarmLevel() : level;
  return lv >= CONFIG.farmLevelGoals.length ? null : CONFIG.farmLevelGoals[lv];
}
function getFarmStage() { return clamp(Math.floor(state.farmStage || 0), 0, CONFIG.farmStages.length - 1); }
function getFarmStageConfig(index) {
  const i = index == null ? getFarmStage() : index;
  return CONFIG.farmStages[clamp(Math.floor(i), 0, CONFIG.farmStages.length - 1)];
}
function getNextFarmStage() {
  const idx = getFarmStage();
  return idx < CONFIG.farmStages.length - 1 ? CONFIG.farmStages[idx + 1] : null;
}
function getStageStartTiers(stageIndex) {
  const stage = getFarmStageConfig(stageIndex);
  const tiers = CONFIG.chickenBreeds.map((b, i) => Math.max(0, Math.floor(stage.startTiers[i] || 0)));
  if (tiers.reduce((s, n) => s + n, 0) < 1) tiers[0] = 1;
  return tiers;
}
function getRoosterSlotsForLevel(level) { return clamp(level, 1, CONFIG.maxRoosters); }
function getRoosterSlots() { return getRoosterSlotsForLevel(getFarmLevel()); }
function getGoldenUnlockGoal() { return getFarmLevelGoal(CONFIG.goldenUnlockLevel); }
function isGoldenUnlocked() { return !!state && isFeatureUnlocked('golden'); }
function getBreed(tier) {
  return CONFIG.chickenBreeds[clamp(Math.floor(tier || 1), 1, CONFIG.chickenBreeds.length) - 1];
}

function getSeasonIndex() {
  return Math.floor((Math.max(1, state.dayNumber) - 1) / CONFIG.daysPerSeason) % CONFIG.seasons.length;
}
function getSeason() { return CONFIG.seasons[getSeasonIndex()]; }
function getWeather() { return CONFIG.weathers[state.weatherKey] || CONFIG.weathers.sunny; }
function getNightAmount() {
  if (!state || state.dayNumber <= 1) return 0;
  const h = state.minuteOfDay / 60;
  const start = CONFIG.nightStartHour;
  const end = CONFIG.nightEndHour;
  if (h >= start || h < end) return 1;
  if (h >= start - 2) return (h - (start - 2)) / 2;
  if (h < end + 2) return 1 - (h - end) / 2;
  return 0;
}
function getDayPeriodName() {
  const h = state.minuteOfDay / 60;
  if (!state || state.dayNumber <= 1) return h >= 17 ? '傍晚' : '白天';
  if (h >= CONFIG.nightEndHour && h < CONFIG.nightEndHour + 2) return '清晨';
  if (h >= CONFIG.nightEndHour + 2 && h < 17) return '白天';
  if (h >= 17 && h < CONFIG.nightStartHour) return '傍晚';
  return '夜晚';
}
function isNightTime() {
  if (!state || state.dayNumber <= 1) return false;
  const h = state.minuteOfDay / 60;
  return h >= CONFIG.nightStartHour || h < CONFIG.nightEndHour;
}
function hasNightLight() { return !!state.lightOn && state.lightLevel > 0; }
function isNightLayBlocked() { return isNightTime() && !hasNightLight(); }
function getLightNightFactor() {
  if (!isNightTime() || !hasNightLight()) return 1;
  const n = getNightAmount();
  const lit = clamp(CONFIG.lightNightBaseFactor + state.lightLevel * CONFIG.lightNightBonusPerLevel, 0.5, 1);
  return 1 - n * (1 - lit);
}
function getEnvironmentProductionModifier() {
  const inc = state.activeIncident ? state.activeIncident.production : 1;
  return clamp(getSeason().production * getWeather().production * inc * getLightNightFactor(), 0.3, 2.5);
}
function getEnvironmentPriceModifier() {
  const inc = state.activeIncident ? state.activeIncident.price : 1;
  return clamp(getSeason().price * getWeather().price * state.marketFactor * inc, 0.35, 3.5);
}
function getHenInterval() {
  const music = state.musicOn ? (state.musicLevel || 0) : 0;
  const speedLevels = (state.feedLevel - 1) + (state.waterLevel - 1) + music;
  const base = Math.max(CONFIG.minLayMs, CONFIG.baseLayMs / (1 + CONFIG.speedBonusPerLevel * speedLevels));
  return base / getEnvironmentProductionModifier();
}
function getEstimatedHenCycle() { return Math.max(5600, getHenInterval() + 500); }
function getFlockEggsPerMinute() {
  if (isNightLayBlocked()) return 0;
  const cycle = getEstimatedHenCycle();
  const total = (state.henTiers || []).reduce((s, n) => s + (Number(n) || 0), 0);
  return Math.round(total * 60000 / cycle);
}

function getBaseEggPrice() { return CONFIG.baseEggPrice + CONFIG.eggPricePerLevel * (state.eggPriceLevel - 1); }
function getEggPrice() {
  const stageMultiplier = 1 + getFarmStageConfig().priceBonus;
  return Math.max(0.1, Math.round(getBaseEggPrice() * getEnvironmentPriceModifier() * stageMultiplier * 10) / 10);
}
function getGoldenChance() {
  if (!isGoldenUnlocked()) return 0;
  const bonus = Number(state.goldenBonus) || 0;
  return Math.min(CONFIG.goldenChanceCap, CONFIG.goldenChanceBase + CONFIG.goldenChancePerLevel * (state.goldenLevel - 1) + bonus);
}
function getHenCost() {
  const base = Math.round(CONFIG.henBaseCost * Math.pow(CONFIG.henCostGrowth, state.hens - 1));
  return state.newbieHenDiscount > 0 ? Math.max(0, Math.round(base * 0.5)) : base;
}
function getRoosterCost() { return Math.round(CONFIG.roosterBaseCost * Math.pow(CONFIG.roosterCostGrowth, state.roosters)); }
function getEggPriceUpgradeCost() {
  if (state.newbieFreeUpgrade > 0) return 0;
  return Math.round(CONFIG.eggPriceUpgradeBase * Math.pow(CONFIG.eggPriceUpgradeGrowth, state.eggPriceLevel - 1));
}
function getGoldenUpgradeCost() { return Math.round(CONFIG.goldenUpgradeBase * Math.pow(CONFIG.goldenUpgradeGrowth, state.goldenLevel - 1)); }
function getTroughUpgradeCost(level) { return Math.round(CONFIG.troughUpgradeBase * Math.pow(CONFIG.troughUpgradeGrowth, level - 1)); }
function getTopBeltCost() { return Math.round(CONFIG.topBeltBaseCost * Math.pow(CONFIG.beltCostGrowth, Math.max(0, state.topBeltLevel))); }
function getBottomBeltCost() { return Math.round(CONFIG.bottomBeltBaseCost * Math.pow(CONFIG.beltCostGrowth, Math.max(0, state.bottomBeltLevel))); }
function getTopBeltSpeed() { return state.topBeltLevel <= 0 ? 0 : CONFIG.topBeltBaseSpeed * Math.pow(CONFIG.beltSpeedGrowth, Math.max(0, state.topBeltLevel - 1)); }
function getBottomBeltSpeed() { return state.bottomBeltLevel <= 0 ? 0 : CONFIG.bottomBeltBaseSpeed * Math.pow(CONFIG.beltSpeedGrowth, Math.max(0, state.bottomBeltLevel - 1)); }
function getPipeMaxForLevel(level) {
  if (level <= 0) return 0;
  return round1(CONFIG.pipeBaseMaxRate * Math.pow(CONFIG.pipeMaxRateGrowth, Math.max(0, level - 1)));
}
function getFeedPipeMax() { return getPipeMaxForLevel(state.feedPipeLevel); }
function getWaterPipeMax() { return getPipeMaxForLevel(state.waterPipeLevel); }
function getPipeUpgradeCost(kind) {
  const base = kind === 'feed' ? CONFIG.feedPipeUpgradeBase : CONFIG.waterPipeUpgradeBase;
  const level = kind === 'feed' ? state.feedPipeLevel : state.waterPipeLevel;
  return Math.round(base * Math.pow(CONFIG.pipeUpgradeGrowth, Math.max(0, level)));
}
function getPipeAutoUnitCost(kind) { return kind === 'feed' ? CONFIG.feedAutoUnitCost : CONFIG.waterAutoUnitCost; }

function getProcessingLevel(index) { return (state.processingLevels && state.processingLevels[index]) || 0; }
function getActiveProcessingMask() {
  let mask = 0;
  for (let i = 0; i < CONFIG.processingSlots.length; i++) if (getProcessingLevel(i) > 0) mask |= (1 << i);
  return mask;
}
function getProcessingMaskForX(x) {
  let mask = 0;
  for (let i = 0; i < CONFIG.processingSlots.length; i++) {
    if (getProcessingLevel(i) > 0 && x >= CONFIG.processingSlots[i].x) mask |= (1 << i);
  }
  return mask;
}
function getProcessingBonusForMask(mask) {
  let bonus = 0;
  for (let i = 0; i < CONFIG.processingSlots.length; i++) {
    if (mask & (1 << i)) bonus += getProcessingLevel(i) * CONFIG.processingSlots[i].bonusPerLevel;
  }
  return bonus;
}
function getTotalProcessingBonus() { return getProcessingBonusForMask(getActiveProcessingMask()); }
function getProcessingUpgradeCost(index) {
  const slot = CONFIG.processingSlots[index];
  const level = getProcessingLevel(index);
  if (level <= 0) return slot.unlockCost;
  return Math.round(slot.upgradeBase * Math.pow(slot.upgradeGrowth, level - 1));
}

function getAmbienceLevel(kind) { return kind === 'music' ? state.musicLevel : state.lightLevel; }
function getAmbienceBonus(kind) {
  if (kind === 'music') return state.musicOn ? getAmbienceLevel('music') * CONFIG.ambienceSpeedPerLevel : 0;
  return state.lightOn ? Math.min(1, CONFIG.lightNightBaseFactor + getAmbienceLevel('light') * CONFIG.lightNightBonusPerLevel) : 0;
}
function getAmbienceUpgradeCost(kind) {
  const level = getAmbienceLevel(kind);
  const base = kind === 'music' ? CONFIG.musicUpgradeBase : CONFIG.lightUpgradeBase;
  return Math.round(base * Math.pow(CONFIG.ambienceUpgradeGrowth, level));
}
function getAmbienceUpkeepRate() {
  let rate = 0;
  if (state.musicOn && state.musicLevel > 0) rate += state.musicLevel * CONFIG.musicUpkeepPerLevel;
  if (state.lightOn && state.lightLevel > 0) rate += state.lightLevel * CONFIG.lightUpkeepPerLevel;
  return rate;
}

function getGuardBlockChance() {
  return Math.min(1, state.guardLevel * CONFIG.guardBlockPerLevel);
}
function getGuardUpgradeCost() {
  if (state.guardLevel >= CONFIG.guardMaxLevel) return Infinity;
  return Math.round(CONFIG.guardBaseCost * Math.pow(CONFIG.guardCostGrowth, state.guardLevel));
}

function getLifeLevel(index) { return (state.lifeLevels && state.lifeLevels[index]) || 0; }
function getLifePoints() {
  let points = 0;
  CONFIG.lifeCategories.forEach((cat, i) => {
    const lvl = getLifeLevel(i);
    for (let j = 0; j < lvl; j++) points += cat.items[j].points;
  });
  return points;
}
function getLifeCategoryBonusPercent() {
  let bonus = 0;
  CONFIG.lifeCategories.forEach((cat, i) => {
    const lvl = getLifeLevel(i);
    if (lvl > 0) bonus += CONFIG.lifeFirstItemBonus;
    if (lvl >= cat.items.length) bonus += CONFIG.lifeCompleteBonus;
  });
  return bonus;
}
function getLifeBonusPercent() {
  return Math.floor(getLifePoints() / CONFIG.lifePointsPerBonus) + getLifeCategoryBonusPercent();
}
function getReputationLevel() {
  const rep = Number(state.reputation) || 0;
  const levels = CONFIG.reputationLevels;
  let lv = 0;
  for (let i = 1; i < levels.length; i++) if (rep >= levels[i]) lv = i;
  return lv;
}
function getReputationLevelName() {
  return CONFIG.reputationNames[getReputationLevel()] || CONFIG.reputationNames[0];
}
function getReputationBonusPercent() {
  return getReputationLevel() * CONFIG.reputationBonusPerLevel;
}
function getNextReputationAt() {
  const levels = CONFIG.reputationLevels;
  for (let i = 1; i < levels.length; i++) if ((state.reputation || 0) < levels[i]) return levels[i];
  return null;
}
function getHonorBonusPercent() {
  const n = Array.isArray(state.honorHens) ? state.honorHens.length : 0;
  return Math.min(CONFIG.honorBonusCap, n * CONFIG.honorBonusPerHen);
}
function getTotalPriceBonusPercent() {
  return getLifeBonusPercent() + getReputationBonusPercent() + getHonorBonusPercent();
}
function getUnlockThreshold(key) {
  return Number(CONFIG.unlocks && CONFIG.unlocks[key]) || 0;
}
function isFacilityBuilt(key) {
  if (!state) return false;
  if (key === 'rooster') return state.roosters > 0;
  if (key === 'merge') return (state.henTiers || []).some((v, i) => i > 0 && v > 0);
  if (key === 'topBelt') return state.topBeltLevel > 0;
  if (key === 'bottomBelt') return state.bottomBeltLevel > 0;
  if (key === 'processing') return (state.processingLevels || []).some(v => v > 0);
  if (/^processing[0-3]$/.test(key)) return getProcessingLevel(Number(key.slice(10))) > 0;
  if (key === 'feedPipe') return state.feedPipeLevel > 0;
  if (key === 'waterPipe') return state.waterPipeLevel > 0;
  if (key === 'guard') return state.guardLevel > 0;
  if (key === 'life') return !!state.lifeEntered || (state.lifeLevels || []).some(v => v > 0);
  if (key === 'music') return state.musicLevel > 0;
  if (key === 'light') return state.lightLevel > 0;
  if (key === 'orders') return (state.ordersDone || 0) > 0 || (state.orders || []).length > 0;
  return false;
}
function isFeatureUnlocked(key) {
  if (!state) return true;
  if ((state.featureUnlocks || []).indexOf(key) >= 0) return true;
  return isFacilityBuilt(key);
}
function hasProcessingFeature() {
  for (let i = 0; i < CONFIG.processingSlots.length; i++) {
    if (isFeatureUnlocked('processing' + i)) return true;
  }
  return false;
}
function isUnlocked(key) {
  if (!state) return true;
  if (key === 'processing') return hasProcessingFeature();
  return isFeatureUnlocked(key) || isFacilityBuilt(key);
}
function isTutorialDone() { return !state || (state.tutorialStep || 0) >= 4; }
function getStageConfig(id) { return (CONFIG.progression.stages || []).find(s => s.id === id) || null; }
function getStageFeatures(stage) {
  if (!stage) return [];
  if (Array.isArray(stage.features)) return stage.features;
  return stage.feature ? [stage.feature] : [];
}
function isStageDone(id) { return (state.stageDone || []).indexOf(id) >= 0; }
function isStageAnnounced(id) { return (state.stageAnnounced || []).indexOf(id) >= 0; }
function isStageBuilt(stage) {
  if (!stage) return false;
  if (stage.id === 'life') return !!state.lifeEntered;
  if (stage.id === 'orders' || stage.id === 'daily') return isStageDone(stage.id);
  if (stage.action === 'auto') return isStageDone(stage.id);
  const features = getStageFeatures(stage);
  if (!features.length) return isStageDone(stage.id);
  return features.every(k => isFeatureUnlocked(k) && isFacilityBuilt(k));
}
function areStagePrereqsMet(stage) {
  if (!stage) return false;
  if ((stage.requires || []).some(id => !isStageDone(id))) return false;
  if ((stage.requiresBuilt || []).some(k => !isFacilityBuilt(k))) return false;
  return true;
}
function meetsStageTrigger(stage) {
  if (!state || !stage) return false;
  if ((state.playMs || 0) < (stage.minPlayMs || 0)) return false;
  const t = stage.trigger || {};
  const rest = {};
  for (const k in t) if (k !== 'any') rest[k] = t[k];
  const checkOne = (obj) => {
    for (const k in obj) {
      const v = obj[k];
      if (k === 'coins') { if (state.coins < v) return false; }
      else if (k === 'dayNumber') { if (state.dayNumber < v) return false; }
      else if (k === 'totalEggs') { if (state.totalEggs < v) return false; }
      else if (k === 'ordersDone') { if ((state.ordersDone || 0) < v) return false; }
      else if (k === 'hens') { if ((state.hens || 0) < v) return false; }
      else if (k === 'bootCount') { if ((state.bootCount || 0) < v) return false; }
      else if (k === 'foxSeen') { if (!state.foxSeen) return false; }
      else if (k === 'manualCollected') { if ((state.manualCollected || 0) < v) return false; }
      else if (k === 'manualSold') { if ((state.manualSold || 0) < v) return false; }
      else if (k === 'autoSold') { if ((state.autoSold || 0) < v) return false; }
      else if (k === 'feedRefills') { if ((state.feedRefills || 0) < v) return false; }
      else if (k === 'waterRefills') { if ((state.waterRefills || 0) < v) return false; }
      else if (k === 'refills') { if (((state.feedRefills || 0) + (state.waterRefills || 0)) < v) return false; }
      else if (k === 'lowStock') {
        const low = state.feed < getFeedCap() * v || state.water < getWaterCap() * v;
        if (!low) return false;
      }
      else return false;
    }
    return true;
  };
  if (!checkOne(rest)) return false;
  if (t.any && !t.any.some(checkOne)) return false;
  return true;
}
function stageCountersMet(stage) {
  if (!state || !stage) return false;
  const trigger = {};
  for (const k in (stage.trigger || {})) if (k !== 'coins') trigger[k] = stage.trigger[k];
  const probe = Object.assign({}, stage, { trigger });
  return meetsStageTrigger(probe);
}
function getNextCoreStage() {
  return (CONFIG.progression.stages || []).find(s => s.type === 'core' && !isStageDone(s.id)) || null;
}
function getPendingBuildStage() {
  for (const s of (CONFIG.progression.stages || [])) {
    if (s.type !== 'core' || s.action === 'auto') continue;
    if (!isStageAnnounced(s.id) || isStageDone(s.id)) continue;
    if (!isStageBuilt(s)) return s;
  }
  return null;
}
function getPendingSideStage() {
  for (const s of (CONFIG.progression.stages || [])) {
    if (s.type !== 'side' || s.action === 'auto') continue;
    if (!isStageAnnounced(s.id) || isStageDone(s.id)) continue;
    if (!isStageBuilt(s)) return s;
  }
  return null;
}
function getNextEligibleStage() {
  if (!state || !isTutorialDone()) return null;
  if (getPendingBuildStage()) return null;
  const core = getNextCoreStage();
  if (core && areStagePrereqsMet(core) && meetsStageTrigger(core)) return core;
  for (const s of (CONFIG.progression.stages || [])) {
    if (s.type !== 'meta' || isStageDone(s.id)) continue;
    if (areStagePrereqsMet(s) && meetsStageTrigger(s)) return s;
  }
  for (const s of (CONFIG.progression.stages || [])) {
    if (s.type !== 'side' || isStageDone(s.id)) continue;
    if (!areStagePrereqsMet(s) || !meetsStageTrigger(s)) continue;
    if ((s.cost || 0) > state.coins) continue;
    if (isStageAnnounced(s.id)) continue;
    return s;
  }
  return null;
}
function getSceneVisibility() {
  if (!state) return { topBelt: false, bottomBelt: false, feedMachine: true, waterMachine: true, gramophone: false, lamp: false, dogHouse: false, machines: [false, false, false, false], dreamHouse: true };
  return {
    topBelt: isFeatureUnlocked('topBelt'),
    bottomBelt: isFeatureUnlocked('bottomBelt'),
    feedMachine: true,
    waterMachine: true,
    gramophone: isFeatureUnlocked('music'),
    lamp: isFeatureUnlocked('light'),
    dogHouse: isFeatureUnlocked('guard'),
    machines: CONFIG.processingSlots.map((_, i) => isFeatureUnlocked('processing' + i)),
    dreamHouse: true
  };
}
function isSceneFeatureVisible(key) {
  const vis = getSceneVisibility();
  if (key === 'gramophone') return vis.gramophone;
  if (key === 'lamp') return vis.lamp;
  if (key === 'guard' || key === 'dogHouse') return vis.dogHouse;
  if (key === 'topBelt') return vis.topBelt;
  if (key === 'bottomBelt') return vis.bottomBelt;
  if (key.indexOf('machine') === 0) return vis.machines[Number(key.slice(7))] === true;
  return true;
}
function isMenuFeatureVisible(key) {
  if (!state) return true;
  if (key === 'sound' || key === 'help' || key === 'reset') return true;
  return isFeatureUnlocked(key);
}
function grantGoldenOrDefer(count) {
  if (!state) return;
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return;
  if (!isGoldenUnlocked()) {
    state.pendingGoldenEggs = (state.pendingGoldenEggs || 0) + n;
    showToast('🥚 金蛋先存着，解锁金蛋后一起到账 ×' + n, 'info', 2400);
    return;
  }
  for (let i = 0; i < n; i++) createEgg({ zone: 'floor', x: 0.44 + Math.random() * 0.12, golden: true, valueMult: 1 });
}
function flushPendingGoldenEggs() {
  if (!state || (state.pendingGoldenEggs || 0) <= 0) return;
  const n = state.pendingGoldenEggs;
  state.pendingGoldenEggs = 0;
  for (let i = 0; i < n; i++) createEgg({ zone: 'floor', x: 0.44 + Math.random() * 0.12, golden: true, valueMult: 1 });
  showToast('✨ 金蛋到账 ×' + n + '！', 'gold', 2600);
}
function showUnlockToast(key) {
  const stage = (CONFIG.progression.stages || []).find(s => getStageFeatures(s).indexOf(key) >= 0);
  if (stage) {
    showToast('🔒 「' + stage.title + '」还没开放', 'info', 2200);
  } else {
    const info = (CONFIG.unlockInfo && CONFIG.unlockInfo[key]) || { name: key };
    showToast('🔒 「' + info.name + '」还没开放', 'info', 2200);
  }
  Sound.play('error');
  Platform.haptic('light');
}
function isDecorUnlocked(kind, index) {
  const list = CONFIG.decor && CONFIG.decor[kind];
  const item = list && list[index];
  if (!item) return false;
  if (!item.requirement) return true;
  const req = item.requirement;
  if (req.type === 'orders') return (state.ordersDone || 0) >= req.value;
  if (req.type === 'life') return getLifeOwnedCount() >= req.value;
  if (req.type === 'unlock') return isUnlocked(req.key);
  if (req.type === 'reputation') return (state.reputation || 0) >= req.value;
  if (req.type === 'postcards') return (state.postcards || []).length >= req.value;
  if (req.type === 'loginTotal') return (state.loginTotal || 0) >= req.value;
  return false;
}
function getDecorRequirementText(kind, index) {
  const list = CONFIG.decor && CONFIG.decor[kind];
  const item = list && list[index];
  if (!item) return '';
  return item.requirement ? item.requirement.text : '';
}
function getLifeOwnedCount() { return CONFIG.lifeCategories.reduce((sum, cat, i) => sum + getLifeLevel(i), 0); }
function getLifeTotalItems() { return CONFIG.lifeCategories.reduce((sum, cat) => sum + cat.items.length, 0); }
function getLifeNextItem(index) {
  const cat = CONFIG.lifeCategories[index];
  if (!cat) return null;
  const lvl = getLifeLevel(index);
  return lvl >= cat.items.length ? null : cat.items[lvl];
}
function getTopLifeShowcase() {
  let best = null;
  CONFIG.lifeCategories.forEach((cat, i) => {
    const lvl = getLifeLevel(i);
    for (let j = 0; j < lvl; j++) {
      const item = cat.items[j];
      if (item && (!best || item.points >= best.points)) best = { category: cat.name, ...item };
    }
  });
  return best;
}

function getRoosterInterval() { return state.roosters <= 0 ? Infinity : CONFIG.roosterBaseInterval / state.roosters; }
function getMergeCandidate() {
  if (!state || !Array.isArray(state.henTiers)) return null;
  for (let i = CONFIG.chickenBreeds.length - 2; i >= 0; i--) {
    if ((state.henTiers[i] || 0) >= 2) {
      return {
        fromIndex: i,
        toIndex: i + 1,
        fromBreed: CONFIG.chickenBreeds[i],
        toBreed: CONFIG.chickenBreeds[i + 1],
        cost: CONFIG.chickenBreeds[i + 1].mergeCost || 0
      };
    }
  }
  return null;
}

function getEggValue(egg) {
  const base = getEggPrice();
  const quality = Math.max(1, Number(egg && egg.valueMult) || 1);
  const raw = (egg && egg.golden ? base * CONFIG.goldenMultiplier : base) * quality;
  const processed = getProcessingBonusForMask(egg ? (egg.processing || 0) : 0);
  const priceBonus = getTotalPriceBonusPercent();
  return Math.max(1, Math.round(raw * (1 + (processed + priceBonus) / 100)));
}
function getBoxValue(box) {
  if (!box || !box.contents) return 0;
  return box.contents.reduce((sum, item) => sum + getEggValue(item), 0);
}
function getWarehouseValue() {
  return eggs.reduce((sum, e) => sum + (!e.removed && e.zone === 'warehouse' ? getEggValue(e) : 0), 0);
}
function countZone(zone) {
  return eggs.reduce((n, e) => n + (!e.removed && e.zone === zone ? 1 : 0), 0);
}

/* ---------- 存档 ---------- */
function freshState() {
  return {
    coins: CONFIG.startCoins,
    farmStage: 0,
    hens: CONFIG.startHens,
    henTiers: CONFIG.chickenBreeds.map((b, i) => i === 0 ? CONFIG.startHens : 0),
    totalEggs: 0,
    roosters: CONFIG.startRoosters,
    feed: CONFIG.startFeed,
    water: CONFIG.startWater,
    feedLevel: 1,
    waterLevel: 1,
    eggPriceLevel: 1,
    goldenLevel: 1,
    topBeltLevel: 0,
    bottomBeltLevel: 0,
    processingLevels: CONFIG.processingSlots.map(() => 0),
    musicLevel: 0,
    lightLevel: 0,
    musicOn: false,
    lightOn: false,
    guardLevel: 0,
    lifeLevels: CONFIG.lifeCategories.map(() => 0),
    dayNumber: 1,
    minuteOfDay: 6 * 60,
    weatherKey: 'sunny',
    marketFactor: 1,
    activeIncident: null,
    incidentCooldownMs: 600000,
    feedPipeLevel: 0,
    waterPipeLevel: 0,
    feedPipeRate: 0,
    waterPipeRate: 0,
    feedPipeAccum: 0,
    waterPipeAccum: 0,
    soundOn: true,
    roosterProgress: 0,
    incubatorRemaining: 0,
    tutorialStep: 0,
    tutorialVersion: 3,
    starterHenName: '',
    nameConfirmed: false,
    newbieSalesLeft: CONFIG.newbieSalesCount,
    newbieHenDiscount: 1,
    newbieFreeUpgrade: 1,
    storyGoldenDone: true,
    openingGiftPending: false,
    openingGiftDone: true,
    goldenBonus: 0,
    progressVersion: 3,
    stageDone: [],
    stageAnnounced: [],
    featureUnlocks: [],
    playMs: 0,
    manualCollected: 0,
    manualSold: 0,
    autoCollected: 0,
    autoSold: 0,
    feedRefills: 0,
    waterRefills: 0,
    incidentsSeen: 0,
    foxSeen: false,
    pendingGoldenEggs: 0,
    bootCount: 0,
    lampRevealed: false,
    lifeEntered: false,
    statsEggsCollected: 0,
    statsEggsSold: 0,
    statsGoldenSold: 0,
    statsProcessedSold: 0,
    statsUpgrades: 0,
    ordersDone: 0,
    orders: [],
    orderSeq: 0,
    reputation: 0,
    nextOrderAt: 0,
    diary: [],
    roster: [],
    honorHens: [],
    postcards: [],
    decor: { fence: 0, path: 0, roof: 0, lamp: 0 },
    unlockSeen: [],
    forecastWeatherKey: '',
    forecastMarketFactor: 1,
    loginDay: 0,
    loginLastKey: '',
    loginClaimed: false,
    loginShields: 1,
    loginTotal: 0,
    dailyKey: '',
    dailyCollected: 0,
    dailySold: 0,
    dailyUpgrades: 0,
    dailyClaimed: [false, false, false],
    dailyChestClaimed: false,
    milestones: [],
    lastSeenAt: 0
  };
}

function localDateKey(ts) {
  const d = ts ? new Date(ts) : new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function ensureDaily() {
  if (!state) return;
  const key = localDateKey();
  if (state.dailyKey === key) return;
  const prevKey = state.dailyKey;
  state.dailyKey = key;
  state.dailyCollected = 0;
  state.dailySold = 0;
  state.dailyUpgrades = 0;
  state.dailyClaimed = [false, false, false];
  state.dailyChestClaimed = false;
  updateLoginCycle(prevKey, key);
  saveGame(true);
}

function noteCollected(count) {
  if (!state) return;
  const n = Math.max(0, Math.floor(Number(count) || 0));
  state.statsEggsCollected = (state.statsEggsCollected || 0) + n;
  state.dailyCollected = (state.dailyCollected || 0) + n;
}

function noteUpgrade() {
  if (!state) return;
  state.statsUpgrades = (state.statsUpgrades || 0) + 1;
  state.dailyUpgrades = (state.dailyUpgrades || 0) + 1;
}

function addDiary(text, icon) {
  if (!state || !text) return;
  if (!Array.isArray(state.diary)) state.diary = [];
  state.diary.push({
    id: 'd' + nowMs() + '-' + Math.floor(Math.random() * 9999),
    day: state.dayNumber,
    time: typeof formatClock === 'function' ? formatClock() : '',
    text: String(text),
    icon: icon || '📝'
  });
  if (state.diary.length > 120) state.diary.splice(0, state.diary.length - 120);
}
function sanitizeDiary(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(-120).map((d) => {
    if (!d || typeof d !== 'object' || !d.text) return null;
    return {
      id: String(d.id || ('d' + Math.random())),
      day: Math.max(1, Math.floor(num(d.day, 1, 1, 1e9))),
      time: String(d.time || ''),
      text: String(d.text).slice(0, 240),
      icon: String(d.icon || '📝').slice(0, 8)
    };
  }).filter(Boolean);
}
function sanitizeRoster(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(-30).map((h) => {
    if (!h || typeof h !== 'object' || !h.name) return null;
    return {
      id: String(h.id || ('h' + Math.random())),
      name: String(h.name).slice(0, 12),
      tier: Math.max(1, Math.floor(num(h.tier, 1, 1, 3))),
      bornDay: Math.max(1, Math.floor(num(h.bornDay, 1, 1, 1e9))),
      note: String(h.note || '').slice(0, 120),
      honor: h.honor === true
    };
  }).filter(Boolean);
}
function sanitizeHonorHens(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(-10).map((h) => {
    if (!h || typeof h !== 'object' || !h.name) return null;
    return {
      name: String(h.name).slice(0, 12),
      tier: Math.max(1, Math.floor(num(h.tier, 1, 1, 3))),
      stage: Math.max(0, Math.floor(num(h.stage, 0, 0, 10))),
      day: Math.max(1, Math.floor(num(h.day, 1, 1, 1e9)))
    };
  }).filter(Boolean);
}
function sanitizePostcards(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(-20).map((p) => {
    if (!p || typeof p !== 'object') return null;
    return {
      stage: Math.max(0, Math.floor(num(p.stage, 0, 0, 10))),
      day: Math.max(1, Math.floor(num(p.day, 1, 1, 1e9))),
      totalEggs: Math.max(0, Math.floor(num(p.totalEggs, 0, 0, 1e15))),
      honorName: String(p.honorName || '').slice(0, 12)
    };
  }).filter(Boolean);
}
function keyToDayNum(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}
function daysBetweenKeys(a, b) {
  const da = keyToDayNum(a);
  const db = keyToDayNum(b);
  if (da == null || db == null) return 0;
  return db - da;
}
function updateLoginCycle(prevKey, key) {
  if (!state) return;
  if (!state.loginLastKey) {
    state.loginLastKey = key;
    state.loginDay = 0;
    state.loginClaimed = false;
    state.loginShields = Math.max(1, Number(state.loginShields) || 1);
    return;
  }
  if (state.loginLastKey === key) return;
  const diff = daysBetweenKeys(state.loginLastKey, key);
  const prevDay = Number(state.loginDay) || 0;
  if (diff === 1) {
    state.loginDay = (prevDay + 1) % CONFIG.loginCycleDays;
    if (state.loginDay === 0) state.loginShields = Math.min(2, (Number(state.loginShields) || 0) + 1);
  } else if (diff > 1) {
    if ((Number(state.loginShields) || 0) > 0) {
      state.loginShields -= 1;
      state.loginDay = (prevDay + 1) % CONFIG.loginCycleDays;
      if (state.loginDay === 0) state.loginShields = Math.min(2, (Number(state.loginShields) || 0) + 1);
    } else {
      state.loginDay = 0;
    }
  }
  state.loginLastKey = key;
  state.loginClaimed = false;
}

function sanitizeOrder(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type === 'golden' || raw.type === 'processed' ? raw.type : 'sell';
  const target = Math.max(1, Math.floor(num(raw.target, 10, 1, 100000)));
  return {
    key: String(raw.key || ('order-' + nowMs())),
    customer: String(raw.customer || '村民'),
    icon: String(raw.icon || '📦'),
    line: String(raw.line || '来收一批新鲜鸡蛋。'),
    type,
    target,
    progress: Math.max(0, Math.floor(num(raw.progress, 0, 0, target))),
    rewardCoins: Math.max(1, Math.round(num(raw.rewardCoins, 60, 1, 1e12))),
    rewardGolden: Math.max(0, Math.floor(num(raw.rewardGolden, 0, 0, 10)))
  };
}

function sanitizeEggs(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const raw of arr) {
    if (!raw || (raw.zone !== 'floor' && raw.zone !== 'warehouse')) continue;
    out.push({
      id: raw.id ? Number(raw.id) : eggSeq++,
      zone: raw.zone,
      x: clamp(num(raw.x, 0.5, 0, 1), raw.zone === 'floor' ? FLOOR_X_MIN : 0.02, 0.92),
      y: num(raw.y, 0.5, 0, 1),
      golden: !!raw.golden,
      valueMult: Math.max(1, Math.floor(num(raw.valueMult, 1, 1, 100))),
      processing: raw.zone === 'warehouse' ? Math.floor(num(raw.processing, 0, 0, 255)) : 0,
      vy: 0,
      busy: false,
      fly: null,
      removed: false
    });
  }
  return out;
}
function sanitizeBoxes(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 100).map((raw) => {
    if (!raw || !Array.isArray(raw.contents)) return null;
    const contents = raw.contents.slice(0, 40).map((item) => ({
      golden: !!item.golden,
      valueMult: Math.max(1, Math.floor(num(item.valueMult, 1, 1, 100))),
      processing: Math.floor(num(item.processing, 0, 0, 255))
    })).filter(Boolean);
    if (!contents.length) return null;
    return {
      id: boxSeq++,
      x: clamp(num(raw.x, BOX_START_X, 0, 1), 0.02, 0.92),
      open: raw.open === true,
      waitMs: num(raw.waitMs, 0, 0, CONFIG.boxWaitMs),
      contents,
      removed: false,
      flash: 0
    };
  }).filter(Boolean);
}

function migrateLegacyProgress(d) {
  if (!state) return;
  const features = [];
  const add = (k) => { if (k && features.indexOf(k) < 0) features.push(k); };
  if (Array.isArray(d.unlockSeen)) d.unlockSeen.forEach(k => { if (typeof k === 'string') add(k); });
  Object.keys(CONFIG.unlocks || {}).forEach(k => { if (state.totalEggs >= CONFIG.unlocks[k]) add(k); });
  if (state.roosters > 0) add('rooster');
  if ((state.henTiers || []).some((v, i) => i > 0 && v > 0)) add('merge');
  if (state.topBeltLevel > 0) add('topBelt');
  if ((state.processingLevels || []).some(v => v > 0)) add('processing');
  if (state.bottomBeltLevel > 0) add('bottomBelt');
  if (state.guardLevel > 0) add('guard');
  if ((state.lifeLevels || []).some(v => v > 0)) add('life');
  if (state.feedPipeLevel > 0) add('feedPipe');
  if (state.waterPipeLevel > 0) add('waterPipe');
  if (state.musicLevel > 0) add('music');
  if (state.lightLevel > 0) add('light');
  if (state.goldenLevel > 1 || (state.goldenBonus || 0) > 0 || state.totalEggs >= getFarmLevelGoal(CONFIG.goldenUnlockLevel)) add('golden');
  if ((state.ordersDone || 0) > 0 || (state.orders || []).length) add('orders');
  if (features.indexOf('processing') >= 0) for (let i = 0; i < CONFIG.processingSlots.length; i++) add('processing' + i);
  // 旧玩家保留已有菜单与开局即开放的功能，不要因为新流程把入口收走
  ['world', 'milestones', 'decor', 'friends', 'photo', 'postcard', 'diary', 'legacy',
    'daily', 'login', 'orders', 'music', 'light', 'feedPipe', 'waterPipe'].forEach(add);

  state.featureUnlocks = features;
  const announced = [];
  const done = [];
  (CONFIG.progression.stages || []).forEach((s) => {
    const fs = getStageFeatures(s);
    if (fs.length && fs.every(k => features.indexOf(k) >= 0)) {
      announced.push(s.id);
      done.push(s.id);
    }
  });
  state.stageAnnounced = announced;
  state.stageDone = done;
  state.playMs = Math.max(num(d.playMs, 0, 0, 1e15), 30 * 60 * 1000);
  state.manualCollected = Math.floor(num(d.statsEggsCollected, 0, 0, 1e15));
  state.manualSold = Math.floor(num(d.statsEggsSold, 0, 0, 1e15));
  state.autoCollected = 0;
  state.autoSold = state.bottomBeltLevel > 0 ? state.manualSold : 0;
  state.feedRefills = 0;
  state.waterRefills = 0;
  state.tutorialStep = 4;
  state.tutorialVersion = 3;
  state.storyGoldenDone = true;
  state.openingGiftDone = true;
  state.openingGiftPending = false;
  state.lifeEntered = (state.lifeLevels || []).some(v => v > 0);
  state.progressVersion = 3;
  state.unlockSeen = features.slice();
}

function loadGame() {
  const raw = Platform.storageGet(CONFIG.saveKey);
  if (!raw) {
    state = freshState();
    eggs = [];
    boxes = [];
    return false;
  }
  try {
    const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const base = freshState();
    const feedLevel = Math.floor(num(d.feedLevel, 1, 1, 999));
    const waterLevel = Math.floor(num(d.waterLevel, 1, 1, 999));
    const feedCap = CONFIG.baseTroughCap + CONFIG.troughCapPerLevel * (feedLevel - 1);
    const waterCap = CONFIG.baseTroughCap + CONFIG.troughCapPerLevel * (waterLevel - 1);
    let henTiers = CONFIG.chickenBreeds.map((b, i) => Array.isArray(d.henTiers) ? Math.floor(num(d.henTiers[i], 0, 0, 100000)) : (i === 0 ? Math.max(1, Math.floor(num(d.hens, CONFIG.startHens, 1, 100000))) : 0));
    if (henTiers.reduce((s, n) => s + n, 0) < 1) henTiers[0] = 1;
    const hens = henTiers.reduce((s, n) => s + n, 0);
    const totalEggs = Math.floor(num(d.totalEggs, 0, 0, 1e15));
    const loadedLevel = getFarmLevel(totalEggs);
    const slots = getRoosterSlotsForLevel(loadedLevel);
    const processingLevels = CONFIG.processingSlots.map((slot, i) => Math.floor(num(Array.isArray(d.processingLevels) ? d.processingLevels[i] : 0, 0, 0, 999)));
    const savedProgressVersion = Math.floor(num(d.progressVersion, 1, 1, 999));
    const tutorialVersion = Math.floor(num(d.tutorialVersion, 1, 1, 3));
    let tutorialStep = tutorialVersion < 3
      ? 4
      : Math.floor(num(d.tutorialStep, 0, 0, 4));
    const dailyClaimedRaw = Array.isArray(d.dailyClaimed) ? d.dailyClaimed : [];
    const musicLevel = Math.floor(num(d.musicLevel, 0, 0, CONFIG.ambienceMaxLevel));
    const lightLevel = Math.floor(num(d.lightLevel, 0, 0, CONFIG.ambienceMaxLevel));
    const lifeLevels = CONFIG.lifeCategories.map((cat, i) => Math.floor(num(Array.isArray(d.lifeLevels) ? d.lifeLevels[i] : 0, 0, 0, cat.items.length)));
    const active = d.activeIncident;
    let activeIncident = null;
    if (active && active.key) {
      const cfg = CONFIG.incidents.find(item => item.key === active.key && item.duration);
      if (cfg) {
        const rem = num(active.remainingMs, 0, 0, cfg.duration);
        if (rem > 0) activeIncident = {
          key: cfg.key, name: cfg.name, icon: cfg.icon,
          production: cfg.production, price: cfg.price,
          duration: cfg.duration, desc: cfg.desc, remainingMs: rem
        };
      }
    }
    state = {
      coins: roundMoney(num(d.coins, CONFIG.startCoins, 0, 1e15)),
      farmStage: Math.floor(num(d.farmStage, 0, 0, CONFIG.farmStages.length - 1)),
      hens,
      henTiers,
      totalEggs,
      roosters: Math.floor(num(d.roosters, 0, 0, slots)),
      feed: Math.floor(num(d.feed, CONFIG.startFeed, 0, feedCap)),
      water: Math.floor(num(d.water, CONFIG.startWater, 0, waterCap)),
      feedLevel,
      waterLevel,
      eggPriceLevel: Math.floor(num(d.eggPriceLevel, 1, 1, 10000)),
      goldenLevel: Math.floor(num(d.goldenLevel, 1, 1, 10000)),
      topBeltLevel: Math.floor(num(d.topBeltLevel, 0, 0, 100)),
      bottomBeltLevel: Math.floor(num(d.bottomBeltLevel, 0, 0, 100)),
      processingLevels,
      musicLevel,
      lightLevel,
      musicOn: d.musicOn === true && musicLevel > 0,
      lightOn: d.lightOn === true && lightLevel > 0,
      guardLevel: Math.floor(num(d.guardLevel, 0, 0, CONFIG.guardMaxLevel)),
      lifeLevels,
      dayNumber: Math.floor(num(d.dayNumber, 1, 1, 1000000000)),
      minuteOfDay: num(d.minuteOfDay, 6 * 60, 0, 1439.99),
      weatherKey: CONFIG.weathers[d.weatherKey] ? d.weatherKey : 'sunny',
      marketFactor: num(d.marketFactor, 1, 0.5, 2),
      activeIncident,
      incidentCooldownMs: num(d.incidentCooldownMs, 90000, 1000, CONFIG.incidentMaxDelay),
      feedPipeLevel: Math.floor(num(d.feedPipeLevel, 0, 0, 100)),
      waterPipeLevel: Math.floor(num(d.waterPipeLevel, 0, 0, 100)),
      feedPipeRate: round1(num(d.feedPipeRate, 0, 0, getPipeMaxForLevel(Math.floor(num(d.feedPipeLevel, 0, 0, 100))))),
      waterPipeRate: round1(num(d.waterPipeRate, 0, 0, getPipeMaxForLevel(Math.floor(num(d.waterPipeLevel, 0, 0, 100))))),
      feedPipeAccum: num(d.feedPipeAccum, 0, 0, 2),
      waterPipeAccum: num(d.waterPipeAccum, 0, 0, 2),
      soundOn: d.soundOn !== false,
      roosterProgress: num(d.roosterProgress, 0, 0, CONFIG.roosterBaseInterval),
      incubatorRemaining: num(d.incubatorRemaining, 0, 0, CONFIG.incubatorMs),
      tutorialStep,
      tutorialVersion: 3,
      starterHenName: typeof d.starterHenName === 'string' && d.starterHenName.trim() ? d.starterHenName.trim().slice(0, 8) : '咕咕',
      nameConfirmed: d.nameConfirmed !== false,
      newbieSalesLeft: Math.floor(num(d.newbieSalesLeft, 0, 0, CONFIG.newbieSalesCount)),
      newbieHenDiscount: Math.floor(num(d.newbieHenDiscount, 0, 0, 1)),
      newbieFreeUpgrade: Math.floor(num(d.newbieFreeUpgrade, 0, 0, 1)),
      storyGoldenDone: true,
      openingGiftPending: false,
      openingGiftDone: true,
      goldenBonus: num(d.goldenBonus, 0, 0, CONFIG.goldenChanceCap),
      progressVersion: savedProgressVersion,
      stageDone: Array.isArray(d.stageDone) ? d.stageDone.filter(k => typeof k === 'string') : [],
      stageAnnounced: Array.isArray(d.stageAnnounced) ? d.stageAnnounced.filter(k => typeof k === 'string') : [],
      featureUnlocks: Array.isArray(d.featureUnlocks) ? d.featureUnlocks.filter(k => typeof k === 'string') : [],
      playMs: Math.floor(num(d.playMs, 0, 0, 1e15)),
      manualCollected: Math.floor(num(d.manualCollected, 0, 0, 1e15)),
      manualSold: Math.floor(num(d.manualSold, 0, 0, 1e15)),
      autoCollected: Math.floor(num(d.autoCollected, 0, 0, 1e15)),
      autoSold: Math.floor(num(d.autoSold, 0, 0, 1e15)),
      feedRefills: Math.floor(num(d.feedRefills, 0, 0, 1e15)),
      waterRefills: Math.floor(num(d.waterRefills, 0, 0, 1e15)),
      incidentsSeen: Math.floor(num(d.incidentsSeen, 0, 0, 1e15)),
      foxSeen: d.foxSeen === true,
      pendingGoldenEggs: Math.floor(num(d.pendingGoldenEggs, 0, 0, 1e9)),
      bootCount: Math.floor(num(d.bootCount, 1, 0, 1e9)),
      lampRevealed: d.lampRevealed === true,
      lifeEntered: d.lifeEntered === true || lifeLevels.some(v => v > 0),
      statsEggsCollected: Math.floor(num(d.statsEggsCollected, 0, 0, 1e15)),
      statsEggsSold: Math.floor(num(d.statsEggsSold, 0, 0, 1e15)),
      statsGoldenSold: Math.floor(num(d.statsGoldenSold, 0, 0, 1e15)),
      statsProcessedSold: Math.floor(num(d.statsProcessedSold, 0, 0, 1e15)),
      statsUpgrades: Math.floor(num(d.statsUpgrades, 0, 0, 1e15)),
      ordersDone: Math.floor(num(d.ordersDone, 0, 0, 1e15)),
      orders: (Array.isArray(d.orders) ? d.orders.map(sanitizeOrder).filter(Boolean) : (d.order ? [sanitizeOrder(d.order)].filter(Boolean) : [])).slice(0, CONFIG.orderSlots),
      orderSeq: Math.floor(num(d.orderSeq, Math.max(0, Math.floor(num(d.ordersDone, 0, 0, 1e15))), 0, 1e15)),
      reputation: Math.floor(num(d.reputation, 0, 0, 1e12)),
      nextOrderAt: num(d.nextOrderAt, 0, 0, 4e12),
      diary: sanitizeDiary(d.diary),
      roster: sanitizeRoster(d.roster),
      honorHens: sanitizeHonorHens(d.honorHens),
      postcards: sanitizePostcards(d.postcards),
      decor: {
        fence: Math.floor(num(d.decor && d.decor.fence, 0, 0, 2)),
        path: Math.floor(num(d.decor && d.decor.path, 0, 0, 2)),
        roof: Math.floor(num(d.decor && d.decor.roof, 0, 0, 2)),
        lamp: Math.floor(num(d.decor && d.decor.lamp, 0, 0, 2))
      },
      unlockSeen: Array.isArray(d.unlockSeen)
        ? d.unlockSeen.filter(k => typeof k === 'string')
        : Object.keys(CONFIG.unlocks || {}).filter(k => totalEggs >= CONFIG.unlocks[k]),
      forecastWeatherKey: CONFIG.weathers[d.forecastWeatherKey] ? d.forecastWeatherKey : '',
      forecastMarketFactor: num(d.forecastMarketFactor, 1, 0.5, 2),
      loginDay: Math.floor(num(d.loginDay, 0, 0, CONFIG.loginCycleDays - 1)),
      loginLastKey: typeof d.loginLastKey === 'string' ? d.loginLastKey : '',
      loginClaimed: d.loginClaimed === true,
      loginShields: Math.floor(num(d.loginShields, 1, 0, 5)),
      loginTotal: Math.floor(num(d.loginTotal, 0, 0, 1e9)),
      dailyKey: typeof d.dailyKey === 'string' ? d.dailyKey : '',
      dailyCollected: Math.floor(num(d.dailyCollected, 0, 0, 1e9)),
      dailySold: Math.floor(num(d.dailySold, 0, 0, 1e9)),
      dailyUpgrades: Math.floor(num(d.dailyUpgrades, 0, 0, 1e9)),
      dailyClaimed: [0, 1, 2].map(i => dailyClaimedRaw[i] === true),
      dailyChestClaimed: d.dailyChestClaimed === true,
      milestones: Array.isArray(d.milestones)
        ? d.milestones.filter(id => typeof id === 'string' && MILESTONES.some(m => m.id === id))
        : [],
      lastSeenAt: num(d.lastSeenAt, 0, 0, 4e12)
    };
    if (state.progressVersion < 3) migrateLegacyProgress(d);
    const validStageIds = (CONFIG.progression.stages || []).map(s => s.id);
    state.stageDone = (state.stageDone || []).filter((id, i, arr) => validStageIds.indexOf(id) >= 0 && arr.indexOf(id) === i);
    state.stageAnnounced = (state.stageAnnounced || []).filter((id, i, arr) => validStageIds.indexOf(id) >= 0 && arr.indexOf(id) === i);
    state.featureUnlocks = (state.featureUnlocks || []).filter((k, i, arr) => arr.indexOf(k) === i);
    state.unlockSeen = state.featureUnlocks.slice();
    eggs = sanitizeEggs(d.eggs);
    boxes = sanitizeBoxes(d.boxes);
    return true;
  } catch (err) {
    state = freshState();
    eggs = [];
    boxes = [];
    return false;
  }
}

function saveGame(force) {
  if (!state || !storageOK || isResetting || offlineSimActive) return false;
  const now = nowMs();
  if (!force && now - lastSaveAt < 1200) return false;
  try {
    const payload = {
      coins: roundMoney(state.coins),
      farmStage: state.farmStage,
      hens: state.hens,
      henTiers: state.henTiers,
      totalEggs: state.totalEggs,
      roosters: state.roosters,
      feed: state.feed,
      water: state.water,
      feedLevel: state.feedLevel,
      waterLevel: state.waterLevel,
      eggPriceLevel: state.eggPriceLevel,
      goldenLevel: state.goldenLevel,
      topBeltLevel: state.topBeltLevel,
      bottomBeltLevel: state.bottomBeltLevel,
      processingLevels: state.processingLevels,
      musicLevel: state.musicLevel,
      lightLevel: state.lightLevel,
      musicOn: state.musicOn,
      lightOn: state.lightOn,
      guardLevel: state.guardLevel,
      lifeLevels: state.lifeLevels,
      dayNumber: state.dayNumber,
      minuteOfDay: state.minuteOfDay,
      weatherKey: state.weatherKey,
      marketFactor: state.marketFactor,
      activeIncident: state.activeIncident ? Object.assign({}, state.activeIncident) : null,
      incidentCooldownMs: state.incidentCooldownMs,
      feedPipeLevel: state.feedPipeLevel,
      waterPipeLevel: state.waterPipeLevel,
      feedPipeRate: state.feedPipeRate,
      waterPipeRate: state.waterPipeRate,
      feedPipeAccum: state.feedPipeAccum,
      waterPipeAccum: state.waterPipeAccum,
      soundOn: state.soundOn,
      roosterProgress: state.roosterProgress,
      incubatorRemaining: state.incubatorRemaining,
      tutorialStep: state.tutorialStep || 0,
      tutorialVersion: 3,
      starterHenName: state.starterHenName || '咕咕',
      nameConfirmed: !!state.nameConfirmed,
      newbieSalesLeft: state.newbieSalesLeft || 0,
      newbieHenDiscount: state.newbieHenDiscount || 0,
      newbieFreeUpgrade: state.newbieFreeUpgrade || 0,
      storyGoldenDone: true,
      openingGiftPending: false,
      openingGiftDone: true,
      goldenBonus: Number(state.goldenBonus) || 0,
      progressVersion: 3,
      stageDone: state.stageDone || [],
      stageAnnounced: state.stageAnnounced || [],
      featureUnlocks: state.featureUnlocks || [],
      playMs: state.playMs || 0,
      manualCollected: state.manualCollected || 0,
      manualSold: state.manualSold || 0,
      autoCollected: state.autoCollected || 0,
      autoSold: state.autoSold || 0,
      feedRefills: state.feedRefills || 0,
      waterRefills: state.waterRefills || 0,
      incidentsSeen: state.incidentsSeen || 0,
      foxSeen: !!state.foxSeen,
      pendingGoldenEggs: state.pendingGoldenEggs || 0,
      bootCount: state.bootCount || 0,
      lampRevealed: !!state.lampRevealed,
      lifeEntered: !!state.lifeEntered,
      statsEggsCollected: state.statsEggsCollected || 0,
      statsEggsSold: state.statsEggsSold || 0,
      statsGoldenSold: state.statsGoldenSold || 0,
      statsProcessedSold: state.statsProcessedSold || 0,
      statsUpgrades: state.statsUpgrades || 0,
      ordersDone: state.ordersDone || 0,
      orders: (state.orders || []).slice(0, CONFIG.orderSlots),
      orderSeq: state.orderSeq || 0,
      reputation: state.reputation || 0,
      nextOrderAt: state.nextOrderAt || 0,
      diary: state.diary || [],
      roster: state.roster || [],
      honorHens: state.honorHens || [],
      postcards: state.postcards || [],
      decor: state.decor || { fence: 0, path: 0, roof: 0, lamp: 0 },
      unlockSeen: state.unlockSeen || [],
      forecastWeatherKey: state.forecastWeatherKey || '',
      forecastMarketFactor: state.forecastMarketFactor || 1,
      loginDay: state.loginDay || 0,
      loginLastKey: state.loginLastKey || '',
      loginClaimed: !!state.loginClaimed,
      loginShields: state.loginShields == null ? 1 : state.loginShields,
      loginTotal: state.loginTotal || 0,
      dailyKey: state.dailyKey || '',
      dailyCollected: state.dailyCollected || 0,
      dailySold: state.dailySold || 0,
      dailyUpgrades: state.dailyUpgrades || 0,
      dailyClaimed: state.dailyClaimed || [false, false, false],
      dailyChestClaimed: !!state.dailyChestClaimed,
      milestones: state.milestones || [],
      eggs: eggs.filter(e => !e.removed).map(e => ({
        id: e.id, zone: e.zone, x: e.x, y: e.y,
        golden: !!e.golden, valueMult: e.valueMult || 1, processing: e.processing || 0
      })),
      boxes: boxes.filter(b => !b.removed && b.contents.length).map(b => ({
        x: b.x, open: !!b.open, waitMs: b.waitMs || 0,
        contents: b.contents.map(item => ({ golden: !!item.golden, valueMult: item.valueMult || 1, processing: item.processing || 0 }))
      })),
      savedAt: now,
      lastSeenAt: Date.now()
    };
    const ok = Platform.storageSet(CONFIG.saveKey, JSON.stringify(payload));
    if (!ok) throw new Error('storage');
    lastSaveAt = now;
    return true;
  } catch (err) {
    storageOK = false;
    showToast('无法写入本地存档，本局仍可继续游玩', 'warn', 3600);
    return false;
  }
}
