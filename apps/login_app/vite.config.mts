import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), __FIGMIG_PRODUCTION__: 'false' },
  build: {
    outDir: 'react-dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    lib: {
      entry: fileURLToPath(new URL('./src/main.tsx', import.meta.url)),
      name: 'FigmigAuth',
      formats: ['iife'],
      fileName: () => 'auth-react.js',
      cssFileName: 'auth-react',
    },
  },
});
