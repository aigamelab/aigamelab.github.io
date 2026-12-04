import * as THREE from 'three';
import { blobShadow } from './fx';

export type Kind = 'bug' | 'beetle' | 'moth' | 'spitter' | 'boss' | 'boar';

export const KINDS: Record<Kind, { hp: number; speed: number; radius: number; dmg: number; xp: number; scale: number; color: number; turn: number }> = {
  bug: { hp: 17, speed: 3.4, radius: 1.1, dmg: 6, xp: 1, scale: 1, color: 0x8a5fc9, turn: 4.5 },
  beetle: { hp: 68, speed: 2.1, radius: 1.8, dmg: 12, xp: 4, scale: 1.55, color: 0xd2703a, turn: 1.6 },
  moth: { hp: 10, speed: 5.4, radius: 0.9, dmg: 6, xp: 2, scale: 0.9, color: 0xe86aa0, turn: 6 },
  spitter: { hp: 24, speed: 3.0, radius: 1.1, dmg: 7, xp: 3, scale: 1, color: 0x6ac45a, turn: 3.2 },
  boar: { hp: 58, speed: 2.8, radius: 1.5, dmg: 14, xp: 4, scale: 1.2, color: 0xc4574a, turn: 2.4 },
  boss: { hp: 1600, speed: 2.3, radius: 3.4, dmg: 22, xp: 40, scale: 2.6, color: 0x7a3a9a, turn: 1.2 },
};

export interface Enemy {
  kind: Kind;
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  dmg: number;
  xp: number;
  group: THREE.Group;
  inner: THREE.Group;
  /** 主体材质（精英怪变色用） */
  mat: THREE.MeshToonMaterial;
  /** 所有会受击泛白的材质 */
  mats: THREE.MeshToonMaterial[];
  wings: THREE.Object3D[];
  /** 会随步伐摆动的腿 */
  legs: THREE.Object3D[];
  flash: number;
  knock: number;
  phase: number;
  orbCd: number;
  elite: boolean;
  squash: number;
  /** 技能计时 / 状态机：0 常态 1 前摇 2 冲锋 */
  cd: number;
  state: number;
  st: number;
  /** 地面高度（用于涉水减速） */
  gh: number;
  wet: boolean;
  /** 冲锋前的地面预警条 */
  tele?: THREE.Mesh;
  /** 本体原始色（夜晚变暗时用来还原） */
  baseColor: number;
  /** 当前所处位置的日照程度 0(暗面)..1(亮面) */
  lit: number;
  /** 转身速率（弧度/秒的近似系数）：越重的怪越慢，绕背才有效 */
  turn: number;
}

/** 设置全部材质的自发光（受击泛白 / 精英怪金光） */
export function setGlow(e: Enemy, v: number | 'elite') {
  for (const m of e.mats) {
    if (v === 'elite') m.emissive.setHex(0x331a00);
    else m.emissive.setScalar(v);
  }
}

// ─────────────────────────── 造型工具 ───────────────────────────
const ink = new THREE.MeshBasicMaterial({ color: 0x1b1b2a, side: THREE.BackSide });
const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
const black = new THREE.MeshBasicMaterial({ color: 0x1b1b2a });
const gIco = new THREE.IcosahedronGeometry(1, 2);
const gIco1 = new THREE.IcosahedronGeometry(1, 1);
const gSph = new THREE.SphereGeometry(1, 10, 8);
const gCone = new THREE.ConeGeometry(1, 1, 6);
const gCyl = new THREE.CylinderGeometry(1, 1, 1, 7);
const gBox = new THREE.BoxGeometry(1, 1, 1);

/** 卡通分阶着色：亮、中、暗、阴影四档，比平涂有立体感 */
const toonGrad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([95, 150, 205, 250]), 4, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

function part(
  parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material,
  x: number, y: number, z: number, sx: number, sy = sx, sz = sx, outline = 0
) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (outline > 0) {
    const o = new THREE.Mesh(geo, ink);
    o.scale.setScalar(1 + outline);
    m.add(o);
  }
  parent.add(m);
  return m;
}

interface Ctx {
  inner: THREE.Group;
  mats: THREE.MeshToonMaterial[];
  wings: THREE.Object3D[];
  legs: THREE.Object3D[];
  toon: (color: number, side?: THREE.Side) => THREE.MeshToonMaterial;
}

