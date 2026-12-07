import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Фронтенд на 5190, API на 5191. В dev Vite проксирует /api на сервер.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5190,
    strictPort: true,
    proxy: { '/api': 'http://localhost:5191' },
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined) },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
});
