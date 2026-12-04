/* =========================================================
   物件旁小浮层 + 右侧检查器 + 系统弹窗
   高频操作（升级 / 开关 / 补货）在物件旁的小浮层里完成；
   需要浏览列表的详情页才从右侧滑出。
   ========================================================= */
let DRAWER_HITS = [];
let ALERT_HITS = [];
let POPOVER_HITS = [];
let uiDrawer = null;
let drawerAnim = 0;
let drawerClosing = false;
let drawerScrollVel = 0;
let uiPopover = null;
let popoverAnim = 0;
let popoverClosed = null;
let uiAlert = null;
let alertAnim = 0;
let alertClosing = false;
let lifeCat = 0;

const ROW_H = 52;
const LIFE_ROW_H = 48;

const ROW_TONES = {
  green: { bg: '#E8F3EC', fg: '#377A57' },
  gold: { bg: '#FBF2DC', fg: '#8E6A12' },
  coral: { bg: '#FBEDE8', fg: '#B2543F' },
  blue: { bg: '#E9F4F8', fg: '#316E85' },
  violet: { bg: '#F0EEF9', fg: '#57509A' },
  gray: { bg: '#F1F0EC', fg: '#6E6E73' },
  red: { bg: '#FBECEA', fg: '#D64B40' }
};

/* =========================================================
   开关 / 导航
   ========================================================= */
function resetDrawerState() {
  uiDrawer = null;
  drawerAnim = 0;
  drawerClosing = false;
  drawerScrollVel = 0;
  uiPopover = null;
  popoverAnim = 0;
  popoverClosed = null;
  POPOVER_HITS = [];
  uiAlert = null;
  alertAnim = 0;
  alertClosing = false;
  lifeCat = 0;
}

/* =========================================================
   场景小浮层：贴着物件弹出，快速升级 / 开关 / 补货
   ========================================================= */
function popoverKey(page, data) {
  data = data || {};
  return page + ':' + (data.kind || '') + ':' + (data.index != null ? data.index : '');
}
function openPopover(page, data, anchor) {
  if (!anchor) return;
  const nextData = data || {};
  if (page === 'ambience' && !isFeatureUnlocked('music') && !isFeatureUnlocked('light')) return;
  if (page === 'ambience' && nextData.kind && !isFeatureUnlocked(nextData.kind)) return;
  if (page === 'guard' && !isFeatureUnlocked('guard')) return;
  if (page === 'machine' && !isFeatureUnlocked('processing' + (nextData.index || 0))) return;
  if (page === 'belt' && !isFeatureUnlocked(nextData.kind === 'bottom' ? 'bottomBelt' : 'topBelt')) return;
  if (page === 'life' && !isFeatureUnlocked('life')) return;
  const key = popoverKey(page, nextData);
  // 点浮层外会先关闭再透传这次点击；如果点的还是同一个物件，就当作“收起”
  if (popoverClosed && popoverClosed.key === key && nowMs() - popoverClosed.at < 320) {
    popoverClosed = null;
    return;
  }
  if (uiDrawer) {
    uiDrawer = null;
    drawerAnim = 0;
    drawerClosing = false;
    drawerScrollVel = 0;
  }
  uiPopover = {
    page,
    data: nextData,
    anchor: { x: anchor.x, y: anchor.y, w: anchor.w, h: anchor.h },
    rect: null,
    born: nowMs()
  };
  if (page === 'life') lifeCat = clamp(Number(nextData.index) || 0, 0, CONFIG.lifeCategories.length - 1);
  popoverAnim = 0;
  Sound.play('tap');
  Platform.haptic('light');
}
function closePopover() {
  if (!uiPopover) return;
  uiPopover = null;
  popoverAnim = 0;
  POPOVER_HITS = [];
}
function dismissPopover() {
  // 点浮层外收起：记录“刚关过”，短时间内再点同一物件视为收起（toggle 行为）
  if (!uiPopover) return;
  popoverClosed = { key: popoverKey(uiPopover.page, uiPopover.data), at: nowMs() };
  closePopover();
}

function openDrawerPage(page, data, opts) {
  opts = opts || {};
  // 命名是强引导：没起名之前不让其他页面把它顶掉
  if (uiDrawer && uiDrawer.page === 'name' && state && !state.nameConfirmed && page !== 'name') return;
  const pageFeature = {
    world: 'world', daily: 'daily', orders: 'orders', login: 'login',
    decor: 'decor', friends: 'friends', diary: 'diary', legacy: 'legacy',
    milestones: 'milestones', lifecat: 'life', stage: 'life'
  };
  if (page === 'gift') return;
  if (pageFeature[page] && !isFeatureUnlocked(pageFeature[page])) return;
  closePopover();
  const wasOpen = !!uiDrawer && drawerAnim > 0.25 && !drawerClosing;
  drawerScrollVel = 0;
  uiDrawer = {
    page,
    data: data || {},
    returnPage: opts.returnPage !== undefined ? opts.returnPage : null,
    scroll: wasOpen && !opts.reset ? (uiDrawer.scroll || 0) : 0,
    scrollMax: 0,
    viewport: null,
    born: nowMs()
  };
  if (opts.reset) uiDrawer.scroll = 0;
  if (page === 'lifecat' && uiDrawer.data && uiDrawer.data.index != null) {
    lifeCat = clamp(Number(uiDrawer.data.index) || 0, 0, CONFIG.lifeCategories.length - 1);
  }
  if (page === 'friends') {
    // 先立刻展示现有好友榜，避免等云存储写入时白屏
    requestFriendBoard(true);
    // 如果有新纪录，再上传并刷新一次，让自己那行更新
    if ((state.totalEggs || 0) > friendBestEggs) {
      syncFarmScore(true, () => {
        if (uiDrawer && uiDrawer.page === 'friends') requestFriendBoard(true);
      });
    }
  }
  drawerClosing = false;
  if (!wasOpen) {
    drawerAnim = Math.max(0.001, drawerAnim);
    Sound.play('sheet');
    Platform.haptic('light');
  } else {
    Sound.play('tap');
  }
}

function closeDrawer() {
  if (!uiDrawer || drawerClosing) return;
  if (uiDrawer.page === 'name' && state && !state.nameConfirmed) {
    // 直接关闭命名页 = 接受默认名，不让新玩家卡住
    state.starterHenName = '咕咕';
    state.nameConfirmed = true;
    saveGame(true);
  }
  if (uiDrawer.page === 'friends' && Platform.postToOpenData) {
    Platform.postToOpenData({ type: 'hide' });
  }
  drawerClosing = true;
  Sound.play('click');
  Platform.haptic('light');
}
function resetDrawerForPage(page) {
  openDrawerPage(page, null, { reset: true, returnPage: null });
}
function openMenuDrawer() {
  openDrawerPage('settings', null, { returnPage: null });
}

function openWorldFromHud() {
  const fromSettings = uiDrawer && uiDrawer.page === 'settings';
  openDrawerPage('world', null, {
    returnPage: fromSettings ? 'settings' : null,
    reset: !uiDrawer
  });
}

