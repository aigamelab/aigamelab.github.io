/* =========================================================
   触屏输入
   农场直接操作 + 右侧面板滚动 + 系统弹窗
   ========================================================= */
let touchState = null;

function pointerFromEvent(e, useChanged) {
  let t = e;
  if (useChanged && e.changedTouches && e.changedTouches.length) t = e.changedTouches[0];
  else if (e.touches && e.touches.length) t = e.touches[0];
  else if (e.changedTouches && e.changedTouches.length) t = e.changedTouches[0];
  const cx = t.clientX != null ? t.clientX : (t.pageX != null ? t.pageX : t.x || 0);
  const cy = t.clientY != null ? t.clientY : (t.pageY != null ? t.pageY : t.y || 0);
  return Platform.toDesign(cx, cy);
}

function onPointerStart(e) {
  if (!booted) return;
  if (state && state.soundOn) {
    Sound.ensure();
    Sound.setEnabled(true);
  }
  if (IsPortraitScreen) return;
  if (isViewMoving()) return;
  const p = pointerFromEvent(e, false);
  const now = nowMs();
  const chromeHit = hitTest(UI_HITS, p.x, p.y);
  touchState = {
    startX: p.x,
    startY: p.y,
    lastY: p.y,
    lastT: now,
    moved: false,
    mode: 'game',
    dir: null,
    vel: 0,
    scrollStart: 0,
    canScroll: false
  };
  if (uiAlert) {
    touchState.mode = 'alert';
    return;
  }
  if (chromeHit) {
    touchState.mode = 'chrome';
    touchState.hit = chromeHit;
    pressAt(chromeHit.id);
    return;
  }
  if (photoMode) {
    touchState.mode = 'photo';
    return;
  }
  // 好友榜的 sharedCanvas 内部滚动：不要触发整页滚动
  if (uiDrawer && uiDrawer.page === 'friends' && uiDrawer.friendBoard && deskInRect(p.x, p.y, uiDrawer.friendBoard)) {
    touchState.mode = 'friend-board';
    touchState.startY = p.y;
    touchState.lastFriendY = p.y;
    return;
  }
  if (uiPopover) {
    const r = uiPopover.rect;
    if (r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
      touchState.mode = 'popover';
      const hit = hitTest(POPOVER_HITS, p.x, p.y);
      if (hit) pressAt(hit.id);
    } else {
      touchState.mode = 'popover-dismiss';
    }
    return;
  }
  if (uiDrawer && drawerAnim > 0.35) {
    const L = LAYOUT;
    const inPanel = p.x >= L.drawerX && p.x <= L.drawerX + L.drawerW &&
      p.y >= L.drawerY && p.y <= L.drawerY + L.drawerH;
    if (inPanel) {
      touchState.mode = 'drawer';
      const vp = uiDrawer.viewport;
      touchState.canScroll = !!(vp && deskInRect(p.x, p.y, vp));
      touchState.scrollStart = uiDrawer.scroll || 0;
      const hit = hitTest(DRAWER_HITS, p.x, p.y);
      if (hit) pressAt(hit.id);
    } else {
      touchState.mode = 'dismiss';
    }
    return;
  }
}

function deskInRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function onPointerMove(e) {
  if (!touchState) return;
  const p = pointerFromEvent(e, false);
  const dx = p.x - touchState.startX;
  const dy = p.y - touchState.startY;
  if (Math.abs(dx) > 8 || Math.abs(dy) > 8) touchState.moved = true;
  const now = nowMs();
  const dt = Math.max(8, now - touchState.lastT);
  if (touchState.mode === 'drawer') {
    if (!touchState.dir && Math.hypot(dx, dy) > 8) {
      if (Math.abs(dy) > Math.abs(dx) * 1.15) touchState.dir = 'scroll';
      else if (dx > 0) touchState.dir = 'swipe';
    }
    if (touchState.dir === 'scroll' && touchState.canScroll && uiDrawer) {
      const max = uiDrawer.scrollMax || 0;
      uiDrawer.scroll = clamp(touchState.scrollStart - dy, 0, max);
      const v = (touchState.lastY - p.y) / dt;
      touchState.vel = touchState.vel * 0.6 + v * 0.4;
      drawerScrollVel = clamp(touchState.vel, -2.2, 2.2);
    }
  }
  if (touchState.mode === 'friend-board') {
    const delta = (touchState.lastFriendY == null ? p.y : touchState.lastFriendY) - p.y;
    touchState.lastFriendY = p.y;
    if (delta !== 0 && Platform.postToOpenData) {
      Platform.postToOpenData({ type: 'scroll', delta });
    }
  }
  touchState.lastY = p.y;
  touchState.lastT = now;
}

