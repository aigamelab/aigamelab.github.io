import * as THREE from 'three';

/** 全局时间，供顶点着色器里的摇摆 / 水波使用 */
export const timeU = { value: 0 };
/** 镜头"拉远"程度 0~1（跟随 FollowCamera.zoomOut），供水面波浪按距离衰减幅度用 */
export const zoomU = { value: 0 };

type Mat = THREE.Material & { customProgramCacheKey: () => string };

function chain(
  mat: Mat,
  key: string,
  patch: (vs: string) => string,
  extraUniforms: Record<string, { value: number }> = {}
) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uTime = timeU;
    let decl = '#include <common>\nuniform float uTime;';
    for (const name of Object.keys(extraUniforms)) {
      shader.uniforms[name] = extraUniforms[name];
      decl += `\nuniform float ${name};`;
    }
    shader.vertexShader = patch(shader.vertexShader.replace('#include <common>', decl));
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

/** 海面起伏：沿球面法线做缓慢的正弦波。
 * 水网格相邻顶点间距约 3~4 个单位，之前的频率系数（0.9/0.6/0.8）导致相邻顶点
 * 相位差超过半个周期，波浪在小范围内来回打架，读出来是"碎裂"的水面而不是
 * 连贯的起伏；这里把频率降到约 1/7，让一个波长覆盖足够多顶点，起伏才连贯。
 *
 * flatShading 的法线是片元着色器里用 dFdx/dFdy 对（已被这段位移过的）视空间
 * 坐标求屏幕空间导数算出来的，不是预先烘焙好的静态法线。镜头拉远后一个像素
 * 覆盖的世界范围变大，这个导数本身逐帧抖动就会被放大成"抽搐"的水面——越远
 * 越明显，拉近反而没事，正是这个原因。治根的办法不是再调材质参数，而是让
 * 波浪位移幅度随镜头拉远程度衰减，这样导数的抖动幅度也跟着变小。
 *
 * aSeaMask（由 terrain.ts 的 buildWater 逐顶点算好写进几何体）：陆地顶点=0，
 * 真正的海面=1。陆地部分的水面网格只是被下压藏在地表以下的"保险层"，根本
 * 不该动——乘上这个 mask 后陆地顶点完全不参与波浪位移，即使网格分辨率不匹配
 * 导致个别地方还是漏出一点点，露出来的也是静止的，不会跟着波浪一起抽搐。 */
export function rippleify(mat: THREE.Material) {
  chain(
    mat as Mat,
    '_ripple',
    (vs) =>
      vs
        .replace('void main() {', 'attribute float aSeaMask;\nvoid main() {')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
      transformed += normalize(position) * (sin(uTime * 1.1 + position.x * 0.13 + position.y * 0.09) * cos(uTime * 0.7 + position.z * 0.11) * 0.09 * (1.0 - uZoomOut) * (1.0 - uZoomOut) * aSeaMask);`
        ),
    { uZoomOut: zoomU }
  );
}