function handleDrawerNav(nav, row) {
  const fromSettings = uiDrawer && uiDrawer.page === 'settings';
  if (nav === 'world') {
    openDrawerPage('world', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'daily') {
    openDrawerPage('daily', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'orders') {
    openDrawerPage('orders', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'diary') {
    openDrawerPage('diary', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'legacy') {
    openDrawerPage('legacy', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'login') {
    openDrawerPage('login', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'decor') {
    openDrawerPage('decor', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'friends') {
    openDrawerPage('friends', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'milestones') {
    openDrawerPage('milestones', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  } else if (nav === 'help') {
    openDrawerPage('help', null, {
      returnPage: fromSettings ? 'settings' : null,
      reset: true
    });
  }
}

function updateOverlayAnimations(dt) {
  if (uiDrawer) {
    if (drawerClosing) {
      drawerAnim -= dt / 0.22;
      if (drawerAnim <= 0) {
        uiDrawer = null;
        drawerClosing = false;
        drawerAnim = 0;
        drawerScrollVel = 0;
      }
    } else {
      drawerAnim += dt / 0.30;
      if (drawerAnim > 1) drawerAnim = 1;
    }
    // 滚动惯性
    if (uiDrawer && Math.abs(drawerScrollVel) > 0.003) {
      uiDrawer.scroll = clamp(uiDrawer.scroll + drawerScrollVel * dt * 1000, 0, uiDrawer.scrollMax || 0);
      drawerScrollVel *= Math.pow(0.90, dt * 60);
      if (Math.abs(drawerScrollVel) <= 0.003) drawerScrollVel = 0;
    }
  } else {
    drawerAnim = 0;
    drawerScrollVel = 0;
  }
  if (uiPopover) {
    popoverAnim = Math.min(1, popoverAnim + dt / 0.16);
  } else {
    popoverAnim = 0;
  }
  if (uiAlert) {
    if (alertClosing) {
      alertAnim -= dt / 0.18;
      if (alertAnim <= 0) {
        const kind = uiAlert.kind;
        const confirmed = uiAlert.confirmed === true;
        const onConfirm = typeof uiAlert.onConfirm === 'function' ? uiAlert.onConfirm : null;
        const onCancel = typeof uiAlert.onCancel === 'function' ? uiAlert.onCancel : null;
        uiAlert = null;
        alertClosing = false;
        alertAnim = 0;
        if (confirmed) {
          if (kind === 'prestige') doPrestige();
          else if (kind === 'reset') doReset();
          else if (onConfirm) onConfirm();
        } else if (onCancel) {
          onCancel();
        }
      }
    } else {
      alertAnim += dt / 0.24;
      if (alertAnim > 1) alertAnim = 1;
    }
  } else {
    alertAnim = 0;
    alertClosing = false;
  }
}

/* =========================================================
   面板框架
   ========================================================= */
function getDrawerMeta(page, data) {
  const lv = getFarmLevel();
  if (page === 'settings') return { title: '菜单', sub: '声音、帮助与存档' };
  if (page === 'coop') return { title: '鸡舍', sub: 'Lv.' + lv + ' · ' + state.hens + ' 只母鸡 · ' + (isNightLayBlocked() ? '休息中' : getFlockEggsPerMinute() + ' 枚/分') };
  if (page === 'machine') {
    const slot = CONFIG.processingSlots[data.index || 0];
    const level = getProcessingLevel(data.index || 0);
    return { title: slot.name, sub: level > 0 ? 'Lv.' + level + ' · 每枚蛋 +' + (level * slot.bonusPerLevel) + '%' : '尚未安装 · 提升蛋价' };
  }
  if (page === 'belt') {
    const top = data.kind !== 'bottom';
    const level = top ? state.topBeltLevel : state.bottomBeltLevel;
    return { title: top ? '上层传送带' : '下层传送带', sub: level > 0 ? 'Lv.' + level + ' · 自动运转中' : '未建造 · 让鸡蛋自己跑起来' };
  }
  if (page === 'seller') return { title: '卖蛋机', sub: '收购价 ' + fmtPrice(getEggPrice()) + ' 金币/枚' };
  if (page === 'feeding') return { title: '自动投喂', sub: '把补料与补水交给管道' };
  if (page === 'ambience') {
    const music = (data.kind || 'music') === 'music';
    const level = music ? state.musicLevel : state.lightLevel;
    return { title: music ? '留声机' : '暖光灯', sub: level > 0 ? 'Lv.' + level + ' · ' + ((music ? state.musicOn : state.lightOn) ? '运行中' : '已关闭') : '未建造' };
  }
  if (page === 'lifecat') {
    const idx = clamp(Number(data.index) || 0, 0, CONFIG.lifeCategories.length - 1);
    const cat = CONFIG.lifeCategories[idx];
    return { title: cat.name, sub: '已收藏 ' + getLifeLevel(idx) + '/' + cat.items.length + ' · 蛋价 +' + getLifeBonusPercent() + '%' };
  }
  if (page === 'stage') return { title: '农场阶段', sub: getFarmStageConfig().name + ' · 金币 ' + fmt(state.coins) };
  if (page === 'world') return { title: '天气与行情', sub: '四季、集市与突发事件' };
  if (page === 'milestones') {
    const doneCount = (state.milestones || []).length;
    return { title: '里程碑', sub: '已完成 ' + doneCount + '/' + MILESTONES.length + ' · 达成即得金币奖励' };
  }
  if (page === 'help') return { title: '怎么玩', sub: '一分钟上手' };
  if (page === 'name') return { title: '给咕咕起个名字', sub: '点一个名字就好，不用打字' };
  if (page === 'gift') return { title: '开张礼', sub: '选一份起步礼物，只此一次' };
  if (page === 'daily') return { title: '今日清单', sub: '完成 3 件小事 · 每天 0 点刷新' };
  if (page === 'diary') return { title: '农场日记', sub: '记下你和小镇一起走过的日子' };
  if (page === 'legacy') return { title: '传承与名册', sub: '荣誉母鸡、老农场明信片和鸡舍名册' };
  if (page === 'login') return { title: '7 天签到', sub: state.loginClaimed ? '今天已签到 · 明天再来' : '今天还有一份礼物' };
  if (page === 'decor') return { title: '农场布置', sub: '栅栏、小路、鸡舍屋顶和灯光颜色' };
  if (page === 'friends') return {
    title: '好友农场榜',
    sub: (Platform.hasOpenDataContext && Platform.hasOpenDataContext())
      ? '我的农场 ' + fmt(state.totalEggs) + ' 蛋 · 上下滑动好友榜'
      : '浏览器预览只能看到自己的农场'
  };
  if (page === 'orders') {
    const o = getPrimaryOrder();
    return {
      title: '村民订单',
      sub: o
        ? '口碑 Lv.' + getReputationLevel() + ' · 订单 ' + (state.orders || []).length + '/' + CONFIG.orderSlots
        : '订单板准备中 · 下一位客人马上到'
    };
  }
  return { title: '咕咕农场', sub: '' };
}

function drawDrawerOverlay(t) {
  if (!uiDrawer) return;
  const ctx = GameCtx;
  const L = LAYOUT;
  const a = clamp(drawerAnim, 0, 1);
  const ease = 1 - Math.pow(1 - a, 3);
  const dx = (1 - ease) * (L.drawerW + 26);
  const x = L.drawerX + dx;
  const y = L.drawerY;
  const w = L.drawerW;
  const h = L.drawerH;
  const meta = getDrawerMeta(uiDrawer.page, uiDrawer.data);
  const capsuleGuard = (CapsuleRect && CapsuleRect.right > x && CapsuleRect.top < y + 62) ? 84 : 0;

  ctx.save();
  ctx.globalAlpha = a;
  withShadow(ctx, 'rgba(22,32,26,.26)', 30, -6, 10, () => {
    fillRR(ctx, x, y, w, h, 24, '#FAF9F5');
  });
  // 顶部柔光
  fillRR(ctx, x + 1, y + 1, w - 2, 74, 23, linear(ctx, x, y, x, y + 74, [[0, 'rgba(255,255,255,.7)'], [1, 'rgba(255,255,255,0)']]));

  // 标题
  const back = !!uiDrawer.returnPage;
  const btnX = x + 14;
  const btnY = y + 12;
  const btnS = 32;
  fillRR(ctx, btnX, btnY, btnS, btnS, 10, 'rgba(0,0,0,.045)');
  const btnId = 'drawer-head-btn';
  if (isPressed(btnId)) fillRR(ctx, btnX, btnY, btnS, btnS, 10, 'rgba(0,0,0,.06)');
  if (back) {
    ctx.save();
    ctx.translate(btnX + btnS / 2, btnY + btnS / 2);
    ctx.rotate(Math.PI);
    drawIcon(ctx, 'chevron', 0, 0, 16, THEME.ink2, 2);
    ctx.restore();
  } else {
    drawIcon(ctx, 'close', btnX + btnS / 2, btnY + btnS / 2, 13, THEME.ink2, 1.9);
  }
  addHit(DRAWER_HITS, btnId, btnX - 2, btnY - 2, btnS + 4, btnS + 4, {
    kind: 'nav',
    action: back ? 'back' : 'close'
  });

  const titleX = x + 56;
  const titleMax = Math.max(80, w - 56 - 16 - capsuleGuard);
  text(ctx, meta.title, titleX, y + 23, 19, THEME.ink, 600, 'left', null, titleMax);
  text(ctx, meta.sub, titleX, y + 42, 11.5, THEME.ink2, 500, 'left', null, titleMax);
  line(ctx, x + 16, y + 58.5, x + w - 16, y + 58.5, 'rgba(28,28,30,.07)', 1);

  const box = {
    x: x + 16,
    y: y + 66,
    w: w - 32,
    h: h - 66 - 12
  };
  if (uiDrawer.page === 'settings') drawSettingsPage(ctx, box);
  else if (uiDrawer.page === 'coop') drawCoopPage(ctx, box);
  else if (uiDrawer.page === 'machine') drawMachinePage(ctx, box, uiDrawer.data);
  else if (uiDrawer.page === 'belt') drawBeltPage(ctx, box, uiDrawer.data);
  else if (uiDrawer.page === 'seller') drawSellerPage(ctx, box);
  else if (uiDrawer.page === 'feeding') drawFeedingPage(ctx, box, uiDrawer.data);
  else if (uiDrawer.page === 'ambience') drawAmbiencePage(ctx, box, uiDrawer.data);
  else if (uiDrawer.page === 'lifecat') drawLifeCategoryPage(ctx, box, uiDrawer.data);
  else if (uiDrawer.page === 'stage') drawStagePage(ctx, box);
  else if (uiDrawer.page === 'world') drawWorldPage(ctx, box);
  else if (uiDrawer.page === 'milestones') drawMilestonesPage(ctx, box);
  else if (uiDrawer.page === 'help') drawHelpPage(ctx, box);
  else if (uiDrawer.page === 'name') drawNamePage(ctx, box);
  else if (uiDrawer.page === 'gift') drawGiftPage(ctx, box);
  else if (uiDrawer.page === 'daily') drawDailyPage(ctx, box);
  else if (uiDrawer.page === 'orders') drawOrdersPage(ctx, box);
  else if (uiDrawer.page === 'diary') drawDiaryPage(ctx, box);
  else if (uiDrawer.page === 'legacy') drawLegacyPage(ctx, box);
  else if (uiDrawer.page === 'login') drawLoginPage(ctx, box);
  else if (uiDrawer.page === 'decor') drawDecorPage(ctx, box);
  else if (uiDrawer.page === 'friends') drawFriendsPage(ctx, box);
  ctx.restore();
}

/* =========================================================
   场景小浮层：贴着道具弹出，点击外部关闭
   ========================================================= */
function getPopoverWidth() {
  return Math.min(252, Math.max(214, DesignW * 0.30));
}
function getPopoverSize(page) {
  const w = getPopoverWidth();
  switch (page) {
    case 'feeder': return { w, h: 214 };
    case 'ambience': return { w, h: 174 };
    case 'guard': return { w, h: 156 };
    case 'machine': return { w, h: 164 };
    case 'belt': return { w, h: 138 };
    case 'seller': return { w, h: 142 };
    case 'coop': return { w, h: 180 };
    case 'life': return { w, h: 146 };
    case 'stage': return { w, h: 150 };
    default: return { w, h: 120 };
  }
}
function drawPopoverOverlay(t) {
  POPOVER_HITS = [];
  if (!uiPopover) return;
  const ctx = GameCtx;
  const L = LAYOUT;
  const ease = 1 - Math.pow(1 - clamp(popoverAnim, 0, 1), 3);
  const size = getPopoverSize(uiPopover.page);
  const w = size.w;
  const h = size.h;
  const anchor = uiPopover.anchor;
  const margin = 8;
  const topLimit = L.top + L.headerH + 6;
  const maxY = L.tabTop - margin - h;
  const acx = anchor.x + anchor.w / 2;
  const tall = anchor.h > 64;
  let side = 'above';
  if (acx < DesignW * 0.30 || tall) side = 'right';
  else if (acx > DesignW * 0.70) side = 'left';
  let x = 0;
  let y = 0;
  if (side === 'right') {
    x = anchor.x + anchor.w + 14;
    y = anchor.y + anchor.h / 2 - h / 2;
    if (x + w > DesignW - SafeRight - margin) {
      const lx = anchor.x - w - 14;
      if (lx >= SafeLeft + margin) { side = 'left'; x = lx; }
      else side = 'above';
    }
  } else if (side === 'left') {
    x = anchor.x - w - 14;
    y = anchor.y + anchor.h / 2 - h / 2;
    if (x < SafeLeft + margin) {
      const rx = anchor.x + anchor.w + 14;
      if (rx + w <= DesignW - SafeRight - margin) { side = 'right'; x = rx; }
      else side = 'above';
    }
  }
  if (side === 'above' || side === 'below') {
    x = acx - w / 2;
    y = anchor.y - h - 15;
    side = 'above';
    if (y < topLimit) {
      side = 'below';
      y = anchor.y + anchor.h + 15;
    }
  }
  x = clamp(x, SafeLeft + margin, Math.max(SafeLeft + margin, DesignW - SafeRight - margin - w));
  y = clamp(y, Math.min(topLimit, maxY), Math.max(topLimit, maxY));
  let px;
  let py;
  if (side === 'above') { px = clamp(acx, x + 22, x + w - 22); py = y + h; }
  else if (side === 'below') { px = clamp(acx, x + 22, x + w - 22); py = y; }
  else if (side === 'right') { px = x; py = clamp(anchor.y + anchor.h / 2, y + 22, y + h - 22); }
  else { px = x + w; py = clamp(anchor.y + anchor.h / 2, y + 22, y + h - 22); }
  uiPopover.rect = { x, y, w, h };
  ctx.save();
  ctx.globalAlpha = ease;
  const sc = 0.90 + 0.10 * ease;
  ctx.translate(px, py);
  ctx.scale(sc, sc);
  ctx.translate(-px, -py);
  withShadow(ctx, 'rgba(24,34,28,.24)', 22, 0, 8, () => {
    fillRR(ctx, x, y, w, h, 16, 'rgba(255,252,246,.99)');
  });
  // 指向物件的小尖角
  ctx.fillStyle = 'rgba(255,252,246,.99)';
  ctx.beginPath();
  if (side === 'above') { ctx.moveTo(px - 8, y + h); ctx.lineTo(px + 8, y + h); ctx.lineTo(px, y + h + 9); }
  else if (side === 'below') { ctx.moveTo(px - 8, y); ctx.lineTo(px + 8, y); ctx.lineTo(px, y - 9); }
  else if (side === 'right') { ctx.moveTo(x, py - 8); ctx.lineTo(x, py + 8); ctx.lineTo(x - 9, py); }
  else { ctx.moveTo(x + w, py - 8); ctx.lineTo(x + w, py + 8); ctx.lineTo(x + w + 9, py); }
  ctx.closePath();
  ctx.fill();
  drawPopoverContent(ctx, uiPopover.page, uiPopover.data, x, y, w, h, t);
  ctx.restore();
}
function popoverHeader(ctx, x, y, w, face, title, sub, tone) {
  const pad = 12;
  fillRR(ctx, x + pad, y + 11, 32, 32, 10, tone.bg);
  if (typeof face === 'string' && face.length <= 3) drawEmoji(ctx, face, x + pad + 16, y + 27.5, 17);
  else drawIcon(ctx, face, x + pad + 16, y + 27, 17, tone.fg, 1.8);
  text(ctx, fitText(ctx, title, w - 88, 13.5, 600), x + pad + 40, y + 22, 13.5, THEME.ink, 600);
  text(ctx, fitText(ctx, sub, w - 88, 9.8, 500), x + pad + 40, y + 38, 9.8, THEME.ink2, 500);
}
function popoverButton(ctx, x, y, w, h, label, action, opts) {
  opts = opts || {};
  const disabled = !!opts.disabled;
  const pressed = isPressed('pop:' + action);
  ctx.save();
  if (disabled) ctx.globalAlpha = 0.55;
  const bg = opts.soft
    ? (disabled ? 'rgba(0,0,0,.04)' : 'rgba(55,122,87,.10)')
    : (disabled ? '#E7E4DD' : THEME.green);
  const fg = opts.soft
    ? (disabled ? THEME.ink3 : THEME.green)
    : (disabled ? THEME.ink2 : '#FFFFFF');
  fillRR(ctx, x, y, w, h, 10, bg);
  if (pressed && !disabled) fillRR(ctx, x, y, w, h, 10, 'rgba(0,0,0,.05)');
  text(ctx, label, x + w / 2, y + h / 2 + 0.5, 10.8, fg, 600, 'center', null, w - 10);
  ctx.restore();
  if (!disabled) addHit(POPOVER_HITS, 'pop:' + action, x, y, w, h, { kind: 'action', action });
}
function popoverStepper(ctx, x, cy, rate, rateMax, kind) {
  const canMinus = rate > 0;
  const canPlus = rate < rateMax - 1e-9;
  const minusX = x + 14;
  const plusX = x + 86;
  fillRR(ctx, minusX - 13, cy - 13, 26, 26, 13, canMinus ? 'rgba(0,0,0,.055)' : 'rgba(0,0,0,.025)');
  drawIcon(ctx, 'minus', minusX, cy, 10, canMinus ? THEME.ink : THEME.ink3, 2);
  text(ctx, rate.toFixed(1), x + 50, cy + 0.5, 12, THEME.ink, 600, 'center');
  fillRR(ctx, plusX - 13, cy - 13, 26, 26, 13, canPlus ? 'rgba(55,122,87,.12)' : 'rgba(0,0,0,.025)');
  drawIcon(ctx, 'plus', plusX, cy, 10, canPlus ? THEME.green : THEME.ink3, 2);
  if (canMinus) addHit(POPOVER_HITS, 'pop:step:' + kind + ':-1', minusX - 14, cy - 14, 28, 28, { kind: 'step', pipe: kind, delta: -1 });
  if (canPlus) addHit(POPOVER_HITS, 'pop:step:' + kind + ':+1', plusX - 14, cy - 14, 28, 28, { kind: 'step', pipe: kind, delta: 1 });
}
function popoverCloseButton(ctx, x, y, w) {
  const id = 'pop:close';
  fillRR(ctx, x + w - 30, y + 10, 20, 20, 8, isPressed(id) ? 'rgba(0,0,0,.09)' : 'rgba(0,0,0,.04)');
  drawIcon(ctx, 'close', x + w - 20, y + 20, 9, THEME.ink3, 1.7);
  addHit(POPOVER_HITS, id, x + w - 34, y + 6, 28, 28, { kind: 'action', action: 'close' });
}
function paybackText(cost, gainPerMin) {
  if (!(cost > 0) || !(gainPerMin > 0)) return '';
  const sec = cost / gainPerMin * 60;
  return sec < 60
    ? ' · 约 ' + Math.max(1, Math.round(sec)) + ' 秒回本'
    : ' · 约 ' + Math.max(1, Math.round(sec / 60)) + ' 分钟回本';
}
function getNextEggPrice() {
  const nextBase = getBaseEggPrice() + CONFIG.eggPricePerLevel;
  const stageMultiplier = 1 + getFarmStageConfig().priceBonus;
  return Math.max(0.1, Math.round(nextBase * getEnvironmentPriceModifier() * stageMultiplier * 10) / 10);
}
function drawPopoverContent(ctx, page, data, x, y, w, h, t) {
  const pad = 12;
  popoverCloseButton(ctx, x, y, w);
  if (page === 'feeder') {
    const isWater = data.kind === 'water';
    const pipeLevel = isWater ? state.waterPipeLevel : state.feedPipeLevel;
    const rate = isWater ? state.waterPipeRate : state.feedPipeRate;
    const rateMax = isWater ? getWaterPipeMax() : getFeedPipeMax();
    const stock = isWater ? state.water : state.feed;
    const cap = isWater ? getWaterCap() : getFeedCap();
    const ratio = clamp(stock / Math.max(1, cap), 0, 1);
    const color = isWater ? THEME.blue : THEME.gold;
    const deep = isWater ? THEME.blueDeep : THEME.goldDeep;
    const level = isWater ? state.waterLevel : state.feedLevel;
    const pipeUnlocked = isFeatureUnlocked(isWater ? 'waterPipe' : 'feedPipe');
    popoverHeader(ctx, x, y, w, isWater ? '💧' : '🌾', isWater ? '清水投喂机' : '食物投喂机',
      pipeUnlocked ? (pipeLevel > 0 ? '管道 Lv.' + pipeLevel + ' · ' + (rate > 0 ? '自动运转中' : '待设置速率') : '管道未建造 · 点击下方建造') : '补料 / 补水',
      { bg: isWater ? THEME.blueSoft : THEME.goldSoft, fg: deep });
    const barX = x + pad;
    const barW = w - pad * 2;
    text(ctx, '库存', barX, y + 58, 9.5, THEME.ink2, 500);
    text(ctx, Math.floor(stock) + ' / ' + cap, barX + barW, y + 58, 10, THEME.ink, 600, 'right');
    fillRR(ctx, barX, y + 66, barW, 6, 3, 'rgba(0,0,0,.07)');
    fillRR(ctx, barX, y + 66, Math.max(3, barW * ratio), 6, 3, color);
    if (pipeUnlocked) {
      text(ctx, pipeLevel > 0 ? '投喂速率' : (isWater ? '建造管道后自动补水' : '建造管道后自动补料'), barX, y + 92, 10.5, pipeLevel > 0 ? THEME.ink2 : THEME.ink3, 500);
      if (pipeLevel > 0) popoverStepper(ctx, x + w - 116, y + 92, rate, rateMax, data.kind);
    }
    text(ctx, '扩容后 ' + cap + ' → ' + (cap + CONFIG.troughCapPerLevel)
      + (pipeUnlocked ? (pipeLevel > 0 ? ' · 管道自动运转' : ' · 可建管道自动补货') : ''), barX, y + 112, 9.2, THEME.ink3, 500);
    const need = cap - stock;
    const refillAmount = Math.min(isWater ? CONFIG.waterRefillAmount : CONFIG.feedRefillAmount, need);
    const refillCost = Math.ceil(refillAmount * ((isWater ? CONFIG.waterRefillCost : CONFIG.feedRefillCost) / (isWater ? CONFIG.waterRefillAmount : CONFIG.feedRefillAmount)));
    const capCost = getTroughUpgradeCost(level);
    const rowY = y + h - 78;
    const gap = 8;
    const bw = (w - pad * 2 - gap) / 2;
    popoverButton(ctx, barX, rowY, bw, 30, need <= 0 ? '已装满' : '补货 ' + fmt(refillCost),
      isWater ? 'refillWater' : 'refillFeed', { disabled: need <= 0 });
    popoverButton(ctx, barX + bw + gap, rowY, bw, 30, '扩容 ' + fmt(capCost),
      isWater ? 'upgradeWater' : 'upgradeFeed');
    if (pipeUnlocked) {
      popoverButton(ctx, barX, rowY + 38, w - pad * 2, 30,
        (pipeLevel > 0 ? '管道升级 ' : '建造管道 ') + fmt(getPipeUpgradeCost(isWater ? 'water' : 'feed')),
        isWater ? 'upgradeWaterPipe' : 'upgradeFeedPipe');
    }
  } else if (page === 'ambience') {
    const music = data.kind !== 'light';
    const level = music ? state.musicLevel : state.lightLevel;
    const on = music ? state.musicOn : state.lightOn;
    const tone = { bg: music ? THEME.violetSoft : THEME.goldSoft, fg: music ? THEME.violetDeep : THEME.goldDeep };
    popoverHeader(ctx, x, y, w, music ? '🎵' : '💡', music ? '留声机' : '暖光灯',
      level > 0 ? 'Lv.' + level + ' · ' + (on ? '运行中' : '已关闭') : '未建造',
      tone);
    let effect;
    if (music) {
      effect = level > 0
        ? '开启时产蛋速度 +' + Math.round(level * CONFIG.ambienceSpeedPerLevel * 100) + '%'
        : '建造后开启：产蛋速度 +' + Math.round(CONFIG.ambienceSpeedPerLevel * 100) + '%/级';
    } else {
      const lit = clamp(CONFIG.lightNightBaseFactor + level * CONFIG.lightNightBonusPerLevel, 0.5, 1);
      effect = level > 0 ? '夜间产蛋效率 ' + Math.round(lit * 100) + '%，母鸡不睡觉' : '夜间照明，母鸡继续下蛋';
    }
    wrapLines(ctx, effect, w - pad * 2 - 4, 10.2, 400).slice(0, 2).forEach((l, i) => {
      text(ctx, l, x + pad, y + 60 + i * 14, 10.2, THEME.ink2, 400);
    });
    const upkeepPerMin = level * (music ? CONFIG.musicUpkeepPerLevel : CONFIG.lightUpkeepPerLevel) * 60;
    const incomePerMin = getFlockEggsPerMinute() * getEggPrice();
    const netPerMin = incomePerMin - upkeepPerMin;
    text(ctx, '维护 -' + upkeepPerMin.toFixed(1) + '/分 · 当前净赚 ' + (netPerMin >= 0 ? '+' : '') + netPerMin.toFixed(1) + '/分',
      x + pad, y + 88, 9.2, netPerMin >= 0 ? THEME.green : THEME.coralDeep, 500);
    const toggleY = y + h - 72;
    if (level > 0) {
      text(ctx, (on ? '关闭' : '开启') + (music ? '音乐' : '灯光'), x + pad, toggleY + 12, 10.5, THEME.ink2, 500);
      drawToggle(ctx, x + w - pad - 42, toggleY + 12, on);
      addHit(POPOVER_HITS, 'pop:toggle', x + pad, toggleY - 2, w - pad * 2, 28, { kind: 'action', action: music ? 'toggleMusic' : 'toggleLight' });
    } else {
      text(ctx, '建造后自动开启', x + pad, toggleY + 12, 10, THEME.ink3, 500);
    }
    const maxed = level >= CONFIG.ambienceMaxLevel;
    const cost = getAmbienceUpgradeCost(music ? 'music' : 'light');
    popoverButton(ctx, x + pad, y + h - 38, w - pad * 2, 30,
      maxed ? '已满级' : (level > 0 ? '升级到 Lv.' + (level + 1) + ' ' : '建造并开启 ') + fmt(cost),
      music ? 'upgradeMusic' : 'upgradeLight', { disabled: maxed });
  } else if (page === 'guard') {
    const level = state.guardLevel;
    const chance = getGuardBlockChance();
    const maxed = level >= CONFIG.guardMaxLevel;
    popoverHeader(ctx, x, y, w, '🐶', '狗窝守卫',
      level > 0 ? 'Lv.' + level + ' · 拦截概率 ' + Math.round(chance * 100) + '%' : '未建造 · 赶走狐狸和老鼠',
      { bg: THEME.coralSoft, fg: THEME.coralDeep });
    const guardDesc = level > 0
      ? '狐狸偷蛋、老鼠偷粮时，狗狗会拦住它们。'
      : '狐狸和老鼠偶尔来捣乱，狗狗能守住农场。';
    wrapLines(ctx, guardDesc, w - pad * 2 - 4, 10.2, 400).slice(0, 2).forEach((l, i) => {
      text(ctx, l, x + pad, y + 60 + i * 14, 10.2, THEME.ink2, 400);
    });
    const nextChance = Math.min(1, (level + 1) * CONFIG.guardBlockPerLevel);
    text(ctx, level > 0
      ? '拦截概率 ' + Math.round(chance * 100) + '% → ' + Math.round(nextChance * 100) + '%'
      : '建造后拦截概率 ' + Math.round(nextChance * 100) + '%', x + pad, y + 92, 9.2, THEME.ink3, 500);
    const cost = getGuardUpgradeCost();
    popoverButton(ctx, x + pad, y + h - 38, w - pad * 2, 30,
      maxed ? '已满级 · 拦截 100%' : (level > 0 ? '升级到 Lv.' + (level + 1) + ' ' : '建造狗窝 ') + fmt(cost),
      'upgradeGuard', { disabled: maxed });
  } else if (page === 'machine') {
    const index = clamp(Number(data.index) || 0, 0, CONFIG.processingSlots.length - 1);
    const slot = CONFIG.processingSlots[index];
    const level = getProcessingLevel(index);
    const cost = getProcessingUpgradeCost(index);
    const tones = [
      { bg: '#E9F4F8', fg: '#316E85' },
      { bg: '#FBF2DC', fg: '#8E6A12' },
      { bg: '#FBEDE8', fg: '#B2543F' },
      { bg: '#E9F3EC', fg: '#377A57' }
    ];
    popoverHeader(ctx, x, y, w, slot.icon, slot.name,
      level > 0 ? 'Lv.' + level + ' · 每枚蛋 +' + (level * slot.bonusPerLevel) + '%' : '未安装 · 提升蛋价',
      tones[index] || tones[0]);
    const desc = slot.desc + (level > 0 ? ' 再升一级 +' + slot.bonusPerLevel + '%。' : '');
    wrapLines(ctx, desc, w - pad * 2 - 4, 10, 400).slice(0, 2).forEach((l, i) => {
      text(ctx, l, x + pad, y + 60 + i * 14, 10, THEME.ink2, 400);
    });
    const nextBonus = (level + 1) * slot.bonusPerLevel;
    text(ctx, level > 0
      ? '每枚蛋 +' + (level * slot.bonusPerLevel) + '% → +' + nextBonus + '%'
      : '安装后每枚蛋 +' + nextBonus + '%', x + pad, y + 96, 9.2, THEME.ink3, 500);
    popoverButton(ctx, x + pad, y + h - 38, w - pad * 2, 30,
      (level > 0 ? '升级 ' + slot.name + ' ' : '安装 ' + slot.name + ' ') + fmt(cost), 'machine' + index);
  } else if (page === 'belt') {
    const top = data.kind !== 'bottom';
    const level = top ? state.topBeltLevel : state.bottomBeltLevel;
    const cost = top ? getTopBeltCost() : getBottomBeltCost();
    popoverHeader(ctx, x, y, w, '⚙️', top ? '上层传送带' : '下层传送带',
      level > 0 ? 'Lv.' + level + ' · 自动运转中' : '未建造',
      { bg: THEME.greenSoft, fg: THEME.green });
    text(ctx, top ? '从右向左，把蛋送进落蛋口' : '从左向右，把蛋送进卖蛋机', x + pad, y + 62, 10.2, THEME.ink2, 500);
    const beltSpeed = top ? getTopBeltSpeed() : getBottomBeltSpeed();
    const nextBeltSpeed = level > 0 ? beltSpeed * CONFIG.beltSpeedGrowth : (top ? CONFIG.topBeltBaseSpeed : CONFIG.bottomBeltBaseSpeed);
    text(ctx, level > 0
      ? '速度 ' + Math.round(beltSpeed * 100) + '% → ' + Math.round(nextBeltSpeed * 100) + '% · 自动运转'
      : '建造后自动运转 · 减少手动点击', x + pad, y + 78, 9.8, THEME.ink3, 500);
    popoverButton(ctx, x + pad, y + h - 38, w - pad * 2, 30,
      (level > 0 ? '升级到 Lv.' + (level + 1) : '建造传送带') + ' ' + fmt(cost),
      top ? 'upgradeTopBelt' : 'upgradeBottomBelt');
  } else if (page === 'seller') {
    popoverHeader(ctx, x, y, w, '💰', '卖蛋机', '收购价 ' + fmtPrice(getEggPrice()) + ' 金币/枚',
      { bg: THEME.goldSoft, fg: THEME.goldDeep });
    const bonus = '加工加成 +' + getTotalProcessingBonus() + '% · 其他加成 +' + getTotalPriceBonusPercent() + '%';
    wrapLines(ctx, bonus, w - pad * 2 - 4, 10, 400).slice(0, 1).forEach((l) => {
      text(ctx, l, x + pad, y + 64, 10, THEME.ink2, 500);
    });
    const curPrice = getEggPrice();
    const nextPrice = getNextEggPrice();
    const priceCost = getEggPriceUpgradeCost();
    const gainPerMin = getFlockEggsPerMinute() * Math.max(0, nextPrice - curPrice);
    text(ctx, '收购价 ' + fmtPrice(curPrice) + ' → ' + fmtPrice(nextPrice)
      + (priceCost > 0 ? paybackText(priceCost, gainPerMin) : ' · 开张免费'),
      x + pad, y + 80, 9.2, THEME.ink3, 500);
    popoverButton(ctx, x + pad, y + h - 38, w - pad * 2, 30,
      priceCost > 0 ? '升级收购价 ' + fmt(priceCost) : '开张免费升级收购价', 'upgradeEggPrice');
  } else if (page === 'coop') {
    const lv = getFarmLevel();
    popoverHeader(ctx, x, y, w, '🐔', '鸡舍',
      'Lv.' + lv + ' · ' + state.hens + ' 只母鸡 · ' + (isNightLayBlocked() ? '休息中' : getFlockEggsPerMinute() + '/分'),
      { bg: THEME.coralSoft, fg: THEME.coralDeep });
    const coopBits = [];
    if (isFeatureUnlocked('rooster')) coopBits.push('公鸡 ' + state.roosters + '/' + getRoosterSlots());
    if (isGoldenUnlocked()) coopBits.push('金蛋概率 ' + Math.round(getGoldenChance() * 100) + '%');
    if (coopBits.length) text(ctx, coopBits.join(' · '), x + pad, y + 64, 9.8, THEME.ink2, 500);
    const perHen = getFlockEggsPerMinute() / Math.max(1, state.hens);
    text(ctx, '下一只母鸡 · 产蛋约 +' + perHen.toFixed(1) + '/分'
      + (state.newbieHenDiscount > 0 ? ' · 开张半价' : ''), x + pad, y + 78, 9.2, THEME.ink3, 500);
    const rowY = y + h - 78;
    const gap = 8;
    const bw = (w - pad * 2 - gap) / 2;
    popoverButton(ctx, x + pad, rowY, bw, 30, '买母鸡 ' + fmt(getHenCost()), 'buyHen');
    if (isFeatureUnlocked('processing0')) {
      const hatching = state.incubatorRemaining > 0;
      popoverButton(ctx, x + pad + bw + gap, rowY, bw, 30,
        hatching ? '孵化中 ' + Math.ceil(state.incubatorRemaining / 1000) + 's' : '孵化 ' + fmt(CONFIG.incubatorCost),
        'hatch', { disabled: hatching });
    }
    popoverButton(ctx, x + pad, rowY + 38, w - pad * 2, 30, '鸡舍详情', 'detail:coop', { soft: true });
  } else if (page === 'life') {
    const index = clamp(Number(data.index) || 0, 0, CONFIG.lifeCategories.length - 1);
    const cat = CONFIG.lifeCategories[index];
    const lvl = getLifeLevel(index);
    const nextItem = getLifeNextItem(index);
    popoverHeader(ctx, x, y, w, cat.icon, cat.name,
      '已收藏 ' + lvl + '/' + cat.items.length + ' · 蛋价 +' + getLifeBonusPercent() + '%',
      { bg: THEME.coralSoft, fg: THEME.coralDeep });
    if (nextItem) {
      text(ctx, '下一件：' + nextItem.name, x + pad, y + 62, 10.5, THEME.ink, 600);
      text(ctx, '生活品质 +' + nextItem.points + ' · ' + fmt(nextItem.cost) + ' 金币', x + pad, y + 78, 9.8, THEME.ink2, 500);
      if (nextItem.flavor) {
        const fl = wrapLines(ctx, nextItem.flavor, w - pad * 2 - 4, 9.4, 400)[0];
        text(ctx, fl, x + pad, y + 92, 9.4, THEME.goldDeep, 500, 'left', null, w - pad * 2);
      }
    } else {
      text(ctx, '本类已全部收藏', x + pad, y + 70, 10.5, THEME.ink2, 500);
    }
    const rowY = y + h - 46;
    const gap = 8;
    const bw = (w - pad * 2 - gap) * 0.62;
    popoverButton(ctx, x + pad, rowY, bw, 30, nextItem ? '收藏 ' + fmt(nextItem.cost) : '已集齐',
      'lifeBuy', { disabled: !nextItem });
    popoverButton(ctx, x + pad + bw + gap, rowY, w - pad * 2 - bw - gap, 30, '查看全部', 'detail:life', { soft: true });
  } else if (page === 'stage') {
    const stage = getFarmStageConfig();
    const next = getNextFarmStage();
    popoverHeader(ctx, x, y, w, '🚩', '农场阶段', stage.name + ' · 蛋价 +' + Math.round(stage.priceBonus * 100) + '%',
      { bg: THEME.goldSoft, fg: THEME.goldDeep });
    if (next) {
      const pct = clamp(state.coins / Math.max(1, next.requirement), 0, 1);
      text(ctx, '下一站：' + next.name, x + pad, y + 62, 10.5, THEME.ink, 600);
      fillRR(ctx, x + pad, y + 72, w - pad * 2, 5, 2.5, 'rgba(0,0,0,.07)');
      fillRR(ctx, x + pad, y + 72, Math.max(3, (w - pad * 2) * pct), 5, 2.5, THEME.gold);
      text(ctx, state.coins >= next.requirement ? '金币已就绪，可以升级' : fmt(state.coins) + ' / ' + fmt(next.requirement) + ' 金币', x + pad, y + 90, 9.8, THEME.ink2, 500);
    } else {
      text(ctx, '已达到最高农场阶段', x + pad, y + 70, 10.5, THEME.ink2, 500);
    }
    popoverButton(ctx, x + pad, y + h - 40, w - pad * 2, 30,
      next ? (state.coins >= next.requirement ? '升级农场' : '还差 ' + fmt(next.requirement - state.coins)) : '已满级',
      'prestige', { disabled: !next || state.coins < next.requirement });
  }
}

/* =========================================================
   通用组件
   ========================================================= */
function drawSectionHeader(ctx, title, note, x, y, w) {
  text(ctx, title, x + 4, y + 10, 11, THEME.ink2, 600);
  if (note) text(ctx, note, x + w - 4, y + 10, 10.5, THEME.ink3, 500, 'right');
}
function sectionsHeight(sections, rowH) {
  const rh = rowH || ROW_H;
  let h = 0;
  for (const sec of sections) h += 22 + sec.rows.length * rh + 4 + 12;
  return h;
}
function drawSections(ctx, sections, x, y, w, pageId, scroll, viewport, rowH) {
  const rh = rowH || ROW_H;
  let cy = y - scroll;
  for (const sec of sections) {
    drawSectionHeader(ctx, sec.title, sec.note, x, cy, w);
    cy += 22;
    const cardH = sec.rows.length * rh + 4;
    fillRR(ctx, x, cy, w, cardH, 14, THEME.surface);
    ctx.strokeStyle = 'rgba(28,28,30,.05)';
    ctx.lineWidth = 1;
    rrPath(ctx, x, cy, w, cardH, 14);
    ctx.stroke();
    for (let i = 0; i < sec.rows.length; i++) {
      const ry = cy + 2 + i * rh;
      if (ry + rh >= viewport.y - 2 && ry <= viewport.y + viewport.h + 2) {
        drawRow(ctx, sec.rows[i], x, ry, w, rh, pageId, i === sec.rows.length - 1);
      }
    }
    cy += cardH + 12;
  }
}
function drawScrollbar(vp, scroll, max) {
  if (max <= 0) return;
  const ctx = GameCtx;
  const fadeH = Math.min(18, vp.h * 0.2);
  if (scroll > 0.5) {
    const topFade = linear(ctx, 0, vp.y, 0, vp.y + fadeH, [[0, 'rgba(250,249,245,.94)'], [1, 'rgba(250,249,245,0)']]);
    ctx.fillStyle = topFade;
    ctx.fillRect(vp.x, vp.y, vp.w, fadeH);
  }
  if (scroll < max - 0.5) {
    const fade = linear(ctx, 0, vp.y + vp.h - fadeH, 0, vp.y + vp.h, [[0, 'rgba(250,249,245,0)'], [1, 'rgba(250,249,245,.94)']]);
    ctx.fillStyle = fade;
    ctx.fillRect(vp.x, vp.y + vp.h - fadeH, vp.w, fadeH);
  }
  const trackH = vp.h - 16;
  const thumbH = Math.max(22, trackH * vp.h / (vp.h + max));
  const y = vp.y + 8 + (trackH - thumbH) * clamp(scroll / max, 0, 1);
  fillRR(ctx, vp.x + vp.w - 3.5, y, 3, thumbH, 1.5, 'rgba(60,60,67,.2)');
}

function pricePillWidth(ctx, row) {
  if (row.priceText) return Math.max(34, textWidth(ctx, row.priceText, 11.5, 600) + 18);
  const label = fmt(row.price == null ? 0 : row.price);
  return 14 + 13 + 5 + textWidth(ctx, label, 11.5, 600) + 11;
}
function drawPricePill(ctx, right, cy, row, dim) {
  if (row.priceText) {
    const w = Math.max(34, textWidth(ctx, row.priceText, 10.5, 600) + 16);
    fillRR(ctx, right - w, cy - 14, w, 28, 14, dim ? 'rgba(0,0,0,.045)' : 'rgba(0,0,0,.035)');
    text(ctx, row.priceText, right - w / 2, cy + 0.5, 10.5, THEME.ink3, 600, 'center');
    return w;
  }
  const label = fmt(row.price == null ? 0 : row.price);
  const w = 14 + 13 + 5 + textWidth(ctx, label, 11.5, 600) + 11;
  const affordable = !dim && state.coins + 1e-9 >= (row.price || 0);
  fillRR(ctx, right - w, cy - 14, w, 28, 14, affordable ? THEME.green : '#ECEAE4');
  drawIcon(ctx, 'coin', right - w + 13, cy, 12, affordable ? '#F6CF6B' : '#BDB9B0', 1.35);
  text(ctx, label, right - w + 24, cy + 0.5, 11.5, affordable ? '#FFFFFF' : THEME.ink3, 600);
  return w;
}
function drawToggle(ctx, x, cy, on) {
  const w = 42, h = 25;
  fillRR(ctx, x, cy - h / 2, w, h, h / 2, on ? THEME.green : '#DCDAD4');
  const kx = on ? x + w - 13 : x + 13;
  withShadow(ctx, 'rgba(30,40,35,.18)', 4, 0, 1.5, () => {
    circle(ctx, kx, cy, 10, '#FFFFFF');
  });
  return w;
}
function drawChevron(ctx, x, cy, color) {
  drawIcon(ctx, 'chevron', x, cy, 14, color || THEME.ink3, 2);
}

function drawRow(ctx, row, x, y, w, h, pageId, isLast) {
  const id = pageId + ':' + row.id;
  const pressed = isPressed(id);
  if (pressed) {
    fillRR(ctx, x + 3, y + 2, w - 6, h - 4, 10, 'rgba(28,28,30,.045)');
  }
  const tone = ROW_TONES[row.tone || 'gray'] || ROW_TONES.gray;
  const dim = !!row.dim;
  const tile = 30;
  const ix = x + 13;
  const iy = y + (h - tile) / 2;
  ctx.save();
  if (dim) ctx.globalAlpha = 0.55;
  fillRR(ctx, ix, iy, tile, tile, 10, tone.bg);
  if (row.emoji) drawEmoji(ctx, row.emoji, ix + tile / 2, iy + tile / 2 + 0.5, 16);
  else if (row.icon) drawIcon(ctx, row.icon, ix + tile / 2, iy + tile / 2, 17, tone.fg, 1.8);
  ctx.restore();

  // 尾部控件宽度
  let trailingW = 0;
  if (row.trailing === 'price' || row.price != null || row.priceText) trailingW = pricePillWidth(ctx, row) + 14;
  else if (row.trailing === 'switch') trailingW = (row.nav ? 42 + 26 : 42 + 14);
  else if (row.trailing === 'chevron') trailingW = 24;
  else if (row.trailing === 'text') trailingW = textWidth(ctx, row.text || '', 11, 500) + 20;
  else if (row.trailing === 'check') trailingW = 26;
  else if (row.trailing === 'stepper') trailingW = 98;

  const tappable = row.action || row.nav || row.toggleAction || row.info;
  if (tappable) {
    addHit(DRAWER_HITS, id, x, y, w, h, { kind: 'row', row, pageId });
  }

  const textX = x + 52;
  const maxW = Math.max(48, w - 52 - trailingW - 14);
  const color = row.danger ? THEME.red : THEME.ink;
  const subColor = row.danger ? 'rgba(214,75,64,.7)' : THEME.ink2;
  const cy = y + h / 2;
  ctx.save();
  if (dim) ctx.globalAlpha = 0.62;
  if (row.sub) {
    text(ctx, fitText(ctx, row.title, maxW, 14, 600), textX, cy - 7.5, 14, color, 600);
    text(ctx, fitText(ctx, row.sub, maxW, 10.6, 400), textX, cy + 9, 10.6, subColor, 400);
  } else {
    text(ctx, fitText(ctx, row.title, maxW, 14, 600), textX, cy + 0.5, 14, color, 600);
  }
  ctx.restore();

  const right = x + w - 14;
  if (row.trailing === 'switch') {
    const sw = drawToggle(ctx, right - 42 - (row.nav ? 18 : 0), cy, !!row.switchOn);
    const swId = id + ':switch';
    addHit(DRAWER_HITS, swId, right - 42 - (row.nav ? 18 : 0) - 4, cy - 16, sw + 8, 32, {
      kind: 'switch', row, pageId
    });
    if (row.nav) drawChevron(ctx, right - 8, cy, THEME.ink3);
  } else if (row.trailing === 'chevron') {
    drawChevron(ctx, right - 8, cy, THEME.ink3);
  } else if (row.trailing === 'text') {
    text(ctx, row.text || '', right, cy + 0.5, 11, row.textColor || THEME.ink3, 500, 'right');
  } else if (row.trailing === 'check') {
    drawIcon(ctx, 'check', right - 8, cy, 17, THEME.green, 2);
  } else if (row.trailing === 'stepper') {
    const canMinus = (row.rate || 0) > 0;
    const canPlus = (row.rate || 0) < (row.rateMax || 0) - 1e-9;
    const minusX = right - 88;
    const plusX = right - 14;
    fillRR(ctx, minusX - 13, cy - 13, 26, 26, 13, canMinus ? 'rgba(0,0,0,.055)' : 'rgba(0,0,0,.025)');
    drawIcon(ctx, 'minus', minusX, cy, 11, canMinus ? THEME.ink : THEME.ink3, 2);
    text(ctx, (row.rate || 0).toFixed(1), minusX + 38, cy + 0.5, 12.5, THEME.ink, 600, 'center');
    fillRR(ctx, plusX - 13, cy - 13, 26, 26, 13, canPlus ? 'rgba(55,122,87,.12)' : 'rgba(0,0,0,.025)');
    drawIcon(ctx, 'plus', plusX, cy, 11, canPlus ? THEME.green : THEME.ink3, 2);
    addHit(DRAWER_HITS, id + ':minus', minusX - 16, cy - 16, 32, 32, { kind: 'step', row, delta: -1, pageId });
    addHit(DRAWER_HITS, id + ':plus', plusX - 16, cy - 16, 32, 32, { kind: 'step', row, delta: 1, pageId });
  } else if (row.trailing === 'price' || row.price != null || row.priceText) {
    drawPricePill(ctx, right, cy, row, dim || row.priceDisabled);
  }

  if (!isLast) {
    line(ctx, x + 52, y + h - 0.5, x + w - 12, y + h - 0.5, 'rgba(28,28,30,.055)', 1);
  }
}

function drawStatTile(ctx, x, y, w, h, label, value, tone) {
  fillRR(ctx, x, y, w, h, 12, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)';
  ctx.lineWidth = 1;
  rrPath(ctx, x, y, w, h, 12);
  ctx.stroke();
  text(ctx, label, x + 11, y + 14, 9.5, THEME.ink2, 500);
  text(ctx, value, x + 11, y + h - 14, 16, tone === 'gold' ? THEME.goldDeep : THEME.ink, 600);
}
function drawActionButtonAt(ctx, x, y, w, h, label, price, actionId, opts) {
  opts = opts || {};
  const affordable = opts.affordable !== false;
  const bg = affordable ? THEME.green : '#ECEAE4';
  const fg = affordable ? '#FFFFFF' : THEME.ink2;
  fillRR(ctx, x, y, w, h, 14, bg);
  if (isPressed('primary:' + actionId)) {
    fillRR(ctx, x, y, w, h, 14, 'rgba(0,0,0,.04)');
  }
  if (price == null) {
    text(ctx, label, x + w / 2, y + h / 2 + 0.5, 14.5, fg, 600, 'center', null, w - 32);
  } else {
    text(ctx, label, x + 16, y + h / 2 + 0.5, 14.5, fg, 600, 'left', null, w - 110);
  }
  if (price != null) {
    const labelPrice = fmt(price);
    const pw = 17 + textWidth(ctx, labelPrice, 12, 600) + 10;
    fillRR(ctx, x + w - pw - 10, y + (h - 26) / 2, pw, 26, 13, affordable ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.04)');
    drawIcon(ctx, 'coin', x + w - pw - 10 + 12, y + h / 2, 12, affordable ? '#F6CF6B' : '#BDB9B0', 1.35);
    text(ctx, labelPrice, x + w - pw - 10 + 23, y + h / 2 + 0.5, 12, fg, 600);
  }
  addHit(DRAWER_HITS, 'primary:' + actionId, x, y, w, h, { kind: 'action', action: actionId });
  return y;
}
function drawPrimaryBar(ctx, box, label, price, actionId, opts) {
  const h = 44;
  const y = box.y + box.h - h;
  return drawActionButtonAt(ctx, box.x, y, box.w, h, label, price, actionId, opts);
}
function drawSmallButton(ctx, x, y, w, h, label, actionId, kind) {
  const bg = kind === 'primary' ? THEME.green : 'rgba(55,122,87,.10)';
  const fg = kind === 'primary' ? '#FFFFFF' : THEME.green;
  fillRR(ctx, x, y, w, h, 10, bg);
  text(ctx, label, x + w / 2, y + h / 2 + 0.5, 11, fg, 600, 'center', null, w - 14);
  addHit(DRAWER_HITS, 'small:' + actionId, x, y, w, h, { kind: 'action', action: actionId });
}
function drawInfoCard(ctx, x, y, w, h, body, tone) {
  fillRR(ctx, x, y, w, h, 14, tone === 'warm' ? 'rgba(251,242,220,.6)' : THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)';
  ctx.lineWidth = 1;
  rrPath(ctx, x, y, w, h, 14);
  ctx.stroke();
  const lines = wrapLines(ctx, body, w - 24, 11.5, 400);
  lines.forEach((l, i) => text(ctx, l, x + 12, y + 16 + i * 17, 11.5, THEME.ink2, 400));
}

/* =========================================================
   鸡舍 / 场景入口的列表数据
   ========================================================= */
function buildChickenRows() {
  const henCost = getHenCost();
  const slots = getRoosterSlots();
  const candidate = getMergeCandidate();
  const hatchBusy = state.incubatorRemaining > 0;
  const rows = [];
  const perHen = getFlockEggsPerMinute() / Math.max(1, state.hens);
  rows.push({
    id: 'buyHen', emoji: '🐔', tone: 'green',
    title: '买母鸡',
    sub: '已有 ' + state.hens + ' 只 · 产蛋约 +' + perHen.toFixed(1) + '/分'
      + (state.newbieHenDiscount > 0 ? ' · 开张半价' : ''),
    price: henCost, action: 'buyHen'
  });
  if (isFeatureUnlocked('processing0')) {
    rows.push({
      id: 'hatch', emoji: '🥚', tone: 'gold',
      title: '孵小鸡',
      sub: hatchBusy ? '孵化中 · 还需 ' + Math.ceil(state.incubatorRemaining / 1000) + ' 秒' : Math.round(CONFIG.incubatorMs / 1000) + ' 秒后孵出 1 只',
      price: hatchBusy ? null : CONFIG.incubatorCost, action: 'hatch',
      trailing: hatchBusy ? 'text' : undefined,
      text: hatchBusy ? '孵化中' : undefined,
      dim: false
    });
  }
  if (isFeatureUnlocked('rooster')) {
    rows.push({
      id: 'buyRooster', emoji: '🐓', tone: 'coral',
      title: '买公鸡',
      sub: '栏位 ' + state.roosters + '/' + slots + ' · 定时带来小鸡',
      price: getRoosterCost(),
      action: 'buyRooster'
    });
  }
  if (isFeatureUnlocked('merge')) {
    rows.push({
      id: 'merge', emoji: '🧬', tone: 'violet',
      title: '二合一',
      sub: candidate ? '2 只' + candidate.fromBreed.short + ' → ' + candidate.toBreed.name + '（蛋值 ×' + candidate.toBreed.multiplier + '）' : '需要 2 只同阶母鸡',
      price: candidate ? candidate.cost : null,
      trailing: candidate ? undefined : 'text',
      text: candidate ? undefined : '凑齐 2 只',
      action: 'merge', dim: false
    });
  }
  if (isFeatureUnlocked('legacy')) {
    rows.push({
      id: 'roster', emoji: '📖', tone: 'gray', title: '鸡舍名册',
      sub: (state.roster || []).length + ' 位成员 · 看看陪你走过来的母鸡',
      nav: 'legacy', trailing: 'chevron'
    });
  }
  return rows;
}
function buildGoldenRow() {
  const unlocked = isGoldenUnlocked();
  const maxed = getGoldenChance() >= CONFIG.goldenChanceCap - 1e-9;
  const row = {
    id: 'golden', emoji: '✨', tone: 'gold',
    title: '金蛋概率',
    sub: unlocked ? '当前 ' + Math.round(getGoldenChance() * 100) + '% · 金蛋价值 ×' + CONFIG.goldenMultiplier : '解锁金蛋后开放',
    price: unlocked ? getGoldenUpgradeCost() : null,
    action: 'golden',
    trailing: (!unlocked || maxed) ? 'text' : undefined,
    text: !unlocked ? '未解锁' : maxed ? '已满级' : undefined
  };
  if (maxed) row.price = null;
  return row;
}
/* =========================================================
   鸡舍详情
   ========================================================= */
function drawCoopPage(ctx, box) {
  const gap = 6;
  const tileW = (box.w - gap * 2) / 3;
  drawStatTile(ctx, box.x, box.y, tileW, 46, '母鸡', String(state.hens), 'ink');
  if (isFeatureUnlocked('rooster')) drawStatTile(ctx, box.x + tileW + gap, box.y, tileW, 46, '公鸡', state.roosters + '/' + getRoosterSlots(), 'ink');
  else drawStatTile(ctx, box.x + tileW + gap, box.y, tileW, 46, '蛋价', fmtPrice(getEggPrice()) + '💰', 'gold');
  drawStatTile(ctx, box.x + (tileW + gap) * 2, box.y, tileW, 46, '产蛋', isNightLayBlocked() ? '休息' : getFlockEggsPerMinute() + '/分', 'gold');
  const vp = { x: box.x, y: box.y + 54, w: box.w, h: box.h - 54 };
  const rows = buildChickenRows();
  if (isGoldenUnlocked()) rows.push(buildGoldenRow());
  const sections = [{ title: '鸡群', rows }];
  const contentH = sectionsHeight(sections, ROW_H);
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  drawSections(ctx, sections, box.x, vp.y, box.w, 'coop', uiDrawer.scroll, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

/* =========================================================
   加工站 / 传送带 / 卖蛋机
   ========================================================= */
function drawMachinePage(ctx, box, data) {
  const index = data.index || 0;
  const slot = CONFIG.processingSlots[index];
  const level = getProcessingLevel(index);
  const cost = getProcessingUpgradeCost(index);
  const tone = ['blue', 'gold', 'coral', 'green'][index] || 'gray';
  const tc = ROW_TONES[tone];
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = 0;
  uiDrawer.scroll = 0;
  // 主卡
  fillRR(ctx, box.x, box.y, box.w, 82, 16, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, box.y, box.w, 82, 16); ctx.stroke();
  fillRR(ctx, box.x + 14, box.y + 14, 42, 42, 12, tc.bg);
  drawEmoji(ctx, slot.icon, box.x + 35, box.y + 35.5, 22);
  text(ctx, slot.name, box.x + 68, box.y + 28, 16, THEME.ink, 600);
  text(ctx, level > 0 ? 'Lv.' + level + ' · 每枚蛋 +' + (level * slot.bonusPerLevel) + '%' : '未安装', box.x + 68, box.y + 48, 11.5, THEME.ink2, 500);
  // 下一级
  const nextBonus = (level + 1) * slot.bonusPerLevel;
  text(ctx, '下一级：每枚蛋 +' + nextBonus + '%', box.x + 14, box.y + 74, 10.5, THEME.ink3, 500);
  // 说明
  const lines = wrapLines(ctx, slot.desc, box.w - 24, 11.5, 400);
  const infoH = Math.max(48, 24 + lines.length * 17);
  drawInfoCard(ctx, box.x, box.y + 92, box.w, infoH, slot.desc, 'warm');
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h }, level > 0 ? '升级 ' + slot.name : '安装 ' + slot.name, cost, 'machine' + index);
}
function drawBeltPage(ctx, box, data) {
  const top = data.kind !== 'bottom';
  const level = top ? state.topBeltLevel : state.bottomBeltLevel;
  const cost = top ? getTopBeltCost() : getBottomBeltCost();
  const speed = top ? getTopBeltSpeed() : getBottomBeltSpeed();
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  const contentH = 76 + 10 + 22 + 3 * ROW_H + 4 + 12;
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  // 示意图
  fillRR(ctx, box.x, box.y + oy, box.w, 76, 16, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, box.y + oy, box.w, 76, 16); ctx.stroke();
  text(ctx, top ? '自动收蛋' : '自动卖蛋', box.x + 14, box.y + oy + 20, 13, THEME.ink, 600);
  text(ctx, top ? '从右向左，把蛋送进落蛋口' : '从左向右，把蛋送进卖蛋机', box.x + 14, box.y + oy + 37, 10.5, THEME.ink2, 500);
  drawBeltArt(ctx, box.x + 14, box.y + oy + 50, box.w - 28, 14, level, speed * 700, top ? -1 : 1, nowMs() / 1000, top ? 'top' : 'bottom');
  // 数据
  const rows = [
    { id: 'beltLevel', emoji: '⚙️', tone: 'gray', title: '等级', sub: level > 0 ? 'Lv.' + level : '未建造', trailing: 'text', text: level > 0 ? '×' + (1 + level * 0.4).toFixed(1) : '—' },
    { id: 'beltSpeed', emoji: '⏱️', tone: 'blue', title: '速度', sub: level > 0 ? (top ? '向左运输' : '向右运输') : '建造后自动运行', trailing: 'text', text: level > 0 ? Math.round(speed * 100) + '%' : '—' },
    { id: 'beltNext', emoji: '📈', tone: 'green', title: '升级后', sub: level > 0 ? '运输更快，减少手动点击' : '开始自动运转', trailing: 'text', text: level > 0 ? 'Lv.' + (level + 1) : 'Lv.1' }
  ];
  const listY = box.y + oy + 86;
  drawSections(ctx, [{ title: '运行状态', rows }], box.x, listY, box.w, 'belt', 0, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h }, level > 0 ? '升级到 Lv.' + (level + 1) : '建造传送带', cost, top ? 'upgradeTopBelt' : 'upgradeBottomBelt');
}
function drawSellerPage(ctx, box) {
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  const rows = [
    { id: 'sPrice', emoji: '🥚', tone: 'gold', title: '今日蛋价', sub: '受季节、天气与行情影响', trailing: 'text', text: fmtPrice(getEggPrice()) + ' 金币' },
    { id: 'sProc', emoji: '🧪', tone: 'blue', title: '加工加成', sub: '清洗、认证、打包、冷链', trailing: 'text', text: '+' + getTotalProcessingBonus() + '%' },
    { id: 'sLife', emoji: '🏡', tone: 'green', title: '生活加成', sub: '每类首件 +1% · 集齐 +3% · 每 10 点 +1%', trailing: 'text', text: '+' + getLifeBonusPercent() + '%' },
    { id: 'sRep', emoji: '⭐', tone: 'gold', title: '口碑加成', sub: '完成村民订单提升口碑', trailing: 'text', text: '+' + getReputationBonusPercent().toFixed(1) + '%' }
  ];
  if (getHonorBonusPercent() > 0) {
    rows.push({ id: 'sHonor', emoji: '🏅', tone: 'coral', title: '传承加成', sub: '荣誉母鸡在新农场继续陪着你', trailing: 'text', text: '+' + getHonorBonusPercent() + '%' });
  }
  const contentH = 94 + sectionsHeight([{ title: '收益构成', rows }], ROW_H);
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  fillRR(ctx, box.x, box.y + oy, box.w, 84, 16, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, box.y + oy, box.w, 84, 16); ctx.stroke();
  fillRR(ctx, box.x + 14, box.y + oy + 16, 42, 42, 12, THEME.goldSoft);
  drawIcon(ctx, 'coin', box.x + 35, box.y + oy + 37, 23, THEME.goldDeep, 1.5);
  text(ctx, '卖蛋机', box.x + 68, box.y + oy + 30, 16, THEME.ink, 600);
  text(ctx, '收购价 ' + fmtPrice(getEggPrice()) + ' 金币/枚', box.x + 68, box.y + oy + 50, 11.5, THEME.ink2, 500);
  drawSections(ctx, [{ title: '收益构成', rows }], box.x, box.y + 94, box.w, 'seller', uiDrawer.scroll, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  const priceUpgradeCost = getEggPriceUpgradeCost();
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h },
    priceUpgradeCost > 0 ? '升级收购价' : '开张免费升级收购价',
    priceUpgradeCost > 0 ? priceUpgradeCost : null, 'upgradeEggPrice');
}

/* =========================================================
   自动投喂
   ========================================================= */
function drawFeedingPage(ctx, box, data) {
  const cards = [
    { kind: 'feed', icon: '🌾', tone: 'gold', title: '食物', level: state.feedLevel, stock: state.feed, cap: getFeedCap(), rate: state.feedPipeRate, rateMax: getFeedPipeMax(), pipeLevel: state.feedPipeLevel, capAction: 'upgradeFeed', pipeAction: 'upgradeFeedPipe', capCost: getTroughUpgradeCost(state.feedLevel), pipeCost: getPipeUpgradeCost('feed') },
    { kind: 'water', icon: '💧', tone: 'blue', title: '清水', level: state.waterLevel, stock: state.water, cap: getWaterCap(), rate: state.waterPipeRate, rateMax: getWaterPipeMax(), pipeLevel: state.waterPipeLevel, capAction: 'upgradeWater', pipeAction: 'upgradeWaterPipe', capCost: getTroughUpgradeCost(state.waterLevel), pipeCost: getPipeUpgradeCost('water') }
  ];
  // 点左右两台投喂机时，把对应卡片排在前面
  if (data && data.kind === 'water') cards.reverse();
  const cardH = 140;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, cardH * 2 + 10 - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  cards.forEach((card, i) => {
    const y = box.y + i * (cardH + 10) - uiDrawer.scroll;
    if (y + cardH < vp.y - 2 || y > vp.y + vp.h + 2) return;
    const tone = ROW_TONES[card.tone];
    fillRR(ctx, box.x, y, box.w, cardH, 16, THEME.surface);
    ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
    rrPath(ctx, box.x, y, box.w, cardH, 16); ctx.stroke();
    fillRR(ctx, box.x + 12, y + 12, 32, 32, 10, tone.bg);
    drawEmoji(ctx, card.icon, box.x + 28, y + 28.5, 17);
    text(ctx, card.title, box.x + 52, y + 21, 14, THEME.ink, 600);
    text(ctx, 'Lv.' + card.level + ' · 库存 ' + Math.floor(card.stock) + '/' + card.cap, box.x + 52, y + 37, 10.5, THEME.ink2, 500);
    // 库存条
    const pct = clamp(card.stock / Math.max(1, card.cap), 0, 1);
    fillRR(ctx, box.x + 12, y + 54, box.w - 24, 4, 2, 'rgba(0,0,0,.06)');
    fillRR(ctx, box.x + 12, y + 54, Math.max(2, (box.w - 24) * pct), 4, 2, card.kind === 'feed' ? '#DDB34F' : '#63BBD4');
    // 速率
    text(ctx, '自动投喂', box.x + 12, y + 76, 11, THEME.ink2, 500);
    const right = box.x + box.w - 14;
    const cy = y + 76;
    const canMinus = (card.rate || 0) > 0;
    const canPlus = (card.rate || 0) < (card.rateMax || 0) - 1e-9;
    const minusX = right - 88;
    const plusX = right - 14;
    fillRR(ctx, minusX - 13, cy - 13, 26, 26, 13, canMinus ? 'rgba(0,0,0,.055)' : 'rgba(0,0,0,.025)');
    drawIcon(ctx, 'minus', minusX, cy, 11, canMinus ? THEME.ink : THEME.ink3, 2);
    text(ctx, (card.rate || 0).toFixed(1), minusX + 38, cy + 0.5, 12.5, THEME.ink, 600, 'center');
    fillRR(ctx, plusX - 13, cy - 13, 26, 26, 13, canPlus ? 'rgba(55,122,87,.12)' : 'rgba(0,0,0,.025)');
    drawIcon(ctx, 'plus', plusX, cy, 11, canPlus ? THEME.green : THEME.ink3, 2);
    if (cy - 16 >= vp.y && cy + 16 <= vp.y + vp.h) {
      addHit(DRAWER_HITS, 'feed:' + card.kind + ':minus', minusX - 16, cy - 16, 32, 32, { kind: 'step', pipe: card.kind, delta: -1 });
      addHit(DRAWER_HITS, 'feed:' + card.kind + ':plus', plusX - 16, cy - 16, 32, 32, { kind: 'step', pipe: card.kind, delta: 1 });
    }
    // 按钮
    const btnGap = 8;
    const btnW = (box.w - 24 - btnGap) / 2;
    drawSmallButton(ctx, box.x + 12, y + 98, btnW, 30, '容量 ' + fmt(card.capCost), card.capAction);
    drawSmallButton(ctx, box.x + 12 + btnW + btnGap, y + 98, btnW, 30, (card.pipeLevel > 0 ? '管道 ' : '建造 ') + fmt(card.pipeCost), card.pipeAction);
    if (y + 98 < vp.y || y + 128 > vp.y + vp.h) {
      // 仅在完全可见时响应，避免滚动时误触被裁掉的按钮
      DRAWER_HITS = DRAWER_HITS.filter(h => h.id !== 'small:' + card.capAction && h.id !== 'small:' + card.pipeAction);
    }
  });
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

/* =========================================================
   氛围
   ========================================================= */
function drawAmbiencePage(ctx, box, data) {
  const music = (data.kind || 'music') === 'music';
  const level = music ? state.musicLevel : state.lightLevel;
  const on = music ? state.musicOn : state.lightOn;
  const cost = getAmbienceUpgradeCost(music ? 'music' : 'light');
  const upkeep = level * (music ? CONFIG.musicUpkeepPerLevel : CONFIG.lightUpkeepPerLevel);
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = 0;
  uiDrawer.scroll = 0;
  const tone = ROW_TONES[music ? 'violet' : 'gold'];
  fillRR(ctx, box.x, box.y, box.w, 88, 16, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, box.y, box.w, 88, 16); ctx.stroke();
  fillRR(ctx, box.x + 14, box.y + 15, 44, 44, 13, tone.bg);
  drawEmoji(ctx, music ? '🎵' : '💡', box.x + 36, box.y + 37.5, 23);
  text(ctx, music ? '留声机' : '暖光灯', box.x + 70, box.y + 30, 16, THEME.ink, 600);
  text(ctx, level > 0 ? 'Lv.' + level + ' · ' + (on ? '运行中' : '已关闭') : '尚未建造', box.x + 70, box.y + 50, 11.5, THEME.ink2, 500);
  if (level > 0) {
    const swX = box.x + box.w - 14 - 42;
    drawToggle(ctx, swX, box.y + 37, on);
    addHit(DRAWER_HITS, 'amb:switch', swX - 6, box.y + 21, 54, 32, { kind: 'action', action: music ? 'toggleMusic' : 'toggleLight' });
  }
  const effect = music
    ? (level > 0
      ? '开启时产蛋速度 +' + Math.round(level * CONFIG.ambienceSpeedPerLevel * 100) + '%'
      : '建造后：开启时产蛋速度 +' + Math.round(CONFIG.ambienceSpeedPerLevel * 100) + '%/级')
    : (level > 0
      ? '夜间产蛋效率 ' + Math.round(getAmbienceBonus('light') * 100) + '%，夜晚不再睡觉'
      : '建造后：夜间继续产蛋，等级越高效率越高');
  const lines = wrapLines(ctx, effect, box.w - 24, 11.5, 400);
  const infoH = 30 + lines.length * 17;
  drawInfoCard(ctx, box.x, box.y + 98, box.w, infoH, effect, 'warm');
  let yy = box.y + 98 + infoH + 8;
  fillRR(ctx, box.x, yy, box.w, 34, 12, THEME.surface);
  text(ctx, '维护 / 净收益', box.x + 12, yy + 17, 11, THEME.ink2, 500);
  const upkeepPerMin = upkeep * 60;
  const netPerMin = getFlockEggsPerMinute() * getEggPrice() - upkeepPerMin;
  text(ctx, upkeep > 0
    ? '-' + upkeepPerMin.toFixed(1) + '/分 · 净 ' + (netPerMin >= 0 ? '+' : '') + netPerMin.toFixed(1) + '/分'
    : '—', box.x + box.w - 12, yy + 17, 10, upkeep > 0 ? (netPerMin >= 0 ? THEME.green : THEME.coral) : THEME.ink3, 600, 'right');
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h },
    level <= 0 ? '建造并开启' : (level >= CONFIG.ambienceMaxLevel ? '已满级' : '升级到 Lv.' + (level + 1)),
    level >= CONFIG.ambienceMaxLevel ? null : cost,
    music ? 'upgradeMusic' : 'upgradeLight');
}

/* =========================================================
   生活
   ========================================================= */
function buildLifeRows() {
  const cat = CONFIG.lifeCategories[lifeCat];
  const level = getLifeLevel(lifeCat);
  return cat.items.map((item, i) => {
    const owned = i < level;
    const next = i === level;
    return {
      id: 'life' + i, emoji: item.icon, tone: owned ? 'green' : next ? 'gold' : 'gray',
      title: item.name,
      sub: '生活品质 +' + item.points + (owned ? ' · 已收藏' : next ? ' · 下一件' : ''),
      trailing: owned ? 'check' : next ? undefined : 'text',
      text: next ? undefined : owned ? undefined : '未解锁',
      price: next ? item.cost : null,
      action: next ? 'lifeBuy' : owned ? 'lifeOwned' : 'lifeInfo',
      dim: !owned && !next
    };
  });
}
function drawLifeCategoryPage(ctx, box, data) {
  const idx = clamp(Number(data && data.index) || 0, 0, CONFIG.lifeCategories.length - 1);
  lifeCat = idx;
  const cat = CONFIG.lifeCategories[idx];
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  const rows = buildLifeRows();
  const sections = [{
    title: cat.name,
    note: getLifeLevel(idx) + '/' + cat.items.length + ' · 集齐 +' + CONFIG.lifeCompleteBonus + '%',
    rows
  }];
  const contentH = sectionsHeight(sections, LIFE_ROW_H);
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  drawSections(ctx, sections, box.x, vp.y, box.w, 'lifecat', uiDrawer.scroll, vp, LIFE_ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}
function drawStagePage(ctx, box) {
  drawLifeStage(ctx, box, box.y);
}
function drawLifeStage(ctx, box, top) {
  const stage = getFarmStageConfig();
  const next = getNextFarmStage();
  const actionH = 54;
  const vp = { x: box.x, y: top, w: box.w, h: box.y + box.h - top - actionH };
  const contentH = next ? 224 : 86;
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  let y = top - uiDrawer.scroll;
  // 当前阶段
  fillRR(ctx, box.x, y, box.w, 76, 15, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, y, box.w, 76, 15); ctx.stroke();
  drawEmoji(ctx, stage.icon, box.x + 30, y + 30, 24);
  text(ctx, stage.name, box.x + 56, y + 24, 16, THEME.ink, 600);
  text(ctx, '蛋价加成 +' + Math.round(stage.priceBonus * 100) + '%', box.x + 56, y + 45, 11, THEME.goldDeep, 600);
  text(ctx, '当前阶段', box.x + box.w - 14, y + 18, 9.5, THEME.ink3, 500, 'right');
  y += 86;
  if (next) {
    fillRR(ctx, box.x, y, box.w, 138, 15, 'rgba(255,251,238,.9)');
    ctx.strokeStyle = 'rgba(218,179,77,.28)'; ctx.lineWidth = 1;
    rrPath(ctx, box.x, y, box.w, 138, 15); ctx.stroke();
    drawEmoji(ctx, next.icon, box.x + 30, y + 26, 22);
    text(ctx, '下一站 · ' + next.name, box.x + 56, y + 21, 15, THEME.ink, 600);
    text(ctx, '持有 ' + fmt(next.requirement) + ' 金币即可升级', box.x + 56, y + 39, 10.5, THEME.ink2, 500);
    const pct = clamp(state.coins / Math.max(1, next.requirement), 0, 1);
    fillRR(ctx, box.x + 14, y + 56, box.w - 28, 5, 2.5, 'rgba(0,0,0,.06)');
    fillRR(ctx, box.x + 14, y + 56, Math.max(3, (box.w - 28) * pct), 5, 2.5, '#DDB44B');
    text(ctx, fmt(state.coins) + ' / ' + fmt(next.requirement), box.x + 14, y + 74, 9.5, THEME.ink3, 500);
    text(ctx, '奖励：' + next.reward, box.x + 14, y + 92, 10.2, THEME.goldDeep, 500, 'left', null, box.w - 28);
    text(ctx, '升级会重置鸡、蛋与设备；金币、收藏、口碑、日记与荣誉母鸡会保留', box.x + 14, y + 111, 9.2, THEME.coralDeep, 500, 'left', null, box.w - 28);
  }
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  const afford = !!next && state.coins >= next.requirement;
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h },
    !next ? '已达到最高农场阶段' : afford ? '升级到 ' + next.name : '还差 ' + fmt(next.requirement - state.coins) + ' 金币',
    null, 'prestige', { affordable: afford });
}

/* =========================================================
   里程碑
   ========================================================= */
function drawMilestonesPage(ctx, box) {
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  const rows = MILESTONES.map(m => {
    const done = (state.milestones || []).indexOf(m.id) >= 0;
    const prog = done ? '' : (m.progress ? m.progress(state) : '');
    return {
      id: m.id, emoji: m.icon, tone: done ? 'green' : 'gold',
      title: m.name, sub: m.desc + (prog ? ' · ' + prog : ''),
      trailing: done ? 'check' : 'price', price: done ? null : m.reward,
      action: done ? 'milestoneOwned' : 'milestoneInfo'
    };
  });
  const contentH = sectionsHeight([{ title: '达成即得金币奖励', rows }], ROW_H) + 12;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  drawSections(ctx, [{ title: '达成即得金币奖励', rows }], box.x, vp.y, box.w, 'milestones', uiDrawer.scroll, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

/* =========================================================
   设置
   ========================================================= */
function drawSettingsPage(ctx, box) {
  const weather = getWeather();
  const sections = [
    {
      title: '通用',
      rows: [
        { id: 'sound', emoji: state.soundOn ? '🔊' : '🔇', tone: state.soundOn ? 'green' : 'gray', title: '音效', sub: state.soundOn ? '已开启' : '已关闭', trailing: 'switch', switchOn: state.soundOn, action: 'toggleSound' },
        { id: 'world', emoji: weather.icon, tone: 'blue', title: '天气与行情', sub: weather.name + ' · 第 ' + state.dayNumber + ' 天', nav: 'world', trailing: 'chevron', feature: 'world' },
        { id: 'daily', emoji: '📋', tone: 'green', title: '今日清单', sub: getDailyDoneCount() + '/3' + (isDailyChestReady() ? ' · 宝箱可领取' : ' · 完成领宝箱'), nav: 'daily', trailing: 'chevron', feature: 'daily' },
        { id: 'orders', emoji: '📦', tone: 'gold', title: '村民订单', sub: (state.orders || []).length + '/' + CONFIG.orderSlots + ' 个订单 · 口碑 Lv.' + getReputationLevel(), nav: 'orders', trailing: 'chevron', feature: 'orders' },
        { id: 'login', emoji: '📅', tone: 'green', title: '7 天签到', sub: state.loginClaimed ? '今天已签到 · 明天再来' : '今天还有一份礼物', nav: 'login', trailing: 'chevron', feature: 'login' },
        { id: 'decor', emoji: '🎨', tone: 'coral', title: '农场布置', sub: '栅栏、小路、鸡舍屋顶和灯光颜色', nav: 'decor', trailing: 'chevron', feature: 'decor' },
        { id: 'friends', emoji: '👋', tone: 'blue', title: '好友农场榜', sub: (Platform.hasOpenDataContext && Platform.hasOpenDataContext()) ? '看看朋友们的农场' : '微信小游戏内查看好友排行', nav: 'friends', trailing: 'chevron', feature: 'friends' },
        { id: 'diary', emoji: '📖', tone: 'coral', title: '农场日记', sub: (state.diary || []).length + ' 条记录 · 看看一路走来的故事', nav: 'diary', trailing: 'chevron', feature: 'diary' },
        { id: 'legacy', emoji: '🏅', tone: 'gold', title: '传承与名册', sub: (state.honorHens || []).length + ' 只荣誉母鸡 · ' + (state.postcards || []).length + ' 张老农场明信片', nav: 'legacy', trailing: 'chevron', feature: 'legacy' },
        { id: 'milestones', emoji: '🏆', tone: 'gold', title: '里程碑', sub: '已完成 ' + (state.milestones || []).length + '/' + MILESTONES.length + ' · 达成即奖金币', nav: 'milestones', trailing: 'chevron', feature: 'milestones' },
        { id: 'help', emoji: '🧭', tone: 'gold', title: '玩法说明', sub: '一分钟看懂农场', nav: 'help', trailing: 'chevron' },
        { id: 'sharePostcard', emoji: '💌', tone: 'coral', title: '分享明信片', sub: '把农场装进一张明信片', action: 'sharePostcard', trailing: 'chevron', feature: 'postcard' },
        { id: 'photoMode', emoji: '📷', tone: 'blue', title: '拍照模式', sub: '隐藏界面，保存一张干净农场照', action: 'photoMode', trailing: 'chevron', feature: 'photo' }
      ].filter(r => !r.feature || isFeatureUnlocked(r.feature))
    },
    {
      title: '数据',
      rows: [
        { id: 'reset', emoji: '🧹', tone: 'red', title: '重置农场', sub: '清空所有进度，重新开始', action: 'reset', trailing: 'chevron', danger: true }
      ]
    }
  ];
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  const contentH = sectionsHeight(sections, ROW_H) + 42;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  drawSections(ctx, sections, box.x, vp.y, box.w, 'settings', uiDrawer.scroll, vp, ROW_H);
  const footY = vp.y - uiDrawer.scroll + sectionsHeight(sections, ROW_H) + 8;
  text(ctx, '进度会自动保存在本机', box.x + box.w / 2, footY, 10, THEME.ink3, 500, 'center');
  text(ctx, '咕咕农场 2.0', box.x + box.w / 2, footY + 16, 10, THEME.ink3, 500, 'center');
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

/* =========================================================
   第一天：命名 / 开张礼 / 今日清单 / 村民订单
   ========================================================= */
function drawNamePage(ctx, box) {
  drawInfoCard(ctx, box.x, box.y, box.w, 52, '第一只母鸡会一直陪着你。给她起个名字吧，点一下就好。', 'warm');
  const rows = CONFIG.starterNames.map((name, i) => ({
    id: 'name' + i, emoji: '🐔', tone: i === 0 ? 'coral' : 'gold',
    title: name, sub: i === 0 ? '推荐 · 默认名字' : '也可以叫这个名字',
    action: 'pickName' + i, trailing: 'chevron'
  }));
  const listY = box.y + 62;
  const vp = { x: box.x, y: listY, w: box.w, h: box.h - 62 };
  const sections = [{ title: '名字', rows }];
  const contentH = sectionsHeight(sections, ROW_H);
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  drawSections(ctx, sections, box.x, vp.y, box.w, 'name', uiDrawer.scroll, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}
function drawGiftPage(ctx, box) {
  drawInfoCard(ctx, box.x, box.y, box.w, 56, '老主顾送来一份开张礼。选一个你喜欢的，它会一直生效。', 'warm');
  const rows = [
    { id: 'giftHens', emoji: '🐔', tone: 'green', title: '3 只母鸡', sub: '立刻加入鸡舍，产蛋更快', action: 'giftHens', trailing: 'text', text: '选择' },
    { id: 'giftCoins', emoji: '🪙', tone: 'gold', title: '300 金币', sub: '想买什么就买什么', action: 'giftCoins', trailing: 'text', text: '选择' },
    { id: 'giftGolden', emoji: '✨', tone: 'violet', title: '金蛋概率 +2%', sub: '永久生效，细水长流', action: 'giftGolden', trailing: 'text', text: '选择' }
  ];
  const listY = box.y + 66;
  const vp = { x: box.x, y: listY, w: box.w, h: box.h - 66 };
  const sections = [{ title: '开张礼', rows }];
  const contentH = sectionsHeight(sections, ROW_H);
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  drawSections(ctx, sections, box.x, vp.y, box.w, 'gift', uiDrawer.scroll, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}
function drawDailyPage(ctx, box) {
  const claimed = state.dailyClaimed || [false, false, false];
  const rows = DAILY_TASKS.map((task, i) => {
    const progress = Math.min(task.target, task.get(state));
    const ready = progress >= task.target;
    const done = !!claimed[i];
    return {
      id: 'daily' + i, emoji: task.icon, tone: done ? 'green' : ready ? 'gold' : 'gray',
      title: task.title,
      sub: done ? '已领取' : progress + ' / ' + task.target + ' · 奖励 ' + task.reward + ' 金币',
      trailing: done ? 'check' : ready ? 'text' : undefined,
      text: ready && !done ? '领取' : undefined,
      textColor: THEME.goldDeep,
      action: ready && !done ? 'daily' + i : null,
      dim: !ready && !done
    };
  });
  const actionH = 54;
  const rowH = 48;
  const loginH = 38;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  const sections = [{ title: '今天的小事', note: '每天 0 点刷新', rows }];
  const contentH = loginH + 10 + sectionsHeight(sections, rowH) + 8;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  const loginY = box.y + oy;
  fillRR(ctx, box.x, loginY, box.w, loginH, 12, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, loginY, box.w, loginH, 12); ctx.stroke();
  drawEmoji(ctx, '📅', box.x + 22, loginY + 19, 15);
  text(ctx, '7 天签到', box.x + 40, loginY + 13, 12.5, THEME.ink, 600);
  text(ctx, state.loginClaimed
    ? '今天已签到 · 明天再来'
    : '第 ' + ((Number(state.loginDay) || 0) + 1) + ' 天奖励待领取'
      + ((Number(state.loginShields) || 0) > 0 ? ' · 补签券 ×' + state.loginShields : ''),
    box.x + 40, loginY + 28, 8.8, THEME.ink2, 400);
  drawChevron(ctx, box.x + box.w - 16, loginY + 19, THEME.ink3);
  addHit(DRAWER_HITS, 'daily-login', box.x, loginY, box.w, loginH, {
    kind: 'row', row: { nav: 'login', title: '7 天签到' }, pageId: 'daily'
  });
  drawSections(ctx, sections, box.x, box.y + loginH + 10, box.w, 'daily', uiDrawer.scroll, vp, rowH);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  const ready = isDailyChestReady();
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h },
    state.dailyChestClaimed ? '今日宝箱已领取' : ready ? '领取今日宝箱 · 60 金币 + 金蛋' : '完成全部 3 项后领取宝箱',
    null, 'dailyChest', { affordable: ready });
}
function drawOrdersPage(ctx, box) {
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  const orders = state.orders || [];
  const contentH = 84 + orders.length * 118 + (CONFIG.orderSlots - orders.length) * 74 + 60;
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  let y = box.y - uiDrawer.scroll;

  // 口碑
  const lv = getReputationLevel();
  const nextAt = getNextReputationAt();
  const prevAt = CONFIG.reputationLevels[lv] || 0;
  const rep = Number(state.reputation) || 0;
  const pct = nextAt ? clamp((rep - prevAt) / Math.max(1, nextAt - prevAt), 0, 1) : 1;
  fillRR(ctx, box.x, y, box.w, 74, 16, linear(ctx, box.x, y, box.x + box.w, y + 74, [[0, '#FFF9E8'], [1, '#FFFDF6']]));
  ctx.strokeStyle = 'rgba(218,179,77,.24)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, y, box.w, 74, 16); ctx.stroke();
  drawEmoji(ctx, '⭐', box.x + 26, y + 26, 20);
  text(ctx, '口碑 Lv.' + lv + ' · ' + getReputationLevelName(), box.x + 48, y + 20, 14, THEME.ink, 600);
  text(ctx, '蛋价永久 +' + getReputationBonusPercent().toFixed(1) + '%', box.x + 48, y + 39, 10.5, THEME.goldDeep, 600);
  text(ctx, '完成订单 +1 口碑 · 升级解锁新客户 · 已完成 ' + (state.ordersDone || 0) + ' 单', box.x + 14, y + 58, 9.2, THEME.ink3, 500);
  fillRR(ctx, box.x + 14, y + 66, box.w - 28, 4, 2, 'rgba(0,0,0,.06)');
  fillRR(ctx, box.x + 14, y + 66, Math.max(3, (box.w - 28) * pct), 4, 2, THEME.gold);
  y += 84;

  orders.forEach((order) => {
    fillRR(ctx, box.x, y, box.w, 108, 15, THEME.surface);
    ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
    rrPath(ctx, box.x, y, box.w, 108, 15); ctx.stroke();
    drawEmoji(ctx, order.icon, box.x + 27, y + 28, 22);
    text(ctx, order.customer, box.x + 50, y + 20, 14.5, THEME.ink, 600);
    const lines = wrapLines(ctx, order.line, box.w - 64, 9.6, 400).slice(0, 2);
    lines.forEach((l, i) => text(ctx, l, box.x + 50, y + 36 + i * 13, 9.6, THEME.ink2, 400));
    const typeLabel = order.type === 'golden' ? '金蛋' : order.type === 'processed' ? '加工蛋' : '任意鸡蛋';
    text(ctx, typeLabel + ' ' + Math.min(order.target, order.progress) + ' / ' + order.target, box.x + 14, y + 72, 10, THEME.ink, 600);
    text(ctx, '+' + fmt(order.rewardCoins) + ' 金币'
      + (order.rewardGolden ? ' + 金蛋×' + order.rewardGolden : ''), box.x + box.w - 14, y + 72, 9.2, THEME.goldDeep, 600, 'right');
    const p = clamp(order.progress / Math.max(1, order.target), 0, 1);
    fillRR(ctx, box.x + 14, y + 84, box.w - 28, 6, 3, 'rgba(0,0,0,.07)');
    fillRR(ctx, box.x + 14, y + 84, Math.max(3, (box.w - 28) * p), 6, 3, THEME.gold);
    y += 118;
  });
  const empty = Math.max(0, CONFIG.orderSlots - orders.length);
  for (let i = 0; i < empty; i++) {
    fillRR(ctx, box.x, y, box.w, 64, 14, 'rgba(255,255,255,.45)');
    ctx.strokeStyle = 'rgba(120,130,120,.16)'; ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    rrPath(ctx, box.x, y, box.w, 64, 14); ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, '下一位客人正在路上…', box.x + box.w / 2, y + 26, 11, THEME.ink3, 500, 'center');
    text(ctx, '订单完成后约 3 秒补位', box.x + box.w / 2, y + 44, 9, THEME.ink3, 400, 'center');
    y += 74;
  }
  text(ctx, '卖出的鸡蛋会自动计入订单进度，完成时自动结算。', box.x, y + 8, 9.5, THEME.ink3, 400, 'left', null, box.w);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

function drawDiaryPage(ctx, box) {
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  const entries = (state.diary || []).slice().reverse();
  const contentH = Math.max(90, entries.length * 66 + 10);
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  let y = box.y - uiDrawer.scroll;
  if (!entries.length) {
    drawInfoCard(ctx, box.x, y, box.w, 74, '还没有故事。去收蛋、完成订单、升级农场，日记会自己写。', 'warm');
  }
  entries.forEach((entry) => {
    fillRR(ctx, box.x, y, box.w, 58, 14, THEME.surface);
    ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
    rrPath(ctx, box.x, y, box.w, 58, 14); ctx.stroke();
    fillRR(ctx, box.x + 12, y + 12, 32, 32, 10, THEME.greenSoft);
    drawEmoji(ctx, entry.icon || '📝', box.x + 28, y + 29, 16);
    const lines = wrapLines(ctx, entry.text, box.w - 70, 10.5, 400).slice(0, 2);
    lines.forEach((l, i) => text(ctx, l, box.x + 52, y + 20 + i * 15, 10.5, THEME.ink, i === 0 ? 600 : 400));
    text(ctx, '第 ' + entry.day + ' 天' + (entry.time ? ' · ' + entry.time : ''), box.x + 52, y + 48, 9, THEME.ink3, 400);
    y += 66;
  });
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h }, '生成明信片', null, 'sharePostcard');
}
function drawLegacyPage(ctx, box) {
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  const honor = state.honorHens || [];
  const postcards = state.postcards || [];
  const roster = state.roster || [];
  const sections = [];
  if (honor.length) {
    sections.push({
      title: '荣誉母鸡', note: '每只 +' + CONFIG.honorBonusPerHen + '% 蛋价',
      rows: honor.map((h, i) => ({
        id: 'honor' + i, emoji: '🏅', tone: 'gold', title: h.name,
        sub: '来自 ' + (CONFIG.farmStages[h.stage] ? CONFIG.farmStages[h.stage].name : '老农场') + ' · 第 ' + h.day + ' 天',
        trailing: 'text', text: '+' + CONFIG.honorBonusPerHen + '%'
      }))
    });
  }
  if (postcards.length) {
    sections.push({
      title: '老农场明信片', note: '一路走来的农场',
      rows: postcards.map((p, i) => ({
        id: 'post' + i, emoji: '💌', tone: 'coral',
        title: (CONFIG.farmStages[p.stage] ? CONFIG.farmStages[p.stage].name : '老农场') + '明信片',
        sub: '第 ' + p.day + ' 天 · 累计 ' + fmt(p.totalEggs) + ' 枚蛋',
        trailing: 'text', text: '已收藏'
      }))
    });
  }
  if (roster.length) {
    sections.push({
      title: '鸡舍名册', note: roster.length + ' 位成员',
      rows: roster.slice().reverse().map((h, i) => ({
        id: 'roster' + i, emoji: '🐔', tone: h.honor ? 'green' : 'gray',
        title: h.name,
        sub: '第 ' + h.bornDay + ' 天入住 · ' + h.note,
        trailing: 'text',
        text: (CONFIG.chickenBreeds[Math.max(0, Math.min(2, h.tier - 1))] || CONFIG.chickenBreeds[0]).short
      }))
    });
  }
  const contentH = 84 + (sections.length ? sectionsHeight(sections, ROW_H) : 90);
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  fillRR(ctx, box.x, box.y + oy, box.w, 74, 16, linear(ctx, box.x, box.y + oy, box.x + box.w, box.y + oy + 74, [[0, '#FFF9E8'], [1, '#FFFDF6']]));
  ctx.strokeStyle = 'rgba(218,179,77,.24)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, box.y + oy, box.w, 74, 16); ctx.stroke();
  drawEmoji(ctx, '🏅', box.x + 26, box.y + oy + 25, 20);
  text(ctx, '农场传承', box.x + 48, box.y + oy + 20, 14, THEME.ink, 600);
  text(ctx, '荣誉加成 +' + getHonorBonusPercent() + '% · ' + honor.length + ' 只荣誉母鸡 · ' + postcards.length + ' 张明信片',
    box.x + 48, box.y + oy + 39, 9.5, THEME.goldDeep, 500);
  text(ctx, '老农场不会被忘记，它会变成新家墙上的一张明信片。', box.x + 14, box.y + oy + 58, 9.2, THEME.ink3, 400);
  if (sections.length) {
    drawSections(ctx, sections, box.x, box.y + 84, box.w, 'legacy', uiDrawer.scroll, vp, ROW_H);
  } else {
    drawInfoCard(ctx, box.x, box.y + oy + 84, box.w, 66, '还没有传承记录。升级农场阶段后，老农场会变成一张明信片，荣誉母鸡也会搬进新家。', 'warm');
  }
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h }, '生成明信片', null, 'sharePostcard');
}

/* =========================================================
   天气
   ========================================================= */
function drawWorldPage(ctx, box) {
  const season = getSeason();
  const weather = getWeather();
  const prod = getEnvironmentProductionModifier();
  const price = getEnvironmentPriceModifier();
  const night = isNightTime();
  const fast = isNightLayBlocked();
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  const contentH = 352;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  let y = box.y - uiDrawer.scroll;
  fillRR(ctx, box.x, y, box.w, 78, 15, linear(ctx, box.x, y, box.x + box.w, y + 78, [[0, '#F1FAFF'], [1, '#FFF8E8']]));
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, y, box.w, 78, 15); ctx.stroke();
  drawEmoji(ctx, season.icon, box.x + 30, y + 29, 24);
  text(ctx, season.name + ' · 第 ' + state.dayNumber + ' 天', box.x + 58, y + 23, 15.5, THEME.ink, 600);
  text(ctx, formatClock() + ' · ' + getDayPeriodName(), box.x + 58, y + 42, 10.5, THEME.ink2, 500);
  text(ctx, weather.icon + ' ' + weather.name, box.x + 14, y + 64, 11.5, THEME.ink2, 600);
  const pill = '行情 ×' + price.toFixed(2);
  const pw = textWidth(ctx, pill, 9.8, 600) + 18;
  fillRR(ctx, box.x + box.w - pw - 12, y + 53, pw, 22, 11, 'rgba(255,240,193,.85)');
  text(ctx, pill, box.x + box.w - pw / 2 - 12, y + 64, 9.8, THEME.goldDeep, 600, 'center');
  y += 88;
  const gap = 8;
  const mw = (box.w - gap) / 2;
  drawWorldMetric(ctx, box.x, y, mw, 54, '产蛋速度', '×' + prod.toFixed(2), prod >= 1 ? '状态不错' : '略受影响', prod >= 1 ? 'mint' : 'coral');
  drawWorldMetric(ctx, box.x + mw + gap, y, mw, 54, '蛋价行情', '×' + price.toFixed(2), price >= 1.1 ? '行情走高' : price < .95 ? '行情偏低' : '平稳', price >= 1.1 ? 'gold' : 'paper');
  y += 64;
  // 明日预报：今天的预报就是明天的天气，收音机不是摆设
  ensureForecast();
  const fw = CONFIG.weathers[state.forecastWeatherKey] || weather;
  const fMarket = Number(state.forecastMarketFactor) || 1;
  const fPrice = getSeason().price * fw.price * fMarket;
  fillRR(ctx, box.x, y, box.w, 76, 13, 'rgba(240,250,255,.78)');
  ctx.strokeStyle = 'rgba(90,160,190,.16)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, y, box.w, 76, 13); ctx.stroke();
  text(ctx, '明日预报', box.x + 12, y + 15, 9.5, THEME.blueDeep, 600);
  drawEmoji(ctx, fw.icon, box.x + 26, y + 38, 20);
  text(ctx, fw.name + ' · 行情 ×' + fMarket.toFixed(2), box.x + 48, y + 31, 12, THEME.ink, 600);
  const advice = fw.production < 0.9
    ? '明天产蛋会变慢：记得补满饲料，夜里可以开灯。'
    : (fPrice > 1.1 ? '明天蛋价走高：适合多卖一些。' : '天气平稳，按自己的节奏来。');
  const adviceLines = wrapLines(ctx, advice, box.w - 64, 9.2, 400).slice(0, 2);
  adviceLines.forEach((l, i) => text(ctx, l, box.x + 48, y + 46 + i * 12, 9.2, THEME.ink2, 400));
  text(ctx, '产蛋 ×' + (getSeason().production * fw.production).toFixed(2) + ' · 蛋价 ×' + fPrice.toFixed(2),
    box.x + box.w - 12, y + 15, 8.8, THEME.ink3, 500, 'right');
  y += 86;
  fillRR(ctx, box.x, y, box.w, 62, 13, state.activeIncident ? 'rgba(255,245,233,.96)' : THEME.surface);
  ctx.strokeStyle = state.activeIncident ? 'rgba(235,184,133,.5)' : 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, y, box.w, 62, 13); ctx.stroke();
  text(ctx, '突发事件', box.x + 12, y + 15, 9.5, THEME.ink2, 600);
  if (state.activeIncident) {
    drawEmoji(ctx, state.activeIncident.icon, box.x + 22, y + 38, 18);
    text(ctx, state.activeIncident.name, box.x + 40, y + 33, 13.5, THEME.coralDeep, 600);
    text(ctx, fitText(ctx, state.activeIncident.desc, box.w - 80, 9.6, 400), box.x + 40, y + 49, 9.6, THEME.ink2, 400);
    text(ctx, Math.ceil(state.activeIncident.remainingMs / 1000) + '秒', box.x + box.w - 12, y + 15, 9.5, THEME.goldDeep, 600, 'right');
  } else {
    text(ctx, '一切平安，农场照常运转。', box.x + 12, y + 38, 11.5, THEME.ink2, 500);
    text(ctx, '下一场事件可能在几分钟后到来', box.x + 12, y + 53, 9.6, THEME.ink3, 400);
  }
  y += 70;
  const tip = night
    ? (fast ? '母鸡睡觉中，夜晚快进 ×' + CONFIG.nightSleepTimeScale + '；开灯可让它们继续下蛋。' : '夜间照明中，母鸡会继续下蛋。')
    : '游戏内 1 天约 10 分钟，天气与行情每天变化。';
  const lines = wrapLines(ctx, tip, box.w, 10, 400);
  lines.forEach((l, i) => text(ctx, l, box.x, y + i * 15, 10, THEME.ink3, 400));
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}
function drawLoginPage(ctx, box) {
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  const day = clamp(Number(state.loginDay) || 0, 0, CONFIG.loginCycleDays - 1);
  const claimed = !!state.loginClaimed;
  const cols = 4;
  const gap = 8;
  const cw = (box.w - gap * (cols - 1)) / cols;
  const ch = 86;
  const contentH = 76 + 2 * (ch + gap) + 10;
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  fillRR(ctx, box.x, box.y + oy, box.w, 66, 15, linear(ctx, box.x, box.y + oy, box.x + box.w, box.y + oy + 66, [[0, '#FFF9E8'], [1, '#FFFDF6']]));
  ctx.strokeStyle = 'rgba(218,179,77,.24)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, box.y + oy, box.w, 66, 15); ctx.stroke();
  drawEmoji(ctx, '📅', box.x + 26, box.y + oy + 24, 20);
  text(ctx, '连续签到 · 第 ' + (day + 1) + ' 天', box.x + 48, box.y + oy + 19, 14, THEME.ink, 600);
  text(ctx, '补签券 ×' + (Number(state.loginShields) || 0) + ' · 漏签一天消耗一张，否则从第 1 天重新开始',
    box.x + 48, box.y + oy + 38, 9.2, THEME.ink2, 400);
  text(ctx, claimed ? '今天已经收下礼物，明天再来。' : '今天的礼物在下面等你。', box.x + 14, box.y + oy + 54, 9.2, THEME.goldDeep, 500);
  const gridY = box.y + 76 + oy;
  for (let i = 0; i < CONFIG.loginCycleDays; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = box.x + col * (cw + gap);
    const y = gridY + row * (ch + gap);
    const isToday = i === day;
    const past = i < day;
    const reward = CONFIG.loginRewards[i] || {};
    fillRR(ctx, x, y, cw, ch, 13, isToday ? '#FFF9E8' : past ? '#F1F0EC' : THEME.surface);
    ctx.strokeStyle = isToday ? 'rgba(218,179,77,.55)' : 'rgba(28,28,30,.05)';
    ctx.lineWidth = isToday ? 1.6 : 1;
    rrPath(ctx, x, y, cw, ch, 13); ctx.stroke();
    text(ctx, '第 ' + (i + 1) + ' 天', x + cw / 2, y + 14, 9.5, past ? THEME.ink3 : THEME.ink2, 600, 'center');
    drawEmoji(ctx, reward.golden ? '✨' : '🪙', x + cw / 2, y + 38, 18);
    const label = reward.golden
      ? (reward.coins ? reward.coins + '币+蛋' : '金蛋 ×' + reward.golden)
      : (reward.coins ? reward.coins + ' 金币' : '礼物');
    text(ctx, label, x + cw / 2, y + 60, 8.6, isToday ? THEME.goldDeep : THEME.ink2, 600, 'center', null, cw - 8);
    if (past || (isToday && claimed)) {
      circle(ctx, x + cw - 11, y + 11, 7, THEME.green);
      drawIcon(ctx, 'check', x + cw - 11, y + 11, 8, '#FFFFFF', 2);
    } else if (isToday) {
      const pulse = 0.65 + 0.35 * Math.sin(nowMs() / 240);
      ctx.globalAlpha = pulse;
      circle(ctx, x + cw - 11, y + 11, 6, THEME.coral);
      ctx.globalAlpha = 1;
      text(ctx, '!', x + cw - 11, y + 11.5, 7, '#FFFFFF', 700, 'center');
    }
  }
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h },
    claimed ? '今天已签到 · 明天再来' : '领取第 ' + (day + 1) + ' 天奖励',
    null, 'loginClaim', { affordable: !claimed });
}

