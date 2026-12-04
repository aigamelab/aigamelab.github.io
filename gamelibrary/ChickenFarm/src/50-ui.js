/* =========================================================
   界面层
   横屏：全屏农场 / 远景小屋推镜进入农庄生活
   UI 尽量收进场景，右侧检查器只承接“点了物件之后”的详情
   ========================================================= */
let LAYOUT = null;
let UI_HITS = [];
let SCENE_HITS = [];
let SCENE_RECTS = {};
let visualNight = 0;
let visualSeason = 0;
let firstRunHintUntil = 0;
let displayCoins = 0;
let lastCoinValue = -1;
let coinPulse = 0;
let pressedId = '';
let pressedUntil = 0;
let uiNowMs = 0;
let viewAnim = 0;      // 0 = 农场，1 = 农庄生活
let viewTarget = 0;
let goalHudVisible = false;
let saleReceipt = null;
let homeInteraction = null;
let photoMode = false;
let photoCapturing = false;
let photoTime = 0;
let photoNotice = null;
const sceneBootAt = Date.now();

/* ---------- 农场明信片：生成一张可分享的图 ---------- */
function buildPostcardCanvas() {
  const W = 640;
  const H = 400;
  const canvas = Platform.createOffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = linear(ctx, 0, 0, 0, H, [[0, '#CDEBF7'], [0.62, '#F7F3E3'], [1, '#BFD9A0']]);
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(548, 64, 4, 548, 64, 90);
  glow.addColorStop(0, 'rgba(255,238,160,.55)');
  glow.addColorStop(1, 'rgba(255,238,160,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(448, 0, 192, 170);
  circle(ctx, 548, 64, 34, '#FFE58A');
  circle(ctx, 448, 88, 18, 'rgba(255,255,255,.82)');
  circle(ctx, 466, 82, 24, 'rgba(255,255,255,.82)');
  circle(ctx, 486, 90, 16, 'rgba(255,255,255,.82)');
  ctx.fillStyle = '#A9CD8F';
  ctx.beginPath();
  ctx.moveTo(0, 268);
  ctx.quadraticCurveTo(180, 214, 360, 262);
  ctx.quadraticCurveTo(520, 304, W, 246);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#98C97A';
  ctx.fillRect(0, 292, W, H - 292);
  line(ctx, 0, 296, W, 296, 'rgba(255,255,255,.35)', 2);
  for (let i = 0; i < 12; i++) {
    const fx = 18 + i * 56;
    line(ctx, fx, 256, fx, 300, 'rgba(255,255,255,.72)', 3);
  }
  line(ctx, 0, 268, W, 268, 'rgba(255,255,255,.72)', 3);
  fillRR(ctx, 58, 190, 174, 116, 6, '#FFF7E8');
  ctx.strokeStyle = 'rgba(120,90,60,.10)'; ctx.lineWidth = 1;
  rrPath(ctx, 58, 190, 174, 116, 6); ctx.stroke();
  ctx.fillStyle = '#E98268';
  ctx.beginPath();
  ctx.moveTo(42, 196);
  ctx.lineTo(145, 126);
  ctx.lineTo(248, 196);
  ctx.closePath();
  ctx.fill();
  fillRR(ctx, 124, 238, 40, 68, 4, '#8A5F44');
  fillRR(ctx, 72, 216, 30, 28, 4, '#C7E6F2');
  fillRR(ctx, 188, 216, 30, 28, 4, '#C7E6F2');
  drawEmoji(ctx, '🐔', 372, 250, 88);
  drawEmoji(ctx, '🐤', 462, 292, 34);
  drawEmoji(ctx, '🌾', 300, 310, 24);
  drawBrandMark(ctx, 40, 42, 34);
  text(ctx, '咕咕农场', 82, 50, 24, '#2F3B34', 700);
  text(ctx, '第 ' + state.dayNumber + ' 天 · 累计 ' + fmt(state.totalEggs) + ' 枚蛋', 40, 90, 14, '#43564B', 600);
  text(ctx, '母鸡 ' + state.hens + ' 只 · 口碑 Lv.' + getReputationLevel() + ' · 生活品质 ' + getLifePoints(), 40, 112, 11, '#5C6E62', 500);
  const diaryEntries = (state.diary || []).filter(e => {
    const text = String(e.text || '');
    return text.indexOf('解锁了') !== 0 && !/^第\s*\d+\s*天，.*行情/.test(text);
  });
  const latest = diaryEntries.slice(-1)[0] || (state.diary || []).slice(-1)[0];
  const diaryLine = latest ? latest.text : '农场的故事还在继续。';
  text(ctx, '“' + fitText(ctx, diaryLine, 420, 12, 400) + '”', 40, 334, 12, '#43564B', 500);
  text(ctx, '—— 咕咕的农场日记', 40, 356, 10, '#6E7F73', 400);
  text(ctx, '来我的农场看看', 600, 352, 12, '#2F6B62', 600, 'right');
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.86)';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, W - 20, H - 20);
  ctx.restore();
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = 'rgba(180,110,80,.55)';
  ctx.lineWidth = 1.5;
  circle(ctx, 574, 300, 30, null);
  ctx.stroke();
  ctx.restore();
  text(ctx, state.starterHenName || '咕咕', 574, 294, 10, '#B25A44', 700, 'center');
  text(ctx, '农场印章', 574, 310, 7.5, '#B25A44', 500, 'center');
  return canvas;
}
function sharePostcard() {
  if (!state) return;
  try {
    const canvas = buildPostcardCanvas();
    const title = '我在咕咕农场养了 ' + state.hens + ' 只鸡，累计下了 ' + fmt(state.totalEggs) + ' 枚蛋！';
    Platform.sharePostcard(canvas, title, (ok) => {
      showToast(ok ? '💌 明信片已生成' : '明信片生成失败了，稍后再试', ok ? 'success' : 'warn', 2400);
    });
    Sound.play('sheet');
    Platform.haptic('medium');
  } catch (err) {
    showToast('明信片生成失败了，稍后再试', 'warn', 2200);
  }
}

/* ---------- 拍照模式 ---------- */
function enterPhotoMode() {
  if (photoMode) return;
  closePopover();
  uiDrawer = null;
  drawerAnim = 0;
  drawerClosing = false;
  uiPopover = null;
  uiAlert = null;
  alertAnim = 0;
  alertClosing = false;
  photoMode = true;
  photoCapturing = false;
  photoNotice = null;
  photoTime = nowMs() / 1000;
  // 让照片干净一点：清掉飘字、火花、提示和刚触发的互动气泡
  floatTexts = [];
  sparkles = [];
  toasts = [];
  saleReceipt = null;
  homeInteraction = null;
  Sound.play('sheet');
  Platform.haptic('medium');
}
function exitPhotoMode() {
  if (!photoMode) return;
  photoMode = false;
  photoCapturing = false;
  photoNotice = null;
  Sound.play('click');
  Platform.haptic('light');
}
function savePhoto() {
  if (!photoMode) return;
  photoCapturing = true;
  renderGame(photoTime);
  Platform.capturePhoto(GameCanvas, (ok) => {
    photoCapturing = false;
    photoNotice = { text: ok ? '📷 已保存 / 分享' : '照片保存失败了', color: ok ? THEME.green : THEME.coral, until: nowMs() + 2200 };
    showToast(ok ? '📷 照片已保存 / 分享' : '照片保存失败了，稍后再试', ok ? 'success' : 'warn', 2400);
    if (photoMode) renderGame(photoTime);
  });
  Sound.play('click');
  Platform.haptic('medium');
}
function drawPhotoOverlay(t) {
  const ctx = GameCtx;
  const L = LAYOUT;
  const s = L.scene;
  ctx.save();
  // 四周暗角
  const vg = radial(ctx, s.w / 2, s.h * 0.48, s.h * 0.30, s.w / 2, s.h * 0.48, s.w * 0.78, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(10,15,12,.20)']]);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, s.w, s.h);
  // 取景框角标
  ctx.strokeStyle = 'rgba(255,255,255,.75)';
  ctx.lineWidth = 2;
  const m = 22;
  const len = 26;
  [[m, m, 1, 1], [s.w - m, m, -1, 1], [m, s.h - m, 1, -1], [s.w - m, s.h - m, -1, -1]].forEach(([x, y, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * len, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * len);
    ctx.stroke();
  });
  // 左上角农场标签
  const label = '咕咕农场 · 第 ' + state.dayNumber + ' 天';
  const lw = textWidth(ctx, label, 11, 600) + 24;
  fillRR(ctx, 26, 26, lw, 26, 13, 'rgba(255,253,247,.86)');
  text(ctx, label, 26 + lw / 2, 39, 11, THEME.ink, 600, 'center');
  if (photoNotice && nowMs() < photoNotice.until) {
    const nw = textWidth(ctx, photoNotice.text, 11, 600) + 26;
    fillRR(ctx, s.w / 2 - nw / 2, 26, nw, 26, 13, 'rgba(255,253,247,.92)');
    text(ctx, photoNotice.text, s.w / 2, 39, 11, photoNotice.color, 600, 'center');
  }
  if (!photoCapturing) {
    const gradient = linear(ctx, 0, s.h - 92, 0, s.h, [[0, 'rgba(10,16,12,0)'], [1, 'rgba(10,16,12,.42)']]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, s.h - 92, s.w, 92);
    const bw = 128;
    const bh = 38;
    const by = s.h - 60;
    const bx = s.w / 2 - bw / 2;
    fillRR(ctx, bx, by, bw, bh, 19, THEME.green);
    text(ctx, '保存照片', bx + bw / 2, by + bh / 2 + 0.5, 13, '#FFFFFF', 600, 'center');
    addHit(UI_HITS, 'photo-save', bx, by, bw, bh, { kind: 'hud', action: 'photoSave' });
    const ex = bx - 88;
    fillRR(ctx, ex, by, 72, bh, 19, 'rgba(255,255,255,.72)');
    text(ctx, '退出', ex + 36, by + bh / 2 + 0.5, 12, THEME.ink2, 600, 'center');
    addHit(UI_HITS, 'photo-exit', ex, by, 72, bh, { kind: 'hud', action: 'photoExit' });
  }
  ctx.restore();
}

function computeLayout() {
  if (IsPortraitScreen) return { portrait: true };
  const top = Math.max(6, SafeTop + 6);
  const headerH = 46;
  // 没有底部标签栏：场景一直延伸到安全区底部
  const tabTop = DesignH - SafeBottom;
  const contentX = SafeLeft + 16;
  const contentRight = DesignW - SafeRight - 16;
  const contentW = Math.max(240, contentRight - contentX);
  const scene = { x: 0, y: 0, w: DesignW, h: tabTop };
  const play = {
    x: SafeLeft + 10,
    y: 0,
    w: Math.max(240, DesignW - SafeLeft - SafeRight - 20),
    h: tabTop
  };
  const drawerW = clamp(contentW * 0.44, 300, 356);
  const drawerX = contentRight - drawerW;
  const drawerY = Math.max(6, SafeTop + 6);
  const drawerH = Math.max(240, tabTop - drawerY - 8);
  return {
    portrait: false,
    top, headerH, tabTop, sceneBottom: tabTop,
    contentX, contentRight, contentW,
    scene, play,
    drawerW, drawerX, drawerY, drawerH,
    capsuleLeft: CapsuleRect ? CapsuleRect.left : 0
  };
}
function getLayout() {
  if (!LAYOUT) LAYOUT = computeLayout();
  return LAYOUT;
}

function addHit(list, id, x, y, w, h, meta) {
  if (w <= 0 || h <= 0) return;
  list.push({ id, x, y, w, h, meta: meta || null });
}
function hitTest(list, px, py) {
  for (let i = list.length - 1; i >= 0; i--) {
    const h = list[i];
    if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) return h;
  }
  return null;
}
function pressAt(id) {
  pressedId = id;
  pressedUntil = nowMs() + 150;
}
function isPressed(id) {
  return pressedId === id && nowMs() < pressedUntil;
}

/* =========================================================
   主渲染
   ========================================================= */
function renderGame(t) {
  uiNowMs = nowMs();
  LAYOUT = computeLayout();
  UI_HITS = [];
  SCENE_HITS = [];
  DRAWER_HITS = [];
  ALERT_HITS = [];
  const ctx = GameCtx;
  ctx.setTransform(PixelRatio * DisplayScale, 0, 0, PixelRatio * DisplayScale, 0, 0);
  ctx.clearRect(0, 0, DesignW, DesignH);

  if (LAYOUT.portrait) {
    drawRotateHint(t);
    return;
  }

  drawWorldView(t);

  if (photoMode) {
    drawPhotoOverlay(t);
    return;
  }

  // 打开面板时，场景轻微压暗（顶部栏与按钮保持明亮）
  if (drawerAnim > 0.001) {
    ctx.save();
    ctx.fillStyle = 'rgba(16,22,18,' + (0.26 * drawerAnim).toFixed(3) + ')';
    ctx.fillRect(0, 0, DesignW, LAYOUT.tabTop);
    ctx.restore();
  }

  drawTopBar(t);
  drawGoalHud(t);
  drawPopoverOverlay(t);
  drawDrawerOverlay(t);
  drawAlertOverlay(t);
  drawToasts();
  drawUnlockCard(t);
  drawTutorial(t);
}

/* 农场与农庄生活之间的推拉镜头 */
function drawWorldView(t) {
  const ctx = GameCtx;
  const L = LAYOUT;
  if (viewAnim <= 0.001) {
    drawScene(t);
    return;
  }
  const k = clamp(viewAnim, 0, 1);
  const ease = k * k * (3 - 2 * k);
  if (k >= 0.999) {
    drawHomeScene(t);
    return;
  }
  // 推镜中心：远景小屋（必须在绘制生活场景前取出来）
  const home = SCENE_RECTS.distantHouse || {
    x: L.play.x + L.play.w * 0.055,
    y: L.tabTop * 0.34
  };
  // 先铺满“生活”场景，再把农场以缩放+淡出盖上去
  const hs = 1.035 - 0.035 * ease;
  ctx.save();
  ctx.translate(DesignW / 2, L.tabTop / 2);
  ctx.scale(hs, hs);
  ctx.translate(-DesignW / 2, -L.tabTop / 2);
  drawHomeScene(t);
  ctx.restore();

  const zoom = 1 + ease * 2.2;
  ctx.save();
  ctx.globalAlpha = Math.pow(1 - ease, 2);
  ctx.translate(home.x, home.y);
  ctx.scale(zoom, zoom);
  ctx.translate(-home.x, -home.y);
  drawScene(t);
  ctx.restore();

  const veil = Math.sin(Math.PI * ease) * 0.34;
  if (veil > 0.005) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,249,238,' + veil.toFixed(3) + ')';
    ctx.fillRect(0, 0, DesignW, L.tabTop);
    ctx.restore();
  }
}
function startViewTransition(target) {
  if (viewTarget === target) return;
  if (state && target === 1) state.lifeEntered = true;
  closePopover();
  viewTarget = target;
  Sound.play('sheet');
  Platform.haptic('medium');
}
function isViewMoving() {
  return viewAnim > 0.001 && viewAnim < 0.999;
}
function isHomeView() {
  return viewAnim >= 0.999;
}

/* =========================================================
   场景
   ========================================================= */
function getWeatherMode() {
  const key = state.weatherKey;
  if (key === 'thunder' || key === 'typhoon') return 'storm';
  if (key === 'springRain' || key === 'autumnRain' || key === 'sleet') return 'rain';
  if (key === 'snow' || key === 'freeze' || key === 'frost') return 'snow';
  if (key === 'coldSnap') return 'fog';
  if (key === 'heat') return 'heat';
  if (key === 'breeze' || key === 'autumnBreeze') return 'wind';
  return 'clear';
}

