/**
 * Assassin Lines — 微信小游戏入口
 * 双摇杆控制 + 大地图摄像机系统
 */



const { perfNow, roundRect, roundRectBottom } = require('./js/utils');
const { PARTICLE_CONFIG, BrownianParticle, ExplosionManager, spatialHash } = require('./js/particles');
const { PLAYER_CONFIG, Player } = require('./js/player');
const { GameManager, GAME_CONFIG, ObstacleManager, Finisher } = require('./js/gameManager');
const { ENEMY_TIERS, Enemy } = require('./js/enemy');
const { Menu, Settings, ScoreManager, DIFFICULTY_MULTIPLIERS, NicknameManager } = require('./js/menu');
const SFX = require('./js/sfx');
const { TEXTS } = require('./js/i18n');
const { CharacterManager } = require('./js/characters');
const { AchievementManager } = require('./js/achievements');
const { SkinManager } = require('./js/skins');
const { SoulManager } = require('./js/souls');
const Combat = require('./js/combat');
const { DartManager } = require('./js/darts');
const { BulletManager } = require('./js/bullets');
const AdManager = require('./js/adManager');

// ========== AutoBot（自动玩家 AI，仅调试用） ==========
// Bot 配置开关（集中管理）：
//   _autoBotEnabled  - 是否启用 Bot（true=Bot 自动玩；false=手动操作）
//   _autoBotLoopOnClear - 通关（击败命运 Boss）后是否自动回到第 1 关（true=循环跑分；false=停在通关状态）
// 运行时切换：
//   在 Console 执行 AutoBot.enable() / AutoBot.disable() 可热切换（见 autobot/index.js）
const AutoBot = { reset:function(){}, tickHooks:function(){}, tick:function(){}, renderDebug:function(){}, enable:function(){}, disable:function(){}, setDebug:function(){} };
let _autoBotEnabled    = false;   // 默认关闭 Bot（改为 true 可激活自动游玩）
let _autoBotLoopOnClear = true;   // 通关后自动重启下一局（刷纪录/烧测试用）


// ========== Canvas（横屏 + 高 DPI 适配，支持旋转重算） ==========
// 全局错误捕获
if (typeof wx !== 'undefined' && wx.onError) {
  wx.onError(function(error) {
    console.error('[GLOBAL ERROR]', error);
  });
}

// 未处理的 Promise 拒绝：广告 SDK 在开发者工具模拟器中可能抛出内部错误，
// 例如 "updateTextView:fail xxx not found"（数字是动态视图 id，真机一般不复现）。
// 这里只降级为 warn 避免干扰调试，其他未处理拒绝仍按 error 记录。
if (typeof wx !== 'undefined' && wx.onUnhandledRejection) {
  wx.onUnhandledRejection(function (res) {
    try {
      var reason = res && res.reason;
      var msg = (reason && (reason.errMsg || reason.message)) || String(reason || '');
      if (msg.indexOf('updateTextView:fail') >= 0) {
        console.warn('[ad-sdk] 开发者工具广告组件噪音（可忽略）:', msg);
        return;
      }
      console.error('[UNHANDLED REJECTION]', reason);
    } catch (e) {
      console.error('[UNHANDLED REJECTION]', res);
    }
  });
}

const canvas = wx.createCanvas();

const ctx = canvas.getContext('2d');

// 立即绘制测试画面，确认 canvas 可绘制
try {
  if (ctx && canvas.width > 0 && canvas.height > 0) {
    // 保存当前状态
    ctx.save();
    // 重置变换，使用物理像素
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // 绿色背景
    ctx.fillStyle = '#00FF00';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // 红色文字
    ctx.fillStyle = '#FF0000';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CANVAS TEST', canvas.width / 2, canvas.height / 2);
    ctx.restore();

  } else {

  }
  } catch (err) {

  }

// 定时测试绘制，确保 canvas 始终可见（调试用）
setTimeout(function canvasKeepAlive() {
  try {
    if (ctx && canvas && canvas.width > 0 && canvas.height > 0) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // 在右下角绘制一个小蓝点
      ctx.fillStyle = '#0000FF';
      ctx.fillRect(canvas.width - 20, canvas.height - 20, 10, 10);
      // 添加时间戳
      ctx.fillStyle = '#000000';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('' + Date.now() % 10000, canvas.width - 5, canvas.height - 5);
      ctx.restore();

    }
  } catch (err) {

  }
  // 每500ms重绘一次
  setTimeout(canvasKeepAlive, 500);
}, 500);



// ========== 云托管 callContainer 封装 ==========
// 使用微信云托管内网调用，自动携带用户身份（wx-openid 请求头），无需 wx.login
var _CLOUD_ENV     = 'prod-d9g23yeot4b892c50';
var _CLOUD_SERVICE = 'express-sh8w';







/**
 * 云托管 POST 请求封装
 * @param {string}   path       接口路径，如 '/api/submitScore'
 * @param {object}   data       请求体
 * @param {function} onSuccess  成功回调 (result)
 * @param {function} onFail     失败回调 (err)
 */
function _cloudPost(path, data, onSuccess, onFail) {
  wx.cloud.callContainer({
    config:  { env: _CLOUD_ENV },
    path:    path,
    method:  'POST',
    header:  {
      'X-WX-SERVICE': _CLOUD_SERVICE,
      'content-type': 'application/json',
    },
    data: data || {},
    success: function(res) {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (typeof onSuccess === 'function') onSuccess(res.data);
      } else {
        console.warn('[Cloud] HTTP', res.statusCode, path);
        if (typeof onFail === 'function') onFail({ statusCode: res.statusCode });
      }
    },
    fail: function(err) {
      console.warn('[Cloud] callContainer error', path, err);
      if (typeof onFail === 'function') onFail(err);
    },
  });
}

// ── 初始化云开发环境（callContainer 必须先 init）──

wx.cloud.init({ env: _CLOUD_ENV });


// ── 暴露给 menu.js 等模块使用 ──
if (typeof GameGlobal !== 'undefined') {
  GameGlobal._cloudPost = _cloudPost;
  // 暴露旋转标志和主画布，供 menu.js 贴 sharedCanvas 时使用
  Object.defineProperty(GameGlobal, '_needManualRotate', { get: function() { return _needManualRotate; }, configurable: true });
  GameGlobal._mainCanvas = canvas;
  // 供 menu.js 触发带白屏遮罩的分享（菜单内免费分享）
  GameGlobal._triggerMenuShare = function(itemId, onSuccess) {
    _waitingForMenuShare = true;
    _menuShareCallback   = onSuccess || null;
    // 与 _shareGameResult 相同的异步截图模式：先截图，在回调内设遮罩+白屏再弹分享
    _captureShareImage(function(imageUrl) {
      _shareReviveMask = true;
      try { _applyBaseTransform(); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, VW, VH); } catch(_e2) {}
      wx.shareAppMessage({
        title: '刺客线条 — 来挑战我的纪录！',
        imageUrl: imageUrl || '',
        path: 'game.js?freeItem=' + itemId,   // 让点开分享的朋友也能领一个
      });
    });
  };
} else {
  try { (function() { this._cloudPost = _cloudPost; }).call(typeof globalThis !== 'undefined' ? globalThis : this); } catch (_e) {}
}


// 布局变量（旋转后会重新计算）
let DPR = 2;
let VW = 0, VH = 0;            // 视口逻辑尺寸（始终是横屏：宽>高）

// ★ 固定地图尺寸（所有设备统一，解决不同分辨率下坐标不一致的问题）
// 以主流手机横屏分辨率 812×375 为基准，3×3 格地图 → 2436×1125
// iPad/大屏设备只是视口更大，能看到更多区域，但地图坐标系统一
const MW = 2436;
const MH = 1125;
let SAFE_LEFT = 0, SAFE_RIGHT = 0, SAFE_TOP = 0, SAFE_BOTTOM = 0;

// ========== Boss 击中反馈：屏幕空间效果 ==========
let _bossHitFlashTime = 0;           // A2: 全屏白色冲击闪时间戳
let _bossPhaseFlash = null;          // C2: { startTime, phase, phaseName }
let _bossDefeatFlash = null;         // Boss破敌：全屏辉光 { startTime, r, g, b }
// 新框架反馈：打断/破防/处决/读条提示
let _bossInterruptFlash = null;      // { startTime, archetype }
let _bossBreakFlash     = null;      // { startTime }
let _bossPhaseStallFlash = null;     // { startTime, durationMs } 阶段硬直金色全屏闪 + 持续边框脉动
let _playerHitFlashTime = -9999;     // 受击红边时间戳
const _timeStopFreezePulses = [];     // 时停者 passive 蓝色扩散圆环 [{ startTime, x, y, radius }]
let _bossExecuteFlash   = null;      // { startTime, x, y }
let _bossCastBanner     = null;      // { startTime, bossName, durationMs }
let _bossRageFlash      = null;      // { startTime, bossName, x, y } 方向 A：怒气爆发红闪
let _bossVirtueFlash    = null;      // { startTime, bossName, x, y } 方向 A：虚弱窗口提示
let _waveBuffAnnounce   = null;      // { name, desc, startTime } 随机Buff飘字
// 方案 2：Boss 碎裂光点收束 —— 替代"全屏辉光 + 胜利文字"
// 每个光点从 Boss 死亡位置飞向玩家当时位置，贝塞尔曲线 + 拖尾，到达时消散
const _bossSoulShards = [];          // [{ sx, sy, ex, ey, cx, cy, startTime, arriveTime, size, color, arrived }]
let _bossSoulRingPulse = null;       // { startTime, x, y, color } Boss 死位置残留圆环脉冲
let _shareCardShown = false;         // 是否正在显示分享卡片弹窗
let _shareCardDismissed = false;     // 本局 gameover 是否已关闭过分享卡片
let _shareCardCancelBtn = null;      // 取消按钮区域 {x,y,w,h}
let _shareCardShareBtn  = null;      // 分享按钮区域 {x,y,w,h}
let _shareCardGenerating = false;    // 正在生成分享图片
let _gameReady = false;         // 游戏是否已完成初始化（横屏就绪后才为 true）
let _needManualRotate = false;  // 系统物理屏幕还是竖屏时，需要手动旋转 canvas
let _physicalW = 0, _physicalH = 0; // 系统实际的 screenWidth/screenHeight



/**
 * 将触摸坐标（系统坐标系）转换到游戏逻辑坐标系。
 * 当 _needManualRotate 为 true 时，系统触摸坐标是竖屏的，需要旋转映射。
 */
function _transformTouch(tx, ty) {
  if (_needManualRotate) {
    // 竖屏系统坐标 (tx, ty) → 横屏逻辑坐标
    // 旋转方式：顺时针 90°，即 canvas 向右旋转
    // 竖屏 (0,0) 在左上角，横屏 (0,0) 也在左上角（刘海侧）
    // 映射：logicalX = ty, logicalY = physicalW - tx
    return { x: ty, y: _physicalW - tx };
  }
  return { x: tx, y: ty };
}



/** 从系统信息重新计算所有布局尺寸 */
function recalcLayout() {
  try {

    const info = wx.getSystemInfoSync();
    DPR = info.pixelRatio || 2;
    const sw = info.screenWidth;
    const sh = info.screenHeight;
    _physicalW = sw;
    _physicalH = sh;
    const isPortraitData = sw < sh;  // 系统返回的是竖屏数据？
    _needManualRotate = isPortraitData; // 竖屏数据 → 需要手动旋转
    VW = Math.max(sw, sh);        // 横屏宽
    VH = Math.min(sw, sh);        // 横屏高
    // ★ MW/MH 现在是全局常量，不再随设备分辨率变化
    // 确保视口不超过地图尺寸（超大屏幕保护）
    if (VW > MW) VW = MW;
    if (VH > MH) VH = MH;

    // 安全区域 — 横屏坐标系映射
    // 微信小游戏 safeArea 坐标系可能是竖屏的（sw < sh），需要转换到横屏
    const sa = info.safeArea;
    if (sa) {
      if (isPortraitData) {
        // 系统给的是竖屏坐标，需要转换到横屏坐标系
        // 竖屏 → 横屏映射：
        //   竖屏 top（刘海）   → 横屏 left
        //   竖屏 bottom 间距   → 横屏 right
        //   竖屏 left 间距     → 横屏 bottom（右手握持侧）
        //   竖屏 right 间距    → 横屏 top
        SAFE_LEFT = sa.top;
        SAFE_RIGHT = Math.max(0, sh - sa.bottom);
        SAFE_TOP = Math.max(0, sa.left);
        SAFE_BOTTOM = Math.max(0, sw - sa.right);
      } else {
        // 系统已经返回横屏坐标
        SAFE_LEFT = sa.left;
        SAFE_RIGHT = Math.max(0, sw - sa.right);
        SAFE_TOP = sa.top;
        SAFE_BOTTOM = Math.max(0, sh - sa.bottom);
      }

      // 安全区域合理性校验：每个边距不应超过对应边长的 15%
      // 超出说明 safeArea 坐标系与 sw/sh 不匹配，回退为 0
      const maxSafeX = VW * 0.15;
      const maxSafeY = VH * 0.15;
      if (SAFE_LEFT > maxSafeX) SAFE_LEFT = 0;
      if (SAFE_RIGHT > maxSafeX) SAFE_RIGHT = 0;
      if (SAFE_TOP > maxSafeY) SAFE_TOP = 0;
      if (SAFE_BOTTOM > maxSafeY) SAFE_BOTTOM = 0;
    } else {
      SAFE_LEFT = 0; SAFE_RIGHT = 0; SAFE_TOP = 0; SAFE_BOTTOM = 0;
    }

    console.log('[Layout] sw=' + sw + ' sh=' + sh + ' isPortrait=' + isPortraitData + ' manualRotate=' + _needManualRotate +
      ' VW=' + VW + ' VH=' + VH + ' MW=' + MW + ' MH=' + MH +
      ' SAFE L=' + SAFE_LEFT + ' R=' + SAFE_RIGHT + ' T=' + SAFE_TOP + ' B=' + SAFE_BOTTOM +
      (sa ? (' safeArea={l:' + sa.left + ',t:' + sa.top + ',r:' + sa.right + ',b:' + sa.bottom + '}') : ' safeArea=null'));

    // 更新 canvas 物理分辨率
    // 当需要手动旋转时，canvas 物理尺寸按竖屏设置（与屏幕物理方向一致）
    if (_needManualRotate) {
      canvas.width = VH * DPR;   // 竖屏：物理宽 = 逻辑高（短边）
      canvas.height = VW * DPR;  // 竖屏：物理高 = 逻辑宽（长边）
    } else {
      canvas.width = VW * DPR;
      canvas.height = VH * DPR;
    }


    // 摄像机和摇杆可能尚未初始化（首次调用在后面）
    if (typeof camera !== 'undefined') {
      camera.safeMarginX = Math.max(VW * 0.18, 260);
      camera.safeMarginY = Math.min(Math.max(VH * 0.18, 120), VH * 0.44);
    }
    if (typeof _recalcJoystickPos === 'function') {
      _recalcJoystickPos();
    }
  } catch (err) {
    console.error('[ERROR] recalcLayout failed:', err && err.message || err);
    console.error(err && err.stack || '(no stack)');
    // 设置默认值，避免后续崩溃
    VW = VW || 400;
    VH = VH || 300;
    DPR = DPR || 2;
    _needManualRotate = false;
    try {
      canvas.width = VW * DPR;
      canvas.height = VH * DPR;
    } catch (e) {}
  }
}


/**
 * 设置 canvas 的基础变换（DPR 缩放 + 手动旋转）。
 * 调用后，绑定坐标系为逻辑横屏坐标（0,0 在左上，VW×VH）。
 */
