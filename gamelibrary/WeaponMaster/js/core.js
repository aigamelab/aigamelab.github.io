// core.js — 入口：场景管理 + 主循环 + 全局状态 + 解锁
'use strict';

var CD = require('./config-data.js');
var Input = require('./input.js');
var Audio = require('./audio.js');
var Particles = require('./particles.js');

var scenes = {};
var current = null;
var lastTime = 0;
var hitStop = 0;

var state = {
  characterId: 'allrounder',
  danger: 0,
  endlessUnlocked: false,
  meta: 0,
  metaLv: {},
  wallet: 0,                                   // 持久钱包（唯一跨局进度）
  codex: { weapons: {}, items: {}, bosses: {}, collectibles: {} }, // 图鉴（收藏，死也不丢）
  secureBox: { slots: 1 },                     // 保险箱（死亡保留格）
  extractTutorial: false,                      // 搜打撤新手引导是否看过
  upgrades: { backpack: 0, reserve: 0 },       // 局外养成：背包容量等级 / 备选栏位等级
  weaponLv: {},                                // 局外养成：每把武器的等级 { defId: level }
  unlocked: { characters: { allrounder: true } },
  best: { wave: 0, kills: 0, endlessWave: 0, dailyWave: 0 }
};

var core = {
  platform: null,
  ctx: null,
  state: state,
  current: null,
  init: null,
  registerScene: null,
  setScene: null,
  save: null,
  unlockCharacter: null,
  evaluateUnlocks: null,
  isUnlocked: null
};

// 轻量 toast：按钮"点了没反应"时给出明确反馈（金币不足等）
var toast = { msg: '', until: 0 };

function load() {
  var d = core.platform.storage.get('wm_state');
  if (d) {
    try {
      if (d.characterId) state.characterId = d.characterId;
      // 危险等级（兼容旧版 difficulty 字段迁移）
      if (d.danger != null) state.danger = d.danger;
      else if (d.difficulty != null) state.danger = d.difficulty === 'easy' ? 0 : d.difficulty === 'hard' ? 4 : 2;
      if (d.meta != null) state.meta = d.meta;
      if (d.metaLv) state.metaLv = d.metaLv;
      if (d.wallet != null) state.wallet = d.wallet;
      if (d.codex) state.codex = d.codex;
      if (d.secureBox) state.secureBox = d.secureBox;
      if (d.endlessUnlocked) state.endlessUnlocked = d.endlessUnlocked;
      if (d.unlocked) state.unlocked = d.unlocked;
      if (d.best) state.best = d.best;
      if (d.extractTutorial) state.extractTutorial = d.extractTutorial;
      if (d.upgrades) state.upgrades = d.upgrades;
      if (d.weaponLv) state.weaponLv = d.weaponLv;
    } catch (e) {}
  }
  // 首次进入（无存档）：给新手启动资金，让「搜打撤」能直接开一局普通难度，
  // 避免钱包 0 时点「出发」因金币不足而静默无反应
  if (!d) state.wallet = 100;
  if (!state.unlocked || !state.unlocked.characters) state.unlocked = { characters: { allrounder: true } };
  state.unlocked.characters.allrounder = true;
  if (!state.codex) state.codex = { weapons: {}, items: {}, bosses: {}, collectibles: {} };
  if (!state.secureBox) state.secureBox = { slots: 1 };
  if (!state.upgrades) state.upgrades = { backpack: 0 };
  if (!state.weaponLv) state.weaponLv = {};
}

function save() {
  try { core.platform.storage.set('wm_state', state); } catch (e) {}
}

function registerScene(name, s) { scenes[name] = s; }

var fadeT = 0; // 场景切换淡入过渡计时器

function setScene(name, data) {
  if (current && current.exit) current.exit();
  Input.setJoystickEnabled(false);
  current = scenes[name];
  core.current = current;
  if (current && current.enter) current.enter(data);
  fadeT = 0.32; // 触发淡入过渡
}

function drawToast() {
  if (!toast.msg || Date.now() >= toast.until) return;
  var ctx = core.ctx;
  var w = core.platform.width, h = core.platform.height;
  ctx.save();
  ctx.font = 'bold 16px sans-serif';
  var tw = ctx.measureText(toast.msg).width;
  var bw = tw + 40, bh = 44;
  var bx = (w - bw) / 2, by = h - bh - 24;
  ctx.fillStyle = 'rgba(0,0,0,0.82)';
  ctx.beginPath();
  var r = 10;
  ctx.moveTo(bx + r, by);
  ctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
  ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
  ctx.arcTo(bx, by + bh, bx, by, r);
  ctx.arcTo(bx, by, bx + bw, by, r);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffb74d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(toast.msg, w / 2, by + bh / 2);
  ctx.restore();
}