function drawScene(t) {
  const ctx = GameCtx;
  const L = LAYOUT;
  const s = L.scene;
  const play = L.play;
  const seasonIndex = getSeasonIndex();
  const weatherMode = getWeatherMode();
  const night = visualNight;
  const vis = getSceneVisibility();
  const penH = Math.round(s.h * 0.70);
  const pen = { x: s.x, y: 0, w: s.w, h: penH };
  const bench = { x: s.x, y: penH, w: s.w, h: s.h - penH };
  const horizon = pen.y + pen.h * 0.44;
  const floorY = pen.y + pen.h * 0.955;
  const lowerY = bench.y + bench.h * 0.72;
  const topBeltH = 15;
  const lowerBeltH = 15;
  const barnW = Math.min(play.w * 0.205, 190);
  const barnH = barnW * 0.72;
  const barnBase = pen.y + pen.h * 0.78;
  const barn = { x: play.x + play.w * 0.31 - barnW / 2, y: barnBase - barnH, w: barnW, h: barnH };
  const feederW = Math.min(play.w * 0.06, 48);
  const feederH = feederW * 1.7;
  const troughBase = pen.y + pen.h * 0.80;
  // 竖向食物罐 / 清水罐：高处主体不被鸡挡住，点击区域也更高
  const feed = { x: play.x + play.w * 0.17 - feederW / 2, y: troughBase - feederH, w: feederW, h: feederH };
  const water = { x: play.x + play.w * 0.83 - feederW / 2, y: troughBase - feederH, w: feederW, h: feederH };
  const topBelt = { x: play.x + play.w * 0.06, y: floorY - topBeltH / 2, w: play.w * 0.86, h: topBeltH };
  const bottomBelt = { x: play.x + play.w * 0.06, y: lowerY - lowerBeltH / 2, w: play.w * 0.81, h: lowerBeltH };
  const machineSize = clamp(bench.h * 0.36, 34, 40);
  const machineY = bench.y + 11;
  const machines = CONFIG.processingSlots.map((slot, i) => ({
    x: play.x + play.w * slot.x - machineSize / 2,
    y: machineY,
    w: machineSize,
    h: machineSize,
    index: i
  }));
  const sellerW = Math.min(play.w * 0.075, 60);
  const sellerH = sellerW * 1.08;
  const seller = {
    x: play.x + play.w * 0.905 - sellerW / 2,
    y: lowerY - sellerH - 3,
    w: sellerW,
    h: sellerH
  };
  const dropW = 30;
  // 落蛋口外框高度与传送带一致，顶边不再高出带面
  const dropH = topBeltH;
  // 落蛋口与上层传送带平齐，蛋从落蛋口直接掉进下层打包台的接蛋窝
  const drop = { x: play.x + play.w * DROP_HOLE_X - dropW / 2, y: floorY - dropH / 2, w: dropW, h: dropH };
  // 场景里的功能入口：自动投喂机分列左右，音乐与灯光放在中间空地并加大
  const autoW = clamp(play.w * 0.05, 44, 54);
  const autoH = autoW * 1.22;
  const autoBase = pen.y + pen.h * 0.80;
  const feedMachine = {
    x: play.x + play.w * 0.085 - autoW / 2,
    y: autoBase - autoH,
    w: autoW,
    h: autoH,
    kind: 'feed'
  };
  const waterMachine = {
    x: play.x + play.w * 0.915 - autoW / 2,
    y: autoBase - autoH,
    w: autoW,
    h: autoH,
    kind: 'water'
  };
  const gramW = clamp(play.w * 0.062, 46, 58);
  const gramH = gramW * 1.02;
  const gramophone = {
    x: play.x + play.w * 0.52 - gramW / 2,
    y: pen.y + pen.h * 0.85 - gramH,
    w: gramW,
    h: gramH
  };
  const lampW = clamp(play.w * 0.038, 30, 38);
  const lampH = lampW * 3.55;
  const lamp = {
    x: play.x + play.w * 0.665 - lampW / 2,
    y: pen.y + pen.h * 0.85 - lampH,
    w: lampW,
    h: lampH
  };
  // 狗窝守卫：鸡舍与留声机之间的空地
  const dogW = clamp(play.w * 0.034, 30, 42);
  const dogH = dogW * 0.88;
  const dogHouse = {
    x: play.x + play.w * 0.435 - dogW / 2,
    y: pen.y + pen.h * 0.80 - dogH,
    w: dogW,
    h: dogH
  };
  // 远景小屋（生活入口）：放在太阳左下方、右侧地平线上，避开清水投喂机
  const distantW = Math.min(play.w * 0.085, 72);
  const distantH = distantW * 0.78;
  const distantHouse = {
    x: play.x + play.w * 0.73 - distantW / 2,
    y: horizon + pen.h * 0.012 - distantH,
    w: distantW,
    h: distantH
  };
  SCENE_RECTS = {
    s, play, pen, bench, barn, feed, water, topBelt, bottomBelt, machines, seller, drop,
    feedMachine, waterMachine, gramophone, lamp, dogHouse, distantHouse,
    floorY, lowerY, seasonIndex, weatherMode, night
  };
  // 引导数据先算好：高亮的“底框/呼吸圈”要画在鸡群下面，徽标再画在最上层
  const guides = (uiDrawer || uiPopover || uiAlert || !isTutorialDone())
    ? []
    : buildFarmGuides(feed, water, feedMachine, waterMachine, gramophone, lamp, dogHouse, machines, topBelt, bottomBelt, seller, barn)
      .sort((a, b) => b.priority - a.priority).slice(0, 2);
  const guidedSet = new Set(guides.length ? [guides[0].rect] : []);
  SCENE_RECTS.guideCount = guides.length;
  SCENE_RECTS.guidedTags = {
    feed: !guidedSet.has(feedMachine),
    water: !guidedSet.has(waterMachine),
    music: !guidedSet.has(gramophone),
    lamp: !guidedSet.has(lamp),
    guard: !guidedSet.has(dogHouse)
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, s.w, s.h);
  ctx.clip();

  drawSceneBackdrop(ctx, s, play, pen, horizon, seasonIndex, weatherMode, night, t);

  // 鸡舍背后的围栏
  drawFence(ctx, play.x + play.w * 0.03, horizon + pen.h * 0.015, play.w * 0.94, pen.h * 0.105, seasonIndex === 3 || weatherMode === 'snow');
  // 远景小屋：点击推镜进入农庄生活
  drawMiniHouseArt(ctx, distantHouse.x, distantHouse.y, distantHouse.w, distantHouse.h, t, night);
  // 鸡舍
  drawBarnArt(ctx, barn.x, barn.y, barn.w, barn.h, t, seasonIndex, weatherMode);
  // 自动投喂机（左右各一台）、留声机、路灯
  drawAutoFeederArt(ctx, feedMachine.x, feedMachine.y, feedMachine.w, feedMachine.h, 'feed', state.feedPipeLevel, state.feedPipeRate, t, isFeatureUnlocked('feedPipe'));
  drawAutoFeederArt(ctx, waterMachine.x, waterMachine.y, waterMachine.w, waterMachine.h, 'water', state.waterPipeLevel, state.waterPipeRate, t, isFeatureUnlocked('waterPipe'));
  if (vis.gramophone) drawGramophoneArt(ctx, gramophone.x, gramophone.y, gramophone.w, gramophone.h, t, state.musicOn && state.musicLevel > 0);
  if (vis.lamp) drawLampPostArt(ctx, lamp.x, lamp.y, lamp.w, lamp.h, t, state.lightOn && state.lightLevel > 0, night);
  if (vis.dogHouse) drawDogHouseArt(ctx, dogHouse.x, dogHouse.y, dogHouse.w, dogHouse.h, state.guardLevel, t);
  // 食物罐 / 清水罐
  drawTroughArt(ctx, feed.x, feed.y, feed.w, feed.h, 'feed', t, weatherMode === 'snow');
  drawTroughArt(ctx, water.x, water.y, water.w, water.h, 'water', t, weatherMode === 'snow');
  // 引导底框/呼吸圈：和食物罐同一层，在小鸡下面，不把鸡圈进去
  drawGuideUnderlay(ctx, guides, t);
  // 鸡群（按纵深排序）
  const sorted = [...chickens].sort((a, b) => a.y - b.y);
  for (const c of sorted) {
    const cw = clamp(pen.h * 0.145, 26, 42) * c.scale;
    const cx = pen.x + c.x * pen.w;
    const cy = pen.y + c.y * pen.h;
    const pop = c.popAt ? clamp((nowMs() - c.popAt) / 380, 0, 1) : 1;
    const popScale = c.popAt ? 0.6 + 0.4 * Math.sin(pop * Math.PI / 2) : 1;
    drawChickenArt(ctx, c, cx, cy, cw * popScale, t, 0);
  }
  // 第一只母鸡的名字牌：跟着她走，是玩家的第一份“这是我的农场”的锚点
  if (state.nameConfirmed && state.starterHenName) {
    const firstHen = chickens.find(c => c.kind === 'hen');
    if (firstHen) {
      const cw = clamp(pen.h * 0.145, 26, 42) * firstHen.scale;
      const hx = pen.x + firstHen.x * pen.w;
      const hy = pen.y + firstHen.y * pen.h - cw * 0.78;
      const label = state.starterHenName;
      const tw = textWidth(ctx, label, 8.5, 600);
      fillRR(ctx, hx - tw / 2 - 6, hy - 8, tw + 12, 15, 7.5,
        night > 0.45 ? 'rgba(24,34,42,.70)' : 'rgba(255,255,255,.88)');
      ctx.strokeStyle = night > 0.45 ? 'rgba(255,255,255,.16)' : 'rgba(60,70,60,.10)';
      ctx.lineWidth = 0.7;
      rrPath(ctx, hx - tw / 2 - 6, hy - 8, tw + 12, 15, 7.5);
      ctx.stroke();
      text(ctx, label, hx, hy - 0.5, 8.5, night > 0.45 ? '#FFF6E0' : THEME.ink2, 600, 'center');
    }
  }
  // 守卫小狗出门溜达时画在院子里
  if (state.guardLevel > 0 && dogState !== 'home') {
    drawDogArt(ctx, pen.x + dogX * pen.w, pen.y + dogY * pen.h, clamp(pen.h * 0.07, 22, 28), t, !!dogWalk);
  }

  // 收蛋线
  if (vis.topBelt) drawBeltArt(ctx, topBelt.x, topBelt.y, topBelt.w, topBelt.h, state.topBeltLevel, getTopBeltSpeed() * play.w, -1, t, 'top');

  // 打包台
  drawWorkbench(ctx, bench, play, night, t);

  // 加工站（逐座开放）
  machines.forEach(m => { if (vis.machines[m.index]) drawMachineArt(ctx, m.x, m.y, m.w, m.h, m.index, t); });
  // 卖蛋机
  drawSellerArt(ctx, seller.x, seller.y, seller.w, seller.h, t);
  // 下层传送带
  if (vis.bottomBelt) drawBeltArt(ctx, bottomBelt.x, bottomBelt.y, bottomBelt.w, bottomBelt.h, state.bottomBeltLevel, getBottomBeltSpeed() * play.w, 1, t, 'bottom');
  // 接蛋窝背板（画在蛋下方：蛋落下时全程可见）
  drawDropNestBack(ctx, drop, lowerY);
  // 蛋与箱子（按安全区内的 play 宽度映射，确保与传送带对齐）
  drawEggsAndBoxes(ctx, play, pen, floorY, lowerY, t);
  // 接蛋窝前沿（画在蛋上方：蛋看起来陷在窝里）
  drawDropNestFront(ctx, drop, lowerY);

  // 夜色覆盖整个场景（含打包台），开灯时整体偏暖
  drawNightWash(ctx, s, pen, night, t);
  drawWeatherArt(ctx, 0, 0, s.w, penH, weatherMode, t, night);
  // 路灯的暖光范围：开灯/关灯的观感差异
  if (vis.lamp) drawLampLight(ctx, s, play, pen, lamp, night, t);
  drawAmbientLife(ctx, s, pen, barn, t, night, seasonIndex, weatherMode);
  // 离线回归木箱：画在夜色/天气之上，回来时一眼能看到
  if (offlineCrate) drawOfflineCrate(ctx, play, floorY, t);
  // 物件名牌：只显示已经开放的物件
  if (!guidedSet.has(barn)) drawSceneLabel(ctx, barn.x + barn.w / 2, barn.y + barn.h + 8, '鸡舍', night);
  if (!guidedSet.has(feed)) drawSceneLabel(ctx, feed.x + feed.w / 2, feed.y + feed.h + 7, '食物罐', night);
  if (!guidedSet.has(water)) drawSceneLabel(ctx, water.x + water.w / 2, water.y + water.h + 7, '清水罐', night);
  if (!guidedSet.has(feedMachine)) drawSceneLabel(ctx, feedMachine.x + feedMachine.w / 2, feedMachine.y + feedMachine.h + 7, '投喂机', night);
  if (!guidedSet.has(waterMachine)) drawSceneLabel(ctx, waterMachine.x + waterMachine.w / 2, waterMachine.y + waterMachine.h + 7, '饮水机', night);
  if (vis.gramophone && !guidedSet.has(gramophone)) drawSceneLabel(ctx, gramophone.x + gramophone.w / 2, gramophone.y + gramophone.h + 8, '音乐', night);
  if (vis.lamp && !guidedSet.has(lamp)) drawSceneLabel(ctx, lamp.x + lamp.w / 2, lamp.y + lamp.h + 8, '灯光', night);
  if (vis.dogHouse && !guidedSet.has(dogHouse)) drawSceneLabel(ctx, dogHouse.x + dogHouse.w / 2, dogHouse.y + dogHouse.h + 6, '守卫', night);
  if (vis.topBelt) drawSceneLabel(ctx, topBelt.x + topBelt.w - 10, topBelt.y - 6, '传送带', night);
  if (vis.bottomBelt) drawSceneLabel(ctx, bottomBelt.x + bottomBelt.w - 10, bottomBelt.y - 6, '传送带', night);
  drawSceneLabel(ctx, seller.x + seller.w / 2, seller.y - 4, '卖蛋机', night);
  const dreamLabel = isFeatureUnlocked('life') ? '农庄生活' : '农庄 ' + Math.min(state.totalEggs || 0, 200) + '/200';
  drawSceneLabel(ctx, distantHouse.x + distantHouse.w / 2, distantHouse.y + distantHouse.h + 8, dreamLabel, night, true);
  if (vis.gramophone && state.musicOn && state.musicLevel > 0) {
    ctx.save();
    const mcx = gramophone.x + gramophone.w / 2;
    for (let i = 0; i < 2; i++) {
      const mx = mcx + Math.sin(t * 0.8 + i * 2) * 10;
      const my = gramophone.y - 6 - ((t * 10 + i * 15) % 26);
      ctx.globalAlpha = 0.35 + Math.sin(t * 1.5 + i) * 0.1;
      drawIcon(ctx, 'music', mx, my, 8.5, night > 0.45 ? '#FFF2C4' : '#8A7350', 1.4);
    }
    ctx.restore();
  }

  // 可升级 / 建议操作的引导高亮
  drawGuides(ctx, guides, t);

  // 互动热区（隐藏的物件不加热区）
  addHit(SCENE_HITS, 'scene-coop', barn.x - 12, barn.y - 10, barn.w + 24, barn.h + 20, { kind: 'scene', type: 'coop' });
  addHit(SCENE_HITS, 'scene-feed', feed.x - 8, feed.y - 14, feed.w + 16, feed.h + 30, { kind: 'scene', type: 'feed' });
  addHit(SCENE_HITS, 'scene-water', water.x - 8, water.y - 14, water.w + 16, water.h + 30, { kind: 'scene', type: 'water' });
  // 传送带只在右端“建造点”响应，避免收蛋时误触升级弹窗
  const beltTapW = 58;
  if (vis.topBelt) addHit(SCENE_HITS, 'scene-topbelt', topBelt.x + topBelt.w - beltTapW / 2 - 10, topBelt.y - 10, beltTapW, topBelt.h + 20, { kind: 'scene', type: 'topBelt' });
  if (vis.bottomBelt) addHit(SCENE_HITS, 'scene-bottombelt', bottomBelt.x + bottomBelt.w - beltTapW / 2 - 10, bottomBelt.y - 12, beltTapW, bottomBelt.h + 24, { kind: 'scene', type: 'bottomBelt' });
  machines.forEach(m => { if (vis.machines[m.index]) addHit(SCENE_HITS, 'scene-machine-' + m.index, m.x - 4, m.y - 4, m.w + 8, m.h + 8, { kind: 'scene', type: 'machine', index: m.index }); });
  addHit(SCENE_HITS, 'scene-seller', seller.x - 6, seller.y - 8, seller.w + 12, seller.h + 18, { kind: 'scene', type: 'seller' });
  addHit(SCENE_HITS, 'scene-feeder-feed', feedMachine.x - 12, feedMachine.y - 12, feedMachine.w + 24, feedMachine.h + 34, { kind: 'scene', type: 'feeder', pipe: 'feed' });
  addHit(SCENE_HITS, 'scene-feeder-water', waterMachine.x - 12, waterMachine.y - 12, waterMachine.w + 24, waterMachine.h + 34, { kind: 'scene', type: 'feeder', pipe: 'water' });
  if (vis.gramophone) addHit(SCENE_HITS, 'scene-gramophone', gramophone.x - 18, gramophone.y - 16, gramophone.w + 36, gramophone.h + 44, { kind: 'scene', type: 'gramophone' });
  if (vis.dogHouse) addHit(SCENE_HITS, 'scene-guard', dogHouse.x - 10, dogHouse.y - 8, dogHouse.w + 20, dogHouse.h + 30, { kind: 'scene', type: 'guard' });
  if (vis.lamp) addHit(SCENE_HITS, 'scene-lamp', lamp.x - 24, lamp.y - 18, lamp.w + 48, lamp.h + 54, { kind: 'scene', type: 'lamp' });
  addHit(SCENE_HITS, 'scene-distant-home', distantHouse.x - 14, distantHouse.y - 12, distantHouse.w + 28, distantHouse.h + 34, { kind: 'scene', type: 'distantHome' });
  // 屋顶小猫的热区放在最后，避免被鸡舍的大热区盖住
  if (SCENE_RECTS.cat) {
    addHit(SCENE_HITS, 'scene-cat', SCENE_RECTS.cat.x, SCENE_RECTS.cat.y, SCENE_RECTS.cat.w, SCENE_RECTS.cat.h, { kind: 'scene', type: 'cat' });
  }

  // 场景特效
  drawSceneEffects(ctx, s, t);
  // 顶部可读性渐变
  const scrim = night > 0.45
    ? linear(ctx, 0, 0, 0, 92, [[0, 'rgba(10,18,30,.42)'], [1, 'rgba(10,18,30,0)']])
    : linear(ctx, 0, 0, 0, 92, [[0, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, s.w, 92);
  ctx.restore();
  // 安全区底部的台面延展
  ctx.fillStyle = '#E9DAC2';
  ctx.fillRect(0, s.h, DesignW, Math.max(0, DesignH - s.h));
}

function drawSceneLabel(ctx, cx, y, label, night, heart) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFont(ctx, 9.5, 600);
  let tx = cx;
  if (heart) {
    const tw = textWidth(ctx, label, 9.5, 600);
    tx = cx + 5;
    drawIcon(ctx, 'heart', cx - tw / 2 - 6, y, 7, night > 0.45 ? '#FFD3C4' : THEME.coral, 1.4);
  }
  // 轻量描边光晕保证在草地与夜色上都可读
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = night > 0.45 ? 'rgba(14,24,30,.6)' : 'rgba(255,252,244,.75)';
  ctx.strokeText(label, tx, y + 0.5);
  ctx.fillStyle = night > 0.45 ? 'rgba(255,246,224,.88)' : 'rgba(74,96,86,.82)';
  ctx.fillText(label, tx, y + 0.5);
  ctx.restore();
}

/* 可升级 / 建议操作的场景高亮：柔光描边 + 悬浮箭头（全部用渐变，不用 shadowBlur） */
function drawGuideAura(ctx, rect, color, t, strong) {
  const pad = strong ? 7 : 5;
  const pulse = 0.5 + 0.5 * Math.sin(t * (strong ? 3.1 : 2.3) + rect.x * 0.03);
  ctx.save();
  // 外圈柔光：两层渐晕描边近似 shadowBlur 的光晕
  ctx.globalAlpha = (strong ? 0.30 : 0.16) + pulse * (strong ? 0.2 : 0.1);
  ctx.strokeStyle = color;
  ctx.lineWidth = strong ? 5 : 3.2;
  rrPath(ctx, rect.x - pad, rect.y - pad, rect.w + pad * 2, rect.h + pad * 2, 12);
  ctx.stroke();
  ctx.globalAlpha = (strong ? 0.5 : 0.26) + pulse * (strong ? 0.3 : 0.14);
  ctx.lineWidth = strong ? 1.8 : 1.2;
  if (!strong) ctx.setLineDash([5, 4]);
  rrPath(ctx, rect.x - pad, rect.y - pad, rect.w + pad * 2, rect.h + pad * 2, 12);
  ctx.stroke();
  ctx.restore();
}
function drawGuideBadge(ctx, cx, cy, color, t, icon, strong, label) {
  const phase = cx * 0.07;
  const pulse = 0.5 + 0.5 * Math.sin(t * (strong ? 3.4 : 2.6) + phase);
  const bob = Math.sin(t * 2.4 + phase) * (strong ? 2.2 : 1.2);
  const y = cy + bob;
  const r = strong ? 10 : 8.5;
  ctx.save();
  if (strong) {
    ctx.globalAlpha = 0.16 + pulse * 0.16;
    circle(ctx, cx, y, r + 6 + pulse * 3, color);
    ctx.globalAlpha = 0.45 + pulse * 0.3;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    circle(ctx, cx, y, r + 4 + pulse * 3, null);
    ctx.stroke();
  } else {
    ctx.globalAlpha = 0.16 + pulse * 0.12;
    circle(ctx, cx, y, r + 4, color);
  }
  ctx.globalAlpha = 1;
  drawSoftShadow(ctx, cx, y + 2, r * 1.9, r * 1.9, 'soft', 0.55);
  circle(ctx, cx, y, r, '#FFFFFF');
  ctx.strokeStyle = 'rgba(60,70,60,.14)';
  ctx.lineWidth = 0.8;
  circle(ctx, cx, y, r, null);
  ctx.stroke();
  drawIcon(ctx, icon, cx, y, r * 1.25, color, 2);
  if (label) {
    const tw = textWidth(ctx, label, 10, 600);
    const pw = tw + 16;
    let lx = cx + r + 5;
    if (lx + pw > DesignW - SafeRight - 6) lx = cx - r - 5 - pw;
    const ly = y - 10;
    fillRR(ctx, lx, ly, pw, 20, 10, 'rgba(255,255,255,.95)');
    ctx.strokeStyle = 'rgba(60,70,60,.10)';
    ctx.lineWidth = 0.8;
    rrPath(ctx, lx, ly, pw, 20, 10);
    ctx.stroke();
    text(ctx, label, lx + pw / 2, ly + 10.5, 10, color, 600, 'center');
  }
  ctx.restore();
}
function buildFarmGuides(feed, water, feedMachine, waterMachine, gramophone, lamp, dogHouse, machines, topBelt, bottomBelt, seller, barn) {
  const map = new Map();
  const afford = (c) => state.coins + 1e-9 >= c;
  const add = (rect, color, icon, strong, priority, pulse, label) => {
    if (!rect) return;
    const prev = map.get(rect);
    if (prev && prev.priority >= priority) return;
    map.set(rect, { rect, color, icon, strong: !!strong, priority, pulse: pulse || null, label: label || '' });
  };
  if (state.feed / Math.max(1, getFeedCap()) < 0.35) add(feed, THEME.gold, 'plus', true, 100, null, '补货');
  if (state.water / Math.max(1, getWaterCap()) < 0.35) add(water, THEME.blue, 'plus', true, 100, null, '补水');
  if (isFeatureUnlocked('light') && isNightTime() && !hasNightLight() && visualNight > 0.25) add(lamp, '#E8B44A', 'sun', true, 95, null, '开灯');
  const primaryOrder = isFeatureUnlocked('orders') ? getPrimaryOrder() : null;
  if (primaryOrder && primaryOrder.progress / Math.max(1, primaryOrder.target) >= 0.6) {
    add(seller, THEME.goldDeep, 'arrowUp', false, 90, null, '卖蛋');
  }
  // 未建造的物件已经有静态加号，用呼吸圈提示；已建成的用向上箭头
  if (isFeatureUnlocked('feedPipe') && afford(getPipeUpgradeCost('feed'))) {
    if (state.feedPipeLevel > 0) add(feedMachine, THEME.gold, 'arrowUp', false, 80, null, '管道');
    else add(feedMachine, THEME.gold, 'plus', false, 80, { x: feedMachine.x + feedMachine.w * 0.83, y: feedMachine.y + feedMachine.h * 0.27, r: 14 }, '管道');
  } else if (isFeatureUnlocked('feedPipe') && state.feedPipeLevel > 0 && state.feedPipeRate <= 0 && state.feed < getFeedCap() * 0.9) {
    add(feedMachine, THEME.gold, 'gear', false, 82, null, '设速率');
  }
  if (isFeatureUnlocked('waterPipe') && afford(getPipeUpgradeCost('water'))) {
    if (state.waterPipeLevel > 0) add(waterMachine, THEME.blue, 'arrowUp', false, 80, null, '管道');
    else add(waterMachine, THEME.blue, 'plus', false, 80, { x: waterMachine.x + waterMachine.w * 0.83, y: waterMachine.y + waterMachine.h * 0.27, r: 14 }, '管道');
  } else if (isFeatureUnlocked('waterPipe') && state.waterPipeLevel > 0 && state.waterPipeRate <= 0 && state.water < getWaterCap() * 0.9) {
    add(waterMachine, THEME.blue, 'gear', false, 82, null, '设速率');
  }
  if (isFeatureUnlocked('music') && state.musicLevel < CONFIG.ambienceMaxLevel && afford(getAmbienceUpgradeCost('music'))) add(gramophone, THEME.violet, 'arrowUp', false, 55, null, '音乐');
  if (isFeatureUnlocked('light') && state.lightLevel < CONFIG.ambienceMaxLevel && afford(getAmbienceUpgradeCost('light'))) add(lamp, THEME.goldDeep, 'arrowUp', false, 58, null, '灯光');
  if (isUnlocked('guard') && state.guardLevel < CONFIG.guardMaxLevel && afford(getGuardUpgradeCost())) {
    if (state.guardLevel > 0) add(dogHouse, THEME.coral, 'arrowUp', false, 50, null, '守卫');
    else add(dogHouse, THEME.coral, 'plus', false, 50, { x: dogHouse.x + dogHouse.w / 2, y: dogHouse.y + dogHouse.h * 0.55, r: dogHouse.w * 0.55 }, '建狗窝');
  }
  if (isUnlocked('processing')) {
    machines.forEach((m, i) => {
      if (!isFeatureUnlocked('processing' + i)) return;
      if (!afford(getProcessingUpgradeCost(i))) return;
      if (getProcessingLevel(i) > 0) add(m, THEME.green, 'arrowUp', false, 45, null, '加工');
      else add(m, THEME.green, 'plus', false, 45, { x: m.x + m.w / 2, y: m.y + m.h / 2, r: m.w * 0.5 }, '加工');
    });
  }
  if (isUnlocked('topBelt') && afford(getTopBeltCost())) {
    add({ x: topBelt.x + topBelt.w - 24, y: topBelt.y - 8, w: 40, h: 24 }, THEME.green, state.topBeltLevel > 0 ? 'arrowUp' : 'plus', false, 40,
      state.topBeltLevel > 0 ? null : { x: topBelt.x + topBelt.w - 10, y: topBelt.y + topBelt.h / 2, r: 16 }, '传送带');
  }
  if (isUnlocked('bottomBelt') && afford(getBottomBeltCost())) {
    add({ x: bottomBelt.x + bottomBelt.w - 24, y: bottomBelt.y - 8, w: 40, h: 24 }, THEME.green, state.bottomBeltLevel > 0 ? 'arrowUp' : 'plus', false, 40,
      state.bottomBeltLevel > 0 ? null : { x: bottomBelt.x + bottomBelt.w - 10, y: bottomBelt.y + bottomBelt.h / 2, r: 16 }, '传送带');
  }
  if (afford(getEggPriceUpgradeCost())) add(seller, THEME.goldDeep, 'arrowUp', false, 35, null, '升价');
  if (afford(getHenCost()) || (isFeatureUnlocked('processing0') && state.incubatorRemaining <= 0 && afford(CONFIG.incubatorCost))) {
    add(barn, THEME.coral, 'arrowUp', false, 30, null, '买鸡');
  }
  return [...map.values()];
}
function drawGuidePulse(ctx, cx, cy, r, color, t) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 3 + cx * 0.05);
  ctx.save();
  ctx.globalAlpha = 0.12 + pulse * 0.1;
  circle(ctx, cx, cy, r + 2, color);
  ctx.globalAlpha = 0.3 + pulse * 0.28;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r + pulse * 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