function makeCtx(inner: THREE.Group): Ctx {
  const mats: THREE.MeshToonMaterial[] = [];
  return {
    inner, mats, wings: [], legs: [],
    toon: (color, side = THREE.FrontSide) => {
      const m = new THREE.MeshToonMaterial({ color, gradientMap: toonGrad, side });
      mats.push(m);
      return m;
    },
  };
}

/** 一对眼睛：眼白 + 瞳孔 + 高光；pupil 偏移让怪看向前方 */
function eyes(c: Ctx, y: number, z: number, spread: number, s: number, lookY = 0) {
  for (const sx of [-1, 1]) {
    part(c.inner, gSph, white, sx * spread, y, z, s, s * 1.1, s * 0.8);
    part(c.inner, gSph, black, sx * spread * 0.94, y + lookY, z - s * 0.55, s * 0.55, s * 0.62, s * 0.4);
    part(c.inner, gSph, white, sx * spread * 0.94 - s * 0.16, y + s * 0.2, z - s * 0.86, s * 0.17, s * 0.17, s * 0.1);
  }
}

/** 怒眉：两条向内下压的粗眉，一眼就看出「凶」 */
function brows(c: Ctx, y: number, z: number, spread: number, w: number, tilt = 0.5, color = 0x2a1a2e) {
  const m = new THREE.MeshBasicMaterial({ color });
  for (const sx of [-1, 1]) {
    const b = part(c.inner, gBox, m, sx * spread, y, z, w, w * 0.28, w * 0.3, 0.1);
    b.rotation.z = sx * tilt;
  }
}

/** 带关节的腿：pivot 在髋部，绕 x 摆动 */
function leg(c: Ctx, parent: THREE.Object3D, x: number, y: number, z: number, len: number, w: number, bodyMat: THREE.Material, footMat: THREE.Material, outwards = 0) {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.z = outwards;
  part(p, gCyl, bodyMat, 0, -len / 2, 0, w, len, w, 0.12);
  part(p, gSph, footMat, 0, -len, -w * 0.4, w * 1.25, w * 0.75, w * 1.6, 0.12);
  parent.add(p);
  c.legs.push(p);
  return p;
}

// ─────────────────────────── 各种怪 ───────────────────────────
function buildBug(c: Ctx, mat: THREE.MeshToonMaterial) {
  const belly = c.toon(0xd9c2f7);
  const dark = c.toon(0x5a3a94);
  const feet = c.toon(0x3d2a6b);
  // 圆滚滚的身体 + 浅色肚皮
  part(c.inner, gIco, mat, 0, 1.15, 0.05, 1.2, 1.0, 1.35, 0.07);
  part(c.inner, gIco1, belly, 0, 0.8, -0.35, 0.95, 0.6, 1.0);
  // 背上的圆斑
  for (const [x, z, s] of [[-0.5, 0.1, 0.3], [0.45, -0.1, 0.26], [0.05, 0.75, 0.3], [-0.35, 0.85, 0.2]] as const) {
    part(c.inner, gSph, dark, x, 2.05 - Math.abs(x) * 0.35, z, s, s * 0.35, s);
  }
  // 脸
  eyes(c, 1.55, -1.05, 0.45, 0.36);
  brows(c, 2.0, -1.12, 0.45, 0.55, 0.5);
  part(c.inner, gSph, black, 0, 1.0, -1.35, 0.32, 0.16, 0.12);
  for (const sx of [-1, 1]) part(c.inner, gCone, white, sx * 0.14, 0.88, -1.36, 0.07, 0.2, 0.07).rotation.x = Math.PI;
  // 触角：细杆 + 圆头
  for (const sx of [-1, 1]) {
    const a = part(c.inner, gCyl, black, sx * 0.4, 2.45, -0.6, 0.05, 0.75, 0.05);
    a.rotation.z = -sx * 0.4;
    part(c.inner, gSph, belly, sx * 0.62, 2.85, -0.6, 0.18, 0.18, 0.18, 0.1);
  }
  // 四条小短腿 + 小尾巴
  for (const [x, z] of [[-0.8, -0.55], [0.8, -0.55], [-0.85, 0.6], [0.85, 0.6]] as const) leg(c, c.inner, x, 0.55, z, 0.5, 0.18, mat, feet);
  part(c.inner, gCone, dark, 0, 1.0, 1.7, 0.22, 0.5, 0.22).rotation.x = Math.PI / 2 + 0.4;
}

