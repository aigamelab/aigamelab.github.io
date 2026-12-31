import * as THREE from 'three';
import { smoothstep } from '../noise';
import { PALETTE } from '../palette';

const DAY_BG = new THREE.Color(0x7cc3ee);
const OVERCAST_BG = new THREE.Color(0x8d98a6);
const NIGHT_BG = new THREE.Color(PALETTE.deepSpace);
const DAY_AMB = new THREE.Color(0xdfeaff);
const NIGHT_AMB = new THREE.Color(0x7d8ae0);
/** 四季色调：春嫩绿、夏暖黄、秋橙、冬冷蓝；混入背景/环境光，让每季的天色氛围能一眼分辨
 * （之前混合强度只有 0.1~0.12，几乎看不出来，现在提到 0.28~0.3） */
const SEASON_TINT = [
  new THREE.Color(0xbfe6a0),
  new THREE.Color(0xffe59a),
  new THREE.Color(0xe8a85a),
  new THREE.Color(0xcfe0f5),
];

export class DayNight {
  /** 0..1 一整天 */
  time = 0.22;
  readonly dayLength = 250;
  readonly sunDir = new THREE.Vector3(1, 0, 0);
  /** 玩家脚下的日照程度 0(深夜)..1(白天) */
  localDay = 1;

  private sun: THREE.DirectionalLight;
  private moon: THREE.DirectionalLight;
  /** 主角的提灯，夜里点亮；main 每帧更新位置 */
  readonly lantern: THREE.PointLight;
  private ambient: THREE.AmbientLight;
  private sunMesh: THREE.Mesh;
  private stars: THREE.Points;
  private bg = new THREE.Color();

  constructor(private scene: THREE.Scene) {
    this.sun = new THREE.DirectionalLight(0xfff1d0, 3.2);
    this.moon = new THREE.DirectionalLight(0x93a8ff, 0);
    this.lantern = new THREE.PointLight(0xffc27a, 0, 40, 1.6);
    this.ambient = new THREE.AmbientLight(0xffffff, 1);
    scene.add(this.sun, this.moon, this.lantern, this.ambient);

    this.sunMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(16, 1),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false })
    );
    scene.add(this.sunMesh);

    const n = 700;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      arr.set([s * Math.cos(t) * 700, u * 700, s * Math.sin(t) * 700], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this.stars = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: 0xffffff, size: 2.4, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false })
    );
    scene.add(this.stars);
    scene.background = this.bg;
    scene.fog = new THREE.Fog(0x7cc3ee, 40, 140);
  }

  update(dt: number, timeScale: number, playerDir: THREE.Vector3, zoomOut: number, overcast = 0, season = 0) {
    this.time = (this.time + (dt * timeScale) / this.dayLength) % 1;
    const a = this.time * Math.PI * 2;
    // 太阳轨道略微倾斜，避免永远走同一条大圆
    this.sunDir.set(Math.cos(a), Math.sin(a) * 0.42, Math.sin(a) * 0.91).normalize();

    this.localDay = smoothstep(-0.12, 0.3, playerDir.dot(this.sunDir));
    const d = this.localDay;
    const tint = SEASON_TINT[Math.min(3, Math.max(0, season))];

    this.sun.position.copy(this.sunDir).multiplyScalar(300);
    this.sunMesh.position.copy(this.sunDir).multiplyScalar(520);
    this.sun.intensity = 3.2 * (1 - overcast * 0.6);
    // 夜里：冷色月光从太阳的反方向照来 + 主角随身的暖色提灯，保证看得清也更有氛围
    this.moon.position.copy(this.sunDir).multiplyScalar(-300);
    this.moon.intensity = 1.5 * (1 - d) * (1 - overcast * 0.4);
    this.lantern.intensity = 70 * (1 - d) * (1 - zoomOut);
    this.ambient.color.copy(NIGHT_AMB).lerp(DAY_AMB, d).lerp(tint, 0.3 * d);
    this.ambient.intensity = (1.4 - d * 0.2) * (1 + overcast * 0.15);

    this.bg.copy(NIGHT_BG).lerp(DAY_BG, d).lerp(OVERCAST_BG, overcast * d * (1 - zoomOut)).lerp(NIGHT_BG, zoomOut);
    this.bg.lerp(tint, 0.28 * d * (1 - zoomOut));
    // 贴地视角也往深空藏青调上靠一点：拉远看到的「深空色」和拉近的地面天空色本来反差太大，
    // 这一步只在没拉远时生效（(1-zoomOut) 封顶），夜里 bg 本就已经是 NIGHT_BG，混自己没有变化，
    // 白天/阴天靠色就会明显更深、更贴近太空那种氛围，同时昼夜区分还在
    this.bg.lerp(NIGHT_BG, 0.24 * (1 - zoomOut));
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max((1 - d) * (1 - overcast * 0.8), zoomOut);
    this.sunMesh.visible = overcast < 0.4;

    // 近景雾：地平线融进天色，雨雪天更浓；拉远成星球视角时关闭
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.bg);
    fog.near = (36 - overcast * 16) + zoomOut * 400;
    fog.far = (125 - overcast * 55) + zoomOut * 900;
  }

  /** 0..24 小时，用于 HUD */
  get hour(): number {
    return ((this.time * 24 + 6) % 24 + 24) % 24;
  }
}
