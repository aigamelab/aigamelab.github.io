/* =========================================================
   咕咕农场 · 微信小游戏
   平台适配层：同一份 Canvas 游戏可在微信小游戏与浏览器预览中运行
   ========================================================= */
const IsWX = typeof wx !== 'undefined' && !!wx.getSystemInfoSync;
const FONT_FAMILY = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';

let GameCanvas = null;
let GameCtx = null;
let canvasCreateCount = 0;
let ScreenW = 390;
let ScreenH = 780;
let PixelRatio = 1;
let DisplayScale = 1;
let DesignW = 390;
let DesignH = 780;
let SafeTop = 0;
let SafeBottom = 0;
let SafeLeft = 0;
let SafeRight = 0;
let CapsuleLeft = 0;
let CapsuleRect = null;
let IsPortraitScreen = false;

const Platform = (() => {
  function systemInfo() {
    if (IsWX) {
      try {
        if (wx.getWindowInfo) return wx.getWindowInfo();
        return wx.getSystemInfoSync();
      } catch (err) {
        return { windowWidth: 390, windowHeight: 780, pixelRatio: 2, safeArea: null };
      }
    }
    const w = (typeof window !== 'undefined' && window.innerWidth) || 390;
    const h = (typeof window !== 'undefined' && window.innerHeight) || 780;
    return {
      windowWidth: w,
      windowHeight: h,
      screenWidth: w,
      screenHeight: h,
      pixelRatio: (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
      safeArea: { top: 0, bottom: h, left: 0, right: w }
    };
  }

  function makeCanvas() {
    if (IsWX) {
      // 微信小游戏里 wx.createCanvas() 只有第一次调用返回上屏画布，
      // 之后调用创建的是离屏画布。必须缓存复用，否则切后台返回 /
      // 旋转 / 重启后画面会渲染到离屏画布上，屏幕看起来像卡死。
      if (!GameCanvas) {
        GameCanvas = wx.createCanvas();
        canvasCreateCount++;
      }
      return GameCanvas;
    }
    let c = document.getElementById('gameCanvas');
    if (!c) {
      c = document.createElement('canvas');
      c.id = 'gameCanvas';
      document.body.appendChild(c);
      canvasCreateCount++;
    }
    return c;
  }

  function setupCanvas() {
    const info = systemInfo();
    ScreenW = Number(info.windowWidth || info.screenWidth) || 390;
    ScreenH = Number(info.windowHeight || info.screenHeight) || 780;
    PixelRatio = Math.max(1, Math.min(4, Number(info.pixelRatio) || 1));
    const safe = info.safeArea || { top: 0, bottom: ScreenH, left: 0, right: ScreenW };

    // 横屏优先：以 844×390 为设计基准，保证手机上的字号与触控尺寸一致。
    // 更宽/更高的设备会获得额外的设计空间；竖屏仅用于显示「请横屏使用」。
    const portrait = ScreenH > ScreenW;
    IsPortraitScreen = portrait;
    DisplayScale = portrait
      ? Math.min(ScreenW / 390, ScreenH / 844)
      : Math.min(ScreenW / 844, ScreenH / 390);
    if (!isFinite(DisplayScale) || DisplayScale <= 0) DisplayScale = 1;
    DesignW = ScreenW / DisplayScale;
    DesignH = ScreenH / DisplayScale;
    SafeTop = Math.max(0, (safe.top || 0) / DisplayScale);
    SafeBottom = Math.max(0, (ScreenH - (safe.bottom == null ? ScreenH : safe.bottom)) / DisplayScale);
    SafeLeft = Math.max(0, (safe.left || 0) / DisplayScale);
    SafeRight = Math.max(0, (ScreenW - (safe.right == null ? ScreenW : safe.right)) / DisplayScale);

    // 微信右上角胶囊（···）始终覆盖在游戏画面上，顶部 HUD 和关闭按钮必须给它让位。
    CapsuleLeft = 0;
    CapsuleRect = null;
    if (IsWX) {
      let menu = null;
      try {
        if (wx.getMenuButtonBoundingClientRect) menu = wx.getMenuButtonBoundingClientRect();
      } catch (err) { menu = null; }
      const valid = menu && menu.width > 0 && menu.left > 0;
      const CSSLeft = valid ? menu.left : ScreenW - 96;
      CapsuleLeft = Math.max(0, CSSLeft / DisplayScale);
      CapsuleRect = valid
        ? {
          left: menu.left / DisplayScale,
          right: menu.right / DisplayScale,
          top: menu.top / DisplayScale,
          bottom: menu.bottom / DisplayScale,
          width: menu.width / DisplayScale,
          height: menu.height / DisplayScale
        }
        : {
          left: CapsuleLeft, right: DesignW,
          top: SafeTop, bottom: SafeTop + 32,
          width: Math.max(0, DesignW - CapsuleLeft), height: 32
        };
    }

    GameCanvas = makeCanvas();
    GameCanvas.width = Math.round(ScreenW * PixelRatio);
    GameCanvas.height = Math.round(ScreenH * PixelRatio);
    if (!IsWX && GameCanvas.style) {
      GameCanvas.style.width = ScreenW + 'px';
      GameCanvas.style.height = ScreenH + 'px';
      GameCanvas.style.position = 'fixed';
      GameCanvas.style.left = '0';
      GameCanvas.style.top = '0';
      GameCanvas.style.touchAction = 'none';
      GameCanvas.style.display = 'block';
      GameCanvas.style.background = '#F2F0EA';
    }
    GameCtx = GameCanvas.getContext('2d');
    GameCtx.setTransform(PixelRatio * DisplayScale, 0, 0, PixelRatio * DisplayScale, 0, 0);
    GameCtx.textBaseline = 'middle';
    GameCtx.textAlign = 'left';
    return info;
  }

  function toDesign(clientX, clientY) {
    let x = clientX;
    let y = clientY;
    if (!IsWX && GameCanvas && GameCanvas.getBoundingClientRect) {
      const r = GameCanvas.getBoundingClientRect();
      x -= r.left;
      y -= r.top;
    }
    return { x: x / DisplayScale, y: y / DisplayScale };
  }

  function storageGet(key) {
    try {
      if (IsWX) return wx.getStorageSync(key) || null;
      return localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      if (IsWX) {
        wx.setStorageSync(key, value);
        return true;
      }
      localStorage.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      if (IsWX) wx.removeStorageSync(key);
      else localStorage.removeItem(key);
    } catch (err) { /* ignore */ }
  }

  function onTouch(type, cb) {
    if (IsWX) {
      if (type === 'start' && wx.onTouchStart) wx.onTouchStart(cb);
      if (type === 'move' && wx.onTouchMove) wx.onTouchMove(cb);
      if (type === 'end' && wx.onTouchEnd) wx.onTouchEnd(cb);
      if (type === 'cancel' && wx.onTouchCancel) wx.onTouchCancel(cb);
      return;
    }
    const c = GameCanvas;
    if (!c) return;
    if (type === 'start') c.addEventListener('pointerdown', (e) => { e.preventDefault(); cb(e); }, { passive: false });
    if (type === 'move') c.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') e.preventDefault(); cb(e); }, { passive: false });
    if (type === 'end') {
      c.addEventListener('pointerup', (e) => { e.preventDefault(); cb(e); }, { passive: false });
      c.addEventListener('pointercancel', (e) => cb(e));
    }
    if (type === 'cancel') c.addEventListener('pointercancel', (e) => cb(e));
  }

  function onHide(cb) {
    if (IsWX) {
      if (wx.onHide) wx.onHide(cb);
      return;
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) cb(); });
    window.addEventListener('pagehide', cb);
  }

  function onShow(cb) {
    if (IsWX) {
      if (wx.onShow) wx.onShow(cb);
      return;
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cb(); });
  }

  function onResize(cb) {
    if (IsWX) {
      if (wx.onWindowResize) {
        try { wx.onWindowResize(cb); } catch (err) { /* ignore */ }
      }
      if (wx.onDeviceOrientationChange) {
        try { wx.onDeviceOrientationChange(cb); } catch (err) { /* ignore */ }
      }
      return;
    }
    window.addEventListener('resize', cb);
  }

  function vibrate(kind) {
    if (IsWX && wx.vibrateShort) {
      try {
        wx.vibrateShort({ type: kind === 'heavy' || kind === 'medium' ? 'medium' : 'light' });
      } catch (err) { /* ignore */ }
    }
  }

  function share() {
    if (IsWX && wx.shareAppMessage) {
      try { wx.shareAppMessage({ title: '我在咕咕农场养了一群会下金蛋的鸡，来一起玩！' }); } catch (err) { /* ignore */ }
    }
  }
  function createOffscreenCanvas(w, h) {
    const c = IsWX ? wx.createCanvas() : document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  function hasOpenDataContext() {
    return !!(IsWX && wx.getOpenDataContext);
  }
  function getOpenDataContext() {
    if (!hasOpenDataContext()) return null;
    try { return wx.getOpenDataContext(); } catch (err) { return null; }
  }
  function postToOpenData(msg) {
    const odc = getOpenDataContext();
    if (!odc || !odc.postMessage) return false;
    try { odc.postMessage(msg); return true; } catch (err) { return false; }
  }
  function getSharedCanvas() {
    const odc = getOpenDataContext();
    try { return odc && odc.canvas ? odc.canvas : null; } catch (err) { return null; }
  }
  function prepareFriendBoard(w, h, dpr) {
    const odc = getOpenDataContext();
    if (!odc || !odc.canvas) return null;
    const pr = Math.max(1, Math.min(4, Number(dpr) || 2));
    try {
      odc.canvas.width = Math.round(w * pr);
      odc.canvas.height = Math.round(h * pr);
      return { canvas: odc.canvas, dpr: pr };
    } catch (err) { return null; }
  }
  function getFarmScore(cb) {
    if (!IsWX || !wx.getUserCloudStorage) { cb && cb(null); return false; }
    try {
      wx.getUserCloudStorage({
        keyList: ['guguEggs'],
        success: (res) => {
          let best = null;
          const list = (res && res.KVDataList) || [];
          for (let i = 0; i < list.length; i++) {
            if (list[i] && list[i].key === 'guguEggs') {
              const n = parseInt(list[i].value, 10);
              if (isFinite(n)) best = n;
            }
          }
          cb && cb(best);
        },
        fail: () => { cb && cb(null); }
      });
      return true;
    } catch (err) { cb && cb(null); return false; }
  }
  function uploadFarmScore(payload, cb) {
    if (!IsWX || !wx.setUserCloudStorage) { cb && cb(false); return false; }
    try {
      wx.setUserCloudStorage({
        KVDataList: [
          { key: 'guguEggs', value: String(payload.eggs || 0) },
          { key: 'guguStage', value: String(payload.stage || 0) },
          { key: 'guguHens', value: String(payload.hens || 0) },
          { key: 'guguRep', value: String(payload.rep || 0) },
          { key: 'guguLife', value: String(payload.life || 0) },
          { key: 'guguName', value: String(payload.name || '咕咕').slice(0, 8) }
        ],
        success: () => { cb && cb(true); },
        fail: () => { cb && cb(false); }
      });
      return true;
    } catch (err) { cb && cb(false); return false; }
  }
  let rewardedAd = null;
  let rewardedAdUnit = '';
  let rewardedAdCallback = null;
  function canRewardedAd(adUnitId) {
    return !!(IsWX && adUnitId && wx.createRewardedVideoAd);
  }
  function showRewardedAd(adUnitId, cb) {
    if (!canRewardedAd(adUnitId)) { cb && cb(false); return; }
    try {
      if (!rewardedAd || rewardedAdUnit !== adUnitId) {
        rewardedAdUnit = adUnitId;
        rewardedAd = wx.createRewardedVideoAd({ adUnitId });
        rewardedAd.onError(() => {
          const fn = rewardedAdCallback;
          rewardedAdCallback = null;
          if (fn) fn(false);
        });
        rewardedAd.onClose((res) => {
          const fn = rewardedAdCallback;
          rewardedAdCallback = null;
          if (fn) fn(!!(res && res.isEnded));
        });
      }
      rewardedAdCallback = cb || null;
      const fail = () => {
        const fn = rewardedAdCallback;
        rewardedAdCallback = null;
        if (fn) fn(false);
      };
      rewardedAd.show().catch(() => rewardedAd.load().then(() => rewardedAd.show()).catch(fail));
    } catch (err) {
      const fn = rewardedAdCallback;
      rewardedAdCallback = null;
      if (fn) fn(false);
      else if (cb) cb(false);
    }
  }
  function capturePhoto(canvas, cb) {
    if (IsWX && wx.canvasToTempFilePath) {
      try {
        wx.canvasToTempFilePath({
          canvas,
          success: (res) => {
            const path = res && res.tempFilePath;
            if (!path) { cb && cb(false); return; }
            if (wx.showShareImageMenu) {
              try {
                wx.showShareImageMenu({ path, success: () => cb && cb(true), fail: () => cb && cb(false) });
              } catch (err) { cb && cb(false); }
            } else if (wx.saveImageToPhotosAlbum) {
              try {
                wx.saveImageToPhotosAlbum({ filePath: path, success: () => cb && cb(true), fail: () => cb && cb(false) });
              } catch (err) { cb && cb(false); }
            } else {
              cb && cb(true);
            }
          },
          fail: () => { cb && cb(false); }
        });
      } catch (err) { cb && cb(false); }
      return;
    }
    try {
      if (typeof document === 'undefined') { cb && cb(false); return; }
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = 'gugu-farm-photo.png';
      if (document.body && document.body.appendChild) {
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        a.click();
      }
      cb && cb(true);
    } catch (err) { cb && cb(false); }
  }
  function sharePostcard(canvas, title, cb) {
    if (IsWX && wx.canvasToTempFilePath && wx.shareAppMessage) {
      try {
        wx.canvasToTempFilePath({
          canvas,
          success: (res) => {
            try {
              wx.shareAppMessage({ title, imageUrl: res.tempFilePath });
              cb && cb(true);
            } catch (err) { cb && cb(false); }
          },
          fail: () => { cb && cb(false); }
        });
      } catch (err) { cb && cb(false); }
      return;
    }
    try {
      if (typeof document === 'undefined') { cb && cb(false); return; }
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = 'gugu-farm-postcard.png';
      if (document.body && document.body.appendChild) {
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        a.click();
      }
      cb && cb(true);
    } catch (err) { cb && cb(false); }
  }

  return {
    setupCanvas,
    systemInfo,
    toDesign,
    storageGet,
    storageSet,
    storageRemove,
    onTouch,
    onHide,
    onShow,
    onResize,
    vibrate,
    haptic: vibrate,
    share,
    createOffscreenCanvas,
    sharePostcard,
    capturePhoto,
    canRewardedAd,
    showRewardedAd,
    hasOpenDataContext,
    getOpenDataContext,
    postToOpenData,
    getSharedCanvas,
    prepareFriendBoard,
    getFarmScore,
    uploadFarmScore,
    get capsuleLeft() { return CapsuleLeft; },
    get capsuleRect() { return CapsuleRect; },
    get canvasCreateCount() { return canvasCreateCount; },
    get ctx() { return GameCtx; },
    get canvas() { return GameCanvas; }
  };
})();

