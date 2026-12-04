/* =========================================================
   启动与主循环
   ========================================================= */
let lastFrameMs = 0;
let lastAutosaveMs = 0;
let appHidden = false;
let offlineCrate = null;

const FRIEND_BEST_KEY = 'gugu-friend-best-eggs';
let friendBestEggs = Number(Platform.storageGet(FRIEND_BEST_KEY)) || 0;
let friendUploading = false;
function syncFarmScore(force, cb) {
  if (!state || !Platform.uploadFarmScore) { cb && cb(false); return; }
  const eggs = state.totalEggs || 0;
  // 好友榜只记录“历史最好累计蛋”，没必要每次都写云存储
  if (eggs <= friendBestEggs) { cb && cb(true); return; }
  if (friendUploading) { cb && cb(false); return; }
  const doUpload = (cloudBest) => {
    // 先读一次自己云端的最高分，避免换设备后用低分覆盖高分
    if (isFinite(cloudBest) && cloudBest > friendBestEggs) {
      friendBestEggs = cloudBest;
      Platform.storageSet(FRIEND_BEST_KEY, String(cloudBest));
    }
    if (eggs <= friendBestEggs) { cb && cb(true); return; }
    if (friendUploading) { cb && cb(false); return; }
    friendUploading = true;
    Platform.uploadFarmScore({
      name: state.starterHenName || '咕咕',
      eggs,
      level: getFarmLevel(),
      stage: getFarmStage(),
      hens: state.hens || 0,
      rep: state.reputation || 0,
      life: getLifePoints(),
      updatedAt: nowMs()
    }, (ok) => {
      friendUploading = false;
      if (ok) {
        friendBestEggs = eggs;
        Platform.storageSet(FRIEND_BEST_KEY, String(eggs));
      }
      if (cb) cb(ok);
    });
  };
  if (Platform.getFarmScore) Platform.getFarmScore(doUpload);
  else doUpload(null);
}
function requestFriendBoard(force) {
  if (!Platform.hasOpenDataContext || !Platform.hasOpenDataContext()) return false;
  // sharedCanvas 的物理尺寸由主域设置，子域只按 dpr 画逻辑坐标。
  // 逻辑高度跟着好友榜卡片实际高度走，避免把 300px 的榜单塞进更矮的视图里。
  const L = getLayout();
  const boardW = 340;
  const boxW = Math.max(240, (L.drawerW || 356) - 32);
  const vpH = Math.max(180, (L.drawerH || 376) - 132);
  const boardH = Math.max(160, Math.round(boardW * vpH / boxW));
  const prepared = Platform.prepareFriendBoard(boardW, boardH, PixelRatio);
  if (!prepared) return false;
  return Platform.postToOpenData({
    type: 'show', w: boardW, h: boardH, dpr: prepared.dpr, contentTop: 0, force: !!force
  });
}

function seedStarterEggs() {
  if (!state || eggs.length) return;
  createEgg({ zone: 'floor', x: 0.28, valueMult: 1 });
  createEgg({ zone: 'floor', x: 0.72, valueMult: 1 });
}

