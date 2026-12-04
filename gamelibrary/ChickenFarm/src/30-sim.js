/* =========================================================
   世界时钟、鸡群行为、鸡蛋/箱子、自动设施
   ========================================================= */
const HEN_ZONE = { xMin: 0.23, xMax: 0.77, yMin: 0.74, yMax: 0.87 };
const UPPER_EGG_LINE = 0.669;   // 场景坐标：鸡舍收蛋线
const LOWER_EGG_LINE = 0.916;   // 场景坐标：打包台待售线

let lastTickMs = nowMs();
let upkeepAccum = 0;
let lastPipeSoundAt = 0;
let lastCluckAt = 0;
let floatTexts = [];
let sparkles = [];
let screenShake = 0;
let nightFastForward = false;
let machineFlash = [0, 0, 0, 0];
let lastLevel = 1;

function pushFloat(text, x, y, color, size) {
  floatTexts.push({
    text, x: x == null ? 0.5 : x, y: y == null ? 0.5 : y,
    color: color || '#2F6B62', size: size || 18,
    born: nowMs(), until: nowMs() + 1100
  });
  if (floatTexts.length > 30) floatTexts.shift();
}
function addSparkles(x, y, color, count) {
  for (let i = 0; i < (count || 8); i++) {
    sparkles.push({
      x, y,
      vx: (Math.random() - 0.5) * 0.08,
      vy: -0.03 - Math.random() * 0.08,
      life: 0,
      max: 0.55 + Math.random() * 0.45,
      color: color || '#FFD56B',
      size: 2 + Math.random() * 2.6
    });
  }
}

function yForZone(zone) { return zone === 'floor' ? UPPER_EGG_LINE : LOWER_EGG_LINE; }

/* ---------- 鸡群视觉体 ---------- */
function pickChickenSpot() {
  for (let i = 0; i < 25; i++) {
    const x = HEN_ZONE.xMin + Math.random() * (HEN_ZONE.xMax - HEN_ZONE.xMin);
    const y = HEN_ZONE.yMin + Math.random() * (HEN_ZONE.yMax - HEN_ZONE.yMin);
    let ok = true;
    for (const c of chickens) {
      const dx = (c.x - x) * 2.2;
      const dy = c.y - y;
      if (dx * dx + dy * dy < 0.0025) { ok = false; break; }
    }
    if (ok) return { x, y };
  }
  return { x: HEN_ZONE.xMin + Math.random() * (HEN_ZONE.xMax - HEN_ZONE.xMin), y: HEN_ZONE.yMin + Math.random() * (HEN_ZONE.yMax - HEN_ZONE.yMin) };
}

function makeChicken(kind, tier, opts) {
  const spot = pickChickenSpot();
  return {
    id: 'c' + (++eggSeq),
    kind,
    tier: kind === 'hen' ? clamp(tier || 1, 1, CONFIG.chickenBreeds.length) : 0,
    x: spot.x,
    y: spot.y,
    face: Math.random() < 0.5 ? -1 : 1,
    scale: (kind === 'rooster' ? 1.04 : 0.92) + Math.random() * 0.16,
    lane: chickens.length,
    state: kind === 'hen' ? 'idle' : 'wander',
    stateTimer: 0.4 + Math.random() * 1.6,
    walk: null,
    sleeping: false,
    bubble: '',
    bubbleUntil: 0,
    popAt: opts && opts.pop ? nowMs() : 0,
    removeAt: 0,
    phase: Math.random() * Math.PI * 2
  };
}

function spawnHenVisual(tier, opts) {
  // 鸡身已改为预烘焙精灵，全部母鸡都上场，不再限制可视数量
  const c = makeChicken('hen', tier, opts);
  c.stateTimer = 0.5 + Math.random() * 1.9;
  chickens.push(c);
  return c;
}
function spawnRoosterVisual(opts) {
  if (chickens.filter(c => c.kind === 'rooster').length >= CONFIG.maxRoosters) return null;
  const c = makeChicken('rooster', 1, opts);
  c.stateTimer = 0.8 + Math.random() * 2.6;
  chickens.push(c);
  return c;
}
function rebuildChickens() {
  chickens = [];
  (state.henTiers || []).forEach((count, index) => {
    for (let i = 0; i < count; i++) {
      const c = makeChicken('hen', index + 1, null);
      c.stateTimer = 0.5 + Math.random() * 2.4;
      chickens.push(c);
    }
  });
  for (let i = 0; i < state.roosters; i++) {
    const c = makeChicken('rooster', 1, null);
    c.stateTimer = 0.8 + Math.random() * 2.2;
    chickens.push(c);
  }
}

function addHenFromBirth(source) {
  if (!state) return false;
  state.henTiers[0] = (state.henTiers[0] || 0) + 1;
  state.hens = state.henTiers.reduce((s, n) => s + n, 0);
  spawnHenVisual(1, { pop: true });
  if (source === 'rooster') {
    showToast('🐤 公鸡带来了一只小鸡，鸡舍 +1 只普通母鸡！', 'success', 2400);
    Sound.play('cluck');
  } else {
    showToast('🐣 种蛋孵化成功，一只小母鸡加入鸡舍！', 'success', 2600);
    Sound.play('hatch');
  }
  addSparkles(0.5, 0.55, '#FFE08A', 12);
  return true;
}

function removeHenVisuals(tier, count) {
  let left = count;
  for (let i = chickens.length - 1; i >= 0 && left > 0; i--) {
    if (chickens[i].kind === 'hen' && chickens[i].tier === tier) {
      chickens.splice(i, 1);
      left--;
    }
  }
}

function getFoodTarget(c) {
  const lane = (c.lane || 0) % 3;
  return { x: 0.185 + lane * 0.018, y: 0.83 + (lane % 2) * 0.015 };
}
function getWaterTarget(c) {
  const lane = (c.lane || 0) % 3;
  return { x: 0.815 - lane * 0.018, y: 0.83 + (lane % 2) * 0.015 };
}
function getLayTarget() {
  return { x: 0.28 + Math.random() * 0.44, y: 0.77 + Math.random() * 0.08 };
}
function getRoosterTarget() {
  return { x: 0.24 + Math.random() * 0.52, y: 0.75 + Math.random() * 0.10 };
}

function beginChickenWalk(c, x, y, duration, stateName) {
  const tx = clamp(x, 0.11, 0.89);
  const ty = clamp(y, 0.5, 0.84);
  const dx = (tx - c.x) * 1.4;
  const dy = ty - c.y;
  const dur = duration || clamp(Math.hypot(dx, dy) * 2.1, 0.35, 1.5);
  c.face = tx >= c.x ? 1 : -1;
  c.walk = { fromX: c.x, fromY: c.y, toX: tx, toY: ty, t: 0, dur };
  if (stateName) c.state = stateName;
  return dur;
}

function updateChickenWalk(c, dt) {
  if (!c.walk) return 0;
  const need = Math.max(0, c.walk.dur - c.walk.t);
  const use = Math.min(dt, need);
  c.walk.t += use;
  const k = clamp(c.walk.t / c.walk.dur, 0, 1);
  const ease = k * k * (3 - 2 * k);
  c.x = c.walk.fromX + (c.walk.toX - c.walk.fromX) * ease;
  c.y = c.walk.fromY + (c.walk.toY - c.walk.fromY) * ease;
  if (k >= 1) c.walk = null;
  return use;
}

