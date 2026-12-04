// web-main.js — 网页版入口（平台适配层，唯一浏览器相关代码）
'use strict';

(function () {
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

  // 键盘（桌面 WASD / 方向键移动，P / Esc 暂停）
  var keys = { up: false, down: false, left: false, right: false };
  var KEYMAP = {
    KeyW: 'up', ArrowUp: 'up',
    KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right'
  };
  var pauseCb = null;
  var dashCb = null;
  window.addEventListener('keydown', function (e) {
    if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
    if ((e.code === 'KeyP' || e.code === 'Escape') && pauseCb) { pauseCb(); e.preventDefault(); }
    if ((e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && dashCb) { dashCb(); e.preventDefault(); }
  });
  window.addEventListener('keyup', function (e) {
    if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false;
  });
  window.addEventListener('blur', function () { keys.up = keys.down = keys.left = keys.right = false; });

  var platform = {
    kind: 'web',
    touch: isTouch,
    width: 0,
    height: 0,
    dpr: 1,
    canvas: canvas,
    ctx: ctx,
    safeTop: 0, safeLeft: 0, safeRight: 0, safeBottom: 0,
    raf: function (fn) { return window.requestAnimationFrame(fn); },
    now: function () { return window.performance.now(); },
    onPointerStart: function (fn) {
      canvas.addEventListener('touchstart', function (e) { e.preventDefault(); var ts = e.touches; for (var i = 0; i < ts.length; i++) fn(ts[i].clientX, ts[i].clientY, ts[i].identifier); }, { passive: false });
      canvas.addEventListener('mousedown', function (e) { fn(e.clientX, e.clientY, 'mouse'); });
    },
    onPointerMove: function (fn) {
      canvas.addEventListener('touchmove', function (e) { e.preventDefault(); var ts = e.touches; for (var i = 0; i < ts.length; i++) fn(ts[i].clientX, ts[i].clientY, ts[i].identifier); }, { passive: false });
      canvas.addEventListener('mousemove', function (e) { if (e.buttons) fn(e.clientX, e.clientY, 'mouse'); });
    },
    onPointerEnd: function (fn) {
      canvas.addEventListener('touchend', function (e) { var ts = e.changedTouches; for (var i = 0; i < ts.length; i++) fn(ts[i].clientX, ts[i].clientY, ts[i].identifier); });
      canvas.addEventListener('mouseup', function (e) { fn(e.clientX, e.clientY, 'mouse'); });
    },
    storage: {
      get: function (k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
      set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
      remove: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
    },
    vibrate: function () { if (navigator.vibrate) navigator.vibrate(30); },
    createAudioContext: function () { return new (window.AudioContext || window.webkitAudioContext)(); },
    getKeyboardVector: function () {
      var x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      var y = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      return { x: x, y: y };
    },
    onPauseKey: function (cb) { pauseCb = cb; },
    onDashKey: function (cb) { dashCb = cb; },
    share: function (obj) {
      var text = (obj.title || '') + ' ' + (obj.desc || '');
      if (navigator.share) {
        navigator.share({ title: obj.title, text: text }).then(function () { obj.success && obj.success(); }).catch(function () {});
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { obj.success && obj.success(); }).catch(function () {});
      } else {
        obj.success && obj.success();
      }
    }
  };

  // 画布尺寸/缩放自适应：窗口或全屏（iframe 内 resize）变化时重算。
  // 否则全屏后 canvas 物理尺寸与视口不同步，导致点击坐标错位、按钮"点不到"。
  function resize() {
    var d = window.devicePixelRatio || 1;
    var w = window.innerWidth;
    var h = window.innerHeight;
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(d, 0, 0, d, 0, 0);
    platform.width = w;
    platform.height = h;
    platform.dpr = d;
  }
  resize();
  window.addEventListener('resize', resize);

  var core = require('./js/core.js');
  core.init(platform);
})();
