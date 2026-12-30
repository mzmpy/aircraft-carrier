import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages project sites live under /<repo>/. The deploy workflow sets
  // VITE_BASE_PATH; local dev/build keep using '/'.
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: false },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
});
