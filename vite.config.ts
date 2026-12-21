import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import express from 'express';
import { createWeatherApiRouter } from './server/apiRouter.js';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'crimson-atmos-api',
      configureServer(server) {
        const apiApp = express();
        apiApp.use(express.json());
        apiApp.use('/api', createWeatherApiRouter());
        server.middlewares.use(apiApp);
      },
    },
  ],
  server: {
    host: true,
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
