// input.js — 统一输入：浮动摇杆 + 点击（tap）检测
'use strict';

var U = require('./utils.js');
var CD = require('./config-data.js');

var platform = null;
var pointers = {};   // id -> {x,y,sx,sy,t}
var taps = [];       // 待消费的点击事件 {x,y}
var joystick = null; // {id, ax, ay, x, y} 当前移动摇杆指针（左半屏）
var joystickEnabled = false; // 仅战斗阶段开启，弹窗/商店/结算时关闭以让点击生效
var dashPending = false;     // 冲刺请求（键盘空格/Shift 或冲刺按钮）

function init(plat) {
  platform = plat;
  if (plat.onDashKey) {
    plat.onDashKey(function () { dashPending = true; });
  }
  plat.onPointerStart(function (x, y, id) {
    // 移动摇杆：仅触屏设备 + 左半屏中间区（避开顶部血条/装备/武器槽 与 底部背包按钮等 UI 点击）
    if (isTouch() && joystickEnabled && x < plat.width * 0.45 && y > plat.height * 0.3 && y < plat.height - 120 && !joystick) {
      joystick = { id: id, ax: x, ay: y, x: x, y: y };
    } else {
      pointers[id] = { x: x, y: y, sx: x, sy: y, t: Date.now() };
    }
  });
  plat.onPointerMove(function (x, y, id) {
    if (joystick && joystick.id === id) {
      joystick.x = x; joystick.y = y;
    }
    if (pointers[id]) {
      pointers[id].x = x; pointers[id].y = y;
    }
  });
  plat.onPointerEnd(function (x, y, id) {
    if (joystick && joystick.id === id) {
      joystick = null;
      return;
    }
    var p = pointers[id];
    if (p) {
      var dt = Date.now() - p.t;
      var moved = U.dist(p.sx, p.sy, x, y);
      if (dt < 400 && moved < 25) taps.push({ x: x, y: y });
      delete pointers[id];
    }
  });
}

function drainTaps() {
  var t = taps;
  taps = [];
  return t;
}

// 返回摇杆向量（-1..1），无摇杆时返回 {x:0,y:0}
function getJoystickVector() {
  if (!joystick) return { x: 0, y: 0 };
  var dx = joystick.x - joystick.ax;
  var dy = joystick.y - joystick.ay;
  var len = Math.sqrt(dx * dx + dy * dy);
  var R = CD.JOYSTICK_RADIUS * getScale();
  if (len < CD.JOYSTICK_DEADZONE) return { x: 0, y: 0 };
  var v = U.norm(dx, dy);
  var mag = Math.min(1, len / R);
  return { x: v.x * mag, y: v.y * mag };
}

function setJoystickEnabled(b) {
  joystickEnabled = !!b;
  if (!joystickEnabled) joystick = null;
}

function requestDash() { dashPending = true; }

function consumeDash() {
  var d = dashPending;
  dashPending = false;
  return d;
}

function isJoystickActive() { return !!joystick; }

// 综合移动向量：优先键盘（桌面），否则摇杆（触屏）
function getMoveVector() {
  if (platform && platform.getKeyboardVector) {
    var k = platform.getKeyboardVector();
    if (k) {
      var l = Math.sqrt(k.x * k.x + k.y * k.y);
      if (l > 0.01) return { x: k.x / l, y: k.y / l };
    }
  }
  return getJoystickVector();
}

function getJoystickVisual() {
  if (!joystick) return null;
  var R = CD.JOYSTICK_RADIUS * getScale();
  var dx = joystick.x - joystick.ax;
  var dy = joystick.y - joystick.ay;
  var len = Math.sqrt(dx * dx + dy * dy);
  if (len > R) { dx = dx / len * R; dy = dy / len * R; }
  return { cx: joystick.ax, cy: joystick.ay, dx: dx, dy: dy, radius: R };
}

function getScale() {
  return platform ? Math.min(platform.width, platform.height) / CD.REF_MIN : 1;
}

// 是否为触屏（微信小游戏恒 true；网页按触摸能力判定，桌面则 false）
function isTouch() { return !!(platform && platform.touch); }

module.exports = {
  init: init,
  drainTaps: drainTaps,
  getJoystickVector: getJoystickVector,
  getMoveVector: getMoveVector,
  setJoystickEnabled: setJoystickEnabled,
  requestDash: requestDash,
  consumeDash: consumeDash,
  isJoystickActive: isJoystickActive,
  getJoystickVisual: getJoystickVisual,
  getScale: getScale,
  isTouch: isTouch
};