function onPointerEnd(e) {
  if (!touchState) return;
  const p = pointerFromEvent(e, true);
  const st = touchState;
  touchState = null;
  const dx = p.x - st.startX;
  const dy = p.y - st.startY;
  const dist = Math.hypot(dx, dy);

  if (st.mode === 'chrome') {
    if (!st.moved && dist <= 12) handleChromeHit(st.hit);
    return;
  }
  if (st.mode === 'photo') return;
  if (st.mode === 'friend-board') return;
  if (st.mode === 'alert') {
    if (!st.moved && dist <= 12 && uiAlert && !alertClosing && alertAnim > 0.5) {
      const hit = hitTest(ALERT_HITS, p.x, p.y);
      if (hit) handleAlertHit(hit);
    }
    return;
  }
  if (st.mode === 'dismiss') {
    if (!st.moved && dist <= 12) {
      closeDrawer();
      // 与浮层一致：收起抽屉时把点击透传给场景物件，点别的物件直接切换
      handleGameTap(p, { sceneOnly: true });
    }
    return;
  }
  if (st.mode === 'popover') {
    if (!st.moved && dist <= 10 && popoverAnim > 0.5) {
      const hit = hitTest(POPOVER_HITS, p.x, p.y);
      if (hit) handlePopoverHit(hit);
    }
    return;
  }
  if (st.mode === 'popover-dismiss') {
    if (!st.moved && dist <= 12) {
      dismissPopover();
      // 收起浮层时只把点击透传给场景物件（切换浮层），不透传给蛋和鸡，避免误收误卖
      handleGameTap(p, { sceneOnly: true });
    }
    return;
  }
  if (st.mode === 'drawer') {
    if (st.dir === 'swipe' && dx > 70) {
      drawerScrollVel = 0;
      closeDrawer();
      return;
    }
    if (st.moved || dist > 10) {
      if (st.dir === 'scroll' && Math.abs(drawerScrollVel) < 0.06) drawerScrollVel = 0;
      return;
    }
    if (drawerClosing || drawerAnim < 0.6) return;
    const hit = hitTest(DRAWER_HITS, p.x, p.y);
    if (hit) handleDrawerHit(hit);
    else if (uiDrawer) {
      // 点空白区域不关闭，保持可滚动
    }
    return;
  }

  // 农场
  if (st.moved || dist > 12) return;
  handleGameTap(p);
}

function handleChromeHit(hit) {
  if (!hit || !hit.meta) return;
  if (hit.meta.kind === 'hud') {
    const action = hit.meta.action;
    if (action === 'world') openWorldFromHud();
    else if (action === 'menu') openMenuDrawer();
    else if (action === 'daily') openDailyDrawer();
    else if (action === 'gift') openGiftDrawer();
    else if (action === 'orders') openOrdersDrawer();
    else if (action === 'dismissUnlock') dismissUnlockCard();
    else if (action === 'stageAction') runStageAction();
    else if (action === 'photoSave') savePhoto();
    else if (action === 'photoExit') exitPhotoMode();
    else if (action === 'goal') {
      const goal = getNextGoalInfo();
      if (goal && goal.kind === 'stage' && goal.stage) {
        if (isStageAnnounced(goal.stage.id)) {
          unlockCard = { stageId: goal.stage.id, born: nowMs() };
          stageSnoozeUntil = 0;
        } else {
          showToast('🎯 ' + goal.stage.title + ' · ' + getStageGoalText(goal.stage), 'info', 2400);
        }
      } else if (goal && goal.kind === 'order') openOrdersDrawer();
      else if (goal && goal.kind === 'daily') openDailyDrawer();
      else if (goal && goal.kind === 'milestone') openDrawerPage('milestones', null, {});
    }
    return;
  }
}

