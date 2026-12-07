import * as THREE from 'three';
import { PALETTE } from '../palette';
import type { Drape } from './drape';

export type TotemKind = 'heal' | 'power' | 'range' | 'thunder' | 'frost' | 'zone';

export const TOTEM_DEF: Record<TotemKind, { name: string; icon: string; color: number; css: string; dur: number; desc: string }> = {
  heal: { name: '回春图腾', icon: '愈', color: 0x5fd36a, css: '#3fae4a', dur: 30, desc: '范围内持续回血' },
  power: { name: '战意图腾', icon: '攻', color: 0xff5a3c, css: '#e0452a', dur: 30, desc: '范围内伤害 +50%' },
  range: { name: '鹰眼图腾', icon: '远', color: 0x4aa8ff, css: '#2f84d8', dur: 30, desc: '范围内射程 +50%' },
  thunder: { name: '雷霆图腾', icon: '雷', color: 0xffe14a, css: '#d8a91a', dur: 30, desc: '范围内天降雷击（雨天限定）' },
  zone: { name: '守点', icon: '守', color: 0xffc83a, css: '#c8901a', dur: 15, desc: '在圈内坚持到进度走完' },
  frost: { name: '寒霜图腾', icon: '冰', color: 0x9fe8ff, css: '#3aa6c8', dur: 30, desc: '范围内敌人大幅减速（雪天限定）' },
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
  /** 誓约经线：贴地色带，只在被占领时创建 */
  lathe: Meridian | null;
}

/** 誓约生效半径（世界距离）：走出这个距离誓约自动解除，图腾消失
 * 2026-12：星球半径翻倍（26→52），这个「世界距离」常量同步翻倍，否则誓约覆盖范围
 * 相对新地图会缩水一半，走两步就掉誓约。 */
export const MERIDIAN_REACH = 68;
/** 立誓后的持续时间（秒）：滑落 45 秒后誓约自然消退，逼你继续往前打 */
export const TOTEM_DURATION = 45;
/** 生效半径 */
export const TOTEM_RADIUS = 3.6;
/** 站在誓约经线上：受到的伤害倍率 */
export const MERIDIAN_VULN = 1.3;
/** 站在誓约经线上：移动速度倍率（跑得快，所以更容易沿途挨打） */
export const MERIDIAN_SPEED = 1.25;
/** 判定是否踩线的角宽（弧度），对应色带半宽 1.6 + 光晕 */
export const MERIDIAN_ANG = 0.095;
/** 图腾脚下这段经线不算风险（世界距离），同步翻倍 */
export const MERIDIAN_SAFE = 16;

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

/**
 * 大圆转轴：同时垂直于 from 与 through，所以以它为轴转出的圆必然穿过这两点。
 * 渲染（meridianGeometry）与判定（Meridian.axis）必须共用这里的结果，
 * 否则画出来的一条线和判定用的一条线会差几十度。
 */
export function meridianAxis(from: THREE.Vector3, through?: THREE.Vector3): THREE.Vector3 {
  const axis = new THREE.Vector3();
  if (through) axis.crossVectors(from, through);
  if (!through || axis.lengthSq() < 1e-6) {
    axis.set(0, 1, 0);
    if (Math.abs(from.dot(axis)) > 0.95) axis.set(1, 0, 0);
    axis.crossVectors(from, axis);
  }
  return axis.normalize();
}

/**
 * 誓约经线：一条穿过 from（图腾）、沿大圆铺到对跖点的贴地色带。
 * through 用来定方向——传玩家位置，色带就顺着「图腾→玩家」这条线延伸，
 * 于是玩家立誓的当下确实站在这条线上。
 * 宽 w、沿球面分段逐点按地形抬高，所以爬坡也不会穿模。
 */
export function meridianGeometry(
  planet: { heightAt(d: THREE.Vector3): number },
  from: THREE.Vector3,
  R: number,
  w = 3.2,
  seg = 180,
  through?: THREE.Vector3
): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const d = new THREE.Vector3();
  const side = new THREE.Vector3();
  const axis = meridianAxis(from, through);

  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    d.copy(from).applyAxisAngle(axis, a).normalize();
    side.crossVectors(d, axis).normalize();
    const h = Math.max(planet.heightAt(d), -0.1);
    // 两侧各一个顶点；宽度按世界单位换算成弧度
    for (const s of [-1, 1]) {
      const p2 = d
        .clone()
        .addScaledVector(side, (s * w * 0.5) / R)
        .normalize()
        .multiplyScalar(R + h + 0.14);
      pos.push(p2.x, p2.y, p2.z);
    }
    if (i > 0) {
      const b = i * 2;
      idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * 誓约经线的可见实体：双层色带 + 沿经线流动的脉冲。
 * 顶点在世界坐标（相对星球中心），mesh.position 保持 (0,0,0)。
 */
export interface Meridian {
  group: THREE.Group;
  /** 这条大圆的转轴：点积绝对值越小，说明角色越靠近这条线 */
  axis: THREE.Vector3;
  tick(t: number): void;
}

export function buildMeridian(
  planet: { heightAt(d: THREE.Vector3): number },
  from: THREE.Vector3,
  R: number,
  color: number,
  w = 2.4,
  through?: THREE.Vector3
): Meridian {
  const axis = meridianAxis(from, through);

  const glowGeo = meridianGeometry(planet, from, R, w * 2.5, 220, through);
  const glow = new THREE.Mesh(
    glowGeo,
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, fog: false })
  );
  glow.renderOrder = 1;

  const geo = meridianGeometry(planet, from, R, w, 220, through);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const core = new THREE.Mesh(geo, mat);
  core.renderOrder = 2;

  // 脉冲：一条从图腾流向对跖点的高光，提醒玩家「这条线是你的，也是你的破绽」
  const pulseGeo = meridianGeometry(planet, from, R, w * 0.45, 220, through);
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const pulse = new THREE.Mesh(pulseGeo, pulseMat);
  pulse.renderOrder = 3;

  const group = new THREE.Group();
  group.add(glow, core, pulse);
  return {
    group,
    axis,
    tick(t: number) {
      mat.opacity = 0.5 + Math.sin(t * 2.4) * 0.12;
      pulseMat.opacity = 0.22 + 0.3 * (0.5 + 0.5 * Math.sin(t * 5.5));
    },
  };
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