function showChickenBubble(c, text, seconds) {
  c.bubble = text;
  c.bubbleUntil = nowMs() + (seconds || 1000);
}

function startHenIdle(c, initial) {
  c.state = 'idle';
  c.walk = null;
  const baseIdle = Math.max(0.55, getHenInterval() / 1000 - 4.2);
  c.stateTimer = initial ? 0.5 + Math.random() * 1.7 : baseIdle * (0.65 + Math.random() * 0.7);
}
function startHenFoodTrip(c) {
  const t = getFoodTarget(c);
  c.state = 'toFood';
  c.stateTimer = beginChickenWalk(c, t.x, t.y, null, 'toFood') + 0.06;
}
function startHenWaterTrip(c) {
  const t = getWaterTarget(c);
  c.state = 'toWater';
  c.stateTimer = beginChickenWalk(c, t.x, t.y, null, 'toWater') + 0.06;
}
function startHenLayTrip(c) {
  const t = getLayTarget(c);
  c.state = 'toLay';
  c.stateTimer = beginChickenWalk(c, t.x, t.y, null, 'toLay') + 0.06;
}

function consumeHenMeal(c, type, nextState) {
  if (type === 'feed') {
    if (state.feed < 1) return false;
    state.feed = Math.max(0, state.feed - 1);
  } else {
    if (state.water < 1) return false;
    state.water = Math.max(0, state.water - 1);
  }
  c.state = nextState;
  c.stateTimer = 0.75 + Math.random() * 0.35;
  c.bubble = '';
  Sound.play(type === 'feed' ? 'feed' : 'water');
  return true;
}

function floorEggCount() {
  let n = 0;
  for (const e of eggs) if (!e.removed && e.zone === 'floor') n++;
  return n;
}

function updateHen(c, dt) {
  if (isNightLayBlocked()) {
    c.sleeping = true;
    c.walk = null;
    return;
  }
  if (c.sleeping) {
    c.sleeping = false;
    startHenIdle(c, true);
  }
  // 离线模拟时地面堆满 → 母鸡暂停进食和下蛋，避免无谓消耗
  if (offlineSimActive && floorEggCount() >= CONFIG.offlineFloorEggCap) {
    c.walk = null;
    c.state = 'idle';
    c.stateTimer = 3;
    return;
  }
  // 按时间预算推进状态机：大 dt（离线结算）也能在一步内走完多个状态
  let budget = dt;
  for (let guard = 0; guard < 64 && budget > 0; guard++) {
    if (c.walk) {
      budget -= updateChickenWalk(c, budget);
      if (budget <= 0) return;
    }
    if (c.stateTimer > 0) {
      const use = Math.min(budget, c.stateTimer);
      c.stateTimer -= use;
      budget -= use;
      if (budget <= 0) return;
    }
    switch (c.state) {
      case 'idle':
        startHenFoodTrip(c);
        break;
      case 'toFood':
        if (!consumeHenMeal(c, 'feed', 'eating')) {
          c.state = 'waitFood';
          c.stateTimer = 0.8;
          showChickenBubble(c, '饿了', 900);
        }
        break;
      case 'waitFood':
        if (!consumeHenMeal(c, 'feed', 'eating')) {
          c.stateTimer = 0.8;
          showChickenBubble(c, '饿了', 900);
        }
        break;
      case 'eating':
        startHenWaterTrip(c);
        break;
      case 'toWater':
        if (!consumeHenMeal(c, 'water', 'drinking')) {
          c.state = 'waitWater';
          c.stateTimer = 0.8;
          showChickenBubble(c, '渴了', 900);
        }
        break;
      case 'waitWater':
        if (!consumeHenMeal(c, 'water', 'drinking')) {
          c.stateTimer = 0.8;
          showChickenBubble(c, '渴了', 900);
        }
        break;
      case 'drinking':
        startHenLayTrip(c);
        break;
      case 'toLay': {
        c.state = 'laying';
        c.stateTimer = 0.55;
        c.walk = null;
        break;
      }
      case 'laying':
        createEggFromHen(c, getBreed(c.tier).eggValueMultiplier || 1);
        startHenIdle(c, false);
        break;
      default:
        startHenIdle(c, true);
    }
  }
}

function updateRoosterVisual(c, dt) {
  if (isNightLayBlocked()) {
    c.sleeping = true;
    c.walk = null;
    return;
  }
  if (c.sleeping) c.sleeping = false;
  updateChickenWalk(c, dt);
  if (c.walk) return;
  c.stateTimer -= dt;
  if (c.stateTimer > 0) return;
  const t = getRoosterTarget();
  beginChickenWalk(c, t.x, t.y, null, 'wander');
  c.stateTimer = 0.6 + Math.random() * 2.4;
  if (Math.random() < 0.18) Sound.play('crow');
}

function updateChickens(dt) {
  for (const c of chickens) {
    c.phase += dt;
    if (c.popAt && nowMs() - c.popAt > 700) c.popAt = 0;
    if (c.kind === 'hen') updateHen(c, dt);
    else updateRoosterVisual(c, dt);
  }
}

/* ---------- 蛋 ---------- */
function createEgg(opts) {
  const zone = opts.zone === 'warehouse' ? 'warehouse' : 'floor';
  const egg = {
    id: eggSeq++,
    zone,
    x: clamp(num(opts.x, 0.5), zone === 'floor' ? FLOOR_X_MIN : 0.03, 0.94),
    y: yForZone(zone),
    golden: !!opts.golden,
    valueMult: Math.max(1, Math.floor(Number(opts.valueMult) || 1)),
    processing: 0,
    busy: false,
    removed: false,
    anim: null,
    bornAt: nowMs(),
    drop: opts.drop ? { fromY: num(opts.drop.fromY, 0.6), t: 0, dur: 0.5 } : null,
    vy: 0
  };
  if (zone === 'warehouse') {
    egg.processing = (Math.floor(num(opts.processing, 0, 0, 255)) | getProcessingMaskForX(egg.x)) & 255;
  }
  eggs.push(egg);
  if (eggs.length > 300) {
    // 极端情况下只保留最旧的可交互蛋，防止低端设备卡顿；正常打包线不会到这里。
    const removable = eggs.find(e => !e.busy && !e.fly);
    if (removable) removeEgg(removable);
  }
  return egg;
}

function createEggFromHen(hen, valueMult) {
  const before = getFarmLevel();
  const x = clamp(hen.x + (Math.random() - 0.5) * 0.04, FLOOR_X_MIN, FLOOR_X_MAX);
  const golden = Math.random() < getGoldenChance();
  const egg = createEgg({
    zone: 'floor',
    x,
    golden,
    valueMult,
    drop: { fromY: hen.y - 0.18 }
  });
  state.totalEggs += 1;
  if (golden) {
    addSparkles(x, UPPER_EGG_LINE, '#FFD56B', 14);
    Sound.play('gold');
    pushFloat('✨ 金蛋！', x, UPPER_EGG_LINE - 0.06, '#B8861D', 17);
  } else {
    Sound.play('egg');
    if (Math.random() < 0.12) Sound.play('cluck');
  }
  const after = getFarmLevel();
  if (after > before) {
    showToast('🎉 农场升到 Lv.' + after
      + (isFeatureUnlocked('rooster') ? '，可以养更多公鸡了！' : '，鸡群更有干劲了！'), 'gold', 3600);
    Sound.play('upgrade');
  }
  updateMachineAvailability();
  return egg;
}