/* 离线收益：前 8 小时全额，8-12 小时按 50% 结算；回来后会生成一个可点击的木箱 */
function runOfflineProgress() {
  if (!state || offlineSimActive) return;
  const now = Date.now();
  const last = Number(state.lastSeenAt) || 0;
  if (!last || now - last < CONFIG.offlineMinGapMs) {
    state.lastSeenAt = now;
    return;
  }
  const actualMs = Math.min(now - last, CONFIG.offlineMaxMs);
  const fullMs = Math.min(actualMs, CONFIG.offlineFullMs);
  const halfMs = Math.max(0, actualMs - fullMs) * CONFIG.offlineHalfFactor;
  const effectiveMs = fullMs + halfMs;
  const beforeCoins = state.coins;
  const beforeEggs = state.totalEggs;
  const beforeHens = state.hens;
  const beforeDay = state.dayNumber;
  const hadMusic = state.musicOn;
  const hadLight = state.lightOn;
  const keepSoundEnabled = Sound.enabled;
  offlineSimActive = true;
  Sound.setEnabled(false);
  try {
    let remaining = effectiveMs;
    while (remaining > 500) {
      simulateMs(Math.min(60000, remaining));
      remaining -= 60000;
    }
    if (remaining > 0) simulateMs(remaining);
  } finally {
    offlineSimActive = false;
    Sound.setEnabled(keepSoundEnabled);
  }
  // 清掉离线期间积累的临时表现（飘字 / 音效提示 / 蛋的飞行动画）
  toasts = [];
  floatTexts = [];
  sparkles = [];
  for (const egg of eggs) {
    egg.drop = null;
    if (egg.anim) { egg.anim = null; egg.busy = false; }
  }
  // 离线只推演产量，不让“5 分钟一天”的世界钟把玩家推到几十年后；
  // 回来时统一落在清晨，最多推进 3 天。
  const dayAdvance = Math.min(3, (actualMs >= 4 * 3600000 ? 1 : 0) + Math.floor(actualMs / (24 * 3600000)));
  state.dayNumber = beforeDay + dayAdvance;
  state.minuteOfDay = 8 * 60;
  const weatherPool = CONFIG.weatherBySeason[getSeasonIndex()] || CONFIG.weatherBySeason[0];
  state.weatherKey = weatherPool[Math.floor(Math.random() * weatherPool.length)];
  state.marketFactor = Math.round((CONFIG.marketFactorMin + Math.random() * (CONFIG.marketFactorMax - CONFIG.marketFactorMin)) * 100) / 100;
  rollForecast();
  let earned = Math.round(state.coins - beforeCoins);
  const laid = state.totalEggs - beforeEggs;
  const gainedHens = state.hens - beforeHens;
  // 夜间离开：狗狗守夜，回来时有一份晨间礼盒
  const leftHour = new Date(last).getHours();
  const goodnight = (leftHour >= 22 || leftHour < 6) && actualMs >= 3 * 3600000;
  if (goodnight && earned > 0) {
    const morningBonus = Math.max(10, Math.round(earned * 0.1));
    state.coins = roundMoney(state.coins + morningBonus);
    earned += morningBonus;
  }
  const hours = Math.floor(actualMs / 3600000);
  const mins = Math.max(1, Math.round((actualMs % 3600000) / 60000));
  const when = (hours > 0 ? hours + ' 小时 ' : '') + mins + ' 分钟';
  const hints = [];
  if (goodnight) hints.push('狗狗守了一夜，晨间礼盒 +10% 收益');
  if (gainedHens > 0) hints.push('鸡舍新添了 ' + gainedHens + ' 只母鸡');
  if (earned <= 0 && laid > 0) hints.push('鸡蛋还堆在地上：收蛋或建造传送带');
  if (floorEggCount() >= CONFIG.offlineFloorEggCap) hints.push('地面堆满了蛋：收蛋或建造上层传送带');
  if (state.feed < 1 || state.water < 1) hints.push('饲料/清水吃光了，记得补货');
  if ((hadMusic && !state.musicOn) || (hadLight && !state.lightOn)) hints.push('音乐/灯光因金币不足自动关闭');
  if (actualMs > CONFIG.offlineFullMs) hints.push('超过 8 小时的部分按 50% 结算');
  const surprises = ['coins', 'golden', 'feed', 'none'];
  const surprise = surprises[Math.floor(Math.random() * surprises.length)];
  if (offlineCrate) {
    offlineCrate.earned += earned;
    offlineCrate.laid += laid;
    offlineCrate.gainedHens += gainedHens;
    offlineCrate.hints = offlineCrate.hints.concat(hints);
    offlineCrate.goodnight = offlineCrate.goodnight || goodnight;
  } else {
    offlineCrate = {
      earned, laid, gainedHens,
      actualMs, effectiveMs, when, hints, goodnight,
      surprise,
      born: now
    };
  }
  state.lastSeenAt = now;
  saveGame(true);
  showToast('🪵 鸡舍门口有个木箱，去看看你不在时的收获。', 'gold', 3200);
}

