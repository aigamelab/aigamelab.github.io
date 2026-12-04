// build-web.js — 把 AssassinLines（微信小游戏）打包成单文件 Web bundle
// 用法：node build-web.js  → 生成 dist/bundle.js
// 结构：先内联执行 wx-shim（Web 适配层），再用 CommonJS 加载器加载 game.js 入口及其 js/ 模块。
'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = __dirname;
var DIST = path.join(ROOT, 'dist');

/* 1. 收集模块：入口 game.js + js/ 下所有 .js（含子目录） */
function collectModules() {
  var files = [];
  function walk(dir, prefix) {
    var entries = fs.readdirSync(dir);
    for (var i = 0; i < entries.length; i++) {
      var name = entries[i];
      var full = path.join(dir, name);
      var rel = prefix ? prefix + '/' + name : name;
      if (fs.statSync(full).isDirectory()) walk(full, rel);
      else if (/\.js$/.test(name)) files.push(rel);
    }
  }
  walk(path.join(ROOT, 'js'), 'js');
  return files;
}

var modules = collectModules();
modules.push('game.js');
modules.sort();

/* 2. wx-shim 前置源码 */
var shim = fs.readFileSync(path.join(ROOT, 'wx-shim.js'), 'utf8');

/* 3. 生成 bundle */
var lines = [];
lines.push('(function () {');
lines.push('  /* ================= wx-shim（Web 适配层） ================= */');
lines.push(shim);
lines.push('');
lines.push('  /* ================= CommonJS 加载器 ================= */');
lines.push('  var sources = {};');
lines.push('  var cache = {};');
lines.push('  function __resolvePath(from, spec) {');
lines.push("    if (spec.charAt(0) !== '.') return spec;");
lines.push("    var dir = from.substring(0, from.lastIndexOf('/') + 1);");
lines.push("    var parts = (dir + spec).split('/');");
lines.push('    var out = [];');
lines.push('    for (var i = 0; i < parts.length; i++) {');
lines.push('      var p = parts[i];');
lines.push("      if (p === '' || p === '.') continue;");
lines.push("      if (p === '..') out.pop();");
lines.push('      else out.push(p);');
lines.push('    }');
lines.push("    var j = out.join('/');");
lines.push("    if (j.slice(-3) !== '.js') j += '.js';");
lines.push('    return j;');
lines.push('  }');
lines.push('  function __require(spec, from) {');
lines.push("    var p = __resolvePath(from || '__root__', spec);");
lines.push('    if (cache[p]) return cache[p].exports;');
lines.push("    if (!(p in sources)) throw new Error('module not found: ' + p);");
lines.push('    var module = { exports: {} };');
lines.push('    cache[p] = module;');
lines.push('    var localRequire = function (s) { return __require(s, p); };');
lines.push("    var factory = new Function('require', 'module', 'exports', sources[p]);");
lines.push('    factory(localRequire, module, module.exports);');
lines.push('    return module.exports;');
lines.push('  }');

modules.forEach(function (m) {
  var src = fs.readFileSync(path.join(ROOT, m), 'utf8');
  lines.push('  sources[' + JSON.stringify(m) + '] = ' + JSON.stringify(src) + ';');
});

lines.push('');
lines.push("  /* ================= 启动入口 ================= */");
lines.push("  __require('game.js', '__root__');");
lines.push('})();');

if (!fs.existsSync(DIST)) fs.mkdirSync(DIST);
var outPath = path.join(DIST, 'bundle.js');
fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
console.log('built dist/bundle.js (' + modules.length + ' modules, ' + (lines.join('\n').length / 1024).toFixed(1) + ' KB)');