function drawDecorPage(ctx, box) {
  const kinds = ['fence', 'path', 'roof', 'lamp'];
  const titles = { fence: '栅栏', path: '小路', roof: '鸡舍屋顶', lamp: '灯光' };
  const sections = kinds.map((kind) => {
    const list = CONFIG.decor[kind] || [];
    const current = (state.decor && state.decor[kind]) || 0;
    const rows = list.map((item, i) => {
      const unlocked = isDecorUnlocked(kind, i);
      const isCurrent = i === current;
      return {
        id: kind + i, emoji: item.icon, tone: isCurrent ? 'green' : unlocked ? 'gold' : 'gray',
        title: item.name,
        sub: isCurrent ? '使用中' : unlocked ? '点击换上' : (getDecorRequirementText(kind, i) || '未解锁'),
        trailing: isCurrent ? 'check' : unlocked ? 'chevron' : 'text',
        text: !unlocked ? '未解锁' : undefined,
        action: 'decor:' + kind + ':' + i,
        dim: !unlocked
      };
    });
    return { title: titles[kind] || kind, note: '当前：' + (list[current] ? list[current].name : ''), rows };
  });
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  const contentH = 56 + sectionsHeight(sections, ROW_H) + 8;
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  drawInfoCard(ctx, box.x, box.y + oy, box.w, 46, '装饰会立刻出现在农场和农庄里，随时可以换回来。', 'warm');
  drawSections(ctx, sections, box.x, box.y + 56, box.w, 'decor', uiDrawer.scroll, vp, ROW_H);
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

function drawFriendsPage(ctx, box) {
  const hasOpen = !!(Platform.hasOpenDataContext && Platform.hasOpenDataContext());
  const actionH = 54;
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h - actionH };
  uiDrawer.friendBoard = null;

  if (hasOpen) {
    // 好友榜占满整个检查器；滚动交给 sharedCanvas 子域处理
    uiDrawer.viewport = vp;
    uiDrawer.scrollMax = 0;
    uiDrawer.scroll = 0;
    const shared = Platform.getSharedCanvas();
    ctx.save();
    ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
    // 主域负责卡片背景；子域 sharedCanvas 保持透明
    fillRR(ctx, box.x, vp.y, box.w, vp.h, 14, THEME.surface);
    ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
    rrPath(ctx, box.x, vp.y, box.w, vp.h, 14); ctx.stroke();
    if (shared && shared.width > 0 && shared.height > 0) {
      try {
        ctx.save();
        rrPath(ctx, box.x, vp.y, box.w, vp.h, 14);
        ctx.clip();
        // 源尺寸用 sharedCanvas 的物理像素，目标用逻辑坐标，避免高 DPI 下糊掉
        ctx.drawImage(shared, 0, 0, shared.width, shared.height, box.x, vp.y, box.w, vp.h);
        ctx.restore();
      } catch (err) {
        drawInfoCard(ctx, box.x, vp.y, box.w, 64, '好友数据暂时读取失败，点下方「刷新好友榜」再试一次。', 'warm');
      }
    } else {
      drawInfoCard(ctx, box.x, vp.y, box.w, 64, '正在读取好友数据… 如果一直不显示，点下方「刷新好友榜」。', 'warm');
    }
    ctx.restore();
    uiDrawer.friendBoard = { x: box.x, y: vp.y, w: box.w, h: vp.h };
    drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h }, '刷新好友榜', null, 'friendsRefresh');
    return;
  }

  // 浏览器 / 无开放数据域：本地农场卡 + 说明
  const contentH = 8 + 46 + 8 + 34 + 10;
  uiDrawer.viewport = vp;
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  const oy = -uiDrawer.scroll;
  let y = box.y + oy;
  fillRR(ctx, box.x, y, box.w, 46, 13, THEME.surface);
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, box.x, y, box.w, 46, 13); ctx.stroke();
  drawEmoji(ctx, '🏡', box.x + 23, y + 23, 17);
  text(ctx, '我的农场', box.x + 40, y + 15, 12, THEME.ink, 600);
  text(ctx, (state.starterHenName || '咕咕') + ' · 第 ' + state.dayNumber + ' 天 · 累计 ' + fmt(state.totalEggs) + ' 枚蛋',
    box.x + 40, y + 31, 9, THEME.ink2, 500);
  text(ctx, '口碑 Lv.' + getReputationLevel() + ' · 生活 ' + getLifePoints(), box.x + box.w - 12, y + 15, 8.8, THEME.goldDeep, 600, 'right');
  text(ctx, '母鸡 ' + state.hens + ' 只 · ' + getFarmStageConfig().name, box.x + box.w - 12, y + 31, 8.8, THEME.ink3, 500, 'right');
  y += 54;
  const note = '好友农场榜需要在微信小游戏中打开；浏览器预览只能看到自己的农场。把明信片分享给朋友，邀请他们一起来玩。';
  wrapLines(ctx, note, box.w - 4, 9.3, 400).forEach((line, i) => {
    text(ctx, line, box.x + 2, y + i * 14, 9.3, THEME.ink3, 400);
  });
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
  drawPrimaryBar(ctx, { x: box.x, y: box.y, w: box.w, h: box.h }, '生成明信片', null, 'sharePostcard');
}

