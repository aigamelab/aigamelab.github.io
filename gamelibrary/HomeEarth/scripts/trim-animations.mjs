// 一次性素材处理脚本：裁剪 KayKit 角色 glb 里用不到的动画片段 + 量化压缩，大幅压缩体积。
// 用法：node scripts/trim-animations.mjs <input.glb> <output.glb>
import { NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, dedup, resample, quantize } from '@gltf-transform/functions';

const KEEP = new Set([
  'Idle',
  'Walking_A',
  'Running_A',
  'Jump_Idle',
  'Jump_Land',
  'Dodge_Forward',
  'Spellcast_Shoot',
  '1H_Melee_Attack_Slice_Horizontal',
  '2H_Melee_Attack_Chop',
  'Unarmed_Melee_Attack_Punch_A',
  'Hit_A',
  'Death_A',
]);

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('用法: node scripts/trim-animations.mjs <input.glb> <output.glb>');
  process.exit(1);
}

const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const doc = await io.read(input);
const root = doc.getRoot();

const before = root.listAnimations().length;
for (const anim of root.listAnimations()) {
  if (!KEEP.has(anim.getName())) {
    anim.dispose();
  }
}
const after = root.listAnimations().length;

await doc.transform(prune(), dedup(), resample(), quantize());

await io.write(output, doc);

console.log(`[${input}] 动画 ${before} -> ${after}，已写出 ${output}`);