function removeEgg(egg) {
  if (!egg) return;
  egg.removed = true;
  eggs = eggs.filter(e => e !== egg);
}

function startHoleFlight(egg, source) {
  if (!egg || egg.removed || egg.anim) return;
  egg.busy = true;
  // 先飞向落蛋口（42%），再自由落体掉进接蛋窝（58%）
  egg.anim = { type: 'hole', t: 0, dur: 0.72, fromX: egg.x, source: source || 'manual' };
  Sound.play('drop');
}
function startSellFlight(egg, source) {
  if (!egg || egg.removed || egg.anim) return;
  egg.busy = true;
  egg.anim = { type: 'sell', t: 0, dur: 0.36, fromX: egg.x, source: source || 'manual' };
}
function finishHoleFlight(egg, source) {
  egg.zone = 'warehouse';
  egg.x = DROP_HOLE_X;
  egg.y = LOWER_EGG_LINE;
  egg.anim = null;
  egg.busy = false;
  egg.processing = getProcessingMaskForX(egg.x);
  if (source === 'belt') state.autoCollected = (state.autoCollected || 0) + 1;
  else state.manualCollected = (state.manualCollected || 0) + 1;
  noteCollected(1);
  addSparkles(DROP_HOLE_X, 0.88, '#CDEBD6', 5);
}
function finishSaleFlight(egg, source) {
  completeEggSale(egg, source);
}
function completeEggSale(egg, source) {
  if (!egg || egg.removed) return;
  if (source === 'manual') state.manualSold = (state.manualSold || 0) + 1;
  if ((state.bottomBeltLevel || 0) > 0) state.autoSold = (state.autoSold || 0) + 1;
  let value = getEggValue(egg);
  const golden = egg.golden;
  const processed = getProcessingBonusForMask(egg.processing || 0) > 0;
  const newbie = (state.newbieSalesLeft || 0) > 0;
  if (newbie) {
    value = Math.round(value * CONFIG.newbieSalesMultiplier);
    state.newbieSalesLeft -= 1;
  }
  state.coins = roundMoney(state.coins + value);
  removeEgg(egg);
  pushFloat('+' + fmt(value) + '💰', 0.9, 0.872, golden ? '#B8861D' : '#2F6B62', golden ? 20 : 18);
  addSparkles(0.9, 0.872, golden ? '#FFD56B' : '#FFE8A0', golden ? 14 : 7);
  recordSale(1, golden ? 1 : 0, processed ? 1 : 0);
  const firstNewbieSale = newbie && state.newbieSalesLeft === CONFIG.newbieSalesCount - 1;
  const lastNewbieSale = newbie && state.newbieSalesLeft === 0;
  if (golden || processed || firstNewbieSale || lastNewbieSale) {
    showSaleReceipt({
      value, golden, processed, newbie,
      valueMult: Math.max(1, Number(egg.valueMult) || 1),
      base: getEggPrice(),
      weather: getEnvironmentPriceModifier(),
      stage: 1 + getFarmStageConfig().priceBonus,
      processing: 1 + getProcessingBonusForMask(egg.processing || 0) / 100,
      life: 1 + getTotalPriceBonusPercent() / 100
    });
  }
  Sound.play(golden ? 'gold' : 'coin');
  updateMachineAvailability();
}

function addEggToBox(egg) {
  if (!egg || egg.removed) return;
  let box = boxes.find(b => !b.removed && b.open && b.contents.length < CONFIG.boxCapacity);
  if (!box) box = createBox(BOX_START_X);
  box.contents.push({
    golden: !!egg.golden,
    valueMult: egg.valueMult || 1,
    processing: egg.processing || 0
  });
  if (box.contents.length >= CONFIG.boxCapacity) {
    box.open = false;
    box.waitMs = 0;
  }
  removeEgg(egg);
  Sound.play('buy');
}

function createBox(x) {
  const box = {
    id: boxSeq++,
    x: clamp(x == null ? BOX_START_X : x, 0.03, 0.88),
    open: true,
    waitMs: 0,
    contents: [],
    removed: false,
    flash: 0
  };
  boxes.push(box);
  return box;
}

function sellBox(box) {
  if (!box || box.removed || !box.contents.length) return;
  const mask = getActiveProcessingMask();
  box.contents.forEach(item => { item.processing |= mask; });
  let value = 0;
  let newbieUsed = 0;
  let goldenCount = 0;
  let processedCount = 0;
  box.contents.forEach((item) => {
    let v = getEggValue(item);
    if ((state.newbieSalesLeft || 0) > 0) {
      v *= CONFIG.newbieSalesMultiplier;
      state.newbieSalesLeft -= 1;
      newbieUsed += 1;
    }
    value += v;
    if (item.golden) goldenCount += 1;
    if (getProcessingBonusForMask(item.processing || 0) > 0) processedCount += 1;
  });
  value = Math.round(value);
  const count = box.contents.length;
  state.autoSold = (state.autoSold || 0) + count;
  const golden = goldenCount > 0;
  state.coins = roundMoney(state.coins + value);
  box.removed = true;
  boxes = boxes.filter(b => b !== box);
  pushFloat('🧺 +' + fmt(value) + '💰', 0.9, 0.872, golden ? '#B8861D' : '#2F6B62', 18);
  addSparkles(0.9, 0.872, '#FFD56B', count > 6 ? 14 : 8);
  recordSale(count, goldenCount, processedCount);
  showSaleReceipt({
    value, golden, processed: processedCount > 0, newbie: newbieUsed > 0, count,
    base: getEggPrice(),
    weather: getEnvironmentPriceModifier(),
    stage: 1 + getFarmStageConfig().priceBonus,
    processing: 1 + getTotalProcessingBonus() / 100,
    life: 1 + getTotalPriceBonusPercent() / 100
  });
  Sound.play(golden ? 'gold' : 'coin');
  showToast('装箱卖出 ' + count + ' 枚蛋，收入 ' + fmt(value) + '💰', 'good', 2200);
}

