import { defineConfig } from 'vite'
export default defineConfig({
  worker: { format: 'es' },
  clearScreen: false,
  build: { target: 'es2022', chunkSizeWarningLimit: 1800 },
  server: { watch: { ignored: ['**/src-tauri/**', '**/output/**'] } },
})
