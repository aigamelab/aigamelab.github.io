/* =========================================================
   美术层
   设计基调：暖白底、克制的绿色主色、柔和阴影、圆润造型。
   所有图形均为 Canvas 矢量绘制，不依赖外部图片。
   ========================================================= */
const THEME = {
  bg: '#F2F0EA',
  bgDeep: '#E8E4DB',
  surface: '#FFFFFF',
  surfaceAlt: '#FAF9F5',
  ink: '#1C1C1E',
  ink2: '#6E6E73',
  ink3: '#A6A6AB',
  hair: '#ECEAE4',
  track: '#E7E4DD',
  green: '#377A57',
  greenDeep: '#2B5F44',
  greenSoft: '#E9F3EC',
  gold: '#DCA62D',
  goldDeep: '#8E6A12',
  goldSoft: '#FBF2DC',
  coral: '#DF7059',
  coralDeep: '#AE4D3B',
  coralSoft: '#FBEDE8',
  blue: '#4A96B2',
  blueDeep: '#316E85',
  blueSoft: '#E9F4F8',
  violet: '#7A71C5',
  violetDeep: '#57509A',
  violetSoft: '#F0EEF9',
  red: '#D64B40',
  redSoft: '#FBECEA',
  white: '#FFFFFF'
};

const COL = {
  ink: THEME.ink,
  inkSoft: THEME.ink2,
  muted: THEME.ink3,
  cream: '#FFF9F1',
  paper: THEME.surface,
  mint: '#DDF0E4',
  mintDeep: '#6FBF8F',
  mintDark: THEME.green,
  sky: '#D7ECF7',
  skyDeep: '#9ED4EA',
  coral: THEME.coral,
  coralDeep: THEME.coralDeep,
  butter: '#F3C75B',
  gold: THEME.gold,
  goldDeep: THEME.goldDeep,
  water: '#9AD5E8',
  waterDeep: THEME.blueDeep,
  stone: '#EFE7DA',
  stoneDeep: '#CDBDA6',
  wood: '#C3A17B',
  teal: '#2F5A50',
  tealDeep: '#23423D',
  line: 'rgba(58,108,95,.14)',
  shadow: 'rgba(35,66,61,.14)',
  white: '#FFFFFF'
};

function font(size, weight) { return (weight || 400) + ' ' + size + 'px ' + FONT_FAMILY; }
function setFont(ctx, size, weight) { ctx.font = font(size, weight); }

function rrPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r == null ? 12 : r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}
function fillRR(ctx, x, y, w, h, r, fill) {
  rrPath(ctx, x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
}
function strokeRR(ctx, x, y, w, h, r, stroke, width) {
  rrPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width || 1;
  ctx.stroke();
}
function withShadow(ctx, color, blur, ox, oy, fn) {
  ctx.save();
  ctx.shadowColor = color || 'rgba(35,66,61,.14)';
  ctx.shadowBlur = blur == null ? 12 : blur;
  ctx.shadowOffsetX = ox == null ? 0 : ox;
  ctx.shadowOffsetY = oy == null ? 4 : oy;
  fn();
  ctx.restore();
}

/* 预烘焙柔和投影精灵：drawImage 拉伸代替 shadowBlur。
   低端机（尤其微信小游戏）上 shadowBlur 是每帧性能杀手。 */
let softShadowSprites = null;
function ensureSoftShadowSprites() {
  if (softShadowSprites) return softShadowSprites;
  const mk = function (r, g, b, a) {
    const c = IsWX ? wx.createCanvas() : document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(16, 16, 2, 16, 16, 16);
    grad.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')');
    grad.addColorStop(0.55, 'rgba(' + r + ',' + g + ',' + b + ',' + (a * 0.5).toFixed(3) + ')');
    grad.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    x.fillStyle = grad;
    x.fillRect(0, 0, 32, 32);
    return c;
  };
  softShadowSprites = {
    dark: mk(45, 60, 45, 0.30),
    warm: mk(95, 75, 45, 0.26),
    soft: mk(70, 80, 70, 0.22)
  };
  return softShadowSprites;
}
function drawSoftShadow(ctx, cx, cy, w, h, kind, alpha) {
  const sp = ensureSoftShadowSprites()[kind || 'dark'];
  ctx.save();
  if (alpha != null) ctx.globalAlpha = alpha;
  ctx.drawImage(sp, cx - w, cy - h, w * 2, h * 2);
  ctx.restore();
}
function linear(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s) => g.addColorStop(s[0], s[1]));
  return g;
}
function radial(ctx, x0, y0, r0, x1, y1, r1, stops) {
  const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  stops.forEach((s) => g.addColorStop(s[0], s[1]));
  return g;
}
function text(ctx, str, x, y, size, color, weight, align, baseline, maxWidth) {
  ctx.save();
  setFont(ctx, size, weight);
  ctx.fillStyle = color || THEME.ink;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'middle';
  if (maxWidth) ctx.fillText(str, x, y, maxWidth);
  else ctx.fillText(str, x, y);
  ctx.restore();
}
function textWidth(ctx, str, size, weight) {
  ctx.save(); setFont(ctx, size, weight); const w = ctx.measureText(str).width; ctx.restore(); return w;
}
function fitText(ctx, str, maxWidth, size, weight) {
  let s = String(str == null ? '' : str);
  if (textWidth(ctx, s, size, weight) <= maxWidth) return s;
  while (s.length > 1 && textWidth(ctx, s + '…', size, weight) > maxWidth) s = s.slice(0, -1);
  return s + '…';
}
function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
}
function ellipse(ctx, x, y, rx, ry, fill, rotation) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rotation || 0, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
}
function line(ctx, x1, y1, x2, y2, color, width, cap) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.strokeStyle = color || THEME.ink; ctx.lineWidth = width || 1;
  ctx.lineCap = cap || 'round'; ctx.stroke();
}
function wrapLines(ctx, str, maxWidth, size, weight) {
  ctx.save(); setFont(ctx, size, weight);
  const chars = String(str == null ? '' : str).split('');
  const noStart = '，。、！？；：）】」』…%,.!?;:';
  const lines = []; let cur = '';
  for (const ch of chars) {
    if (ch === '\n') { lines.push(cur); cur = ''; continue; }
    const test = cur + ch;
    if (ctx.measureText(test).width > maxWidth && cur) {
      // 避免标点出现在行首
      if (noStart.indexOf(ch) >= 0) { cur = test; continue; }
      lines.push(cur); cur = ch;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  ctx.restore();
  return lines;
}
function drawEmoji(ctx, emoji, x, y, size) {
  ctx.save();
  setFont(ctx, size, 400);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, x, y);
  ctx.restore();
}
function shorten(str, maxChars) {
  const s = String(str == null ? '' : str);
  return s.length > maxChars ? s.slice(0, Math.max(1, maxChars - 1)) + '…' : s;
}

/* =========================================================
   矢量图标（24×24 网格，线性风格，接近 SF Symbols 的观感）
   ========================================================= */
function drawIcon(ctx, name, cx, cy, size, color, weight) {
  const scale = size / 24;
  const stroke = color || THEME.ink;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = stroke;
  ctx.lineWidth = weight || 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (name) {
    case 'house':
      ctx.beginPath();
      ctx.moveTo(-9, -1.5); ctx.lineTo(0, -9.5); ctx.lineTo(9, -1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, -2.5); ctx.lineTo(-7, 9); ctx.lineTo(7, 9); ctx.lineTo(7, -2.5);
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-2, 9); ctx.lineTo(-2, 4); ctx.lineTo(2, 4); ctx.lineTo(2, 9); ctx.stroke();
      break;
    case 'bag':
      ctx.beginPath();
      ctx.moveTo(-7.5, -4); ctx.lineTo(-6, 9); ctx.lineTo(6, 9); ctx.lineTo(7.5, -4); ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -4.5, 4, Math.PI, 0); ctx.stroke();
      break;
    case 'heart':
      ctx.beginPath();
      ctx.moveTo(0, 9);
      ctx.bezierCurveTo(-11, 1.5, -9, -8.5, -3.5, -8.5);
      ctx.bezierCurveTo(-1.4, -8.5, 0, -6.7, 0, -5.2);
      ctx.bezierCurveTo(0, -6.7, 1.4, -8.5, 3.5, -8.5);
      ctx.bezierCurveTo(9, -8.5, 11, 1.5, 0, 9);
      ctx.stroke();
      break;
    case 'gear':
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        line(ctx, Math.cos(a) * 7.2, Math.sin(a) * 7.2, Math.cos(a) * 10.2, Math.sin(a) * 10.2, stroke, 2.2);
      }
      circle(ctx, 0, 0, 7, null); ctx.stroke();
      circle(ctx, 0, 0, 2.7, null); ctx.stroke();
      break;
    case 'coin':
      circle(ctx, 0, 0, 9.5, stroke);
      ctx.strokeStyle = 'rgba(255,255,255,.88)';
      ctx.lineWidth = 1.5;
      circle(ctx, 0, 0, 6.6, null); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-3.6, -3.4); ctx.lineTo(0, 0.6); ctx.lineTo(3.6, -3.4);
      ctx.moveTo(0, 0.6); ctx.lineTo(0, 5.8);
      ctx.moveTo(-2.7, 1.5); ctx.lineTo(2.7, 1.5);
      ctx.moveTo(-2.7, 3.3); ctx.lineTo(2.7, 3.3);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      break;
    case 'music':
      ctx.beginPath();
      ctx.arc(-3.6, 6.3, 3.1, 0, Math.PI * 2);
      ctx.fill();
      line(ctx, -0.6, 6.3, -0.6, -8.5, stroke, 2);
      ctx.beginPath();
      ctx.moveTo(-0.6, -8.5);
      ctx.quadraticCurveTo(6.4, -7.7, 6.6, -2.6);
      ctx.quadraticCurveTo(4.6, -4.4, -0.6, -4.2);
      ctx.closePath();
      ctx.fill();
      break;
    case 'bulb':
      ctx.beginPath();
      ctx.arc(0, -2.6, 5.8, Math.PI * 0.82, Math.PI * 0.18, false);
      ctx.lineTo(2.4, 5.2);
      ctx.lineTo(-2.4, 5.2);
      ctx.closePath();
      ctx.stroke();
      line(ctx, -2.2, 8.2, 2.2, 8.2, stroke, 1.7);
      line(ctx, 0, -11.5, 0, -9.6, stroke, 1.6);
      line(ctx, 8.4, -2.6, 10.5, -2.6, stroke, 1.6);
      line(ctx, -8.4, -2.6, -10.5, -2.6, stroke, 1.6);
      break;
    case 'drop':
      ctx.beginPath();
      ctx.moveTo(0, -9.5);
      ctx.bezierCurveTo(5.8, -2.6, 8.2, 1.2, 8.2, 4.2);
      ctx.bezierCurveTo(8.2, 8.6, 4.5, 10.2, 0, 10.2);
      ctx.bezierCurveTo(-4.5, 10.2, -8.2, 8.6, -8.2, 4.2);
      ctx.bezierCurveTo(-8.2, 1.2, -5.8, -2.6, 0, -9.5);
      ctx.stroke();
      break;
    case 'grain':
      line(ctx, 0, 9.5, 0, -4, stroke, 1.8);
      for (let i = 0; i < 3; i++) {
        const y = 6 - i * 4.2;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(-5.6, y - 1.8, -6.2, y - 4.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(5.6, y - 1.8, 6.2, y - 4.6); ctx.stroke();
      }
      break;
    case 'egg':
      ctx.beginPath();
      ctx.moveTo(0, -9.5);
      ctx.bezierCurveTo(4.4, -9.4, 7.6, -3.4, 7.6, 2.0);
      ctx.bezierCurveTo(7.6, 7.2, 4.3, 10, 0, 10);
      ctx.bezierCurveTo(-4.3, 10, -7.6, 7.2, -7.6, 2.0);
      ctx.bezierCurveTo(-7.6, -3.4, -4.4, -9.4, 0, -9.5);
      ctx.stroke();
      break;
    case 'sparkle':
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.quadraticCurveTo(1.6, -1.6, 10, 0);
      ctx.quadraticCurveTo(1.6, 1.6, 0, 10);
      ctx.quadraticCurveTo(-1.6, 1.6, -10, 0);
      ctx.quadraticCurveTo(-1.6, -1.6, 0, -10);
      ctx.fill();
      break;
    case 'seal':
      circle(ctx, 0, 0, 9, null); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4.2, 0.4); ctx.lineTo(-1.4, 3.4); ctx.lineTo(4.6, -3.4); ctx.stroke();
      break;
    case 'box':
      ctx.beginPath();
      ctx.moveTo(-8.5, -5); ctx.lineTo(0, -8.8); ctx.lineTo(8.5, -5); ctx.lineTo(8.5, 5); ctx.lineTo(0, 9); ctx.lineTo(-8.5, 5); ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-8.5, -5); ctx.lineTo(0, -1.2); ctx.lineTo(8.5, -5); ctx.moveTo(0, -1.2); ctx.lineTo(0, 9); ctx.stroke();
      break;
    case 'clipboard':
      ctx.beginPath();
      ctx.moveTo(-6.5, -8.5); ctx.lineTo(6.5, -8.5); ctx.lineTo(6.5, 9); ctx.lineTo(-6.5, 9); ctx.closePath();
      ctx.stroke();
      fillRR(ctx, -3.5, -10.5, 7, 3.5, 1.6, stroke);
      line(ctx, -3.5, -3, 3.5, -3, stroke, 1.4);
      line(ctx, -3.5, 1, 3.5, 1, stroke, 1.4);
      line(ctx, -3.5, 5, 1, 5, stroke, 1.4);
      break;
    case 'snow':
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        line(ctx, -Math.cos(a) * 9.5, -Math.sin(a) * 9.5, Math.cos(a) * 9.5, Math.sin(a) * 9.5, stroke, 1.7);
      }
      break;
    case 'check':
      ctx.beginPath(); ctx.moveTo(-6.5, 0.2); ctx.lineTo(-1.6, 5); ctx.lineTo(7, -5); ctx.stroke();
      break;
    case 'chevron':
      ctx.beginPath(); ctx.moveTo(-3.5, -6.5); ctx.lineTo(3, 0); ctx.lineTo(-3.5, 6.5); ctx.stroke();
      break;
    case 'close':
      line(ctx, -5.5, -5.5, 5.5, 5.5, stroke, 2);
      line(ctx, 5.5, -5.5, -5.5, 5.5, stroke, 2);
      break;
    case 'plus':
      line(ctx, -5.5, 0, 5.5, 0, stroke, 2);
      line(ctx, 0, -5.5, 0, 5.5, stroke, 2);
      break;
    case 'minus':
      line(ctx, -5.5, 0, 5.5, 0, stroke, 2);
      break;
    case 'lock':
      ctx.beginPath();
      ctx.arc(0, -2.6, 4.2, Math.PI, 0);
      ctx.stroke();
      fillRR(ctx, -6.2, -2.6, 12.4, 10, 3, stroke);
      circle(ctx, 0, 2.6, 1.5, 'rgba(255,255,255,.9)');
      break;
    case 'arrowDown':
      line(ctx, 0, -8, 0, 7, stroke, 2);
      ctx.beginPath(); ctx.moveTo(-5, 2); ctx.lineTo(0, 8); ctx.lineTo(5, 2); ctx.stroke();
      break;
    case 'arrowUp':
      line(ctx, 0, 8, 0, -7, stroke, 2);
      ctx.beginPath(); ctx.moveTo(-5, -2); ctx.lineTo(0, -8); ctx.lineTo(5, -2); ctx.stroke();
      break;
    case 'share':
      ctx.beginPath(); ctx.moveTo(-8, -3); ctx.lineTo(-8, 8); ctx.lineTo(8, 8); ctx.lineTo(8, -3); ctx.stroke();
      line(ctx, 0, 4, 0, -9, stroke, 2);
      ctx.beginPath(); ctx.moveTo(-4.5, -4.4); ctx.lineTo(0, -9); ctx.lineTo(4.5, -4.4); ctx.stroke();
      break;
    case 'reset':
      ctx.beginPath(); ctx.arc(0, 1, 8, Math.PI * 0.35, Math.PI * 1.62); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-8.2, -5.4); ctx.lineTo(-7.4, 1.4); ctx.lineTo(-1.2, -0.6); ctx.stroke();
      break;
    case 'help':
      circle(ctx, 0, 0, 9.5, null); ctx.stroke();
      ctx.save(); setFont(ctx, 12, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = stroke; ctx.fillText('?', 0, 0.5); ctx.restore();
      break;
    case 'sun':
      circle(ctx, 0, 0, 5.4, null); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        line(ctx, Math.cos(a) * 7.6, Math.sin(a) * 7.6, Math.cos(a) * 10, Math.sin(a) * 10, stroke, 1.7);
      }
      break;
    case 'moon':
      ctx.beginPath(); ctx.arc(0, 0, 9, Math.PI * 0.3, Math.PI * 1.5); ctx.stroke();
      break;
    case 'cart':
      ctx.beginPath(); ctx.moveTo(-10, -7); ctx.lineTo(-6.6, -7); ctx.lineTo(-3.4, 4); ctx.lineTo(7.4, 4); ctx.lineTo(9.6, -4.6); ctx.lineTo(-5.4, -4.6); ctx.stroke();
      circle(ctx, -2.6, 8.6, 2, null); ctx.stroke();
      circle(ctx, 6.4, 8.6, 2, null); ctx.stroke();
      break;
    default:
      circle(ctx, 0, 0, 8, null); ctx.stroke();
  }
  ctx.restore();
}

