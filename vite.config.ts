import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 3000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) return 'vendor-react';
          if (id.includes('src/vendor/ps-anim/')) return 'ps-anims';
          if (id.includes('src/vendor/ps/data/text')) return 'ps-i18n';
          if (id.includes('src/vendor/ps/data/random-battles')) return 'ps-randoms';
          if (id.includes('src/vendor/ps/data')) return 'ps-data';
          if (id.includes('src/vendor/ps/')) return 'ps-engine';
        },
      },
    },
  },
});
