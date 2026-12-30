import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, mulberry32, smoothstep } from '../noise';
import { PALETTE } from '../palette';
import { weatherize } from '../weather';
import { swayify, rippleify } from './anim';

const COLOR_STOPS: [number, number][] = [
  [-3.0, PALETTE.waterDeep],
  [-0.4, PALETTE.waterShallow],
  [0.1, PALETTE.sand],
  [0.45, PALETTE.sand],
  [1.0, PALETTE.grass],
  [2.8, PALETTE.grass],
  [4.2, PALETTE.forest],
  [5.6, PALETTE.rock],
  [7.2, PALETTE.rock],
  [8.6, PALETTE.snow],
];
const _ca = new THREE.Color();
const _cb = new THREE.Color();

// 2026-12：地图偏小（走一圈只要~25s，枪的基础射程几乎等于半径），半径翻倍放大，
// 配套把武器射程/子弹速度（game.ts）、誓约经线范围（totem.ts）、摆件密度（本文件 buildProps）同步调整。
export const PLANET_R = 52;
const RIVER_DEPTH = 0.85;
const RIVER_WIDTH = 0.075; // 弧度

// 森林/石堆聚集度场：频率越低，簇越大越少；PLACE 决定「这里长不长」，
// CORE 决定「长到多密时这片地方整体挡人」。buildProps 摆东西和 Planet.blockedAt
// 碰撞判定查的是同一个场，保证「看起来是密林/石堆的地方才真的走不进去」。
const FOREST_FREQ = 1.3;
const FOREST_PLACE_T = 0.58;
const FOREST_CORE_T = 0.74;
const ROCK_FREQ = 1.15;
const ROCK_PLACE_T = 0.56;
const ROCK_CORE_T = 0.72;

/**
 * 星球地形词条（支柱 E）：每次「前往下一星球」抽 1 个，真正改写生成系数，
 * 不是换皮——群岛淹没陆地、高地拔高山脉、荒芜/密林调松/调紧植被聚集阈值。
 * 玩法层联动（拾取/射程/移速/敌人索敌距离）在 game.ts 里按 entry 读取。
 */
export type TerrainEntryId = 'island' | 'highland' | 'barren' | 'overgrown';

interface TerrainGenParams {
  /** 整体海平面偏置：负值淹没更多陆地（群岛），正值预留给未来扩展 */
  seaBias: number;
  /** 山脉强度乘数：>1 地势更陡峭、高地区域更多 */
  mtnMul: number;
  /** 本颗星球最多追几条河 */
  riverCap: number;
  forestPlaceT: number;
  forestCoreT: number;
  rockPlaceT: number;
  rockCoreT: number;
}

const DEFAULT_TERRAIN_GEN: TerrainGenParams = {
  seaBias: 0, mtnMul: 1, riverCap: 3,
  forestPlaceT: FOREST_PLACE_T, forestCoreT: FOREST_CORE_T,
  rockPlaceT: ROCK_PLACE_T, rockCoreT: ROCK_CORE_T,
};

const TERRAIN_ENTRY_GEN: Record<TerrainEntryId, Partial<TerrainGenParams>> = {
  // 群岛：海平面抬高，陆地破碎成岛链，河道上限 +1
  island: { seaBias: -0.14, riverCap: 4 },
  // 高地：山脉系数 ×1.6，陡峭地形/高地区域明显增多（实测高地占比 +6pp、岩石区近翻倍）
  highland: { mtnMul: 1.6 },
  // 荒芜：森林/石堆聚集阈值整体调高，植被石堆收缩，地表开阔
  barren: { forestPlaceT: 0.7, forestCoreT: 0.84, rockPlaceT: 0.68, rockCoreT: 0.82 },
  // 密林：森林聚集阈值调低，覆盖率与不可通行核心区大幅增加
  overgrown: { forestPlaceT: 0.46, forestCoreT: 0.64 },
};