/* =========================================================
   品牌标记
   ========================================================= */
function drawBrandMark(ctx, x, y, size) {
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.save();
  circle(ctx, cx, cy, size / 2, THEME.greenSoft);
  ctx.strokeStyle = 'rgba(55,122,87,.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // 小鸡头
  const s = size / 34;
  ctx.translate(cx - 1.5 * s, cy + 1.6 * s);
  ctx.scale(s, s);
  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.arc(0, 1, 8.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#D9CBB6';
  ctx.lineWidth = 1;
  ctx.stroke();
  // 鸡冠
  circle(ctx, -4.6, -7.2, 2.6, THEME.coral);
  circle(ctx, -0.8, -8.8, 2.9, THEME.coral);
  circle(ctx, 3.1, -7.1, 2.5, THEME.coral);
  // 嘴
  ctx.beginPath();
  ctx.moveTo(6.6, 0.2);
  ctx.lineTo(11.4, 2.3);
  ctx.lineTo(6.7, 4.1);
  ctx.closePath();
  ctx.fillStyle = '#F0AF3F';
  ctx.fill();
  // 眼
  circle(ctx, 3.1, -1.7, 1.25, THEME.ink);
  circle(ctx, 3.5, -2.1, 0.42, '#FFFFFF');
  // 脸颊
  ellipse(ctx, 4.2, 3.2, 2.4, 1.5, 'rgba(240,170,140,.35)');
  ctx.restore();
}

/* =========================================================
   鸡蛋
   ========================================================= */
function eggColors(egg) {
  if (egg.golden) return { top: '#FFFBD8', mid: '#FFE477', bottom: '#EDB027', line: '#C08C18', glow: 'rgba(255,213,90,.55)' };
  if ((egg.valueMult || 1) >= 9) return { top: '#FFFDF2', mid: '#FFF1BC', bottom: '#E9CD79', line: '#C3A44E', glow: 'rgba(255,224,130,.4)' };
  if ((egg.valueMult || 1) >= 3) return { top: '#FDFFFC', mid: '#E9F9F0', bottom: '#C9E9D8', line: '#9DC7B3', glow: 'rgba(150,220,185,.3)' };
  return { top: '#FFFFFF', mid: '#FFFAF0', bottom: '#F0E5D3', line: '#D8CCB8', glow: 'rgba(255,255,255,.2)' };
}
/* 蛋身预烘焙精灵：蛋多时每枚蛋从约 20 次绘图降到 1 次 drawImage */
let eggSpriteCache = null;
const EGG_SPR = 220, EGG_SPR_SCALE = 3, EGG_SPR_O = 110;

function renderEggSprite(egg, key, dirty) {
  const c = IsWX ? wx.createCanvas() : document.createElement('canvas');
  c.width = EGG_SPR;
  c.height = EGG_SPR;
  const x = c.getContext('2d');
  x.setTransform(EGG_SPR_SCALE, 0, 0, EGG_SPR_SCALE, EGG_SPR_O, EGG_SPR_O);
  const w = 17;
  const h = 22;
  const rx = w * 0.5;
  const ry = h * 0.5;
  const col = eggColors(egg);
  if (egg.golden || (egg.valueMult || 1) >= 9) {
    const glow = x.createRadialGradient(0, -h * 0.06, 1, 0, 0, w * 1.9);
    glow.addColorStop(0, col.glow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = glow;
    circle(x, 0, 0, w * 1.9, null);
    x.fill();
  }
  // 圆润的蛋形：上端略窄，下端更饱满
  x.beginPath();
  x.moveTo(0, -ry);
  x.bezierCurveTo(rx * 0.56, -ry * 0.93, rx * 0.99, -ry * 0.28, rx * 0.99, ry * 0.18);
  x.bezierCurveTo(rx * 0.99, ry * 0.72, rx * 0.56, ry, 0, ry);
  x.bezierCurveTo(-rx * 0.56, ry, -rx * 0.99, ry * 0.72, -rx * 0.99, ry * 0.18);
  x.bezierCurveTo(-rx * 0.99, -ry * 0.28, -rx * 0.56, -ry * 0.93, 0, -ry);
  x.closePath();
  const g = linear(x, -w, -h, w, h, [[0, col.top], [0.5, col.mid], [1, col.bottom]]);
  x.fillStyle = g;
  x.fill();
  // 未清洗的蛋：灰尘与细碎斑点（斑点位置按变体固定，保证精灵可复用）
  if (dirty) {
    x.save();
    x.clip();
    x.fillStyle = 'rgba(108,92,70,.14)';
    x.fillRect(-w, -h, w * 2, h * 2);
    ellipse(x, -rx * 0.1, ry * 0.52, rx * 0.72, ry * 0.22, 'rgba(105,86,62,.14)');
    ellipse(x, rx * 0.35, -ry * 0.3, rx * 0.28, ry * 0.18, 'rgba(120,104,82,.1)');
    let seed = 7;
    for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) % 97;
    for (let i = 0; i < 7; i++) {
      const px = ((((seed + i * 29) % 101) / 100) - 0.5) * w * 0.8;
      const py = ((((seed * 3 + i * 43) % 101) / 100) - 0.5) * h * 0.76;
      circle(x, px, py, 0.55 + (i % 3) * 0.22, 'rgba(88,71,50,.3)');
    }
    x.restore();
  }
  x.strokeStyle = dirty ? 'rgba(150,128,100,.6)' : col.line;
  x.lineWidth = 0.85;
  x.stroke();
  ellipse(x, -w * 0.2, -h * 0.26, w * 0.11, h * 0.16, dirty ? 'rgba(255,255,255,.33)' : 'rgba(255,255,255,.72)', -0.4);
  if (egg.golden) {
    drawIcon(x, 'sparkle', w * 0.3, -h * 0.32, 7, 'rgba(255,255,255,.9)');
  }
  if (egg.processing) {
    if (egg.processing & 1) {
      drawIcon(x, 'sparkle', -rx * 0.55, -ry * 0.34, 5, 'rgba(74,150,178,.85)');
    }
    if (egg.processing & 2) {
      const by = ry * 0.3;
      const br = 5.6;
      circle(x, 0, by, br, 'rgba(255,253,248,.95)');
      x.strokeStyle = 'rgba(55,122,87,.45)';
      x.lineWidth = 0.7;
      x.stroke();
      drawIcon(x, 'check', 0, by + 0.2, 9, '#377A57', 2.1);
    }
    if (egg.processing & 4) {
      drawIcon(x, 'box', rx * 0.55, -ry * 0.35, 5, 'rgba(181,138,30,.85)');
    }
    if (egg.processing & 8) {
      drawIcon(x, 'snow', -rx * 0.58, ry * 0.38, 4.8, 'rgba(74,150,178,.85)');
    }
  }
  return c;
}
function eggSprite(egg) {
  if (!eggSpriteCache) eggSpriteCache = {};
  const dirty = !egg.golden && !((egg.processing || 0) & 1);
  const palette = egg.golden ? 3 : (egg.valueMult || 1) >= 9 ? 2 : (egg.valueMult || 1) >= 3 ? 1 : 0;
  const key = palette + (dirty ? 'd' : 'c') + ((egg.processing || 0) & 3);
  if (!eggSpriteCache[key]) eggSpriteCache[key] = renderEggSprite(egg, key, dirty);
  return eggSpriteCache[key];
}
function drawEggArt(ctx, egg, x, y, scale, t, alpha) {
  const sp = eggSprite(egg);
  const u = EGG_SPR_O / EGG_SPR_SCALE;
  const s = (EGG_SPR / EGG_SPR_SCALE) * scale;
  ctx.save();
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  ctx.translate(x, y);
  ctx.drawImage(sp, -u * scale, -u * scale, s, s);
  ctx.restore();
}

/* =========================================================
   母鸡 / 公鸡
   ========================================================= */
function chickenPalette(kind, tier) {
  if (kind === 'rooster') {
    return {
      body: '#F4B58C', bodyDark: '#E79C71', wing: '#E68F66', wingLine: '#B86644',
      tail: '#2F6B58', tail2: '#4F927A', comb: '#D64F43', beak: '#F0A53A',
      legs: '#D69533', outline: '#B98362', cheek: '#FAD3BC', eye: '#2A1D18',
      belly: '#FFD7BC'
    };
  }
  if (tier >= 3) {
    return {
      body: '#FFEFB8', bodyDark: '#F4DF95', wing: '#F8DA8D', wingLine: '#C9A346',
      tail: '#E9C25B', tail2: '#F7DFA0', comb: '#DE6D55', beak: '#F0A53A',
      legs: '#D69533', outline: '#CBA653', cheek: '#FFF3CD', eye: '#3B2B14',
      belly: '#FFF8DC'
    };
  }
  if (tier >= 2) {
    return {
      body: '#E9F8F0', bodyDark: '#D2EDE0', wing: '#C4E5D6', wingLine: '#8CBCA7',
      tail: '#A4D1BB', tail2: '#CBE9DC', comb: '#DF6D55', beak: '#F0A53A',
      legs: '#D69533', outline: '#A3C6B6', cheek: '#FFFDF7', eye: '#2B3A31',
      belly: '#F7FFFB'
    };
  }
  return {
    body: '#FFFCF5', bodyDark: '#F0E7D7', wing: '#F7EEDF', wingLine: '#CBBBA3',
    tail: '#EFE2CD', tail2: '#F8F0E3', comb: '#DE6A54', beak: '#F0A53A',
    legs: '#D69533', outline: '#D6C8B3', cheek: '#FFF2E2', eye: '#2C2118',
    belly: '#FFFDF9'
  };
}

/* 鸡身预烘焙精灵：把每只鸡每帧约 50 次绘图降到 1 次 drawImage + 腿，
   鸡多时不再掉帧。精灵按 种类×阶级×头部姿态×睁闭眼 懒加载。 */
const CH_SPR_W = 200, CH_SPR_H = 220, CH_SPR_SCALE = 3, CH_SPR_OX = 102, CH_SPR_OY = 182;
let chickenSpriteCache = null;

function renderChickenSprite(kind, tier, headMode, eyesClosed) {
  const c = IsWX ? wx.createCanvas() : document.createElement('canvas');
  c.width = CH_SPR_W;
  c.height = CH_SPR_H;
  const x = c.getContext('2d');
  x.setTransform(CH_SPR_SCALE, 0, 0, CH_SPR_SCALE, CH_SPR_OX, CH_SPR_OY);
  const p = chickenPalette(kind, tier);
  const eating = headMode === 'eat';
  const drinking = headMode === 'drink';
  // 尾羽
  if (kind === 'rooster') {
    x.fillStyle = p.tail;
    x.beginPath();
    x.moveTo(-8, -27);
    x.bezierCurveTo(-26, -36, -30, -55, -17, -58);
    x.bezierCurveTo(-16, -43, -7, -34, -2, -29);
    x.closePath(); x.fill();
    x.fillStyle = p.tail2;
    x.beginPath();
    x.moveTo(-8, -24);
    x.bezierCurveTo(-28, -27, -32, -43, -21, -47);
    x.bezierCurveTo(-18, -36, -9, -30, -3, -27);
    x.closePath(); x.fill();
  } else {
    x.fillStyle = p.tail;
    x.beginPath();
    x.moveTo(-9, -26);
    x.bezierCurveTo(-22, -31, -24, -42, -16, -43);
    x.bezierCurveTo(-16, -35, -9, -30, -3, -27);
    x.closePath(); x.fill();
    x.fillStyle = p.tail2;
    x.beginPath();
    x.moveTo(-8, -22);
    x.bezierCurveTo(-24, -23, -25, -33, -17, -34);
    x.bezierCurveTo(-15, -29, -9, -26, -3, -25);
    x.closePath(); x.fill();
  }
  // 身体
  x.fillStyle = p.body;
  x.strokeStyle = p.outline;
  x.lineWidth = 1.1;
  x.beginPath();
  x.moveTo(-12, -27);
  x.bezierCurveTo(-10, -40, 4, -43, 12, -35);
  x.bezierCurveTo(20, -28, 19, -14, 9, -10);
  x.bezierCurveTo(0, -6, -12, -12, -13, -20);
  x.closePath();
  x.fill();
  x.stroke();
  // 腹部亮色
  ellipse(x, 3, -15, 7.5, 5.4, p.belly);
  // 翅膀
  x.fillStyle = p.wing;
  x.beginPath();
  x.moveTo(-6, -30);
  x.bezierCurveTo(2, -35, 12, -28, 12, -21);
  x.bezierCurveTo(8, -14, -3, -13, -8, -20);
  x.closePath();
  x.fill();
  x.stroke();
  x.strokeStyle = p.wingLine;
  x.lineWidth = 1;
  x.beginPath(); x.moveTo(0, -26); x.quadraticCurveTo(7, -25, 9, -21); x.stroke();
  x.beginPath(); x.moveTo(-2, -21); x.quadraticCurveTo(4, -20, 7, -17); x.stroke();
  if (tier >= 2) {
    x.fillStyle = tier >= 3 ? 'rgba(198,150,45,.45)' : 'rgba(90,150,125,.35)';
    circle(x, -3, -29, 1.5, x.fillStyle);
    circle(x, 4, -22, 1.2, x.fillStyle);
    circle(x, -6, -18, 1, x.fillStyle);
  }
  // 颈部
  x.fillStyle = p.bodyDark;
  x.beginPath();
  x.moveTo(7, -30);
  x.quadraticCurveTo(9, -40, 16, -41);
  x.lineTo(20, -30);
  x.quadraticCurveTo(13, -25, 7, -27);
  x.closePath();
  x.fill();
  // 头部
  const headPeck = eating ? 4 : drinking ? 3 : 0;
  x.save();
  x.translate(19, -41 + headPeck);
  if (eating) x.rotate(0.2);
  if (drinking) x.rotate(0.09);
  // 鸡冠
  x.fillStyle = p.comb;
  circle(x, -6.2, -9, 3.3, p.comb);
  circle(x, -1, -12.2, 3.6, p.comb);
  circle(x, 4.2, -9.4, 3.1, p.comb);
  // 头
  circle(x, 0, -4, 8.1, p.body);
  x.strokeStyle = p.outline;
  x.lineWidth = 1.05;
  x.stroke();
  // 脸颊
  ellipse(x, 1.2, 0.8, 4.5, 3.3, p.cheek);
  // 嘴
  x.beginPath();
  x.moveTo(7, -4.4); x.lineTo(13.2, -1.3); x.lineTo(7.2, 1.6);
  x.closePath();
  x.fillStyle = p.beak;
  x.fill();
  x.strokeStyle = 'rgba(160,100,26,.35)';
  x.lineWidth = 0.8;
  x.stroke();
  // 肉垂
  x.fillStyle = p.comb;
  circle(x, 4.3, 5, 2.1, p.comb);
  // 眼睛（睁 / 闭两态烘焙成不同精灵）
  if (eyesClosed) {
    x.strokeStyle = p.eye;
    x.lineWidth = 1.25;
    x.beginPath(); x.arc(3.8, -5, 2, 0.2, Math.PI - 0.2); x.stroke();
  } else {
    circle(x, 4, -5.2, 1.5, p.eye);
    circle(x, 4.5, -5.7, 0.46, '#FFFFFF');
  }
  x.restore();
  // 阶级徽章
  if (kind === 'hen' && tier > 1) {
    circle(x, -17, -32, 5.2, tier >= 3 ? '#FFF6CF' : '#EFFAF4');
    x.strokeStyle = tier >= 3 ? '#C9A03A' : '#72A98F';
    x.lineWidth = 1;
    x.stroke();
    text(x, tier >= 3 ? 'Ⅲ' : 'Ⅱ', -17, -32, 6, tier >= 3 ? '#96700F' : '#356C59', 600, 'center');
  }
  return c;
}
function chickenSprite(kind, tier, headMode, eyesClosed) {
  if (!chickenSpriteCache) chickenSpriteCache = {};
  const key = kind + ':' + tier + ':' + headMode + ':' + (eyesClosed ? 1 : 0);
  if (!chickenSpriteCache[key]) chickenSpriteCache[key] = renderChickenSprite(kind, tier, headMode, eyesClosed);
  return chickenSpriteCache[key];
}

function drawChickenArt(ctx, c, x, y, size, t, nightAlpha) {
  const p = chickenPalette(c.kind, c.tier);
  const scale = size / 46;
  const walking = !!c.walk && !c.sleeping;
  const eating = c.state === 'eating';
  const drinking = c.state === 'drinking';
  const bob = c.sleeping ? Math.sin(t * 1.8 + c.phase) * 0.45 : (walking ? Math.sin(t * 12 + c.phase) * 1.4 : Math.sin(t * 2.4 + c.phase) * 0.65);
  const layingShift = c.state === 'laying' ? -2.4 : 0;
  const legSwing = walking ? Math.sin(t * 13 + c.phase) * 2.2 : 0;
  const blinkCycle = (t * 0.6 + c.phase) % 4.6;
  const blink = !c.sleeping && blinkCycle > 4.4;
  const sprite = chickenSprite(c.kind, c.tier, eating ? 'eat' : drinking ? 'drink' : 'idle', !!(c.sleeping || blink));

  ctx.save();
  ctx.translate(x, y);
  ellipse(ctx, 0, 2 * scale, 15 * scale, 3 * scale, 'rgba(51,71,48,.13)');
  ctx.scale((c.face < 0 ? -1 : 1) * scale, scale);
  // 腿（动态，保留走路摆动）
  ctx.strokeStyle = p.legs;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-4, -11); ctx.lineTo(-5 - legSwing, -1);
  ctx.moveTo(5, -11); ctx.lineTo(6 + legSwing, -1);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-5 - legSwing, -1); ctx.lineTo(-8 - legSwing, 0.6);
  ctx.moveTo(-5 - legSwing, -1); ctx.lineTo(-5 - legSwing, 1.4);
  ctx.moveTo(-5 - legSwing, -1); ctx.lineTo(-2 - legSwing, 0.5);
  ctx.moveTo(6 + legSwing, -1); ctx.lineTo(3 + legSwing, 0.6);
  ctx.moveTo(6 + legSwing, -1); ctx.lineTo(6 + legSwing, 1.4);
  ctx.moveTo(6 + legSwing, -1); ctx.lineTo(9 + legSwing, 0.5);
  ctx.stroke();
  ctx.translate(0, bob + layingShift);
  // 鸡身主体（预烘焙精灵：尾羽 / 身体 / 翅膀 / 头 / 徽章）
  ctx.drawImage(sprite,
    -CH_SPR_OX / CH_SPR_SCALE, -CH_SPR_OY / CH_SPR_SCALE,
    CH_SPR_W / CH_SPR_SCALE, CH_SPR_H / CH_SPR_SCALE);
  ctx.restore();

  // 夜晚压暗
  if (nightAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.45, nightAlpha * 0.4);
    ellipse(ctx, x, y - size * 0.55, size * 0.4, size * 0.52, '#0E1B2E');
    ctx.restore();
  }
  // 睡觉 / 气泡
  if (c.sleeping) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    text(ctx, 'z Z', x + size * 0.34, y - size * 0.92, Math.max(9, size * 0.17), '#E4EEF8', 600, 'center');
    ctx.restore();
  } else if (c.bubble && c.bubbleUntil > nowMs()) {
    const bw = Math.max(32, textWidth(ctx, c.bubble, 10, 600) + 16);
    const by = y - size * 1.04;
    ctx.save();
    dropBubble(ctx, x - bw / 2, by - 11, bw, 22, 11, c.bubble === '饿了' || c.bubble === '渴了' ? '#FFF1EA' : '#FFFAEB');
    text(ctx, c.bubble, x, by, 10, c.bubble === '饿了' || c.bubble === '渴了' ? '#AE5139' : '#7A601D', 600, 'center');
    ctx.restore();
  }
}
function dropBubble(ctx, x, y, w, h, r, fill) {
  ctx.save();
  drawSoftShadow(ctx, x + w / 2, y + h / 2 + 2, w * 0.75, h * 0.85, 'soft', 0.45);
  ctx.fillStyle = fill;
  rrPath(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,55,45,.08)';
  ctx.lineWidth = 0.8;
  rrPath(ctx, x, y, w, h, r);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + w / 2 - 4, y + h - 1);
  ctx.lineTo(x + w / 2 + 1, y + h + 5);
  ctx.lineTo(x + w / 2 + 5, y + h - 1);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

