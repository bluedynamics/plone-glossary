import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The tests run without Volto. Only layers.test.ts lints with the
// repository's .eslintrc.js, which loads Volto's registry and extends Volto's
// ESLint configuration, so its ESLint comes from the Volto app in volto/:
// pnpm hoists it into volto/node_modules, which is not above this folder.
const fromVoltoApp = createRequire(
  new URL('../../volto/package.json', import.meta.url),
);

const fullCoverage = {
  lines: 100,
  branches: 100,
  functions: 100,
  statements: 100,
};

export default defineConfig({
  resolve: {
    alias: {
      eslint: fromVoltoApp.resolve('eslint'),
    },
  },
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
