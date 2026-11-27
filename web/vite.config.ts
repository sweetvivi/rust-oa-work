import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    port: 5273,          // 避开 5173（本机常有别的 Vite 项目占用）
    strictPort: true,    // 端口被占则报错, 不静默切换
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:12323',
        changeOrigin: true,
      },
    },
  },
});