/* =========================================================
   鸡舍
   ========================================================= */
function drawBarnArt(ctx, x, y, w, h, t, seasonIndex, weatherMode) {
  const snow = seasonIndex === 3 || weatherMode === 'snow';
  const nightWindows = visualNight > 0.3;
  const litWindows = nightWindows && hasNightLight();
  ctx.save();
  // 地面阴影
  ellipse(ctx, x + w * 0.52, y + h * 0.985, w * 0.45, h * 0.055, 'rgba(55,45,30,.15)');
  // 烟囱
  fillRR(ctx, x + w * 0.71, y + h * 0.05, w * 0.085, h * 0.31, 3, '#D9A183');
  fillRR(ctx, x + w * 0.695, y + h * 0.035, w * 0.115, h * 0.05, 3, '#C68A6D');
  // 主体
  drawSoftShadow(ctx, x + w * 0.5, y + h * 0.71 + 5, w * 0.82, h * 0.44, 'warm', 0.9);
  fillRR(ctx, x + w * 0.125, y + h * 0.45, w * 0.75, h * 0.52, 9, '#FFF9EE');
  ctx.strokeStyle = 'rgba(190,163,132,.45)';
  ctx.lineWidth = 1;
  rrPath(ctx, x + w * 0.125, y + h * 0.45, w * 0.75, h * 0.52, 9);
  ctx.stroke();
  // 木板纹理
  ctx.save();
  ctx.globalAlpha = 0.3;
  for (let i = 1; i < 5; i++) line(ctx, x + w * (0.125 + i * 0.15), y + h * 0.47, x + w * (0.125 + i * 0.15), y + h * 0.95, '#E0C9AE', 0.7);
  ctx.restore();
  // 地基
  fillRR(ctx, x + w * 0.105, y + h * 0.925, w * 0.79, h * 0.06, 4, '#E4D8C6');
  // 屋顶
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + w * 0.5, y + h * 0.015);
  ctx.quadraticCurveTo(x + w * 0.68, y + h * 0.12, x + w * 0.97, y + h * 0.44);
  ctx.lineTo(x + w * 0.03, y + h * 0.44);
  ctx.quadraticCurveTo(x + w * 0.32, y + h * 0.12, x + w * 0.5, y + h * 0.015);
  ctx.closePath();
  const roofStyle = state && state.decor ? state.decor.roof : 0;
  const roofStops = snow
    ? [[0, '#FBFDFC'], [0.6, '#E8F1F0'], [1, '#D4E2E2']]
    : roofStyle === 1
      ? [[0, '#A9D6EE'], [0.55, '#7FB8DE'], [1, '#5E97C2']]
      : roofStyle === 2
        ? [[0, '#F0DCA0'], [0.55, '#DFC57E'], [1, '#C8A65A']]
        : [[0, '#F1987F'], [0.55, '#EA7F67'], [1, '#D9644F']];
  const roof = linear(ctx, x, y, x, y + h * 0.44, roofStops);
  ctx.fillStyle = roof;
  ctx.fill();
  ctx.strokeStyle = snow ? 'rgba(190,210,210,.6)'
    : roofStyle === 1 ? 'rgba(70,120,160,.35)'
      : roofStyle === 2 ? 'rgba(150,120,60,.38)'
        : 'rgba(174,77,59,.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // 屋面高光
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.2, y + h * 0.35);
  ctx.quadraticCurveTo(x + w * 0.36, y + h * 0.2, x + w * 0.49, y + h * 0.1);
  ctx.stroke();
  ctx.restore();
  // 屋檐
  fillRR(ctx, x + w * 0.145, y + h * 0.425, w * 0.71, h * 0.045, 3, snow ? '#F4F9F9' : '#FFF4E2');
  // 圆窗
  circle(ctx, x + w * 0.5, y + h * 0.30, w * 0.075,
    litWindows ? '#FFE3A2' : nightWindows ? '#647C8C' : (snow ? '#DCEFF2' : '#D9EFF7'));
  ctx.strokeStyle = '#FFFDF6';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  line(ctx, x + w * 0.5, y + h * 0.225, x + w * 0.5, y + h * 0.375, '#FFFDF6', 1.6);
  line(ctx, x + w * 0.425, y + h * 0.30, x + w * 0.575, y + h * 0.30, '#FFFDF6', 1.6);
  // 门
  const doorX = x + w * 0.565;
  const doorW = w * 0.19;
  const doorY = y + h * 0.61;
  const doorH = h * 0.32;
  ctx.beginPath();
  ctx.moveTo(doorX, doorY + doorH);
  ctx.lineTo(doorX, doorY + doorW * 0.5);
  ctx.quadraticCurveTo(doorX + doorW / 2, doorY - doorW * 0.06, doorX + doorW, doorY + doorW * 0.5);
  ctx.lineTo(doorX + doorW, doorY + doorH);
  ctx.closePath();
  ctx.fillStyle = '#38685A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,250,240,.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.28;
  line(ctx, doorX + doorW * 0.5, doorY + 2, doorX + doorW * 0.5, doorY + doorH, '#BFDCD3', 1);
  line(ctx, doorX + 2, doorY + doorH * 0.6, doorX + doorW - 2, doorY + doorH * 0.6, '#BFDCD3', 1);
  ctx.restore();
  circle(ctx, doorX + doorW * 0.79, doorY + doorH * 0.56, 1.7, '#F5C85B');
  // 窗户
  const winX = x + w * 0.22;
  const winY = y + h * 0.58;
  const winW = w * 0.21;
  const winH = h * 0.17;
  fillRR(ctx, winX, winY, winW, winH, 3,
    litWindows ? '#FFE3A2' : nightWindows ? '#6B8292' : (snow ? '#E2F3F6' : '#D9F1F8'));
  ctx.strokeStyle = '#FFFDF6';
  ctx.lineWidth = 2;
  rrPath(ctx, winX, winY, winW, winH, 3);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,253,246,.9)';
  ctx.lineWidth = 1.1;
  line(ctx, winX + winW / 2, winY + 1, winX + winW / 2, winY + winH - 1, '#FFFDF6', 1.1);
  line(ctx, winX + 1, winY + winH / 2, winX + winW - 1, winY + winH / 2, '#FFFDF6', 1.1);
  // 花箱
  fillRR(ctx, winX - 2, winY + winH + 2, winW + 4, h * 0.045, 2, '#C79772');
  const flowerY = winY + winH + 1;
  const flowerColors = ['#F5A08C', '#F6D26E', '#F6B5C7'];
  for (let i = 0; i < 4; i++) {
    circle(ctx, winX + 3 + i * (winW - 6) / 3, flowerY - 1, 1.8, flowerColors[i % 3]);
  }
  // 公鸡风向标
  line(ctx, x + w * 0.5, y + h * 0.02, x + w * 0.5, y - h * 0.055, '#5B7F72', 1.3);
  ctx.fillStyle = '#5B7F72';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.455, y - h * 0.05);
  ctx.lineTo(x + w * 0.55, y - h * 0.035);
  ctx.lineTo(x + w * 0.455, y - h * 0.02);
  ctx.closePath();
  ctx.fill();
  // 炊烟
  ctx.save();
  ctx.globalAlpha = 0.22;
  circle(ctx, x + w * 0.755, y - h * 0.015, 3.6 + Math.sin(t * 1.3) * 1.2, '#E9F1ED');
  circle(ctx, x + w * 0.78, y - h * 0.06, 2.6, '#E9F1ED');
  ctx.restore();
  // 夜间窗灯（只有开灯时亮，强化开灯/关灯的区别）
  if (litWindows) {
    ctx.save();
    ctx.globalAlpha = (visualNight - 0.3) * 0.9;
    const glow = radial(ctx, winX + winW / 2, winY + winH / 2, 1, winX + winW / 2, winY + winH / 2, w * 0.32, [[0, 'rgba(255,214,130,.55)'], [1, 'rgba(255,214,130,0)']]);
    ctx.fillStyle = glow;
    circle(ctx, winX + winW / 2, winY + winH / 2, w * 0.32, null);
    ctx.fill();
    fillRR(ctx, winX + 2, winY + 2, winW - 4, winH - 4, 2, 'rgba(255,230,160,.85)');
    ctx.restore();
  }
  ctx.restore();
}

