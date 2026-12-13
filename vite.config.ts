import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'esnext',
    minify: false,
    rollupOptions: {
      output: {
        manualChunks: {
          pdfjs: ['pdfjs-dist'],
          psd: ['ag-psd', 'fflate', 'fzstd'],
          three: ['three'],
          react: ['react', 'react-dom', 'lucide-react'],
        },
      },
    },
  },
  server: {
    port: 5179,
    host: '127.0.0.1',
  },
});
