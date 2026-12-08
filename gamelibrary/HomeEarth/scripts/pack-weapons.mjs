// 一次性脚本：把 KayKit Fantasy Weapons Bits 的 gltf+bin+共享贴图 打包成自包含 .glb
// 原因：武器模型要经 vite import 内联进 JS（兼容 single-file 构建），
// 而独立 .gltf 内部对 .bin/贴图的相对 uri 引用在被转成 data: URL 后无法解析，
// 所以统一转成单文件二进制 glb（buffer + 图片都内嵌）。
import { NodeIO } from '@gltf-transform/core';
import fs from 'node:fs';
import path from 'node:path';

const dir = 'src/assets/models/weapons';
const io = new NodeIO();

const gltfFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.gltf'));

for (const file of gltfFiles) {
  const srcPath = path.join(dir, file);
  const doc = await io.read(srcPath);
  const outName = file.replace(/\.gltf$/, '.glb');
  const outPath = path.join(dir, outName);
  await io.write(outPath, doc);
  const size = fs.statSync(outPath).size;
  console.log(`${file} -> ${outName} (${(size / 1024).toFixed(1)} KB)`);
}

console.log(`\n共转换 ${gltfFiles.length} 个武器模型为自包含 glb`);
