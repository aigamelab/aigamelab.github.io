// build-web.js — 把咕咕农场（微信小游戏）的 src/ 拼成单文件 Web bundle
// 用法：node build-web.js  → 生成 dist/bundle.js
// 游戏为纯 Canvas 渲染、无外部图片/音频依赖，同一份代码在微信与浏览器运行。
'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = __dirname;
var files = [
  '00-platform.js',
  '10-config.js',
  '20-core.js',
  '30-sim.js',
  '40-actions.js',
  '45-art.js',
  '50-ui.js',
  '55-modal.js',
  '60-input.js',
  '90-main.js'
];

var out = '/* 咕咕农场 · 单文件构建产物（由 build-web.js 生成） */\n(function(){\n"use strict";\n\n';
for (var i = 0; i < files.length; i++) {
  var code = fs.readFileSync(path.join(ROOT, 'src', files[i]), 'utf8');
  out += '\n/* ===== ' + files[i] + ' ===== */\n' + code + '\n';
}
out += '\n})();\n';

var dist = path.join(ROOT, 'dist');
if (!fs.existsSync(dist)) fs.mkdirSync(dist);
fs.writeFileSync(path.join(dist, 'bundle.js'), out, 'utf8');
console.log('built dist/bundle.js (' + out.length + ' chars)');