function drawGuideUnderlay(ctx, guides, t) {
  if (!guides.length) return;
  const g = guides[0];
  if (g.pulse) {
    drawGuidePulse(ctx, g.pulse.x, g.pulse.y, g.pulse.r, g.color, t);
  } else if (g.strong) {
    // 缺料 / 夜间无灯的主推荐底框：画在鸡群下面，和食物罐同层
    drawGuideAura(ctx, g.rect, g.color, t, true);
  }
}
function drawGuides(ctx, guides, t) {
  guides.forEach((g, index) => {
    // 只有最值得做的一件显示大标签，其余只留安静的呼吸小点
    if (index > 0) {
      const px = g.pulse ? g.pulse.x : g.rect.x + g.rect.w / 2;
      const py = g.pulse ? g.pulse.y : g.rect.y + g.rect.h / 2;
      const pulse = 0.45 + 0.25 * Math.sin(t * 2.4 + px * 0.03);
      ctx.save();
      ctx.globalAlpha = pulse;
      circle(ctx, px, py, 3.6, g.color);
      ctx.restore();
      return;
    }
    if (g.pulse) {
      drawGuideBadge(ctx, g.pulse.x, g.pulse.y - g.pulse.r - 12, g.color, t, g.icon, true, g.label);
      return;
    }
    drawGuideBadge(ctx, g.rect.x + g.rect.w / 2, g.rect.y - 12, g.color, t, g.icon, g.strong, g.label);
  });
}

/* 夜晚压暗整个场景：关灯冷而深，开灯保留暖色并弱化压暗 */
function drawNightWash(ctx, s, pen, night, t) {
  if (night <= 0.02) return;
  const lit = state.lightOn && state.lightLevel > 0;
  const stops = lit ? [
    [0, 'rgba(10,21,40,' + (night * 0.72).toFixed(3) + ')'],
    [0.40, 'rgba(24,38,52,' + (night * 0.55).toFixed(3) + ')'],
    [0.70, 'rgba(46,46,40,' + (night * 0.38).toFixed(3) + ')'],
    [1, 'rgba(60,51,36,' + (night * 0.30).toFixed(3) + ')']
  ] : [
    [0, 'rgba(5,12,29,' + (night * 0.86).toFixed(3) + ')'],
    [0.40, 'rgba(7,20,40,' + (night * 0.72).toFixed(3) + ')'],
    [0.70, 'rgba(9,26,38,' + (night * 0.60).toFixed(3) + ')'],
    [1, 'rgba(11,29,34,' + (night * 0.50).toFixed(3) + ')']
  ];
  const g = linear(ctx, 0, 0, 0, s.h, stops);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s.w, s.h);
  drawNightSky(ctx, pen, night, t);
}

/* 开灯后的暖光：灯泡扩散 + 地面光池 + 打包台暖色 */
function drawLampLight(ctx, s, play, pen, lamp, night, t) {
  if (!(state.lightOn && state.lightLevel > 0) || night <= 0.03) return;
  const cx = lamp.x + lamp.w / 2;
  const headY = lamp.y + lamp.h * 0.22;
  const groundY = lamp.y + lamp.h;
  const power = clamp(state.lightLevel / Math.max(1, CONFIG.ambienceMaxLevel), 0, 1);
  const lampStyle = decorLampStyle();
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  // 灯泡向四周扩散的光
  ctx.globalAlpha = night * (0.6 + power * 0.3);
  let g = radial(ctx, cx, headY, 2, cx, headY, play.w * 0.30, [
    [0, lampStyle.glow0],
    [0.45, lampStyle.glow1],
    [1, lampStyle.glowEnd]
  ]);
  ctx.fillStyle = g;
  circle(ctx, cx, headY, play.w * 0.30, null);
  ctx.fill();
  // 草地上的暖色光池
  ctx.save();
  ctx.translate(cx, groundY);
  ctx.scale(1, 0.34);
  g = radial(ctx, 0, 0, 2, 0, 0, lamp.w * 7.4, [
    [0, lampStyle.pool0],
    [0.55, lampStyle.pool1],
    [1, lampStyle.poolEnd]
  ]);
  ctx.fillStyle = g;
  circle(ctx, 0, 0, lamp.w * 7.4, null);
  ctx.fill();
  ctx.restore();
  // 灯光照到打包台上
  ctx.globalAlpha = night * 0.5;
  const benchGlow = linear(ctx, 0, pen.y + pen.h, 0, s.h, [
    [0, lampStyle.bench0],
    [1, lampStyle.bench1]
  ]);
  ctx.fillStyle = benchGlow;
  ctx.fillRect(0, pen.y + pen.h, s.w, Math.max(0, s.h - pen.h));
  // 灯头亮点
  ctx.globalAlpha = night * 0.9;
  circle(ctx, cx, headY, lamp.w * 0.24, lampStyle.head);
  ctx.restore();
}