function updateEggs(dt) {
  const topSpeed = getTopBeltSpeed();
  const bottomSpeed = getBottomBeltSpeed();
  for (const egg of [...eggs]) {
    if (egg.removed) continue;
    if (egg.drop) {
      egg.drop.t += dt;
      if (egg.drop.t >= egg.drop.dur) egg.drop = null;
    }
    if (egg.anim) {
      egg.anim.t += dt;
      if (egg.anim.t >= egg.anim.dur) {
        const kind = egg.anim.type;
        const source = egg.anim.source || 'manual';
        egg.anim = null;
        if (kind === 'hole') finishHoleFlight(egg, source);
        else finishSaleFlight(egg, source);
      }
      continue;
    }
    if (egg.busy) continue;
    if (egg.zone === 'floor') {
      if (topSpeed <= 0) continue;
      egg.x -= topSpeed * dt;
      if (egg.x <= DROP_HOLE_X) { startHoleFlight(egg, 'belt'); continue; }
    } else {
      if (bottomSpeed <= 0) continue;
      egg.x += bottomSpeed * dt;
      let changed = false;
      let newBits = 0;
      for (let i = 0; i < CONFIG.processingSlots.length; i++) {
        const bit = 1 << i;
        const slot = CONFIG.processingSlots[i];
        if (getProcessingLevel(i) > 0 && egg.x >= slot.x && !(egg.processing & bit)) {
          egg.processing |= bit;
          newBits |= bit;
          changed = true;
          machineFlash[i] = 0.45;
        }
      }
      if (changed) addSparkles(egg.x, LOWER_EGG_LINE - 0.04, '#FFF2B0', 3);
      if (getProcessingLevel(2) > 0 && (newBits & (1 << 2))) {
        addEggToBox(egg);
        continue;
      }
      if (egg.x >= MACHINE_TRIGGER_X) {
        startSellFlight(egg, 'belt');
        continue;
      }
    }
  }
}

function updateBoxes(dt) {
  const speed = getBottomBeltSpeed();
  if (speed <= 0) return;
  for (const box of [...boxes]) {
    if (box.removed) continue;
    if (box.flash > 0) box.flash -= dt;
    if (box.open) {
      box.waitMs += dt * 1000;
      if (box.waitMs >= CONFIG.boxWaitMs) {
        box.open = false;
        box.waitMs = 0;
      }
      continue;
    }
    box.x += speed * dt;
    for (let i = 3; i < CONFIG.processingSlots.length; i++) {
      const bit = 1 << i;
      if (getProcessingLevel(i) > 0 && box.x >= CONFIG.processingSlots[i].x) {
        box.contents.forEach(item => { item.processing |= bit; });
      }
    }
    if (box.x >= MACHINE_TRIGGER_X) sellBox(box);
  }
}

/* ---------- 自动投喂 / 维护费 ---------- */
function updateAutoPipe(kind, dt) {
  const rate = kind === 'feed' ? state.feedPipeRate : state.waterPipeRate;
  const accumKey = kind === 'feed' ? 'feedPipeAccum' : 'waterPipeAccum';
  if (!(rate > 0)) { state[accumKey] = 0; return; }
  const cap = kind === 'feed' ? getFeedCap() : getWaterCap();
  const stock = kind === 'feed' ? state.feed : state.water;
  if (stock >= cap) { state[accumKey] = 0; return; }
  const unitCost = getPipeAutoUnitCost(kind);
  if (state.coins + 1e-9 < unitCost) { state[accumKey] = 0; return; }
  let accum = (Number(state[accumKey]) || 0) + rate * dt;
  const maxByCap = Math.max(0, cap - stock);
  const maxByCoins = Math.floor((state.coins + 1e-9) / unitCost);
  const units = Math.min(Math.floor(accum), maxByCap, maxByCoins);
  if (units <= 0) { state[accumKey] = Math.min(accum, 2); return; }
  accum -= units;
  if (kind === 'feed') state.feed += units; else state.water += units;
  state.coins = roundMoney(state.coins - units * unitCost);
  state[accumKey] = Math.min(accum, 2);
  pushFloat('+' + units + (kind === 'feed' ? '🌾' : '💧'), kind === 'feed' ? 0.17 : 0.83, 0.7, '#2F6B62', 14);
  const t = nowMs();
  if (t - lastPipeSoundAt > 1000) {
    lastPipeSoundAt = t;
    Sound.play(kind === 'feed' ? 'feed' : 'water');
  }
}

function updateAmbienceUpkeep(dt) {
  const rate = getAmbienceUpkeepRate();
  if (rate <= 0) { upkeepAccum = 0; return; }
  upkeepAccum += rate * dt;
  if (upkeepAccum < 0.01) return;
  const pay = Math.floor(upkeepAccum * 100) / 100;
  if (state.coins >= pay) {
    state.coins = Math.max(0, state.coins - pay);
    upkeepAccum -= pay;
    return;
  }
  state.coins = 0;
  upkeepAccum = 0;
  const hadMusic = state.musicOn;
  const hadLight = state.lightOn;
  state.musicOn = false;
  state.lightOn = false;
  if (hadMusic) Music.stop();
  if (hadMusic || hadLight) {
    showToast('金币不足，' + (hadMusic && hadLight ? '音乐和灯光' : hadMusic ? '音乐' : '灯光') + '自动关闭了。', 'warn', 3000);
    Sound.play('error');
  }
}

/* ---------- 里程碑 ---------- */
const MILESTONES = [
  { id: 'eggs100', icon: '🥚', name: '初出茅庐', desc: '累计产出 150 枚蛋', reward: 60, done: s => s.totalEggs >= 150, progress: s => Math.min(150, Math.floor(s.totalEggs)) + ' / 150' },
  { id: 'eggs500', icon: '🧺', name: '百蛋小亨', desc: '累计产出 500 枚蛋', reward: 200, done: s => s.totalEggs >= 500, progress: s => Math.min(500, Math.floor(s.totalEggs)) + ' / 500' },
  { id: 'eggs2000', icon: '🐔', name: '千蛋传奇', desc: '累计产出 1,500 枚蛋', reward: 500, done: s => s.totalEggs >= 1500, progress: s => Math.min(1500, Math.floor(s.totalEggs)) + ' / 1,500' },
  { id: 'eggs10000', icon: '🏆', name: '万蛋之王', desc: '累计产出 5,000 枚蛋', reward: 1500, done: s => s.totalEggs >= 5000, progress: s => Math.min(5000, Math.floor(s.totalEggs)) + ' / 5,000' },
  { id: 'hens20', icon: '🐓', name: '鸡丁兴旺', desc: '拥有 10 只母鸡', reward: 300, done: s => s.hens >= 10, progress: s => Math.min(10, s.hens) + ' / 10' },
  { id: 'price10', icon: '💰', name: '蛋价大师', desc: '收购价达到 8 金币/枚', reward: 400, done: s => getEggPrice() >= 8, progress: s => Math.min(8, Math.floor(getEggPrice())) + ' / 8' },
  { id: 'golden15', icon: '✨', name: '金蛋猎人', desc: '金蛋概率达到 10%', reward: 500, done: s => getGoldenChance() >= 0.10, progress: s => Math.min(10, Math.round(getGoldenChance() * 100)) + '% / 10%' },
  { id: 'process8', icon: '🧪', name: '加工达人', desc: '加工站总等级达到 8', reward: 800, done: s => (s.processingLevels || []).reduce((a, b) => a + b, 0) >= 8, progress: s => Math.min(8, (s.processingLevels || []).reduce((a, b) => a + b, 0)) + ' / 8' },
  { id: 'auto2', icon: '⚙️', name: '自动化工坊', desc: '传送带与管道都升到 Lv.2', reward: 600, done: s => s.topBeltLevel >= 2 && s.bottomBeltLevel >= 2 && s.feedPipeLevel >= 2 && s.waterPipeLevel >= 2, progress: null },
  { id: 'light5', icon: '💡', name: '灯火通明', desc: '暖光灯升到 Lv.5', reward: 400, done: s => s.lightLevel >= 5, progress: s => Math.min(5, s.lightLevel) + ' / 5' },
  { id: 'music5', icon: '🎵', name: '音乐之家', desc: '留声机升到 Lv.5', reward: 400, done: s => s.musicLevel >= 5, progress: s => Math.min(5, s.musicLevel) + ' / 5' },
  { id: 'life10', icon: '🛋️', name: '收藏初成', desc: '收藏 10 件生活物品', reward: 800, done: s => getLifeOwnedCount() >= 10, progress: s => Math.min(10, getLifeOwnedCount()) + ' / 10' },
  { id: 'life50', icon: '🏡', name: '生活家', desc: '生活品质达到 50 点', reward: 1200, done: s => getLifePoints() >= 50, progress: s => Math.min(50, getLifePoints()) + ' / 50' },
  { id: 'stage2', icon: '🏘️', name: '农场新星', desc: '升级到中级农场', reward: 2000, done: s => getFarmStage() >= 1, progress: null },
  { id: 'rich100k', icon: '👑', name: '大富翁', desc: '一次持有 100,000 金币', reward: 5000, done: s => s.coins >= 100000, progress: s => Math.min(100000, Math.floor(s.coins)) + ' / 100,000' }
];
let milestoneCheckAt = 0;
function checkMilestones() {
  if (!state || !Array.isArray(state.milestones)) return;
  const now = nowMs();
  if (now - milestoneCheckAt < 500) return;
  milestoneCheckAt = now;
  let any = false;
  for (const m of MILESTONES) {
    if (state.milestones.indexOf(m.id) >= 0) continue;
    if (!m.done(state)) continue;
    state.milestones.push(m.id);
    state.coins = roundMoney(state.coins + m.reward);
    addDiary('达成里程碑「' + m.name + '」', '🏆');
    showToast('🏆 达成里程碑「' + m.name + '」+ ' + fmt(m.reward) + ' 金币', 'gold', 3800);
    Sound.play('upgrade');
    addSparkles(0.5, 0.3, '#FFD56B', 16);
    any = true;
  }
  if (any) saveGame(true);
}

