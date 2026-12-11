import { defineConfig } from 'vitest/config';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import voltoVitestConfig from '@plone/volto/vitest.config.mjs';

// Reuse the plugins and aliases of Volto's own "volto" test
// project, but run only this package's tests (Volto's config also lists a
// `volto-slate` project that does not exist here).
const voltoProject = voltoVitestConfig.test.projects.find(
  (project) => project.test.name === 'volto',
);

// The ESLint that src/layers.test.ts runs, resolved from the Volto app in
// volto/: pnpm hoists it into volto/node_modules, which is not above this
// folder.
const fromVoltoApp = createRequire(
  new URL('../../volto/package.json', import.meta.url),
);

export default defineConfig({
  plugins: voltoProject.plugins,
  resolve: {
    ...voltoProject.resolve,
    alias: {
      ...voltoProject.resolve.alias,
      eslint: fromVoltoApp.resolve('eslint'),
    },
  },
  // Vite loads only files below its workspace root, which it finds through
  // a pnpm-workspace.yaml above this folder. The Volto app's workspace lies
  // in volto/, beside this folder, so the root is given: the repository,
  // with Volto's setup files in volto/core and the demo in volto/demo.
  server: {
    fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] },
  },
  test: {
    name: 'plone-glossary',
    globals: true,
    environment: 'jsdom',
    isolate: true,
    setupFiles: [fileURLToPath(new URL('./vitest.setup.mjs', import.meta.url))],
    globalSetup: voltoProject.test.globalSetup,
    snapshotFormat: voltoVitestConfig.test.snapshotFormat,
    css: true,
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/test-utils.ts'],
      thresholds: {
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
        'src/core/**': {
          lines: 100,
          branches: 100,
          functions: 100,
          statements: 100,
        },
        'src/react/**': {
          lines: 100,
          branches: 100,
          functions: 100,
          statements: 100,
        },
      },
    },
  },
});