function loop(now) {
  var dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  if (!(dt > 0)) dt = 0.016;
  lastTime = now;
  // 顿帧（hit-stop）：命中/击杀/合成的短暂冻结
  if (hitStop > 0) { hitStop -= dt; dt = 0; }
  if (current && current.update) current.update(dt);
  Particles.update(dt);
  var sh = Particles.getShake();
  core.ctx.save();
  core.ctx.translate(sh.x, sh.y);
  Particles.renderBackground(core.ctx);
  if (current && current.render) current.render(core.ctx);
  core.ctx.restore();
  // 场景切换淡入过渡（黑屏逐渐变透明）
  if (fadeT > 0) {
    fadeT -= dt;
    var fa = Math.max(0, fadeT / 0.32);
    core.ctx.fillStyle = 'rgba(0,0,0,' + fa + ')';
    core.ctx.fillRect(0, 0, core.platform.width, core.platform.height);
  }
  drawToast();
  core.platform.raf(loop);
}

function unlockCharacter(id) {
  state.unlocked.characters[id] = true;
  save();
}

function isUnlocked(id) {
  return !!(state.unlocked.characters && state.unlocked.characters[id]);
}

function evaluateUnlocks(run) {
  var newly = [];
  for (var i = 0; i < CD.CHARACTERS.length; i++) {
    var ch = CD.CHARACTERS[i];
    if (isUnlocked(ch.id)) continue;
    if (checkUnlock(ch, run)) {
      state.unlocked.characters[ch.id] = true;
      newly.push(ch.id);
    }
  }
  if (newly.length) save();
  return newly;
}

function checkUnlock(ch, run) {
  var u = ch.unlock;
  if (!u || u.type === 'default') return true;
  switch (u.type) {
    case 'wave': return run.wave >= u.value;
    case 'combo': return run.maxCombo >= u.value;
    case 'winDanger': return run.won && run.danger >= u.value;
    case 'gold': return run.goldEarned >= u.value;
    case 'status': return run.statusProcs >= u.value;
    case 'winWeapons': return run.won && run.maxWeapons >= u.value;
    case 'winChallenge': return run.won && run.wave >= 12;
  }
  return false;
}

