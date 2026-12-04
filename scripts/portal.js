// 门户逻辑：读取 games.json → 渲染卡片 / 筛选 / 详情 / 内嵌播放
const state = {
  games: [],
  tag: 'all',
  query: '',
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const grid = $('#gameGrid');
const filters = $('#filters');
const searchInput = $('#search');
const empty = $('#empty');
const librarySub = $('#librarySub');
const detail = $('#detail');
const player = $('#player');
const frame = $('#playerFrame');
const loader = $('#playerLoader');

const esc = (str = '') =>
  String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PLAY_ICON =
  '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';

/* ---------- 主题 ---------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('agl:theme', theme);
}

(function initTheme() {
  const saved = localStorage.getItem('agl:theme');
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
  applyTheme(saved ?? (prefersLight ? 'light' : 'dark'));
})();

$('#themeToggle').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});

/* ---------- 顶栏滚动状态 ---------- */

const topbar = $('.topbar');
const onScroll = () => topbar.classList.toggle('scrolled', window.scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ---------- 渲染 ---------- */

function renderFilters() {
  const tags = [...new Set(state.games.flatMap((g) => g.tags))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const items = [{ key: 'all', label: '全部' }, ...tags.map((t) => ({ key: t, label: t }))];
  filters.innerHTML = items
    .map(
      (item) =>
        `<button class="chip" type="button" data-tag="${esc(item.key)}" aria-pressed="${
          state.tag === item.key
        }">${esc(item.label)}</button>`
    )
    .join('');
}

function matches(game) {
  if (state.tag !== 'all' && !game.tags.includes(state.tag)) return false;
  const q = state.query.trim().toLowerCase();
  if (!q) return true;
  return [game.name, game.subtitle, game.description, ...game.tags].join(' ').toLowerCase().includes(q);
}

function cardHTML(game, index) {
  const delay = Math.min(index, 6) * 55;
  return `
    <article class="card" style="--accent:${esc(game.accent)};animation-delay:${delay}ms">
      <div class="card-media">
        <span class="card-badge">${esc(game.status)}</span>
        <img src="${esc(game.cover)}" alt="${esc(game.name)} 封面" loading="lazy" decoding="async" width="1200" height="750">
      </div>
      <div class="card-body">
        <h3 class="card-title">${esc(game.name)}${game.subtitle ? ` <span>${esc(game.subtitle)}</span>` : ''}</h3>
        <p class="card-desc">${esc(game.description)}</p>
        <div class="tags">${game.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        <div class="card-foot">
          <span class="card-ver">v${esc(game.version || '0.0.0')}</span>
          <button class="card-more" type="button" data-detail="${esc(game.slug)}">详情</button>
          <button class="play-btn" type="button" data-play="${esc(game.slug)}">${PLAY_ICON}开始游戏</button>
        </div>
      </div>
    </article>`;
}

function renderGrid() {
  const list = state.games.filter(matches);
  grid.innerHTML = list.map(cardHTML).join('');
  empty.hidden = list.length > 0;
  librarySub.textContent = list.length
    ? `共 ${list.length} 款可玩 · 数据来自 games.json`
    : '没有匹配结果';
}

function renderHeroStats() {
  const tags = new Set(state.games.flatMap((g) => g.tags));
  const values = [$('#heroStats').querySelectorAll('dd')[0], $('#heroStats').querySelectorAll('dd')[1]];
  if (values[0]) values[0].textContent = String(state.games.length);
  if (values[1]) values[1].textContent = String(tags.size || '—');
}

/* ---------- 详情 ---------- */

function openDetail(slug) {
  const game = state.games.find((g) => g.slug === slug);
  if (!game) return;

  $('#detailCover').src = game.cover;
  $('#detailCover').alt = `${game.name} 封面`;
  $('#detailStatus').textContent = game.status;
  $('#detailTitle').textContent = game.name;
  $('#detailSub').textContent = game.subtitle || '';
  $('#detailDesc').textContent = game.description;
  $('#detailControls').textContent = game.controls || '查看游戏内提示。';
  $('#detailTags').innerHTML = game.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  $('#detailOpenTab').href = game.url;

  const playBtn = $('#detailPlay');
  playBtn.onclick = () => {
    detail.close();
    openPlayer(game);
  };

  detail.showModal();
}

$('#detailClose').addEventListener('click', () => detail.close());
detail.addEventListener('click', (e) => {
  if (e.target === detail) detail.close();
});

/* ---------- 播放器 ---------- */

let lastFocused = null;

function openPlayer(game) {
  lastFocused = document.activeElement;
  $('#playerTitle').textContent = game.name;
  $('#playerNewTab').href = game.url;
  loader.classList.remove('done');
  frame.src = game.url;
  player.hidden = false;
  document.body.classList.add('locked');
  $('#playerClose').focus();
  history.replaceState(null, '', `#play=${game.slug}`);
}

function closePlayer() {
  player.hidden = true;
  frame.src = 'about:blank';
  document.body.classList.remove('locked');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  history.replaceState(null, '', window.location.pathname + window.location.search);
  lastFocused?.focus?.();
}

frame.addEventListener('load', () => {
  if (frame.src !== 'about:blank') loader.classList.add('done');
});

$('#playerClose').addEventListener('click', closePlayer);

$('#playerFullscreen').addEventListener('click', () => {
  const stage = $('.player-stage');
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else {
    stage.requestFullscreen?.().catch(() => {});
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !player.hidden) closePlayer();
});

/* ---------- 事件委托 ---------- */

grid.addEventListener('click', (e) => {
  const play = e.target.closest('[data-play]');
  if (play) {
    const game = state.games.find((g) => g.slug === play.dataset.play);
    if (game) openPlayer(game);
    return;
  }
  const more = e.target.closest('[data-detail]');
  if (more) openDetail(more.dataset.detail);
});

filters.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-tag]');
  if (!chip) return;
  state.tag = chip.dataset.tag;
  $$('.chip', filters).forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
  renderGrid();
});

let searchTimer;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = searchInput.value;
    renderGrid();
  }, 120);
});

$('#resetFilters').addEventListener('click', () => {
  state.tag = 'all';
  state.query = '';
  searchInput.value = '';
  $$('.chip', filters).forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.tag === 'all')));
  renderGrid();
});

/* ---------- 启动 ---------- */

async function boot() {
  try {
    const res = await fetch('games.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.games = (data.games ?? []).map((g) => ({ ...g, cover: g.cover ?? `games/${g.slug}/cover.svg` }));
  } catch (err) {
    console.error('[portal] 读取 games.json 失败', err);
    grid.innerHTML = '';
    librarySub.textContent = '游戏清单读取失败';
    empty.hidden = false;
    empty.innerHTML =
      '暂时无法读取游戏清单。<br><span class="tag">' +
      esc(err.message) +
      '</span><br><br>若在本地预览，请先运行 <code>node scripts/build.mjs</code>。';
    return;
  }

  renderFilters();
  renderGrid();
  renderHeroStats();

  $('#year').textContent = String(new Date().getFullYear());

  // 支持直接分享 #play=slug
  const slug = new URLSearchParams(window.location.hash.slice(1)).get('play');
  if (slug) {
    const game = state.games.find((g) => g.slug === slug);
    if (game) openPlayer(game);
  }
}

boot();
