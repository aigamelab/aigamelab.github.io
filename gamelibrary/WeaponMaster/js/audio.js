// audio.js — 音效系统（WebAudio 程序合成，跨平台抽象）
'use strict';

var platform = null;
var actx = null;
var muted = false;

function init(plat) {
  platform = plat;
}

function ensureCtx() {
  if (!actx && platform && platform.createAudioContext) {
    try { actx = platform.createAudioContext(); } catch (e) { actx = null; }
  }
  return actx;
}

// 用户首次交互时调用，解除浏览器自动播放限制
function unlock() {
  var c = ensureCtx();
  if (c && c.state === 'suspended' && c.resume) c.resume();
}

function tone(freq, dur, type, gain, when) {
  if (muted) return;
  var c = ensureCtx();
  if (!c) return;
  var t0 = (when || 0) + (c.currentTime || 0);
  var osc = c.createOscillator();
  var g = c.createGain();
  osc.type = type || 'square';
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(gain || 0.15, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur);
}

var SFX = {
  shoot: function () { tone(880, 0.06, 'square', 0.05); },
  hit: function () { tone(220, 0.08, 'sawtooth', 0.08); },
  kill: function (combo) {
    var f = 400 + (combo || 1) * 60;
    tone(f, 0.09, 'triangle', 0.12);
  },
  killMelee: function (combo) {
    var f = 180 + (combo || 1) * 40;
    tone(f, 0.1, 'square', 0.14);
    tone(f * 1.5, 0.06, 'square', 0.08, 0.02);
  },
  killShot: function (combo) {
    var f = 500 + (combo || 1) * 70;
    tone(f, 0.07, 'triangle', 0.12);
    tone(f * 1.4, 0.06, 'triangle', 0.08, 0.03);
  },
  killBoom: function (combo) {
    var f = 140 + (combo || 1) * 20;
    tone(f, 0.22, 'sawtooth', 0.16);
    tone(f * 0.5, 0.28, 'sine', 0.16, 0.03);
  },
  pickup: function () { tone(1200, 0.05, 'sine', 0.08); },
  open: function () { tone(520, 0.06, 'square', 0.09); tone(780, 0.08, 'square', 0.09, 0.05); },
  danger: function () { tone(220, 0.2, 'sawtooth', 0.14); tone(180, 0.24, 'sawtooth', 0.14, 0.15); },
  buy: function () { tone(660, 0.08, 'sine', 0.1); tone(990, 0.1, 'sine', 0.1, 0.06); },
  merge: function () {
    tone(523, 0.12, 'triangle', 0.18);
    tone(659, 0.12, 'triangle', 0.18, 0.09);
    tone(784, 0.16, 'triangle', 0.2, 0.18);
  },
  hurt: function () { tone(140, 0.16, 'sawtooth', 0.16); },
  dash: function () { tone(880, 0.12, 'sine', 0.1); tone(1320, 0.1, 'sine', 0.08, 0.05); },
  wave: function () { tone(440, 0.1, 'sine', 0.1); tone(660, 0.12, 'sine', 0.1, 0.08); },
  boss: function () { tone(110, 0.4, 'sawtooth', 0.2); },
  win: function () {
    tone(523, 0.15, 'triangle', 0.16);
    tone(659, 0.15, 'triangle', 0.16, 0.12);
    tone(784, 0.15, 'triangle', 0.16, 0.24);
    tone(1047, 0.3, 'triangle', 0.18, 0.36);
  },
  lose: function () {
    tone(392, 0.2, 'sawtooth', 0.14);
    tone(330, 0.2, 'sawtooth', 0.14, 0.18);
    tone(262, 0.35, 'sawtooth', 0.14, 0.36);
  }
};

module.exports = {
  init: init,
  unlock: unlock,
  setMuted: function (m) { muted = m; },
  sfx: SFX
};