/* ---------- 渐进开放：阶段导演 ---------- */
let unlockCard = null;
let stageSnoozeUntil = 0;

function unlockStageFeatures(stage) {
  if (!stage || !state) return;
  if (!Array.isArray(state.featureUnlocks)) state.featureUnlocks = [];
  if (!Array.isArray(state.stageAnnounced)) state.stageAnnounced = [];
  getStageFeatures(stage).forEach((k) => {
    if (state.featureUnlocks.indexOf(k) < 0) state.featureUnlocks.push(k);
  });
  if (state.stageAnnounced.indexOf(stage.id) < 0) state.stageAnnounced.push(stage.id);
  state.unlockSeen = state.featureUnlocks.slice();
}

function syncMetaUnlocks() {
  if (!state) return;
  let changed = false;
  if (!Array.isArray(state.featureUnlocks)) state.featureUnlocks = [];
  (CONFIG.progression.meta || []).forEach((m) => {
    if (!isStageDone(m.after)) return;
    (m.features || []).forEach((k) => {
      if (state.featureUnlocks.indexOf(k) < 0) {
        state.featureUnlocks.push(k);
        changed = true;
      }
    });
  });
  if (changed) {
    state.unlockSeen = state.featureUnlocks.slice();
    saveGame(true);
  }
}

function completeStage(stage, silent) {
  if (!stage || !state) return;
  if (!Array.isArray(state.stageDone)) state.stageDone = [];
  if (state.stageDone.indexOf(stage.id) < 0) state.stageDone.push(stage.id);
  if (stage.id === 'golden') flushPendingGoldenEggs();
  if (unlockCard && unlockCard.stageId === stage.id) unlockCard = null;
  stageSnoozeUntil = nowMs() + 20000;
  state.unlockSeen = (state.featureUnlocks || []).slice();
  syncMetaUnlocks();
  saveGame(true);
  if (!silent) { Sound.play('upgrade'); Platform.haptic('light'); }
}

function announceStage(stage) {
  if (!stage || !state) return;
  unlockStageFeatures(stage);
  addDiary('解锁了' + stage.title, '🔓');
  const instant = stage.action === 'auto' || stage.action === 'openOrders' || stage.action === 'openHome' || stage.action === 'openDaily';
  if (instant) {
    if (!Array.isArray(state.stageDone)) state.stageDone = [];
    if (state.stageDone.indexOf(stage.id) < 0) state.stageDone.push(stage.id);
    if (stage.id === 'golden') flushPendingGoldenEggs();
    if (stage.id === 'life') state.incidentCooldownMs = Math.min(state.incidentCooldownMs || 20000, 20000);
    if (stage.id === 'daily') {
      state.dailyCollected = 0;
      state.dailySold = 0;
      state.dailyUpgrades = 0;
      state.dailyClaimed = [false, false, false];
      state.dailyChestClaimed = false;
    }
    syncMetaUnlocks();
  }
  saveGame(true);
  if (stage.action === 'auto') {
    stageSnoozeUntil = nowMs() + 20000;
    showToast('✨ 解锁「' + stage.title + '」', 'success', 2400);
    Sound.play('upgrade');
    Platform.haptic('medium');
    return;
  }
  unlockCard = { stageId: stage.id, born: nowMs() };
  Sound.play('upgrade');
  Platform.haptic('medium');
}

function autoCompleteBuiltStages() {
  if (!state) return;
  (CONFIG.progression.stages || []).forEach((s) => {
    if (!isStageAnnounced(s.id) || isStageDone(s.id)) return;
    if (s.action === 'auto') { completeStage(s, true); return; }
    if (s.id === 'orders' || s.id === 'daily') return;
    if (s.id === 'life') {
      if (state.lifeEntered) completeStage(s, true);
      return;
    }
    if (isStageBuilt(s)) completeStage(s, true);
  });
}

function updateStageDirector() {
  if (!state || offlineSimActive || !isTutorialDone()) return;
  if (typeof viewAnim !== 'undefined' && viewAnim > 0.001) return;
  if (typeof photoMode !== 'undefined' && photoMode) return;
  syncMetaUnlocks();
  autoCompleteBuiltStages();
  if (unlockCard || uiDrawer || uiPopover || uiAlert) return;
  if (nowMs() < stageSnoozeUntil) return;
  const stage = getNextEligibleStage();
  if (stage) announceStage(stage);
}
function dismissUnlockCard() {
  unlockCard = null;
  stageSnoozeUntil = nowMs() + 20000;
}
function updateUnlockCard() {
  if (!unlockCard) return;
  const stage = getStageConfig(unlockCard.stageId);
  if (!stage) { unlockCard = null; return; }
  if (stage.build && isStageBuilt(stage)) completeStage(stage, true);
}

