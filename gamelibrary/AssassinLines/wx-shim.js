/**
 * wx-shim.js — 微信小游戏 API → Web 适配层
 *
 * 将 AssassinLines 用到的微信 API 映射到浏览器原生能力：
 *  - Canvas / 图片 / 系统信息 / 触摸（含鼠标单点模拟）/ 窗口尺寸
 *  - 音频（innerAudioContext → HTMLAudioElement，webAudio → AudioContext）
 *  - 本地存储 → localStorage
 *  - UI（toast / modal / loading）→ DOM
 *  - 广告 / 分享 / 云开发 / 排行榜 → 空实现或优雅降级
 */
(function () {
  'use strict';

  // 微信小游戏的全局对象，等价于浏览器的 window
  window.GameGlobal = window;

  var _mainCanvas = null;
  var _touchCbs = { start: [], move: [], end: [], cancel: [] };
  var _resizeCbs = [];
  var _mouseActive = false;
  var _mouseId = -1; // 鼠标模拟的固定触点 id（不与真实 touch.identifier 冲突）

  // 桌面端检测：无触摸 + 精确指针（鼠标）→ 隐藏虚拟摇杆，完全由键鼠操作。
  // 触屏设备（手机/平板/触屏笔记本）仍保留摇杆，行为与微信版一致。
  window.__IS_DESKTOP__ =
    (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) === 0) &&
    !('ontouchstart' in window);

  /* ---------------- Canvas / 图片 ---------------- */

  function createCanvas() {
    var c = document.createElement('canvas');
    if (!_mainCanvas) {
      // 第一个创建的 canvas 是主画布，需要挂到页面并全屏显示
      _mainCanvas = c;
      c.id = 'game-canvas';
      c.style.cssText =
        'position:fixed;top:0;left:0;width:100%;height:100%;display:block;' +
        'touch-action:none;background:#000;';
      if (document.body) document.body.appendChild(c);
      else document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(c); });
    }
    return c;
  }

  function createImage() {
    return new Image();
  }

  /* ---------------- 系统信息 ---------------- */

  function getSystemInfoSync() {
    return {
      screenWidth: window.innerWidth,
      screenHeight: window.innerHeight,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
      pixelRatio: window.devicePixelRatio || 1,
      platform: 'web',
      system: typeof navigator !== 'undefined' ? navigator.userAgent : 'web',
      statusBarHeight: 0,
      safeArea: null,
      SDKVersion: 'web',
      language: 'zh_CN',
      model: 'web',
      brand: 'web',
    };
  }

  /* ---------------- 触摸（多点触控 + 鼠标单点模拟） ---------------- */

  function _toTouches(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      out.push({
        clientX: t.clientX,
        clientY: t.clientY,
        identifier: t.identifier,
        force: t.force,
      });
    }
    return out;
  }

  function _emit(type, touches, changedTouches) {
    var cbs = _touchCbs[type];
    if (!cbs || !cbs.length) return;
    var res = {
      touches: touches || [],
      changedTouches: changedTouches || [],
      timeStamp: Date.now(),
    };
    for (var i = 0; i < cbs.length; i++) {
      try { cbs[i](res); } catch (e) { console.error('[wx-shim] touch handler error:', e); }
    }
  }

  window.addEventListener('touchstart', function (e) {
    e.preventDefault();
    _emit('start', _toTouches(e.touches), _toTouches(e.changedTouches));
  }, { passive: false });
  window.addEventListener('touchmove', function (e) {
    e.preventDefault();
    _emit('move', _toTouches(e.touches), _toTouches(e.changedTouches));
  }, { passive: false });
  window.addEventListener('touchend', function (e) {
    _emit('end', _toTouches(e.touches), _toTouches(e.changedTouches));
  }, { passive: false });
  window.addEventListener('touchcancel', function (e) {
    _emit('cancel', _toTouches(e.touches), _toTouches(e.changedTouches));
  }, { passive: false });

  // 鼠标 → 单点触摸（仅左键；右键留给游戏内的蓄力瞬移逻辑）
  window.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    _mouseActive = true;
    var t = [{ clientX: e.clientX, clientY: e.clientY, identifier: _mouseId, force: 1 }];
    _emit('start', t, t);
  });
  window.addEventListener('mousemove', function (e) {
    if (!_mouseActive) return;
    var t = [{ clientX: e.clientX, clientY: e.clientY, identifier: _mouseId, force: 1 }];
    _emit('move', t, t);
  });
  window.addEventListener('mouseup', function (e) {
    if (e.button !== 0 || !_mouseActive) return;
    _mouseActive = false;
    var t = [{ clientX: e.clientX, clientY: e.clientY, identifier: _mouseId, force: 0 }];
    _emit('end', [], t);
  });

  function onTouchStart(cb) { _touchCbs.start.push(cb); }
  function onTouchMove(cb) { _touchCbs.move.push(cb); }
  function onTouchEnd(cb) { _touchCbs.end.push(cb); }
  function onTouchCancel(cb) { _touchCbs.cancel.push(cb); }

  function onWindowResize(cb) {
    _resizeCbs.push(cb);
    window.addEventListener('resize', function () { cb(); });
  }

  /* ---------------- 音频 ---------------- */

  function createInnerAudioContext() {
    var audio = new Audio();
    var ctx = {
      onEnded: null, onError: null, onPlay: null, onPause: null,
      onStop: null, onCanplay: null, onTimeUpdate: null,
      obeyMuteSwitch: true,
    };

    Object.defineProperty(ctx, 'src', {
      get: function () { return audio.src; },
      set: function (v) { if (v) audio.src = v; else audio.removeAttribute('src'); },
    });
    Object.defineProperty(ctx, 'loop', {
      get: function () { return audio.loop; },
      set: function (v) { audio.loop = !!v; },
    });
    Object.defineProperty(ctx, 'volume', {
      get: function () { return audio.volume; },
      set: function (v) { audio.volume = Math.max(0, Math.min(1, +v || 0)); },
    });
    Object.defineProperty(ctx, 'autoplay', {
      get: function () { return audio.autoplay; },
      set: function (v) { audio.autoplay = !!v; },
    });

    ctx.play = function () {
      var p = audio.play();
      if (p && p.catch) p.catch(function () {});
    };
    ctx.pause = function () { try { audio.pause(); } catch (e) {} };
    ctx.stop = function () { try { audio.pause(); audio.currentTime = 0; } catch (e) {} };
    ctx.seek = function (t) { try { audio.currentTime = +t || 0; } catch (e) {} };
    ctx.destroy = function () {
      try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) {}
    };

    audio.addEventListener('ended', function () { if (ctx.onEnded) ctx.onEnded(); });
    audio.addEventListener('error', function () { if (ctx.onError) ctx.onError({ errMsg: 'audio error' }); });
    audio.addEventListener('play', function () { if (ctx.onPlay) ctx.onPlay(); });
    audio.addEventListener('pause', function () { if (ctx.onPause) ctx.onPause(); });
    audio.addEventListener('canplay', function () { if (ctx.onCanplay) ctx.onCanplay(); });
    audio.addEventListener('timeupdate', function () { if (ctx.onTimeUpdate) ctx.onTimeUpdate(); });

    return ctx;
  }

  function createWebAudioContext() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('WebAudio not supported');
    return new AC();
  }

  function setInnerAudioOption() {} // no-op

  /* ---------------- 存储 ---------------- */

  function setStorageSync(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function getStorageSync(key) {
    try {
      var v = localStorage.getItem(key);
      if (v == null) return '';
      try { return JSON.parse(v); } catch (e) { return v; }
    } catch (e) { return ''; }
  }

  /* ---------------- UI：toast / modal / loading ---------------- */

  function _ensureUIRoot() {
    var root = document.getElementById('wx-ui-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'wx-ui-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function showToast(opts) {
    opts = opts || {};
    var root = _ensureUIRoot();
    var el = document.createElement('div');
    el.textContent = opts.title || '';
    el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:99999;' +
      'background:rgba(0,0,0,.78);color:#fff;padding:12px 20px;border-radius:10px;font-size:14px;' +
      'font-family:sans-serif;pointer-events:none;transition:opacity .3s;max-width:80vw;';
    root.appendChild(el);
    var dur = (opts.duration || 1500);
    setTimeout(function () {
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 320);
    }, dur);
  }

  function showModal(opts) {
    opts = opts || {};
    var root = _ensureUIRoot();

    var mask = document.createElement('div');
    mask.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-family:sans-serif;';

    var box = document.createElement('div');
    box.style.cssText = 'background:#fff;color:#1a1a1a;border-radius:12px;max-width:320px;width:82%;overflow:hidden;text-align:center;';

    var title = document.createElement('div');
    title.textContent = opts.title || '';
    title.style.cssText = 'font-size:16px;font-weight:600;padding:18px 16px 4px;';
    box.appendChild(title);

    var content = document.createElement('div');
    content.textContent = opts.content || '';
    content.style.cssText = 'font-size:14px;color:#555;padding:8px 16px 18px;white-space:pre-wrap;';
    box.appendChild(content);

    function close(result) {
      mask.remove();
      if (opts.success) opts.success(result);
      if (opts.complete) opts.complete(result);
    }

    var btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;border-top:1px solid #e5e5e5;';
    if (opts.showCancel !== false) {
      var cancelBtn = document.createElement('div');
      cancelBtn.textContent = opts.cancelText || '取消';
      cancelBtn.style.cssText = 'flex:1;padding:13px;font-size:15px;color:#666;cursor:pointer;border-right:1px solid #e5e5e5;';
      cancelBtn.addEventListener('click', function () { close({ confirm: false, cancel: true, errMsg: 'showModal:ok' }); });
      btnRow.appendChild(cancelBtn);
    }
    var okBtn = document.createElement('div');
    okBtn.textContent = opts.confirmText || '确定';
    okBtn.style.cssText = 'flex:1;padding:13px;font-size:15px;font-weight:600;color:#07c160;cursor:pointer;';
    okBtn.addEventListener('click', function () { close({ confirm: true, cancel: false, errMsg: 'showModal:ok' }); });
    btnRow.appendChild(okBtn);
    box.appendChild(btnRow);

    mask.appendChild(box);
    root.appendChild(mask);
  }

  function _loadingEl() {
    return document.getElementById('wx-loading');
  }

  function showLoading(opts) {
    opts = opts || {};
    var el = _loadingEl();
    if (el) return;
    el = document.createElement('div');
    el.id = 'wx-loading';
    el.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;gap:10px;">' +
      '<div style="width:28px;height:28px;border:3px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;animation:wxspin .8s linear infinite;"></div>' +
      '<div style="font-size:14px;color:#fff;">' + (opts.title || '加载中...') + '</div></div>';
    el.style.cssText = 'position:fixed;inset:0;z-index:99997;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-family:sans-serif;';
    var style = document.createElement('style');
    style.textContent = '@keyframes wxspin{to{transform:rotate(360deg)}}';
    document.head.appendChild(style);
    document.body.appendChild(el);
  }

  function hideLoading() {
    var el = _loadingEl();
    if (el) el.remove();
  }

  /* ---------------- 方向 ---------------- */

  function setDeviceOrientation(opts) {
    opts = opts || {};
    var done = false;
    function ok() {
      if (done) return;
      done = true;
      if (opts.success) opts.success();
    }
    try {
      if (window.screen && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').then(ok).catch(ok);
        setTimeout(ok, 250);
        return;
      }
    } catch (e) {}
    ok();
  }

  /* ---------------- 生命周期 / 错误 ---------------- */

  function onShow() {}
  function onHide() {}
  function onError(cb) {
    window.addEventListener('error', function (e) { try { cb(e.message || 'error'); } catch (_) {} });
  }
  function onUnhandledRejection(cb) {
    window.addEventListener('unhandledrejection', function (e) { try { cb(e.reason); } catch (_) {} });
  }
  function getLaunchOptionsSync() { return { query: {}, referrerInfo: {}, scene: 0 }; }

  /* ---------------- 跳过项：分享 / 云 / 排行榜 / 广告 / 用户 ---------------- */

  function _noop() {}
  function onOfficialComponentsInfoChange() {}

  function getUserProfile(opts) { if (opts && opts.fail) opts.fail({ errMsg: 'getUserProfile:fail (web)' }); }
  function requestSubscribeMessage(opts) { if (opts && opts.fail) opts.fail({ errMsg: 'requestSubscribeMessage:fail (web)' }); }
  function setUserCloudStorage() {}
  function getOpenDataContext() { return { postMessage: function () {}, canvas: null }; }

  var cloud = {
    init: function () {},
    callContainer: function (opts) {
      if (opts && opts.fail) opts.fail({ errMsg: 'callContainer:fail (web 无后端)', statusCode: 0 });
    },
    callFunction: function (opts) {
      if (opts && opts.fail) opts.fail({ errMsg: 'callFunction:fail (web 无后端)' });
    },
    database: function () { return { collection: function () { return { get: _noop, add: _noop }; } }; },
  };

  function _adStub() {
    return {
      load: function () { return Promise.resolve(); },
      show: function () { return Promise.reject({ errMsg: 'ad:fail (web 无广告)' }); },
      destroy: function () {},
      onLoad: _noop, onError: _noop, onClose: _noop,
      offLoad: _noop, offError: _noop, offClose: _noop,
    };
  }
  function createRewardedVideoAd() { return _adStub(); }
  function createInterstitialAd() { return _adStub(); }

  /* ---------------- 组装并暴露 ---------------- */

  var wx = {
    createCanvas: createCanvas,
    createImage: createImage,
    getSystemInfoSync: getSystemInfoSync,
    onTouchStart: onTouchStart,
    onTouchMove: onTouchMove,
    onTouchEnd: onTouchEnd,
    onTouchCancel: onTouchCancel,
    onWindowResize: onWindowResize,
    createInnerAudioContext: createInnerAudioContext,
    createWebAudioContext: createWebAudioContext,
    setInnerAudioOption: setInnerAudioOption,
    setStorageSync: setStorageSync,
    getStorageSync: getStorageSync,
    showToast: showToast,
    showModal: showModal,
    showLoading: showLoading,
    hideLoading: hideLoading,
    setDeviceOrientation: setDeviceOrientation,
    onShow: onShow,
    onHide: onHide,
    onError: onError,
    onUnhandledRejection: onUnhandledRejection,
    getLaunchOptionsSync: getLaunchOptionsSync,
    shareAppMessage: _noop,
    onShareAppMessage: _noop,
    showShareMenu: _noop,
    onShareTimeline: _noop,
    onOfficialComponentsInfoChange: onOfficialComponentsInfoChange,
    getUserProfile: getUserProfile,
    requestSubscribeMessage: requestSubscribeMessage,
    setUserCloudStorage: setUserCloudStorage,
    getOpenDataContext: getOpenDataContext,
    cloud: cloud,
    createRewardedVideoAd: createRewardedVideoAd,
    createInterstitialAd: createInterstitialAd,
    // 注意：不提供 getRankManager —— 游戏代码里用 typeof 检测，自动降级跳过排行榜
  };

  window.wx = wx;
})();