function openOfflineCrate() {
  if (!offlineCrate) return;
  const crate = offlineCrate;
  offlineCrate = null;
  let surpriseText = '';
  let displayEarned = crate.earned;
  if (crate.surprise === 'coins') {
    const bonus = Math.max(20, Math.round(Math.max(0, crate.earned) * 0.1));
    state.coins = roundMoney(state.coins + bonus);
    displayEarned += bonus;
    surpriseText = '惊喜：额外 ' + fmt(bonus) + ' 金币';
  } else if (crate.surprise === 'golden') {
    grantGoldenOrDefer(1);
    surpriseText = isGoldenUnlocked() ? '惊喜：木箱里滚出一枚金蛋' : '惊喜：金蛋先存着，解锁后到账';
  } else if (crate.surprise === 'feed') {
    state.feed = getFeedCap();
    state.water = getWaterCap();
    surpriseText = '惊喜：食物罐和清水罐被装满了';
  } else {
    surpriseText = '木箱里还留着鸡群的余温';
  }
  addSparkles(0.5, 0.55, '#FFD56B', 18);
  Sound.play('gold');
  Platform.haptic('heavy');
  const alertCfg = {
    title: '木箱打开啦！',
    message: '你离开了 ' + crate.when + '，鸡群下了 ' + crate.laid + ' 枚蛋，'
      + (displayEarned >= 0 ? '共赚到 ' + fmt(displayEarned) + ' 金币。' : '期间维护支出了 ' + fmt(-displayEarned) + ' 金币。'),
    detail: [surpriseText].concat(crate.hints || []).join('；'),
    confirmLabel: '收下',
    confirmTone: 'green',
    hideCancel: true
  };
  const adUnit = CONFIG.rewardedAdUnitId;
  if (displayEarned > 0 && Platform.canRewardedAd && Platform.canRewardedAd(adUnit)) {
    alertCfg.hideCancel = false;
    alertCfg.cancelLabel = '看视频双倍';
    alertCfg.onCancel = () => {
      Platform.showRewardedAd(adUnit, (ok) => {
        if (ok) {
          state.coins = roundMoney(state.coins + displayEarned);
          addDiary('看视频领取了离线双倍奖励', '🎬');
          showToast('🎬 双倍离线收益到账 +' + fmt(displayEarned) + ' 金币', 'gold', 3200);
          Sound.play('gold');
          Platform.haptic('heavy');
          saveGame(true);
        } else {
          showToast('视频没有看完，奖励没有到账。', 'info', 2000);
        }
      });
    };
  }
  openAlert(alertCfg);
  saveGame(true);
}

/* 重新适配画布与横屏布局：切后台返回 / 分享返回 / 旋转设备 / 窗口变化后调用 */
function refreshScreen() {
  Platform.setupCanvas();
  LAYOUT = null;
  touchState = null;
  pressedId = '';
  visualNight = getNightAmount();
  closePopover();
  if (typeof uiDrawer !== 'undefined' && uiDrawer && uiDrawer.page === 'friends') {
    requestFriendBoard(true);
  }
}