/* ---------- 每日清单 / 村民订单 / 第一枚金蛋 ---------- */
const DAILY_TASKS = [
  { id: 'collect', icon: '🥚', title: '收取 15 枚蛋', target: 15, reward: 15, get: s => s.dailyCollected || 0 },
  { id: 'sell', icon: '🧺', title: '卖出 15 枚蛋', target: 15, reward: 15, get: s => s.dailySold || 0 },
  { id: 'upgrade', icon: '⚙️', title: '升级 2 次设施', target: 2, reward: 20, get: s => s.dailyUpgrades || 0 }
];
function getDailyDoneCount() {
  let n = 0;
  DAILY_TASKS.forEach((task) => { if ((state.dailyClaimed || [])[DAILY_TASKS.indexOf(task)]) n++; });
  return n;
}
function isDailyChestReady() {
  return (state.dailyClaimed || []).every(Boolean) && !state.dailyChestClaimed;
}

const ORDER_CUSTOMERS = [
  { name: '镇上面包房', icon: '🥖', line: '开张第一炉面包，想用你的新鲜鸡蛋。', minRep: 0 },
  { name: '村口餐馆', icon: '🍳', line: '今天的煎蛋卖得特别快，再来一批。', minRep: 0 },
  { name: '邻居家', icon: '🏠', line: '想给家里孩子做一碗鸡蛋羹。', minRep: 0 },
  { name: '山间民宿', icon: '🏡', line: '客人们想吃一顿农场早餐。', minRep: 8 },
  { name: '周末集市', icon: '🧺', line: '集市摊位需要一篮漂亮的鸡蛋。', minRep: 15 },
  { name: '学校食堂', icon: '🍚', line: '给孩子们加一道蒸蛋吧。', minRep: 25 }
];
function createOrder(seq, excludeNames) {
  const n = Math.max(0, Math.floor(Number(seq) || 0));
  const all = ORDER_CUSTOMERS.filter(c => (Number(state.reputation) || 0) >= c.minRep);
  const filtered = Array.isArray(excludeNames) && excludeNames.length
    ? all.filter(c => excludeNames.indexOf(c.name) < 0)
    : all;
  const pool = filtered.length ? filtered : all;
  const customer = pool[n % Math.max(1, pool.length)] || ORDER_CUSTOMERS[0];
  const goldenUnlocked = isGoldenUnlocked();
  const processingUnlocked = (state.processingLevels || []).some(v => v > 0);
  let type = 'sell';
  let target = 10 + n * 4;
  if (goldenUnlocked && n % 3 === 2) { type = 'golden'; target = 1 + Math.floor(n / 6); }
  else if (processingUnlocked && n % 3 === 1) { type = 'processed'; target = 8 + n * 2; }
  const price = getEggPrice();
  let rewardCoins = Math.round(target * price * (type === 'golden' ? CONFIG.goldenMultiplier : 1) * 1.6) + 20;
  if (type === 'processed') rewardCoins = Math.round(target * price * 1.8) + 30;
  const rewardGolden = goldenUnlocked && n % 4 === 3 ? 1 : 0;
  return {
    key: 'order-' + n, customer: customer.name, icon: customer.icon, line: customer.line,
    type, target, progress: 0, rewardCoins, rewardGolden
  };
}
function getPrimaryOrder() {
  if (!state || !Array.isArray(state.orders)) return null;
  const list = state.orders.filter(o => o && !o.done);
  if (!list.length) return null;
  return list.slice().sort((a, b) => (b.progress / Math.max(1, b.target)) - (a.progress / Math.max(1, a.target)))[0];
}
function ensureOrders() {
  if (!state || !isFeatureUnlocked('orders')) return;
  if (!Array.isArray(state.orders)) state.orders = [];
  const slots = (state.ordersDone || 0) > 0 ? CONFIG.orderSlots : 1;
  if (state.orders.length >= slots) return;
  if (nowMs() < (Number(state.nextOrderAt) || 0)) return;
  while (state.orders.length < slots) {
    const seq = Number(state.orderSeq) || 0;
    state.orderSeq = seq + 1;
    const exclude = state.orders.map(o => o.customer);
    state.orders.push(createOrder(seq, exclude));
  }
  state.nextOrderAt = nowMs() + 4000;
}
function recordSale(count, goldenCount, processedCount) {
  if (!state) return;
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const g = Math.max(0, Math.floor(Number(goldenCount) || 0));
  const p = Math.max(0, Math.floor(Number(processedCount) || 0));
  state.statsEggsSold = (state.statsEggsSold || 0) + n;
  state.statsGoldenSold = (state.statsGoldenSold || 0) + g;
  state.statsProcessedSold = (state.statsProcessedSold || 0) + p;
  state.dailySold = (state.dailySold || 0) + n;
  if (!Array.isArray(state.orders)) state.orders = [];
  const completed = [];
  state.orders.forEach((order) => {
    if (!order || order.done) return;
    if (order.type === 'sell') order.progress += n;
    else if (order.type === 'golden') order.progress += g;
    else order.progress += p;
    if (order.progress >= order.target) completed.push(order);
  });
  completed.forEach(completeOrder);
  if (completed.length) state.nextOrderAt = nowMs() + 2500;
}
function completeOrder(order) {
  if (!order || order.done) return;
  order.done = true;
  state.orders = (state.orders || []).filter(o => o !== order);
  state.coins = roundMoney(state.coins + Math.max(0, order.rewardCoins || 0));
  if (order.rewardGolden > 0) grantGoldenOrDefer(order.rewardGolden);
  state.ordersDone = (state.ordersDone || 0) + 1;
  state.nextOrderAt = nowMs() + 3000;
  const oldLevel = getReputationLevel();
  state.reputation = (state.reputation || 0) + 1;
  const newLevel = getReputationLevel();
  addSparkles(0.5, 0.52, '#FFD56B', 16);
  showToast('📦 ' + order.customer + '的订单完成！+' + fmt(order.rewardCoins) + ' 金币'
    + (order.rewardGolden ? ' · 金蛋 ×' + order.rewardGolden : ''), 'gold', 3600);
  addDiary('完成了' + order.customer + '的订单', '📦');
  if (newLevel > oldLevel) {
    showToast('⭐ 口碑升到 Lv.' + newLevel + '「' + CONFIG.reputationNames[newLevel] + '」 · 蛋价永久 +'
      + (newLevel * CONFIG.reputationBonusPerLevel) + '%', 'gold', 3600);
    addDiary('口碑升到「' + CONFIG.reputationNames[newLevel] + '」', '⭐');
  }
  Sound.play('gold');
  Platform.haptic('medium');
  saveGame(true);
}
let storyGoldenMomentLeft = 0;
function spawnStoryGoldenEgg() {
  if (!state || state.storyGoldenDone) return;
  const hen = chickens.find(c => c.kind === 'hen');
  const x = hen ? clamp(hen.x, FLOOR_X_MIN, FLOOR_X_MAX) : 0.5;
  createEgg({
    zone: 'floor', x, golden: true, valueMult: 1,
    drop: { fromY: hen ? hen.y - 0.16 : 0.6 }
  });
  state.totalEggs += 1;
  state.storyGoldenDone = true;
  state.openingGiftPending = true;
  storyGoldenMomentLeft = 2200;
  addDiary('咕咕下了第一枚金蛋', '✨');
  addSparkles(x, UPPER_EGG_LINE, '#FFD56B', 20);
  Sound.play('gold');
  pushFloat('✨ 第一枚金蛋！', x, UPPER_EGG_LINE - 0.06, '#B8861D', 18);
  showToast('✨ 咕咕下了第一枚金蛋！收下它，再去领开张礼。', 'gold', 4200);
  saveGame(true);
}