function _applyBaseTransform() {

  if (_needManualRotate) {
    // canvas 物理像素是竖屏的 (VH*DPR × VW*DPR)
    // 需要顺时针旋转 90°：先平转到右上角，再旋转
    const translateX = (VH || 300) * DPR;

    ctx.setTransform(0, DPR, -DPR, 0, translateX, 0);
  } else {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
}



/**
 * 强制设置为横屏，完成后执行回调启动游戏。
 * 无论用户进入时是横屏还是竖屏，都先切到横屏再初始化。
 * 有手动旋转兜底，即使 setDeviceOrientation 不生效也能正确显示。
 */
function _ensureLandscapeAndStart() {
  try {
    // 先计算布局（如果竖屏，_needManualRotate 会被设置为 true）
    recalcLayout();

    // 绘制加载画面（浅色背景 + 深色文字），避免进入时白屏/闪烁
    _applyBaseTransform();
    ctx.fillStyle = '#FAFAFA';
    const drawWidth = VW || 400;
    const drawHeight = VH || 300;

    ctx.fillRect(0, 0, drawWidth, drawHeight);
    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = '#757575';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Loading...', drawWidth / 2, drawHeight / 2); // TEXTS.common.loading

    function _doStart() {
      // 重新计算布局（setDeviceOrientation 成功后可能已经是横屏了）
      recalcLayout();
      _initGame();
    }

    // 添加超时保障，防止 wx.setDeviceOrientation 回调不执行
    var orientationTimeout = setTimeout(function() {
      console.warn('[Orientation] 强制横屏超时，直接启动游戏');
      _doStart();
    }, 3000);

    // 尝试用 wx.setDeviceOrientation 强制切横屏（基础库 >= 2.26.0）
    if (typeof wx.setDeviceOrientation === 'function') {
      wx.setDeviceOrientation({
        value: 'landscape',
        success: function () {
          clearTimeout(orientationTimeout);
          // 切换成功，等一帧让系统完成旋转再启动
          setTimeout(_doStart, 50);
        },
        fail: function () {
          clearTimeout(orientationTimeout);
          // 切换失败，使用手动旋转兜底，直接启动
          _doStart();
        }
      });
    } else {
      clearTimeout(orientationTimeout);
      // 低版本基础库不支持该 API，使用手动旋转兜底
      _doStart();
    }
  } catch (err) {
    console.error('[ERROR] _ensureLandscapeAndStart failed:', err && err.message || err);
    console.error(err && err.stack || '(no stack)');
    // 紧急回退：直接尝试启动游戏
    try {
      recalcLayout();
      _initGame();
    } catch (err2) {
      console.error('[ERROR] Fallback also failed:', err2);
    }
  }
}


// 不在此处调用 recalcLayout()，改为通过 _ensureLandscapeAndStart() 延迟初始化

// ========== 摄像机系统 ==========
const camera = {
  x: 0, y: 0,            // 摄像机左上角在地图中的位置
  // 安全区域：玩家在屏幕中心多大范围内活动不会触发滚动
  // 安全区域为屏幕尺寸的 18%（即中心 36% 区域为安全区），减小死区避免屏外敌人猝不及防
  safeMarginX: Math.max(VW * 0.18, 260),  // 不小于 Tier-5 碰撞距离(242) + 18px 缓冲，防止大体积敌人超出视口
  safeMarginY: Math.min(Math.max(VH * 0.18, 120), VH * 0.44),  // 最小120px；但不超过VH*44%，防止上下边界颠倒
  // 平滑跟随速度（0.6：滞后约 3px，手感紧跟无拉扯）
  smoothing: 0.6,
  // 目标位置
  targetX: 0, targetY: 0,

  // ---- 屏幕震动 ----
  shakeOffsetX: 0, shakeOffsetY: 0,
  shakeIntensity: 0,       // 当前震动强度
  shakeDuration: 0,        // 总持续时间 ms
  shakeStartTime: 0,       // 震动开始时间
  shakeDecay: 0.92,        // 每帧衰减系数

  /** 触发屏幕震动 */
  shake(intensity, duration) {
    // 如果新震动更强，覆盖；否则叠加一部分
    if (intensity > this.shakeIntensity * 0.5) {
      this.shakeIntensity = Math.min(intensity + this.shakeIntensity * 0.3, intensity * 1.5);
      this.shakeDuration = duration;
      this.shakeStartTime = perfNow();
    }
  },

  /** 更新震动偏移 */
  _updateShake() {
    if (this.shakeIntensity < 0.3) {
      this.shakeOffsetX = 0; this.shakeOffsetY = 0;
      this.shakeIntensity = 0;
      return;
    }
    const now = perfNow();
    const elapsed = now - this.shakeStartTime;
    if (elapsed > this.shakeDuration) {
      this.shakeIntensity *= this.shakeDecay;
    }
    // 随机方向震动
    const angle = Math.random() * Math.PI * 2;
    this.shakeOffsetX = Math.cos(angle) * this.shakeIntensity;
    this.shakeOffsetY = Math.sin(angle) * this.shakeIntensity;
    this.shakeIntensity *= this.shakeDecay;
  },

  // ---- 瞬移过渡状态（方案 A：瞬移期间用预测落点 + 低 smoothing） ----
  _postTpFrames: 0,
  _prevTeleporting: false,

  /** 根据玩家世界坐标更新摄像机
   * @param {number} playerX
   * @param {number} playerY
   * @param {object} [opts] { overrideX, overrideY, overrideSmoothing }
   *   用于瞬移期间传入预测落点让镜头从瞬移开始就朝目标滑，避免"拽镜头"感
   */
  follow(playerX, playerY, opts) {
    opts = opts || {};
    const fx = (opts.overrideX != null) ? opts.overrideX : playerX;
    const fy = (opts.overrideY != null) ? opts.overrideY : playerY;
    const smooth = (opts.overrideSmoothing != null) ? opts.overrideSmoothing : this.smoothing;
    // 玩家在屏幕上的位置
    const screenX = fx - this.x;
    const screenY = fy - this.y;

    // 安全边界
    const leftBound = this.safeMarginX;
    const rightBound = VW - this.safeMarginX;
    const topBound = this.safeMarginY;
    const bottomBound = VH - this.safeMarginY;

    // 玩家在安全区外：更新目标位置；玩家在安全区内：目标锁定为当前位置（摄像机不漂移）
    if (screenX < leftBound) {
      this.targetX = fx - leftBound;
    } else if (screenX > rightBound) {
      this.targetX = fx - rightBound;
    } else {
      this.targetX = this.x;  // 安全区内：目标=当前位置，lerp 结果为 0
    }
    if (screenY < topBound) {
      this.targetY = fy - topBound;
    } else if (screenY > bottomBound) {
      this.targetY = fy - bottomBound;
    } else {
      this.targetY = this.y;  // 安全区内：目标=当前位置，lerp 结果为 0
    }

    // 限制目标不超出地图边界
    this.targetX = Math.max(0, Math.min(MW - VW, this.targetX));
    this.targetY = Math.max(0, Math.min(MH - VH, this.targetY));

    // 平滑插值：smoothing=0.6（普通）或 opts.overrideSmoothing（瞬移时 0.18）
    this.x += (this.targetX - this.x) * smooth;
    this.y += (this.targetY - this.y) * smooth;

    // 限制最终位置
    this.x = Math.max(0, Math.min(MW - VW, this.x));
    this.y = Math.max(0, Math.min(MH - VH, this.y));

    // 更新震动
    this._updateShake();
  },

  /** 获取带震动的摄像机偏移 */
  getRenderX() { return this.x + this.shakeOffsetX; },
  getRenderY() { return this.y + this.shakeOffsetY; },

  /** 重置到指定世界坐标的居中位置 */
  centerOn(worldX, worldY) {
    this.x = worldX - VW / 2;
    this.y = worldY - VH / 2;
    this.x = Math.max(0, Math.min(MW - VW, this.x));
    this.y = Math.max(0, Math.min(MH - VH, this.y));
    this.targetX = this.x;
    this.targetY = this.y;
    this.shakeIntensity = 0; this.shakeOffsetX = 0; this.shakeOffsetY = 0;
  }
};


// ========== 双摇杆配置 ==========
const JOY_R = 50;       // 底盘半径
const KNOB_R = 22;      // 旋钮半径
const DEAD_ZONE = 8;
let L_CX = 0, L_CY = 0;  // 左摇杆中心
let R_CX = 0, R_CY = 0;  // 右摇杆中心

function _recalcJoystickPos() {
  L_CX = 90 + SAFE_LEFT;
  L_CY = VH - 90 - SAFE_BOTTOM;
  R_CX = VW - 90 - SAFE_RIGHT;
  R_CY = VH - 90 - SAFE_BOTTOM;
  console.log('[Joystick] L=(' + L_CX + ',' + L_CY + ') R=(' + R_CX + ',' + R_CY + ') VW=' + VW + ' VH=' + VH);
}

// 注意：摇杆位置和摄像机边距在 _initGame() 中初始化（等横屏就绪后）

// 摇杆状态
// smoothDx/smoothDy/smoothDist：每帧经 EMA 平滑后的输入，用于消除触摸采样抖动
const joy = {
  left:  { id: null, active: false, dx: 0, dy: 0, rawDx: 0, rawDy: 0, dist: 0, smoothDx: 0, smoothDy: 0, smoothDist: 0 },
  right: { id: null, active: false, dx: 0, dy: 0, rawDx: 0, rawDy: 0, dist: 0 },
};

function _joyCalc(j, tx, ty, cx, cy) {
  let ddx = tx - cx; let ddy = ty - cy;
  let d = Math.sqrt(ddx * ddx + ddy * ddy);
  if (d < DEAD_ZONE) { j.dx = 0; j.dy = 0; j.dist = 0; j.rawDx = ddx; j.rawDy = ddy; return; }
  if (d > JOY_R) { ddx = ddx / d * JOY_R; ddy = ddy / d * JOY_R; d = JOY_R; }
  j.rawDx = ddx; j.rawDy = ddy; j.dx = ddx / JOY_R; j.dy = ddy / JOY_R; j.dist = d / JOY_R;
}

function drawJoystick(cx, cy, j, charged) {
  // Material 风格摇杆：浅色底盘 + 柔和旋钮
  ctx.beginPath(); ctx.arc(cx, cy, JOY_R, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.04)'; ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.10)'; ctx.lineWidth = 1.5; ctx.stroke();
  const kx = cx + j.rawDx; const ky = cy + j.rawDy;
  ctx.beginPath(); ctx.arc(kx, ky, KNOB_R, 0, Math.PI * 2);
  ctx.fillStyle = charged ? 'rgba(255,143,0,0.5)' : (j.active ? 'rgba(0,150,136,0.4)' : 'rgba(158,158,158,0.25)');
  ctx.fill();
  if (j.active) {
    ctx.strokeStyle = charged ? 'rgba(255,143,0,0.6)' : 'rgba(0,150,136,0.5)';
    ctx.lineWidth = 1.5; ctx.stroke();
  }
}

// ========== 重新开始按钮 & 返回主菜单按钮 ==========
const BTN_W = 150; const BTN_H = 44; const BTN_R = 10; const BTN_GAP = 16;
// BTN_H = Math.round(SHARE_RESULT_BTN_H * 2/3) = Math.round(44 * 2/3) = 29

// ── Game Over 按钮区统一布局 ──
// 从 _gameOverContentBottom 向下，固定排列：
//   [← 返回主菜单 | ▶ 重新开始 H=29] ← 第一行并排（高度=分享战绩的2/3）
//   gap 10
//   [📤 分享战绩 | 🔄 分享复活 H=44] ← 第二行并排（未复活时分享复活在后）
//   gap 10
//   右下角气泡按钮：擂台赛（带文字）、用券复活（有券时）
const GO_FULL_BTN_W_PADDING = 40;  // 全宽按钮左右各留出的边距
const SHARE_RESULT_BTN_H = 44; const SHARE_RESULT_BTN_R = 22; // 分享战绩（全宽）
const REVIVE_BTN_W = 140; const REVIVE_BTN_H = 44; const REVIVE_BTN_R = 22; // 分享复活按钮（高度与分享战绩一致）
const TICKET_BTN_W = 140; const TICKET_BTN_H = 40; const TICKET_BTN_R = 20; // 用券复活按钮（旧布局）
const CHALLENGE_BTN_W = 140; const CHALLENGE_BTN_H = 40; const CHALLENGE_BTN_R = 20; // 擂台赛按钮（旧布局）
const BACK_BTN_H = 44; const BACK_BTN_R = 20;   // 返回主菜单（与重新开始统一高度）
const GO_BTN_GAP_TOP  = 16;  // 内容底部 → 第一个按钮
const GO_BTN_GAP      = 10;  // 按钮之间间距
const BTN_GAP_HORIZ   = 10;  // 水平按钮间隙

// 右侧标签按钮（擂台赛 + 用券复活）
const TAB_BTN_W       = 110;   // 标签宽度（含左侧半圆）
const TAB_BTN_H       = 40;    // 标签高度
const TAB_BTN_R       = 20;    // 左侧圆角半径（= H/2，胶囊左端）
const TAB_BTN_GAP     = 10;    // 两个标签间距
const TAB_BTN_MARGIN_BOTTOM = 80; // 距底边距
// 兼容旧常量（不再使用，保留防止引用报错）
const BUBBLE_RADIUS = 28;
const BUBBLE_MARGIN_RIGHT = 24;
const BUBBLE_MARGIN_BOTTOM = 24;
const BUBBLE_GAP = 12;
const BUBBLE_SHADOW_BLUR = 12;
const BUBBLE_BADGE_RADIUS = 10;
const BUBBLE_BADGE_FONT_SIZE = 10;

function _getGOBtnsBaseY() {
  return (game && game._gameOverContentBottom) || (VH / 2 + 60);
}

// 常驻按钮垂直布局辅助函数（新布局：两行）
function _getVerticalButtonY(row) {
  // row: 0 = 第一行（返回主菜单和重新开始）顶部，row: 1 = 第二行（分享战绩和分享复活）顶部
  const baseY = _getGOBtnsBaseY() + GO_BTN_GAP_TOP;
  if (row === 0) return baseY;
  // 第一行高度为返回主菜单/重新开始按钮高度，加上间距（使用较大值 BTN_H）
  return baseY + BTN_H + GO_BTN_GAP;
}

// 分享按钮位置（右上角，保留供旧引用兼容，实际不再绘制小图标按钮）
function getShareBtnXY() {
  return { x: VW - 50, y: 10 };
}
function isInsideShareBtn(tx, ty) {
  // 新布局：分享战绩已改为全宽按钮，此函数仍保留以兼容触摸事件入口
  return isInsideShareResultBtn(tx, ty);
}

// ── 第二行：分享战绩（左半部分，宽度缩短1/3） ──
function getShareResultBtnXY() {
  const baseY = _getVerticalButtonY(1);
  const availableWidth = VW - GO_FULL_BTN_W_PADDING * 2;
  const btnW = Math.floor(availableWidth / 3 * 2 / 3); // 宽度缩短1/3（原来的2/3）
  const totalWidth = 2 * btnW + BTN_GAP_HORIZ;
  const startX = GO_FULL_BTN_W_PADDING + (availableWidth - totalWidth) / 2;
  return { x: startX, y: baseY, w: btnW };
}
function isInsideShareResultBtn(tx, ty) {
  const b = getShareResultBtnXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + SHARE_RESULT_BTN_H;
}

// ── 第二行：返回主菜单和重新开始并排 ──
function _getRow2BaseY() {
  // 第二行顶部（返回主菜单和重新开始）
  return _getVerticalButtonY(1);
}
// 第二行右半部分：分享复活按钮（宽度缩短1/3）
function getShareReviveBtnXY() {
  const baseY = _getVerticalButtonY(1);
  const availableWidth = VW - GO_FULL_BTN_W_PADDING * 2;
  const btnW = Math.floor(availableWidth / 3 * 2 / 3); // 宽度缩短1/3（原来的2/3）
  const totalWidth = 2 * btnW + BTN_GAP_HORIZ;
  const startX = GO_FULL_BTN_W_PADDING + (availableWidth - totalWidth) / 2;
  const x = startX + btnW + BTN_GAP_HORIZ; // 右按钮
  return { x, y: baseY, w: btnW };
}
// 用券复活按钮（气泡按钮，保留旧函数兼容）
function getTicketBtnXY() {
  const b = getShareReviveBtnXY();
  return { x: b.x + b.w + BTN_GAP_HORIZ, y: b.y };
}

// ── 第三行：擂台赛（左）和重新开始（右）并排 ──
function _getRow3BaseY() {
  if (!_hasSharedReviveThisGame) {
    return _getRow2BaseY() + REVIVE_BTN_H + GO_BTN_GAP;
  } else {
    // 已复活：跳过第二行，直接从第一行下方
    return _getRow2BaseY();
  }
}
function getChallengeBtnXY() {
  const baseY = _getRow3BaseY();
  const totalW = CHALLENGE_BTN_W + BTN_GAP_HORIZ + BTN_W;
  return { x: (VW - totalW) / 2, y: baseY };
}
function getRestartBtnXY() {
  const y = _getVerticalButtonY(0);
  const availableWidth = VW - GO_FULL_BTN_W_PADDING * 2;
  const btnW = Math.floor(availableWidth * 0.19); // 约112px，比原来(~130px)更窄
  const totalWidth = 2 * btnW + BTN_GAP_HORIZ;
  const startX = GO_FULL_BTN_W_PADDING + (availableWidth - totalWidth) / 2;
  const x = startX + btnW + BTN_GAP_HORIZ;
  return { x, y, w: btnW };
}

// ── 第一行左半部分：返回主菜单 ──
function getBtnXY() {
  const y = _getVerticalButtonY(0);
  const availableWidth = VW - GO_FULL_BTN_W_PADDING * 2;
  const btnW = Math.floor(availableWidth * 0.19); // 约112px，比原来(~130px)更窄
  const totalWidth = 2 * btnW + BTN_GAP_HORIZ;
  const startX = GO_FULL_BTN_W_PADDING + (availableWidth - totalWidth) / 2;
  return { x: startX, y, w: btnW };
}

// 点击检测函数
function isInsideReviveBtn(tx, ty) {
  const b = getShareReviveBtnXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + REVIVE_BTN_H;
}
function isInsideTicketBtn(tx, ty) {
  // 改为检测右下角气泡按钮
  return isInsideTicketBubble(tx, ty);
}
function isInsideChallengeBtn(tx, ty) {
  // 改为检测右下角气泡按钮
  return isInsideChallengeBubble(tx, ty);
}
function isInsideBtn(tx, ty) {
  const b = getBtnXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + BACK_BTN_H;
}
function isInsideRestartBtn(tx, ty) {
  const b = getRestartBtnXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + BTN_H;
}

// ── 右侧标签按钮坐标（从屏幕右边缘向左伸出）──
function getChallengeBubbleXY() {
  // 擂台赛标签：下方
  const x = VW - TAB_BTN_W;
  const y = VH - TAB_BTN_MARGIN_BOTTOM - TAB_BTN_H - TAB_BTN_GAP - TAB_BTN_H;
  return { x, y, w: TAB_BTN_W, h: TAB_BTN_H };
}

function getTicketBubbleXY() {
  // 用券复活标签：下方
  const x = VW - TAB_BTN_W;
  const y = VH - TAB_BTN_MARGIN_BOTTOM - TAB_BTN_H;
  return { x, y, w: TAB_BTN_W, h: TAB_BTN_H };
}

function getAdReviveBubbleXY() {
  // 看广告复活标签：最上方（擂台赛、用券复活之上）
  const x = VW - TAB_BTN_W;
  const y = VH - TAB_BTN_MARGIN_BOTTOM - TAB_BTN_H * 3 - TAB_BTN_GAP * 2;
  return { x, y, w: TAB_BTN_W, h: TAB_BTN_H };
}

// 标签按钮点击检测
function isInsideChallengeBubble(tx, ty) {
  const b = getChallengeBubbleXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + b.h;
}

function isInsideTicketBubble(tx, ty) {
  const b = getTicketBubbleXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + b.h;
}

function isInsideAdReviveBubble(tx, ty) {
  const b = getAdReviveBubbleXY();
  return tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + b.h;
}

/** 结算页发起擂台赛按钮是否可用：本局必须至少推进到第 1 波才允许 */
function _isGOChallengeEnabled() {
  return !!(game && (game.wave | 0) >= 1);
}

// ========== 分享 / 暂停 ==========
let _hasRevivedThisGame = false;        // 本局是否已经复活过（用于兼容旧引用，用券复活不受此限制）
let _hasSharedReviveThisGame = false;   // 本局是否已经用分享复活过（每局限一次）
let _adReviveLoading = false;           // 广告加载/展示中，防重复点击
let _adReviveSuppressOnShowUntil = 0;   // 广告关闭瞬间的 onShow 不触发暂停（时间戳）
let _runStartedAt = 0;                  // 本局开始时间（插屏广告启动保护）
let _interstitialShownForThisGameOver = false; // 本次死亡是否已触发过插屏
let _waitingForShareRevive = false;   // 是否正在等待分享返回后复活（gameover 复活流程）
let _waitingForShareResult = false;   // 是否正在等待分享战绩返回（gameover 分享战绩流程）
let _waitingForMenuShare   = false;   // 是否正在等待菜单内免费分享返回
let _menuShareCallback     = null;    // 菜单内分享成功后的回调
let _shareStartTime = 0;              // 点击分享按钮的时间戳

// 被动分享截图缓存（每隔数秒提前截好，onShareAppMessage 同步返回）
let _cachedShareImageUrl = '';
let _cachedShareImageTime = 0;
const _SHARE_CACHE_INTERVAL = 4000;   // 刷新间隔 ms
let _isCachingShareImage = false;     // 防止截图并发

function _refreshShareImageCache() {
  if (_isCachingShareImage) return;
  _isCachingShareImage = true;
  _captureShareImage(function(url) {
    _cachedShareImageUrl = url;
    _cachedShareImageTime = Date.now();
    _isCachingShareImage = false;
  });
}

// 遮罩两步握手：onShow 置 Release=true，loop 画完正确布局的下一帧后再清除遮罩
let _shareReviveMask = false;         // 显示白色全屏遮罩
let _shareReviveMaskRelease = false;  // onShow 布局完成后置 true，loop 收到后清遮罩

// 游戏内暂停（分享后返回，需要玩家确认继续）
let _gamePaused = false;              // true = 游戏暂停，等待玩家点击继续
let _pausedByShare = false;           // 本次暂停是因分享触发（区别于其他暂停来源）
let _pendingRevive = false;           // 分享复活返回后，遮罩消失前挂起，等玩家点继续才执行复活
let _maskWaitForResize = false;       // true = 等 onWindowResize 旋转到位后再释放遮罩

// 初始化分享功能
function _initShare() {
  try {
    // 开启右上角「转发」按钮（分享到聊天）
    wx.showShareMenu({
      withShareTicket: true,
      menus: ['shareAppMessage', 'shareTimeline'],
    });

    // 被动分享（右上角菜单点「转发」时触发）— 同步返回预先缓存的截图
    wx.onShareAppMessage(function() {
      return {
        title: TEXTS.share.passiveTitle,
        imageUrl: _cachedShareImageUrl || '',
      };
    });

    // 分享到朋友圈
    if (wx.onShareTimeline) {
      wx.onShareTimeline(function() {
        return {
          title: TEXTS.share.timelineFormat(game ? game.wave : '?'),
          imageUrl: _cachedShareImageUrl || '',
        };
      });
    }

    // ★ 核心：分享复活的 onShow 回调逻辑（在底部统一 wx.onShow 中调用）
  } catch (e) {

  }
}

// 生成分享用截图：从当前 canvas 的正中央裁出方形区域，
// 避免横屏宽图在分享预览中只能看到左半边。
function _captureShareImage(callback) {
  try {
    // 目标方形边长：取逻辑高度（短边），保证不超出画面
    var side = VH * DPR;
    var srcX, srcY, srcW, srcH;

    if (_needManualRotate) {
      // 手动旋转模式下，canvas 物理像素是竖着的（VH*DPR 宽 × VW*DPR 高）
      // 游戏内容通过 setTransform 旋转了 90°，在 canvas 物理坐标里：
      //   逻辑 x 轴 → canvas 物理 y 轴（从上往下）
      //   逻辑 y 轴 → canvas 物理 x 轴（从右往左）
      // 逻辑画面中央对应 canvas 物理坐标：
      //   canvas 物理宽 = VH*DPR，物理高 = VW*DPR
      //   中心物理 x = VH*DPR/2，中心物理 y = VW*DPR/2
      // 裁方形边长 = VH*DPR（逻辑高即物理宽方向）
      srcW = side;
      srcH = side;
      srcX = 0;                              // 物理宽方向正好等于 side，不偏移
      srcY = (VW * DPR - side) / 2;         // 物理高方向居中
    } else {
      // 正常横屏：canvas 物理宽 = VW*DPR，高 = VH*DPR
      srcW = side;
      srcH = side;
      srcX = (VW * DPR - side) / 2;         // 水平居中
      srcY = 0;
    }

    var offscreen = wx.createCanvas();
    offscreen.width  = side;
    offscreen.height = side;
    var octx = offscreen.getContext('2d');
    // 把裁剪区域原尺寸绘制到方形 offscreen（无拉伸）
    octx.drawImage(canvas, srcX, srcY, srcW, srcH, 0, 0, side, side);
    offscreen.toTempFilePath({
      x: 0, y: 0,
      width: side, height: side,
      destWidth: side, destHeight: side,
      fileType: 'jpg', quality: 0.92,
      success: function(res) { callback(res.tempFilePath); },
      fail:    function()    { callback(''); },
    });
  } catch(e) {
    callback('');
  }
}

// 生成分享数据卡图片（用于一键分享战绩）
function _createShareCardImage(callback) {
  if (!game || game.state !== 'gameover') {
    callback('');
    return;
  }
  try {
    // ── 数据准备（必须在绘制前） ──
    var _charId = player && player._charDef && player._charDef.id || 'assassin';
    var _wave2  = game.wave | 0;
    var _kills2 = game.totalKilled || 0;
    var _combo2 = game.bestMultiKill || 0;
    var _bc2 = 0;
    if (game.bossDefeated && typeof game.bossDefeated === 'object') {
      for (var _bk0 in game.bossDefeated) {
        if (Object.prototype.hasOwnProperty.call(game.bossDefeated, _bk0) && game.bossDefeated[_bk0]) _bc2++;
      }
    }
    var _titleStr2, _deathLines2;
    if (_combo2 >= 8) {
      _titleStr2   = _combo2 + '连杀，我也没想到';
      _deathLines2 = [[{t:'第'+_wave2+'波的成绩，等你来'},{t:'超',r:1}]];
    } else if (_combo2 >= 5) {
      _titleStr2   = _combo2 + '连杀，你来试试';
      _deathLines2 = [[{t:'这分数应该'},{t:'没人',r:1},{t:'破得了吧'}]];
    } else if (_bc2 >= 3) {
      _titleStr2   = _bc2 + '个Boss全部处理完毕';
      _deathLines2 = [[{t:'下一个'},{t:'是你',r:1},{t:'吗'}]];
    } else if (_bc2 >= 1) {
      _titleStr2   = 'Boss？我送走的';
      _deathLines2 = [[{t:'第'+_wave2+'波，'},{t:'来',r:1},{t:'挑战'}]];
    } else if (_kills2 >= 200) {
      _titleStr2   = '今天状态一般';
      _deathLines2 = [[{t:'才'+_kills2+'击杀，'},{t:'有点',r:1},{t:'失望'}]];
    } else if (_kills2 >= 100) {
      _titleStr2   = _kills2 + '击杀，不多';
      _deathLines2 = [[{t:'就正常发挥，'},{t:'没啥',r:1},{t:'好说的'}]];
    } else if (_kills2 >= 50) {
      _titleStr2   = '手上沾了' + _kills2 + '条命';
      _deathLines2 = [[{t:'最后自己也进去了，'},{t:'公平',r:1}]];
    } else if (_wave2 >= 20) {
      _titleStr2   = '随便玩了一把';
      _deathLines2 = [[{t:'第'+_wave2+'波，'},{t:'也没什么',r:1}]];
    } else if (_wave2 >= 10) {
      _titleStr2   = '和刺客战线谈崩了';
      _deathLines2 = [[{t:'第'+_wave2+'波分手，'},{t:'是我',r:1},{t:'配不上它'}]];
    } else if (_wave2 >= 5) {
      _titleStr2   = '第' + _wave2 + '波发生了一些事';
      _deathLines2 = [[{t:'具体什么事，'},{t:'进来',r:1},{t:'看'}]];
    } else if (_kills2 === 0) {
      _titleStr2   = '你管这叫玩游戏？';
      _deathLines2 = [[{t:'我太奶用'},{t:'脚',r:1},{t:'抠出来的'}],[{t:'操作都比你'},{t:'强',r:1}]];
    } else if (_wave2 <= 1) {
      _titleStr2   = '开局就是终局';
      _deathLines2 = [[{t:'第1波，人生如此，'},{t:'下一局',r:1}]];
    } else {
      _titleStr2   = '第' + _wave2 + '波，送人头专业户';
      _deathLines2 = [[{t:'这操作是找人代玩的'},{t:'反面',r:1}]];
    }

    // 数据卡尺寸：500×400，微信分享标准 5:4 比例，内容不被裁切
    const cardWidth = 500;
    const cardHeight = 400;
    const scale = 1;  // 固定 scale=1，避免 DPR 放大后导出尺寸与预期不符
    const pixelWidth = cardWidth;
    const pixelHeight = cardHeight;

    var offscreen = wx.createCanvas();
    offscreen.width = pixelWidth;
    offscreen.height = pixelHeight;
    var octx = offscreen.getContext('2d');
    octx.scale(scale, scale);

    // ── 背景：浅职业色调，与游戏风格一致 ──
    var _accentColors2 = { assassin:'#4052b6', tank:'#b07800', archer:'#6a1b9a', falcon:'#e65100', necro:'#455a64' };
    var _accent2 = _accentColors2[_charId] || '#4052b6';
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, cardWidth, cardHeight);
    // 顶部职业色条
    octx.fillStyle = _accent2; octx.fillRect(0, 0, cardWidth, 5);

    // ── 顶部信息栏（游戏名 + 日期 + 昵称） ──
    octx.save();
    octx.font = 'bold 14px sans-serif';
    octx.fillStyle = 'rgba(0,0,0,0.35)';
    octx.textAlign = 'left'; octx.textBaseline = 'middle';
    octx.fillText('⚔ 刺客战线', 24, 22);
    octx.restore();

    var now = new Date();
    var dateStr = now.getFullYear() + '/' + (now.getMonth() + 1) + '/' + now.getDate();
    octx.save();
    octx.font = '11px sans-serif';
    octx.fillStyle = 'rgba(0,0,0,0.30)';
    octx.textAlign = 'right'; octx.textBaseline = 'middle';
    octx.fillText(dateStr, cardWidth - 24, 22);
    octx.restore();

    var nickname = NicknameManager ? NicknameManager.get() : '';
    if (nickname) {
      octx.save();
      octx.font = '12px sans-serif';
      octx.fillStyle = 'rgba(0,0,0,0.25)';
      octx.textAlign = 'right'; octx.textBaseline = 'middle';
      octx.fillText(nickname, cardWidth - 24, 40);
      octx.restore();
    }

    // ── 大标题文案（职业色，主视觉） ──
    octx.save();
    octx.font = 'bold 38px sans-serif';
    octx.fillStyle = _accent2;
    octx.textAlign = 'center'; octx.textBaseline = 'middle';
    var _tw = octx.measureText(_titleStr2).width;
    if (_tw > cardWidth - 60) octx.font = 'bold 28px sans-serif';
    octx.fillText(_titleStr2, cardWidth / 2, 90);
    octx.restore();

    // 分隔线
    octx.save();
    octx.strokeStyle = 'rgba(0,0,0,0.07)';
    octx.lineWidth = 1;
    octx.beginPath(); octx.moveTo(30, 118); octx.lineTo(cardWidth - 30, 118); octx.stroke();
    octx.restore();

    // ── 三列数据卡（白底 + 轻阴影）──
    var cols = [
      { icon: '💀', label: '击杀',    value: String(game.totalKilled || 0) },
      { icon: '🔥', label: '最高连杀', value: String(game.bestMultiKill || 0) },
      { icon: '👑', label: 'Boss',    value: String(_bc2) },
    ];

    var cardTop = 128;
    var cardH   = 130;
    var colGap  = 16;
    var colW    = (cardWidth - 40 - colGap * 2) / 3;
    var colStartX = 20;

    cols.forEach(function(col, i) {
      var cx = colStartX + i * (colW + colGap);

      // 白色卡片 + 轻阴影
      octx.save();
      octx.shadowColor = 'rgba(0,0,0,0.08)'; octx.shadowBlur = 10; octx.shadowOffsetY = 3;
      roundRect(octx, cx, cardTop, colW, cardH, 12);
      octx.fillStyle = '#ffffff'; octx.fill();
      octx.shadowBlur = 0; octx.shadowOffsetY = 0; octx.shadowColor = 'transparent';
      // 顶部职业色细线
      roundRect(octx, cx, cardTop, colW, 4, 2);
      octx.fillStyle = _accent2 + '88'; octx.fill();
      octx.restore();

      // 图标
      octx.save();
      octx.font = '22px sans-serif';
      octx.textAlign = 'center'; octx.textBaseline = 'middle';
      octx.fillText(col.icon, cx + colW / 2, cardTop + 28);
      octx.restore();

      // 数值大字（深色）
      octx.save();
      octx.font = 'bold 36px sans-serif';
      octx.fillStyle = '#1a1a2e';
      octx.textAlign = 'center'; octx.textBaseline = 'middle';
      octx.fillText(col.value, cx + colW / 2, cardTop + 76);
      octx.restore();

      // 标签
      octx.save();
      octx.font = '13px sans-serif';
      octx.fillStyle = 'rgba(0,0,0,0.40)';
      octx.textAlign = 'center'; octx.textBaseline = 'middle';
      octx.fillText(col.label, cx + colW / 2, cardTop + 112);
      octx.restore();
    });

    // ── 底部评语（浅职业色底 + 深色文字）──
    var quoteY = cardTop + cardH + 12;
    var quoteH2 = cardHeight - quoteY - 8;  // 撑到底部留8px边距

    octx.save();
    octx.fillStyle = _accent2 + '18';
    octx.fillRect(0, quoteY, cardWidth, quoteH2);
    octx.restore();

    // 多行+红字渲染
    octx.save();
    octx.textAlign = 'left';
    var _oLineH = 32, _oFontSz = 22;
    octx.font = 'bold ' + _oFontSz + 'px sans-serif';
    octx.textBaseline = 'middle';
    var _oTotalH = _deathLines2.length * _oLineH;
    var _oStartY = quoteY + (quoteH2 - _oTotalH) / 2 + _oLineH / 2;
    for (var _oli = 0; _oli < _deathLines2.length; _oli++) {
      var _osegs = _deathLines2[_oli];
      var _olw = 0;
      for (var _osi = 0; _osi < _osegs.length; _osi++) _olw += octx.measureText(_osegs[_osi].t).width;
      var _olx = (cardWidth - _olw) / 2;
      var _oly = _oStartY + _oli * _oLineH;
      for (var _osj = 0; _osj < _osegs.length; _osj++) {
        octx.fillStyle = _osegs[_osj].r ? '#E53935' : 'rgba(0,0,0,0.82)';
        octx.fillText(_osegs[_osj].t, _olx, _oly);
        _olx += octx.measureText(_osegs[_osj].t).width;
      }
    }
    octx.restore();

    // 底部游戏名
    octx.save();
    octx.font = '11px sans-serif';
    octx.fillStyle = 'rgba(0,0,0,0.25)';
    octx.textAlign = 'right'; octx.textBaseline = 'middle';
    octx.fillText('《刺客战线》', cardWidth - 24, quoteY + quoteH2 - 14);
    octx.restore();

    // 生成临时图片文件
    offscreen.toTempFilePath({
      x: 0, y: 0,
      width: pixelWidth, height: pixelHeight,
      destWidth: pixelWidth, destHeight: pixelHeight,
      fileType: 'jpg', quality: 0.90,
      success: function(res) { callback(res.tempFilePath); },
      fail:    function()    { callback(''); },
    });
  } catch(e) {
    console.error('_createShareCardImage error:', e);
    callback('');
  }
}

