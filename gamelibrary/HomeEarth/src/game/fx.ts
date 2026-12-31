import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 卡通分阶着色渐变：亮、中、暗、阴影四档（主角与怪物共用） */
export const toonGrad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([95, 150, 205, 250]), 4, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

/** 把明暗按面法线烘进顶点色：无光照也有水晶的刻面质感，夜里也发亮 */
function bakeFacets(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const n = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(n.count * 3);
  const L = new THREE.Vector3(-0.35, 0.85, -0.4).normalize();
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i);
    const s = 0.55 + 0.45 * Math.max(0, v.dot(L)) + 0.12 * Math.max(0, -v.y);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1.05, s);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** 六棱柱 + 上下尖顶的宝石，约 1.55 高 */
export function crystalGeometry(): THREE.BufferGeometry {
  const mid = new THREE.CylinderGeometry(0.42, 0.42, 0.55, 6, 1);
  const top = new THREE.ConeGeometry(0.42, 0.5, 6, 1);
  top.translate(0, 0.525, 0);
  const bot = new THREE.ConeGeometry(0.42, 0.5, 6, 1);
  bot.rotateX(Math.PI);
  bot.translate(0, -0.525, 0);
  return bakeFacets(mergeGeometries([mid, top, bot])!);
}

/** 低多边形爱心：两个圆球 + 一个倒锥 */
export function heartGeometry(): THREE.BufferGeometry {
  const a = new THREE.SphereGeometry(0.42, 8, 6);
  a.translate(-0.3, 0.2, 0);
  const b = new THREE.SphereGeometry(0.42, 8, 6);
  b.translate(0.3, 0.2, 0);
  const c = new THREE.ConeGeometry(0.68, 1.0, 8);
  c.rotateX(Math.PI);
  c.translate(0, -0.28, 0);
  const g = mergeGeometries([a, b, c])!;
  g.scale(1, 1, 0.75);
  return bakeFacets(g);
}

const _o = new THREE.Object3D();
const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _c = new THREE.Color();

const shGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

/** 中心深、边缘透明的径向渐变贴图，配合 conformShadowToTerrain 做的逐顶点
 * 贴地，进一步柔化贴合时残留的细碎锯齿。*/
function radialAlphaTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// 山脊等陡峭地形是程序化 heightAt() 连续采样算出来的，实际渲染的地形网格只是
// 分段三角化的近似——哪怕阴影顶点已经按 heightAt() 精确贴地，这两者在陡峭处
// 仍会有肉眼可见的微小落差，一旦阴影恰好落在「地形网格比连续高度场更高」那
// 一侧，就会被地形整块遮住（看起来阴影缺了一角，即「被地形挡住看不全」）。
// polygonOffset 只能把这类落差压低到一定程度，陡坡上不够用；阴影本来就是贴在
// 地面上的装饰性软阴影，不需要被地形真遮挡，所以直接关掉深度测试，保证它永
// 远盖在地形之上，renderOrder 已经保证它在地形之后绘制。
const shMat = new THREE.MeshBasicMaterial({
  color: 0x0b1020, transparent: true, opacity: 0.4, depthWrite: false, depthTest: false,
  polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  alphaMap: radialAlphaTexture(),
});

/** 脚下软阴影（材质共享，几何逐实例 clone——每只怪的阴影要贴合各自脚下的
 * 坡度，顶点高度互不相同，没法再共用同一份几何缓冲），让角色和敌人「站」在地上 */
export function blobShadow(radius: number): THREE.Mesh {
  const m = new THREE.Mesh(shGeo.clone(), shMat);
  m.scale.setScalar(radius);
  m.position.y = 0.2;
  m.renderOrder = 1;
  return m;
}

const _shCenter = new THREE.Vector3();
const _shVert = new THREE.Vector3();

/**
 * 让脚下阴影贴合局部地形坡度：之前阴影是一块与脚下采样点相切的刚性平面，
 * 只认一个点的高度，完全不管周围地形起伏——站在坡地上时，上坡一侧地形比
 * 这块平面高，会把阴影戳穿出带尖角的硬边多边形；下坡一侧地形比平面低，
 * 阴影又会悬空脱节，两种情况叠在一起就是「阴影和地形重叠」。
 * 这里逐顶点把本地 (x,0,z) 换算成世界方向采样 heightAt，按与圆心的高度差
 * 抬高/压低该顶点，阴影网格本身就跟着坡度起伏，不再是一块死平面。
 * 每个阴影实例的集合体都已在 blobShadow() 里各自 clone，互不影响。
 */
