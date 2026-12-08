// 让 TypeScript 认识 glTF 二进制模型的 URL 导入（vite 内置的静态资源
// 处理默认支持任意后缀，但内置 .d.ts 声明只覆盖了图片/字体等常见类型，
// 这里为 .glb 单独补一份，?url 后缀强制走「返回打包后 URL」的分支）。
declare module '*.glb' {
  const url: string;
  export default url;
}
declare module '*.glb?url' {
  const url: string;
  export default url;
}