// 分享游戏战绩（生成数据卡并调起分享）
function _shareGameResult() {
  if (!game || game.state !== 'gameover') return;
  _createShareCardImage(function(imageUrl) {
    _shareCardShown = false; _shareCardDismissed = true; _shareCardGenerating = false;
    if (!imageUrl) {
      wx.showToast({ title: '生成图片失败，请重试', icon: 'none' });
      return;
    }
    var title = TEXTS.share.resultFormat ? TEXTS.share.resultFormat(game.wave) :
                '我在《刺客战线》中坚持到了第' + game.wave + '波，击败了' + game.totalKilled + '个敌人！';
    // 分享前设遮罩，防止返回时看到压缩画面
    _waitingForShareResult = true;
    _shareReviveMask = true;
    _applyBaseTransform();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, VW, VH);
    wx.shareAppMessage({
      title: title,
      imageUrl: imageUrl,
    });
  });
}

// 分享复活：调用分享，标记等待状态，onShow 回来后复活（game over 专用，不暂停）
function _shareToRevive() {
  _waitingForShareRevive = true;
  _shareStartTime = Date.now();
  var title = TEXTS.share.reviveFormat(game ? game.wave : '?');
  // 先截图（此时 canvas 还是真实的 game over 画面），截完再画白屏再弹分享面板
  _captureShareImage(function(imageUrl) {
    // 截图已拿到，现在同步画白屏，确保分享弹窗弹出前玩家看到白屏而不是压缩变形的画面
    _shareReviveMask = true;
    _applyBaseTransform();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, VW, VH);
    wx.shareAppMessage({
      title: title,
      imageUrl: imageUrl,
    });
  });
}

// 游戏进行中触发分享：立即暂停 + 白色遮罩，返回后显示继续按钮
function _pauseGameForShare() {
  if (!game || game.state === 'gameover') return;
  _gamePaused = true;
  _pausedByShare = true;
  _shareReviveMask = true; // 立即显示白色遮罩
  // 重置摇杆状态，避免方向残留
  joy.left.id = null; joy.left.active = false;
  joy.left.dx = 0; joy.left.dy = 0; joy.left.rawDx = 0; joy.left.rawDy = 0; joy.left.dist = 0;
  joy.left.smoothDx = 0; joy.left.smoothDy = 0; joy.left.smoothDist = 0;
  joy.right.id = null; joy.right.active = false;
  joy.right.dx = 0; joy.right.dy = 0; joy.right.rawDx = 0; joy.right.rawDy = 0; joy.right.dist = 0;
  if (player) player.cancelCharge();
}

// 执行复活逻辑
function _doRevive() {
  if (!game || !player || game.state !== 'gameover') return;
  // 复活后，下次死亡可再次触发插屏（模块内有 60s 冷却兜底）
  _interstitialShownForThisGameOver = false;
  game.revive(player, perfNow());
  camera.shake(10, 300);
  ExplosionManager.explode(player.x, player.y, { r: 80, g: 220, b: 130 }, 22, 20, 10);
  if (!_autoBotEnabled) SFX.resumeBGM();
}

// 分享复活完成时调用（标记本局已用过分享复活）
function _doShareRevive() {
  _hasSharedReviveThisGame = true;
  _hasRevivedThisGame = true; // 兼容旧引用
  _doRevive();
}

// 看广告复活：完整观看激励视频后复活（不限次数，每次死亡都可使用）
function _tryAdRevive() {
  if (!game || game.state !== 'gameover') return;
  if (_adReviveLoading) return; // 正在加载/播放，忽略重复点击
  if (!AdManager.isSupported()) {
    wx.showToast && wx.showToast({ title: TEXTS.gameOver.adUnsupported, icon: 'none', duration: 1600 });
    return;
  }

  _adReviveLoading = true;
  // 广告播放/关闭可能触发 wx.onShow，短暂屏蔽「切回前台自动暂停」
  _adReviveSuppressOnShowUntil = Date.now() + 2000;

  var started = AdManager.show({
    onReward: function () {
      _adReviveLoading = false;
      // 广告关闭可能紧接着触发 wx.onShow：此时游戏已复活，需屏蔽自动暂停
      _adReviveSuppressOnShowUntil = Date.now() + 2000;
      if (!game || game.state !== 'gameover') return; // 播放期间已离开结算页
      _hasRevivedThisGame = true; // 兼容旧引用
      _doRevive();
    },
    onCancel: function () {
      _adReviveLoading = false;
      _adReviveSuppressOnShowUntil = Date.now() + 2000;
      if (!game || game.state !== 'gameover') return;
      wx.showToast && wx.showToast({ title: TEXTS.gameOver.adReviveNotFinished, icon: 'none', duration: 1600 });
    },
    onError: function (err) {
      _adReviveLoading = false;
      _adReviveSuppressOnShowUntil = Date.now() + 2000;
      console.error('[广告复活] 激励视频展示失败:', err);
      if (!game || game.state !== 'gameover') return;
      wx.showToast && wx.showToast({ title: TEXTS.gameOver.adReviveFailed, icon: 'none', duration: 1600 });
    },
  });

  if (!started) _adReviveLoading = false;
}

// 死亡结算插屏广告：
//   - 延迟 1.2s，等死亡演出和结算界面稳定后再展示
//   - 与分享/暂停/激励视频互斥，避免打断复活流程
//   - 刚开局 10s 内死亡不展示，避免"启动即广告"
//   - 模块内另有 60s 冷却，防止高频骚扰
function _maybeShowGameOverInterstitial() {
  if (_autoBotEnabled) return; // Bot 调试模式不弹广告
  if (_interstitialShownForThisGameOver) return;
  _interstitialShownForThisGameOver = true; // 每次死亡最多尝试一次

  if (!AdManager.isInterstitialSupported()) return;
  if (_runStartedAt && Date.now() - _runStartedAt < 10000) return;

  setTimeout(function () {
    if (!game || game.state !== 'gameover') return;     // 已复活/重开
    if (Menu.getScene() !== 'playing') return;          // 已返回主菜单
    if (_gamePaused || _shareReviveMask) return;        // 分享/暂停流程中
    if (AdManager.isShowing()) return;                  // 激励视频正在展示
    if (AdManager.isInterstitialShowing()) return;      // 已有插屏在展示
    AdManager.showInterstitial();
  }, 1200);
}

// ── 继续按钮（暂停后返回） ──
const CONTINUE_BTN_W = 200;
const CONTINUE_BTN_H = 52;
const CONTINUE_BTN_R = 26;
function getContinueBtnXY() {
  return { x: (VW - CONTINUE_BTN_W) / 2, y: (VH - CONTINUE_BTN_H) / 2 };
}
function isInsideContinueBtn(tx, ty) {
  const b = getContinueBtnXY();
  return tx >= b.x && tx <= b.x + CONTINUE_BTN_W && ty >= b.y && ty <= b.y + CONTINUE_BTN_H;
}
function drawContinueBtn() {
  const b = getContinueBtnXY();
  ctx.save();
  ctx.shadowColor = 'rgba(0,150,136,0.35)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, b.x, b.y, CONTINUE_BTN_W, CONTINUE_BTN_H, CONTINUE_BTN_R);
  ctx.fillStyle = '#009688'; ctx.fill();
  ctx.restore();
  ctx.font = 'bold 18px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(TEXTS.gameOver.btnContinue, b.x + CONTINUE_BTN_W / 2, b.y + CONTINUE_BTN_H / 2);
}
function drawGameOverBtns() {
  // ── 常驻按钮垂直布局 ──
  // 1. 分享战绩（全宽，主色蓝）
  const shareResultBtn = getShareResultBtnXY();
  ctx.save();
  ctx.shadowColor = 'rgba(64,82,182,0.35)';
  ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
  roundRect(ctx, shareResultBtn.x, shareResultBtn.y, shareResultBtn.w, SHARE_RESULT_BTN_H, SHARE_RESULT_BTN_R);
  ctx.fillStyle = '#4052b6'; ctx.fill();
  ctx.restore();
  ctx.font = 'bold 15px sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('📤 分享战绩', shareResultBtn.x + shareResultBtn.w / 2, shareResultBtn.y + SHARE_RESULT_BTN_H / 2);

  // 2. 分享复活（已用过分享复活时置灰，不可点；用券复活不影响此按钮）
  const shareBtn = getShareReviveBtnXY();
  ctx.save();
  if (_hasSharedReviveThisGame) {
    // 置灰：灰色背景 + 半透明文字
    roundRect(ctx, shareBtn.x, shareBtn.y, shareBtn.w, REVIVE_BTN_H, REVIVE_BTN_R);
    ctx.fillStyle = '#9E9E9E'; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(TEXTS.gameOver.btnRevive, shareBtn.x + shareBtn.w / 2, shareBtn.y + REVIVE_BTN_H / 2);
    ctx.restore();
  } else {
    ctx.shadowColor = 'rgba(244,67,54,0.25)';
    ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
    roundRect(ctx, shareBtn.x, shareBtn.y, shareBtn.w, REVIVE_BTN_H, REVIVE_BTN_R);
    ctx.fillStyle = '#F44336'; ctx.fill();
    ctx.restore();
    ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(TEXTS.gameOver.btnRevive, shareBtn.x + shareBtn.w / 2, shareBtn.y + REVIVE_BTN_H / 2);
  }

  // 3. 重新开始（全宽，低调青色）
  const restartBtn = getRestartBtnXY();
  ctx.save();
  ctx.shadowColor = 'rgba(0,150,136,0.2)';
  ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
  roundRect(ctx, restartBtn.x, restartBtn.y, restartBtn.w, BTN_H, BTN_R);
  ctx.fillStyle = '#009688'; ctx.fill();
  ctx.restore();
  ctx.font = 'bold 15px sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(TEXTS.gameOver.btnRestart, restartBtn.x + restartBtn.w / 2, restartBtn.y + BTN_H / 2);

  // 4. 返回主菜单（全宽，白底灰边）
  const backBtn = getBtnXY();
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.08)';
  ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
  roundRect(ctx, backBtn.x, backBtn.y, backBtn.w, BACK_BTN_H, BTN_R);
  ctx.fillStyle = '#FFFFFF'; ctx.fill();
  ctx.restore();
  roundRect(ctx, backBtn.x, backBtn.y, backBtn.w, BACK_BTN_H, BTN_R);
  ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.font = 'bold 14px sans-serif'; ctx.fillStyle = '#424242';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(TEXTS.gameOver.btnBack, backBtn.x + backBtn.w / 2, backBtn.y + BACK_BTN_H / 2);

  // ── 右侧标签按钮（擂台赛 + 用券复活）──
  // 辅助：绘制左侧半圆角标签（左端圆角，右端贴屏幕边）
  function _drawTabBtn(b, bgColor, borderColor, icon, label, badge) {
    const { x, y, w, h } = b;
    const r = TAB_BTN_R;
    ctx.save();
    // 背景（左圆角矩形）
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w, y);           // 右上（贴屏边，直角）
    ctx.lineTo(x + w, y + h);       // 右下
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    // 边框
    if (borderColor) {
      ctx.strokeStyle = borderColor; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    // 图标
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(icon, x + r - 2, y + h / 2);
    // 文字
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(label, x + r + 22, y + h / 2);
    // 徽章（数量）
    if (badge !== null && badge !== undefined) {
      const bx = x + w - 12, by = y + 8;
      ctx.beginPath(); ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#F44336'; ctx.fill();
      ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(badge, bx, by);
    }
  }

  // 擂台赛标签
  const chalBtn = getChallengeBubbleXY();
  const chalEnabled = _isGOChallengeEnabled();
  _drawTabBtn(chalBtn,
    chalEnabled ? '#5C6BC0' : '#BDBDBD',
    chalEnabled ? 'rgba(92,107,192,0.5)' : null,
    '🥊', '擂台赛', null);

  // 看广告复活（不限次数，每次死亡都可使用）
  const adBtn = getAdReviveBubbleXY();
  const adLabel = _adReviveLoading
    ? TEXTS.gameOver.adReviveLoading
    : TEXTS.gameOver.btnAdRevive;
  _drawTabBtn(adBtn,
    _adReviveLoading ? '#BDBDBD' : '#43A047',
    _adReviveLoading ? null : 'rgba(67,160,71,0.5)',
    '📺', adLabel, null);

  // 用券复活（不限次数，只看有没有券）
  try { var _QMtick = require('./js/quests').QuestManager; _reviveTickets = (_QMtick._getData().inventory.reviveVoucher || 0); } catch(_e) {}
  const tickBtn = getTicketBubbleXY();
  const hasTickets = _reviveTickets > 0;
  _drawTabBtn(tickBtn,
    hasTickets ? '#FF9800' : '#BDBDBD',
    null,
    '🎫', hasTickets ? '用券复活' : '暂无复活券',
    hasTickets ? '×' + _reviveTickets : null);
}

// ========== 分享卡片弹窗 ==========
function drawShareCardPopup() {
  if (!game || !player) return;

  // ── 数据准备 ──
  var _charId   = (player._charDef && player._charDef.attackModel) || 'assassin';
  var _charName = (player._charDef && player._charDef.name) || '幽狼战士';
  var _wave     = game.wave | 0;
  var _kills    = game.totalKilled || 0;
  var _combo    = game.bestMultiKill || 0;
  var _bossCount = 0;
  if (game.bossDefeated && typeof game.bossDefeated === 'object') {
    for (var _bk in game.bossDefeated) {
      if (Object.prototype.hasOwnProperty.call(game.bossDefeated, _bk) && game.bossDefeated[_bk]) _bossCount++;
    }
  }

  var _accentColors = { assassin:'#4052b6', tank:'#b07800', archer:'#6a1b9a', falcon:'#e65100', necro:'#37474f' };
  var _accent = _accentColors[_charId] || '#4052b6';

  // 大标题 + 底部补刀（多行，支持红字标注）
  // 每行是 segments 数组：{ t: 文字, r: 是否红色 }
  var _titleStr, _deathLines;
  if (_combo >= 8) {
    _titleStr  = _combo + '连杀，我也没想到';
    _deathLines = [[{t:'第'+_wave+'波的成绩，等你来'},{t:'超',r:1}]];
  } else if (_combo >= 5) {
    _titleStr  = _combo + '连杀，你来试试';
    _deathLines = [[{t:'这分数应该'},{t:'没人',r:1},{t:'破得了吧'}]];
  } else if (_bossCount >= 3) {
    _titleStr  = _bossCount + '个Boss全部处理完毕';
    _deathLines = [[{t:'下一个'},{t:'是你',r:1},{t:'吗'}]];
  } else if (_bossCount >= 1) {
    _titleStr  = 'Boss？我送走的';
    _deathLines = [[{t:'第'+_wave+'波，'},{t:'来',r:1},{t:'挑战'}]];
  } else if (_kills >= 200) {
    _titleStr  = '今天状态一般';
    _deathLines = [[{t:'才'+_kills+'击杀，'},{t:'有点',r:1},{t:'失望'}]];
  } else if (_kills >= 100) {
    _titleStr  = _kills + '击杀，不多';
    _deathLines = [[{t:'就正常发挥，'},{t:'没啥',r:1},{t:'好说的'}]];
  } else if (_kills >= 50) {
    _titleStr  = '手上沾了' + _kills + '条命';
    _deathLines = [[{t:'最后自己也进去了，'},{t:'公平',r:1}]];
  } else if (_wave >= 20) {
    _titleStr  = '随便玩了一把';
    _deathLines = [[{t:'第'+_wave+'波，'},{t:'也没什么',r:1}]];
  } else if (_wave >= 10) {
    _titleStr  = '和刺客战线谈崩了';
    _deathLines = [[{t:'第'+_wave+'波分手，'},{t:'是我',r:1},{t:'配不上它'}]];
  } else if (_wave >= 5) {
    _titleStr  = '第' + _wave + '波发生了一些事';
    _deathLines = [[{t:'具体什么事，'},{t:'进来',r:1},{t:'看'}]];
  } else if (_kills === 0) {
    _titleStr  = '你管这叫玩游戏？';
    _deathLines = [
      [{t:'我太奶用'},{t:'脚',r:1},{t:'抠出来的'}],
      [{t:'操作都比你'},{t:'强',r:1}],
    ];
  } else if (_wave <= 1) {
    _titleStr  = '开局就是终局';
    _deathLines = [[{t:'第1波，人生如此，'},{t:'下一局',r:1}]];
  } else {
    _titleStr  = '第' + _wave + '波，送人头专业户';
    _deathLines = [[{t:'这操作是找人代玩的，'},{t:'反面',r:1}]];
  }

  var _now = new Date();
  var _dateStr = _now.getFullYear() + '/' + (_now.getMonth() + 1) + '/' + _now.getDate();

  // ── 尺寸 ──
  var cardW  = Math.min(VW * 0.82, 360);
  var padX   = 20;
  var titleH = 72;    // 顶部标题区（充裕，大标题不憋屈）
  var colH   = 70;    // 三列数据区（轻压缩）
  var sep    = 8;
  var quoteH = 72;    // 评价语区域（压缩，两行足够）
  var btnH   = 44;
  var btnGap = 10;
  var cardH  = titleH + sep + colH + sep + quoteH + btnGap + btnH + btnGap;
  var cardX  = (VW - cardW) / 2;
  var cardY  = (VH - cardH) / 2;
  var cardR  = 14;

  ctx.save();

  // 遮罩
  ctx.fillStyle = 'rgba(0,0,0,0.82)';
  ctx.fillRect(0, 0, VW, VH);

  // 卡片白底 + 顶部职业色带 + 轻阴影（顶部直角，底部圆角）
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 24; ctx.shadowOffsetY = 6;
  roundRectBottom(ctx, cardX, cardY, cardW, cardH, cardR);
  ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; ctx.shadowColor = 'transparent';
  // 顶部职业色条 4px
  ctx.fillStyle = _accent;
  ctx.fillRect(cardX, cardY, cardW, 4);
  ctx.restore();

  // ── 标题区 ──
  var cy = cardY + 4;

  // 游戏名（左，深灰）
  ctx.font = '11px sans-serif'; ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('⚔ 刺客战线', cardX + padX, cy + 13);

  // 日期（右）
  ctx.textAlign = 'right';
  ctx.fillText(_dateStr, cardX + cardW - padX, cy + 13);

  // 大标题（居中，职业色大字）
  ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = _accent;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(_titleStr, cardX + cardW / 2, cy + titleH / 2 + 4);

  // 分隔线
  var div1Y = cardY + titleH;
  ctx.strokeStyle = 'rgba(0,0,0,0.07)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cardX + padX, div1Y); ctx.lineTo(cardX + cardW - padX, div1Y); ctx.stroke();

  // ── 三列数据（白色卡片 + 轻阴影）──
  var colsTop = div1Y + sep;
  var colData = [
    { icon:'💀', value: String(_kills),     label:'击杀' },
    { icon:'🔥', value: String(_combo),     label:'最高连杀' },
    { icon:'👑', value: String(_bossCount), label:'Boss' },
  ];
  var colGap = padX;
  var colW   = (cardW - colGap * 4) / 3;

  colData.forEach(function(col, i) {
    var cx2 = cardX + colGap + i * (colW + colGap);
    var cy2 = colsTop;

    // 白色卡片
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.08)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
    roundRect(ctx, cx2, cy2, colW, colH, 8);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; ctx.shadowColor = 'transparent';
    // 顶部职业色细线
    roundRect(ctx, cx2, cy2, colW, 3, 2);
    ctx.fillStyle = _accent + '88'; ctx.fill();
    ctx.restore();

    // 图标
    ctx.font = '15px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(col.icon, cx2 + colW / 2, cy2 + 14);

    // 数值大字（深色）
    ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#1a1a2e';
    ctx.fillText(col.value, cx2 + colW / 2, cy2 + 38);

    // 标签
    ctx.font = '10px sans-serif'; ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(col.label, cx2 + colW / 2, cy2 + 58);
  });

  // ── 评价语区域（浅职业色底） ──
  var div2Y = colsTop + colH + sep;
  var quoteY = div2Y;
  ctx.save();
  roundRect(ctx, cardX, quoteY, cardW, quoteH, 0);
  ctx.fillStyle = _accent + '12'; ctx.fill();
  ctx.restore();

  // 多行渲染：每行居中，按 segment 逐段画，r=true 用红色
  var _lineH   = 28;  // 行高
  var _fontSize = 17;
  var _lineCount = _deathLines.length;
  var _totalTextH = _lineCount * _lineH;
  var _lineStartY = quoteY + (quoteH - _totalTextH) / 2 + _lineH / 2;

  ctx.font = 'bold ' + _fontSize + 'px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  for (var _li = 0; _li < _deathLines.length; _li++) {
    var _segs = _deathLines[_li];
    // 先量总宽
    var _lineW = 0;
    for (var _si = 0; _si < _segs.length; _si++) {
      _lineW += ctx.measureText(_segs[_si].t).width;
    }
    var _lx = cardX + (cardW - _lineW) / 2;
    var _ly = _lineStartY + _li * _lineH;
    for (var _sj = 0; _sj < _segs.length; _sj++) {
      var _seg = _segs[_sj];
      ctx.fillStyle = _seg.r ? '#E53935' : 'rgba(0,0,0,0.82)';
      ctx.fillText(_seg.t, _lx, _ly);
      _lx += ctx.measureText(_seg.t).width;
    }
  }

  // ── 底部两按钮 ──
  var _btnY    = quoteY + quoteH + btnGap;
  var _cancelW = Math.floor((cardW - padX * 2 - 10) * 0.35);
  var _shareW  = Math.floor((cardW - padX * 2 - 10) * 0.62);
  var _cancelX = cardX + padX;
  var _shareX  = _cancelX + _cancelW + 10;

  // 取消
  roundRect(ctx, _cancelX, _btnY, _cancelW, btnH, btnH / 2);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.04)'; ctx.fill();
  ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('取消', _cancelX + _cancelW / 2, _btnY + btnH / 2);

  // 分享
  roundRect(ctx, _shareX, _btnY, _shareW, btnH, btnH / 2);
  ctx.fillStyle = _shareCardGenerating ? '#aaaaaa' : '#E53935'; ctx.fill();
  ctx.font = 'bold 14px sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.fillText(_shareCardGenerating ? '生成中...' : '🔗 分享战绩', _shareX + _shareW / 2, _btnY + btnH / 2);

  ctx.restore();

  _shareCardCancelBtn = { x: _cancelX, y: _btnY, w: _cancelW, h: btnH };
  _shareCardShareBtn  = { x: _shareX,  y: _btnY, w: _shareW,  h: btnH };
}

// ========== 粒子 ==========
let brownians = [];

function initBrownians() {
  brownians = [];
  // 粒子密度按大地图计算
  const count = Math.floor((MW * MH / 10000) * PARTICLE_CONFIG.particleDensity);
  for (let i = 0; i < count; i++) brownians.push(new BrownianParticle(Math.random() * MW, Math.random() * MH));
}

// ========== 游戏对象 ==========
let player = null;
let game = null;

// ========== 排行榜上传 ==========
let _scoreAlreadySaved = false; // 防止同一局重复保存