/* ---------- 轻量音效 ---------- */
const Sound = (() => {
  let ctx = null;
  let master = null;
  let enabled = true;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      return ctx;
    }
    try {
      if (IsWX && wx.createWebAudioContext) ctx = wx.createWebAudioContext();
      else if (typeof AudioContext !== 'undefined') ctx = new AudioContext();
      else if (typeof window !== 'undefined' && window.webkitAudioContext) ctx = new window.webkitAudioContext();
      if (ctx) {
        master = ctx.createGain();
        master.gain.value = 0.075;
        master.connect(ctx.destination);
      }
    } catch (err) {
      ctx = null;
    }
    return ctx;
  }

  function tone(freq, dur, type, vol, delay) {
    if (!enabled) return;
    const ac = ensure();
    if (!ac) return;
    try {
      const t0 = ac.currentTime + (delay || 0);
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime((vol == null ? 0.12 : vol), t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch (err) { /* ignore */ }
  }

  const recipes = {
    click: [[520, 0.035, 'sine', 0.035, 0]],
    tap: [[660, 0.03, 'sine', 0.04, 0]],
    pop: [[880, 0.04, 'triangle', 0.045, 0]],
    sheet: [[420, 0.05, 'sine', 0.035, 0], [560, 0.06, 'sine', 0.03, 0.035]],
    coin: [[880, 0.08, 'sine', 0.09, 0], [1320, 0.11, 'sine', 0.07, 0.06]],
    gold: [[1046, 0.1, 'sine', 0.09, 0], [1318, 0.1, 'sine', 0.09, 0.08], [1568, 0.18, 'sine', 0.08, 0.16]],
    buy: [[520, 0.07, 'triangle', 0.07, 0], [760, 0.1, 'triangle', 0.06, 0.06]],
    upgrade: [[392, 0.08, 'square', 0.035, 0], [523, 0.1, 'square', 0.035, 0.08], [784, 0.16, 'triangle', 0.06, 0.17]],
    feed: [[330, 0.06, 'triangle', 0.045, 0], [420, 0.08, 'triangle', 0.035, 0.05]],
    water: [[600, 0.07, 'sine', 0.045, 0], [420, 0.1, 'sine', 0.035, 0.05]],
    egg: [[720, 0.045, 'triangle', 0.045, 0]],
    hatch: [[523, 0.08, 'sine', 0.07, 0], [659, 0.08, 'sine', 0.07, 0.08], [784, 0.16, 'sine', 0.07, 0.16]],
    cluck: [[420, 0.04, 'square', 0.022, 0], [320, 0.06, 'square', 0.022, 0.05]],
    crow: [[523, 0.1, 'sawtooth', 0.025, 0], [659, 0.12, 'sawtooth', 0.025, 0.1], [784, 0.2, 'sawtooth', 0.02, 0.22]],
    bark: [[220, 0.05, 'square', 0.04, 0], [160, 0.07, 'square', 0.035, 0.06], [240, 0.06, 'square', 0.03, 0.13]],
    error: [[200, 0.06, 'sine', 0.045, 0], [160, 0.1, 'sine', 0.04, 0.07]],
    drop: [[320, 0.07, 'sine', 0.035, 0]],
    toggle: [[600, 0.05, 'triangle', 0.04, 0]],
    piano: [[523.25, 0.18, 'sine', 0.055, 0], [659.25, 0.18, 'sine', 0.05, 0.12], [783.99, 0.26, 'sine', 0.04, 0.24]],
    honk: [[220, 0.12, 'square', 0.03, 0], [277, 0.12, 'square', 0.026, 0.1]]
  };

  function play(name) {
    if (!enabled) return;
    const recipe = recipes[name] || recipes.click;
    recipe.forEach((r) => tone(r[0], r[1], r[2], r[3], r[4]));
  }

  function setEnabled(on) {
    enabled = !!on;
    if (enabled) ensure();
  }

  return { play, ensure, setEnabled, get enabled() { return enabled; }, get master() { return master; } };
})();

