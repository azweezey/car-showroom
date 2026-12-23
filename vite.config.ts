import { defineConfig } from 'vite';

// Served from GitHub Pages at https://azweezey.github.io/car-showroom/
export default defineConfig({
  base: '/car-showroom/',
  build: { target: ['es2020', 'chrome100'], modulePreload: { polyfill: false }, outDir: 'dist-local', chunkSizeWarningLimit: 900 },
  preview: { host: '0.0.0.0', port: 4340, strictPort: true, allowedHosts: true },
});