/** 保存本地得分 + 上传好友关系链成绩 */
function _saveAndUploadScore() {
  if (!game || _scoreAlreadySaved) return;
  _scoreAlreadySaved = true;

  const wave = game.wave;
  const kills = game.totalKilled;
  const multiKill = game.bestMultiKill;
  const nickname = NicknameManager.get();

  // ★ 写入开放数据域 KVData（好友榜用）
  // 只在创新高时才写，避免覆盖好成绩
  try {
    var _stored = wx.getStorageSync('friend_rank_best') || {};
    var _bestWave = parseInt(_stored.wave || 0);
    if (wave > _bestWave) {
      wx.setStorageSync('friend_rank_best', { wave: wave, kills: kills, multiKill: multiKill });
      if (typeof wx.setUserCloudStorage === 'function') {
        wx.setUserCloudStorage({
          KVDataList: [
            { key: 'wave',      value: String(wave) },
            { key: 'kills',     value: String(kills) },
            { key: 'multiKill', value: String(multiKill) },
          ],
          fail: function(e) { console.warn('[FriendRank] setUserCloudStorage fail:', e); },
        });
      }
    }
  } catch(e) { console.warn('[FriendRank] KVData write error:', e); }

  console.log('[Rank] _saveAndUploadScore called. wave=' + wave + ' kills=' + kills +
    ' multiKill=' + multiKill + ' nickname=' + nickname);

  // 本地记录（所有成绩都记录）
  ScoreManager.addScore(wave, kills, multiKill);

  // ★ 更新成就系统
  var gameResult = game.getGameResult();
  // 计算已解锁角色数
  var charIds = CharacterManager.getAllIds();
  var unlockedCount = 0;
  for (var ci = 0; ci < charIds.length; ci++) {
    if (CharacterManager.isUnlocked(charIds[ci])) unlockedCount++;
  }
  gameResult.unlockedChars = unlockedCount;
  // 传递当前难度
  var curSettings = Settings.get();
  gameResult.difficulty = curSettings.difficulty || 'normal';
  AchievementManager.updateAfterGame(gameResult);
  // 检查并解锁新成就
  var newAch = AchievementManager.checkAchievements();
  // 检查角色解锁
  var stats = AchievementManager.getStats();
  var newChars = CharacterManager.checkUnlocks(stats);
  if (newChars.length > 0) {
    console.log('[Game] New characters unlocked:', newChars.map(function(c) { return c.name; }));
  }
  // ★ 检查皮肤解锁
  var newSkins = SkinManager.checkUnlocks(function(achId) {
    return AchievementManager.isCompleted(achId);
  });
  if (newSkins.length > 0) {
    console.log('[Game] New skins unlocked:', newSkins.map(function(sk) { return sk.name; }));
  }

  // ★ 计算本局击败 Boss 数量（bossDefeated 形如 {shadow:true, ironwall:true, ...}）
  var bossKillCount = 0;
  if (game.bossDefeated) {
    for (var _bk in game.bossDefeated) {
      if (Object.prototype.hasOwnProperty.call(game.bossDefeated, _bk) && game.bossDefeated[_bk]) {
        bossKillCount++;
      }
    }
  }

  // ★ 结算暗金碎片（击杀数×0.5 + 波数×2，每日首局×3）
  try {
    var _ProgSettle = require('./js/progression');
    var _dailyData = require('./js/menu').DailyLoginManager ? require('./js/menu').DailyLoginManager.getStats() : null;
    var _isFirstDaily = _dailyData ? (_dailyData.lastLoginDate !== (function(){
      var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    })()) : false;
    var _earned = _ProgSettle.calcSessionShards(game.totalKilled || 0, wave, _isFirstDaily);
    _ProgSettle.addDarkShards(_earned);
    game._earnedDarkShards = _earned;
    game._isFirstDailySession = _isFirstDaily;
    console.log('[Progression] 本局获得暗金碎片:', _earned);
  } catch (_pe) { console.warn('[Progression] settle error', _pe); }

  // ★ 更新任务进度 & 结算刺客币
  try {
    var _QM = require('./js/quests').QuestManager;
    var _questEarned = _QM.updateAfterGame(gameResult);
    game._earnedCoins = _questEarned;
    if (_questEarned > 0) console.log('[Quests] 本局获得刺客币:', _questEarned);
  } catch (_qe) { console.warn('[Quests] settle error', _qe); }

  // ★ 更新角色熟练度 & 专属挑战进度
  try {
    var _CPM = require('./js/charProgress').CharProgressManager;
    var _curCharId = CharacterManager.getSelectedId();
    var _cpResult  = _CPM.updateAfterGame(_curCharId, gameResult);
    if (_cpResult.xpEarned > 0) console.log('[CharProgress] 熟练度+' + _cpResult.xpEarned, _curCharId);
    if (_cpResult.levelUps.length > 0) console.log('[CharProgress] 升级!', _cpResult.levelUps);
    // 今日推荐角色使用时，额外追加刺客币
    if (_cpResult.featuredBonus) {
      var _featCoins = Math.round((game._earnedCoins || 0) * 0.5); // +50% 额外部分
      if (_featCoins > 0) {
        var _QM2 = require('./js/quests').QuestManager;
        _QM2._getData().coins += _featCoins;
        try { wx.setStorageSync('assassin_quests', _QM2._getData()); } catch (_e2) {}
        game._earnedCoins = (game._earnedCoins || 0) + _featCoins;
        console.log('[CharProgress] 今日推荐加成刺客币+' + _featCoins);
      }
    }
    // 把挑战奖励等待发放的零散刺客币刷入 QuestManager
    var _pendingC = _CPM.flushPendingCoins();
    if (_pendingC > 0) {
      var _QM3 = require('./js/quests').QuestManager;
      _QM3._getData().coins += _pendingC;
      try { wx.setStorageSync('assassin_quests', _QM3._getData()); } catch (_e3) {}
    }
  } catch (_cpe) { console.warn('[CharProgress] settle error', _cpe); }

  // ★ 上报擂台挑战赛分数（微信小游戏 RankManager.update，基础库 3.14.2+）
  //   使用同一 scoreKey 的两个 subScoreKey 区分两个榜单：
  //     subScoreKey=1 → 最高波次（bestWave）
  //     subScoreKey=2 → 击败 Boss 数量（bossKillCount）
  _uploadRankScore(wave, bossKillCount);

  // ★ 上传成绩到全局排行榜（云函数）
  // wave > 0 才有上传的意义
  if (wave <= 0) {
    console.log('[Rank] wave=0, skip upload.');
    return;
  }

  var avatarUrl = NicknameManager.getAvatarUrl() || '';

  // ★ 调用云托管 HTTP 接口写入全局排行榜
  _cloudPost('/api/submitScore', {
    nickname:  nickname,
    avatarUrl: avatarUrl,
    wave:      wave,
    kills:     kills,
    multiKill: multiKill,
  }, function(result) {
    console.log('[Rank] ✓ submitScore success', result);
  }, function(err) {
    console.warn('[Rank] ✗ submitScore failed:', JSON.stringify(err));
  });
}

// ========== 擂台挑战赛分数上报 ==========
// 文档：https://developers.weixin.qq.com/minigame/dev/api/open-api/game-component/RankManager.update.html
// 需要在 MP 后台 → 运营功能管理 → 基础配置 → 游戏玩法ID 中配置 scoreKey
const RANK_SCORE_KEY = 'BossChallenge';  // ← 需在 MP 后台配置一致的玩法ID
// 注意：只使用主 scoreKey，不传 subScoreKey，与后台配置和 createChallenge 保持一致
// 传 subScoreKey 若后台未配置子榜会导致 update 报错，进而使 createChallenge 无分数可读而无法弹出

let _rankManagerInstance = null;
function _getRankManager() {
  if (_rankManagerInstance !== null) return _rankManagerInstance;
  try {
    if (typeof wx !== 'undefined' && typeof wx.getRankManager === 'function') {
      _rankManagerInstance = wx.getRankManager();
      return _rankManagerInstance;
    }
  } catch (e) {
    console.warn('[RankManager] getRankManager threw:', e);
  }
  _rankManagerInstance = false; // 标记不可用，避免反复尝试
  return null;
}

/** 上报擂台赛分数（最高波次）
 *  @param {number} wave
 *  @param {number} bossKillCount  保留参数，暂不使用（后台未配置子榜）
 *  @param {Function=} onDone 可选回调：上报完成后调用，参数 (okCount, failCount)
 */
function _uploadRankScore(wave, bossKillCount, onDone) {
  void bossKillCount; // 保留签名兼容性，暂不使用
  // 基础库 / API 可用性检测
  var rm = _getRankManager();
  if (!rm || typeof rm.update !== 'function') {
    console.log('[RankManager] 不可用（基础库需 ≥ 3.14.2），跳过擂台赛上报');
    if (typeof onDone === 'function') { try { onDone(0, 0); } catch (_e) {} }
    return;
  }

  // 波次为 0 时无意义，直接跳过
  if ((wave | 0) <= 0) {
    console.log('[RankManager] wave=0，跳过上报');
    if (typeof onDone === 'function') { try { onDone(0, 0); } catch (_e) {} }
    return;
  }

  // 只上报主 scoreKey，score = 最高波次
  try {
    rm.update({
      scoreKey: RANK_SCORE_KEY,
      score: wave | 0,
      success: function(res) {
        console.log('[RankManager] ✓ wave 上报成功:', wave, res);
        if (typeof onDone === 'function') { try { onDone(1, 0); } catch (_e) {} }
      },
      fail: function(err) {
        console.warn('[RankManager] ✗ wave 上报失败:', JSON.stringify(err));
        if (typeof onDone === 'function') { try { onDone(0, 1); } catch (_e) {} }
      },
    });
  } catch (e) {
    console.warn('[RankManager] wave 上报异常:', e);
    if (typeof onDone === 'function') { try { onDone(0, 1); } catch (_e) {} }
  }
}

// ========== 擂台挑战赛 · 发起挑战 ==========
// 文档：https://developers.weixin.qq.com/minigame/dev/api/open-api/game-component/RankManager.createChallenge.html
//      https://developers.weixin.qq.com/minigame/dev/api/open-api/game-component/RankManager.onChallengeStart.html
// 说明：
//  1) 主菜单点击"发起擂台赛"时调用本函数 → 唤起擂台赛起始页；
//  2) 用户在起始页点击"立即挑战"会触发 onChallengeStart 回调 → 本地进入对局；
//  3) 对局结束后由 _uploadRankScore 提交最终成绩（已在 _saveAndUploadScore 中自动调用）。
let _challengeStartRegistered = false;

/** 启动阶段尽早调用：注册"擂台赛开始"监听器（仅注册一次） */
function _registerChallengeStart() {
  if (_challengeStartRegistered) return;
  var rm = _getRankManager();
  if (!rm || typeof rm.onChallengeStart !== 'function') {
    console.log('[RankManager] onChallengeStart 不可用（基础库需 ≥ 3.14.2），跳过擂台赛监听');
    return;
  }
  try {
    rm.onChallengeStart(function(res) {
      console.log('[RankManager] 擂台赛开始 → 进入对局', res);
      // 从擂台赛起始页进入 → 直接开新局
      try {
        if (typeof Menu !== 'undefined' && Menu) {
          // 若正在游戏中，先走一次收尾（保存/上报当前成绩），避免覆盖
          if (Menu.getScene && Menu.getScene() === 'playing') {
            try { _saveAndUploadScore(); } catch (_e) {}
          }
          Menu.goTo('playing');
        }
        // 重置局内状态（restartGame 会把 _isChallengeMode 清零，所以在其后置位）
        if (typeof restartGame === 'function') {
          restartGame();
        }
        _isChallengeMode = true;  // ★ restartGame 之后置位，确保本局标记生效
      } catch (e) {
        console.warn('[RankManager] onChallengeStart handler error:', e);
      }
    });
    _challengeStartRegistered = true;
    console.log('[RankManager] ✓ onChallengeStart 已注册');
  } catch (e) {
    console.warn('[RankManager] onChallengeStart 注册异常:', e);
  }
}

/** 判断当前是否运行在"微信开发者工具"环境（devtools 不支持真实弹起 擂台赛起始页） */
function _isDevTools() {
  try {
    var info = (wx && wx.getSystemInfoSync) ? wx.getSystemInfoSync() : null;
    return !!(info && info.platform === 'devtools');
  } catch (_e) { return false; }
}

/** 主菜单按钮调用：唤起擂台赛起始页 */
function _createRankChallenge() {
  var rm = _getRankManager();

  // 1) API 可用性兜底
  if (!rm || typeof rm.createChallenge !== 'function') {
    try {
      wx.showModal && wx.showModal({
        title: '🥊 擂台赛',
        content: '敬请期待！擂台赛功能即将上线，届时可与好友一较高下。',
        showCancel: false,
        confirmText: '期待一下',
      });
    } catch (_e) {}
    return;
  }

  // 2) devtools 环境提示（开发者工具里此 API 不会真的弹原生页）
  if (_isDevTools()) {
    try {
      wx.showModal && wx.showModal({
        title: '请在真机测试',
        content: '擂台挑战赛页面由微信客户端原生渲染，开发者工具无法预览。请点击工具栏"预览"或"真机调试"，在手机上体验。',
        showCancel: false,
        confirmText: '明白',
      });
    } catch (_e) {}
    // 继续调用，便于在 console 看到 success/fail 日志
  }

  // 3) 兜底再保险一次监听注册
  _registerChallengeStart();

  // 4) 真正发起
  //    说明：后台玩法ID "BossChallenge" 只注册了主 scoreKey，未注册 subScoreKey。
  //    为避免 subScoreKey 与后台不匹配导致"success 但不弹页面"，这里不传 subScoreKey。
  try {
    rm.createChallenge({
      scoreKey: RANK_SCORE_KEY,
      success: function(res) {
        console.log('[RankManager] ✓ createChallenge success', res);
      },
      fail: function(err) {
        var errMsg = '';
        var errCode = '';
        try {
          errMsg = (err && (err.errMsg || err.message)) || JSON.stringify(err);
          errCode = (err && (err.errCode != null ? err.errCode : err.code)) || '';
        } catch (_e) { errMsg = String(err); }
        console.warn('[RankManager] ✗ createChallenge fail: code=' + errCode + ' msg=' + errMsg, err);
        try {
          wx.showModal && wx.showModal({
            title: '🥊 擂台赛',
            content: '敬请期待！擂台赛功能即将上线，届时可与好友一较高下。',
            showCancel: false,
            confirmText: '期待一下',
          });
        } catch (_e) {}
      },
    });
  } catch (e) {
    console.warn('[RankManager] createChallenge 调用异常:', e);
  }
}

// 暴露给 menu.js 调用（menu.js 运行在同一 bundle 的全局作用域）
if (typeof GameGlobal !== 'undefined') {
  GameGlobal._createRankChallenge = _createRankChallenge;
} else {
  // 退化路径：挂到全局对象
  try { (function() { this._createRankChallenge = _createRankChallenge; }).call(typeof globalThis !== 'undefined' ? globalThis : this); } catch (_e) {}
}

// ========== 结算页"向好友发起挑战赛"按钮点击处理 ==========
// 流程：先 postScore（作为擂主分）→ 其一成功后再 createChallenge → 微信弹原生擂台页
let _goChallengeBusy = false;

function _triggerGOChallenge() {
  if (_goChallengeBusy) return;
  if (!game) return;
  const wave = game.wave | 0;
  // 与 _saveAndUploadScore 保持一致的口径：遍历 game.bossDefeated 统计本局击败 Boss 数
  var bossKills = 0;
  try {
    if (game.bossDefeated) {
      for (var _bk in game.bossDefeated) {
        if (Object.prototype.hasOwnProperty.call(game.bossDefeated, _bk) && game.bossDefeated[_bk]) {
          bossKills++;
        }
      }
    }
  } catch (_e) {}
  if (wave <= 0) return; // 绝对兜底（UI 层已禁用）

  // devtools 里直接提示（避免用户困惑）
  if (_isDevTools()) {
    try {
      wx.showModal && wx.showModal({
        title: '请在真机测试',
        content: '擂台挑战赛页面由微信客户端原生渲染，开发者工具无法预览。请用\"预览\"或\"真机调试\"在手机上体验。',
        showCancel: false,
      });
    } catch (_e) {}
    // 继续执行，方便开发者看日志
  }

  _goChallengeBusy = true;
  try {
    wx.showLoading && wx.showLoading({ title: '上传成绩中…', mask: true });
  } catch (_e) {}

  // 同时上传本地 + 好友关系链（不影响擂台赛上传）
  try {
    if (!_scoreAlreadySaved) _saveAndUploadScore();
  } catch (_e) {}

  // 关键：上传 RankManager 分数作为"擂主分"，成功一条即可发起 challenge
  _uploadRankScore(wave, bossKills, function(okCount, failCount) {
    try { wx.hideLoading && wx.hideLoading(); } catch (_e) {}
    console.log('[GOChallenge] postScore done. ok=' + okCount + ' fail=' + failCount);

    // 上传失败时提示敬请期待，不再继续发起
    if (okCount === 0 && failCount > 0) {
      try {
        wx.showModal && wx.showModal({
          title: '🥊 擂台赛',
          content: '敬请期待！擂台赛功能即将上线，届时可与好友一较高下。',
          showCancel: false,
          confirmText: '期待一下',
        });
      } catch (_e) {}
      _goChallengeBusy = false;
      return;
    }

    // 稍等一拍，确保微信侧已索引到刚刚上传的分数
    setTimeout(function() {
      _createRankChallenge();
      _goChallengeBusy = false;
    }, 250);
  });
}




function restartGame() {
  // 每次开始游戏前重新计算布局，确保 SAFE_LEFT/RIGHT 和摇杆位置使用最新安全区数据。
  // _initGame() 可能在设备旋转动画未完成时运行导致数据陈旧；
  // 玩家从菜单触屏开始游戏时设备必然已旋转到位，此处重算可保证每局都正确。
  recalcLayout();

  // AutoBot 状态重置
  if (_autoBotEnabled) {
    AutoBot.reset();
  }

  // 背景音乐：bot 开启时静音，bot 关闭时播放
  SFX.bgmEnabled = !_autoBotEnabled;
  if (_autoBotEnabled) {
    SFX.stopBGM();
  } else {
    SFX.playBGM();
  }

  _scoreAlreadySaved = false; // 重置保存标记
  _playerHitFlashTime = -9999;
  ExplosionManager.clear();
  TotemManager.reset(1);
  _hasRevivedThisGame = false;
  _hasSharedReviveThisGame = false;
  _adReviveLoading = false;
  _runStartedAt = Date.now();
  _interstitialShownForThisGameOver = false;
  _shareCardShown = false;     // 重置分享卡片标记
  _shareCardDismissed = false;
  _shareCardGenerating = false;
  _gamePaused = false;         // 重置暂停状态
  _pausedByShare = false;
  // 普通重启（菜单/按钮触发）视为非擂台赛模式；擂台赛模式由 onChallengeStart 在 restartGame 前置位
  _isChallengeMode = false;
  _pendingRevive = false;
  _maskWaitForResize = false;
  _shareReviveMask = false;
  _shareReviveMaskRelease = false;
  // 重置开局道具激活标记（每局只消耗一次）
  _shieldActiveThisGame   = false;
  _expBoostActiveThisGame = false;
  _extraLifeActiveThisGame = false;

  // 应用难度设置
  const settings = Settings.get();
  const diff = DIFFICULTY_MULTIPLIERS[settings.difficulty] || DIFFICULTY_MULTIPLIERS.normal;
  GAME_CONFIG.sporeCooldown = diff.sporeCooldown;
  GAME_CONFIG.sporeSpeed = diff.sporeSpeed;
  GAME_CONFIG._diffEnemyCount = diff.enemyCount;
  GAME_CONFIG._diffEnemySpeed = diff.enemySpeed;
  GAME_CONFIG._diffBossHpMul    = diff.bossHpMul    || 1;
  GAME_CONFIG._diffBossSpeedMul = diff.bossSpeedMul || 1;
  GAME_CONFIG._diffBossCDMul    = diff.bossCDMul    || 1;
  GAME_CONFIG._diffNoEnemyShoot       = diff.noEnemyShoot       || false;  // 简单：敌人不发子弹
  GAME_CONFIG._diffChargeTimeMul      = diff.chargeTimeMul      || 1.0;    // 简单：蓄力快一倍
  GAME_CONFIG._diffEarlyWaveDouble    = diff.earlyWaveDoubleCount || false; // 简单：前4波敌人翻倍
  // 暴露给 player.js（无法直接访问 GAME_CONFIG）
  if (typeof GameGlobal !== 'undefined') GameGlobal._diffChargeTimeMul = GAME_CONFIG._diffChargeTimeMul;

  // 玩家出生在地图中心（八宫格第二交点）
  player = new Player(MW / 2, MH / 2, MW, MH, 0);
  // 应用角色属性
  var charDef = CharacterManager.getSelected();
  player.applyCharacter(charDef);
  // 应用皮肤：职业有 defaultSkin 时自动绑定，否则使用 SkinManager 选择（皮肤系统已简化）
  var skinDef = null;
  if (charDef && charDef.defaultSkin) {
    var { SKIN_DEFS } = require('./js/skins');
    skinDef = SKIN_DEFS[charDef.defaultSkin] || SkinManager.getSelected();
  } else {
    skinDef = SkinManager.getSelected();
  }
  player.applySkin(skinDef);
  // 注入局外成长属性（攻击力、HP加成、大节点标志等）
  var { applyProgressionToPlayer } = require('./js/progression');
  applyProgressionToPlayer(player);
  // 重置局内进化等级（每局从Lv1开始）
  player._evoAtkLv = 1;
  if (player._charDef) player._charDef.attackModelLevel = 1;
  player._archerLastFireTime = 0;
  player._falconMag = 30;
  player._falconLastFireTime = 0;
  player._falconReloading = false;
  player._falconReloadProgress = 1;
  game = new GameManager();
  game.start(perfNow());
  // 摄像机居中到玩家
  camera.centerOn(MW / 2, MH / 2);
  // 恢复布朗粒子颜色
  for (let i = 0; i < brownians.length; i++) {
    const p = brownians[i];
    p.stained = false; p.r = p.origR; p.g = p.origG; p.b = p.origB;
    p.color = 'rgba(' + p.r + ',' + p.g + ',' + p.b + ',' + p.alpha.toFixed(2) + ')';
  }

  // ★ 开局道具：player/game 已就绪，延迟50ms避免初始化竞争
  setTimeout(function() {
    _applyEnergyDrinkIfAvailable();  // 能量饮料：+1命（最先，确保初始命数正确）
    _applyShieldScrollIfAvailable(); // 护盾卷轴：附加护盾
    _applyExpBoostIfAvailable();     // 经验加成券：设置击杀倍率
    // 角色进化卡：消耗背包全部进化卡，开局直接升攻击等级（上限5级）
    try {
      var { QuestManager } = require('./js/quests');
      while (player && player._evoAtkLv < 5 && QuestManager.useEvolutionCard()) {
        player._evoAtkLv++;
        if (player._charDef) player._charDef.attackModelLevel = player._evoAtkLv;
      }
    } catch(e) {}
  }, 50);
}

// 初始化分享功能
try {
  _initShare();
} catch (e) {
  console.error('_initShare() threw error:', e);
}

// ========== 背包道具系统 ==========
// 道具来源：擂台赛礼包，通过微信礼包系统发货到 player_inventory
// ID 1001 复活券  | ID 1002 护盾卷轴 | ID 1003 经验加成券
// ID 1004 传送卷轴 | ID 1005 能量饮料
// 本地缓存一份，减少云端读取次数
let _reviveTickets  = 3;   // 复活券（默认每个角色3张）
let _shieldScrolls  = 0;   // 护盾卷轴
let _expBoosts      = 0;   // 经验加成券
let _warpScrolls    = 0;   // 传送卷轴
let _energyDrinks   = 0;   // 能量饮料
let _inventoryLoading = false;  // 防并发

// 本局已激活的开局道具（每局 restartGame 重置）
let _shieldActiveThisGame  = false;  // 护盾卷轴已激活
let _expBoostActiveThisGame = false;  // 经验加成券已激活
let _extraLifeActiveThisGame = false; // 能量饮料已激活（+1命）



/** 从云托管加载全量背包（每次进入 gameover 界面前调一次） */
function _loadInventory(callback) {
  if (_inventoryLoading) return;
  _inventoryLoading = true;
  _cloudPost('/api/getInventory', {}, function(result) {
    _inventoryLoading = false;
    if (result && result.code === 0) {
      _reviveTickets  = result.reviveTickets  || 0;
      _shieldScrolls  = result.shieldScrolls  || 0;
      _expBoosts      = result.expBoosts      || 0;
      _warpScrolls    = result.warpScrolls    || 0;
      _energyDrinks   = result.energyDrinks   || 0;
      console.log('[Inventory] 背包:', _reviveTickets, _shieldScrolls, _expBoosts, _warpScrolls, _energyDrinks);
    }
    if (typeof callback === 'function') callback();
  }, function(err) {
    _inventoryLoading = false;
    console.warn('[Inventory] 加载失败:', err);
    if (typeof callback === 'function') callback();
  });
}

// 兼容旧调用
function _loadReviveTickets(callback) { _loadInventory(callback); }

/**
 * 消耗1个指定道具（乐观更新，失败回滚）
 * @param {'revive_ticket'|'shield_scroll'|'exp_boost'|'warp_scroll'|'energy_drink'} itemType
 * @param {Function} onSuccess
 * @param {Function} onFail
 */