function handleGameTap(p, opts) {
  opts = opts || {};
  if (isViewMoving()) return;
  const uiHit = hitTest(UI_HITS, p.x, p.y);
  if (uiHit) { handleChromeHit(uiHit); return; }
  if (photoMode) return;
  const L = getLayout();
  if (p.y > L.tabTop) return;
  if (isHomeView()) { handleHomeTap(p); return; }
  const s = SCENE_RECTS.s;
  if (!s || p.x < 0 || p.x > DesignW) return;

  // 鸡蛋优先（收起浮层的透传不触发）
  if (!opts.sceneOnly) {
    const egg = getEggHit(p.x, p.y);
    if (egg) {
      const zone = egg.zone;
      tapEgg(egg);
      const step = state.tutorialStep || 0;
      if (zone === 'floor' && step === 0) advanceTutorial(1);
      else if (zone === 'warehouse' && step === 1) advanceTutorial(2);
      return;
    }
    // 打包箱
    const box = getBoxHit(p.x, p.y);
    if (box) {
      sellBox(box);
      Platform.haptic('light');
      Sound.play('coin');
      return;
    }
  }
  // 场景入口优先于鸡（鸡常站在食物罐和投喂机旁）
  const sceneHit = hitTest(SCENE_HITS, p.x, p.y);
  if (sceneHit && sceneHit.meta && sceneHit.meta.type === 'locked') {
    showUnlockToast(sceneHit.meta.key);
    return;
  }
  const priorityScene = sceneHit && sceneHit.meta && ['feed', 'water', 'feeder', 'gramophone', 'lamp', 'guard', 'coop', 'distantHome', 'offlineCrate'].indexOf(sceneHit.meta.type) >= 0;
  if (priorityScene) {
    Sound.play('tap');
    Platform.haptic('light');
    handleSceneEntrance(sceneHit.meta);
    return;
  }
  // 鸡
  if (!opts.sceneOnly) {
    const chicken = getChickenHit(p.x, p.y);
    if (chicken) {
      showChickenBubble(chicken, chicken.kind === 'rooster' ? '喔喔' : '咕咕', 900);
      Sound.play('cluck');
      Platform.haptic('light');
      const pen = SCENE_RECTS.pen;
      const play = L.play;
      if (pen) {
        const sx = (pen.x + chicken.x * pen.w - play.x) / Math.max(1, play.w);
        const sy = (pen.y + chicken.y * pen.h) / Math.max(1, s.h) - 0.03;
        pushFloat('♥', sx, sy, '#DF7059', 15);
        addSparkles(sx, sy, '#F3B5A7', 4);
      }
      return;
    }
  }
  // 场景物件
  if (sceneHit && sceneHit.meta) {
    const m = sceneHit.meta;
    Sound.play('tap');
    Platform.haptic('light');
    if (m.type === 'cat') {
      showToast('小猫在屋顶打盹，尾巴晃了晃，不想理你。', 'info', 2200);
      pushFloat('🐱', 0.5, 0.28, '#8A6A4A', 18);
      return;
    }
    if (m.type === 'coop') {
      openPopover('coop', null, SCENE_RECTS.barn);
      return;
    }
    if (m.type === 'machine') {
      if (!isUnlocked('processing')) { showUnlockToast('processing'); return; }
      openPopover('machine', { index: m.index }, SCENE_RECTS.machines[m.index]);
      return;
    }
    if (m.type === 'topBelt') {
      if (!isUnlocked('topBelt')) { showUnlockToast('topBelt'); return; }
      // 锚点指向右端建造点，浮层尖角对着玩家点击的位置
      const anchor = SCENE_RECTS.topBelt;
      openPopover('belt', { kind: 'top' }, { x: anchor.x + anchor.w - 30, y: anchor.y, w: 20, h: anchor.h });
      return;
    }
    if (m.type === 'bottomBelt') {
      if (!isUnlocked('bottomBelt')) { showUnlockToast('bottomBelt'); return; }
      const anchor = SCENE_RECTS.bottomBelt;
      openPopover('belt', { kind: 'bottom' }, { x: anchor.x + anchor.w - 30, y: anchor.y, w: 20, h: anchor.h });
      return;
    }
    if (m.type === 'seller') {
      openPopover('seller', null, SCENE_RECTS.seller);
      return;
    }
  }
}

function handleSceneEntrance(m) {
  if (!m) return;
  if (m.type === 'offlineCrate') { openOfflineCrate(); return; }
  if (m.type === 'feed') { refillFeed(); return; }
  if (m.type === 'water') { refillWater(); return; }
  if (m.type === 'feeder') {
    openPopover('feeder', { kind: m.pipe }, m.pipe === 'water' ? SCENE_RECTS.waterMachine : SCENE_RECTS.feedMachine);
    return;
  }
  if (m.type === 'gramophone') { openPopover('ambience', { kind: 'music' }, SCENE_RECTS.gramophone); return; }
  if (m.type === 'lamp') { openPopover('ambience', { kind: 'light' }, SCENE_RECTS.lamp); return; }
  if (m.type === 'guard') {
    if (!isUnlocked('guard')) { showUnlockToast('guard'); return; }
    openPopover('guard', null, SCENE_RECTS.dogHouse);
    return;
  }
  if (m.type === 'coop') { openPopover('coop', null, SCENE_RECTS.barn); return; }
  if (m.type === 'distantHome') {
    if (isFeatureUnlocked('life')) { startViewTransition(1); return; }
    const target = 300;
    openAlert({
      title: '农场梦想',
      message: '累计产蛋 ' + Math.min(state.totalEggs || 0, target) + ' / ' + target + ' 枚 · 第 ' + state.dayNumber + ' / 2 天。',
      detail: '第 2 天且累计 200 枚蛋后，就能推镜进入农庄生活，收藏房子、座驾和家具。',
      confirmLabel: '知道了',
      hideCancel: true
    });
    return;
  }
}