/* ---------- 守卫小狗：建成后在院子里溜达 ---------- */
let dogState = 'home';   // home | walk | pause | back
let dogX = 0.435;
let dogY = 0.79;
let dogTimer = 3;
let dogWalk = null;
let dogFace = 1;

function updateDog(dt) {
  if (state.guardLevel <= 0) {
    dogState = 'home';
    dogWalk = null;
    return;
  }
  dogTimer -= dt;
  if (dogWalk) {
    dogWalk.t += dt;
    const k = clamp(dogWalk.t / dogWalk.dur, 0, 1);
    const ease = k * k * (3 - 2 * k);
    dogX = dogWalk.fromX + (dogWalk.toX - dogWalk.fromX) * ease;
    dogY = dogWalk.fromY + (dogWalk.toY - dogWalk.fromY) * ease;
    if (k >= 1) {
      dogWalk = null;
      if (dogState === 'walk') {
        dogState = 'pause';
        dogTimer = 1.2 + Math.random() * 2.2;
      } else {
        dogState = 'home';
        dogTimer = 4 + Math.random() * 5;
      }
    }
    return;
  }
  if (dogState === 'home' && dogTimer <= 0) {
    // 出门溜达：在鸡舍两侧的空地挑个位置（避开狗窝本身）
    dogState = 'walk';
    const left = Math.random() < 0.5;
    const tx = left ? 0.26 + Math.random() * 0.10 : 0.50 + Math.random() * 0.12;
    const ty = 0.72 + Math.random() * 0.10;
    dogFace = tx > dogX ? 1 : -1;
    const dist = Math.hypot(tx - dogX, ty - dogY);
    dogWalk = { fromX: dogX, fromY: dogY, toX: tx, toY: ty, t: 0, dur: clamp(dist * 2.6, 0.6, 2.4) };
    return;
  }
  if (dogState === 'pause' && dogTimer <= 0) {
    // 溜达够了，回窝
    dogState = 'back';
    dogFace = dogX > 0.435 ? -1 : 1;
    const dist = Math.hypot(0.435 - dogX, 0.79 - dogY);
    dogWalk = { fromX: dogX, fromY: dogY, toX: 0.435, toY: 0.79, t: 0, dur: clamp(dist * 2.6, 0.6, 2.4) };
  }
}

