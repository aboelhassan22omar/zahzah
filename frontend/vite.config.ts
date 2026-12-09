import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const BACKEND = 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // One .env at the repository root. Vite only exposes VITE_* variables to the browser.
  envDir: '..',
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': BACKEND,
      '/media': BACKEND,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (/[\\/]node_modules[\\/](recharts|recharts-scale|victory-vendor|d3-[^\\/]+|react-smooth|lodash)[\\/]/.test(id)) {
            return 'charts';
          }
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Tests never depend on the developer's .env.
    env: { VITE_DEMO_MODE: 'true' },
  },
});