function drawWorldMetric(ctx, x, y, w, h, label, value, note, tone) {
  const bgs = { mint: ['#F1FFF8', '#E2F6EC'], gold: ['#FFFCEB', '#FFF3CA'], coral: ['#FFF3ED', '#FFE8DE'], paper: ['#FFFFFF', '#FAF9F5'] };
  const b = bgs[tone] || bgs.paper;
  fillRR(ctx, x, y, w, h, 12, linear(ctx, x, y, x + w, y + h, [[0, b[0]], [1, b[1]]]));
  ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
  rrPath(ctx, x, y, w, h, 12); ctx.stroke();
  text(ctx, label, x + 11, y + 15, 9.5, THEME.ink2, 500);
  text(ctx, value, x + 11, y + 35, 16, tone === 'gold' ? THEME.goldDeep : THEME.ink, 600);
  text(ctx, note, x + w - 11, y + 35, 9.2, THEME.ink3, 500, 'right');
}

/* =========================================================
   帮助
   ========================================================= */
function drawHelpPage(ctx, box) {
  const tips = [
    ['收蛋卖蛋', '轻点地上的蛋送进接蛋窝；再点窝里的蛋，卖给卖蛋机。轻点母鸡还能摸摸它。'],
    ['场景即入口', '点物件会就地弹出小浮层，升级、开关、补货直接完成；点加工站和卖蛋机升级生产线，点传送带右端的加号建造/升级。'],
    ['升级提示', '场景里只保留 1 个带文字的主推荐；其他可升级物件用安静的小圆点提示，缺料和夜间没开灯会优先提醒。'],
    ['离线结算', '离开后鸡群继续运转：前 8 小时全额，8-12 小时按 50%，最多补算 12 小时；回来时鸡舍门口会出现一个木箱。'],
    ['里程碑', '菜单里的「里程碑」有 15 个小目标，达成即得金币奖励，跟着它玩不迷路。'],
    ['订单与口碑', '订单板同时保留 3 个订单，卖出鸡蛋自动计入；完成订单得金币/金蛋和口碑，口碑等级永久提升蛋价。'],
    ['渐进解锁', '先跑顺收蛋→卖蛋→补料→买鸡；手工收蛋和卖蛋多了，会依次解锁上层传送带、下层传送带、自动管道、清洗站、订单、公鸡和农庄生活。解锁后仍需花金币建造，解锁时基本都买得起。'],
    ['天气与事件', '天气页有「明日预报」，预报会真实决定第二天的天气和行情；狐狸、老鼠、狗狗、观光团等会在场景里演出。'],
    ['签到与传承', '第二次进入游戏后开放每日清单和 7 天签到；农场日记和传承与名册在农庄生活开放后可用。'],
    ['照顾鸡群', '轻点食物罐和清水罐即可补货。缺料时母鸡会停下来等待。'],
    ['农庄生活', '点远处的小屋可以查看「农场梦想」进度；第 2 天且累计 200 枚蛋后，推镜进入农庄生活。点房子、汽车、房车、餐桌和陈列柜收藏，点路牌升级农场阶段；点门口小路回农场。'],
    ['昼夜与氛围', '第 1 天没有夜晚，安心熟悉循环；第 2 天开始昼夜变化。点留声机会播放轻快的农场小调，还能加速产蛋；点路灯开关夜间照明，20:00-04:00 母鸡会睡觉，灯光能让它们继续下蛋。'],
    ['狗窝守卫', '农庄生活开放后会先来一次狐狸事件，随后可以建狗窝；狐狸和老鼠会来偷蛋偷粮，狗狗会按概率拦住它们。'],
    ['布置与拍照', '菜单里的「农场布置」可以换栅栏、小路、鸡舍屋顶和灯光颜色；「拍照模式」会隐藏界面，保存一张干净农场照。'],
    ['好友农场榜', '微信开放数据域好友榜按累计产蛋排序；浏览器预览只显示自己的农场卡。'],
    ['设置', '点左上角头像右下角的小齿轮，里面有音效、天气、今日清单、订单、7 天签到、农场日记、传承与名册、玩法说明、分享明信片和重置。生活收藏每类首件 +1%、集齐 +3%，再叠加每 10 点 +1%。']
  ];
  const rows = tips.map((tip, i) => {
    const lines = wrapLines(ctx, tip[1], box.w - 74, 10.8, 400);
    return { title: tip[0], lines, h: 24 + lines.length * 16 };
  });
  const contentH = rows.reduce((s, r) => s + r.h + 8, 0);
  const vp = { x: box.x, y: box.y, w: box.w, h: box.h };
  uiDrawer.scrollMax = Math.max(0, contentH - vp.h);
  uiDrawer.scroll = clamp(uiDrawer.scroll || 0, 0, uiDrawer.scrollMax);
  uiDrawer.viewport = vp;
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  let y = box.y - uiDrawer.scroll;
  rows.forEach((row, i) => {
    if (y + row.h >= vp.y - 2 && y <= vp.y + vp.h + 2) {
      fillRR(ctx, box.x, y, box.w, row.h, 13, THEME.surface);
      ctx.strokeStyle = 'rgba(28,28,30,.05)'; ctx.lineWidth = 1;
      rrPath(ctx, box.x, y, box.w, row.h, 13); ctx.stroke();
      circle(ctx, box.x + 22, y + 20, 11, THEME.greenSoft);
      text(ctx, String(i + 1), box.x + 22, y + 20.5, 10, THEME.green, 600, 'center');
      text(ctx, row.title, box.x + 42, y + 15, 13, THEME.ink, 600);
      row.lines.forEach((l, li) => text(ctx, l, box.x + 42, y + 32 + li * 16, 10.8, THEME.ink2, 400));
    }
    y += row.h + 8;
  });
  ctx.restore();
  drawScrollbar(vp, uiDrawer.scroll, uiDrawer.scrollMax);
}

