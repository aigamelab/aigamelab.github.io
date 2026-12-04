// 统一构建：把 portal（门户）与 gamelibrary 下的所有游戏组装进 _site/
// 用法：node scripts/build.mjs [--skip-games]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'gamelibrary');
const OUT = path.join(ROOT, '_site');
const PORTAL_FILES = ['index.html', 'styles', 'scripts/portal.js', 'assets'];
const skipGames = process.argv.includes('--skip-games');

function log(msg) {
  console.log(`\x1b[36m[build]\x1b[0m ${msg}`);
}

function fail(msg) {
  console.error(`\x1b[31m[build] ${msg}\x1b[0m`);
  process.exit(1);
}

function rmrf(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function copy(src, dest) {
  if (!fs.existsSync(src)) fail(`缺少待拷贝的产物：${path.relative(ROOT, src)}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

function run(cmd, args, cwd) {
  log(`$ ${cmd} ${args.join(' ')}  (${path.relative(ROOT, cwd) || '.'})`);
  // 统一走 node 执行可执行入口：Windows 下 npm 是 .cmd，直接 spawn 需要 shell，
  // 用 node 加载 npm-cli.js 可以跨平台且避免参数拼接问题
  let bin = cmd;
  let finalArgs = args;
  if (cmd === 'npm') {
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (fs.existsSync(npmCli)) {
      bin = process.execPath;
      finalArgs = [npmCli, ...args];
    } else {
      bin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    }
  }
  const res = spawnSync(bin, finalArgs, {
    cwd,
    stdio: 'inherit',
    shell: false,
    env: { ...process.env, CI: process.env.CI ?? '1' },
  });
  if (res.error) fail(`无法执行 ${cmd}：${res.error.message}`);
  if (res.status !== 0) fail(`命令失败（退出码 ${res.status}）：${cmd} ${args.join(' ')}`);
}

function kebab(name) {
  return name
    .replace(/[（）()《》\s]+/g, '-')
    .replace(/[^a-zA-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

function readMeta(dir) {
  const file = path.join(dir, 'meta.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`${path.relative(ROOT, file)} 不是合法 JSON：${err.message}`);
  }
}

function buildGame(dirName) {
  const dir = path.join(LIB, dirName);
  const meta = readMeta(dir);
  if (!meta) {
    log(`跳过 ${dirName}（没有 meta.json）`);
    return null;
  }

  const slug = meta.slug || kebab(meta.name) || kebab(dirName);
  if (!slug) fail(`${dirName}: 无法生成合法的 slug，请在 meta.json 写 "slug"`);

  const kind = meta.build?.kind ?? 'static';
  log(`构建 ${meta.name} → games/${slug}（${kind}）`);

  if (kind === 'npm') {
    const pkgFile = path.join(dir, 'package.json');
    if (!fs.existsSync(pkgFile)) fail(`${dirName}: build.kind=npm 但找不到 package.json`);
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    if (!pkg.scripts?.build) fail(`${dirName}: package.json 里没有 build 脚本`);
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
      run('npm', ['ci', '--no-audit', '--no-fund'], dir);
    }
    run('npm', ['run', 'build'], dir);
  } else if (kind === 'node-script') {
    const script = meta.build.script;
    if (!script || !fs.existsSync(path.join(dir, script))) {
      fail(`${dirName}: build.script 指向的文件不存在`);
    }
    run('node', [script], dir);
  }

  const dest = path.join(OUT, 'games', slug);
  const targets = meta.copy?.length ? meta.copy : ['dist'];
  for (const item of targets) {
    const src = path.join(dir, item);
    // 条目 "dist" 表示把构建目录整体作为游戏根；"dist/xxx" 保留其相对路径
    const rel = item === 'dist' ? '' : item;
    copy(src, path.join(dest, rel));
  }

  if (!fs.existsSync(path.join(dest, 'index.html'))) {
    fail(`${dirName}: 产物里没有 index.html，检查 meta.json 的 copy 配置`);
  }

  return {
    slug,
    name: meta.name,
    subtitle: meta.subtitle ?? '',
    description: meta.description ?? '',
    tags: meta.tags ?? [],
    controls: meta.controls ?? '',
    author: meta.author ?? '',
    status: meta.status ?? '可玩',
    version: meta.version ?? '',
    order: Number(meta.order ?? 999),
    accent: meta.accent ?? '#5ce1b0',
    cover: `games/${slug}/${meta.cover ?? 'cover.svg'}`,
    url: `games/${slug}/`,
  };
}

// 1. 铺开门户文件（完整构建时先清空产物；--skip-games 保留已构建的游戏）
fs.mkdirSync(OUT, { recursive: true });
if (!skipGames) {
  for (const item of fs.readdirSync(OUT)) {
    if (item === 'games' || item === 'games.json') rmrf(path.join(OUT, item));
  }
}
for (const item of PORTAL_FILES) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) fail(`缺少门户文件：${item}`);
  copy(src, path.join(OUT, item));
}
log('门户文件已就位');

// 2. 逐个构建游戏
const games = [];
if (!skipGames) {
  const entries = fs
    .readdirSync(LIB, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  for (const dirName of entries) {
    const game = buildGame(dirName);
    if (game) games.push(game);
  }

  games.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-CN'));

  fs.writeFileSync(
    path.join(OUT, 'games.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), count: games.length, games }, null, 2),
    'utf8'
  );
  log(`完成：${games.length} 个游戏 → ${path.relative(ROOT, OUT)}/`);
} else {
  log('已跳过游戏构建，沿用 _site/games 与 _site/games.json');
}
