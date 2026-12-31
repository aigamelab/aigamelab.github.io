import * as THREE from 'three';
import { PALETTE } from '../palette';
import type { Drape } from './drape';

export type TotemKind = 'heal' | 'power' | 'range' | 'thunder' | 'frost' | 'zone' | 'stasis' | 'chainbolt' | 'crimson';

export const TOTEM_DEF: Record<TotemKind, { name: string; icon: string; color: number; css: string; dur: number; desc: string }> = {
  heal: { name: '回春图腾', icon: '愈', color: 0x5fd36a, css: '#3fae4a', dur: 30, desc: '范围内持续回血' },
  power: { name: '战意图腾', icon: '攻', color: 0xff5a3c, css: '#e0452a', dur: 30, desc: '范围内伤害 +50%' },
  range: { name: '鹰眼图腾', icon: '远', color: 0x4aa8ff, css: '#2f84d8', dur: 30, desc: '范围内射程 +50%' },
  thunder: { name: '雷霆图腾', icon: '雷', color: 0xffe14a, css: '#d8a91a', dur: 30, desc: '范围内天降雷击（雨天限定）' },
  zone: { name: '守点', icon: '守', color: 0xffc83a, css: '#c8901a', dur: 15, desc: '在圈内坚持到进度走完' },
  frost: { name: '寒霜图腾', icon: '冰', color: 0x9fe8ff, css: '#3aa6c8', dur: 30, desc: '范围内敌人大幅减速（雪天限定）' },
  // ── 超频神器（2026-12 新增）：比传说图腾更高一档，效果是「质变」而非数值加成，
  // 时长刻意压得很短，制造一段和日常玩法明显不同的高光窗口。只会从传说保底池里抽到。
  stasis: { name: '纪元凝滞', icon: '滞', color: 0x8fd0ea, css: '#5fa8c8', dur: 10, desc: '全场敌人几乎停滞，你不受影响' },
  chainbolt: { name: '雷罚天降', icon: '链', color: 0xfff35a, css: '#e0c01a', dur: 12, desc: '每次命中连锁劈向附近的敌人' },
  crimson: { name: '血色无双', icon: '血', color: 0xff2a4a, css: '#c81a34', dur: 8, desc: '受到的伤害全部转化为治疗，移速 +30%' },
};

/** 超频神器种类集合：供 game.ts 判断是否走「质变」逻辑而非普通数值加成 */
export const OVERCLOCK_KINDS: ReadonlySet<TotemKind> = new Set(['stasis', 'chainbolt', 'crimson']);

/** 超频神器生效时的全屏氛围色：和传说图腾的金色光晕区分开，宣告「这次不一样」 */
export const OVERCLOCK_VIGNETTE: Partial<Record<TotemKind, string>> = {
  stasis: 'rgba(130,210,255,.55)',
  chainbolt: 'rgba(255,224,80,.5)',
  crimson: 'rgba(255,30,60,.55)',
};

export interface Totem {
  kind: TotemKind;
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  group: THREE.Group;
  crystal: THREE.Group;
  ring: THREE.Mesh;
  disc: THREE.Mesh;
  beam: THREE.Mesh;
  badge: THREE.Sprite;
  prog: THREE.ShaderMaterial;
  /** 未被占领的存留时间 */
  life: number;
  t: number;
  /** 玩家是否已踏入过（踏入后开始倒计时） */
  active: boolean;
  /** 激活后的剩余时间 */
  remain: number;
  /** 玩家当前是否站在范围内 */
  inside: boolean;
  arrow: HTMLElement;
  sparkT: number;
  /** 是否已被玩家立誓占领（全场只能有一个） */
  claimed: boolean;
  /** 传说级：场均稀有刷新，体型更大、效果更猛、存留更短，逼你立刻决策 */
  rare?: boolean;
  // 2026-12（P1 风险守卫）：超频神器刷新时附带的一圈精英护卫——
  /** 剩余护卫数。>0 时图腾处于「上锁」状态：走进圈内也无法立誓，且暂停存留倒计时
   *  （别让玩家边打护卫边看着图腾白白消失）；护卫清光后清零，自动解锁。 */
  guardsLeft?: number;
  /** 上锁期间站在圈内的警告提示节流计时，避免每帧刷屏 */
  guardWarnT?: number;
}

