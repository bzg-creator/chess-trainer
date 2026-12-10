import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Фронтенд на 5190, API на 5191. В dev Vite проксирует /api на сервер.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5190,
    strictPort: true,
    // Vite проксирует API и Socket.IO на Express: для браузера это один сайт, cookie общие.
    proxy: {
      // changeOrigin: false — сервер видит Host: localhost:5190, как у браузера; на этом держится проверка Origin.
      '/api': { target: 'http://localhost:5191', changeOrigin: false },
      '/socket.io': { target: 'http://localhost:5191', ws: true, changeOrigin: false },
    },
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
