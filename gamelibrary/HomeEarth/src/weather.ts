import * as THREE from 'three';

export type WeatherKind = 'clear' | 'rain' | 'snow';

/** 所有受天气影响的材质共享这两个 uniform */
export const weatherUniforms = {
  uSnow: { value: 0 },
  uWet: { value: 0 },
};

/** 给 Lambert 材质注入「积雪 / 潮湿」效果。terrain：球面法线；prop：局部 +Y 为上 */
export function weatherize(mat: THREE.MeshLambertMaterial, mode: 'terrain' | 'prop', planetR: number) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = weatherUniforms.uSnow;
    shader.uniforms.uWet = weatherUniforms.uWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nvarying vec3 vPD;\nvarying float vHt;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWN = normalize(normal);
        ${
          mode === 'terrain'
            ? `vPD = normalize(position); vHt = length(position) - ${planetR.toFixed(2)};`
            : 'vPD = vec3(0.0, 1.0, 0.0); vHt = 1.0;'
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSnow;\nuniform float uWet;\nvarying vec3 vWN;\nvarying vec3 vPD;\nvarying float vHt;'
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float upDot = dot(normalize(vWN), vPD);
        float snowMask = smoothstep(${mode === 'terrain' ? '0.78, 0.93' : '0.15, 0.5'}, upDot) * smoothstep(0.12, 0.6, vHt);
        diffuseColor.rgb *= 1.0 - 0.22 * uWet;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.97, 1.0), clamp(uSnow * snowMask, 0.0, 1.0));`
      );
  };
  mat.customProgramCacheKey = () => 'weatherize_' + mode;
}

const RAIN_VS = /* glsl */ `
uniform vec3 uDir; uniform vec3 uRight; uniform vec3 uFwd; uniform vec2 uShift;
uniform float uTime; uniform float uR; uniform float uSpeed; uniform float uLen; uniform float uH; uniform float uS;
attribute vec4 aOff; attribute float aTip;
varying float vA;
void main(){
  float y = mod(aOff.z - uTime * uSpeed * (0.8 + 0.4 * aOff.w), uH);
  float yy = y + aTip * uLen;
  vec2 xz = mod(aOff.xy + uShift + vec2(uS), 2.0 * uS) - vec2(uS);
  vec3 base = uDir * uR + uRight * xz.x + uFwd * xz.y;
  vec3 p = normalize(base) * (uR + yy);
  vA = smoothstep(0.0, 3.0, y) * (1.0 - smoothstep(uH - 5.0, uH, y)) * (1.0 - smoothstep(uS * 0.65, uS, length(xz)));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const RAIN_FS = /* glsl */ `
uniform vec3 uColor; uniform float uVis;
varying float vA;
void main(){ gl_FragColor = vec4(uColor, vA * uVis * 0.6); }`;

const SNOW_VS = /* glsl */ `
uniform vec3 uDir; uniform vec3 uRight; uniform vec3 uFwd; uniform vec2 uShift;
uniform float uTime; uniform float uR; uniform float uSpeed; uniform float uH; uniform float uS;
uniform float uSize; uniform float uScale;
attribute vec4 aOff;
varying float vA;
void main(){
  float y = mod(aOff.z - uTime * uSpeed * (0.7 + 0.6 * aOff.w), uH);
  vec2 xz = mod(aOff.xy + uShift + vec2(uS), 2.0 * uS) - vec2(uS);
  xz += vec2(sin(uTime * 0.9 + aOff.w * 20.0), cos(uTime * 0.7 + aOff.w * 13.0)) * 0.8;
  vec3 base = uDir * uR + uRight * xz.x + uFwd * xz.y;
  vec3 p = normalize(base) * (uR + y);
  vA = smoothstep(0.0, 2.0, y) * (1.0 - smoothstep(uH - 5.0, uH, y)) * (1.0 - smoothstep(uS * 0.65, uS, length(xz)));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * uScale / max(0.5, -mv.z), 1.5, 26.0);
}`;

const SNOW_FS = /* glsl */ `
uniform float uVis;
varying float vA;
void main(){
  float d = length(gl_PointCoord - vec2(0.5));
  if (d > 0.5) discard;
  gl_FragColor = vec4(1.0, 1.0, 1.0, smoothstep(0.5, 0.15, d) * vA * uVis);
}`;

const RAIN_N = 3200;
const SNOW_N = 1800;
const H = 26;
const S = 26;

const _right = new THREE.Vector3();
const _d = new THREE.Vector3();

export class Weather {
  readonly group = new THREE.Group();
  kind: WeatherKind = 'clear';
  intensity = 0;
  private target = 0;
  private timer = 35;
  snowCover = 0;
  wet = 0;

  private rain: THREE.LineSegments;
  private snow: THREE.Points;
  private rainMat: THREE.ShaderMaterial;
  private snowMat: THREE.ShaderMaterial;
  private prevDir = new THREE.Vector3();
  private hasPrev = false;
  private shift = new THREE.Vector2();
  private time = 0;

  constructor(private R: number) {
    const common = () => ({
      uDir: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uFwd: { value: new THREE.Vector3() },
      uShift: { value: this.shift },
      uTime: { value: 0 },
      uR: { value: R },
      uH: { value: H },
      uS: { value: S },
      uVis: { value: 0 },
    });

    // 雨：线段，两个端点
    {
      const pos = new Float32Array(RAIN_N * 2 * 3);
      const off = new Float32Array(RAIN_N * 2 * 4);
      const tip = new Float32Array(RAIN_N * 2);
      for (let i = 0; i < RAIN_N; i++) {
        const x = (Math.random() * 2 - 1) * S, z = (Math.random() * 2 - 1) * S;
        const y = Math.random() * H, w = Math.random();
        for (let k = 0; k < 2; k++) {
          off.set([x, z, y, w], (i * 2 + k) * 4);
          tip[i * 2 + k] = k;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aOff', new THREE.BufferAttribute(off, 4));
      g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
      this.rainMat = new THREE.ShaderMaterial({
        vertexShader: RAIN_VS,
        fragmentShader: RAIN_FS,
        uniforms: { ...common(), uSpeed: { value: 34 }, uLen: { value: 1.5 }, uColor: { value: new THREE.Color(0xcfe6ff) } },
        transparent: true,
        depthWrite: false,
      });
      this.rain = new THREE.LineSegments(g, this.rainMat);
      this.rain.frustumCulled = false;
      this.rain.visible = false;
      this.group.add(this.rain);
    }

    // 雪：点精灵
    {
      const pos = new Float32Array(SNOW_N * 3);
      const off = new Float32Array(SNOW_N * 4);
      for (let i = 0; i < SNOW_N; i++) {
        off.set([(Math.random() * 2 - 1) * S, (Math.random() * 2 - 1) * S, Math.random() * H, Math.random()], i * 4);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aOff', new THREE.BufferAttribute(off, 4));
      this.snowMat = new THREE.ShaderMaterial({
        vertexShader: SNOW_VS,
        fragmentShader: SNOW_FS,
        uniforms: { ...common(), uSpeed: { value: 2.6 }, uSize: { value: 0.16 }, uScale: { value: 600 } },
        transparent: true,
        depthWrite: false,
      });
      this.snow = new THREE.Points(g, this.snowMat);
      this.snow.frustumCulled = false;
      this.snow.visible = false;
      this.group.add(this.snow);
    }
  }

  /** 按当前季节决定「要不要起风雨」：春多雨、夏多晴偶有雷阵雨、秋时雨时晴、冬多雪 */
  private static readonly SEASON_BIAS: { kind: WeatherKind; chance: number }[] = [
    { kind: 'rain', chance: 0.62 }, // 春
    { kind: 'rain', chance: 0.22 }, // 夏
    { kind: 'rain', chance: 0.4 },  // 秋
    { kind: 'snow', chance: 0.72 }, // 冬
  ];

  get overcast(): number {
    if (this.kind === 'rain') return this.intensity * 0.8;
    if (this.kind === 'snow') return this.intensity * 0.5;
    return 0;
  }

  get label(): string {
    if (this.intensity < 0.08) return '晴';
    const strength = this.intensity > 0.7 ? '大' : this.intensity > 0.35 ? '中' : '小';
    return this.kind === 'rain' ? strength + '雨' : this.kind === 'snow' ? strength + '雪' : '晴';
  }

  update(dt: number, dir: THREE.Vector3, heading: THREE.Vector3, zoomOut: number, viewScale: number, season = 0) {
    this.time += dt;

    // 自动天气状态机：由当前季节决定倾向，不再随机瞎切、也不能手动控制
    this.timer -= dt;
    if (this.timer <= 0) {
      if (this.target > 0) {
        this.target = 0;
        this.timer = 26 + Math.random() * 34;
      } else {
        const bias = Weather.SEASON_BIAS[Math.min(3, Math.max(0, season))];
        if (Math.random() < bias.chance) {
          this.kind = bias.kind;
          this.target = 0.5 + Math.random() * 0.5;
          this.timer = 36 + Math.random() * 46;
        } else {
          this.timer = 20 + Math.random() * 30;
        }
      }
    }
    const rate = 0.22 * dt;
    if (this.intensity < this.target) this.intensity = Math.min(this.target, this.intensity + rate);
    else this.intensity = Math.max(this.target, this.intensity - rate);

    // 地面积雪 / 潮湿
    const snowing = this.kind === 'snow' ? this.intensity : 0;
    const raining = this.kind === 'rain' ? this.intensity : 0;
    if (snowing > 0.25) this.snowCover = Math.min(1, this.snowCover + dt * 0.05 * snowing);
    else this.snowCover = Math.max(0, this.snowCover - dt * (raining > 0.1 ? 0.07 : 0.025));
    this.wet += ((raining > 0.1 ? raining : 0) - this.wet) * (1 - Math.exp(-0.35 * dt));
    weatherUniforms.uSnow.value = this.snowCover;
    weatherUniforms.uWet.value = this.wet;

    // 粒子随玩家平移，补偿位移以产生视差
    _right.crossVectors(heading, dir).normalize();
    if (this.hasPrev) {
      _d.subVectors(dir, this.prevDir).multiplyScalar(this.R);
      this.shift.x -= _d.dot(_right);
      this.shift.y -= _d.dot(heading);
    }
    this.prevDir.copy(dir);
    this.hasPrev = true;

    const vis = 1 - Math.min(1, zoomOut * 1.6);
    for (const [mat, k, mesh, total, per] of [
      [this.rainMat, raining, this.rain, RAIN_N, 2],
      [this.snowMat, snowing, this.snow, SNOW_N, 1],
    ] as [THREE.ShaderMaterial, number, THREE.Object3D, number, number][]) {
      mesh.visible = k > 0.02 && vis > 0.02;
      if (!mesh.visible) continue;
      const u = mat.uniforms;
      u.uDir.value.copy(dir);
      u.uRight.value.copy(_right);
      u.uFwd.value.copy(heading);
      u.uTime.value = this.time;
      u.uVis.value = vis;
      if (u.uScale) u.uScale.value = viewScale;
      const n = Math.max(1, Math.floor(total * (0.25 + 0.75 * k) * Math.min(1, k * 2.5))) * per;
      (mesh as THREE.Points | THREE.LineSegments).geometry.setDrawRange(0, n);
    }
  }
}