function buildMoth(c: Ctx, mat: THREE.MeshToonMaterial) {
  const fluff = c.toon(0xfff0f6);
  const spot = c.toon(0xb43c88);
  part(c.inner, gIco, mat, 0, 1.6, 0.05, 0.72, 0.78, 1.0, 0.08);
  part(c.inner, gIco1, fluff, 0, 1.45, -0.55, 0.62, 0.55, 0.55);
  // 毛茸茸的胸前领毛
  for (let i = 0; i < 5; i++) {
    const a = (i / 4 - 0.5) * 1.6;
    part(c.inner, gCone, fluff, Math.sin(a) * 0.5, 1.2 + Math.cos(a) * 0.1, -0.9, 0.12, 0.34, 0.12).rotation.x = Math.PI / 2 + 0.3;
  }
  eyes(c, 1.82, -0.78, 0.32, 0.3);
  part(c.inner, gSph, black, 0, 1.52, -1.0, 0.16, 0.07, 0.07);
  // 羽毛触角
  for (const sx of [-1, 1]) {
    const a = part(c.inner, gCyl, spot, sx * 0.28, 2.45, -0.55, 0.04, 0.7, 0.04);
    a.rotation.z = -sx * 0.5;
    for (let k = 0; k < 3; k++) part(c.inner, gCone, fluff, sx * (0.45 + k * 0.1), 2.55 + k * 0.1, -0.55, 0.06, 0.22, 0.06).rotation.z = -sx * 1.1;
  }
  // 大翅膀：粉色外翅 + 眼斑
  const wingMat = c.toon(0xf7b6d4, THREE.DoubleSide);
  const edge = c.toon(0xd8689c, THREE.DoubleSide);
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.45, 1.95, 0.2);
    part(pivot, gSph, wingMat, sx * 1.3, 0.05, 0, 1.3, 0.07, 0.95, 0.04);
    part(pivot, gSph, edge, sx * 1.95, 0.08, 0.25, 0.65, 0.06, 0.55);
    part(pivot, gSph, spot, sx * 1.25, 0.11, 0.1, 0.3, 0.05, 0.3);
    part(pivot, gSph, white, sx * 1.25, 0.14, 0.1, 0.13, 0.05, 0.13);
    c.inner.add(pivot);
    c.wings.push(pivot);
  }
}

function buildSpitter(c: Ctx, mat: THREE.MeshToonMaterial) {
  const belly = c.toon(0xd6f0a0);
  const wart = c.toon(0x3f8a38);
  const mouthIn = c.toon(0x421d3d);
  const tongue = c.toon(0xff7a9a);
  part(c.inner, gIco, mat, 0, 1.05, 0.1, 1.15, 0.95, 1.2, 0.07);
  part(c.inner, gIco1, belly, 0, 0.7, -0.45, 0.85, 0.55, 0.85);
  for (const [x, z, s] of [[-0.5, 0.5, 0.2], [0.55, 0.2, 0.16], [0.1, 0.95, 0.18]] as const) part(c.inner, gSph, wart, x, 1.85, z, s, s * 0.7, s);
  // 突出的鼓眼，长在头顶
  for (const sx of [-1, 1]) {
    part(c.inner, gSph, mat, sx * 0.55, 2.0, -0.55, 0.42, 0.42, 0.42, 0.08);
    part(c.inner, gSph, white, sx * 0.55, 2.05, -0.88, 0.3, 0.32, 0.22);
    part(c.inner, gSph, black, sx * 0.55, 2.03, -1.04, 0.17, 0.2, 0.12);
    part(c.inner, gSph, white, sx * 0.5, 2.12, -1.1, 0.06, 0.06, 0.05);
  }
  brows(c, 2.4, -0.95, 0.55, 0.5, 0.35, 0x1d4a1a);
  // 大嘴：深色口腔 + 舌头 + 紫色毒液囊
  part(c.inner, gSph, mouthIn, 0, 0.95, -1.12, 0.7, 0.3, 0.35, 0.06);
  part(c.inner, gSph, tongue, 0, 0.82, -1.22, 0.3, 0.1, 0.18);
  part(c.inner, gSph, new THREE.MeshBasicMaterial({ color: 0xe0a8ff }), 0, 1.0, -1.35, 0.26, 0.2, 0.1);
  // 头顶的毒液球
  part(c.inner, gSph, new THREE.MeshBasicMaterial({ color: 0xc77dff }), 0, 2.15, 0.35, 0.36, 0.36, 0.36, 0.12);
  part(c.inner, gCone, wart, 0, 2.45, 0.35, 0.12, 0.3, 0.12);
  // 蛙腿：粗大腿 + 小前臂
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 1.05, 0.7, 0.55);
    part(hip, gSph, mat, 0, 0, 0, 0.5, 0.55, 0.75, 0.08);
    part(hip, gSph, wart, sx * 0.1, -0.5, -0.15, 0.4, 0.2, 0.7, 0.1);
    c.inner.add(hip);
    c.legs.push(hip);
    leg(c, c.inner, sx * 0.7, 0.45, -0.7, 0.4, 0.14, mat, wart);
  }
}

