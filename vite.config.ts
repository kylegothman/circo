import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from https://kylegothman.github.io/circo/
export default defineConfig({
  base: '/circo/',
  plugins: [react()],
});