/* =========================================================
   农庄生活场景
   ========================================================= */
function lifeCurrentName(index) {
  const lvl = getLifeLevel(index);
  const cat = CONFIG.lifeCategories[index];
  if (!cat) return '';
  if (lvl > 0) return cat.items[Math.min(lvl, cat.items.length) - 1].name;
  return '点击收藏';
}
function homeStripColor(seasonIndex, weatherMode) {
  if (seasonIndex === 3 || weatherMode === 'snow') return '#D6E5E7';
  if (seasonIndex === 2) return '#AC925C';
  return '#86BE74';
}
function triggerHomeInteraction(kind) {
  let text = '';
  let emoji = '✨';
  let sound = 'click';
  if (kind === 'house') {
    const lv = getLifeLevel(0);
    text = lv > 0 ? '屋里亮着暖光，窗台上落着一只小鸟。' : '小屋还在等第一件家具。';
    emoji = lv > 0 ? '🏠' : '🏡';
  } else if (kind === 'car') {
    const lv = getLifeLevel(1);
    text = lv > 0 ? '车喇叭响了一声，母鸡们齐刷刷抬头。' : '车库还空着，先收藏一辆座驾吧。';
    emoji = lv > 0 ? '🚗' : '🛵';
    sound = lv > 0 ? 'honk' : 'click';
  } else if (kind === 'rv') {
    const lv = getLifeLevel(2);
    text = lv > 0 ? '房车准备出发，后备箱里装满了鸡蛋。' : '这里还空着，收藏一辆房车去旅行吧。';
    emoji = '🚐';
  } else if (kind === 'patio') {
    const lv = getLifeLevel(3);
    if (lv >= 7) { text = '今晚的星空很亮，躺着数星星吧。'; emoji = '🌌'; sound = 'toggle'; }
    else if (lv >= 6) { text = '小黄鸭在浴缸里漂着，母鸡在门口排队。'; emoji = '🦆'; sound = 'water'; }
    else if (lv >= 5) { text = '壁炉噼啪作响，鸡群挤在炉边打盹。'; emoji = '🔥'; }
    else if (lv >= 4) { text = '钢琴声飘过露台，母鸡下蛋都跟着打拍子。'; emoji = '🎵'; sound = 'piano'; }
    else if (lv >= 3) { text = '大沙发陷下去一个温柔的坑。'; emoji = '🛋️'; }
    else if (lv >= 2) { text = '餐桌上摆着一篮刚捡的鸡蛋。'; emoji = '🍽️'; }
    else if (lv >= 1) { text = '摇椅吱呀一响，母鸡就围过来午睡。'; emoji = '🪑'; }
    else { text = '露台还空着，先收藏一件家具吧。'; emoji = '🌿'; }
  } else if (kind === 'shelf') {
    const lv = getLifeLevel(4);
    text = lv > 0 ? '收藏品在柜子里闪了一下，像在跟你打招呼。' : '陈列柜还空着，去收藏第一件故事吧。';
    emoji = lv > 0 ? '✨' : '🏺';
    sound = lv > 0 ? 'gold' : 'click';
  }
  homeInteraction = { kind, text, emoji, born: nowMs(), until: nowMs() + 2600 };
  showToast(text, 'info', 2400);
  Sound.play(sound);
  Platform.haptic('light');
}
function drawHomeInteraction(ctx, t) {
  if (!homeInteraction) return;
  if (nowMs() > homeInteraction.until) { homeInteraction = null; return; }
  const rect = SCENE_RECTS[homeInteraction.kind === 'patio' ? 'patio' : homeInteraction.kind === 'shelf' ? 'shelf' : homeInteraction.kind];
  if (!rect) return;
  const now = nowMs();
  const k = clamp((now - homeInteraction.born) / (homeInteraction.until - homeInteraction.born), 0, 1);
  const alpha = k < 0.12 ? k / 0.12 : k > 0.72 ? (1 - k) / 0.28 : 1;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h * 0.35;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  drawGuidePulse(ctx, cx, rect.y + rect.h * 0.45, rect.w * 0.42, THEME.coral, t);
  drawEmoji(ctx, homeInteraction.emoji, cx, cy - k * 10, 26);
  const label = homeInteraction.text;
  const tw = textWidth(ctx, label, 9.5, 500);
  const bw = Math.min(SCENE_RECTS.s.w - 24, tw + 18);
  const bx = clamp(cx - bw / 2, 8, SCENE_RECTS.s.w - bw - 8);
  const by = rect.y - 26;
  fillRR(ctx, bx, by, bw, 20, 10, 'rgba(255,253,247,.95)');
  ctx.strokeStyle = 'rgba(60,70,60,.10)'; ctx.lineWidth = 0.8;
  rrPath(ctx, bx, by, bw, 20, 10); ctx.stroke();
  text(ctx, fitText(ctx, label, bw - 12, 9.5, 500), bx + bw / 2, by + 10, 9.5, THEME.ink, 500, 'center');
  ctx.restore();
}

function drawHomePath(ctx, play, groundY, style) {
  const x0 = play.x + play.w * 0.075;
  const x1 = play.x + play.w * 0.43;
  const y = groundY + 22;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.quadraticCurveTo(play.x + play.w * 0.18, y - 8, play.x + play.w * 0.28, y + 4);
  ctx.quadraticCurveTo(play.x + play.w * 0.38, y + 14, x1, y - 2);
  ctx.lineTo(x1 + 10, y + 18);
  ctx.quadraticCurveTo(play.x + play.w * 0.30, y + 32, x0 - 8, y + 22);
  ctx.closePath();
  ctx.fillStyle = style === 1 ? '#C9C4B6' : style === 2 ? '#E0C8A2' : '#D9B98C';
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,100,70,.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (style === 1) {
    for (let i = 0; i < 9; i++) {
      const px = x0 + (x1 - x0) * (i / 8);
      const py = y + 8 + Math.sin(i * 1.7) * 5;
      ellipse(ctx, px, py, 7, 3.2, 'rgba(235,232,224,.85)', 0.1);
      ellipse(ctx, px + 3, py + 2, 5, 2.4, 'rgba(180,176,166,.45)', 0.1);
    }
  } else if (style === 2) {
    for (let i = 0; i < 7; i++) {
      const px = x0 + (x1 - x0) * (i / 6);
      const py = y + 6 + Math.sin(i * 2.1) * 6;
      circle(ctx, px, py, 2.2, i % 2 ? '#F3A6B8' : '#F6D37C');
      circle(ctx, px + 5, py + 4, 1.3, '#7FA86A');
    }
  }
  ctx.restore();
}

function drawHomeScene(t) {
  const ctx = GameCtx;
  const L = LAYOUT;
  const s = L.scene;
  const play = L.play;
  const seasonIndex = getSeasonIndex();
  const weatherMode = getWeatherMode();
  const night = visualNight;
  const horizon = s.h * 0.46;
  const groundY = s.h * 0.735;
  const houseW = Math.min(play.w * 0.25, 225);
  const houseH = houseW * 0.78;
  const house = { x: play.x + play.w * 0.355 - houseW / 2, y: groundY - houseH, w: houseW, h: houseH };
  const carW = Math.min(play.w * 0.125, 108);
  const carH = carW * 0.46;
  const car = { x: play.x + play.w * 0.16 - carW / 2, y: groundY + 28 - carH, w: carW, h: carH };
  const rvW = Math.min(play.w * 0.17, 148);
  const rvH = rvW * 0.42;
  const rv = { x: play.x + play.w * 0.79 - rvW / 2, y: groundY + 22 - rvH, w: rvW, h: rvH };
  const patioW = Math.min(play.w * 0.13, 112);
  const patioH = patioW * 0.62;
  const patio = { x: play.x + play.w * 0.615 - patioW / 2, y: groundY + 34 - patioH, w: patioW, h: patioH };
  const shelfW = Math.min(play.w * 0.07, 62);
  const shelfH = shelfW * 1.25;
  const shelf = { x: play.x + play.w * 0.515 - shelfW / 2, y: groundY + 8 - shelfH, w: shelfW, h: shelfH };
  const signW = Math.min(play.w * 0.065, 58);
  const signH = signW * 1.15;
  const sign = { x: play.x + play.w * 0.93 - signW / 2, y: groundY + 20 - signH, w: signW, h: signH };
  const gateW = Math.min(play.w * 0.085, 76);
  const gateH = gateW * 1.05;
  const gate = { x: play.x + play.w * 0.045 - gateW / 2, y: groundY + 26 - gateH, w: gateW, h: gateH };
  SCENE_RECTS = {
    s, play, seasonIndex, weatherMode, night, horizon, groundY,
    house, car, rv, patio, shelf, sign, gate
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, s.w, s.h);
  ctx.clip();

  drawHomeBackdrop(ctx, s, play, horizon, seasonIndex, weatherMode, night, t);
  drawHomePath(ctx, play, groundY, (state.decor && state.decor.path) || 0);

  // 物件（按纵深从前到后）
  drawCottageArt(ctx, house.x, house.y, house.w, house.h, t, getLifeLevel(0), night);
  drawShelfArt(ctx, shelf.x, shelf.y, shelf.w, shelf.h, getLifeLevel(4), t);
  drawSignpostArt(ctx, sign.x, sign.y, sign.w, sign.h, getFarmStageConfig().name, t);
  drawRvArt(ctx, rv.x, rv.y, rv.w, rv.h, getLifeLevel(2), t);
  drawCarArt(ctx, car.x, car.y, car.w, car.h, getLifeLevel(1), t);
  drawPatioArt(ctx, patio.x, patio.y, patio.w, patio.h, t, getLifeLevel(3));
  drawGateArt(ctx, gate.x, gate.y, gate.w, gate.h, t);
  // 花丛
  for (let i = 0; i < 6; i++) {
    const bx = house.x + house.w * (0.02 + i * 0.19);
    ctx.save();
    ctx.globalAlpha = 0.65;
    circle(ctx, bx, house.y + house.h + 5, 2.2, i % 2 ? '#F4A08C' : '#F3CE72');
    ctx.restore();
  }

  // 夜晚
  if (night > 0.02) {
    ctx.save();
    const ng = linear(ctx, 0, 0, 0, s.h, [
      [0, 'rgba(13,24,42,' + (night * 0.66).toFixed(3) + ')'],
      [0.55, 'rgba(19,37,50,' + (night * 0.5).toFixed(3) + ')'],
      [1, 'rgba(28,47,44,' + (night * 0.28).toFixed(3) + ')']
    ]);
    ctx.fillStyle = ng;
    ctx.fillRect(0, 0, s.w, s.h);
    drawNightSky(ctx, { x: 0, y: 0, w: s.w, h: horizon * 1.2 }, night, t);
    if (night > 0.12) {
      ctx.globalAlpha = (night - 0.12) * 0.6;
      const glow = radial(ctx, house.x + house.w * 0.5, house.y + house.h * 0.66, 2, house.x + house.w * 0.5, house.y + house.h * 0.66, house.w * 0.55, [[0, 'rgba(255,222,146,.55)'], [1, 'rgba(255,222,146,0)']]);
      ctx.fillStyle = glow;
      circle(ctx, house.x + house.w * 0.5, house.y + house.h * 0.66, house.w * 0.55, null);
      ctx.fill();
    }
    ctx.restore();
  }
  drawWeatherArt(ctx, 0, 0, s.w, s.h, weatherMode, t, night);
  drawHomeInteraction(ctx, t);

  // 可收藏 / 可升级的引导高亮（面板打开时不显示）
  const homeGuides = [];
  if (!uiDrawer && !uiPopover && !uiAlert) {
    const afford = (c) => state.coins + 1e-9 >= c;
    [[house, 0], [car, 1], [rv, 2], [patio, 3], [shelf, 4]].forEach(([rect, idx]) => {
      const nextItem = getLifeNextItem(idx);
      if (nextItem && afford(nextItem.cost)) homeGuides.push({ rect, color: THEME.coral, icon: 'arrowUp', strong: false });
    });
    const nextStage = getNextFarmStage();
    if (nextStage && afford(nextStage.requirement)) homeGuides.push({ rect: sign, color: THEME.gold, icon: 'arrowUp', strong: false });
  }
  drawGuides(ctx, homeGuides, t);

  // 场景内的生活入口铭牌（画在天气之后，始终可读）
  drawHomePlaque(ctx, house.x + house.w / 2, house.y + house.h + 7, '房产', lifeCurrentName(0), night, 106);
  drawHomePlaque(ctx, car.x + car.w / 2, car.y + car.h + 5, '座驾', lifeCurrentName(1), night, 94);
  drawHomePlaque(ctx, rv.x + rv.w / 2, rv.y + rv.h + 5, '房车', lifeCurrentName(2), night, 94);
  drawHomePlaque(ctx, patio.x + patio.w / 2, patio.y + patio.h + 5, '家具', lifeCurrentName(3), night, 90);
  drawHomePlaque(ctx, shelf.x + shelf.w / 2, shelf.y + shelf.h + 5, '收藏品', lifeCurrentName(4), night, 100);

  // 点击热区
  addHit(SCENE_HITS, 'home-house', house.x - 8, house.y - 8, house.w + 16, house.h + 34, { kind: 'scene', type: 'homeHouse' });
  addHit(SCENE_HITS, 'home-car', car.x - 8, car.y - 6, car.w + 16, car.h + 30, { kind: 'scene', type: 'homeCar' });
  addHit(SCENE_HITS, 'home-rv', rv.x - 8, rv.y - 6, rv.w + 16, rv.h + 30, { kind: 'scene', type: 'homeRv' });
  addHit(SCENE_HITS, 'home-patio', patio.x - 6, patio.y - 4, patio.w + 12, patio.h + 28, { kind: 'scene', type: 'homePatio' });
  addHit(SCENE_HITS, 'home-shelf', shelf.x - 8, shelf.y - 8, shelf.w + 16, shelf.h + 30, { kind: 'scene', type: 'homeShelf' });
  addHit(SCENE_HITS, 'home-stage', sign.x - 10, sign.y - 8, sign.w + 20, sign.h + 20, { kind: 'scene', type: 'homeStage' });
  addHit(SCENE_HITS, 'home-gate', gate.x - 10, gate.y - 6, gate.w + 22, gate.h + 22, { kind: 'scene', type: 'homeGate' });

  // 顶部可读性渐变
  const scrim = night > 0.45
    ? linear(ctx, 0, 0, 0, 92, [[0, 'rgba(10,18,30,.42)'], [1, 'rgba(10,18,30,0)']])
    : linear(ctx, 0, 0, 0, 92, [[0, 'rgba(255,255,255,.48)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, s.w, 92);
  ctx.restore();

  // 安全区底部的草地延展
  ctx.fillStyle = homeStripColor(seasonIndex, weatherMode);
  ctx.fillRect(0, s.h, DesignW, Math.max(0, DesignH - s.h));
}

function drawHomePlaque(ctx, cx, y, title, sub, night, maxW) {
  const tw = textWidth(ctx, title, 9.8, 600);
  const sw = sub ? textWidth(ctx, sub, 7.6, 500) : 0;
  const w = Math.min(maxW || 100, Math.max(tw, sw) + 18);
  const h = sub ? 25 : 16;
  const x = cx - w / 2;
  ctx.save();
  const bg = night > 0.45 ? 'rgba(32,44,40,.62)' : 'rgba(255,252,244,.9)';
  const fg = night > 0.45 ? 'rgba(255,247,228,.94)' : '#4E6457';
  const subFg = night > 0.45 ? 'rgba(255,244,220,.66)' : '#82958A';
  drawSoftShadow(ctx, cx, y + h / 2 + 2.5, w * 0.72, h * 1.1, 'soft', 0.5);
  fillRR(ctx, x, y, w, h, 5, bg);
  ctx.strokeStyle = night > 0.45 ? 'rgba(255,255,255,.16)' : 'rgba(190,170,140,.5)';
  ctx.lineWidth = 0.7;
  rrPath(ctx, x, y, w, h, 5);
  ctx.stroke();
  text(ctx, title, cx, y + (sub ? 8.5 : h / 2), 9.8, fg, 600, 'center');
  if (sub) text(ctx, fitText(ctx, sub, w - 10, 7.6, 500), cx, y + 18, 7.6, subFg, 500, 'center');
  ctx.restore();
}

function drawHomeBackdrop(ctx, s, play, horizon, seasonIndex, weatherMode, night, t) {
  const skyStops = [
    [[0, '#D8EFF9'], [0.55, '#EFF8F6'], [1, '#FFF5DF']],
    [[0, '#CFEAFA'], [0.55, '#E7F6FE'], [1, '#FFF1CE']],
    [[0, '#F5E0C8'], [0.55, '#F9EEDF'], [1, '#FBF3E2']],
    [[0, '#E6F1F7'], [0.55, '#F3FAFC'], [1, '#FBFDFC']]
  ][clamp(seasonIndex, 0, 3)];
  const sky = linear(ctx, 0, 0, 0, horizon + 24, skyStops.map(([o, c]) => [o, c]));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, s.w, horizon + 26);
  // 太阳
  const sunVis = weatherMode === 'rain' || weatherMode === 'storm' ? 0.05
    : weatherMode === 'fog' ? 0.12 : weatherMode === 'snow' ? 0.4 : 1;
  const sunX = play.x + play.w * 0.76;
  const sunY = horizon * 0.3;
  ctx.save();
  ctx.globalAlpha = (1 - night) * 0.95 * sunVis;
  const sg = radial(ctx, sunX, sunY, 2, sunX, sunY, horizon * 0.42, [[0, 'rgba(255,247,194,.8)'], [0.55, 'rgba(255,228,135,.18)'], [1, 'rgba(255,228,135,0)']]);
  ctx.fillStyle = sg;
  circle(ctx, sunX, sunY, horizon * 0.42, null);
  ctx.fill();
  circle(ctx, sunX, sunY, Math.min(24, horizon * 0.1), '#FFE98F');
  ctx.restore();
  // 云
  let ca = 0.58, cc = '#FFFFFF';
  if (weatherMode === 'rain') { ca = 0.6; cc = '#D3E0E6'; }
  else if (weatherMode === 'storm') { ca = 0.76; cc = '#B3C1C9'; }
  else if (weatherMode === 'fog') { ca = 0.48; cc = '#E4EDEF'; }
  else if (weatherMode === 'snow') { ca = 0.5; cc = '#D8E5EB'; }
  drawCloud(ctx, play.x + play.w * 0.25 + Math.sin(t * .015) * 7, horizon * 0.34, 0.8, cc, ca);
  drawCloud(ctx, play.x + play.w * 0.55 + Math.sin(t * .012 + 2) * 8, horizon * 0.2, 0.58, cc, ca * .85);
  // 远山
  const hp = [
    ['#C3E4AE', '#A6D18F'], ['#B4DD9D', '#8CC47E'],
    ['#E5C48F', '#C9A46E'], ['#DFEBE7', '#C3D6D1']
  ][clamp(seasonIndex, 0, 3)];
  ctx.fillStyle = hp[0];
  ctx.beginPath();
  ctx.moveTo(-20, horizon + 8);
  ctx.quadraticCurveTo(s.w * .2, horizon - horizon * .14, s.w * .48, horizon + 4);
  ctx.quadraticCurveTo(s.w * .74, horizon + horizon * .06, s.w + 20, horizon - horizon * .03);
  ctx.lineTo(s.w + 20, horizon + 30);
  ctx.lineTo(-20, horizon + 30);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = hp[1];
  ctx.beginPath();
  ctx.moveTo(-20, horizon + 20);
  ctx.quadraticCurveTo(s.w * .35, horizon + 2, s.w * .66, horizon + 22);
  ctx.quadraticCurveTo(s.w * .9, horizon + 10, s.w + 20, horizon + 18);
  ctx.lineTo(s.w + 20, horizon + 40);
  ctx.lineTo(-20, horizon + 40);
  ctx.closePath();
  ctx.fill();
  // 草坪
  const snowGround = seasonIndex === 3 || weatherMode === 'snow';
  const ground = linear(ctx, 0, horizon, 0, s.h, snowGround
    ? [[0, '#F9FDFE'], [0.65, '#EDF5F6'], [1, '#D6E5E7']]
    : seasonIndex === 2
      ? [[0, '#D9C693'], [0.6, '#C5AD77'], [1, '#AC925C']]
      : [[0, '#B6DCA1'], [0.55, '#9CCF86'], [1, '#86BE74']]);
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, s.w, s.h - horizon);
  // 远方的农场
  const barnX = play.x + play.w * 0.055;
  const barnY = horizon + 6;
  ctx.save();
  ctx.globalAlpha = 0.8;
  ellipse(ctx, barnX + 23, barnY + 27, 27, 4, 'rgba(60,70,45,.16)');
  fillRR(ctx, barnX + 10, barnY + 14, 26, 15, 1.5, '#FFF9EE');
  ctx.beginPath();
  ctx.moveTo(barnX + 6, barnY + 15);
  ctx.lineTo(barnX + 23, barnY + 3);
  ctx.lineTo(barnX + 40, barnY + 15);
  ctx.closePath();
  ctx.fillStyle = '#EA7F67';
  ctx.fill();
  fillRR(ctx, barnX + 20, barnY + 20, 6, 9, 1, '#3C6759');
  ctx.restore();
  // 小路
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(play.x + play.w * 0.02, s.h);
  ctx.quadraticCurveTo(play.x + play.w * 0.08, s.h * 0.86, play.x + play.w * 0.2, s.h * 0.83);
  ctx.quadraticCurveTo(play.x + play.w * 0.27, s.h * 0.81, play.x + play.w * 0.28, s.h * 0.86);
  ctx.quadraticCurveTo(play.x + play.w * 0.2, s.h * 0.9, play.x + play.w * 0.13, s.h);
  ctx.closePath();
  ctx.fillStyle = snowGround ? '#EAF3F5' : '#EBD9B8';
  ctx.fill();
  ctx.restore();
  // 栅栏与树
  drawFence(ctx, play.x + play.w * 0.02, horizon + 2, play.w * 0.96, horizon * 0.18, snowGround);
  drawTree(ctx, play.x + play.w * 0.08, horizon + 10, horizon * 0.42, seasonIndex, 0.8);
  drawTree(ctx, play.x + play.w * 0.22, horizon + 14, horizon * 0.3, seasonIndex, 0.7);
  drawTree(ctx, play.x + play.w * 0.94, horizon + 8, horizon * 0.4, seasonIndex, 0.76);
  drawTree(ctx, play.x + play.w * 0.86, horizon + 18, horizon * 0.26, seasonIndex, 0.6);
  // 花草
  ctx.save();
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 14; i++) {
    const x = play.x + play.w * (0.04 + i * 0.069);
    const y = horizon + 20 + ((i * 53) % Math.max(1, s.h * 0.2));
    line(ctx, x, y, x + 1.5, y - 4.5, '#7FAF67', 1);
    if (i % 3 === 0) circle(ctx, x + 1.5, y - 5.5, 1.3, i % 2 ? '#FFF4CF' : '#FFD2D8');
  }
  ctx.restore();
  drawSeasonParticles(ctx, { x: 0, y: 0, w: s.w, h: horizon + 40 }, seasonIndex, t, night);
  if (weatherMode === 'rain' || weatherMode === 'storm' || weatherMode === 'fog' || weatherMode === 'snow') {
    ctx.save();
    ctx.globalAlpha = weatherMode === 'storm' ? 0.2 : weatherMode === 'rain' ? 0.12
      : weatherMode === 'fog' ? 0.08 : 0.05;
    ctx.fillStyle = weatherMode === 'snow' ? '#66869A' : weatherMode === 'storm' ? '#31434F' : '#5A7381';
    ctx.fillRect(0, 0, s.w, s.h);
    ctx.restore();
  }
}

