import { reactRouter } from '@react-router/dev/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig, PluginOption } from 'vite';
import { PloneAuroraVitePlugin } from '@plone/aurora/vite';

export default defineConfig({
  plugins: [PloneAuroraVitePlugin(), reactRouter()] as PluginOption[],
  resolve: { tsconfigPaths: true },
  server: {
    port: 3000,
    // The development server serves only files below its workspace root,
    // which is this folder. The core package and the adapter lie beside it,
    // in the repository's packages/, so the root is the repository.
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
  },
});