/* =========================================================
   系统弹窗（重置 / 农场阶段）
   ========================================================= */
function openAlert(kindOrCfg) {
  if (kindOrCfg === 'prestige') {
    const next = getNextFarmStage();
    if (!next) { showToast('已经是最高农场阶段了', 'info', 1800); return; }
    if (state.coins < next.requirement) {
      showToast('升级到' + next.name + '需要持有 ' + fmt(next.requirement) + ' 金币', 'warn', 2200);
      return;
    }
    uiAlert = {
      kind: 'prestige',
      title: '升级到' + next.name + '？',
      message: '会重置母鸡、鸡蛋与设备；金币、生活收藏、口碑、日记和荣誉母鸡会保留。',
      detail: '新农场奖励：' + next.reward,
      confirmLabel: '升级',
      confirmTone: 'green'
    };
  } else if (kindOrCfg === 'reset') {
    uiAlert = {
      kind: 'reset',
      title: '重置农场？',
      message: '金币、母鸡、鸡蛋、设备与生活收藏都会清空，无法恢复。',
      detail: '',
      confirmLabel: '重置',
      confirmTone: 'red'
    };
  } else if (kindOrCfg && typeof kindOrCfg === 'object') {
    // 自定义弹窗：大额确认、离线收益结算等
    uiAlert = {
      kind: 'custom',
      title: kindOrCfg.title || '确认？',
      message: kindOrCfg.message || '',
      detail: kindOrCfg.detail || '',
      confirmLabel: kindOrCfg.confirmLabel || '确认',
      confirmTone: kindOrCfg.confirmTone || 'green',
      hideCancel: kindOrCfg.hideCancel === true,
      cancelLabel: kindOrCfg.cancelLabel || '取消',
      onConfirm: typeof kindOrCfg.onConfirm === 'function' ? kindOrCfg.onConfirm : null,
      onCancel: typeof kindOrCfg.onCancel === 'function' ? kindOrCfg.onCancel : null
    };
  } else {
    return;
  }
  alertAnim = 0;
  alertClosing = false;
  Sound.play('sheet');
  Platform.haptic('medium');
}
function drawAlertOverlay(t) {
  if (!uiAlert) return;
  const ctx = GameCtx;
  const a = clamp(alertAnim, 0, 1);
  const ease = 1 - Math.pow(1 - a, 3);
  ctx.save();
  ctx.fillStyle = 'rgba(14,20,17,' + (0.34 * ease).toFixed(3) + ')';
  ctx.fillRect(0, 0, DesignW, DesignH);
  const w = Math.min(330, Math.max(276, DesignW * 0.34));
  const msgLines = wrapLines(ctx, uiAlert.message, w - 40, 12, 400);
  const detailLines = uiAlert.detail ? wrapLines(ctx, uiAlert.detail, w - 40, 10.5, 400) : [];
  const h = 76 + msgLines.length * 17 + (detailLines.length ? 8 + detailLines.length * 15 : 0) + 66;
  const x = (DesignW - w) / 2;
  const y = (DesignH - h) / 2;
  ctx.translate(DesignW / 2, DesignH / 2);
  const scale = 0.94 + 0.06 * ease;
  ctx.scale(scale, scale);
  ctx.translate(-DesignW / 2, -DesignH / 2);
  withShadow(ctx, 'rgba(10,16,12,.3)', 34, 0, 14, () => {
    fillRR(ctx, x, y, w, h, 20, 'rgba(252,251,247,.98)');
  });
  text(ctx, uiAlert.title, x + w / 2, y + 30, 17, THEME.ink, 600, 'center', null, w - 32);
  let ty = y + 56;
  msgLines.forEach((l) => { text(ctx, l, x + 20, ty, 12, THEME.ink2, 400, 'left', null, w - 40); ty += 17; });
  if (detailLines.length) {
    ty += 4;
    detailLines.forEach((l) => { text(ctx, l, x + 20, ty, 10.5, THEME.goldDeep, 500, 'left', null, w - 40); ty += 15; });
  }
  const btnY = y + h - 54;
  line(ctx, x, btnY, x + w, btnY, 'rgba(28,28,30,.08)', 1);
  if (uiAlert.hideCancel) {
    text(ctx, uiAlert.confirmLabel, x + w / 2, btnY + 27, 15, uiAlert.confirmTone === 'red' ? THEME.red : THEME.green, 600, 'center');
    addHit(ALERT_HITS, 'alert-ok', x, btnY, w, 54, { kind: 'alert', action: 'ok' });
  } else {
    line(ctx, x + w / 2, btnY, x + w / 2, y + h, 'rgba(28,28,30,.08)', 1);
    text(ctx, uiAlert.cancelLabel || '取消', x + w / 4, btnY + 27, 15, THEME.ink2, 500, 'center');
    text(ctx, uiAlert.confirmLabel, x + w * 0.75, btnY + 27, 15, uiAlert.confirmTone === 'red' ? THEME.red : THEME.green, 600, 'center');
    addHit(ALERT_HITS, 'alert-cancel', x, btnY, w / 2, 54, { kind: 'alert', action: 'cancel' });
    addHit(ALERT_HITS, 'alert-ok', x + w / 2, btnY, w / 2, 54, { kind: 'alert', action: 'ok' });
  }
  ctx.restore();
}

