import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'

// Self-hosted Excalidraw fonts. Xiaolai (Chinese, 12 MB) is left out: Excalidraw takes it from its CDN when needed
const excalidrawFonts = () => ({
  name: 'excalidraw-fonts',
  apply: 'build',
  closeBundle() {
    fs.cpSync(
      path.resolve(__dirname, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'),
      path.resolve(__dirname, '../public/excalidraw/fonts'),
      { recursive: true, filter: (source) => !source.includes('Xiaolai') },
    )
  },
})

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), excalidrawFonts()],
  // React SPA в корне — base всегда '/'
  base: '/',
  build: {
    // Выходная директория: public в корне проекта Symfony (React SPA как главный)
    outDir: '../public',
    emptyOutDir: false, // НЕ очищать — сохраняем .htaccess, index.php, api файлы
    manifest: true,
    minify: false, // Отключаем минификацию для отладки
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
    },
  },
  server: {
    proxy: {
      // Проксируем API запросы на локальный Symfony сервер для разработки
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
}))
