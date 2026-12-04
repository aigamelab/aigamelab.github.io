// build-web.js — 把共享 CommonJS 模块打包成单文件，供网页版直接双击运行（无需服务器/打包器）
// 用法：node build-web.js  → 生成 dist/web-bundle.js
'use strict';

var fs = require('fs');
var path = require('path');

var jsDir = path.join(__dirname, 'js');
var files = fs.readdirSync(jsDir)
  .filter(function (f) { return /\.js$/.test(f); })
  .map(function (f) { return 'js/' + f; });
files.push('web-main.js');
files.sort();

var lines = [];
lines.push('(function () {');
lines.push('  var sources = {};');
lines.push('  var cache = {};');
lines.push('  function resolvePath(from, spec) {');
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
lines.push('  function require(spec, from) {');
lines.push("    var path = resolvePath(from || '__root__', spec);");
lines.push('    if (cache[path]) return cache[path].exports;');
lines.push("    if (!(path in sources)) throw new Error('module not found: ' + path);");
lines.push("    var module = { exports: {} };");
lines.push('    cache[path] = module;');
lines.push('    var localRequire = function (s) { return require(s, path); };');
lines.push("    var factory = new Function('require', 'module', 'exports', sources[path]);");
lines.push('    factory(localRequire, module, module.exports);');
lines.push('    return module.exports;');
lines.push('  }');
files.forEach(function (f) {
  var src = fs.readFileSync(path.join(__dirname, f), 'utf8');
  lines.push('  sources[' + JSON.stringify(f) + '] = ' + JSON.stringify(src) + ';');
});
lines.push("  require('web-main.js');");
lines.push('})();');

var distDir = path.join(__dirname, 'dist');
if (!fs.existsSync(distDir)) fs.mkdirSync(distDir);
fs.writeFileSync(path.join(distDir, 'web-bundle.js'), lines.join('\n'), 'utf8');
console.log('built dist/web-bundle.js (' + files.length + ' modules)');