function drawSceneBackdrop(ctx, s, play, pen, horizon, seasonIndex, weatherMode, night, t) {
  const skyStops = [
    [[0, '#D8EFF9'], [0.55, '#EAF8FC'], [1, '#F7F4E6']],
    [[0, '#CDE9F8'], [0.55, '#E4F5FE'], [1, '#FFF4D9']],
    [[0, '#F3DDCA'], [0.55, '#F8EDE0'], [1, '#EEF4DF']],
    [[0, '#E2EFF6'], [0.55, '#F1F9FC'], [1, '#FAFCFA']]
  ][clamp(seasonIndex, 0, 3)];
  const sky = linear(ctx, 0, 0, 0, horizon + 20, skyStops.map(([o, c]) => [o, c]));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, s.w, horizon + 24);

  // 太阳 / 光晕
  const sunVis = weatherMode === 'rain' || weatherMode === 'storm' ? 0.06
    : weatherMode === 'fog' ? 0.14 : weatherMode === 'snow' ? 0.45 : 1;
  const sunX = play.x + play.w * 0.79;
  const sunY = horizon * 0.28;
  ctx.save();
  ctx.globalAlpha = (1 - night) * 0.9 * sunVis;
  const sglow = radial(ctx, sunX, sunY, 2, sunX, sunY, pen.h * 0.28, [[0, 'rgba(255,247,194,.78)'], [0.55, 'rgba(255,228,135,.18)'], [1, 'rgba(255,228,135,0)']]);
  ctx.fillStyle = sglow;
  circle(ctx, sunX, sunY, pen.h * 0.28, null);
  ctx.fill();
  circle(ctx, sunX, sunY, Math.min(26, pen.h * 0.075), '#FFE98F');
  ctx.globalAlpha = (1 - night) * 0.55 * sunVis;
  circle(ctx, sunX, sunY, Math.min(19, pen.h * 0.055), '#FFF9CB');
  ctx.restore();

  // 云
  let cloudAlpha = 0.6, cloudColor = '#FFFFFF';
  if (weatherMode === 'rain') { cloudAlpha = 0.62; cloudColor = '#D3E0E6'; }
  else if (weatherMode === 'storm') { cloudAlpha = 0.78; cloudColor = '#B3C1C9'; }
  else if (weatherMode === 'fog') { cloudAlpha = 0.5; cloudColor = '#E4EDEF'; }
  else if (weatherMode === 'snow') { cloudAlpha = 0.5; cloudColor = '#D8E5EB'; }
  drawCloud(ctx, play.x + play.w * 0.22 + Math.sin(t * .015) * 7, horizon * 0.34, 0.85, cloudColor, cloudAlpha);
  drawCloud(ctx, play.x + play.w * 0.52 + Math.sin(t * .012 + 2) * 9, horizon * 0.2, 0.62, cloudColor, cloudAlpha * .85);
  drawCloud(ctx, play.x + play.w * 0.92, horizon * 0.42, 0.5, cloudColor, cloudAlpha * .5);

  // 远山
  const hillPalette = [
    ['#C3E4AE', '#A6D18F'], ['#B4DD9D', '#8CC47E'],
    ['#E5C48F', '#C9A46E'], ['#DFEBE7', '#C3D6D1']
  ][clamp(seasonIndex, 0, 3)];
  ctx.fillStyle = hillPalette[0];
  ctx.beginPath();
  ctx.moveTo(-20, horizon + 8);
  ctx.quadraticCurveTo(s.w * .2, horizon - pen.h * .11, s.w * .48, horizon + 4);
  ctx.quadraticCurveTo(s.w * .74, horizon + pen.h * .05, s.w + 20, horizon - pen.h * .03);
  ctx.lineTo(s.w + 20, horizon + 30);
  ctx.lineTo(-20, horizon + 30);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = hillPalette[1];
  ctx.beginPath();
  ctx.moveTo(-20, horizon + 20);
  ctx.quadraticCurveTo(s.w * .35, horizon + 2, s.w * .66, horizon + 22);
  ctx.quadraticCurveTo(s.w * .9, horizon + 10, s.w + 20, horizon + 18);
  ctx.lineTo(s.w + 20, horizon + 40);
  ctx.lineTo(-20, horizon + 40);
  ctx.closePath();
  ctx.fill();

  // 地面
  const snowGround = seasonIndex === 3 || weatherMode === 'snow';
  const ground = linear(ctx, 0, horizon, 0, s.h, snowGround
    ? [[0, '#F9FDFE'], [0.7, '#ECF4F5'], [1, '#DCE9EB']]
    : seasonIndex === 2
      ? [[0, '#E3D4A6'], [0.62, '#D4C18A'], [1, '#C5B078']]
      : [[0, '#BFE0A9'], [0.62, '#A9D291'], [1, '#94C17D']]);
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, s.w, s.h - horizon);
  // 草地色块
  ctx.save();
  ctx.globalAlpha = 0.22;
  for (let i = 0; i < 16; i++) {
    ellipse(ctx, (i * 137 + 53) % s.w, horizon + 16 + ((i * 41) % Math.max(1, pen.h - 30)), 22, 5, snowGround ? '#FFFFFF' : '#8DBB74');
  }
  ctx.restore();

  // 树（最左一棵右移，给生活入口留出位置）
  const treeH = pen.h * 0.26;
  drawTree(ctx, play.x + play.w * 0.13, horizon + 6, treeH, seasonIndex, 0.8);
  drawTree(ctx, play.x + play.w * 0.18, horizon + 12, treeH * 0.8, seasonIndex, 0.72);
  drawTree(ctx, play.x + play.w * 0.79, horizon + 8, treeH * 0.9, seasonIndex, 0.75);
  drawTree(ctx, play.x + play.w * 0.93, horizon + 3, treeH * 1.05, seasonIndex, 0.78);

  // 鸡舍前的小路
  const barnCenterX = play.x + play.w * 0.31;
  ctx.save();
  ctx.globalAlpha = 0.4;
  ellipse(ctx, barnCenterX, horizon + pen.h * 0.28, play.w * 0.13, pen.h * 0.045, snowGround ? 'rgba(210,230,235,.9)' : 'rgba(238,222,190,.9)');
  ctx.restore();

  // 草叶与小花
  if (!snowGround) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < 12; i++) {
      const x = play.x + play.w * (0.06 + i * 0.078);
      const y = horizon + 10 + ((i * 37) % Math.max(1, pen.h * 0.25));
      line(ctx, x, y, x + 1.5, y - 4.5, '#7FAF67', 1);
      if (i % 3 === 0) circle(ctx, x + 1.5, y - 5.5, 1.3, i % 2 ? '#FFF4CF' : '#FFD7C8');
    }
    ctx.restore();
  }
  drawSeasonParticles(ctx, pen, seasonIndex, t, night);

  // 阴天压暗
  if (weatherMode === 'rain' || weatherMode === 'storm' || weatherMode === 'fog' || weatherMode === 'snow') {
    ctx.save();
    ctx.globalAlpha = weatherMode === 'storm' ? 0.22 : weatherMode === 'rain' ? 0.13
      : weatherMode === 'fog' ? 0.08 : 0.05;
    ctx.fillStyle = weatherMode === 'snow' ? '#66869A' : weatherMode === 'storm' ? '#31434F' : '#5A7381';
    ctx.fillRect(0, 0, s.w, horizon + pen.h * 0.4);
    ctx.restore();
  }
}

function drawWorkbench(ctx, bench, play, night, t) {
  // 打包台台面
  const g = linear(ctx, 0, bench.y, 0, bench.y + bench.h, [[0, '#FBF3E6'], [0.35, '#F3E7D4'], [1, '#E9DAC2']]);
  ctx.fillStyle = g;
  ctx.fillRect(0, bench.y, bench.w, bench.h);
  // 台面边缘
  line(ctx, 0, bench.y + 0.5, bench.w, bench.y + 0.5, 'rgba(255,253,246,.85)', 1.6);
  ctx.save();
  ctx.globalAlpha = 0.16;
  for (let x = 34; x < bench.w; x += 68) line(ctx, x, bench.y + 8, x - 12, bench.y + bench.h, '#B79B78', 0.8);
  for (let y = bench.y + 24; y < bench.y + bench.h; y += 23) line(ctx, 0, y, bench.w, y, '#C2A582', 0.6);
  ctx.restore();
  // 台面顶部阴影
  ctx.save();
  const sh = linear(ctx, 0, bench.y - 6, 0, bench.y + 16, [[0, 'rgba(70,52,30,.16)'], [1, 'rgba(70,52,30,0)']]);
  ctx.fillStyle = sh;
  ctx.fillRect(0, bench.y - 6, bench.w, 22);
  ctx.restore();
  // 夜里打包台的暖光（只在开灯时出现）
  if (night > 0.05 && hasNightLight()) {
    ctx.save();
    ctx.globalAlpha = night * 0.62;
    const warm = radial(ctx, play.x + play.w * 0.5, bench.y + bench.h * 0.45, 6, play.x + play.w * 0.5, bench.y + bench.h * 0.45, play.w * 0.55, [[0, 'rgba(255,220,150,.44)'], [1, 'rgba(255,220,150,0)']]);
    ctx.fillStyle = warm;
    ctx.fillRect(0, bench.y, bench.w, bench.h);
    ctx.restore();
  }
}

