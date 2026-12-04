// 全局调色板（低多边形平涂）
// 所有 3D 顶点色、AI 生成图都必须从这个表里取色
export const PALETTE = {
  deepSpace: 0x0b1030,
  water: 0x3f7cc4,
  waterDeep: 0x2b5a99,
  waterShallow: 0x6fb3dd,
  sand: 0xe3cf9a,
  grass: 0x8fbf5a,
  grassDark: 0x5f9440,
  forest: 0x3c6b32,
  rock: 0x7d7b8c,
  rockDark: 0x565568,
  snow: 0xf2f4f7,
  nightTint: 0x2a2f6b,
  wood: 0xa9763f,
  skin: 0xf0c08a,
  corruption: 0x6d3fa8,
  accent: 0xff7a59,
} as const;

export type PaletteName = keyof typeof PALETTE;
