import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * 移动端构建配置。
 *
 * base 使用 './'：Tauri / 鸿蒙 ArkWeb 均以本地文件或自定义协议加载资源，
 * 绝对路径（'/'）在 WebView 里会指向错误位置。
 */
export default defineConfig({
  plugins: [vue()],
  base: './',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    // 鸿蒙 ArkWeb 用 resource://rawfile 加载本地资源，ESM 的分包与动态 import
    // 会被 CORS 拦（origin null）。打成单 chunk，配合 scripts/inline-rawfile.mjs
    // 内联进 index.html，即可在 $rawfile 下正常执行。
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