/* =========================================================
   竖向食物罐 / 清水罐
   ========================================================= */
function drawTroughArt(ctx, x, y, w, h, kind, t, snow) {
  const isWater = kind === 'water';
  const stock = isWater ? state.water : state.feed;
  const cap = isWater ? getWaterCap() : getFeedCap();
  const ratio = cap > 0 ? clamp(stock / cap, 0, 1) : 0;
  const cx = x + w / 2;
  const base = y + h;
  const bodyW = w * 0.74;
  const bodyX = cx - bodyW / 2;
  const bodyTop = y + h * 0.09;
  const bodyBottom = base - h * 0.09;
  const bodyH = bodyBottom - bodyTop;
  // 食物托盘朝向右侧鸡群，清水托盘朝向左侧鸡群
  const sign = isWater ? -1 : 1;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.36, h * 0.045, 'rgba(55,45,30,.13)');
  // 底座
  fillRR(ctx, cx - w * 0.32, base - h * 0.08, w * 0.64, h * 0.06, 3, '#C8A982');
  // 底部托盘
  const trayW = w * 0.5;
  const trayX = cx + sign * w * 0.16 - trayW / 2;
  const trayY = base - h * 0.14;
  ellipse(ctx, trayX + trayW / 2, trayY + h * 0.055, trayW / 2, h * 0.035, 'rgba(55,45,30,.12)');
  fillRR(ctx, trayX, trayY, trayW, h * 0.075, 3, isWater ? '#E4F2EF' : '#EAD6B8');
  ctx.strokeStyle = isWater ? 'rgba(120,170,175,.4)' : 'rgba(170,135,90,.4)';
  ctx.lineWidth = 0.9;
  rrPath(ctx, trayX, trayY, trayW, h * 0.075, 3);
  ctx.stroke();
  ellipse(ctx, trayX + trayW / 2, trayY + h * 0.018, trayW * 0.32, h * 0.02, isWater ? '#8FCFE2' : '#D9B261');
  if (isWater) {
    // 立式储水罐
    drawSoftShadow(ctx, cx, bodyTop + h * 0.04 + bodyH * 0.45 + 3, bodyW * 0.62, bodyH * 0.48, 'dark', 0.85);
    fillRR(ctx, bodyX, bodyTop + h * 0.04, bodyW, bodyH * 0.9, bodyW * 0.26, linear(ctx, bodyX, bodyTop, bodyX + bodyW, bodyBottom, [[0, '#F6FCFC'], [1, '#D7EDF0']]));
    ctx.strokeStyle = 'rgba(130,175,180,.5)';
    ctx.lineWidth = 1;
    rrPath(ctx, bodyX, bodyTop + h * 0.04, bodyW, bodyH * 0.9, bodyW * 0.26);
    ctx.stroke();
    // 顶盖
    ellipse(ctx, cx, bodyTop + h * 0.05, bodyW * 0.5, h * 0.045, '#D2E9EC');
    ctx.strokeStyle = 'rgba(120,165,170,.45)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    fillRR(ctx, cx - bodyW * 0.14, bodyTop + h * 0.005, bodyW * 0.28, h * 0.03, 3, '#B7D8DC');
    // 竖向水位窗
    const winW = w * 0.24;
    const winH = bodyH * 0.58;
    const winX = cx - winW / 2;
    const winY = bodyTop + bodyH * 0.26;
    fillRR(ctx, winX, winY, winW, winH, winW / 2, 'rgba(56,100,106,.42)');
    const fillH = Math.max(0, winH * ratio);
    if (fillH > 2) {
      fillRR(ctx, winX + 1.5, winY + winH - fillH + 1.5, winW - 3, fillH - 3, Math.max(1, (winW - 3) / 2), '#63BBD4');
      ctx.save();
      ctx.globalAlpha = 0.55;
      line(ctx, winX + 3, winY + winH - fillH + 4, winX + winW - 3, winY + winH - fillH + 4, '#E9FAFF', 1);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 0.8;
    rrPath(ctx, winX, winY, winW, winH, winW / 2);
    ctx.stroke();
    // 水龙头朝托盘
    fillRR(ctx, bodyX - w * 0.06, bodyBottom - h * 0.2, w * 0.16, h * 0.035, 2, '#5D7A6E');
    fillRR(ctx, bodyX - w * 0.055, bodyBottom - h * 0.18, w * 0.035, h * 0.06, 1.5, '#5D7A6E');
    drawIcon(ctx, 'drop', cx, bodyTop + h * 0.18, 8, 'rgba(58,130,150,.75)');
    // 箍带
    ctx.save();
    ctx.globalAlpha = 0.35;
    line(ctx, bodyX + 2, bodyTop + bodyH * 0.42, bodyX + bodyW - 2, bodyTop + bodyH * 0.42, '#8FBFC5', 1.4);
    line(ctx, bodyX + 2, bodyTop + bodyH * 0.72, bodyX + bodyW - 2, bodyTop + bodyH * 0.72, '#8FBFC5', 1.4);
    ctx.restore();
  } else {
    // 立式饲料罐
    drawSoftShadow(ctx, cx, bodyTop + h * 0.06 + bodyH * 0.45 + 3, bodyW * 0.62, bodyH * 0.48, 'warm', 0.85);
    fillRR(ctx, bodyX, bodyTop + h * 0.06, bodyW, bodyH * 0.9, bodyW * 0.14, linear(ctx, bodyX, bodyTop, bodyX + bodyW, bodyBottom, [[0, '#F6E7CF'], [1, '#DFC29A']]));
    ctx.strokeStyle = 'rgba(160,125,80,.5)';
    ctx.lineWidth = 1;
    rrPath(ctx, bodyX, bodyTop + h * 0.06, bodyW, bodyH * 0.9, bodyW * 0.14);
    ctx.stroke();
    // 小屋顶
    ctx.beginPath();
    ctx.moveTo(cx, bodyTop - h * 0.01);
    ctx.lineTo(bodyX + bodyW + w * 0.02, bodyTop + h * 0.09);
    ctx.lineTo(bodyX - w * 0.02, bodyTop + h * 0.09);
    ctx.closePath();
    ctx.fillStyle = '#B9895C';
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,100,60,.5)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    // 竖向粮仓窗
    const winW = w * 0.26;
    const winH = bodyH * 0.56;
    const winX = cx - winW / 2;
    const winY = bodyTop + bodyH * 0.28;
    fillRR(ctx, winX, winY, winW, winH, winW / 2, 'rgba(92,70,40,.4)');
    const fillH = Math.max(0, winH * ratio);
    if (fillH > 2) {
      fillRR(ctx, winX + 1.5, winY + winH - fillH + 1.5, winW - 3, fillH - 3, Math.max(1, (winW - 3) / 2), '#E3B64F');
      ctx.save();
      ctx.globalAlpha = 0.6;
      for (let i = 0; i < 5; i++) {
        const gx = winX + 3 + ((i * 17) % 100) / 100 * (winW - 6);
        const gy = winY + winH - fillH + 5 + ((i * 31) % 100) / 100 * Math.max(1, fillH - 10);
        circle(ctx, gx, gy, 1, '#C79735');
      }
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 0.8;
    rrPath(ctx, winX, winY, winW, winH, winW / 2);
    ctx.stroke();
    // 出料口
    ctx.beginPath();
    ctx.moveTo(cx + sign * bodyW * 0.2, bodyBottom - h * 0.22);
    ctx.lineTo(cx + sign * (bodyW * 0.42 + w * 0.1), bodyBottom - h * 0.15);
    ctx.lineTo(cx + sign * bodyW * 0.18, bodyBottom - h * 0.11);
    ctx.closePath();
    ctx.fillStyle = '#B9895C';
    ctx.fill();
    drawIcon(ctx, 'grain', cx, bodyTop + h * 0.18, 9, 'rgba(155,118,48,.8)');
    // 箍带
    ctx.save();
    ctx.globalAlpha = 0.35;
    line(ctx, bodyX + 2, bodyTop + bodyH * 0.46, bodyX + bodyW - 2, bodyTop + bodyH * 0.46, '#B08B5B', 1.3);
    line(ctx, bodyX + 2, bodyTop + bodyH * 0.76, bodyX + bodyW - 2, bodyTop + bodyH * 0.76, '#B08B5B', 1.3);
    ctx.restore();
  }
  // 低库存提示由场景层的引导高亮统一绘制
  if (snow) {
    ctx.save();
    ctx.globalAlpha = 0.8;
    ellipse(ctx, cx, bodyTop - h * 0.005, bodyW * 0.46, h * 0.022, '#FFFFFF');
    ctx.restore();
  }
  ctx.restore();
}

/* =========================================================
   自动投喂机：食物 / 清水各一台，分列场景左右
   ========================================================= */
function drawAutoFeederArt(ctx, x, y, w, h, kind, level, rate, t, pipeRevealed) {
  const showPipe = pipeRevealed !== false;
  const isWater = kind === 'water';
  const cx = x + w / 2;
  const base = y + h;
  const active = level > 0;
  const running = active && rate > 0;
  const dir = isWater ? -1 : 1; // 出料管朝向中间的罐子
  const accent = isWater ? '#4E8FA2' : '#A87E3E';
  const bodyTop = y + h * 0.24;
  const bodyBottom = base - h * 0.08;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.44, h * 0.055, 'rgba(55,45,30,.14)');
  // 底座
  fillRR(ctx, cx - w * 0.44, base - h * 0.1, w * 0.88, h * 0.1, 3, '#C7B08F');
  // 机身
  drawSoftShadow(ctx, cx, bodyTop + (bodyBottom - bodyTop) / 2 + 3, w * 0.44, (bodyBottom - bodyTop) * 0.52, 'dark', 0.85);
  fillRR(ctx, cx - w * 0.36, bodyTop, w * 0.72, bodyBottom - bodyTop, w * 0.12,
    linear(ctx, cx - w * 0.36, bodyTop, cx + w * 0.36, bodyBottom,
      isWater ? [[0, '#EAF8FA'], [1, '#A9D8E4']] : [[0, '#FBF0DA'], [1, '#DFC08C']]));
  ctx.strokeStyle = isWater ? 'rgba(90,145,160,.5)' : 'rgba(160,120,65,.5)';
  ctx.lineWidth = 1;
  rrPath(ctx, cx - w * 0.36, bodyTop, w * 0.72, bodyBottom - bodyTop, w * 0.12);
  ctx.stroke();
  // 顶部风扇：管道运转时转动
  const fanY = y + h * 0.14;
  ctx.save();
  ctx.translate(cx, fanY);
  if (running) ctx.rotate(t * 4.2);
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI * 2 / 3);
    fillRR(ctx, -w * 0.045, -h * 0.02, w * 0.09, h * 0.13, w * 0.045, isWater ? '#7FC0D2' : '#D9A94E');
    ctx.restore();
  }
  circle(ctx, 0, 0, w * 0.06, accent);
  ctx.restore();
  // 侧面出料管
  const pipeW = w * 0.24;
  const pipeX = dir > 0 ? cx + w * 0.34 : cx - w * 0.34 - pipeW;
  if (showPipe) {
    fillRR(ctx, pipeX, bodyTop + h * 0.16, pipeW, h * 0.055, 1.6, '#5D7A6E');
    if (active) fillRR(ctx, pipeX, bodyTop + h * 0.16, Math.max(2, pipeW * 0.45), h * 0.055, 1.6, isWater ? '#6FA9B8' : '#B98B4E');
  }
  // 面板图标
  drawIcon(ctx, isWater ? 'drop' : 'grain', cx, bodyTop + (bodyBottom - bodyTop) * 0.56, w * 0.2, isWater ? 'rgba(46,116,136,.85)' : 'rgba(150,110,40,.9)');
  // 状态灯
  const dotX = cx + dir * w * 0.23;
  const dotY = bodyTop + h * 0.07;
  ctx.save();
  if (running) {
    ctx.globalAlpha = 0.28 + 0.22 * Math.sin(t * 4);
    circle(ctx, dotX, dotY, w * 0.11, isWater ? 'rgba(120,220,235,.5)' : 'rgba(255,214,120,.55)');
    ctx.globalAlpha = 1;
  }
  circle(ctx, dotX, dotY, w * 0.045, running ? (isWater ? '#64C8DB' : '#F2C352') : (active ? '#93A79B' : '#B9B2A4'));
  ctx.restore();
  // 未建造时的加号提示
  if (!active && showPipe) {
    const px = cx + w * 0.33;
    const py = y + h * 0.27;
    drawSoftShadow(ctx, px, py + 1.5, 24, 24, 'dark', 0.5);
    circle(ctx, px, py, 8.5, 'rgba(255,255,255,.96)');
    drawIcon(ctx, 'plus', px, py, 9, isWater ? THEME.blueDeep : THEME.goldDeep, 2.1);
  }
  ctx.restore();
}

