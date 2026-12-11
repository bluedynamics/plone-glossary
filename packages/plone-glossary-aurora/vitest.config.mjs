import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'plone-glossary-aurora',
    globals: true,
    environment: 'jsdom',
    isolate: true,
    setupFiles: [fileURLToPath(new URL('./vitest.setup.mjs', import.meta.url))],
    include: ['**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', 'coverage/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['**/*.{ts,tsx}'],
      exclude: [
        '**/node_modules/**',
        'coverage/**',
        '**/*.test.{ts,tsx}',
        '**/test-utils.ts',
      ],
      thresholds: {
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      },
    },
  },
});
