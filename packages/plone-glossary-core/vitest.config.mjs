import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const fullCoverage = {
  lines: 100,
  branches: 100,
  functions: 100,
  statements: 100,
};

export default defineConfig({
  test: {
    name: 'plone-glossary-core',
    globals: true,
    environment: 'jsdom',
    isolate: true,
    setupFiles: [fileURLToPath(new URL('./vitest.setup.mjs', import.meta.url))],
    include: ['**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', 'coverage/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['index.ts', 'core/**', 'react/**'],
      exclude: ['**/*.test.{ts,tsx}', '**/test-utils.ts'],
      thresholds: {
        'core/**': fullCoverage,
        'react/**': fullCoverage,
      },
    },
  },
});
