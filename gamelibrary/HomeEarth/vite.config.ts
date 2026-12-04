import { defineConfig } from 'vite';

/**
 * 单文件构建：把所有代码打进一个经典 script（不是 ES module），
 * 这样双击 HTML 用 file:// 打开也能直接跑，不需要任何服务器。
 */
export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    emptyOutDir: true,
    target: 'es2019',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    modulePreload: false,
    rollupOptions: {
      output:
        mode === 'single'
          ? {
              format: 'iife',
              inlineDynamicImports: true,
              entryFileNames: 'app.js',
              assetFileNames: '[name][extname]',
            }
          : {},
    },
  },
}));
