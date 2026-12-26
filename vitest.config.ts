import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  cacheDir: '.vite-cache',
  resolve: {
    alias: {
      'wisen-ngsignalguard': fileURLToPath(new URL('./projects/wisen-ngsignalguard/src/public-api.ts', import.meta.url)),
    },
  },
  esbuild: { target: 'es2022' },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: ['projects/wisen-ngsignalguard/src/lib/**/*.ts'],
      exclude: ['**/models.ts'],
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
});
