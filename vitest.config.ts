import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

const pkg = (name: string): string =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

/**
 * 单测跑在 Node 环境：共享包刻意不依赖 DOM/Vue，
 * 这样 CI 里不需要浏览器即可覆盖 SSE、实例、平台适配与 Markdown 解析。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@weknoraq/api-client': pkg('api-client'),
      '@weknoraq/platform': pkg('platform'),
      '@weknoraq/core': pkg('core'),
      '@weknoraq/renderer': pkg('renderer'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['packages/*/src/**/*.d.ts'],
    },
  },
});