/* =========================================================
   面板点击路由
   ========================================================= */
function handleDrawerHit(hit) {
  if (!hit || !hit.meta) return;
  const m = hit.meta;
  if (m.kind === 'nav') {
    if (m.action === 'close') closeDrawer();
    else if (m.action === 'back') resetDrawerForPage(uiDrawer.returnPage);
    return;
  }
  if (m.kind === 'step') {
    if (m.pipe) adjustPipeRate(m.pipe, m.delta);
    else if (m.row && m.row.pipe) adjustPipeRate(m.row.pipe, m.delta);
    return;
  }
  if (m.kind === 'switch') {
    const row = m.row;
    if (!row || row.switchDisabled) return;
    if (row.action) {
      if (row.action === 'toggleSound') toggleSound();
      else runGameAction(row.action);
    } else if (row.toggleAction) {
      runGameAction(row.toggleAction);
    }
    return;
  }
  if (m.kind === 'action') {
    if (m.action === 'prestige') { openAlert('prestige'); return; }
    if (m.action === 'reset') { openAlert('reset'); return; }
    runGameAction(m.action);
    return;
  }
  if (m.kind === 'row') {
    const row = m.row;
    if (row.action) {
      if (row.action === 'reset') { openAlert('reset'); return; }
      if (row.action === 'share') { Platform.share(); return; }
      if (row.action === 'toggleSound') { toggleSound(); if (row.trailing === 'switch') Platform.haptic('light'); return; }
      if (row.action === 'lifeInfo') {
        showToast('先收藏上一件，才能解锁这一件', 'info', 1800);
        return;
      }
      if (row.action === 'milestoneOwned') {
        showToast('已达成「' + row.title + '」', 'info', 1600);
        return;
      }
      if (row.action === 'milestoneInfo') {
        showToast('达成「' + row.title + '」可获得 ' + fmt(row.price) + ' 金币', 'info', 2200);
        return;
      }
      if (row.action === 'lifeOwned') {
        showToast('已经收藏了「' + row.title + '」', 'info', 1600);
        return;
      }
      if (row.action === 'prestige') { openAlert('prestige'); return; }
      runGameAction(row.action);
      return;
    }
    if (row.nav) { handleDrawerNav(row.nav, row); return; }
    if (row.toggleAction) { runGameAction(row.toggleAction); return; }
    if (row.info) { showToast(row.info, 'info', 2400); return; }
  }
}
function handlePopoverHit(hit) {
  if (!hit || !hit.meta || !uiPopover) return;
  const m = hit.meta;
  if (m.kind === 'step') {
    adjustPipeRate(m.pipe, m.delta);
    return;
  }
  if (m.kind === 'action') {
    if (m.action === 'close') { closePopover(); return; }
    if (m.action === 'detail:coop') { openDrawerPage('coop', null, {}); return; }
    if (m.action === 'detail:life') {
      openDrawerPage('lifecat', { index: uiPopover.data.index || 0 }, {});
      return;
    }
    runGameAction(m.action);
  }
}
function handleAlertHit(hit) {
  if (!hit || !hit.meta || !uiAlert) return;
  if (hit.meta.action === 'cancel') {
    uiAlert.confirmed = false;
    alertClosing = true;
    Sound.play('click');
    Platform.haptic('light');
  } else if (hit.meta.action === 'ok') {
    uiAlert.confirmed = true;
    alertClosing = true;
    Sound.play('upgrade');
    Platform.haptic('medium');
  }
}