// 每日挑战：按日期确定性抽取角色 + 规则
function dailySeed() {
  var d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function getDaily() {
  var seed = dailySeed();
  var ch = CD.CHARACTERS[seed % CD.CHARACTERS.length];
  var mod = CD.DAILY_MODS[Math.floor(seed / 7) % CD.DAILY_MODS.length];
  return { charId: ch.id, char: ch, mod: mod, seed: seed };
}

// 赛季：按自然月轮换（第 1 赛季从 2026-01 起）
function getSeason() {
  var d = new Date();
  var start = new Date(2026, 0, 1).getTime();
  return Math.max(1, Math.floor((d.getTime() - start) / (30 * 24 * 3600 * 1000)) + 1);
}

// 每日收藏：按日期确定性从收藏池抽一个
function getDailyCollectible() {
  var ids = Object.keys(CD.COLLECTIBLES);
  return ids[dailySeed() % ids.length];
}

// 每日挑战：固定套装 + 固定 Boss（按日期确定性，免费）
function getDailyKit() {
  return CD.KITS[dailySeed() % CD.KITS.length].id;
}

function getDailyBoss() {
  var ids = Object.keys(CD.BOSSES);
  return ids[dailySeed() % ids.length];
}

// 局外成长：魂 + 天赋等级
function getMetaLv(id) { return state.metaLv[id] || 0; }

function buyMeta(id) {
  var def = null;
  for (var i = 0; i < CD.META_UPGRADES.length; i++) if (CD.META_UPGRADES[i].id === id) def = CD.META_UPGRADES[i];
  if (!def) return false;
  var lv = getMetaLv(id);
  if (lv >= def.maxLv) return false;
  var cost = CD.metaCost(def, lv);
  if (state.meta < cost) return false;
  state.meta -= cost;
  state.metaLv[id] = lv + 1;
  save();
  return true;
}

function awardMeta(run) {
  var m = Math.floor(run.wave) + Math.floor(run.kills / 10);
  state.meta += m;
  save();
  return m;
}

// 钱包（持久金币）：撤离带出
function addWallet(amount) {
  var a = Math.round(amount);
  if (a > 0) { state.wallet += a; save(); }
  return a;
}

// 保险箱升级（账号级，1-3 格，死亡保留最值钱的物品）
function upgradeSecureBox() {
  var cur = state.secureBox ? state.secureBox.slots : 1;
  if (cur >= 3) return false;
  var cost = CD.SECURE_BOX_COSTS[cur - 1];
  if (state.wallet < cost) return false;
  state.wallet -= cost;
  state.secureBox.slots = cur + 1;
  save();
  return true;
}

// 图鉴：记录收集（武器/词条记录最高品质，Boss 记录击杀）
function recordCodex(cat, id, tier) {
  if (!state.codex[cat]) state.codex[cat] = {};
  if (cat === 'bosses') { state.codex[cat][id] = true; }
  else { state.codex[cat][id] = Math.max(state.codex[cat][id] || 0, tier || 1); }
  // 集齐全部收藏品 → 一次性奖励 500 金币
  if (cat === 'collectibles' && !state.collectibleRewardClaimed) {
    var total = Object.keys(CD.COLLECTIBLES).length;
    var got = Object.keys(state.codex[cat]).length;
    if (got >= total) {
      state.collectibleRewardClaimed = true;
      state.wallet += 500;
    }
  }
  save();
}

function codexCount(cat) { return state.codex[cat] ? Object.keys(state.codex[cat]).length : 0; }

// 局外养成：背包容量等级 / 武器等级 / 备选栏位等级
function getBackpackLevel() { return state.upgrades.backpack || 0; }
function getWeaponLevel(defId) { return state.weaponLv[defId] || 0; }
function upgradeBackpack() {
  if (state.upgrades.backpack >= 6) return false;
  state.upgrades.backpack++;
  save();
  return true;
}
function upgradeWeapon(defId) {
  if (getWeaponLevel(defId) >= 4) return false;
  state.weaponLv[defId] = getWeaponLevel(defId) + 1;
  save();
  return true;
}
function getReserveSlots() { return state.upgrades.reserve || 0; }
function upgradeReserve() {
  if (state.upgrades.reserve >= 2) return false; // 最多 +2（1~3 备选）
  state.upgrades.reserve++;
  save();
  return true;
}

// 物品价值：按品质折算金币（带出换钱用）
function tierValue(tier) {
  return CD.GEAR_TIERS[Math.min(4, Math.max(0, (tier || 1) - 1))].value;
}

core.init = function (plat) {
  core.platform = plat;
  core.ctx = plat.ctx;
  load();
  Input.init(plat);
  Audio.init(plat);
  Particles.init(plat);
  // 注册场景（延迟 require，避免顶层循环依赖）
  registerScene('menu', require('./scene-menu.js'));
  registerScene('select', require('./scene-select.js'));
  registerScene('battle', require('./scene-battle.js'));
  registerScene('result', require('./scene-result.js'));
  registerScene('meta', require('./scene-meta.js'));
  registerScene('codex', require('./scene-codex.js'));
  registerScene('kit', require('./scene-kit.js'));
  registerScene('extract', require('./scene-extraction.js'));
  lastTime = plat.now();
  setScene('menu');
  plat.raf(loop);
};

core.registerScene = registerScene;
core.setScene = setScene;
core.save = save;
core.unlockCharacter = unlockCharacter;
core.evaluateUnlocks = evaluateUnlocks;
core.isUnlocked = isUnlocked;
core.addHitStop = function (ms) { hitStop = Math.max(hitStop, ms / 1000); };
core.getDaily = getDaily;
core.getSeason = getSeason;
core.getDailyCollectible = getDailyCollectible;
core.getDailyKit = getDailyKit;
core.getDailyBoss = getDailyBoss;
core.getMetaLv = getMetaLv;
core.buyMeta = buyMeta;
core.awardMeta = awardMeta;
core.addWallet = addWallet;
core.upgradeSecureBox = upgradeSecureBox;
core.recordCodex = recordCodex;
core.codexCount = codexCount;
core.tierValue = tierValue;
core.getBackpackLevel = getBackpackLevel;
core.getWeaponLevel = getWeaponLevel;
core.upgradeBackpack = upgradeBackpack;
core.upgradeWeapon = upgradeWeapon;
core.getReserveSlots = getReserveSlots;
core.upgradeReserve = upgradeReserve;
core.toast = function (msg, dur) {
  toast.msg = msg;
  toast.until = Date.now() + (dur || 1600);
};

module.exports = core;