function drawEggsAndBoxes(ctx, play, pen, floorY, lowerY, t) {
  const eggScale = clamp(play.w / 900, 0.9, 1.15);
  for (const egg of eggs) {
    if (egg.removed) continue;
    let ex = play.x + egg.x * play.w;
    let ey = egg.zone === 'floor' ? floorY : lowerY;
    let alpha = 1;
    if (egg.zone === 'floor' && egg.drop) {
      const k = clamp(egg.drop.t / egg.drop.dur, 0, 1);
      const dropFromY = pen.y + clamp(egg.drop.fromY, 0.1, 0.9) * pen.h;
      ey = dropFromY + (floorY - dropFromY) * k * k;
      alpha = 0.3 + k * 0.7;
    }
    if (egg.anim) {
      const k = clamp(egg.anim.t / egg.anim.dur, 0, 1);
      if (egg.anim.type === 'hole') {
        // 点击捡蛋：先带小弧线飞到落蛋口，再自由落体掉进接蛋窝
        const p = getDropFallPos(play, floorY, lowerY, egg.anim.fromX, k);
        ex = p.x;
        ey = p.y;
      } else {
        ex = play.x + (egg.anim.fromX + (0.88 - egg.anim.fromX) * (1 - Math.pow(1 - k, 2))) * play.w;
        ey = lowerY - Math.sin(k * Math.PI) * 15;
      }
      alpha = 1 - k * 0.1;
    }
    drawEggArt(ctx, egg, ex, ey, eggScale, t, alpha);
  }
  for (const box of boxes) {
    if (box.removed) continue;
    drawBoxArt(ctx, box, play.x + box.x * play.w, lowerY - 10, t);
  }
}

function showSaleReceipt(data) {
  saleReceipt = Object.assign({}, data, { born: nowMs(), until: nowMs() + 2600 });
}
function drawSaleReceiptCard(ctx, s, t) {
  if (!saleReceipt) return;
  const now = nowMs();
  if (now > saleReceipt.until) { saleReceipt = null; return; }
  const L = getLayout();
  const appear = clamp((now - saleReceipt.born) / 180, 0, 1);
  const fade = clamp((saleReceipt.until - now) / 260, 0, 1);
  const w = 178;
  const h = 94;
  const x = DesignW - SafeRight - w - 14;
  const y = L.tabTop - h - 18 - (1 - appear) * 8;
  ctx.save();
  ctx.globalAlpha = clamp(fade, 0, 1);
  drawSoftShadow(ctx, x + w / 2, y + h / 2 + 3, w * 0.55, h * 0.8, 'soft', 0.5);
  fillRR(ctx, x, y, w, h, 12, 'rgba(255,253,247,.97)');
  ctx.strokeStyle = 'rgba(210,190,150,.45)';
  ctx.lineWidth = 1;
  rrPath(ctx, x, y, w, h, 12);
  ctx.stroke();
  const title = saleReceipt.golden ? '金蛋小票' : saleReceipt.count ? '整箱小票' : '卖蛋小票';
  text(ctx, title, x + 12, y + 17, 10.5, THEME.goldDeep, 600);
  if (saleReceipt.newbie) {
    const bw = 58;
    fillRR(ctx, x + w - bw - 10, y + 8, bw, 17, 8.5, 'rgba(221,180,75,.16)');
    text(ctx, '开张价 ×3', x + w - bw / 2 - 10, y + 16.5, 8.8, THEME.goldDeep, 600, 'center');
  }
  const base = Number(saleReceipt.base) || 0;
  const weather = Number(saleReceipt.weather) || 1;
  const stage = Number(saleReceipt.stage) || 1;
  const proc = Math.max(0, Math.round(((Number(saleReceipt.processing) || 1) - 1) * 100));
  const life = Math.max(0, Math.round(((Number(saleReceipt.life) || 1) - 1) * 1000) / 10);
  text(ctx, '基础 ' + fmtPrice(base) + ' × 行情 ' + weather.toFixed(2) + ' × 阶段 ' + stage.toFixed(2), x + 12, y + 35, 8.8, THEME.ink2, 500);
  text(ctx, '加工 +' + proc + '% · 加成 +' + life + '%'
    + (saleReceipt.golden ? ' · 金蛋 ×' + CONFIG.goldenMultiplier : '')
    + (saleReceipt.valueMult > 1 ? ' · 品种 ×' + saleReceipt.valueMult : '')
    + (saleReceipt.count ? ' · ' + saleReceipt.count + ' 枚' : ''), x + 12, y + 50, 8.8, THEME.ink2, 500);
  line(ctx, x + 12, y + 58, x + w - 12, y + 58, 'rgba(180,160,120,.3)', 1);
  text(ctx, '+' + fmt(saleReceipt.value) + ' 金币', x + w - 12, y + 76, 13, saleReceipt.golden ? '#B8861D' : THEME.green, 600, 'right');
  text(ctx, saleReceipt.newbie ? '前三倍价 · 仅限开张' : '已记入收益', x + 12, y + 76, 8.5, THEME.ink3, 500);
  ctx.restore();
}
function drawAmbientLife(ctx, s, pen, barn, t, night, seasonIndex, weatherMode) {
  const rainy = weatherMode === 'rain' || weatherMode === 'storm' || weatherMode === 'snow' || weatherMode === 'fog';
  // 屋顶的猫：开屏 45 秒后出现，天气太差就躲起来
  if (!rainy && Date.now() - sceneBootAt > 45000) {
    const catX = barn.x + barn.w * 0.72;
    const catY = barn.y + barn.h * 0.045 + Math.sin(t * 0.9) * 0.8;
    ctx.save();
    ctx.translate(catX, catY);
    ellipse(ctx, 0, 2, 8, 4.2, '#6C5B4B');
    circle(ctx, -5, -1.5, 4.4, '#6C5B4B');
    ctx.beginPath();
    ctx.moveTo(-7.4, -4.4); ctx.lineTo(-6.4, -8); ctx.lineTo(-4.2, -4.6); ctx.closePath(); ctx.fillStyle = '#6C5B4B'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3.2, -4.6); ctx.lineTo(-2.2, -8); ctx.lineTo(-0.2, -4.2); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(6, 1); ctx.quadraticCurveTo(13, 1, 11, -5); ctx.strokeStyle = '#6C5B4B'; ctx.lineWidth = 1.6; ctx.stroke();
    if (night > 0.45) {
      circle(ctx, -6.4, -1.8, 0.8, '#F6D37C');
      circle(ctx, -3.8, -1.8, 0.8, '#F6D37C');
    }
    ctx.restore();
    SCENE_RECTS.cat = { x: catX - 12, y: catY - 10, w: 24, h: 20 };
  }
  // 白天：蝴蝶与小鸟
  if (night < 0.4 && !rainy) {
    if (seasonIndex === 0 || seasonIndex === 1) {
      for (let i = 0; i < 2; i++) {
        const bx = pen.x + pen.w * (0.28 + 0.44 * (0.5 + 0.5 * Math.sin(t * 0.45 + i * 2.1)));
        const by = pen.y + pen.h * (0.52 + 0.10 * Math.sin(t * 1.6 + i * 1.7));
        const flap = 0.4 + 0.6 * Math.abs(Math.sin(t * 7 + i));
        ctx.save();
        ctx.globalAlpha = 0.75;
        ellipse(ctx, bx - 2.2, by, 2.8 * flap, 1.7, i ? '#F3A6B8' : '#F6D37C', -0.3);
        ellipse(ctx, bx + 2.2, by, 2.8 * flap, 1.7, i ? '#F3A6B8' : '#F6D37C', 0.3);
        ctx.restore();
      }
    }
    if (seasonIndex !== 3) {
      for (let i = 0; i < 2; i++) {
        const bx = pen.x + pen.w * ((t * 0.008 + i * 0.42) % 1.15 - 0.05);
        const by = pen.y + pen.h * (0.14 + i * 0.035 + Math.sin(t * 0.7 + i) * 0.015);
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = '#5F7368';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(bx - 4, by); ctx.quadraticCurveTo(bx, by - 3, bx, by); ctx.quadraticCurveTo(bx, by - 3, bx + 4, by); ctx.stroke();
        ctx.restore();
      }
    }
  }
  // 秋天：落叶
  if (seasonIndex === 2 && !rainy) {
    for (let i = 0; i < 6; i++) {
      const lx = pen.x + pen.w * ((i * 0.17 + Math.sin(t * 0.5 + i) * 0.04) % 1);
      const ly = pen.y + pen.h * (0.30 + ((t * 0.035 + i * 0.14) % 0.55));
      ctx.save();
      ctx.globalAlpha = 0.7 * (1 - night * 0.7);
      ellipse(ctx, lx, ly, 3.2, 1.5, i % 2 ? '#D98A5F' : '#C9A24E', 0.6 + Math.sin(t + i));
      ctx.restore();
    }
  }
  // 夜晚：萤火虫
  if (night > 0.35 && !rainy) {
    for (let i = 0; i < 7; i++) {
      const fx = pen.x + pen.w * (0.18 + 0.64 * ((Math.sin(t * 0.33 + i * 1.7) + 1) / 2));
      const fy = pen.y + pen.h * (0.55 + 0.20 * ((Math.sin(t * 0.47 + i * 2.3) + 1) / 2));
      const a = (0.25 + 0.55 * ((Math.sin(t * 2.1 + i * 1.3) + 1) / 2)) * night;
      ctx.save();
      ctx.globalAlpha = a;
      circle(ctx, fx, fy, 4.2, 'rgba(255,235,140,.22)');
      circle(ctx, fx, fy, 1.4, '#FFF3B0');
      ctx.restore();
    }
  }
}

function drawLockBadge(ctx, cx, cy, key, night) {
  if (isUnlocked(key)) return;
  const label = getUnlockThreshold(key) + ' 蛋';
  const tw = textWidth(ctx, label, 8.5, 600);
  const pw = 28 + tw;
  const x = clamp(cx - pw / 2, 6, Math.max(6, DesignW - SafeRight - pw - 6));
  ctx.save();
  fillRR(ctx, x, cy - 9, pw, 18, 9, night > 0.45 ? 'rgba(24,34,42,.82)' : 'rgba(255,255,255,.93)');
  ctx.strokeStyle = night > 0.45 ? 'rgba(255,255,255,.16)' : 'rgba(60,70,60,.12)';
  ctx.lineWidth = 0.8;
  rrPath(ctx, x, cy - 9, pw, 18, 9); ctx.stroke();
  drawIcon(ctx, 'lock', x + 13, cy, 8, night > 0.45 ? '#FFE6A8' : THEME.ink3, 1.6);
  text(ctx, label, x + 23, cy + 0.5, 8.5, night > 0.45 ? '#FFE6A8' : THEME.ink2, 600);
  ctx.restore();
  if (!SCENE_RECTS.locks) SCENE_RECTS.locks = [];
  SCENE_RECTS.locks.push({ x, y: cy - 9, w: pw, h: 18, key });
}

function drawOfflineCrate(ctx, play, floorY, t) {
  const w = 40;
  const h = 34;
  const cx = play.x + play.w * 0.397;
  const baseY = floorY - 2;
  const bob = Math.sin(t * 2.4) * 2;
  ctx.save();
  ctx.translate(cx, baseY + bob);
  drawSoftShadow(ctx, 0, 2, w * 0.55, 9, 'soft', 0.55);
  fillRR(ctx, -w / 2, -h, w, h, 5, '#B9824C');
  fillRR(ctx, -w / 2 + 2, -h + 3, w - 4, h - 6, 4, '#D7A568');
  line(ctx, -w / 2 + 4, -h * 0.58, w / 2 - 4, -h * 0.58, 'rgba(120,78,40,.42)', 1.4);
  line(ctx, -w / 2 + 4, -h * 0.30, w / 2 - 4, -h * 0.30, 'rgba(120,78,40,.42)', 1.4);
  fillRR(ctx, -4, -h - 2, 8, h + 4, 2, '#D96A55');
  circle(ctx, 0, -h - 2, 4, '#D96A55');
  const pulse = 0.6 + 0.4 * Math.sin(t * 4);
  ctx.globalAlpha = pulse;
  circle(ctx, 0, -h - 20, 9, 'rgba(255,255,255,.92)');
  drawIcon(ctx, 'box', 0, -h - 20, 12, THEME.goldDeep, 1.7);
  ctx.globalAlpha = 1;
  ctx.restore();
  addHit(SCENE_HITS, 'scene-offline-crate', cx - w / 2 - 8, baseY - h - 34, w + 16, h + 40, { kind: 'scene', type: 'offlineCrate' });
}

function drawSceneEventVisual(ctx, s, play, t) {
  if (typeof sceneEvent === 'undefined' || !sceneEvent) return;
  const now = nowMs();
  const k = clamp((now - sceneEvent.born) / Math.max(1, sceneEvent.until - sceneEvent.born), 0, 1);
  const alpha = k < 0.12 ? k / 0.12 : k > 0.72 ? (1 - k) / 0.28 : 1;
  const emojiMap = { fox: '🦊', rat: '🐭', dog: '🐶', tourists: '📸', boom: '🎈', storm: '⚡', blackout: '🔌' };
  const emoji = emojiMap[sceneEvent.type] || '❗';
  const x = play.x + sceneEvent.x * play.w;
  const y = s.y + sceneEvent.y * s.h - Math.sin(k * Math.PI) * 8;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  if (sceneEvent.type === 'storm') {
    const flash = Math.max(0, 1 - k * 4) * 0.24;
    if (flash > 0.005) { ctx.fillStyle = 'rgba(255,255,235,' + flash.toFixed(3) + ')'; ctx.fillRect(0, 0, s.w, s.h); }
  }
  if (sceneEvent.type === 'blackout') {
    const dark = Math.max(0, 1 - k * 3) * 0.32;
    if (dark > 0.005) { ctx.fillStyle = 'rgba(5,8,15,' + dark.toFixed(3) + ')'; ctx.fillRect(0, 0, s.w, s.h); }
  }
  if (sceneEvent.type === 'boom') {
    for (let i = 0; i < 5; i++) {
      const a = k * Math.PI * 2 + i * 1.3;
      const r = 18 + k * 42;
      drawIcon(ctx, 'sparkle', x + Math.cos(a) * r, y + Math.sin(a) * r, 6, '#FFD56B');
    }
  }
  if (sceneEvent.type === 'tourists') {
    for (let i = 0; i < 3; i++) {
      const fx = x + (i - 1) * 26 + Math.sin(now / 120 + i) * 6;
      const fy = y - 34 - ((now / 90 + i * 30) % 20);
      ctx.globalAlpha = clamp(alpha, 0, 1) * 0.6;
      circle(ctx, fx, fy, 2, '#FFFFFF');
    }
    ctx.globalAlpha = clamp(alpha, 0, 1);
  }
  drawSoftShadow(ctx, x, y + 13, 24, 10, 'soft', 0.5);
  drawEmoji(ctx, emoji, x, y, 34);
  const label = sceneEvent.text || '';
  const tw = textWidth(ctx, label, 10, 600);
  const bw = Math.min(s.w - 24, tw + 22);
  const bx = clamp(x - bw / 2, 8, s.w - bw - 8);
  const by = y - 44;
  fillRR(ctx, bx, by, bw, 22, 11, 'rgba(255,253,247,.95)');
  ctx.strokeStyle = 'rgba(60,70,60,.10)'; ctx.lineWidth = 0.8;
  rrPath(ctx, bx, by, bw, 22, 11); ctx.stroke();
  text(ctx, fitText(ctx, label, bw - 14, 10, 600), bx + bw / 2, by + 11, 10, THEME.ink, 600, 'center');
  ctx.restore();
}
function drawSceneEffects(ctx, s, t) {
  const now = nowMs();
  const play = getLayout().play;
  for (const f of floatTexts) {
    const k = clamp((now - f.born) / (f.until - f.born), 0, 1);
    const alpha = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4);
    const x = play.x + f.x * play.w;
    const y = s.y + f.y * s.h - k * 24;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    setFont(ctx, f.size, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.strokeText(f.text, x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, x, y);
    ctx.restore();
  }
  for (const sp of sparkles) {
    const k = clamp(sp.life / sp.max, 0, 1);
    ctx.save();
    ctx.globalAlpha = (1 - k) * 0.9;
    drawIcon(ctx, 'sparkle', play.x + sp.x * play.w, s.y + sp.y * s.h, sp.size * 2.4, sp.color);
    ctx.restore();
  }
  drawSceneEventVisual(ctx, s, play, t);
  drawSaleReceiptCard(ctx, s, t);
}