function initGame() {
  Platform.setupCanvas();
  const hadSave = loadGame();
  Sound.setEnabled(!!state.soundOn);
  eggs = eggs || [];
  boxes = boxes || [];
  if (!hadSave) {
    state.bootCount = 1;
    seedStarterEggs();
    firstRunHintUntil = nowMs() + 12000;
    saveGame(true);
    // 首次打开由命名抽屉承担欢迎，避免两条提示叠在场景上
    if (state.nameConfirmed) showToast('🌱 欢迎来到咕咕农场', 'info', 2600);
  } else {
    state.bootCount = (state.bootCount || 1) + 1;
  }
  displayCoins = state.coins;
  lastCoinValue = state.coins;
  rebuildChickens();
  ensureDaily();
  if (!state.loginLastKey) state.loginLastKey = state.dailyKey || localDateKey();
  ensureForecast();
  if (!Array.isArray(state.featureUnlocks)) state.featureUnlocks = [];
  ['rooster', 'merge', 'topBelt', 'processing', 'bottomBelt', 'guard', 'life',
    'feedPipe', 'waterPipe', 'music', 'light', 'golden', 'orders'].forEach((key) => {
    if (isFacilityBuilt(key) && state.featureUnlocks.indexOf(key) < 0) state.featureUnlocks.push(key);
  });
  state.unlockSeen = state.featureUnlocks.slice();
  if (isFeatureUnlocked('orders')) {
    ensureOrders();
    // 存档恰好停在“订单达成但还没结算”的瞬间：补一次结算
    (state.orders || []).slice().forEach((o) => {
      if (o && o.progress >= o.target) completeOrder(o);
    });
  }
  if (hadSave) runOfflineProgress();
  syncFarmScore(true);
  if (state.soundOn && state.musicOn && state.musicLevel > 0) Music.start(state.musicLevel);
  visualNight = getNightAmount();
  visualSeason = getSeasonIndex();
  initInput();
  Platform.onHide(() => {
    appHidden = true;
    Music.stop();
    saveGame(true);
  });
  Platform.onShow(() => {
    // 重新进入小程序 / 从分享页返回 / 后台期间旋转过设备时，
    // 窗口尺寸可能已经变化：重算画布与横屏布局并立即补一帧，避免画面拉伸错位
    appHidden = false;
    refreshScreen();
    lastFrameMs = nowMs();
    if (state.musicOn && state.soundOn && state.musicLevel > 0) Music.start(state.musicLevel);
    // 微信里经常是“切后台”而不是真正退出：回来时也补算离线收益
    if (booted) {
      runOfflineProgress();
      renderGame(nowMs() / 1000);
    }
  });
  Platform.onResize(() => {
    if (!booted) return;
    refreshScreen();
    renderGame(nowMs() / 1000);
  });
  lastFrameMs = nowMs();
  lastAutosaveMs = nowMs();
  booted = true;
  if (!state.nameConfirmed) openNameDrawer();

  // 调试接口：便于浏览器预览与微信开发者工具自动化检查
  const debugApi = {
    get state() { return state; },
    get eggs() { return eggs; },
    get boxes() { return boxes; },
    get chickens() { return chickens; },
    get view() { return viewAnim; },
    get viewTarget() { return viewTarget; },
    get drawer() { return uiDrawer; },
    get popover() { return uiPopover; },
    get alert() { return uiAlert; },
    get layout() { return LAYOUT; },
    get uiHits() { return UI_HITS; },
    get sceneHits() { return SCENE_HITS; },
    get drawerHits() { return DRAWER_HITS; },
    get popoverHits() { return POPOVER_HITS; },
    get alertHits() { return ALERT_HITS; },
    get toasts() { return toasts; },
    get tutorialStep() { return state && state.tutorialStep; },
    get order() { return getPrimaryOrder(); },
    get orders() { return state ? state.orders : []; },
    get unlockCard() { return unlockCard; },
    get stage() { return getNextCoreStage(); },
    get pendingStage() { return getPendingBuildStage(); },
    get featureUnlocks() { return state ? state.featureUnlocks : []; },
    get progress() { return state && {
      playMs: state.playMs || 0, manualCollected: state.manualCollected || 0,
      manualSold: state.manualSold || 0, autoSold: state.autoSold || 0,
      feedRefills: state.feedRefills || 0, waterRefills: state.waterRefills || 0,
      stageDone: state.stageDone || [], stageAnnounced: state.stageAnnounced || []
    }; },
    get sceneVisibility() { return getSceneVisibility(); },
    get stageDebug() {
      if (!state) return null;
      const core = getNextCoreStage();
      const pending = getPendingBuildStage();
      return {
        core: core && core.id,
        prereq: core ? areStagePrereqsMet(core) : false,
        trigger: core ? meetsStageTrigger(core) : false,
        pending: pending && pending.id,
        snooze: Math.max(0, Math.round(stageSnoozeUntil - nowMs())),
        card: unlockCard && unlockCard.stageId,
        popover: !!uiPopover,
        drawer: uiDrawer && uiDrawer.page,
        alert: !!uiAlert,
        view: viewAnim,
        photo: !!photoMode
      };
    },
    get forecast() { return state && { weather: state.forecastWeatherKey, market: state.forecastMarketFactor }; },
    get sceneEvent() { return sceneEvent; },
    get homeInteraction() { return homeInteraction; },
    get photoMode() { return photoMode; },
    get hasOpenData() { return !!(Platform.hasOpenDataContext && Platform.hasOpenDataContext()); },
    get reputation() { return state && { points: state.reputation, level: getReputationLevel(), bonus: getReputationBonusPercent() }; },
    get honor() { return state && { hens: state.honorHens, bonus: getHonorBonusPercent() }; },
    get unlocked() {
      return {
        rooster: isUnlocked('rooster'), merge: isUnlocked('merge'), topBelt: isUnlocked('topBelt'),
        processing: isUnlocked('processing'), bottomBelt: isUnlocked('bottomBelt'),
        guard: isUnlocked('guard'), life: isUnlocked('life'),
        feedPipe: isFeatureUnlocked('feedPipe'), waterPipe: isFeatureUnlocked('waterPipe'),
        music: isFeatureUnlocked('music'), light: isFeatureUnlocked('light'),
        golden: isGoldenUnlocked(), orders: isFeatureUnlocked('orders'),
        daily: isFeatureUnlocked('daily')
      };
    },
    sharePostcard() { sharePostcard(); },
    enterPhoto() { enterPhotoMode(); },
    exitPhoto() { exitPhotoMode(); },
    savePhoto() { savePhoto(); },
    syncFarmScore(force) { syncFarmScore(force); },
    postcardDataUrl() {
      try { return buildPostcardCanvas().toDataURL('image/png'); } catch (err) { return ''; }
    },
    get daily() {
      return state && {
        key: state.dailyKey, collected: state.dailyCollected, sold: state.dailySold,
        upgrades: state.dailyUpgrades, claimed: state.dailyClaimed,
        chestClaimed: state.dailyChestClaimed
      };
    },
    get offlineCrate() { return offlineCrate; },
    openCrate() { openOfflineCrate(); },
    get drawerAnim() { return drawerAnim; },
    get sceneRects() { return SCENE_RECTS; },
    eggScreens() {
      return eggs.filter(e => !e.removed).map(e => {
        const p = getEggScreen(e);
        return { id: e.id, zone: e.zone, x: p.x, y: p.y, busy: !!e.busy };
      });
    },
    chickenScreens() {
      return chickens.map(c => {
        const p = getChickenScreen(c);
        return { id: c.id, kind: c.kind, x: p.x, y: p.y };
      });
    },
    tap(x, y) { handleGameTap({ x, y }); },
    drawerTap(x, y) {
      if (!uiDrawer) return false;
      const hit = hitTest(DRAWER_HITS, x, y);
      if (hit) { handleDrawerHit(hit); return true; }
      return false;
    },
    popoverTap(x, y) {
      if (!uiPopover) return false;
      const hit = hitTest(POPOVER_HITS, x, y);
      if (hit) { handlePopoverHit(hit); return true; }
      return false;
    },
    alertTap(x, y) {
      if (!uiAlert) return false;
      const hit = hitTest(ALERT_HITS, x, y);
      if (hit) { handleAlertHit(hit); return true; }
      return false;
    },
    popDismiss(x, y) {
      // 复现“点浮层外收起”的输入路径：关闭浮层 + 仅透传给场景物件
      dismissPopover();
      handleGameTap({ x, y }, { sceneOnly: true });
    },
    runOffline() { runOfflineProgress(); },
    refresh() { refreshScreen(); renderGame(nowMs() / 1000); },
    rebuild() { rebuildChickens(); },
    get canvasCreateCount() { return Platform.canvasCreateCount; },
    get music() { return Music.playing; },
    get config() { return CONFIG; },
    triggerIncident() { triggerIncident(); },
    step(ms) {
      // 确定性步进：按 16ms 切片推进 UI 动画 + 一次模拟 + 渲染，供自动化测试使用
      const n = Number(ms) || 1000;
      let left = n;
      while (left > 0) {
        const slice = Math.min(16, left);
        updateUIAnimations(slice);
        left -= slice;
      }
      simulateMs(n);
      renderGame(nowMs() / 1000);
    },
    scrollDrawer(delta) {
      if (!uiDrawer) return;
      uiDrawer.scroll = clamp((uiDrawer.scroll || 0) + (Number(delta) || 0), 0, uiDrawer.scrollMax || 0);
    },
    setTime(hour) {
      if (!state) return;
      state.minuteOfDay = clamp(Number(hour) || 0, 0, 23.99) * 60;
      saveGame(true);
    },
    setInset(left, right, top, bottom, capsuleLeft) {
      SafeLeft = Math.max(0, Number(left) || 0);
      SafeRight = Math.max(0, Number(right) || 0);
      SafeTop = Math.max(0, Number(top) || 0);
      SafeBottom = Math.max(0, Number(bottom) || 0);
      if (capsuleLeft) {
        CapsuleLeft = Number(capsuleLeft) || 0;
        CapsuleRect = {
          left: CapsuleLeft, right: CapsuleLeft + 87,
          top: SafeTop + 8, bottom: SafeTop + 40,
          width: 87, height: 32
        };
      } else {
        CapsuleLeft = 0;
        CapsuleRect = null;
      }
      LAYOUT = null;
    },
    goHome() { startViewTransition(1); },
    goFarm() { startViewTransition(0); },
    snapView(v) {
      viewAnim = clamp(Number(v) || 0, 0, 1);
      viewTarget = viewAnim;
    },
    openMenu: openMenuDrawer,
    closePopover() { closePopover(); },
    openPage(page, data, opts) { openDrawerPage(page, data || null, opts || {}); },
    closeDrawer,
    openAlert,
    openWorld: openWorldFromHud,
    grant(n) {
      if (!state) return;
      state.coins = roundMoney(state.coins + (Number(n) || 0));
      saveGame(true);
    },
    setTutorial(n) {
      if (!state) return;
      state.tutorialStep = clamp(Number(n) || 0, 0, 4);
      saveGame(true);
    },
    stageAction() { runStageAction(); },
    dismissStageCard() { dismissUnlockCard(); },
    skipStageSnooze() { stageSnoozeUntil = 0; },
    action(id) { runGameAction(id); },
    prestige() { doPrestige(); },
    setCounter(name, value) {
      if (!state) return;
      state[name] = Math.max(0, Math.floor(Number(value) || 0));
      saveGame(true);
    },
    setPlayMs(ms) {
      if (!state) return;
      state.playMs = Math.max(0, Number(ms) || 0);
      saveGame(true);
    },
    spawnEgg(zone, x, golden) {
      createEgg({ zone: zone === 'warehouse' ? 'warehouse' : 'floor', x: x == null ? 0.5 : x, golden: !!golden });
    },
    save() { return saveGame(true); }
  };
  if (typeof window !== 'undefined') window.__GUGU__ = debugApi;
  if (typeof GameGlobal !== 'undefined') GameGlobal.__GUGU__ = debugApi;
  requestAnimationFrame(frameLoop);
}

function frameLoop(ts) {
  if (!booted) return;
  const now = nowMs();
  if (!lastFrameMs) lastFrameMs = now;
  let dtMs = now - lastFrameMs;
  lastFrameMs = now;
  if (dtMs < 0) dtMs = 0;
  if (dtMs > 120) dtMs = 120;
  if (!appHidden && !photoMode) {
    simulateMs(dtMs);
    const targetNight = getNightAmount();
    visualNight += (targetNight - visualNight) * Math.min(1, dtMs / 380);
    visualSeason = getSeasonIndex();
    updateUIAnimations(dtMs);
    if (now - lastAutosaveMs > CONFIG.saveEveryMs) {
      lastAutosaveMs = now;
      saveGame();
    }
  }
  renderGame(photoMode ? photoTime : now / 1000);
  requestAnimationFrame(frameLoop);
}

initGame();