function _consumeItem(itemType, onSuccess, onFail) {
  // 本地缓存字段映射
  const localKey = {
    revive_ticket  : '_reviveTickets',
    shield_scroll  : '_shieldScrolls',
    exp_boost      : '_expBoosts',
    warp_scroll    : '_warpScrolls',
    energy_drink   : '_energyDrinks',
  }[itemType];
  if (!localKey) { if (typeof onFail === 'function') onFail(); return; }

  // 取当前本地值
  const localVars = { _reviveTickets, _shieldScrolls, _expBoosts, _warpScrolls, _energyDrinks };
  if (localVars[localKey] <= 0) { if (typeof onFail === 'function') onFail(); return; }

  // 乐观扣减
  if (localKey === '_reviveTickets')  _reviveTickets--;
  else if (localKey === '_shieldScrolls')  _shieldScrolls--;
  else if (localKey === '_expBoosts')      _expBoosts--;
  else if (localKey === '_warpScrolls')    _warpScrolls--;
  else if (localKey === '_energyDrinks')   _energyDrinks--;

  _cloudPost('/api/consumeItem', { itemType }, function(result) {
    if (result && result.code === 0) {
      // 用服务端返回的剩余量同步本地（更准确）
      if (localKey === '_reviveTickets')  _reviveTickets  = result.remaining;
      else if (localKey === '_shieldScrolls')  _shieldScrolls  = result.remaining;
      else if (localKey === '_expBoosts')      _expBoosts      = result.remaining;
      else if (localKey === '_warpScrolls')    _warpScrolls    = result.remaining;
      else if (localKey === '_energyDrinks')   _energyDrinks   = result.remaining;
      console.log('[Inventory] 消耗', itemType, '剩余:', result.remaining);
      if (typeof onSuccess === 'function') onSuccess();
    } else {
      // 回滚
      if (localKey === '_reviveTickets')  _reviveTickets++;
      else if (localKey === '_shieldScrolls')  _shieldScrolls++;
      else if (localKey === '_expBoosts')      _expBoosts++;
      else if (localKey === '_warpScrolls')    _warpScrolls++;
      else if (localKey === '_energyDrinks')   _energyDrinks++;
      console.warn('[Inventory] 消耗失败:', result);
      if (typeof onFail === 'function') onFail();
    }
  }, function(err) {
    // 回滚
    if (localKey === '_reviveTickets')  _reviveTickets++;
    else if (localKey === '_shieldScrolls')  _shieldScrolls++;
    else if (localKey === '_expBoosts')      _expBoosts++;
    else if (localKey === '_warpScrolls')    _warpScrolls++;
    else if (localKey === '_energyDrinks')   _energyDrinks++;
    console.warn('[Inventory] 消耗网络失败:', err);
    if (typeof onFail === 'function') onFail();
  });
}

/** 复活券：Game Over 时点击使用 */
function _useTicketToRevive() {
  var _QM = require('./js/quests').QuestManager;
  if (!_QM.useReviveVoucher()) return;
  _reviveTickets = Math.max(0, _reviveTickets - 1);
  _doRevive();
}

/** 护盾卷轴：开局自动检测并消耗，给玩家附加1层护盾 */
function _applyShieldScrollIfAvailable() {
  if (_shieldScrolls <= 0 || _shieldActiveThisGame) return;
  _consumeItem('shield_scroll', function() {
    _shieldActiveThisGame = true;
    if (player && typeof player.addShield === 'function') {
      player.addShield(1);
    } else if (player) {
      // 兼容：直接设置护盾层数属性
      player.shieldCount = (player.shieldCount || 0) + 1;
    }
    wx.showToast({ title: '🛡️ 护盾卷轴已激活！', icon: 'none', duration: 1500 });
    console.log('[Item] 护盾卷轴已激活');
  }, function() {
    console.warn('[Item] 护盾卷轴激活失败');
  });
}

/** 经验加成券：开局自动检测并消耗，本局击杀计数×2（影响排行榜记录） */
function _applyExpBoostIfAvailable() {
  if (_expBoosts <= 0 || _expBoostActiveThisGame) return;
  _consumeItem('exp_boost', function() {
    _expBoostActiveThisGame = true;
    // 通知 GameManager 启用击杀双倍记录
    if (game && typeof game.setKillMultiplier === 'function') {
      game.setKillMultiplier(2);
    } else if (game) {
      game._killMultiplier = 2;
    }
    wx.showToast({ title: '⚡ 经验加成已激活！击杀×2记录', icon: 'none', duration: 1800 });
    console.log('[Item] 经验加成券已激活');
  }, function() {
    console.warn('[Item] 经验加成券激活失败');
  });
}

/** 能量饮料：开局自动检测并消耗，给玩家+1条命（最多4命） */
function _applyEnergyDrinkIfAvailable() {
  if (_energyDrinks <= 0 || _extraLifeActiveThisGame) return;
  _consumeItem('energy_drink', function() {
    _extraLifeActiveThisGame = true;
    if (player) {
      player.lives = Math.min((player.lives || 3) + 1, 4);
    }
    wx.showToast({ title: '🧃 能量饮料！+1条命', icon: 'none', duration: 1500 });
    console.log('[Item] 能量饮料已激活，当前命数:', player && player.lives);
  }, function() {
    console.warn('[Item] 能量饮料激活失败');
  });
}

/** 传送卷轴：游戏内手动使用，清空屏幕所有普通敌人（不含Boss） */
function _useWarpScroll() {
  if (_warpScrolls <= 0 || !game || game.state !== 'playing') return;
  _consumeItem('warp_scroll', function() {
    // 清空普通敌人
    var cleared = 0;
    if (game.enemies) {
      for (var i = 0; i < game.enemies.length; i++) {
        var e = game.enemies[i];
        if (e && e.alive && !e.isBoss) {
          e.alive = false;
          cleared++;
          // 产生消除特效
          if (typeof ExplosionManager !== 'undefined') {
            ExplosionManager.explode(e.x, e.y, { r: 100, g: 200, b: 255 }, 10, 6, 2.5);
          }
        }
      }
    }
    wx.showToast({ title: '🌀 传送卷轴！清除' + cleared + '个敌人', icon: 'none', duration: 1500 });
    console.log('[Item] 传送卷轴已使用，清除敌人:', cleared);
  }, function() {
    wx.showToast({ title: '传送卷轴使用失败', icon: 'none' });
  });
}

// ── 游戏内传送卷轴快捷按钮坐标（右上角）──
const WARP_BTN_R  = 28;   // 圆形按钮半径
function _getWarpBtnXY() {
  // 右上角：距右边 16px，距上边 16px（横屏）
  return { x: VW - 16 - WARP_BTN_R, y: 16 + WARP_BTN_R };
}
function isInsideWarpBtn(tx, ty) {
  const b = _getWarpBtnXY();
  const dx = tx - b.x, dy = ty - b.y;
  return dx * dx + dy * dy <= WARP_BTN_R * WARP_BTN_R;
}

/** 绘制游戏内传送卷轴按钮（右上角，仅有卷轴时显示） */
function _drawWarpBtn() {
  if (_warpScrolls <= 0) return;
  if (!game || game.state !== 'playing') return;
  const b = _getWarpBtnXY();
  ctx.save();
  ctx.shadowColor = 'rgba(100,200,255,0.5)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(b.x, b.y, WARP_BTN_R, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20,30,60,0.82)';
  ctx.fill();
  ctx.strokeStyle = '#64C8FF';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🌀', b.x, b.y - 2);
  ctx.font = 'bold 10px sans-serif';
  ctx.fillStyle = '#64C8FF';
  ctx.fillText(_warpScrolls, b.x, b.y + 14);
}

// ── 请求订阅消息权限（在合适时机调用） ──
// 模板ID 需在微信公众平台申请后填入

// 各模板ID变量（便于单独调用）
const _WX_TMPL_REWARD      = 'TcFiafeozvuVud3T4eQnwBdTW2LpKYfF3TUkkzCdC4I';  // 奖励到账通知
const _WX_TMPL_CHALLENGED  = 'c2TOHx_kyy57_36tZTzi6iDn1BJRmJlu-eBP7z2Okd8';  // 被挑战通知
const _WX_TMPL_RESULT      = 'PE7vM9JISOD0VVLBF3cYHKOl0S5ojyevGgOF8SCOYMo';  // 擂台赛结果
const _WX_TMPL_DAILY_LOGIN = 'TdDKZZ1g103JowDmx3PzwMJdDjNcDnmhbWe_kbQCYKk';  // 每日登录奖励通知

// 所有模板ID数组（用于批量订阅）
const _WX_SUBSCRIBE_TMPL_IDS = [
  _WX_TMPL_REWARD,
  _WX_TMPL_CHALLENGED,
  _WX_TMPL_RESULT,
  _WX_TMPL_DAILY_LOGIN,
];

/** 申请订阅消息权限（在用户主动触发擂台赛时调用，避免被判为滥用） */
function _requestSubscribeMessages() {
  if (!_WX_SUBSCRIBE_TMPL_IDS.length) return;
  try {
    wx.requestSubscribeMessage({
      tmplIds: _WX_SUBSCRIBE_TMPL_IDS,
      success: function(res) {
        console.log('[Subscribe] 订阅结果:', JSON.stringify(res));
      },
      fail: function(err) {
        console.warn('[Subscribe] 订阅失败:', err);
      },
    });
  } catch (e) {
    console.warn('[Subscribe] requestSubscribeMessage 不可用:', e);
  }
}

/** 申请每日登录奖励订阅权限（在用户打开每日登录页面时调用） */
function _requestDailyLoginSubscribe() {
  if (!_WX_TMPL_DAILY_LOGIN) return;
  try {
    wx.requestSubscribeMessage({
      tmplIds: [_WX_TMPL_DAILY_LOGIN],
      success: function(res) {
        console.log('[Subscribe] 每日登录订阅结果:', JSON.stringify(res));
      },
      fail: function(err) {
        console.warn('[Subscribe] 每日登录订阅失败:', err);
      },
    });
  } catch (e) {
    console.warn('[Subscribe] requestSubscribeMessage 不可用:', e);
  }
}

/** 发送每日登录奖励通知（示例） */
function _sendDailyLoginNotify(rewardName, rewardItem, woolValue, rewardCount, tips, dayStreak) {
  _cloudPost('/api/notify/daily-login', {
    rewardName: rewardName || '每日登录奖励',
    rewardItem: rewardItem || '游戏道具',
    woolValue: woolValue || 100,
    rewardCount: rewardCount || 1,
    tips: tips,
    dayStreak: dayStreak,
  }, function(result) {
    console.log('[DailyLogin] 通知发送结果:', result);
  }, function(err) {
    console.warn('[DailyLogin] 通知发送失败:', err);
  });
}

// ========== 擂台赛进行中上报 + 奖励监听 ==========
let _isChallengeMode = false;    // 本局是否由擂台赛 onChallengeStart 触发

/** 每波清关时调用：向擂台赛实时上报当前波次分数 */
function _challengeMiddleUpdate(wave) {
  if (!_isChallengeMode) return;
  var rm = _getRankManager();
  if (!rm || typeof rm.middleUpdate !== 'function') return;
  try {
    rm.middleUpdate({
      scoreKey: RANK_SCORE_KEY,
      score: wave | 0,
      success: function() { console.log('[Challenge] middleUpdate wave=' + wave); },
      fail: function(err) { console.warn('[Challenge] middleUpdate fail', err); },
    });
  } catch (e) { /* silent */ }
}

/** 擂台赛结束上报最终分数（game over 时调用，微信自动弹结算页） */
function _challengeFinalUpdate(wave) {
  if (!_isChallengeMode) return;
  _isChallengeMode = false;
  var rm = _getRankManager();
  if (!rm || typeof rm.update !== 'function') return;
  try {
    rm.update({
      scoreKey: RANK_SCORE_KEY,
      score: wave | 0,
      success: function(res) { console.log('[Challenge] finalUpdate success', res); },
      fail: function(err) { console.warn('[Challenge] finalUpdate fail', err); },
    });
  } catch (e) { /* silent */ }
}

/** 监听微信官方组件信息变化（擂台赛奖励领取） */
function _initChallengeRewardsListener() {
  try {
    if (typeof wx.onOfficialComponentsInfoChange !== 'function') return;
    wx.onOfficialComponentsInfoChange(function(info) {
      try {
        var detail = info &&
          info.challengeRewardsComponentInfo &&
          info.challengeRewardsComponentInfo.receiveDetail;
        if (!detail) return;
        console.log('[Challenge] 奖励领取 awardResult=' + detail.awardResult);
        if (detail.awardResult === 1 || detail.awardResult === 2) {
          // 有奖励领取成功：刷新全量背包
          _loadInventory(function() {
            const msgs = [];
            if (_reviveTickets  > 0) msgs.push('复活券×' + _reviveTickets);
            if (_shieldScrolls  > 0) msgs.push('护盾卷轴×' + _shieldScrolls);
            if (_expBoosts      > 0) msgs.push('经验加成×' + _expBoosts);
            if (_warpScrolls    > 0) msgs.push('传送卷轴×' + _warpScrolls);
            if (_energyDrinks   > 0) msgs.push('能量饮料×' + _energyDrinks);
            if (msgs.length > 0) {
              wx.showToast({ title: '🎁 ' + msgs.join('  '), icon: 'none', duration: 2500 });
            }
          });
        }
      } catch (e) { /* silent */ }
    });
    console.log('[Challenge] 奖励监听已注册');
  } catch (e) {
    console.warn('[Challenge] onOfficialComponentsInfoChange 不可用:', e);
  }
}

// ========== 触摸事件 ==========
wx.onTouchStart(function (res) {
  if (!_gameReady) return;  // 横屏初始化完成前忽略触摸
  for (let i = 0; i < res.changedTouches.length; i++) {
    const t = res.changedTouches[i];
    const _tp = _transformTouch(t.clientX, t.clientY);
    const tx = _tp.x; const ty = _tp.y; const id = t.identifier;

    // 菜单场景处理
    if (Menu.getScene() !== 'playing') {
      Menu.onTouchStart(tx, ty, id);
      if (Menu.onTouch(tx, ty)) {
        // 如果从菜单切到 playing，启动游戏
        if (Menu.getScene() === 'playing') {
          try {
            restartGame();
            // Boss 测试模式：跳过常规波次直接进入指定 Boss 战
            if (Menu.bossTestMode && Menu.bossTestId) {
              game.startBossTest(Menu.bossTestId, perfNow(), player.x, player.y, MW, MH, player);
              Menu.bossTestMode = false;
              Menu.bossTestId = '';
            }
          } catch (startErr) {
            // 启动异常：记录并退回菜单，避免卡在 playing 白屏
            console.error('[start] restartGame failed:', startErr && startErr.stack || startErr);
            try {
              wx.setStorageSync && wx.setStorageSync('assassin_last_loop_error',
                'restartGame: ' + ((startErr && startErr.message) || startErr) + '\n' + ((startErr && startErr.stack) || ''));
            } catch (_se) {}
            Menu.goTo('menu');
          }
        }
      }
      return;
    }

    // ─── 游戏进行中 ───
    // 分享卡片弹窗最优先（gameover + 暂停状态下都需要响应）
    if (_shareCardShown && game && game.state === 'gameover') {
      if (_shareCardCancelBtn) {
        var _scb = _shareCardCancelBtn;
        if (tx >= _scb.x && tx <= _scb.x + _scb.w && ty >= _scb.y && ty <= _scb.y + _scb.h) {
          _shareCardShown = false; _shareCardDismissed = true; return;
        }
      }
      if (_shareCardShareBtn && !_shareCardGenerating) {
        var _ssb = _shareCardShareBtn;
        if (tx >= _ssb.x && tx <= _ssb.x + _ssb.w && ty >= _ssb.y && ty <= _ssb.y + _ssb.h) {
          _shareCardGenerating = true; _shareGameResult(); return;
        }
      }
      // 点卡片内其他区域不关闭，吞掉事件
      return;
    }

    // 暂停状态：只响应继续按钮（遮罩消失后才显示）
    if (_gamePaused) {
      if (!_shareReviveMask && isInsideContinueBtn(tx, ty)) {
        _gamePaused = false;
        _pausedByShare = false;
        // 如果是分享复活返回，此时才真正执行复活
        if (_pendingRevive) {
          _pendingRevive = false;
          _doShareRevive();
        }
      }
      return;
    }

    // ── 开局选角色面板 ──────────────────────────────────────────────────────────
    if (game && game.state === 'charSelect') {
      game.onCharSelectTouch(tx, ty, player, VW, VH);
      return;
    }

    // ── 进化选择面板 ──────────────────────────────────────────────────────────
    if (game && game.state === 'evolutionSelect') {
      game.onUpgradeTouch(tx, ty, player, VW, VH);
      return;
    }

    if (game && game.state === 'gameover') {
      if (isInsideShareBtn(tx, ty)) {
        _shareGameResult();
        return;
      }
      if (!_hasSharedReviveThisGame && isInsideReviveBtn(tx, ty)) {
        _shareToRevive();
        return;
      }
      if (isInsideAdReviveBubble(tx, ty)) {
        _tryAdRevive();
        return;
      }
      if (isInsideTicketBtn(tx, ty)) {
        var _QMuse = require('./js/quests').QuestManager;
        if (_QMuse.hasReviveVoucher()) {
          _useTicketToRevive();
        } else {
          wx.showToast && wx.showToast({ title: '暂无复活券', icon: 'none', duration: 1500 });
        }
        return;
      }
      if (isInsideChallengeBtn(tx, ty)) {
        wx.showModal && wx.showModal({
          title: '🥊 擂台赛',
          content: '敬请期待！擂台赛功能即将上线，届时可与好友一较高下。',
          showCancel: false,
          confirmText: '期待一下',
        });
        return;
      }
      if (isInsideBtn(tx, ty)) {
        // 记录得分并上传排行榜后回到主菜单
        _saveAndUploadScore();
        Menu.goTo('menu');
      }
      if (isInsideRestartBtn(tx, ty)) {
        _saveAndUploadScore();
        restartGame();
      }
      return;
    }

    // C：升级卡选择 → 转发给 GameManager 处理
    // ★ 游戏进行中：传送卷轴快捷按钮
    if (game && game.state === 'playing' && _warpScrolls > 0 && isInsideWarpBtn(tx, ty)) {
      _useWarpScroll();
      return;
    }

    // Bot 模式：屏蔽摇杆触摸（上方菜单/暂停/升级卡已处理）
    if (_autoBotEnabled) return;

    // 桌面端：游戏内左键不再触发摇杆（移动=键盘、蓄力瞬移=右键），
    // 菜单/暂停/升级卡等按钮已在上面处理，不受影响
    if (window.__IS_DESKTOP__) return;

    // 基于到摇杆中心的距离判断归属（避免右摇杆落在左半屏被误分配）
    const dL = (tx - L_CX) * (tx - L_CX) + (ty - L_CY) * (ty - L_CY);
    const dR = (tx - R_CX) * (tx - R_CX) + (ty - R_CY) * (ty - R_CY);
    const preferLeft = dL <= dR;

    if (preferLeft && joy.left.id === null) {
      joy.left.id = id; joy.left.active = true;
      _joyCalc(joy.left, tx, ty, L_CX, L_CY);
    } else if (!preferLeft && joy.right.id === null) {
      joy.right.id = id; joy.right.active = true;
      _joyCalc(joy.right, tx, ty, R_CX, R_CY);
      if (player && !player.isTeleporting && !player.isFrozen()) {
        player.isCharging = true;
        player.chargeStartTime = perfNow();
        player.chargeProgress = 0;
        player.isCharged = false;
      }
    } else if (preferLeft && joy.left.id !== null && joy.right.id === null) {
      // 左摇杆已占用，分配给右摇杆
      joy.right.id = id; joy.right.active = true;
      _joyCalc(joy.right, tx, ty, R_CX, R_CY);
      if (player && !player.isTeleporting && !player.isFrozen()) {
        player.isCharging = true;
        player.chargeStartTime = perfNow();
        player.chargeProgress = 0;
        player.isCharged = false;
      }
    } else if (!preferLeft && joy.right.id !== null && joy.left.id === null) {
      // 右摇杆已占用，分配给左摇杆
      joy.left.id = id; joy.left.active = true;
      _joyCalc(joy.left, tx, ty, L_CX, L_CY);
    }
  }
});

wx.onTouchMove(function (res) {
  if (!_gameReady) return;
  for (let i = 0; i < res.changedTouches.length; i++) {
    const t = res.changedTouches[i]; const id = t.identifier;
    const _tp = _transformTouch(t.clientX, t.clientY);

    // 菜单场景：处理滚动
    if (Menu.getScene() !== 'playing') {
      Menu.onTouchMove(_tp.x, _tp.y, id);
      continue;
    }

    // Bot 模式：不处理摇杆移动
    if (_autoBotEnabled) continue;

    if (joy.left.id === id) {
      _joyCalc(joy.left, _tp.x, _tp.y, L_CX, L_CY);
    }
    if (joy.right.id === id) {
      _joyCalc(joy.right, _tp.x, _tp.y, R_CX, R_CY);
      if (player && player.isCharging) {
        player.updateTargetFromJoystick(joy.right.dx, joy.right.dy, joy.right.dist);
      }
    }
  }
});

wx.onTouchEnd(function (res) {
  if (!_gameReady) return;
  for (let i = 0; i < res.changedTouches.length; i++) {
    const t = res.changedTouches[i]; const id = t.identifier;

    // 菜单场景：结束滚动追踪
    if (Menu.getScene() !== 'playing') {
      const _tp = _transformTouch(t.clientX, t.clientY);
      Menu.onTouchEnd(_tp.x, _tp.y, id);
      continue;
    }

    // Bot 模式：不处理摇杆松开（防止覆盖 Bot 蓄力状态）
    if (_autoBotEnabled) continue;

    if (joy.left.id === id) {
      joy.left.id = null; joy.left.active = false;
      joy.left.dx = 0; joy.left.dy = 0; joy.left.rawDx = 0; joy.left.rawDy = 0; joy.left.dist = 0;
      joy.left.smoothDx = 0; joy.left.smoothDy = 0; joy.left.smoothDist = 0;
    }
    if (joy.right.id === id) {
      if (player) {
        if (player.isCharged && player.targetX !== null && !player.isTeleporting) {
          player.startTeleport();
        } else {
          player.cancelCharge();
        }
      }
      joy.right.id = null; joy.right.active = false;
      joy.right.dx = 0; joy.right.dy = 0; joy.right.rawDx = 0; joy.right.rawDy = 0; joy.right.dist = 0;
    }
  }
});

wx.onTouchCancel(function (res) {
  if (!_gameReady) return;
  for (let i = 0; i < res.changedTouches.length; i++) {
    const t = res.changedTouches[i]; const id = t.identifier;
    if (joy.left.id === id) {
      joy.left.id = null; joy.left.active = false;
      joy.left.dx = 0; joy.left.dy = 0; joy.left.rawDx = 0; joy.left.rawDy = 0; joy.left.dist = 0;
      joy.left.smoothDx = 0; joy.left.smoothDy = 0; joy.left.smoothDist = 0;
    }
    if (joy.right.id === id) {
      if (player) {
        player.cancelCharge();
      }
      joy.right.id = null; joy.right.active = false;
      joy.right.dx = 0; joy.right.dy = 0; joy.right.rawDx = 0; joy.right.rawDy = 0; joy.right.dist = 0;
    }
  }
});

// ========== 桌面键鼠支持（Web 版适配，触屏不受影响） ==========
// 键盘 WASD / 方向键 → 移动（左摇杆）；鼠标右键按住 → 蓄力，松开 → 朝鼠标方向瞬移（右摇杆）
(function _initDesktopControls() {
  var keys = {};
  var aiming = false;
  var KB_JOY_ID = -2; // 键盘移动的虚拟触点 id

  function applyKeyboard() {
    var dx = 0, dy = 0;
    if (keys['KeyW'] || keys['ArrowUp']) dy -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) dy += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) dx -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) dx += 1;

    if (dx !== 0 || dy !== 0) {
      var len = Math.sqrt(dx * dx + dy * dy);
      joy.left.id = KB_JOY_ID;
      joy.left.active = true;
      joy.left.dx = dx / len;
      joy.left.dy = dy / len;
      joy.left.dist = 1;
    } else if (joy.left.id === KB_JOY_ID) {
      joy.left.id = null;
      joy.left.active = false;
      joy.left.dx = 0; joy.left.dy = 0; joy.left.dist = 0;
    }
  }

  function onKey(e, down) {
    var code = e.code || e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(code) >= 0) e.preventDefault();
    keys[code] = down;
    applyKeyboard();
  }
  window.addEventListener('keydown', function (e) { onKey(e, true); });
  window.addEventListener('keyup', function (e) { onKey(e, false); });
  window.addEventListener('blur', function () { keys = {}; applyKeyboard(); });

  function aimAt(mx, my) {
    if (!player) return;
    var wx = mx + camera.x; // 屏幕坐标 → 世界坐标（考虑摄像机偏移）
    var wy = my + camera.y;
    var dx = wx - player.x;
    var dy = wy - player.y;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) { dx = 0; dy = 0; } else { dx /= len; dy /= len; }
    joy.right.dx = dx;
    joy.right.dy = dy;
    joy.right.dist = 1;
    if (player.isCharging) {
      player.updateTargetFromJoystick(dx, dy, 1);
    }
  }

  window.addEventListener('mousedown', function (e) {
    if (e.button !== 2) return; // 只处理右键
    e.preventDefault();
    if (!_gameReady || Menu.getScene() !== 'playing') return;
    aiming = true;
    if (player && !player.isTeleporting && !player.isFrozen()) {
      joy.right.id = -3;
      joy.right.active = true;
      player.isCharging = true;
      player.chargeStartTime = perfNow();
      player.chargeProgress = 0;
      player.isCharged = false;
    }
    aimAt(e.clientX, e.clientY);
  });
  window.addEventListener('mousemove', function (e) {
    if (aiming) aimAt(e.clientX, e.clientY);
  });
  window.addEventListener('mouseup', function (e) {
    if (e.button !== 2 || !aiming) return;
    aiming = false;
    joy.right.id = null;
    joy.right.active = false;
    joy.right.dx = 0; joy.right.dy = 0; joy.right.dist = 0;
    if (player) {
      if (player.isCharged && player.targetX !== null && !player.isTeleporting) {
        player.startTeleport();
      } else {
        player.cancelCharge();
      }
    }
  });
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });
})();

