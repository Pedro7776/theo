import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' => funciona em qualquer subpasta (Cloudflare Pages, GitHub Pages, etc.)
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: true },
});