/** 誓约生效半径（世界距离）：走出这个距离誓约自动解除，图腾消失
 * 2026-12：星球半径翻倍（26→52），这个「世界距离」常量同步翻倍，否则誓约覆盖范围
 * 相对新地图会缩水一半，走两步就掉誓约。 */
export const MERIDIAN_REACH = 68;
/** 立誓后的持续时间（秒）：滑落 45 秒后誓约自然消退，逼你继续往前打 */
export const TOTEM_DURATION = 45;
/** 生效半径 */
export const TOTEM_RADIUS = 3.6;

const ink = new THREE.MeshBasicMaterial({ color: 0x1b1b2a, side: THREE.BackSide });

export function buildTotem(kind: TotemKind, drape: Drape): Pick<Totem, 'group' | 'crystal' | 'ring' | 'disc' | 'prog' | 'beam' | 'badge'> {
  const def = TOTEM_DEF[kind];
  const group = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: PALETTE.rock, flatShading: true });
  const stoneD = new THREE.MeshLambertMaterial({ color: PALETTE.rockDark, flatShading: true });
  const glow = new THREE.MeshBasicMaterial({ color: def.color });

  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, y: number, outline = 0.05) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    if (outline > 0) {
      const o = new THREE.Mesh(geo, ink);
      o.scale.setScalar(1 + outline);
      m.add(o);
    }
    parent.add(m);
    return m;
  };

  // 底座向下加深，坡地上也能稳稳扎进土里
  add(group, new THREE.CylinderGeometry(1.5, 1.9, 1.7, 7), stoneD, -0.15);
  add(group, new THREE.CylinderGeometry(0.85, 1.1, 2.8, 6), stone, 2.1);
  add(group, new THREE.CylinderGeometry(1.15, 0.95, 0.45, 6), stoneD, 3.65);
  // 正面发光符文
  const rune = add(group, new THREE.BoxGeometry(0.42, 1.0, 0.1), glow, 2.2, 0);
  rune.position.z = -0.98;
  const rune2 = add(group, new THREE.BoxGeometry(0.9, 0.2, 0.1), glow, 2.6, 0);
  rune2.position.z = -0.92;

  // 悬浮水晶
  const crystal = new THREE.Group();
  crystal.position.y = 5.3;
  const c = add(crystal, new THREE.OctahedronGeometry(0.85), glow, 0, 0.08);
  c.scale.y = 1.55;
  group.add(crystal);

  // 地面范围圈
  const ringMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
  ringMat.polygonOffset = true;
  ringMat.polygonOffsetFactor = -2;
  ringMat.polygonOffsetUnits = -2;
  const ring = new THREE.Mesh(drape.ring(3.0, 3.5, 0.2, 56, 3), ringMat);
  ring.renderOrder = 2;
  group.add(ring);
  const disc = new THREE.Mesh(
    drape.disc(3.4, 0.14, 40, 6),
    new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.14, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
  );
  disc.renderOrder = 1;
  group.add(disc);

  // 圆环进度条：站进图腾范围后开始 30 秒倒计时，环按时钟方向逐渐消耗
  const progMat = new THREE.ShaderMaterial({
    uniforms: { uProg: { value: 1 }, uColor: { value: new THREE.Color(def.color) }, uAlpha: { value: 0.45 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform float uProg; uniform vec3 uColor; uniform float uAlpha; varying vec2 vP;' +
      'void main(){ float f = fract(atan(vP.x, -vP.y) / 6.2831853); if (f > uProg) discard; gl_FragColor = vec4(uColor, uAlpha); }',
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const progGeo = drape.ring(3.85, 4.5, 0.22, 96, 3);
  const track = new THREE.Mesh(
    progGeo,
    new THREE.MeshBasicMaterial({ color: 0x0b1020, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  track.renderOrder = 2;
  group.add(track);
  const progRing = new THREE.Mesh(progGeo, progMat);
  progRing.position.y = 0.01;
  progRing.renderOrder = 3;
  group.add(progRing);

  // 光柱：又粗又亮、不受雾影响，几十米外也能一眼看到；顶部还有大图标牌
  const mk = makeBeacon(def.color, def.css, def.icon, 30);
  group.add(mk.group);

  return { group, crystal, ring, disc, prog: progMat, beam: mk.beam, badge: mk.badge };
}

const badgeCache = new Map<string, THREE.CanvasTexture>();

/** 圆形图标牌贴图：彩色底 + 白边 + 大号文字 */
function badgeTexture(css: string, icon: string): THREE.CanvasTexture {
  const key = css + icon;
  let t = badgeCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fillStyle = '#0b1020';
  g.fill();
  g.beginPath();
  g.arc(64, 64, 52, 0, Math.PI * 2);
  g.fillStyle = css;
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '800 64px "PingFang SC","Microsoft YaHei",sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(icon, 64, 68);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  badgeCache.set(key, t);
  return t;
}

/**
 * 远距离信标：双层光柱（内亮外柔）+ 顶部图标牌。
 * 材质关闭雾，并关闭深度测试写入，保证被山/树挡住时仍能看到光柱的一部分。
 */
export function makeBeacon(color: number, css: string, icon: string, height: number) {
  const group = new THREE.Group();
  // 用普通透明混合而不是加色：加色叠在亮蓝天上会洗成青白色，看不出是什么颜色
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(1.3, 1.9, height, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.38, depthWrite: false,
      side: THREE.DoubleSide, fog: false,
    })
  );
  outer.position.y = height / 2;
  const core = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55);
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.7, height, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: core, transparent: true, opacity: 0.8, depthWrite: false,
      side: THREE.DoubleSide, fog: false,
    })
  );
  inner.position.y = height / 2;
  outer.add(inner);
  outer.renderOrder = 5;
  inner.renderOrder = 6;
  group.add(outer);

  const badge = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: badgeTexture(css, icon), transparent: true, depthTest: false, fog: false })
  );
  badge.scale.set(5.2, 5.2, 1);
  badge.position.y = height + 2.5;
  badge.renderOrder = 10;
  group.add(badge);
  return { group, beam: outer, badge };
}