export function conformShadowToTerrain(mesh: THREE.Mesh, heightAt: (d: THREE.Vector3) => number) {
  mesh.updateWorldMatrix(true, false);
  const geo = mesh.geometry as THREE.BufferGeometry;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  _shCenter.set(0, 0, 0);
  mesh.localToWorld(_shCenter);
  const centerH = heightAt(_shCenter.normalize());
  // mesh.scale 是半径（blobShadow 用 setScalar 统一缩放 x/y/z，player.ts 里还会
  // 按起跳高度逐帧改写）。下面写回的顶点 Y 要经这份缩放才能变换到世界空间——
  // 如果直接写入已经是世界单位的高度差，渲染时会被 scale 再乘一遍，阴影半径
  // 越大，坡度起伏就被放大得越离谱，10 段的稀疏扇形网格再把这种失真的大幅位
  // 移呈现出来，就是不平地形上「阴影破碎」成尖刺硬边的真正原因。这里先除掉
  // scale 换回局部坐标系的真实高度差，再夹一道保底限幅防止悬崖/陡坡仍把网
  // 格拉成尖刺。
  const invScale = 1 / (mesh.scale.y || 1);
  const count = pos.count;
  for (let i = 0; i < count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    if (lx === 0 && lz === 0) {
      pos.setY(i, 0);
      continue;
    }
    _shVert.set(lx, 0, lz);
    mesh.localToWorld(_shVert);
    const h = heightAt(_shVert.normalize());
    const dy = THREE.MathUtils.clamp((h - centerH) * invScale, -1.2, 1.2);
    pos.setY(i, dy);
  }
  pos.needsUpdate = true;
}

/** 单个 InstancedMesh 的「每帧重填」池，用于子弹/经验球/粒子 */
export class InstPool {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;

  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private max: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin() {
    this.n = 0;
  }

  push(pos: THREE.Vector3, scale: number, color: number, spin = 0) {
    if (this.n >= this.max) return;
    _n.copy(pos).normalize();
    _o.position.copy(pos);
    _o.quaternion.setFromUnitVectors(_up, _n);
    if (spin) _o.rotateY(spin);
    _o.scale.setScalar(scale);
    _o.updateMatrix();
    this.mesh.setMatrixAt(this.n, _o.matrix);
    this.mesh.setColorAt(this.n, _c.set(color));
    this.n++;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

interface Particle {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  grav: number;
  color: number;
}

export class Particles {
  readonly pool: InstPool;
  private items: Particle[] = [];

  constructor() {
    this.pool = new InstPool(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), 600);
  }

  burst(pos: THREE.Vector3, color: number, n: number, speed: number, size: number, life = 0.6) {
    _n.copy(pos).normalize();
    for (let i = 0; i < n && this.items.length < 600; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      v.multiplyScalar(speed * (0.4 + Math.random() * 0.6)).addScaledVector(_n, speed * 0.55);
      this.items.push({ p: pos.clone(), v, life: life * (0.6 + Math.random() * 0.6), max: life, size: size * (0.6 + Math.random() * 0.7), color, grav: 16 });
    }
  }

  /** 贴地冲击波环：在 pos 处沿切平面向四周扩散 */
  ring(pos: THREE.Vector3, color: number, n: number, speed: number, size: number, life = 0.5) {
    _n.copy(pos).normalize();
    for (let i = 0; i < n && this.items.length < 600; i++) {
      const a = (i / n) * Math.PI * 2;
      const t1 = new THREE.Vector3(1, 0, 0).addScaledVector(_n, -_n.x);
      if (t1.lengthSq() < 1e-4) t1.set(0, 0, 1).addScaledVector(_n, -_n.z);
      t1.normalize();
      const t2 = new THREE.Vector3().crossVectors(_n, t1);
      const v = t1.multiplyScalar(Math.cos(a) * speed).addScaledVector(t2, Math.sin(a) * speed);
      this.items.push({ p: pos.clone(), v, life, max: life, size, color, grav: 0 });
    }
  }

  update(dt: number) {
    this.pool.begin();
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
        continue;
      }
      _n.copy(it.p).normalize();
      it.v.addScaledVector(_n, -it.grav * dt);
      it.p.addScaledVector(it.v, dt);
      this.pool.push(it.p, it.size * Math.min(1, it.life / it.max + 0.15), it.color);
    }
    this.pool.end();
  }
}
