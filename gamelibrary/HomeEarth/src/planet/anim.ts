import * as THREE from 'three';

/** 全局时间，供顶点着色器里的摇摆 / 水波使用 */
export const timeU = { value: 0 };

type Mat = THREE.Material & { customProgramCacheKey: () => string };

function chain(mat: Mat, key: string, patch: (vs: string) => string) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uTime = timeU;
    shader.vertexShader = patch(shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;'));
  };
  mat.customProgramCacheKey = () => prevKey() + key;
}

/** 实例化物体随风摇摆：越高摆幅越大，每个实例相位不同 */
export function swayify(mat: THREE.Material, strength: number, base = 0) {
  chain(mat as Mat, '_sway' + strength + '_' + base, (vs) =>
    vs.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.7 + instanceMatrix[3].y * 0.5;
        float sw = sin(uTime * 1.7 + ph) * ${strength.toFixed(3)} * max(0.0, transformed.y - ${base.toFixed(2)});
        transformed.x += sw;
        transformed.z += sw * 0.6;
      #endif`
    )
  );
}

/** 海面起伏：沿球面法线做缓慢的正弦波 */
export function rippleify(mat: THREE.Material) {
  chain(mat as Mat, '_ripple', (vs) =>
    vs.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed += normalize(position) * (sin(uTime * 1.3 + position.x * 0.9 + position.y * 0.6) * cos(uTime * 0.9 + position.z * 0.8) * 0.08);`
    )
  );
}
