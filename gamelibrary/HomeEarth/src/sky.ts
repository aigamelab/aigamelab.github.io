import * as THREE from 'three';
import { PLANET_R } from './planet/terrain';

export class Sky {
  readonly group = new THREE.Group();
  private halo: THREE.Mesh;
  private haloMat: THREE.ShaderMaterial;
  private grey = new THREE.Color(0x7d8794);
  private tmp = new THREE.Color();

  constructor() {
    this.haloMat = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: new THREE.Vector3(1, 0, 0) }, uDay: { value: 1 }, uTint: { value: new THREE.Color(0x8fd0ff) } },
      vertexShader: `varying vec3 vN; varying vec3 vW;
        void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uSun; uniform float uDay; uniform vec3 uTint; varying vec3 vN; varying vec3 vW;
        void main(){
          vec3 v = normalize(cameraPosition - vW);
          float rim = pow(1.0 - abs(dot(normalize(vN), v)), 3.0);
          float lit = 0.35 + 0.65 * smoothstep(-0.4, 0.5, dot(normalize(vW), uSun));
          gl_FragColor = vec4(uTint * lit, rim * 0.75 * (0.4 + 0.6 * uDay));
        }`,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // 半径必须留够余量：最高的雪山海拔+山脊叠加能到 ~11 个世界单位，
    // 之前 PLANET_R*1.2 只多出 0.2*26≈5.2，山尖会戳穿这层光晕球壳，
    // 看起来就像一层贴地的半透雾和高山穿模。改成固定留白，稳稳包住最高峰。
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R + 14, 48, 32), this.haloMat);
    this.group.add(this.halo);
  }

  update(sunDir: THREE.Vector3, dayLight: number, overcast: number, zoomOut: number) {
    this.haloMat.uniforms.uSun.value.copy(sunDir);
    this.haloMat.uniforms.uDay.value = dayLight;
    // 近景时光晕会糊在脸上，淡出
    this.halo.visible = zoomOut > 0.15;
    this.tmp.setHex(0x8fd0ff).lerp(this.grey, overcast * 0.7);
    this.haloMat.uniforms.uTint.value.copy(this.tmp);
  }
}