function handleHomeTap(p) {
  const hit = hitTest(SCENE_HITS, p.x, p.y);
  if (!hit || !hit.meta) return;
  const m = hit.meta;
  Sound.play('tap');
  Platform.haptic('light');
  if (m.type === 'homeHouse') { triggerHomeInteraction('house'); openPopover('life', { index: 0 }, SCENE_RECTS.house); }
  else if (m.type === 'homeCar') { triggerHomeInteraction('car'); openPopover('life', { index: 1 }, SCENE_RECTS.car); }
  else if (m.type === 'homeRv') { triggerHomeInteraction('rv'); openPopover('life', { index: 2 }, SCENE_RECTS.rv); }
  else if (m.type === 'homePatio') { triggerHomeInteraction('patio'); openPopover('life', { index: 3 }, SCENE_RECTS.patio); }
  else if (m.type === 'homeShelf') { triggerHomeInteraction('shelf'); openPopover('life', { index: 4 }, SCENE_RECTS.shelf); }
  else if (m.type === 'homeStage') openPopover('stage', null, SCENE_RECTS.sign);
  else if (m.type === 'homeGate') startViewTransition(0);
}

/* =========================================================
   行为分发
   ========================================================= */
function runGameAction(id) {
  if (!id) return;
  Sound.ensure();
  if (id === 'buyHen') buyHen();
  else if (id === 'hatch') buyEgg();
  else if (id === 'buyRooster') buyRooster();
  else if (id === 'merge') mergeHens();
  else if (id === 'golden') upgradeGolden();
  else if (id === 'refillFeed') refillFeed();
  else if (id === 'upgradeFeed') upgradeFeed();
  else if (id === 'upgradeFeedPipe') upgradeFeedPipe();
  else if (id === 'rateFeedDown') adjustPipeRate('feed', -1);
  else if (id === 'rateFeedUp') adjustPipeRate('feed', 1);
  else if (id === 'refillWater') refillWater();
  else if (id === 'upgradeWater') upgradeWater();
  else if (id === 'upgradeWaterPipe') upgradeWaterPipe();
  else if (id === 'rateWaterDown') adjustPipeRate('water', -1);
  else if (id === 'rateWaterUp') adjustPipeRate('water', 1);
  else if (id === 'upgradeTopBelt') upgradeTopBelt();
  else if (id === 'upgradeBottomBelt') upgradeBottomBelt();
  else if (id === 'upgradeEggPrice') upgradeEggPrice();
  else if (id === 'toggleMusic') toggleAmbience('music');
  else if (id === 'upgradeMusic') upgradeAmbience('music');
  else if (id === 'toggleLight') toggleAmbience('light');
  else if (id === 'upgradeLight') upgradeAmbience('light');
  else if (id === 'upgradeGuard') upgradeGuard();
  else if (id === 'lifeBuy') buyLifeItem(lifeCat);
  else if (id === 'toggleSound') toggleSound();
  else if (id === 'share') Platform.share();
  else if (id === 'sharePostcard') sharePostcard();
  else if (id === 'photoMode') enterPhotoMode();
  else if (id === 'friendsRefresh') {
    showToast('正在刷新好友榜…', 'info', 1600);
    requestFriendBoard(true);
    syncFarmScore(true, () => {
      if (uiDrawer && uiDrawer.page === 'friends') requestFriendBoard(true);
    });
  }
  else if (id === 'loginClaim') claimLoginReward();
  else if (id === 'reset') openAlert('reset');
  else if (id === 'prestige') openAlert('prestige');
  else if (id.indexOf('pickName') === 0) pickStarterName(Number(id.slice(8)));
  else if (id === 'giftHens') chooseOpeningGift('hens');
  else if (id === 'giftCoins') chooseOpeningGift('coins');
  else if (id === 'giftGolden') chooseOpeningGift('golden');
  else if (id === 'dailyChest') claimDailyChest();
  else if (id.indexOf('daily') === 0) claimDailyTask(Number(id.slice(5)));
  else if (id.indexOf('machine') === 0) upgradeProcessing(Number(id.slice(7)));
  else if (id.indexOf('decor:') === 0) {
    const parts = id.split(':');
    applyDecor(parts[1], Number(parts[2]));
  }
  saveGame();
}

function initInput() {
  Platform.onTouch('start', onPointerStart);
  Platform.onTouch('move', onPointerMove);
  Platform.onTouch('end', onPointerEnd);
  Platform.onTouch('cancel', () => { touchState = null; });
}