/* ---------- 世界 ---------- */
function formatClock() {
  const t = Math.floor(state.minuteOfDay) % 1440;
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
function getMinutesToDawn() {
  const now = state.minuteOfDay;
  const end = CONFIG.nightEndHour * 60;
  if (now < end) return end - now;
  return 1440 - now + end;
}
function nextIncidentDelay() {
  return CONFIG.incidentMinDelay + Math.random() * (CONFIG.incidentMaxDelay - CONFIG.incidentMinDelay);
}
function rollForecast() {
  const pool = CONFIG.weatherBySeason[getSeasonIndex()] || CONFIG.weatherBySeason[0];
  state.forecastWeatherKey = pool[Math.floor(Math.random() * pool.length)];
  state.forecastMarketFactor = Math.round((CONFIG.marketFactorMin + Math.random() * (CONFIG.marketFactorMax - CONFIG.marketFactorMin)) * 100) / 100;
}
function ensureForecast() {
  if (!state) return;
  if (!CONFIG.weathers[state.forecastWeatherKey]) rollForecast();
}
function rollDailyWorld() {
  const pool = CONFIG.weatherBySeason[getSeasonIndex()] || CONFIG.weatherBySeason[0];
  // 昨天的“明日预报”就是今天的天气：预报是可信的，不是装饰
  if (CONFIG.weathers[state.forecastWeatherKey]) {
    state.weatherKey = state.forecastWeatherKey;
    state.marketFactor = Number(state.forecastMarketFactor) || 1;
  } else {
    state.weatherKey = pool[Math.floor(Math.random() * pool.length)];
    state.marketFactor = Math.round((CONFIG.marketFactorMin + Math.random() * (CONFIG.marketFactorMax - CONFIG.marketFactorMin)) * 100) / 100;
  }
  rollForecast();
  showToast(getSeason().icon + ' ' + getSeason().name + ' · 第 ' + state.dayNumber + ' 天｜'
    + getWeather().icon + ' ' + getWeather().name + '，行情 ×' + getEnvironmentPriceModifier().toFixed(2), 'info', 4200);
  // 只在天气足够特别时写日记，避免每 5 分钟一条把故事刷走
  if (!offlineSimActive && ['thunder', 'typhoon', 'snow', 'freeze', 'coldSnap'].indexOf(state.weatherKey) >= 0) {
    addDiary('第 ' + state.dayNumber + ' 天，' + getWeather().name + '，行情 ×' + getEnvironmentPriceModifier().toFixed(2), getWeather().icon);
  }
  saveGame(true);
}
let sceneEvent = null;
function showSceneEvent(type, text, duration, x, y) {
  sceneEvent = {
    type, text, x: x == null ? 0.5 : x, y: y == null ? 0.55 : y,
    born: nowMs(), until: nowMs() + (duration || 3200)
  };
}
function beginIncident(incident) {
  state.activeIncident = {
    key: incident.key, name: incident.name, icon: incident.icon,
    production: incident.production, price: incident.price,
    duration: incident.duration, desc: incident.desc,
    remainingMs: incident.duration
  };
  if (incident.key === 'boom') showSceneEvent('boom', '集市热潮！', 4000, 0.50, 0.42);
  else if (incident.key === 'storm') showSceneEvent('storm', '暴雨来了！', 3500, 0.50, 0.38);
  else if (incident.key === 'blackout') showSceneEvent('blackout', '鸡舍停电！', 3200, 0.50, 0.50);
  else if (incident.key === 'tourists') showSceneEvent('tourists', '观光团来了！', 4000, 0.62, 0.58);
  showToast(incident.icon + ' ' + incident.name + '：' + incident.desc, 'warn', 3800);
}
function guardBlocks(animal) {
  if (getGuardBlockChance() <= 0) return false;
  if (Math.random() >= getGuardBlockChance()) return false;
  addDiary('狗狗拦住了' + animal + '，农场安然无恙', '🐶');
  showSceneEvent('dog', '狗狗拦住了' + animal + '！', 3000, 0.42, 0.72);
  showToast('🐶 狗狗拦住了' + animal + '，农场安然无恙！', 'success', 2800);
  Sound.play('bark');
  addSparkles(0.445, 0.72, '#F3C75B', 10);
  return true;
}
function triggerScriptedFox() {
  if (!state || state.foxSeen) return;
  state.foxSeen = true;
  state.incidentsSeen = (state.incidentsSeen || 0) + 1;
  showSceneEvent('fox', '狐狸来了！', 3500, 0.18, 0.62);
  const targets = eggs.filter(e => !e.removed && e.zone === 'warehouse');
  let stolen = Math.min(targets.length, 1 + Math.floor(Math.random() * 2));
  for (let i = 0; i < stolen; i++) {
    const pick = Math.floor(Math.random() * targets.length);
    const egg = targets.splice(pick, 1)[0];
    if (egg) removeEgg(egg);
  }
  if (stolen <= 0) {
    const lost = Math.min(state.feed, 8);
    state.feed = Math.max(0, state.feed - lost);
  }
  state.incidentCooldownMs = nextIncidentDelay();
  showToast('🦊 狐狸来过了！鸡蛋被偷走了一些……也许该养只狗了。', 'warn', 3600);
  addDiary('狐狸来偷蛋了，农场需要一只守卫', '🦊');
  Sound.play('error');
  Platform.haptic('medium');
  saveGame(true);
}
function triggerIncident() {
  if (!state || !isFeatureUnlocked('guard')) return;
  state.incidentsSeen = (state.incidentsSeen || 0) + 1;
  const pool = CONFIG.incidents;
  let total = pool.reduce((s, i) => s + i.weight, 0);
  let roll = Math.random() * total;
  let incident = pool[pool.length - 1];
  for (const item of pool) { roll -= item.weight; if (roll <= 0) { incident = item; break; } }
  if (incident.type === 'fox') {
    showSceneEvent('fox', '狐狸来了！', 3500, 0.18, 0.62);
    if (guardBlocks('狐狸')) {
      state.incidentCooldownMs = nextIncidentDelay();
      return;
    }
    const targets = eggs.filter(e => !e.removed && e.zone === 'warehouse');
    let stolen = Math.min(targets.length, 1 + Math.floor(Math.random() * 3));
    for (let i = 0; i < stolen; i++) {
      const pick = Math.floor(Math.random() * targets.length);
      const egg = targets.splice(pick, 1)[0];
      if (egg) removeEgg(egg);
    }
    if (stolen > 0) showToast('🦊 狐狸溜进仓库，偷走了 ' + stolen + ' 枚蛋！', 'warn', 3200);
    else {
      const lost = Math.min(state.feed, 12);
      state.feed = Math.max(0, state.feed - lost);
      showToast(lost > 0 ? '🦊 狐狸没找到蛋，顺手吃掉了 ' + lost + ' 份饲料！' : '🦊 狐狸来转了一圈，什么也没找到。', 'warn', 3000);
    }
    state.incidentCooldownMs = nextIncidentDelay();
    return;
  }
  if (incident.type === 'rats') {
    showSceneEvent('rat', '老鼠来偷粮！', 3200, 0.22, 0.78);
    if (guardBlocks('老鼠')) {
      state.incidentCooldownMs = nextIncidentDelay();
      return;
    }
    const lost = Math.min(state.feed, 10 + Math.floor(Math.random() * 11));
    state.feed = Math.max(0, state.feed - lost);
    showToast(lost > 0 ? '🐭 老鼠偷吃了 ' + lost + ' 份饲料！' : '🐭 老鼠在粮仓转了一圈。', 'warn', 3000);
    state.incidentCooldownMs = nextIncidentDelay();
    return;
  }
  beginIncident(incident);
}
function updateWorld(dt) {
  const timeScale = isNightLayBlocked() ? CONFIG.nightSleepTimeScale : 1;
  const minutesPerSec = 1440 / (CONFIG.dayLengthMs / 1000);
  state.minuteOfDay += dt * minutesPerSec * timeScale;
  while (state.minuteOfDay >= 1440) {
    state.minuteOfDay -= 1440;
    state.dayNumber += 1;
    rollDailyWorld();
  }
  if (state.activeIncident) {
    state.activeIncident.remainingMs -= dt * 1000;
    if (state.activeIncident.remainingMs <= 0) {
      const name = state.activeIncident.name;
      state.activeIncident = null;
      state.incidentCooldownMs = nextIncidentDelay();
      showToast('✅ ' + name + '结束了，农场恢复平静。', 'info', 2400);
    }
  } else {
    state.incidentCooldownMs -= dt * 1000;
    if (state.incidentCooldownMs <= 0) {
      // 离线模拟不触发随机事件，回来后重新计时
      if (offlineSimActive) state.incidentCooldownMs = nextIncidentDelay();
      else if (isFeatureUnlocked('guard')) triggerIncident();
      else if (isStageDone('life') && !state.foxSeen) triggerScriptedFox();
      else state.incidentCooldownMs = nextIncidentDelay();
    }
  }
  if (!isNightTime() && nightFastForward) nightFastForward = false;
}
function updateRoosterBreeding(dt) {
  if (state.roosters < 1) { state.roosterProgress = 0; return; }
  const interval = getRoosterInterval() / 1000;
  state.roosterProgress += dt;
  if (state.roosterProgress >= interval) {
    state.roosterProgress = 0;
    addHenFromBirth('rooster');
    saveGame(true);
  }
}
function updateIncubator(dt) {
  if (state.incubatorRemaining <= 0) return;
  state.incubatorRemaining -= dt * 1000;
  if (state.incubatorRemaining <= 0) {
    state.incubatorRemaining = 0;
    addHenFromBirth('incubator');
    saveGame(true);
  }
}

function updateEffects(dt) {
  const now = nowMs();
  floatTexts = floatTexts.filter(f => f.until > now);
  sparkles = sparkles.filter(s => {
    s.life += dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vy += 0.16 * dt;
    return s.life < s.max;
  });
  for (let i = 0; i < machineFlash.length; i++) if (machineFlash[i] > 0) machineFlash[i] -= dt;
  if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 2);
  if (sceneEvent && nowMs() > sceneEvent.until) sceneEvent = null;
}

function updateMachineAvailability() {
  // 仅为渲染层保留的轻量状态钩子
  if (!state) return;
  lastLevel = getFarmLevel();
}

function gameSimulation(dt) {
  if (!state) return;
  dt = Math.min(Math.max(dt, 0), 0.1);
  simulateMs(dt * 1000);
}
function simulateMs(dtMs) {
  const dt = dtMs / 1000;
  if (!offlineSimActive) state.playMs = (state.playMs || 0) + dtMs;
  updateWorld(dt);
  updateAmbienceUpkeep(dt);
  updateAutoPipe('feed', dt);
  updateAutoPipe('water', dt);
  updateChickens(dt);
  updateDog(dt);
  updateRoosterBreeding(dt);
  updateIncubator(dt);
  updateEggs(dt);
  updateBoxes(dt);
  updateEffects(dt);
  if (isFeatureUnlocked('milestones')) checkMilestones();
  updateStageDirector();
  updateUnlockCard();
  ensureDaily();
  ensureForecast();
  if (!offlineSimActive) {
    if (isFeatureUnlocked('orders')) ensureOrders();
    // 玩家如果提前做过某一步，教学自动跳过，不让他重复做
    if (state.tutorialStep === 2 && state.newbieHenDiscount <= 0) advanceTutorial(3);
    else if (state.tutorialStep === 3 && state.newbieFreeUpgrade <= 0) advanceTutorial(4);
  }
}