// ========== 地图背景绘制 ==========
function drawMapBackground() {
  // Material 浅色网格
  ctx.save();
  ctx.strokeStyle = 'rgba(0,0,0,0.04)';
  ctx.lineWidth = 1;

  const gridSize = 80;
  const startX = Math.floor(camera.x / gridSize) * gridSize;
  const startY = Math.floor(camera.y / gridSize) * gridSize;
  const endX = camera.x + VW;
  const endY = camera.y + VH;

  for (let gx = startX; gx <= endX; gx += gridSize) {
    ctx.beginPath();
    ctx.moveTo(gx, camera.y);
    ctx.lineTo(gx, camera.y + VH);
    ctx.stroke();
  }
  for (let gy = startY; gy <= endY; gy += gridSize) {
    ctx.beginPath();
    ctx.moveTo(camera.x, gy);
    ctx.lineTo(camera.x + VW, gy);
    ctx.stroke();
  }

  // 地图边界（Teal 色警戒线）
  ctx.strokeStyle = 'rgba(0,150,136,0.25)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, MW - 4, MH - 4);

  // 内侧淡色渐变条
  const borderW = 30;
  ctx.fillStyle = 'rgba(0,150,136,0.03)';
  ctx.fillRect(0, 0, borderW, MH);
  ctx.fillRect(MW - borderW, 0, borderW, MH);
  ctx.fillRect(0, 0, MW, borderW);
  ctx.fillRect(0, MH - borderW, MW, borderW);

  ctx.restore();
}

// ========== 图腾系统 ==========
// ========== 图腾系统（两个敌方图腾，位于1、3点位） ==========
// 位置1(812,562)、位置2(1218,562)=玩家出生、位置3(1624,562)
function _makeTotem(x) {
  return {
    x: x, y: 562,
    DEBUFFS: [
      { id:'enemy_speed',  label:'敌人移速+20%', icon:'💨', color:{r:230,g:80,b:50}  },
      { id:'no_drops',     label:'击杀不掉碎片', icon:'🚫', color:{r:180,g:50,b:180} },
      { id:'more_enemies', label:'怪物数量+30%', icon:'👾', color:{r:200,g:100,b:30} },
      { id:'enemy_shield', label:'怪物带护盾',   icon:'🛡', color:{r:80,g:80,b:220}  },
    ],
    debuff: null,
    alive: true, hp: 3, maxHp: 3,
    reset: function(wave) {
      this.alive = true;
      this.hp = Math.max(3, wave || 1);
      this.maxHp = this.hp;
      this.debuff = this.DEBUFFS[Math.floor(Math.random() * this.DEBUFFS.length)];
    },
    checkTeleportHit: function(fromX, fromY, toX, toY) {
      if (!this.alive) return false;
      var dx = toX - fromX; var dy = toY - fromY;
      var len = Math.sqrt(dx*dx + dy*dy) || 1;
      var ndx = dx/len; var ndy = dy/len;
      var ex = this.x - fromX; var ey = this.y - fromY;
      var proj = ex*ndx + ey*ndy;
      if (proj < 0 || proj > len) return false;
      var perpX = ex - proj*ndx; var perpY = ey - proj*ndy;
      if (perpX*perpX + perpY*perpY < 40*40) {
        this.hp--;
        if (this.hp <= 0) {
          this.alive = false;
          this.debuff = null;
          if (typeof ExplosionManager !== 'undefined') {
            ExplosionManager.explode(this.x, this.y, {r:255,g:180,b:50}, 24, 14, 4.5);
          }
        }
        return true;
      }
      return false;
    },
    getDebuff: function() {
      if (!this.alive || !this.debuff) return null;
      return this.debuff;
    },
    update: function(now, player) {},
    draw: function(ctx, now) {
      var pulse = 0.7 + 0.3 * Math.sin(now * 0.004);
      var hpPct = this.alive ? (this.hp / this.maxHp) : 0;
      var c = this.alive ? (this.debuff ? this.debuff.color : {r:230,g:80,b:50}) : {r:100,g:100,b:100};
      function rgba(c,a) { return 'rgba('+c.r+','+c.g+','+c.b+','+a+')'; }
      ctx.save(); ctx.globalAlpha = this.alive ? 1.0 : 0.3;
      var grd = ctx.createRadialGradient(this.x,this.y,0,this.x,this.y,90);
      grd.addColorStop(0,rgba(c,0.18)); grd.addColorStop(1,rgba(c,0));
      ctx.fillStyle=grd; ctx.beginPath(); ctx.arc(this.x,this.y,90,0,Math.PI*2); ctx.fill();
      var bW=14,tW=7,h=40;
      ctx.beginPath();
      ctx.moveTo(this.x-bW/2,this.y+h/2); ctx.lineTo(this.x+bW/2,this.y+h/2);
      ctx.lineTo(this.x+tW/2,this.y-h/2); ctx.lineTo(this.x-tW/2,this.y-h/2);
      ctx.closePath();
      ctx.fillStyle=rgba(c,0.8); ctx.fill();
      ctx.strokeStyle=rgba(c,1); ctx.lineWidth=1.5; ctx.stroke();
      var ballR=9+3*pulse, ballY=this.y-h/2-ballR*0.4;
      ctx.beginPath(); ctx.arc(this.x,ballY,ballR*0.75,0,Math.PI*2);
      ctx.fillStyle=rgba(c,0.93); ctx.fill();
      var bGrd=ctx.createRadialGradient(this.x,ballY,0,this.x,ballY,ballR*3);
      bGrd.addColorStop(0,rgba(c,0.38)); bGrd.addColorStop(1,rgba(c,0));
      ctx.fillStyle=bGrd; ctx.beginPath(); ctx.arc(this.x,ballY,ballR*3,0,Math.PI*2); ctx.fill();
      var barX=this.x-20, barY=this.y+h/2+7;
      ctx.fillStyle='rgba(0,0,0,0.25)'; roundRect(ctx,barX,barY,40,5,2); ctx.fill();
      if (hpPct>0) { ctx.fillStyle=rgba(c,0.9); roundRect(ctx,barX,barY,40*hpPct,5,2); ctx.fill(); }
      ctx.font='bold 11px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='bottom';
      ctx.fillStyle=rgba(c,1);
      // 存活时显示 debuff 功能标签（用 debuff 颜色），摧毁时显示灰色
      if (this.alive && this.debuff) {
        // debuff 标签（用主色，醒目）
        ctx.font='bold 11px sans-serif';
        ctx.fillStyle=rgba(this.debuff.color, 1);
        ctx.fillText(this.debuff.label, this.x, ballY-ballR*3-4);
        // "瞬移穿过可击破" 提示（小字，白色半透）
        ctx.font='9px sans-serif';
        ctx.fillStyle='rgba(255,255,255,0.65)';
        ctx.fillText('瞬移穿过可击破', this.x, ballY-ballR*3-18);
      } else if (!this.alive) {
        ctx.font='bold 11px sans-serif';
        ctx.fillStyle='rgba(160,160,160,0.7)';
        ctx.fillText('已摧毁', this.x, ballY-ballR*3-4);
      }
      ctx.globalAlpha=1; ctx.restore();
    },
  };
}
var TotemManager = {
  totems: [], // 暂时隐藏，设计待定
  // 兼容旧的单图腾接口（取第一个存活的）
  get x() { return this.totems[0].x; },
  get y() { return this.totems[0].y; },
  get alive() { return this.totems.some(function(t){return t.alive;}); },
  get debuff() {
    for (var i=0;i<this.totems.length;i++) if (this.totems[i].alive && this.totems[i].debuff) return this.totems[i].debuff;
    return null;
  },
  reset: function(wave) { this.totems.forEach(function(t){t.reset(wave);}); },
  checkTeleportHit: function(fromX, fromY, toX, toY) {
    var hit = false;
    this.totems.forEach(function(t){ if (t.checkTeleportHit(fromX,fromY,toX,toY)) hit=true; });
    return hit;
  },
  getDebuff: function() { return this.debuff; },
  // 合并所有存活图腾的 debuff（取首个有效的，多个图腾各自独立生效）
  getActiveDebuffs: function() {
    return this.totems.filter(function(t){return t.alive && t.debuff;}).map(function(t){return t.debuff;});
  },
  update: function(now, player) {},
  draw: function(ctx, now) { this.totems.forEach(function(t){t.draw(ctx,now);}); },
};
if (typeof GameGlobal !== 'undefined') GameGlobal.TotemManager = TotemManager;

// AllyTotem stub（防止旧引用报错）
var AllyTotem = { x:0, y:0, alive:false, hp:0, maxHp:0, buff:null,
  reset:function(){}, draw:function(){} };
if (typeof GameGlobal !== 'undefined') GameGlobal.AllyTotem = AllyTotem;