/* =========================================================
   顶部栏
   ========================================================= */
function drawTopBar(t) {
  const ctx = GameCtx;
  const L = LAYOUT;
  const night = visualNight;
  const ink = night > 0.45 ? '#F5F7FA' : THEME.ink;
  const ink2 = night > 0.45 ? 'rgba(235,241,249,.76)' : THEME.ink2;
  const x = L.contentX;
  const y = L.top;
  const ease = clamp(viewAnim, 0, 1);
  // 标题按顺序淡出再淡入，避免两种文字叠在一起
  const farmA = clamp(1 - ease * 2, 0, 1);
  const homeA = clamp(ease * 2 - 1, 0, 1);
  drawBrandMark(ctx, x, y + 3, 34);
  // 头像右下角的小齿轮 = 设置入口
  const bx = x + 29;
  const by = y + 32;
  drawSoftShadow(ctx, bx, by + 1.5, 20, 20, 'soft', 0.55);
  circle(ctx, bx, by, 8.2, '#FFFDF8');
  circle(ctx, bx, by, 6.9, night > 0.45 ? '#3B5A50' : '#3F6B5A');
  drawIcon(ctx, 'gear', bx, by, 8.6, '#FFFDF8', 1.6);
  addHit(UI_HITS, 'hud-menu', x - 4, y - 2, 44, 44, { kind: 'hud', action: 'menu' });

  // 农场标题
  if (farmA > 0.001) {
    ctx.save();
    ctx.globalAlpha = farmA;
    text(ctx, '咕咕农场', x + 44, y + 16, 21, ink, 600, 'left', null, 150);
    const lv = getFarmLevel();
    const weather = getWeather();
    // 夜晚用月亮替代太阳，让白天/夜晚一眼可辨
    const timeIcon = night > 0.5 ? '🌙' : weather.icon;
    const sub = 'Lv.' + lv + ' · 第 ' + state.dayNumber + ' 天 · ' + timeIcon + ' ' + weather.name;
    const subW = textWidth(ctx, sub, 11.5, 500);
    text(ctx, sub, x + 44, y + 35, 11.5, ink2, 500);
    if (isFeatureUnlocked('world')) {
      drawIcon(ctx, 'chevron', x + 44 + subW + 10, y + 35, 10, ink2, 1.8);
      if (farmA > 0.5) addHit(UI_HITS, 'hud-world', x + 40, y + 26, subW + 22, 20, { kind: 'hud', action: 'world' });
    }
    // 农场等级进度
    const goal = getNextFarmLevelGoal(lv);
    const base = getFarmLevelGoal(lv);
    const pct = goal ? clamp((state.totalEggs - base) / Math.max(1, goal - base), 0, 1) : 1;
    const barX = x + 44;
    const barW = 108;
    fillRR(ctx, barX, y + 45, barW, 3, 1.5, night > 0.45 ? 'rgba(255,255,255,.24)' : 'rgba(60,90,75,.14)');
    fillRR(ctx, barX, y + 45, Math.max(3, barW * pct), 3, 1.5, night > 0.45 ? 'rgba(255,241,187,.9)' : THEME.green);
    text(ctx, goal ? state.totalEggs + '/' + goal : '满级', barX + barW + 8, y + 46.5, 9, ink2, 500);
    ctx.restore();
  }
  // 农庄生活标题
  if (homeA > 0.001) {
    ctx.save();
    ctx.globalAlpha = homeA;
    text(ctx, '农庄生活', x + 44, y + 16, 21, ink, 600, 'left', null, 150);
    const pts = getLifePoints();
    const owned = getLifeOwnedCount();
    const total = getLifeTotalItems();
    const sub = '生活品质 ' + pts + ' · 已收藏 ' + owned + '/' + total;
    text(ctx, sub, x + 44, y + 35, 11.5, ink2, 500, 'left', null, 240);
    const pct = (pts % 10) / 10;
    const barX = x + 44;
    const barW = 108;
    fillRR(ctx, barX, y + 45, barW, 3, 1.5, night > 0.45 ? 'rgba(255,255,255,.24)' : 'rgba(60,90,75,.14)');
    fillRR(ctx, barX, y + 45, Math.max(3, barW * pct), 3, 1.5, night > 0.45 ? 'rgba(255,241,187,.9)' : THEME.gold);
    text(ctx, (pts % 10) + '/10', barX + barW + 8, y + 46.5, 9, ink2, 500);
    ctx.restore();
  }

  // 金币
  const coinText = fmt(displayCoins);
  const coinW = 30 + textWidth(ctx, coinText, 15, 600) + 16;
  const clusterX = x + 224;
  const coinH = 32;
  const coinY = y + 7;
  const pulse = 1 + coinPulse * 0.035;
  ctx.save();
  ctx.translate(clusterX, coinY + coinH / 2);
  ctx.scale(pulse, pulse);
  drawSoftShadow(ctx, coinW / 2, 3, coinW * 0.55, coinH * 0.75, 'soft', 0.6);
  fillRR(ctx, 0, -coinH / 2, coinW, coinH, coinH / 2, 'rgba(255,255,255,.88)');
  ctx.strokeStyle = 'rgba(255,255,255,.8)';
  ctx.lineWidth = 1;
  rrPath(ctx, 0, -coinH / 2, coinW, coinH, coinH / 2);
  ctx.stroke();
  circle(ctx, 17, 0, 11, '#FFF6D8');
  drawIcon(ctx, 'coin', 17, 0, 17, '#C8911F', 1.3);
  text(ctx, coinText, 32, 0.5, 15, '#3A3218', 600);
  ctx.restore();

  // 状态胶囊：农场产量 / 生活蛋价加成
  const rateX = clusterX + coinW + 8;
  const farmLabel = isNightLayBlocked() ? '休息中' : getFlockEggsPerMinute() + '/分';
  const homeLabel = '蛋价 +' + (Math.round(getTotalPriceBonusPercent() * 10) / 10) + '%';
  const rateW = Math.max(22 + textWidth(ctx, farmLabel, 11.5, 600) + 14, 22 + textWidth(ctx, homeLabel, 11.5, 600) + 14);
  const pillA = Math.max(farmA, homeA);
  if (pillA > 0.001) {
    ctx.save();
    ctx.globalAlpha = pillA;
    drawSoftShadow(ctx, rateX + rateW / 2, coinY + 18, rateW * 0.55, 20, 'soft', 0.45);
    fillRR(ctx, rateX, coinY + 3, rateW, 26, 13, night > 0.45 ? 'rgba(25,35,42,.45)' : 'rgba(255,255,255,.55)');
    ctx.restore();
  }
  if (farmA > 0.001) {
    ctx.save();
    ctx.globalAlpha = farmA;
    drawIcon(ctx, 'egg', rateX + 12, coinY + 16, 13, night > 0.45 ? 'rgba(245,248,252,.9)' : THEME.green, 1.7);
    text(ctx, farmLabel, rateX + 22, coinY + 16.5, 11.5, night > 0.45 ? '#F2F6FA' : THEME.ink2, 600);
    ctx.restore();
  }
  if (homeA > 0.001) {
    ctx.save();
    ctx.globalAlpha = homeA;
    drawIcon(ctx, 'heart', rateX + 12, coinY + 16, 12, night > 0.45 ? '#FFD3C4' : THEME.coral, 1.6);
    text(ctx, homeLabel, rateX + 22, coinY + 16.5, 11.5, night > 0.45 ? '#F2F6FA' : THEME.ink2, 600);
    ctx.restore();
  }

}

/* =========================================================
   下一目标 / 今日清单 HUD
   ========================================================= */
function isDailyClaimable() {
  if (!state || !isFeatureUnlocked('daily')) return false;
  const claimed = state.dailyClaimed || [false, false, false];
  return !state.loginClaimed
    || DAILY_TASKS.some((task, i) => !claimed[i] && task.get(state) >= task.target)
    || isDailyChestReady();
}
function getStageProgressText(stage) {
  if (!stage) return '';
  const t = stage.trigger || {};
  const parts = [];
  if (t.manualCollected) parts.push('收蛋 ' + Math.min(state.manualCollected || 0, t.manualCollected) + '/' + t.manualCollected);
  if (t.manualSold) parts.push('卖蛋 ' + Math.min(state.manualSold || 0, t.manualSold) + '/' + t.manualSold);
  if (t.autoSold) parts.push('自动卖出 ' + Math.min(state.autoSold || 0, t.autoSold) + '/' + t.autoSold);
  if (t.totalEggs) parts.push('累计 ' + Math.min(state.totalEggs || 0, t.totalEggs) + '/' + t.totalEggs + ' 蛋');
  if (t.ordersDone) parts.push('订单 ' + Math.min(state.ordersDone || 0, t.ordersDone) + '/' + t.ordersDone);
  if (t.hens) parts.push('鸡群 ' + Math.min(state.hens || 0, t.hens) + '/' + t.hens);
  if (t.dayNumber) parts.push('第 ' + Math.min(state.dayNumber || 1, t.dayNumber) + '/' + t.dayNumber + ' 天');
  if (t.bootCount) parts.push('第二次进入');
  if (t.foxSeen) parts.push(state.foxSeen ? '狐狸来过' : '等狐狸出现');
  if (t.lowStock || t.refills) parts.push('补一次料/水');
  return parts[0] || stage.goalText || '';
}
function getStageGoalText(stage) {
  if (!stage) return '';
  if (stage.action === 'build' && isStageAnnounced(stage.id) && !isStageBuilt(stage)) {
    return state.coins >= stage.cost ? '建造 ' + stage.cost + '💰' : '还差 ' + Math.max(0, stage.cost - state.coins) + ' 金币';
  }
  const progress = getStageProgressText(stage);
  if (stage.cost && state.coins < stage.cost && (stageCountersMet(stage) || !progress)) {
    return '还差 ' + Math.max(0, stage.cost - state.coins) + ' 金币';
  }
  return progress || stage.goalText || '';
}
function getNextGoalInfo() {
  if (!state) return null;
  const pending = getPendingBuildStage();
  if (pending) {
    return { kind: 'stage', icon: '🔧', title: pending.title, text: getStageGoalText(pending), tone: 'gold', stage: pending };
  }
  const core = getNextCoreStage();
  if (core) {
    return { kind: 'stage', icon: '🎯', title: core.title, text: getStageGoalText(core), tone: 'green', stage: core };
  }
  const pendingSide = getPendingSideStage();
  if (pendingSide) {
    return { kind: 'stage', icon: '🔧', title: pendingSide.title, text: getStageGoalText(pendingSide), tone: 'gold', stage: pendingSide };
  }
  if (isFeatureUnlocked('orders')) {
    const o = getPrimaryOrder();
    if (o) {
      return {
        kind: 'order', icon: o.icon,
        title: o.customer,
        text: Math.min(o.target, o.progress) + '/' + o.target,
        tone: 'gold'
      };
    }
  }
  if (isFeatureUnlocked('daily') && isDailyClaimable()) {
    return { kind: 'daily', icon: '📋', title: '今日清单', text: getDailyDoneCount() + '/3', tone: 'green' };
  }
  if (isFeatureUnlocked('milestones')) {
    const next = MILESTONES.find(m => (state.milestones || []).indexOf(m.id) < 0);
    if (next) {
      return {
        kind: 'milestone', icon: next.icon, title: next.name,
        text: next.progress ? next.progress(state) : '进行中',
        tone: 'gold'
      };
    }
  }
  return null;
}
function drawGoalHud(t) {
  goalHudVisible = false;
  if (!state || !state.nameConfirmed || !isTutorialDone()) return;
  if (uiDrawer || uiPopover || uiAlert || viewAnim > 0.5) return;
  const goal = getNextGoalInfo();
  const dailyVisible = isFeatureUnlocked('daily');
  if (!goal && !dailyVisible) return;
  goalHudVisible = true;
  const ctx = GameCtx;
  const L = LAYOUT;
  const night = visualNight;
  const ink = night > 0.45 ? '#F4F7FB' : THEME.ink;
  const ink2 = night > 0.45 ? 'rgba(235,241,249,.72)' : THEME.ink3;
  const x = L.contentX;
  const y = L.top + 56;
  const w = 178;
  const h = 32;
  if (goal) {
    ctx.save();
    drawSoftShadow(ctx, x + w / 2, y + h / 2 + 2, w * 0.55, h * 0.8, 'soft', 0.45);
    fillRR(ctx, x, y, w, h, 16, night > 0.45 ? 'rgba(24,34,42,.66)' : 'rgba(255,255,255,.84)');
    ctx.strokeStyle = night > 0.45 ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1;
    rrPath(ctx, x, y, w, h, 16);
    ctx.stroke();
    const tone = goal.tone === 'green' ? THEME.green : THEME.goldDeep;
    circle(ctx, x + 17, y + h / 2, 11, night > 0.45 ? 'rgba(255,255,255,.12)' : 'rgba(55,122,87,.10)');
    drawEmoji(ctx, goal.icon, x + 17, y + h / 2 + 0.5, 13);
    text(ctx, '下一目标', x + 32, y + 11, 8.8, ink2, 500);
    text(ctx, fitText(ctx, goal.title, w - 104, 10.8, 600), x + 32, y + 22.5, 10.8, ink, 600);
    text(ctx, fitText(ctx, goal.text, 62, 9.6, 600), x + w - 12, y + h / 2 + 0.5, 9.6, tone, 600, 'right');
    ctx.restore();
    addHit(UI_HITS, 'hud-goal', x, y, w, h, { kind: 'hud', action: 'goal' });
  }

  const cx = goal ? x + w + 8 : x;
  const cw = 66;
  if (!dailyVisible) return;
  const claimable = isDailyClaimable();
  ctx.save();
  fillRR(ctx, cx, y, cw, h, 16, night > 0.45 ? 'rgba(24,34,42,.66)' : 'rgba(255,255,255,.84)');
  ctx.strokeStyle = night > 0.45 ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.85)';
  ctx.lineWidth = 1;
  rrPath(ctx, cx, y, cw, h, 16);
  ctx.stroke();
  drawIcon(ctx, 'clipboard', cx + 16, y + h / 2, 14, night > 0.45 ? '#F4F7FB' : THEME.green, 1.6);
  text(ctx, '今日', cx + 29, y + h / 2 + 0.5, 10.5, ink, 600);
  if (claimable) {
    const pulse = 0.7 + 0.3 * Math.sin(t * 4);
    ctx.globalAlpha = pulse;
    circle(ctx, cx + cw - 10, y + 9, 4.5, THEME.coral);
    ctx.globalAlpha = 1;
    text(ctx, '!', cx + cw - 10, y + 9.5, 7, '#FFFFFF', 700, 'center');
  }
  ctx.restore();
  addHit(UI_HITS, 'hud-daily', cx, y, cw, h, { kind: 'hud', action: 'daily' });
}

/* =========================================================
   新设施解锁卡
   ========================================================= */