const _v = new THREE.Vector3();
const _q = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _t = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function scratchTangent(p: THREE.Vector3, outA: THREE.Vector3, outB: THREE.Vector3) {
  const t = Math.abs(p.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : _up;
  outA.crossVectors(p, t).normalize();
  outB.crossVectors(p, outA).normalize();
}

/** 不含河流的原始高度（世界单位，0 = 海平面）；seaBias/mtnMul 由星球地形词条覆盖 */
export function baseElevation(d: THREE.Vector3, seed: number, seaBias = 0, mtnMul = 1): number {
  const x = d.x, y = d.y, z = d.z;
  // 低频大陆 + 平缓丘陵 + 柔和山脊；去掉高频噪声，地面不再坑坑洼洼
  const continent = fbm(x * 1.15, y * 1.15, z * 1.15, seed, 3);
  const cont = (continent - 0.38 + seaBias) * 9;
  const ridge = 1 - Math.abs(fbm(x * 2.2 + 4, y * 2.2, z * 2.2, seed + 31, 2) * 2 - 1);
  const mountain = Math.pow(ridge, 2.6) * 5.2 * mtnMul * smoothstep(0.48, 0.74, continent);
  const rolling = (fbm(x * 3.0, y * 3.0, z * 3.0, seed + 77, 2) - 0.5) * 0.55;
  return cont + mountain + rolling;
}

/** 森林聚集度场：和 buildProps 摆树用同一个场，数值越高表示这片越该是密林核心 */
export function forestField(d: THREE.Vector3, seed: number): number {
  return fbm(d.x * FOREST_FREQ, d.y * FOREST_FREQ, d.z * FOREST_FREQ, seed + 9, 2);
}
/** 石堆聚集度场，含义同上 */
export function rockField(d: THREE.Vector3, seed: number): number {
  return fbm(d.x * ROCK_FREQ, d.y * ROCK_FREQ, d.z * ROCK_FREQ, seed + 45, 2);
}

const CONN_LAT = 36;
const CONN_LON = 72;
const CONN_MIN_FRAC = 0.82;
const CONN_MAX_RETRY = 3;
const _connDir = new THREE.Vector3();

/**
 * 低分辨率连通性体检：某些词条（典型如群岛抬高海平面）可能把陆地切成互不相通的
 * 孤岛。不含河道影响（此时河道尚未生成），只做 blockedAt() 同款逻辑的粗略近似，
 * 足够抓住「大陆被整体分割」这类退化情况。返回「最大连通块 / 可行走总面积」。
 */
function walkableConnFrac(gen: TerrainGenParams, seed: number): number {
  const walk = new Uint8Array(CONN_LAT * CONN_LON);
  let walkCount = 0;
  for (let i = 0; i < CONN_LAT; i++) {
    const lat = (i + 0.5) / CONN_LAT * Math.PI - Math.PI / 2;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let j = 0; j < CONN_LON; j++) {
      const lon = (j + 0.5) / CONN_LON * Math.PI * 2;
      _connDir.set(cl * Math.cos(lon), sl, cl * Math.sin(lon));
      const h = baseElevation(_connDir, seed, gen.seaBias, gen.mtnMul);
      const blocked = (h > 0.9 && h < 5.0 && forestField(_connDir, seed) > gen.forestCoreT) ||
        (h > 0.6 && h < 9.0 && rockField(_connDir, seed) > gen.rockCoreT);
      const ok = h > -0.8 && !blocked;
      const idx = i * CONN_LON + j;
      walk[idx] = ok ? 1 : 0;
      if (ok) walkCount++;
    }
  }
  if (walkCount === 0) return 0;
  const visited = new Uint8Array(CONN_LAT * CONN_LON);
  const stack: number[] = [];
  let best = 0;
  for (let idx = 0; idx < CONN_LAT * CONN_LON; idx++) {
    if (!walk[idx] || visited[idx]) continue;
    let size = 0;
    stack.push(idx);
    visited[idx] = 1;
    while (stack.length) {
      const cur = stack.pop()!;
      size++;
      const ci = (cur / CONN_LON) | 0;
      const cj = cur % CONN_LON;
      const nbrs = [
        ci > 0 ? cur - CONN_LON : -1,
        ci < CONN_LAT - 1 ? cur + CONN_LON : -1,
        ci * CONN_LON + (cj - 1 + CONN_LON) % CONN_LON,
        ci * CONN_LON + (cj + 1) % CONN_LON,
      ];
      for (const n of nbrs) {
        if (n >= 0 && walk[n] && !visited[n]) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }
    if (size > best) best = size;
  }
  return best / walkCount;
}

/** 按 t（0..1）在默认系数与词条系数之间插值，t 越小越接近默认（用于连通性兜底回退） */
function lerpGen(a: TerrainGenParams, b: TerrainGenParams, t: number): TerrainGenParams {
  return {
    seaBias: a.seaBias + (b.seaBias - a.seaBias) * t,
    mtnMul: a.mtnMul + (b.mtnMul - a.mtnMul) * t,
    riverCap: Math.round(a.riverCap + (b.riverCap - a.riverCap) * t),
    forestPlaceT: a.forestPlaceT + (b.forestPlaceT - a.forestPlaceT) * t,
    forestCoreT: a.forestCoreT + (b.forestCoreT - a.forestCoreT) * t,
    rockPlaceT: a.rockPlaceT + (b.rockPlaceT - a.rockPlaceT) * t,
    rockCoreT: a.rockCoreT + (b.rockCoreT - a.rockCoreT) * t,
  };
}

interface RiverSeg {
  n: THREE.Vector3;
  m: THREE.Vector3;
  cosHalf: number;
}

function randomDir(rand: () => number): THREE.Vector3 {
  const u = rand() * 2 - 1;
  const t = rand() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(s * Math.cos(t), u, s * Math.sin(t));
}

function downhill(p: THREE.Vector3, seed: number, seaBias: number, mtnMul: number): THREE.Vector3 {
  scratchTangent(p, _e1, _e2);
  const eps = 0.035;
  const h0 = baseElevation(p, seed, seaBias, mtnMul);
  const h1 = baseElevation(_t.copy(p).addScaledVector(_e1, eps).normalize(), seed, seaBias, mtnMul);
  const h2 = baseElevation(_t.copy(p).addScaledVector(_e2, eps).normalize(), seed, seaBias, mtnMul);
  const gx = (h1 - h0) / eps;
  const gy = (h2 - h0) / eps;
  const dir = new THREE.Vector3().addScaledVector(_e1, -gx).addScaledVector(_e2, -gy);
  if (dir.lengthSq() < 1e-8) dir.copy(_e1);
  return dir.normalize();
}

/** 用最陡下降法在球面上追出一条真实的下坡水道 */
function traceRiver(seed: number, rand: () => number, seaBias: number, mtnMul: number): THREE.Vector3[] | null {
  let start: THREE.Vector3 | null = null;
  for (let i = 0; i < 60; i++) {
    const cand = randomDir(rand);
    if (baseElevation(cand, seed, seaBias, mtnMul) > 2.4) { start = cand; break; }
  }
  if (!start) return null;

  const path: THREE.Vector3[] = [start.clone()];
  const p = start.clone();
  for (let step = 0; step < 150; step++) {
    const dir = downhill(p, seed, seaBias, mtnMul);
    p.addScaledVector(dir, 0.022).normalize();
    path.push(p.clone());
    if (baseElevation(p, seed, seaBias, mtnMul) < 0.15) break;
  }
  if (path.length < 24) return null;
  return path;
}

export class Planet {
  readonly group = new THREE.Group();
  readonly seed: number;
  /** 下一颗星球的轻量差异化：地表整体色相偏移（度），0 = 默认配色 */
  readonly tintDeg: number;
  /** 本颗星球抽到的地形词条，null = 首局保底的默认大陆 */
  readonly entry: TerrainEntryId | null;
  readonly mesh: THREE.Mesh;
  readonly water: THREE.Mesh;
  /** 最近一次 heightAt 采样点的河道强度 0..1（>0.3 视为在水里） */
  lastFall = 0;
  private segs: RiverSeg[] = [];
  private riverPaths: THREE.Vector3[][] = [];
  private readonly gen: TerrainGenParams;

  constructor(seed = 7, tintDeg = 0, entry: TerrainEntryId | null = null) {
    this.seed = seed;
    this.tintDeg = tintDeg;
    this.entry = entry;
    const fullGen: TerrainGenParams = { ...DEFAULT_TERRAIN_GEN, ...(entry ? TERRAIN_ENTRY_GEN[entry] : {}) };
    this.gen = fullGen;
    // 词条系数可能把陆地切成互不相通的孤岛（典型如群岛抬高海平面）；不达标就按比例
    // 向默认系数收敛重新体检，直到重新连通或用完重试次数，兜底「不生成走不通的退化地图」
    if (entry) {
      for (let i = 0; i < CONN_MAX_RETRY && walkableConnFrac(this.gen, seed) < CONN_MIN_FRAC; i++) {
        this.gen = lerpGen(DEFAULT_TERRAIN_GEN, fullGen, Math.pow(0.55, i + 1));
      }
    }
    this.buildRivers();
    this.mesh = this.buildTerrain();
    this.water = this.buildWater();
    this.group.add(this.buildRivers3D());
    this.group.add(this.buildProps());
    this.group.add(this.mesh);
    this.group.add(this.water);
  }

  /** 相对海平面的高度（世界单位） */
  heightAt(d: THREE.Vector3): number {
    let h = baseElevation(d, this.seed, this.gen.seaBias, this.gen.mtnMul);
    let fall = 0;
    for (let i = 0; i < this.segs.length; i++) {
      const s = this.segs[i];
      const dn = d.x * s.n.x + d.y * s.n.y + d.z * s.n.z;
      const dist = Math.abs(dn);
      if (dist > RIVER_WIDTH) continue;
      _q.copy(d).addScaledVector(s.n, -dn).normalize();
      if (_q.dot(s.m) < s.cosHalf) continue;
      const f = smoothstep(RIVER_WIDTH, RIVER_WIDTH * 0.32, dist);
      if (f > fall) fall = f;
    }
    this.lastFall = fall;
    return h - RIVER_DEPTH * fall;
  }

  surfacePoint(d: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(d).multiplyScalar(PLANET_R + this.heightAt(d));
  }

  /**
   * 树丛/石堆聚集到足够密的核心地带整体不可通过——和深水一样挡住玩家，不做
   * 逐棵树干的精确碰撞（球面上代价高也没必要），只挡「看起来确实是密林/石堆」的区域。
   */
  blockedAt(d: THREE.Vector3): boolean {
    const h = this.heightAt(d);
    if (h > 0.9 && h < 5.0 && forestField(d, this.seed) > this.gen.forestCoreT) return true;
    if (h > 0.6 && h < 9.0 && rockField(d, this.seed) > this.gen.rockCoreT) return true;
    return false;
  }

  private buildRivers() {
    const rand = mulberry32(this.seed * 7919 + 13);
    for (let i = 0; i < 26 && this.riverPaths.length < this.gen.riverCap; i++) {
      const path = traceRiver(this.seed, rand, this.gen.seaBias, this.gen.mtnMul);
      if (!path) continue;
      this.riverPaths.push(path);
      const step = Math.max(2, Math.floor(path.length / 10));
      for (let k = 0; k + step < path.length; k += step) {
        const a = path[k], b = path[k + step];
        const n = new THREE.Vector3().crossVectors(a, b);
        if (n.lengthSq() < 1e-9) continue;
        n.normalize();
        const m = new THREE.Vector3().addVectors(a, b).normalize();
        this.segs.push({ n, m, cosHalf: a.dot(m) });
      }
    }
  }

  private buildTerrain(): THREE.Mesh {
    // 先合并共享顶点，再逐顶点定高、定色、算平滑法线 → 圆润连续的地表
    let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 40);
    geo.deleteAttribute('normal');
    geo.deleteAttribute('uv');
    geo = mergeVertices(geo, 1e-5);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < count; i++) {
      _v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const h = this.heightAt(_v);
      this.pickColor(h, _v, col);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
      const r = PLANET_R + h;
      pos.setXYZ(i, _v.x * r, _v.y * r, _v.z * r);
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    weatherize(mat, 'terrain', PLANET_R);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'terrain';
    return mesh;
  }

  /** 沿海拔做平滑渐变，而不是每个面随机抖色 */
  private pickColor(h: number, p: THREE.Vector3, out: THREE.Color) {
    let i = 0;
    while (i < COLOR_STOPS.length - 2 && h > COLOR_STOPS[i + 1][0]) i++;
    const [h0, c0] = COLOR_STOPS[i];
    const [h1, c1] = COLOR_STOPS[i + 1];
    const t = Math.min(1, Math.max(0, (h - h0) / (h1 - h0)));
    out.copy(_ca.setHex(c0)).lerp(_cb.setHex(c1), t);
    // 缓慢的大尺度明暗变化，让草地有层次
    const tone = fbm(p.x * 4.5, p.y * 4.5, p.z * 4.5, this.seed + 5, 2);
    out.multiplyScalar(0.93 + tone * 0.14);
    // 极地积雪
    if (Math.abs(p.y) > 0.93 && h > 0.05) out.lerp(_cb.setHex(PALETTE.snow), smoothstep(0.93, 0.975, Math.abs(p.y)));
    // 下一颗星球的轻量差异化：整体色相轻轻转一下，一眼就能看出不是同一颗星球
    if (this.tintDeg !== 0) out.offsetHSL(this.tintDeg / 360, 0, 0);
  }

  /**
   * 海水不再是整颗星球外面套的一个完整球壳——那样任何视角擦过地平线，
   * 这层半透明球面都会和远处的山、树的轮廓叠在一起，看起来像一层贴地的雾。
   * 这里逐顶点按实际地形高度把陆地部分的水面压到地表以下（海平面仍保持水平），
   * 水只在真正低于海平面的地方露出来。
   */
  /** 下一颗星球的轻量差异化：按 tintDeg 把调色板里的颜色整体转一下色相 */
  private tinted(hex: number): THREE.Color {
    const c = new THREE.Color(hex);
    if (this.tintDeg !== 0) c.offsetHSL(this.tintDeg / 360, 0, 0);
    return c;
  }

  private buildWater(): THREE.Mesh {
    const geo = new THREE.IcosahedronGeometry(PLANET_R, 14);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    // 水面网格（14 级细分）比地形网格（40 级细分）稀疏得多，两者在同一个噪声
    // 函数上采样的点并不重合：陆地上地形局部凹陷的地方，水面网格插值出来的
    // 高度可能反而更高，于是在不该有水的陆地上刺穿地表冒出来。对策两条：
    // ① 陆地下埋深度从 0.18 加大到 LAND_BURY，吃掉两套网格之间的采样误差；
    // ② 记录每个顶点"是否真的在海里"（aSeaMask），陆地顶点完全关掉波浪位移——
    // 这样即使个别地方埋深仍不够、漏出一点点网格，露出来的也是静止的，
    // 不会跟着波浪一起抽搐。
    const LAND_BURY = 0.65;
    const seaMask = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      _v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const h = this.heightAt(_v);
      const waterH = h < 0 ? 0 : h - LAND_BURY;
      const r = PLANET_R + waterH;
      pos.setXYZ(i, _v.x * r, _v.y * r, _v.z * r);
      seaMask[i] = 1 - smoothstep(-0.3, 0.1, h);
    }
    geo.setAttribute('aSeaMask', new THREE.BufferAttribute(seaMask, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshPhongMaterial({
      color: this.tinted(PALETTE.water),
      transparent: true,
      opacity: 0.88,
      // 实测过：shininess 80 + 高亮 specular 时，rippleify 产生的哪怕很轻微的
      // 法线扰动也会被又窄又亮的高光镜面瞬间放大成几十级色阶的明暗跳变——
      // 肉眼读出来就是"抽搐"的水面。调低 shininess、调暗 specular 后同样取样点
      // 的帧间波动从 ~40 级降到 ~5 级，波浪本身的运动反而变得平滑可辨。
      shininess: 18,
      specular: 0x4e7fa0,
      flatShading: true,
    });
    rippleify(mat);
    const m = new THREE.Mesh(geo, mat);
    m.name = 'water';
    return m;
  }

  private buildRivers3D(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshPhongMaterial({
      color: this.tinted(PALETTE.waterShallow),
      shininess: 90,
      specular: 0xcdeeff,
      flatShading: true,
    });

    for (const path of this.riverPaths) {
      const pts = path.filter((_, i) => i % 2 === 0);
      const verts: number[] = [];
      const W = RIVER_WIDTH * 0.62;
      const side = new THREE.Vector3();
      const tan = new THREE.Vector3();
      const left = new THREE.Vector3();
      const right = new THREE.Vector3();

      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pts.length - 1, i + 1)];
        tan.subVectors(next, prev);
        tan.addScaledVector(p, -tan.dot(p)).normalize();
        side.crossVectors(tan, p).normalize();

        const h = baseElevation(p, this.seed, this.gen.seaBias, this.gen.mtnMul) - RIVER_DEPTH + 0.42;
        const r = PLANET_R + h;
        left.copy(p).addScaledVector(side, W).normalize().multiplyScalar(r);
        right.copy(p).addScaledVector(side, -W).normalize().multiplyScalar(r);
        verts.push(left.x, left.y, left.z, right.x, right.y, right.z);
      }

      const idx: number[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, b, c, b, d, c);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, mat));
    }
    return g;
  }

  /** 程序化低多边形树木 / 岩石，验证美术方向 */
  private buildProps(): THREE.Group {
    const g = new THREE.Group();
    const rand = mulberry32(this.seed * 977 + 3);

    const trunkPos: THREE.Matrix4[] = [];
    const roundPos: THREE.Matrix4[] = [];
    const roundCol: number[] = [];
    const pinePos: THREE.Matrix4[] = [];
    const pineCol: number[] = [];
    const rockPos: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const quat = new THREE.Quaternion();
    const d = new THREE.Vector3();
    const placed: THREE.Vector3[] = [];
    const MIN_COS = Math.cos(1.6 / PLANET_R); // 簇内树与树之间只隔 1.6 个单位，站得更挤才像一片林子

    let tries = 0;
    // 树改成「更大、更少、更聚堆」：森林场频率比以前低（簇更大），只在场值较高的
    // 核心区域长树，边缘很快过渡到空地，而不是均匀稀疏地撒满整颗星球；核心密度够高
    // 的地方同时是 Planet.blockedAt() 的挡人判定依据，整片密林直接走不进去。
    while (trunkPos.length < 420 && tries < 220000) {
      tries++;
      randomDirInto(d, rand);
      const h = this.heightAt(d);
      if (h < 0.9 || h > 5.0) continue;
      const forest = forestField(d, this.seed);
      if (forest < this.gen.forestPlaceT || rand() > (forest - this.gen.forestPlaceT) * 7) continue;
      let ok = true;
      for (const q of placed) if (q.dot(d) > MIN_COS) { ok = false; break; }
      if (!ok) continue;
      placed.push(d.clone());

      quat.setFromUnitVectors(_up, d);
      const s = 1.05 + rand() * 0.75;
      const pine = h > 3.4 || rand() < 0.35;
      dummy.position.copy(d).multiplyScalar(PLANET_R + h - 0.15);
      dummy.quaternion.copy(quat);
      dummy.rotateY(rand() * Math.PI * 2);
      dummy.scale.set(s, s * (0.9 + rand() * 0.3), s);
      dummy.updateMatrix();
      trunkPos.push(dummy.matrix.clone());
      const hue = 0.9 + rand() * 0.25;
      const c = this.tinted(pine ? PALETTE.forest : PALETTE.grassDark).multiplyScalar(hue);
      (pine ? pinePos : roundPos).push(dummy.matrix.clone());
      (pine ? pineCol : roundCol).push(c.r, c.g, c.b);
    }

    tries = 0;
    // 石头也按低频噪声场聚堆，而不是均匀撒满一地碎石；核心密度够高的石堆同样是
    // Planet.blockedAt() 的挡人判定依据，看起来是乱石堆的地方走不进去。
    while (rockPos.length < 220 && tries < 90000) {
      tries++;
      randomDirInto(d, rand);
      const h = this.heightAt(d);
      if (h < 0.6 || h > 9) continue;
      const rocky = rockField(d, this.seed);
      if (rocky < this.gen.rockPlaceT || rand() > (rocky - this.gen.rockPlaceT) * 7) continue;
      quat.setFromUnitVectors(_up, d);
      const s = 0.75 + rand() * 1.5;
      dummy.position.copy(d).multiplyScalar(PLANET_R + h + 0.2 * s);
      dummy.quaternion.copy(quat);
      dummy.rotation.z += rand() * 0.6;
      dummy.scale.set(s, s * 0.8, s);
      dummy.updateMatrix();
      rockPos.push(dummy.matrix.clone());
    }

    // 树干：底部在地面，高 1.6，清晰可见
    const trunk = new THREE.CylinderGeometry(0.2, 0.3, 1.6, 6);
    trunk.translate(0, 0.8, 0);
    g.add(instanced(trunk, this.tinted(PALETTE.wood).getHex(), trunkPos, undefined, 0.03));

    // 圆冠树：悬在树干上方的低多边形圆球
    const round = new THREE.IcosahedronGeometry(1.25, 1);
    round.scale(1, 0.9, 1);
    round.translate(0, 2.35, 0);
    g.add(instanced(round, 0xffffff, roundPos, roundCol, 0.03));

    // 松树：两层锥体叠放，下层离地留出树干
    const c1 = new THREE.ConeGeometry(1.35, 1.7, 7);
    c1.translate(0, 2.1, 0);
    const c2 = new THREE.ConeGeometry(0.95, 1.5, 7);
    c2.translate(0, 3.2, 0);
    const pineGeo = mergeGeometries([c1, c2])!;
    g.add(instanced(pineGeo, 0xffffff, pinePos, pineCol, 0.03));

    g.add(instanced(new THREE.IcosahedronGeometry(0.9, 0), this.tinted(PALETTE.rock).getHex(), rockPos));

    // 草丛：三片细长叶子，按草地色深浅随机，铺满草地增加层次
    const blade = (rot: number, lean: number) => {
      const b = new THREE.ConeGeometry(0.16, 1.0, 3);
      b.translate(0, 0.5, 0);
      b.rotateZ(lean);
      b.rotateY(rot);
      return b;
    };
    const grassGeo = mergeGeometries([blade(0, 0.25), blade(2.1, -0.3), blade(4.2, 0.2)])!;
    const grassPos: THREE.Matrix4[] = [];
    const grassCol: number[] = [];
    const flowerPos: THREE.Matrix4[] = [];
    const flowerCol: number[] = [];
    const stemPos: THREE.Matrix4[] = [];
    const petal = [0xff7a8a, 0xffd54a, 0xffffff, 0xc58bff, 0xff9d4a];
    tries = 0;
    while ((grassPos.length < 4400 || flowerPos.length < 600) && tries < 240000) {
      tries++;
      randomDirInto(d, rand);
      const h = this.heightAt(d);
      if (h < 0.55 || h > 3.8) continue;
      const meadow = fbm(d.x * 3.4, d.y * 3.4, d.z * 3.4, this.seed + 21, 2);
      quat.setFromUnitVectors(_up, d);
      dummy.position.copy(d).multiplyScalar(PLANET_R + h - 0.05);
      dummy.quaternion.copy(quat);
      dummy.rotateY(rand() * 6.28);
      if (flowerPos.length < 600 && meadow > 0.52 && rand() < 0.35) {
        const s = 0.8 + rand() * 0.5;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        stemPos.push(dummy.matrix.clone());
        flowerPos.push(dummy.matrix.clone());
        const c = new THREE.Color(petal[Math.floor(rand() * petal.length)]);
        flowerCol.push(c.r, c.g, c.b);
      } else if (grassPos.length < 4400) {
        const s = 0.7 + rand() * 0.9;
        dummy.scale.set(s, s * (0.8 + rand() * 0.6), s);
        dummy.updateMatrix();
        grassPos.push(dummy.matrix.clone());
        const c = new THREE.Color(rand() < 0.5 ? PALETTE.grass : PALETTE.grassDark).multiplyScalar(0.85 + rand() * 0.3);
        grassCol.push(c.r, c.g, c.b);
      }
    }
    g.add(instanced(grassGeo, 0xffffff, grassPos, grassCol, 0.16, 0.1));
    const stem = new THREE.CylinderGeometry(0.04, 0.05, 0.9, 4);
    stem.translate(0, 0.45, 0);
    g.add(instanced(stem, PALETTE.grassDark, stemPos, undefined, 0.1, 0.1));
    const bloom = new THREE.IcosahedronGeometry(0.26, 0);
    bloom.translate(0, 1.0, 0);
    g.add(instanced(bloom, 0xffffff, flowerPos, flowerCol, 0.1, 0.1));
    return g;
  }
}

function randomDirInto(out: THREE.Vector3, rand: () => number) {
  const u = rand() * 2 - 1;
  const t = rand() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  out.set(s * Math.cos(t), u, s * Math.sin(t));
  return out;
}

function instanced(geo: THREE.BufferGeometry, hex: number, mats: THREE.Matrix4[], colors?: number[], sway = 0, base = 0): THREE.InstancedMesh {
  const mat = new THREE.MeshLambertMaterial({ color: hex, flatShading: true });
  weatherize(mat, 'prop', PLANET_R);
  if (sway > 0) swayify(mat, sway, base);
  const im = new THREE.InstancedMesh(geo, mat, mats.length);
  for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
  if (colors) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors), 3);
  im.instanceMatrix.needsUpdate = true;
  im.frustumCulled = false;
  return im;
}