// ========== 小地图 ==========
function drawMinimap() {
  const mmW = 100; const mmH = mmW * (MH / MW);
  const mmX = SAFE_LEFT + 12;
  const mmY = 12 + SAFE_TOP;

  ctx.save();
  // Material Card 风格小地图
  ctx.shadowColor = 'rgba(0,0,0,0.12)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, mmX - 2, mmY - 2, mmW + 4, mmH + 4, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
  ctx.restore();

  // 边框
  roundRect(ctx, mmX - 2, mmY - 2, mmW + 4, mmH + 4, 6);
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 地图区域
  ctx.fillStyle = '#FAFAFA';
  ctx.fillRect(mmX, mmY, mmW, mmH);

  // 道具标记（黄色）
  for (let pui = 0; pui < ObstacleManager.powerups.length; pui++) {
    var pu = ObstacleManager.powerups[pui];
    if (!pu.alive) continue;
    var pux = mmX + (pu.x / MW) * mmW;
    var puy = mmY + (pu.y / MH) * mmH;
    ctx.beginPath(); ctx.arc(pux, puy, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,193,7,0.7)'; ctx.fill();
  }

  // 敌方图腾标记（两个，摧毁后灰色）
  TotemManager.totems.forEach(function(tm) {
    var _tmx = mmX + (tm.x / MW) * mmW;
    var _tmy = mmY + (tm.y / MH) * mmH;
    var _tmc = tm.alive && tm.debuff ? 'rgba('+tm.debuff.color.r+','+tm.debuff.color.g+','+tm.debuff.color.b+',0.9)' : '#888888';
    ctx.beginPath(); ctx.arc(_tmx, _tmy, 3, 0, Math.PI * 2);
    ctx.fillStyle = _tmc; ctx.fill();
    ctx.beginPath(); ctx.arc(_tmx, _tmy, 3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  });

  // 视口范围（Teal 框）
  const vpX = mmX + (camera.x / MW) * mmW;
  const vpY = mmY + (camera.y / MH) * mmH;
  const vpW = (VW / MW) * mmW;
  const vpH = (VH / MH) * mmH;
  ctx.strokeStyle = 'rgba(0,150,136,0.5)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(vpX, vpY, vpW, vpH);

  // 敌人点（红色）
  if (game) {
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i];
      if (!e.alive || e.dying) continue;
      const ex = mmX + (e.x / MW) * mmW;
      const ey = mmY + (e.y / MH) * mmH;
      if (e.isDecoy && e.baseSpeed === 0) {
        // 玩家诱饵：蓝色大点 + 外圈光晕 + 闪烁
        const blinkAlpha = 0.7 + 0.3 * Math.abs(Math.sin(perfNow() * 0.005));
        // 外圈光晕
        ctx.beginPath(); ctx.arc(ex, ey, 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(80,180,255,' + (blinkAlpha * 0.3).toFixed(2) + ')';
        ctx.fill();
        // 主体点
        ctx.beginPath(); ctx.arc(ex, ey, 3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(80,180,255,' + blinkAlpha.toFixed(2) + ')';
        ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(ex, ey, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#F44336';
        ctx.fill();
      }
    }
  }

  // Boss 点（橙红色大点 + 外圈光晕 + 闪烁）
  if (game && game.currentBoss && game.currentBoss.alive && !game.currentBoss.dying) {
    const bx = mmX + (game.currentBoss.x / MW) * mmW;
    const by = mmY + (game.currentBoss.y / MH) * mmH;
    const bBlink = 0.75 + 0.25 * Math.abs(Math.sin(perfNow() * 0.003));
    // 外圈光晕
    ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,100,0,' + (bBlink * 0.25).toFixed(2) + ')';
    ctx.fill();
    // 主体点
    ctx.beginPath(); ctx.arc(bx, by, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,80,0,' + bBlink.toFixed(2) + ')';
    ctx.fill();
    // 白色内核
    ctx.beginPath(); ctx.arc(bx, by, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fill();
  }

  // 本地玩家点（Teal）
  if (player) {
    const px = mmX + (player.x / MW) * mmW;
    const py = mmY + (player.y / MH) * mmH;
    ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#009688';
    ctx.fill();
  }
}

// ========== 主循环 ==========
let _loopFrameCount = 0; // 用于跳帧优化
let _loopCrashCount = 0; // 累计崩溃次数（调试用）
let _lastFrameTime = 0;  // 上一帧时间戳（ms, perfNow），用于计算 dt
let _hashParticlesBuf = []; // 复用 buffer，避免每帧 alloc 新数组（优化 #3）

// 外壳：确保任何一帧抛异常都不会断掉 rAF 链（防白屏卡死）
function loop() {

  try {
    _loopBody();
  } catch (err) {
    _loopCrashCount++;
    var _errMsg = (err && err.message) || String(err);
    var _errStack = (err && err.stack) || '(no stack)';
    // 只记录前 5 次详细日志，避免控制台被刷爆
    if (_loopCrashCount <= 5) {
      console.error('[loop] frame error #' + _loopCrashCount + ' msg: ' + _errMsg);
      console.error('[loop] frame error #' + _loopCrashCount + ' stack:\n' + _errStack);
      // 额外调试信息：当前游戏状态快照
      try {
        console.error('[loop] ctx: menuScene=' + (typeof Menu !== 'undefined' ? Menu.getScene() : '?') +
          ' gameState=' + (game && game.state) +
          ' playerNull=' + (player == null) +
          ' botEnabled=' + _autoBotEnabled);
      } catch (ce) {}
    }
    // 把异常画到屏幕上，避免只看到白屏而拿不到线索（真机/工具都适用）
    try {
      wx.setStorageSync && wx.setStorageSync('assassin_last_loop_error', _errMsg + '\n' + _errStack);
    } catch (_se) {}
    try {
      _applyBaseTransform();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, VW || 400, VH || 300);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillStyle = '#C62828';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('[loop error] ' + String(_errMsg).slice(0, 120), 12, 12);
      ctx.font = '11px monospace';
      var _stackLines = String(_errStack).split('\n').slice(1, 9);
      for (var _li = 0; _li < _stackLines.length; _li++) {
        ctx.fillText(_stackLines[_li].slice(0, 110), 12, 34 + _li * 14);
      }
    } catch (_drawErr) {}
    // 不论是否成功，都必须再调度下一帧，否则画面会冻住
    try { requestAnimationFrame(loop); } catch (e) {}
  }
}

function _loopBody() {
  _loopFrameCount++;
  // 游戏未就绪时只绘制 loading 画面
  if (!_gameReady) {
    // 调试：记录 canvas 状态


    _applyBaseTransform();
    ctx.fillStyle = '#FAFAFA';
    ctx.fillRect(0, 0, VW || 400, VH || 300);

    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = '#757575';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(TEXTS.common.loading, (VW || 400) / 2, (VH || 300) / 2);

    // 调试日志

    requestAnimationFrame(loop);
    return;
  }

  const now = perfNow();

  // ─── 帧 dt（秒）：用于 dt 化的移动/平滑计算 ───
  // clamp 到 [1/120, 1/20]，防止卡顿瞬间产生"大跳跃"把玩家弹出地图
  if (!_lastFrameTime) _lastFrameTime = now;
  var _dt = (now - _lastFrameTime) / 1000;
  if (_dt < 0.00833) _dt = 0.00833;       // 上限 120fps
  else if (_dt > 0.05) _dt = 0.05;        // 下限 20fps（卡顿保护）
  _lastFrameTime = now;

  // ── P2 慢动作帧（8连击触发，持续 ~350ms） ──
  if (GameGlobal._slowMoEndTime && now < GameGlobal._slowMoEndTime) {
    _dt *= (GameGlobal._slowMoScale || 0.3);
  } else if (GameGlobal._slowMoEndTime && now >= GameGlobal._slowMoEndTime) {
    GameGlobal._slowMoEndTime = 0;
  }

  // 摇杆输入平滑（指数移动平均 EMA），系数 α 越大越跟手、越小越丝滑。
  // 这里采用"按时间归一化"的 α，使不同帧率下平滑感一致：
  //   目标半衰期 ≈ 50ms（经验甜点：几乎零感延迟但能抹平触摸抖动）
  // α = 1 - exp(-dt / τ)，τ≈0.072s → 半衰期 50ms
  var _emaAlpha = 1 - Math.exp(-_dt / 0.072);
  if (joy.left.active) {
    joy.left.smoothDx = joy.left.smoothDx + (joy.left.dx - joy.left.smoothDx) * _emaAlpha;
    joy.left.smoothDy = joy.left.smoothDy + (joy.left.dy - joy.left.smoothDy) * _emaAlpha;
    joy.left.smoothDist = joy.left.smoothDist + (joy.left.dist - joy.left.smoothDist) * _emaAlpha;
  } else {
    // 松开时快速衰减到 0，避免残留方向（2 倍系数让停止更干脆）
    var _relAlpha = Math.min(1, _emaAlpha * 2);
    joy.left.smoothDx *= (1 - _relAlpha);
    joy.left.smoothDy *= (1 - _relAlpha);
    joy.left.smoothDist *= (1 - _relAlpha);
    // 接近 0 时直接归零，避免 EMA 长尾
    if (Math.abs(joy.left.smoothDx) < 0.003) joy.left.smoothDx = 0;
    if (Math.abs(joy.left.smoothDy) < 0.003) joy.left.smoothDy = 0;
    if (joy.left.smoothDist < 0.003) joy.left.smoothDist = 0;
  }

  // 重置变换并应用 DPR 缩放 + 旋转（防止 save/restore 丢失缩放）
  _applyBaseTransform();

  // ─── AutoBot 非战斗钩子（统一处理菜单/暂停/升级卡/gameover） ───
  if (_autoBotEnabled) {
    try {
      AutoBot.tickHooks({
        now: now,
        menuScene: Menu.getScene(),
        gamePaused: _gamePaused,
        pendingRevive: _pendingRevive,
        loopOnClear: _autoBotLoopOnClear,   // 通关后是否自动回第 1 关
        game: game,
        player: player,
        cw: VW,
        ch: VH,
        goToPlaying: function() { Menu.goTo('playing'); },
        setPausedFalse: function() {
          _gamePaused = false; _pausedByShare = false;
          _shareReviveMask = false; _shareReviveMaskRelease = false;
          if (_pendingRevive) _pendingRevive = false;
        },
        saveScore: _saveAndUploadScore,
        restart: restartGame,
        doRevive: _doRevive,
      });
    } catch(e) {
      if (!_autoBotHookErrCount) _autoBotHookErrCount = 0;
      _autoBotHookErrCount++;
      if (_autoBotHookErrCount <= 3) console.error('[AutoBot] hook error:', e && e.stack || e);
    }
  }

  // ─── 菜单场景：绘制菜单 UI（方案C：限速30fps，节省约50%渲染开销） ───
  if (Menu.getScene() !== 'playing') {
    // 每隔一帧才重绘菜单（目标约30fps），菜单动画肉眼无差别
    if ((_loopFrameCount % 2) === 0) {
      Menu.draw(ctx, VW, VH);
    }
    requestAnimationFrame(loop);
    return;
  }

  // ★ 防御性检查：playing 场景下若 game/player 尚未就绪（Bot restart 还没完成），
  //   跳过本帧，下一帧再试。避免后续代码裸引用 player 抛 ReferenceError/TypeError。
  if (!game || !player) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, VW, VH);
    // 诊断：正常流程不会走到这里，只有 restartGame 中断才会出现
    try {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#C62828';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('游戏启动失败：' + (!game ? 'game=null ' : '') + (!player ? 'player=null' : ''), VW / 2, VH / 2 - 20);
      ctx.font = '12px sans-serif';
      ctx.fillStyle = '#757575';
      ctx.fillText('请查看控制台报错，或读取存储键 assassin_last_loop_error', VW / 2, VH / 2 + 10);
    } catch (_e) {}
    requestAnimationFrame(loop);
    return;
  }

  // 清屏
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, VW, VH);

  if (game && player && !_gamePaused) {
    // ── AutoBot：try/catch 保护，Bot 出任何 bug 不阻断游戏；每2帧执行一次（~30fps决策，节省CPU）──
    if (_autoBotEnabled && (_loopFrameCount % 2) === 0) {
      try { AutoBot.tick(player, game, joy, camera, VW, VH); } catch(e) {
        if (!_autoBotErrCount) _autoBotErrCount = 0;
        _autoBotErrCount++;
        if (_autoBotErrCount <= 5) console.error('[AutoBot] tick error:', e && e.message || e, e && e.stack);
      }
    }

    // 摇杆控制（使用 EMA 平滑后的输入 + dt 化位移，抹平触摸抖动 & 帧率波动）
    if (joy.left.active || joy.left.smoothDist > 0.003) {
      player.updateMove(joy.left.smoothDx, joy.left.smoothDy, joy.left.smoothDist, _dt);
    }

    // 右摇杆持续更新方向
    if (joy.right.active && player.isCharging) {
      player.updateTargetFromJoystick(joy.right.dx, joy.right.dy, joy.right.dist);
    }

    // 运行完整 game.update()（含碰撞修正、击飞等，会修改 player.x/y）
    game.update(now, player, MW, MH);

    // ★ 擂台赛：检测波次推进，实时上报（middleUpdate）
    if (_isChallengeMode && game._lastReportedWave !== game.wave && game.state === 'waiting') {
      game._lastReportedWave = game.wave;
      _challengeMiddleUpdate(game.wave);
    }

    // 玩家自身物理更新（瞬移动画、knockback 衰减等，会修改 player.x/y）
    player.update(now);

    // 处理游戏事件（屏幕震动等）
    for (let i = 0; i < game.events.length; i++) {
      const evt = game.events[i];
      if (evt.type === 'playerHit') {
        const intensity = 4 + evt.mass * 2 + evt.tier * 1.5;
        const duration = 150 + evt.tier * 50;
        camera.shake(Math.min(intensity, 18), duration);
        _playerHitFlashTime = now;  // 触发受击红边
      } else if (evt.type === 'bossHit') {
        camera.shake(evt.phaseStallHit ? 18 : 14, evt.phaseStallHit ? 320 : 220);
        // 播放当前角色攻击音效
        var _bossHitAtk = player && player._charDef && player._charDef.attackModel;
        if (_bossHitAtk === 'assassin')     SFX.playAssassinAttack();
        else if (_bossHitAtk === 'tank')    SFX.playTankAttack();
        else if (_bossHitAtk === 'archer')  SFX.playArcherAttack();
        else if (_bossHitAtk === 'falcon')  SFX.playFalconAttack();
        else if (_bossHitAtk === 'necro')   SFX.playNecroAttack();
        // A2: 全屏白色冲击闪
        _bossHitFlashTime = now;
        // B3: 命中粒子爆发
        if (evt.x !== undefined) {
          if (evt.phaseStallHit) {
            // 硬直期爆击：金色大爆炸 + 白光火花
            ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 220, b: 100 }, 28, 12, 4.5);
            ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 255, b: 230 }, 14, 9, 3);
          } else {
            const phaseHitColors = [{r:255,g:80,b:80},{r:255,g:160,b:0},{r:180,g:80,b:255}];
            const hc = phaseHitColors[Math.min(evt.phase||0, 2)];
            ExplosionManager.explode(evt.x, evt.y, hc, 15, 7, 3.5);
          }
        }
        // B1: 弱点命中标签已移除
      } else if (evt.type === 'bossPhaseChange') {
        camera.shake(14, 350);
        // C2: 相位过渡全屏闪光 + 相位名公告
        _bossPhaseFlash = { startTime: now, phase: evt.phase || 0, phaseName: evt.phaseName || '' };
      } else if (evt.type === 'bossDefeated') {
        // Boss碎片发放
        if (evt.bossId) {
          var _Prog = require('./js/progression');
          var _bossRank = game && game._bossScoreRank; // 'elegant'/'perfect'/'mythic'/null
          var _shardResult = _Prog.onBossDefeated(evt.bossId, _bossRank);
          if (_shardResult && _shardResult.shards > 0) {
            var _shardTitle = _shardResult.isFirstKill ? '首杀奖励' : 'Boss碎片';
            if (game && typeof game._pushTip === 'function') {
              game._pushTip('💎', _shardTitle, '+' + _shardResult.shards + ' 枚Boss碎片', '#e53935', 2600);
            }
          }
        }
        // 方案 2：Boss 碎裂光点收束 —— 替代全屏辉光+胜利文字
        // 情绪：从"喧闹胜利"转为"收集仪式感"
        // 镜头不再震屏——Boss 死亡是"冷静胜利"时刻，玩家反馈"死亡时被拽一下"
        // 就是这里的 shake 造成的。改用 0 震动，只保留粒子收束仪式感。
        const bossDefeatColors = [{r:255,g:60,b:60},{r:255,g:160,b:0},{r:200,g:80,b:255}];
        const dc = bossDefeatColors[Math.min(evt.phase||0, 2)];
        if (evt.x !== undefined && evt.y !== undefined) {
          // 1) 轻微粒子爆裂（减半数量，作为"碎裂瞬间"的视觉起点）
          ExplosionManager.explode(evt.x, evt.y, dc, 18, 9, 4);
          // 2) 圆环脉冲残留（Boss 位置）
          _bossSoulRingPulse = {
            startTime: now, x: evt.x, y: evt.y, color: dc,
          };
          // 3) 生成 60 个光点飞向玩家当时位置
          const targetX = player ? player.x : evt.x;
          const targetY = player ? player.y : evt.y;
          const shardCount = 60;
          for (let si = 0; si < shardCount; si++) {
            // 光点起始位置：Boss 周围随机散开
            const ang = Math.random() * Math.PI * 2;
            const radOff = 20 + Math.random() * 30;
            const sx = evt.x + Math.cos(ang) * radOff;
            const sy = evt.y + Math.sin(ang) * radOff;
            // 贝塞尔控制点：垂直于起点→终点方向的随机偏移（让路径弯曲）
            const mdx = targetX - sx, mdy = targetY - sy;
            const perpX = -mdy, perpY = mdx;
            const perpLen = Math.sqrt(perpX * perpX + perpY * perpY) || 1;
            const curveMag = (Math.random() * 2 - 1) * 80;  // ±80px 弯曲
            const midX = (sx + targetX) / 2 + (perpX / perpLen) * curveMag;
            const midY = (sy + targetY) / 2 + (perpY / perpLen) * curveMag;
            // 错开时间让光点分批起飞（0~400ms）
            const launchDelay = Math.random() * 400;
            // 飞行 700~1100ms，让最后一颗到达时间 ≈ 300+400+1100 = 1800ms
            const flightDur = 700 + Math.random() * 400;
            _bossSoulShards.push({
              sx, sy, ex: targetX, ey: targetY, cx: midX, cy: midY,
              curveMag,  // 每帧用玩家当前位置重算路径时复用该幅度
              startTime: now + launchDelay,
              arriveTime: now + launchDelay + flightDur,
              size: 2 + Math.random() * 2.5,
              // 颜色略有变化：主色 + 一些金色夹杂
              color: Math.random() < 0.3
                     ? { r: 255, g: 220, b: 100 }  // 金
                     : { r: dc.r, g: dc.g, b: dc.b },
              arrived: false,
            });
          }
        }
      } else if (evt.type === 'gameOver') {
        camera.shake(15, 400);
        // ★ Game Over 触发时立即保存和上传分数（不等用户点按钮）
        _saveAndUploadScore();
        // ★ 擂台赛：上报最终分数（若本局由擂台赛触发）
        _challengeFinalUpdate(game.wave);
        // ★ 加载全量背包（供 UI 显示）
        _loadInventory();
        // ★ 死亡结算是自然打断点：延迟展示插屏广告（不影响游戏进程）
        _maybeShowGameOverInterstitial();
      } else if (evt.type === 'finalRush') {
        camera.shake(8, 250);
      } else if (evt.type === 'heatRageStart') {
        // 战场热度：敌人愤怒，轻微镜头震动 + 红色边缘脉冲
        camera.shake(6, 300);
        _bossRageFlash = { startTime: now, bossName: '', x: VW/2, y: VH/2 };
      } else if (evt.type === 'falconShot') {
        // 苍隼射击后座镜头抖动：Lv3+ 扇形更重
        camera.shake(evt.lv >= 3 ? 14 : 10, 200);
      } else if (evt.type === 'bossInterrupted') {
        camera.shake(12, 260);
        _bossInterruptFlash = { startTime: now, archetype: evt.archetype };
        if (evt.x !== undefined) {
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 210, b: 60 }, 20, 10, 4);
          if (game) game._setBossStatusTag('STUN', '#FFE040', 'rgba(120,80,0,0.75)', 1400);
        }
      } else if (evt.type === 'bossBroken') {
        camera.shake(20, 520);
        _bossBreakFlash = { startTime: now };
        if (evt.x !== undefined) {
          ExplosionManager.explode(evt.x, evt.y, { r: 190, g: 100, b: 255 }, 35, 14, 5);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 255, b: 255 }, 12, 18, 3);
          if (game) game._setBossStatusTag('BREAK', '#E040FB', 'rgba(80,0,120,0.75)', 1800);
        }
      } else if (evt.type === 'bossExecuted') {
        camera.shake(16, 320);
        _bossExecuteFlash = { startTime: now, x: evt.x, y: evt.y };
        if (evt.x !== undefined) {
          ExplosionManager.explode(evt.x, evt.y, { r: 220, g: 130, b: 255 }, 30, 16, 4);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 255, b: 255 }, 15, 22, 3);
          if (game) game._setBossStatusTag('EXECUTE', '#CE93D8', 'rgba(80,0,120,0.75)', 1200);
        }
      } else if (evt.type === 'bossPhaseStall') {
        camera.shake(14, 340);
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 220, b: 100 }, 26, 12, 4.5);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 255, b: 230 }, 14, 9, 3);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 190, b: 50  }, 18, 10, 3.5);
          if (game) game._setBossStatusTag('×3', '#ffe080', 'rgba(160,100,0,0.80)', evt.stallMs || 3000, true);
        }
        _bossPhaseStallFlash = { startTime: now, durationMs: evt.stallMs || 3000 };
      } else if (evt.type === 'bossCastStart') {
        // 读条开始：屏幕顶部横幅提示
        _bossCastBanner = { startTime: now, bossName: evt.bossName || 'BOSS', archetype: evt.archetype };
      } else if (evt.type === 'bossRageStart') {
        camera.shake(18, 450);
        _bossRageFlash = { startTime: now, bossName: evt.bossName, x: evt.x, y: evt.y };
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 40, b: 40 }, 28, 14, 5);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 140, b: 40 }, 18, 9, 3);
          if (game) game._setBossStatusTag('RAGE', '#FF5252', 'rgba(140,0,0,0.80)', 3500, true);
        }
      } else if (evt.type === 'bossRageEnd') {
        camera.shake(10, 220);
        _bossVirtueFlash = { startTime: now, bossName: evt.bossName, x: evt.x, y: evt.y };
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 80, g: 255, b: 140 }, 22, 10, 4);
          if (game) game._setBossStatusTag('WEAK', '#69F0AE', 'rgba(0,100,50,0.75)', 2000);
        }
      } else if (evt.type === 'bossMinionHeal') {
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 80, b: 100 }, 10, 6, 2);
        }
      } else if (evt.type === 'timelordCounterShock') {
        // 时间领主反击：蓝青冲击波 + 中震（替代原冻结玩家 1.2s）
        camera.shake(12, 260);
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 120, g: 220, b: 240 }, 20, 10, 3.5);
          ExplosionManager.explode(evt.x, evt.y, { r: 200, g: 240, b: 255 }, 12, 8, 3);
          // 借用时停者冻结圆环的视觉（蓝色扩散）
          _timeStopFreezePulses.push({
            startTime: now, x: evt.x, y: evt.y, radius: evt.radius || 220,
          });
        }
      } else if (evt.type === 'timeStopFreezePulse') {
        // 时停者 passive：瞬移击杀时冻结相邻敌人 —— 蓝色扩散圆环 + 冰晶粒子
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 150, g: 220, b: 255 }, 12, 7, 2.8);
          _timeStopFreezePulses.push({
            startTime: now, x: evt.x, y: evt.y, radius: evt.radius || 140,
          });
        }
      } else if (evt.type === 'soulHeal') {
        // 死灵吸血回血飘字
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 80, g: 220, b: 130 }, 8, 5, 2.5);
        }
      } else if (evt.type === 'waveBuff') {
        // 随机Buff触发：顶部飘字提示（1.5秒）
        _waveBuffAnnounce = { name: evt.name, desc: evt.desc, startTime: now };
      } else if (evt.type === 'tankShockwave') {
        // 坦克震荡波：6条金色爆射线 + 相机震动
        camera.shake(evt.kills > 0 ? 10 : 6, 200);
        if (evt.x != null && evt.y != null) {
          _timeStopFreezePulses.push({
            startTime: now, x: evt.x, y: evt.y,
            radius: evt.radius || 80,
            isTankShock: true,
            kills: evt.kills || 0,
          });
        }
      } else if (evt.type === 'tankNuke') {
        // 坦克核爆：12条爆射线 + 强震动
        camera.shake(22, 400);
        if (evt.x != null && evt.y != null) {
          _timeStopFreezePulses.push({
            startTime: now, x: evt.x, y: evt.y,
            radius: evt.radius || 140,
            isTankNuke: true,
          });
        }
      } else if (evt.type === 'eliteHit') {
        camera.shake(10, 220);
        if (evt.x != null && evt.y != null) {
          let pc = { r: 255, g: 80, b: 60 };
          if (evt.variant === 'sorcerer') pc = { r: 255, g: 100, b: 180 };
          else if (evt.variant === 'bulwark') pc = { r: 255, g: 140, b: 90 };
          ExplosionManager.explode(evt.x, evt.y, pc, 22, 10, 3.5);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 250, b: 230 }, 10, 8, 2.5);
        }
      } else if (evt.type === 'eliteKilled') {
        camera.shake(16, 380);
        if (evt.x != null && evt.y != null) {
          let pc = { r: 255, g: 80, b: 60 };
          if (evt.variant === 'sorcerer') pc = { r: 255, g: 100, b: 180 };
          else if (evt.variant === 'bulwark') pc = { r: 255, g: 140, b: 90 };
          ExplosionManager.explode(evt.x, evt.y, pc, 40, 14, 5);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 220, b: 140 }, 24, 10, 4);
          ExplosionManager.explode(evt.x, evt.y, { r: 255, g: 255, b: 255 }, 14, 8, 3);
        }
      } else if (evt.type === 'eliteShieldBreak') {
        camera.shake(8, 180);
        if (evt.x != null && evt.y != null) {
          ExplosionManager.explode(evt.x, evt.y, { r: 100, g: 200, b: 255 }, 20, 9, 3);
        }
      } else if (evt.type === 'centerZoneKill') {
        // 中心区击杀：额外暗金碎片奖励（通过progression加）
        try {
          var _Prog2 = require('./js/progression');
          _Prog2.addDarkShards(1);
        } catch(e) {}
      }
    }
    game.events.length = 0;
  }

  // ---- 阶段2：用本帧最终玩家坐标更新摄像机（物理之后，渲染之前） ----
  // 坦克瞬移中：每帧沿当前位置喷射金色冲击粒子（路径压痕感）
  if (player && player.isTeleporting &&
      player._charDef && player._charDef.attackModel === 'tank') {
    if (Math.random() < 0.7) {  // 70% 概率每帧触发，避免过密
      ExplosionManager.explode(player.x, player.y, { r: 255, g: 200, b: 60 }, 5, 4, 3.5);
    }
  }
  if (player) {
    const isT = !!player.isTeleporting;
    if (isT) {
      // 瞬移中：镜头朝预测落点滑动 + 低 smoothing(0.18)，与玩家 ease 曲线同步
      // 优先使用反弹路径末端（真实落点），回退到直线目标
      let tx = player.teleportToX;
      let ty = player.teleportToY;
      if (player._bouncePath && player._bouncePath.length >= 2) {
        const last = player._bouncePath[player._bouncePath.length - 1];
        tx = last.x;
        ty = last.y;
      }
      camera.follow(player.x, player.y, {
        overrideX: tx,
        overrideY: ty,
        overrideSmoothing: 0.18,
      });
    } else {
      // 非瞬移：普通跟随；瞬移刚结束的 3 帧用过渡 smoothing（0.28→0.40→0.52）
      let s = null;
      if (camera._postTpFrames > 0) {
        const lerpTable = [0.28, 0.40, 0.52];
        s = lerpTable[3 - camera._postTpFrames];
        camera._postTpFrames--;
      }
      if (s != null) {
        camera.follow(player.x, player.y, { overrideSmoothing: s });
      } else {
        camera.follow(player.x, player.y);
      }
    }
    // 检测瞬移刚结束的那一帧，启动 3 帧平滑过渡
    if (camera._prevTeleporting && !isT) {
      camera._postTpFrames = 3;
      // 图腾被瞬移路径击中（打断进入休眠）
      if (player && player.teleportFromX !== undefined) {
        var _totemHit = TotemManager.checkTeleportHit(player.teleportFromX, player.teleportFromY, player.teleportToX, player.teleportToY);
        if (_totemHit) {
          camera.shake(10, 250);
          SFX.playTotemHit();
        }
      }
    }
    camera._prevTeleporting = isT;
  }

  // ---- 阶段3：世界空间渲染（摄像机已就位，坐标完全同步） ----
  const camRX = camera.getRenderX();
  const camRY = camera.getRenderY();
  ctx.save();
  ctx.translate(-camRX, -camRY);

  // 地图背景（网格+边界）
  drawMapBackground();

  // 布朗粒子（只更新和绘制视口附近的）
  const viewL = camRX - 100;
  const viewR = camRX + VW + 100;
  const viewT = camRY - 100;
  const viewB = camRY + VH + 100;

  // 方案B：奇偶帧交替更新物理，每帧都绘制，视觉无影响但CPU节省~50%
  const _doPhysicsUpdate = (_loopFrameCount % 2) === 0;
  for (let i = 0, len = brownians.length; i < len; i++) {
    const p = brownians[i];
    // 视口附近才更新和绘制
    if (p.x >= viewL && p.x <= viewR && p.y >= viewT && p.y <= viewB) {
      if (_doPhysicsUpdate) p.update(MW, MH, now);
      p.draw(ctx);
    }
  }

  // 重建空间哈希（只对视口附近扩展区域内的粒子建索引，爆炸染色范围 ~45px）
  const hashL = camRX - 200;
  const hashR = camRX + VW + 200;
  const hashT = camRY - 200;
  const hashB = camRY + VH + 200;
  const hashParticles = _hashParticlesBuf;
  hashParticles.length = 0;  // 清空复用，不 alloc 新数组
  for (let i = 0, len = brownians.length; i < len; i++) {
    const p = brownians[i];
    if (p.x >= hashL && p.x <= hashR && p.y >= hashT && p.y <= hashB) {
      hashParticles.push(p);
    }
  }
  spatialHash.rebuild(hashParticles);

  // 爆炸粒子（使用空间哈希加速染色）
  ExplosionManager.update(now, spatialHash);
  ExplosionManager.draw(ctx);

  if (game && player) {
    if (!_gamePaused) {
      game.drawEnemies(ctx);

      // 水晶和道具（在敌人上层，更容易看到）
      var drawNow = perfNow();
      TotemManager.update(drawNow, player);  // 状态机更新
      ObstacleManager.drawCrystals(ctx, drawNow);
      ObstacleManager.drawPowerups(ctx, drawNow);
      TotemManager.draw(ctx, drawNow);

      // 死灵职业：灵魂绘制（在玩家下层）
      if (player._charDef && player._charDef.attackModel === 'necro') {
        SoulManager.draw(ctx, drawNow);
        // Lv3+：在玩家头顶显示魂印数量
        var _necroLvHud = player._charDef.attackModelLevel || 1;
        if (_necroLvHud >= 3) {
          var _seals = SoulManager.getSoulSeals();
          if (_seals > 0) {
            ctx.save();
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.font = 'bold 11px sans-serif';
            ctx.fillStyle = 'rgba(180,80,240,0.90)';
            ctx.fillText('魂印×' + _seals, player.x, player.y - (player.getRadius ? player.getRadius() : 22) - 14);
            ctx.restore();
          }
        }
      }

      // 射手职业：飞镖绘制（在玩家下层）
      if (player._charDef && player._charDef.attackModel === 'archer') {
        DartManager.draw(ctx, drawNow);
      }

      // 苍隼职业：子弹绘制（在玩家下层）
      if (player._charDef && player._charDef.attackModel === 'falcon') {
        BulletManager.draw(ctx, drawNow);
      }

      // 幽狼战士：影子绘制
      if (player._charDef && player._charDef.attackModel === 'assassin' && game) {
        game._drawAssassinShadows(ctx);
      }

      // 坦克 Lv4+：瞬移时绘制反弹盾弧形
      if (player.isTeleporting && player._charDef && player._charDef.attackModel === 'tank'
          && (player._charDef.attackModelLevel || 1) >= 4) {
        var _slv = player._charDef.attackModelLevel || 1;
        var _sdx = player.teleportToX - player.teleportFromX;
        var _sdy = player.teleportToY - player.teleportFromY;
        var _slen = Math.sqrt(_sdx * _sdx + _sdy * _sdy) || 1;
        var _sang = Math.atan2(_sdy / _slen, _sdx / _slen);
        var _shalf = _slv >= 5 ? Math.PI / 2 : Math.PI / 4;
        var _sr = (player.getRadius ? player.getRadius() : 22) * 2.5;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,220,60,0.75)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(player.x, player.y, _sr, _sang - _shalf, _sang + _shalf);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,180,0.35)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(player.x, player.y, _sr, _sang - _shalf, _sang + _shalf);
        ctx.stroke();
        ctx.restore();
      }

      player.applyDisturbance(spatialHash, now);
      player.draw(ctx);

      // 新 Boss 战 UI（世界空间层：玩家头顶 debuff 图标）
      try {
        const _BossFW = require('./js/boss/index');
        if (_BossFW && _BossFW.BossHUD) {
          _BossFW.BossHUD.drawWorldSpace(ctx, game && game.currentBoss, player, now);
        }
      } catch (e) { /* 静默降级 */ }

      // 处决动画（叠加在世界空间最顶层，全屏效果由内部 overlay 实现）
      try {
        if (Finisher && Finisher.isPlaying()) {
          Finisher.draw(ctx, now);
        }
      } catch (e) { /* 静默降级 */ }
    } // end if (!_gamePaused)
  }

  // G：危机反转 — 仅剩1命时屏幕渐变边框红色脉冲
  if (player && player.lives === 1 && player.isAlive && player.isAlive()) {
    const vigAlpha = 0.275 + 0.15 * Math.abs(Math.sin(now * 0.003));
    const bw = 28 * DPR;  // 边框粗细（物理像素）
    // 手动旋转时 canvas 物理尺寸是 VH*DPR × VW*DPR，否则是 VW*DPR × VH*DPR
    const pw = _needManualRotate ? VH * DPR : VW * DPR;
    const ph = _needManualRotate ? VW * DPR : VH * DPR;
    const rc = 'rgba(220,0,0,';
    const solid = rc + vigAlpha.toFixed(2) + ')';
    const transp = rc + '0)';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 上边：从上向下渐变（solid→transparent）
    var gTop = ctx.createLinearGradient(0, 0, 0, bw);
    gTop.addColorStop(0, solid); gTop.addColorStop(1, transp);
    ctx.fillStyle = gTop;
    ctx.fillRect(0, 0, pw, bw);

    // 下边：从下向上渐变
    var gBot = ctx.createLinearGradient(0, ph - bw, 0, ph);
    gBot.addColorStop(0, transp); gBot.addColorStop(1, solid);
    ctx.fillStyle = gBot;
    ctx.fillRect(0, ph - bw, pw, bw);

    // 左边：从左向右渐变
    var gLeft = ctx.createLinearGradient(0, 0, bw, 0);
    gLeft.addColorStop(0, solid); gLeft.addColorStop(1, transp);
    ctx.fillStyle = gLeft;
    ctx.fillRect(0, 0, bw, ph);

    // 右边：从右向左渐变
    var gRight = ctx.createLinearGradient(pw - bw, 0, pw, 0);
    gRight.addColorStop(0, transp); gRight.addColorStop(1, solid);
    ctx.fillStyle = gRight;
    ctx.fillRect(pw - bw, 0, bw, ph);

    ctx.restore();
  }

  // ---- 方案 2：Boss 碎裂光点 + 死亡圆环（世界空间） ----
  // 圆环残留：从 Boss 死亡位置向外扩散的裂纹式圆环
  if (_bossSoulRingPulse) {
    const rpe = now - _bossSoulRingPulse.startTime;
    const rpDur = 1400;
    if (rpe > rpDur) {
      _bossSoulRingPulse = null;
    } else {
      const t = rpe / rpDur;
      const rpx = _bossSoulRingPulse.x;
      const rpy = _bossSoulRingPulse.y;
      const rc  = _bossSoulRingPulse.color;
      // 三层圆环以不同速率扩散
      ctx.save();
      for (let rg = 0; rg < 3; rg++) {
        const phase = rg * 0.12;
        const lt = Math.max(0, Math.min(1, (t - phase) / (1 - phase)));
        if (lt <= 0) continue;
        const radius = 25 + lt * 160 + rg * 20;
        const alpha = (1 - lt) * (0.55 - rg * 0.13);
        if (alpha <= 0) continue;
        ctx.beginPath();
        ctx.arc(rpx, rpy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(' + rc.r + ',' + rc.g + ',' + rc.b + ',' + alpha.toFixed(3) + ')';
        ctx.lineWidth = 2.5 - lt * 1.5;
        ctx.stroke();
      }
      // 中心光点：渐隐的 Boss 色圆盘
      if (t < 0.6) {
        const centerAlpha = (1 - t / 0.6) * 0.5;
        ctx.beginPath();
        ctx.arc(rpx, rpy, 14 * (1 + t * 0.5), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + rc.r + ',' + rc.g + ',' + rc.b + ',' + centerAlpha.toFixed(3) + ')';
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 时停者 passive：蓝色扩散圆环（瞬移击杀点附近冻结的视觉反馈）
  if (_timeStopFreezePulses.length > 0) {
    const PULSE_DUR = 420;
    ctx.save();
    for (let pi = _timeStopFreezePulses.length - 1; pi >= 0; pi--) {
      const pp = _timeStopFreezePulses[pi];
      const elapsed = now - pp.startTime;
      if (elapsed > PULSE_DUR) {
        _timeStopFreezePulses[pi] = _timeStopFreezePulses[_timeStopFreezePulses.length - 1];
        _timeStopFreezePulses.pop();
        continue;
      }
      const t = elapsed / PULSE_DUR;
      // ── 坦克震荡波：6条爆射线 ──────────────────────────────────────────────
      if (pp.isTankShock || pp.isTankNuke) {
        const lineCount = pp.isTankNuke ? 12 : 6;
        const maxLen    = pp.radius * 1.15 * t;
        const baseAlpha = (1 - t) * 0.9;
        const cr  = pp.isTankNuke ? 255 : 255;
        const cg  = pp.isTankNuke ? 220 :  200;
        const cb  = pp.isTankNuke ? 60  :  80;
        ctx.save();
        ctx.lineCap = 'round';
        for (let li = 0; li < lineCount; li++) {
          const angle = (Math.PI * 2 / lineCount) * li + (pp.isTankNuke ? Math.PI / 12 : Math.PI / 6);
          const ex = pp.x + Math.cos(angle) * maxLen;
          const ey = pp.y + Math.sin(angle) * maxLen;
          // 主线
          ctx.beginPath();
          ctx.moveTo(pp.x, pp.y);
          ctx.lineTo(ex, ey);
          ctx.strokeStyle = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + baseAlpha.toFixed(3) + ')';
          ctx.lineWidth = (pp.isTankNuke ? 3.5 : 2.5) * (1 - t * 0.6);
          ctx.stroke();
          // 线末亮点
          ctx.beginPath();
          ctx.arc(ex, ey, (pp.isTankNuke ? 5 : 3.5) * (1 - t), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,200,' + (baseAlpha * 0.85).toFixed(3) + ')';
          ctx.fill();
        }
        // 中心闪点
        const coreR = (pp.isTankNuke ? 12 : 7) * (1 - t);
        if (coreR > 0.5) {
          ctx.beginPath();
          ctx.arc(pp.x, pp.y, coreR, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,220,' + (baseAlpha * 0.7).toFixed(3) + ')';
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      // ── 默认：蓝色扩散圆环（时停者 / 其他）─────────────────────────────────
      const r1 = pp.radius * 1.1 * t;
      const alpha = (1 - t) * 0.75;
      // 支持自定义颜色（坦克震荡波/核爆），默认蓝色
      const pc = pp.color || { r: 140, g: 210, b: 255 };
      const pc2 = pp.color ? { r: Math.min(255, pc.r + 60), g: Math.min(255, pc.g + 30), b: Math.min(255, pc.b + 20) } : { r: 220, g: 245, b: 255 };
      // 外环
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, r1, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(' + pc.r + ',' + pc.g + ',' + pc.b + ',' + alpha.toFixed(3) + ')';
      ctx.lineWidth = 3 * (1 - t) + 1;
      ctx.stroke();
      // 内环：细白（稍后启动）
      if (elapsed > 80) {
        const t2 = (elapsed - 80) / (PULSE_DUR - 80);
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, pp.radius * 0.95 * t2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(' + pc2.r + ',' + pc2.g + ',' + pc2.b + ',' + ((1 - t2) * 0.55).toFixed(3) + ')';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 光点：沿贝塞尔曲线飞向玩家，到达时"叮"一下消散 + 玩家位置小爆裂
  if (_bossSoulShards.length > 0) {
    // 每帧用玩家当前位置作为终点，路径随玩家移动（修复"粒子朝旧位置飞"的问题）
    const _shardTargetX = player ? player.x : 0;
    const _shardTargetY = player ? player.y : 0;
    ctx.save();
    for (let ssi = _bossSoulShards.length - 1; ssi >= 0; ssi--) {
      const sh = _bossSoulShards[ssi];
      // 未起飞
      if (now < sh.startTime) continue;
      if (sh.arrived) {
        // 已到达：移除（粒子爆裂由到达那一帧触发）
        _bossSoulShards[ssi] = _bossSoulShards[_bossSoulShards.length - 1];
        _bossSoulShards.pop();
        continue;
      }
      const total = sh.arriveTime - sh.startTime;
      const t = Math.max(0, Math.min(1, (now - sh.startTime) / total));
      // 动态终点：玩家当前位置
      const ex = player ? player.x : sh.ex;
      const ey = player ? player.y : sh.ey;
      // 动态控制点：基于当前起点→终点的垂直偏移 × 原始 curveMag
      const mdx = ex - sh.sx, mdy = ey - sh.sy;
      const perpLen = Math.sqrt(mdx * mdx + mdy * mdy) || 1;
      const cx = (sh.sx + ex) * 0.5 + (-mdy / perpLen) * (sh.curveMag || 0);
      const cy = (sh.sy + ey) * 0.5 + ( mdx / perpLen) * (sh.curveMag || 0);
      // 二次贝塞尔：B(t) = (1-t)² · P0 + 2(1-t)t · P1 + t² · P2
      const omt = 1 - t;
      const bx = omt * omt * sh.sx + 2 * omt * t * cx + t * t * ex;
      const by = omt * omt * sh.sy + 2 * omt * t * cy + t * t * ey;
      // 拖尾：取 t-0.08 和 t-0.15 两个位置画出小尾
      for (let trail = 0; trail < 3; trail++) {
        const tt = Math.max(0, t - 0.05 * (trail + 1));
        const tomt = 1 - tt;
        const tx = tomt * tomt * sh.sx + 2 * tomt * tt * cx + tt * tt * ex;
        const ty = tomt * tomt * sh.sy + 2 * tomt * tt * cy + tt * tt * ey;
        const trailAlpha = (1 - trail / 3) * 0.45;
        ctx.beginPath();
        ctx.arc(tx, ty, sh.size * (1 - trail * 0.2), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + sh.color.r + ',' + sh.color.g + ',' + sh.color.b + ',' + trailAlpha.toFixed(3) + ')';
        ctx.fill();
      }
      // 主光点（高亮核心 + 外发光）
      ctx.shadowColor = 'rgba(' + sh.color.r + ',' + sh.color.g + ',' + sh.color.b + ',0.9)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(bx, by, sh.size, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + Math.min(255, sh.color.r + 60) + ',' + Math.min(255, sh.color.g + 60) + ',' + Math.min(255, sh.color.b + 60) + ',0.95)';
      ctx.fill();
      ctx.shadowBlur = 0;
      // 到达检测
      if (t >= 1) {
        sh.arrived = true;
        // 到达时在玩家位置生成小爆裂（金色，作为"叮"的视觉反馈）
        ExplosionManager.explode(ex, ey, { r: 255, g: 230, b: 120 }, 3, 4, 1.5);
      }
    }
    ctx.restore();
  }

  ctx.restore();
  // ---- 世界空间绘制结束 ----

  // AutoBot Debug 可视化（setDebug(true) 时显示）
  if (_autoBotEnabled) {
    try { AutoBot.renderDebug(ctx, camera, VW, VH); } catch(e) {}
  }

  // 全屏特效共用：物理画布尺寸（setTransform重置后需用物理像素）
  const _pw = (_needManualRotate ? VH : VW) * DPR;
  const _ph = (_needManualRotate ? VW : VH) * DPR;
  // 逻辑中心（物理像素坐标）
  const _pcx = _pw / 2;
  const _pcy = _ph / 2;

  // ---- A2: Boss 命中全屏白色冲击闪 ----
  {
    const flashElapsed = now - _bossHitFlashTime;
    if (flashElapsed < 100) {
      const flashAlpha = 0.22 * (1 - flashElapsed / 100);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = 'rgba(255,255,255,' + flashAlpha.toFixed(3) + ')';
      ctx.fillRect(0, 0, _pw, _ph);
      ctx.restore();
    }
  }

  // ---- 受击红边 + 一命红边（效果统一：同一套径向渐变，一命时持续脉动） ----
  {
    // 受击闪：350ms 内从 0.55 淡出到 0
    const hitElapsed = now - _playerHitFlashTime;
    const hitAlpha = hitElapsed < 350 ? 0.55 * (1 - hitElapsed / 350) : 0;
    // 一命脉动：state=active/waiting 且 lives===1 时持续显示
    const isLowHp = player && player.lives === 1 && game &&
                    (game.state === 'active' || game.state === 'waiting');
    const pulseAlpha = isLowHp ? 0.22 + 0.18 * Math.sin(now * 0.006) : 0;
    const totalAlpha = Math.min(0.75, hitAlpha + pulseAlpha);
    if (totalAlpha > 0.01) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const rg = ctx.createRadialGradient(_pcx, _pcy, _ph * 0.25, _pcx, _pcy, _ph * 0.85);
      rg.addColorStop(0, 'rgba(200,0,0,0)');
      rg.addColorStop(0.5, 'rgba(200,0,0,' + (totalAlpha * 0.4).toFixed(3) + ')');
      rg.addColorStop(1, 'rgba(200,0,0,' + totalAlpha.toFixed(3) + ')');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, _pw, _ph);
      ctx.restore();
    }
  }

  // ---- 阶段硬直金色全屏闪 + 持续金边框（硬直窗口内提醒"打胸口 ×3"） ----
  if (_bossPhaseStallFlash) {
    const pfe = now - _bossPhaseStallFlash.startTime;
    const pfDur = _bossPhaseStallFlash.durationMs || 3000;
    if (pfe > pfDur) {
      _bossPhaseStallFlash = null;
    } else {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // 前 200ms 强金闪，之后淡出；全程保持金色边框脉动
      let flashAlpha;
      if (pfe < 200)       flashAlpha = 0.45 * (pfe / 200);
      else if (pfe < 400)  flashAlpha = 0.45 * (1 - (pfe - 200) / 200);
      else                 flashAlpha = 0;
      if (flashAlpha > 0) {
        const fg = ctx.createRadialGradient(_pcx, _pcy, _ph * 0.15, _pcx, _pcy, _ph * 0.85);
        fg.addColorStop(0, 'rgba(255,240,150,0)');
        fg.addColorStop(0.55, 'rgba(255,220,100,' + (flashAlpha * 0.5).toFixed(3) + ')');
        fg.addColorStop(1, 'rgba(255,180,40,' + flashAlpha.toFixed(3) + ')');
        ctx.fillStyle = fg;
        ctx.fillRect(0, 0, _pw, _ph);
      }
      // 金边框脉动：告诉玩家"还在弱点窗口内"
      const remain = pfDur - pfe;
      const borderAlpha = Math.min(0.55, remain / 500) * (0.55 + 0.45 * Math.sin(now * 0.018));
      if (borderAlpha > 0.05) {
        const bw = 8 * DPR;
        ctx.strokeStyle = 'rgba(255,220,100,' + borderAlpha.toFixed(3) + ')';
        ctx.lineWidth = bw;
        ctx.strokeRect(bw / 2, bw / 2, _pw - bw, _ph - bw);
      }
      ctx.restore();
    }
  }

  // ---- 方向 A：Boss 虚弱全屏绿闪（短促提示"快打"） ----
  if (_bossVirtueFlash) {
    const vfe = now - _bossVirtueFlash.startTime;
    const vfDur = 400;
    if (vfe > vfDur) {
      _bossVirtueFlash = null;
    } else {
      const alpha = vfe < 60 ? 0.35 * (vfe / 60) : 0.35 * (1 - (vfe - 60) / 340);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const vgrad = ctx.createRadialGradient(_pcx, _pcy, 0, _pcx, _pcy, _ph * 0.6);
      vgrad.addColorStop(0, 'rgba(80,255,140,' + (alpha * 0.7).toFixed(3) + ')');
      vgrad.addColorStop(1, 'rgba(59,255,124,0)');
      ctx.fillStyle = vgrad;
      ctx.fillRect(0, 0, _pw, _ph);
      if (vfe < 250) {
        const tA = vfe < 60 ? vfe / 60 : (1 - (vfe - 60) / 190);
        ctx.globalAlpha = Math.max(0, Math.min(1, tA));
        ctx.font = 'bold ' + Math.round(28 * DPR) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.95)';
        ctx.shadowBlur = 10 * DPR;
        ctx.fillStyle = '#80ff94';
        ctx.fillText('✦ 虚弱！猛攻！', _pcx, _pcy - 24 * DPR);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }
  }

  // ---- C2: 相位过渡全屏闪光 + 文字公告 ----
  if (_bossPhaseFlash) {
    const pfe = now - _bossPhaseFlash.startTime;
    const pfDur = 600;
    if (pfe > pfDur) {
      _bossPhaseFlash = null;
    } else {
      const phaseFlashColors = [
        'rgba(229,57,53,',   // phase 0 red
        'rgba(255,111,0,',   // phase 1 orange
        'rgba(123,31,162,',  // phase 2 purple
      ];
      const pfColorBase = phaseFlashColors[Math.min(_bossPhaseFlash.phase, 2)];
      const pfAlpha = pfe < 80 ? (0.55 * pfe / 80) : (0.55 * (1 - (pfe - 80) / (pfDur - 80)));
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = pfColorBase + pfAlpha.toFixed(3) + ')';
      ctx.fillRect(0, 0, _pw, _ph);
      // 相位名文字（仅在前300ms内显示）
      if (pfe < 300 && _bossPhaseFlash.phaseName) {
        const textAlpha = pfe < 80 ? pfe / 80 : (1 - (pfe - 80) / 220);
        ctx.globalAlpha = Math.max(0, Math.min(1, textAlpha));
        ctx.font = 'bold ' + Math.round(28 * DPR) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 8 * DPR;
        ctx.fillText(_bossPhaseFlash.phaseName, _pcx, _pcy);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  }

  // 方案 2：原"Boss 破敌全屏金色辉光"已移除
  // 情绪反馈改由世界空间的 Boss 碎裂光点 + 圆环脉冲实现（无全屏闪、无文字）
  // _bossDefeatFlash 仍保留变量以免其他代码误访问（实际不再赋值）

  // ---- 屏幕空间绘制（HUD、摇杆等固定 UI） ----
  if (game && player) {
    game.drawHUD(ctx, VW, VH, player, camRX, camRY);

    // ---- 屏外孢子边缘预警（简单/中等显示，困难关闭） ----
    if (game.spores && game.spores.length > 0 && GAME_CONFIG._diffNoEnemyShoot === false && Settings.get().difficulty !== 'hard') {
      const _margin = 18; // 三角距屏幕边缘的距离
      const _triSize = 10;
      ctx.save();
      _applyBaseTransform(); // 恢复 DPR scale，用逻辑坐标（VW/VH）
      for (var _wi = 0; _wi < game.spores.length; _wi++) {
        var _ws = game.spores[_wi];
        if (!_ws.alive) continue;
        // 孢子世界坐标 → 屏幕坐标
        var _sx = _ws.x - camRX, _sy = _ws.y - camRY;
        // 仅对屏外孢子显示预警
        if (_sx >= 0 && _sx <= VW && _sy >= 0 && _sy <= VH) continue;
        // 将方向向量映射到屏幕边缘
        var _clampX = Math.max(_margin, Math.min(VW - _margin, _sx));
        var _clampY = Math.max(_margin, Math.min(VH - _margin, _sy));
        // 箭头朝向：孢子运动方向
        var _angle = Math.atan2(_ws.dirY, _ws.dirX);
        // 脉冲透明度（0.5~1 之间闪烁）
        var _pulse = 0.5 + 0.5 * Math.abs(Math.sin(now * 0.005 + _wi * 1.3));
        ctx.save();
        ctx.globalAlpha = _pulse * 0.85;
        ctx.translate(_clampX, _clampY);
        ctx.rotate(_angle);
        ctx.beginPath();
        ctx.moveTo(_triSize, 0);
        ctx.lineTo(-_triSize, -_triSize * 0.65);
        ctx.lineTo(-_triSize * 0.4, 0);
        ctx.lineTo(-_triSize, _triSize * 0.65);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 80, 40, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 随机Buff飘字（每5波触发，1.5秒淡出）
    if (_waveBuffAnnounce) {
      var _wbElapsed = now - _waveBuffAnnounce.startTime;
      var _WB_DUR = 1800;
      if (_wbElapsed > _WB_DUR) {
        _waveBuffAnnounce = null;
      } else {
        var _wbT = _wbElapsed / _WB_DUR;
        var _wbA = _wbT < 0.15 ? _wbT / 0.15 : (_wbT > 0.65 ? (1 - _wbT) / 0.35 : 1);
        ctx.save();
        ctx.globalAlpha = Math.max(0, _wbA) * 0.92;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        // 背景胶囊
        ctx.font = 'bold 13px sans-serif';
        var _wbText = '✦ ' + _waveBuffAnnounce.name + '  ' + _waveBuffAnnounce.desc;
        var _wbTW = ctx.measureText(_wbText).width + 28;
        var _wbH = 28; var _wbY = VH * 0.12;
        ctx.shadowColor = 'rgba(0,0,0,0.10)'; ctx.shadowBlur = 8;
        roundRect(ctx, (VW - _wbTW) / 2, _wbY - _wbH / 2, _wbTW, _wbH, _wbH / 2);
        ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FF8F00';
        ctx.fillText(_wbText, VW / 2, _wbY);
        ctx.restore();
      }
    }

    game.drawGameOver(ctx, VW, VH);

    // 首次进入 gameover 自动弹出分享卡片
    if (game.state === 'gameover' && !_shareCardShown && !_shareCardDismissed) {
      _shareCardShown = true;
    }

    // Game Over 时绘制双按钮（返回主菜单 + 重新开始）
    if (game.state === 'gameover') {
      drawGameOverBtns();
    }

    // 分享卡片弹窗（最顶层）
    if (_shareCardShown) {
      drawShareCardPopup();
    }

    // 开局选角色面板
    if (game.state === 'charSelect') {
      game._drawCharSelectCards(ctx, VW, VH);
    }

    // 进化选择面板（最高层，覆盖一切）
    if (game.state === 'evolutionSelect') {
      game._drawUpgradeCards(ctx, VW, VH);
    }
  }

  // 小地图（卡片面板弹出时不绘制）
  if (!game || (game.state !== 'charSelect' && game.state !== 'evolutionSelect' && !_shareCardShown)) {
    drawMinimap();
  }

  // 双摇杆（暂停/Game Over/卡片面板时不绘制；Bot 模式时也不绘制以减少视觉干扰；
  // 桌面端键鼠模式下同样不绘制摇杆 UI）
  if (!window.__IS_DESKTOP__ && !_gamePaused && (!game || (game.state !== 'gameover' && game.state !== 'charSelect' && game.state !== 'evolutionSelect')) && !_autoBotEnabled) {
    drawJoystick(L_CX, L_CY, joy.left, false);
    drawJoystick(R_CX, R_CY, joy.right, player && player.isCharged);
  }

  // ★ 传送卷轴快捷按钮（游戏进行中，右上角）
  _drawWarpBtn();

  // AutoBot：无 HUD 显示，静默运行

  // 白色全屏遮罩（分享/暂停后等待重新布局）
  // _shareReviveMaskRelease 由 onShow 在布局完成后置 true，
  // loop 画完新布局的这一帧后才清除遮罩，确保玩家看到的是正确画面
  if (_shareReviveMask) {
    if (_shareReviveMaskRelease) {
      // 布局已完成，本帧已用新布局绘制完毕，解除遮罩
      _shareReviveMask = false;
      _shareReviveMaskRelease = false;
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, VW, VH);
    }
  }

  // 游戏暂停时（遮罩消失后）绘制继续按钮
  // 覆盖两种场景：游戏进行中分享暂停 / gameover 分享复活待确认
  if (_gamePaused && !_shareReviveMask) {
    // 全屏灰色半透明遮罩，与底部 UI 做区分
    ctx.fillStyle = 'rgba(120,120,120,0.55)';
    ctx.fillRect(0, 0, VW, VH);
    drawContinueBtn();
  }

  // 定期刷新被动分享截图缓存（非遮罩/暂停状态下才截，避免截到白屏）
  if (_gameReady && !_shareReviveMask && !_gamePaused &&
      Date.now() - _cachedShareImageTime > _SHARE_CACHE_INTERVAL) {
    _refreshShareImageCache();
  }

  requestAnimationFrame(loop);
}

// ========== 游戏初始化（横屏就绪后调用） ==========
function _initGame() {
  // 确保布局使用横屏数据
  recalcLayout();

  // 初始化摇杆位置和摄像机边距
  _recalcJoystickPos();
  camera.safeMarginX = Math.max(VW * 0.30, 260);
  camera.safeMarginY = Math.min(Math.max(VH * 0.30, 120), VH * 0.44);

  // 初始化粒子
  initBrownians();

  // 初始化菜单（不自动开始游戏，显示主菜单）
  Menu.init();
  // 初始化角色和成就系统
  CharacterManager.init();
  AchievementManager.init();
  SkinManager.init();
  // 初始化角色成长系统（熟练度 / 今日推荐 / 专属挑战）
  require('./js/charProgress').CharProgressManager._getData();
  Menu.goTo('menu');

  // ★ 注册擂台赛开始监听（尽早注册，以免用户从擂台赛卡片进入时错过事件）
  _registerChallengeStart();
  // ★ 注册擂台赛奖励领取监听
  _initChallengeRewardsListener();
  // ★ 预加载背包道具（减少首次 Game Over 时的等待）
  setTimeout(_loadInventory, 1500);

  // 标记就绪 — 主循环将开始正常渲染
  _gameReady = true;

  // 广告实例延后到游戏界面就绪后创建：
  // 开发者工具在原生视图尚未就绪时创建广告，容易出现
  // "updateTextView:fail xxx not found" 的模拟器噪音（真机一般不复现）。
  setTimeout(function () {
    try { AdManager.init(); } catch (e) { console.error('AdManager.init() threw error:', e); }
    try { AdManager.initInterstitial(); } catch (e) { console.error('AdManager.initInterstitial() threw error:', e); }
  }, 1000);

  // 提前生成第一次被动分享截图缓存（避免玩家刚进入就分享时截图为空）
  setTimeout(_refreshShareImageCache, 500);

  // 检查是否从免费分享链接进入（query 含 freeItem）
  try {
    var _lo = wx.getLaunchOptionsSync && wx.getLaunchOptionsSync();
    if (_lo && _lo.query && _lo.query.freeItem) {
      var _freeItemId = _lo.query.freeItem;
      var _validItems = ['reviveVoucher', 'evolutionCard'];
      if (_validItems.indexOf(_freeItemId) >= 0) {
        var _QMgi = require('./js/quests').QuestManager;
        // 用 launch_ 前缀区分"点进来领"和"自己分享领"，每天只领一次
        var _grantRes = _QMgi.grantItemOnce(_freeItemId, 'launch_' + _freeItemId);
        if (_grantRes.ok) {
          var _giftLabel = _freeItemId === 'reviveVoucher' ? '复活券 ×1' : '进化卡 ×1';
          wx.showToast({ title: '获赠 ' + _giftLabel, icon: 'success', duration: 2000 });
        }
      }
    }
  } catch(_elo) {}
}


// ========== 启动：先强制横屏，再初始化 ==========
requestAnimationFrame(loop);   // 立即启动循环（横屏就绪前显示 Loading）
_ensureLandscapeAndStart();    // 强制横屏 → 回调中执行 _initGame()

// ========== 从后台切回前台：分享复活 + 暂停恢复 + 重新强制横屏 + 重算布局 ==========
wx.onShow && wx.onShow(function () {
  // ── 游戏进行中从后台返回：触发暂停（如果还没暂停） ──
  if (_gameReady && game && game.state !== 'gameover' && Menu.getScene() === 'playing' && !_waitingForShareRevive
      && Date.now() > _adReviveSuppressOnShowUntil) {
    if (!_gamePaused) {
      _pauseGameForShare();
    }
  }

  // ── 后台返回时恢复背景音乐（系统会中断 InnerAudioContext，需手动续播） ──
  if (_gameReady && Menu.getScene() === 'playing' && game && game.state !== 'gameover') {
    SFX.resumeBGM();
  }

  // ── 分享复活检查（gameover 流程） ──
  if (_waitingForShareRevive) {
    _waitingForShareRevive = false;
    var elapsed = Date.now() - _shareStartTime;
    if (elapsed >= 500) {
      // 不立即复活：挂起复活，等遮罩消失后显示继续按钮，玩家点击才真正复活
      _pendingRevive = true;
      _gamePaused = true;   // 借用暂停流程：遮罩消失后显示继续按钮
    } else {
      wx.showToast({ title: TEXTS.share.reviveFail, icon: 'none' });
    }
  }

  // ── 分享战绩返回（gameover，遮罩已在分享前设好，这里只清标记，让遮罩正常两步握手释放） ──
  if (_waitingForShareResult) {
    _waitingForShareResult = false;
    // _shareReviveMask 已为 true，走现有两步握手流程：onShow → reLayout → MaskRelease = true → loop 清遮罩
  }

  // ── 菜单内免费分享返回 ──
  if (_waitingForMenuShare) {
    _waitingForMenuShare = false;
    var _cb = _menuShareCallback;
    _menuShareCallback = null;
    if (_cb) { try { _cb(); } catch (_e) {} }
    // 遮罩走正常两步握手流程释放（不依赖 _gameReady，下方统一处理）
  }

  // ── 重算布局 ──
  if (!_gameReady) {
    // 游戏未就绪（菜单阶段），只需释放遮罩
    _shareReviveMask = false;
    _shareReviveMaskRelease = false;
    return;
  }

  // 立即用白屏遮住旧画面，防止玩家看到压扁/变形的内容
  _applyBaseTransform();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, VW, VH);

  function _reLayout() {
    const oldVW = VW, oldVH = VH;
    recalcLayout();

    // 重置摇杆状态（避免旧触摸点残留）
    joy.left.id = null; joy.left.active = false;
    joy.left.dx = 0; joy.left.dy = 0; joy.left.rawDx = 0; joy.left.rawDy = 0; joy.left.dist = 0;
    joy.left.smoothDx = 0; joy.left.smoothDy = 0; joy.left.smoothDist = 0;
    joy.right.id = null; joy.right.active = false;
    joy.right.dx = 0; joy.right.dy = 0; joy.right.rawDx = 0; joy.right.rawDy = 0; joy.right.dist = 0;
    if (player) player.cancelCharge();

    if (VW !== oldVW || VH !== oldVH) {
      // MW/MH 是固定常量，不需要重建粒子
      // 只修正摄像机位置到新视口范围内
      camera.x = Math.max(0, Math.min(MW - VW, camera.x));
      camera.y = Math.max(0, Math.min(MH - VH, camera.y));
      camera.targetX = Math.max(0, Math.min(MW - VW, camera.targetX));
      camera.targetY = Math.max(0, Math.min(MH - VH, camera.targetY));
    }

    // 布局重算后立即补绘一帧，避免玩家看到旧的压扁画面等到 RAF 才刷新
    _applyBaseTransform();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, VW, VH);
    if (game && player) {
      game.drawGameOver(ctx, VW, VH);
      if (game.state === 'gameover') drawGameOverBtns();
      if (_shareCardShown) drawShareCardPopup();
    }
  }

  // 立即重算布局（手动旋转兜底，保证画面方向正确）
  _reLayout();

  // 同时尝试 setDeviceOrientation，等 onWindowResize 确认旋转到位后再释放遮罩
  if (typeof wx.setDeviceOrientation === 'function') {
    wx.setDeviceOrientation({
      value: 'landscape',
      success: function () {
        // 旋转指令发出成功，等 onWindowResize 回调里真正旋转到位再释放遮罩
        // 兜底：2秒内没收到 resize 事件则强制释放（防卡）
        _maskWaitForResize = true;
        setTimeout(function () {
          if (_maskWaitForResize) {
            _maskWaitForResize = false;
            _reLayout();
            _shareReviveMaskRelease = true;
          }
        }, 2000);
      },
      fail: function () {
        _shareReviveMaskRelease = true; // 旋转不可用，通知 loop 解除遮罩
      }
    });
  } else {
    _shareReviveMaskRelease = true; // 无旋转 API，通知 loop 解除遮罩
  }
});

// ========== 切到后台：立即暂停游戏并显示遮罩 ==========
wx.onHide && wx.onHide(function () {
  if (!_gameReady) return;
  if (game && game.state !== 'gameover' && Menu.getScene() === 'playing' && !_waitingForShareRevive) {
    _pauseGameForShare();
  }
});

// ========== 旋转/窗口大小变化监听 ==========
wx.onWindowResize && wx.onWindowResize(function () {
  if (!_gameReady) return;  // 初始化完成前忽略

  const oldVW = VW, oldVH = VH;
  recalcLayout();

  // 如果视口尺寸没有变化，不需要处理
  if (VW === oldVW && VH === oldVH) return;

  // MW/MH 是固定常量，不需要重建粒子
  // 修正摄像机位置到新视口范围内
  camera.x = Math.max(0, Math.min(MW - VW, camera.x));
  camera.y = Math.max(0, Math.min(MH - VH, camera.y));
  camera.targetX = Math.max(0, Math.min(MW - VW, camera.targetX));
  camera.targetY = Math.max(0, Math.min(MH - VH, camera.targetY));

  // 重置摇杆状态（避免旧触摸点残留）
  joy.left.id = null; joy.left.active = false;
  joy.left.dx = 0; joy.left.dy = 0; joy.left.rawDx = 0; joy.left.rawDy = 0; joy.left.dist = 0;
  joy.left.smoothDx = 0; joy.left.smoothDy = 0; joy.left.smoothDist = 0;
  joy.right.id = null; joy.right.active = false;
  joy.right.dx = 0; joy.right.dy = 0; joy.right.rawDx = 0; joy.right.rawDy = 0; joy.right.dist = 0;
  if (player) player.cancelCharge();

  // 如果是从分享返回等待旋转完成的遮罩，resize 到位后才释放
  if (_maskWaitForResize) {
    _maskWaitForResize = false;
    _shareReviveMaskRelease = true;
  }
});