/* =========================================================
   传送带
   ========================================================= */
function drawBeltArt(ctx, x, y, w, h, level, speed, dir, t, kind) {
  const active = level > 0;
  ctx.save();
  if (!active) {
    ctx.save();
    ctx.setLineDash([2, 5]);
    line(ctx, x, y + h / 2, x + w, y + h / 2, 'rgba(120,150,138,.45)', 2);
    ctx.restore();
    // 右端的加号提示
    const px = x + w - 10;
    const py = y + h / 2;
    drawSoftShadow(ctx, px, py + 1.5, 24, 24, 'dark', 0.5);
    circle(ctx, px, py, 8.5, 'rgba(255,255,255,.95)');
    drawIcon(ctx, 'plus', px, py, 9, 'rgba(55,110,86,.9)', 2.1);
  } else {
    // 轨道
    drawSoftShadow(ctx, x + w / 2, y + h / 2 + 2, w * 0.52, h * 1.1, 'dark', 0.8);
    fillRR(ctx, x, y, w, h, h / 2, '#2E5148');
    fillRR(ctx, x + 1.5, y + 1.5, w - 3, h - 3, (h - 3) / 2, '#24443C');
    ctx.save();
    rrPath(ctx, x + 2, y + 2, w - 4, h - 4, (h - 4) / 2);
    ctx.clip();
    const offset = (t * (speed || 0) * dir) % 26;
    for (let sx = -40 + offset; sx < w + 40; sx += 26) {
      fillRR(ctx, x + sx, y + 3, 14, h - 6, (h - 6) / 2, '#E8CFA0');
      fillRR(ctx, x + sx + 14, y + 3, 9, h - 6, (h - 6) / 2, '#CDB07D');
    }
    ctx.restore();
    strokeRR(ctx, x, y, w, h, h / 2, 'rgba(30,55,48,.5)', 0.8);
  }
  ctx.restore();
}

/* =========================================================
   加工站
   ========================================================= */
const MACHINE_COLORS = [
  { soft: '#E9F4F8', mid: '#8CC7DA', deep: '#4A96B2' },
  { soft: '#FBF2DC', mid: '#EDC965', deep: '#B58A1E' },
  { soft: '#FBEDE8', mid: '#EDA08B', deep: '#BE5C44' },
  { soft: '#E9F3EC', mid: '#8FC7A9', deep: '#377A57' }
];
const MACHINE_ICONS = ['sparkle', 'seal', 'box', 'snow'];
function drawMachineArt(ctx, x, y, w, h, index, t) {
  const slot = CONFIG.processingSlots[index];
  const level = getProcessingLevel(index);
  const active = level > 0;
  const colors = MACHINE_COLORS[index] || MACHINE_COLORS[0];
  const flash = machineFlash[index] || 0;
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.save();
  if (!active) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    fillRR(ctx, x, y, w, h, 12, 'rgba(255,255,255,.45)');
    strokeRR(ctx, x, y, w, h, 12, 'rgba(140,168,157,.55)', 1.2);
    ctx.restore();
    drawIcon(ctx, 'plus', cx, cy, 13, 'rgba(96,126,115,.85)', 2);
  } else {
    if (flash > 0) {
      ctx.save();
      ctx.globalAlpha = flash * 0.9;
      circle(ctx, cx, cy, w * 0.72, colors.mid);
      ctx.restore();
    }
    drawSoftShadow(ctx, cx, cy + 3, w * 0.56, h * 0.56, 'dark', 0.8);
    fillRR(ctx, x, y, w, h, 12, '#FFFFFF');
    // 顶部色带
    ctx.save();
    rrPath(ctx, x, y, w, h, 12);
    ctx.clip();
    ctx.fillStyle = colors.soft;
    ctx.fillRect(x, y, w, h * 0.52);
    ctx.fillStyle = colors.mid;
    ctx.fillRect(x, y + h * 0.52, w, 1.5);
    ctx.restore();
    drawIcon(ctx, MACHINE_ICONS[index] || 'sparkle', cx, y + h * 0.28, Math.min(16, h * 0.34), colors.deep, 1.8);
    // 底部指示灯
    for (let i = 0; i < 3; i++) {
      circle(ctx, cx - 7 + i * 7, y + h * 0.78, 1.7, i < Math.min(3, Math.ceil(level / 2)) ? colors.deep : 'rgba(120,130,125,.18)');
    }
    // 等级角标
    if (level > 0) {
      circle(ctx, x + w - 7, y + 7, 6.5, colors.deep);
      text(ctx, String(level), x + w - 7, y + 7.5, 7.4, '#FFFFFF', 600, 'center');
    }
    strokeRR(ctx, x, y, w, h, 12, 'rgba(255,255,255,.7)', 0.8);
  }
  // 场景中的小铭牌，帮助理解四个工位
  text(ctx, slot.name, cx, y + h + 8, 9.2, active ? 'rgba(74,96,86,.85)' : 'rgba(118,138,128,.76)', 500, 'center', null, w + 14);
  ctx.restore();
}

/* =========================================================
   卖蛋机（小市集摊位）
   ========================================================= */
function drawSellerArt(ctx, x, y, w, h, t) {
  const cx = x + w / 2;
  ctx.save();
  ellipse(ctx, cx, y + h, w * 0.4, h * 0.06, 'rgba(50,60,45,.14)');
  // 柜台
  drawSoftShadow(ctx, cx, y + h * 0.71 + 3, w * 0.5, h * 0.22, 'dark', 0.85);
  fillRR(ctx, x + w * 0.08, y + h * 0.5, w * 0.84, h * 0.42, 5, '#FFF8EC');
  ctx.strokeStyle = 'rgba(170,140,100,.35)';
  ctx.lineWidth = 1;
  rrPath(ctx, x + w * 0.08, y + h * 0.5, w * 0.84, h * 0.42, 5);
  ctx.stroke();
  fillRR(ctx, x + w * 0.06, y + h * 0.47, w * 0.88, h * 0.07, 3, '#D9B58C');
  // 顶棚
  ctx.save();
  rrPath(ctx, x + w * 0.02, y + h * 0.17, w * 0.96, h * 0.2, 4);
  ctx.clip();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#FFF6E6' : '#E9826B';
    ctx.fillRect(x + w * 0.02 + i * w * 0.24, y + h * 0.17, w * 0.24, h * 0.2);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(160,90,70,.28)';
  ctx.lineWidth = 1;
  rrPath(ctx, x + w * 0.02, y + h * 0.17, w * 0.96, h * 0.2, 4);
  ctx.stroke();
  // 支柱
  line(ctx, x + w * 0.08, y + h * 0.35, x + w * 0.08, y + h * 0.55, '#C9A57C', 2);
  line(ctx, x + w * 0.92, y + h * 0.35, x + w * 0.92, y + h * 0.55, '#C9A57C', 2);
  // 金币招牌
  circle(ctx, cx, y + h * 0.66, w * 0.17, '#FFF3CE');
  ctx.strokeStyle = '#D8AB46';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  drawIcon(ctx, 'coin', cx, y + h * 0.66, w * 0.22, '#C8911F', 1.5);
  // 小蛋托
  ellipse(ctx, cx - w * 0.22, y + h * 0.82, w * 0.12, h * 0.03, 'rgba(180,150,110,.2)');
  ctx.restore();
}

/* =========================================================
   落蛋口 / 打包箱
   ========================================================= */
/* 接蛋窝：蛋从落蛋口直接掉进草编窝里 */
function drawDropNestBack(ctx, drop, lowerY) {
  const cx = drop.x + drop.w / 2;
  const cy = lowerY + 1;
  ellipse(ctx, cx, cy + 5, 23, 5, 'rgba(80,58,28,.18)');
  ellipse(ctx, cx, cy, 20, 8, '#C9A45C');
  ellipse(ctx, cx, cy + 1, 17, 6.2, '#B08845');
  ellipse(ctx, cx, cy + 1.5, 13, 4.6, '#8E6A35');
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const x1 = cx + Math.cos(a) * 17;
    const y1 = cy + Math.sin(a) * 6.5;
    line(ctx, x1, y1, x1 + Math.cos(a) * 5, y1 + Math.sin(a) * 5, i % 2 ? '#E3C47C' : '#B98E4C', 1.2);
  }
}
/* 接蛋窝前沿：画在蛋的上层，让蛋看起来陷在窝里 */
function drawDropNestFront(ctx, drop, lowerY) {
  const cx = drop.x + drop.w / 2;
  const cy = lowerY + 1;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, 19, 7, 0, 0, Math.PI);
  ctx.strokeStyle = '#C9A45C';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + i / 6 * Math.PI;
    const x1 = cx + Math.cos(a) * 17;
    const y1 = cy + 2 + Math.sin(a) * 6.4;
    line(ctx, x1, y1, x1 + Math.cos(a) * 4.5, y1 + Math.sin(a) * 4.5, i % 2 ? '#E3C47C' : '#B98E4C', 1.2);
  }
  ctx.restore();
}
function drawBoxArt(ctx, box, x, y, t) {
  const w = 26, h = 20;
  ctx.save();
  drawSoftShadow(ctx, x, y + 2.5, w * 0.85, h * 0.75, 'warm', 0.85);
  fillRR(ctx, x - w / 2, y - h / 2, w, h, 4, '#F3DFB0');
  ctx.strokeStyle = 'rgba(180,140,70,.5)';
  ctx.lineWidth = 1;
  rrPath(ctx, x - w / 2, y - h / 2, w, h, 4);
  ctx.stroke();
  fillRR(ctx, x - w / 2 + 2, y - h / 2 + 2, w - 4, 4, 2, '#FFEBC0');
  drawEmoji(ctx, '🥚', x, y + 2.5, 9);
  circle(ctx, x + w / 2 - 2, y - h / 2 - 1, 7, '#FFFFFF');
  text(ctx, '×' + box.contents.length, x + w / 2 - 2, y - h / 2 - 0.5, 7, '#7A5A1C', 600, 'center');
  if (box.open) {
    ctx.globalAlpha = 0.3 + Math.sin(t * 4) * 0.12;
    circle(ctx, x, y, 17, 'rgba(255,213,107,.4)');
  }
  ctx.restore();
}

/* =========================================================
   自然元素
   ========================================================= */
function drawCloud(ctx, x, y, scale, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha == null ? 0.7 : alpha;
  ctx.fillStyle = color || '#FFFFFF';
  circle(ctx, x, y, 11 * scale, ctx.fillStyle);
  circle(ctx, x + 12 * scale, y - 5 * scale, 15 * scale, ctx.fillStyle);
  circle(ctx, x + 27 * scale, y, 10 * scale, ctx.fillStyle);
  fillRR(ctx, x - 4 * scale, y, 35 * scale, 12 * scale, 6 * scale, ctx.fillStyle);
  ctx.restore();
}
function drawTree(ctx, x, y, h, seasonIndex, alpha) {
  const palettes = [
    ['#9ACB84', '#77AE66', '#BCE2A8'],
    ['#78B877', '#56955F', '#96D096'],
    ['#D9A662', '#B87C41', '#EAC383'],
    ['#B3C7C2', '#8DA5A1', '#DFEBE8']
  ];
  const p = palettes[clamp(seasonIndex, 0, 3)];
  ctx.save();
  ctx.globalAlpha = alpha == null ? 0.85 : alpha;
  fillRR(ctx, x - 2, y - h * 0.36, 4.5, h * 0.36, 2, '#96775C');
  circle(ctx, x - h * 0.18, y - h * 0.52, h * 0.23, p[1]);
  circle(ctx, x + h * 0.17, y - h * 0.54, h * 0.22, p[1]);
  circle(ctx, x, y - h * 0.66, h * 0.27, p[0]);
  circle(ctx, x - h * 0.10, y - h * 0.72, h * 0.14, p[2]);
  ctx.restore();
}
function drawFence(ctx, x, y, w, h, snow) {
  const style = state && state.decor ? state.decor.fence : 0;
  const postColor = snow ? '#F5FAFB' : style === 1 ? '#FFFFFF' : style === 2 ? '#FFF4E2' : '#FFF9EC';
  const capColor = snow ? '#FFFFFF' : style === 1 ? '#FFFFFF' : '#FFFDF7';
  const railColor = snow ? '#FFFFFF' : style === 1 ? '#F8FBFF' : style === 2 ? '#FFF7E8' : '#FFFAF0';
  const strokeColor = snow ? 'rgba(200,220,225,.7)' : style === 1 ? 'rgba(165,190,205,.6)' : 'rgba(205,180,148,.55)';
  ctx.save();
  const postCount = 14;
  for (let i = 0; i < postCount; i++) {
    const px = x + (i / (postCount - 1)) * w;
    fillRR(ctx, px - 1.8, y, 3.6, h, 1.8, postColor);
    circle(ctx, px, y, 2.6, capColor);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.7;
    circle(ctx, px, y, 2.6, null);
    ctx.stroke();
  }
  fillRR(ctx, x - 4, y + h * 0.24, w + 8, 3.6, 1.8, railColor);
  fillRR(ctx, x - 4, y + h * 0.62, w + 8, 3.6, 1.8, railColor);
  if (style === 2 && !snow) {
    for (let i = 0; i < postCount; i++) {
      const px = x + (i / (postCount - 1)) * w;
      const py = y + h * (i % 2 ? 0.32 : 0.70);
      circle(ctx, px + 4, py, 2.2, i % 3 === 0 ? '#F3A6B8' : i % 3 === 1 ? '#F6D37C' : '#FFF7F2');
      circle(ctx, px - 3, py + 2, 1.4, '#7FA86A');
    }
  }
  ctx.restore();
}

/* =========================================================
   天气 / 夜空
   ========================================================= */
