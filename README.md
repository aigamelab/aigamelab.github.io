# AI Game Lab

浏览器即开即玩的 AI 游戏库，托管在 GitHub Pages：<https://aigamelab.github.io/>

本仓库同时承担两个职责：**门户站点**（仓库根目录）和**游戏库**（`gamelibrary/`）。新增游戏只需放进 `gamelibrary/` 并补一份 `meta.json`，推送后由 GitHub Actions 自动构建并上线。

---

## 目录结构

```
.
├── index.html                 门户页面
├── styles/main.css            门户样式（暗色为默认，可切换明暗）
├── scripts/
│   ├── portal.js              门户逻辑：读取 games.json、渲染、筛选、内嵌播放
│   ├── build.mjs              统一构建：组装 _site/
│   └── serve.mjs              本地静态预览（模拟 Pages 子路径）
├── assets/favicon.svg
├── gamelibrary/
│   ├── HomeEarth/             Vite + TypeScript + Three.js
│   │   ├── meta.json          门户注册信息
│   │   ├── cover.svg          封面（1200×750）
│   │   └── dist/              构建产物（不入库）
│   └── WeaponMaster/          原生 Canvas + 自写 CommonJS 打包
│       ├── meta.json
│       ├── cover.svg
│       ├── index.html
│       ├── build-web.js       把 js/ 打包成 dist/web-bundle.js
│       └── dist/              构建产物（不入库）
├── .github/workflows/deploy.yml
└── package.json               仅用于 npm scripts，无运行时依赖
```

`_site/` 是构建产物目录，不入库。

---

## 本地开发

```bash
npm run build     # 完整构建：门户 + 全部游戏 → _site/
npm run dev       # 只刷门户，复用已有游戏产物，然后启动 http://localhost:4321
npm run serve     # 仅启动静态服务（需先构建过）
```

单独验证某个游戏时，直接访问 `http://localhost:4321/games/<slug>/`。

> 本地预览必须经由 `scripts/serve.mjs`（或任意静态服务器），不要用 `file://` 打开 `_site/index.html`——`fetch('games.json')` 在 `file://` 下会被浏览器拦截。

---

## 新增一个游戏

### 1. 放入游戏目录

游戏放在 `gamelibrary/<目录名>/`。目录名只用于区分，最终 URL 由 `meta.json` 里的 `name` 生成。

### 2. 写 `meta.json`

```json
{
  "name": "游戏名称",
  "subtitle": "ROMANIZED TITLE",
  "description": "一到三句话的介绍，会显示在卡片上。",
  "tags": ["类型1", "类型2"],
  "controls": "操作说明，显示在详情弹窗里。",
  "author": "AI Game Lab",
  "status": "可玩",
  "version": "0.1.0",
  "order": 3,
  "accent": "#6aa8ff",
  "cover": "cover.svg",
  "build": { "kind": "npm" },
  "copy": ["dist", "cover.svg"]
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `name` | 是 | 显示名，同时用于生成 URL slug（中文会被转成目录名的小写形式） |
| `slug` | 否 | 显式指定 URL 片段，省略时由 `name` 推导 |
| `description` / `tags` / `controls` | 建议 | 卡片与详情弹窗内容 |
| `order` | 否 | 排序，小的在前，默认 999 |
| `accent` | 否 | 卡片主题色，十六进制 |
| `cover` | 否 | 相对游戏目录的封面图，默认 `cover.svg` |
| `build` | 是 | `{ "kind": "npm" }` 或 `{ "kind": "node-script", "script": "build-web.js" }` 或 `{ "kind": "static" }` |
| `copy` | 是 | 构建后要拷进产物的条目，相对游戏目录 |

### 3. 构建方式（`build.kind`）

- **`npm`** — 有 `package.json` 且定义了 `build` 脚本。构建脚本会在缺 `node_modules` 时自动 `npm ci`，再 `npm run build`。产物目录默认为 `dist`。
- **`node-script`** — 自己跑一个 Node 脚本生成产物（如 `build-web.js`）。
- **`static`** — 无需构建，直接拷 `copy` 里列的文件。

### 4. 关于 `copy` 的路径规则

- `"dist"` —— 把 `dist/` 的内容映射到游戏 URL 根目录（`games/<slug>/index.html`）。
- `"dist/xxx.js"` —— 保留相对路径，即 `games/<slug>/dist/xxx.js`。
- 其它（`cover.svg`、`index.html` 等）—— 按原相对路径拷贝。

**产物根目录必须存在 `index.html`**，否则构建会直接报错。

### 5. 路径要求

GitHub Pages 会把站点部署在 `https://aigamelab.github.io/`，游戏位于 `/games/<slug>/` 子路径下。因此游戏产物里的资源引用必须是**相对路径**：

- Vite 项目设置 `base: './'`（HomeEarth 已配置）。
- 不要用 `/xxx.js` 这类以斜杠开头的绝对路径。
- 如需硬编码跳转，用 `./` 或相对路径。

---

## 技术栈评估

现有两款游戏都能零改造上 Pages，但各自约束不同：

| 游戏 | 技术栈 | 适配性 | 注意点 |
| --- | --- | --- | --- |
| 小小家园 | Vite + TypeScript + Three.js | 完全适配 | 需 `base: './'`；Three.js 打包后约 600 KB，首屏可接受 |
| 武器大师 | 原生 JS + Canvas 2D，自写 CommonJS 打包 | 完全适配 | CommonJS 脚本要求仓库根 `package.json` **不能**有 `"type": "module"`，否则 `node build-web.js` 会失败 |

后续新游戏只要满足「纯静态 + 相对路径 + 产物含 `index.html`」，都无需改动门户代码。

若某款游戏必须依赖 Node 服务端、WebSocket 或跨域请求，则不适合直接放 GitHub Pages，需要单独部署后端后再以 iframe 方式接入。

---

## 部署

推送到 `main` 即触发 `.github/workflows/deploy.yml`：

1. `node scripts/build.mjs` 构建门户与全部游戏；
2. 上传 `_site/` 为 Pages 产物；
3. 部署到 GitHub Pages。

首次使用需在仓库 **Settings → Pages → Build and deployment** 中把 Source 设为 **GitHub Actions**。

---

## 常见问题

**构建报「产物里没有 index.html」** —— 检查 `copy` 是否包含产物目录，或构建脚本是否真的产出到 `dist/`。

**游戏页面空白、资源 404** —— 多半是产物里用了绝对路径，改为相对路径或配置正确的 `base`。

**门户显示「游戏清单读取失败」** —— `games.json` 不存在。运行 `npm run build`，并确保是通过 HTTP 而非 `file://` 访问。

**新增游戏没出现在门户** —— 该目录缺少 `meta.json`，构建日志里会打印「跳过 xxx」。