// 2026-12（P2 谜团信标盲盒）：图标统一用「?」，配色是一支不属于任何已知图腾/宝箱色系的紫——
// 暗示这玩意儿跟「图腾」不是一回事，别指望看图标猜到效果。走近就立刻触发，不是站着累计的那种，
// 所以不需要像 buildTotem 那样做贴地范围圈，写法照搬 spawnChest 那套「直接摆一个小物件」。
export const MYSTERY_COLOR = 0x9a5cff;
export const MYSTERY_CSS = '#8a4fd8';

export function buildMysteryBeacon(): { group: THREE.Group; orb: THREE.Mesh; beam: THREE.Mesh; badge: THREE.Sprite } {
  const group = new THREE.Group();
  const stoneD = new THREE.MeshLambertMaterial({ color: PALETTE.rockDark, flatShading: true });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.4, 1.0, 7), stoneD);
  base.position.y = -0.1;
  const baseOutline = new THREE.Mesh(base.geometry, ink);
  baseOutline.scale.setScalar(1.06);
  base.add(baseOutline);
  group.add(base);

  // 悬浮的「未知」晶体：故意用棱角分明的二十面体，比图腾那颗八面体更破碎、更不安分
  const glow = new THREE.MeshBasicMaterial({ color: MYSTERY_COLOR });
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 0), glow);
  const orbOutline = new THREE.Mesh(orb.geometry, ink);
  orbOutline.scale.setScalar(1.08);
  orb.add(orbOutline);
  orb.position.y = 2.6;
  group.add(orb);

  const mk = makeBeacon(MYSTERY_COLOR, MYSTERY_CSS, '?', 24);
  group.add(mk.group);

  return { group, orb, beam: mk.beam, badge: mk.badge };
}
