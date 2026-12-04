// game.js — 微信小游戏入口（平台适配层，唯一 wx 相关代码）
'use strict';

var canvas = wx.createCanvas();
var info = wx.getSystemInfoSync();
var dpr = info.pixelRatio || 1;
var width = info.windowWidth;
var height = info.windowHeight;
canvas.width = Math.round(width * dpr);
canvas.height = Math.round(height * dpr);
var ctx = canvas.getContext('2d');
ctx.scale(dpr, dpr);

var safe = info.safeArea || { top: 0, left: 0, right: width, bottom: height };

function raf(fn) {
  if (canvas.requestAnimationFrame) return canvas.requestAnimationFrame(fn);
  if (typeof requestAnimationFrame !== 'undefined') return requestAnimationFrame(fn);
  return setTimeout(function () { fn(Date.now()); }, 16);
}

var platform = {
  kind: 'wx',
  touch: true,
  width: width,
  height: height,
  dpr: dpr,
  canvas: canvas,
  ctx: ctx,
  safeTop: safe.top || 0,
  safeLeft: safe.left || 0,
  safeRight: Math.max(0, width - (safe.right || width)),
  safeBottom: Math.max(0, height - (safe.bottom || height)),
  raf: raf,
  now: function () { return Date.now(); },
  onPointerStart: function (fn) {
    wx.onTouchStart(function (e) { var ts = e.touches || []; for (var i = 0; i < ts.length; i++) fn(ts[i].clientX, ts[i].clientY, ts[i].identifier); });
  },
  onPointerMove: function (fn) {
    wx.onTouchMove(function (e) { var ts = e.touches || []; for (var i = 0; i < ts.length; i++) fn(ts[i].clientX, ts[i].clientY, ts[i].identifier); });
  },
  onPointerEnd: function (fn) {
    wx.onTouchEnd(function (e) { var ts = e.changedTouches || []; for (var i = 0; i < ts.length; i++) fn(ts[i].clientX, ts[i].clientY, ts[i].identifier); });
  },
  storage: {
    get: function (k) { try { var v = wx.getStorageSync(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set: function (k, v) { try { wx.setStorageSync(k, JSON.stringify(v)); } catch (e) {} },
    remove: function (k) { try { wx.removeStorageSync(k); } catch (e) {} }
  },
  vibrate: function () { if (wx.vibrateShort) wx.vibrateShort({ type: 'light' }); },
  createAudioContext: function () { return wx.createWebAudioContext ? wx.createWebAudioContext() : null; },
  share: function (obj) {
    if (wx.shareAppMessage) {
      wx.shareAppMessage({
        title: (obj.title || '') + ' ' + (obj.desc || ''),
        success: function () { obj.success && obj.success(); }
      });
    } else {
      obj.success && obj.success();
    }
  }
};

var core = require('./js/core.js');
core.init(platform);
