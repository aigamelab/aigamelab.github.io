// utils.js — 工具函数
'use strict';

var _uid = 0;

module.exports = {
  clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
  dist: function (x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  },
  rand: function (a, b) { return a + Math.random() * (b - a); },
  randInt: function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); },
  choice: function (arr) { return arr[Math.floor(Math.random() * arr.length)]; },
  // 加权随机：items 数组 + getWeight(item) 返回权重
  weightedPick: function (items, getWeight) {
    var total = 0, i;
    for (i = 0; i < items.length; i++) total += getWeight(items[i]);
    var r = Math.random() * total;
    for (i = 0; i < items.length; i++) {
      r -= getWeight(items[i]);
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  },
  angleTo: function (x1, y1, x2, y2) { return Math.atan2(y2 - y1, x2 - x1); },
  norm: function (dx, dy) {
    var l = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: dx / l, y: dy / l };
  },
  // 圆形碰撞推挤：把 (x,y) 半径为 r 的对象从 circles 障碍中推出
  resolveCircles: function (x, y, r, circles) {
    for (var i = 0; i < circles.length; i++) {
      var ob = circles[i];
      var dx = x - ob.x, dy = y - ob.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      var minD = ob.r + r;
      if (d < minD) {
        if (d < 0.001) { dx = 1; dy = 0; d = 1; }
        var push = minD - d;
        x += (dx / d) * push;
        y += (dy / d) * push;
      }
    }
    return { x: x, y: y };
  },
  // 视线检测：从 (x1,y1) 到 (x2,y2) 是否被矩形障碍遮挡
  hasLOS: function (x1, y1, x2, y2, rects) {
    if (!rects || !rects.length) return true;
    var dx = x2 - x1, dy = y2 - y1;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 1) return true;
    var steps = Math.ceil(dist / 16);
    for (var i = 1; i < steps; i++) {
      var px = x1 + dx * (i / steps);
      var py = y1 + dy * (i / steps);
      for (var j = 0; j < rects.length; j++) {
        var r = rects[j];
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return false;
      }
    }
    return true;
  },
  // 圆 vs 矩形碰撞推挤（墙壁/门等）
  resolveRects: function (x, y, r, rects) {
    for (var i = 0; i < rects.length; i++) {
      var rect = rects[i];
      var cx = Math.max(rect.x, Math.min(x, rect.x + rect.w));
      var cy = Math.max(rect.y, Math.min(y, rect.y + rect.h));
      var dx = x - cx, dy = y - cy;
      var d2 = dx * dx + dy * dy;
      if (d2 < r * r) {
        var d = Math.sqrt(d2);
        if (d < 0.001) { dx = 1; dy = 0; d = 1; }
        var push = r - d;
        x += (dx / d) * push;
        y += (dy / d) * push;
      }
    }
    return { x: x, y: y };
  },
  uid: function () { return ++_uid; }
};
