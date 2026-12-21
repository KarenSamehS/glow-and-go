import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // The browser calls /api on the site itself and Vite passes it on.
      // docker-compose.yml sets API_URL, because there the API is at "api".
      '/api': process.env.API_URL ?? 'http://localhost:3000',
    },
  },
});
