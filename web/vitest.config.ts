import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __APP_VERSION__: '"test"' },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/core/**', 'src/garage/stats.ts', 'src/garage/schema.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { statements: 85, branches: 72, functions: 85, lines: 85 },
    },
  },
});