function drawWeatherArt(ctx, x, y, w, h, weatherMode, t, nightAmount) {
  if (weatherMode === 'rain' || weatherMode === 'storm') {
    ctx.save();
    ctx.globalAlpha = weatherMode === 'storm' ? 0.1 : 0.055;
    ctx.fillStyle = weatherMode === 'storm' ? '#26343D' : '#546B78';
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.62 + nightAmount * 0.1;
    ctx.strokeStyle = '#EAF8FF';
    ctx.lineWidth = weatherMode === 'storm' ? 1.1 : 0.9;
    const count = weatherMode === 'storm' ? 46 : 32;
    for (let i = 0; i < count; i++) {
      const px = x + ((i * 71 + t * (weatherMode === 'storm' ? 220 : 160)) % (w + 30)) - 15;
      const py = y + ((i * 43 + t * (weatherMode === 'storm' ? 500 : 390)) % (h + 30)) - 15;
      const len = weatherMode === 'storm' ? 18 + (i % 3) * 4 : 13 + (i % 3) * 3;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 4, py + len); ctx.stroke();
    }
    ctx.restore();
  } else if (weatherMode === 'snow') {
    ctx.save();
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = '#B9D6E4';
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 52; i++) {
      const px = x + ((i * 47 + Math.sin(t * 0.6 + i) * 16 + t * 9) % (w + 20));
      const py = y + ((i * 59 + t * (22 + (i % 5) * 4)) % (h + 20));
      ctx.globalAlpha = i % 3 === 0 ? 0.9 : 0.65;
      circle(ctx, px, py, 1.2 + (i % 4) * 0.5, 'rgba(255,255,255,.95)');
    }
    ctx.restore();
  } else if (weatherMode === 'fog') {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const yy = y + h * (0.36 + i * 0.17);
      ctx.globalAlpha = 0.2;
      fillRR(ctx, x - w * 0.1 + Math.sin(t * 0.2 + i) * 12, yy, w * 1.2, h * 0.12, h * 0.06, '#EEF7F4');
    }
    ctx.restore();
  } else if (weatherMode === 'heat') {
    ctx.save();
    ctx.globalAlpha = 0.1 + Math.sin(t * 1.5) * 0.025;
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = '#FFF4C9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let px = 0; px <= w; px += 18) {
        const py = y + h * 0.7 + i * 12 + Math.sin(px * 0.045 + t * 2 + i) * 3;
        if (px === 0) ctx.moveTo(x + px, py); else ctx.lineTo(x + px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  } else if (weatherMode === 'wind') {
    ctx.save();
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 3; i++) {
      const px = x + ((i * 160 + t * 75) % (w + 160)) - 80;
      const py = y + h * (0.30 + i * 0.15);
      line(ctx, px, py, px + 70, py - 5, '#FFFFFF', 1.2);
    }
    ctx.restore();
  }
  if (weatherMode === 'storm') {
    const flash = Math.sin(t * 2.7) > 0.986 ? 0.16 : 0;
    if (flash > 0) {
      ctx.save(); ctx.globalAlpha = flash; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x, y, w, h); ctx.restore();
    }
  }
}
function drawNightSky(ctx, pen, night, t) {
  if (night <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = night;
  for (let i = 0; i < 30; i++) {
    const x = pen.x + ((i * 83 + 19) % Math.max(1, pen.w - 20)) + 10;
    const y = pen.y + ((i * 47) % Math.max(1, pen.h * .5)) + 6;
    const twinkle = 0.3 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.3 + i));
    circle(ctx, x, y, i % 7 === 0 ? 1.7 : 1, 'rgba(255,248,215,' + twinkle.toFixed(2) + ')');
  }
  // 弯月：月缺朝右、月角指右上，像夜空里的 🌙
  const mx = pen.x + pen.w * .79;
  const my = pen.y + pen.h * .14;
  const mr = Math.min(25, pen.h * .085);
  const mg = radial(ctx, mx, my, 1, mx, my, mr * 3.2, [[0, 'rgba(200,224,255,.35)'], [0.55, 'rgba(194,218,255,.1)'], [1, 'rgba(194,218,255,0)']]);
  ctx.fillStyle = mg;
  circle(ctx, mx, my, mr * 3.2, null);
  ctx.fill();
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(-0.32);
  ctx.scale(-1, 1);
  ctx.translate(-mx, -my);
  // 外弧：大圆右侧的部分；内弧：圆心偏左的圆反向走弧，切出朝左的月缺
  ctx.beginPath();
  ctx.arc(mx, my, mr, -0.577 * Math.PI, 0.577 * Math.PI, false);
  ctx.arc(mx - 0.55 * mr, my, 1.02 * mr, 0.40 * Math.PI, -0.40 * Math.PI, true);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, mx + mr, my, mx - mr, my, [[0, '#F6FAFF'], [1, '#D9E7FA']]);
  ctx.fill();
  ctx.strokeStyle = 'rgba(185,205,235,.4)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // 月角旁的小星
  circle(ctx, mx - mr * 1.2, my - mr * 0.7, 1.3, 'rgba(255,250,225,.85)');
  ctx.restore();
  ctx.restore();
}
function drawSeasonParticles(ctx, pen, seasonIndex, t, night) {
  if (seasonIndex === 3) return;
  ctx.save();
  ctx.globalAlpha = (1 - night) * 0.32;
  for (let i = 0; i < 7; i++) {
    const x = pen.x + ((i * 67 + t * (5 + i)) % pen.w);
    const y = pen.y + ((i * 41 + t * (9 + i * 2)) % (pen.h * .8));
    if (seasonIndex === 2) {
      ellipse(ctx, x, y, 2.2, 1.1, i % 2 ? '#D59855' : '#E8B86A', .5);
    } else {
      ellipse(ctx, x, y, 1.5, 2.2, i % 2 ? '#FFC2D1' : '#FFE3E9', .7);
    }
  }
  ctx.restore();
}

/* =========================================================
   场景入口：远景小屋 / 留声机 / 路灯（自动投喂机见上方）
   ========================================================= */
function drawMiniHouseArt(ctx, x, y, w, h, t, night) {
  const base = y + h;
  ctx.save();
  // 山坡
  ellipse(ctx, x + w * 0.5, base + 1, w * 0.6, h * 0.09, 'rgba(90,110,70,.16)');
  // 小路
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.3, base);
  ctx.quadraticCurveTo(x + w * 0.05, base - h * 0.06, x - w * 0.2, base + h * 0.05);
  ctx.lineTo(x - w * 0.2, base + h * 0.1);
  ctx.quadraticCurveTo(x + w * 0.08, base - h * 0.01, x + w * 0.38, base + h * 0.03);
  ctx.closePath();
  ctx.fillStyle = '#EBD9B8';
  ctx.fill();
  ctx.restore();
  // 房体
  drawSoftShadow(ctx, x + w * 0.52, y + h * 0.65 + 3, w * 0.62, h * 0.42, 'dark', 0.85);
  fillRR(ctx, x + w * 0.24, y + h * 0.4, w * 0.56, h * 0.5, 4, '#FFF9EE');
  ctx.strokeStyle = 'rgba(180,155,120,.45)';
  ctx.lineWidth = 0.9;
  rrPath(ctx, x + w * 0.24, y + h * 0.4, w * 0.56, h * 0.5, 4);
  ctx.stroke();
  // 屋顶
  ctx.beginPath();
  ctx.moveTo(x + w * 0.5, y + h * 0.08);
  ctx.quadraticCurveTo(x + w * 0.68, y + h * 0.2, x + w * 0.84, y + h * 0.42);
  ctx.lineTo(x + w * 0.16, y + h * 0.42);
  ctx.quadraticCurveTo(x + w * 0.34, y + h * 0.2, x + w * 0.5, y + h * 0.08);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, 0, y + h * 0.08, 0, y + h * 0.42, [[0, '#89A6B8'], [1, '#5F7F93']]);
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,95,110,.45)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  fillRR(ctx, x + w * 0.18, y + h * 0.405, w * 0.64, h * 0.03, 1.5, '#FFF6E7');
  // 烟囱
  fillRR(ctx, x + w * 0.67, y + h * 0.13, w * 0.06, h * 0.19, 1.5, '#D8A184');
  ctx.save();
  ctx.globalAlpha = 0.28;
  circle(ctx, x + w * 0.71, y + h * 0.08, 2.2 + Math.sin(t * 1.4) * 0.8, '#EDF2EC');
  circle(ctx, x + w * 0.73, y + h * 0.04, 1.6, '#EDF2EC');
  ctx.restore();
  // 窗
  const nightWin = night > 0.25;
  const glow = nightWin && hasNightLight();
  const winFill = glow ? '#FFE3A2' : nightWin ? '#687F90' : '#D9EFF7';
  fillRR(ctx, x + w * 0.32, y + h * 0.52, w * 0.13, h * 0.12, 1.5, winFill);
  fillRR(ctx, x + w * 0.59, y + h * 0.52, w * 0.13, h * 0.12, 1.5, winFill);
  strokeRR(ctx, x + w * 0.32, y + h * 0.52, w * 0.13, h * 0.12, 1.5, '#FFFDF7', 0.8);
  strokeRR(ctx, x + w * 0.59, y + h * 0.52, w * 0.13, h * 0.12, 1.5, '#FFFDF7', 0.8);
  // 门
  fillRR(ctx, x + w * 0.46, y + h * 0.68, w * 0.11, h * 0.22, 2, '#3C6759');
  circle(ctx, x + w * 0.54, y + h * 0.8, 0.8, '#F0C45A');
  // 树篱
  ellipse(ctx, x + w * 0.18, base - h * 0.04, w * 0.12, h * 0.05, '#8FBE7A');
  ellipse(ctx, x + w * 0.84, base - h * 0.03, w * 0.1, h * 0.045, '#8FBE7A');
  // 生活的心
  const bob = Math.sin(t * 1.5) * 1.4;
  ctx.save();
  ctx.globalAlpha = 0.85;
  drawIcon(ctx, 'heart', x + w * 0.5, y + h * 0.02 + bob, Math.max(7, w * 0.1), THEME.coral, 1.6);
  ctx.restore();
  if (glow) {
    ctx.save();
    ctx.globalAlpha = (night - 0.25) * 0.5;
    const g = radial(ctx, x + w * 0.5, y + h * 0.6, 1, x + w * 0.5, y + h * 0.6, w * 0.35, [[0, 'rgba(255,222,146,.6)'], [1, 'rgba(255,222,146,0)']]);
    ctx.fillStyle = g;
    circle(ctx, x + w * 0.5, y + h * 0.6, w * 0.35, null);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawGramophoneArt(ctx, x, y, w, h, t, on) {
  const base = y + h;
  const cx = x + w * 0.5;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.38, h * 0.05, 'rgba(60,50,35,.13)');
  // 小桌
  fillRR(ctx, x + w * 0.14, base - h * 0.3, w * 0.72, h * 0.06, 2, '#C49A72');
  line(ctx, x + w * 0.24, base - h * 0.26, x + w * 0.24, base - h * 0.03, '#A77B55', 1.6);
  line(ctx, x + w * 0.76, base - h * 0.26, x + w * 0.76, base - h * 0.03, '#A77B55', 1.6);
  // 机身
  fillRR(ctx, x + w * 0.28, base - h * 0.44, w * 0.44, h * 0.16, 3, '#5A4030');
  ellipse(ctx, cx, base - h * 0.42, w * 0.12, h * 0.025, '#2F2420');
  // 喇叭
  ctx.beginPath();
  ctx.moveTo(cx + w * 0.14, base - h * 0.42);
  ctx.quadraticCurveTo(cx + w * 0.32, base - h * 0.66, cx + w * 0.12, base - h * 0.76);
  ctx.quadraticCurveTo(cx + w * 0.02, base - h * 0.62, cx + w * 0.08, base - h * 0.46);
  ctx.closePath();
  const horn = linear(ctx, cx, base - h * 0.76, cx + w * 0.3, base - h * 0.5, [[0, '#F5C96A'], [1, '#D99E39']]);
  ctx.fillStyle = horn;
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,105,30,.4)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  circle(ctx, cx + w * 0.14, base - h * 0.74, w * 0.035, '#B87A25');
  if (on) {
    for (let i = 0; i < 2; i++) {
      const mx = cx + w * 0.25 + Math.sin(t * 0.9 + i * 2) * 5;
      const my = base - h * 0.92 - ((t * 9 + i * 14) % 22);
      ctx.save();
      ctx.globalAlpha = 0.5 + Math.sin(t * 1.6 + i) * 0.12;
      drawIcon(ctx, 'music', mx, my, 7, '#8A7350', 1.2);
      ctx.restore();
    }
  }
  ctx.restore();
}