function stageIcon(stage) {
  if (!stage) return '🔓';
  if (stage.id === 'topBelt' || stage.id === 'bottomBelt') return '⚙️';
  if (stage.id === 'pipes') return '🚿';
  if (stage.id === 'wash') return '🧼';
  if (stage.id === 'orders') return '📦';
  if (stage.id === 'rooster') return '🐓';
  if (stage.id === 'life') return '🏡';
  if (stage.id === 'guard') return '🐶';
  if (stage.id === 'certify') return '📜';
  if (stage.id === 'merge') return '🧬';
  if (stage.id === 'golden') return '🥚';
  if (stage.id === 'pack') return '📦';
  if (stage.id === 'cold') return '❄️';
  if (stage.id === 'light') return '💡';
  if (stage.id === 'music') return '🎵';
  if (stage.id === 'daily') return '📅';
  return '🔓';
}
function drawUnlockCard(t) {
  if (typeof unlockCard === 'undefined' || !unlockCard) return;
  if (uiDrawer || uiPopover || uiAlert || viewAnim > 0.001 || photoMode) return;
  const stage = getStageConfig(unlockCard.stageId);
  if (!stage) { unlockCard = null; return; }
  const ctx = GameCtx;
  const L = LAYOUT;
  const now = nowMs();
  const age = now - unlockCard.born;
  const alpha = clamp(age / 160, 0, 1);
  const w = Math.min(340, DesignW - 40);
  const h = 126;
  const x = (DesignW - w) / 2;
  const y = Math.max(L.top + 88, (L.tabTop - h) / 2 - 18);
  const affordable = (stage.cost || 0) <= state.coins;
  const actionLabel = stage.action === 'build'
    ? (affordable ? '建造 ' + stage.cost + '💰' : '还差 ' + Math.max(0, stage.cost - state.coins) + ' 金币')
    : stage.action === 'openOrders' ? '查看订单'
      : stage.action === 'openHome' ? '进入农庄'
        : stage.action === 'openDaily' ? '查看清单'
          : stage.action === 'openCoop' ? '去鸡舍' : '去看看';
  ctx.save();
  ctx.globalAlpha = alpha;
  drawSoftShadow(ctx, x + w / 2, y + h / 2 + 3, w * 0.55, h * 0.8, 'soft', 0.55);
  fillRR(ctx, x, y, w, h, 18, 'rgba(255,253,247,.98)');
  ctx.strokeStyle = 'rgba(218,179,77,.28)'; ctx.lineWidth = 1;
  rrPath(ctx, x, y, w, h, 18); ctx.stroke();
  fillRR(ctx, x, y, 6, h, 3, THEME.gold);
  fillRR(ctx, x + 16, y + 16, 42, 42, 13, THEME.goldSoft);
  drawEmoji(ctx, stageIcon(stage), x + 37, y + 37, 22);
  text(ctx, stage.type === 'side' ? '新功能' : '下一步', x + 68, y + 20, 9.5, THEME.goldDeep, 600);
  text(ctx, stage.title || '', x + 68, y + 37, 15, THEME.ink, 600, 'left', null, w - 108);
  const lines = wrapLines(ctx, stage.cardDesc || '', w - 84, 9.6, 400).slice(0, 2);
  lines.forEach((l, i) => text(ctx, l, x + 68, y + 53 + i * 12, 9.6, THEME.ink2, 400));
  const goalText = getStageProgressText(stage);
  text(ctx, goalText, x + 16, y + h - 38, 9.2, THEME.ink3, 500, 'left', null, w - 140);
  const bw = 108;
  const bh = 28;
  const bx = x + w - bw - 14;
  const by = y + h - 34;
  fillRR(ctx, bx, by, bw, bh, 14, affordable || stage.action !== 'build' ? THEME.green : 'rgba(120,130,125,.22)');
  text(ctx, actionLabel, bx + bw / 2, by + bh / 2 + 0.5, 9.8,
    affordable || stage.action !== 'build' ? '#FFFFFF' : THEME.ink3, 600, 'center');
  addHit(UI_HITS, 'stage-action', bx, by, bw, bh, { kind: 'hud', action: 'stageAction' });
  fillRR(ctx, x + w - 30, y + 8, 22, 22, 11, 'rgba(120,130,125,.12)');
  text(ctx, '×', x + w - 19, y + 19, 13, THEME.ink3, 600, 'center');
  addHit(UI_HITS, 'stage-close', x + w - 32, y + 6, 26, 26, { kind: 'hud', action: 'dismissUnlock' });
  ctx.restore();
}

/* =========================================================
   Toast / 教学 / 竖屏提示
   ========================================================= */
function drawToasts() {
  // 系统弹窗打开时让 toast 让位，避免盖住弹窗标题
  if (uiAlert) return;
  const now = nowMs();
  toasts = toasts.filter(t => t.until > now);
  if (!toasts.length) return;
  const ctx = GameCtx;
  const L = LAYOUT;
  const drawerOpen = typeof uiDrawer !== 'undefined' && uiDrawer && drawerAnim > 0.5;
  const areaLeft = SafeLeft + 16;
  const areaRight = drawerOpen ? L.drawerX - 12 : DesignW - SafeRight - 16;
  const areaW = Math.max(160, areaRight - areaLeft);
  const maxW = Math.min(430, areaW - 24);
  let y = L.top + L.headerH + (goalHudVisible ? 52 : 18);
  const list = toasts.slice(-2);
  for (const item of list) {
    const age = now - item.born;
    const remain = item.until - now;
    let alpha = 1;
    if (age < 180) alpha = age / 180;
    if (remain < 220) alpha = Math.min(alpha, remain / 220);
    const lines = wrapLines(ctx, item.text, maxW, 12.5, 500);
    const lineH = 17;
    const w = Math.min(maxW + 30, Math.max(...lines.map(l => textWidth(ctx, l, 12.5, 500))) + 30);
    const h = lines.length * lineH + 16;
    const x = areaLeft + (areaW - w) / 2;
    const scale = age < 180 ? 0.96 + 0.04 * (age / 180) : 1;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(scale, scale);
    withShadow(ctx, 'rgba(18,24,20,.2)', 14, 0, 5, () => {
      fillRR(ctx, -w / 2, -h / 2, w, h, 18, item.type === 'warn' ? 'rgba(61,42,31,.95)' : item.type === 'gold' ? 'rgba(48,42,22,.95)' : 'rgba(28,28,30,.93)');
    });
    lines.forEach((lineTxt, i) => {
      text(ctx, lineTxt, 0, -h / 2 + 8 + lineH * (i + 0.5), 12.5, '#FFFDF8', 500, 'center');
    });
    ctx.restore();
    y += h + 7;
  }
}

function drawTutorial(t) {
  if (!state || uiDrawer || uiPopover || uiAlert || viewAnim > 0.001) return;
  const step = state.tutorialStep || 0;
  if (step >= 4) return;
  if (!state.nameConfirmed) return;
  const ctx = GameCtx;
  const L = LAYOUT;
  const now = nowMs();

  // 当前步骤的目标高亮：只指一个地方
  let ring = null;
  let rect = null;
  if (step === 0 || step === 1) {
    const zone = step === 0 ? 'floor' : 'warehouse';
    const egg = eggs.find(e => !e.removed && !e.busy && e.zone === zone);
    if (egg) ring = getEggScreen(egg);
  } else if (step === 2) {
    rect = SCENE_RECTS.barn;
  } else if (step === 3) {
    rect = SCENE_RECTS.seller;
  }
  if (ring) {
    const r = 22 + Math.sin(now / 280) * 3;
    ctx.save();
    ctx.globalAlpha = 0.9;
    circle(ctx, ring.x, ring.y, r, null);
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(55,122,87,.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (rect) drawGuideAura(ctx, rect, step === 2 ? THEME.coral : THEME.goldDeep, t, true);

  const messages = [
    '轻点鸡蛋，收进接蛋窝',
    '再轻点窝里的蛋，卖给卖蛋机',
    '点鸡舍，再买一只母鸡 · 开张半价',
    '点卖蛋机，升级一次收购价 · 免费'
  ];
  const msg = messages[clamp(step, 0, messages.length - 1)];
  const icon = step === 2 ? 'house' : step === 3 ? 'coin' : 'egg';
  const tw = textWidth(ctx, msg, 12.5, 600);
  const w = Math.min(DesignW - SafeLeft - SafeRight - 40, tw + 62);
  const h = 38;
  const x = SafeLeft + (DesignW - SafeLeft - SafeRight - w) / 2;
  const y = L.tabTop - h - 22 + Math.sin(now / 460) * 2;
  withShadow(ctx, 'rgba(30,45,35,.18)', 16, 0, 6, () => {
    fillRR(ctx, x, y, w, h, h / 2, 'rgba(255,255,255,.96)');
  });
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = 1;
  rrPath(ctx, x, y, w, h, h / 2);
  ctx.stroke();
  circle(ctx, x + 19, y + h / 2, 12, 'rgba(55,122,87,.1)');
  drawIcon(ctx, icon, x + 19, y + h / 2, 15, THEME.green, 1.8);
  text(ctx, msg, x + 36, y + h / 2 + 0.5, 12.5, THEME.ink, 600, 'left', null, w - 48);
  // 4 个步骤小点
  for (let i = 0; i < 4; i++) {
    const dx = x + w / 2 + (i - 1.5) * 10;
    circle(ctx, dx, y - 8, i === step ? 2.6 : 1.8, i <= step ? THEME.green : 'rgba(255,255,255,.55)');
  }
}

function advanceTutorial(step) {
  if (!state) return;
  if (step <= (state.tutorialStep || 0)) return;
  state.tutorialStep = Math.min(4, step);
  if (state.tutorialStep >= 2) firstRunHintUntil = nowMs() + 12000;
  saveGame(true);
}

function drawRotateHint(t) {
  const ctx = GameCtx;
  const w = DesignW, h = DesignH;
  const bg = linear(ctx, 0, 0, 0, h, [[0, '#F7F4EE'], [1, '#ECE7DC']]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2 - 10;
  const phoneW = 138;
  const phoneH = 78;
  const px = cx - phoneW / 2;
  const py = cy - phoneH / 2 - 26;
  // 横屏手机
  ctx.save();
  withShadow(ctx, 'rgba(60,70,60,.14)', 24, 0, 10, () => {
    fillRR(ctx, px, py, phoneW, phoneH, 17, '#FFFFFF');
  });
  ctx.strokeStyle = '#5E6F66';
  ctx.lineWidth = 2.2;
  rrPath(ctx, px, py, phoneW, phoneH, 17);
  ctx.stroke();
  // 屏幕里的迷你农场
  ctx.save();
  rrPath(ctx, px + 4, py + 4, phoneW - 8, phoneH - 8, 13);
  ctx.clip();
  const sky = linear(ctx, 0, py, 0, py + phoneH, [[0, '#D8EFF9'], [1, '#F7F4E6']]);
  ctx.fillStyle = sky;
  ctx.fillRect(px, py, phoneW, phoneH);
  circle(ctx, px + 104, py + 22, 10, '#FFE98F');
  ctx.fillStyle = '#A9D291';
  ctx.beginPath();
  ctx.moveTo(px, py + 42);
  ctx.quadraticCurveTo(px + 46, py + 30, px + 80, py + 43);
  ctx.quadraticCurveTo(px + 112, py + 52, px + phoneW, py + 40);
  ctx.lineTo(px + phoneW, py + phoneH);
  ctx.lineTo(px, py + phoneH);
  ctx.closePath();
  ctx.fill();
  fillRR(ctx, px + 26, py + 38, 30, 21, 4, '#FFF9EE');
  ctx.beginPath();
  ctx.moveTo(px + 41, py + 22);
  ctx.lineTo(px + 60, py + 38);
  ctx.lineTo(px + 22, py + 38);
  ctx.closePath();
  ctx.fillStyle = '#EA7F67';
  ctx.fill();
  fillRR(ctx, px + 86, py + 48, 8, 13, 3, '#FFFDF8');
  ctx.restore();
  // 旋转箭头
  ctx.strokeStyle = THEME.green;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, py + phoneH / 2, 88, -2.55, -0.5);
  ctx.stroke();
  const ax = cx + Math.cos(-0.5) * 88;
  const ay = py + phoneH / 2 + Math.sin(-0.5) * 88;
  ctx.beginPath();
  ctx.moveTo(ax - 8, ay - 2);
  ctx.lineTo(ax + 4, ay + 2);
  ctx.lineTo(ax - 3, ay + 10);
  ctx.closePath();
  ctx.fillStyle = THEME.green;
  ctx.fill();
  ctx.restore();

  text(ctx, '请横屏使用', cx, py + phoneH + 62, 24, THEME.ink, 600, 'center');
  text(ctx, '横过手机，农场会更宽敞', cx, py + phoneH + 92, 13, THEME.ink2, 400, 'center');
  const brandText = '咕咕农场';
  const bw = textWidth(ctx, brandText, 14, 600);
  const groupW = 34 + 8 + bw;
  const gx = cx - groupW / 2;
  drawBrandMark(ctx, gx, py + phoneH + 116, 34);
  text(ctx, brandText, gx + 42, py + phoneH + 134, 14, THEME.ink, 600);
}

/* =========================================================
   动画更新（由主循环调用）
   ========================================================= */
function updateUIAnimations(dtMs) {
  const dt = Math.min(0.05, dtMs / 1000);
  // 农场 / 农庄生活的推拉镜头
  if (viewAnim < viewTarget) viewAnim = Math.min(viewTarget, viewAnim + dt / 0.55);
  else if (viewAnim > viewTarget) viewAnim = Math.max(viewTarget, viewAnim - dt / 0.50);
  // 金币滚动
  if (lastCoinValue < 0) {
    displayCoins = state ? state.coins : 0;
    lastCoinValue = displayCoins;
  } else if (state) {
    if (state.coins > lastCoinValue + 0.01) {
      coinPulse = Math.min(1, coinPulse + 0.6);
    }
    lastCoinValue = state.coins;
    const diff = state.coins - displayCoins;
    if (Math.abs(diff) < 0.5) displayCoins = state.coins;
    else displayCoins += diff * Math.min(1, dt * 8);
  }
  coinPulse = Math.max(0, coinPulse - dt * 3.2);
  if (typeof updateOverlayAnimations === 'function') updateOverlayAnimations(dt);
}

/* =========================================================
   输入辅助
   ========================================================= */
function getEggScreen(egg) {
  const L = getLayout();
  const s = L.scene;
  const play = L.play;
  const pen = SCENE_RECTS.pen || { y: 0, h: s.h };
  const floorY = SCENE_RECTS.floorY || s.h * 0.67;
  const lowerY = SCENE_RECTS.lowerY || s.h * 0.916;
  let x = play.x + egg.x * play.w;
  let y = egg.zone === 'floor' ? floorY : lowerY;
  if (egg.anim) {
    const k = clamp(egg.anim.t / egg.anim.dur, 0, 1);
    if (egg.anim.type === 'sell') {
      x = play.x + (egg.anim.fromX + (0.88 - egg.anim.fromX) * (1 - Math.pow(1 - k, 2))) * play.w;
      y = y - Math.sin(k * Math.PI) * 15;
    } else {
      const p = getDropFallPos(play, floorY, lowerY, egg.anim.fromX, k);
      x = p.x;
      y = p.y;
    }
  } else if (egg.zone === 'floor' && egg.drop) {
    const k = clamp(egg.drop.t / egg.drop.dur, 0, 1);
    const fromY = pen.y + clamp(egg.drop.fromY, 0.1, 0.9) * pen.h;
    y = fromY + (floorY - fromY) * k * k;
  }
  return { x, y };
}
function getChickenScreen(c) {
  const pen = SCENE_RECTS.pen;
  if (!pen) return { x: 0, y: 0 };
  return { x: pen.x + c.x * pen.w, y: pen.y + c.y * pen.h };
}
function getChickenHit(x, y) {
  const pen = SCENE_RECTS.pen;
  if (!pen) return null;
  for (let i = chickens.length - 1; i >= 0; i--) {
    const c = chickens[i];
    const p = getChickenScreen(c);
    if (Math.abs(x - p.x) < 30 && y < p.y + 8 && y > p.y - 46) return c;
  }
  return null;
}
function getEggHit(x, y) {
  let best = null;
  let bestD = Infinity;
  for (const egg of eggs) {
    if (egg.removed || egg.busy) continue;
    const p = getEggScreen(egg);
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < 30 && d < bestD) { best = egg; bestD = d; }
  }
  return best;
}
function getBoxHit(x, y) {
  const L = getLayout();
  const lowerY = SCENE_RECTS.lowerY || L.scene.h * 0.916;
  for (const box of boxes) {
    if (box.removed) continue;
    const bx = L.play.x + box.x * L.play.w;
    if (Math.abs(x - bx) < 26 && Math.abs(y - (lowerY - 12)) < 24) return box;
  }
  return null;
}
function setTutorialStep(n) {
  advanceTutorial(n);
}
function resetUIAfterReset() {
  viewAnim = 0;
  viewTarget = 0;
  homeInteraction = null;
  photoMode = false;
  photoCapturing = false;
  photoNotice = null;
  if (typeof resetDrawerState === 'function') resetDrawerState();
  displayCoins = state ? state.coins : 0;
  lastCoinValue = displayCoins;
  coinPulse = 0;
  firstRunHintUntil = 0;
}