function buildBoar(c: Ctx, mat: THREE.MeshToonMaterial) {
  const belly = c.toon(0xe3a38a);
  const mane = c.toon(0x5b2a22);
  const snout = c.toon(0xf0a898);
  const hoof = c.toon(0x2e1f24);
  // 敦实的身体 + 一排竖起的鬃毛
  part(c.inner, gIco, mat, 0, 1.25, 0.35, 1.15, 1.0, 1.6, 0.07);
  part(c.inner, gIco1, belly, 0, 0.85, 0.2, 0.9, 0.55, 1.35);
  for (let i = 0; i < 6; i++) part(c.inner, gCone, mane, 0, 2.15 - i * 0.04, -0.55 + i * 0.52, 0.22, 0.6 - Math.abs(i - 2.5) * 0.05, 0.2).rotation.x = 0.15;
  // 头 + 长拱嘴
  part(c.inner, gIco, mat, 0, 1.3, -1.45, 0.88, 0.82, 0.85, 0.07);
  part(c.inner, gCyl, snout, 0, 1.1, -2.2, 0.45, 0.5, 0.45, 0.08).rotation.x = Math.PI / 2;
  part(c.inner, gSph, black, -0.17, 1.12, -2.46, 0.09, 0.09, 0.05);
  part(c.inner, gSph, black, 0.17, 1.12, -2.46, 0.09, 0.09, 0.05);
  // 大獠牙
  for (const sx of [-1, 1]) {
    const t = part(c.inner, gCone, white, sx * 0.48, 0.95, -2.15, 0.1, 0.55, 0.1, 0.1);
    t.rotation.x = -0.5;
    t.rotation.z = -sx * 0.35;
    part(c.inner, gCone, mat, sx * 0.62, 2.05, -1.35, 0.26, 0.5, 0.2, 0.08).rotation.z = -sx * 0.35;
  }
  // 凶狠的眼睛
  eyes(c, 1.58, -2.0, 0.45, 0.2);
  brows(c, 1.88, -2.05, 0.45, 0.4, 0.55);
  // 四条粗腿 + 蹄
  for (const [x, z] of [[-0.75, -0.55], [0.75, -0.55], [-0.75, 1.15], [0.75, 1.15]] as const) leg(c, c.inner, x, 0.85, z, 0.85, 0.24, mat, hoof);
  // 卷卷尾巴
  part(c.inner, gSph, mat, 0, 1.55, 2.0, 0.18, 0.18, 0.18, 0.1);
}