function decorLampStyle() {
  const v = state && state.decor ? state.decor.lamp : 0;
  if (v === 1) {
    return {
      bulb: '#DCEBFF',
      glow0: 'rgba(185,218,255,.78)', glow1: 'rgba(125,178,255,.34)', glowEnd: 'rgba(125,178,255,0)',
      pool0: 'rgba(205,230,255,.82)', pool1: 'rgba(145,190,255,.36)', poolEnd: 'rgba(145,190,255,0)',
      bench0: 'rgba(185,215,255,.44)', bench1: 'rgba(185,215,255,0)', head: 'rgba(238,248,255,.95)'
    };
  }
  if (v === 2) {
    return {
      bulb: '#FFD9E7',
      glow0: 'rgba(255,170,205,.78)', glow1: 'rgba(255,115,165,.34)', glowEnd: 'rgba(255,115,165,0)',
      pool0: 'rgba(255,190,220,.82)', pool1: 'rgba(255,135,180,.36)', poolEnd: 'rgba(255,135,180,0)',
      bench0: 'rgba(255,172,205,.44)', bench1: 'rgba(255,172,205,0)', head: 'rgba(255,232,242,.95)'
    };
  }
  return {
    bulb: '#FFE9AE',
    glow0: 'rgba(255,231,156,.62)', glow1: 'rgba(255,210,120,.22)', glowEnd: 'rgba(255,210,120,0)',
    pool0: 'rgba(255,232,164,.68)', pool1: 'rgba(255,206,122,.28)', poolEnd: 'rgba(255,206,122,0)',
    bench0: 'rgba(255,208,126,.34)', bench1: 'rgba(255,208,126,0)', head: 'rgba(255,246,204,.92)'
  };
}
function drawLampPostArt(ctx, x, y, w, h, t, on, night) {
  const cx = x + w * 0.5;
  const base = y + h;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.32, h * 0.025, 'rgba(55,60,45,.13)');
  line(ctx, cx, base, cx, y + h * 0.18, '#5D7A6E', Math.max(2, w * 0.09));
  fillRR(ctx, cx - w * 0.14, base - h * 0.035, w * 0.28, h * 0.035, 1.5, '#5D7A6E');
  // 灯罩
  const lampY = y + h * 0.18;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.25, lampY + h * 0.06);
  ctx.lineTo(cx - w * 0.13, lampY);
  ctx.lineTo(cx + w * 0.13, lampY);
  ctx.lineTo(cx + w * 0.25, lampY + h * 0.06);
  ctx.closePath();
  ctx.fillStyle = '#4E6C61';
  ctx.fill();
  const lampStyle = decorLampStyle();
  fillRR(ctx, cx - w * 0.16, lampY + h * 0.055, w * 0.32, h * 0.075, 1.5, on ? lampStyle.bulb : 'rgba(238,246,244,.7)');
  ctx.strokeStyle = 'rgba(70,90,80,.5)';
  ctx.lineWidth = 0.8;
  rrPath(ctx, cx - w * 0.16, lampY + h * 0.055, w * 0.32, h * 0.075, 1.5);
  ctx.stroke();
  if (on) {
    ctx.save();
    ctx.globalAlpha = 0.55 + (night || 0) * 0.35;
    const glowR = w * 3.9;
    const g = radial(ctx, cx, lampY + h * 0.1, 1, cx, lampY + h * 0.1, glowR, [[0, lampStyle.glow0], [0.45, lampStyle.glow1], [1, lampStyle.glowEnd]]);
    ctx.fillStyle = g;
    circle(ctx, cx, lampY + h * 0.1, glowR, null);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/* 狗窝守卫：未建造是虚线轮廓，建成后有探头的狗狗 */
function drawDogHouseArt(ctx, x, y, w, h, level, t) {
  const cx = x + w / 2;
  const base = y + h;
  const built = level > 0;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.44, h * 0.06, 'rgba(55,60,45,.14)');
  if (!built) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    fillRR(ctx, x, y + h * 0.18, w, h * 0.72, 6, 'rgba(255,255,255,.42)');
    strokeRR(ctx, x, y + h * 0.18, w, h * 0.72, 6, 'rgba(140,168,157,.55)', 1.2);
    ctx.restore();
    drawIcon(ctx, 'plus', cx, y + h * 0.55, 11, 'rgba(96,126,115,.85)', 2);
  } else {
    // 窝体
    drawSoftShadow(ctx, cx, base - h * 0.3, w * 0.55, h * 0.42, 'warm', 0.85);
    fillRR(ctx, x + w * 0.06, y + h * 0.2, w * 0.88, h * 0.7, 7, '#C79A6B');
    strokeRR(ctx, x + w * 0.06, y + h * 0.2, w * 0.88, h * 0.7, 7, 'rgba(140,100,60,.4)', 1);
    // 屋顶
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y + h * 0.02);
    ctx.quadraticCurveTo(x + w * 0.7, y + h * 0.12, x + w * 0.97, y + h * 0.26);
    ctx.lineTo(x + w * 0.03, y + h * 0.26);
    ctx.quadraticCurveTo(x + w * 0.3, y + h * 0.12, x + w * 0.5, y + h * 0.02);
    ctx.closePath();
    ctx.fillStyle = '#8F5F3C';
    ctx.fill();
    // 门口
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, base - h * 0.05);
    ctx.lineTo(x + w * 0.5, base - h * 0.38);
    ctx.quadraticCurveTo(x + w * 0.3, base - h * 0.38, x + w * 0.3, base - h * 0.18);
    ctx.lineTo(x + w * 0.3, base - h * 0.05);
    ctx.closePath();
    ctx.fillStyle = '#4E3A28';
    ctx.fill();
    // 探头的小狗：只有待在窝里时才出现（出门溜达时门口空着）
    const bob = Math.sin(t * 2.2) * 1.2;
    const dx = x + w * 0.5;
    const dy = base - h * 0.34 + bob;
    if (dogState === 'home') {
      fillRR(ctx, dx - w * 0.16, dy - h * 0.1, w * 0.32, h * 0.2, 4, '#E8C48F');
      circle(ctx, dx, dy - h * 0.16, w * 0.14, '#EFCF9C');
      ctx.beginPath();
      ctx.moveTo(dx - w * 0.12, dy - h * 0.3);
      ctx.quadraticCurveTo(dx - w * 0.15, dy - h * 0.4, dx - w * 0.05, dy - h * 0.42);
      ctx.quadraticCurveTo(dx - w * 0.02, dy - h * 0.32, dx - w * 0.08, dy - h * 0.28);
      ctx.closePath();
      ctx.fillStyle = '#8F5F3C';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(dx + w * 0.12, dy - h * 0.3);
      ctx.quadraticCurveTo(dx + w * 0.15, dy - h * 0.4, dx + w * 0.05, dy - h * 0.42);
      ctx.quadraticCurveTo(dx + w * 0.02, dy - h * 0.32, dx + w * 0.08, dy - h * 0.28);
      ctx.closePath();
      ctx.fill();
      circle(ctx, dx - w * 0.05, dy - h * 0.18, 1.1, '#3A2A1C');
      circle(ctx, dx + w * 0.05, dy - h * 0.18, 1.1, '#3A2A1C');
      circle(ctx, dx, dy - h * 0.12, w * 0.045, '#6B4A2E');
    }
    // 等级骨头的角标
    if (level > 1) {
      circle(ctx, x + w - 5, y + h * 0.16, 6, '#8F5F3C');
      text(ctx, String(level), x + w - 5, y + h * 0.16 + 0.5, 7.2, '#FFFFFF', 600, 'center');
    }
  }
  ctx.restore();
}

/* 溜达中的守卫小狗 */
function drawDogArt(ctx, x, y, size, t, walking) {
  const s = size / 30;
  const legSwing = walking ? Math.sin(t * 13) * 1.6 : 0;
  const tailWag = Math.sin(t * (walking ? 9 : 2.5)) * 0.4;
  ctx.save();
  ctx.translate(x, y);
  ellipse(ctx, 0, 1.5, 13 * s, 2.6 * s, 'rgba(55,60,45,.13)');
  ctx.scale(dogFace * s, s);
  // 尾巴（摇）
  ctx.strokeStyle = '#C89B60';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-11, -8);
  ctx.quadraticCurveTo(-16 + tailWag * 3, -10 - tailWag * 2, -17 + tailWag * 4, -6 + tailWag * 4);
  ctx.stroke();
  // 腿
  ctx.strokeStyle = '#9C7444';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-6, -3); ctx.lineTo(-7 - legSwing, 1);
  ctx.moveTo(6, -3); ctx.lineTo(7 + legSwing, 1);
  ctx.stroke();
  // 身体
  fillRR(ctx, -12, -13, 23, 11, 6, '#E8C48F');
  ctx.strokeStyle = 'rgba(140,100,60,.35)';
  ctx.lineWidth = 0.8;
  rrPath(ctx, -12, -13, 23, 11, 6);
  ctx.stroke();
  // 头
  circle(ctx, 9, -15, 6, '#EFCF9C');
  ctx.strokeStyle = 'rgba(140,100,60,.3)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // 垂耳
  ctx.beginPath();
  ctx.moveTo(5, -20.5);
  ctx.quadraticCurveTo(3.5, -23.5, 1.5, -20.5);
  ctx.quadraticCurveTo(3.5, -18, 6, -17.8);
  ctx.closePath();
  ctx.fillStyle = '#B98A52';
  ctx.fill();
  // 眼睛与鼻子
  circle(ctx, 11.5, -16.5, 1, '#3A2A1C');
  circle(ctx, 14.5, -14.6, 1.1, '#5C4128');
  // 嘴线
  ctx.strokeStyle = 'rgba(90,60,35,.5)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(12.5, -13); ctx.quadraticCurveTo(14, -12, 15.2, -13.2);
  ctx.stroke();
  ctx.restore();
}

/* =========================================================
   农庄生活场景
   ========================================================= */
function drawCottageArt(ctx, x, y, w, h, t, level, night) {
  const base = y + h;
  ctx.save();
  ellipse(ctx, x + w * 0.52, base + 2, w * 0.48, h * 0.045, 'rgba(55,50,35,.16)');
  // 地基
  fillRR(ctx, x + w * 0.08, base - h * 0.07, w * 0.84, h * 0.07, 3, '#E3D5C2');
  // 主体
  drawSoftShadow(ctx, x + w * 0.5, y + h * 0.64 + 5, w * 0.88, h * 0.52, 'warm', 0.9);
  fillRR(ctx, x + w * 0.1, y + h * 0.34, w * 0.8, h * 0.6, 7, '#FFF9EE');
  ctx.strokeStyle = 'rgba(185,160,125,.4)';
  ctx.lineWidth = 1;
  rrPath(ctx, x + w * 0.1, y + h * 0.34, w * 0.8, h * 0.6, 7);
  ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.35;
  line(ctx, x + w * 0.1, y + h * 0.59, x + w * 0.9, y + h * 0.59, '#E6D4BC', 1);
  ctx.restore();
  // 屋顶
  ctx.beginPath();
  ctx.moveTo(x + w * 0.5, y + h * 0.02);
  ctx.quadraticCurveTo(x + w * 0.72, y + h * 0.14, x + w * 0.98, y + h * 0.36);
  ctx.lineTo(x + w * 0.02, y + h * 0.36);
  ctx.quadraticCurveTo(x + w * 0.28, y + h * 0.14, x + w * 0.5, y + h * 0.02);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, 0, y, 0, y + h * 0.36, [[0, '#7E9DAF'], [0.6, '#6B8CA0'], [1, '#587A90']]);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,85,100,.4)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.4;
  line(ctx, x + w * 0.22, y + h * 0.3, x + w * 0.42, y + h * 0.12, '#FFFFFF', 1.6);
  ctx.restore();
  fillRR(ctx, x + w * 0.11, y + h * 0.345, w * 0.78, h * 0.038, 2, '#FFF6E7');
  // 拥有房产后屋顶的小旗
  if ((level || 0) > 0) {
    const fx = x + w * 0.5;
    const fy = y + h * 0.02;
    line(ctx, fx, fy, fx, fy - h * 0.095, '#8A6A4D', 1.8);
    const wave = Math.sin(t * 2.2) * 2;
    ctx.beginPath();
    ctx.moveTo(fx, fy - h * 0.095);
    ctx.lineTo(fx + w * 0.1 + wave, fy - h * 0.075);
    ctx.lineTo(fx, fy - h * 0.045);
    ctx.closePath();
    ctx.fillStyle = '#E07B63';
    ctx.fill();
  }
  // 烟囱
  fillRR(ctx, x + w * 0.71, y + h * 0.05, w * 0.075, h * 0.24, 3, '#D8A184');
  fillRR(ctx, x + w * 0.696, y + h * 0.035, w * 0.103, h * 0.04, 2, '#C58A6D');
  ctx.save();
  ctx.globalAlpha = 0.28;
  circle(ctx, x + w * 0.755, y + h * 0.0, 3 + Math.sin(t * 1.3) * 1.2, '#EDF2EC');
  circle(ctx, x + w * 0.78, y - h * 0.035, 2.2, '#EDF2EC');
  ctx.restore();
  // 阁楼圆窗
  circle(ctx, x + w * 0.5, y + h * 0.258, w * 0.055, night > 0.3 ? '#FFE3A2' : '#D9EFF7');
  ctx.strokeStyle = '#FFFDF6';
  ctx.lineWidth = 2;
  ctx.stroke();
  line(ctx, x + w * 0.5, y + h * 0.205, x + w * 0.5, y + h * 0.31, '#FFFDF6', 1.4);
  line(ctx, x + w * 0.445, y + h * 0.258, x + w * 0.555, y + h * 0.258, '#FFFDF6', 1.4);
  // 上层窗
  const winGlow = night > 0.28;
  const winXs = [x + w * 0.2, x + w * 0.63];
  for (const wx of winXs) {
    fillRR(ctx, wx, y + h * 0.42, w * 0.17, h * 0.14, 2, winGlow ? '#FFE3A2' : '#D9EFF7');
    ctx.strokeStyle = '#FFFDF6';
    ctx.lineWidth = 1.8;
    rrPath(ctx, wx, y + h * 0.42, w * 0.17, h * 0.14, 2);
    ctx.stroke();
    line(ctx, wx + w * 0.085, y + h * 0.42 + 1, wx + w * 0.085, y + h * 0.56 - 1, '#FFFDF6', 1.1);
    line(ctx, wx + 1, y + h * 0.49, wx + w * 0.17 - 1, y + h * 0.49, '#FFFDF6', 1.1);
    fillRR(ctx, wx - 2, y + h * 0.565, w * 0.19, h * 0.035, 1.5, '#C79772');
    for (let i = 0; i < 3; i++) circle(ctx, wx + 2 + i * (w * 0.065), y + h * 0.56, 1.6, ['#F5A08C', '#F6D26E', '#F6B5C7'][i]);
  }
  // 下层窗
  fillRR(ctx, x + w * 0.18, y + h * 0.66, w * 0.19, h * 0.15, 2, winGlow ? '#FFE3A2' : '#D9EFF7');
  ctx.strokeStyle = '#FFFDF6';
  ctx.lineWidth = 1.8;
  rrPath(ctx, x + w * 0.18, y + h * 0.66, w * 0.19, h * 0.15, 2);
  ctx.stroke();
  line(ctx, x + w * 0.275, y + h * 0.67, x + w * 0.275, y + h * 0.8, '#FFFDF6', 1.1);
  line(ctx, x + w * 0.19, y + h * 0.735, x + w * 0.36, y + h * 0.735, '#FFFDF6', 1.1);
  // 门与门廊
  fillRR(ctx, x + w * 0.58, y + h * 0.65, w * 0.16, h * 0.28, 4, '#3C6759');
  ctx.strokeStyle = 'rgba(255,250,240,.65)';
  ctx.lineWidth = 1.4;
  rrPath(ctx, x + w * 0.58, y + h * 0.65, w * 0.16, h * 0.28, 4);
  ctx.stroke();
  circle(ctx, x + w * 0.705, y + h * 0.8, 1.6, '#F5C85B');
  // 门廊顶
  fillRR(ctx, x + w * 0.535, y + h * 0.615, w * 0.26, h * 0.035, 2, '#FFF6E7');
  line(ctx, x + w * 0.555, y + h * 0.645, x + w * 0.555, y + h * 0.85, '#D9BF9D', 2);
  line(ctx, x + w * 0.775, y + h * 0.645, x + w * 0.775, y + h * 0.85, '#D9BF9D', 2);
  // 台阶
  fillRR(ctx, x + w * 0.56, base - h * 0.055, w * 0.2, h * 0.03, 1.5, '#E3D5C2');
  fillRR(ctx, x + w * 0.545, base - h * 0.03, w * 0.23, h * 0.03, 1.5, '#D8C9B4');
  // 门灯
  circle(ctx, x + w * 0.555, y + h * 0.69, 2.2, night > 0.2 ? '#FFE39A' : '#F0D48A');
  if (night > 0.15) {
    ctx.save();
    ctx.globalAlpha = (night - 0.15) * 0.4;
    const g = radial(ctx, x + w * 0.5, y + h * 0.6, 3, x + w * 0.5, y + h * 0.6, w * 0.65, [[0, 'rgba(255,222,146,.5)'], [1, 'rgba(255,222,146,0)']]);
    ctx.fillStyle = g;
    circle(ctx, x + w * 0.5, y + h * 0.6, w * 0.65, null);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

const CAR_PALETTES = [
  { body: '#C7CBC3', dark: '#A8ADA4', glass: '#DDEFF5' },
  { body: '#F0E2C4', dark: '#D6C39D', glass: '#DDEFF5' },
  { body: '#8FC4D8', dark: '#6DA8C0', glass: '#E6F7FB' },
  { body: '#9CCB9A', dark: '#7BAE7C', glass: '#E8F7EE' },
  { body: '#E58C76', dark: '#C56E5A', glass: '#FFEEE8' },
  { body: '#E7C266', dark: '#C9A344', glass: '#FFF9E6' },
  { body: '#6B7382', dark: '#4E5564', glass: '#DCE6F0' }
];
function drawCarArt(ctx, x, y, w, h, level, t) {
  const p = CAR_PALETTES[clamp(level || 0, 0, CAR_PALETTES.length - 1)];
  const base = y + h;
  ctx.save();
  ellipse(ctx, x + w * 0.5, base + 1, w * 0.42, h * 0.06, 'rgba(55,60,50,.16)');
  ctx.beginPath();
  ctx.moveTo(x + w * 0.08, base - h * 0.22);
  ctx.quadraticCurveTo(x + w * 0.08, base - h * 0.48, x + w * 0.3, base - h * 0.48);
  ctx.lineTo(x + w * 0.38, base - h * 0.7);
  ctx.quadraticCurveTo(x + w * 0.42, base - h * 0.82, x + w * 0.62, base - h * 0.82);
  ctx.lineTo(x + w * 0.78, base - h * 0.8);
  ctx.quadraticCurveTo(x + w * 0.9, base - h * 0.78, x + w * 0.92, base - h * 0.53);
  ctx.lineTo(x + w * 0.94, base - h * 0.22);
  ctx.quadraticCurveTo(x + w * 0.94, base - h * 0.14, x + w * 0.84, base - h * 0.14);
  ctx.lineTo(x + w * 0.18, base - h * 0.14);
  ctx.quadraticCurveTo(x + w * 0.08, base - h * 0.14, x + w * 0.08, base - h * 0.22);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, x, y, x, base, [[0, p.body], [1, p.dark]]);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,65,55,.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + w * 0.36, base - h * 0.69);
  ctx.lineTo(x + w * 0.42, base - h * 0.79);
  ctx.lineTo(x + w * 0.6, base - h * 0.79);
  ctx.lineTo(x + w * 0.66, base - h * 0.69);
  ctx.closePath();
  ctx.fillStyle = p.glass;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.65)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  line(ctx, x + w * 0.51, base - h * 0.79, x + w * 0.51, base - h * 0.69, 'rgba(255,255,255,.6)', 0.9);
  fillRR(ctx, x + w * 0.9, base - h * 0.36, w * 0.04, h * 0.07, 2, '#FFF2C0');
  fillRR(ctx, x + w * 0.06, base - h * 0.36, w * 0.035, h * 0.06, 1.5, '#E8A08C');
  for (const wx of [x + w * 0.28, x + w * 0.75]) {
    circle(ctx, wx, base - h * 0.12, h * 0.13, '#3A3F3C');
    circle(ctx, wx, base - h * 0.12, h * 0.06, '#D8DDD6');
  }
  ctx.restore();
}