/* ---------- 留声机背景音乐：程序化五声音阶农场小调（无音频文件） ---------- */
const Music = (() => {
  let timer = null;
  let step = 0;
  let level = 1;
  let playing = false;
  // C 大调五声音阶旋律，8 小节 16 步循环；低音每 4 步垫一下
  const MELODY = [523.25, 659.25, 783.99, 659.25, 880, 783.99, 659.25, 587.33,
    523.25, 659.25, 783.99, 1046.5, 880, 783.99, 659.25, 587.33];
  const BASS = [261.63, 0, 0, 0, 329.63, 0, 0, 0, 261.63, 0, 0, 0, 392, 0, 0, 0];
  const STEP_MS = 268; // ≈112 BPM 八分音符

  function tick() {
    if (!playing) return;
    const i = step % 16;
    const vol = 0.028 + Math.min(1, level / 10) * 0.02;
    // 直接调度音符（绕过 play 的配方表）；等级越高，声部越多
    note(MELODY[i], STEP_MS / 1000 * 0.92, 'triangle', vol);
    if (BASS[i]) note(BASS[i], STEP_MS / 1000 * 1.9, 'sine', vol * 1.1);
    // 低音木鱼：给节奏一个轻轻的落点
    if (i % 4 === 0 && level >= 4) note(196, 0.045, 'square', vol * 0.22);
    // 和声层
    if (i % 2 === 0 && level >= 5) note(MELODY[i] * 1.26, STEP_MS / 1000 * 0.9, 'sine', vol * 0.55);
    // 高音铃铛
    if (i % 4 === 1 && level >= 7) note(MELODY[i] * 2, STEP_MS / 1000 * 0.7, 'sine', vol * 0.24);
    // 低八度铺底
    if (i % 8 === 0 && level >= 9) note((BASS[i] ? BASS[i] : 261.63) * 0.5, STEP_MS / 1000 * 2.4, 'sine', vol * 0.5);
    step++;
  }
  function note(freq, dur, type, vol) {
    // 复用 Sound 的音频上下文与主音量，自己内联轻量音符实现
    const ac = Sound.ensure();
    if (!ac || !Sound.enabled) return;
    try {
      const t0 = ac.currentTime + 0.01;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(Sound.master || ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (err) { /* ignore */ }
  }
  function start(lv) {
    level = Math.max(1, Number(lv) || 1);
    if (playing) return;
    playing = true;
    step = 0;
    if (!timer) timer = setInterval(tick, STEP_MS);
  }
  function stop() {
    playing = false;
    if (timer) { clearInterval(timer); timer = null; }
  }
  function setLevel(lv) {
    level = Math.max(1, Number(lv) || 1);
  }
  return {
    start,
    stop,
    setLevel,
    get playing() { return playing; }
  };
})();
