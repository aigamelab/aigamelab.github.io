// 把 dist-single 里的 JS/CSS 内联进一个独立 HTML，双击即可离线游玩
import fs from 'node:fs';
import path from 'node:path';

const dir = 'dist-single';
const htmlPath = path.join(dir, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

const assets = fs.readdirSync(path.join(dir));
const js = assets.find((f) => f.endsWith('.js'));
const css = assets.find((f) => f.endsWith('.css'));

if (!js) {
  console.error('没找到打包后的 js');
  process.exit(1);
}
const code = fs.readFileSync(path.join(dir, js), 'utf8');
// 防止脚本内容里的 </script> 提前结束标签
const safe = code.replace(/<\/script/gi, '<\\/script');

// 先把 head 里的脚本标签摘掉，最后统一插到 </body> 之前：
// 否则脚本在 DOM 解析完成前执行，getElementById('game') 会拿到 null
html = html.replace(
  new RegExp(`<script[^>]*src="\\.?/?(?:assets/)?${js.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*></script>`),
  ''
);

if (css) {
  const style = fs.readFileSync(path.join(dir, css), 'utf8');
  html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, () => `<style>\n${style}\n</style>`);
}

html = html.replace('</body>', () => `<script>\n${safe}\n</script>\n</body>`);

// 自检：不能再残留外部引用，canvas 和脚本都必须还在
if (/<script[^>]*src=|<link[^>]*stylesheet/.test(html)) {
  console.error('仍有外部资源引用，内联失败');
  process.exit(1);
}
if (!html.includes('id="game"')) {
  console.error('页面结构被破坏（找不到 canvas）');
  process.exit(1);
}
if ((html.match(/<script/g) || []).length !== 1) {
  console.error('脚本数量异常');
  process.exit(1);
}

const out = '小小家园.html';
fs.writeFileSync(out, html);
for (const f of assets) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
fs.rmSync(dir, { recursive: true, force: true });

const size = (fs.statSync(out).size / 1024 / 1024).toFixed(2);
console.log(`已生成 ${out}（${size} MB，单文件，双击即玩）`);