function drawRvArt(ctx, x, y, w, h, level, t) {
  const palette = [
    ['#F4EBDD', '#D8C6A8'], ['#F7EFE0', '#CBB389'], ['#E8F0F0', '#A9C7C9'],
    ['#F3E7D2', '#C8A97A'], ['#EFDCCB', '#C08F6E'], ['#F5E9C9', '#C9A34E']
  ][clamp((level || 0) % 6, 0, 5)];
  const base = y + h;
  ctx.save();
  ellipse(ctx, x + w * 0.5, base + 1, w * 0.44, h * 0.08, 'rgba(55,60,50,.15)');
  drawSoftShadow(ctx, x + w * 0.5, y + h * 0.52 + 3, w * 0.86, h * 0.44, 'dark', 0.85);
  fillRR(ctx, x + w * 0.06, y + h * 0.26, w * 0.82, h * 0.52, 8, palette[0]);
  ctx.strokeStyle = 'rgba(120,100,75,.28)';
  ctx.lineWidth = 1;
  rrPath(ctx, x + w * 0.06, y + h * 0.26, w * 0.82, h * 0.52, 8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + w * 0.72, y + h * 0.26);
  ctx.quadraticCurveTo(x + w * 0.9, y + h * 0.3, x + w * 0.96, y + h * 0.52);
  ctx.lineTo(x + w * 0.96, y + h * 0.78);
  ctx.lineTo(x + w * 0.72, y + h * 0.78);
  ctx.closePath();
  ctx.fillStyle = palette[0];
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + w * 0.76, y + h * 0.33);
  ctx.quadraticCurveTo(x + w * 0.87, y + h * 0.36, x + w * 0.9, y + h * 0.51);
  ctx.lineTo(x + w * 0.76, y + h * 0.51);
  ctx.closePath();
  ctx.fillStyle = '#DDEFF5';
  ctx.fill();
  fillRR(ctx, x + w * 0.14, y + h * 0.36, w * 0.2, h * 0.16, 3, '#DDEFF5');
  fillRR(ctx, x + w * 0.4, y + h * 0.36, w * 0.2, h * 0.16, 3, '#DDEFF5');
  fillRR(ctx, x + w * 0.06, y + h * 0.57, w * 0.9, h * 0.04, 2, palette[1]);
  line(ctx, x + w * 0.38, y + h * 0.31, x + w * 0.38, y + h * 0.76, 'rgba(120,100,75,.22)', 1);
  for (const wx of [x + w * 0.22, x + w * 0.76]) {
    circle(ctx, wx, base - h * 0.12, h * 0.15, '#3A3F3C');
    circle(ctx, wx, base - h * 0.12, h * 0.07, '#D8DDD6');
  }
  ctx.save();
  rrPath(ctx, x + w * 0.1, y + h * 0.2, w * 0.58, h * 0.14, 2);
  ctx.clip();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 ? '#FFF4E2' : '#E88B74';
    ctx.fillRect(x + w * 0.1 + i * w * 0.116, y + h * 0.2, w * 0.116, h * 0.14);
  }
  ctx.restore();
  line(ctx, x + w * 0.1, y + h * 0.2, x + w * 0.1, y + h * 0.34, '#B99670', 2);
  circle(ctx, x + w * 0.66, y + h * 0.28, 1.4, '#FFF2C0');
  ctx.restore();
}

function drawPatioArt(ctx, x, y, w, h, t, level) {
  const base = y + h;
  const cx = x + w * 0.5;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.42, h * 0.055, 'rgba(55,60,50,.14)');
  line(ctx, cx, base - h * 0.12, cx, y + h * 0.14, '#B99670', 2);
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.38, y + h * 0.3);
  ctx.quadraticCurveTo(cx, y + h * 0.02, cx + w * 0.38, y + h * 0.3);
  ctx.closePath();
  const um = linear(ctx, cx - w * 0.38, y, cx + w * 0.38, y + h * 0.3, [[0, '#F2A28C'], [1, '#E07B63']]);
  ctx.fillStyle = um;
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,90,70,.25)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  for (let i = -1; i <= 1; i++) line(ctx, cx, y + h * 0.11, cx + i * w * 0.28, y + h * 0.29, 'rgba(255,250,240,.6)', 1.1);
  ellipse(ctx, cx, base - h * 0.28, w * 0.22, h * 0.06, '#C49A72');
  fillRR(ctx, cx - w * 0.22, base - h * 0.28, w * 0.44, h * 0.05, 2, '#D6B58F');
  line(ctx, cx, base - h * 0.25, cx, base - h * 0.05, '#A77B55', 2);
  for (const side of [-1, 1]) {
    const px = cx + side * w * 0.36;
    fillRR(ctx, px - w * 0.09, base - h * 0.22, w * 0.18, h * 0.035, 2, '#C49A72');
    line(ctx, px - w * 0.07, base - h * 0.2, px - w * 0.07, base - h * 0.03, '#A77B55', 1.5);
    line(ctx, px + w * 0.07, base - h * 0.2, px + w * 0.07, base - h * 0.03, '#A77B55', 1.5);
    fillRR(ctx, px - w * 0.09, base - h * 0.38, w * 0.18, h * 0.17, 3, '#D6B58F');
  }
  fillRR(ctx, x + w * 0.1, base - h * 0.14, w * 0.1, h * 0.12, 2, '#C58E6D');
  ellipse(ctx, x + w * 0.15, base - h * 0.19, w * 0.1, h * 0.09, '#86B573');
  // 露台上摆出最近购入的 2 件家具
  if ((level || 0) > 0) {
    const items = CONFIG.lifeCategories[3] ? CONFIG.lifeCategories[3].items : [];
    const owned = items.slice(0, Math.max(0, level || 0)).slice(-2);
    owned.forEach((item, i) => {
      const ix = cx + (i === 0 ? -w * 0.13 : w * 0.13);
      const iy = base - h * 0.42;
      drawEmoji(ctx, item.icon, ix, iy, Math.max(9, w * 0.14));
    });
  }
  ctx.restore();
}

function drawShelfArt(ctx, x, y, w, h, level, t) {
  const base = y + h;
  ctx.save();
  ellipse(ctx, x + w * 0.5, base + 1, w * 0.4, h * 0.04, 'rgba(55,60,50,.14)');
  drawSoftShadow(ctx, x + w * 0.5, y + h * 0.53 + 3, w * 0.8, h * 0.68, 'warm', 0.85);
  fillRR(ctx, x + w * 0.12, y + h * 0.12, w * 0.76, h * 0.82, 5, '#8B6B4F');
  fillRR(ctx, x + w * 0.17, y + h * 0.17, w * 0.66, h * 0.72, 3, '#F8F1E5');
  for (let i = 1; i <= 2; i++) {
    fillRR(ctx, x + w * 0.17, y + h * (0.17 + i * 0.24), w * 0.66, h * 0.025, 1, '#C49A72');
  }
  const items = CONFIG.lifeCategories[4] ? CONFIG.lifeCategories[4].items : [];
  const owned = items.slice(0, Math.max(0, level || 0)).slice(-3);
  if (owned.length) {
    const slots = owned.length === 1 ? [[0.5, 0.5]]
      : owned.length === 2 ? [[0.35, 0.5], [0.65, 0.5]]
        : [[0.35, 0.33], [0.65, 0.33], [0.5, 0.57]];
    owned.forEach((item, i) => {
      const sp = slots[i] || [0.5, 0.5];
      drawEmoji(ctx, item.icon, x + w * sp[0], y + h * sp[1], Math.max(11, w * 0.2));
    });
  } else {
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawIcon(ctx, 'sparkle', x + w * 0.5, y + h * 0.46, w * 0.2, '#B8A98F');
    ctx.restore();
  }
  drawEmoji(ctx, '🏆', x + w * 0.5, y + h * 0.06, Math.max(12, w * 0.18));
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.2, y + h * 0.2);
  ctx.lineTo(x + w * 0.36, y + h * 0.2);
  ctx.lineTo(x + w * 0.24, y + h * 0.86);
  ctx.lineTo(x + w * 0.16, y + h * 0.86);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawSignpostArt(ctx, x, y, w, h, stageName, t) {
  const base = y + h;
  const cx = x + w * 0.5;
  ctx.save();
  ellipse(ctx, cx, base + 1, w * 0.28, h * 0.03, 'rgba(55,60,50,.14)');
  line(ctx, cx, base, cx, y + h * 0.08, '#8A6A4D', Math.max(3, w * 0.08));
  fillRR(ctx, x + w * 0.06, y + h * 0.08, w * 0.88, h * 0.2, 3, '#D8B98C');
  ctx.strokeStyle = 'rgba(140,105,65,.5)';
  ctx.lineWidth = 0.8;
  rrPath(ctx, x + w * 0.06, y + h * 0.08, w * 0.88, h * 0.2, 3);
  ctx.stroke();
  text(ctx, '农场阶段', cx, y + h * 0.18, Math.max(7, w * 0.13), '#5E4527', 600, 'center');
  fillRR(ctx, x + w * 0.1, y + h * 0.33, w * 0.8, h * 0.2, 3, '#E4CBA7');
  text(ctx, stageName, cx, y + h * 0.43, Math.max(6.4, w * 0.115), '#6B4F2D', 500, 'center', null, w * 0.72);
  drawIcon(ctx, 'sparkle', cx, y + h * 0.04, Math.max(8, w * 0.16), '#DCA62D');
  ctx.restore();
}

function drawGateArt(ctx, x, y, w, h, t) {
  const base = y + h;
  const cx = x + w * 0.5;
  ctx.save();
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.25, base);
  ctx.quadraticCurveTo(x - w * 0.5, base - h * 0.05, x - w * 0.9, base + h * 0.03);
  ctx.lineTo(x - w * 0.9, base + h * 0.12);
  ctx.quadraticCurveTo(x - w * 0.35, base + h * 0.02, cx + w * 0.25, base + h * 0.05);
  ctx.closePath();
  ctx.fillStyle = '#EBD9B8';
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#FFF9EE';
  ctx.lineWidth = Math.max(3, w * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.32, base);
  ctx.lineTo(cx - w * 0.32, base - h * 0.4);
  ctx.quadraticCurveTo(cx, base - h * 0.75, cx + w * 0.32, base - h * 0.4);
  ctx.lineTo(cx + w * 0.32, base);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(185,160,125,.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    line(ctx, cx - w * 0.22 + i * w * 0.145, base - h * 0.32, cx - w * 0.22 + i * w * 0.145, base - h * 0.03, 'rgba(255,249,238,.9)', 2);
  }
  fillRR(ctx, x + w * 0.06, base - h * 0.23, w * 0.88, h * 0.16, 3, 'rgba(255,252,244,.95)');
  ctx.strokeStyle = 'rgba(200,175,140,.55)';
  ctx.lineWidth = 0.8;
  rrPath(ctx, x + w * 0.06, base - h * 0.23, w * 0.88, h * 0.16, 3);
  ctx.stroke();
  ctx.save();
  ctx.translate(x + w * 0.18, base - h * 0.15);
  ctx.rotate(Math.PI);
  drawIcon(ctx, 'chevron', 0, 0, 9, '#5E7A6E', 2);
  ctx.restore();
  text(ctx, '农场', x + w * 0.36, base - h * 0.15, Math.max(7, w * 0.14), '#4C6B5F', 600);
  ctx.restore();
}