function buildBeetle(c: Ctx, mat: THREE.MeshToonMaterial, boss: boolean) {
  const shellHi = c.toon(boss ? 0xb77bd8 : 0xf0a060);
  const under = c.toon(boss ? 0x2a1636 : 0x6b3b22);
  const head = c.toon(boss ? 0x3a1c4a : 0x4a2c20);
  const horn = c.toon(boss ? 0xf2e6d0 : 0xf5e2b8);
  const legMat = c.toon(boss ? 0x2a1636 : 0x5a3220);
  // 甲壳：左右两半 + 中缝 + 高光
  part(c.inner, gIco, under, 0, 0.85, 0.15, 1.15, 0.7, 1.3, 0.06);
  for (const sx of [-1, 1]) {
    part(c.inner, gIco, mat, sx * 0.48, 1.2, 0.25, 0.78, 0.95, 1.35, 0.07);
    part(c.inner, gSph, shellHi, sx * 0.55, 1.95, -0.25, 0.28, 0.12, 0.5);
  }
  part(c.inner, gBox, black, 0, 1.75, 0.3, 0.05, 0.9, 2.45);
  if (boss) {
    // 壳上发光的熔岩裂纹
    const lava = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
    for (let i = 0; i < 4; i++) {
      for (const sx of [-1, 1]) part(c.inner, gBox, lava, sx * (0.5 + (i % 2) * 0.25), 2.0 - i * 0.03, -0.5 + i * 0.55, 0.13, 0.09, 0.62).rotation.y = sx * 0.4;
    }
  } else {
    // 壳上的圆斑
    for (const [x, z] of [[-0.55, 0.9], [0.5, 0.7], [-0.4, 0.2], [0.55, 0.1]] as const) part(c.inner, gSph, under, x, 2.02, z, 0.2, 0.07, 0.2);
  }
  // 头：深色头 + 犀牛角 + 大颚
  part(c.inner, gIco, head, 0, 1.0, -1.4, 0.75, 0.62, 0.62, 0.07);
  const h = part(c.inner, gCone, horn, 0, 1.55, -1.75, 0.2, 1.0, 0.2, 0.08);
  h.rotation.x = -1.05;
  const h2 = part(c.inner, gCone, horn, 0, 1.2, -2.0, 0.12, 0.45, 0.12, 0.08);
  h2.rotation.x = -1.6;
  for (const sx of [-1, 1]) {
    const m = part(c.inner, gCone, horn, sx * 0.4, 0.8, -1.95, 0.12, 0.5, 0.12, 0.08);
    m.rotation.x = -1.5;
    m.rotation.z = -sx * 0.4;
  }
  eyes(c, 1.2, -1.85, 0.34, 0.22);
  brows(c, 1.5, -1.9, 0.34, 0.42, 0.55, boss ? 0xff5a3a : 0x1b1b2a);
  if (boss) for (const sx of [-1, 1]) part(c.inner, gSph, new THREE.MeshBasicMaterial({ color: 0xff3a3a }), sx * 0.34, 1.2, -2.02, 0.12, 0.14, 0.06);
  // 六条腿
  for (const z of [-0.5, 0.35, 1.2]) {
    for (const sx of [-1, 1]) leg(c, c.inner, sx * 1.05, 0.7, z, 0.62, 0.16, legMat, legMat, sx * 0.35);
  }
  if (boss) {
    // 肩刺 + 背刺，剪影一眼就和普通甲虫区分开
    const spike = c.toon(0xff5a5a);
    for (const sx of [-1, 1]) {
      const s = part(c.inner, gCone, spike, sx * 1.3, 1.5, -0.3, 0.28, 1.0, 0.28, 0.07);
      s.rotation.z = -sx * 1.05;
    }
    for (let i = 0; i < 5; i++) part(c.inner, gCone, spike, 0, 2.05, -0.4 + i * 0.55, 0.2, 0.85 - Math.abs(i - 2) * 0.12, 0.2, 0.07).rotation.x = 0.15;
  }
}

export function buildEnemy(kind: Kind): Pick<Enemy, 'group' | 'inner' | 'mat' | 'mats' | 'wings' | 'legs' | 'tele'> {
  const def = KINDS[kind];
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  group.scale.setScalar(def.scale);
  group.add(blobShadow((def.radius * 1.1) / def.scale));
  const c = makeCtx(inner);
  const mat = c.toon(def.color);

  if (kind === 'bug') buildBug(c, mat);
  else if (kind === 'moth') buildMoth(c, mat);
  else if (kind === 'spitter') buildSpitter(c, mat);
  else if (kind === 'boar') buildBoar(c, mat);
  else buildBeetle(c, mat, kind === 'boss');

  let tele: THREE.Mesh | undefined;
  if (kind === 'boar') {
    // 冲锋预警：沿正前方（-z）铺一条红色地面条
    tele = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0xff3a3a, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      })
    );
    tele.visible = false;
    tele.frustumCulled = false;
    tele.renderOrder = 2;
    group.add(tele);
  }
  return { group, inner, mat, mats: c.mats, wings: c.wings, legs: c.legs, tele };
}
